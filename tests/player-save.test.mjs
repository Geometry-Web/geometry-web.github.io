import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import serve from 'serve-handler'

test('player saves preserve projects and progress across profiles', async t => {
  const server = createServer((req, res) => {
    if (req.url !== '/') return serve(req, res, { cleanUrls: false })
    res.setHeader('Content-Type', 'text/html')
    res.end('<script src="/assets/scripts/utils/player-store.js"></script>' +
      '<script src="/assets/scripts/utils/level-db.js"></script>')
  }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const url = 'http://127.0.0.1:' + server.address().port
  async function open() {
    await page.goto(url)
    await page.evaluate(async () => {
      Object.assign(window, await import('/assets/scripts/platform/player-save.mjs'))
      window.projects = (await import('/assets/scripts/platform/projects.mjs')).levelsAPI
      window._gameScene = { _getNextLocalId: () => 'local_1' }
      window.allLevels = []
    })
  }
  await open()
  const line = 'kA2,0,kA3,0;1,1,2,30,3,45,9907,keep;'
  const guest = await page.evaluate(async raw => {
    localStorage.setItem('wd.mods', '[]')
    localStorage.setItem('gd_keybinds', '{"jump":"W"}')
    localStorage.setItem('wd.track.3', '{}')
    WDStore.setItem('playerName', 'Guest')
    WDStore.setItem('wd.paths', '{"earned":{"Fire":500}}')
    WDStore.setItem('gd_secretCoins_level_1_slots', '[1,2]')
    WDStore.setItem('bestPercent_level_1', '70')
    WDStore.setItem('customCubeIconSrc', document.createElement('canvas').toDataURL())
    WDStore.setItem('gd_saved_online_levels', '[{"id":"online_123"},{"id":"456"}]')
    await LevelDB.save(123, { levelString: raw, songOffset: 0.5 })
    await LevelDB.save(789, { levelString: 'cache only' })
    await projects.create({ name: 'Test project', data: raw })
    return JSON.parse(JSON.stringify(await capturePlayer()))
  }, line)
  assert.deepEqual(Object.keys(guest.files.levels), ['123'])
  assert.deepEqual(Object.keys(guest.values).sort(), ['bestPercent_level_1', 'created_levels',
    'customCubeIconSrc', 'gd_saved_online_levels', 'gd_secretCoins_level_1_slots', 'playerName', 'wd.paths'])
  const [{ sourceKey }] = JSON.parse(guest.values.created_levels)
  assert.equal(guest.files.projects[sourceKey].original, Buffer.from(line).toString('base64'))
  const player = 'a'.repeat(64)
  await page.evaluate(async ({ guest, player }) => {
    await restorePlayer(guest, WDStore.forPlayer(player))
    WDStore.select(player)
  }, { guest, player })
  await open()
  assert.equal(await page.evaluate(() => WDStore.id), player)
  assert.deepEqual(await page.evaluate(() => capturePlayer()), guest)
  assert.equal(await page.evaluate(async () => (await projects.get('local_1')).raw), line)
  assert.deepEqual(await page.evaluate(() => LevelDB.load('123')), { levelString: line, songOffset: 0.5 })
  assert.equal(await page.evaluate(() => LevelDB.load('789')), undefined)
  const changed = await page.evaluate(async () => {
    WDStore.setItem('playerName', 'Player')
    WDStore.setItem('wd.wraithCodes', '["key"]')
    await LevelDB.save(123, { levelString: 'changed' })
    const [entry] = JSON.parse(WDStore.getItem('created_levels'))
    WDStore.setItem('created_levels', '[]')
    await projects.create({ name: 'Other', data: 'kA2,0;1,1,2,90,3,45;' })
    const data = await capturePlayer()
    if (data.files.projects[entry.fileKey]) throw Error('Unreferenced files were copied')
    return data
  })
  assert.deepEqual(await page.evaluate(() => capturePlayer(WDStore.forPlayer(''))), guest)
  assert.equal(await page.evaluate(() => WDStore.forPlayer('b'.repeat(64)).keys().length), 0)

  await t.test('invalid input cannot change player, device or other account state', async () => {
    for (const key of ['wd.mods', 'wd.activePlayer', 'gd_keybinds', 'wd.player.' + player + '.playerName']) {
      const invalid = { ...guest, values: { ...guest.values, [key]: '0' } }
      await assert.rejects(page.evaluate(data => restorePlayer(data), invalid), /player key/)
    }
    const invalid = structuredClone(guest)
    delete invalid.files.projects[sourceKey]
    await assert.rejects(page.evaluate(data => restorePlayer(data), invalid), /missing project file/)
    await assert.rejects(page.evaluate(data => {
      data.values.customCubeIconSrc = 'https://example.invalid/image.png'
      return restorePlayer(data)
    }, guest), /customCubeIconSrc/)
    assert.deepEqual(await page.evaluate(() => capturePlayer()), changed)
  })

  await t.test('failed local write rolls back both IndexedDB stores and progress', async () => {
    await assert.rejects(page.evaluate(data => {
      let fail = true
      return restorePlayer(data, {
        ...WDStore,
        setItem(key, value) {
          if (fail && key === 'playerName') {
            fail = false
            throw Error('simulated quota error')
          }
          WDStore.setItem(key, value)
        },
      })
    }, guest), /simulated quota error/)
    assert.deepEqual(await page.evaluate(() => capturePlayer()), changed)
  })

  await page.evaluate(data => restorePlayer(data), guest)
  assert.deepEqual(await page.evaluate(() => capturePlayer()), guest)
  assert.equal(await page.evaluate(() => localStorage.getItem('gd_keybinds')), '{"jump":"W"}')
  await page.evaluate(() => WDStore.select(''))
  await open()
  assert.deepEqual(await page.evaluate(() => capturePlayer()), guest)
  assert.equal(await page.evaluate(async () => (await LevelDB.load(789)).levelString), 'cache only')
})
