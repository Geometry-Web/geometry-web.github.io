import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyCodeRewards, claimCode, claimedRewards } from '../assets/scripts/platform/wraith-rewards.mjs'

function storage(t) {
  const db = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => db.get(key), setItem: (key, value) => db.set(key, value) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  return db
}

test('Secret Room accepts case and spacing variations exactly once', t => {
  const db = storage(t)
  assert.throws(() => claimCode(' '), /Enter a code/)
  for (const input of ['geometrydashcom', 'constructor', '__proto__', 'not-a-code'])
    assert.throws(() => claimCode(input), /Unknown/)
  assert.equal(db.size, 0)
  const first = claimCode('  Geometry DASH.com ')
  assert.equal(first.claimed, true)
  assert.equal(first.label, '500 Mana Orbs + 20 Diamonds + 1 Demon Key')
  assert.deepEqual(claimCode('geometrydash.com'), { ...first, claimed: false })
  assert.deepEqual(JSON.parse(db.get('wd.wraithCodes')), ['geometrydash.com'])
})

test('Permanent codes grant only their listed currency, preserving level progress', t => {
  storage(t)
  const codes = ['thickofit', 'skibidi', 'gullible', 'kingsamgd', 'v0rtrox', '67', 'robtopisnice',
    'bussin', 'wellmet', 'checksteam', 'key', 'iaminpain', 'geometrydash.com']
  for (const id of codes) assert.equal(claimCode(id).claimed, true)
  const balance = { orbs: 2499, nextKey: 1, keys: 2, earnedKeys: 4, diamonds: 13, online: 0 }
  applyCodeRewards(balance)
  assert.deepEqual(balance, { orbs: 3250, nextKey: 1, keys: 5, earnedKeys: 7, diamonds: 48, online: 0 })
})

test('Saved claims ignore duplicates, unknown IDs and injected reward values', t => {
  const db = storage(t)
  db.set('wd.wraithCodes', JSON.stringify(['67', '67', 'invalid', { orbs: 999999 }]))
  assert.deepEqual(claimedRewards(), [{ id: '67', label: '67 Mana Orbs' }])
  claimCode('key')
  assert.deepEqual(JSON.parse(db.get('wd.wraithCodes')), ['67', 'key'])
  db.set('wd.wraithCodes', '{')
  assert.deepEqual(claimedRewards(), [])
  globalThis.localStorage.setItem = () => { throw Error('Storage full') }
  assert.throws(() => claimCode('key'), /Storage full/)
  assert.deepEqual(claimedRewards(), [])
})

test('All code cosmetics have a matching Garage property and local atlas', t => {
  storage(t)
  const expected = [
    ['currentPlayer', 'player', { backondash: 409, citadel: 231, skylinept2: 309,
      randomgauntlet: 351, brainpowah47: 321, dualitygauntlet: 370 }],
    ['currentShip', 'ship', { retrospective: 121, duckstep: 146 }],
    ['currentBall', 'player_ball', { geometry: 90, ruins: 91 }],
    ['currentBird', 'bird', { cheatcodes: 138, buttonmasher: 63, putyahandsup: 71, ravenousbeasts: 51 }],
    ['currentWave', 'dart', { boogie: 92 }],
    ['currentRobot', 'robot', { backstreetboy: 37 }],
    ['currentSwing', 'swing', { noelelectra: 17 }],
  ]
  for (const [prop, prefix, codes] of expected) {
    for (const [code, number] of Object.entries(codes)) {
      const { icon } = claimCode(code)
      const base = prefix + '_' + number
      assert.deepEqual(icon, { prop, base })
      for (const ext of ['plist', 'png'])
        assert.ok(readFileSync(new URL('../assets/icons/' + base + '-hd.' + ext, import.meta.url)).length)
    }
  }
  const list = claimedRewards()
  assert.equal(list.length, 17)
  list[0].icon.base = 'invalid'
  assert.equal(claimCode('backondash').icon.base, 'player_409')
  const balance = { orbs: 0, diamonds: 0, keys: 0, earnedKeys: 0 }
  applyCodeRewards(balance)
  assert.deepEqual(balance, { orbs: 0, diamonds: 0, keys: 0, earnedKeys: 0 })
})
