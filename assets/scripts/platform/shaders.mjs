import { ease } from './logic.mjs'
import { syncLayerColors } from './layer-colors.mjs'

// GD reuses property numbers between shader types. Keep these labels local to
// each trigger. Duration, easing and easing rate come from the common editor.
const wave = { 51: 'Center group', 175: 'Speed', 176: 'Strength', 177: 'Time offset',
  179: 'Wave width', 180: 'Thickness', 181: 'Fade in', 182: 'Fade out', 184: 'Invert' }
const axes = { 180: 'X', 189: 'Y' }
const centered = { 51: 'Center group', 176: 'Strength', 179: 'Radius' }
export const shaderFields = {
  2905: wave,
  2907: { ...wave, 186: 'Vertical' },
  2909: { 175: 'Speed', 176: 'Strength', 179: 'Slice height', 181: 'Color X', 182: 'Color Y', 191: 'Slice X' },
  2910: { ...axes, 188: 'Use X', 190: 'Use Y' },
  2911: { ...axes, 175: 'Speed', 176: 'Strength', 179: 'Slice height' },
  2912: { 180: 'Pixel X', 189: 'Pixel Y' },
  2913: { ...centered, 181: 'Feather', 184: 'Invert' },
  2914: { ...centered, 515: 'Hard edges' },
  2915: { ...axes, 176: 'Strength' },
  2916: centered,
  2917: { 51: 'Center group', 176: 'Strength', 512: 'Pinch radius' },
  2923: { 176: 'Red gain', 175: 'Green gain', 191: 'Blue gain', 179: 'Red offset', 180: 'Green offset', 189: 'Blue offset' },
  2924: { 180: 'Split X', 189: 'Split Y' },
}

const limit = (n, max = 10, fallback = 0) => Number.isFinite(+n) ? Math.max(-max, Math.min(max, +n)) : fallback
const neutral = { 2923: { 176: 1, 175: 1, 191: 1 } }
const impulses = new Set([2905, 2907])
const axesOnly = new Set([2910, 2912, 2915, 2924])

// Only numbers and plain objects enter practice checkpoints. Re-triggering
// starts interpolation from the current frame, including interrupted fades.
export function runShader(level, trigger, state) {
  const { effectId: id, raw } = trigger
  if (!shaderFields[id]) return
  if (state.restrictedShader) {
    // Gain and bias need no neighbouring pixels. Spatial effects still
    // require a full render target and must never bleed into other layers.
    if (id !== 2923 || !state.layerColors) return
    state = state.layerColors
  }
  const shaders = state.shaders ??= {}
  const prior = shaders[id]?.value
  const from = {}, to = {}, value = {}
  for (const key in shaderFields[id]) {
    const def = neutral[id]?.[key] ?? 0
    const fixed = key === '51' || key === '184' || key === '186' || key === '515'
    const max = key === '51' ? 999999 : key === '177' ? 60 : 32
    const target = limit(raw[key], max, def)
    to[key] = target
    from[key] = fixed || impulses.has(id) ? target : prior?.[key] ?? (activeKey(id, key) ? def : target)
    value[key] = from[key]
  }
  if (id === 2910 && (+raw[188] || +raw[190])) {
    if (!+raw[188]) to[180] = prior?.[180] ?? 0
    if (!+raw[190]) to[189] = prior?.[189] ?? 0
  }
  const duration = Math.max(0, limit(raw[10], 120))
  shaders[id] = { from, to, value, time: 0, duration, easing: limit(raw[30], 40), rate: limit(raw[85], 20) || 2 }
}

function activeKey(id, key) {
  if (id === 2923) return true
  if (axesOnly.has(id)) return key === '180' || key === '189'
  if (id === 2914) return key === '179'
  return key === '176'
}

function isNeutral(id, to) {
  for (const key in to) {
    if (activeKey(id, key) && to[key] !== (neutral[id]?.[key] ?? 0)) return false
  }
  return true
}

function advance(step, id, dt) {
  const { from, to, value, duration } = step
  step.time += dt
  if (impulses.has(id)) {
    // A travelling front is transient, unlike a persistent color or blur.
    const time = step.time * (Math.abs(to[175]) || 1)
    if (!to[176] || time >= 1) return false
    const ramp = (t, fade) => fade > 0 ? Math.min(1, t / (fade * 0.15)) : 1
    value[176] = to[176] * ramp(time, to[181]) * ramp(1 - time, to[182])
    step.radius = (to[184] ? 1 - time : time) * 1.35 + to[177] * 0.01
  } else if (!step.done) {
    const t = duration ? Math.min(1, step.time / duration) : 1
    const p = ease(step, t)
    for (const key in to) value[key] = t === 1 ? to[key] : from[key] + (to[key] - from[key]) * p
    if (t === 1) {
      if (isNeutral(id, to)) return false
      step.done = true
    }
  }
  return true
}

// One post-process draw for the whole stack. Coordinates are normalized to
// screen height so circles stay circular as the canvas aspect ratio changes.
const fragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uMainSampler;
varying vec2 outTexCoord;
uniform vec4 viewport, wave, line, bands, glitch, chroma, steps, lens, radial;
uniform vec4 motion, bulge, pinch, gain, bias;

float noise(float n) {
  return fract(sin(n * 12.19 + floor(viewport.z * 29.0)) * 893.731);
}
vec2 deform(vec2 p, vec4 spec) {
  vec2 d = p - spec.xy;
  float falloff = 1.0 - smoothstep(0.0, max(0.001, spec.w), length(d));
  return p - d * clamp(spec.z, -1.8, 0.92) * falloff;
}
float ripple(float distanceToFront, float width) {
  float f = distanceToFront / max(width, 0.001);
  return sin(3.14159 * clamp(f,-1.0,1.0)) * max(0.0, 1.0-abs(f));
}
vec4 sampleAt(vec2 uv) {
  return texture2D(uMainSampler, clamp(uv, 0.0, 1.0));
}
void main() {
  vec2 size = viewport.xy;
  vec2 aspect = vec2(size.x / size.y, 1.0);
  vec2 uv = outTexCoord;
  if (steps.z + steps.w > 0.0) uv = fract(uv * (1.0 + steps.zw));
  vec2 p = uv * aspect;
  if (bulge.z != 0.0) p = deform(p, bulge);
  if (pinch.z != 0.0) p = deform(p, pinch);
  if (wave.w != 0.0) {
    vec2 d = p - wave.xy;
    float r = length(d);
    p += d / max(r, 0.0001) * wave.w * ripple(r - wave.z, bands.x);
  }
  if (line.w != 0.0) {
    float d = dot(p - line.xy, bands.zw);
    p += bands.zw * line.w * ripple(d - line.z, bands.y);
  }
  uv = p / aspect;
  vec2 offset = chroma.xy;
  if (glitch.x != 0.0 || chroma.z != 0.0) {
    float row = floor(uv.y * size.y / max(1.0, glitch.y));
    float shift = noise(row) * 2.0 - 1.0;
    uv.x += shift * glitch.x * chroma.w;
    offset += shift * (glitch.zw + chroma.zz);
  }
  vec2 blockSize = max(vec2(1.0), steps.xy);
  if (steps.x + steps.y > 0.0) uv = (floor(uv * size / blockSize) + 0.5) * blockSize / size;
  vec4 c = sampleAt(uv);
  vec2 streak = motion.xy;
  if (radial.z != 0.0) {
    vec2 d = p - radial.xy;
    float r = length(d) / max(0.001, radial.w);
    float weight = motion.z > 0.5 ? step(r,1.0) : 1.0 - smoothstep(0.0,1.0,r);
    streak += d / aspect * radial.z * weight;
  }
  if (dot(streak, streak) > 0.0000001) {
    for (int i = 1; i <= 6; i++) c += sampleAt(uv - streak * (float(i) / 6.0));
    c /= 7.0;
  }
  if (dot(offset,offset) > 0.0) {
    c.r = sampleAt(uv + offset / size).r;
    c.b = sampleAt(uv - offset / size).b;
  }
  c.rgb = clamp(c.rgb * gain.rgb + bias.rgb * c.a, 0.0, c.a);
  if (lens.z != 0.0) {
    float edge = smoothstep(lens.w, lens.w + max(0.001, motion.w), length(p - lens.xy));
    c.rgb *= 1.0 - abs(lens.z) * (lens.z < 0.0 ? 1.0-edge : edge);
  }
  gl_FragColor = c;
}`

const empty = {}
function draw(pass, level, shaders) {
  const scene = level._scene
  const camera = scene.cameras.main
  const width = camera.width, height = camera.height, aspect = width / height
  // Convert a moving editor group from the world into texture coordinates.
  function center(name, values, z, w) {
    let x = aspect / 2, y = 0.5
    const id = values[51]
    if (id && (level._wdGuides?.has(id) || level._groupSprites?.[id]?.length)) {
      const { cx, cy } = level._getGroupCenter(id)
      const offset = globalThis.isEditor ? -scene._cameraY : scene._cameraY
      const zoom = globalThis.isEditor ? scene._editorZoom || 1 : 1
      x = (cx * zoom - scene._cameraX - camera.scrollX) / height
      y = 1 - (cy * zoom + offset - camera.scrollY) / height
      x = aspect / 2 + (x - aspect / 2) * camera.zoom
      y = 0.5 + (y - 0.5) * camera.zoom
    }
    pass.set4f(name, x, y, z, w)
  }
  const params = (id) => shaders[id]?.value || empty
  const wave = params(2905), line = params(2907), glitch = params(2909)
  const rgb = params(2910), jitter = params(2911), pixel = params(2912)
  const lens = params(2913), radial = params(2914), motion = params(2915)
  const bulge = params(2916), pinch = params(2917), color = params(2923), split = params(2924)
  const time = shaders[2909]?.time || shaders[2911]?.time || 0
  const factor = height / 640
  const speed = glitch[175] || jitter[175] || 1
  pass.set4f('viewport', width, height, (time * speed) % 256, 0)
  center('wave', wave, shaders[2905]?.radius || 0, (wave[176] || 0) * 0.085)
  const pos = (shaders[2907]?.radius || 0) / 1.35
  pass.set4f('line', 0, 0, pos * (line[186] ? 1 : aspect), (line[176] || 0) * 0.085)
  pass.set4f('bands', (wave[179] || 1) * (wave[180] || 1) * 0.16,
    (line[179] || 1) * (line[180] || 1) * 0.16, line[186] ? 0 : 1, line[186] ? 1 : 0)
  const strength = glitch[176] || 0
  const jitterAmount = jitter[176] || 0
  pass.set4f('glitch', strength * 0.055, 14 * factor * (glitch[179] || jitter[179] || 1),
    factor * (strength * (glitch[181] ?? 1) + jitterAmount * (jitter[180] || 0)) * 10,
    factor * (strength * (glitch[182] ?? 1) + jitterAmount * (jitter[189] || 0)) * 10)
  pass.set4f('chroma', (rgb[180] || 0) * factor * 3, (rgb[189] || 0) * factor * 3,
    jitterAmount * factor * 3, glitch[191] ?? 1)
  pass.set4f('steps', Math.abs(pixel[180] || 0) * factor * 12, Math.abs(pixel[189] || 0) * factor * 12,
    Math.max(0, split[180] || 0), Math.max(0, split[189] || 0))
  center('lens', lens, Math.min(1, Math.abs(lens[176] || 0)) * (lens[184] ? -1 : 1), (lens[179] ?? 1) * 0.38)
  center('radial', radial, (radial[176] || 0) * 0.16, (radial[179] || 0) * 0.8)
  const drift = (motion[176] || 1) * 0.035
  pass.set4f('motion', (motion[180] || 0) * drift, (motion[189] || 0) * drift, radial[515] || 0, (lens[181] || 0.3) * 0.35)
  center('bulge', bulge, (bulge[176] || 0) * 0.65, (bulge[179] || 1) * 0.6)
  center('pinch', pinch, -(pinch[176] || 0) * 0.65, (pinch[512] || 1) * 0.6)
  pass.set4f('gain', color[176] ?? 1, color[175] ?? 1, color[191] ?? 1, 1)
  pass.set4f('bias', color[179] || 0, color[180] || 0, color[189] || 0, 0)
}

const name = 'WebDashersShaderPass'
function attach(level) {
  const scene = level._scene
  const camera = scene?.cameras?.main
  const manager = scene?.game?.renderer?.pipelines
  const Pipeline = globalThis.Phaser?.Renderer?.WebGL?.Pipelines?.PostFXPipeline
  if (!manager || !Pipeline || !camera?.setPostPipeline) return
  if (!manager.postPipelineClasses.has(name)) {
    manager.addPostPipeline(name, class extends Pipeline {
      constructor(game) {
        super({ game, renderTarget: true, fragShader: fragment })
      }
      onDraw(target) {
        draw(this, this.level, this.shadersState)
        this.bindAndDraw(target)
      }
    })
  }
  camera.setPostPipeline(name)
  const pass = camera.getPostPipeline(name)
  pass.level = level
  const dispose = () => {
    scene.events.off('shutdown', dispose)
    if (camera.postPipelines?.includes(pass)) camera.removePostPipeline(pass)
    level._wdShaderPass = null
  }
  scene.events.once('shutdown', dispose)
  level._wdShaderPass = { pass, dispose }
  return pass
}

export function stepShaders(level, state, dt) {
  const scope = state?.layerColors
  const gain = scope?.shaders?.[2923]
  if (gain && !advance(gain, 2923, Math.max(0,dt))) delete scope.shaders[2923]
  if (scope || level._wdLayerColors) syncLayerColors(level,scope)
  const shaders = state?.shaders
  let active = false
  for (const key in shaders) {
    if (advance(shaders[key], +key, Math.max(0, dt))) active = true
    else delete shaders[key]
  }
  const pass = level._wdShaderPass?.pass
  if (!active || state.restrictedShader) {
    if (pass) pass.active = false
    return
  }
  const current = pass || attach(level)
  if (current) {
    current.shadersState = shaders
    current.active = true
  }
}

export function resetShaders(level, state, keepPipeline = false) {
  // Restarting an attempt on the same camera should reuse the compiled pass.
  // A scene shutdown always disposes it through the listener in attach().
  const current = level._wdShaderPass
  if (current && keepPipeline && level._scene?.cameras.main.postPipelines?.includes(current.pass)) {
    current.pass.active = false
    current.pass.shadersState = empty
  } else current?.dispose()
  level._wdLayerColors?.dispose()
  if (state) {
    delete state.shaders
    delete state.layerColors
  }
}
