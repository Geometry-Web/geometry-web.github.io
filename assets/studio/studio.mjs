import { read, write, raw, codec } from './format.mjs'
import { item, plugin, mod, checks, target } from './extensions.mjs'
import { request, status } from './levels.mjs'
import * as library from './library.mjs'
import { inspect } from './inspect.mjs'

const dialog = document.getElementById('wd')
const css = document.createElement('link')
css.rel = 'stylesheet'
css.href = 'assets/studio/studio.css'
document.head.append(css)
const text = new TextEncoder()
const get = (key, fallback = []) => JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
const put = (key, value) => localStorage.setItem(key, JSON.stringify(value))
const mods = () => get('wd.mods')
const plugins = () => get('wd.plugins')
const active = () => plugins().filter((p) => p.enabled)
const items = () => [...get('wd.items'), ...active().flatMap((p) => p.items || [])]
const definitions = () => (typeof allObjects === 'undefined' ? {} : allObjects)
let current = 'Home',
  level,
  revision = 0,
  cleanup,
  renderMs
window.addEventListener('beforeunload', (event) => {
  if (level?.dirty) {
    event.preventDefault()
    event.returnValue = true
  }
})
function el(parent, tag, value, cls) {
  const node = document.createElement(tag)
  if (value != null) node.textContent = value
  if (cls) node.className = cls
  parent.append(node)
  return node
}
const nav = el(dialog, 'nav'),
  head = el(dialog, 'header'),
  title = el(head, 'h2'),
  main = el(dialog, 'main'),
  footer = el(dialog, 'footer')
const note = (value) => (footer.textContent = value)
const panel = (parent, label) => {
  const box = el(parent, 'section')
  el(box, 'h3', label)
  return box
}
const row = (parent) => el(parent, 'div', '', 'row')
const msg = (parent, value) => el(parent, 'p', value)
async function run(fn) {
  try {
    await fn()
  } catch (e) {
    note('⚠ ' + e.message)
  }
}
function button(parent, label, fn, cls) {
  const b = el(parent, 'button', label, cls)
  b.onclick = async () => {
    b.disabled = true
    await run(fn)
    b.disabled = false
  }
  return b
}
function input(parent, label, value = '', change) {
  const box = el(parent, 'label', label)
  const control = el(box, 'input')
  control.value = value ?? ''
  control.oninput = () => change?.(control.value)
  return control
}
function select(parent, options, change) {
  const s = el(parent, 'select')
  for (const [value, label] of options) el(s, 'option', label).value = value
  s.onchange = () => run(() => change?.(s.value))
  return s
}
function pick(parent, label, accept, handle, multiple = false) {
  button(parent, label, () => {
    const file = document.createElement('input')
    file.type = 'file'
    file.accept = accept
    file.multiple = multiple
    file.onchange = () =>
      run(async () => {
        for (const f of file.files) {
          if (f.size > 32 * 1024 * 1024) throw Error('File exceeds 32 MiB')
          await handle(f)
        }
      })
    file.click()
  })
}
function download(value, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([value]))
  a.download = name.replace(/[^\w. -]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function json(value, name) {
  download(JSON.stringify(value, null, 2), name + '.json')
}
function details(parent, name) {
  const d = el(parent, 'details')
  el(d, 'summary', name)
  return d
}
const ui = { el, panel, row, msg, button, input, select, note, run, details }
const tabs = {
  Home: home,
  Levels: search,
  Editor: editor,
  'Custom Items': custom,
  'Geode Mods': manager,
  Account: account,
  Collections: collections,
  Leaderboards: scores,
  'API Explorer': () => search(true),
  Settings: settings,
  'Integration status': integration,
}
el(nav, 'img').src = 'wd_branding/wordmark/wordmark_500.png'
for (const name of Object.keys(tabs)) button(nav, name, () => go(name))
button(head, 'Back to game ×', () => dialog.close())
dialog.ondragover = (e) => e.preventDefault()
dialog.ondrop = (e) => {
  e.preventDefault()
  if (e.dataTransfer.files.length === 1) run(() => openFile(e.dataTransfer.files[0]))
  else note('Drop one level at a time.')
}
dialog.addEventListener('close', () => {
  cleanup?.()
  revision++
})
export function show() {
  go(current)
}
function go(name) {
  cleanup?.()
  cleanup = null
  current = name
  title.textContent = name
  main.replaceChildren()
  main.scrollTop = 0
  dialog.style.setProperty('--accent', active().find((p) => p.theme)?.theme || '#c1fb3d')
  for (const b of nav.querySelectorAll('button')) b.classList.toggle('active', b.textContent === name)
  note('Studio  /  GD ' + target + ' file tools  ·  Local workspace')
  const token = ++revision
  run(() => tabs[name](false, token))
}
function newId() {
  return crypto.randomUUID()
}
async function openLevel(bytes, name, info = {}, source) {
  if (level?.dirty && !confirm('Discard unsaved Studio changes?')) return
  note('Reading level…')
  const next = await read(bytes, name)
  if (source) Object.assign(next.meta, source)
  level = Object.assign(next, { info: { id: newId(), folder: '', collection: '', ...info }, dirty: !info.id })
  go('Editor')
}
async function openFile(f) {
  if (f.size > 32 * 1024 * 1024) throw Error('File exceeds 32 MiB')
  await openLevel(new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.[^.]+$/, ''), { filename: f.name })
}
function actions(parent) {
  const r = row(parent)
  button(r, '+ New level', () => openLevel(text.encode('kA1,0;'), 'Untitled'), 'primary')
  pick(r, 'Import level', '.gmd,.gdlvl,.wd,.txt,.gz', openFile)
  if (level) button(r, 'Resume ' + level.meta.k2, () => go('Editor'))
  msg(parent, 'Drop a .gmd, .gdlvl, .wd or level string anywhere in Studio.')
}
function home() {
  const box = panel(main, 'Level workshop')
  actions(box)
  const grid = el(main, 'div', '', 'grid')
  for (const [name, description] of [
    ['Collections', 'Browse Studio saves and copy levels from Create.'],
    ['Levels', 'Search by name or ID and inspect timed levels.'],
    ['Geode Mods', 'Check manifest targets and required dependencies.'],
    ['Custom Items', 'Register browser objects and manage extensions.'],
  ]) {
    const card = panel(grid, name)
    msg(card, description)
    button(card, 'Open →', () => go(name))
  }
  msg(
    main,
    'Studio runs locally alongside the Phaser editor. Use Back to game to return to the original menu.',
  )
}
async function collections(_, token) {
  actions(main)
  const filter = input(main, 'Find by title, folder or collection')
  const grid = el(main, 'div', '', 'grid')
  const entries = await library.list()
  if (token !== revision) return
  const local = get('created_levels')
  let page = 0
  function draw() {
    grid.replaceChildren()
    const matches = [
      ...entries.sort((a, b) => b.time - a.time),
      ...local.map((data) => ({ name: data.levelName, folder: 'Create', data })),
    ].filter((x) =>
      [x.name, x.folder, x.collection].join(' ').toLowerCase().includes(filter.value.toLowerCase()),
    )
    if (!matches.length) msg(grid, 'No matching local levels.')
    for (const x of matches.slice(page * 18, page * 18 + 18)) {
      const card = panel(grid, x.name)
      if (x.thumb) el(card, 'img', null, 'thumb').src = x.thumb
      msg(card, [x.folder || 'Library', x.collection].filter(Boolean).join(' / '))
      if (x.data)
        button(card, 'Open copy', () =>
          openLevel(
            text.encode(x.data.levelString),
            x.name,
            {},
            {
              k3: x.data.description || '',
              k16: String(x.data.version || 1),
              k45: String(Math.max(0, +x.data.songId || 0)),
            },
          ),
        )
      else {
        button(card, 'Open', async () => {
          const saved = await library.load(x.id)
          await openLevel(saved.bytes, x.name, x)
          if (level?.info.id === x.id) level.original = saved.original
        })
        button(
          card,
          'Delete',
          async () => {
            if (confirm('Delete this Studio save?')) {
              await library.remove(x.id)
              if (level?.info.id === x.id) level.dirty = true
              go('Collections')
            }
          },
          'danger',
        )
      }
    }
    if (page)
      button(grid, 'Previous', () => {
        page--
        draw()
      })
    if (matches.length > (page + 1) * 18)
      button(grid, 'Next', () => {
        page++
        draw()
      })
  }
  filter.oninput = () => {
    page = 0
    draw()
  }
  draw()
}
async function validate(l) {
  const result = await codec('unpack', text.encode(raw(l)))
  if (!result.rows) throw Error('Invalid level records')
  const ids = new Set([...Object.keys(definitions()), ...[...items(), ...l.embedded].map((x) => x.id)])
  const missing = result.ids.filter((id) => !ids.has(id))
  return (
    'Structure valid. Uninterpreted property keys retained: ' +
    (result.unknown.join(', ') || 'none') +
    '. Unregistered IDs: ' +
    (missing.join(', ') || 'none') +
    '. Gameplay support varies.'
  )
}
async function publish(l) {
  await write(l, 'gmd')
  const levelString = await codec('pack', raw(l))
  const local = get('created_levels')
  const createdId =
    'local_' +
    (1 + local.reduce((max, x) => Math.max(max, Number(String(x.createdId).split('_')[1]) || 0), 0))
  local.push({
    createdId,
    levelName: l.meta.k2,
    description: l.meta.k3 || '',
    levelString,
    version: +l.meta.k16 || 1,
    levelLength: 0,
    levelId: null,
    normalBest: 0,
    practiceBest: 0,
    status: 'Unverified',
    songId: +l.meta.k45 || -1,
    song: l.meta.k45 > 0 ? 'Song ' + l.meta.k45 : 'Official track ' + (l.meta.k8 || 0),
  })
  put('created_levels', local)
  note('Copied to Create. Reopen the game’s list to refresh it.')
}
function editor() {
  if (!level) return actions(main)
  const l = level
  const box = panel(
    main,
    l.format +
      '  ·  ' +
      l.encoding +
      (l.meta.k50 ? '  ·  Binary ' + l.meta.k50 + (l.meta.k50 === '51' ? ' (2.209)' : '') : ''),
  )
  const controls = row(box)
  button(
    controls,
    'Save to library',
    async () => {
      const bytes = text.encode(await write(l, 'wd', items()))
      const info = { ...l.info, name: l.meta.k2, time: Date.now() }
      await library.save(info, { bytes, original: l.original })
      l.dirty = false
      note('Saved locally in Collections.')
    },
    'primary',
  )
  for (const kind of ['wd', 'gmd', 'gdlvl'])
    button(controls, '↓ .' + kind, async () =>
      download(await write(l, kind, items()), l.meta.k2 + '.' + kind),
    )
  button(controls, '↓ Original', () => download(l.original, l.info.filename || 'original.txt'))
  button(controls, 'Copy to Create', () => publish(l))
  const result = msg(
    box,
    'Create receives a gameplay copy only. Keep the Studio file for full metadata and unknown properties.',
  )
  button(controls, 'Validate', async () => (result.textContent = await validate(l)))
  const r = row(box)
  for (const [k, label] of Object.entries({ k2: 'Title', k5: 'Creator', k16: 'Revision', k17: 'Game code' }))
    input(r, label, l.meta[k], (v) => {
      l.meta[k] = v
      l.dirty = true
    })
  const d = details(box, 'Description, songs & organization')
  input(d, 'Description', l.meta.k3, (v) => {
    l.meta.k3 = v
    l.dirty = true
  })
  const fields = row(d)
  for (const [k, label] of [
    ['folder', 'Folder'],
    ['collection', 'Collection'],
  ])
    input(fields, label, l.info[k], (v) => {
      l.info[k] = v
      l.dirty = true
    })
  for (const [k, label] of [
    ['k8', 'Official song ID'],
    ['k45', 'Custom song ID'],
  ])
    input(fields, label, l.meta[k], (v) => {
      l.meta[k] = v
      l.dirty = true
    })
  pick(d, 'Set thumbnail', 'image/png,image/jpeg,image/webp', async (f) => {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 512000)
      throw Error('Use PNG, JPEG or WebP up to 500 KB')
    const reader = new FileReader()
    reader.onload = () => {
      l.info.thumb = reader.result
      l.dirty = true
      note('Thumbnail ready. Save to update Collections.')
    }
    reader.readAsDataURL(f)
  })
  const projectItems = new Map([...items(), ...l.embedded].map((x) => [x.id, x]))
  cleanup = inspect(
    main,
    l,
    ui,
    definitions(),
    [...projectItems.values()],
    Object.assign(Object.create(null), ...active().map((p) => p.labels)),
    (ms) => (renderMs = ms),
  )
  if (l.unknown.length)
    note(
      'Retained uninterpreted properties · ' +
        l.unknown.slice(0, 28).join(', ') +
        (l.unknown.length > 28 ? ' …' : ''),
    )
}
function search(explorer = false) {
  const box = panel(main, 'GD level services')
  const controls = row(box)
  const q = input(controls, 'Level name or ID')
  const mode = select(controls, [
    [0, 'Search'],
    [1, 'Most downloaded'],
    [2, 'Most liked'],
    [4, 'Recent'],
    [6, 'Featured'],
    [21, 'Daily history'],
    [22, 'Weekly history'],
  ])
  const diff = select(controls, [
    ['-', 'Any difficulty'],
    [1, 'Easy'],
    [2, 'Normal'],
    [3, 'Hard'],
    [4, 'Harder'],
    [5, 'Insane'],
    [-2, 'Demon'],
  ])
  const output = el(main, 'div')
  let seq = 0
  async function getLevel(id, creator) {
    note('Fetching level…')
    const data = await request(true, { levelID: id })
    if (explorer) {
      output.replaceChildren()
      msg(output, JSON.stringify({ ...data, 4: data[4].length + ' encoded characters' }, null, 2))
    } else {
      let description = ''
      try {
        description = decodeURIComponent(escape(atob((data[3] || '').replace(/-/g, '+').replace(/_/g, '/'))))
      } catch {
        note('Description could not be decoded')
      }
      await openLevel(
        text.encode(data[4]),
        data[2],
        {},
        {
          k5: creator || '',
          k3: description,
          k16: data[5] || '1',
          k17: data[13] || '22',
          k8: data[12] || '0',
          k45: data[35] || '0',
        },
      )
    }
  }
  async function find(page = 0) {
    const n = ++seq
    output.replaceChildren()
    note('Requesting page ' + (page + 1) + '…')
    const data = await request(false, { type: mode.value, str: q.value, page, diff: diff.value, len: '-' })
    if (n !== seq || !output.isConnected) return
    note('Page ' + (page + 1) + ' · ' + status.message)
    for (const x of data.levels) {
      const card = panel(output, x[2] + '  ·  #' + x[1])
      msg(
        card,
        (x.creator || 'Player ID ' + (x[6] || '—')) +
          '   ·   Downloads ' +
          (x[10] ?? '—') +
          '   ·   Likes ' +
          (x[14] ?? '—') +
          '   ·   Stars ' +
          (x[18] ?? '—'),
      )
      msg(
        card,
        'Difficulty ' +
          (x[17] === '1'
            ? 'Demon ' + (x[43] ?? '')
            : x[25] === '1'
              ? 'Auto'
              : +x[8]
                ? +x[9] / +x[8]
                : 'Unrated') +
          '   ·   Feature score ' +
          (x[19] ?? '—'),
      )
      if (explorer) msg(details(card, 'Response fields'), JSON.stringify(x, null, 2))
      button(card, explorer ? 'Inspect download' : 'Open in Studio', () => getLevel(x[1], x.creator))
    }
    if (page) button(output, 'Previous', () => find(page - 1))
    const [total, offset, size] = data.paging.split(':').map(Number)
    if (offset + size < total || (!size && data.levels.length >= 10))
      button(output, 'Next', () => find(page + 1))
  }
  button(controls, 'Search', () => find(), 'primary')
  q.onkeydown = (e) => {
    if (e.key === 'Enter') run(() => find())
  }
  button(controls, 'Daily', () => getLevel(-1))
  button(controls, 'Weekly', () => getLevel(-2))
  msg(
    box,
    'Uses the configured direct connection and proxy fallback. Availability depends on the GD service and relay.',
  )
}
function account() {
  const box = panel(main, 'Geometry Dash · disconnected')
  msg(
    box,
    'No authorized sign-in provider is configured. Studio cannot verify identity, sync accounts or retrieve private statistics. Never enter a GD password here.',
  )
  const local = panel(main, 'Local browser profile')
  msg(
    local,
    'Selected icon · ' +
      (window.currentPlayer || 'Unavailable') +
      '\nCreated levels · ' +
      get('created_levels').length +
      '\nSaved online levels · ' +
      get('gd_saved_online_levels').length,
  )
}
function scores() {
  const box = panel(main, 'Personal bests · this browser')
  msg(box, 'Global rankings are unavailable. These scores come from your local level records.')
  const records = [...get('created_levels'), ...get('gd_saved_online_levels')]
    .filter((x) => Number.isFinite(x.normalBest))
    .sort((a, b) => b.normalBest - a.normalBest)
  if (!records.length) msg(box, 'No local records yet.')
  for (const [i, x] of records.slice(0, 100).entries())
    msg(box, i + 1 + '.  ' + (x.levelName || x.name || x.id) + '   ·   ' + x.normalBest + '%')
}
export function register(value) {
  const next = item(value)
  if (items().some((x) => x.id === next.id)) throw Error('Duplicate item ID')
  put('wd.items', [...get('wd.items'), next])
  if (dialog.open && current === 'Custom Items') go(current)
  return next.id
}
function custom() {
  const box = panel(main, 'Custom Item API  /  v1')
  msg(box, 'Custom items use .wd projects. Native exports require a compatible adapter.')
  pick(box, 'Import item JSON', '.json', async (file) => {
    const data = JSON.parse(await file.text())
    const values = (Array.isArray(data) ? data : [data]).map(item)
    const ids = [...items(), ...values].map((x) => x.id)
    if (new Set(ids).size !== ids.length) throw Error('Duplicate item ID')
    put('wd.items', [...get('wd.items'), ...values])
    go(current)
  })
  button(box, 'Export catalog', () => json(items(), 'catalog'))
  for (const x of items()) {
    const r = row(box)
    const src = x.icon || x.texture || x.sprite
    const icon = el(r, src ? 'img' : 'span', '', 'swatch')
    if (src) icon.src = src
    else icon.style.background = x.color
    el(r, 'span', x.name + '  ·  ' + x.id + '  /  ' + x.category)
    button(r, 'Export', () => json(x, x.id))
    if (get('wd.items').some((y) => y.id === x.id))
      button(r, 'Remove', () => {
        put(
          'wd.items',
          get('wd.items').filter((y) => y.id !== x.id),
        )
        go(current)
      })
  }
  const p = panel(main, 'Extensions')
  msg(p, 'Data-only manifests. No scripts, network access, credentials or file writes.')
  pick(p, 'Install manifest', '.json', async (file) => {
    const v = plugin(
      JSON.parse(await file.text()),
      active().map((x) => x.id),
    )
    if (plugins().some((x) => x.id === v.id)) throw Error('Duplicate extension ID')
    const ids = [...items(), ...(v.items || [])].map((x) => x.id)
    if (new Set(ids).size !== ids.length) throw Error('Duplicate item ID')
    if (confirm('Enable ' + v.name + ' by ' + v.author + '?\nPermissions: ' + v.permissions.join(', '))) {
      put('wd.plugins', [...plugins(), v])
      go(current)
    }
  })
  for (const ext of plugins()) {
    const r = row(p)
    el(r, 'span', ext.name + ' ' + ext.version + ' · ' + ext.permissions.join(', '))
    function update(remove) {
      if (active().some((x) => x.dependencies.includes(ext.id)))
        throw Error('Disable dependent extensions first')
      if (!remove && !ext.enabled) {
        plugin(
          ext,
          active().map((x) => x.id),
        )
        if (ext.items?.some((x) => items().some((y) => x.id === y.id))) throw Error('Duplicate item ID')
      }
      put(
        'wd.plugins',
        plugins()
          .filter((x) => !remove || x.id !== ext.id)
          .map((x) => (x.id === ext.id ? { ...x, enabled: !x.enabled } : x)),
      )
      go(current)
    }
    button(r, ext.enabled ? 'Disable' : 'Enable', () => update(false))
    button(r, 'Uninstall', () => update(true))
  }
}
function manager() {
  const box = panel(main, 'Mod Manager  /  GD ' + target)
  msg(
    box,
    'Select .geode packages, extracted mod.json files or an exported catalog. Only manifest data is read. No native code runs.',
  )
  async function ingest(file) {
    const data = /\.geode$/i.test(file.name)
      ? (await codec('geode', new Uint8Array(await file.arrayBuffer()))).manifest
      : JSON.parse(await file.text())
    const map = new Map(mods().map((m) => [m.id, m]))
    for (const m of Array.isArray(data) ? data : [data]) map.set(mod(m).id, m)
    put('wd.mods', [...map.values()])
  }
  pick(
    box,
    'Import manifests',
    '.json,.geode',
    async (f) => {
      await ingest(f)
      go(current)
    },
    true,
  )
  button(box, 'Scan selected folder', () => {
    const chooser = document.createElement('input')
    chooser.type = 'file'
    chooser.webkitdirectory = true
    chooser.onchange = () =>
      run(async () => {
        const failures = []
        let count = 0
        for (const f of chooser.files) {
          if (!/^(mod\.json|.*\.geode)$/i.test(f.name)) continue
          try {
            if (f.size > 32 * 1024 * 1024) throw Error('Package exceeds 32 MiB')
            await ingest(f)
            count++
          } catch (e) {
            failures.push(f.name + ' · ' + e.message)
          }
        }
        go('Geode Mods')
        note(count + ' manifests imported. ' + failures.join(' / '))
      })
    chooser.click()
  })
  button(box, 'Export metadata', () => json(mods(), 'geode'))
  const os = select(
    box,
    [
      ['win', 'Windows'],
      ['mac', 'macOS'],
      ['android', 'Android'],
      ['ios', 'iOS'],
    ],
    (value) => {
      put('wd.os', value)
      go(current)
    },
  )
  os.value = get('wd.os', 'win')
  const catalog = mods()
  for (const m of catalog) {
    const card = panel(main, m.name + '  ' + m.version)
    msg(
      card,
      m.id + '  ·  ' + (m.developers || m.developer || 'Unknown developer') + '\n' + (m.description || ''),
    )
    el(
      card,
      'strong',
      checks(m, catalog, os.value).join('  ·  ') || 'Declared target and dependency checks passed',
    )
    for (const ext of active().filter((x) => x.geode?.id === m.id)) {
      msg(card, ext.name + ' · ' + ext.geode.note)
    }
    msg(
      details(card, 'GD targets, dependencies & features'),
      JSON.stringify(
        {
          gd: m.gd,
          dependencies: m.dependencies,
          features: m.features,
          settings: Object.keys(m.settings || {}),
        },
        null,
        2,
      ),
    )
    const config = {}
    for (const [key, s] of Object.entries(m.settings || {})) {
      if (!['bool', 'int', 'float', 'string'].includes(s?.type)) continue
      const field = input(card, s.name || key, s.default)
      config[key] = () => {
        if (s.type === 'string') return field.value
        if (s.type === 'bool') {
          if (!['true', 'false'].includes(field.value)) throw Error('Expected true or false')
          return field.value === 'true'
        }
        const n = Number(field.value)
        if (
          !field.value.trim() ||
          !Number.isFinite(n) ||
          (s.type === 'int' && !Number.isInteger(n)) ||
          n < s.min ||
          n > s.max
        )
          throw Error('Invalid ' + key)
        return n
      }
    }
    if (Object.keys(config).length)
      button(card, 'Export settings draft', () =>
        json(
          { id: m.id, settings: Object.fromEntries(Object.entries(config).map(([k, v]) => [k, v()])) },
          m.id,
        ),
      )
    button(card, 'Forget metadata', () => {
      put(
        'wd.mods',
        catalog.filter((x) => x.id !== m.id),
      )
      go(current)
    })
  }
}
function integration() {
  const box = panel(main, 'Compatibility  /  ' + target)
  for (const line of [
    'GD account · Disconnected',
    'Level API · ' + status.message,
    'Geode · ' + mods().length + ' imported manifests, no companion',
    'Item API v1 · ' + items().length + ' registered',
    'Formats · Single dictionary XML, compressed XML, raw and compressed strings, .wd',
    'Player · Existing Phaser subset, no guarantee of trigger parity',
  ])
    msg(box, line)
}
function settings() {
  const box = panel(main, 'Performance  /  live browser metrics')
  const stats = msg(box, 'Sampling frames…')
  msg(box, 'Studio pauses the game. Frame samples represent browser refresh while this panel is open.')
  button(box, 'Integration status', () => go('Integration status'))
  let start = performance.now(),
    frames = 0,
    id
  function frame(now) {
    frames++
    if (now - start >= 1000) {
      const resources = performance.getEntriesByType('resource')
      const nav = performance.getEntriesByType('navigation')[0]
      stats.textContent = [
        Math.round((frames * 1000) / (now - start)) +
          ' FPS   ·   ' +
          ((now - start) / frames).toFixed(2) +
          ' ms/frame',
        'JS heap · ' +
          (performance.memory
            ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MiB'
            : 'Unavailable'),
        'Page load · ' + (nav?.loadEventEnd ? Math.round(nav.loadEventEnd) + ' ms' : 'Pending'),
        'Latest Studio request · ' + (status.ms == null ? 'None' : status.ms + ' ms'),
        'Resource timing entries · ' +
          resources.length +
          '   ·   Images loaded ' +
          [...document.images].filter((x) => x.complete && x.naturalWidth).length +
          '/' +
          document.images.length,
        'Last structure draw · ' + (renderMs == null ? 'No preview yet' : renderMs.toFixed(2) + ' ms'),
      ].join('\n')
      frames = 0
      start = now
    }
    id = requestAnimationFrame(frame)
  }
  id = requestAnimationFrame(frame)
  cleanup = () => cancelAnimationFrame(id)
}
