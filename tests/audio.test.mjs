import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../assets/scripts/core/audio.js',import.meta.url),'utf8')
const window = {currentlevel:['track'], speedHack:1.5}
const Manager = runInNewContext(source.slice(source.indexOf('class AudioManager'))+'\nAudioManager', {
  window, localStorage: {getItem:()=>null},
})
test('Song time catches up after stalls, respects pause and tracks late downloads', () => {
  const manager = new Manager({})
  const song=manager._music={key:'track',duration:35,seek:4,isPlaying:true}
  manager._songClock=0
  manager._syncDelay=.4
  manager.syncGameplay(.5)
  assert.equal(song.seek,.5)
  song.seek=.96
  manager.syncGameplay(.5)
  assert.equal(song.seek,.96)
  song.isPlaying=false
  manager.syncGameplay(.5)
  assert.equal(manager._songClock,1)
  manager._pendingMusicLoadKey='track'
  manager.syncGameplay(.5)
  assert.equal(manager._pendingMusicLoadOffset,.5)
})

test('A custom track maintains the correct rate and position after pause and seek', () => {
  const ctx = {
    currentTime:0,
    createGain:()=>({gain:{},connect(){},disconnect(){}}),
    createBufferSource:()=>({
      playbackRate:{setValueAtTime(value){this.value=value}},
      start(_,offset){this.offset=offset}, stop(){}, connect(){}, disconnect(){},
    }),
  }
  const manager = new Manager({game:{sound:{context:ctx}}})
  manager._playOnlineBuffer({duration:20},1)
  ctx.currentTime=2
  manager.pauseMusic()
  assert.equal(manager._music.seek,4)
  ctx.currentTime=5
  manager.resumeMusic()
  assert.equal(manager._onlineSource.offset,4)
  assert.equal(manager._onlineSource.playbackRate.value,1.5)
  manager._music.setRate(.5)
  ctx.currentTime=7
  assert.equal(manager._music.seek,5)
  manager._music.seek=10
  assert.equal(manager._onlineSource.offset,10)
  assert.equal(manager._onlineSource.playbackRate.value,.5)
  manager.stopMusic()
  assert.equal(manager._onlineSource,null)
})
