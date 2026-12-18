import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'

const scope = {
  a: 60, jumpRingType: 'ring', jumpPadType: 'pad', SpeedPortal: {}, window: {},
  Phaser: { GameObjects: { Components: { TransformMatrix: class {} } } },
}
const read = name => readFileSync(new URL('../assets/scripts/' + name, import.meta.url), 'utf8')
runInNewContext(read('game/allObjects.js'), scope)
const Level = runInNewContext(read('core/level.js'), scope)

function fixture() {
  const level = Object.assign(Object.create(Level.prototype), {
    _scene: { _editorPlaytestActive: true }, _resetobject: [], _groupColliders: {},
    _collisionSections: [], _collisionRevision: 0, _nearbyBuffer: [],
    _invisibleBlockEntries: [], objects: [],
  })
  function spawn(id, x, y, flags = '') {
    // Exercise the real parser and collider creation without a sprite renderer.
    scope.getObjectFromId(id).frame = null
    level._spawnObject(scope.parseObject(`1,${id},2,${x / 2},3,${y / 2},${flags}`))
    return level.objects.at(-1)
  }
  function scale(col, x, y) {
    const stretch = x == null ? null : { x, y, cx: col.x, cy: 460 - col.y }
    level._moveComboColliders({ colliders: [col], stretch, steps: [], mx: 0, my: 0 })
  }
  return { level, spawn, scale }
}

test('No Touch excludes pads, rings, portals, speed, coins, hazards, slopes and solids from physics', () => {
  const { level, spawn } = fixture()
  const ids = [35, 140, 36, 12, 200, 1614, 8, 289, 1]
  for (const id of ids) spawn(id, 200, 100, '121,1')
  assert.equal(level.getNearbySectionObjects(200).length, 0)
  for (const id of ids) spawn(id, 200, 100, '121,0')
  assert.equal(level.getNearbySectionObjects(200).length, ids.length)
  const offset = scope.calculateSongOffsetForX
  const portal = scope.parseObject('1,203,2,50,3,100,121,1')
  assert.equal(offset(1000, 0, [portal]), offset(1000, 0, []))
})

test('Dash keeps one hidden live pad at each decorative duplicate', () => {
  const { level } = fixture()
  const packed = readFileSync(new URL('../assets/levels/22.txt', import.meta.url), 'utf8')
  const rows = gunzipSync(Buffer.from(packed, 'base64url')).toString().split(';')
  for (const [id, x, y] of [[35, 1545, 122], [140, 1935, 92]]) {
    scope.getObjectFromId(id).frame = null
    const pair = rows.filter(row => row.startsWith(`1,${id},2,${x},3,${y},`))
    assert.equal(pair.length, 2)
    for (const row of pair) level._spawnObject(scope.parseObject(row))
    const pads = level.getNearbySectionObjects(x * 2).filter(c => c.padId === id)
    assert.equal(pads.length, 1)
    assert.equal(pads[0].y, y * 2)
  }
})

test('Scale adjusts the actual saw radius, including repeated ticks and reset', () => {
  const { spawn, scale } = fixture()
  const saw = spawn(88, 500, 200, '57,2')
  const radius = saw.hitbox_radius
  assert.ok(radius + 30 > 70)
  scale(saw, 0.25, 0.25)
  scale(saw, 0.25, 0.25)
  assert.equal(saw.hitbox_radius, radius / 4)
  assert.ok(saw.hitbox_radius + 30 < 70)
  scale(saw, 1, 2)
  assert.equal(saw.hitbox_radius, radius * 1.5)
  scale(saw)
  assert.equal(saw.hitbox_radius, radius)
})

test('Scale updates both slope endpoints, landing height and the solid corner', () => {
  const { spawn, scale } = fixture()
  const slope = spawn(289, 500, 200, '57,2')
  assert.equal(slope.getSlopeSurfaceY(550), null)
  scale(slope, 2, 0.5)
  assert.equal(slope.getSlopeSurfaceY(550), 212.5)
  assert.deepEqual([slope.rightAx, slope.rightAy], [60, -15])
  assert.equal(slope.getSlopeAngleRad(), Math.atan2(30, 120))
  scale(slope)
  assert.equal(slope.getSlopeSurfaceY(550), null)
  assert.equal(slope.getSlopeSurfaceY(520), 220)
})

test('large and dynamically growing colliders reach across section boundaries exactly once', () => {
  const { level, spawn, scale } = fixture()
  const player = {}
  const block = spawn(1, 810, 200, '57,2')
  const count = x => level.getPlayerCandidates(x, 200, player).filter(c => c === block).length
  assert.equal(count(395), 0)
  scale(block, 15, 1)
  assert.equal(count(395), 1)
  assert.equal(count(401), 1)
  assert.equal(level.getNearbySectionObjects(395).length, 1)
  assert.equal(level.getNearbySectionObjects(401).length, 1)
  block.disabled = true
  assert.equal(count(395), 0)
  assert.equal(level.getNearbySectionObjects(395).length, 0)
  block.disabled = false
  assert.equal(count(395), 1)
  scale(block)
  assert.equal(count(395), 0)
  const rotated = spawn(1, 810, 200, '6,90,128,1,129,15')
  assert.ok(level.getPlayerCandidates(395, 200, player).includes(rotated))
})
