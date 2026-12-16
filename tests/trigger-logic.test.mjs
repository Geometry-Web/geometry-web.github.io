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
  for (let i=0;i<4;i++) activate(3607,{435:'1.2.0.1.8.1'})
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
