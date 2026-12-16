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

// Only public browsing pages and explicitly requested, positive-ID downloads
// may survive a session. Give downloads their own bounded storage budget.
async function stored(path, query, record) {
  if (!globalThis.caches) return
  const isLevel = path === download
  const pages = await caches.open(isLevel ? 'wd-download-v1' : 'wd-search-v1')
  const url = new URL('/_wd/' + (path === search ? 'search' : path.slice(1)) + '?' + query, location.origin)
  if (!record) return (await pages.match(url))?.json()
  await pages.put(url, new Response(JSON.stringify(record)))
  const keys = await pages.keys()
  const limit = isLevel ? 8 : 48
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
  const [levels, users = '', , paging = ''] = text.split('#')
  if (!levels) throw Error('Empty GD response')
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
        return { ...data, ...names.get(data[6]) }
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
function validate(path, query, text) {
  if (!text || /^-\d+$/.test(text)) throw Error('No results or request rejected (' + (text || 'empty') + ')')
  if (path === search) results(text)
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

async function fallback(path, query, memory) {
  if (memory) return { ...memory, source: 'memory' }
  const disk = await stored(path, query).catch(() => null)
  if (typeof disk?.data === 'string' && Number.isFinite(disk.time)) {
    try {
      validate(path, query, disk.data)
      return { ...disk, source: 'cache' }
    } catch { /* Ignore corrupt entries. */ }
  }
  if (path === download) return
  const saved = await loadSnapshot()
  if (!saved) return
  const data = snapshotPage(path, query, saved.pages)
  if (data) {
    validate(path, query, data)
    return { data, time: saved.time, source: 'snapshot' }
  }
}

function report(record, meta) {
  const { data, time, source } = record
  const saved = source !== 'live'
  const message = saved ? 'Saved results from ' + new Date(time).toLocaleString() : 'GD response received'
  status.message = message
  if (meta) Object.assign(meta, { time, source, saved, message })
  return data
}

export function publicData(path, params = {}, refresh = false, meta) {
  if (!routes.has(path)) throw Error('Unknown GD service')
  const query = new URLSearchParams(params)
  query.set('gameVersion', '22')
  query.set('binaryVersion', '51')
  query.set('secret', 'Wmfd2893gb7')
  query.sort()
  const body = query.toString(),
    key = path + body
  const canSave = collections.has(path) ||
    (path === search && !timedTypes.has(+query.get('type'))) ||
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
      const res = await window.fetchGdApi(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]),
      })
      if (!res.ok) throw Error('HTTP ' + res.status)
      const text = (await res.text()).trim()
      status.bytes += new Blob([text]).size
      validate(path, query, text)
      const record = { data: text, time: Date.now() }
      if (canSave) {
        if (text.length < 2000000) {
          cache.delete(key)
          if (cache.size >= 12) cache.delete(cache.keys().next().value)
          cache.set(key, record)
        }
        if (text.length < (path === download ? 8000000 : 2000000)) stored(path, query, record).catch(() => {})
      }
      return { ...record, source: 'live' }
    } catch (error) {
      const backup = canSave && await saved()
      if (backup) return backup
      if (canSave && (error instanceof TypeError || ['TimeoutError','AbortError'].includes(error.name))) {
        status.message = path === download
          ? 'Download unavailable. No saved copy of this level on this device.'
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
    fields: row,
  }
}
async function searchLevels(term = '', options = {}) {
  const params = { type: 0, page: 0, ...options, str: String(term).trim() }
  if (!Number.isSafeInteger(+params.page) || +params.page < 0) throw Error('Invalid page')
  const meta = {}
  const page = results(await publicData(search, params, false, meta))
  const [total, offset, size] = page.paging.split(':').map(Number)
  return { ...meta, total, offset, size, levels: page.levels.map(publicLevel) }
}
// The public service is read-only and separate from editable project saves.
export const onlineAPI = Object.freeze({
  search: searchLevels,
  async get(levelID) {
    const key = positiveID(levelID)
    const { levels, ...meta } = await searchLevels(key)
    const level = levels.find(row => row.id === key)
    if (!level) throw Error('No matching level')
    return { ...meta, level }
  },
  async download(levelID) {
    const meta = {}
    const text = await publicData(download, {levelID: positiveID(levelID)}, false, meta)
    const row = fields(text.split('#')[0])
    return { ...meta, level: publicLevel(row), data: row[4] }
  },
})
