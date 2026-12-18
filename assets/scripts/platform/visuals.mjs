import { button, el } from './controls.mjs?v=3'

// Keep only trigger values in checkpoints. Phaser nodes belong to the level.
const scroll = { 143: 'X speed', 144: 'Y speed' }
export const visualFields = {
  32: {}, 33: {}, 1818: {}, 1819: {},
  2903: { 21: 'Color 1', 22: 'Color 2', 174: 'Blending', 202: 'Layer', 203: 'Top / vertex BL',
    204: 'Bottom / vertex BR', 205: 'Left / vertex TL', 206: 'Right / vertex TR', 207: 'Vertex mode', 208: 'Disable', 209: 'Gradient ID' },
  2999: { 28: 'X offset', 29: 'Y offset', 10: 'Duration', 30: 'Easing', 85: 'Rate' },
  3031: { 535: 'Middleground ID' },
  3606: scroll, 3612: scroll,
  3613: { 51: 'UI group', 71: 'UI target', 385: 'X reference', 386: 'Y reference' },
  3662: { 51: 'Linked group' },
}
const value = (v, fallback = 0) => Number.isFinite(+v) ? +v : fallback
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const center = (level, id) => id && (level._groupSprites?.[id]?.length || level._wdGuides?.has(id))
  ? level._getGroupCenter(id) : null

const mgURL = id => new URL('./_wd/mg/' + id, location.href).href
async function addLayer(scene, id, file) {
  const img = new Image()
  img.src = URL.createObjectURL(file)
  try {
    await img.decode()
    if (img.naturalWidth > 4096 || img.naturalHeight > 4096) throw Error('Use a texture up to 4096 × 4096.')
    const key = 'wd_mg_' + id
    if (scene.textures.exists(key)) scene.textures.remove(key)
    scene.textures.addImage(key, img)
  } finally { URL.revokeObjectURL(img.src) }
}
export function visualImport(scene, parent, effectId, getID) {
  if (+effectId !== 3031) return
  const status = el(parent, 'small', 'Use a local image for this middleground ID.')
  button(parent, 'Import middleground', () => {
    const id = +getID()
    if (!Number.isInteger(id) || id <= 0) throw Error('Enter a positive middleground ID first.')
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = 'image/png,image/jpeg,image/webp'
    picker.onchange = async () => {
      const file = picker.files[0]
      if (!file) return
      try {
        if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 16*1024*1024)
          throw Error('Use a PNG, JPEG or WebP up to 16 MiB.')
        await addLayer(scene,id,file)
        const cache = await caches.open('wd-middlegrounds')
        await cache.put(mgURL(id),new Response(file))
        status.textContent = 'Saved ' + file.name + ' on this device for ID ' + id
      } catch (err) { status.textContent = err.message }
    }
    picker.click()
  })
}

export function resetVisual(level) {
  const live = level._wdVisual
  if (!live) return
  const scene = level._scene
  scene.events?.off('shutdown', live.dispose)
  scene.events?.off('postupdate', live.draw)
  if (live.scroll) [scene._bgSpeedX, scene._bgSpeedY] = live.scroll
  if (live.glitter !== undefined) scene._glitterEmitter?.setVisible(live.glitter)
  live.mg?.destroy()
  for (const { node } of live.ghosts) node.destroy()
  for (const node of live.gradients.values()) node.destroy()
  for (const [spr, node] of live.ui) {
    if (spr.scene) spr.setVisible(node.original)
    node.destroy()
  }
  for (const spr of live.shown) if (spr.scene) level._placeFlatSprite(spr, level._isFlatSectionShown(spr._eeSectionIndex))
  level._wdVisual = null
}

function runtime(level, state) {
  if (level._wdVisual?.state === state) return level._wdVisual
  resetVisual(level)
  const live = level._wdVisual = { state, ghosts: [], timer: 0, gradients: new Map(), ui: new Map(), shown: new Set() }
  live.dispose = () => resetVisual(level)
  live.draw = () => {
    const v = state.visual
    if (v.ui || v.link) drawGroups(level, live, v)
    if (v.mg) drawMG(level, live, v.mg)
    if (v.gradients) drawGradients(level, live, v.gradients)
  }
  level._scene.events?.once('shutdown', live.dispose)
  level._scene.events?.on('postupdate', live.draw)
  return live
}

function drawGroups(level, live, v) {
  const scene = level._scene
  const width = scene.scale.width, height = scene.scale.height
  for (const [group, raw] of Object.entries(v.ui || {})) {
    const target = center(level, +raw[71])
    if (!target) continue
    const hidden = level.isGroupToggledOff?.(+group)
    for (const spr of level._groupSprites?.[group] || []) {
      if (!spr.scene || !spr.frame) continue
      let node = live.ui.get(spr)
      if (!node) {
        node = scene.add.image(0, 0, spr.texture.key, spr.frame.name).setDepth(16).setScrollFactor(0)
        node.original = spr.visible
        live.ui.set(spr, node)
      }
      const dx = spr.x - target.cx, dy = spr.y - target.cy
      const offset = (d, extra, ref, extent) => {
        if (ref === 1) return 0
        if (ref === 2 || ref === 5) return -extra
        if (ref === 3 || ref === 6) return extra
        if (ref === 4 || ref === 8) return d * extra * 2 / extent
        return Math.sign(d) * extra
      }
      const x = width / 2 + dx + offset(dx, Math.max(0, width - height * 16 / 9) / 2, +raw[385], height * 16 / 9)
      const y = height / 2 + dy + offset(dy, Math.max(0, height - width * 9 / 16) / 2, +raw[386], width * 9 / 16)
      node.setVisible(!hidden && node.original).setPosition(x, y).setRotation(spr.rotation)
        .setScale(spr.scaleX, spr.scaleY).setAlpha(spr.alpha).setTint(spr.tintTopLeft)
        .setFlip(spr.flipX, spr.flipY).setOrigin(spr.originX, spr.originY)
      spr.setVisible(false)
    }
  }
  if (!v.link || !level._flatDepth) return
  const wanted = new Set()
  for (const group of v.link) {
    if (level.isGroupToggledOff?.(group)) continue
    const sprites = level._groupSprites?.[group] || []
    if (!sprites.some(s => {
      const ui = live.ui.get(s)
      const x = ui?.x ?? s.x - scene._cameraX, y = ui?.y ?? s.y + scene._cameraY
      return x >= 0 && x <= width && y >= 0 && y <= height
    })) continue
    for (const s of sprites) {
      if (!s.scene || s._eeSectionIndex === undefined || level._isFlatSectionShown(s._eeSectionIndex)) continue
      level._placeFlatSprite(s, true)
      wanted.add(s)
    }
  }
  for (const s of live.shown) if (!wanted.has(s) && s.scene) level._placeFlatSprite(s, level._isFlatSectionShown(s._eeSectionIndex))
  live.shown = wanted
}

function drawMG(level, live, mg) {
  const scene = level._scene
  if (live.mg && live.mg.id !== mg.id) {
    live.mg.destroy()
    live.mg = null
  }
  if (!live.mg && mg.id) {
    const key = ['wd_mg_' + mg.id, 'game_mg_' + mg.id, 'game_mg_' + String(mg.id).padStart(2,'0') + '_001.png']
      .find(key => scene.textures.exists(key))
    if (!key && live.requested !== mg.id && globalThis.caches) {
      const id = live.requested = mg.id
      caches.open('wd-middlegrounds').then(cache => cache.match(mgURL(id))).then(async response => {
        if (response && level._wdVisual === live && mg.id === id) await addLayer(scene,id,await response.blob())
      }).catch(() => {})
    }
    if (!key) return
    const layer = live.mg = scene.add.tileSprite(0, 0, scene.scale.width, scene.scale.height, key)
      .setOrigin(0).setScrollFactor(0).setDepth(-8)
    layer.id = mg.id
  }
  if (!live.mg) return
  live.mg.tilePositionX = scene._cameraX * mg.speedX - mg.x
  live.mg.tilePositionY = -scene._cameraY * mg.speedY + mg.y
}

function mixColor(a, b, t) {
  if (t <= 0) return a
  if (t >= 1) return b
  const red = Math.round((a >> 16 & 255) * (1-t) + (b >> 16 & 255) * t)
  const green = Math.round((a >> 8 & 255) * (1-t) + (b >> 8 & 255) * t)
  const blue = Math.round((a & 255) * (1-t) + (b & 255) * t)
  return (red << 16) | (green << 8) | blue
}

function drawGradients(level, live, gradients) {
  const scene = level._scene, colors = scene._colorManager
  if (!colors) return
  const camera = scene.cameras?.main
  const {width, height} = scene.scale
  const dx = (level.container?.x ?? -scene._cameraX) - (camera?.scrollX || 0)
  const dy = (level.container?.y ?? scene._cameraY) - (camera?.scrollY || 0)
  // Unassigned boundaries extend to the viewport, including the margins
  // revealed by zooming out and rotating the camera.
  const zoom = camera?.zoom || 1, angle = camera?.rotation || 0
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle))
  const hw = (width * cos + height * sin) / (2 * zoom)
  const hh = (height * cos + width * sin) / (2 * zoom)
  for (const [id, raw] of Object.entries(gradients)) {
    let node = live.gradients.get(id)
    if (!node) {
      node = scene.add.image(0, 0, '__WHITE').setScrollFactor(0)
      live.gradients.set(id, node)
    }
    let left = width/2 - hw, right = width/2 + hw, top = height/2 - hh, bottom = height/2 + hh
    if (+raw[207]) {
      const corners = [203,204,205,206].map(key => center(level, +raw[key]))
      const x = corners.map((c,i) => c ? c.cx + dx : i % 2 ? right : left)
      const y = corners.map((c,i) => c ? c.cy + dy : i < 2 ? bottom : top)
      left = Math.min(...x)
      right = Math.max(...x)
      top = Math.min(...y)
      bottom = Math.max(...y)
    } else {
      const up = center(level, +raw[203]), down = center(level, +raw[204])
      const l = center(level, +raw[205]), r = center(level, +raw[206])
      if (up) top = up.cy + dy
      if (down) bottom = down.cy + dy
      if (l) left = l.cx + dx
      if (r) right = r.cx + dx
    }
    node.setVisible(right > left && bottom > top)
    if (!node.visible) continue
    node.setPosition((left+right)/2, (top+bottom)/2).setDisplaySize(right-left, bottom-top)
    // Rotation changes the color direction inside the boundaries. Rotating
    // the whole quad instead turns the horizontal sewer glow into a column.
    const rotation = value(raw[6]) * Math.PI / 180
    const u = Math.cos(rotation), v = Math.sin(rotation)
    const sum = Math.abs(u) + Math.abs(v)
    const tl = .5 - (u+v)/(2*sum), tr = .5 + (u-v)/(2*sum)
    const c1 = +raw[21] || 1, c2 = +raw[22] || 2
    const a = colors.getHex(c1), b = colors.getHex(c2)
    const alpha = colors.getOpacity(c1), diff = colors.getOpacity(c2) - alpha
    const layer = +raw[202] || 0
    node.setDepth(layer < 8 ? -7 + layer * .8 : 1 + (layer-8)*1.8)
      .setBlendMode(+raw[174] ? 'ADD' : 'NORMAL')
      .setTint(mixColor(a,b,tl), mixColor(a,b,tr), mixColor(a,b,1-tr), mixColor(a,b,1-tl))
      .setAlpha(alpha+diff*tl, alpha+diff*tr, alpha+diff*(1-tr), alpha+diff*(1-tl))
  }
}

function trail(level, live, enabled, dt) {
  for (let i = live.ghosts.length - 1; i >= 0; i--) {
    const ghost = live.ghosts[i]
    ghost.life -= dt
    if (ghost.life <= 0) {
      ghost.node.destroy()
      live.ghosts.splice(i, 1)
    } else ghost.node.setAlpha(ghost.life * 1.5)
  }
  live.timer -= dt
  if (!enabled || live.timer > 0 || live.ghosts.length >= 48 || globalThis.enableLDM) return
  live.timer = .055
  const scene = level._scene
  for (const player of scene._isDual ? [scene._player, scene._player2] : [scene._player]) {
    if (!player) continue
    for (const name of Object.keys(player)) {
      if (!name.endsWith('Layer')) continue
      const spr = player[name]?.sprite
      if (!spr?.visible || !spr.frame || !spr.alpha) continue
      const node = scene.add.image(spr.x, spr.y, spr.texture.key, spr.frame.name)
        .setScale(spr.scaleX, spr.scaleY).setRotation(spr.rotation).setFlip(spr.flipX, spr.flipY)
        .setTint(spr.tintTopLeft).setDepth(spr.depth - .3).setAlpha(.36)
      spr.parentContainer?.add(node)
      live.ghosts.push({ node, life: .24 })
    }
  }
}

export function runVisual(level, trigger, state) {
  const id = +trigger.effectId
  if (!visualFields[id]) return false
  const v = state.visual ??= {}
  const live = runtime(level, state)
  const r = trigger.raw || {}
  if (id === 32 || id === 33) v.ghost = id === 32
  else if (id === 1818 || id === 1819) v.glitter = id === 1818
  else if (id === 3606) v.bg = [value(r[143]), value(r[144])]
  else if (id === 2903) {
    const key = value(r[209])
    v.gradients ??= {}
    if (+r[208]) {
      delete v.gradients[key]
      live.gradients.get(String(key))?.destroy()
      live.gradients.delete(String(key))
    } else if (v.gradients[key] || Object.keys(v.gradients).length < 32) v.gradients[key] = r
  } else if (id === 3613) {
    if (+r[51] && +r[71]) (v.ui ??= {})[+r[51]] = r
  } else if (id === 3662) {
    v.link ??= []
    if (+r[51] && !v.link.includes(+r[51])) v.link.push(+r[51])
  } else {
    const mg = v.mg ??= { id: 0, x: 0, y: 0, speedX: .5, speedY: .5 }
    if (id === 3031) mg.id = value(r[535] ?? r[533])
    if (id === 3612) { mg.speedX = value(r[143]); mg.speedY = value(r[144]) }
    if (id === 2999) mg.move = { x: mg.x, y: mg.y, tx: value(r[28])*2, ty: value(r[29])*2,
      duration: clamp(value(r[10]),0,120), elapsed: 0, easing: value(r[30]), rate: value(r[85],2) }
  }
  return true
}

export function stepVisual(level, state, dt) {
  const v = state?.visual
  if (!v) return
  const live = runtime(level,state), scene = level._scene
  if (v.bg) {
    live.scroll ??= [scene._bgSpeedX, scene._bgSpeedY]
    ;[scene._bgSpeedX, scene._bgSpeedY] = v.bg
  }
  if (v.glitter !== undefined && scene._glitterEmitter) {
    live.glitter ??= scene._glitterEmitter.visible
    scene._glitterEmitter.setVisible(v.glitter)
  }
  if (v.ghost || live.ghosts.length) trail(level,live,v.ghost,dt)
  const m = v.mg?.move
  if (m) {
    m.elapsed += dt
    const amount = m.duration ? Math.min(1,m.elapsed/m.duration) : 1
    const t = m.easing ? Easing.sample(m.easing, m.rate, amount) : amount
    v.mg.x = m.x + (m.tx-m.x)*t
    v.mg.y = m.y + (m.ty-m.y)*t
    if (amount === 1) delete v.mg.move
  }
}
