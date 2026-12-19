import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'

const read = path => readFileSync(new URL('../assets/' + path, import.meta.url), 'utf8')
const scope = {
  window: { enableLDM: true }, centerX: 240, a: 60, p: 1.9, playerSpeed: 10,
  jumpRingType: 'ring', jumpPadType: 'pad',
  Phaser: { GameObjects: { Components: { TransformMatrix: class {} } } },
}
runInNewContext(read('scripts/game/allObjects.js'), scope)
runInNewContext(read('scripts/core/level.js'), scope)
const { PlayerObject, PlayerState } = runInNewContext(
  read('scripts/core/player.js') + '\n;({ PlayerObject, PlayerState })', scope)
const hollow = gunzipSync(Buffer.from(read('levels/5004.txt'), 'base64url')).toString().split(';')
const firstRamp = hollow.find(row => row.startsWith('1,1744,2,2280,'))

function rider({ flipped = false, mirror = false, reversed = false, tower = true } = {}) {
  const obj = scope.parseObject(firstRamp)
  obj.flipX = mirror
  obj.flipY = flipped
  const ramp = scope._createSlopeCollider(obj, scope.getObjectFromId(obj.id), obj.x * 2, obj.y * 2)
  const ramps = [ramp]
  const p = new PlayerState()
  const scene = { _tower: tower ? { speed: 0 } : null, _state: p, _playerWorldX: ramp.x }
  const surface = () => ramp.getSlopeSurfaceY(scene._playerWorldX) +
    (flipped ? -30 : 30) * Math.hypot(1, ramp.h / ramp.w)
  p.gravityFlipped = flipped
  p.y = p.lastY = surface()
  const player = Object.assign(Object.create(PlayerObject.prototype), {
    p, _scene: scene, _gameLayer: {
      _wdEffects: { motion: { reversed } },
      getPlayerCandidates: () => ramps, getFloorY: () => 0, getCeilingY: () => null,
    },
    _touchingOrbObjects: new Set(), _nextOrbTouches: new Set(), noclipStats: { totalFrames: 0 },
    _slopeExitGrace: 0, _rotation: 0, runRotateAction() {}, killPlayer() { p.isDead = true },
  })
  function step(speed = 0) {
    if (tower) scene._tower.speed = speed
    p.lastY = p.y
    player.updateJump(.25)
    p.y += p.yVelocity * .25
    scene._playerWorldX += speed * scope.playerSpeed * .25 * (reversed ? -1 : 1)
    player.checkCollisions(scene._playerWorldX - scope.centerX)
  }
  return { p, player, scene, ramp, ramps, step, surface }
}

test('stopping on The Secret Hollow ramp holds the same height and jump support', () => {
  const { p, player, step, surface } = rider()
  for (let i = 0; i < 48; i++) {
    step()
    assert.equal(p.y, surface())
    assert.equal(p.yVelocity, 0)
    assert.equal(p.canJump, true)
    assert.equal(player._slopeRiding, true)
  }
  p.upKeyDown = true
  step()
  assert.ok(p.y > surface())
  assert.equal(p.canJump, false)
  assert.ok(p.yVelocity > 22 && p.yVelocity <= 22.361)
})

test('turning on ramps follows both directions under mirrored, reversed and inverted travel', () => {
  for (const flipped of [false, true]) for (const mirror of [false, true]) for (const reversed of [false, true]) {
    const { step, p, player, surface } = rider({ flipped, mirror, reversed })
    for (const speed of [0, .5, 1, 1, .5, 0, -.5, -1, -1, -.5, 0]) {
      step(speed)
      assert.equal(p.y, surface())
      assert.equal(p.yVelocity, 0)
      assert.equal(p.isDead, false)
      assert.equal(p.canJump, true)
      const slope = (flipped === mirror ? .5 : -.5)
      const tangent = speed * scope.playerSpeed * (reversed ? -1 : 1) * slope
      assert.ok(Math.abs(player._slopeExitVel - tangent) < 1e-6)
    }
  }
})

test('a translated ramp carries the rider until the jump, without adding launch speed', () => {
  const { p, scene, ramp, step, surface } = rider()
  ramp._eeGroups = [4]
  step()
  for (const [dx,dy] of [[2,3],[-1,0],[3,-1]]) {
    ramp.x += dx
    ramp.y += dy
    step()
    assert.equal(scene._playerWorldX, ramp.x)
    assert.equal(p.y, surface())
    assert.equal(p.yVelocity, 0)
  }
  p.upKeyDown = true
  ramp.x += 2
  step()
  assert.equal(scene._playerWorldX, ramp.x - 2)
})

test('classic ramp momentum stays at the normal auto-run speed', () => {
  const { player, step } = rider({ tower: false })
  step(1)
  assert.ok(Math.abs(player._slopeExitVel - 5) < 1e-6)
})

test('The Secret Hollow ramp joint supports a full-speed crossing in both directions', () => {
  const { p, scene, ramp, ramps, step } = rider()
  const next = scope.parseObject(hollow.find(row => row.startsWith('1,1744,2,2340,')))
  ramps.push(scope._createSlopeCollider(next, scope.getObjectFromId(next.id), next.x * 2, next.y * 2))
  const start = p.y
  for (const speed of [1, -1]) {
    for (let i = 0; i < 48; i++) {
      step(speed)
      assert.equal(p.y, start + (scene._playerWorldX - ramp.x) * .5)
      assert.equal(p.yVelocity, 0)
      assert.equal(p.canJump, true)
    }
  }
})

test('walking into the vertical end of a ramp stops at the wall instead of snapping up', () => {
  for (const mirror of [false, true]) {
    const { p, player, scene, ramp, step } = rider({ mirror })
    const sign = mirror ? -1 : 1
    const stop = ramp.x + sign * (ramp.w / 2 + 30)
    player._lastCollisionWorldX = scene._playerWorldX = stop + sign
    p.y = ramp.y
    step(-sign)
    assert.equal(scene._playerWorldX, stop)
    assert.equal(scene._tower.speed, 0)
    assert.ok(p.y <= ramp.y)
    assert.equal(p.isDead, false)
  }
})
