import { item, plugin } from './extensions.mjs?v=5'
import { arrowDirections } from './motion.mjs'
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
  triggerName(id) || getObjectFromId(id)?.frame ||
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
const names = {
  22:'Reset entry',23:'From bottom',24:'From top',25:'From left',26:'From right',27:'Scale up',28:'Scale down',
  29:'Background color',30:'Ground color',31:'Start position',32:'Ghost on',33:'Ghost off',34:'Start position',
  55:'Fade',56:'From left',57:'From right',58:'Rotate',59:'Rotate back',914:'Text',1612:'Hide player',
  1613:'Show player',1616:'Stop',1818:'Background effect on',1819:'Background effect off',1915:'Reset entry',
  1916:'Camera offset',2015:'Camera rotation',2016:'Camera guide',2062:'Camera edge',2065:'Custom particle',
  2069:'Force block',2900:'Gameplay arrow',2901:'Gameplay offset',2925:'Camera mode',2999:'Set up middleground',
  3016:'Advanced follow',3029:'Change background',3030:'Change ground',3031:'Change middleground',3032:'Keyframe',
  3033:'Keyframe animation',3604:'Event',3606:'Background speed',3612:'Middleground speed',3613:'UI settings',
  3620:'Item compare',3640:'State block',3641:'Item persist',3642:'BPM guide',3645:'Circular force',
  3655:'State block',3660:'Edit advanced follow',3661:'Retarget advanced follow'
}
function triggerName(id) {
  const def=getObjectFromId(id)
  if(def?.type!=='trigger')return ''
  return names[id] || String(def.editorFrame||def.frame||'').replace(/^edit_e(Sh_)?/,'')
    .replace(/(Com)?(Btn)?_001.png$/,'').replace(/([a-z])([A-Z])/g,'$1 $2')
}
const help = {
  1268:'Separate each old and new ID with a dot. For example, 22.23.40.39 redirects 22 to 23 and 40 to 39 for this spawn. Use 0 to clear the table.',
  1616:'Stop, pause or resume the source actions in a group. Enable Use control ID to match an assigned control ID.',
  1815:'Watch two collision blocks or select a player in place of Block A. Activate group also runs its spawn triggers.',
  2062:'Use a guide group to bound one side of the camera. Set the group to zero to release it.',
  2065:'Enter particle values separated by the letter a. Assign a group for Spawn Particle.',
  2899:'Use 1 to enable an option and -1 to turn it off. Leave unchanged options blank.',
  2900:'Rotate or flip the arrow in Edit mode. The tip sets travel and the base sets gravity. Use 1 for up, 2 for down, 3 for left or 4 for right. Enable Change channel to switch to the target channel.',
  2901:'Set the camera lead in tenths of a block. X applies during horizontal travel and Y during vertical travel.',
  2904:'WebGL can apply color effects to a layer range. Distortion and blur need the full screen.',
  3032:'Use the same animation ID on each frame and increase the frame index along the path.',
  3604:'Spawn a group on an event. For example, 69.70 listens for jump press and release.',
  3609:'Check the two block IDs once. Spawn the On group if they touch or the Off group otherwise.',
  3618:'Rearm activated group members. Existing transformations stay in place.',
  3641:'Keep the item or timer across attempts on this level. Reset sets the value to zero.',
  3642:'Shows beat markers on the editor grid with Guides enabled.',
}
// Trigger direction and velocity share the raw object, but activation fields
// are copied at load time. Refresh those copies before the next playtest.
function refreshTriggers(level, ids, type, values) {
  if (+type !== 2900 && !(170 in values)) return
  const selected = new Set(ids)
  function update(list) {
    for (const t of list || []) {
      if (!selected.has(t.uid)) continue
      if (t.effectId === 2900) {
        const obj = level._scene._getEditorSaveObjectForObjectId(t.uid)
        if (!obj) continue
        Object.assign(t, level._makeTriggerBase(obj, t.uid), { x: obj.x * 2, raw: obj._raw })
        for (const sprite of level.objectSprites[t.uid] || []) {
          sprite?._eeTriggerLine?.setVisible(!t.touchTriggered && !t.spawnTriggered)
          sprite?._eeTriggerHitbox?.setVisible(t.touchTriggered && !t.spawnTriggered)
        }
      } else t._wdChannel = +values[170] || 0
      if (t._wdChannel) level._hasTriggerChannels = true
    }
  }
  if (+type === 2900) update(level._timeWarpTriggers)
  else level._forEachTriggerList(update)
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
  if (help[type]) el(p.inner, "p", help[type])
  const edits = []
  if (selection.every((x) => x.id === first.id)) {
    const keys = { 135: "Hide in play", ...triggerFields[type] }
    if (getObjectFromId(first.id)?.type === 'trigger')
      Object.assign(keys, { 10: 'Duration', 11: 'Touch triggered', 51: 'Target group', 62: 'Spawn triggered', 87: 'Multi trigger', 30: "Easing", 85: "Easing rate", 170: 'Trigger channel', ...window.WD.effectFields?.[type], ...triggerFields[type] })
    if ([901,1007,1346,1347,1814,1815,3614,3604].includes(+type)) keys[534] = 'Control ID'
    if (getObjectFromId(first.id)?.type !== 'trigger') keys[446] = 'Material ID'
    const fields = row(p.inner)
    const defaults = {}
    if (+type === 2900) {
      const { gravity, travel } = arrowDirections(raw)
      Object.assign(defaults, { 166: gravity, 167: travel, 582: 1, 583: 1 })
    }
    for (const [k, label] of Object.entries(keys)) {
      const node = input(fields, label, raw[k] ?? defaults[k], ['145','152','430','435','442'].includes(k)?'text':'number')
      if (node.type === "number") node.step = "any"
      edits.push([k, node, node.value])
    }
    const field = key => edits.find(([k])=>k===key)?.[1].value || raw[key]
    if (+type===1934||+type===3602) window.WD.audioImport(scene,p.inner,+type,()=>field("392"))
    if (+type===3031) window.WD.visualImport(scene,p.inner,+type,()=>field("535")||raw[533])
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
    for (const [k, node, initial] of edits) {
      if (node.value === '' || node.value === initial) continue
      if (k==='430'||k==='145') {
        const ok=k==='430'?/^\d+(?:\.\d+)*$/.test(node.value):
          node.value.length<=8192&&node.value.split('a').every(n=>n!==''&&Number.isFinite(+n))
        if(!ok || /[,;]/.test(node.value)) throw Error('Invalid '+(k==='430'?'event IDs':'particle data'))
        values[k]=node.value
        continue
      }
      if (k==='442' && node.value==='0') { values[k]=''; continue }
      if (['152','435','442'].includes(k)) {
        if (k==='442' && (node.value.split('.').length>2048 || node.value.split('.').some(id=>+id<1||+id>999999)))
          throw Error('Use up to 1024 ID pairs, with each ID between 1 and 999999.')
        if(!/^\d+\.\d+(?:\.\d+\.\d+)*$/.test(node.value)) throw Error('Enter pairs separated by dots.')
        values[k]=node.value
        continue
      }
      if (
        !Number.isFinite(+node.value) ||
        ((k==='170'||k==='173') && (!Number.isInteger(+node.value)||+node.value<0||+node.value>65535)) ||
        (+type===2900 && ['166','167'].includes(k) && !['1','2','3','4'].includes(node.value)) ||
        (+type===2900 && ['169','171','172','368','584','585'].includes(k) && !['0','1'].includes(node.value)) ||
        (+node.value < 0 && ['10','51','71','80','95','392'].includes(k)) ||
        (['11','62','87','135','110','441','535'].includes(k) && +type!==3031 && !['0', '1'].includes(node.value)) ||
        (k==='580' && !['0','1','2'].includes(node.value))
      )
        throw Error('Invalid trigger value.')
      values[k] = node.value
    }
    if (custom) {
      const data = JSON.parse(custom.value)
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected a JSON object.')
      values.kWD = encodeURIComponent(JSON.stringify(data))
    }
    const setArrow = +type === 2900 && (166 in values || 167 in values)
    if (setArrow && 166 in values && 167 in values && (+values[166] <= 2) === (+values[167] <= 2))
      throw Error('Gravity and travel must be on different axes.')
    for (const id of ids) {
      const o = scene._getEditorSaveObjectForObjectId(id)
      if (!o) continue
      Object.assign(o._raw??={}, values)
      if (setArrow && +o.id === 2900) {
        // Keep the displayed arrow and serialized direction pair in sync.
        const direction = {...o._raw}
        if (166 in values && !(167 in values)) delete direction[167]
        const {gravity, travel} = arrowDirections(direction)
        o.rot = [0, -90, 90, 180, 0][travel]
        o.flipX = false
        o.flipY = gravity !== arrowDirections({6:o.rot}).gravity
        Object.assign(o._raw, {4:'0', 5:String(+o.flipY), 6:String(o.rot), 166:String(gravity), 167:String(travel)})
        for (const sprite of scene._level.objectSprites[id] || []) {
          if (!sprite) continue
          sprite.setFlipX(false).setFlipY(o.flipY)
          const target = sprite._eeEditorTrigger ? sprite._eeTriggerSprite : sprite
          if (target) target.angle = o.rot
        }
      }
      for(const [k,prop] of Object.entries({6:'rot',21:'color1',22:'color2',128:'scaleX',129:'scaleY'}))
        if(k in values)o[prop]=+values[k]
    }
    refreshTriggers(scene._level, ids, type, values)
    scene._editorGridRenderState=null
    p.close()
  })
}
export const customIds = () => catalog().map((x) => itemId(x.id)).filter(Boolean)

const triggerFields = {
  1006:{7:'Red',8:'Green',9:'Blue',45:'Fade in',46:'Hold',47:'Fade out',52:'Target type'},
  1520:{75:'Strength',84:'Interval'},1585:{76:'Animation ID'},1595:{56:'Activate',81:'Hold',82:'Toggle mode'},
  1611:{80:'Item ID',77:'Target count',56:'Activate',104:'Multi activate'},
  1615:{80:'Item ID'},1811:{80:'Item ID',77:'Count',88:'Comparison',56:'Activate'},
  1812:{56:'Activate'},1814:{90:'Speed',91:'Delay',92:'Offset',105:'Maximum speed'},
  1616:{535:'Use control ID',580:'Action (0 stop, 1 pause, 2 resume)'},
  1815:{80:'Block A',95:'Block B',138:'Player 1',200:'Player 2',93:'On exit',56:'Activate group'},1816:{80:'Block ID',94:'Dynamic'},
  1817:{80:'Item ID',77:'Amount'},
  2901:{101:'Axis (0 both, 1 X, 2 Y)',290:'X offset',291:'Y offset'},3022:{51:'Destination group'},
  901: {28:'Move X',29:'Move Y',30:'Easing'}, 1007:{35:'Opacity'},1049:{56:'Activate group'},
  1268:{63:'Delay',441:'Spawn ordered',442:'Remap ID pairs',556:'Delay variation'}, 1346:{68:'Degrees',69:'Full turns',70:'Lock rotation',71:'Center group'}, 1347:{71:'Follow group',72:'X modifier',73:'Y modifier'},
  1913:{371:'Zoom'},1914:{110:'Exit static',71:'Camera group',101:'Axis'},1916:{28:'Offset X',29:'Offset Y',101:'Axis'},
  1935:{120:'Time multiplier'},2015:{68:'Rotation in degrees'},2904:{192:'Disable all',196:'First shader layer',197:'Last shader layer'},2919:{176:'Grayscale'},2920:{176:'Sepia'},
  2921:{176:'Invert'},2922:{176:'Hue in degrees'},3029:{533:'Background'},3030:{534:'Ground'},
}
