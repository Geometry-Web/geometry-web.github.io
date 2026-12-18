import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { runInNewContext } from 'node:vm'
import { runAdvanced, stepAdvanced } from '../assets/scripts/platform/advanced.mjs'

const read = path => readFileSync(new URL('../assets/' + path, import.meta.url), 'utf8')
const scope = {
  window: { enableLDM: true }, centerX: 240, a: 60, jumpRingType: 'ring', jumpPadType: 'pad',
  Phaser: { GameObjects: { Components: { TransformMatrix: class {} } } },
}
runInNewContext(read('scripts/game/allObjects.js'), scope)
const Level = runInNewContext(read('scripts/core/level.js'), scope)
const { PlayerObject, PlayerState } = runInNewContext(
  read('scripts/core/player.js') + '\n;({ PlayerObject, PlayerState })', scope)
// Omit only the texture work when spawning solids from the supplied Tower files.
runInNewContext('allObjects[1].frame = null', scope)
function floorBlocks(floor, keep) {
  const level = Object.assign(Object.create(Level.prototype), {
    _scene: {}, _resetobject: [], _groupColliders: {}, _collisionSections: [], objects: [],
  })
  const packed = read('levels/' + floor + '.txt')
  const text = gunzipSync(Buffer.from(packed, 'base64url')).toString()
  for (const row of text.split(';').filter(s => s.startsWith('1,1,'))) {
    const obj = scope.parseObject(row)
    if (keep(obj)) level._spawnObject(obj)
  }
  return level.objects
}
const tile = (x, y, props = {}) => ({ x, y, w: 60, h: 60, rotationDegrees: 0, type: 'solid', ...props })
function fixture(tiles, x, y, { tower = true, flipped = false } = {}) {
  const p = new PlayerState()
  p.gravityFlipped = flipped
  p.y = p.lastY = y
  const scene = { _tower: tower ? { speed: 1 } : null, _state: p, _playerWorldX: x }
  const events = []
  const player = Object.assign(Object.create(PlayerObject.prototype), {
    p, _scene: scene, _gameLayer: {
      getPlayerCandidates: () => tiles, getFloorY: () => -500, getCeilingY: () => null,
      _wdPushEvent(id, body, material, object) {
        assert.equal(body, p)
        events.push([id, material, object])
      },
    },
    noclipStats: { totalFrames: 0, deathFrames: 0 }, _touchingOrbObjects: new Set(), _nextOrbTouches: new Set(),
    _lastCollisionWorldX: x, _lastCollisionWorldY: y, _slopeExitGrace: 0,
    killPlayer() { p.isDead = true },
    _orbRingHitEffect() {}, _orbpadHitEffect() {}, _gdSpeedConsts: () => ({ yStart: 22 }),
    runRotateAction() {},
  })
  function step(dx = 0, dy = -.1) {
    p.lastY = p.y
    p.y += dy
    p.yVelocity = dy
    scene._playerWorldX += dx
    player.checkCollisions(scene._playerWorldX - scope.centerX)
  }
  return { player, p, scene, step, events }
}

test('The Sewers ladder admits side entry and catches feet on all three overlapping one-way rungs', () => {
  const ladder = floorBlocks(5002, o => o.x === 928.61)
  assert.equal(ladder.length, 3)
  assert.ok(ladder.every(o => o.passable))
  const { scene, step, p } = fixture(ladder, 1725, 391)
  for (let i = 0; i < 65; i++) step(2, 0)
  assert.equal(scene._playerWorldX, 1855)
  for (const y of [505.706, 621.706, 743.706]) {
    p.onGround = false
    for (let i = 0; i < 27; i++) step(0, 5)
    for (let i = 0; i < 6; i++) step(0, -4)
    assert.equal(p.isDead, false)
    assert.ok(Math.abs(p.y - y) < 1e-6, 'Expected landing at ' + y + ', got ' + p.y)
    assert.equal(p.onGround, true)
    assert.equal(p._wdMaterial, 1)
  }
})

test('inverted mini cube can jump through a one-way face and land underneath it', () => {
  const { p, step } = fixture([tile(90, 130, { passable: true })], 90, 170, { flipped: true })
  p.isMini = true
  p.onGround = false
  for (let i = 0; i < 20; i++) step(0, -5)
  for (let i = 0; i < 4; i++) step(0, 4)
  assert.equal(p.y, 82)
  assert.equal(p.isDead, false)
  assert.equal(p.onCeiling, true)
})

test('wall contact retains the resolved X on subsequent steps from either side', () => {
  for (const sign of [1, -1]) {
    const target = 150 - sign * 60
    const { player, scene, step, p } = fixture([tile(target, 30), tile(150, 90)], target - sign * 4, 90)
    for (let i = 0; i < 24; i++) step(sign * 2.65)
    assert.equal(scene._playerWorldX, target)
    assert.equal(player._lastCollisionWorldX, target)
    assert.equal(scene._tower.speed, 0)
    assert.equal(p.isDead, false)
    step(-sign * 2)
    assert.equal(scene._playerWorldX, target - sign * 2)
  }
})

test('The Cellar moving one-way platform carries the rider, then releases on jump', () => {
  const [lift] = floorBlocks(5003, o => o.groups === '320' && +o._raw[134] === 1)
  assert.ok(lift?.passable)
  const start = lift.y + lift.h / 2 + 30
  const { scene, step, p } = fixture([lift], lift.x, start)
  step()
  for (const dy of [1, -2]) {
    for (let n = 0; n < 12; n++) {
      lift.x += 3
      lift.y += dy
      step()
      assert.equal(scene._playerWorldX, lift.x)
      assert.equal(p.y, lift.y + lift.h / 2 + 30)
      assert.equal(p.onGround, true)
    }
  }
  const x = scene._playerWorldX, y = p.y
  lift.x += 5
  lift.y += 1
  p.onGround = false
  step(0, 5)
  assert.equal(scene._playerWorldX, x)
  assert.equal(p.y, y + 5)
  assert.equal(p.isDead, false)
})

test('disabled or instantly reset platforms cannot pull the player to a new location', () => {
  for (const dx of [3, 200]) {
    const lift = tile(120, 60, { passable: true, _eeGroups: [1] })
    const { scene, step } = fixture([lift], 120, 120)
    step()
    lift.x += dx
    lift.disabled = dx === 3
    step()
    assert.equal(scene._playerWorldX, 120)
  }
})

test('platformer cubes stop at a ceiling once and expose head and landing materials', () => {
  const roof = tile(100, 180, { _wdMaterial: 7, objid: 1 })
  const { p, step, events } = fixture([roof, tile(100, 30, { _wdMaterial: 2 })], 100, 119)
  p.onGround = false
  step(0, 4)
  assert.equal(p.y, 120)
  assert.equal(p.yVelocity, 0)
  assert.equal(p.canJump, false)
  for (let i = 0; i < 12; i++) step(0, -3)
  assert.deepEqual(events, [[6, 7, 1]])
  assert.equal(p._wdMaterial, 2)
  assert.equal(p.isDead, false)
  const classic = fixture([roof], 100, 119, { tower: false })
  for (let i = 0; i < 8; i++) classic.step(0, 4)
  assert.equal(classic.p.isDead, true)
  assert.deepEqual(classic.events, [])
})

test('orb entry, activation and pad activation raise distinct events only on the triggering input', () => {
  const orb = tile(100, 90, { type: 'ring', orbId: 36 })
  const pad = tile(300, 90, { type: 'pad', padId: 35 })
  const { p, step, events } = fixture([orb, pad], 100, 90)
  step()
  step()
  assert.deepEqual(events, [[7, 0, 36]])
  p.upKeyDown = true
  step()
  assert.ok(p.yVelocity > 0)
  step()
  step(200)
  assert.ok(p.yVelocity > 0)
  step()
  assert.deepEqual(events, [[7, 0, 36], [8, 0, 36], [9, 0, 35]])
})

test('a real collision step reaches material, yellow orb and yellow pad event listeners', () => {
  const { scene, player, p, step } = fixture([
    tile(100, 30, { _wdMaterial: 7 }),
    tile(300, 90, { type: 'ring', orbId: 36 }),
    tile(500, 90, { type: 'pad', padId: 35 }),
  ], 100, 96)
  p.onGround = false
  p.yVelocity = -10
  const fired = []
  const state = { values: {} }
  const level = Object.assign(player._gameLayer, {
    _wdEffects: state, _scene: scene, _isTriggerSaveObjectLive: () => true,
    _isTriggerToggledOff: () => false, _queueSpawnTrigger: ({ targetGroup }) => fired.push(targetGroup),
  })
  for (const [code, material, group] of [[4, 7, 21], [4, 8, 22], [34, 0, 23], [45, 0, 24]]) {
    runAdvanced(level, { effectId: 3604, uid: group, raw: { 430: code, 447: material, 51: group } }, state)
  }
  step(0, -8)
  stepAdvanced(level, state, 1 / 60)
  p.upKeyDown = true
  step(200)
  step(200)
  stepAdvanced(level, state, 1 / 60)
  stepAdvanced(level, state, 1 / 60)
  assert.deepEqual(fired, [21, 23, 24])
})
