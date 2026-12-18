import { button, el } from './controls.mjs?v=3'

const source = { 404: 'Speed', 405: 'Pitch', 406: 'Volume', 408: 'Start (ms)', 409: 'Fade in (ms)',
  410: 'End (ms)', 411: 'Fade out (ms)', 413: 'Loop' }
const edit = { 10: 'Duration', 404: 'Speed', 406: 'Volume', 414: 'Stop loop', 417: 'Stop',
  418: 'Change volume', 419: 'Change speed' }
const distance = { 51: 'Source group', 71: 'Listener group', 421: 'Near volume', 422: 'Middle volume',
  423: 'Far volume', 424: 'Near distance', 425: 'Middle distance', 426: 'Far distance', 428: 'Camera' }
export const audioFields = {
  1934: { ...source, 392: 'Song ID', 399: 'Prepare', 400: 'Load prepared', 432: 'Song channel' },
  3602: { ...source, ...distance, 392: 'SFX ID', 415: 'Unique', 416: 'Unique ID', 420: 'Override',
    433: 'Preload', 434: 'Minimum interval', 455: 'SFX group' },
  3603: { ...edit, ...distance, 416: 'Unique ID', 455: 'SFX group' },
  3605: { ...edit, ...distance, 432: 'Song channel' },
  2065: { 145: 'Particle data', 146: 'Spawn only' },
  3608: { 51: 'Particle group', 71: 'Position group', 547: 'X offset', 548: 'Y offset',
    549: 'X variation', 550: 'Y variation', 551: 'Match rotation', 552: 'Rotation', 553: 'Rotation variation',
    554: 'Scale', 555: 'Scale variation' },
}
const num = (v, fallback = 0) => Number.isFinite(+v) ? +v : fallback
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const gain = v => clamp(num(v, 1), 0, 2)
const speed = raw => 2 ** (clamp(num(raw[404]) + num(raw[405]), -36, 36) / 12)
const keyFor = (sfx, id) => 'wd-trigger:' + (sfx ? 'sfx:' : 'song:') + id

// A local audio override is scoped to its type and ID. It never replaces a
// downloaded Newgrounds track or becomes part of the exported level.
export function audioImport(scene, parent, effectId, getID) {
  if (![1934, 3602].includes(+effectId)) return
  const sfx = +effectId === 3602
  const status = el(parent, 'small', 'Audio files stay on this device.')
  const lookup = () => {
    const id = String(getID()).trim()
    if (!/^[1-9]\d{0,8}$/.test(id)) throw Error('Enter an audio ID first.')
    return keyFor(sfx, id)
  }
  button(parent, 'Import ' + (sfx ? 'SFX' : 'song'), () => {
    const key = lookup()
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'audio/*'
    input.onchange = async () => {
      const file = input.files[0]
      if (!file) return
      try {
        if (file.size > 32 * 1024 * 1024) throw Error('Choose a file under 32 MiB.')
        const bytes = await file.arrayBuffer()
        await scene.sound.context.decodeAudioData(bytes.slice(0))
        await window.SongDB.save(key, bytes)
        status.textContent = 'Saved ' + file.name + ' for ID ' + key.split(':').at(-1)
      } catch (err) { status.textContent = err.message }
    }
    input.click()
  })
  button(parent, 'Remove local audio', async () => {
    await window.SongDB.delete(lookup())
    status.textContent = 'Local override removed.'
  })
}

function release(node) {
  node.source.stop()
  node.source.disconnect()
  node.volume.disconnect()
}

// Phaser nulls currentConfig and the gain node on destroy. A level without
// music can still hold the previous scene's sound while the next track loads.
function activeMusic(scene) {
  const track = scene._audio?._music
  return track && !track.pendingRemove && track.currentConfig !== null &&
    track.manager !== null && track.volumeNode !== null ? track : null
}

export function resetAudio(level) {
  const live = level._wdAudio
  if (!live) return
  const scene = level._scene
  scene.events?.off('shutdown', live.dispose)
  scene.events?.off('postupdate', live.checkPause)
  for (const node of live.nodes.values()) release(node)
  for (const emitter of [...live.emitters]) emitter.destroy()
  if (live.main && activeMusic(scene) === live.main) {
    live.main.volume = scene._audio.getMusicVolume()
    if (live.changedSpeed) live.main.setRate?.(live.initialSpeed)
    if (live.changedLoop) live.main.setLoop?.(live.initialLoop)
  }
  level._wdAudio = null
}

function runtime(level, state) {
  if (level._wdAudio?.state === state) return level._wdAudio
  resetAudio(level)
  const scene = level._scene
  const live = level._wdAudio = { state, nodes: new Map(), clips: new Map(), emitters: new Set(),
    loops: new Map(), looping: new Map() }
  live.dispose = () => resetAudio(level)
  live.checkPause = () => {
    const pause = scene._paused || scene._editorPlaytestPaused || scene._state?.isDead || scene._levelWon || scene._menuActive
    if (pause) {
      for (const node of live.nodes.values()) release(node)
      live.nodes.clear()
    }
    if (!pause && live.loops.size) updateLoops(level, live)
    for (const emitter of live.emitters) {
      if (!emitter._wdLoop && Math.abs(emitter.x - scene._playerWorldX) > 2400) emitter.destroy()
      else emitter.setActive(!pause)
    }
  }
  scene.events?.once('shutdown', live.dispose)
  scene.events?.on('postupdate', live.checkPause)
  return live
}

function clip(level, live, sfx, id) {
  const key = keyFor(sfx, id)
  const cache = live.clips
  if (cache.has(key)) return cache.get(key)
  const scene = level._scene
  const ctx = scene.sound?.context
  if (!ctx) return null
  const existing = scene.cache?.audio?.get(sfx ? 'sfx_' + id : 'ng_song_' + id)
  if (existing?.duration) return existing
  if (!window.SongDB || !id) return null
  // Keyed requests prevent duplicate decodes when the same effect fires in a burst.
  cache.set(key, null)
  ;(async () => {
    const bytes = await window.SongDB.load(key) || (!sfx && await window.SongDB.load(id))
    if (live !== level._wdAudio) return
    if (!bytes) { cache.set(key, false); return }
    const buffer = await ctx.decodeAudioData(bytes)
    if (live !== level._wdAudio) return
    cache.set(key, buffer)
    let total = 0
    for (const buf of cache.values()) if (buf) total += buf.length * buf.numberOfChannels * 4
    for (const [k, buf] of cache) {
      if (total <= 96 * 1024 * 1024) break
      if (buf && k !== key && !stateUses(live.state, k)) {
        total -= buf.length * buf.numberOfChannels * 4
        cache.delete(k)
      }
    }
  })().catch(() => cache.set(key, false))
  return null
}
function stateUses(state, key) {
  return state.audio.voices.some(v => keyFor(v.sfx, v.id) === key)
}

function center(level, id) {
  return id && (level._wdGuides?.has(id) || level._groupSprites?.[id]?.length) ? level._getGroupCenter(id) : null
}

// Looping particle objects in rooms above and below the player can fill every
// emitter slot. Keep their definitions, but run only nearby loops. Revisit
// the selection on camera movement, leaving four slots for bursts.
function updateLoops(level, live) {
  const scene = level._scene, camera = scene.cameras?.main
  const width = scene.scale.width, height = scene.scale.height
  const x = scene._cameraX + (camera?.scrollX || 0) + width / 2
  const y = -scene._cameraY + (camera?.scrollY || 0) + height / 2
  const zoom = camera?.zoom || 1
  if (Math.abs(x - live.viewX) < 96 && Math.abs(y - live.viewY) < 96 &&
      Math.abs(zoom - live.zoom) < .1) return
  live.viewX = x
  live.viewY = y
  live.zoom = zoom
  const radiusX = width / (2 * zoom) + 260, radiusY = height / (2 * zoom) + 260
  const nearby = []
  for (const def of live.loops.values()) {
    const dx = (def.x - x) / radiusX, dy = (b(def.y) - y) / radiusY
    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && !def.groups?.some(g => level.isGroupToggledOff?.(g)))
      nearby.push({ def, distance:dx*dx + dy*dy })
  }
  if (nearby.length > 16) nearby.sort((a,b) => a.distance - b.distance)
  const wanted = new Set(nearby.slice(0,16).map(item => item.def))
  for (const [def, emitter] of live.looping) if (!wanted.has(def)) emitter.destroy()
  for (const def of wanted) if (!live.looping.has(def)) particles(level,live,def,true)
}

// Particle key 145 is a position-dependent, "a"-separated list. The emitter
// works in pixels (two per editor unit) with an inverted vertical axis.
function particles(level, live, trigger, loop = false) {
  const scene = level._scene
  if (window.enableLDM || !scene.add?.particles || !level.topContainer) return
  const raw = trigger.raw
  const spawn = +trigger.effectId === 3608
  const group = +raw[51]
  if (!spawn && +raw[146]) return
  if (spawn && !group) return
  if (!spawn && !loop && raw[145] && +String(raw[145]).split('a',2)[1] < 0) {
    live.loops.set(trigger.uid ?? trigger, trigger)
    live.viewX = undefined
    return
  }
  const defs = spawn ? level._timeWarpTriggers.filter(t => t.effectId === 2065 && t.groups?.includes(group)) : [trigger]
  const position = spawn && (trigger.origin || center(level, +raw[71]))
  const vary = (base, spread) => num(base) + (Math.random() * 2 - 1) * num(spread)
  for (const def of defs) {
    if (live.emitters.size >= 20) break
    if (!def.raw[145] || level._isTriggerSaveObjectLive?.(def.uid) === false) continue
    const data = String(def.raw[145]).split('a', 72).map(Number)
    const x = (position ? position.cx : def.x) + 2 * vary(raw[547], raw[549])
    const y = (position ? position.cy : b(def.y)) - 2 * vary(raw[548], raw[550])
    const scale = 2 * clamp(vary(raw[554] ?? 1, raw[555]), .01, 10)
    const rotation = vary(raw[552], raw[553]) + num(def.raw[6]) +
      (+raw[551] ? num(level._groupSprites?.[+raw[71]]?.[0]?.angle) : 0)
    const range = (v, spread, min, max) => ({ min: clamp(v - spread, min, max), max: clamp(v + spread, min, max) })
    const color = start => [0,2,4].reduce((c, offset) => c * 256 + Math.round(clamp(num(data[start + offset],1),0,1)*255),0)
    const atlas = 'GJ_ParticleSheet-uhd'
    const name = 'particle_' + String(num(data[57])).padStart(2,'0') + '_001.png'
    const known = scene.textures.get(atlas)?.has(name)
    const texture = known ? atlas : 'GJ_WebSheet', frame = known ? name : 'square.png'
    const unit = scale / Math.max(1, scene.textures.getFrame(texture, frame).width)
    const count = clamp(Math.trunc(num(data[0],10)), 1, 128)
    const rate = clamp(num(data[4]), 0, 240)
    const duration = clamp(num(data[1]), -1, 60)
    const burst = !rate || !duration
    const emitter = scene.add.particles(x, y, texture, {
      frame, maxParticles: count, emitting: !burst,
      frequency: burst ? -1 : 1000 / rate, duration: Math.max(0,duration * 1000),
      lifespan: range(num(data[2],1) * 1000, num(data[3]) * 1000, 20, 30000),
      angle: range(rotation - num(data[5]), num(data[6]), -3600, 3600),
      speed: range(num(data[7]) * scale, num(data[8]) * scale, 0, 6000),
      x: range(0, num(data[9]) * scale, -4096, 4096), y: range(0, num(data[10]) * scale, -4096, 4096),
      gravityX: num(data[11]) * scale, gravityY: -num(data[12]) * scale,
      scale: { start: num(data[17], 5) * unit, end: (data[29] < 0 ? data[17] : num(data[29])) * unit },
      alpha: { start: num(data[27], 1), end: num(data[39]) },
      rotate: { start: num(data[19]), end: num(data[31]) },
      color: [color(21), color(33)], blendMode: data[53] ? 'ADD' : 'NORMAL',
    })
    level.topContainer.add(emitter)
    live.emitters.add(emitter)
    if (loop) {
      emitter._wdLoop = true
      live.looping.set(def, emitter)
    }
    emitter.once('destroy', () => {
      live.emitters.delete(emitter)
      if (loop) live.looping.delete(def)
      if (!loop && live.looping.size < 16) live.viewX = undefined
    })
    emitter.once('complete', () => emitter.destroy())
    if (burst) emitter.explode(count)
  }
}

function attenuation(level, raw) {
  if (!raw || !+raw[51]) return 1
  const at = center(level, +raw[51])
  if (!at) return 1
  const scene = level._scene
  const listener = center(level, +raw[71]) || (+raw[428]
    ? { cx: scene._cameraX + screenWidth / 2, cy: screenHeight / 2 - scene._cameraY }
    : { cx: scene._playerWorldX, cy: b(scene._state.y) })
  const d = Math.hypot(listener.cx - at.cx, listener.cy - at.cy) / 2
  const from = num(raw[424]), mid = num(raw[425]), end = num(raw[426])
  if (end <= 0) return 1
  const near = gain(raw[421]), middle = gain(raw[422] ?? .5), far = gain(raw[423] ?? 0)
  if (d <= from) return near
  if (d >= end) return far
  return d < mid ? near + (middle - near) * (d - from) / (mid - from)
    : middle + (far - middle) * (d - mid) / (end - mid)
}

function editVoice(v, raw) {
  if (+raw[414]) v.loop = false
  if (+raw[51]) v.distance = raw
  v.edit = { age: 0, duration: clamp(num(raw[10]), 0, 120), stop: !!+raw[417],
    from: v.volume, to: +raw[417] ? 0 : +raw[418] ? gain(raw[406]) : v.volume,
    rate: v.rate, target: +raw[419] ? speed(raw) : v.rate }
}
function advance(v, dt) {
  const edit = v.edit
  if (!edit) return
  edit.age += dt
  const t = edit.duration ? Math.min(1, edit.age / edit.duration) : 1
  v.volume = edit.from + t * (edit.to - edit.from)
  v.rate = edit.rate + t * (edit.target - edit.rate)
  if (t === 1) { v.stopped = edit.stop; delete v.edit }
}

export function runAudio(level, trigger, state) {
  const effect = +trigger.effectId
  if (!audioFields[effect]) return false
  const live = runtime(level, state)
  let raw = trigger.raw || {}
  if (effect === 2065 || effect === 3608) {
    particles(level, live, trigger)
    return true
  }
  const a = state.audio ??= { clock: 0, prepared: {}, last: {}, voices: [] }
  const channel = num(raw[432])
  const sfx = effect === 3602 || effect === 3603
  if (effect === 3605 || effect === 3603) {
    const targets = a.voices.filter(v => v.sfx === sfx && (sfx
      ? (!+raw[455] || v.group === +raw[455]) && (!+raw[416] || v.unique === +raw[416])
      : v.channel === channel))
    if (!sfx && !channel && !targets.length && !a.replaced)
      targets.push(a.main ??= { volume: 1, rate: 1, loop: true })
    for (const voice of targets) editVoice(voice, raw)
    return true
  }
  if (!sfx && +raw[400]) raw = a.prepared[channel] || raw
  const id = Math.trunc(num(raw[392]))
  if (id <= 0) return true
  if (!sfx && +raw[399] && !+trigger.raw[400]) {
    a.prepared[channel] = raw
    clip(level, live, false, id)
    return true
  }
  const unique = num(raw[416])
  if (sfx) {
    if (a.clock - a.last[id] < num(raw[434])) return true
    const matches = v => v.sfx && (unique ? v.unique === unique : v.id === id)
    if (+raw[415] && a.voices.some(matches) && !+raw[420]) return true
    if (+raw[420]) a.voices = a.voices.filter(v => !matches(v))
    a.last[id] = a.clock
  } else a.voices = a.voices.filter(v => v.sfx || v.channel !== channel)
  if (a.voices.length >= 24) return true
  const start = Math.max(0, num(raw[408]) / 1000)
  a.voices.push({ id, channel, sfx, unique, group: num(raw[455]), distance: +raw[51] ? raw : null,
    age: 0, position: start, start, end: num(raw[410]) / 1000, rate: speed(raw), volume: gain(raw[406]),
    fadeIn: num(raw[409]) / 1000, fadeOut: num(raw[411]) / 1000, loop: !!+raw[413] })
  return true
}

export function stepAudio(level, state, dt) {
  const a = state?.audio
  if (!a) return
  const live = runtime(level, state)
  const scene = level._scene
  const ctx = scene.sound?.context
  if (!ctx || scene._paused || scene._editorPlaytestPaused) return
  a.clock += dt
  // Movement time is warped, but AudioContext advances in real seconds.
  const playbackSpeed = globalThis.window?.isEditor ? 1 : globalThis.window?.speedHack || 1
  const songDelta = dt * playbackSpeed / (level._timeWarp || 1)
  const musicGain = scene._audio?.getMusicVolume?.() ?? 1
  for (let i = a.voices.length - 1; i >= 0; i--) {
    const v = a.voices[i]
    advance(v, dt)
    v.age += songDelta
    v.position += v.rate * songDelta
    let node = live.nodes.get(v)
    const buffer = node?.source.buffer || clip(level, live, v.sfx, v.id)
    if (v.stopped || buffer === false || (!buffer && v.age > 10)) { a.voices.splice(i,1); continue }
    if (!buffer) continue
    const end = v.end > 0 ? Math.min(v.end, buffer.duration) : buffer.duration
    if (v.start >= end || (!v.loop && v.position >= end)) { a.voices.splice(i,1); continue }
    if (v.position >= end) v.position = v.start + (v.position - v.start) % (end - v.start)
    if (!node) {
      const source = ctx.createBufferSource()
      const volume = ctx.createGain()
      source.buffer = buffer
      source.loopStart = v.start
      source.loopEnd = end
      source.connect(volume)
      volume.connect(scene.sound.destination || ctx.destination)
      node = { source, volume }
      live.nodes.set(v, node)
      if (!v.sfx && !v.channel) a.replaced = true
    }
    const ramp = Math.min(1, v.fadeIn > 0 ? v.age / v.fadeIn : 1, v.fadeOut > 0 ? (end - v.position) / v.fadeOut : 1)
    node.volume.gain.value = (v.sfx ? scene._sfxVolume ?? 1 : musicGain) * v.volume * ramp * attenuation(level, v.distance)
    node.source.loop = v.loop
    node.source.playbackRate.value = v.rate * playbackSpeed
    if (!node.started) { node.source.start(0, v.position); node.started = true }
  }
  for (const [v, node] of live.nodes) {
    if (!a.voices.includes(v)) { release(node); live.nodes.delete(v) }
  }
  const main = activeMusic(scene)
  if (a.main) advance(a.main,dt)
  if (main && (a.replaced || a.main)) {
    if (live.main !== main) {
      live.main = main
      live.initialSpeed = main.rate ?? 1
      live.initialLoop = main.loop ?? false
      live.changedSpeed = live.changedLoop = false
    }
    if (a.replaced) main.volume = 0
    else {
      main.volume = musicGain * a.main.volume * attenuation(level, a.main.distance)
      if (a.main.rate !== 1 || live.changedSpeed) {
        // Phaser already applies part of the speed through its SoundManager.
        const managerRate = scene._audio._onlineSource ? 1 : scene.sound.rate || 1
        main.setRate?.(a.main.rate * playbackSpeed / managerRate)
        live.changedSpeed = true
      }
      if (!a.main.loop && !live.changedLoop) { main.setLoop?.(false); live.changedLoop = true }
    }
  }
}
