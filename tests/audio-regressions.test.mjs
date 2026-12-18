import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { runAudio, stepAudio } from '../assets/scripts/platform/trigger-audio.mjs'

const source = readFileSync(new URL('../assets/scripts/core/audio.js', import.meta.url), 'utf8')
function setup(key = 'track') {
  const window = { currentlevel: [key], allLevels: [[key, 'Track']], settingsMap: {kA13: 1} }
  const Manager = runInNewContext(source + '\nAudioManager', { window, localStorage: {getItem: () => null} })
  const loader = Object.assign(new EventEmitter(), { audio() {}, isLoading: () => true })
  const ctx = {
    currentTime: 0,
    createGain: () => ({gain:{},connect(){},disconnect(){}}),
    createBufferSource: () => ({
      playbackRate:{setValueAtTime(value){this.value=value}},
      start(_,offset){this.offset=offset}, stop(){}, connect(){}, disconnect(){},
    }),
  }
  const scene = {
    load: loader, game: { sound: { context: ctx } },
    cache: { audio: { exists: () => false, get: () => ({duration: 30}) } },
    sound: { add: key => ({ key, duration: 30, play(){this.isPlaying=true}, setRate(v){this.rate=v} }) },
    tweens: { add() {} },
  }
  const audio = scene._audio = new Manager(scene)
  const level = scene._level = { _scene: scene, _wdEffects: {} }
  return { window, audio, scene, loader, ctx, level }
}

test('delayed fade starts at the level offset plus unpaused gameplay time', () => {
  const { audio, scene, loader } = setup()
  audio.fadeInMusic(100)
  audio.syncGameplay(.4)
  scene._paused = true
  audio.syncGameplay(8)
  scene._paused = false
  scene.cache.audio.exists = () => true
  loader.emit('complete')
  assert.equal(audio._music.seek, 1.4)
  audio.syncGameplay(.5)
  assert.equal(audio._music.seek, 1.9)
})

test('a late decode for a stopped attempt cannot replace a new load of the same ID', async () => {
  const { window, audio, ctx } = setup('ng_song_123')
  const pending = []
  window.SongDB.load = async () => new ArrayBuffer(4)
  ctx.decodeAudioData = () => new Promise(resolve => pending.push(resolve))
  audio.startMusic()
  await new Promise(resolve => setImmediate(resolve))
  audio.stopMusic()
  audio.startMusic(12)
  await new Promise(resolve => setImmediate(resolve))
  pending[0]({duration: 21})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(audio._music, null)
  pending[1]({duration: 10})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(audio._music.duration, 10)
  assert.equal(audio._music.seek, 3)
})

test('Edit Song advances the main sync target at the edited rate without double-counting speed', () => {
  const { scene, level, audio } = setup()
  scene.cache.audio.exists = () => true
  audio.startMusic()
  scene.sound.context = scene.game.sound.context
  runAudio(level, {effectId: 3605, raw: {419: 1, 404: 12}}, level._wdEffects)
  stepAudio(level, level._wdEffects, 0)
  assert.equal(audio._music.rate, 2)
  audio.syncGameplay(.5)
  assert.equal(audio._music.seek, 2)
})

test('paused trigger song resumes from the elapsed audio time across time warp', () => {
  const { scene, level, ctx } = setup()
  scene.sound.context = ctx
  level._timeWarp = .5
  const state = level._wdEffects
  runAudio(level, {effectId: 1934, raw: {392: 123, 408: 1000}}, state)
  stepAudio(level, state, 0)
  stepAudio(level, state, .25)
  scene._paused = true
  level._wdAudio.checkPause()
  stepAudio(level, state, .5)
  scene._paused = false
  stepAudio(level, state, 0)
  assert.equal([...level._wdAudio.nodes.values()][0].source.offset, 1.5)
})
