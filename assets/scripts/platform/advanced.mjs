// Stateless descriptors may be shared. Only serializable data goes into a practice checkpoint.
const follow = {51:'Moving group',71:'Follow group',138:'Player 1',200:'Player 2',428:'Camera',
  298:'Speed',300:'Acceleration',306:'Only X',307:'Only Y',361:'Maximum speed'}
const collision = {51:'On group',71:'Off group',138:'Player 1',200:'Player 2'}
export const advancedFields = {
  1615:{80:'Item ID',466:'Show timer',390:'Special (-1 time, -2 points, -3 attempts)',389:'Seconds only',391:'Decimal places'},
  2062:{164:'Edge (1 left, 2 right, 3 top, 4 bottom)'},
  2899:{161:'Hide ground',162:'Hide player 1',163:'Hide player 2',165:'Disable P1 input',199:'Disable P2 input',532:'Hide attempts'},
  2925:{111:'Free mode',112:'Edit free camera',113:'Easing',114:'Padding'},
  3016:follow,3660:{...follow,564:'Direction in degrees'},3661:follow,
  3604:{430:'Event IDs separated by dots',447:'Material ID',525:'Player ID (0 either, 1 or 2)'},
  3609:{...collision,80:'Block A',95:'Block B'},
  3618:{51:'Group to rearm'},3640:collision,3655:collision,
  3641:{80:'Item ID',466:'Timer',491:'Persistent',438:'Reset value'},
  3642:{498:'Beats per minute',500:'Beats per bar',501:'Gameplay speed',102:'Disable guide'},
}
// Unlike position triggers these objects exist before the player reaches their X.
export const passiveTriggers = new Set([1615,3640,3655])
const id = n => Number.isSafeInteger(+n) && +n>0 && +n<1000000 ? +n : 0
const fire = (level,g,inheritedRemap) => { if(id(g)) level._queueSpawnTrigger({targetGroup:+g,delay:0,inheritedRemap}) }
const has = (level,g) => !!g && (level._wdGuides?.has(g)||level._groupSprites?.[g]?.length)
const valid = (level,tr) => level._isTriggerSaveObjectLive(tr.uid) && !level._isTriggerToggledOff(tr)
const playerX = (s,second) => second ? s._arrowDualX??s._playerWorldX : s._playerWorldX
function hit(s, x, y, w, h, second=false) {
  if(second&&!s._isDual)return false
  const p=second?s._state2:s._state
  const half=p?.isMini?18:29
  return p&&!p.isDead&&Math.abs(playerX(s,second)-x)<w+half&&Math.abs(p.y-y)<h+half
}
function testCollision(level,r){
  return level._collisionBlocksTouch(+r[80],+r[95],+r[138]===1,+r[200]===1)
}
const orbs={36:34,141:35,1333:36,84:37,1022:38,1330:39,1594:40,1704:41,1751:42,3004:43,3644:44}
const pads={35:45,140:46,1332:47,67:48,3005:49}
function record(state,code,player,material=0){
  if(state?.events?.[code]) (state.pendingEvents??=[]).push({code,player,material})
}
// Physical contacts can begin and end between render frames. Queue their
// IDs in serializable state, without retaining a player or collider.
function pushEvent(code,p,material=0,objectId=0){
  const state=this._wdEffects,player=p===this._scene._state2?2:1
  record(state,code,player,code===7||code===9?0:material)
  if(code===8)record(state,orbs[objectId],player,material)
  if(code===9)record(state,pads[objectId],player)
}
function inputs(s,state,second=false){
  const p=second?s._state2:s._state
  const vertical=!!state.motion?.vertical
  const mode=p.isSwing?33:p.isSpider?32:p.isRobot?31:p.isWave?30:p.isUfo?29:p.isBall?28:p.isFlying?27:26
  return {jump:!!p.upKeyDown,ground:!!p.onGround,gravity:!!p.gravityFlipped,vy:p.yVelocity||0,
    mini:!!p.isMini,dual:!!s._isDual,mode,boost:!!p.isJumping,dash:!!p.isDashing,
    mirror:!!p.mirrored,vertical,height:(vertical?playerX(s,second):p.y)||0,material:p._wdMaterial||0,
    left:!!(s._tower?.left||globalThis.window?.kbDirectionDown?.('left')),
    right:!!(s._tower?.right||globalThis.window?.kbDirectionDown?.('right'))}
}
function detect(state,now,prev,player){
  if(!prev)return
  const emit=(code,material=now.material)=>record(state,code,player,material)
  if(!(player===1?state.disable1:state.disable2)){
    if(now.jump!==prev.jump)emit(now.jump?69:70)
    if(now.left!==prev.left)emit(now.left?71:72)
    if(now.right!==prev.right)emit(now.right?73:74)
    if(now.jump!==prev.jump){
      if(now.mode===27)emit(now.jump?16:17)
      if(now.mode===30)emit(now.jump?21:22)
      if(now.mode===29&&now.jump&&now.boost)emit(15)
    }
  }
  if(now.mode!==prev.mode)emit(now.mode,0)
  if(now.mini!==prev.mini)emit(now.mini?56:55,0)
  if(now.dual!==prev.dual&&player===1)emit(now.dual?57:58,0)
  if(now.mirror!==prev.mirror)emit(now.mirror?53:54,0)
  if(now.dash!==prev.dash)emit(now.dash?23:24)
  if(now.gravity!==prev.gravity){
    emit(now.gravity?10:11)
    if(now.mode===32)emit(18)
    if(now.mode===28)emit(19)
    if(now.mode===33)emit(20)
  }
  if(now.mode===31&&now.boost!==prev.boost)emit(now.boost?13:14)
  const jump=prev.ground&&!now.ground&&now.jump
  if(jump&&now.mode===26)emit(12)
  now.jumped=jump||!prev.ground&&prev.jumped
  const speed=now.vy*(now.gravity?1:-1)
  const falling=speed>14?78:speed>7?77:speed>2?76:0
  if(falling&&prev.falling!==falling)emit(falling)
  now.falling=falling
  // Count distance along gravity only. Crossing an Arrow must not subtract
  // one axis from the other or count forward travel as a fall.
  const sameAxis=now.vertical===prev.vertical&&now.gravity===prev.gravity
  now.drop=sameAxis?(!prev.ground?prev.drop||0:0)
    +Math.max(0,(now.height-prev.height)*(now.gravity?1:-1))*.5:0
  if(!prev.ground&&now.ground){
    const impact=sameAxis?Math.abs(prev.vy):0
    if(impact>1)emit(impact>14?5:impact>8?4:impact>4?3:now.jumped?2:1)
    if(now.drop>11.75)emit(now.drop>454?68:now.drop>304?67:now.drop>154?66:65)
  }
}
function events(level,state){
  const s=level._scene,now=inputs(s,state)
  detect(state,now,state.inputs,1)
  state.inputs=now
  if(s._isDual&&s._state2){
    const second=inputs(s,state,true)
    detect(state,second,state.inputs2,2)
    state.inputs2=second
  }else state.inputs2=null
  const batch=state.pendingEvents
  if(!batch?.length)return
  const fired=new Set()
  for(const e of batch.sort((a,b)=>a.code-b.code)){
    for(const tr of state.events[e.code]){
      if(fired.has(tr)||(+tr.raw[447]||0)!==e.material||(+tr.raw[525]&&+tr.raw[525]!==e.player)||!valid(level,tr))continue
      fired.add(tr)
      fire(level,tr.raw[51],tr.inheritedRemap)
    }
  }
  batch.length=0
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
    if(+r[466]) {
      const clock=state.timers?.[key]
      if(clock)clock.value=clock.carry=0
    }
    else {
      level._itemCounts[key]=0
      level._checkCountTriggers?.(key,level._scene._colorManager)
    }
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
      level._wdPushEvent=pushEvent
      state.inputs??=inputs(s,state)
      if(s._isDual&&s._state2)state.inputs2??=inputs(s,state,true)
      state.events??={}
      for(const key of new Set(String(r[430]||'').split('.').map(id).filter(Boolean).slice(0,128))){
        const listeners=state.events[key]??=[]
        if(!listeners.some(t=>t.uid===tr.uid&&+t.raw[51]===g&&JSON.stringify(t.inheritedRemap)===JSON.stringify(tr.inheritedRemap)))listeners.push(tr)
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
        if(state.sequenceTimes)delete state.sequenceTimes[tr.uid]
      }
      break
    case 3641:return persist(level,state,r)
  }
}
function followGroups(level,state,dt){
  const s=level._scene
  let dirty
  for(const k in state.follows){
    const f=state.follows[k]
    if(!has(level,+k)||(!f.player&&!f.cam&&!has(level,f.group)))continue
    const p=f.player===2?s._state2:s._state
    if(f.player===2&&(!s._isDual||!p||p.isDead))continue
    const center=f.cam?{cx:s._cameraX,cy:screenHeight-s._cameraY}:
      f.player?{cx:playerX(s,f.player===2),cy:b(p.y)}:level._getGroupCenter(f.group)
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
    dirty??=new Set()
    dirty.add(+k)
    if(f.remaining>0&&(f.remaining-=t)<=0)delete state.follows[k]
  }
  if(dirty)level._applyGroupTransforms(dirty)
}
function counterText(level,state,r){
  const s=level._scene
  const special=+r[390]||+r[80]
  if(special===-2)return String(state.points??s._points??0)
  if(special===-3)return String(s._levelAttempts??s._attempts??0)
  if(special!==-1&&!+r[466])return String(level._itemCounts[+r[80]]||0)
  const seconds=special===-1?s._playTime??state.elapsed:state.timers?.[+r[80]]?.value
  const precision=Math.trunc(Math.min(6,Math.max(0,+r[391]||0)))
  const value=Number(seconds||0)
  if(+r[389]||Math.abs(value)<60)return value.toFixed(precision)
  // Round once so the minute carries over when e.g. 119.98 is displayed at 1 decimal.
  const total=Number(Math.abs(value).toFixed(precision))
  const fraction=(total%60).toFixed(precision).padStart(precision?3+precision:2,'0')
  return (value<0?'-':'')+Math.floor(total/60)+':'+fraction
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
      const text=counterText(level,state,r)
      if(text!==label.text)label.setText(text)
      label.setVisible(true).setPosition(x-s._cameraX,b(y)+s._cameraY)
      continue
    }
    const states=state.contacts??={}
    const touching=!!(enabled&&((!+r[200]||+r[138])&&hit(s,x,y,tr.halfX,tr.halfY)||
      +r[200]&&hit(s,x,y,tr.halfX,tr.halfY,true)))
    if(touching!==!!states[tr.uid]){
      states[tr.uid]=touching
      if(enabled)fire(level,touching?r[51]:r[71])
    }
  }
}
export function stepAdvanced(level,state,dt){
  if(state.events&&!level._wdPushEvent)level._wdPushEvent=pushEvent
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
  level._wdPushEvent=null
  if(state?.hideGround)ground(level,false)
  if(state?.hideAttempts)level._scene._attemptsLabel?.setVisible(true)
  level._wdCounters?.forEach(label=>label.destroy())
  level._wdCounters?.clear()
  const timers={}
  for(const k in level._wdKeep?.timers)if(state?.timers?.[k])timers[k]=state.timers[k]
  return Object.keys(timers).length?timers:null
}
