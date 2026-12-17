// node tests/perf-large.mjs [dist | source checkout] [object count]
// Exercise the full scene, including the production decoder, Phaser's renderer,
// keyboard input, and culling. Timings start after the menu is ready and the
// packed string is available, so they exclude network and fixture generation.
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import serve from 'serve-handler'

const root = resolve(process.argv[2] || 'dist')
const count = Number(process.argv[3] ?? 200000)
assert.ok(Number.isInteger(count) && count >= 1000 && count <= 300000)
// One solid block every 60 world pixels, above a clear runway. Unlike an
// empty decoration stress test, every record has a sprite and a collider.
const rows = Array.from({ length:count }, (_,i) => '1,1,2,' + (30*i + 15) + ',3,225,64,1')
const packed = gzipSync('kA2,0,kA3,0;' + rows.join(';') + ';').toString('base64url')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : { channel:'msedge' },
)
const server = createServer((req, res) => serve(req, res, {
  public:root, cleanUrls:false, symlinks:true,
})).listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  const page = await browser.newPage({ viewport:{width:1138,height:640} })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('http://127.0.0.1:' + server.address().port + '/index.html', { waitUntil:'domcontentloaded' })
  await page.waitForFunction(() => window.WD && window._gameScene?._menuActive, null, { timeout:60000 })
  await page.waitForTimeout(500)
  const session = await page.context().newCDPSession(page)
  async function heapMiB() {
    await session.send('HeapProfiler.collectGarbage')
    const { usedSize } = await session.send('Runtime.getHeapUsage')
    return +(usedSize/1048576).toFixed(1)
  }
  const menuHeapMiB = await heapMiB()
  await page.evaluate(data => {
    const key = 'local_benchmark'
    _gameScene.cache.text.add(key, data)
    window.currentlevel = ['', 'Benchmark', key, ['', '']]
    _gameScene.game.registry.set('autoStartGame', true)
    window.benchmarkStart = performance.now()
    _gameScene.scene.restart()
  }, packed)
  await page.waitForFunction(() => !window._gameScene?._menuActive &&
    !_gameScene._slideIn && !_gameScene._wdBuilding && window.levelObjects?.length > 0, null, { timeout:120000 })
  const loadMs = await page.evaluate(() => Math.round(performance.now() - window.benchmarkStart))
  const levelHeapMiB = await heapMiB()
  const before = await page.evaluate(() => ({y:_gameScene._state.y, x:_gameScene._playerWorldX}))
  await page.keyboard.down('ArrowUp')
  await page.waitForFunction(y => _gameScene._state.y > y + 8, before.y, { timeout:5000 })
  await page.keyboard.up('ArrowUp')
  const stats = await page.evaluate(async count => {
    const gaps = []
    let last = await new Promise(requestAnimationFrame)
    for (let i = 0; i < 120; i++) {
      const next = await new Promise(requestAnimationFrame)
      gaps.push(next-last)
      last = next
    }
    gaps.sort((a,b) => a-b)
    const level = _gameScene._level
    const endX = count*60-30
    const endHasCollision = level.getNearbySectionObjects(endX).some(c => c.x === endX)
    const finalSprite = level.objectSprites[count-1]?.find(s => s._eeLayer !== 2)
    const culled = finalSprite && level._isSpriteHidden(finalSprite)
    level.updateVisibility(endX-500)
    const revealed = finalSprite && !level._isSpriteHidden(finalSprite)
    level.updateVisibility(_gameScene._cameraX)
    return {
      phaser:Phaser.VERSION, webgl:webDashersGame.renderer.type === Phaser.WEBGL,
      objects:levelObjects.length, colliders:level.objects.length,
      x:_gameScene._playerWorldX, sections:level._sectionContainers.length,
      worldChildren:level.container.length, endHasCollision, culled, revealed,
      p50:+gaps[60].toFixed(1), p95:+gaps[114].toFixed(1),
      fps:+(120000/gaps.reduce((a,b) => a+b)).toFixed(1),
    }
  }, count)
  console.log(JSON.stringify({ loadMs, menuHeapMiB, levelHeapMiB, ...stats, errors }))
  assert.deepEqual(errors, [])
  assert.equal(stats.objects, count)
  assert.equal(stats.colliders, count)
  assert.ok(stats.x > before.x + 100)
  assert.ok(stats.endHasCollision && stats.culled && stats.revealed)
} finally {
  await browser.close()
  server.close()
}
