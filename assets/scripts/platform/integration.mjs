import { description } from './format.mjs?v=3'
import { gameButton, run, isOpen, problem } from './controls.mjs?v=3'
import * as projects from './projects.mjs?v=3'
import * as items from './items.mjs?v=3'
import { adapter, geode } from './geode.mjs?v=3'
import * as assets from './assets.mjs'
import * as effects from './effects.mjs'
import * as creator from './creator.mjs'
import { music, songInfo, saveSong } from './music.mjs'
import * as progress from './progress.mjs'
import * as runtime from './runtime.mjs?v=3'
import * as services from './levels.mjs?v=3'
import { createHome } from './home.mjs?v=3'

window.WD = Object.freeze({
  createHome,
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
  music: Object.freeze({ lookup: songInfo, download: saveSong }),
  registerItem: (value) => items.register(value, window._gameScene),
  getMod: adapter,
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
  run(scene, () => {
    if (!scene._editorOverlay && !scene._searchOverlay && !scene._editorMenuContainer?.visible)
      throw Error('Open Create, Search or the editor pause menu before dropping a level.')
    if (event.dataTransfer.files.length !== 1) throw Error('Drop one level at a time.')
    return projects.importFile(scene, event.dataTransfer.files[0])
  })
})
