import { readLocal, storeLocal } from './controls.mjs?v=3'

// Persist only code IDs. Quantities and Garage selections come from this table.
const storageKey = 'wd.wraithCodes'
const rewards = new Map([
  ...['thickofit', 'skibidi', 'gullible', 'kingsamgd', 'v0rtrox'].map(id => [id, { orbs: 1 }]),
  ['67', { orbs: 67 }],
  ['robtopisnice', { orbs: 10 }],
  ['bussin', { orbs: 69 }],
  ['wellmet', { diamonds: 5 }],
  ['checksteam', { keys: 1 }],
  ['key', { keys: 1 }],
  ['iaminpain', { orbs: 100, diamonds: 10 }],
  ['geometrydash.com', { orbs: 500, diamonds: 20, keys: 1 }],
])

const garage = {
  Cube: ['currentPlayer', 'player'],
  Ball: ['currentBall', 'player_ball'],
  Ship: ['currentShip', 'ship'],
  UFO: ['currentBird', 'bird'],
  Robot: ['currentRobot', 'robot'],
  Swing: ['currentSwing', 'swing'],
  Wave: ['currentWave', 'dart'],
}
for (const [id, kind, number] of [
  ['backondash', 'Cube', 409],
  ['geometry', 'Ball', 90],
  ['citadel', 'Cube', 231],
  ['retrospective', 'Ship', 121],
  ['ruins', 'Ball', 91],
  ['cheatcodes', 'UFO', 138],
  ['backstreetboy', 'Robot', 37],
  ['noelelectra', 'Swing', 17],
  ['duckstep', 'Ship', 146],
  ['skylinept2', 'Cube', 309],
  ['boogie', 'Wave', 92],
  ['buttonmasher', 'UFO', 63],
  ['putyahandsup', 'UFO', 71],
  ['randomgauntlet', 'Cube', 351],
  ['brainpowah47', 'Cube', 321],
  ['dualitygauntlet', 'Cube', 370],
  ['ravenousbeasts', 'UFO', 51],
]) {
  const [prop, prefix] = garage[kind]
  rewards.set(id, { label: kind + ' ' + number, icon: { prop, base: prefix + '_' + number } })
}

function savedIds() {
  return new Set(readLocal(storageKey).filter(id => rewards.has(id)))
}

function describe(id) {
  const reward = rewards.get(id)
  if (reward.icon) return { id, label: reward.label, icon: { ...reward.icon } }
  const parts = []
  if (reward.orbs) parts.push(reward.orbs + (reward.orbs === 1 ? ' Mana Orb' : ' Mana Orbs'))
  if (reward.diamonds) parts.push(reward.diamonds + ' Diamonds')
  if (reward.keys) parts.push(reward.keys + ' Demon Key')
  return { id, label: parts.join(' + ') }
}

export function claimCode(input) {
  const id = String(input ?? '').toLowerCase().replace(/\s+/g, '')
  if (!id) throw Error('Enter a code.')
  if (!rewards.has(id)) throw Error('Unknown or unsupported Secret Room code.')
  const ids = savedIds()
  const claimed = !ids.has(id)
  if (claimed) storeLocal(storageKey, [...ids, id])
  return { ...describe(id), claimed }
}

export function claimedRewards() {
  return Array.from(savedIds(), describe)
}

// Calculate level-earned keys first so bonus orbs never earn another key.
export function applyCodeRewards(totals) {
  for (const id of savedIds()) {
    const { orbs = 0, diamonds = 0, keys = 0 } = rewards.get(id)
    totals.orbs += orbs
    totals.diamonds += diamonds
    totals.earnedKeys += keys
    totals.keys += keys
  }
}
