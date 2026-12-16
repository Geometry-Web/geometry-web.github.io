import { paths } from './paths.mjs'
import { publicData } from './levels.mjs?v=4'
import { el, row, button, sheet, readLocal, storeLocal } from './controls.mjs?v=3'
import { showCollections, collectionDetails } from './collections.mjs?v=1'
import { totals } from './progress.mjs?v=6'

const routes = {
  highscore: ['Scores','getGJScores20'],
  gauntlets: ['Gauntlets','getGJGauntlets21'],
  mapPacks: ['Map Packs','getGJMapPacks21'],
  lists: ['Lists','getGJLevelLists'],
}
const gauntlets = ['Fire','Ice','Poison','Shadow','Lava','Bonus','Chaos','Demon','Time','Crystal','Magic','Spike','Monster','Doom','Death']
export function parseCollection(text, kind) {
  const sections = text.split('#')
  const data = sections[0].split('|').filter(Boolean).map((raw) => {
    const parts = raw.split(':')
    const info = Object.create(null)
    for (let i = 0; i + 1 < parts.length; i += 2) info[parts[i]] = parts[i+1]
    if (kind === 'highscore') {
      if (!info[1] || !/^\d+$/.test(info[16]) || !/^\d+$/.test(info[3])) throw Error('Unexpected leaderboard response.')
      return { name: info[1], rank: info[6], stars: info[3], moons: info[52], account: info[16], creator: info[8] }
    }
    const ids = (info[kind === 'lists' ? 51 : 3] || '').split(',').filter((id) => /^[1-9]\d*$/.test(id))
    if (!ids.length || !/^\d+$/.test(info[1])) throw Error('Unexpected collection response.')
    const name = kind === 'gauntlets' ? (gauntlets[info[1]-1] || 'Gauntlet ' + info[1]) : info[2]
    return { id: info[1], name, ids, author: info[50], ...collectionDetails(info, kind) }
  })
  const paging = sections.find((s) => /^\d+:\d+:\d+$/.test(s))
  return { data, count: Number(paging?.split(':')[0]) || data.length }
}

function browse(scene, kind, initial = 0, filter = '') {
  const [title, route] = routes[kind]
  if (kind === 'lists' || kind === 'mapPacks')
    return showCollections(scene, kind, title, route, parseCollection, initial, filter)
  const panel = sheet(scene, title)
  const actions = row(panel.inner)
  const list = el(panel.inner, 'div')
  let page = initial, serial = 0
  if (kind === 'highscore') {
    for (const [key, label] of [['top','Stars'],['creators','Creators']])
      button(actions, label, () => { filter = key; page = 0; load() })
  }
  button(actions, 'Refresh', () => load(true))
  const prev = button(panel.footer, 'Prev', () => { page--; load() })
  const next = button(panel.footer, 'Next', () => { page++; load() })
  async function load(force = false) {
    const request = ++serial
    list.replaceChildren()
    panel.status.textContent = 'Loading…'
    prev.disabled = next.disabled = true
    const params = kind === 'highscore' ? { type: filter || 'top', count: 100 } : {}
    try {
      const meta = {}
      const result = parseCollection(await publicData('/' + route + '.php', params, force, meta), kind)
      if (!panel.root.open || serial !== request) return
      const completed = new Set(readLocal('gd_completedSet'))
      const data = result.data.slice(page*10, page*10+10)
      for (const entry of data) {
        const card = row(list)
        card.classList.add('wd-collection')
        if (kind === 'highscore') {
          el(card, 'b', '#' + entry.rank + '  ' + entry.name)
          el(card, 'span', filter === 'creators' ? entry.creator + ' creator points' : entry.stars + ' stars')
          button(card, 'Profile', () => window.WD.account(scene, entry.account, true))
          continue
        }
        const complete = entry.ids.filter((id) => completed.has('online_' + id)).length
        el(card, 'b', entry.name + (entry.author ? ' by ' + entry.author : ''))
        el(card, 'span', complete + ' / ' + entry.ids.length)
        // The level search endpoint supports up to ten IDs per batch.
        for (let i = 0; i < entry.ids.length; i += 10) {
          const ids = entry.ids.slice(i, i + 10)
          button(card, entry.ids.length <= 10 ? 'View' : (i+1) + '–' + (i+ids.length), () => {
            panel.close()
            scene._openOnlineLevelsScene({ type: 10, str: ids.join(',') }, () => scene._closeCreatorMenu(true),
              () => { scene._openCreatorMenu(); browse(scene, kind, page, filter) })
          })
        }
      }
      prev.disabled = page === 0
      next.disabled = (page+1)*10 >= result.count
      panel.status.textContent = (meta.saved ? meta.message+' • ' : '')+'Page ' + (page+1) + ' of ' + Math.max(1, Math.ceil(result.count/10))
    } catch (err) {
      if (request !== serial || !panel.root.open) return
      panel.status.textContent = err.message
      el(list, 'p', 'No results were returned. Check the connection and retry.')
      prev.disabled = page === 0
    }
  }
  load()
}
function quests(scene) {
  const p = sheet(scene, 'Quests')
  const today = new Date().toISOString().slice(0,10)
  const values = [scene._totalJumps, window._completedLevels, window._totalsecretcoins + window._totalusercoins]
  let log = readLocal('wd.quests', null)
  if (log?.date !== today) {
    log = { date: today, base: values, claimed: [] }
    storeLocal('wd.quests', log)
  }
  el(p.inner, 'p', 'Local daily quests • Resets at midnight UTC')
  const data = [['Jump 25 times',25],['Complete a new level',1],['Collect a new coin',1]]
  data.forEach(([name, goal], i) => {
    const progress = Math.max(0, values[i] - log.base[i])
    const r = row(p.inner)
    el(r,'b',name)
    el(r,'span',Math.min(goal,progress) + ' / ' + goal)
    if (log.claimed.includes(i)) el(r, 'small', 'Claimed')
    else if (progress >= goal) button(r, 'Claim 2 diamonds', () => {
      if (log.claimed.includes(i)) return
      log.claimed.push(i)
      storeLocal('wd.quests', log)
      storeLocal('wd.questDiamonds', readLocal('wd.questDiamonds',0) + 2)
      quests(scene)
    })
  })
}
export function advancePath() {
  const record = readLocal('wd.paths', null)
  if (!record?.active) return
  const score = totals()
  const points = score.stars + score.moons
  const name = record.active
  record.earned[name] = Math.min(1000, (record.earned[name] || 0) + Math.max(0, points - record.base))
  record.base = points
  storeLocal('wd.paths',record)
}

export function creatorFeature(scene, kind) {
  if (routes[kind]) return browse(scene, kind)
  return kind === 'paths' ? paths(scene, advancePath) : quests(scene)
}
