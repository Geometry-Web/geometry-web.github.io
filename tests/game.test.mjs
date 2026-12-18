import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import serve from 'serve-handler'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
test('Integrated Phaser workflows', async () => {
  const server = createServer((req, res) => serve(req, res, { cleanUrls: false })).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const b = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' },
  )
  const p = await b.newPage({ viewport: { width: 1138, height: 640 } })
  let errors = []
  p.on('pageerror', (e) => {
    if (errors.length < 2) console.log(e.stack)
    errors.push(e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      console.log(m.text().slice(0, 180))
  })
  p.setDefaultTimeout(10000)
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const snap = async (name) => {
    if (process.env.WD_PREVIEW) await p.screenshot({ path: join(tmpdir(), 'wd-' + name + '.jpg') })
  }
  const checkNewsFonts = async (bodyFont) => {
    const { fonts, count } = await p.evaluate(() => ({
      count: _gameScene._newsPages[0].notes.length + 1,
      fonts: _gameScene._newsScroll.content.list.map(label =>
        [label.type, label.texture.key, label.width > 0 && (!label.maxWidth || label.width <= label.maxWidth)]),
    }))
    assert.deepEqual(fonts, ['goldFont', ...Array(count).fill(bodyFont)].map(key => ['BitmapText', key, true]))
  }
  const tap = async (name) => {
    const pos = await p.evaluate((name) => {
      function find(list) {
        for (const x of list) {
          if (!x.visible) continue
          if (x.name === 'wd-' + name) {
            const m = x.getWorldTransformMatrix()
            return { x: m.tx, y: m.ty }
          }
          if (x.list) {
            const found = find(x.list)
            if (found) return found
          }
        }
      }
      return find(_gameScene.children.list)
    }, name)
    assert.ok(pos, 'Missing button ' + name)
    await p.mouse.click(pos.x, pos.y)
  }
  try {
    await p.goto(url + '/index.html', { waitUntil: 'domcontentloaded' })
    await p.waitForFunction(() => window._gameScene?._menuActive && window.WD, null, { timeout: 45000 })
    await p.waitForTimeout(550)
    assert.equal(await p.locator('#wd-open').count(), 0)
    assert.deepEqual(
      await p.evaluate(() => ({
        logos: [_gameScene._logo.texture.key, _gameScene._robLogo.texture.key],
        links: _gameScene._socialIcons.map((icon) => icon.frame.name),
        notice: _gameScene._newsPopup && _gameScene._newsPages[0].title,
      })),
      {
        logos: ['geometryDashLogo', 'robTopLogo'],
        links: ['gj_fbIcon_001.png', 'gj_twIcon_001.png', 'gj_ytIcon_001.png', 'gj_twitchIcon_001.png', 'gj_githubIcon_001.png'],
        notice: 'Platformer is new and in testing!',
      },
    )
    await checkNewsFonts('bigFont')
    await snap('news')
    await p.keyboard.press('Escape')
    await p.waitForFunction(() => !_gameScene._newsPopup)
    await snap('home')
    await p.evaluate(()=>_gameScene._openCreatorMenu())
    await p.waitForTimeout(600)
    assert.deepEqual(await p.evaluate(()=>_gameScene._creatorOverlayObjects
      .filter(o=>['wd-versus','wd-map'].includes(o.name))
      .map(o=>[o.name, o.visible, Boolean(o.input?.enabled), o.tintTopLeft])),
      [['wd-versus',true,false,0xafafaf],['wd-map',true,false,0xafafaf]])
    await tap('versus')
    await tap('map')
    await tap('Vault of Secrets')
    await p.getByText(/Collect 50 diamonds/).waitFor()
    await click('Close')
    await tap('Treasure Room')
    await p.getByText(/Earn five Demon Keys/).waitFor()
    await click('Close')
    const database = /^https:\/\/(?:www\.boomlings\.com\/database|gdbrowser\.com\/api)\//
    await p.route(database, route => route.abort('failed'))
    try {
      for (const kind of ['lists', 'mapPacks']) {
        await tap(kind)
        const cards = p.locator('.wd-books article')
        await cards.first().waitFor()
        assert.equal(await cards.count(), 10)
        assert.match(await p.locator('.wd-books-note').textContent(), /Saved results/)
        await click('Next page')
        await cards.first().waitFor()
        assert.equal(await cards.count(), 10)
        await click('Back')
      }
      assert.deepEqual(await p.evaluate(async () => {
        const found = await WebDashers.online.search('Speed Racer')
        const data = await WebDashers.online.get(found.levels[0].id)
        return [data.source, data.level.name, Boolean(data.level.creator)]
      }), ['snapshot', 'Speed Racer', true])
    } finally {
      await p.unroute(database)
    }
    await tap('paths')
    await click('Path of Ice')
    await click('Activate Ice')
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage['wd.paths']).active),'Ice')
    await p.keyboard.press('Escape')
    await click('Close')
    await tap('challenge')
    await p.getByText(/Local daily quests/).waitFor()
    await click('Close')
    await p.evaluate(()=>{_gameScene._closeCreatorMenu(true);_gameScene._creatorMenuOpen=false})
    await tap('Profile')
    await p.getByLabel('Menu name').fill('TestPlayer')
    await click('Save name')
    assert.equal(await p.evaluate(() => _gameScene._homeName.text), 'TestPlayer')
    await click('Close')
    await tap('Achievements')
    await p.getByText(/unlocked on this device/).waitFor()
    assert.equal(await p.getByRole('progressbar').count(), 6)
    await click('Close')
    assert.equal(await p.evaluate(() => _gameScene._geodeBadge.visible), true)
    await tap('Mods')
    await p.getByText(/No mods installed/).waitFor()
    await p.evaluate(async () => {
      try {
        await WebDashers.convertMod([new File(['bad'], 'saumondeluxe.rainbow_icon.dll')])
      } catch (e) {
        if (/valid header/.test(e.message)) return
        throw e
      }
      throw Error('Invalid DLL was accepted based on its name')
    })
    await click('Browser mods')
    p.once('dialog', d => d.accept())
    await click('Install Rainbow icon')
    await p.locator('.ge-entry summary').filter({hasText:'Rainbow icon (Web)'}).click()
    await click('Uninstall')
    await p.getByText(/No mods installed/).waitFor()
    if (process.env.GD_HOME) {
      const pick = async (id, action) => {
        const choice = p.waitForEvent('filechooser')
        await click(action)
        await (await choice).setFiles(join(process.env.GD_HOME, 'geode', 'unzipped', id, id+'.dll'))
      }
      const id = 'saumondeluxe.rainbow_icon'
      await click('DLL → Web')
      await pick('geode.node-ids', 'Choose DLL or package')
      await p.getByText(/needs a browser port/).waitFor()
      await pick(id, 'Choose DLL or package')
      const saved = p.waitForEvent('download')
      await click('Save web mod')
      const dl = await saved
      const buffer = readFileSync(await dl.path())
      assert.equal(JSON.parse(buffer).id, 'web.'+id)
      assert.ok(buffer.length < 1024)
      await click('Back to mods')
      await click('Load mods')
      const choice = p.waitForEvent('filechooser')
      p.once('dialog', d => d.accept())
      await click('Custom load')
      await (await choice).setFiles({name:dl.suggestedFilename(),mimeType:'application/json',buffer})
      await p.locator('.ge-entry summary').filter({hasText:'Rainbow icon (Web)'}).click()
      await click('Uninstall')
      await click('Load mods')
      p.once('dialog', d => d.accept())
      await pick(id, 'Custom load')
      await p.locator('.ge-entry summary').filter({hasText:'Rainbow icon (Web)'}).click()
      await click('Uninstall')
    }
    await click('Load mods')
    await p.getByRole('button', { name: 'Custom load' }).waitFor()
    const upload = p.waitForEvent('filechooser')
    p.once('dialog', (dialog) => dialog.accept())
    await click('Custom load')
    await (await upload).setFiles('assets/scripts/platform/example.json')
    await p.locator('.ge-entry summary').filter({hasText: 'Workshop tiles'}).click()
    await click('Uninstall')
    p.once('dialog', (dialog) => dialog.accept())
    await p.evaluate(async () => {
      const { loadFile } = await import('/assets/scripts/platform/mod-loader.mjs?v=6')
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('test.json', {create:true})
      const pack = { ...(await (await fetch('assets/scripts/platform/example.json')).json()), menu: { background: '#1455fa' } }
      pack.permissions.push('menu')
      const write = async () => {
        const stream = await handle.createWritable()
        await stream.write(JSON.stringify(pack))
        await stream.close()
      }
      await write()
      await loadFile(await handle.getFile(), handle)
      if (_gameScene._bg.tintTopLeft !== 0x1455fa) throw Error('Initial pack not applied')
      pack.version = '1.0.1'
      pack.menu.background = '#11ff77'
      pack.items[0].name = 'Updated marker'
      await write()
    })
    await p.waitForFunction(() => _gameScene._bg.tintTopLeft === 0x11ff77)
    assert.equal(await p.evaluate(() => WebDashers.getItem('workshop:marker').name), 'Updated marker')
    await p.locator('.ge-entry summary').first().click()
    await click('Stop watching')
    await p.locator('.ge-entry summary').first().click()
    await click('Uninstall')
    assert.equal(await p.evaluate(() => _gameScene._bg.tintTopLeft), 0xffee00)
    await click('Close')
    assert.equal(await p.evaluate(() => _gameScene._geodeBadge.visible), false)
    if (process.env.GD_HOME) {
      for (const [id, feature] of [['nwo5.better_editor_trail', 'trailEnabled'], ['legowiifun.unlisted_objects_in_editor', 'showUnlisted']]) {
        await p.evaluate(() => {
          const input = document.createElement('input')
          input.id = 'drop-test'
          input.type = 'file'
          input.hidden = true
          document.body.append(input)
        })
        await p.setInputFiles('#drop-test', join(process.env.GD_HOME, 'geode', 'unzipped', id, id+'.dll'))
        p.once('dialog', d => d.accept())
        await p.evaluate(() => {
          const input = document.querySelector('#drop-test')
          const dataTransfer = new DataTransfer()
          dataTransfer.items.add(input.files[0])
          input.remove()
          window.dispatchEvent(new DragEvent('drop', {dataTransfer}))
        })
        await p.locator('.ge-entry summary').first().click()
        assert.equal(await p.evaluate(name => WD[name](), feature), true)
        await click('Uninstall')
        assert.equal(await p.evaluate(name => WD[name](), feature), false)
        await click('Close')
      }
    }
    await tap('Exit')
    await click('Resume')
    // Keep the initial Daily request offline to exercise its recovery path.
    await p.context().setOffline(true)
    await tap('Daily')
    await p.waitForFunction(() => !!_gameScene._dailyLevelPopup && !window._dailyLevelPromise)
    await p.waitForTimeout(650)
    await snap('daily-offline')
    await p.context().setOffline(false)
    await tap('Retry')
    await p.waitForFunction(() => !!_gameScene._dailyLevelPopup)
    await p.keyboard.press('Escape')
    await p.waitForFunction(() => !_gameScene._dailyLevelPopup)
    await tap('Settings')
    await p.waitForTimeout(800)
    await snap('settings')
    await tap('Geode')
    await p.getByText('Geode mods', { exact: true }).waitFor()
    await click('Close')
    await tap('Packs')
    const extension = p.waitForEvent('filechooser')
    p.once('dialog', (dialog) => dialog.accept())
    await click('Install pack')
    await (await extension).setFiles('assets/scripts/platform/example.json')
    await p.getByText(/Workshop tiles/).click()
    await click('Disable')
    await p.getByText(/Workshop tiles/).click()
    await click('Enable')
    assert.equal(await p.evaluate(() => WebDashers.getItem('workshop:marker').color), '#18c7e0')
    await p.getByText(/Workshop tiles/).click()
    await click('Uninstall')
    await click('Close')
    await tap('Graphics')
    await click('Show monitor')
    await p.locator('#wd-performance').waitFor()
    await click('Hide monitor')
    await click('Close')
    await tap('Account')
    await p.getByText(/Geometry Dash • Disconnected/).waitFor()
    assert.equal(await p.getByLabel('Menu name').inputValue(), 'TestPlayer')
    if (process.env.LIVE_GD) {
      await p.getByLabel('Public GD account ID').fill('173831')
      await click('Look up public profile')
      await p.getByText(/Account 173831/).waitFor({ timeout: 20000 })
      await click('Pin public profile')
      assert.equal(await p.evaluate(() => JSON.parse(localStorage['wd.publicProfile'])), '173831')
      await click('Unpin profile')
    }
    await click('Close')
    await p.evaluate(() => _gameScene._hideSettingsScreen())
    await p.waitForTimeout(700)
    await p.evaluate(() => _gameScene._openEditorMenu())
    await p.waitForTimeout(700)
    await snap('create')
    const chooser = p.waitForEvent('filechooser')
    await tap('Import')
    const sample = {
      name: 'native.gmd',
      mimeType: 'text/xml',
      buffer: Buffer.from(
        '<d><k>k2</k><s>Level test</s><k>k4</k><s>kA1,0;1,1,2,15,3,15,9900,A,9900,B;1,1913,2,200,3,15,371,1.25,10,0;</s><k>future</k><s>preserve this</s></d>',
      ),
    }
    await (await chooser).setFiles(sample)
    await p.getByLabel('Collection').fill('Test folder')
    await snap('import')
    await click('Import')
    await p.waitForFunction(() => _gameScene._levelViewOverlay)
    await p.waitForTimeout(600)
    await snap('view')
    await tap('Export')
    const native = p.waitForEvent('download')
    await click('.gmd')
    const bytes = readFileSync(await (await native).path(), 'utf8')
    assert.ok(bytes.includes('preserve this'))
    assert.match(bytes, /k48<\/k><i>2<\/i>/)
    await click('Close')
    await tap('Duplicate')
    await p.waitForFunction(() => JSON.parse(localStorage.created_levels).length === 2)
    const copies = await p.evaluate(() => JSON.parse(localStorage.created_levels))
    assert.notEqual(copies[0].fileKey, copies[1].fileKey)
    assert.notEqual(copies[0].sourceKey, copies[1].sourceKey)
    await p.waitForTimeout(450)
    await tap('Details')
    await p.getByLabel('Creator (file metadata)').fill('Test creator')
    const thumbnail = p.waitForEvent('filechooser')
    await click('Choose thumbnail')
    await (await thumbnail).setFiles('assets/fonts/goldFont.png')
    await p.locator('img.thumbnail:not([hidden])').waitFor()
    await click('Save')
    await p.evaluate(() =>
      WebDashers.registerItem({ id: 'tests:tile', name: 'Test tile', properties: { solid: true } }),
    )
    await tap('Edit')
    await p.waitForFunction(() => !!window.isEditor && !!_gameScene._editorGui?.scene)
    await p.waitForTimeout(500)
    await snap('editor')
    await tap('Items')
    await p.waitForTimeout(200)
    await tap('object-tests:tile')
    await p.mouse.click(535, 270)
    await p.waitForFunction(() => window.levelObjects.some((x) => x._raw[1] === 'tests:tile'))
    await snap('placed')
    const stats = await p.evaluate(() => {
      const o = levelObjects.find((x) => x._raw[1] === 'tests:tile')
      const l = _gameScene._level
      const spr = l.objectSprites[o._eeObjectId][0]
      _gameScene._selectEditorObjectsByIds([o._eeObjectId], 0x00ff00)
      l.checkTimeWarpTriggers(500)
      const zoom = _gameScene.cameras.main.zoom
      l.resetTimeWarpTriggers()
      return { zoom, texture: spr.texture.key, count: l.objects.length }
    })
    console.log(stats)
    assert.equal(stats.zoom, 1.25)
    assert.match(stats.texture, /wd-item-/)
    await tap('Edit Object')
    await p.locator('textarea').fill('{"solid":true,"note":"test"}')
    await click('Apply')
    const clocks = await p.evaluate(() => {
      const scene = _gameScene, level = scene._level
      scene._startEditorPlaytest()
      try {
        // The imported fixture has a solid tile covering the spawn point.
        scene._state.y = scene._state.lastY = 180
        level._timeWarp = .5
        WD.runEffect(level, { uid: 10001, effectId: 3614, raw: {80:1} })
        WD.runEffect(level, { uid: 10002, effectId: 3614, raw: {80:2,469:1} })
        scene._updateEditorPlaytest(20)
        const timers = level._wdEffects.timers
        return [timers[1].value, timers[2].value]
      } finally {
        scene._stopEditorPlaytest()
      }
    })
    assert.deepEqual(clocks, [.01, .02])
    await p.evaluate(() => _gameScene._showEditorPauseMenu(true))
    await p.waitForTimeout(350)
    await snap('paused')
    await tap('Export')
    const [file] = await Promise.all([p.waitForEvent('download'), click('.wd')])
    const output = readFileSync(await file.path(), 'utf8')
    const checked = await p.evaluate(async (txt) => {
      const fmt = await import('/assets/scripts/platform/format.mjs')
      const data = await fmt.read(new TextEncoder().encode(txt))
      return { rows: data.rows, desc: data.meta.k5 }
    }, output)
    assert.match(output, /preserve this/)
    assert.match(checked.rows.join(';'), /9900,A,9900,B/)
    assert.match(checked.rows.join(';'), /tests:tile.*note/)
    assert.equal(checked.desc, 'Test creator')
    await click('Close')

    await tap('Save and Exit')
    await p.waitForFunction(() => _gameScene._levelViewOverlay?.scene)
    await p.waitForTimeout(620)
    await tap('Edit')
    await p.waitForFunction(() => isEditor && _gameScene._editorGui?.scene)
    assert.ok(
      await p.evaluate(() =>
        levelObjects.some(
          (x) =>
            getObjectFromId(x.id)?.wdKey === 'tests:tile' && decodeURIComponent(x._raw.kWD).includes('note'),
        ),
      ),
    )
    await p.evaluate(() => _gameScene._showEditorPauseMenu(true))
    await p.waitForTimeout(650)
    await tap('Exit')
    await p.waitForFunction(() => _gameScene._levelViewOverlay?.scene)
    await p.waitForTimeout(550)
    await tap('Back')
    await p.waitForFunction(() => _gameScene._editorOverlay?.scene)
    await p.waitForTimeout(550)
    await tap('Find')
    await p.getByLabel(/Search by name/).fill('Test folder')
    await click('Find')
    await p.waitForTimeout(850)
    await snap('list')
    await p.evaluate(() => {
      _gameScene._closeEditorMenu(true)
      _gameScene._openSearchMenu()
    })
    await p.waitForTimeout(650)
    await snap('search')
    await tap('My Levels')
    await p.getByLabel(/Search by name/).waitFor()
    await click('Close')
    if (process.env.LIVE_GD) {
      const live = await p.evaluate(async () => {
        const fmt = await import('/assets/scripts/platform/format.mjs')
        const result = await WD.request(false, { type: 0, str: 'Retray', page: 0 })
        const dl = await WD.request(true, { levelID: 128 })
        const played = await fmt.read(new TextEncoder().encode(dl[4]))
        const styles = _gameScene._specialLevelStyles()
        const timed = await Promise.all(
          [styles.daily, styles.weekly].map((x) => _gameScene._fetchSpecialLevel(x.fetch)),
        )
        return {
          result: result.levels[0][1],
          total: result.levels.length,
          download: dl[1],
          objects: played.sorted.length,
          timed: timed.map((x) => [x.id, x.dailyNumber]),
        }
      })
      console.log('GD service', live)
      assert.equal(live.download, '128')
      assert.ok(live.objects > 0)
      assert.ok(live.timed.every(([id, num]) => Number(id) > 0 && num > 0))
      await p.evaluate(() =>
        _gameScene._openOnlineLevelsScene({ type: 0, str: 'Retray' }, () =>
          _gameScene._closeSearchMenu(true),
        ),
      )
      const results = () =>
        _gameScene.children.list.filter((x) => x.name?.startsWith('wd-result-')).map((x) => x.name)
      await p.waitForFunction(
        () => _gameScene.children.list.some((x) => x.name?.startsWith('wd-result-')),
        null,
        { timeout: 20000 },
      )
      await p.waitForTimeout(650)
      await snap('online')
      const before = await p.evaluate(results)
      assert.ok(before.includes('wd-result-' + live.result))
      assert.ok(before.length <= 4)
      await p.mouse.move(510, 310)
      await p.mouse.wheel(0, 1200)
      await p.waitForTimeout(450)
      await snap('scrolled')
      if (live.total > 5) assert.notDeepEqual(await p.evaluate(results), before)
      await p.evaluate(() => _gameScene._closeOnlineLevelsOverlay())
      await p.waitForTimeout(820)
    }
    await p.evaluate(() => {
      _gameScene._closeSearchMenu(true)
      _gameScene._openEditorMenu()
    })
    await p.waitForTimeout(620)
    if (process.env.EDITOR_SAMPLE) {
      const choice = p.waitForEvent('filechooser')
      await tap('Import')
      await (await choice).setFiles(process.env.EDITOR_SAMPLE)
      await click('Import')
      await p.waitForFunction(() => _gameScene._levelViewOverlay?.scene)
      await p.waitForTimeout(500)
      await p.evaluate(() => {
        window.testBeats = 0
        window.t = setInterval(() => testBeats++, 20)
      })
      const start = Date.now()
      await tap('Edit')
      await p.waitForFunction(
        () => window.isEditor && !_gameScene._wdBuilding && _gameScene._editorGui?.scene,
        null,
        { timeout: 65000 },
      )
      const stats = await p.evaluate(() => {
        clearInterval(t)
        return { beats: testBeats, objects: levelObjects.length }
      })
      console.log('Time to edit in ms', Date.now() - start, stats)
      if (stats.objects > 25000) assert.ok(stats.beats > 5)
      await snap('large')
      await p.evaluate(() => _gameScene._showEditorPauseMenu(true))
      await p.waitForTimeout(550)
      await tap('Export')
      const saved = p.waitForEvent('download', { timeout: 60000 })
      await p.getByRole('button', { name: '.gmd', exact: true }).click({ timeout: 60000 })
      const checked = await p.evaluate(
        async ({ first, last }) => {
          const fmt = await import('/assets/scripts/platform/format.mjs')
          const decode = async (bytes) => fmt.read(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)))
          const a = await decode(first),
            b = await decode(last)
          const before = a.rows.filter(Boolean),
            after = b.rows.filter(Boolean)
          let changed = 0
          for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changed++
          const index = before.findIndex((x, i) => x !== after[i])
          return {
            counts: [before.length, after.length],
            changed,
            header: a.header === b.header,
            example: index === -1 ? [] : [before[index].slice(0, 130), after[index]?.slice(0, 130)],
          }
        },
        {
          first: readFileSync(process.env.EDITOR_SAMPLE).toString('base64'),
          last: readFileSync(await (await saved).path()).toString('base64'),
        },
      )
      console.log('Editor round trip', checked)
      assert.equal(checked.counts[0], checked.counts[1])
      assert.equal(checked.changed, 0)
      assert.ok(checked.header)
    }
    const roundTrip = await p.evaluate(async () => {
      const levels = WebDashers.levels
      const data = 'kA2,0,kA3,0;1,1,2,15,3,15,9999,keep;'
      const first = await levels.create({ data, name: 'Test' })
      const copy = await levels.create({
        data: await levels.export(first.id, 'gmd'),
        name: 'Renamed', description: 'Saved via API',
      })
      levels.update(copy.id, { collection: 'Local' })
      const parsed = await levels.validate(await levels.export(copy.id, 'gmd'))
      return [
        parsed.objects, parsed.meta.k2, parsed.meta.k3, (await levels.get(copy.id)).raw === data,
        levels.list().find((l) => l.id === copy.id).collection,
      ]
    })
    assert.deepEqual(roundTrip, [1, 'Renamed', 'Saved via API', true, 'Local'])
    if (process.env.TOWER_TEST) {
      const floors = ['The Tower','The Sewers','The Cellar','The Secret Hollow']
      const changePage = async key => {
        await p.keyboard.press(key,{delay:100})
        await p.waitForTimeout(720)
      }
      for(const [i, name] of floors.entries()) {
        await p.reload({waitUntil:'domcontentloaded'})
        await p.waitForFunction(()=>window._gameScene?._menuActive && window.WD,null,{timeout:30000})
        await p.waitForFunction(()=>!!_gameScene._newsPopup)
        await p.keyboard.press('Escape')
        await p.waitForTimeout(550)
        await p.evaluate(()=>{
          window.currentlevel=window.allLevels[21]
          _gameScene._openLevelSelect()
          window.rightbuttoncallback()
        })
        await p.waitForTimeout(800)
        if (i === 0) {
          await snap('portal')
          await changePage('ArrowRight')
          assert.deepEqual(await p.evaluate(()=>[
            _gameScene._levelSelectIsComingSoonPage, _gameScene._levelSelectCardContent[0]?.text,
            _gameScene._levelSelectDotObjs.length,
          ]), [true,'Coming Soon!',24])
          await p.mouse.click(569,210)
          await p.keyboard.press('Space',{delay:100})
          assert.ok(await p.evaluate(()=>_gameScene._levelSelectIsComingSoonPage && _gameScene.input.enabled && !WD.isOpen()))
          await changePage('ArrowRight')
          assert.equal(await p.evaluate(()=>window.currentlevel[2]),'level_1')
          await changePage('ArrowLeft')
          await changePage('ArrowLeft')
        }
        await tap('Tower')
        await p.locator('.wd-tower-stage.ready[data-room="exterior"]').waitFor()
        await click('Enter The Tower')
        await p.locator('.wd-tower-stage.ready[data-room="interior"]').waitFor()
        if (i === 0) {
          const positions = await p.locator('.wd-tower-target.door').evaluateAll(doors => doors
            .sort((a,b)=>b.getBoundingClientRect().top - a.getBoundingClientRect().top)
            .map(door=>door.getAttribute('aria-label')))
          assert.deepEqual(positions,floors)
          await click('Secret Room')
          await p.getByLabel('Secret Room code').fill('Well Met')
          await p.keyboard.press('Enter')
          await p.getByText('Received 5 Diamonds').waitFor()
          await p.keyboard.press('Escape')
          await click('Tower information')
          await p.getByText('The Tower • 0/3 coins').waitFor()
          await p.keyboard.press('Escape')
          await click('Back')
          await click('Enter The Tower')
          await p.keyboard.press('ArrowUp')
          assert.equal(await p.evaluate(()=>document.activeElement.getAttribute('aria-label')),'The Tower')
        } else {
          assert.equal(await p.getByRole('button',{name:floors[i-1],exact:true}).getAttribute('aria-description'),'1 of 3 coins')
        }
        await click(name)
        await p.waitForFunction(()=>window._gameScene?._tower&&!_gameScene._menuActive&&!_gameScene._slideIn&&_gameScene._state.onGround,null,{timeout:30000})
        assert.equal(await p.evaluate(()=>window.currentlevel[2]), 'level_' + (5001+i))
        // Exercise a coin pickup and save in the isolated test profile.
        assert.deepEqual(await p.evaluate(()=>{
          const level = _gameScene._level
          const coins = level._coinSprites.filter(s=>s._secretCoinId !== undefined)
          level.tryCollectSecretCoin({secretCoinId:coins[1]._secretCoinId})
          level.commitSecretCoins()
          return [coins.length, JSON.parse(localStorage.getItem(level._secretCoinProgressKey()+'_slots'))]
        }),[3,[1]])
        // Hit the screen positions, independently of the world's scroll.
        // Each Tower camera has a different offset.
        await p.mouse.click(1108,30)
        await p.waitForFunction(()=>_gameScene._paused)
        await p.waitForFunction(()=>_gameScene.cameras.main.renderList.includes(_gameScene._pauseContainer))
        await p.mouse.click(1058,80)
        await p.waitForFunction(()=>!!_gameScene._settingsPopup)
        await p.waitForTimeout(720)
        await p.keyboard.press('r')
        await p.keyboard.press('p')
        await p.keyboard.press('Space',{delay:110})
        assert.deepEqual(await p.evaluate(()=>[_gameScene._paused,!!_gameScene._settingsPopup,
          !!_gameScene._practicedMode.practiceMode]),[true,true,false])
        await p.mouse.click(179,55)
        await p.waitForFunction(()=>!_gameScene._settingsPopup)
        await p.mouse.click(490,390)
        await p.waitForFunction(()=>!_gameScene._paused)
        const [x,y] = await p.evaluate(()=>[_gameScene._playerWorldX,_gameScene._state.y])
        await p.keyboard.down(i===0?'d':'ArrowRight')
        await p.waitForFunction(start=>_gameScene._playerWorldX > start + 12,x)
        await p.keyboard.up(i===0?'d':'ArrowRight')
        await p.keyboard.down(i===0?'w':'Space')
        await p.waitForFunction(start=>_gameScene._state.y > start + 15,y)
        await p.keyboard.up(i===0?'w':'Space')
        await p.keyboard.down(i===0?'a':'ArrowLeft')
        await p.waitForFunction(()=>_gameScene._tower.speed < 0)
        await p.keyboard.up(i===0?'a':'ArrowLeft')
        if (name === 'The Sewers') {
          // Start on the ledge beside the ladder. Only keyboard inputs move
          // the cube onto and up the three overlapping one-way platforms.
          await p.evaluate(()=>{
            const s = _gameScene
            s._tower.spawn = {x:1725,y:391}
            WD.towerSpawn(s)
          })
          await p.waitForFunction(()=>_gameScene._state.onGround)
          await p.keyboard.down('d')
          await p.waitForFunction(()=>_gameScene._playerWorldX>1825, null, {timeout:2500})
          await p.keyboard.up('d')
          await p.waitForFunction(()=>_gameScene._tower.speed===0)
          await p.keyboard.down('w')
          await p.waitForFunction(()=>_gameScene._state.y>745, null, {timeout:3500})
          await p.keyboard.up('w')
          await p.waitForFunction(()=>_gameScene._state.onGround && Math.abs(_gameScene._state.y-743.706)<0.1)
          await p.keyboard.down('ArrowLeft')
          await p.waitForFunction(()=>_gameScene._playerWorldX<1750 && _gameScene._state.onGround)
          await p.keyboard.up('ArrowLeft')
          assert.equal(await p.evaluate(()=>_gameScene._state.isDead), false)
          // Place the cube on a real small coin and let the normal physics
          // loop handle contact, SFX, particles and the spawned Pickup.
          const before = await p.evaluate(()=>{
            const s = _gameScene, l = s._level
            const coin = l.objects.find(c=>c.coinId===1614 && +c._collectRaw?.[51]===4 && !c.activated && !c.disabled)
            s._tower.spawn = {x:coin.x,y:coin.y}
            WD.towerSpawn(s)
            return l._itemCounts[2] || 0
          })
          await p.waitForFunction(n=>_gameScene._level._itemCounts[2]===n+1,before,{timeout:3000})
          await p.waitForTimeout(100)
          assert.equal(await p.evaluate(()=>_gameScene._level._itemCounts[2]),before+1)
        }
        await p.keyboard.press('Escape')
        await p.waitForFunction(()=>_gameScene._paused)
        await p.waitForTimeout(500)
        await p.keyboard.press('Escape')
        await p.waitForFunction(()=>_gameScene._levelSelectIsTowerPage && !document.querySelector('.wd-tower-controls'))
        assert.equal(await p.evaluate(()=>!!_gameScene._newsPopup), false)
        console.log(name,'loaded, moved, jumped, turned and returned')
      }
    }
    // A descriptor without its PNG used to draw Phaser's __MISSING squares.
    await p.route('**/assets/fonts/bigFont.png', route => route.abort('failed'))
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForFunction(() => window._gameScene?._newsScroll?.content, null, { timeout: 45000 })
    await checkNewsFonts('goldFont')
    assert.deepEqual(errors, [])
  } finally {
    await snap('end').catch(() => {})
    await b.close()
    server.close()
  }
})
