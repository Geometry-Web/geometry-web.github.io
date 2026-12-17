// Run with node tools/bench.mjs <static site root> [repetitions].
// Same-machine HTTP server, fixed response delay, fresh profile per pair.
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve, sep, extname } from 'node:path'
import { gzipSync } from 'node:zlib'

const root = resolve(process.argv[2] || 'dist')
const rounds = Number(process.argv[3] || 3)
const types = {
  '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.png':'image/png', '.webp':'image/webp', '.json':'application/json', '.txt':'text/plain',
  '.fnt':'text/plain', '.ogg':'audio/ogg', '.mp3':'audio/mpeg', '.wasm':'application/wasm',
}
const responses = new Map()
let requests = 0, bytes = 0
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html'
  const file = resolve(root, path)
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end()
    return
  }
  let entry = responses.get(file)
  if (!entry) {
    const type = types[extname(file)] || 'application/octet-stream'
    const headers = { 'Content-Type': type, 'Cache-Control': 'public, max-age=600' }
    let data = readFileSync(file)
    if (existsSync(file + '.br') && req.headers['accept-encoding']?.includes('br') && !process.env.NO_BR) {
      data = readFileSync(file + '.br')
      headers['Content-Encoding'] = 'br'
    } else if (/text|json|wasm/.test(type)) {
      data = gzipSync(data)
      headers['Content-Encoding'] = 'gzip'
    }
    entry = { headers, data }
    responses.set(file, entry)
  }
  requests++
  bytes += entry.data.length
  setTimeout(() => res.writeHead(200, entry.headers).end(entry.data), +(process.env.DELAY ?? 20))
}).listen(0,'127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/index.html'
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'msedge'})
try {
  for (let i = 0; i < rounds; i++) {
    const page = await browser.newPage({viewport:{width:1138,height:640}})
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    for (const visit of ['cold', 'warm']) {
      bytes = requests = 0
      await page.goto(url,{waitUntil:'domcontentloaded', timeout:60000})
      await page.waitForFunction(() => window.WD && window._gameScene?._menuActive, null, {timeout:45000})
      const menu = await page.evaluate(() => ({
        menu:Math.round(performance.now()), phaser:Phaser.VERSION,
        webgl:webDashersGame.renderer.type === Phaser.WEBGL,
        worker:!!navigator.serviceWorker.controller, textures:_gameScene.textures.getTextureKeys().length,
      }))
      const result = {i,visit,...menu, requests,bytes}
      await page.waitForTimeout(500)
      if (visit === 'cold') {
        await page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration()
          if (registration) await navigator.serviceWorker.ready
          if (window.wdCacheReady) await Promise.race([wdCacheReady, new Promise(resolve=>setTimeout(resolve,10000))])
        })
      }
      if (visit === 'warm' && !process.env.MENU_ONLY) {
        if (!process.env.DIRECT) {
          await page.evaluate(() => {
            window.currentlevel = window.allLevels[21]
            _gameScene._openLevelSelect()
            window.rightbuttoncallback()
          })
          await page.waitForTimeout(900)
          await page.evaluate(() => _gameScene._closeLevelSelect(true))
        }
        await page.evaluate(async () => {
          const s = window._gameScene
          const key = 'level_5001'
          window.startTime = performance.now()
          const packed = await (await fetch('assets/levels/5001.txt')).text()
          if (!s.cache.text.exists(key)) s.cache.text.add(key,packed.trim())
          window.currentlevel = ['', 'The Tower', key, ['RobTop','']]
          s.game.registry.set('autoStartGame',true)
          s.scene.restart()
        })
        await page.waitForFunction(()=>window._gameScene?._tower && !_gameScene._menuActive && !_gameScene._wdBuilding,null,{timeout:60000})
        result.tower = await page.evaluate(()=>Math.round(performance.now()-window.startTime))
        await page.waitForTimeout(550)
        await page.keyboard.down('d')
        const metrics = await page.evaluate(async () => {
          const gaps = []
          let last = await new Promise(requestAnimationFrame)
          for(let i=0;i<90;i++) {
            const next = await new Promise(requestAnimationFrame)
            gaps.push(next-last)
            last=next
          }
          gaps.sort((a,b)=>a-b)
          return { p50:+gaps[45].toFixed(1), p95:+gaps[85].toFixed(1),
            fps:Math.round(90000 / gaps.reduce((a,b)=>a+b)), objects:window.levelObjects?.length }
        })
        await page.keyboard.up('d')
        Object.assign(result, metrics)
        const session = await page.context().newCDPSession(page)
        await session.send('HeapProfiler.collectGarbage')
        const { usedSize } = await session.send('Runtime.getHeapUsage')
        result.heapMiB = +(usedSize/1048576).toFixed(1)
      }
      console.log(JSON.stringify({...result,errors}))
      if (errors.length) throw Error(errors.join(', '))
    }
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
}
