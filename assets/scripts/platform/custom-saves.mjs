import { button, el, gameButton, input, readLocal, row, sheet, storeLocal } from './controls.mjs?v=3'

const key = 'wd.customSaves'
const saves = () => readLocal(key).filter(s => typeof s?.name === 'string' && s.id &&
  Array.isArray(s.rows) && s.rows.length && s.rows.every(r => typeof r === 'string'))

function update(scene, entries, selected) {
  storeLocal(key, entries)
  scene._wdCustomSave = selected
  scene._editorPage = 0
  scene._buildObjectGrid()
}

function saveSelection(scene) {
  const objects = scene._getSelectedEditorSaveObjects()
  const panel = sheet(scene, 'Custom objects')
  if (!objects.length) {
    el(panel.inner, 'p', 'Select an object in Edit. For a group, turn on Swipe and drag a box around the objects. Return to Build, open Custom and tap Save.')
    return
  }
  // Keep the original level order and use native rows, including unknown
  // properties and persistent custom item names instead of transient IDs.
  objects.sort((a, b) => a._eeObjectId - b._eeObjectId)
  const rows = objects.map(o => scene._serializeObject(o))
  const name = input(panel.inner, 'Name', 'Custom ' + (saves().length + 1))
  name.maxLength = 24
  el(panel.inner, 'p', objects.length + (objects.length === 1 ? ' object' : ' objects') + ' • Available in all levels on this device.')
  const confirm = button(panel.footer, 'Save', () => {
    if (!name.value.trim()) throw Error('Enter a name.')
    if (rows.some(r => !r)) throw Error('This selection cannot be saved.')
    const entry = { id: crypto.randomUUID(), name: name.value.trim(), rows }
    update(scene, [entry, ...saves()], entry.id)
    panel.close()
  })
  name.onkeydown = event => { if (event.key === 'Enter') confirm.click() }
  name.select()
}

function manage(scene) {
  const panel = sheet(scene, 'Custom objects')
  for (const entry of saves()) {
    const line = row(panel.inner)
    line.classList.add('wd-collection')
    el(line, 'b', entry.name + ' (' + entry.rows.length + ')')
    button(line, 'Use', () => {
      scene._wdCustomSave = entry.id
      scene._editorPage = Math.floor((saves().findIndex(s => s.id === entry.id) + 2) / scene._maxPerPage)
      scene._buildObjectGrid()
      panel.close()
    })
    const remove = button(line, 'Remove', () => {
      if (remove.textContent === 'Remove') {
        remove.textContent = 'Confirm removal'
        return
      }
      const left = saves().filter(s => s.id !== entry.id)
      update(scene, left, scene._wdCustomSave === entry.id ? null : scene._wdCustomSave)
      line.remove()
      if (!left.length) panel.close()
    })
  }
}

export function customSaveItems(scene) {
  const entries = saves()
  const items = [{ type: 'save', label: 'Save', action: () => saveSelection(scene) }]
  if (entries.length) {
    items.push({ type: 'save', label: 'Manage', action: () => manage(scene) })
    for (const entry of entries) items.push({ type: 'save', entry })
  }
  return items
}

export function drawCustomSave(scene, item, x, y) {
  const grid = scene._gridContainer
  const { entry } = item
  if (!entry) {
    gameButton(scene, grid, x, y, item.label, item.action, 84, 48)
    if (item.label === 'Save' && !saves().length) {
      grid.add(scene.add.bitmapText(x + 68, y, 'bigFont', 'Select objects in Edit, then save here.', 19).setOrigin(0, .5))
    }
    return
  }
  const bg = scene.add.image(x, y, 'GJ_GameSheet03', 'GJ_checkOff_001.png')
    .setName('wd-custom-' + entry.name).setScale(1.2).setInteractive()
  if (scene._wdCustomSave === entry.id) bg.setTint(0x89ed6c)
  const group = scene.add.container(x, y - 9)
  // Bound the cost of thumbnails for large selections. The placed copy uses every row.
  const sample = entry.rows.slice(0, 20).map(parseObject).filter(Boolean)
  for (const o of sample) {
    const sprite = scene._createEditorObjectButtonPreview(o.x * 2, -o.y * 2, o.id)
    if (!sprite) continue
    sprite.setAngle(o.rot).setScale(sprite.scaleX * o.scaleX * (o.flipX ? -1 : 1),
      sprite.scaleY * o.scaleY * (o.flipY ? -1 : 1))
    group.add(sprite)
  }
  if (group.length) {
    const bounds = group.getBounds()
    for (const sprite of group.list) {
      sprite.x -= bounds.centerX - group.x
      sprite.y -= bounds.centerY - group.y
    }
    group.setScale(Math.min(58 / bounds.width, 43 / bounds.height, 1))
  }
  const label = scene.add.bitmapText(x, y + 22, 'bigFont', entry.name, 16).setOrigin(.5)
  scene._fitBitmapText(label, 72)
  grid.add([bg, group, label])
  scene._makeCompositeBouncyButton(bg, [bg, group, label], 1.2, () => {
    scene._wdCustomSave = entry.id
    scene._buildObjectGrid()
  })
}

export function placeCustomSave(scene, x, y) {
  const entry = saves().find(s => s.id === scene._wdCustomSave)
  if (!entry) throw Error('Choose a custom object or save a selection first.')
  const copies = entry.rows.map(parseObject)
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity
  for (const o of copies) {
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.y) || !Number.isInteger(o.id) || !getObjectFromId(o.id))
      throw Error('This save needs an unavailable object. Check the installed item packs.')
    left = Math.min(left, o.x)
    right = Math.max(right, o.x)
    top = Math.max(top, o.y)
    bottom = Math.min(bottom, o.y)
  }
  for (const id of [142, 1329]) {
    const count = copies.filter(o => o.id === id).length
    if (count && count + window.levelObjects.filter(o => +o.id === id).length > 3)
      throw Error('This selection would exceed the three-coin limit.')
  }
  // Move by whole cells so the original offsets and sub-grid edits survive.
  const dx = Math.round((x - (left + right) / 2) / 30) * 30
  const dy = Math.round((y - (top + bottom) / 2) / 30) * 30
  for (const o of copies) {
    o.x += dx
    o.y += dy
    o._raw[2] = String(o.x)
    o._raw[3] = String(o.y)
  }
  scene._insertEditorCopies(copies)
}
