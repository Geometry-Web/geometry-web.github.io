// node tests/codec-bench.mjs [first checkout] [second checkout ...]
// Time from calling read() until the worker result is usable by Phaser.
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import serve from 'serve-handler'
import assert from 'node:assert/strict'

const count = 200000
const compressed = gzipSync('kA1,1;' + Array.from({ length: count }, (_, i) =>
  '1,' + (i % 200 + 1) + ',2,' + ((i * 7919) % count) + '.75,3,' + (i % 50) + ',57,1.2,999,abc;',
).join('')).toString('base64url')
const roots = process.argv.slice(2)
if (!roots.length) roots.push('.')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' },
)
const clients = []
try {
  for (const root of roots) {
    const server = createServer((req, res) => {
      if (req.url === '/stress') return res.end(compressed)
      return serve(req, res, { public: resolve(root), cleanUrls: false })
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const page = await browser.newPage()
    const client = { root, page, server, timings: {} }
    clients.push(client)
    page.on('pageerror', error => console.error(error))
    await page.goto('http://127.0.0.1:' + server.address().port + '/assets/style.css')
    await page.evaluate(async () => {
      const { read, codec } = await import('/assets/scripts/platform/format.mjs')
      const files = new Map()
      for (const id of ['1','22','56199846','stress']) {
        const r = await fetch(id === 'stress' ? '/stress' : '/assets/levels/' + id + '.txt')
        if (!r.ok) throw Error('Missing fixture ' + id)
        const bytes = new Uint8Array(await r.arrayBuffer())
        files.set(id, { bytes, packed: new TextDecoder().decode(bytes) })
      }
      window.run = async ({ id, play }) => {
        const { bytes, packed } = files.get(id)
        const start = performance.now()
        const result = play ? await codec('play', packed) : await read(bytes)
        return [performance.now() - start, play ? result.rows.filter(Boolean).length : result.sorted.length]
      }
    })
  }
  const runs = Number(process.env.RUNS) || 7
  for (let round = 0; round <= runs; ++round) {
    for (const [id, size] of [['1',2291],['22',18329],['56199846',59349],['stress',count]]) {
      for (const client of clients) {
        const [elapsed, length] = await client.page.evaluate(args => window.run(args), { id, play: !!process.env.PLAY })
        assert.equal(length, size)
        if (round) (client.timings[id] ??= []).push(elapsed)
        else if (id === '1') console.log(client.root, 'first request (ms)', elapsed.toFixed(1))
      }
    }
    clients.reverse()
  }
  for (const { root, timings } of clients) {
    console.log(root)
    for (const [id, samples] of Object.entries(timings)) {
      const sorted = samples.slice().sort((a,b) => a - b)
      console.log(id, 'median (ms)', sorted[Math.floor(runs / 2)].toFixed(1),
        'all (ms)', samples.map(v=>v.toFixed(1)).join(', '))
    }
  }
} finally {
  await browser.close()
  for (const { server } of clients) server.close()
}
