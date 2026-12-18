import test from 'node:test'
import assert from 'node:assert/strict'
import { runVisual, stepVisual, resetVisual } from '../assets/scripts/platform/visuals.mjs'

const sprite = () => ({
  visible: true, alpha: 1, scene: {}, frame: { name: 'base' }, texture: { key: 'player' },
  setPosition(x,y) { this.x = x; this.y = y; return this },
  setDepth() { return this }, setAlpha() { return this }, setScrollFactor() { return this },
  setScale() { return this }, setRotation() { return this }, setFlip() { return this },
  setTint() { return this }, setOrigin() { return this }, setVisible(v) { this.visible = v; return this },
  destroy() { this.destroyed = true },
})
function setup() {
  const scene = { _bgSpeedX: .1, _bgSpeedY: .1, _cameraX: 20, _cameraY: 10,
    _glitterEmitter: sprite(), scale: { width: 960, height: 540 },
    add: { image: sprite, tileSprite: sprite }, textures: { exists: key => key === 'game_mg_2' } }
  const level = { _scene: scene }
  const state = {}
  return { scene, level, state, run: (effectId,raw = {}) => runVisual(level,{effectId,raw},state),
    step: dt => { stepVisual(level,state,dt); level._wdVisual.draw() } }
}
test('BG and MG scrolling, easing, glitter visibility and reset', () => {
  const { scene, level, run, step, state } = setup()
  run(3606, {143:.8,144:.9})
  run(1819)
  run(3031, {535:2})
  run(3612, {143:.5,144:.4})
  run(2999, {29:40,10:1})
  step(.25)
  assert.deepEqual([scene._bgSpeedX,scene._bgSpeedY,scene._glitterEmitter.visible], [.8,.9,false])
  const layer = level._wdVisual.mg
  assert.deepEqual([layer.tilePositionX,layer.tilePositionY], [10,16])
  assert.equal(structuredClone(state).visual.mg.y,20)
  run(1818)
  step(.75)
  assert.equal(scene._glitterEmitter.visible,true)
  assert.equal(layer.tilePositionY,76)
  resetVisual(level)
  assert.equal(layer.destroyed,true)
  assert.deepEqual([scene._bgSpeedX,scene._bgSpeedY],[.1,.1])
})
test('UI objects follow a camera guide and restore original visibility on reset', () => {
  const { level, run, step } = setup()
  const source = sprite().setPosition(160,215)
  level._groupSprites = { 42:[source], 17:[sprite()] }
  level._getGroupCenter = () => ({ cx:140, cy:200 })
  run(3613,{51:42,71:17})
  step(.02)
  const copy = level._wdVisual.ui.get(source)
  assert.deepEqual([source.visible,copy.x,copy.y],[false,500,285])
  resetVisual(level)
  assert.equal(source.visible,true)
  assert.equal(copy.destroyed,true)
})
test('Ghost images expire after turning off trails', () => {
  const { scene, level, run, step } = setup()
  scene._player = { _playerSpriteLayer:{sprite:sprite()} }
  run(32)
  step(.05)
  const ghost = level._wdVisual.ghosts[0].node
  run(33)
  step(.3)
  assert.equal(ghost.destroyed,true)
  assert.equal(level._wdVisual.ghosts.length,0)
})

test('Sewers light follows its top and bottom guides across the zoomed viewport', () => {
  const { scene, level, run, step } = setup()
  scene.cameras = { main: { zoom: .8, scrollX: 5, scrollY: -70 } }
  scene._colorManager = { getHex:id => id === 15 ? 0 : 0x569500, getOpacity:() => 1 }
  scene.add.image = () => Object.assign(sprite(), {
    setDisplaySize(w,h) { this.w = w; this.h = h; return this },
    setBlendMode() { return this },
    setTint(...colors) { this.colors = colors; return this },
  })
  const guides = level._wdGuides = new Map([
    [5, { cx:10, cy:50 }], [4, { cx:10, cy:470 }],
    [6, { cx:100, cy:0 }], [7, { cx:800, cy:0 }],
  ])
  level._getGroupCenter = id => guides.get(id)
  const raw = { 6:90, 21:15, 22:16, 174:1, 202:4, 203:5, 204:4 }
  run(2903, raw)
  step(.01)
  const node = level._wdVisual.gradients.get('0')
  assert.deepEqual([node.x,node.y,node.w,node.h], [480,340,1200,420])
  assert.deepEqual(node.colors,[0,0,0x569500,0x569500])
  run(2903, { ...raw, 6:-90, 205:6, 206:7 })
  step(.01)
  assert.deepEqual([node.x,node.w], [425,700])
  assert.deepEqual(node.colors,[0x569500,0x569500,0,0])
  run(2903, { 208:1 })
  assert.ok(node.destroyed)
})
