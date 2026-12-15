// Phaser's texture manager persists across level restarts. Load only requested art.
const loading = new Map()
const owned = new Set()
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
  const fields = header.split(',')
  const bgs = new Set([1]), grounds = new Set([1])
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (fields[i] === 'kA6') bgs.add(+fields[i+1])
    if (fields[i] === 'kA7') grounds.add(+fields[i+1])
  }
  for (const o of objects) {
    if (o.id === 3029) bgs.add(+o._raw[533])
    if (o.id === 3030) grounds.add(+(o._raw[534] ?? o._raw[533]))
  }
  const requests = [...bgs].map((id) => ['kA6', id]).concat([...grounds].map((id) => ['kA7', id]))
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
    window._wdPrepared = null
    window._onlineSongBuffer = window._onlineSongKey = null
    window._onlineLevelString = null
    window.WD.clearResponses()
  }
  return dropped
}
