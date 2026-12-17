import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright-core'
import serve from 'serve-handler'

// Set BOOT_TEST_ROOT=dist to check the Vite production build.
test('Boot skips unused art and music, loads each on demand and plays saved audio offline', async t => {
  const options = { public: resolve(process.env.BOOT_TEST_ROOT || '.'), cleanUrls: false }
  const server = createServer((req, res) => serve(req, res, options)).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' })
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1138, height: 640 } })
  const errors = []
  p.on('pageerror', err => errors.push(err.message))
  await p.goto('http://127.0.0.1:' + server.address().port + '/index.html', { waitUntil: 'domcontentloaded' })
  await p.waitForFunction(() => window._gameScene?._menuActive && window.WD, null, { timeout: 45000 })
  const boot = await p.evaluate(() => {
    const scene = window._gameScene
    const audio = scene.cache.audio
    return {
      deferredTextures: ['FireSheet_01-hd', 'PixelSheet_01-hd', 'GJ_EditorSheet01', 'tab1']
        .filter(k => scene.textures.exists(k)),
      deferredMusic: ['secretLoop', 'secretLoop2', 'StayInsideMe'].filter(k => audio.exists(k)),
      menu: audio.exists('menu_music'),
      pcm: audio.getKeys().reduce((bytes, k) => {
        const track = audio.get(k)
        return bytes + track.length * track.numberOfChannels * 4
      }, 0),
    }
  })
  assert.deepEqual(boot.deferredTextures, [])
  assert.deepEqual(boot.deferredMusic, [])
  assert.ok(boot.menu)
  t.diagnostic('Startup decoded audio bytes ' + boot.pcm)

  const sheets = await p.evaluate(async () => {
    const s = window._gameScene
    const level = window.currentlevel
    window.currentlevel = window.allLevels[0]
    await WD.prepareLevelSheets(s, false, 'level_1')
    await WD.levelArt(s, '', [{ id: 1 }])
    const early = ['FireSheet_01-hd', 'PixelSheet_01-hd'].some(k => s.textures.exists(k))
    const started = performance.now()
    // Even if a bundled level changes after the prefetch hint, its actual
    // object definitions must trigger the missing texture downloads.
    const changed = [{ id: 2070 }, { id: 918 }]
    await Promise.all([WD.levelArt(s, '', changed), WD.levelArt(s, '', changed)])
    const fallback = ['FireSheet_01-hd', 'PixelSheet_01-hd'].every(k => s.textures.exists(k))
    window.currentlevel = level
    await Promise.all([WD.prepareLevelSheets(s), WD.prepareLevelSheets(s, true)])
    return {
      early, fallback,
      ms: Math.round(performance.now() - started),
      ready: ['FireSheet_01-hd', 'PixelSheet_01-hd', 'GJ_EditorSheet01', 'tab8'].every(k => s.textures.exists(k)),
      pixelRequests: performance.getEntriesByType('resource').filter(r => r.name.endsWith('/PixelSheet_01.png')).length,
    }
  })
  assert.equal(sheets.early, false)
  assert.equal(sheets.fallback, true)
  assert.ok(sheets.ready)
  assert.equal(sheets.pixelRequests, 1)
  t.diagnostic('On-demand game and editor atlas load ' + sheets.ms + ' ms')

  await p.evaluate(() => _gameScene.sound.context.resume())
  for (const [open, close, key] of [
    ['_openVaultMenu', '_closeVaultMenu', 'secretLoop'],
    ['_openSecretVault', '_closeSecretVault', 'secretLoop2'],
  ]) {
    await p.evaluate(method => _gameScene[method](), open)
    await p.waitForFunction(name => _gameScene.sound.get(name)?.isPlaying, key)
    await p.evaluate(method => _gameScene[method](), close)
    await p.waitForFunction(name => !_gameScene.sound.get(name)?.isPlaying && _gameScene.sound.get('menu_music')?.isPlaying, key)
  }
  const practice = await p.evaluate(async () => {
    const s = _gameScene
    const a = s._audio
    s._menuActive = false
    s._practicedMode.practiceMode = true
    a.startMusic()
    a.startMusic()
    a.stopMusic()
    await WD.loadTheme(s, 'StayInsideMe')
    const cancelled = !a.isplaying()
    a.startMusic()
    const playing = a.isplaying() && a._music.key === 'StayInsideMe'
    a.stopMusic()
    s._practicedMode.practiceMode = false
    s._menuActive = true
    return { cancelled, playing, requests: performance.getEntriesByType('resource').filter(e => e.name.includes('StayInsideMe')).length }
  })
  assert.deepEqual(practice, { cancelled: true, playing: true, requests: 1 })
  const cleared = await p.evaluate(() => {
    WD.unload(_gameScene, true)
    return ['StayInsideMe', 'secretLoop', 'secretLoop2'].every(k => !_gameScene.cache.audio.exists(k))
  })
  assert.ok(cleared)

  await p.evaluate(async () => {
    const bytes = await (await fetch('assets/sound/sfx/endStart_02.ogg')).arrayBuffer()
    await SongDB.save('990000', bytes)
    localStorage.setItem('wd.track.990000', JSON.stringify({ id: '990000', name: 'Test audio', artist: 'Local' }))
  })
  await p.context().setOffline(true)
  const saved = await p.evaluate(async () => {
    const a = _gameScene._audio
    window.currentlevel = ['ng_song_990000', 'Test', 'sample', ['Local', 'Author']]
    const start = performance.now()
    a.startMusic(.25)
    a.syncGameplay(.15)
    while (a._pendingOnlineSongLoadKey && performance.now() - start < 5000) await new Promise(r => setTimeout(r, 2))
    const seek = a._music?.seek
    const title = window._onlineSongTitle
    a.stopMusic()
    return { seek, title, ms: Math.round(performance.now() - start) }
  })
  assert.equal(saved.title, 'Test audio')
  assert.ok(saved.seek >= .4 && saved.seek < .55)
  t.diagnostic('Saved audio start without network ' + saved.ms + ' ms')
  assert.deepEqual(errors, [])
})
