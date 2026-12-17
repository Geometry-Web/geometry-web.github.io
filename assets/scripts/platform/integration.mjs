import { compressedAtlas } from './compressed.mjs'
import * as customSaves from './custom-saves.mjs'
import * as tower from './tower.mjs?v=4'
import { creatorDoors } from './rewards.mjs?v=2'
import { loadFiles } from './mod-loader.mjs?v=6'
import { convertMod } from './converter.mjs?v=6'
import { showUnlisted,trailEnabled,rainbow } from './web-adapters.mjs?v=6'
import { description } from './format.mjs?v=5'
import { gameButton, run, isOpen, problem } from './controls.mjs?v=3'
import * as projects from './projects.mjs?v=6'
import * as items from './items.mjs?v=6'
import { adapter, geode } from './geode.mjs?v=6'
import * as assets from './assets.mjs'
import * as effects from './effects.mjs?v=6'
import * as creator from './creator.mjs?v=6'
import { music, songInfo, saveSong } from './music.mjs?v=5'
import * as progress from './progress.mjs?v=6'
import * as runtime from './runtime.mjs?v=6'
import * as services from './levels.mjs?v=4'
import { createHome } from './home.mjs?v=6'

window.WD = Object.freeze({
  compressedAtlas, ...customSaves, ...tower, creatorDoors, createHome, showUnlisted, trailEnabled, rainbow,
  description,
  ...runtime,
  music,
  ...creator,
  ...effects,
  ...assets,
  ...progress,
  ...projects,
  ...items,
  ...services,
  gameButton,
  run,
  geode,
  isOpen,
  problem,
})
window.WebDashers = Object.freeze({
  apiVersion: 1,
  levels: projects.levelsAPI,
  online: services.onlineAPI,
  music: Object.freeze({ lookup: songInfo, download: saveSong }),
  registerItem: (value) => items.register(value, window._gameScene),
  getMod: adapter,
  convertMod,
  getItem: (id) => structuredClone(items.catalog().find((i) => i.id === id)),
})
window.addEventListener('dragover', (event) => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault()
})
window.addEventListener('drop', (event) => {
  if (!event.dataTransfer.files.length) return
  event.preventDefault()
  const scene = window._gameScene
  if (!scene || isOpen()) return
  const files = Array.from(event.dataTransfer.files)
  if (scene._menuActive && files.some(f => /\.(dll|geode|webdashers\.json)$/i.test(f.name))) {
    geode(scene)
    return run(scene, () => loadFiles(files))
  }
  run(scene, () => {
    if (!scene._editorOverlay && !scene._searchOverlay && !scene._editorMenuContainer?.visible)
      throw Error('Open Create, Search or the editor pause menu before dropping a level.')
    if (event.dataTransfer.files.length !== 1) throw Error('Drop one level at a time.')
    return projects.importFile(scene, event.dataTransfer.files[0])
  })
})
