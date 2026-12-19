const pending = new Map(),
  cache = new Map()
export const status = { message: 'No requests yet', requests: 0, bytes: 0, active: 0 }
const search = '/getGJLevels21.php'
const download = '/downloadGJLevel22.php'
const lists = '/getGJLevelLists.php'
const packs = '/getGJMapPacks21.php'
const gauntlets = '/getGJGauntlets21.php'
const collections = new Set([lists, packs, gauntlets])
const timedTypes = new Set([21, 22, 23])
const publicTypes = new Set([0, 1, 2, 3, 4, 6, 7, 10, 11])
const pageLimit = 48
// These are already part of this project. Only match verified GD IDs.
// In the original menu Bloodbath has a local slot number of 100.
const includedFiles = new Map([
  ['4284013', '4284013'], ['56199846', '56199846'],
  ['116489424', '116489424'], ['10565740', '100'],
])

// Only public browsing pages and explicitly requested, positive-ID downloads
// may survive a session. Give downloads their own bounded storage budget.
async function stored(path, query, record, levels) {
  if (!globalThis.caches) return
  const isLevel = path === download
  const pages = await caches.open(isLevel ? 'wd-download-v1' : 'wd-search-v1')
  const url = new URL('/_wd/' + (path === search ? 'search' : path.slice(1)) + '?' + query, location.origin)
  if (!record) return (await pages.match(url))?.json()
  // A small index lets an ID lookup skip unrelated bodies after a reload.
  // Keep it on the page itself so updates and eviction are atomic.
  const response = new Response(JSON.stringify(record))
  if (levels?.length <= 100 && publicSearch(query) && levels.every(row => /^[1-9]\d{0,9}$/.test(row[1])))
    response.headers.set('X-WD-Level-IDs', levels.map(row => row[1]).join(','))
  await pages.put(url, response)
  const keys = await pages.keys()
  const limit = isLevel ? 8 : pageLimit
  await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((k) => pages.delete(k)))
}
function pairs(line) {
  const a = line.split(':'),
    data = Object.create(null)
  for (let i = 0; i < a.length - 1; i += 2) data[a[i]] = a[i + 1]
  return data
}
export function fields(line) {
  const data = pairs(line)
  if (!/^\d+$/.test(data[1] || '') || !data[2]) throw Error('Unexpected GD level response')
  return data
}
export function results(text) {
  const [levels, users = '', audio = '', paging = ''] = text.split('#')
  if (!levels) throw Error('Empty GD response')
  const songs = new Map()
  for (const song of audio.split('~:~')) {
    const parts = song.split('~|~'), track = Object.create(null)
    for (let i = 0; i + 1 < parts.length; i += 2) track[parts[i]] = parts[i+1]
    if (track[1]) songs.set(track[1], {songName:track[2],songAuthor:track[4]})
  }
  const names = new Map(
    users.split('|').map((row) => {
      const [user, creator, accountId] = row.split(':')
      return [user, { creator, accountId }]
    }),
  )
  return {
    paging,
    levels: levels
      .split('|')
      .filter(Boolean)
      .map((row) => {
        const data = fields(row)
        return { ...data, ...names.get(data[6]), ...songs.get(data[35]) }
      }),
  }
}

const routes = new Set([
  '/getGJScores20.php',
  '/getGJMapPacks21.php',
  '/getGJGauntlets21.php',
  '/getGJLevelLists.php',
  '/getGJSongInfo.php',
  '/downloadGJLevel22.php',
  '/getGJLevels21.php',
  '/getGJDailyLevel.php',
  '/getGJUserInfo20.php',
])
function searchID(query) {
  const term = query.get('str')
  return +query.get('type') === 0 && /^[1-9]\d{0,9}$/.test(term) ? term : null
}
function validate(path, query, text) {
  if (!text || /^-\d+$/.test(text)) throw Error('No results or request rejected (' + (text || 'empty') + ')')
  if (path === search) {
    const { levels } = results(text)
    const id = searchID(query)
    if (!levels.length || (id && levels.some(row => row[1] !== id)))
      throw Error('Missing or mismatched level')
    return levels
  }
  if (path === download) {
    const data = fields(text.split('#')[0])
    if (!data[4] || (+query.get('levelID') > 0 && data[1] !== query.get('levelID')))
      throw Error('Missing or mismatched level')
  }
  if (collections.has(path)) {
    const rows = text.split('#')[0].split('|').filter(Boolean)
    if (!rows.length || rows.some((raw) => {
      const data = pairs(raw)
      return !/^\d+$/.test(data[1]) || !/(^|,)[1-9]\d*(,|$)/.test(data[path === lists ? 51 : 3])
    })) throw Error('Unexpected collection response')
  }
  if (path === '/getGJUserInfo20.php') profile(text, query.get('targetAccountID'))
  if (path === '/getGJDailyLevel.php' && !/^\d+\|\d+/.test(text))
    throw Error('Unexpected timed level response')
}

let snapshot
function loadSnapshot() {
  snapshot ??= fetch(new URL('../../data/gd-pages.json', import.meta.url), { signal: AbortSignal.timeout(5000) })
    .then(async (res) => {
      if (!res.ok) throw Error('No saved pages')
      const data = await res.json()
      if (!data?.pages || !Number.isFinite(data.time)) throw Error('Invalid saved pages')
      return data
    })
    .catch(() => { snapshot = null })
  return snapshot
}

// Match exactly the difficulty codes used by the browser, including auto,
// unrated, and the non-sequential GD demon tier values in property 43.
function matches(row, query) {
  const diff = row[25] === '1' ? -3 : row[17] === '1' ? -2 : Math.round(+row[9] / 10) || -1
  if (query.get('diff') && !query.get('diff').split(',').includes(String(diff))) return false
  const tier = +query.get('demonFilter')
  if (tier && (diff !== -2 || +row[43] !== [null, 3, 4, 0, 5, 6][tier])) return false
  if (query.get('len') && !query.get('len').split(',').includes(row[15])) return false
  if (+query.get('star') && !(+row[18] > 0)) return false
  if (+query.get('noStar') && +row[18] > 0) return false
  if (+query.get('featured') && !(+row[19] > 0)) return false
  if (+query.get('epic') && !(+row[42] > 0)) return false
  if (+query.get('coins') && !(+row[37] > 0 && row[38] === '1')) return false
  return true
}

const transportKeys = new Set(['page', 'type', 'str', 'gameVersion', 'binaryVersion', 'secret'])
const filters = new Set(['diff', 'demonFilter', 'len', 'star', 'noStar', 'featured', 'epic', 'coins'])
function publicSearch(query) {
  return publicTypes.has(+query.get('type')) &&
    [...query.keys()].every(key => transportKeys.has(key) || filters.has(key))
}
function snapshotPage(path, query, pages) {
  const page = Number(query.get('page') || 0)
  const type = Number(query.get('type') || (path === lists ? 6 : 0))
  const term = (query.get('str') || '').trim().toLowerCase()
  const extra = [...query.keys()].filter((key) => !transportKeys.has(key) && query.get(key))
  // Refuse a broader match when a requested filter cannot be represented.
  if (!Number.isSafeInteger(page) || page < 0 ||
      extra.some((key) => path !== search || !filters.has(key))) return
  const prefix = path.slice(1, -4) + ':'
  if (path === packs || path === gauntlets) return !term && !type && pages[prefix + page]
  if (path === lists && !term && type === 6) return pages[prefix + page]
  if (path === lists && (!term || type !== 0)) return
  if (path === search && !extra.length && type !== 10) {
    const exact = pages[prefix + type + ':' + page + (term ? ':' + term : '')]
    if (exact) return exact
  }
  if (path === search && ![0, 1, 2, 6, 10].includes(type)) return

  // Repage original rows, retaining their original creator and song metadata.
  // A type-10 request can span several saved ID batches in a different order.
  const ids = type === 10 ? new Set(term.split(',')) : null
  const items = new Map(), users = new Map(), songs = new Map()
  for (const [key, text] of Object.entries(pages)) {
    if (!key.startsWith(prefix) || typeof text !== 'string') continue
    if (path === search) {
      const sourceType = Number(key.split(':')[1])
      if (timedTypes.has(sourceType) || (type !== 0 && type !== 10 && type !== sourceType)) continue
    }
    const [records, creators = '', audio = ''] = text.split('#')
    for (const raw of records.split('|')) {
      if (!raw) continue
      const row = pairs(raw)
      if (!row[2] || items.has(row[1])) continue
      if (ids ? !ids.has(row[1]) : /^\d+$/.test(term) ? row[1] !== term : !row[2].toLowerCase().includes(term)) continue
      if (path === search && !matches(row, query)) continue
      items.set(row[1], { raw, user: row[path === lists ? 49 : 6], song: row[35] })
    }
    for (const raw of creators.split('|')) if (raw) users.set(raw.split(':', 1)[0], raw)
    if (path === search) {
      for (const raw of audio.split('~:~')) if (raw) songs.set(raw.split('~|~', 2)[1], raw)
    }
  }
  const order = ids ? [...ids].map((id) => items.get(id)).filter(Boolean) : [...items.values()]
  const slice = order.slice(page * 10, page * 10 + 10)
  if (!slice.length) return
  const join = (values, sep = '|') => [...new Set(values.filter(Boolean))].join(sep)
  const data = [join(slice.map((item) => item.raw)), join(slice.map((item) => users.get(item.user)))]
  if (path === search) data.push(join(slice.map((item) => songs.get(item.song)), '~:~'))
  data.push([order.length, page * 10, 10].join(':'))
  return data.join('#')
}

// Report how many rows can actually be opened on this device. Raw response
// metadata still describes the remote index, which may have thousands of pages.
function savedTotal(path, query, pages) {
  if (path !== search && path !== lists) return
  if ([...query.keys()].some(key => !transportKeys.has(key) && query.get(key))) return
  const type = Number(query.get('type') || (path === lists ? 6 : 0))
  const term = (query.get('str') || '').trim().toLowerCase()
  if (type === 10 || (path === lists && (type !== 6 || term))) return
  const key = path.slice(1,-4) + ':' + (path === search ? type + ':' : '')
  let count = 0
  for (let i = 0; ; i++) {
    const text = pages[key + i + (term ? ':' + term : '')]
    if (typeof text !== 'string') break
    count += text.split('#', 1)[0].split('|').filter(Boolean).length
  }
  return count || undefined
}

function fromPage(query, record, source) {
  if (typeof record?.data !== 'string' || !Number.isFinite(record.time)) return
  const data = snapshotPage(search, query, { 'getGJLevels21:0:0': record.data })
  if (data && !fields(data.split('#', 1)[0])[4])
    return { data, time: record.time, source, available: 1 }
}

async function cachedID(query) {
  const id = searchID(query)
  for (const [key, record] of [...cache].reverse()) {
    if (!key.startsWith(search) || !publicSearch(new URLSearchParams(key.slice(search.length)))) continue
    const match = fromPage(query, record, 'memory')
    if (match) return match
  }
  if (!globalThis.caches) return
  const pages = await caches.open('wd-search-v1')
  // Search the bounded public page cache newest first, never downloads,
  // timed events, private queries, or the per-player database.
  const keys = (await pages.keys()).slice(-pageLimit).reverse()
  async function readPage(key) {
    const url = new URL(key.url || key)
    if (url.origin !== location.origin || url.pathname !== '/_wd/search' || !publicSearch(url.searchParams)) return
    const response = await pages.match(key)
    const ids = response?.headers.get('X-WD-Level-IDs')
    if (!response || (ids && !ids.split(',').includes(id))) return
    const record = await response.json()
    validate(search, url.searchParams, record?.data)
    return fromPage(query, record, 'cache')
  }
  for (let i = 0; i < keys.length; i += 4) {
    const batch = await Promise.all(keys.slice(i, i + 4).map(key => readPage(key).catch(() => null)))
    const match = batch.find(Boolean)
    if (match) return match
  }
}

async function fallback(path, query, memory) {
  if (memory) return { ...memory, source: 'memory' }
  const disk = await stored(path, query).catch(() => null)
  if (typeof disk?.data === 'string' && Number.isFinite(disk.time)) {
    try {
      validate(path, query, disk.data)
      return { ...disk, source: 'cache' }
    } catch { /* Ignore corrupt entries. */ }
  }
  if (path === search && searchID(query) && +query.get('page') === 0 && publicSearch(query)) {
    const hit = await cachedID(query).catch(() => null)
    if (hit) return hit
  }
  const levelID = query.get('levelID')
  if (path === download && !includedFiles.has(levelID)) return
  const saved = await loadSnapshot()
  if (!saved) return
  if (path === download) {
    const match = snapshotPage(search, new URLSearchParams({str:levelID}), saved.pages)
    if (!match) return
    const file = await fetch('assets/levels/' + includedFiles.get(levelID) + '.txt', {
      signal: AbortSignal.timeout(15000),
    })
    if (!file.ok) return
    const packed = (await file.text()).trim()
    if (!/^H4sI[A-Za-z0-9+/_-]+=*$/.test(packed)) return
    const [row, creators] = match.split('#')
    const data = row + ':4:' + packed + '#' + creators
    validate(path,query,data)
    return {data,time:saved.time,source:'included'}
  }
  const data = snapshotPage(path, query, saved.pages)
  if (data) {
    validate(path, query, data)
    return { data, time: saved.time, source: 'snapshot', available: savedTotal(path, query, saved.pages) }
  }
}

function report(record, meta) {
  const { data, time, source } = record
  const saved = source !== 'live' && source !== 'gdbrowser'
  const message = source === 'gdbrowser' ? 'Public results via GDBrowser' :
    source === 'included' ? 'Playing the copy included with Geometry Web' :
    saved ? 'Saved results from ' + new Date(time).toLocaleString() : 'GD response received'
  status.message = message
  if (meta) Object.assign(meta, { time, source, saved, message, available: record.available })
  return data
}

export function publicData(path, params = {}, refresh = false, meta) {
  if (!routes.has(path)) throw Error('Unknown GD service')
  const query = new URLSearchParams(params)
  if (path === search) {
    // The SDK and Phaser omit different default fields. Share their cache.
    query.set('str', (query.get('str') || '').trim())
    query.set('page', query.get('page') || '0')
    query.set('type', query.get('type') || '0')
  }
  query.set('gameVersion', '22')
  query.set('binaryVersion', '51')
  query.set('secret', 'Wmfd2893gb7')
  query.sort()
  const body = query.toString(),
    key = path + body
  const canSave = collections.has(path) ||
    (path === search && !timedTypes.has(+query.get('type')) &&
      ![...query.keys()].some(key => /^(accountID|gjp2?|password|udid|uuid)$/i.test(key))) ||
    (path === download && /^[1-9]\d*$/.test(query.get('levelID')))
  if (pending.has(key)) return pending.get(key).then((record) => report(record, meta))
  const started = performance.now()
  status.requests++
  status.active++
  const work = (async () => {
    const controller = new AbortController()
    let timer, previous
    const saved = () => previous ??= fallback(path, query, cache.get(key)).catch(() => null)
    // Do not shorten the live request if this page has no saved equivalent.
    if (canSave && !refresh) {
      timer = setTimeout(async () => {
        if (await saved()) controller.abort()
      }, 2000)
    }
    try {
      let text, levels, source = 'live'
      const allowBrowser = path === search && canSave && window.useDirectInternet
      try {
        const res = await window.fetchGdApi(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(allowBrowser ? 4000 : 18000)]),
        })
        if (!res.ok) throw Error('HTTP ' + res.status)
        text = (await res.text()).trim()
        levels = validate(path, query, text)
      } catch (directError) {
        if (!allowBrowser || controller.signal.aborted || text === '-1') throw directError
        const { browserSearch } = await import('./browser-levels.mjs')
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
        text = await browserSearch(query, signal)
        if (!text) throw directError
        levels = validate(path, query, text)
        source = 'gdbrowser'
      }
      status.bytes += new Blob([text]).size
      const record = { data: text, time: Date.now() }
      if (canSave) {
        if (text.length < 2000000) {
          cache.delete(key)
          if (cache.size >= 12) cache.delete(cache.keys().next().value)
          cache.set(key, record)
        }
        if (text.length < (path === download ? 8000000 : 2000000)) stored(path, query, record, levels).catch(() => {})
      }
      return { ...record, source }
    } catch (error) {
      const backup = canSave && await saved()
      if (backup) return backup
      if (canSave && (error instanceof TypeError || ['TimeoutError','AbortError'].includes(error.name))) {
        status.message = path === download
          ? 'No playable copy available. Try a saved level or import a GMD file.'
          : 'Live service unavailable. No saved results for this request.'
        throw new Error(status.message, { cause: error })
      }
      status.message = error.message
      throw error
    } finally {
      clearTimeout(timer)
      status.active--
      status.ms = Math.round(performance.now() - started)
    }
  })().finally(() => pending.delete(key))
  pending.set(key, work)
  return work.then((record) => report(record, meta))
}
export async function levelFetch(path, options) {
  const meta = {}
  const data = await publicData(path, options.body, false, meta)
  return new Response(data, { headers: {
    'X-Body-Length': String(data.length),
    'X-WD-Source': meta.source,
    'X-WD-Time': String(meta.time),
  } })
}
export async function request(download, params) {
  const text = await publicData(download ? '/downloadGJLevel22.php' : '/getGJLevels21.php', params)
  return download ? fields(text.split('#')[0]) : results(text)
}
export function profile(text, id) {
  const values = text.split('#')[0].split(':'),
    map = Object.create(null)
  for (let i = 0; i < values.length - 1; i += 2) map[values[i]] = values[i + 1]
  if (!map[1] || !/^\d+$/.test(map[2]) || map[16] !== String(id))
    throw Error('Could not verify the requested public profile')
  return {
    name: map[1],
    account: map[16],
    player: map[2],
    stars: map[3],
    demons: map[4],
    creator: map[8],
    diamonds: map[46],
    moons: map[52],
  }
}

export function clearResponses() {
  cache.clear()
  snapshot = null
}

function positiveID(n) {
  if (!/^[1-9]\d{0,9}$/.test(String(n))) throw Error('Expected a positive level ID')
  return String(n)
}
function publicLevel(row) {
  return {
    id: row[1], name: row[2], creator: row.creator, accountId: row.accountId,
    playerId: row[6], stars: +row[18] || 0, likes: +row[14] || 0, downloads: +row[10] || 0,
    difficulty: row[25] === '1' ? 'Auto' : row[17] === '1' ? 'Demon' :
      ['Unrated', 'Easy', 'Normal', 'Hard', 'Harder', 'Insane'][Math.round(+row[9]/10)] || 'Unrated',
    featured: +row[19] > 0, demon: +row[17] === 1, length: +row[15], songId: row[35],
    songName: row.songName, songAuthor: row.songAuthor, fields: row,
  }
}

// Gameplay has its own per-player IndexedDB store. The HTTP cache is bounded
// and may have evicted the original reply. Keep profile data out of that cache.
async function profileCopy(id) {
  let entry, file
  try {
    const bookmarks = JSON.parse(window.WDStore?.getItem('gd_saved_online_levels') || '[]')
    entry = bookmarks.find(row => String(row?.id).replace(/^online_/, '') === id)
  } catch { /* The level database is independent of browser preferences. */ }
  try { file = await window.LevelDB?.load(id) } catch { /* Storage access is optional. */ }
  const data = file?.levelString || entry?.levelString
  if (typeof data !== 'string' || !data.trim()) return
  if (file?.fields?.[1] && String(file.fields[1]) !== id) return
  const name = file?.fields?.[2] || entry?.name
  if (!name) return
  const row = {
    1:id, 2:name, 10:entry?.downloads, 12:file?.officialSong ?? entry?.officialSong,
    14:entry?.likes, 15:entry?.length, 18:entry?.stars, 19:entry?.featured ? '1' : '0',
    35:file?.customSongID || entry?.customSongID || '0', 37:entry?.coins, 38:entry?.coinsVerified ? '1' : '0',
    42:entry?.epic, creator:entry?.author, accountId:entry?.accountId, songName:entry?.songName,
    songAuthor:entry?.songAuthor, ...file?.fields,
  }
  // Legacy saves use numbers for these fields. Phaser and API clients expect
  // the GD wire format's string values, and search must not include payloads.
  row[1] = id
  row[35] = String(row[35])
  delete row[4]
  return {
    source:'profile', saved:true, time:file?.savedAt ?? entry?.savedAt ?? null,
    message:'Using a level saved on this device', level:publicLevel(row), data,
    songOffset:file?.songOffset ?? entry?.songOffset ?? 0,
  }
}

async function searchLevels(term = '', options = {}, refresh = false) {
  const params = { type: 0, page: 0, ...options, str: String(term).trim() }
  if (!Number.isSafeInteger(+params.page) || +params.page < 0) throw Error('Invalid page')
  const meta = {}
  const page = results(await publicData(search, params, refresh, meta))
  const [total, offset, size] = page.paging.split(':').map(Number)
  return { ...meta, total: meta.available ?? total, offset, size, levels: page.levels.map(publicLevel) }
}
// The public service is read-only and separate from editable project saves.
export const onlineAPI = Object.freeze({
  search: searchLevels,
  async get(levelID, { refresh = false } = {}) {
    const key = positiveID(levelID)
    try {
      const { levels, ...meta } = await searchLevels(key, {}, refresh)
      const level = levels.find(row => row.id === key)
      if (!level) throw Error('No matching level')
      return { ...meta, level }
    } catch (error) {
      const saved = await profileCopy(key)
      if (!saved) throw error
      const {data, ...metadata} = saved
      status.message = metadata.message
      return metadata
    }
  },
  async download(levelID, { preferSaved = false } = {}) {
    const key = positiveID(levelID)
    const meta = {}
    let previous
    const profile = () => previous ??= profileCopy(key)
    if (preferSaved) {
      const saved = await profile()
      if (saved) {
        status.message = saved.message
        return saved
      }
    }
    try {
      const text = await publicData(download, {levelID: key}, false, meta)
      const [raw, ...sections] = text.split('#')
      const row = fields(raw)
      const author = sections.find(part => part.startsWith(row[6] + ':'))
      if (author) [,row.creator,row.accountId] = author.split(':')
      return { ...meta, level: publicLevel(row), data: row[4] }
    } catch (error) {
      const saved = await profile()
      if (!saved) throw error
      status.message = saved.message
      return saved
    }
  },
})
