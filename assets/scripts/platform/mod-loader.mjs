import { mod, checks } from './extensions.mjs?v=3'
import { codec } from './format.mjs?v=3'
import { install } from './items.mjs?v=3'
import { readLocal, storeLocal } from './controls.mjs?v=3'

export const manager = new EventTarget()
export const watches = new Map()
export const logos = new Map()
export const manual = () => readLocal('wd.mods')
export const state = { detected: null, warning: '', notice: '', pending: false }
export const entries = () => [...new Map([...manual(), ...(state.detected || [])].map((m) => [m.id, m])).values()]
export function adapter(id) {
  const m = entries().find((x) => x.id === id)
  if (!m) return null
  return structuredClone({ manifest: m, warnings: checks(m, entries()), source: state.detected?.includes(m) ? 'companion' : 'import' })
}
function notify(message) {
  if (message !== undefined) state.notice = message
  manager.dispatchEvent(new Event('update'))
}
function announce() {
  window.dispatchEvent(new CustomEvent('webdashers:mods', { detail: entries().map((x) => x.id) }))
  notify()
}
function logo(id, bytes) {
  const prev = logos.get(id)
  if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev)
  logos.delete(id)
  if (bytes?.length && bytes.length <= 128000)
    logos.set(id, URL.createObjectURL(new Blob([bytes], { type: 'image/png' })))
}
function remember(m, bytes) {
  const map = new Map(manual().map((x) => [x.id, x]))
  map.set(m.id, m)
  storeLocal('wd.mods', [...map.values()])
  logo(m.id, bytes)
  announce()
}
export function forget(id) {
  storeLocal('wd.mods', manual().filter((x) => x.id !== id))
  logo(id)
  announce()
}

let revision = '', connection
export function disconnect() {
  connection?.abort()
  connection = undefined
  state.pending = false
  for (const [id, watch] of watches) if (watch.modId) watches.delete(id)
  for (const m of state.detected || []) logo(m.id)
  state.detected = null
  state.warning = revision = ''
  storeLocal('wd.connect', false)
  announce()
}
export async function detect(force = false) {
  if (connection) return
  const request = connection = new AbortController()
  const timeout = setTimeout(() => request.abort(), 8000)
  state.pending = true
  if (force) notify('')
  try {
    const response = await fetch('http://127.0.0.1:21909/v1/mods' + (!force && revision ? '?revision=' + revision : ''), {
      headers: { 'X-Web-Dashers': '1' }, credentials: 'omit', redirect: 'error', signal: request.signal,
    })
    if (response.status === 204) return
    const data = await response.json()
    if (connection !== request) return
    if (!response.ok || data.protocol !== 1 || !Array.isArray(data.mods)) throw Error('Invalid companion response')
    revision = response.headers.get('ETag')?.replaceAll('"', '') || ''
    const mods = data.mods.map(mod)
    for (const m of state.detected || []) logo(m.id)
    for (const m of mods) {
      if (typeof m.logoPNG === 'string' && /^[A-Za-z0-9+/]+=*$/.test(m.logoPNG) && m.logoPNG.length < 175000)
        logos.set(m.id, 'data:image/png;base64,' + m.logoPNG)
      delete m.logoPNG
    }
    state.detected = mods
    state.warning = (data.warnings || []).join(' ')
    announce()
  } catch {
    if (connection !== request) return
    revision = ''
    state.warning = 'Companion unavailable. Start npm run companion or choose Custom load.'
    notify()
  } finally {
    clearTimeout(timeout)
    if (connection === request) {
      state.pending = false
      connection = undefined
      if (force) notify()
    }
  }
}

async function parse(file) {
  if (!file.size || file.size > 32 * 1024 * 1024) throw Error('Select a non-empty file up to 32 MiB.')
  if (/\.geode$/i.test(file.name)) {
    const { manifest, logo } = await codec('geode', new Uint8Array(await file.arrayBuffer()))
    return { manifest: mod(manifest), pack: manifest.webdashers, logo }
  }
  if (!/\.json$/i.test(file.name) || file.size > 512000) throw Error('Expected .geode or a JSON manifest up to 512 KB.')
  const json = JSON.parse(await file.text())
  if (Array.isArray(json)) return { list: json.map(mod) }
  if (json.apiVersion) return { pack: json }
  return { manifest: mod(json), pack: json.webdashers }
}
const stamp = (file) => file.lastModified + '-' + file.size
export async function loadFile(file, handle) {
  const { manifest, pack, logo: image, list } = await parse(file)
  if (list) {
    if (handle) throw Error('Choose one mod to hotload.')
    const map = new Map([...manual(), ...list].map((m) => [m.id, m]))
    storeLocal('wd.mods', [...map.values()])
    announce()
    notify('Imported ' + list.length + ' manifests.')
    return
  }
  if (handle && !pack) throw Error('Native package. Use Custom load to inspect its manifest.')
  if (manifest) remember(manifest, image)
  if (!pack) return notify('Imported ' + manifest.name + '. Native code runs in desktop Geode.')
  const approval = install(window._gameScene, pack, 'replace')
  if (!approval) return
  if (handle) watches.set(pack.id, { handle, stamp: stamp(file), source: manifest?.id, approval })
  notify((handle ? 'Watching ' : 'Loaded ') + pack.name + ' ' + pack.version)
}
export async function pickWatch() {
  try {
    const [handle] = await window.showOpenFilePicker({
      multiple: false, types: [{ description: 'Geode or web pack', accept: { 'application/octet-stream': ['.geode', '.json'] } }],
    })
    await loadFile(await handle.getFile(), handle)
  } catch (e) { if (e.name !== 'AbortError') throw e }
}
export function watchMod(m) {
  const approval = install(window._gameScene, m.webdashers, 'replace')
  if (!approval) return
  watches.set(approval.id, { modId: m.id, stamp: JSON.stringify(m.webdashers), approval })
  notify('Watching ' + m.name + ' through the companion.')
}
export function stopWatch(id) {
  watches.delete(id)
  notify('Hotloading stopped.')
}
let polling = false
export async function poll() {
  if (polling || document.hidden || !watches.size) return
  polling = true
  try {
    if ([...watches.values()].some((watch) => watch.modId)) await detect()
    for (const [id, watch] of [...watches]) {
      try {
        let next, key
        if (watch.modId) {
          const match = state.detected?.find((m) => m.id === watch.modId)
          if (!match?.webdashers) throw Error('Waiting for the companion package.')
          key = JSON.stringify(match.webdashers)
          next = { pack: match.webdashers }
        } else {
          const file = await watch.handle.getFile()
          key = stamp(file)
          if (key === watch.stamp && !watch.error) continue
          next = await parse(file)
          if (!next.pack || next.manifest?.id !== watch.source) throw Error('The watched package identity changed.')
        }
        if (key === watch.stamp && !watch.error) continue
        if (watches.get(id) !== watch) continue
        install(window._gameScene, next.pack, 'hot', watch.approval)
        watches.set(id, watch)
        watch.stamp = key
        watch.error = ''
        if (next.manifest) remember(next.manifest, next.logo)
        notify('Hotloaded ' + next.pack.name + ' ' + next.pack.version)
      } catch (e) {
        if (watch.error !== e.message) {
          watch.error = e.message
          notify('Keeping the last working version. ' + e.message)
        }
      }
    }
  } finally { polling = false }
}

let timer
function schedule() {
  clearInterval(timer)
  if (watches.size && !document.hidden) timer = setInterval(poll, 1500)
}
document.addEventListener('visibilitychange', schedule)
manager.addEventListener('update', schedule)
window.addEventListener('webdashers:pack', ({ detail }) => {
  watches.delete(detail.id)
  schedule()
})
window.addEventListener('pagehide', () => clearInterval(timer))
window.addEventListener('pageshow', schedule)
