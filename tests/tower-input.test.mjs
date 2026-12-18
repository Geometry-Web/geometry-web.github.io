import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { startTower, towerMove, towerSpawn } from '../assets/scripts/platform/tower.mjs'

const gameplay = readFileSync(new URL('../assets/scripts/core/game-scene.js', import.meta.url), 'utf8')

function open(t, objects = []) {
  const window = Object.assign(new EventTarget(), {
    currentlevel: ['', '', 'level_5001'], levelObjects: objects, keybinds: { jump: ['ArrowUp'] },
  })
  const document = Object.assign(new EventTarget(), {
    body: { append(node) { this.controls = node } },
    createElement: () => ({
      children: [], hidden: false, append(node) { this.children.push(node) },
      setAttribute() {}, setPointerCapture() {}, remove() { this.removed = true },
    }),
  })
  const GameScene = runInNewContext(gameplay + '\nGameScene', { window, document, UIScene: class {} })
  const events = []
  const scene = Object.assign(Object.create(GameScene.prototype), {
    events: new EventEmitter(), game: { canvas: {} }, _state: {}, _state2: {}, _player: {},
    _level: { _wdPushEvent(id) { events.push(id) } }, _audio: { playEffect() {} },
    input: { activePointer: { isDown: false }, resetPointers() { this.activePointer.isDown = false } },
  })
  Object.assign(globalThis, { window, document, centerX: 240 })
  t.after(() => {
    scene.events.emit('shutdown')
    delete globalThis.window
    delete globalThis.document
    delete globalThis.centerX
  })
  startTower(scene)
  towerSpawn(scene)
  const controls = document.body.controls
  const [left, right] = controls.children
  const key = (type, code) => window.dispatchEvent(Object.assign(new Event(type), { code }))
  const down = (node, pointerId) => node.onpointerdown({ button: 0, pointerId, preventDefault() {} })
  return { scene, controls, left, right, key, down, events, move: () => towerMove(scene, 10, .2) }
}

test('direction buttons keep independent fingers and keyboard aliases', t => {
  const { left, right, down, key, move } = open(t)
  down(right, 1)
  down(right, 2)
  right.onlostpointercapture({pointerId: 1})
  assert.equal(move(), 10)
  down(left, 3)
  assert.equal(move(), 0)
  right.onpointercancel({pointerId: 2})
  assert.equal(move(), -10)
  key('keydown', 'KeyA')
  left.onpointerup({pointerId: 3})
  assert.equal(move(), -10)
  key('keyup', 'KeyA')
  assert.equal(move(), 0)
})

test('releasing a canvas jump while holding movement does not latch Jump', t => {
  const { scene, left, key } = open(t)
  const held = (...targets) => scene._otherJumpInputHeld({event:{touches: targets.map(target=>({target}))}})
  assert.equal(held(left), false)
  assert.equal(held(left, scene.game.canvas), true)
  key('keydown', 'KeyW')
  assert.equal(held(left), true)
  key('keyup', 'KeyW')
  assert.equal(held(), false)
})

test('blur, page hide and pause discard stale pointer holds and clean up on shutdown', t => {
  const { scene, controls, right, down, key, move } = open(t)
  for (const event of ['blur', 'pagehide', 'visibilitychange']) {
    down(right, 42)
    key('keydown', 'KeyD')
    scene.input.activePointer.isDown = scene._state.upKeyDown = scene._state.queuedHold = true
    document.hidden = event === 'visibilitychange'
    ;(document.hidden ? document : window).dispatchEvent(new Event(event))
    assert.equal(move(), 0)
    assert.equal(scene._state.queuedHold || scene._state.upKeyDown || scene.input.activePointer.isDown, false)
  }
  down(right, 43)
  scene._paused = true
  scene.events.emit('postupdate')
  assert.equal(controls.hidden, true)
  scene._paused = false
  scene.events.emit('postupdate')
  assert.equal(move(), 0)
  scene.events.emit('shutdown')
  assert.equal(controls.removed, true)
  scene._state.upKeyDown = true
  window.dispatchEvent(new Event('blur'))
  assert.equal(scene._state.upKeyDown, true)
})

test('respawn clears the old moving support, respects checkpoint flags and emits one event', t => {
  const flags = [{62: '1'}, {121:'1'}, {11:'1'}].map(_raw=>({id:2063, x:90, y:135, _raw}))
  const { scene, move, events } = open(t, flags)
  move()
  assert.deepEqual(events, [60])
  scene._player._towerSupport = {}
  scene._state.canJump = true
  towerSpawn(scene)
  assert.equal(scene._player._towerSupport, null)
  assert.equal(scene._state.canJump, false)
  move()
  move()
  assert.deepEqual(events, [60, 64])
})
