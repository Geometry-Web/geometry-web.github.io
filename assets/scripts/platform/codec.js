importScripts('../libs/pako.min.js')
const decoder = new TextDecoder('utf-8', { fatal: true })
const limit = 32 * 1024 * 1024
function decode(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}
function encode(data) {
  let binary = ''
  for (let i = 0; i < data.length; i += 16384) binary += String.fromCharCode(...data.subarray(i, i + 16384))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_')
}
function inflate(bytes) {
  const stream = new pako.Inflate()
  const parts = []
  let length = 0
  stream.onData = (chunk) => {
    if ((length += chunk.length) > limit) throw Error('Expanded file exceeds 32 MiB')
    parts.push(decoder.decode(chunk, { stream: true }))
  }
  stream.push(bytes, true)
  if (stream.err || !stream.ended || stream.strm.avail_in)
    throw Error('Invalid or incomplete compressed data')
  return parts.join('') + decoder.decode()
}
function unpack(bytes) {
  if (bytes.length > limit) throw Error('File exceeds 32 MiB')
  if (bytes[0] === 80 && bytes[1] === 75)
    throw Error('ZIP/GMD2 archives are unsupported. Extract a single XML level.')
  if (bytes[0] === 31 && bytes[1] === 139) return { data: inflate(bytes), encoding: 'gzip' }
  const data = decoder.decode(bytes).replace(/\0+$/, '').trim()
  if (data.startsWith('<') || data.includes(';') || data.startsWith('{')) return { data, encoding: 'UTF-8' }
  return { data: inflate(decode(data)), encoding: 'base64 + deflate/gzip' }
}
function parse(data) {
  if (!data.includes(';')) throw Error('Missing level settings separator')
  let delimiters = 0
  for (let n = 0; n < data.length; n++)
    if (data.charCodeAt(n) === 59 && ++delimiters > 300001) throw Error('Maximum 300,000 objects')
  const rows = data.split(';')
  if (rows.length > 300002) throw Error('Maximum 300,000 objects')
  const header = rows.shift()
  if (header && !/^k\w+,/.test(header)) throw Error('Unrecognized level header')
  const unknown = new Set(),
    ids = new Set()
  const known = new Set(
    '1 2 3 4 5 6 7 8 9 10 11 13 15 17 19 20 21 22 23 24 25 28 29 30 31 32 33 35 41 42 43 44 51 54 56 57 58 59 61 62 63 64 67 71 80 85 87 96 120 128 129 131 132 302 303 371 kWD kA2 kA3 kA4 kA8 kA11 kA28'.split(
      ' ',
    ),
  )
  const points = new Float64Array(rows.length * 2),
    order = []
  let minY = Infinity,
    maxY = -Infinity
  rows.forEach((row, i) => {
    if (!row) return
    if (row.length > 1048576) throw Error('Record exceeds 1 MiB')
    const a = row.split(',')
    if (a.length % 2 && a.at(-1) === '') a.pop()
    if (a.length % 2) throw Error('Unpaired property at record ' + (i + 1))
    let id
    for (let j = 0; j < a.length; j += 2) {
      const key = a[j],
        v = a[j + 1]
      if (!/^(?:\d+|k\w+)$/.test(key)) throw Error('Invalid key at record ' + (i + 1))
      if (!known.has(key)) unknown.add(key)
      if (key === '1') id = v
      if (key === '2' || key === '3') {
        if (!v.trim() || !Number.isFinite(+v) || Math.abs(+v) > 1e12)
          throw Error('Invalid coordinate at record ' + (i + 1))
        points[i * 2 + (key === '3' ? 1 : 0)] = +v
      }
    }
    if (!/^(?:\d+|[\w.-]+:[\w.-]+)$/.test(id || '')) throw Error('Invalid ID at record ' + (i + 1))
    ids.add(id)
    order.push(i)
    minY = Math.min(minY, points[2 * i + 1])
    maxY = Math.max(maxY, points[2 * i + 1])
  })
  order.sort((a, b) => points[2 * a] - points[2 * b])
  const sorted = Uint32Array.from(order)
  return {
    header,
    rows,
    points,
    sorted,
    minY: sorted.length ? minY : 0,
    maxY: sorted.length ? maxY : 0,
    unknown: [...unknown],
    ids: [...ids],
  }
}
onmessage = ({ data: { op, value } }) => {
  try {
    if (op === 'geode') {
      importScripts('../libs/fflate.min.js')
      const seen = new Set()
      const files = fflate.unzipSync(value, {
        filter: (entry) => {
          if (!['mod.json', 'webdashers.json', 'logo.png'].includes(entry.name)) return false
          if (entry.name === 'logo.png' && (entry.originalSize > 128000 || ![0,8].includes(entry.compression))) return false
          if (seen.has(entry.name) || entry.originalSize > 512000) throw Error('Ambiguous or oversized mod data')
          seen.add(entry.name)
          return true
        },
      })
      if (!files['mod.json']) throw Error('No root mod.json in package')
      const manifest = JSON.parse(decoder.decode(files['mod.json']))
      if (files['webdashers.json']) {
        if (manifest.webdashers) throw Error('Multiple web packs in archive')
        manifest.webdashers = JSON.parse(decoder.decode(files['webdashers.json']))
      }
      return postMessage({ manifest, logo: files['logo.png'] })
    }
    if (op === 'lines') return postMessage(encode(pako.gzip(value.join(';'))))
    if (op === 'pack') return postMessage(encode(pako.gzip(value)))
    const { data, encoding } = unpack(value)
    if (data.startsWith('<') || data.startsWith('{')) return postMessage({ data, encoding })
    const result = parse(data)
    postMessage({ ...result, encoding }, [result.points.buffer, result.sorted.buffer])
  } catch (e) {
    postMessage({ error: e.message || String(e) })
  }
}
