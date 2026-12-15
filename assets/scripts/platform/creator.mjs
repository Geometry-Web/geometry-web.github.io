import { publicData } from './levels.mjs?v=3'
import { el, row, input, button, sheet, readLocal, storeLocal } from './controls.mjs?v=3'
import { totals } from './progress.mjs'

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
    return { id: info[1], name, ids, author: info[50] }
  })
  const paging = sections.find((s) => /^\d+:\d+:\d+$/.test(s))
  return { data, count: Number(paging?.split(':')[0]) || data.length }
}

function browse(scene, kind, initial = 0, filter = '') {
  const [title, route] = routes[kind]
  const panel = sheet(scene, title)
  const actions = row(panel.inner)
  const list = el(panel.inner, 'div')
  let page = initial, serial = 0
  const local = ['highscore','gauntlets'].includes(kind)
  const query = kind === 'lists' ? input(actions, 'List name or ID', filter) : null
  if (query) button(actions, 'Search', () => { page = 0; load() })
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
    const params = kind === 'highscore' ? { type: filter || 'top', count: 100 } :
      kind === 'lists' ? { type: 0, str: query.value.trim(), featured: query.value.trim() ? 0 : 1, page } :
      kind === 'mapPacks' ? { page } : {}
    try {
      const result = parseCollection(await publicData('/' + route + '.php', params, force), kind)
      if (!panel.root.open || serial !== request) return
      const completed = new Set(readLocal('gd_completedSet'))
      const data = local ? result.data.slice(page*10, page*10+10) : result.data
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
              () => { scene._openCreatorMenu(); browse(scene, kind, page, query?.value || filter) })
          })
        }
      }
      prev.disabled = page === 0
      next.disabled = (page+1)*10 >= result.count
      panel.status.textContent = 'Page ' + (page+1) + ' of ' + Math.max(1, Math.ceil(result.count/10))
    } catch (err) {
      if (request !== serial || !panel.root.open) return
      panel.status.textContent = err.message
      el(list, 'p', 'No results were returned. Try again or connect the local companion.')
      button(list, 'Companion', () => window.WD.geode(scene))
      prev.disabled = page === 0
    }
  }
  load()
}
const main = () => window.allLevels.filter((level) => /^level_([1-9]|1\d|2[0-2])$/.test(level[2]))
function select(scene, panel, level) {
  panel.close()
  scene._closeCreatorMenu(true)
  scene._creatorMenuOpen = false
  window.currentlevel = [...level]
  scene._openLevelSelect()
}

function levelMap(scene) {
  const p = sheet(scene, 'The Map')
  el(p.inner, 'p', 'Main levels • Normal mode best on this device')
  const grid = el(p.inner, 'div', null, 'wd-route')
  main().forEach((lvl, index) => {
    const record = Math.floor(Number(localStorage.getItem('bestPercent_' + lvl[2])) || 0)
    const b = button(grid, (index+1) + '. ' + lvl[1] + '\n' + record + '%', () => select(scene, p, lvl))
    b.classList.toggle('finished', record >= 100)
  })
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
const names = ['Fire','Ice','Poison','Shadow','Lava','Earth','Blood','Metal','Light','Soul']
function paths(scene) {
  const p = sheet(scene, 'Paths')
  const score = totals()
  const record = readLocal('wd.paths', { earned: {} })
  el(p.inner,'p','Choose one path. Each new star or moon advances your active path on this device.')
  names.forEach((name) => {
    const r = row(p.inner)
    const points = record.earned[name] || 0
    el(r,'b',name)
    const bar = el(r, 'progress')
    bar.max = 1000
    bar.value = points
    bar.setAttribute('aria-label',name)
    el(r, 'span', points + ' / 1000')
    if (points >= 1000) el(r,'small','Complete')
    else if (record.active === name) el(r,'small','Active')
    else button(r,'Activate',()=>{
      record.active = name
      record.base = score.stars + score.moons
      storeLocal('wd.paths',record)
      paths(scene)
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

function versus(scene) {
  const p = sheet(scene, 'Versus')
  el(p.inner, 'p', 'Local two-player challenge • Take turns on one device. Each player gets one normal-mode attempt. Return here after each turn.')
  const match = readLocal('wd.versus', null)
  if (!match) {
    const names = [1,2].map((i) => input(p.inner, 'Player ' + i, 'Player ' + i))
    const levels = main()
    const choice = el(p.inner, 'select')
    choice.setAttribute('aria-label','Level')
    for (const lvl of levels) el(choice, 'option', lvl[1]).value = lvl[2]
    button(p.inner, 'Start challenge', () => {
      const players = names.map((n) => n.value.trim().slice(0,20))
      if (!players.every(Boolean) || players[0] === players[1]) throw Error('Enter two different player names.')
      storeLocal('wd.versus', { players, level: choice.value, results: [] })
      versus(scene)
    })
    return
  }
  const lvl = main().find((l) => l[2] === match.level)
  el(p.inner, 'h3', lvl[1])
  match.players.forEach((name, i) => el(p.inner,'p', name + ' • ' + (match.results[i] == null ? 'Waiting' : match.results[i] + '%')))
  if (match.results.length === 2) {
    const [a,b] = match.results
    el(p.inner, 'h3', a === b ? 'Draw' : match.players[+(a<b)] + ' wins')
  } else button(p.inner, 'Play as ' + match.players[match.results.length], () => {
    match.armed = true
    storeLocal('wd.versus',match)
    select(scene, p, lvl)
  })
  button(p.footer,'End challenge', () => { localStorage.removeItem('wd.versus'); versus(scene) })
}
export function scoreTurn(id, percent) {
  const match = readLocal('wd.versus', null)
  if (!match?.armed || match.level !== id || match.results.length >= 2) return
  match.results.push(percent)
  match.armed = false
  storeLocal('wd.versus', match)
}
export function creatorFeature(scene, kind) {
  if (routes[kind]) return browse(scene, kind)
  return { map: levelMap, challenge: quests, versus, paths }[kind](scene)
}
