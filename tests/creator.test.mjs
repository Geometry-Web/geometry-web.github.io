import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseCollection, scoreTurn, advancePath } from '../assets/scripts/platform/creator.mjs'
import { recordOnline, totals } from '../assets/scripts/platform/progress.mjs'
import { plugin } from '../assets/scripts/platform/extensions.mjs'
import { runEffect, stepEffects, resetEffects } from '../assets/scripts/platform/effects.mjs'

test('Creator reads ordered level IDs and rejects malformed scores', () => {
  const fire = parseCollection('1:1:3:27732941,28200611,27483789,28225110,27448202|#hash', 'gauntlets')
  assert.equal(fire.data[0].name, 'Fire')
  assert.equal(fire.data[0].ids.length, 5)
  assert.equal(fire.data[0].ids.at(-1), '27448202')
  const list = parseCollection('1:13:2:Practice:51:421,512,123:50:Test#164:0:10', 'lists')
  assert.equal(list.count, 164)
  assert.deepEqual(list.data[0].ids, ['421','512','123'])
  assert.throws(() => parseCollection('1:name:3:400', 'highscore'))
})

test('A local turn and each completed online level count once', () => {
  const db = new Map([
    ['wd.versus', JSON.stringify({ level: 'level_22', armed: true, results: [] })],
    ['wd.paths', JSON.stringify({ active: 'Fire', base: 0, earned: {} })],
    ['gd_completedSet', '["level_22","level_22"]'],
  ])
  globalThis.window = {}
  globalThis.localStorage = { getItem: (k) => db.get(k), setItem: (k,v) => db.set(k,v) }
  try {
    for (const score of [45, 70]) {
      scoreTurn('level_22', score)
      recordOnline('online_148', { id: 148, length: 5, stars: 3 })
      advancePath()
    }
    assert.equal(totals().moons, 3)
    assert.equal(totals().stars, 12)
    assert.equal(JSON.parse(db.get('wd.paths')).earned.Fire, 15)
    assert.deepEqual(JSON.parse(db.get('wd.versus')).results, [45])
  } finally {
    delete globalThis.window
    delete globalThis.localStorage
  }
})

test('Camera, end and shader changes reset on a new attempt', () => {
  const main = {
    setAngle(angle) { this.angle = angle; return this },
    setScroll(x, y) { this.coords = [x,y] },
  }
  const style = {}
  const level = { endXPos: 480, _scene: { cameras: { main }, game: { canvas: { style } }, _playerWorldX: 42 } }
  runEffect(level, { effectId: 2015, raw: { 10: 2, 68: 30 } })
  runEffect(level, { effectId: 1916, raw: { 28: 2, 29: 5 } })
  runEffect(level, { effectId: 2919, raw: { 176: 1 } })
  runEffect(level, { effectId: 3600, raw: {}, x: 90 })
  stepEffects(level, 1)
  assert.deepEqual([main.angle, main.coords, style.filter, level.endXPos], [15,[4,-10],'grayscale(1)',90])
  resetEffects(level)
  assert.deepEqual([main.angle, main.coords, style.filter, level.endXPos], [0,[0,0],'',480])
})

test('Sunset requests permission to change menu colors', () => {
  const pack = JSON.parse(readFileSync(new URL('../assets/scripts/platform/sunset.webdashers.json', import.meta.url)))
  assert.equal(plugin(pack, []).menu.ground, '#d94a73')
  assert.throws(() => plugin({ ...pack, permissions: [] }, []))
})
