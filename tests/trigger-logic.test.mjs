import { test } from 'node:test'
import assert from 'node:assert/strict'
import { logic, groupScale, stepLogic } from '../assets/scripts/platform/logic.mjs'

function fixture() {
  const groups = [], changes = [], state = {}
  const level = {
    _wdEffects: state,
    _itemCounts: {},
    _scene: {},
    _queueSpawnTrigger: ({targetGroup}) => groups.push(targetGroup),
    _getGroupCenter: k => ({cx:k*30,cy:15}),
    _applyGroupTransforms: ids => changes.push(...ids),
    _checkCountTriggers: k => changes.push(k),
  }
  return {level, groups, changes, state,
    activate: (effectId, raw) => logic(level, {effectId, raw, uid:effectId}, state),
    tick: dt => stepLogic(level, state, dt),
  }
}

test('Sequence loops by repetition count and ignores invalid pairs', () => {
  const {groups, activate} = fixture()
  for (let i=0;i<4;i++) activate(3607,{435:'1.2.0.1.8.1',436:1})
  activate(2068,{152:'4.3'})
  activate(1912,{10:0,51:15,71:9})
  assert.deepEqual(groups,[1,1,8,1,4,9])
})

test('Countdown crosses event and stop thresholds once, respecting pause', () => {
  const {groups, state, activate, tick} = fixture()
  activate(3614,{80:4,467:2,470:-1,471:1,473:0,474:1,51:6})
  activate(3615,{80:4,473:1,51:8})
  tick(3)
  assert.equal(state.timers[4].value,2)
  activate(3617,{80:4,472:2})
  tick(1.1)
  tick(1.1)
  tick(3)
  assert.deepEqual(groups,[8,6])
  assert.equal(state.timers[4].value,0)
})

test('Scaling applies progressively, uses center group and composes inverse scale', () => {
  const {level, changes, activate, tick} = fixture()
  activate(2067,{51:1,71:2,150:3,151:2,10:2})
  tick(1)
  const halfway = groupScale(level,[1])
  assert.equal(halfway.cx,60)
  assert.equal(halfway.x,2)
  assert.equal(halfway.y,1.5)
  tick(1)
  tick(1)
  assert.deepEqual(changes,[1,1])
  activate(2067,{51:1,150:3,151:2,153:1,154:1})
  tick(0)
  assert.equal(groupScale(level,[1]).x,1)
  assert.equal(groupScale(level,[1]).y,1)
})

test('Item math updates counts and comparisons queue their matching group', () => {
  const {level, groups, changes, activate} = fixture()
  level._itemCounts={1:2,2:6}
  activate(3619,{80:1,95:2,51:3,481:1,482:3,479:2})
  assert.equal(level._itemCounts[3],16)
  assert.deepEqual(changes,[3])
  activate(3620,{80:3,95:2,482:1,51:15,71:16})
  activate(3620,{80:3,95:2,482:0,51:15,71:16})
  assert.deepEqual(groups,[15,16])
})

test('Sequence stops, repeats last, obeys cooldown and rewinds after inactivity',()=>{
  const {groups,activate,tick}=fixture()
  const sequence={435:'7.1.8.1',437:.25,438:1}
  activate(3607,sequence)
  activate(3607,sequence)
  tick(.25)
  activate(3607,sequence)
  tick(.25)
  activate(3607,sequence)
  assert.deepEqual(groups,[7,8])
  tick(1)
  activate(3607,{...sequence,439:1})
  tick(3)
  for(let i=0;i<3;i++)activate(3607,{435:sequence[435],436:2,438:2})
  assert.deepEqual(groups,[7,8,8,7,8,8])
})

test('The Sewers comparisons use literal requirements and per-level attempts',()=>{
  const {groups,level,activate}=fixture()
  const coins={51:294,71:295,80:2,476:1,479:1,480:3,481:2,482:2,483:28}
  level._itemCounts[2]=27
  activate(3620,coins)
  level._itemCounts[2]=28
  activate(3620,coins)
  level._scene._levelAttempts=1
  level._scene._attempts=81
  activate(3620,{51:90,476:5,479:1,480:3,481:3,482:4,483:1})
  level._scene._playTime=102
  activate(3620,{51:15,71:16,80:1,476:4,479:1,480:3,481:2,482:4,483:100})
  assert.deepEqual(groups,[295,294,90,16])
})

test('Item Edit applies rounding and sign at both stages and can write points',()=>{
  const {state,activate,level}=fixture()
  level._itemCounts[4]=-8
  activate(3619,{51:4,479:-1.4,480:1,485:2,578:1,579:2})
  assert.equal(level._itemCounts[4],6)
  activate(3619,{80:4,476:1,478:3,479:.4,486:3})
  assert.equal(state.points,3)
  activate(3619,{51:5,476:3,478:2,479:.25})
  assert.equal(state.timers[5].value,.75)
  activate(3619,{51:5,476:3,478:4,479:99})
  assert.equal(level._itemCounts[5],undefined)
})

test('Item Compare handles tolerance, literal operands, sign and rounding on each side',()=>{
  const {groups,activate}=fixture()
  for(const op of [0,1,2,3,4,5])activate(3620,{51:1,71:2,479:-3,483:3.15,484:.2,482:op,578:1})
  activate(3620,{51:3,71:4,479:1.2,483:-1.2,485:3,486:2,579:2})
  assert.deepEqual(groups,[1,1,1,1,1,2,3])
})

test('Timer updates speed without replacing value, ignores warp on request and guards zero-rate edges',()=>{
  const {state,activate,tick,groups,level}=fixture()
  level._timeWarp=.5
  activate(3614,{80:2,467:1,470:0,473:1,474:1,51:3})
  tick(1)
  activate(3614,{80:2,467:18,468:1,469:1,470:2,473:1,474:1,51:3})
  tick(.5)
  assert.equal(state.timers[2].value,3)
  assert.deepEqual(groups,[])
  activate(3617,{80:2,472:1})
  activate(3615,{80:2,473:2,51:7})
  activate(3615,{80:2,473:4,51:9})
  activate(3619,{51:2,478:2,479:5})
  tick(.5)
  assert.equal(state.timers[2].value,5)
  assert.deepEqual(groups,[7,9])
})

test('Stop and Time Control pause independently and delayed timers preserve spawn remaps',()=>{
  const {state,level,tick,activate}=fixture()
  const calls=[]
  level._queueSpawnTrigger=tr=>calls.push(tr)
  const inheritedRemap={5:12}
  logic(level,{effectId:3614,uid:4,controlId:6,groups:[2],inheritedRemap,raw:{80:1,51:5,473:1,474:1}},state)
  tick(.1)
  level._wdTimerControl(2,false,1)
  activate(3617,{80:1,472:2})
  tick(2)
  assert.equal(state.timers[1].value,.1)
  level._wdTimerControl(6,true,2)
  tick(2)
  assert.deepEqual(calls,[{targetGroup:5,delay:0,inheritedRemap}])
  level._wdTimerControl(2,false,0)
  assert.equal(state.timers[1],undefined)
})
