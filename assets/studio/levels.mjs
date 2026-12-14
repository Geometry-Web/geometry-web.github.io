const pending = new Map(),
  cache = new Map()
export const status = { message: 'No requests yet' }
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
  const names = new Map(users.split('|').map((row) => row.split(':')))
  return {
    paging,
    levels: levels
      .split('|')
      .filter(Boolean)
      .map((row) => {
        const data = fields(row)
        return { ...data, creator: names.get(data[6]) }
      }),
  }
}
export function request(download, params) {
  const path = download ? '/downloadGJLevel22.php' : '/getGJLevels21.php'
  const body = new URLSearchParams({
    ...params,
    gameVersion: 22,
    binaryVersion: 51,
    secret: 'Wmfd2893gb7',
  }).toString()
  const key = path + body
  if (pending.has(key)) return pending.get(key)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.time < 60000) {
    status.message = 'Cached response'
    return Promise.resolve(hit.data)
  }
  const start = performance.now()
  const promise = (async () => {
    try {
      const response = await window.fetchGdApi(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(18000),
      })
      const text = (await response.text()).trim()
      if (!response.ok || !text || /^-\d+$/.test(text))
        throw Error('No results or service rejected request (' + (text.slice(0, 6) || response.status) + ')')
      const data = download ? fields(text.split('#')[0]) : results(text)
      if (download && (!data[4] || (params.levelID > 0 && data[1] != params.levelID)))
        throw Error('Missing or mismatched level download')
      status.message = 'Response received via GD transport'
      if (cache.size >= 12) cache.delete(cache.keys().next().value)
      cache.set(key, { data, time: Date.now() })
      if (!download) stored(key, data).catch(() => {})
      return data
    } catch (error) {
      status.message = error.message
      if (!download && !/No results|rejected/.test(error.message)) {
        const offline = await stored(key).catch(() => null)
        if (offline) {
          status.message += ' · Saved results from ' + new Date(offline.time).toLocaleString()
          return offline.data
        }
      }
      throw error
    } finally {
      status.ms = Math.round(performance.now() - start)
    }
  })().finally(() => pending.delete(key))
  pending.set(key, promise)
  return promise
}
