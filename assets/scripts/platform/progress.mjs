import { addTreasure } from './rewards.mjs?v=2'
import { readLocal, storeLocal } from './controls.mjs?v=3'

// Main levels use their published star and mana orb awards on first completion.
const mainStars = [1,2,3,4,5,6,7,8,9,10,11,12,10,14,12,12,10,14,10,15,12,12]
const fields = [
  ['Stars', 'GJ_starsIcon', 'stars'],
  ['Moons', 'GJ_moonsIcon', 'moons'],
  ['Secret Coins', 'GJ_coinsIcon', 'secret'],
  ['User Coins', 'GJ_coinsIcon2', 'user'],
  ['Mana Orbs', 'currencyOrbIcon', 'orbs'],
  ['Diamonds', 'GJ_diamondsIcon', 'diamonds'],
  ['Diamond Shards', 'currencyDiamondIcon', 'shards'],
  ['Demon Keys', 'GJ_bigKey', 'keys'],
]
export function recordOnline(key, level) {
  if (!level || key !== 'online_' + String(level.id).replace(/^online_/, '')) return
  const ledger = readLocal('wd.awards', {})
  if (ledger[key]) return
  const stars = Math.min(10, Math.max(0, parseInt(level.stars, 10) || 0))
  const daily = !!(level.isDaily || ['daily','weekly','event'].includes(level.levelKind))
  ledger[key] = {
    stars: +level.length === 5 ? 0 : stars, moons: +level.length === 5 ? stars : 0,
    orbs: stars ? [0, 50, 50, 100, 125, 150, 175, 200, 225, 250, 500][stars] : 0,
    diamonds: daily ? stars + 2 : 0, daily: !!level.isDaily, demon: stars === 10,
  }
  storeLocal('wd.awards', ledger)
}
export function totals() {
  const totals = { stars: 0, moons: 0, orbs: 0, diamonds: 0, online: 0, daily: 0, demons: 0,
    secret: window._totalsecretcoins || 0, user: window._totalusercoins || 0 }
  for (const key of new Set(readLocal('gd_completedSet'))) {
    const floor = /^level_500([1-4])$/.exec(key)
    if (floor) {
      const moons = [5, 6, 7, 7][Number(floor[1]) - 1]
      totals.moons += moons
      totals.orbs += (moons + 1) * 25
      continue
    }
    const stars = mainStars[Number(/^level_(\d+)$/.exec(key)?.[1]) - 1]
    if (!stars) continue
    totals.stars += stars
    totals.orbs += stars >= 14 ? 500 : (stars + 1) * 25
    if (stars >= 14) totals.demons++
  }
  for (const award of Object.values(readLocal('wd.awards', {}))) {
    totals.online++
    if (award.daily) totals.daily++
    if (award.demon) totals.demons++
    for (const name of ['stars','moons','orbs','diamonds']) totals[name] += Number(award[name]) || 0
  }
  totals.diamonds += readLocal('wd.questDiamonds', 0)
  addTreasure(totals)
  totals.shards = Math.max(0, totals.diamonds - readLocal('wd.diamondsSpent', 0))
  return totals
}
export function garageProgress(scene, width) {
  const balance = totals()
  const group = scene.add.container(width - 42, 28).setDepth(105).setScrollFactor(0)
  fields.forEach(([label, frame, key], i) => {
    const y = 43 * i
    const symbol = scene.add.image(0, y, 'GJ_GameSheet03', frame + '_001.png').setName('wd-' + label)
    symbol.setScale(33 / Math.max(symbol.width, symbol.height))
    const amount = scene.add.bitmapText(-24, y, 'bigFont', String(balance[key]), 27).setOrigin(1, 0.5)
    scene._fitBitmapText(amount, 78)
    group.add([symbol, amount])
  })
  return group
}
export function statRows() {
  const t = totals()
  return [...fields.filter(([, , key]) => !['secret', 'user'].includes(key)).map(([label, , key]) => [label, t[key]]),
    ['Online Levels', t.online], ['Demons', t.demons], ['Daily Levels', t.daily]]
    .map(([label, value]) => ({ label: label + ':', value: String(value) }))
}
