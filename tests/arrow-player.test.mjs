import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const read = name => readFileSync(new URL('../assets/scripts/core/' + name + '.js', import.meta.url), 'utf8')
const scope = {
  window: { enableLDM: true }, centerX: 240, a: 60, p: 1.9, jumpRingType: 'ring', jumpPadType: 'pad',
  Phaser: { GameObjects: { Components: { TransformMatrix: class {} } } },
}
runInNewContext(read('../game/allObjects'), scope)
const Level = runInNewContext(read('level'), scope)
const { PlayerObject, PlayerState, Collider } = runInNewContext(
  read('player') + '\n;({ PlayerObject, PlayerState, Collider })', scope)

function fixture(objects, flipped = false) {
  const p = new PlayerState()
  p.gravityFlipped = flipped
  p.y = p.lastY = 160
  const scene = { _state: p, _playerWorldX: 1420 }
  const layer = Object.assign(Object.create(Level.prototype), {
    _scene: scene, _wdEffects: { motion: { vertical: true, channel: 2 } },
    _collisionSections: [], _nearbyBuffer: [],
    getFloorY: () => 2000, getCeilingY: () => 2300,
  })
  for (const obj of objects) (layer._collisionSections[Math.floor(obj.x / 400)] ??= []).push(obj)
  const player = Object.assign(Object.create(PlayerObject.prototype), {
    p, _scene: scene, _gameLayer: layer, _slopeExitGrace: 0, _rotation: 0,
    _touchingOrbObjects: new Set(), _nextOrbTouches: new Set(),
    noclipStats: { totalFrames: 0, deathFrames: 0 },
    _gdSpeedConsts: () => ({ yStart: 22, grav: 2 }), runRotateAction() {},
    killPlayer() { p.isDead = true },
    _orbRingHitEffect() {}, _orbpadHitEffect() {}, _playPortalShine() {},
    _streak: { breakPath() {} },
  })
  const step = (dy = 2) => {
    scene._playerWorldX = player.stepVerticalArrow(scene._playerWorldX, dy, 0.25, scope.centerX)
  }
  return { scene, p, player, layer, step }
}

test('vertical icon layers and their hitbox rotate together on both walls', () => {
  const { player, layer } = fixture([])
  for (const direction of [-1, 1]) {
    layer._wdEffects.motion.reversed = direction > 0
    const sprite = { x: 45, y: 72, visible: true, rotation: .26, scaleY: 1 }
    player._orientVerticalSprite(sprite, 40, 70, 1)
    assert.equal(sprite.x, 38)
    assert.equal(sprite.y, 70 + 5 * direction)
    assert.equal(sprite.rotation, player._worldRotation(.26))
    assert.equal(sprite.scaleY, direction)
  }
})

test('vertical travel uses world sections and jumps off either side of a wall', () => {
  for (const sign of [1, -1]) {
    const wall = new Collider('solid', 1420 - sign * 60, 160, 60, 300)
    const original = { ...wall }
    const { scene, p, step } = fixture([wall], sign < 0)
    for (let i = 0; i < 20; i++) step(2 * sign)
    assert.equal(p.y, 160 + 40 * sign)
    assert.equal(p.lastY, 160 + 38 * sign)
    assert.equal(scene._playerWorldX, 1420)
    assert.equal(p.canJump, true)
    p.upKeyDown = true
    step(2 * sign)
    assert.equal(scene._playerWorldX, 1420 + 5.5 * sign)
    assert.equal(p.y, 160 + 42 * sign)
    assert.equal(p.isDead, false)
    assert.deepEqual({ ...wall }, original)
  }
})

test('a moving vertical platform carries the player in both world axes', () => {
  const wall = new Collider('solid', 1360, 160, 60, 300)
  wall._eeGroups = [1]
  const { scene, p, step } = fixture([wall])
  scene._tower = { speed: 0 }
  step(0)
  wall.x += 3
  wall.y -= 4
  step(0)
  assert.equal(scene._playerWorldX, 1423)
  assert.equal(p.y, 156)
})

test('projected slopes retain their true surface and solid side', () => {
  const slope = Object.assign(new Collider('slope', 1400, 160, 60, 120), {
    hypoAx: -30, hypoAy: -60, hypoBx: 30, hypoBy: 60, rightAx: 30, rightAy: -60,
  })
  const { player } = fixture([slope])
  const [view] = player._arrowColliders([slope], [])
  assert.equal(view.getSlopeSurfaceY(200), 1420)
  assert.equal(view.isSlopeSolidAt(200, 1425), true)
  assert.equal(view.isSlopeSolidAt(200, 1415), false)
  assert.equal(slope.getSlopeSurfaceY(1420), 200)
})

test('interactives obey the active channel, while zero is shared and hazards remain lethal', () => {
  const ring = Object.assign(new Collider('ring', 1420, 160, 20, 20), { orbId: 36, _wdChannel: 3 })
  const pad = Object.assign(new Collider('pad', 1420, 160, 20, 20), { padId: 35, _wdChannel: 3 })
  const hazard = Object.assign(new Collider('hazard', 1420, 160, 20, 20), { _wdChannel: 3 })
  const { player, p, step, layer } = fixture([ring, pad])
  assert.equal(player._isTouchingAvailableOrbForInput(), false)
  step()
  assert.equal(p.touchingRing, false)
  assert.equal(pad.activated, false)
  ring._wdChannel = 0
  pad._wdChannel = 2
  step()
  assert.equal(p.touchingRing, true)
  assert.equal(pad.activated, true)
  ring._wdChannel = 3
  layer._wdEffects.motion.channel = 0
  assert.equal(player._isTouchingAvailableOrbForInput(), true)
  const other = fixture([hazard])
  other.step()
  assert.equal(other.p.isDead, true)
})

test('horizontal movement also skips speed portals assigned to a different channel', () => {
  const portal = Object.assign(new Collider('speed', 1420, 160, 60, 100), { _wdChannel: 3 })
  const { player, layer } = fixture([portal])
  layer._wdEffects.motion.vertical = false
  layer.getFloorY = () => 0
  player.checkCollisions(1420 - scope.centerX)
  assert.equal(portal.activated, false)
  layer._wdEffects.motion.channel = 3
  player.checkCollisions(1420 - scope.centerX)
  assert.equal(player._isObjectActivated(portal), true)
})

test('teleports use world exit positions and remember activation after turning', () => {
  const portal = Object.assign(new Collider('portal_teleport', 1420, 160, 40, 100, 90), {
    _wdChannel: 3, teleportTargetX: 1520, teleportTargetY: 700,
  })
  const { player, scene, p, step } = fixture([portal])
  step()
  assert.equal(portal.activated, false)
  portal._wdChannel = 2
  step()
  assert.equal(scene._playerWorldX, 1520)
  assert.equal(p.y, 700)
  assert.equal(player._isObjectActivated(portal), true)
})

test('a failed collision query cannot leave player or scene coordinates swapped', () => {
  const { player, scene, p, layer, step } = fixture([])
  layer.getPlayerCandidates = () => { throw Error('interrupted') }
  assert.throws(() => step(4), /interrupted/)
  assert.equal(scene._playerWorldX, 1420)
  assert.equal(p.y, 164)
  assert.equal(p.lastY, 160)
  assert.equal(player._arrowTravel, null)
})
