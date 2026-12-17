// node tools/bench-cpu.mjs path/to/baseline [path/to/checkout]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { EventEmitter } from 'node:events'
import assert from 'node:assert/strict'
const roots = [process.argv[2], process.argv[3] || '.'].filter(Boolean)
const parse = [], trail = [], shaders = []
for (const root of roots) {
  const read = path => readFileSync(resolve(root,'assets/scripts/core',path), 'utf8')
  const source = read('level.js')
  const game = read('game-scene.js')
  parse.push(new Function('window', source.slice(source.indexOf('function _decodeTextObjectString'),
    source.indexOf('function parseLevel(')) + '\nreturn parseObject')({isEditor:true}))
  trail.push(new Function('return ({' + game.slice(game.indexOf('  _pushHitboxTrail('),
    game.indexOf('  _getDualSharedSignature(')) + '})._pushHitboxTrail')())
  shaders.push(await import(pathToFileURL(resolve(root,'assets/scripts/platform/shaders.mjs'))))
}
const rows = gunzipSync(Buffer.from(readFileSync('assets/levels/56199846.txt','utf8'),'base64url'))
  .toString().split(';').slice(1).filter(Boolean)
for (const row of rows) for (let i = 1; i < parse.length; i++)
  assert.deepStrictEqual(parse[0](row), parse[i](row))
function time(name, runs) {
  const samples = runs.map(() => [])
  for(let round=0;round<11;round++) {
    for(let i=0;i<runs.length;i++) {
      const index = (round + i) % runs.length
      const t = performance.now()
      runs[index]()
      if(round >= 2) samples[index].push(performance.now()-t)
    }
  }
  console.log(name, samples.map(values => +values.sort((a,b)=>a-b)[4].toFixed(2)))
}
time('Parse ' + rows.length + ' records (ms)', parse.map(fn => () => {
  let checksum = 0
  for (const row of rows) checksum += fn(row)?.x || 0
  assert.ok(Number.isFinite(checksum))
}))
time('One million hitbox samples (ms)', trail.map(push => () => {
  const values = []
  for (let i=0;i<1000000;i++) push(values,i,i,-1,18,false)
  assert.equal(values.length, 180)
  for (let i=0;i<values.length;i++)
    assert.equal(values[((values.head || 0)+i)%180].x, 1000000-180+i)
}))
// Count actual pipeline allocations instead of guessing a GPU compile time.
globalThis.Phaser = {Renderer:{WebGL:{Pipelines:{PostFXPipeline:class {}}}}}
for(const mod of shaders) {
  let total = 0
  const events = new EventEmitter()
  const pipelines = {postPipelineClasses:new Map(),addPostPipeline(name,cls){this.postPipelineClasses.set(name,cls)}}
  const camera = {
    postPipelines:[],
    setPostPipeline(name){this.postPipelines.push(new (pipelines.postPipelineClasses.get(name))());total++},
    getPostPipeline(){return this.postPipelines[0]},
    removePostPipeline(pass){this.postPipelines.splice(this.postPipelines.indexOf(pass),1)},
  }
  const level = {_scene:{events,cameras:{main:camera},game:{renderer:{pipelines}}}}
  for(let i=0;i<100;i++) {
    const state = {}
    mod.runShader(level,{effectId:2916,raw:{176:1}},state)
    mod.stepShaders(level,state,0)
    mod.resetShaders(level,state,true)
  }
  events.emit('shutdown')
  assert.equal(camera.postPipelines.length,0)
  console.log('Pipelines for 100 attempts', total)
}
