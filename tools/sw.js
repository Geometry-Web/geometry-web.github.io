// Only the app's immutable build and public game files are cacheable.
// Remote accounts, submissions, music APIs, partial responses and user data
// never enter the game cache.
const version = '__REVISION__'
const prefix = 'geometry-web-static-'
const name = prefix + version
const root = new URL(self.registration.scope)
const home = new URL('index.html', root).href
const paths = /^(?:app|assets\/(?:levels|scripts\/(?:libs|platform)|ui-graphics|icons|fonts|sound|game-sprites|geode|data)|wd_branding)\/[-a-z0-9_./%]+\.(?:wasm|txt|m?js|css|json|bin|png|webp|jpg|mp3|ogg|fnt|plist)$/i
const pending = new Map()
let db, bucket
const cache = () => bucket ||= caches.open(name)

function database() {
  return db ||= new Promise((resolve, reject) => {
    const opening = indexedDB.open('GeometryWebMedia', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('assets')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => resolve(opening.result)
  })
}

async function records(mode, run) {
  const connection = await database()
  return new Promise((resolve, reject) => {
    const tx = connection.transaction('assets', mode)
    const request = run(tx.objectStore('assets'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
const inDB = url => /\.(?:json|txt|fnt|plist)$/.test(url)
async function lookup(url) {
  if (!inDB(url)) return (await cache()).match(url)
  const item = await records('readonly', store => store.get(url))
  if (item?.version === version) return new Response(item.blob, {headers:{'Content-Type':item.type}})
}
async function storeResponse(url, response) {
  if (response.status !== 200 || (response.redirected && url !== home) || /no-store|private/i.test(response.headers.get('cache-control'))) return
  if (response.redirected) {
    if (response.url !== root.href) return
    response = new Response(response.body, {headers:response.headers})
  }
  const type = response.headers.get('content-type') || ''
  if (url !== home && type.includes('text/html')) return
  if (!inDB(url)) return (await cache()).put(url, response)
  const blob = await response.blob()
  await records('readwrite', store => store.put({version, type, blob}, url))
}

function assetURL(url) {
  const u = new URL(url)
  if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname) ||
      (!paths.test(u.pathname.slice(root.pathname.length)) && u.pathname !== root.pathname + 'register.js') ||
      (u.search && !/^\?v=\d+$/.test(u.search))) return
  return u.href
}
async function load(url, request) {
  const found = await lookup(url).catch(() => null)
  if (found) return found
  const response = await fetch(request || new Request(url, {cache:'force-cache'}))
  const saved = storeResponse(url, response.clone()).catch(() => {})
  return {response, saved}
}
function cached(url, request) {
  let task = pending.get(url)
  if (!task) {
    task = load(url, request)
    pending.set(url, task)
    const done = () => pending.delete(url)
    task.then(entry => entry.saved).then(done, done)
  }
  return task
}

// Prefer new releases. If the host stalls or returns a temporary error,
// a returning player can use the last saved entry without waiting for a
// browser timeout. A cold cache must still wait for the original request.
async function navigate(request) {
  const network = fetch(request)
  let timer
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, 2500) })
  const early = await Promise.race([network.catch(() => null), deadline])
  clearTimeout(timer)
  if (!early || early.status === 408 || early.status >= 500) {
    const fallback = await cache().then(c => c.match(home)).catch(() => null)
    if (fallback) return { response: fallback }
  }
  const response = early || await network
  return { response, saved: storeResponse(home, response.clone()) }
}

self.addEventListener('install', event => {
  // Keep an offline entry point for this release. Let an older release stay
  // active until its tabs close, so an open editor never changes underneath it.
  event.waitUntil(fetch(home, {cache:'no-cache'}).then(response => {
    if (!response.ok) throw Error('Could not cache entry point')
    return storeResponse(home, response)
  }))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => k.startsWith(prefix) && k !== name).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('range') || request.headers.has('authorization')) return
  if (request.mode === 'navigate' && [home,root.href].includes(request.url.split('?')[0])) {
    const task = navigate(request)
    event.waitUntil(task.then(entry => entry.saved).catch(() => {}))
    event.respondWith(task.then(entry => entry.response))
    return
  }
  const url = assetURL(request.url)
  if (!url) return
  const task = cached(url, request)
  event.respondWith(task.then(entry => (entry.response || entry).clone()))
  event.waitUntil(task.then(entry => entry.saved).catch(() => {}))
})
self.addEventListener('message', event => {
  if (event.data?.type === 'clear') {
    event.waitUntil((async () => {
      await Promise.allSettled([caches.delete(name), records('readwrite', store => store.clear())])
      bucket = null
      event.ports[0]?.postMessage('cleared')
    })())
  }
  if (event.data?.type !== 'warm' || !Array.isArray(event.data.files)) return
  const files = event.data.files.slice(0, 250).map(assetURL).filter(Boolean)
  async function fill() {
    while (files.length) {
      try { await (await cached(files.pop())).saved } catch {}
    }
  }
  event.waitUntil(Promise.all(Array.from({length:5}, fill)).then(() => event.ports[0]?.postMessage('ready')))
})
