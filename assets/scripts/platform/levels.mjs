const pending = new Map(),
  cache = new Map()
export const status = { message: 'No requests yet', requests: 0, bytes: 0, active: 0 }
// Only public search pages are cached on disk. Timed downloads must stay fresh.
async function stored(key, data) {
  if (!globalThis.caches) return
  const pages = await caches.open('wd-search-v1')
  const url = new URL('/_wd/search?' + key.split('.php')[1], location.origin)
  if (!data) return (await pages.match(url))?.json()
  await pages.put(url, new Response(JSON.stringify({ data, time: Date.now() })))
  const keys = await pages.keys()
  await Promise.all(keys.slice(0, Math.max(0, keys.length - 24)).map((k) => pages.delete(k)))
}
export function fields(line) {
  const a = line.split(':'),
    data = Object.create(null)
  for (let i = 0; i < a.length - 1; i += 2) data[a[i]] = a[i + 1]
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
export function publicData(path, params = {}, refresh = false) {
  if (!routes.has(path)) throw Error('Unknown GD service')
  const query = new URLSearchParams(params)
  query.set('gameVersion', '22')
  query.set('binaryVersion', '51')
  query.set('secret', 'Wmfd2893gb7')
  query.sort()
  const body = query.toString(),
    key = path + body
  const search = path === '/getGJLevels21.php'
  const hit = cache.get(key)
  if (pending.has(key)) return pending.get(key)
  if (!refresh && hit && Date.now() - hit.time < 60000) {
    status.message = 'Cached response'
    return Promise.resolve(hit.data)
  }
  const started = performance.now()
  status.requests++
  status.active++
  const work = (async () => {
    try {
      const res = await window.fetchGdApi(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(18000),
      })
      if (!res.ok) throw Error('HTTP ' + res.status)
      const text = (await res.text()).trim()
      status.bytes += new Blob([text]).size
      if (!text || /^-\d+$/.test(text))
        throw Error('No results or request rejected (' + (text || 'empty') + ')')
      if (search) results(text)
      if (path === '/downloadGJLevel22.php') {
        const data = fields(text.split('#')[0])
        if (!data[4] || (+query.get('levelID') > 0 && data[1] !== query.get('levelID')))
          throw Error('Missing or mismatched level')
      }
      if (path === '/getGJUserInfo20.php') profile(text, query.get('targetAccountID'))
      if (path === '/getGJDailyLevel.php' && !/^\d+\|\d+/.test(text))
        throw Error('Unexpected timed level response')
      status.message = 'GD response received'
      if (text.length < 2000000 && +query.get('levelID') >= 0 && !['/getGJDailyLevel.php', '/getGJSongInfo.php'].includes(path)) {
        if (cache.size >= 12) cache.delete(cache.keys().next().value)
        cache.set(key, { data: text, time: Date.now() })
      }
      if (search) stored(key, text).catch(() => {})
      return text
    } catch (error) {
      status.message = error.message
      if (search && !/No results/.test(error.message)) {
        const offline = await stored(key).catch(() => null)
        if (typeof offline?.data === 'string') {
          status.message += ' • Saved results from ' + new Date(offline.time).toLocaleString()
          return offline.data
        }
      }
      throw error
    } finally {
      status.active--
      status.ms = Math.round(performance.now() - started)
    }
  })().finally(() => pending.delete(key))
  pending.set(key, work)
  return work
}
export async function levelFetch(path, options) {
  const data = await publicData(path, options.body)
  return new Response(data, { headers: { 'X-Body-Length': String(data.length) } })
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

export function clearResponses() { cache.clear() }
