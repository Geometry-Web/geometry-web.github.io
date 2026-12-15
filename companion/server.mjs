// Read-only, loopback-only Geode manifest service. No DLLs or user save data.
import { createServer } from 'node:http'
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
])
export async function gdResponse(name, params) {
  const allowed = endpoints.get(name)
  if (!allowed) throw Error('Invalid route')
  const body = new URLSearchParams({ secret: 'Wmfd2893gb7', gameVersion: 22, binaryVersion: 51 })
  for (const key of allowed) {
    if (!params.has(key)) continue
    const value = params.get(key)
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

export async function scan(directory) {
  const mods = [],
    warnings = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.geode')) continue
    try {
      const path = join(directory, entry.name)
      const info = await lstat(path)
      if (!info.isFile() || info.size > 96 * 1024 * 1024) throw Error('Unsupported package size')
      let count = 0
      const zip = unzipSync(await readFile(path), {
        filter: (f) => {
          if (f.name !== 'mod.json') return false
          if (++count > 1 || f.originalSize > 512000) throw Error('Invalid manifest')
          return true
        },
      })
      const manifest = mod(JSON.parse(new TextDecoder().decode(zip['mod.json'])))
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
  let pending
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
    if (path !== '/v1/mods' && !endpoints.has(endpoint)) return send(404, { error: 'Unknown resource' })
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET')
      res.setHeader('Access-Control-Allow-Headers', 'X-Web-Dashers')
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
      return send(204, {})
    }
    if (req.method !== 'GET' || req.headers['x-web-dashers'] !== '1')
      return send(403, { error: 'Unsupported request' })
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
      pending ??= scan(directory).finally(() => (pending = null))
      send(200, await pending)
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
