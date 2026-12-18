import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { runInNewContext } from 'node:vm'
import { runAdvanced } from '../assets/scripts/platform/advanced.mjs'
import { extraTriggers, passiveTriggers } from '../assets/scripts/platform/effects.mjs'

const read = path => readFileSync(new URL('../assets/' + path, import.meta.url), 'utf8')
const scope = {
  window:{}, WD:{extraTriggers, passiveTriggers},
  Phaser:{GameObjects:{Components:{TransformMatrix:class {}}}},
}
runInNewContext(read('scripts/game/allObjects.js'), scope)
const Level = runInNewContext(read('scripts/core/level.js'), scope)
function rows(floor, ids) {
  const packed = read('levels/' + floor + '.txt')
  return gunzipSync(Buffer.from(packed, 'base64url')).toString().split(';')
    .filter(line => ids.includes(+line.split(',',2)[1])).map(scope.parseObject)
}
function fixture(objects) {
  const level = Object.assign(Object.create(Level.prototype), {
    _scene:{_playerWorldX:0,_state:{y:0}}, _spawnedColumns:new Set(),
    _groupOffsets:{}, _groupOpacity:{}, _groupSprites:{}, _collisionBlocks:[], _nextObjectId:1,
    _pulseTriggers:[], _rotateTriggers:[], _spawnTriggers:[], _toggleTriggers:[], _animationTriggers:[],
    _enterEffectTriggers:[], _enterEffectTriggerIdx:0, _sections:[],
    _pickupTriggers:[], _itemCounts:{}, _activeCountTriggers:[],
    _collisionTriggers:[], _alphaTriggers:[], _timeWarpTriggers:[], _stopTriggers:[], _moveTriggers:[],
    _activeMoveTweens:[], _activeAlphaTweens:[], _activeFollowTweens:[],
    _activeFollowPlayerYTweens:[], _activeRotateTweens:[],
  })
  level.resetSpawnTriggers()
  level.resetCollisionTriggers()
  for (const obj of objects) level._spawnObject(obj)
  return level
}

test('The Sewers enters and exits the player collision zone, spawning both alpha and scale actions once', () => {
  const level = fixture(rows(5002,[1815,1816,1007,2067]))
  const scales = []
  level._executeTimeWarpTrigger = tr => scales.push([tr.effectId,tr.groups[0]])
  const zone = level._collisionBlocks[0]
  level.checkCollisionTriggers(zone.x)
  assert.equal(level._activeCollisionTriggers.length, 2)
  level._scene._playerWorldX = zone.x
  for (const y of [0,zone.y,zone.y,zone.y+100,zone.y+100,zone.y]) {
    level._scene._state.y = y
    level.updateCollisionTriggers()
    level.stepSpawnTriggers(1/240)
  }
  assert.deepEqual(scales,[[2067,64],[2067,65],[2067,64]])
  assert.deepEqual(level._activeAlphaTweens.map(({trig})=>[trig.targetGroup,trig.targetOpacity]),
    [[67,1],[67,0],[67,1]])
})

test('The Cellar moving sensor hits the lower switch and stops only the matching control ID', () => {
  const level = fixture(rows(5003,[1815,1816,1616,901]))
  level._activateSpawnedGroup(155)
  assert.equal(level._activeCollisionTriggers.length,1)
  assert.equal(level._activeMoveTweens[0].trig.controlId,10)
  level._activeMoveTweens.push({trig:{targetGroup:10,controlId:11}})
  level._groupOffsets[154].y = 230
  level.updateCollisionTriggers()
  level.stepSpawnTriggers(1/240)
  assert.equal(level._activeMoveTweens.length,2)
  level._groupOffsets[154].y = 250
  level.updateCollisionTriggers()
  level.stepSpawnTriggers(1/240)
  assert.equal(level._activeCollisionTriggers.length,0)
  assert.equal(level._activeMoveTweens.length,1)
  assert.equal(level._activeMoveTweens[0].trig.controlId,11)
})

test('A group Stop affects the source actions without cancelling unrelated actions on the same object', () => {
  const level = fixture([])
  const source = {trig:{groups:[4,15],targetGroup:27}}
  const other = {trig:{groups:[12],targetGroup:15}}
  level._activeMoveTweens = [source,other]
  level._activeAlphaTweens = [source,other]
  level._executeStopTrigger({targetGroup:15})
  assert.deepEqual(level._activeMoveTweens,[other])
  assert.deepEqual(level._activeAlphaTweens,[other])
})

test('Secret Hollow instant collisions use the rectangular sensor and respect dual, mini and inactive players', () => {
  const level = fixture(rows(5004,[1816]))
  const zone = level._collisionBlocks.find(b=>b.blockId===17)
  assert.equal(zone.halfX,120)
  assert.equal(zone.halfY,60)
  const s = level._scene, fired = []
  level._queueSpawnTrigger = tr => fired.push(tr.targetGroup)
  const fire = (p1,p2) => runAdvanced(level,
    {effectId:3609,raw:{51:1,71:2,138:p1,200:p2,95:17}}, {})
  s._playerWorldX = zone.x + 142
  s._state.y = zone.y
  s._state2 = {y:zone.y}
  fire(1,0)
  s._state.isMini = true
  fire(1,1)
  s._isDual = true
  fire(1,1)
  s._state2.isDead = true
  fire(0,1)
  s._state.isMini = false
  s._state.y += 90
  fire(1,0)
  assert.deepEqual(fired,[1,2,1,2,2])
})

test('Each of the 28 Sewers pickups activates its counter, sound and local particles', () => {
  const level=fixture(rows(5002,[1817,3602]))
  const yellow=rows(5002,[1614]).filter(obj=>+obj._raw[51]===4)
  const effects=[],events=[]
  level._executeTimeWarpTrigger=tr=>effects.push(tr)
  level._wdPushEvent=code=>events.push(code)
  assert.equal(yellow.length,28)
  for(const coin of yellow) {
    level._collectCoinActions({coinId:coin.id,_collectRaw:coin._raw,x:coin.x*2,y:coin.y*2},level._scene._state)
  }
  assert.equal(level._itemCounts[2],28)
  assert.equal(events.filter(code=>code===63).length,28)
  const particles=effects.filter(t=>t.effectId===3608)
  assert.equal(particles.length,28)
  assert.equal(particles[0].raw[51],100)
  assert.equal(particles[0].origin.cx,yellow[0].x*2)
  assert.equal(effects.filter(t=>t.effectId===3602).length,56)
})

test('Small coins can update item counts or switch off a group without firing it', () => {
  const level=fixture([])
  level._collectCoinActions({coinId:1614,_collectRaw:{80:8}})
  assert.equal(level._itemCounts[8],1)
  level._collectCoinActions({coinId:1614,_collectRaw:{80:8,78:1}})
  assert.equal(level._itemCounts[8],0)
  level._collectCoinActions({coinId:1614,_collectRaw:{51:5,56:0}})
  assert.equal(level._groupToggledOff[5],true)
})

test('Sewers simultaneous remaps move independent targets with the same ordered spawn columns', () => {
  const level=fixture(rows(5002,[1268,901,1585]))
  const calls=[]
  level._startMoveTriggerTween=t=>calls.push(t.targetGroup)
  const switches=level._spawnTriggers.filter(t=>t.targetGroup===22 && [30,40,49].includes(t.remap?.[21]))
  assert.equal(switches.length,3)
  for(const tr of switches)level._queueSpawnTrigger(tr)
  level.stepSpawnTriggers(.001)
  assert.deepEqual(calls,[30,40,49])
  assert.ok(level._moveTriggers.some(t=>t.groups.includes(22)&&t.targetGroup===21))
})

test('The Tower touch switch applies its own remap on every new crossing', () => {
  const level=fixture(rows(5001,[1268,901]))
  const button=level._spawnTriggers.find(t=>t.remap?.[22]===23 && t.touchTriggered)
  const hits=[]
  level._startMoveTriggerTween=t=>hits.push(t.targetGroup)
  const touch=(x,y)=>{
    level.updateTouchContacts(x,y)
    level.checkTouchSpawnTriggers(x,y)
    level.stepSpawnTriggers(.001)
  }
  touch(button.x,button.y)
  touch(button.x,button.y)
  touch(button.x+1000,button.y)
  touch(button.x,button.y)
  assert.equal(hits.filter(id=>id===23).length,2)
})

test('The Cellar button redirects its nested sequence, its toggle and its moving platform', () => {
  const level=fixture(rows(5003,[1268,1049,901,3620,1616]))
  const calls=[]
  level._executeTimeWarpTrigger=t=>calls.push(t.effectId)
  level._executeStopTrigger=t=>calls.push([t.targetGroup,t.action])
  level._startMoveTriggerTween=t=>calls.push(t.targetGroup)
  level._executeToggleTrigger=t=>calls.push(t.targetGroup)
  const button=level._spawnTriggers.find(t=>t.targetGroup===285 && t.remap?.[284]===289)
  level._queueSpawnTrigger(button)
  level.stepSpawnTriggers(.001)
  assert.ok(calls.includes(289)&&calls.includes(292))
  assert.ok(calls.includes(3620))
  assert.deepEqual(calls.find(Array.isArray),[423,1])
})

test('Rotate, Pulse and Collision wait for a touch and rearm only after both players leave', () => {
  const parse=id=>scope.parseObject('1,'+id+',2,250,3,80,11,1,87,1,51,20,80,2,95,3,128,5,129,0.5')
  const level=fixture([1346,1006,1815].map(parse))
  const calls=[]
  level._startRotateTriggerTween=t=>calls.push('rotate')
  level._startPulseTrigger=t=>calls.push('pulse')
  level._armCollisionTrigger=t=>calls.push('sensor')
  level._pulseTriggerIdx=level._rotateTriggerIdx=0
  level.checkRotateTriggers(550)
  level.checkPulseTriggers(550)
  level.checkCollisionTriggers(550)
  assert.deepEqual(calls,[])
  const step=(x,y,y2=null)=>{
    level.updateTouchContacts(x,y,y2)
    level.checkTouchRotateTriggers(x,y,y2)
    level.checkTouchPulseTriggers(x,y,y2)
    level.checkTouchCollisionTriggers(x,y,y2)
  }
  step(350,220)
  assert.deepEqual(calls,[])
  step(350,160)
  step(350,160,160)
  step(350,400,160)
  step(350,400)
  step(350,160)
  assert.deepEqual(calls,['rotate','pulse','sensor','rotate','pulse','sensor'])
})
test('Enter effects wait for contact in both axes and rearm after a new attempt', () => {
  const level=fixture([scope.parseObject('1,23,2,50,3,150,11,1')])
  const [effect]=level._enterEffectTriggers
  assert.ok(effect.effect)
  level.resetEnterEffectTriggers()
  for (let i=0;i<2;i++) {
    level.checkEnterEffectTriggers(101)
    level.checkTouchEnterEffects(101,10)
    assert.equal(level._activeEnterEffect,0)
    level.checkTouchEnterEffects(101,300)
    assert.equal(level._activeEnterEffect,effect.effect)
    assert.equal(level._activeExitEffect,effect.effect)
    level.resetEnterEffectTriggers()
  }
})

test('Moved and rotated touch zones obey group toggles, mini size and one-shot activation', () => {
  const level=fixture([scope.parseObject('1,901,2,50,3,50,11,1,51,7,57,4,6,90,128,4,129,0.5')])
  level._groupOffsets[4]={x:700,y:-50}
  level._scene._state.isMini=true
  const hits=[]
  level._startMoveTriggerTween=t=>hits.push(t.targetGroup)
  level.checkTouchMoveTriggers(100,100)
  level.checkTouchMoveTriggers(835,150)
  level._groupToggledOff={4:true}
  level.checkTouchMoveTriggers(800,250)
  assert.deepEqual(hits,[])
  level._groupToggledOff={}
  level.checkTouchMoveTriggers(800,250)
  level.updateTouchContacts(0,0)
  level.checkTouchMoveTriggers(800,250)
  assert.deepEqual(hits,[7])
})
test('Pause and resume preserve tween progress and leave other controls running', () => {
  const level=fixture([])
  const a={trig:{groups:[3],controlId:44},elapsed:.3},b={trig:{groups:[3],controlId:45}}
  level._activeMoveTweens=[a,b]
  level._executeStopTrigger({targetGroup:44,useControlId:true,action:1})
  assert.ok(a.paused&&!b.paused)
  level._executeStopTrigger({targetGroup:44,useControlId:true,action:2})
  assert.ok(!a.paused)
  assert.equal(a.elapsed,.3)
  assert.deepEqual(level._activeMoveTweens,[a,b])
})
