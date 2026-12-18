import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import {
  arrowDirections, effectFields, extraTriggers, motionStep, resetEffects, runEffect, stepEffects,
} from '../assets/scripts/platform/effects.mjs'

function fixture() {
  const main = { zoom: 2, setAngle() { return this }, setScroll(x, y) { this.coords = [x, y] } }
  const level = {
    _timeWarpTriggers: [],
    _scene: {
      _playerWorldX: 300, _state: { y: 60, yVelocity: 5, gravityFlipped: false },
      cameras: { main }, game: { canvas: { style: {} } },
    },
  }
  const arrow = raw => runEffect(level, { effectId: 2900, raw })
  return { level, arrow, main, scene: level._scene }
}

test('Arrow is a registered effect and editor transforms reproduce the Dash direction fields', () => {
  assert.ok(extraTriggers.has(2900))
  assert.equal(effectFields[2900][173], 'Target channel')
  const data = readFileSync(new URL('../assets/levels/22.txt', import.meta.url), 'utf8')
  const lines = gunzipSync(Buffer.from(data, 'base64url')).toString().split(';')
  const arrows = lines.filter(line => line.startsWith('1,2900,'))
  assert.equal(arrows.length, 20)
  for (const line of arrows) {
    const pairs = line.split(','), raw = {}
    for (let i = 0; i < pairs.length; i += 2) raw[pairs[i]] = pairs[i + 1]
    assert.deepEqual(arrowDirections({ 4: raw[4], 5: raw[5], 6: raw[6] }),
      { gravity: +raw[166], travel: +raw[167] }, line)
  }
  assert.deepEqual(arrowDirections({ 6: 45, 5: 1 }), { gravity: 2, travel: 4 })
  assert.deepEqual(arrowDirections({ 6: 90, 166: 1, 167: 3 }), { gravity: 1, travel: 3 })
})

test('Arrow changes travel, gravity and channel, clears old contacts and resets per attempt', () => {
  const { scene, level, arrow } = fixture()
  scene._isDual = true
  scene._state2 = { ...scene._state }
  for (const p of [scene._state, scene._state2]) p.canJump = p.onGround = true
  scene._player = { _lastCollisionWorldX: 155, _towerSupport: {}, _slopeRiding: true, _slopeExitGrace: 3 }
  scene._player2 = { ...scene._player }
  arrow({ 5: '1', 6: '90', 171: '1', 173: '4' })
  const m = level._wdEffects.motion
  assert.deepEqual([m.vertical, m.travel, m.reversed, m.channel], [true, 2, true, 4])
  assert.equal(motionStep(level, 3, .25), -3)
  for (const p of [scene._state, scene._state2]) {
    assert.equal(p.gravityFlipped, true)
    assert.equal(p.yVelocity, 0)
    assert.ok(!p.onGround && !p.canJump)
  }
  for (const player of [scene._player, scene._player2]) {
    assert.equal(player._lastCollisionWorldX, null)
    assert.equal(player._towerSupport, null)
    assert.equal(player._slopeRiding, false)
    assert.equal(player._slopeExitGrace, 0)
  }
  runEffect(level, { effectId: 1917, raw: {} })
  assert.equal(m.travel, 1)
  assert.equal(motionStep(level, 3, .25), 3)
  arrow({ 166: 2, 167: 3, 173: 8 })
  assert.deepEqual([m.vertical, m.travel, m.reversed, m.channel], [false, 3, true, 4])
  assert.equal(scene._state.gravityFlipped, false)
  arrow({ 171: 1, 172: 1, 6: -90, 169: 1, 584: 1, 583: 4 })
  assert.deepEqual([m.vertical, m.travel, m.reversed, m.channel], [false, 3, true, 0])
  assert.equal(scene._state.yVelocity, 0)
  resetEffects(level)
  assert.equal(motionStep(level, 3, .25), 3)
})

test('Edit Velocity exchanges travel and gravity velocities only on axis changes', t => {
  globalThis.playerSpeed = 12
  t.after(() => { delete globalThis.playerSpeed })
  const { scene, level, arrow } = fixture()
  arrow({ 6: 90, 169: 1, 583: 1.1 })
  assert.equal(scene._state.yVelocity, 12 * 1.1)
  arrow({ 6: 90, 169: 1, 584: 1, 583: 4 })
  assert.equal(scene._state.yVelocity, 12 * 1.1)
  arrow({ 169: 1, 583: -1 })
  assert.equal(scene._state.yVelocity, 12)
  scene._tower = { speed: .5 }
  arrow({ 6: -90, 169: 1, 582: .75, 583: -2 })
  assert.equal(scene._state.yVelocity, -12)
  assert.equal(scene._tower.speed, .75)
  assert.ok(level._wdEffects.motion.slide)
  arrow({ 169: 1, 584: 1, 585: 1, 582: 3, 583: 2 })
  assert.equal(scene._tower.speed, .25)
  assert.equal(scene._state.yVelocity, 2)
  assert.equal(level._wdEffects.motion.slide, false)
})

test('Vertical platformer bounds and force fields operate on the correct world axes', () => {
  const { scene, level, arrow } = fixture()
  scene._tower = { speed: 1 }
  arrow({ 6: 90 })
  scene._state.y = 31
  assert.equal(motionStep(level, 3, .25), -1)
  scene._state.y = 60
  scene._playerWorldX = 30
  level._timeWarpTriggers.push({ effectId: 2069, x: 30, y: 60, raw: { 149: 2 } })
  assert.equal(motionStep(level, 3, .25), -2.5)
  assert.equal(scene._state.yVelocity, 0)
})

test('Camera lead follows both axes, composes with ordinary camera offsets and can snap', () => {
  const { level, arrow, main } = fixture()
  runEffect(level, { effectId: 1916, raw: { 28: 3, 29: 1 } })
  runEffect(level, { effectId: 2901, raw: { 290: 20, 291: 10 } })
  stepEffects(level, .01)
  assert.deepEqual(main.coords, [66, -2])
  arrow({ 6: -90 })
  stepEffects(level, .01)
  assert.ok(main.coords[0] > 6 && main.coords[0] < 66)
  assert.ok(main.coords[1] < -2 && main.coords[1] > -32)
  stepEffects(level, 1)
  assert.deepEqual(main.coords, [6, -32])
  arrow({ 6: 90, 368: 1 })
  stepEffects(level, .01)
  assert.deepEqual(main.coords, [6, 28])
  arrow({ 368: 1 })
  stepEffects(level, .01)
  assert.deepEqual(main.coords, [66, -2])
})
