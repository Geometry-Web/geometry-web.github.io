import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { shaderFields, runShader, stepShaders, resetShaders } from '../assets/scripts/platform/shaders.mjs'

const ids = [2905, 2907, 2909, 2910, 2911, 2912, 2913, 2914, 2915, 2916, 2917, 2923, 2924]
const fire = (level, state, effectId, raw) => runShader(level, { effectId, raw }, state)

test('the full shader set has editable fields, finite parameters, and cloneable checkpoints', () => {
  assert.deepEqual(Object.keys(shaderFields).map(Number), ids)
  const level = {}, state = {}
  for (const id of ids) fire(level, state, id, {
    10: '0.5', 175: '1', 176: '0.8', 179: '1', 180: '2', 189: '1', 191: '1', 512: 'bad',
  })
  stepShaders(level, state, 0.25)
  const restored = structuredClone(state)
  assert.deepEqual(restored, state)
  for (const id of ids) assert.ok(Object.values(restored.shaders[id].value).every(Number.isFinite))
  stepShaders(level, restored, 1)
  assert.equal(restored.shaders[2905], undefined)
  assert.equal(restored.shaders[2907], undefined)
  assert.equal(restored.shaders[2916].value[176], 0.8)
  assert.equal(state.shaders[2916].value[176], 0.4)
  assert.equal(level._wdShaderPass, undefined, 'no renderer required when replaying a checkpoint')
})

test('interrupted transitions start at current values and empty axes fade back independently', () => {
  const level = {}, state = {}
  fire(level, state, 2910, { 180: 6, 189: -4, 10: 1 })
  stepShaders(level, state, 0.5)
  assert.equal(state.shaders[2910].value[180], 3)
  fire(level, state, 2910, { 188: 1, 10: 1 })
  stepShaders(level, state, 0.5)
  assert.equal(state.shaders[2910].value[180], 1.5)
  assert.equal(state.shaders[2910].value[189], -2)
  fire(level, state, 2910, {})
  fire(level, state, 2923, { 176: 1, 175: 1, 191: 1 })
  stepShaders(level, state, 0)
  assert.deepEqual(state.shaders, {})
})

test('one camera pass processes concurrent effects and releases resources on reset or shutdown', (t) => {
  const original = globalThis.Phaser
  t.after(() => { globalThis.Phaser = original })
  const uniforms = {}
  class PostFXPipeline {
    set4f(name, ...components) {
      assert.ok(components.every(Number.isFinite), name)
      uniforms[name] = components
    }
    bindAndDraw() {}
  }
  globalThis.Phaser = { Renderer: { WebGL: { Pipelines: { PostFXPipeline } } } }
  const pipelines = {
    postPipelineClasses: new Map(),
    addPostPipeline(name, ctor) { this.postPipelineClasses.set(name, ctor) },
  }
  const camera = {
    width: 1280, height: 720, scrollX: 0, scrollY: 0, zoom: 1,
    postPipelines: [],
    setPostPipeline(name) { this.postPipelines.push(new (pipelines.postPipelineClasses.get(name))()) },
    getPostPipeline() { return this.postPipelines[0] },
    removePostPipeline(pass) { this.postPipelines.splice(this.postPipelines.indexOf(pass), 1) },
  }
  const events = new EventEmitter()
  const level = { _scene: { cameras: { main: camera }, game: { renderer: { pipelines } }, events } }
  const state = { restrictedShader: true }
  fire(level, state, 2916, { 176: 1 })
  stepShaders(level, state, 0)
  assert.equal(camera.postPipelines.length, 0)
  state.restrictedShader = false
  for (const id of ids) fire(level, state, id, { 176: 0.5, 180: 1, 189: 2, 179: 1 })
  stepShaders(level, state, 0.2)
  stepShaders(level, state, 0.2)
  assert.equal(camera.postPipelines.length, 1)
  assert.equal(events.listenerCount('shutdown'), 1)
  camera.getPostPipeline().onDraw({})
  assert.deepEqual(uniforms.steps.slice(2), [1, 2])
  assert.equal(uniforms.gain[0], 0.5)
  assert.ok(uniforms.bulge[2] > 0 && uniforms.pinch[2] < 0)
  const checkpoint = structuredClone(state)
  state.restrictedShader = true
  stepShaders(level, state, 0)
  assert.equal(camera.getPostPipeline().active, false)
  const originalPass = camera.getPostPipeline()
  resetShaders(level, state, true)
  assert.equal(originalPass.active, false)
  stepShaders(level, checkpoint, 0)
  assert.equal(camera.getPostPipeline(), originalPass)
  assert.equal(originalPass.active, true)
  resetShaders(level, state)
  assert.equal(camera.postPipelines.length, 0)
  assert.equal(events.listenerCount('shutdown'), 0)
  assert.equal(state.shaders, undefined)
  stepShaders(level, checkpoint, 0)
  assert.equal(camera.postPipelines.length, 1)
  events.emit('shutdown')
  assert.equal(camera.postPipelines.length, 0)
  assert.equal(level._wdShaderPass, null)
})
