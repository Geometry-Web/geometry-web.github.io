const forceFields = { 149: 'Force', 526: 'Minimum force', 527: 'Force ID', 528: 'Relative', 529: 'Range' }
const players = { 138: 'Player 1', 200: 'Player 2' }
export const motionFields = {
  1917: {},
  1932: { ...players, 540: 'Stop jump', 541: 'Stop move', 542: 'Stop rotation', 543: 'Stop slide' },
  2066: { ...players, 148: 'Gravity multiplier' },
  2069: forceFields,
  3645: forceFields,
  3643: { 51: 'Target group', 56: 'Activate group', 444: 'Claim touch', 445: 'Spawn group' },
}

const bounded = (value, max, fallback = 0) => Number.isFinite(+value) ? Math.max(-max, Math.min(max, +value)) : fallback
const contacts = new Set([2069, 3645, 3643])
const held = scene => !!(globalThis.kbIsDown?.('jump') || scene.input?.activePointer?.isDown)
const moving = scene => !!(scene._tower?.left || scene._tower?.right ||
  globalThis.kbDirectionDown?.('left') || globalThis.kbDirectionDown?.('right'))

function stopJump(player, motion, key) {
  if (!player) return
  motion[key] = !!player.upKeyDown
  player.upKeyDown = player.upKeyPressed = player.queuedHold = false
}

export function runMotion(level, trigger, state) {
  const { effectId: id, raw } = trigger
  if (contacts.has(id)) {
    // These are spatial blocks. Crossing their X coordinate alone has no effect.
    if (trigger.spawnTriggered) {
      const motion = state.motion ??= {}
      motion.armed ??= {}
      motion.armed[trigger.uid] = true
    }
    return
  }
  const scene = level._scene
  const motion = state.motion ??= {}
  if (id === 1917) {
    motion.reversed = !motion.reversed
    level._wdPushEvent?.(75, scene._state)
    return
  }
  const first = +raw[138] || !+raw[200], second = +raw[200] || !+raw[138]
  if (id === 2066) {
    const value = bounded(raw[148], 10, 1)
    if (first) motion.gravity1 = value
    if (second) motion.gravity2 = value
  }
  if (id !== 1932) return
  if (+raw[540]) {
    if (first) stopJump(scene._state, motion, 'block1')
    if (second) stopJump(scene._state2, motion, 'block2')
  }
  if (scene._tower && first && +raw[541]) {
    motion.stopMove = moving(scene)
    scene._tower.speed = 0
  }
  for (const player of [first && scene._player, second && scene._player2]) {
    if (!player) continue
    if (+raw[542]) player.stopRotation()
    if (+raw[543]) {
      player._slopeExitVel = null
      player._slopeExitGrace = 0
      player._slopeLaunchSpin = false
      if (scene._tower) scene._tower.speed = 0
    }
  }
}

export function stepMotion(level, state) {
  const motion = state?.motion
  if (!motion) return
  if ((motion.block1 || motion.block2) && !held(level._scene)) motion.block1 = motion.block2 = false
  if (motion.stopMove && !moving(level._scene)) motion.stopMove = false
}

// Cache geometry separately from save data. Static blocks are indexed by
// horizontal cell while moving groups resolve their live position each tick.
function indexVolumes(level, triggers) {
  const index = { triggers, length: triggers.length, cells: new Map(), moving: [], ids: new Set() }
  for (const t of triggers) {
    if (!contacts.has(t.effectId) || !Number.isFinite(t.x) || !Number.isFinite(t.y) || Math.abs(t.x) > 1e10) continue
    const r = t.raw
    const angle = bounded(r[6], 36000) * Math.PI / 180
    const w = 30 * Math.abs(bounded(r[128] ?? r[32], 40, 1)) || 30
    const h = 30 * Math.abs(bounded(r[129] ?? r[32], 40, 1)) || 30
    const item = { t, w, h, sin: Math.sin(angle), cos: Math.cos(angle), _eeGroups: t.groups }
    if (t.groups?.length) {
      index.moving.push(item)
      continue
    }
    const extent = Math.hypot(w, h) + 45
    const last = Math.floor((t.x + extent) / 256)
    for (let i = Math.floor((t.x - extent) / 256); i <= last; i++) {
      if (!index.cells.has(i)) index.cells.set(i, [])
      index.cells.get(i).push(item)
    }
  }
  level._wdVolumes = index
  return index
}

function applyVolume(level, item, player, ids, dt, motion) {
  const { t, sin, cos, w, h } = item
  if ((t.spawnTriggered && !motion?.armed?.[t.uid]) || level._isTriggerToggledOff?.(t) ||
      level._isTriggerSaveObjectLive?.(t.uid) === false) return 0
  const scene = level._scene
  const offset = item._eeGroups?.length && level._getCombinedGroupOffset?.(item)
  const dx = scene._playerWorldX - t.x - (offset?.x || 0)
  const dy = player.y - t.y + (offset?.y || 0)
  const x = dx * cos - dy * sin, y = dx * sin + dy * cos
  const radius = player.isMini ? 18 : 30
  const range = t.effectId === 3645 ? Math.hypot(x / (w + radius), y / (h + radius))
    : Math.max(Math.abs(x) / (w + radius), Math.abs(y) / (h + radius))
  if (range > 1) return 0
  const r = t.raw
  if (t.effectId === 3643) {
    if (!player.upKeyDown || !+r[51] || motion?.touch?.[t.uid]) return 0
    const state = level._wdEffects ??= { values: {}, transitions: {} }
    const m = state.motion ??= {}
    m.touch ??= {}
    m.touch[t.uid] = true
    const targetGroup = +r[51]
    if (+r[445]) level._queueSpawnTrigger({ targetGroup, delay: 0 })
    else level._executeToggleTrigger({ targetGroup, activate: !!+r[56] })
    if (+r[444]) stopJump(player, m, player === scene._state ? 'block1' : 'block2')
    return 0
  }
  if (!dt || player.isWave || player.isDashing) return 0
  const id = +r[527] || 0
  if (ids.has(id)) return 0
  ids.add(id)
  const max = bounded(r[149], 50)
  const force = +r[529] ? max + (bounded(r[526], 50) - max) * range : max
  const distance = Math.hypot(dx, dy)
  const relative = +r[528] && distance
  const vertical = relative ? dy / distance : +r[5] ? -cos : cos
  const horizontal = relative ? dx / distance : +r[5] ? -sin : sin
  player.yVelocity = bounded(player.yVelocity + force * vertical * dt, 60)
  return scene._tower ? force * horizontal * dt : 0
}

export function motionStep(level, forward, dt) {
  const scene = level._scene
  const effects = level._wdEffects
  const motion = effects?.motion
  if (effects?.disable1) scene._state.upKeyDown = scene._state.upKeyPressed = scene._state.queuedHold = false
  if (effects?.disable2 && scene._state2)
    scene._state2.upKeyDown = scene._state2.upKeyPressed = scene._state2.queuedHold = false
  if (motion?.reversed) forward = -forward
  if (scene._tower && (effects?.disable1 || motion?.stopMove)) {
    scene._tower.speed = 0
    forward = 0
  }
  const triggers = level._timeWarpTriggers || []
  let index = level._wdVolumes
  if (index?.triggers !== triggers || index.length !== triggers.length) index = indexVolumes(level, triggers)
  const fixed = index.cells.get(Math.floor(scene._playerWorldX / 256))
  if (fixed || index.moving.length) {
    for (let i = 0; i < (scene._isDual ? 2 : 1); i++) {
      const player = i ? scene._state2 : scene._state
      index.ids.clear()
      let push = 0
      if (fixed) for (const item of fixed) push += applyVolume(level, item, player, index.ids, dt, motion)
      for (const item of index.moving) push += applyVolume(level, item, player, index.ids, dt, motion)
      if (!i) forward += push
    }
  }
  return scene._tower ? Math.max(30 - scene._playerWorldX, forward) : forward
}

export function resetMotion(level, state) {
  level._wdVolumes = null
  if (state) delete state.motion
}
