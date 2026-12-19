// Exercise the published file layout with a throwaway browser profile.
// Run after npm run build with node --test tests/perf-production.mjs
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import serve from 'serve-handler'

async function open(t, options = {}) {
  const server = createServer((req, res) => serve(req, res, {
    public:'dist', cleanUrls:false,
    headers:[{source:'**/*', headers:[{key:'Cache-Control',value:'public, max-age=600'}]}],
  })).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? {executablePath:process.env.CHROME_PATH} : {channel:'msedge'})
  const page = await browser.newPage({viewport:{width:1280,height:720}, ...options})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  t.after(async () => {
    await browser.close()
    assert.deepEqual(errors, [])
  })
  const ready = async () => {
    await page.waitForFunction(() => window.WD && window._gameScene?._menuActive && _gameScene._newsPopup)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !_gameScene._newsPopup)
  }
  const start = async () => {
    await page.goto('http://127.0.0.1:' + server.address().port + '/index.html', {waitUntil:'domcontentloaded'})
    await ready()
  }
  const click = name => page.getByRole('button', {name, exact:true}).click()
  return {page, start, ready, click}
}

test('Production can reopen the menu and a previously fetched level without the HTTP cache', async t => {
  const {page, start, ready} = await open(t)
  await start()
  const initial = await page.evaluate(async () => {
    if (!await window.wdCacheReady) throw Error('Service worker did not warm')
    const macro = _gameScene.textures.get('wd-macros')
    return {
      phaser:Phaser.VERSION, controlled:!!navigator.serviceWorker.controller,
      sdk:typeof window.puter, frames:macro.frameTotal,
      level:(await (await fetch('assets/levels/5001.txt')).text()).length,
    }
  })
  assert.equal(initial.phaser, '3.90.0')
  assert.equal(initial.controlled, true)
  assert.equal(initial.sdk, 'undefined')
  assert.equal(initial.frames, 7)
  assert.ok(initial.level > 1000)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.clearBrowserCache')
  await page.context().setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await ready()
  assert.equal(await page.evaluate(async () =>
    (await (await fetch('assets/levels/5001.txt')).text()).length), initial.level)
  await page.context().setOffline(false)
  await page.evaluate(() => localStorage.setItem('test-progress', 'kept'))
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.evaluate(() => { window.clearGameCache() }),
  ])
  await ready()
  assert.equal(await page.evaluate(() => localStorage.getItem('test-progress')), 'kept')
})

test('A level ID opens a result and starts the included copy when live services fail', async t => {
  const {page, start} = await open(t,{serviceWorkers:'block'})
  await page.route(/^https:/, route => route.abort('failed'))
  await start()
  await page.evaluate(() => _gameScene._openSearchMenu())
  await page.waitForFunction(() => _gameScene._searchHtmlInput)
  const press = async target => {
    const pos = await page.evaluate(key => {
      const scene = _gameScene
      const obj = scene.children.list.find(o => key === 'input'
        ? o.type === 'Zone' && o.depth === 107 : o.name === key)
      const rect = scene.game.canvas.getBoundingClientRect()
      return [rect.left + obj.x * rect.width / scene.scale.gameSize.width,
        rect.top + obj.y * rect.height / scene.scale.gameSize.height]
    }, target)
    await page.mouse.click(...pos)
  }
  await page.waitForTimeout(550)
  await press('input')
  await page.keyboard.type('4284013')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => _gameScene.children.list.some(o => o.name === 'wd-result-4284013'))
  await page.waitForTimeout(550)
  await press('wd-result-4284013')
  await page.waitForFunction(() => _gameScene._playOverlay)
  await page.waitForTimeout(550)
  assert.deepEqual(await page.evaluate(() => [_selectedLevelData.name, _selectedLevelData.author]),
    ['Nine Circles','Zobros'])
  await page.mouse.click(640,221)
  await page.waitForTimeout(750)
  await page.mouse.click(784,500) // Play without the optional custom song.
  await page.waitForFunction(() => !_gameScene._menuActive && !_gameScene._wdBuilding &&
    window.currentlevel[2] === 'online_4284013' && window.levelObjects?.length === 14894)
  assert.equal(await page.evaluate(() => !!_gameScene._newsPopup), false)
})

test('Tower Settings stays tappable with camera scroll, zoom and a scaled mobile canvas', async t => {
  const {page,start,click}=await open(t,{hasTouch:true,viewport:{width:844,height:390}})
  await start()
  await page.waitForTimeout(550)
  await page.evaluate(()=>{
    window.currentlevel=window.allLevels[21]
    _gameScene._openLevelSelect()
    window.rightbuttoncallback()
  })
  await page.waitForTimeout(850)
  await page.evaluate(()=>{WD.tower(_gameScene)})
  await click('Enter The Tower')
  await click('The Sewers')
  await page.waitForFunction(()=>_gameScene._tower && !_gameScene._menuActive && !_gameScene._slideIn && _gameScene._state.onGround)
  const view=await page.evaluate(()=>{
    const s=_gameScene, c=s.cameras.main, rect=s.game.canvas.getBoundingClientRect()
    return {left:rect.left,top:rect.top,width:rect.width,height:rect.height,
      w:s.scale.gameSize.width,h:s.scale.gameSize.height,zoom:c.zoom,scroll:c.scrollY}
  })
  assert.ok(view.zoom !== 1 && Math.abs(view.scroll)>50)
  const boxes = await page.evaluate(() => {
    const s = _gameScene, p = s._player, g = p._hitboxGraphics
    const sprite = p._playerLayers.find(layer => layer.sprite.visible).sprite
    const rects = [], edges = []
    const rect = g.strokeRect, move = g.moveTo, line = g.lineTo
    let vertex
    // Inspect the vertices Phaser actually receives, including the platform
    // supporting the cube while the Tower camera is clamped to the left wall.
    g.strokeRect = function(x,y,w,h) { rects.push([x+w/2,y+h/2,w]); return rect.apply(this,arguments) }
    g.moveTo = function(x,y) { vertex = [x,y]; return move.apply(this,arguments) }
    g.lineTo = function(x,y) {
      if (vertex && Math.abs(y-vertex[1])<.01) edges.push([Math.min(x,vertex[0]),Math.max(x,vertex[0]),y])
      vertex = [x,y]
      return line.apply(this,arguments)
    }
    try { p.drawHitboxes(g,s._cameraX,s._cameraY) }
    finally { g.strokeRect = rect; g.moveTo = move; g.lineTo = line; g.clear() }
    const [x,y,w] = rects.find(r => r[2]===60)
    return {
      dx: x-sprite.x, dy: y-sprite.y, scroll:[g.scrollFactorX,g.scrollFactorY],
      spriteScroll:[sprite.scrollFactorX,sprite.scrollFactorY],
      support: edges.some(([a,b,h]) => a<=x && x<=b && Math.abs(h-y-w/2) < 1)
    }
  })
  assert.deepEqual(boxes.scroll, boxes.spriteScroll)
  assert.ok(Math.abs(boxes.dx)<.1 && Math.abs(boxes.dy)<.1, JSON.stringify(boxes))
  assert.ok(boxes.support, JSON.stringify(boxes))
  const tap=async(x,y)=>page.touchscreen.tap(view.left+x*view.width/view.w,view.top+y*view.height/view.h)
  const cx=view.w/2
  await tap(view.w-30,30)
  await page.waitForFunction(()=>_gameScene._paused)
  await page.waitForFunction(()=>_gameScene.cameras.main.renderList.includes(_gameScene._pauseContainer))
  await tap(view.w-80,80)
  await page.waitForFunction(()=>!!_gameScene._settingsPopup)
  await page.waitForTimeout(760)
  await tap(cx-135,90) // Visual
  await tap(cx-275,90) // Rebuild Gameplay
  const before=await page.evaluate(()=>window.showPercentage)
  await tap(cx-320,170)
  await page.waitForFunction(old=>window.showPercentage!==old,before)
  await tap(cx+335,90) // Keys
  await page.waitForFunction(()=>!!_gameScene._keybindsPopup)
  await page.waitForTimeout(750)
  await tap(cx-390,50)
  await page.waitForFunction(()=>!_gameScene._keybindsPopup)
  await tap(cx-390,55)
  await page.waitForFunction(()=>!_gameScene._settingsPopup)
  assert.equal(await page.evaluate(()=>_gameScene._paused && !window._kbSuspended),true)
  await tap(cx-80,390)
  await page.waitForFunction(()=>!_gameScene._paused && !document.querySelector('.wd-tower-controls').hidden)
  assert.equal(await page.evaluate(()=>_gameScene.cameras.main.zoom),view.zoom)
})

test('Dash takes the first wall turn, jumps away from the spikes and exits on channel 0', async t => {
  const {page,start}=await open(t)
  await start()
  await page.waitForTimeout(550)
  await page.evaluate(async()=>{
    const scene = _gameScene, key = 'level_22'
    if (!scene.cache.text.exists(key)) {
      const data = await (await fetch('assets/levels/22.txt')).text()
      scene.cache.text.add(key, data.trim())
    }
    window.currentlevel = allLevels.find(row => row[2] === key)
    scene.game.registry.set('autoStartGame',true)
    scene.scene.restart()
  })
  await page.waitForFunction(()=>!_gameScene._menuActive && !_gameScene._wdBuilding &&
    !_gameScene._slideIn && _gameScene._playerWorldX>20 && window.currentlevel[2]==='level_22')
  const count = await page.evaluate(()=>{
    const s = _gameScene, level = s._level
    const dispatch = level.stepArrowChannels
    const test = window.wallTurn = { turns: [], jumped: false }
    window.noClip = false
    // Start just before the wall, under the ceiling. Inject only the jump
    // button at the same physics tick regardless of browser frame pacing.
    s._playerWorldX = 4519
    s._state.y = s._state.lastY = 449.9
    s._state.yVelocity = 0
    level.stepArrowChannels = function(x,y,...args) {
      const before = this._wdEffects?.motion?.channel || 0
      if (!test.jumped && before === 1 && y < 429) {
        s._state.upKeyDown = s._state.upKeyPressed = s._state.queuedHold = true
        test.jumped = true
      }
      const result = dispatch.call(this,x,y,...args)
      const motion = this._wdEffects?.motion
      if ((motion?.channel || 0) !== before) {
        test.turns.push([x,y,motion.channel,!!motion.vertical,!!motion.reversed])
      }
      if (test.turns.length === 2 && x > 4540) {
        test.finished = !s._state.isDead
        this.stepArrowChannels = dispatch
      }
      return result
    }
    return level._timeWarpTriggers.filter(t=>t.effectId===2900).length
  })
  assert.equal(count,20)
  await page.waitForFunction(()=>wallTurn.finished || _gameScene._state.isDead)
  const run = await page.evaluate(()=>wallTurn)
  assert.ok(run.finished && run.jumped, JSON.stringify(run))
  assert.deepEqual(run.turns.map(t=>t.slice(2)),[[1,true,true],[0,false,false]])
  assert.ok(Math.abs(run.turns[0][0]-4530)<4 && Math.abs(run.turns[1][1]-270)<4)
})

test('WebGL colors affect only the selected layers and release on reset', async t => {
  const {page,start} = await open(t, {serviceWorkers:'block'})
  await start()
  const result = await page.evaluate(async () => {
    const scene = _gameScene, renderer = scene.game.renderer
    const probe = x => scene.add.image(x,128,'__WHITE').setTint(0x2060b0).setDisplaySize(64,64).setDepth(5000)
    const back = probe(80), icon = probe(160), front = probe(240), hud = probe(320)
    back._wdZLayer = 3
    front._wdZLayer = 5
    const owner = Object.create(scene)
    owner._player = { _allLayers:[{sprite:icon}] }
    const level = { _scene:owner, _sections:[[back,front]], _visMinSec:0, _visMaxSec:0 }
    const fire = (effectId,raw) => WD.runEffect(level,{effectId,raw})
    async function sample() {
      const image = await new Promise(resolve=>renderer.snapshot(resolve))
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.canvas.width = image.width
      ctx.canvas.height = image.height
      ctx.drawImage(image,0,0)
      return [80,160,240,320].map(x=>Array.from(ctx.getImageData(x,128,1,1).data).slice(0,3))
    }
    const normal = await sample()
    fire(2904,{196:8,197:8})
    fire(2921,{176:1})
    const inverted = await sample()
    fire(2904,{196:7,197:8})
    fire(2919,{176:1})
    const grey = await sample()
    fire(2904,{196:9,197:9})
    fire(2923,{176:0,175:1,191:1})
    const gain = await sample()
    fire(2904,{192:1})
    const reset = await sample()
    return {normal,inverted,grey,gain,reset,style:scene.game.canvas.style.filter,disposed:!level._wdLayerColors}
  })
  const base = [32,96,176], gray = [88,88,88]
  assert.deepEqual(result.normal,[base,base,base,base])
  assert.deepEqual(result.inverted,[base,[223,159,79],base,base])
  assert.deepEqual(result.grey,[gray,gray,base,base])
  assert.deepEqual(result.gain,[base,base,[0,96,176],base])
  assert.deepEqual(result.reset,result.normal)
  assert.equal(result.style,'')
  assert.ok(result.disposed)
})

test('dual Arrow checkpoint restores wall position and music independently of X travel', async t => {
  const {page,start} = await open(t, {serviceWorkers:'block'})
  await start()
  await page.waitForTimeout(550)
  await page.evaluate(async () => {
    const scene = _gameScene, key = 'level_1'
    if (!scene.cache.text.exists(key)) {
      const data = await (await fetch('assets/levels/1.txt')).text()
      scene.cache.text.add(key, data.trim())
    }
    window.currentlevel = allLevels.find(row => row[2] === key)
    scene.game.registry.set('autoStartGame',true)
    scene.scene.restart()
  })
  await page.waitForFunction(()=>!_gameScene._menuActive && !_gameScene._wdBuilding &&
    !_gameScene._slideIn && _gameScene._playerWorldX>20 && window.currentlevel[2]==='level_1')
  const result = await page.evaluate(() => {
    const s = _gameScene, l = s._level
    window.practiceMusicSync = true
    s._practicedMode.practiceMode = true
    s._enableDualMode()
    s._state.isDead = false
    s._state2.isDead = false
    WD.runEffect(l,{effectId:2900,raw:{166:3,167:1}})
    s._arrowDualX = s._playerWorldX + 240
    s._state2.y = s._state.y
    s._state.isBall = s._state2.isBall = true
    const apart = s._areDualBallsOverlapping()
    s._state.isBall = s._state2.isBall = false
    const expected = s._arrowDualX
    window.settingsMap.kA13 = 1.25
    s._audio._songClock = 9.375
    s._practicedMode.saveCheckpoint(s._state, s._playerWorldX, s._cameraX, s)
    s._arrowDualX = 0
    s._audio._songClock = 0
    s._respawnFromCheckpoint()
    const restored = s._arrowDualX
    const position = s._audio._songClock
    const vertical = l._wdEffects.motion.vertical
    s._disableDualMode()
    return { apart, expected, restored, position, vertical, cleared:s._arrowDualX }
  })
  assert.equal(result.apart,false)
  assert.equal(result.restored,result.expected)
  assert.equal(result.position,9.375)
  assert.equal(result.vertical,true)
  assert.equal(result.cleared,null)
})

test('Missing BC3 fire sheet falls back to the original PNG', async t => {
  const {page, start} = await open(t, {serviceWorkers:'block'})
  let aborted = false
  await page.route('**/flames-*.bin', route => { aborted = true; return route.abort() })
  await start()
  const result = await page.evaluate(async () => {
    await WD.prepareLevelSheets(_gameScene, false, 'level_5001')
    const texture = _gameScene.textures.get('FireSheet_01-hd')
    const renderer = _gameScene.game.renderer
    return {
      supported:!!renderer.supportsCompressedTexture?.('S3TC', 33779),
      frames:texture.frameTotal, width:texture.source[0].width,
    }
  })
  if (result.supported) assert.ok(aborted)
  assert.equal(result.frames, 1408)
  assert.equal(result.width, 1674)
})

test('Account UI round trip against an isolated Puter fixture', async t => {
  const {page, start, click, ready} = await open(t, {serviceWorkers:'block'})
  function fixture() {
    window.puter = {
      env:'web', defaultGUIOrigin:'https://puter.com',
      auth:{
        isSignedIn:() => !!localStorage.mockSignIn,
        signIn:async () => { localStorage.mockSignIn = '1' },
        getUser:async () => ({uuid:'fixture',username:'Test'}),
        signOut:async () => localStorage.removeItem('mockSignIn'),
      },
      kv:{
        set:async (k,v) => { localStorage.setItem('testkv'+k,JSON.stringify(v)); return true },
        get:async k => JSON.parse(localStorage.getItem('testkv'+k)),
        del:async k => localStorage.removeItem('testkv'+k),
      },
    }
  }
  await page.route('**/puter-*.js', route => route.fulfill({
    contentType:'text/javascript', body:'(' + fixture.toString() + ')()',
  }))
  await start()
  await page.waitForTimeout(500)
  await page.mouse.click(102,487)
  const name = page.getByLabel('Menu name')
  async function change(label) {
    await Promise.all([page.waitForEvent('domcontentloaded'), click(label)])
    await ready()
    await name.waitFor()
    return name.inputValue()
  }
  await name.fill('Guest')
  await click('Save name')
  assert.notEqual(await change('Sign in with Puter'), 'Guest')
  await click('Copy guest progress')
  assert.equal(await change('Copy to player'), 'Guest')
  await click('Save to cloud')
  await page.getByText('Saved to Puter.').waitFor()
  await name.fill('Other')
  await click('Save name')
  await click('Load cloud save')
  assert.equal(await change('Restore save'), 'Guest')
  await name.fill('PlayerTwo')
  await click('Save name')
  assert.equal(await change('Sign out'), 'Guest')
})
