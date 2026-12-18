const decoder = new TextDecoder('utf-8', { fatal: true })
const limit = 32 * 1024 * 1024
function ensurePako() {
  if (!self.pako) importScripts('../libs/pako.min.js')
}
function decode(s) {
  if (Uint8Array.fromBase64 && !/[+/]/.test(s))
    return Uint8Array.fromBase64(s, { alphabet: 'base64url' })
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}
function encode(data) {
  if (data.toBase64) return data.toBase64({ alphabet: 'base64url' })
  let binary = ''
  for (let i = 0; i < data.length; i += 16384) binary += String.fromCharCode(...data.subarray(i, i + 16384))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_')
}
async function inflate(bytes) {
  if (self.DecompressionStream) {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const kind = bytes[0] === 31 && bytes[1] === 139 ? 'gzip' : 'deflate'
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(kind)).getReader()
    let size = 0
    const text = []
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return text.join('') + decoder.decode()
        size += value.byteLength
        if (size > limit) throw Error('Expanded file exceeds 32 MiB')
        text.push(decoder.decode(value, { stream: true }))
      }
    } catch (error) {
      await reader.cancel().catch(() => {})
      if (size > limit) throw error
      // Some browsers reject valid concatenated gzip members. Reuse the
      // original bounded parser for legacy files and its integrity checks.
    }
  }
  ensurePako()
  const decoder = new TextDecoder('utf-8', { fatal: true })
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
// A binary zlib stream starts with a DEFLATE method, a valid window size
// and a two-byte header divisible by 31. Detect it before decoding UTF-8.
function compression(bytes) {
  if (bytes[0] === 31 && bytes[1] === 139) return 'gzip'
  if ((bytes[0] & 15) === 8 && bytes[0] <= 0x78 && (bytes[0] * 256 + bytes[1]) % 31 === 0)
    return 'zlib'
}
function unpad(text) {
  // Treat padding around compressed dictionaries the same as plain XML.
  // Avoid stripping a final unrecognised property's literal spaces.
  let data = text.trimStart()
  if (data.endsWith('\0')) data = data.replace(/\0+$/, '')
  if (data.startsWith('<') || data.startsWith('{')) return data.trimEnd()
  const end = data.trimEnd()
  return end.endsWith(';') ? end : data
}
async function unpack(bytes) {
  if (bytes.length > limit) throw Error('File exceeds 32 MiB')
  if (bytes[0] === 80 && bytes[1] === 75)
    throw Error('ZIP/GMD2 archives are unsupported. Extract a single XML level.')
  const encoding = compression(bytes)
  if (encoding) return { data: unpad(await inflate(bytes)), encoding }
  const data = unpad(decoder.decode(bytes))
  if (data.startsWith('<') || data.includes(';') || data.startsWith('{')) return { data, encoding: 'UTF-8' }
  const decoded = decode(data.trimEnd())
  if (!compression(decoded)) throw Error('Expected gzip or zlib level data')
  return { data: unpad(await inflate(decoded)), encoding: 'base64 + deflate/gzip' }
}
const known = new Set(
  '1 2 3 4 5 6 7 8 9 10 11 13 15 17 19 20 21 22 23 24 25 28 29 30 31 32 33 35 41 42 43 44 51 54 56 57 58 59 61 62 63 64 67 71 80 85 87 96 120 121 128 129 131 132 166 167 169 170 171 172 173 290 291 302 303 368 371 582 583 584 585 kWD kA2 kA3 kA4 kA8 kA11 kA28'.split(
    ' ',
  ),
)
let scanner
function loadScanner() {
  if (!self.WebAssembly || !TextEncoder.prototype.encodeInto) return null
  return scanner ??= fetch('level-scan.wasm?v=1')
    .then(response => response.ok ? response.arrayBuffer() : Promise.reject())
    .then(bytes => WebAssembly.compile(bytes))
    .catch(() => null)
}

async function scanLevel(module, data, play) {
  // Start fetching in parallel with inflate. On a slow or offline visit
  // cap the extra wait, then keep the compiler running for the next load.
  let timer
  const budget = new Promise(resolve => {
    timer = setTimeout(resolve, Math.min(16, data.length / 100000))
  })
  const compiled = await Promise.race([module, budget])
  clearTimeout(timer)
  if (!compiled) return null
  const first = data.indexOf(';')
  if (first < 0) return null
  const header = data.slice(0, first)
  if (header && !/^k\w+,/.test(header)) throw Error('Unrecognized level header')
  const ids = new Set()
  const unknown = new Set()
  function record(offset, length, isId) {
    const text = data.slice(offset - input, offset - input + length)
    if (isId) {
      if (!/^(?:\d+|[\w.-]+:[\w.-]+)$/.test(text)) return false
      if (!play) ids.add(text)
    } else {
      if (!/^(?:\d+|k\w+)$/.test(text)) return false
      if (!play && !known.has(text)) unknown.add(text)
    }
    return true
  }
  const wasm = new WebAssembly.Instance(compiled, { codec: { record } }).exports
  const input = wasm.input()
  const end = input + data.length
  const coordinates = (end + 8) & ~7
  function reserve(bytes) {
    const pages = Math.ceil((bytes - wasm.memory.buffer.byteLength) / 65536)
    if (pages > 0) wasm.memory.grow(pages)
  }
  reserve(coordinates)
  const bytes = new Uint8Array(wasm.memory.buffer, input, data.length)
  const encoded = new TextEncoder().encodeInto(data, bytes)
  if (encoded.read !== data.length) return null // Keep UTF-16 row offsets exact.
  new Uint8Array(wasm.memory.buffer)[end] = 59
  const count = wasm.delimiters(end)
  if (count > 300001) throw Error('Maximum 300,000 objects')
  const order = coordinates + count * 16
  if (!play) reserve(order + count * 8)
  const n = wasm.scan(input + first + 1, end, coordinates, play ? 0 : order)
  if (n < 0) return null
  if (n > 300000) throw Error('Maximum 300,000 objects')
  if (play) return { header, body: data.slice(first + 1) }
  const points = new Float64Array(wasm.memory.buffer, coordinates, count * 2).slice()
  const sorted = new Uint32Array(wasm.memory.buffer, order, n).slice()
  let minY = Infinity, maxY = -Infinity
  for (let i = 0; i < sorted.length; ++i) {
    const y = points[sorted[i] * 2 + 1]
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  return {
    header, body: data.slice(first + 1), points, sorted,
    minY: n ? minY : 0, maxY: n ? maxY : 0,
    unknown: [...unknown], ids: [...ids],
  }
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
  const points = new Float64Array(rows.length * 2),
    order = []
  let minY = Infinity,
    maxY = -Infinity
  rows.forEach((row, i) => {
    if (!row) return
    if (order.length >= 300000) throw Error('Maximum 300,000 objects')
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
onmessage = async ({ data: { op, value } }) => {
  try {
    if (op === 'geode') {
      if (!self.fflate) importScripts('../libs/fflate.min.js')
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
    if (op === 'lines' || op === 'pack') ensurePako()
    if (op === 'lines') return postMessage(encode(pako.gzip(value.join(';'))))
    if (op === 'pack') return postMessage(encode(pako.gzip(value)))
    const module = value.length > 16384 && loadScanner()
    const play = op === 'play'
    if (typeof value === 'string' && value.length > limit) throw Error('File exceeds 32 MiB')
    const { data, encoding } = await unpack(typeof value === 'string' ? new TextEncoder().encode(value) : value)
    if (data.startsWith('<') || data.startsWith('{')) return postMessage({ data, encoding })
    const result = (module && await scanLevel(module, data, play)) || parse(data)
    if (play) return postMessage({ header: result.header, body: result.body, rows: result.rows })
    postMessage({ ...result, encoding }, [result.points.buffer, result.sorted.buffer])
  } catch (e) {
    postMessage({ error: e.message || String(e) })
  }
}
