// Run with `node tests/perf-game.mjs [path-to-baseline]`. Isolate selected
// gameplay CPU paths from loading, GPU and audio in the same Edge process.
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' },
)
try {
  const page = await browser.newPage()
  await page.addScriptTag({ path: 'assets/scripts/libs/phaser.min.js' })
  const sources = [process.argv[2], '.'].filter(Boolean).map(folder =>
    ['level.js','player.js'].map(file => readFileSync(join(folder, 'assets/scripts/core', file), 'utf8')).join('\n'))
  const results = await page.evaluate(async sources => {
    const scene = await new Promise(resolve => {
      new Phaser.Game({ type: Phaser.HEADLESS, audio: { noAudio: true }, scene: { create() { resolve(this) } } })
    })
    const builds = sources.map(source => new Function('window', 'centerX', 'screenWidth',
      'const jumpPadType = "jump_pad", jumpRingType = "jump_ring";\n' +
      source + '\nreturn {Level:window.LevelObject, Collider, PlayerObject, PlayerState}')(
        { allobjects: () => ({}), noClip:true }, 0, 1138))
    const results = []
    function measure(label, runs, count = 7) {
      const samples = runs.map(() => [])
      let checksum
      for (let n = 0; n < count + 2; n++) {
        for (let i = 0; i < runs.length; i++) {
          const index = (i + n) % runs.length
          const start = performance.now()
          const value = runs[index]()
          const elapsed = performance.now() - start
          if (n > 1) samples[index].push(elapsed)
          if (checksum !== undefined && checksum !== value) throw Error(label + ': output changed')
          checksum = value
        }
      }
      const ms = samples.map(times => +times.sort((a,b) => a-b)[count >> 1].toFixed(2))
      results.push({ label, ms, checksum })
    }
    for (const density of [1, 16]) {
      measure('10k physics steps, 200k colliders, rows=' + density, builds.map(({Level, Collider, PlayerObject, PlayerState}) => {
        const level = Object.assign(Object.create(Level.prototype), {
          _collisionSections: [], _collisionRevision: 0, _nearbyBuffer: [],
          getFloorY: () => -500, getCeilingY: () => null,
        })
        for (let i = 0; i < 200000; i++) {
          const c = new Collider('hazard', Math.floor(i / density) * 60, (i % density) * 60, 46, 46, i % 3 === 1 ? 35 : 0)
          if (!(i % 6)) c._eeGroups = [2]
          level._addCollisionToSection(c)
        }
        const player = Object.assign(Object.create(PlayerObject.prototype), {
          p: new PlayerState(), _rotation: 0.12, _gameLayer: level, _scene: {},
          _touchingOrbObjects: new Set(), _nextOrbTouches: new Set(),
          noclipStats: { deathFrames: 0, totalFrames: 0, deaths: 0 },
        })
        return () => {
          let contacts = 0
          for (let i = 0; i < 10000; i++) {
            player.p.y = 90 + 120 * Math.sin(i / 150)
            player.checkCollisions(150 + i * 2.6)
            if (player.p.diedThisFrame) contacts++
          }
          return contacts
        }
      }))
    }
    measure('10k collision triggers, 500 blocks', builds.map(({Level}) => {
      const level = Object.assign(Object.create(Level.prototype), {
        _collisionBlocks: Array.from({ length:500 }, (_,i) => ({
          x: i * 100, y: 0, dynamic: !!(i % 2), blockId: i % 100, half: 30,
        })),
      })
      return () => {
        let hits = 0
        for (let i = 0; i < 10000; i++) hits += level._collisionBlocksTouch(i % 100, (i + 1) % 100)
        return hits
      }
    }))
    const objects = Array.from({ length: 200000 }, (_,i) => ({ id: i % 5000 === 0 ? 747 : i % 5000 === 2 ? 749 : 1, x:i, y:i }))
    measure('200k records, 40 portal pairs', builds.map(({Level}) => () =>
      Level.prototype._normalizeTeleportPortals(objects).length))
    measure('200k group reads', builds.map(({Level}) => () => {
      let n = 0
      for (const obj of objects) n += Level.prototype._getLevelObjectGroupIds(obj).length
      return n
    }))
    const sprites = Array.from({length:200000}, () => [{}])
    measure('reset 200k sprite lists', builds.map(({Level}) => {
      const level = Object.assign(Object.create(Level.prototype), {
        objectSprites:sprites, objects:[], _audioScaleSprites:[], _coinSprites:[],
        _secretCoinRunCollected:new Set(), _userCoinRunCollected:new Set(),
      })
      return () => { level.resetObjects(); return level.objectSprites.length }
    }))
    const layers = builds.map(({Level}) => Object.assign(Object.create(Level.prototype), {
      _scene: scene, _flatDepth: true, _sectionContainers: [], _sections: [], _coinSprites: [],
      container: scene.add.container(), additiveContainer: scene.add.container(),
    }))
    measure('8k Phaser section pairs', layers.map(l => () => {
      for (let i = 0; i < 8000; i++) l._ensureSectionContainer(i)
      l._sectionContainers = []
      l._sectionPages = []
      l.container.removeAll(true)
      l.additiveContainer.removeAll(true)
      return l.container.length
    }), 5)
    for (const l of layers) {
      for (let i = 0; i < 8000; i++) {
        const parentContainer = l._ensureSectionContainer(i).normal
        if (i < 8) continue
        l._sections[i] = Array.from({ length: 25 }, () => ({
          _eeSectionIndex:i, scene, parentContainer,
        }))
      }
    }
    measure('first cull, 8k offscreen sections', layers.map(l => () => {
      l._visMinSec = -1
      l.updateVisibility(0)
      return l._visMaxSec
    }))
    // Move the camera across both storage page boundaries and backwards.
    // Every image should have exactly one owner and retain its depth order.
    for (const {Level} of builds) {
      const l = Object.assign(Object.create(Level.prototype), {
        _scene: scene, _flatDepth: true, _sectionContainers: [], _sections: [], _coinSprites: [],
        _visMinSec: -1, _visMaxSec: -1, _spawnOrderCounter: 0,
        container: scene.add.container(), additiveContainer: scene.add.container(),
      })
      const images = Array.from({length:600}, (_, i) => {
        const image = scene.add.image(i*200, 0, '__WHITE')
        image._eeWorldX = image.x
        image._eeLayer = i % 2
        image._eeZDepth = i % 3
        l._addToSection(image)
        return image
      })
      for (const x of [0, 600, 800, 51000, 52200, 101800, 103000, 1000, 0]) {
        l.updateVisibility(x)
        const expected = images.filter(s => l._isFlatSectionShown(s._eeSectionIndex))
          .sort((a,b) => a.depth - b.depth || a._eeSpawnOrder - b._eeSpawnOrder)
        const visible = l._flatContainers.normal.list
        if (visible.length !== expected.length || visible.some((s,i) => s !== expected[i]))
          throw Error('Incorrect visibility or depth ordering at ' + x)
        if (images.some(s => !s.parentContainer.list.includes(s))) throw Error('Orphaned Phaser image')
      }
    }
    return results
  }, sources)
  console.log(JSON.stringify(results))
} finally {
  await browser.close()
}
