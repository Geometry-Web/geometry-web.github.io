import assert from 'node:assert/strict'
import test from 'node:test'
import { runAudio, stepAudio, resetAudio } from '../assets/scripts/platform/trigger-audio.mjs'

function setup() {
  const tracks = []
  const context = {
    createGain: () => ({ gain: {}, connect() {}, disconnect() {} }),
    createBufferSource() {
      const source = { playbackRate: {}, connect() {}, disconnect() {},
        start(_, at) { this.at = at }, stop() { this.stopped = true } }
      tracks.push(source)
      return source
    },
  }
  const scene = { sound: { context }, cache: { audio: { get: () => ({ duration: 20 }) } },
    _sfxVolume: .5, _audio: { _music: { volume: .8 }, getMusicVolume: () => .8 } }
  const level = { _scene: scene }, state = {}
  return { level, scene, state, tracks, run: (effectId, raw) => runAudio(level, { effectId, raw }, state),
    step: dt => stepAudio(level, state, dt) }
}

test('Song preparation, millisecond loop points, channel editing and cleanup', () => {
  const { level, scene, state, tracks, run, step } = setup()
  run(1934, { 392: 8, 399: 1, 408: 1300, 410: 5000, 413: 1 })
  step(.5)
  assert.equal(tracks.length, 0)
  run(1934, { 400: 1 })
  step(0)
  assert.deepEqual([tracks[0].at, tracks[0].loopEnd, tracks[0].loop], [1.3, 5, true])
  assert.equal(scene._audio._music.volume, 0)
  run(3605, { 419: 1, 404: 12, 414: 1 })
  step(.1)
  assert.equal(tracks[0].playbackRate.value, 2)
  assert.equal(tracks[0].loop, false)
  const checkpoint = structuredClone(state)
  stepAudio(level, checkpoint, .05)
  assert.equal(tracks[0].stopped, true)
  assert.equal(tracks[1].at, 1.6)
  resetAudio(level)
  assert.equal(tracks[1].stopped, true)
  assert.equal(scene._audio._music.volume, .8)
})

test('SFX respect user volume, unique IDs, group edits, and stop', () => {
  const { level, tracks, run, step } = setup()
  for (let i = 0; i < 2; i++) run(3602, { 392: 6, 415: 1, 416: 8, 455: 4 })
  step(.1)
  assert.equal(tracks.length, 1)
  run(3603, { 455: 4, 418: 1, 406: .5, 10: .4 })
  step(.2)
  assert.equal([...level._wdAudio.nodes.values()][0].volume.gain.value, .375)
  run(3603, { 455: 3, 417: 1 })
  step(.1)
  assert.equal(level._wdAudio.nodes.size, 1)
  run(3603, { 416: 8, 417: 1 })
  step(.1)
  assert.equal(level._wdAudio.nodes.size, 0)
  assert.ok(tracks[0].stopped)
})

test('Edit Song tolerates a destroyed Phaser track during loading, playback and reset', () => {
  const { scene, level, run, step } = setup()
  const destroyed = { currentConfig: null, set volume(_) { throw Error('dead track') } }
  scene._audio._music = destroyed
  run(3605, { 418: 1, 406: .5, 10: .2 })
  step(.1)
  scene._audio._music = { currentConfig: {}, volume: .8 }
  step(.1)
  assert.equal(scene._audio._music.volume, .4)
  scene._audio._music.pendingRemove = true
  Object.defineProperty(scene._audio._music, 'volume', { set() { throw Error('dead track') } })
  step(.2)
  resetAudio(level)
})
