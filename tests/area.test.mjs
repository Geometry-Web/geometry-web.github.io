import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {runArea,stepArea,resetArea,renderArea} from '../assets/scripts/platform/area.mjs'

function fixture(objects=[]){
  const s={active:true,visible:true,x:100,y:0,alpha:.8,rotation:0,scaleX:1,scaleY:1,
    tintTopLeft:0xffffff,setTint(hex){this.tintTopLeft=hex}}
  const state={},groups=[],spawns=[]
  const level={_groupSprites:{1:[s]},_sections:[[s]],_sourceLevelObjects:objects,
    _scene:{_cameraX:0,cameras:{main:{width:800}},_colorManager:{getHex:()=>0xff0000}},
    _groupOffsets:{},_groupRotations:{},_getGroupCenter:()=>({cx:0,cy:0}),
    _applyGroupTransforms:set=>groups.push([...set]),_queueSpawnTrigger:t=>spawns.push(t),
    _wdEffects:state}
  return {level,state,s,groups,spawns,fire:(effectId,raw)=>runArea(level,{effectId,raw},state)}
}

test('Animate group references any frame once and preserves independent offsets',()=>{
  const {level,state,fire,spawns,groups}=fixture([
    {id:3032,x:30,y:50,_raw:{374:2,6:90,128:2,71:58,557:0.1,57:'6'}},
    {id:3032,x:10,y:10,_raw:{10:2,51:1,379:1}},
    {id:3032,x:20,y:30,_raw:{374:1,375:1,57:'6',71:57}},
  ])
  fire(3033,{76:6,51:5,520:2,521:-.5,545:1})
  stepArea(level,state,2)
  assert.deepEqual(level._groupOffsets[5],{x:-10,y:-40})
  assert.deepEqual(groups,[[5]])
  level._groupOffsets[5].x+=10
  const resumed=structuredClone(state)
  stepArea(level,resumed,2)
  assert.deepEqual(level._groupOffsets[5],{x:-10,y:-80})
  assert.deepEqual(spawns,[{targetGroup:57,delay:0},{targetGroup:58,delay:.1}])
  assert.equal(level._groupRotations[5].totalRad,Math.PI/2)
  assert.equal(resumed.scales[5].x,2)
  assert.equal(resumed.keyframes.length,0)
})

test('Area effects layer, edit, stop and restore without accumulating between frames',()=>{
  const {s,level,state,fire}=fixture()
  const base={51:1,57:'7.8',71:2,222:100}
  fire(3006,{...base,241:1,237:5,239:10})
  fire(3007,{...base,271:90})
  fire(3008,{...base,233:2,235:3})
  fire(3009,{...base,275:0})
  fire(3010,{...base,260:1,265:1})
  renderArea(level)
  assert.deepEqual([s.x,s.y,s.rotation,s.scaleX,s.scaleY,s.alpha,s.tintTopLeft],[105,-10,Math.PI/4,1.5,2,.4,0xff7f7f])
  fire(3011,{51:8,237:25,239:-99,10:1})
  stepArea(level,state,.5)
  renderArea(level)
  renderArea(level)
  assert.deepEqual([s.x,s.y,s.alpha],[115,-10,.4])
  fire(3024,{51:7})
  renderArea(level)
  assert.deepEqual([s.x,s.y,s.rotation,s.scaleX,s.scaleY,s.alpha,s.tintTopLeft],[100,0,0,1,1,.8,0xffffff])
})

test('Enter effects use object channels and restore tint on reset',()=>{
  const {s,level,state,fire}=fixture([{_eeObjectId:9,_raw:{343:4}}])
  s._eeObjectId=9
  fire(3020,{344:2,222:100,275:0})
  fire(3021,{344:4,222:100,260:1,265:1})
  renderArea(level)
  assert.equal(s.alpha,.8)
  assert.equal(s.tintTopLeft,0xff7f7f)
  fire(3023,{344:4})
  renderArea(level)
  assert.equal(s.tintTopLeft,0xffffff)
  fire(3020,{344:4,222:100,275:0})
  renderArea(level)
  assert.equal(s.alpha,.4)
  resetArea(level,state)
  assert.equal(s.alpha,.8)
  assert.deepEqual(state,{})
})

test('All bundled Tower and Dash animations resolve and finish with finite transforms',()=>{
  for(const id of [22,5001,5002,5003,5004]){
    const file=readFileSync(new URL('../assets/levels/'+id+'.txt',import.meta.url),'utf8')
    const rows=gunzipSync(Buffer.from(file,'base64')).toString().split(';')
    const objects=rows.filter(s=>s.startsWith('1,3032,')||s.startsWith('1,3033,')).map(s=>{
      const fields=s.split(','),r={}
      for(let i=0;i<fields.length;i+=2)r[fields[i]]=fields[i+1]
      return {id:+r[1],x:+r[2],y:+r[3],_raw:r}
    })
    const {level,state,fire}=fixture(objects)
    const animations=objects.filter(o=>o.id===3033)
    assert.ok(animations.length)
    for(const anim of animations){
      fire(3033,anim._raw)
      assert.ok(state.keyframes.length,'level '+id+' group '+anim._raw[76])
      stepArea(level,state,.016)
      stepArea(level,state,300)
      assert.equal(state.keyframes.length,0)
    }
    for(const off of Object.values(level._groupOffsets))assert.ok(Number.isFinite(off.x+off.y))
  }
})
