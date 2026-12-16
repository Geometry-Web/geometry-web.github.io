import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../assets/scripts/core/level.js', import.meta.url), 'utf8')
const Level = runInNewContext(source.slice(source.indexOf('const GD_SPEED_PIXELS_PER_SECOND')), {
  window: {}, allObjects: {},
})
const trigger = (uid, x, group, targetGroup) => ({
  uid, x, groups: [group], targetGroup, spawnTriggered: true,
})
function fixture() {
  const fired = []
  const record = t => fired.push(t.uid)
  const level = Object.assign(Object.create(Level.prototype), {
    _spawnedColumns: new Set(), _spawnTriggers: [], _moveTriggers: [], _timeWarpTriggers: [],
    _startMoveTriggerTween: record, _executeTimeWarpTrigger: record,
  })
  level.resetSpawnTriggers()
  return { level, fired }
}

test('Ordered groups preserve the spacing of actions, effects and delayed self-spawns', () => {
  const { level, fired } = fixture()
  level._moveTriggers.push(trigger(1, 90, 45))
  level._timeWarpTriggers.push(trigger(2, 450, 45))
  level._spawnTriggers.push({ ...trigger(3, 786, 45, 45), spawnOrdered: true })
  level._queueSpawnTrigger({ targetGroup: 45, spawnOrdered: true })
  for (let i = 0; i < 120; i++) level.stepSpawnTriggers(1 / 240)
  assert.deepEqual(fired, [1])
  level.stepSpawnTriggers(0.1)
  assert.deepEqual(fired, [1, 2])
  level.stepSpawnTriggers(0.55)
  assert.deepEqual(fired, [1, 2, 1])
  assert.equal(level._activeSpawnDelays.length, 1)
  level.resetSpawnTriggers()
  level.stepSpawnTriggers(1)
  assert.deepEqual(fired, [1, 2, 1])
})

test('A missing effect at the left edge still offsets the remaining ordered actions', () => {
  const { level, fired } = fixture()
  level._sourceLevelObjects = [{ x: 15, _raw: { 57: '28', 62: '1' } }]
  level._moveTriggers.push(trigger(1, 4050, 28))
  level._queueSpawnTrigger({ targetGroup: 28, spawnOrdered: true })
  level.stepSpawnTriggers(6)
  assert.deepEqual(fired, [])
  level.stepSpawnTriggers(0.5)
  assert.deepEqual(fired, [1])
})

test('Zero-delay cycles terminate in one tick and toggles remain live after indexing', () => {
  const { level, fired } = fixture()
  level._moveTriggers.push(trigger(1, 90, 1), trigger(2, 120, 2))
  level._spawnTriggers.push(trigger(3, 90, 1, 2), trigger(4, 120, 2, 1))
  level._queueSpawnTrigger({ targetGroup: 1 })
  level.stepSpawnTriggers(1 / 240)
  assert.deepEqual(fired, [1, 2])
  assert.equal(level._activeSpawnDelays.length, 0)
  level._groupToggledOff = { 2: true }
  level._queueSpawnTrigger({ targetGroup: 1 })
  level.stepSpawnTriggers(1 / 240)
  assert.deepEqual(fired, [1, 2, 1])
})
