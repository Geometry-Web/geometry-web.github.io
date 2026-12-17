// Phaser's texture manager persists across level restarts. Load only requested art.
const loading = new Map()
const owned = new Set()

// Level-only atlases must not hold up the home screen. A separate Phaser
// queue also keeps Garage's and level select's "complete" handlers isolated.
const batchLoads = new WeakMap()
function loadBatch(scene, cache, keys, queue) {
  if (keys.every(key => cache.exists(key))) return
  let tasks = batchLoads.get(cache)
  if (!tasks) batchLoads.set(cache, tasks = new Map())
  const batch = keys[0]
  if (tasks.has(batch)) return tasks.get(batch)
  const task = new Promise((resolve, reject) => {
    const loader = new Phaser.Loader.LoaderPlugin(scene)
    // The selected level may restart GameScene before prefetch completes.
    // This one-shot queue uses the game's texture cache across those restarts.
    scene.events.off('boot', loader.boot, loader)
    scene.events.off('start', loader.pluginStart, loader)
    const finish = () => {
      scene.game.events.off('destroy', finish)
      loader.destroy()
      const missing = keys.find(key => !cache.exists(key))
      if (missing) reject(Error('Could not load ' + missing + '. Try again.'))
      else resolve()
    }
    scene.game.events.once('destroy', finish)
    loader.once('complete', finish)
    queue(loader)
    loader.start()
  }).finally(() => tasks.delete(batch))
  tasks.set(batch, task)
  return task
}

const fire = 'FireSheet_01-hd'
const pixel = 'PixelSheet_01-hd'
const FIRE = 1, PIXEL = 2, BOTH = FIRE | PIXEL
const editorSheets = ['GJ_EditorSheet01', ...Array.from({length: 8}, (_, i) => 'tab' + (i + 1))]
const sheetsPath = 'assets/ui-graphics/sheets/'
// Selection hints for the bundled levels only. levelArt checks the actual
// objects below, so a changed level can require more than the original did.
function expectedArt(key, editor) {
  const id = Number(/^level_(\d+)$/.exec(key)?.[1])
  if (editor || !id || (id > 21 && id !== 67) || window.WD?.enabled?.().length) return BOTH
  return id <= 18 ? 0 : FIRE
}

export function prepareLevelSheets(scene, editor = window.isEditor, key) {
  return loadSheets(scene, editor, expectedArt(key, editor))
}

async function loadSheets(scene, editor, needed) {
  const fireArt = (needed & FIRE) && loadBatch(scene, scene.textures, [fire], load => {
    if (!window.WD?.compressedAtlas?.({ game: scene.game, textures: scene.textures, load }, fire))
      load.atlas(fire, sheetsPath + fire + '.png', sheetsPath + fire + '.json')
  })
  const pixelArt = (needed & PIXEL) && loadBatch(scene, scene.textures, [pixel], load => {
    load.atlas(pixel, sheetsPath + 'PixelSheet_01.png', sheetsPath + 'PixelSheet_01.json')
  })
  const editorArt = editor && loadBatch(scene, scene.textures, editorSheets, load => {
    const [tabs, ...icons] = editorSheets
    if (!scene.textures.exists(tabs)) load.atlas(tabs, sheetsPath + tabs + '.png', sheetsPath + tabs + '.json')
    for (const key of icons) if (!scene.textures.exists(key)) load.image(key, 'assets/ui-graphics/sprites/' + key + '.png')
  })
  await Promise.all([fireArt, pixelArt, editorArt])
}

const themes = { StayInsideMe: 'StayInsideMe', secretLoop: 'secretLoop', secretLoop2: 'secretLoop02' }
export async function loadTheme(scene, key) {
  if (!Object.hasOwn(themes, key)) throw Error('Unknown theme')
  await loadBatch(scene, scene.cache.audio, [key], load => load.audio(key, 'assets/sound/music/' + themes[key] + '.mp3'))
  return key
}

function image(scene, key, path) {
  if (scene.textures.exists(key)) return
  if (loading.has(key)) return loading.get(key)
  const img = new Image()
  img.src = 'assets/game-sprites/' + path
  const task = img.decode().then(() => {
    if (!scene.textures.exists(key)) {
      scene.textures.addImage(key, img)
      owned.add(key)
    }
  }).catch(() => { throw Error('Could not load level art ' + key + '. Try again.') })
    .finally(() => loading.delete(key))
  loading.set(key, task)
  return task
}
export function loadArt(scene, type, value) {
  const id = Number(value) || 1
  const bg = type === 'kA6'
  if (!Number.isInteger(id) || id < 1 || id > (bg ? 59 : 22)) return
  const n = String(id).padStart(2, '0')
  const key = String(id - 1).padStart(2, '0')
  if (bg) return image(scene, 'game_bg_' + (id - 1), 'game-bg/game_bg_' + n + '_001-hd.png')
  return Promise.all((id >= 8 ? ['','_2'] : ['']).map((suffix) =>
    image(scene, 'groundSquare_' + key + suffix + '_001.png', 'game-ground/groundSquare_' + n + suffix + '_001.png')))
}
export async function levelArt(scene, header, objects) {
  let needed = expectedArt(window.currentlevel?.[2], window.isEditor)
  const fields = header.split(',')
  const bgs = new Set([1]), grounds = new Set([1])
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (fields[i] === 'kA6') bgs.add(+fields[i+1])
    if (fields[i] === 'kA7') grounds.add(+fields[i+1])
  }
  for (const o of objects) {
    if (needed !== BOTH) {
      const def = getObjectFromId(o.id)
      if (!def || o.id >= 1000000000) needed = BOTH
      else if (def.spritesheet === fire) needed |= FIRE
      else if (def.spritesheet === pixel) needed |= PIXEL
    }
    if (o.id === 3029) bgs.add(+o._raw[533])
    if (o.id === 3030) grounds.add(+(o._raw[534] ?? o._raw[533]))
  }
  const requests = [...bgs].map((id) => ['kA6', id]).concat([...grounds].map((id) => ['kA7', id]))
  await Promise.all([loadSheets(scene, window.isEditor, needed), loadBackgrounds(scene, requests)])
}
async function loadBackgrounds(scene, requests) {
  for (let i = 0; i < requests.length; i += 6)
    await Promise.all(requests.slice(i, i + 6).map((args) => loadArt(scene, ...args)))
}

export function unload(scene, force = false) {
  if (window.isEditor || scene._wdBuilding || scene.game.registry.get('autoStartGame')) return 0
  let dropped = 0
  const active = scene._menuActive ? scene._backgroundSource : null
  for (const key of scene.textures.getTextureKeys()) {
    if (key === active || key === active + '__mirror_y_loop' || key === 'game_bg_01__mirror_y_loop') continue
    if (!owned.has(key) && !key.endsWith('__mirror_y_loop')) continue
    scene.textures.remove(key)
    owned.delete(key)
    dropped++
  }
  for (const [song, , id] of window.allLevels || []) {
    if (!force && id === window.currentlevel?.[2]) continue
    if (scene.cache.text.exists(id)) { scene.cache.text.remove(id); dropped++ }
    if (scene.cache.audio.exists(song) && !scene.sound.get(song)?.isPlaying) {
      scene.cache.audio.remove(song)
      dropped++
    }
  }
  if (force) {
    for (const key of Object.keys(themes)) {
      const sound = scene.sound.get(key)
      if (sound?.isPlaying || sound?.isPaused || !scene.cache.audio.exists(key)) continue
      scene.cache.audio.remove(key)
      dropped++
    }
    window._wdPrepared = null
    window._onlineSongBuffer = window._onlineSongKey = null
    window._onlineLevelString = null
    window.WD.clearResponses()
  }
  return dropped
}
