// Stateless descriptors may be shared. Only serializable data goes into a practice checkpoint.
const follow = {51:'Moving group',71:'Follow group',138:'Player 1',200:'Player 2',428:'Camera',
  298:'Speed',300:'Acceleration',306:'Only X',307:'Only Y',361:'Maximum speed'}
const collision = {51:'On group',71:'Off group',138:'Player 1',200:'Player 2'}
export const advancedFields = {
  1615:{80:'Item ID',466:'Show timer',391:'Decimal places'},
  2062:{164:'Edge (1 left, 2 right, 3 top, 4 bottom)'},
  2899:{161:'Hide ground',162:'Hide player 1',163:'Hide player 2',165:'Disable P1 input',199:'Disable P2 input',532:'Hide attempts'},
  2925:{111:'Free mode',112:'Edit free camera',113:'Easing',114:'Padding'},
  3016:follow,3660:{...follow,564:'Direction in degrees'},3661:follow,
  3604:{430:'Event IDs separated by dots',447:'Extra ID',525:'Player ID'},
  3609:{...collision,80:'Block A',95:'Block B'},
  3618:{51:'Group to rearm'},3640:collision,3655:collision,
  3641:{80:'Item ID',466:'Timer',491:'Persistent',438:'Reset value'},
  3642:{498:'Beats per minute',500:'Beats per bar',501:'Gameplay speed',102:'Disable guide'},
}
// Unlike position triggers these objects exist before the player reaches their X.
export const passiveTriggers = new Set([1615,3640,3655])
const id = n => Number.isSafeInteger(+n) && +n>0 && +n<1000000 ? +n : 0
const fire = (level,g) => { if(id(g)) level._queueSpawnTrigger({targetGroup:+g,delay:0}) }
const has = (level,g) => !!g && (level._wdGuides?.has(g)||level._groupSprites?.[g]?.length)
const valid = (level,tr) => level._isTriggerSaveObjectLive(tr.uid) && !level._isTriggerToggledOff(tr)
function hit(s, x, y, w, h, second=false) {
  const p=second?s._state2:s._state
  const half=p?.isMini?18:29
  return p&&!p.isDead&&Math.abs(s._playerWorldX-x)<w+half&&Math.abs(p.y-y)<h+half
}
function testCollision(level,r){
  if(!+r[138]&&!+r[200])return level._collisionBlocksTouch(+r[80],+r[95])
  for(const obj of level._collisionBlocks) {
    if(obj.blockId!==+r[95]||!level._isCollisionBlockEnabled(obj))continue
    const off=level._getCombinedGroupOffset(obj)
    if(hit(level._scene,obj.x+off.x,obj.y-off.y,obj.half,obj.half,!!+r[200]))return true
  }
  return false
}
function inputs(s) {
  const p=s._state
  return {jump:!!p.upKeyDown,ground:!!p.onGround,gravity:!!p.gravityFlipped,vy:p.yVelocity,
    mini:!!p.isMini,dual:!!s._isDual,robot:!!p.isRobot,
    left:!!(s._tower?.left||window.kbDirectionDown?.('left')),
    right:!!(s._tower?.right||window.kbDirectionDown?.('right'))}
}
function events(level,state) {
  const now=inputs(level._scene), prev=state.inputs
  state.inputs=now
  if(!prev)return
  function emit(number) {
    const listeners=state.events[number]
    if(!listeners)return
    for(const tr of listeners) {
      if(+tr.raw[447] || +tr.raw[525]>1 || !valid(level,tr))continue
      fire(level,tr.raw[51])
    }
  }
  for(const [key,code] of [['jump',69],['left',71],['right',73],['gravity',10],['mini',56],['dual',57]]){
    if(now[key]!==prev[key])emit(now[key]?code:key==='mini'?55:code+1)
  }
  if(!prev.ground&&now.ground){
    const speed=Math.abs(prev.vy)
    emit(speed<2?1:speed<5?2:speed<9?3:speed<14?4:5)
  }
  if(prev.ground&&!now.ground&&now.jump)emit(now.robot?13:12)
  if(now.robot&&prev.jump&&!now.jump)emit(14)
}
function ground(level, hidden){
  for(const layer of [level._groundTiles,level._ground2Tiles,level._ceilingTiles,level._ceiling2Tiles])
    for(const tile of layer||[])tile.setAlpha(hidden?0:1)
  level._groundLine?.setAlpha(hidden?0:1)
  level._ceilingLine?.setAlpha(hidden?0:1)
}
function persist(level,state,r){
  const key=id(r[80])
  if(!key)return
  const keep=level._wdKeep??={items:{},timers:{}}
  const table=+r[466]?keep.timers:keep.items
  if(+r[491])table[key]=true
  else delete table[key]
  if(+r[438]){
    if(+r[466]) { if(state.timers?.[key])state.timers[key].value=0 }
    else level._itemCounts[key]=0
  }
}
export function resetCounts(level){
  const items={}
  for(const k in level._wdKeep?.items)items[k]=level._itemCounts[k]||0
  return items
}
export function runAdvanced(level,tr,state) {
  const s=level._scene,r=tr.raw,g=id(r[51])
  switch(tr.effectId){
    case 2062:{
      const edge=+r[164]||1
      if(edge>=1&&edge<=4)(state.edges??={})[edge]=id(g)
      break
    }
    case 2899:
      if(+r[165])state.disable1=+r[165]===1
      if(+r[199])state.disable2=+r[199]===1
      if(+r[161])ground(level,state.hideGround=+r[161]===1)
      if(+r[532])s._attemptsLabel?.setVisible(!(state.hideAttempts=+r[532]===1))
      break
    case 2925:
      state.free=!!+r[111]
      state.padding=Math.min(0.48,Math.max(0,Number(r[114]??0.25)))
      state.smooth=Math.max(0,Math.min(10,+r[113]||0))
      break
    case 3016:
    case 3660:
    case 3661:{
      if(!g)return
      const follows=state.follows??={}
      const update=tr.effectId!==3016
      const keys=update?Object.keys(follows).filter(k=>+k===g||follows[k].groups.includes(g)):[g]
      for(const k of keys) {
        const f=follows[k]=update?follows[k]:{groups:tr.groups||[],remaining:+r[10]||-1,vx:0,vy:0}
        if(tr.effectId!==3660) Object.assign(f,{group:id(r[71]),player:+r[200]?2:+r[138]?1:0,cam:!!+r[428]})
        if(tr.effectId!==3661) {
          f.rate=Math.max(0,Math.min(100,+r[298]||f.rate||4))
          f.cap=Math.max(0,Math.min(100000,60*(+r[361]||100)))
          f.accel=Math.max(0,Math.min(1,+r[300]||1))
          f.xOnly=!!+r[306]; f.yOnly=!!+r[307]
          if(r[564]!=null){
            f.vx=Math.cos(+r[564]*Math.PI/180)*f.rate*60
            f.vy=Math.sin(+r[564]*Math.PI/180)*f.rate*60
          }
        }
      }
      break
    }
    case 3604:{
      if(!g)return
      state.inputs??=inputs(s)
      state.events??={}
      for(const key of new Set(String(r[430]||'').split('.').map(id).filter(Boolean).slice(0,128))){
        const listeners=state.events[key]??=[]
        if(!listeners.some(t=>t.uid===tr.uid))listeners.push(tr)
      }
      break
    }
    case 3609:return fire(level,testCollision(level,r)?g:r[71])
    case 3618:
      if(!g)return
      for(const col of level._getUniqueGroupColliders(g)||[]){
        col.activated=false
        delete col._activatedByPlayer
      }
      for(const tr of level._timeWarpTriggers)if(tr.groups.includes(g)){
        level._timeWarpTouchActivated.delete(tr.uid)
        if(state.positions)delete state.positions[tr.uid]
      }
      break
    case 3641:return persist(level,state,r)
  }
}
function followGroups(level,state,dt){
  const s=level._scene
  const dirty=new Set()
  for(const k in state.follows){
    const f=state.follows[k]
    if(!has(level,+k)||(!f.player&&!f.cam&&!has(level,f.group)))continue
    const p=f.player===2?s._state2:s._state
    const center=f.cam?{cx:s._cameraX,cy:screenHeight-s._cameraY}:
      f.player?{cx:s._playerWorldX,cy:b(p.y)}:level._getGroupCenter(f.group)
    const {cx,cy}=level._getGroupCenter(+k)
    const t=f.remaining>0?Math.min(dt,f.remaining):dt
    const off=level._groupOffsets[k]??={x:0,y:0}
    const dx=f.yOnly?0:center.cx-cx,dy=f.xOnly?0:center.cy-cy
    const rate=Math.min(f.rate,f.cap/Math.max(0.001,Math.hypot(dx,dy)),1/t)
    const blend=1-(1-f.accel)**(t*60)
    f.vx+=(dx*rate-f.vx)*blend
    f.vy+=(dy*rate-f.vy)*blend
    off.x+=f.vx*t
    off.y+=f.vy*t
    dirty.add(+k)
    if(f.remaining>0&&(f.remaining-=t)<=0)delete state.follows[k]
  }
  if(dirty.size)level._applyGroupTransforms(dirty)
}
function blocks(level,state) {
  const s=level._scene
  for(const tr of level._wdPassive){
    const r=tr.raw,off=level._getCombinedGroupOffset(tr)
    const x=tr.x+off.x,y=tr.y-off.y
    const enabled=valid(level,tr)
    if(tr.effectId===1615) {
      let label=level._wdCounters?.get(tr.uid)
      if(!enabled||Math.abs(x-s._cameraX-screenWidth/2)>screenWidth){
        label?.setVisible(false)
        continue
      }
      if(!label){
        level._wdCounters??=new Map()
        label=s.add.bitmapText(0,0,'bigFont','',Math.max(8,Math.min(200,36*tr.scale))).setOrigin(.5).setDepth(12)
        level._wdCounters.set(tr.uid,label)
      }
      const text=+r[466]?Number(state.timers?.[+r[80]]?.value||0).toFixed(Math.min(6,Math.max(0,+r[391]||0))):String(level._itemCounts[+r[80]]||0)
      if(text!==label.text)label.setText(text)
      label.setVisible(true).setPosition(x-s._cameraX,b(y)+s._cameraY)
      continue
    }
    const states=state.contacts??={}
    const touching=enabled&&hit(s,x,y,tr.halfX,tr.halfY,!!+r[200])
    if(touching!==!!states[tr.uid]){
      states[tr.uid]=touching
      if(enabled)fire(level,touching?r[51]:r[71])
    }
  }
}
export function stepAdvanced(level,state,dt){
  if(dt>0){
    if(state.events)events(level,state)
    if(state.follows)followGroups(level,state,dt)
    if(level._wdPassive?.length)blocks(level,state)
  }
  if(state.hideAttempts)level._scene._attemptsLabel?.setVisible(false)
  if(!state.edges&&state.free==null)return false
  const s=level._scene,v=state.values,z=s.cameras.main.zoom||1
  const hw=screenWidth/2,hh=screenHeight/2
  if(state.free){
    const player=b(s._state.y)+s._cameraY-hh
    const margin=hh*(1-state.padding*2)/z
    const y=Math.min(player+margin,Math.max(player-margin,v.freeY||0))
    v.freeY=(v.freeY||0)+(y-(v.freeY||0))*(state.smooth?1-Math.exp(-dt/state.smooth):1)
  }else v.freeY=0
  let x=(v.x||0)+(v.staticX||0),y=(v.y||0)+(v.staticY||0)+v.freeY
  const startX=x,startY=y
  for(const edge of [2,3,1,4]){
    const g=state.edges?.[edge]
    if(!has(level,g))continue
    const {cx,cy}=level._getGroupCenter(g)
    if(edge===1)x=Math.max(x,cx-s._cameraX-hw+hw/z)
    if(edge===2)x=Math.min(x,cx-s._cameraX-hw-hw/z)
    if(edge===3)y=Math.max(y,cy+s._cameraY-hh+hh/z)
    if(edge===4)y=Math.min(y,cy+s._cameraY-hh-hh/z)
  }
  v.edgeX=x-startX;v.edgeY=y-startY
  return true
}
export function resetAdvanced(level,state){
  if(state?.hideGround)ground(level,false)
  if(state?.hideAttempts)level._scene._attemptsLabel?.setVisible(true)
  level._wdCounters?.forEach(label=>label.destroy())
  level._wdCounters?.clear()
  const timers={}
  for(const k in level._wdKeep?.timers)if(state?.timers?.[k])timers[k]=state.timers[k]
  return Object.keys(timers).length?timers:null
}
