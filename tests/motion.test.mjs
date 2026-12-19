import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runMotion, motionStep, stepMotion, resetMotion } from '../assets/scripts/platform/motion.mjs'

function scene(...triggers) {
  return {
    _timeWarpTriggers: triggers,
    _scene: {
      _playerWorldX: 100, _state: { y: 60, yVelocity: 0 }, _state2: { y: 60, yVelocity: 0 },
      input: { activePointer: { isDown: false } },
    },
    _wdEffects: { values: {}, transitions: {} },
  }
}

test('reverse and gravity persist through a plain checkpoint and reset per attempt', () => {
  const l = scene()
  runMotion(l, { effectId: 1917, raw: {} }, l._wdEffects)
  runMotion(l, { effectId: 2066, raw: { 148: '0.5', 138: '1' } }, l._wdEffects)
  assert.equal(motionStep(l, 3, 0.25), -3)
  const previous = structuredClone(l._wdEffects)
  assert.equal(previous.motion.gravity1, 0.5)
  assert.equal(previous.motion.gravity2, undefined)
  resetMotion(l, l._wdEffects)
  assert.equal(motionStep(l, 3, 0.25), 3)
  l._wdEffects = previous
  assert.equal(motionStep(l, 3, 0.25), -3)
})

test('force blocks require overlap, respect toggles and do not stack matching force IDs', () => {
  const a = { uid: 1, x: 100, y: 60, effectId: 2069, raw: { 149: '2', 527: '5' } }
  const b = { uid: 2, x: 100, y: 60, effectId: 3645, raw: { 149: '1', 527: '5' } }
  const l = scene(a, b)
  const s = l._scene
  motionStep(l, 1, 0.5)
  assert.equal(s._state.yVelocity, 1)
  s._state.y = 180
  motionStep(l, 1, 0.5)
  assert.equal(s._state.yVelocity, 1)
  s._state.y = 60
  l._isTriggerToggledOff = t => t.uid === 1
  motionStep(l, 1, 0.5)
  assert.equal(s._state.yVelocity, 1.5)
  s._state.isWave = true
  motionStep(l, 1, 0.5)
  assert.equal(s._state.yVelocity, 1.5)
})

test('vertical dual players contact force and touch volumes in their own cells', () => {
  const l = scene(
    {uid:1, x:100, y:60, effectId:2069, raw:{6:90,149:2}},
    {uid:2, x:680, y:60, effectId:2069, raw:{6:90,149:8}},
    {uid:3, x:680, y:60, effectId:3643, raw:{51:10,445:1,444:1}},
    {uid:4, x:610, y:60, effectId:3645, groups:[1], raw:{6:90,149:4,527:1}},
  )
  const s = l._scene, calls = []
  l._getCombinedGroupOffset = () => ({x:70,y:0})
  l._queueSpawnTrigger = t => calls.push(t.targetGroup)
  l._wdEffects.motion = { vertical:true }
  s._isDual = true
  s._arrowDualX = 680
  s._state.upKeyDown = s._state2.upKeyDown = true
  motionStep(l,1,.5)
  assert.deepEqual([s._state.yVelocity,s._state2.yVelocity], [1,6])
  assert.deepEqual([s._state.upKeyDown,s._state2.upKeyDown], [true,false])
  assert.deepEqual(calls,[10])
})

test('a touch can claim a jump and queue its group just once', () => {
  const l = scene({ uid: 4, x: 100, y: 60, effectId: 3643, raw: { 51: '75', 444: '1', 445: '1' } })
  const calls = []
  l._queueSpawnTrigger = (trigger) => calls.push(trigger)
  motionStep(l, 0, 0)
  assert.equal(calls.length, 0)
  l._scene._state.upKeyDown = true
  motionStep(l, 0, 0)
  assert.equal(l._scene._state.upKeyDown, false)
  l._scene._state.upKeyDown = true
  motionStep(l, 0, 0)
  assert.deepEqual(calls, [{ targetGroup: 75, delay: 0 }])
})

test('stop jump and stop move allow new input after release', () => {
  const l = scene()
  const s = l._scene
  s._state.upKeyDown = s.input.activePointer.isDown = true
  s._tower = { right: true, speed: 1 }
  runMotion(l, { effectId: 1932, raw: { 540: 1, 541: 1 } }, l._wdEffects)
  assert.equal(s._state.upKeyDown, false)
  stepMotion(l, l._wdEffects)
  assert.equal(motionStep(l, 3, 0.25), 0)
  assert.equal(l._wdEffects.motion.block1, true)
  s.input.activePointer.isDown = s._tower.right = false
  stepMotion(l, l._wdEffects)
  assert.equal(motionStep(l, 3, 0.25), 3)
  assert.equal(l._wdEffects.motion.block1, false)
})

test('player control flags suppress only the targeted input, not automatic scrolling', () => {
  const l = scene()
  const s = l._scene
  s._isDual = true
  s._state.upKeyDown = s._state2.upKeyDown = true
  l._wdEffects.disable1 = true
  assert.equal(motionStep(l, 3, 0.25), 3)
  assert.equal(s._state.upKeyDown, false)
  assert.equal(s._state2.upKeyDown, true)
  s._tower = { speed: 1 }
  assert.equal(motionStep(l, 3, 0.25), 0)
  l._wdEffects.disable1 = false
  l._wdEffects.disable2 = true
  s._state.upKeyDown = true
  assert.equal(motionStep(l, 3, 0.25), 3)
  assert.equal(s._state.upKeyDown, true)
  assert.equal(s._state2.upKeyDown, false)
})
