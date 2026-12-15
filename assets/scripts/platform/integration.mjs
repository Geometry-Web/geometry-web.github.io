import { description } from './format.mjs'
import { gameButton, run, isOpen, problem } from './controls.mjs'
import * as projects from './projects.mjs'
import * as items from './items.mjs'
import { adapter, geode } from './geode.mjs?v=2'
import * as runtime from './runtime.mjs?v=2'
import * as services from './levels.mjs'
import { createHome } from './home.mjs'

window.WD = Object.freeze({
  createHome,
  description,
  ...runtime,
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
