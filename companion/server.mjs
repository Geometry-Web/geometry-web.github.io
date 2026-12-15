// Read-only, loopback-only Geode manifest service. No DLLs or user save data.
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readdir, readFile, lstat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { mod } from '../assets/scripts/platform/extensions.mjs'

// Only public game data can be requested. The browser cannot specify a host,
// authorization fields, a download URL, native code or a filesystem path.
const endpoints = new Map([
  [
    'getGJLevels21.php',
    ['type', 'str', 'page', 'diff', 'len', 'star', 'featured', 'demonFilter', 'epic', 'song', 'customSong'],
  ],
  ['downloadGJLevel22.php', ['levelID']],
  ['getGJDailyLevel.php', ['type']],
  ['getGJUserInfo20.php', ['targetAccountID']],
  ['getGJSongInfo.php', ['songID']],
  ['getGJScores20.php', ['type', 'count']],
  ['getGJMapPacks21.php', ['page']],
  ['getGJGauntlets21.php', []],
  ['getGJLevelLists.php', ['page', 'type', 'str', 'featured']],
])
export async function gdResponse(name, params) {
  const allowed = endpoints.get(name)
  if (!allowed) throw Error('Invalid route')
  const body = new URLSearchParams({ secret: 'Wmfd2893gb7', gameVersion: 22, binaryVersion: 51 })
  for (const key of allowed) {
    if (!params.has(key)) continue
    const value = params.get(key)
    if (name === 'getGJScores20.php' && key === 'type' && ['top', 'creators'].includes(value)) {
      body.set(key, value)
      continue
    }
    if (value.length > 128 || (key !== 'str' && !/^[-\d,]*$/.test(value))) throw Error('Invalid field')
    body.set(key, value)
  }
  return fetch('https://www.boomlings.com/database/' + name, {
    method: 'POST',
    redirect: 'error',
    body,
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' },
  })
}

// Audio requests use only an ID and the game's own song allowlist.
async function music(id, res) {
  if (!/^[1-9]\d{0,8}$/.test(id)) throw Error('Invalid song ID')
  const info = await gdResponse('getGJSongInfo.php', new URLSearchParams({ songID: id }))
  const fields = (await info.text()).split('~|~')
  const song = new Map()
  for (let i = 0; i + 1 < fields.length; i += 2) song.set(fields[i], fields[i + 1])
  if (!info.ok || song.get('1') !== id || !song.get('10')) throw Error('Unavailable song')
  const url = new URL(decodeURIComponent(song.get('10')))
  if (url.origin !== 'https://audio.ngfiles.com' || url.username || url.password ||
      !new RegExp('^/\\d+/' + id + '(?:_|\\.)').test(url.pathname) || !url.pathname.endsWith('.mp3'))
    throw Error('Unexpected audio location')
  const source = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(150000) })
  const size = Number(source.headers.get('content-length'))
  if (!source.ok || !source.headers.get('content-type')?.startsWith('audio/') ||
      !Number.isInteger(size) || size <= 0 || size > 32 * 1024 * 1024) {
    await source.body?.cancel()
    throw Error('Unsupported audio')
  }
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': size, 'Cache-Control': 'private, max-age=3600' })
  const { Readable } = await import('node:stream')
  const { pipeline } = await import('node:stream/promises')
  await pipeline(Readable.fromWeb(source.body), res)
}

export async function scan(directory) {
  const mods = [],
    warnings = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.geode')) continue
    try {
      const path = join(directory, entry.name)
      const info = await lstat(path)
      if (!info.isFile() || info.size > 96 * 1024 * 1024) throw Error('Unsupported package size')
      const seen = new Set()
      const zip = unzipSync(await readFile(path), {
        filter: (f) => {
          if (!['mod.json', 'webdashers.json', 'logo.png'].includes(f.name)) return false
          if (f.name === 'logo.png' && (f.originalSize > 128000 || ![0,8].includes(f.compression))) return false
          if (seen.has(f.name) || f.originalSize > 512000) throw Error('Invalid manifest')
          seen.add(f.name)
          return true
        },
      })
      const manifest = mod(JSON.parse(new TextDecoder().decode(zip['mod.json'])))
      if (zip['webdashers.json']) {
        if (manifest.webdashers) throw Error('Conflicting web packs')
        manifest.webdashers = JSON.parse(new TextDecoder().decode(zip['webdashers.json']))
      }
      // Only public manifest attributes. Never expose the installation path.
      const keys = [
        'id',
        'geode',
        'name',
        'version',
        'developer',
        'developers',
        'description',
        'dependencies',
        'gd',
        'settings',
        'features',
        'incompatibilities',
        'webdashers',
      ]
      mods.push(
        Object.fromEntries(keys.filter((k) => Object.hasOwn(manifest, k)).map((k) => [k, manifest[k]])),
      )
      const logo = zip['logo.png']
      if (logo && Buffer.from(logo.subarray(0, 8)).toString('hex') === '89504e470d0a1a0a')
        mods.at(-1).logoPNG = Buffer.from(logo).toString('base64')
    } catch {
      warnings.push('Unreadable package: ' + entry.name)
    }
  }
  return { protocol: 1, mods, warnings }
}
export function companion(
  directory,
  origins = ['https://geometry-web.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000'],
) {
  let pending, cached, revision
  async function snapshot() {
    const files = (await readdir(directory)).filter((name) => /\.geode$/i.test(name)).sort()
    const hash = createHash('sha256')
    for (const name of files) {
      const info = await lstat(join(directory, name))
      if (info.isFile()) hash.update(JSON.stringify([name, info.size, info.mtimeMs, info.ctimeMs]))
    }
    const key = hash.digest('hex')
    if (!cached || revision !== key) {
      cached = await scan(directory)
      revision = key
    }
    return { key, data: cached }
  }
  const server = createServer(async (req, res) => {
    const origin = req.headers.origin
    const send = (code, body) => {
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(body))
    }
    if (req.headers.host !== '127.0.0.1:' + server.address().port || !origins.includes(origin))
      return send(403, { error: 'Origin denied' })
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    const [path, query] = req.url.split('?')
    const endpoint = path.startsWith('/v1/gd/') ? path.slice(7) : null
    if (!['/v1/mods','/v1/song'].includes(path) && !endpoints.has(endpoint)) return send(404, { error: 'Unknown resource' })
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET')
      res.setHeader('Access-Control-Allow-Headers', 'X-Web-Dashers')
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
      return send(204, {})
    }
    if (req.method !== 'GET' || req.headers['x-web-dashers'] !== '1')
      return send(403, { error: 'Unsupported request' })
    if (path === '/v1/song') {
      try {
        return await music(new URLSearchParams(query).get('id'), res)
      } catch {
        if (res.headersSent) return res.destroy()
        return send(502, { error: 'Song unavailable for this game.' })
      }
    }
    if (endpoint) {
      try {
        const upstream = await gdResponse(endpoint, new URLSearchParams(query))
        if (!upstream.ok) return send(upstream.status, { error: 'GD service unavailable' })
        const text = await upstream.text()
        if (/^\s*</.test(text)) return send(502, { error: 'Unexpected GD reply' })
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        return res.end(text)
      } catch {
        return send(502, { error: 'GD request failed' })
      }
    }
    try {
      pending ??= snapshot().finally(() => (pending = null))
      const { key, data } = await pending
      res.setHeader('Access-Control-Expose-Headers', 'ETag')
      res.setHeader('ETag', '"' + key + '"')
      if (new URLSearchParams(query).get('revision') === key) {
        res.writeHead(204, { 'Cache-Control': 'no-store' })
        return res.end()
      }
      send(200, data)
    } catch {
      send(503, { error: 'Cannot open Geode mods directory. Check the companion path.' })
    }
  })
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = resolve(
    process.argv.slice(2).find((arg) => arg !== '--check') ||
      process.env.GD_HOME ||
      'I:/Steam/steamapps/common/Geometry Dash',
    'geode',
    'mods',
  )
  try {
    const { mods, warnings } = await scan(path)
    console.log('Found', mods.length, 'Geode packages.', warnings.length, 'warnings.')
  } catch (error) {
    if (process.argv.includes('--check')) throw error
    console.warn('Geode not found. Public GD requests are still available. Check GD_HOME.')
  }
  if (!process.argv.includes('--check'))
    companion(path).listen(21909, '127.0.0.1', () =>
      console.log('Read-only companion on 127.0.0.1:21909. Ctrl+C stops sharing.'),
    )
}
