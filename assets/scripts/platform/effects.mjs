import {logic,logicFields,ease,stepLogic} from './logic.mjs'
import {areaFields,runArea,stepArea,resetArea} from './area.mjs'
import {audioFields,runAudio,stepAudio,resetAudio} from './trigger-audio.mjs'
import {shaderFields,runShader,stepShaders,resetShaders} from './shaders.mjs'
import {motionFields,runMotion,stepMotion,resetMotion} from './motion.mjs'
import {visualFields,runVisual,stepVisual,resetVisual} from './visuals.mjs'
import {advancedFields,runAdvanced,stepAdvanced,resetAdvanced,passiveTriggers} from './advanced.mjs'
export {motionStep,arrowDirections} from './motion.mjs'
export {renderArea} from './area.mjs'
export {audioImport} from './trigger-audio.mjs'
export {visualImport} from './visuals.mjs'
export {resetCounts,passiveTriggers} from './advanced.mjs'
export const effectFields = {...logicFields,...areaFields,...shaderFields,...motionFields,...advancedFields,...visualFields,...audioFields}
export {groupScale} from './logic.mjs'
// Whole-scene effects share the existing positional, touch and spawn scheduler.
export const extraTriggers = new Set([...Object.keys(effectFields).map(Number).filter(id=>id!==3032 && id!==3642 && !passiveTriggers.has(id)),1914, 1916, 2015, 2901, 2904, 2919, 2920, 2921, 2922, 3022, 3029, 3030, 3600])
const filters = { 2919: 'grayscale', 2920: 'sepia', 2921: 'invert', 2922: 'hue-rotate' }
const clamp = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0))

export function resetEffects(level) {
  const state = level._wdEffects
  resetShaders(level, state, true)
  resetArea(level,state)
  resetMotion(level,state)
  resetAudio(level,state)
  resetVisual(level,state)
  const timers = resetAdvanced(level,state)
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
  level._wdEffects = timers ? { values:{}, transitions:{}, timers } : null
  if(state.scales)level._applyGroupTransforms(new Set(Object.keys(state.scales).map(Number)))
}

export function runEffect(level, trigger) {
  const scene = level._scene
  const id = trigger.effectId
  const raw = trigger.raw
  const state = level._wdEffects ??= { values: {}, transitions: {} }
  function move(name, value, target = state) {
    const duration = clamp(raw[10], 0, 120)
    target.transitions[name] = { start: target.values[name] || 0, value, duration, time: 0, easing: +raw[30], rate: +raw[85]||2 }
  }
  if (shaderFields[id]) runShader(level,trigger,state)
  else if (areaFields[id]) runArea(level,trigger,state)
  else if (motionFields[id]) runMotion(level,trigger,state)
  else if (audioFields[id]) runAudio(level,trigger,state)
  else if (visualFields[id]) runVisual(level,trigger,state)
  else if (id === 1914) {
    const group = Number(raw[71])
    const follow = !+raw[110] && group && (level._wdGuides?.has(group) || level._groupSprites?.[group]?.length)
    for (const name of ['staticX','staticY']) {
      if (+raw[101] === (name==='staticX'?2:1)) continue
      move(name,0)
      state[name]=follow ? group : 0
    }
  } else if (id === 1916) {
    if (+raw[101] !== 2) move('x', clamp(raw[28], -500, 500) * 2)
    if (+raw[101] !== 1) move('y', clamp(raw[29], -500, 500) * -2)
  } else if (id === 2015) {
    move('angle', (+raw[452] ? state.values.angle || 0 : 0) + clamp(raw[68], -3600, 3600))
  } else if (id === 2901) {
    // Each unit leads by a tenth of a block along the current gameplay axis.
    if (+raw[101] !== 2) move('lead', clamp(raw[290], -500, 500) * 6)
    if (+raw[101] !== 1) move('leadY', clamp(raw[291], -500, 500) * 6)
  } else if (id === 2904) {
    if (+raw[192]) {
      resetShaders(level, state, true)
      for (const name of Object.values(filters)) {
        delete state.values[name]
        delete state.transitions[name]
      }
      scene.game.canvas.style.filter = ''
    }
    // Some files store an uninitialized integer for an omitted limit.
    const slot = (v, fallback) => Number.isInteger(+v) && +v >= 0 && +v <= 15 ? +v : fallback
    const first = slot(raw[196], 0), last = slot(raw[197], 15)
    state.restrictedShader = first > 0 || last < 15
    if (!state.restrictedShader) delete state.layerColors
    else if (state.layerColors?.first !== first || state.layerColors?.last !== last)
      state.layerColors = { first, last, values:{}, transitions:{} }
  } else if (filters[id]) {
    const target = state.restrictedShader ? state.layerColors : state
    if (target) move(filters[id], id === 2922 ? clamp(raw[176], -3600, 3600) : clamp(raw[176], 0, 1), target)
  } else if (id === 3022) {
    const group=Number(raw[51])
    const guide=level._wdGuides?.get(group)
    if(group && (level._groupSprites?.[group]?.length || (guide && level._isTriggerSaveObjectLive(guide.uid)))) {
      const {cx,cy}=level._getGroupCenter(group)
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return
      scene._playerWorldX=cx
      scene._state.y=scene._state.lastY=scene._state.lastGroundPosY=b(cy)
      scene._state.yVelocity=0
      scene._state.onGround=scene._state.onCeiling=scene._state.canJump=false
      scene._player._towerSupport=null
      scene._player._streak?.breakPath()
      level._wdPushEvent?.(59,scene._state)
      scene._player._lastCollisionWorldX=null
      scene._player._lastCollisionWorldY=null
      scene._cameraY=Math.max(0,scene._state.y-220)
    }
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
  } else if ((id === 1931 || id === 3600) && trigger.x > 0) {
    if(scene._tower) { scene._tower.finish=true; return }
    state.end ??= level.endXPos
    level.endXPos = Math.min(level.endXPos, Math.max(trigger.x, scene._playerWorldX))
  } else if (logicFields[id]) logic(level,trigger,state)
  if (advancedFields[id]) runAdvanced(level,trigger,state)
  stepEffects(level, 0, id === 2904)
}

function advanceTransitions(target, dt) {
  let changed = false
  for (const name in target.transitions) {
    const step = target.transitions[name]
    step.time += dt
    const progress = step.duration ? Math.min(1, step.time / step.duration) : 1
    target.values[name] = progress >= 1 ? step.value : step.start + (step.value - step.start) * ease(step,progress)
    if (progress >= 1) delete target.transitions[name]
    changed = true
  }
  return changed
}

export function stepEffects(level, dt, dirty = false) {
  const state = level._wdEffects
  if (!state) return
  const scene = level._scene
  stepLogic(level,state,dt,dirty)
  const values = state.values
  // Resolve guides in the level coordinate system on each frame, including
  // moves after the camera has finished interpolating.
  for (const name of ['staticX','staticY']) if(state[name]) {
    const {cx,cy}=level._getGroupCenter(state[name])
    let v=name==='staticX'?cx-scene._cameraX-screenWidth/2:cy+scene._cameraY-screenHeight/2
    if(scene._tower) {
      const vertical=name==='staticY'
      const mid=vertical?screenHeight/2:screenWidth/2
      const player=vertical?b(scene._state.y)+scene._cameraY:scene._playerWorldX-scene._cameraX
      const inset=mid*.60/scene.cameras.main.zoom
      v=clamp(v, player-mid-inset, player-mid+inset)
    }
    if(state.transitions[name])state.transitions[name].value=v
    else values[name]=v
    dirty=true
  }
  if (advanceTransitions(state, dt)) dirty = true
  if (state.layerColors) advanceTransitions(state.layerColors, dt)
  stepArea(level,state,dt)
  stepMotion(level,state,dt)
  stepShaders(level,state,dt)
  stepAudio(level,state,dt)
  stepVisual(level,state,dt)
  if (stepAdvanced(level,state,dt)) dirty=true
  if (values.lead != null || values.leadY != null) {
    const sign=state.motion?.reversed ? -1 : 1
    // Keep the last facing at rest. Ease across direction changes so the
    // camera does not jump twice the offset on a single key press.
    state.leadFacing=scene._tower ? Math.sign(scene._tower.speed)*sign || state.leadFacing || sign : sign
    const targetX=state.motion?.vertical ? 0 : state.leadFacing
    const targetY=state.motion?.vertical ? -state.leadFacing : 0
    state.leadDirection ??= targetX
    state.leadDirectionY ??= targetY
    if (state.leadDirection !== targetX || state.leadDirectionY !== targetY) {
      const amount=1-Math.exp(-12*dt)
      state.leadDirection+=(targetX-state.leadDirection)*amount
      state.leadDirectionY+=(targetY-state.leadDirectionY)*amount
      if (Math.abs(targetX-state.leadDirection)<.001) state.leadDirection=targetX
      if (Math.abs(targetY-state.leadDirectionY)<.001) state.leadDirectionY=targetY
    }
    const zoom=Math.max(.1,scene.cameras.main.zoom || 1)
    const lead=(values.lead || 0)*state.leadDirection/zoom
    const leadY=(values.leadY || 0)*state.leadDirectionY/zoom
    if (values.leadScroll!==lead) { values.leadScroll=lead; dirty=true }
    if (values.leadScrollY!==leadY) { values.leadScrollY=leadY; dirty=true }
  }
  if (!dirty) return
  scene.cameras.main.setAngle(values.angle || 0).setScroll(
    (values.x || 0) + (values.staticX || 0) + (values.edgeX || 0) + (values.leadScroll || 0),
    (values.y || 0) + (values.staticY || 0) + (values.freeY || 0) + (values.edgeY || 0) + (values.leadScrollY || 0))
  const style = state.restrictedShader ? '' : Object.values(filters).filter((name) => values[name])
    .map((name) => name + '(' + values[name] + (name === 'hue-rotate' ? 'deg)' : ')')).join(' ')
  if (scene.game.canvas.style.filter !== style) scene.game.canvas.style.filter = style
}
