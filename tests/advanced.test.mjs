import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runAdvanced, stepAdvanced, resetCounts, resetAdvanced } from '../assets/scripts/platform/advanced.mjs'
import { extraTriggers, passiveTriggers } from '../assets/scripts/platform/effects.mjs'

function fixture() {
  const state={values:{}}, fired=[]
  const scene={_state:{onGround:true,y:100},_playerWorldX:100}
  const level={_scene:scene,_wdEffects:state,_itemCounts:{},_groupOffsets:{},_groupSprites:{1:[{}],2:[{}]},
    _getGroupCenter:n=>({cx:n*60,cy:100}),_getCombinedGroupOffset:()=>({x:0,y:0}),
    _applyGroupTransforms:groups=>level.changed=[...groups],
    _isTriggerSaveObjectLive:()=>true,_isTriggerToggledOff:()=>false,
    _queueSpawnTrigger:({targetGroup})=>fired.push(targetGroup)}
  return {state,scene,level,fired,run:(effectId,raw)=>runAdvanced(level,{uid:10,effectId,raw},state),
    frame:()=>stepAdvanced(level,state,1/60)}
}

test('an overlap fires the enter and exit groups once, independent of the X scheduler',()=>{
  const {level,scene,fired,frame}=fixture()
  assert.equal(extraTriggers.has(3640),false)
  assert.equal(passiveTriggers.has(3640),true)
  assert.equal(extraTriggers.has(3032),false)
  level._wdPassive=[{effectId:3640,uid:10,raw:{51:20,71:21},x:100,y:100,halfX:30,halfY:30}]
  frame();frame()
  scene._state.y=201
  frame();frame()
  assert.deepEqual(fired,[20,21])
})
test('instant collision picks the correct spawn group and reset rearms group members',()=>{
  const {run,fired,level}=fixture()
  level._collisionBlocksTouch=(a,b)=>a===1&&b===3
  run(3609,{80:1,95:3,51:50,71:51})
  run(3609,{80:1,95:2,51:50,71:51})
  assert.deepEqual(fired,[50,51])
  const item={activated:true,_activatedByPlayer:{main:true}}
  level._getUniqueGroupColliders=()=>[item]
  level._timeWarpTriggers=[{uid:1,groups:[5]},{uid:2,groups:[8]}]
  level._timeWarpTouchActivated=new Set([1,2])
  run(3618,{51:5})
  assert.deepEqual(item,{activated:false})
  assert.deepEqual([...level._timeWarpTouchActivated],[2])
})
test('event listeners are deduplicated and fire on edges',()=>{
  globalThis.window={}
  const {state,scene,fired,frame,run}=fixture()
  for(let i=0;i<2;i++)run(3604,{430:'69.70.10',51:7})
  scene._state.upKeyDown=true
  frame();frame()
  scene._state.upKeyDown=false
  frame()
  scene._state.gravityFlipped=true
  frame()
  assert.deepEqual(fired,[7,7,7])
  assert.deepEqual(structuredClone(state),state)
})
test('Tower orb and pad events preserve contact order and trigger each listener once per tick',()=>{
  const {state,level,scene,fired,frame}=fixture()
  const listen=(uid,codes,target,material=0)=>runAdvanced(level,{effectId:3604,uid,raw:{430:codes,51:target,447:material}},state)
  listen(1,'34.35.36.8',20)
  listen(2,'45.46.47',30)
  listen(3,'7',10)
  listen(4,'36',40,2)
  level._wdPushEvent(7,scene._state,0,36)
  level._wdPushEvent(8,scene._state,0,36)
  level._wdPushEvent(9,scene._state,0,140)
  frame();frame()
  assert.deepEqual(fired,[10,20,30])
  level._wdPushEvent(8,scene._state,2,1333)
  frame()
  assert.deepEqual(fired,[10,20,30,40])
  resetAdvanced(level,state)
  assert.equal(level._wdPushEvent,null)
})
test('material and player filters match landings and ignore inactive dual players',()=>{
  const {scene,level,state,fired,frame}=fixture()
  scene._isDual=true
  scene._state2={onGround:false,y:180,yVelocity:-9}
  runAdvanced(level,{effectId:3604,uid:1,raw:{430:'2.3.4.5',51:6,447:1,525:2}},state)
  runAdvanced(level,{effectId:3604,uid:2,raw:{430:'2.3.4.5',51:7,525:2}},state)
  runAdvanced(level,{effectId:3604,uid:3,raw:{430:'2.3.4.5',51:8,447:1,525:1}},state)
  Object.assign(scene._state2,{onGround:true,y:100,yVelocity:0,_wdMaterial:1})
  frame()
  scene._isDual=false
  scene._state2.onGround=false
  frame()
  scene._state2.onGround=true
  frame()
  assert.deepEqual(fired,[6])
})
test('portal, thrust, dash and gravity-switch events fire on transitions',()=>{
  const {scene,level,state,fired,frame}=fixture()
  for(const code of [16,17,19,23,24,27,28])runAdvanced(level,{effectId:3604,uid:code,raw:{430:String(code),51:code}},state)
  scene._state.isFlying=true;frame()
  scene._state.upKeyDown=true;frame();frame()
  scene._state.upKeyDown=false;frame()
  Object.assign(scene._state,{isFlying:false,isBall:true})
  frame()
  Object.assign(scene._state,{gravityFlipped:true,isDashing:true})
  frame();frame()
  scene._state.isDashing=false;frame()
  assert.deepEqual(fired,[27,16,17,28,19,23,24])
})
test('Tower special counters render level time, elapsed seconds, points and attempts',()=>{
  const {scene,level,state,frame}=fixture()
  globalThis.screenWidth=900
  globalThis.b=v=>v
  scene._cameraX=scene._cameraY=0
  scene._levelAttempts=2
  scene._playTime=119.98
  state.points=43
  state.timers={6:{value:83.025}}
  scene.add={bitmapText:()=>({
    setOrigin(){return this},setDepth(){return this},setText(s){this.text=s},
    setVisible(){return this},setPosition(){return this},
  })}
  level._wdPassive=[{390:-1,391:1},{390:-2},{390:-3},{80:6,466:1,391:2,389:1}].map((raw,uid)=>({
    uid,raw,effectId:1615,x:30,y:45,scale:1,
  }))
  frame()
  assert.deepEqual([...level._wdCounters.values()].map(label=>label.text),['2:00.0','43','2','83.03'])
})
test('only explicitly persistent timers and items survive an attempt',()=>{
  const {level,state,run}=fixture()
  level._itemCounts={1:8,2:7}
  state.timers={3:{value:45},4:{value:32}}
  run(3641,{80:1,491:1})
  run(3641,{80:3,466:1,491:1})
  assert.deepEqual(resetCounts(level),{1:8})
  assert.deepEqual(resetAdvanced(level,state),{3:{value:45}})
  run(3641,{80:1,491:0,438:1})
  assert.equal(level._itemCounts[1],0)
  assert.deepEqual(resetCounts(level),{})
})
test('advanced follow moves toward the group and updates colliders, then ends',()=>{
  const {level,state,run,frame}=fixture()
  run(3016,{51:1,71:2,298:2,10:0.015})
  frame()
  assert.ok(level._groupOffsets[1].x>0)
  assert.deepEqual(level.changed,[1])
  assert.deepEqual(state.follows,{})
})
test('camera edges clamp to moving groups and can be released',()=>{
  const {scene,state,run,frame}=fixture()
  globalThis.screenWidth=900
  globalThis.screenHeight=500
  scene._cameraX=0
  scene._cameraY=0
  scene.cameras={main:{zoom:1}}
  run(2062,{51:1,164:1})
  frame()
  assert.equal(state.values.edgeX,60)
  run(2062,{51:0,164:1})
  frame()
  assert.equal(state.values.edgeX,0)
})
