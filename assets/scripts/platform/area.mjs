import { ease } from './logic.mjs'

// Keep the trigger catalog and the numeric keys understood by the runtime together.
const shared = {
  220:'Offset',221:'Offset Y',222:'Length',223:'Deadzone',
  242:'Easing',243:'Easing rate',248:'Second easing',249:'Second rate',
  261:'One-sided',262:'Proximity axis',263:'Front multiplier',264:'Back multiplier',
  276:'Invert',283:'Ease out'
}
const types = [
  {218:'Move distance',219:'Move angle',232:'Relative fade',237:'Move X',239:'Move Y',241:'XY mode',287:'Relative'},
  {271:'Rotation'},
  {233:'Scale X',235:'Scale Y'},
  {275:'To opacity',286:'From opacity'},
  {260:'Color channel',265:'Tint strength'}
]
export const areaFields = {
  3023:{344:'Enter channel'},3024:{51:'Area group',225:'Effect ID'},
  3032:{6:'Rotation',10:'Duration',30:'Easing',51:'Target group',71:'Spawn group',85:'Easing rate',
    128:'Scale X',129:'Scale Y',373:'Animation ID',374:'Frame index',375:'Reference only',
    376:'Close loop',378:'Curve',379:'Timing mode',557:'Spawn delay'},
  3033:{51:'Override target',71:'Parent group',76:'Animate group',520:'Time multiplier',
    521:'Position X multiplier',545:'Position Y multiplier',522:'Rotation multiplier',
    523:'Scale X multiplier',546:'Scale Y multiplier'}
}
types.forEach((fields,i)=>{
  areaFields[3006+i]={...shared,...fields,51:'Target group',71:'Center group',225:'Effect ID'}
  areaFields[3011+i]={...shared,...fields,10:'Duration',30:'Edit easing',51:'Area group',85:'Edit rate'}
  areaFields[3017+i]={...shared,...fields,344:'Enter channel'}
})

const number=(v,d=0)=>Number.isFinite(+v)&&Math.abs(+v)<1e8?+v:d
const group=v=>Number.isInteger(+v)&&+v>0&&+v<=999999?+v:0
const groups=r=>String(r[57]||'').split('.').map(group).filter(Boolean)
const clamp=t=>Math.max(0,Math.min(1,t))
const rad=Math.PI/180
const mix=(a,b,t)=>a+(b-a)*t

// An animation may be referenced by any of its frames. Index immutable paths on
// first use, so a spawn only has to resolve one group. Checkpoints retain playheads.
function paths(level) {
  const source=level._sourceLevelObjects
  if(level._wdPaths && level._wdPaths.source===source)return level._wdPaths
  const byGroup=new Map(), byId=new Map()
  for(const obj of source||[]){
    if(+obj.id!==3032)continue
    const r=obj._raw||{}, id=group(r[373])
    let path=byId.get(id)
    if(!path)byId.set(id,path={id,frames:[],segments:[]})
    path.frames.push({index:group(r[374]),x:number(obj.x)*2,y:-number(obj.y)*2,
      angle:number(r[6]),sx:number(r[128],1),sy:number(r[129],1),raw:r})
    for(const gid of level._getLevelObjectGroupIds?.(obj) || groups(r)){
      if(!byGroup.has(gid))byGroup.set(gid,new Set())
      byGroup.get(gid).add(id)
    }
  }
  for(const path of byId.values())compile(path)
  return level._wdPaths={source,byGroup,byId}
}

function compile(path){
  const f=path.frames.sort((a,b)=>a.index-b.index)
  path.target=group(f[0].raw[51])
  if(f.length<2)return
  if(+f.at(-1).raw[376])f.push({...f[0]})
  // Unwrap headings before interpolation to take the short route across 360°.
  for(let i=1;i<f.length;i++){
    const delta=f[i].angle-f[i-1].angle
    f[i].angle-=Math.trunc((delta+Math.sign(delta)*179.999999)/360)*360
  }
  // Reference frames shape a segment without starting another duration clock.
  for(let start=0,end=1;start<f.length-1;start=end,end++){
    const r=f[start].raw,mode=+r[379]
    while(end<f.length-1 && +f[end].raw[375])end++
    let length=0
    for(let i=start+1;i<=end;i++){
      length+=mode===2?Math.hypot(f[i].x-f[i-1].x,f[i].y-f[i-1].y):1
      f[i].distance=length
    }
    for(let i=start+1;i<=end;i++)f[i].end=length?f[i].distance/length:(i-start)/(end-start)
    path.segments.push({start,end,duration:Math.max(0,number(r[10])),easing:group(r[30]),rate:number(r[85],2)})
  }
}

function frameEvent(level,frame){
  const targetGroup=group(frame.raw[71])
  if(targetGroup)level._queueSpawnTrigger({targetGroup,delay:Math.max(0,number(frame.raw[557]))})
}
function startAnimation(level,state,trigger){
  const r=trigger.raw,{byGroup,byId}=paths(level)
  const active=state.keyframes??=[]
  for(const id of byGroup.get(group(r[76]))||[]){
    const path=byId.get(id),target=group(r[51])||path.target
    if(!target||!path.segments.length)continue
    const previous=active.findIndex(a=>a.id===id && a.target===target && a.uid===trigger.uid)
    if(previous!==-1)active.splice(previous,1)
    if(active.length>=128)break
    const x=number(r[521],1),sx=number(r[523],1),base=state.scales?.[target]
    active.push({id,target,uid:trigger.uid,parent:group(r[71]),segment:0,time:0,last:0,
      duration:Math.max(0,number(r[520],1)),mx:x,my:number(r[545])||x,
      rotation:number(r[522],1),sx,sy:number(r[546])||sx,scaleX:base?.x??1,scaleY:base?.y??1,
      dx:0,dy:0,angle:0,fresh:true})
    frameEvent(level,path.frames[0])
  }
}

function interpolate(f,i,t,key){
  const a=f[i][key], b=f[i+1][key]
  if(!+f[i].raw[378])return mix(a,b,t)
  const left=(f[i-1]||f[i])[key],right=(f[i+2]||f[i+1])[key]
  return a+.5*t*(b-left+t*(2*left-5*a+4*b-right+t*(3*(a-b)+right-left)))
}
function sample(level,state,a,path,dt){
  const f=path.frames
  a.time+=dt
  // A malformed zero-duration sequence cannot monopolize the game loop.
  let work=128
  while(work>0){
    const seg=path.segments[a.segment],duration=seg.duration*a.duration
    const done=a.time+1e-9>=duration
    const p=done?1:clamp(ease(seg,a.time/duration))
    while(a.last<seg.end && f[a.last+1].end<=p && work){
      frameEvent(level,f[++a.last])
      work--
    }
    if(a.last<seg.end && !work)return true
    if(done && a.segment+1<path.segments.length){
      a.segment++
      a.time=Math.max(0,a.time-duration)
      continue
    }
    let i=Math.min(a.last,seg.end-1)
    while(i>seg.start && f[i].end>p)i--
    const first=f[0],lo=i===seg.start?0:f[i].end,hi=f[i+1].end
    const t=hi===lo?1:clamp((p-lo)/(hi-lo))
    let x=(interpolate(f,i,t,'x')-first.x)*a.mx
    let y=(interpolate(f,i,t,'y')-first.y)*a.my
    if(a.parent){
      const scale=state.scales?.[a.parent],angle=level._groupRotations[a.parent]?.totalRad||0
      x*=Math.abs(scale?.x??1)
      y*=Math.abs(scale?.y??1)
      if(angle)[x,y]=[x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle)]
    }
    // Apply only this frame's change. Independent Move triggers keep their offsets.
    const off=level._groupOffsets[a.target]??={x:0,y:0}
    off.x+=x-a.dx
    off.y+=y-a.dy
    a.dx=x
    a.dy=y
    const angle=(mix(f[i].angle,f[i+1].angle,t)-first.angle)*a.rotation*rad
    if(a.angle!==angle){
      const spin=level._groupRotations[a.target]??={totalRad:0,centerGroupId:0,lockRotation:false}
      spin.totalRad+=angle-a.angle
      a.angle=angle
    }
    const sx=a.scaleX*(1+(mix(f[i].sx,f[i+1].sx,t)-first.sx)*a.sx)
    const sy=a.scaleY*(1+(mix(f[i].sy,f[i+1].sy,t)-first.sy)*a.sy)
    if(sx!==a.scaleX||sy!==a.scaleY||a.scaled){
      const {cx,cy}=level._getGroupCenter(a.target)
      state.scales??={}
      state.scales[a.target]={cx,cy,x:sx,y:sy,startX:sx,startY:sy,toX:sx,toY:sy,time:0,duration:0,done:true}
      a.scaled=true
    }
    return !done
  }
  return true
}

const defaults={233:1,235:1,263:1,264:1,265:1,286:1}
const editable=[218,219,220,221,222,223,232,233,235,237,239,263,264,265,271,275,286]
const order=[2,1,0,3,4]
function edit(layer,r){
  for(const key of editable){
    if(r[key]===undefined||+r[key]===-99)continue
    const duration=number(r[10])
    if(duration<=0){
      layer.params[key]=number(r[key])
      delete layer.edits[key]
    }else{
      layer.edits[key]={time:0,duration,start:layer.params[key],end:number(r[key]),
        easing:group(r[30]),rate:number(r[85],2)}
    }
  }
}
export function runArea(level,trigger,state){
  const {effectId:id,raw:r}=trigger
  if(id===3033)return startAnimation(level,state,trigger)
  if(id===3032)return
  const layers=state.areas??=[]
  const target=group(r[51]),channel=group(r[344]),effect=group(r[225])
  const matches=a=>effect?a.effect===effect:a.groups.includes(target)
  if(id===3023||id===3024){
    state.areas=layers.filter(a=>id===3023?(!a.enter||a.channel!==channel):
      (a.enter||((effect||target)&&!matches(a))))
    return
  }
  if(id>=3011&&id<=3015){
    for(const a of layers)if(!a.enter && a.type===id-3011 && matches(a))edit(a,r)
    return
  }
  const enter=id>=3017, type=id-(enter?3017:3006),center=group(r[71])
  if(!types[type]||(!enter&&!target))return
  const params={}
  for(const key in areaFields[id])params[key]=number(r[key],defaults[key])
  if(type===3 && r[286]==null && params[275]===1)params[286]=0
  const previous=layers.findIndex(a=>a.type===type && a.enter===enter &&
    (enter?a.channel===channel:effect?a.effect===effect:
      a.target===target&&a.center===center&&a.uid===trigger.uid))
  if(previous!==-1)layers.splice(previous,1)
  if(layers.length>=128)return
  layers.push({type,params,enter,center,channel,target,effect,uid:trigger.uid,
    special:number(r[538]),groups:trigger.groups||groups(r),edits:{}})
  layers.sort((a,b)=>order[a.type]-order[b.type])
}

export function stepArea(level,state,dt){
  restore(level)
  const active=state.keyframes
  if(active?.length){
    const {byId}=paths(level), changed=new Set()
    let n=0
    for(const a of active){
      if(dt===0&&!a.fresh){active[n++]=a;continue}
      a.fresh=false
      const path=byId.get(a.id)
      if(!path)continue
      if(sample(level,state,a,path,dt))active[n++]=a
      changed.add(a.target)
    }
    active.length=n
    if(changed.size)level._applyGroupTransforms(changed)
  }
  if(!state.areas?.length||dt<=0)return
  for(const layer of state.areas){
    for(const key in layer.edits){
      const e=layer.edits[key]
      e.time+=dt
      const t=clamp(e.time/e.duration)
      layer.params[key]=mix(e.start,e.end,ease(e,t))
      if(t===1)delete layer.edits[key]
    }
  }
}

// Apply distance effects after the game's regular tint and enter pass. Save the
// unmodified values once per visible sprite for exact restoration next frame.
// No sprite references or render buffers go into _wdEffects (checkpoint data).
function remember(buffer,s){
  let b=buffer.saved.get(s)
  if(!b){
    b={active:false}
    buffer.saved.set(s,b)
  }
  if(b.active)return b
  buffer.list.push(s)
  b.active=true
  b.mask=0
  return b
}
function restore(level){
  const buffer=level._wdAreaBuffer
  if(!buffer?.list.length)return
  for(const s of buffer.list){
    const b=buffer.saved.get(s)
    b.active=false
    if(!s.active)continue
    if(b.mask&1){
      if(s.x===b.afterX)s.x=b.x
      if(s.y===b.afterY)s.y=b.y
    }
    if(b.mask&2 && s.rotation===b.afterAngle)s.rotation=b.angle
    if(b.mask&4){
      if(s.scaleX===b.afterSX)s.scaleX=b.sx
      if(s.scaleY===b.afterSY)s.scaleY=b.sy
    }
    if(b.mask&8 && s.alpha===b.afterAlpha)s.alpha=b.alpha
    if(b.mask&16 && s.tintTopLeft===b.afterTint)s.setTint(b.tint)
  }
  buffer.list.length=0
}
function blend(a,b,t){
  return (mix(a>>16&255,b>>16&255,t)<<16)|
    (mix(a>>8&255,b>>8&255,t)<<8)|(mix(a&255,b&255,t)|0)
}

function applySprite(buffer,layer,s,cx,cy,width,tint){
  if(!s?.active||s.visible===false||s._coinPickupAnimating)return
  const p=layer.params
  const original=s._eeWorldX==null?buffer.saved.get(s):null
  const x=s._eeWorldX??(original?.active && original.mask&1?original.x:s.x)
  const y=s._eeBaseY??(original?.active && original.mask&1?original.y:s.y)
  const dx=x-cx-2*p[220],dy=y-cy+2*p[221]
  let distance
  if(layer.enter){
    if(s._eeDontEnter&&layer.type!==3||s._eeDontFade&&layer.type===3)return
    distance=Math.abs(x-cx)-width/2+2*(p[222]-p[220])
  }else if(p[262]===1)distance=dx
  else if(p[262]===2)distance=-dy-2*p[220]
  else distance=Math.hypot(dx,dy)
  const scaled=(p[261]||layer.enter?distance:Math.abs(distance))*(distance<0?p[264]:p[263])
  const length=2*p[222],dead=2*p[223]
  let k=length===dead?Number(scaled>=length):clamp((scaled-dead)/(length-dead))
  if(p[276])k=1-k
  if(k!==0&&k!==1){
    const second=distance>=0&&p[283]
    k=ease({easing:second?p[248]:p[242],rate:(second?p[249]:p[243])||2},k)
  }
  if(!k && (layer.type!==3||p[286]===1))return
  const saved=remember(buffer,s)
  switch(layer.type){
    case 0:{
      if(!(saved.mask&1)){saved.x=s.x;saved.y=s.y}
      if(p[241]){
        s.x+=p[237]*2*k
        s.y-=p[239]*2*k
      }else if(p[287]){
        const m=p[218]*2*k/Math.max(Math.hypot(dx,dy),2*p[232],1e-6)
        s.x+=dx*m
        s.y+=dy*m
      }else{
        s.x+=Math.sin(p[219]*rad)*p[218]*2*k
        s.y+=Math.cos(p[219]*rad)*p[218]*2*k
      }
      saved.afterX=s.x
      saved.afterY=s.y
      break
    }
    case 1:
      if(!(saved.mask&2))saved.angle=s.rotation
      s.rotation+=p[271]*rad*k
      saved.afterAngle=s.rotation
      break
    case 2:
      if(!(saved.mask&4)){saved.sx=s.scaleX;saved.sy=s.scaleY}
      s.scaleX*=mix(1,p[233],k)
      s.scaleY*=mix(1,p[235],k)
      saved.afterSX=s.scaleX
      saved.afterSY=s.scaleY
      break
    case 3:
      if(!(saved.mask&8))saved.alpha=s.alpha
      s.alpha*=clamp(mix(p[286],p[275],k))
      saved.afterAlpha=s.alpha
      break
    case 4:
      if(tint===undefined||!s.setTint)return
      if(!(saved.mask&16))saved.tint=s.tintTopLeft??0xffffff
      s.setTint(blend(s.tintTopLeft??0xffffff,tint,clamp(p[265]*k)))
      saved.afterTint=s.tintTopLeft
      break
  }
  saved.mask|=1<<layer.type
}

export function renderArea(level){
  restore(level)
  const layers=level._wdEffects?.areas
  if(!layers?.length)return
  const scene=level._scene
  const buffer=level._wdAreaBuffer??={saved:new WeakMap(),list:[]}
  const width=typeof screenWidth==='number'?screenWidth:scene.cameras?.main?.width||1280
  const left=scene._cameraX||0
  // Enter effects use the engine's moving 400px sections. No full-level scan
  // per frame, even on the thousands of channel-4 sprites in Dash.
  let budget=16000
  for(const layer of layers){
    if(budget<=0)break
    const p=layer.params
    const tint=layer.type===4?scene._colorManager?.getHex(p[260]):undefined
    if(layer.enter){
      const objects=level._resetobject
      if(!objects && !buffer.channels){
        buffer.channels=new Map()
        for(const obj of level._sourceLevelObjects||[]){
          if(+obj._raw?.[343])buffer.channels.set(obj._eeObjectId,group(obj._raw[343]))
        }
      }
      const start=Math.max(0,Math.floor((left-400)/400)),end=Math.ceil((left+width+400)/400)
      for(let i=start;i<=end && budget>0;i++){
        for(const s of level._sections?.[i]||[]){
          if(--budget<0)break
          const uid=s?._eeObjectId
          const channel=objects?group(objects[uid]?._raw?.[343]):buffer.channels.get(uid)||0
          if(channel===layer.channel)
            applySprite(buffer,layer,s,left+width/2,0,width,tint)
        }
      }
    }else{
      const {cx,cy}=layer.center&&!layer.special?level._getGroupCenter(layer.center):
        {cx:scene._playerWorldX||0,cy:460-(scene._state?.y||0)}
      const targets=level._groupSprites?.[layer.target]
      if(!targets)continue
      const margin=500+2*(Math.abs(p[218]||0)+Math.abs(p[237]||0))
      for(const s of targets){
        if(--budget<0)break
        if(s && s.x>=left-margin && s.x<=left+width+margin)applySprite(buffer,layer,s,cx,cy,width,tint)
      }
    }
  }
}
export function resetArea(level,state){
  restore(level)
  delete level._wdAreaBuffer
  delete level._wdPaths
  if(state){
    delete state.keyframes
    delete state.areas
  }
}
