import test from 'node:test'
import assert from 'node:assert/strict'
import { logic, stepLogic } from '../assets/scripts/platform/logic.mjs'
import { runAdvanced, stepAdvanced, resetAdvanced } from '../assets/scripts/platform/advanced.mjs'

function fixture() {
  const fired = []
  const level = {
    _wdEffects: {}, _scene: {},
    _isTriggerToggledOff:()=>false, _isTriggerSaveObjectLive:()=>true,
    _queueSpawnTrigger: t => fired.push(t.targetGroup),
  }
  const run = (effectId, uid, raw, extra) =>
    logic(level, { effectId, uid, raw, ...extra }, level._wdEffects)
  const tick = dt => stepLogic(level, level._wdEffects, dt)
  return { level, fired, run, tick }
}

test('time events and stop groups preserve crossing order across clocks and frame rates', () => {
  for (const fps of [1, 30, 60, 120, 144, 240]) {
    const { level, fired, run, tick } = fixture()
    run(3614, 1, { 80:1, 474:1, 473:1, 51:5 })
    run(3614, 2, { 80:2, 467:1.5, 470:-2, 474:1, 473:0, 51:4 })
    run(3615, 3, { 80:1, 473:.7, 51:3 })
    run(3615, 4, { 80:2, 473:.5, 51:2 })
    run(3615, 5, { 80:1, 473:.25, 51:1 })
    run(3615, 6, { 80:2, 473:-.1, 51:99 })
    for (let n = 0; n < fps; n++) tick(1/fps)
    assert.deepEqual(fired, [1, 2, 3, 4, 5], fps + ' FPS')
    assert.equal(level._wdEffects.timers[1].value, 1)
    assert.equal(level._wdEffects.timers[2].value, 0)
    tick(2)
    assert.deepEqual(fired, [1, 2, 3, 4, 5])
  }
})

test('remapped listeners with one UID remain independent across checkpoints and Stop', () => {
  const { level, fired, run, tick } = fixture()
  for (const key of [1, 2]) {
    run(3614, 1, { 80:key })
    run(3615, 4, { 80:key, 473:1, 51:100+key }, { controlId:key })
  }
  tick(.25)
  const saved = structuredClone(level._wdEffects)
  level._wdTimerControl(1, true, 0)
  tick(1)
  assert.deepEqual(fired, [102])
  level._wdEffects = saved
  tick(.75)
  assert.deepEqual(fired, [102, 101, 102])
})

test('Item Edit dispatches countdown thresholds once, in order, then clears frame residue', () => {
  const { level, fired, run, tick } = fixture()
  run(3614, 1, { 80:1, 467:3, 470:-1 })
  run(3615, 2, { 80:1, 473:1, 51:20 })
  run(3615, 3, { 80:1, 473:2, 51:10 })
  tick(.01)
  run(3619, 4, { 478:2, 51:1, 479:.5 })
  assert.deepEqual(fired, [10, 20])
  const state = level._wdEffects
  assert.equal(state.timers[1].carry, 0)
  tick(.05)
  runAdvanced(level, { effectId:3641, raw:{ 80:1, 466:1, 491:1, 438:1 } }, state)
  const kept = resetAdvanced(level, state)
  assert.equal(kept[1].value, 0)
  assert.equal(kept[1].carry, 0)
  assert.deepEqual(fired, [10, 20])
})

test('passive collision zones and followers track player two independently during vertical travel', () => {
  const { level, fired } = fixture()
  const scene = level._scene, state = level._wdEffects
  Object.assign(scene, {
    _state:{ y:150 }, _state2:{ y:150 }, _isDual:true, _playerWorldX:100, _arrowDualX:350,
  })
  Object.assign(level, {
    _wdPassive:[{ effectId:3640, uid:7, raw:{ 51:8, 71:9, 200:1 }, x:350, y:150, halfX:30, halfY:30 }],
    _groupOffsets:{}, _groupSprites:{ 3:[{}] },
    _getCombinedGroupOffset:()=>({x:0,y:0}), _getGroupCenter:()=>({cx:200,cy:150}),
    _applyGroupTransforms() {},
  })
  globalThis.b = y => y
  try {
    runAdvanced(level, { effectId:3016, raw:{ 51:3, 200:1 } }, state)
    stepAdvanced(level, state, 1/60)
    assert.ok(level._groupOffsets[3].x > 0)
    scene._arrowDualX = null
    stepAdvanced(level, state, 1/60)
    assert.deepEqual(fired, [8, 9])
  } finally { delete globalThis.b }
})

test('landing events measure the gravity axis without counting forward travel through an Arrow', () => {
  const { level, fired } = fixture()
  const scene = level._scene, state = level._wdEffects
  scene._state = { y:1600, onGround:false }
  scene._playerWorldX = 100
  runAdvanced(level, { effectId:3604, uid:8, raw:{ 430:'65.66.67.68', 51:20 } }, state)
  state.motion = { vertical:true }
  stepAdvanced(level, state, 1/60)
  scene._state.y -= 200
  scene._state.onGround = true
  stepAdvanced(level, state, 1/60)
  assert.deepEqual(fired, [])
  scene._state.onGround = false
  stepAdvanced(level, state, 1/60)
  scene._playerWorldX -= 40
  scene._state.onGround = true
  stepAdvanced(level, state, 1/60)
  assert.deepEqual(fired, [20])
})
