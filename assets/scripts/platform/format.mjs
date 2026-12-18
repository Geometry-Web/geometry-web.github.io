import { item } from './extensions.mjs?v=5'
const integers = new Set(['k1', 'k6', 'k8', 'k16', 'k17', 'k23', 'k42', 'k45', 'k48', 'k50', 'k60'])
const utf8 = new TextEncoder()
// The classic worker keeps relative importScripts paths in production too.
const codecPath = import.meta.url.includes('/assets/scripts/platform/')
  ? './codec.js?v=5' : '../assets/scripts/platform/codec.js?v=5'
const workerURL = new URL(codecPath, import.meta.url)
let idleWorker, idleTimer

export function codec(op, value) {
  return new Promise((resolve, reject) => {
    const worker = idleWorker ?? new Worker(workerURL)
    idleWorker = null
    clearTimeout(idleTimer)
    const fail = e => {
      worker.terminate()
      reject(Error(e.message || 'Codec failed'))
    }
    worker.onerror = worker.onmessageerror = fail
    worker.onmessage = ({ data }) => {
      worker.onmessage = worker.onmessageerror = worker.onerror = null
      if (idleWorker) worker.terminate()
      else {
        idleWorker = worker
        idleTimer = setTimeout(() => {
          worker.terminate()
          idleWorker = null
        }, 10000)
      }
      if (data.error) reject(Error(data.error))
      else if (data.body !== undefined) {
        data.rows = data.body.split(';')
        delete data.body
        resolve(data)
      } else resolve(data)
    }
    // The editor keeps the original file for byte-preserving exports.
    try { worker.postMessage({ op, value }) } catch (error) { fail(error) }
  })
}
function dictionary(xml) {
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)) throw Error('XML entities are unsupported')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const dict = root.tagName === 'plist' && root.childElementCount === 1 ? root.firstElementChild : root
  if (!['d', 'dict'].includes(dict.tagName) || doc.querySelector('parsererror'))
    throw Error('Expected a single XML level dictionary')
  const nodes = new Map()
  for (let k = dict.firstElementChild; k; k = k.nextElementSibling.nextElementSibling) {
    if (!['k', 'key'].includes(k.tagName) || !k.nextElementSibling || nodes.has(k.textContent))
      throw Error('Ambiguous or malformed dictionary')
    nodes.set(k.textContent, k.nextElementSibling)
  }
  const long = dict.firstElementChild?.tagName === 'key'
  return {
    get: (key) => nodes.get(key)?.textContent,
    set(key, value) {
      let node = nodes.get(key)
      if (!node) {
        const k = doc.createElement(long ? 'key' : 'k')
        k.textContent = key
        node = doc.createElement(integers.has(key) ? (long ? 'integer' : 'i') : long ? 'string' : 's')
        dict.append(k, node)
      }
      if (node.childElementCount || !['string', 's', 'i', 'integer'].includes(node.tagName))
        throw Error('Cannot safely rewrite ' + key)
      node.textContent = value
    },
    serialize: () => new XMLSerializer().serializeToString(doc),
  }
}
export function description(value) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
    )
  } catch {
    return ''
  }
}
export async function read(bytes, name = 'Untitled') {
  let result = await codec('unpack', bytes)
  let embedded = []
  let xml =
      '<plist version="1.0" gjver="2.0"><dict><k>kCEK</k><i>4</i><k>k21</k><i>2</i><k>k13</k><t/><k>k50</k><i>51</i></dict></plist>',
    meta = { k2: name, k16: '1', k17: '22' },
    encoding = result.encoding,
    format = 'Level string'
  if (result.data?.startsWith('{')) {
    const project = JSON.parse(result.data)
    if (project.webDashers !== 1 || typeof project.xml !== 'string') throw Error('Unsupported project schema')
    if (Object.keys(project).some((k) => !['webDashers', 'xml', 'items'].includes(k)))
      throw Error('Unsupported project fields. Original file unchanged.')
    embedded = (project.items ?? []).map(item)
    if (embedded.length > 512 || new Set(embedded.map((x) => x.id)).size !== embedded.length)
      throw Error('Too many or duplicate item definitions')
    result.data = project.xml
    format = 'WEB DASHERS project'
  }
  if (result.data) {
    xml = result.data
    const d = dictionary(xml)
    if (!d.get('k4')) throw Error('Missing playable data (k4)')
    if (format !== 'WEB DASHERS project') format = encoding === 'UTF-8' ? 'GMD XML' : 'Compressed XML'
    meta = Object.fromEntries(
      [
        'k2',
        'k3',
        'k5',
        'k16',
        'k17',
        'k45',
        'k8',
        'k50',
        'k1',
        'k6',
        'k23',
        'k42',
        'k48',
        'k60',
        'kI1',
        'kI2',
        'kI3',
      ].map((k) => [k, d.get(k) ?? '']),
    )
    meta.k3 = description(meta.k3)
    result = await codec('unpack', utf8.encode(d.get('k4')))
    if (!result.rows) throw Error('Unexpected nested container')
  }
  return { ...result, encoding, format, xml, meta, initial: { ...meta }, original: bytes, embedded }
}
export const raw = (level) => level.header + ';' + level.rows.join(';')
export async function write(level, kind, catalog = []) {
  if (kind === 'original') return level.original
  const custom = new Set()
  for (const row of level.rows) {
    if (!row.includes(':')) continue
    const a = row.split(',')
    for (let n = 0; n < a.length; n += 2) if (a[n] === '1' && a[n + 1]?.includes(':')) custom.add(a[n + 1])
  }
  if (kind !== 'wd' && custom.size)
    throw Error('Custom objects require a .wd project. No native adapter is installed.')
  const d = dictionary(level.xml)
  if (level.edited || !d.get('k4') || (kind === 'gdlvl' && d.get('k4').includes(';')))
    d.set('k4', await codec('pack', raw(level)))
  for (const [key, value] of Object.entries(level.meta)) {
    if (level.initial[key] === value && (d.get(key) != null || !value)) continue
    if (integers.has(key) && !/^\d+$/.test(value)) throw Error(key + ' must be an integer')
    d.set(
      key,
      key === 'k3' ? btoa(Array.from(utf8.encode(value), (n) => String.fromCharCode(n)).join('')) : value,
    )
  }
  if (level.edited || !d.get('k48')) d.set('k48', String(level.sorted.length))
  let xml = d.serialize()
  if (kind === 'gdlvl') {
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
    const outer = root.tagName === 'plist' ? root.firstElementChild : root
    if (outer.firstElementChild?.tagName !== 'k')
      throw Error('Native export requires GD short keys. Use GMD to retain this plist.')
    if (root.tagName !== 'plist') {
      const content = new XMLSerializer().serializeToString(root)
      xml =
        '<plist version="1.0" gjver="2.0">' +
        (root.tagName === 'd'
          ? content.replace(/^<d(?=[ >])/, '<dict').replace(/<\/d>$/, '</dict>')
          : content) +
        '</plist>'
    }
    xml = '<?xml version="1.0"?>' + xml.replace(/^<\?xml[^>]*>/, '')
  }
  dictionary(xml)
  if (kind === 'wd') {
    const entries = new Map(
      [...catalog, ...level.embedded].filter((x) => custom.has(x.id)).map((x) => [x.id, x]),
    )
    return JSON.stringify({ webDashers: 1, xml, items: [...entries.values()] })
  }
  return kind === 'gdlvl' ? codec('pack', xml) : xml
}
