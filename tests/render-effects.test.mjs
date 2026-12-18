import test from 'node:test'
import assert from 'node:assert/strict'
import { runEffect, stepEffects } from '../assets/scripts/platform/effects.mjs'

function fixture() {
  const style = { filter: '' }
  const main = { setAngle() { return this }, setScroll() {} }
  const level = { _scene: { cameras: { main }, game: { canvas: { style } } } }
  return {
    style,
    fire: (effectId, raw) => runEffect(level, { effectId, raw }),
    step: dt => stepEffects(level, dt),
  }
}

test('layer-only color effects cannot leak into the next full-frame pass', () => {
  const { style, fire, step } = fixture()
  fire(2904, { 196: 8, 197: 8 })
  for (const id of [2919, 2920, 2921, 2922]) fire(id, { 176: 1, 10: 1 })
  step(.5)
  fire(2904, { 196: 0, 197: 15 })
  assert.equal(style.filter, '')
  step(1)
  assert.equal(style.filter, '')
})

test('restricted inversion leaves the original global fade intact until a shader reset', () => {
  const { style, fire, step } = fixture()
  fire(2921, { 176: .5, 10: 1 })
  step(.5)
  assert.equal(style.filter, 'invert(0.25)')
  fire(2904, { 196: 8, 197: 8 })
  assert.equal(style.filter, '')
  fire(2921, { 176: 1 })
  step(.5)
  fire(2904, { 196: 0, 197: 15 })
  assert.equal(style.filter, 'invert(0.5)')
  fire(2904, { 192: 1 })
  assert.equal(style.filter, '')
})
