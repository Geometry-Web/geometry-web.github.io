// Whole-scene effects share the existing positional, touch and spawn scheduler.
export const extraTriggers = new Set([1914, 1916, 2015, 2919, 2920, 2921, 2922, 3029, 3030, 3600])
const filters = { 2919: 'grayscale', 2920: 'sepia', 2921: 'invert', 2922: 'hue-rotate' }
const clamp = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0))

export function resetEffects(level) {
  const state = level._wdEffects
  if (!state) return
  const scene = level._scene
  scene.cameras.main.setAngle(0).setScroll(0, 0)
  scene.game.canvas.style.filter = ''
  if (state.end !== undefined) level.endXPos = state.end
  if (state.bg) scene._applyMirroredBackgroundTexture(state.bg)
  if (state.ground) {
    window._groundId = state.ground
    level.applyGroundTexture()
  }
  level._wdEffects = null
}

export function runEffect(level, trigger) {
  const scene = level._scene
  const id = trigger.effectId
  const raw = trigger.raw
  const state = level._wdEffects ??= { values: {}, transitions: {} }
  function move(name, value) {
    const duration = clamp(raw[10], 0, 120)
    state.transitions[name] = { start: state.values[name] || 0, value, duration, time: 0 }
  }
  if (id === 1914) {
    const group = Number(raw[71])
    const { cx, cy } = level._getGroupCenter(group)
    const follow = group && level._groupSprites?.[group]?.length
    if (+raw[101] !== 2) move('staticX', follow ? cx - scene._cameraX - screenWidth / 2 : 0)
    if (+raw[101] !== 1) move('staticY', follow ? cy + scene._cameraY - screenHeight / 2 : 0)
  } else if (id === 1916) {
    if (+raw[101] !== 2) move('x', clamp(raw[28], -500, 500) * 2)
    if (+raw[101] !== 1) move('y', clamp(raw[29], -500, 500) * -2)
  } else if (id === 2015) {
    move('angle', clamp(raw[68], -3600, 3600))
  } else if (filters[id]) {
    move(filters[id], id === 2922 ? clamp(raw[176], -3600, 3600) : clamp(raw[176], 0, 1))
  } else if (id === 3029) {
    const bg = 'game_bg_' + getBackgroundTextureIndex(raw[533])
    if (scene.textures.exists(bg)) {
      state.bg ??= scene._backgroundSource
      scene._applyMirroredBackgroundTexture(bg)
    }
  } else if (id === 3030) {
    const ground = getGroundTextureId(raw[534] ?? raw[533])
    if (scene.textures.exists('groundSquare_' + ground + '_001.png')) {
      state.ground ??= window._groundId
      window._groundId = ground
      level.applyGroundTexture()
    }
  } else if (id === 3600 && trigger.x > 0) {
    state.end ??= level.endXPos
    level.endXPos = Math.min(level.endXPos, Math.max(trigger.x, scene._playerWorldX))
  }
  stepEffects(level, 0)
}

export function stepEffects(level, dt, dirty = false) {
  const state = level._wdEffects
  if (!state) return
  const scene = level._scene
  const values = state.values
  for (const name in state.transitions) {
    const step = state.transitions[name]
    step.time += dt
    const progress = step.duration ? Math.min(1, step.time / step.duration) : 1
    values[name] = step.start + (step.value - step.start) * progress
    if (progress >= 1) delete state.transitions[name]
    dirty = true
  }
  if (!dirty) return
  scene.cameras.main.setAngle(values.angle || 0).setScroll(
    (values.x || 0) + (values.staticX || 0), (values.y || 0) + (values.staticY || 0))
  const style = Object.values(filters).filter((name) => values[name])
    .map((name) => name + '(' + values[name] + (name === 'hue-rotate' ? 'deg)' : ')')).join(' ')
  if (scene.game.canvas.style.filter !== style) scene.game.canvas.style.filter = style
}
