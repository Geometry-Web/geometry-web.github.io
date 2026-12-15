import { item, plugin } from './extensions.mjs'
import { sheet, row, el, input, button, choose, download, readLocal, storeLocal } from './controls.mjs'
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
  const texture = scene.textures.createCanvas(key, 60, 60)
  ownedTextures.push(key)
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
    if (!scene.textures.exists(key) || scene.textures.get(key) !== texture) return
    c.clearRect(0, 0, 60, 60)
    c.drawImage(img, 0, 0, 60, 60)
    texture.refresh()
  }
  img.src = src
}
let generation = 0
function attach(scene, entry) {
  if (byName.has(entry.id)) return
  const id = 1000000000 + byName.size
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
  if (scene && window.isEditor) {
    for (const x of batch) attach(scene, x)
    scene._buildObjectGrid?.()
  }
  return batch[0]?.id
}
export function install(scene, manifest) {
  const ext = plugin(
    manifest,
    enabled().map((p) => p.id),
  )
  if (plugins().some((p) => p.id === ext.id)) throw Error('Extension ID already exists')
  const ids = [...installed(), ...(ext.items || [])].map((x) => x.id)
  if (ids.length > 512) throw Error('Only 512 active items are supported.')
  if (new Set(ids).size !== ids.length) throw Error('Duplicate custom object ID')
  if (
    !confirm(
      ext.name +
        ' ' +
        ext.version +
        ' by ' +
        ext.author +
        '\n' +
        ext.description +
        '\nAllow ' +
        ext.permissions.join(', ') +
        '?',
    )
  )
    return
  storeLocal('wd.plugins', [...plugins(), ext])
  if (window.isEditor && scene) {
    for (const x of ext.items || []) attach(scene, x)
    scene._buildObjectGrid?.()
  }
}
export function manage(scene) {
  const p = sheet(scene, 'Extensions')
  el(p.inner, 'p', 'Install data-only editor packs. Files cannot run scripts or access accounts.')
  const actions = row(p.inner)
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
      if (enabled().some((x) => x.dependencies.includes(ext.id)))
        throw Error('Disable dependent packs first.')
      if (!remove && !ext.enabled) {
        plugin(
          ext,
          enabled().map((p) => p.id),
        )
        if ((ext.items?.length || 0) + installed().length > 512)
          throw Error('Only 512 active items are supported.')
        if (ext.items?.some((x) => installed().some((y) => x.id === y.id))) throw Error('Duplicate object ID')
      }
      const list = plugins()
        .filter((x) => !remove || x.id !== ext.id)
        .map((x) => (x.id === ext.id ? { ...x, enabled: !ext.enabled } : x))
      storeLocal('wd.plugins', list)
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
      'Disabling or removing items takes effect when you next open the editor. Embedded items stay with their level.',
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
    const keys = type === 1935 ? { 120: 'Time multiplier' } : type === 1913 ? { 371: 'Zoom' } : {}
    if (getObjectFromId(first.id)?.type === 'trigger')
      Object.assign(keys, { 10: 'Duration', 51: 'Target group', 62: 'Spawn triggered' })
    const fields = row(p.inner)
    for (const [k, label] of Object.entries(keys)) {
      const node = input(fields, label, raw[k], 'number')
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
      if (
        !Number.isFinite(+node.value) ||
        +node.value < 0 ||
        (k === '62' && !['0', '1'].includes(node.value))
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
export const customIds = () => Array.from(byNumber.keys())
