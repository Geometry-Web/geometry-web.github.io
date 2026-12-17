import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../assets/scripts/core/level.js', import.meta.url), 'utf8')
const game = { allobjects: () => ({1049:{type:'trigger'}}) }
const Level = runInNewContext(source, {
  window: game, WD:{passiveTriggers:new Set(), extraTriggers:new Set()},
  Phaser: { GameObjects: { Components: { TransformMatrix: class {} } } },
})

test('gameplay skips editor-only trigger graphics, retaining logic in both modes', () => {
  const previews = []
  const level = Object.assign(Object.create(Level.prototype), {
    _toggleTriggers:[], _spawnTriggerEditorVisual: obj => previews.push(obj),
  })
  const first = { id:1049, x:30, y:30, _raw:{51:'23',56:'1'} }
  const second = structuredClone(first)
  level._spawnObject(first)
  game.isEditor = true
  try { level._spawnObject(second) }
  finally { game.isEditor = false }
  assert.deepEqual(previews, [second])
  assert.deepEqual(level._toggleTriggers.map(trigger => trigger.targetGroup), [23,23])
})

test('portal lookup preserves original order for equal distances and duplicate entrances', () => {
  const portals = [40, 20, 40, 100, 30, 90].map((x, i) => ({ id: i < 4 ? 747 : 749, x, y: 10 + i }))
  const kept = Level.prototype._normalizeTeleportPortals([null, ...portals])
  assert.deepEqual(Array.from(kept), portals.slice(0,4))
  assert.equal(kept[0]._raw[54], '4')
  assert.equal(kept[1]._raw, undefined)
  assert.equal(kept[2]._raw, undefined)
  assert.equal(kept[3]._raw[54], '2')
  assert.deepEqual(Array.from(Level.prototype._normalizeTeleportPortals([portals[4]])), [])
})

test('group IDs retain their declaration order and ignore duplicates and invalid values', () => {
  const obj = { _raw:{ 33:'1.7', 57:'3.1.0.4' }, groups:'0.3.5.-2' }
  assert.deepEqual(Array.from(Level.prototype._getLevelObjectGroupIds(obj)), [1,7,3,4,5])
  assert.equal(Level.prototype._getLevelObjectGroupIds({ _raw:{} }).length, 0)
})

test('player broad phase retains possible contacts in section order, including swept and moving objects', () => {
  const level = Object.assign(Object.create(Level.prototype), {
    _collisionSections:[], _collisionRevision:0, _nearbyBuffer:[],
  })
  const player = {}, dual = {}
  const add = (x, y, type, options) => {
    const col = { x, y, type, w:60, h:60, ...options }
    level._addCollisionToSection(col)
    return col
  }
  const distant = add(390, 700, 'solid')
  const moving = add(390, 700, 'solid', { _eeGroups:[1] })
  const teleport = add(400, 700, 'portal_teleport')
  const rotated = add(430, 110, 'hazard', { rotationDegrees:45 })
  const slope = add(640, 900, 'slope')
  const ring = add(470, 160, 'hazard', { hitbox_radius:170 })
  const near = () => level.getPlayerCandidates(400, 79, player)
  const first = near()
  assert.deepEqual(Array.from(first), [moving, teleport, rotated, slope, ring])
  assert.ok(level.getPlayerCandidates(400, 700, dual).includes(distant))
  assert.equal(first, near())
  assert.ok(!first.includes(distant))
  moving.y = 90
  ring.disabled = true
  assert.deepEqual(Array.from(near()), [moving, teleport, rotated, slope])
  moving.x = 1200
  level._refreshCollisionSection(moving)
  const inserted = add(401, 78, 'solid')
  assert.deepEqual(Array.from(near()), [teleport, rotated, slope, inserted])
  ring.disabled = false
  assert.deepEqual(Array.from(near()), [teleport, rotated, slope, ring, inserted])
})

test('collision block index stays live through group movement, toggles and appended blocks', () => {
  const blocks = Array.from({length:32}, (_,i) => ({ blockId:i, dynamic:false, x:0, y:0, half:30 }))
  const level = Object.assign(Object.create(Level.prototype), { _collisionBlocks:blocks })
  assert.equal(level._collisionBlocksTouch(0,1), false)
  blocks[0].dynamic = true
  blocks[0]._eeGroups = [5]
  assert.equal(level._collisionBlocksTouch(0,0), false)
  assert.equal(level._collisionBlocksTouch(0,1), true)
  level._groupOffsets = { 5:{x:60,y:0} }
  assert.equal(level._collisionBlocksTouch(0,1), false)
  blocks.push({ blockId:1, dynamic:false, x:60, y:0, half:30 })
  assert.equal(level._collisionBlocksTouch(0,1), true)
  level._groupToggledOff = { 5:true }
  assert.equal(level._collisionBlocksTouch(0,1), false)
})
