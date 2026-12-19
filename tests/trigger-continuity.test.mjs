import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { runEffect } from '../assets/scripts/platform/effects.mjs'

const source = readFileSync(new URL('../assets/scripts/core/level.js', import.meta.url), 'utf8')
const Level = runInNewContext(source.slice(source.indexOf('const GD_SPEED_PIXELS_PER_SECOND')), {
  window: {}, allObjects: {}, structuredClone,
  WD: { runEffect, stepEffects() {}, resetEffects(level) { level._wdEffects = null } },
})
const action = (uid, group, targetGroup, x=0) => ({
  uid, x, groups: [group], targetGroup, spawnTriggered: true,
})
function fixture() {
  const fired = []
  const level = Object.assign(Object.create(Level.prototype), {
    _scene: { _state: { y: 60 }, cameras: { main: { zoom: 1, setZoom() {} } } },
    _spawnedColumns: new Set(), _spawnTriggers: [], _moveTriggers: [],
    _toggleTriggers: [], _timeWarpTriggers: [], _groupSprites: {}, _groupColliders: {},
    _startMoveTriggerTween(t) { fired.push(t.targetGroup) },
    _getAllGroupSprites() { return [] },
    _getUniqueGroupColliders(group) { return this._groupColliders[group] ?? [] },
  })
  level.resetSpawnTriggers()
  level.resetTimeWarpTriggers()
  return { level, fired }
}

test('positive Spawn loops survive multiple hits in one tick and stay independent of frame size', () => {
  function advance(steps) {
    const { level, fired } = fixture()
    level._moveTriggers.push(action(1, 1, 7))
    level._spawnTriggers.push({ ...action(2, 1, 1), delay: .002 })
    level._queueSpawnTrigger({ targetGroup: 1 })
    for (const dt of steps) level.stepSpawnTriggers(dt)
    assert.equal(level._activeSpawnDelays.length, 1)
    return fired.length
  }
  assert.equal(advance([.01]), 6)
  assert.equal(advance(Array(10).fill(.001)), 6)
})

test('duplicate zero-delay actions cannot keep a bounded spawn cycle alive across ticks', () => {
  const { level, fired } = fixture()
  for (let i = 1; i <= 128; i++) {
    level._moveTriggers.push(action(i, i, i))
    level._spawnTriggers.push(action(1000 + i, i, i), action(3000 + i, i, i % 128 + 1))
  }
  level._queueSpawnTrigger({targetGroup: 1})
  level.stepSpawnTriggers(1 / 240)
  level.stepSpawnTriggers(1 / 240)
  assert.equal(fired.length, 128)
  assert.equal(level._activeSpawnDelays.length, 0)
})

test('Spawn dispatch interleaves ordered columns and nested delays by due time with stable ties', () => {
  const { level, fired } = fixture()
  level._moveTriggers.push(action(1, 1, 10), action(2, 1, 11, 62.316),
    action(3, 2, 20), action(4, 3, 30), action(5, 4, 40))
  level._spawnTriggers.push({ ...action(6, 1, 3), delay: .04 })
  level._queueSpawnTrigger({ targetGroup: 2, delay: .05 })
  level._queueSpawnTrigger({ targetGroup: 1, spawnOrdered: true })
  level._queueSpawnTrigger({ targetGroup: 4, delay: .05 })
  level.stepSpawnTriggers(.11)
  assert.deepEqual(fired, [10, 30, 20, 40, 11])
})

test('later ordered columns keep the original queue priority on a tie', () => {
  const { level, fired } = fixture()
  level._moveTriggers.push(action(1, 1, 10), action(2, 1, 11, 623.16), action(3, 2, 20))
  level._queueSpawnTrigger({ targetGroup: 1, spawnOrdered: true })
  level._queueSpawnTrigger({ targetGroup: 2, delay: 1 })
  level.stepSpawnTriggers(1)
  assert.deepEqual(fired, [10, 11, 20])
})

test('checkpoint restoration keeps tie priority across ordered, pending and newly queued actions', () => {
  const { level, fired } = fixture()
  level._timeWarpTriggers.push({ uid: 1, x: 10, effectId: 2900, raw: {171:1,172:1,173:2} })
  level._moveTriggers.push(action(2, 1, 10), action(3, 1, 11, 623.16),
    action(4, 2, 20), action(5, 3, 30))
  level.stepArrowChannels(40, 60)
  level._queueSpawnTrigger({ targetGroup: 1, spawnOrdered: true, delay: .5 })
  level._queueSpawnTrigger({ targetGroup: 2, delay: 1.5 })
  level.stepSpawnTriggers(.25)
  const checkpoint = structuredClone(level.saveTimeWarpState())
  level.resetSpawnTriggers()
  level.resetTimeWarpTriggers()
  level.restoreTimeWarpState(checkpoint, 40)
  level._queueSpawnTrigger({ targetGroup: 3, delay: 1.25 })
  level.stepSpawnTriggers(1.25)
  assert.deepEqual(fired, [10, 11, 20, 30])
})

test('two delayed Arrows in one tick still process the intermediate channel at its own due time', () => {
  const { level, fired } = fixture()
  level._scene._playerWorldX = 180
  level._timeWarpTriggers.push(
    { ...action(1, 1), effectId: 2900, raw: {171:1,172:1,173:2} },
    { ...action(2, 2), effectId: 2900, raw: {171:1,172:1,173:0} },
  )
  level._moveTriggers.push({uid:3, x:120, targetGroup:7, _wdChannel:2}, action(4, 3, 8))
  level._spawnTriggers.push({uid:5, x:160, targetGroup:3, _wdChannel:2, delay:.001})
  level.stepArrowChannels(180, 60)
  level._queueSpawnTrigger({targetGroup:1, delay:.001})
  level._queueSpawnTrigger({targetGroup:2, delay:.003})
  level.stepSpawnTriggers(1/240)
  level.stepArrowChannels(180, 60)
  assert.equal(level._wdEffects.motion.channel, 0)
  assert.deepEqual(fired, [7, 8])
})

test('Arrow checkpoints restore collider toggles and unfinished remapped columns without replay', () => {
  const { level, fired } = fixture()
  const collider = {}
  level._groupColliders[9] = [collider]
  level._timeWarpTriggers.push({ uid: 1, x: 10, effectId: 2900, raw: {171:1,172:1,173:2} })
  level._toggleTriggers.push({ uid: 2, x: 20, _wdChannel: 2, targetGroup: 9, activate: false })
  level._spawnTriggers.push({ uid: 3, x: 30, _wdChannel: 2, targetGroup: 1, spawnOrdered: true, remap: {11:12} })
  level._moveTriggers.push(action(4, 1, 10), action(5, 1, 11, 62.316))
  level.stepArrowChannels(40, 60)
  level.stepSpawnTriggers(.07)
  assert.deepEqual(fired, [10])
  assert.equal(collider.disabled, true)
  const saved = structuredClone(level.saveTimeWarpState())
  for (let i=0; i<2; i++) {
    level.resetToggleTriggers()
    level.resetSpawnTriggers()
    level.resetTimeWarpTriggers()
    level.restoreTimeWarpState(saved, 40)
    level.stepArrowChannels(40, 60)
    level.stepSpawnTriggers(.029)
    assert.equal(fired.length, i+1)
    level.stepSpawnTriggers(.001)
    assert.equal(fired.length, i+2)
    assert.equal(fired.at(-1), 12)
    assert.equal(collider.disabled, true)
  }
})

test('a repeatable touch Arrow held at a checkpoint rearms on exit, not on respawn', () => {
  const { level } = fixture()
  let calls = 0
  level._timeWarpTriggers.push({ uid: 1, x: 120, y: 60, effectId: 2900, multiTouch: true, touchTriggered: true })
  level._executeTimeWarpTrigger = () => calls++
  const move = x => {
    level.updateTouchContacts(x, 60)
    level.checkTimeWarpTriggers(x, 60)
  }
  move(120)
  const saved = level.saveTimeWarpState()
  level.resetTimeWarpTriggers()
  level.restoreTimeWarpState(saved, 120)
  move(120)
  assert.equal(calls, 1)
  move(420)
  move(120)
  assert.equal(calls, 2)
})

test('vertical dual Arrows use both player positions and hold contact until both leave', () => {
  const { level, fired } = fixture()
  const s = level._scene
  Object.assign(s, {_isDual: true, _playerWorldX: 100, _arrowDualX: 400, _state2: {y: 300}})
  const arrow = {effectId: 2900, multiTouch: true, touchTriggered: true, y: 300}
  level._timeWarpTriggers.push({...arrow, uid: 1, x: 100}, {...arrow, uid: 2, x: 400})
  level._executeTimeWarpTrigger = t => fired.push(t.uid)
  const move = x => {
    s._arrowDualX = x
    level.updateTouchContacts(100, 60, 300)
    level.checkTimeWarpTriggers(100, 60, 300)
  }
  move(400)
  move(400)
  assert.deepEqual(fired, [2])
  move(700)
  move(400)
  assert.deepEqual(fired, [2, 2])
})

test('touch and collision block checks respect P2 size when dual players share Y but split X', () => {
  const { level, fired } = fixture()
  const s = level._scene
  Object.assign(s, {_isDual: true, _playerWorldX: 100, _arrowDualX: 400, _state2: {y: 60, isMini: true}})
  level._moveTriggers.push({uid: 1, touchTriggered: true, x: 455, y: 60, targetGroup: 7})
  level._collisionBlocks = [{blockId: 17, x: 455, y: 60, half: 30}]
  level._getCombinedGroupOffset = (_, scratch) => {scratch.x = scratch.y = 0}
  level.checkTouchMoveTriggers(s._arrowDualX, 60)
  assert.deepEqual(fired, [])
  assert.equal(level._collisionBlocksTouch(0, 17, false, true), false)
  s._state2.isMini = false
  level.checkTouchMoveTriggers(s._arrowDualX, 60)
  assert.deepEqual(fired, [7])
  assert.equal(level._collisionBlocksTouch(0, 17, false, true), true)
  assert.equal(level._collisionBlocksTouch(0, 17, true, false), false)
})
