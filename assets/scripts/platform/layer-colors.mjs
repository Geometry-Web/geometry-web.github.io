// Color transforms commute with atlas sampling, so keep the existing sprite
// batcher and change only its output. One pipeline serves all selected sprites.
const name = 'WDLayerColors'
const uniforms = `
uniform vec4 wdFilter, wdGain, wdBias;
vec4 wdColor(vec4 c) {
  vec3 rgb = clamp(c.rgb * wdGain.rgb + wdBias.rgb * c.a, 0.0, c.a);
  float grey = dot(rgb, vec3(.2126,.7152,.0722));
  rgb = mix(rgb, vec3(grey), wdFilter.x);
  vec3 sepia = vec3(dot(rgb, vec3(.393,.769,.189)),
                   dot(rgb, vec3(.349,.686,.168)),
                   dot(rgb, vec3(.272,.534,.131)));
  rgb = min(vec3(c.a), mix(rgb, sepia, wdFilter.y));
  rgb = mix(rgb, vec3(c.a) - rgb, wdFilter.z);
  if (wdFilter.w != 0.0) {
    float lum = dot(rgb, vec3(.213,.715,.072));
    vec3 skew = vec3(rgb.b - lum, dot(rgb, vec3(.143,.140,-.283)), lum - rgb.r);
    rgb = vec3(lum) + (rgb - vec3(lum)) * cos(wdFilter.w) + skew * sin(wdFilter.w);
  }
  return vec4(clamp(rgb, 0.0, c.a), c.a);
}
`

function getPipeline(game, original) {
  const manager = game.renderer.pipelines
  if (manager.has(name)) return manager.get(name)
  const Multi = globalThis.Phaser?.Renderer?.WebGL?.Pipelines?.MultiPipeline
  const source = original.config?.fragShader
  if (!Multi || !source?.includes('gl_FragColor = color;') || !source.includes('void main')) return
  const fragShader = source.replace('void main', uniforms + 'void main')
    .replace('gl_FragColor = color;', 'gl_FragColor = wdColor(color);')
  class LayerColors extends Multi {
    onBind() {
      if (!this.dirtyColors) return
      this.dirtyColors = false
      const v = this.values, c = this.gain
      this.set4f('wdFilter', v.grayscale || 0, v.sepia || 0, v.invert || 0, (v['hue-rotate'] || 0) * Math.PI / 180)
      this.set4f('wdGain', c?.[176] ?? 1, c?.[175] ?? 1, c?.[191] ?? 1, 0)
      this.set4f('wdBias', c?.[179] ?? 0, c?.[180] ?? 0, c?.[189] ?? 0, 0)
    }
  }
  return manager.add(name, new LayerColors({ game, fragShader }))
}

// Trigger 2904 uses sequential shader slots, unlike object property 24.
// Unspecified Z defaults to the last back layer. Keep the HUD out of the
// selectable level UI, including while a pause menu is visible.
const slots = { '-5':3, '-3':4, '-1':5, 1:6, 3:7, 5:9, 7:10, 9:11, 11:12 }
const groundParts = ['_groundTiles', '_ground2Tiles', '_ceilingTiles', '_ceiling2Tiles']
const groundEdges = ['_groundLine', '_ceilingLine', '_groundShadowL', '_groundShadowR', '_ceilingShadowL', '_ceilingShadowR']

function attach(level) {
  const scene = level._scene
  const original = scene.game.renderer?.pipelines?.get('MultiPipeline')
  if (!original) return
  const pipeline = getPipeline(scene.game, original)
  if (!pipeline) return
  const selected = []
  function include(sprite) {
    if (sprite?.pipeline !== original || !sprite.visible) return
    sprite.pipeline = pipeline
    selected.push(sprite)
  }
  function restore() {
    for (const sprite of selected) if (sprite.pipeline === pipeline) sprite.pipeline = original
    selected.length = 0
  }
  function player(p) {
    if (!p?._allLayers) return
    for (const layer of p._allLayers) include(layer?.sprite)
    for (const flame of p._swingFlames || []) include(flame)
  }
  function render() {
    const { first, last, values, shaders } = live.scope
    pipeline.values = values
    pipeline.gain = shaders?.[2923]?.value
    pipeline.dirtyColors = true
    if (first <= 1 && last >= 1) include(scene._bg)
    if (first <= 2 && last >= 2) include(level._wdVisual?.mg)
    if (first <= 8 && last >= 8) {
      player(scene._player)
      if (scene._isDual) player(scene._player2)
    }
    if ((first <= 7 && last >= 3) || (first <= 12 && last >= 9)) {
      // The same section lists cover flat depth, low detail and editor play.
      for (let i = Math.max(0,level._visMinSec); i <= level._visMaxSec; i++) {
        const section = level._sections[i]
        if (!section) continue
        for (const sprite of section) {
          if (sprite._wdZLayer == null || sprite._eeCulled) continue
          const slot = slots[sprite._wdZLayer] ?? 7
          if (slot >= first && slot <= last) include(sprite)
        }
      }
    }
    if (first <= 13 && last >= 13) {
      for (const key of groundParts) if (level[key]) for (const node of level[key]) include(node)
      for (const key of groundEdges) include(level[key])
    }
    if (first <= 14 && last >= 14 && level._wdVisual?.ui)
      for (const node of level._wdVisual.ui.values()) include(node)
  }
  function dispose() {
    restore()
    scene.events.off('prerender', render)
    scene.events.off('render', restore)
    scene.events.off('shutdown', dispose)
    pipeline.values = pipeline.gain = null
    level._wdLayerColors = null
  }
  const live = level._wdLayerColors = { dispose }
  scene.events.on('prerender', render)
  scene.events.on('render', restore)
  scene.events.once('shutdown', dispose)
  return live
}

export function syncLayerColors(level, scope) {
  const v = scope?.values
  if (!v || !(v.grayscale || v.sepia || v.invert || v['hue-rotate'] || scope.shaders?.[2923])) {
    level._wdLayerColors?.dispose()
    return
  }
  const live = level._wdLayerColors || attach(level)
  if (live) live.scope = scope
}
