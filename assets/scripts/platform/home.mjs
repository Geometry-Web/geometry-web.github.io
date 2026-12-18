import { reopenAccount } from './account.mjs'
import { button, el, isOpen, readLocal, row, sheet } from './controls.mjs?v=3'
import { account, displayName } from './runtime.mjs?v=6'
import { geode } from './geode.mjs?v=6'
import { enabled } from './items.mjs?v=6'

function exitMenu(scene, repo) {
  const panel = sheet(scene, 'Exit game?')
  const actions = row(panel.inner)
  button(actions, 'Resume', panel.close)
  button(actions, 'Exit to GitHub', () => window.location.assign(repo))
  const extras = row(panel.inner)
  button(extras, scene.scale.isFullscreen ? 'Leave fullscreen' : 'Fullscreen', () => {
    panel.close()
    scene._toggleFullscreen()
  })
  button(extras, 'Credits', () => {
    panel.close()
    scene._buildInfoPopup()
  })
  button(extras, 'TikTok', () => window.open('https://www.tiktok.com/@rohanis00000', '_blank', 'noopener'))
}

function achievements(scene) {
  const panel = sheet(scene, 'Achievements')
  const goals = [
    ['First steps', 'jump 10 times', scene._totalJumps, 10],
    ['Air time', 'jump 1,000 times', scene._totalJumps, 1000],
    ['Finish line', 'complete a level', window._completedLevels, 1],
    ['On a roll', 'complete 5 levels', window._completedLevels, 5],
    ['Treasure hunter', 'collect 3 secret coins', window._totalsecretcoins, 3],
    ['Collector', 'collect a user coin', window._totalusercoins, 1],
  ]
  const count = goals.filter(([, , value, goal]) => value >= goal).length
  el(panel.inner, 'h3', count + ' of ' + goals.length + ' unlocked on this device')
  for (const [title, objective, value, goal] of goals) {
    const line = el(panel.inner, 'div', null, 'milestone')
    el(line, 'b', title)
    el(line, 'span', objective)
    const bar = el(line, 'progress')
    bar.setAttribute('aria-label', title)
    bar.max = goal
    bar.value = value
    el(line, 'strong', value >= goal ? 'Unlocked' : value + ' / ' + goal)
  }
}

// Rasterize the small menu glyphs once. The game reuses them across scene restarts.
function menuTextures(scene) {
  const draw = (key, size, paint) => {
    if (scene.textures.exists(key)) return
    const texture = scene.textures.createCanvas(key, size, size)
    const ctx = texture.context
    ctx.translate(size / 2, size / 2)
    ctx.scale(2, 2)
    paint(ctx)
    texture.refresh()
  }
  draw('wd-menu-glow', 48, (ctx) => {
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 12)
    glow.addColorStop(0, '#fff')
    glow.addColorStop(0.26, '#ffffffbf')
    glow.addColorStop(0.64, '#ffffff55')
    glow.addColorStop(1, '#ffffff00')
    ctx.fillStyle = glow
    ctx.fillRect(-12, -12, 24, 24)
  })
  draw('wd-mod-glyph', 160, (ctx) => {
    const line = new Path2D('M 27 -9 L 16 24 L -15 24 L -26 -7 L 1 -27 M -11 -2 L 1 -11 L 14 -2 L 8 12 L -11 12')
    ctx.lineJoin = ctx.lineCap = 'round'
    const gold = ctx.createLinearGradient(-5, -30, 7, 28)
    gold.addColorStop(0, '#ffff38')
    gold.addColorStop(0.57, '#ffda00')
    gold.addColorStop(1, '#bb7e00')
    ctx.shadowOffsetX = ctx.shadowOffsetY = 5
    ctx.shadowColor = 'rgba(0,0,0,.45)'
    ctx.strokeStyle = '#070700'
    ctx.lineWidth = 10
    ctx.stroke(line)
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = gold
    ctx.lineWidth = 6.5
    ctx.stroke(line)
    ctx.strokeStyle = '#fff96b'
    ctx.lineWidth = 1
    ctx.translate(-1, -2)
    ctx.stroke(line)
  })
  draw('wd-mod-notice', 76, (ctx) => {
    const blue = ctx.createLinearGradient(-16, -8, 16, 10)
    blue.addColorStop(0, '#83ffff')
    blue.addColorStop(0.5, '#39defb')
    blue.addColorStop(1, '#109bcd')
    ctx.beginPath()
    ctx.arc(0, 0, 16.5, 0, Math.PI * 2)
    ctx.fillStyle = blue
    ctx.fill()
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.stroke()
  })
}

// Keep this in the page module so Phaser scene restarts don't reopen News.
let showedStartupNews = false
export function createHome(scene, repo) {
  menuTextures(scene)
  const { width, height } = scene.scale.gameSize
  const cx = width / 2
  const ui = scene.add.container(0, 0).setDepth(30).setScrollFactor(0)
  scene._homeUI = ui
  function add(node) {
    ui.add(node)
    return node
  }
  function image(x, y, texture, frame) {
    return add(scene.add.image(x, y, texture, frame))
  }
  function action(node, name, scale, callback) {
    node.setScale(scale).setName('wd-' + name).setInteractive({ useHandCursor: true })
    scene._makeBouncyButton(node, scale, callback, () =>
      scene._menuActive && !isOpen() && !scene._iconOverlay && !scene._hasBlockingOverlay())
    return node
  }
  const small = 'GJ_GameSheet03'
  const large = 'GJ_GameSheet04'
  function icon(name, x, y, frame, callback, scale = 1, atlas = small) {
    return action(image(x, y, atlas, frame + '_001.png'), name, scale, callback)
  }
  // The existing Phaser game uses a 640-unit high stage, fitted to the viewport.
  const logo = image(cx + 7, 99, 'geometryDashLogo')
  logo.setScale(Math.min(889, width * 0.78) / logo.width)
  scene._logo = logo
  icon('Exit', 36, 36, 'GJ_closeBtn', () => exitMenu(scene, repo), 0.69)
  icon('Play', cx + 2, 300, 'GJ_playBtn', () => scene._openLevelSelect(), 1, large)
  icon('Garage', cx - 219, 301, 'GJ_garageBtn', () => scene._openIconSelector())
  icon('Creator', cx + 223, 301, 'GJ_creatorBtn', () => scene._openCreatorMenu(), 1, large)
  icon('Daily', width - 76, 282, 'GJ_dailyRewardBtn', () => scene._buildDailyLevelPopup())
  icon('Profile', 90, 432, 'GJ_profileButton', () => account(scene))
  scene._homeName = add(scene.add.bitmapText(93, 361, 'goldFont', displayName(), 19).setOrigin(0.5))
  scene._fitBitmapText(scene._homeName, 155)

  const y = height - 88
  icon('Achievements', cx - 224, y, 'GJ_achBtn', () => achievements(scene))
  icon('Settings', cx - 112, y, 'GJ_optionsBtn', () => scene._showSettingsScreen())
  icon('Stats', cx, y, 'GJ_statsBtn', () => scene._showStatsScreen())
  icon('Music', cx + 112, y, 'GJ_ngBtn', () => scene._buildNewgroundsPopup())
  const mods = add(scene.add.container(cx + 224, y).setSize(96, 96))
  mods.add(scene.add.image(0, -1, small, 'GJ_plainBtn_001.png').setScale(1.07))
  mods.add(scene.add.image(0, 0, 'wd-mod-glyph').setScale(0.5))
  const badge = scene.add.container(34, -37)
  badge.add(scene.add.image(0, 0, 'wd-mod-notice').setScale(0.5))
  badge.add(scene.add.bitmapText(0, 1, 'bigFont', '1', 24).setOrigin(0.5))
  mods.add(badge)
  scene._geodeBadge = badge.setVisible(!readLocal('wd.geodeIntroSeen', false))
  action(mods, 'Mods', 1, () => geode(scene))
  icon('News', width - 83, y + 1, 'GJ_newsBtn', () => scene._buildNewsPopup(), 0.85, large)

  const link = (url) => () => window.open(url, '_blank', 'noopener')
  scene._socialIcons = [
    icon('Facebook', 44, height - 108, 'gj_fbIcon', link('https://www.facebook.com/geometrydash/'), 0.78),
    icon('Twitter', 102, height - 108, 'gj_twIcon', link('https://x.com/rohanis0000gd'), 0.78),
    icon('YouTube', 160, height - 108, 'gj_ytIcon', link('https://www.youtube.com/@rohanis0000gd'), 0.78),
    icon('Twitch', 218, height - 108, 'gj_twitchIcon', link('https://www.twitch.tv/directory/category/geometry-dash'), 0.78),
    icon('GitHub', 218, height - 50, 'gj_githubIcon', link(repo), 0.78),
  ]
  const rob = image(102, height - 51, 'robTopLogo')
  scene._robLogo = action(rob, 'RobTop', 178 / rob.width, link('https://geometrydash.com'))

  // A direct level launch still initializes the scene's menu navigation.
  if (scene.game.registry.get('autoStartGame')) return
  if (!showedStartupNews) {
    showedStartupNews = true
    scene._buildNewsPopup()
    // Account switches reload the page. Resume that flow after News closes.
    scene._newsPopup.once('destroy', () => reopenAccount(scene, () => account(scene)))
  }
  scene._bg.setTileScale(1.19)
  scene._bg.tilePositionX = 186
  let dust
  if (!scene._reduceMenuMotion) {
    dust = add(scene.add.particles(0, 0, 'wd-menu-glow', {
      x: { min: 0, max: width },
      y: { min: 0, max: height + 12 },
      speedX: { min: -9, max: 9 },
      speedY: { min: -19, max: -6 },
      scale: { min: 0.08, max: 0.48 },
      alpha: { start: 0.95, end: 0 },
      lifespan: { min: 3200, max: 6000 },
      frequency: 23,
      maxParticles: 225,
    }))
    dust.emitParticle(140)
  }
  scene._applyMenuPacks = (packs) => {
    if (!scene._menuActive || !ui.scene) return
    const menu = Object.assign({ background: '#ffee00', ground: '#cdbc00' }, ...packs.map((p) => p.menu))
    scene._bg.setTint(parseInt(menu.background.slice(1), 16))
    scene._level.setGroundColor(parseInt(menu.ground.slice(1), 16))
    scene._level.setGround2Color(parseInt(menu.ground.slice(1), 16))
    dust?.setActive(menu.particles !== false).setVisible(menu.particles !== false)
  }
  scene._applyMenuPacks(enabled())
  ui.once('destroy', () => { scene._applyMenuPacks = null })
}
