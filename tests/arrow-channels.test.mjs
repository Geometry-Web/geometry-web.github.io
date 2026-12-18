import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { extraTriggers, passiveTriggers, runEffect } from '../assets/scripts/platform/effects.mjs'

const source = readFileSync(new URL('../assets/scripts/core/level.js', import.meta.url), 'utf8')
const scope = {
  window: {}, structuredClone,
  Phaser: { GameObjects: { Components: { TransformMatrix: class {} } } },
  WD: {
    extraTriggers, passiveTriggers, runEffect,
    resetEffects(level) { level._wdEffects = null },
    stepEffects() {},
  },
}
runInNewContext(readFileSync(new URL('../assets/scripts/game/allObjects.js', import.meta.url), 'utf8'), scope)
const Level = runInNewContext(source, scope)

function fixture() {
  const fired = []
  const level = Object.assign(Object.create(Level.prototype), {
    _timeWarpTriggers: [], _moveTriggers: [], _spawnTriggers: [],
    _moveTriggerIdx: 0, _spawnTriggerIdx: 0,
    _scene: { _state: { y: 60 }, cameras: { main: { zoom: 1, setZoom() {} } } },
    _startMoveTriggerTween(t) { fired.push(t.uid) },
    _queueSpawnTrigger(t) { fired.push(t.uid) },
  })
  level.resetTimeWarpTriggers()
  const make = (uid, x, y, raw = {}) => ({
    ...level._makeTriggerBase({ _raw: raw, y }, uid), x: x * 2, raw,
  })
  return { level, make, fired }
}

test('Legacy color IDs reach their own channels and effect zero clears a previous transition', () => {
  const { level } = fixture()
  level._colorTriggers = []
  level._enterEffectTriggers = []
  level._enterEffectTriggerIdx = 0
  for (const id of [717,718,22]) level._spawnObject(scope.parseObject('1,'+id+',2,10,3,30,7,28'))
  assert.deepEqual(level._colorTriggers.map(t=>t.index),[2,3])
  level._activeEnterEffect = 4
  level.checkEnterEffectTriggers(20)
  assert.equal(level._activeEnterEffect,0)
})

test('Dash follows all 20 Arrow turns in their actual channel order and resumes at a checkpoint', () => {
  const { level, make, fired } = fixture()
  const packed = readFileSync(new URL('../assets/levels/22.txt', import.meta.url), 'utf8')
  const records = gunzipSync(Buffer.from(packed, 'base64url')).toString().split(';')
  for (const line of records) {
    if (line.startsWith('1,2900,')) level._spawnObject(scope.parseObject(line))
  }
  assert.equal(level._timeWarpTriggers.length, 20)
  level._spawnTriggers.push(make(20, 2265, 75))
  level.resetTimeWarpTriggers()
  const cross = (x, y, channel) => {
    level._scene._playerWorldX = x * 2
    level._scene._state.y = y * 2
    assert.equal(level.stepArrowChannels(x * 2, y * 2), true)
    level.checkSpawnTriggers(x * 2)
    level.checkTimeWarpTriggers(x * 2, y * 2)
    assert.equal(level._wdEffects.motion?.channel ?? 0, channel, `at ${x},${y}`)
  }
  cross(2264, 240, 0)
  assert.deepEqual(fired, [])
  cross(2265, 240, 1)
  assert.deepEqual(fired, [20])
  cross(2265, 136, 1)
  const checkpoint = level.saveTimeWarpState()
  cross(2265, 135, 0)
  level.resetTimeWarpTriggers()
  level.restoreTimeWarpState(checkpoint, 4530)
  cross(2265, 136, 1)
  cross(2265, 135, 0)
  cross(6735, 309, 2)
  cross(6735, 795, 0)
  cross(8247, 873, 3)
  cross(8247, 333, 0)
  cross(16125, 399, 4)
  cross(16125, 765, 5)
  cross(15405, 765, 6)
  cross(15405, 525, 7)
  cross(16005, 525, 8)
  cross(16005, 645, 9)
  cross(15015, 645, 10)
  cross(16365, 645, 0)
  cross(20115, 633, 11)
  cross(20115, 1695, 0)
  cross(22575, 1665, 12)
  cross(21109, 1665, 13)
  cross(22603, 2272, 14)
  cross(21555, 2272, 15)
  assert.deepEqual(fired, [20])
  level.resetTimeWarpTriggers()
  cross(2265, 240, 1)
  assert.deepEqual(fired, [20, 20])
})

test('turns catch up only the active channel, once per trigger, ignoring disabled groups', () => {
  const { level, make, fired } = fixture()
  level._moveTriggers.push(
    make(0, 0, 0), make(1, 60, 80, { 170: 3 }), make(2, 50, 50, { 170: 3 }),
    make(3, 0, 80, { 170: 3, 57: '12' }), make(4, 0, 90, { 170: 3 }),
  )
  level._groupToggledOff = { 12: true }
  level.stepArrowChannels(1000, 0)
  level.checkMoveTriggers(1000)
  assert.deepEqual(fired, [0])
  const motion = level._wdEffects.motion = { channel: 3, vertical: true, reversed: true }
  level.stepArrowChannels(1000, 140)
  assert.deepEqual(fired, [0, 4, 1])
  motion.reversed = false
  level._groupToggledOff[12] = false
  level.stepArrowChannels(1000, 200)
  assert.deepEqual(fired, [0, 4, 1, 2])
})

test('touch accepts either channel zero, spawned triggers stay independent, and plain levels keep their X cursor', () => {
  const { level, make, fired } = fixture()
  assert.equal(level.stepArrowChannels(120, 120), false)
  assert.equal(level._wdEffects, null)
  level._moveTriggers.push(
    make(1, 60, 60, { 11: 1, 170: 2 }), make(2, 60, 60, { 11: 1 }),
    make(3, 60, 60, { 62: 1, 170: 2, 57: '15' }),
  )
  level.resetTimeWarpTriggers()
  level._wdEffects = { motion: { channel: 1 } }
  assert.equal(level.stepArrowChannels(120, 120), true)
  assert.deepEqual(fired, [])
  level.checkTouchMoveTriggers(120, 120)
  assert.deepEqual(fired, [2])
  level._activateSpawnedGroup(15)
  assert.deepEqual(fired, [2, 3])
  level._wdEffects.motion.channel = 0
  level.checkTouchMoveTriggers(120, 120)
  assert.deepEqual(fired, [2, 3, 1])
})

test('a channel-only switch catches up a new timeline without changing travel', () => {
  const { level, make, fired } = fixture()
  level._timeWarpTriggers.push({ ...make(1, 90, 60, { 171: 1, 172: 1, 173: 4, 167: 1 }), effectId: 2900 })
  level._moveTriggers.push(make(2, 90, 90), make(3, 40, 300, { 170: 4 }), make(4, 100, 30, { 170: 4 }))
  level.stepArrowChannels(180, 120)
  assert.equal(level._wdEffects.motion.channel, 4)
  assert.deepEqual(fired, [2, 3])
  level.stepArrowChannels(200, 120)
  assert.deepEqual(fired, [2, 3, 4])
})
