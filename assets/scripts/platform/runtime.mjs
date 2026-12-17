import { cloudControls } from './account.mjs'
import { codec } from './format.mjs?v=5'
import { sheet, el, input, button, readLocal, storeLocal, row } from './controls.mjs?v=3'
import { status, profile, publicData } from './levels.mjs?v=4'

const derived = {
  1: 'id',
  2: 'x',
  3: 'y',
  4: 'flipX',
  5: 'flipY',
  6: 'rot',
  20: 'editorLayer',
  21: 'color1',
  22: 'color2',
  24: 'zLayer',
  25: 'zOrder',
  31: 'text',
  32: 'scale',
  57: 'groups',
  61: 'editorLayer2',
  128: 'scaleX',
  129: 'scaleY',
  131: 'warp',
  132: 'warp',
  kA2: 'gameMode',
  kA3: 'miniMode',
  kA4: 'speed',
  kA8: 'dualMode',
  kA11: 'flipGravity',
  kA28: 'mirrored',
}
// Native saves only replace edited fields. Retain duplicate keys, exact number
// spelling and opaque values in the original order.
export function serializeFields(object, encoded) {
  const original = object._wdRow
  if (!original)
    return Object.entries(encoded)
      .filter(([, v]) => v !== undefined)
      .flat()
      .join(',')
  const was = parseObject(original)
  const changes = new Map()
  const current = object._raw || {}
  for (const [key, v] of Object.entries(current))
    if (String(v) !== was._raw[key] && key !== '_eeObjectId') changes.set(key, String(v))
  if (object._wdExitOffset === current[54]) changes.delete('54')
  const turned = was.rot !== object.rot || was.warp !== object.warp
  const scaled = was.scaleX !== object.scaleX || was.scaleY !== object.scaleY || was.scale !== object.scale
  for (const [key, prop] of Object.entries(derived)) {
    if (
      object[prop] !== was[prop] ||
      (turned && ['6', '131', '132'].includes(key)) ||
      (scaled && ['32', '128', '129'].includes(key))
    ) {
      changes.set(key, encoded[key])
      if (key === '57') changes.set('33', undefined)
    }
  }
  for (const key of Object.keys(was._raw))
    if (!Object.hasOwn(current, key) && !Object.hasOwn(derived, key)) changes.set(key, undefined)
  if (!changes.size) return original
  const fields = original.split(',')
  const out = []
  const last = new Map()
  for (let j = 0; j + 1 < fields.length; j += 2) last.set(fields[j], j)
  for (let j = 0; j + 1 < fields.length; j += 2) {
    const key = fields[j]
    if (!changes.has(key)) {
      out.push(key, fields[j + 1])
      continue
    }
    const next = changes.get(key)
    if (next !== undefined) out.push(key, last.get(key) === j ? next : fields[j + 1])
  }
  for (const [key, v] of changes) if (v !== undefined && !last.has(key)) out.push(key, v)
  if (fields.length % 2) out.push('')
  return out.join(',')
}

// Keep work bounded while letting the browser dispatch input between chunks.
function frameBudget() {
  let frame = performance.now()
  return async () => {
    // Repeated scheduler continuations can starve normal timers. Allow a
    // paint after two slices, even on a browser that prioritizes this task.
    if (globalThis.scheduler?.yield && performance.now() - frame < 16)
      return scheduler.yield()
    await new Promise(requestAnimationFrame)
    frame = performance.now()
  }
}
let selection
export function prefetchLevel(scene, key) {
  clearTimeout(selection?.timer)
  selection?.request.abort()
  selection = null
  const network = navigator.connection
  if (!/^level_\d+$/.test(key) || network?.saveData || /2g/.test(network?.effectiveType)) return
  const request = new AbortController()
  const job = selection = { request }
  // Skip cards being scrolled past. Only keep one decoded selection.
  job.timer = setTimeout(async () => {
    if (!scene._levelSelectOverlay || document.hidden) return
    window.WD.prepareLevelSheets(scene, false, key).catch(() => {})
    try {
      let packed = scene.cache.text.get(key)
      if (!packed) {
        const response = await fetch('assets/levels/' + key.slice(6) + '.txt', {
          signal: request.signal, priority: 'low',
        })
        if (!response.ok) return
        packed = (await response.text()).trim()
      }
      if (request.signal.aborted || !packed.startsWith('H4sI')) return
      job.packed = packed
      job.decoded = codec('play', packed)
        .then(({header, rows}) => ({header, rows, packed})).catch(() => null)
    } catch { /* Normal play retries failed or aborted speculation. */ }
  }, 250)
}

export async function buildLevel(scene, packed, finish) {
  scene._wdBuilding = true
  scene.input.enabled = false
  const level = scene._level
  const tick = frameBudget()
  const label = scene.add
    .bitmapText(screenWidth / 2, screenHeight / 2, 'bigFont', 'Reading level', 40)
    .setOrigin(0.5)
    .setDepth(20000)
  const parts = [level.container, level.additiveContainer, level.topContainer].filter(Boolean)
  const shown = parts.map((c) => c.visible)
  for (const c of parts) c.visible = false
  try {
    // For direct launches, overlap atlas I/O with worker decode and parsing.
    window.WD.prepareLevelSheets(scene, window.isEditor, window.currentlevel?.[2]).catch(() => {})
    let data = window._wdPrepared
    window._wdPrepared = null
    const selected = selection
    prefetchLevel(scene, null)
    if (data?.packed !== packed && selected?.packed === packed) data = await selected.decoded
    if (data?.packed !== packed) data = await codec('play', packed)
    if (!data.rows) throw Error('Invalid level format')
    if (scene._level !== level || !label.scene) return
    const objects = []
    let last = performance.now()
    for (let i = 0; i < data.rows.length; i++) {
      if (!data.rows[i]) continue
      const o = parseObject(data.rows[i])
      if (o) {
        if (window.isEditor) o._wdPosition = i
        objects.push(o)
      }
      if (i % 256 === 0 && performance.now() - last > 9) {
        await tick()
        if (scene._level !== level || !label.scene) return
        last = performance.now()
      }
    }
    await window.WD.levelArt(scene, data.header, objects)
    if (scene._level !== level || !label.scene) return
    for (const n of level._loadSteps(null, { settings: data.header, objects })) {
      if (performance.now() - last > 9) {
        label.setText('Building ' + Math.floor((n * 100) / objects.length) + '%')
        await tick()
        if (scene._level !== level || !label.scene) return
        last = performance.now()
      }
    }
    parts.forEach((c, i) => (c.visible = shown[i]))
    label.destroy()
    scene._wdBuilding = false
    scene.input.enabled = true
    finish()
  } catch (error) {
    console.error(error)
    if (scene._level !== level) return
    const p = sheet(scene, 'Level load failed')
    el(p.inner, 'p', error.message)
    p.dispose = () => {
      scene.game.registry.remove('autoStartGame')
      window.isEditor = false
      window._onlineLevelString = null
      window.currentlevel = [...window.allLevels[0]]
      scene.input.enabled = true
      scene.scene.restart()
    }
  }
}

function metrics(scene) {
  const loop = scene.game.loop
  const nav = performance.getEntriesByType('navigation')[0]
  const heap = performance.memory?.usedJSHeapSize
  return [
    Math.round(loop.actualFps) + ' FPS • ' + loop.delta.toFixed(1) + ' ms/frame',
    'JS heap ' + (heap ? Math.round(heap / 1048576) + ' MiB' : 'unavailable'),
    'Page ' + (nav?.loadEventEnd ? Math.round(nav.loadEventEnd) + ' ms' : 'loading'),
    'GD requests ' +
      status.requests +
      ' • ' +
      status.active +
      ' pending • ' +
      Math.round(status.bytes / 1024) +
      ' KiB',
    'Last GD request ' + (status.ms == null ? 'none' : status.ms + ' ms'),
    'Textures ' + scene.textures.getTextureKeys().length,
  ]
}
let timer
export function monitor(scene) {
  clearInterval(timer)
  document.getElementById('wd-performance')?.remove()
  if (!readLocal('wd.monitor', false)) return
  const out = el(document.body, 'output')
  out.id = 'wd-performance'
  const update = () => {
    if (!document.hidden) out.textContent = metrics(scene).join(' • ')
  }
  timer = setInterval(update, 1000)
  update()
}
export const readUnload = () => readLocal('wd.unload', true)
export function graphics(scene) {
  const p = sheet(scene, 'Graphics')
  const stats = el(p.inner, 'p')
  const update = () => (stats.textContent = metrics(scene).join('\n') + '\nLevel service • ' + status.message)
  update()
  const id = setInterval(update, 1000)
  p.dispose = () => clearInterval(id)
  const toggle = button(p.inner, readLocal('wd.monitor', false) ? 'Hide monitor' : 'Show monitor', () => {
    const show = !readLocal('wd.monitor', false)
    storeLocal('wd.monitor', show)
    monitor(scene)
    toggle.textContent = show ? 'Hide monitor' : 'Show monitor'
  })
  const automatic = button(p.inner, readUnload() ? 'Super Unload on' : 'Super Unload off', () => {
    storeLocal('wd.unload', !readUnload())
    automatic.textContent = readUnload() ? 'Super Unload on' : 'Super Unload off'
  })
  if (scene._menuActive && !window.isEditor) button(p.inner, 'Free memory', () => {
    p.status.textContent = 'Released ' + window.WD.unload(scene, true) + ' cached assets.'
  })
  el(p.inner, 'small', 'Super Unload releases unused backgrounds, ground textures and tracks when you leave a level. Saved projects and songs stay on this device.')
  const fx = button(p.inner, window.enableParticles ? 'Particles on' : 'Particles off', () => {
    window.enableParticles = !window.enableParticles
    scene._saveSettings()
    fx.textContent = window.enableParticles ? 'Particles on' : 'Particles off'
  })
}
export const displayName = () => readLocal('wd.displayName', (globalThis.WDStore || localStorage).getItem('playerName') || 'Player')
export function saveName(scene, name) {
  storeLocal('wd.displayName', name)
  ;(globalThis.WDStore || localStorage).setItem('playerName', name)
  if (scene._homeName?.active) {
    scene._homeName.setText(name)
    scene._fitBitmapText(scene._homeName, 155)
  }
}

export function account(scene, value = '', lookupNow = false) {
  const p = sheet(scene, 'Account')
  p.root.classList.add('wd-account')
  el(p.inner, 'h3', window.WDStore?.id ? 'Player on this device' : 'Guest on this device')
  const identity = row(p.inner)
  const nickname = input(identity, 'Menu name', displayName())
  nickname.maxLength = 20
  button(identity, 'Save name', () => {
    const name = nickname.value.trim()
    const glyphs = scene.cache.bitmapFont.get('goldFont').data.chars
    if (!name || [...name].some((c) => !glyphs[c.codePointAt(0)]))
      throw Error('Enter a name using letters or numbers supported by the menu font.')
    saveName(scene, name)
    p.status.textContent = 'Menu name saved on this device.'
  })
  el(
    p.inner,
    'p',
    'Icon ' +
      window.currentPlayer +
      '   •   My Levels ' +
      readLocal('created_levels').length +
      '   •   Saved online ' +
      readLocal('gd_saved_online_levels').length,
  )
  cloudControls(p)
  el(p.inner, 'h3', 'Geometry Dash • Disconnected')
  const followed = readLocal('wd.publicProfile', null)
  if (!value && followed) {
    value = followed
    lookupNow = true
  }
  const lookup = input(p.inner, 'Public GD account ID', /^\d+$/.test(value) ? value : '')
  const result = el(p.inner, 'p')
  const actions = el(p.inner, 'div', null, 'row')
  const search = button(actions, 'Look up public profile', async () => {
    const id = lookup.value.trim()
    if (!/^[1-9]\d{0,11}$/.test(id)) throw Error('Enter a numeric account ID.')
    actions.querySelector('.pin')?.remove()
    result.textContent = 'Looking up public stats…'
    p.status.textContent = ''
    let user
    try {
      user = profile(await publicData('/getGJUserInfo20.php', { targetAccountID: id }, true), id)
    } finally {
      result.textContent = ''
    }
    if (!p.root.open) return
    result.textContent =
      'Public profile • ' +
      user.name +
      '\nAccount ' +
      user.account +
      ' • Player ' +
      user.player +
      '\nStars ' +
      (user.stars ?? '—') +
      ' • Demons ' +
      (user.demons ?? '—') +
      ' • Moons ' +
      (user.moons ?? '—') +
      ' • Creator points ' +
      (user.creator ?? '—')
    const pin = button(
      actions,
      readLocal('wd.publicProfile', null) === id ? 'Unpin profile' : 'Pin public profile',
      () => {
        const stored = readLocal('wd.publicProfile', null) === id
        storeLocal('wd.publicProfile', stored ? null : id)
        pin.textContent = stored ? 'Pin public profile' : 'Unpin profile'
        p.status.textContent = stored ? 'Unpinned' : 'Public stats will refresh when you open Account.'
      },
      'pin',
    )
  })
  if (followed) {
    button(
      actions,
      'Clear saved ID',
      () => {
        storeLocal('wd.publicProfile', null)
        account(scene)
      },
      'cancel',
    )
  }
  if (lookupNow) search.click()
  el(
    p.inner,
    'p',
    'Look up public stats by ID. Pinning a profile does not sign you in to Geometry Dash or verify ownership.',
  )
  return p
}
