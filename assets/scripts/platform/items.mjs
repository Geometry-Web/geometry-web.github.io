import { logicFields } from './logic.mjs'
import { item, plugin } from './extensions.mjs?v=5'
import { sheet, row, el, input, button, choose, download, readLocal, storeLocal } from './controls.mjs?v=3'
export const plugins = () => readLocal('wd.plugins')
export const enabled = () => plugins().filter((p) => p.enabled)
export const installed = () => [...readLocal('wd.items'), ...enabled().flatMap((p) => p.items || [])]
let embedded = [],
  byNumber = new Map(),
  byName = new Map(),
  ownedTextures = []
export const catalog = () => [...new Map([...installed(), ...embedded].map((x) => [x.id, x])).values()]
export const definition = (id) => byNumber.get(+id)
export const itemId = (key) => byName.get(key)
export const nameOf = (id) =>
  definition(id)?.name ||
  enabled().find((p) => p.labels?.[id])?.labels[id] ||
  getObjectFromId(id)?.frame ||
  String(id)

function asset(scene, key, src, entry) {
  const texture = scene.textures.exists(key) ? scene.textures.get(key) : scene.textures.createCanvas(key, 60, 60)
  if (!ownedTextures.includes(key)) ownedTextures.push(key)
  texture.wdEntry = entry
  const c = texture.context
  c.fillStyle = entry.color
  c.fillRect(0, 0, 60, 60)
  c.strokeStyle = 'white'
  c.lineWidth = 3
  c.strokeRect(3, 3, 54, 54)
  c.fillStyle = '#000a'
  c.font = 'bold 32px sans-serif'
  c.textAlign = 'center'
  c.fillText(entry.name[0], 30, 41)
  texture.refresh()
  if (!src) return
  const img = new Image()
  img.onload = () => {
    if (texture.wdEntry !== entry || !scene.textures.exists(key) || scene.textures.get(key) !== texture) return
    c.clearRect(0, 0, 60, 60)
    c.drawImage(img, 0, 0, 60, 60)
    texture.refresh()
  }
  img.src = src
}
let generation = 0
function attach(scene, entry) {
  const id = byName.get(entry.id) ?? (1000000000 + byName.size)
  const frame = 'wd-item-' + generation + '-' + id
  const source = entry.texture || entry.sprite || entry.icon
  asset(scene, frame, source, entry)
  const icon = entry.icon && entry.icon !== source ? frame + '-icon' : frame
  if (icon !== frame) asset(scene, icon, entry.icon, entry)
  const base = entry.triggerId
  const solid = entry.properties?.solid === true
  allObjects[id] = {
    frame,
    wdIcon: icon,
    wdKey: entry.id,
    wdTrigger: base,
    type: base ? 'trigger' : solid ? 'solid' : 'deco',
    can_color: false,
    gridW: 1,
    gridH: 1,
    default_z_layer: 5,
    default_z_order: 2,
    default_detail_color_channel: -1,
  }
  byName.set(entry.id, id)
  byNumber.set(id, entry)
}
export function releaseItems(scene) {
  for (const id of byNumber.keys()) delete allObjects[id]
  for (const key of ownedTextures) if (scene.textures.exists(key)) scene.textures.remove(key)
  generation++
  byName.clear()
  byNumber.clear()
  ownedTextures = []
  embedded = []
}
export function prepareItems(scene, entries = []) {
  releaseItems(scene)
  embedded = entries.map(item)
  for (const entry of catalog()) attach(scene, entry)
  if (window.selectedObjId >= 1000000000) window.selectedObjId = 1
}
export function setupInstance(o) {
  const entry = definition(o.id)
  if (!entry) return
  o._raw[1] = entry.id
  Object.assign(o._raw, entry.fields || {})
  o._raw.kWD = encodeURIComponent(JSON.stringify(entry.properties || {}))
}
export function register(data, scene) {
  const batch = (Array.isArray(data) ? data : [data]).map(item)
  const ids = [...catalog(), ...batch].map((x) => x.id)
  if (!batch.length || ids.length > 512) throw Error('Add between 1 and 512 items in total.')
  if (ids.length !== new Set(ids).size) throw Error('Duplicate custom object ID')
  storeLocal('wd.items', [...readLocal('wd.items'), ...batch])
  if (scene?._toolbox?.scene && window.isEditor) {
    for (const x of batch) attach(scene, x)
    scene._buildObjectGrid?.()
  }
  return batch[0]?.id
}
// Preserve Phaser IDs, live sprites and undo history across a pack update.
// Embedded definitions are owned by the open project, never by a watcher.
function commit(scene, next, changedId) {
  const active = next.filter((p) => p.enabled)
  const definitions = [...readLocal('wd.items'), ...active.flatMap((p) => p.items || [])]
  const ids = new Set(definitions.map((x) => x.id))
  if (ids.size !== definitions.length) throw Error('Duplicate custom object ID')
  if (new Set([...ids, ...embedded.map((e) => e.id)]).size > 512) throw Error('Only 512 active items are supported.')
  const previous = plugins().find((p) => p.id === changedId)
  const replacement = active.find((p) => p.id === changedId)
  if (previous?.enabled && !replacement && active.some((p) => p.dependencies.includes(changedId)))
    throw Error('Disable dependent packs first.')
  const changed = (replacement?.items || []).filter((e) => !embedded.some((x) => x.id === e.id))
  if (window.isEditor && scene) {
    for (const entry of changed) {
      const old = definition(itemId(entry.id))
      if (old && (old.triggerId !== entry.triggerId || !!old.properties?.solid !== !!entry.properties?.solid))
        throw Error('Exit the editor before changing collisions or trigger types.')
    }
  }
  storeLocal('wd.plugins', next)
  if (window.isEditor && scene?._toolbox?.scene) {
    for (const entry of changed) attach(scene, entry)
    const current = customIds()
    if (window.selectedObjId >= 1000000000 && !current.includes(window.selectedObjId)) window.selectedObjId = 1
    if (!current.length && scene._currentBuildCategory === 'custom') {
      scene._currentBuildCategory = 'blocks'
      scene._editorPage = 0
    }
    scene._buildObjectGrid?.()
  }
  scene?._applyMenuPacks?.(active)
  window.dispatchEvent(new CustomEvent('webdashers:pack', {
    detail: { id: changedId, version: replacement?.version, enabled: !!replacement },
  }))
}

export function setPack(scene, id, state) {
  const current = plugins()
  const ext = current.find((p) => p.id === id)
  if (!ext) throw Error('Pack is no longer installed.')
  if (state === 'enable') plugin(ext, enabled().map((p) => p.id))
  const next = current.filter((p) => state !== 'remove' || p.id !== id)
    .map((p) => p.id === id ? { ...p, enabled: state === 'enable' } : p)
  commit(scene, next, id)
}

export function install(scene, manifest, mode = 'install', approval) {
  const current = plugins()
  const ext = plugin(manifest, current.filter((p) => p.enabled && p.id !== manifest.id).map((p) => p.id))
  const old = current.find((p) => p.id === ext.id)
  if (old && mode === 'install') throw Error('Extension ID already exists')
  if (mode === 'hot') {
    if (!old?.enabled || ext.id !== approval.id || ext.author !== approval.author ||
        ext.permissions.some((key) => !approval.permissions.includes(key)) ||
        JSON.stringify(ext.dependencies) !== JSON.stringify(approval.dependencies))
      throw Error('The identity, permissions or dependencies changed. Review the pack again.')
  } else {
    const action = old ? 'Replace ' + old.name + ' with ' : 'Load '
    if (!confirm(action + ext.name + ' ' + ext.version + ' by ' + ext.author +
      '?\n' + ext.description + '\nPermissions: ' + (ext.permissions.join(', ') || 'none'))) return false
  }
  const next = old ? current.map((p) => p.id === ext.id ? ext : p) : [...current, ext]
  commit(scene, next, ext.id)
  return ext
}

export function manage(scene) {
  const p = sheet(scene, 'Extensions')
  el(p.inner, 'p', 'Install data-only editor packs. Files cannot run scripts or access accounts.')
  const actions = row(p.inner)
  button(actions, 'Geode', () => window.WD.geode(scene))
  button(actions, 'Install pack', () =>
    choose('.json', async (f) => {
      install(scene, JSON.parse(await f.text()))
      manage(scene)
    }),
  )
  button(actions, 'Add items', () =>
    choose('.json', async (f) => {
      register(JSON.parse(await f.text()), scene)
      manage(scene)
    }),
  )
  button(actions, 'Export items', () => download(JSON.stringify(installed(), null, 2), 'items.json'))
  for (const ext of plugins()) {
    const d = el(p.inner, 'details')
    el(d, 'summary', ext.name + ' • ' + ext.version + (ext.enabled ? '' : ' • Disabled'))
    el(d, 'p', ext.description + '\nBy ' + ext.author + ' • ' + ext.permissions.join(', '))
    function change(remove) {
      setPack(scene, ext.id, remove ? 'remove' : ext.enabled ? 'disable' : 'enable')
      manage(scene)
    }
    const r = row(d)
    button(r, ext.enabled ? 'Disable' : 'Enable', () => change(false))
    button(r, 'Uninstall', () => change(true), 'cancel')
  }
  for (const x of readLocal('wd.items')) {
    const r = row(p.inner)
    el(r, 'span', x.name + ' • ' + x.id)
    button(
      r,
      'Remove',
      () => {
        storeLocal(
          'wd.items',
          readLocal('wd.items').filter((y) => y.id !== x.id),
        )
        manage(scene)
      },
      'cancel',
    )
  }
  if (window.isEditor)
    el(
      p.inner,
      'small',
      'Disabled items leave the palette. Placed objects and embedded items stay with their level.',
    )
}
export function objectPicker(scene) {
  const p = sheet(scene, 'Find object')
  const q = input(p.inner, 'Name or ID')
  const filter = el(p.inner, 'select')
  const labels = Object.assign(Object.create(null), ...enabled().map((x) => x.labels))
  const entries = Object.entries(allObjects)
    .filter(([key]) => +key > 0 && +key !== 749)
    .map(([id, d]) => {
      const entry = definition(id)
      return {
        id: +id,
        label: entry?.name || labels[id] || d.editorFrame || d.frame || 'Object',
        key: entry?.id || id,
        category: entry?.category || d.type || 'Other',
      }
    })
  for (const name of new Set(['All', ...entries.map((x) => x.category)])) el(filter, 'option', name)
  const list = el(p.inner, 'div')
  function render(page = 0) {
    list.replaceChildren()
    const matches = entries.filter(
      (x) =>
        (filter.value === 'All' || x.category === filter.value) &&
        (x.key + ' ' + x.label).toLowerCase().includes(q.value.trim().toLowerCase()),
    )
    el(list, 'p', matches.length + ' matches')
    for (const x of matches.slice(page * 10, page * 10 + 10)) {
      const r = row(list)
      button(r, '#' + x.key, () => {
        scene._setEditorTab('build')
        scene._currentBuildCategory = 'results'
        scene._wdHits = matches.map((v) => v.id)
        scene._editorPage = Math.floor(matches.indexOf(x) / scene._maxPerPage)
        window.selectedObjId = x.id
        scene._buildObjectGrid()
        p.close()
      })
      el(r, 'span', x.label)
    }
    const r = row(list)
    if (page) button(r, 'Previous', () => render(page - 1))
    if (matches.length > 10 * (page + 1)) button(r, 'Next', () => render(page + 1))
  }
  filter.onchange = q.oninput = () => render()
  button(p.footer, 'Extensions', () => manage(scene))
  render()
}
export function properties(scene) {
  const ids = scene._getCurrentSelectedEditorObjectIds()
  const selection = ids.map((id) => scene._getEditorSaveObjectForObjectId(id)).filter(Boolean)
  const p = sheet(scene, 'Object properties')
  if (!selection.length) {
    el(p.inner, 'p', 'Select an object in Edit mode first.')
    return
  }
  const first = selection[0],
    def = definition(first.id)
  el(p.inner, 'h3', nameOf(first.id) + ' • ' + selection.length + ' selected')
  const raw = first._raw || {}
  const info = el(p.inner, 'details')
  el(info, 'summary', 'Inspect level fields')
  el(
    info,
    'p',
    Object.entries(raw)
      .map(([k, v]) => k + ' = ' + v)
      .join('\n'),
  )
  const type = def?.triggerId || first.id
  const edits = []
  if (selection.every((x) => x.id === first.id)) {
    const keys = { 135: "Hide in play", ...triggerFields[type] }
    if (getObjectFromId(first.id)?.type === 'trigger')
      Object.assign(keys, { 10: 'Duration', 11: 'Touch triggered', 51: 'Target group', 62: 'Spawn triggered', 87: 'Multi trigger', ...logicFields[type] })
    const fields = row(p.inner)
    for (const [k, label] of Object.entries(keys)) {
      const node = input(fields, label, raw[k], ['152','435'].includes(k)?'text':'number')
      edits.push([k, node])
    }
  }
  const r = row(p.inner),
    key = input(r, 'Other property number'),
    value = input(r, 'Value')
  let custom
  if (def && selection.every((x) => x.id === first.id)) {
    el(p.inner, 'h3', 'Custom properties')
    custom = el(p.inner, 'textarea')
    custom.rows = 5
    custom.value = JSON.stringify(JSON.parse(decodeURIComponent(raw.kWD || '%7B%7D')), null, 2)
    el(
      p.inner,
      'small',
      'Object annotations are saved with this instance. Collision and sprite come from the item definition.',
    )
  }
  el(
    p.inner,
    'small',
    'Trigger changes apply after Save and Play. Use the existing Edit controls for position, layers, rotation and groups.',
  )
  button(p.footer, 'Apply', () => {
    const values = {}
    if (key.value) {
      if (
        !/^\d+$/.test(key.value) ||
        /[,;]/.test(value.value) ||
        [1, 2, 3, 4, 5, 6, 20, 21, 22, 24, 25, 31, 32, 33, 57, 61, 128, 129, 131, 132].includes(+key.value)
      )
        throw Error('Choose a raw numeric field with a single value.')
      values[key.value] = value.value
    }
    for (const [k, node] of edits) {
      if (node.value === '' || node.value === String(raw[k])) continue
      if (['152','435'].includes(k)) {
        if(!/^\d+\.\d+(?:\.\d+\.\d+)*$/.test(node.value)) throw Error('Enter pairs separated by dots.')
        values[k]=node.value
        continue
      }
      if (
        !Number.isFinite(+node.value) ||
        (+node.value < 0 && !['28','29','68','72','73','176'].includes(k)) ||
        (['11','62','87','135','110'].includes(k) && !['0', '1'].includes(node.value))
      )
        throw Error('Invalid trigger value.')
      values[k] = node.value
    }
    if (custom) {
      const data = JSON.parse(custom.value)
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected a JSON object.')
      values.kWD = encodeURIComponent(JSON.stringify(data))
    }
    for (const o of selection) Object.assign(o._raw, values)
    p.close()
  })
}
export const customIds = () => catalog().map((x) => itemId(x.id)).filter(Boolean)

const triggerFields = {
  901: {28:'Move X',29:'Move Y',30:'Easing'}, 1007:{35:'Opacity'},1049:{56:'Activate group'},
  1268:{63:'Delay'}, 1346:{68:'Degrees',71:'Center group'}, 1347:{71:'Follow group',72:'X modifier',73:'Y modifier'},
  1913:{371:'Zoom'},1914:{110:'Exit static',71:'Camera group',101:'Axis'},1916:{28:'Offset X',29:'Offset Y',101:'Axis'},
  1935:{120:'Time multiplier'},2015:{68:'Rotation in degrees'},2904:{196:'First shader layer',197:'Last shader layer'},2919:{176:'Grayscale'},2920:{176:'Sepia'},
  2921:{176:'Invert'},2922:{176:'Hue in degrees'},3029:{533:'Background'},3030:{534:'Ground'},
}
