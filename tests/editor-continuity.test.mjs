import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const core = name => readFileSync(new URL('../assets/scripts/core/' + name + '.js', import.meta.url), 'utf8')
const window = Object.assign(new EventTarget(), { BeastAnim: { update() {} } })
const { GameScene, LevelEditor } = runInNewContext(core('game-scene') + '\n' + core('level-editor') +
  '\n;({GameScene, LevelEditor})', {
    window, document: new EventTarget(), UIScene: class {}, b: y => 640 - y,
    centerX: 320, screenWidth: 1280, fs: 1, gs: 2, d: 1, playerSpeed: 2, u: 1 / 240,
    WD: { trailEnabled: () => false, renderArea() {} },
  })

function setup() {
  function icon() {
    const sprite = {}
    return {
      _allLayers: [{ sprite }], _worldRotation: () => 0,
      syncSprites(cameraX, cameraY, dt, x) {
        Object.assign(sprite, { x: x + 3, y: 440 + cameraY, scaleX: 1, scaleY: 1 })
      },
      updateJump() {}, checkCollisions() {}, updateGroundRotation() {},
    }
  }
  const scene = Object.assign(Object.create(GameScene.prototype), {
    _editorPlaytestActive: true, _isDual: true, _player: icon(), _player2: icon(),
    _state: { y: 200, yVelocity: 0, onGround: true }, _state2: { y: 200 },
    _playerWorldX: 330, _arrowDualX: 400, _cameraX: 100, _cameraY: 60,
    _editorZoom: 2, _mirrorProgress: () => 0, input: { activePointer: {} },
  })
  new LevelEditor(scene)
  return scene
}

test('the editor draws separate horizontal trails after a dual Arrow turn', () => {
  const scene = setup(), lines = []
  scene._ensureEditorPlaytestTrail = () => ({
    lineStyle() {}, lineBetween(...points) { lines.push(points) },
  })
  scene._drawEditorPlaytestTrailPoint()
  scene._playerWorldX += 5
  scene._arrowDualX -= 8
  scene._drawEditorPlaytestTrailPoint()
  assert.deepEqual(lines, [[330, 440, 335, 440], [400, 440, 392, 440]])
})

test('zoom in a paused playtest preserves both icons relative to their own centers', () => {
  const scene = setup()
  scene._editorPlaytestPaused = true
  scene._syncEditorPlaytestPlayerVisual()
  const x = player => player._allLayers[0].sprite.x
  assert.equal(x(scene._player), 330 * 2 - 100 + 6)
  assert.equal(x(scene._player2), 400 * 2 - 100 + 6)
  scene._arrowDualX = null
  scene._syncEditorPlaytestPlayerVisual()
  assert.equal(x(scene._player2), x(scene._player))
})

// Exercise the playtest loop on an empty level without Phaser's display list.
function simulation() {
  const scene = setup(), audio = []
  const idle = () => {}
  scene._isDual = false
  scene._audio = { update: idle, syncGameplay(seconds) { audio.push(seconds) } }
  scene._level = new Proxy({
    _timeWarp: .5, checkColorTriggers: () => [], checkTouchColorTriggers: () => [],
    _wdEffects: {}, container: {}, topContainer: {}, additiveContainer: {},
  }, { get: (level, key) => level[key] ?? idle })
  scene._cameraXRef = {}
  scene.time = { now: 0 }
  scene._colorManager = { step: idle, getHex: () => 0 }
  scene._bg = { setFlipX: idle, setTint: idle }
  scene._deltaBuffer = scene._physicsFrame = 0
  scene._quantizeDelta = ms => ms * .06
  scene._refreshEditorPlaytestGlowVisibility = scene._updateEditorPlaytestInput = idle
  scene._drawEditorPlaytestTrailPoint = scene._updateEditorPlaytestCameraY = idle
  return { scene, audio }
}

test('editor gameplay synchronizes music once per frame, excluding time warp and pause', () => {
  const { scene, audio } = simulation()
  scene._updateEditorPlaytest(20)
  scene._editorPlaytestPaused = true
  scene._updateEditorPlaytest(100)
  scene._editorPlaytestPaused = false
  scene._level._timeWarp = 2
  scene._updateEditorPlaytest(20)
  assert.deepEqual(audio, [.02, .02])
})

test('editor only records hitboxes when enabled and reuses the same 180 samples', t => {
  const { scene } = simulation()
  t.after(() => { delete window.showHitboxTrail })
  scene._updateEditorPlaytest(20)
  assert.equal(scene._player._hitboxTrail?.length ?? 0, 0)
  window.showHitboxTrail = true
  for (let i = 0; i < 90; i++) scene._updateEditorPlaytest(20)
  const trail = scene._player._hitboxTrail
  assert.equal(trail.length, 180)
  const first = trail[0]
  scene._updateEditorPlaytest(20)
  assert.equal(trail[0], first)
  assert.equal(trail.head, 2)
})

test('editor touch triggers use the second player position during vertical travel', () => {
  const { scene } = simulation()
  scene._isDual = true
  scene._state2.y = 240
  scene._state2.onGround = true
  scene._level._wdEffects.motion = { vertical: true }
  scene._player.stepVerticalArrow = x => x
  scene._player2.stepVerticalArrow = x => x
  scene._areDualBallsOverlapping = () => false
  scene._resolveDualBallOverlap = scene._ensureDualFlyBounds = () => {}
  const calls = []
  for (const kind of ['Color', 'Spawn', 'Move', 'Alpha', 'Stop', 'FollowPlayerY', 'Follow', 'Animation',
    'Toggle', 'PlayerVisibility', 'Shake', 'OnDeath', 'Touch', 'Pickup', 'Count', 'InstantCount']) {
    scene._level['checkTouch' + kind + 'Triggers'] = (x, y) => { calls.push([x, y]); return [] }
  }
  scene._updateEditorPlaytest(10)
  assert.equal(calls.length, 32)
  for (let i = 0; i < calls.length; i += 2) {
    assert.deepEqual(calls[i], [330, 200])
    assert.deepEqual(calls[i + 1], [400, 240])
  }
})
