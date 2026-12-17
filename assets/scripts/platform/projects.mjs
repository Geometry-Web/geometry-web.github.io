import { el, row, input, button, choose, download, sheet, run, readLocal, storeLocal } from './controls.mjs?v=3'
import { codec, read, raw, write } from './format.mjs?v=5'
import { installed, prepareItems, definition } from './items.mjs?v=6'
const encoder = new TextEncoder()
const levels = () => readLocal('created_levels')
let database
function db() {
  return (database ??= new Promise((resolve, reject) => {
    const name = globalThis.WDStore?.dbName('WebDashersProjects') ?? 'WebDashersProjects'
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }))
}
async function file(key, value) {
  const database = await db()
  return new Promise((resolve, reject) => {
    const tx = database.transaction('files', value === undefined ? 'readonly' : 'readwrite')
    const store = tx.objectStore('files')
    const q =
      value === undefined ? store.get(key) : value === null ? store.delete(key) : store.put(value, key)
    tx.oncomplete = () => resolve(q.result)
    tx.onabort = () => reject(tx.error)
  })
}
export async function forget(level) {
  if (level.fileKey) await file(level.fileKey, null)
  if (level.sourceKey) await file(level.sourceKey, null)
}
async function payload(level) {
  if (!level.fileKey) return { packed: level.levelString, items: [] }
  const data = await file(level.fileKey)
  if (!data?.packed) throw Error('The local data for this level is missing.')
  return data
}
export async function prepare(scene, level) {
  const data = await payload(level)
  await prepareItems(scene, data.items || [])
  if (!data.packed) throw Error('Empty level')
  if (data.packed.length > 60000) {
    const parsed = await codec('play', data.packed)
    if (!parsed.rows) throw Error('Unexpected level format')
    // The next scene consumes the decoded rows once, without a second inflate.
    window._wdPrepared = { packed: data.packed, header: parsed.header, rows: parsed.rows }
  }
  return data.packed
}
async function unpackProject(level) {
  const { packed, items } = await payload(level)
  const source = level.sourceKey ? await file(level.sourceKey) : null
  if (level.sourceKey && !source) throw Error('Source metadata is missing. Export cancelled.')
  const project = await read(encoder.encode(packed), level.levelName)
  project.embedded = items || []
  if (source) {
    project.xml = source.xml
    project.initial = source.initial
    project.meta = { ...source.initial }
    project.original = source.original
    project.format = source.format
    project.encoding = source.encoding
    project.edited = !!level.fileEdited
  }
  const m = project.meta
  if (!source) {
    m.k23 = String(Number(level.levelLength) || 0)
    if (level.levelId) m.k42 = String(level.levelId)
    if (level.creatorId) m.k6 = String(level.creatorId)
    if (level.accountId) m.k60 = String(level.accountId)
  }
  if (!source || level.levelName !== level.importTitle) m.k2 = level.levelName
  if (!source || level.description !== level.importDescription) m.k3 = level.description || ''
  if (!source || level.creator !== level.importCreator) m.k5 = level.creator || ''
  if (!source || level.version !== level.importVersion) m.k16 = String(level.version || 1)
  if (!source || level.songId !== level.importSong) {
    m.k45 = String(Math.max(0, Number(level.songId) || 0))
    m.k8 = String(Math.max(0, -Number(level.songId) - 1) || 0)
  }
  return project
}
function preview(p, l) {
  const c = el(p, 'canvas')
  c.width = 1000
  c.height = 250
  const ctx = c.getContext('2d')
  const { points, sorted, minY, maxY } = l
  const start = points[sorted[0] * 2] || 0
  const end = points[sorted.at(-1) * 2] || 0
  const w = Math.max(end - start, 30),
    h = Math.max(maxY - minY, 90)
  const size = Math.max(2, Math.min(26, (30 * 970) / w, (30 * 223) / h))
  ctx.fillStyle = '#b1f8ff'
  // Collapse points occupying the same pixel in very dense imports.
  const drawn = new Set()
  for (const i of sorted) {
    const x = Math.round(24 + (920 * (points[2 * i] - start)) / w)
    const y = Math.round(200 - (171 * (points[2 * i + 1] - minY)) / h)
    const pos = y * c.width + x
    if (!drawn.has(pos)) {
      ctx.fillRect(x, y, size, size)
      drawn.add(pos)
    }
  }
  const m = l.meta
  el(
    p,
    'p',
    [
      l.format,
      l.encoding,
      m.k50 ? 'Binary ' + m.k50 + (m.k50 === '51' ? ' (2.209)' : '') : m.k17 ? 'Game ' + m.k17 : null,
      sorted.length.toLocaleString() + ' objects',
    ]
      .filter(Boolean)
      .join(' • '),
  )
  if (m.k5) el(p, 'p', 'By ' + m.k5)
  const knownItems = new Set([...l.embedded, ...installed()].map((x) => x.id))
  const missing = l.ids.filter((id) => !getObjectFromId(id) && !knownItems.has(id))
  const triggers = l.ids.filter((id) => getObjectFromId(id)?.type === 'trigger' && !supported.has(+id))
  const details = el(p, 'details')
  el(
    details,
    'summary',
    missing.length +
      ' unknown IDs • ' +
      triggers.length +
      ' unverified triggers • ' +
      l.unknown.length +
      ' raw keys',
  )
  el(
    details,
    'p',
    'Unknown objects · ' +
      (missing.join(', ') || 'None') +
      '\nTrigger behavior unverified · ' +
      (triggers.join(', ') || 'None') +
      '\nPreserved properties without full validation · ' +
      (l.unknown.join(', ') || 'None'),
  )
  const extras = Object.keys(m).filter((k) => m[k] !== '' && k !== 'k3')
  el(details, 'small', extras.map((k) => k + ' = ' + m[k]).join(' • '))
}
const supported = new Set([
  29, 30, 31, 34, 901, 1007, 1346, 1006, 1268, 1616, 1814, 1347, 1816, 1815, 1049, 1520, 1612, 1613, 1585,
  1812, 1595, 1817, 1611, 1811, 1935, 1913,
  1914, 1916, 2015, 2904, 2919, 2920, 2921, 2922, 3029, 3030, 3600,
])
export async function importFile(scene, f, original) {
  if (f.size > 33554432) throw Error('File exceeds 32 MiB.')
  const p = sheet(scene, 'Import level')
  p.status.textContent = 'Reading level…'
  const l = await read(new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.[^.]+$/, ''))
  if (!p.root.open) return
  const m = l.meta
  el(p.inner, 'h3', m.k2 || f.name)
  preview(p.inner, l)
  if (m.k3) el(p.inner, 'p', m.k3)
  if (l.embedded.length)
    el(p.inner, 'p', l.embedded.length + ' project-only item definitions. No scripts will run.')
  if (l.sorted.length > 20000)
    el(p.inner, 'p', 'Dense level. Opening in the game may take extra time and memory.')
  const collection = input(p.inner, 'Collection')
  p.status.textContent = 'Ready to add to My Levels'
  button(p.footer, 'Import', async () => {
    p.status.textContent = 'Saving…'
    const level = await persist(scene, l, f.name, collection.value.trim(), original, () => p.root.open)
    if (!level) return
    p.close()
    scene._wdFilter = ''
    if (scene._editorOverlay) scene._closeEditorMenu(false, () => scene._openLevelView(level))
    else if (scene._searchOverlay) scene._closeSearchMenu(false, () => scene._openLevelView(level))
    else if (scene._editorMenuContainer?.visible) {
      const done = sheet(scene, 'Level imported')
      el(done.inner, 'p', 'Saved to My Levels. Your current edit is still open.')
    }
  })
}
export function pickLevel(scene) {
  choose('.gmd,.gdlvl,.wd,.txt,.gz', (f) => importFile(scene, f))
}
export async function details(scene, level, exporting = false) {
  const p = sheet(scene, exporting ? 'Export level' : 'Level details')
  p.status.textContent = 'Reading…'
  const l = await unpackProject(level)
  if (!p.root.open) return
  p.status.textContent = ''
  el(p.inner, 'h3', level.levelName)
  preview(p.inner, l)
  if (exporting) {
    const hasCustom = l.ids.some((id) => id.includes(':'))
    if (hasCustom)
      el(p.inner, 'p', 'Browser items require a .wd project. Native GD cannot load these definitions.')
    for (const kind of hasCustom ? ['wd'] : ['gmd', 'gdlvl', 'wd']) {
      button(p.footer, '.' + kind, async () => {
        p.status.textContent = 'Encoding…'
        const output = await write(l, kind, installed())
        const check = await read(encoder.encode(output))
        if (raw(check) !== raw(l)) throw Error('Level validation failed. Nothing was downloaded.')
        download(output, level.levelName + '.' + kind)
        p.status.textContent = 'Validated'
      })
    }
    if (level.sourceKey) button(p.inner, 'Original file', () => download(l.original, level.filename))
    return
  }
  if (level.accountId)
    el(p.inner, 'p', 'Reported creator account ' + level.accountId + ' • Ownership unverified')
  const fields = row(p.inner)
  const creator = input(fields, 'Creator (file metadata)', level.creator)
  const collection = input(fields, 'Collection', level.collection)
  const version = input(fields, 'Revision', level.version, 'number')
  let thumb = level.thumbnail
  const img = el(p.inner, 'img', null, 'thumbnail')
  img.hidden = !thumb
  if (thumb) img.src = thumb
  button(p.inner, 'Choose thumbnail', () =>
    choose('image/png,image/jpeg,image/webp', async (f) => {
      if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 2097152)
        throw Error('Choose a PNG, JPEG or WebP up to 2 MiB.')
      const bitmap = await createImageBitmap(f)
      const c = document.createElement('canvas')
      c.width = 300
      c.height = 150
      const scale = Math.max(300 / bitmap.width, 150 / bitmap.height)
      const w = bitmap.width * scale,
        h = bitmap.height * scale
      c.getContext('2d').drawImage(bitmap, (300 - w) / 2, (150 - h) / 2, w, h)
      bitmap.close()
      img.src = thumb = c.toDataURL('image/webp', 0.82)
      img.hidden = false
    }),
  )
  button(p.footer, 'Save', () => {
    if (!Number.isSafeInteger(+version.value) || +version.value < 1)
      throw Error('Use a positive revision number.')
    const changes = {
      creator: creator.value,
      collection: collection.value.trim(),
      version: +version.value,
      thumbnail: thumb,
    }
    const list = levels()
    const entry = list.find((x) => x.createdId === level.createdId)
    if (!entry) throw Error('Level no longer exists.')
    Object.assign(entry, changes)
    storeLocal('created_levels', list)
    Object.assign(level, changes)
    p.close()
    scene._wdVersionText?.setText('Version: ' + level.version)
  })
}
export function filterLevels(scene, entries) {
  const q = (scene._wdFilter || '').toLowerCase()
  return q
    ? entries.filter((l) =>
        [l.levelName, l.creator, l.createdId, l.collection, l.song].some((x) =>
          String(x || '')
            .toLowerCase()
            .includes(q),
        ),
      )
    : entries
}
export function collections(scene, query) {
  const p = sheet(scene, 'My Levels')
  const filter = input(p.inner, 'Search by name, creator, collection or song', query ?? scene._wdFilter)
  const actions = row(p.inner)
  function open(q) {
    scene._wdFilter = q
    p.close()
    if (scene._searchOverlay) scene._closeSearchMenu(false, () => scene._openEditorMenu())
    else scene._closeEditorMenu(false, () => scene._openEditorMenu())
  }
  for (const name of new Set(
    levels()
      .map((l) => l.collection)
      .filter(Boolean),
  ))
    button(actions, name, () => open(name))
  button(p.footer, 'All levels', () => open(''))
  button(p.footer, 'Find', () => open(filter.value.trim()))
  filter.onkeydown = (e) => {
    if (e.key === 'Enter') open(filter.value.trim())
  }
  button(p.inner, 'Import file', () => pickLevel(scene))
  // Allow users of the earlier release to retrieve their local projects.
  if (!globalThis.WDStore?.id && indexedDB.databases)
    run(scene, async () => {
      if (!(await indexedDB.databases()).some((x) => x.name === 'WebDashersStudio')) return
      const req = indexedDB.open('WebDashersStudio')
      req.onsuccess = () => {
        const old = req.result
        if (!p.root.open) {
          old.close()
          return
        }
        p.dispose = () => old.close()
        const q = old.transaction('index').objectStore('index').getAll()
        q.onsuccess = () => {
          if (!q.result.length) return
          const list = el(p.inner, 'details')
          el(list, 'summary', 'Previous local projects')
          for (const info of q.result)
            button(list, info.name, () => {
              const data = old.transaction('files').objectStore('files').get(info.id)
              data.onsuccess = () =>
                run(scene, () =>
                  importFile(scene, new File([data.result.bytes], info.name + '.wd'), data.result.original),
                )
            })
        }
      }
    })
}
export async function save(scene) {
  if (scene._wdSaving) return false
  scene._wdSaving = true
  const panel = sheet(scene, 'Saving level')
  panel.root.querySelector('header button').disabled = true
  panel.root.oncancel = (e) => e.preventDefault()
  const objects = window.levelObjects
  const id = window.currentlevel[2]
  let newKey
  try {
    const lines = [window.settingslist || '']
    const entries = new Map()
    const preserved = scene._level._wdPreserved || []
    let cursor = 0
    let time = performance.now()
    for (let i = 0; i < objects.length; i++) {
      const o = objects[i],
        s = scene._serializeObject(o)
      while (cursor < preserved.length && preserved[cursor][0] < (o?._wdPosition ?? Infinity))
        lines.push(preserved[cursor++][1])
      if (s) lines.push(s)
      const custom = definition(o?.id)
      if (custom) entries.set(custom.id, custom)
      if (i % 256 === 0 && performance.now() - time > 10) {
        panel.status.textContent = Math.floor((100 * i) / objects.length) + '%'
        await new Promise(requestAnimationFrame)
        time = performance.now()
      }
    }
    while (cursor < preserved.length) lines.push(preserved[cursor++][1])
    lines.push('')
    panel.status.textContent = 'Compressing…'
    const packed = await codec('lines', lines)
    newKey = crypto.randomUUID()
    await file(newKey, { packed, items: [...entries.values()] })
    const list = levels(),
      level = list.find((l) => l.createdId === id)
    if (!level || !panel.root.open) throw Error('Level closed while saving.')
    const previous = level.fileKey
    level.fileKey = newKey
    level.fileEdited = true
    level.lastModified = Date.now()
    delete level.levelString
    if (scene._editorPendingSongId !== undefined) {
      level.songId = scene._editorPendingSongId
      level.song = scene._editorPendingSongName || level.song
    }
    storeLocal('created_levels', list)
    newKey = null
    if (previous) file(previous, null).catch(console.warn)
    window._onlineLevelString = packed
    window._onlineLevelName = level.levelName
    window._onlineLevelId = id
    scene._editorPendingSongId = scene._editorPendingSongName = undefined
    panel.close()
    return true
  } catch (e) {
    if (newKey) file(newKey, null).catch(console.warn)
    panel.close()
    throw e
  } finally {
    scene._wdSaving = false
  }
}

// Commit new files before publishing the entry in My Levels. Copies have their
// own storage keys, so removing the original never breaks a second project.
async function addCopy(scene, level, data, source) {
  level.fileKey = crypto.randomUUID()
  if (source) level.sourceKey = crypto.randomUUID()
  try {
    await file(level.fileKey, data)
    if (source) await file(level.sourceKey, source)
    level.createdId = scene._getNextLocalId()
    delete level.levelString
    storeLocal('created_levels', [...levels(), level])
    return level
  } catch (error) {
    await forget(level)
    throw error
  }
}
export async function addOnlineCopy(scene, level) {
  const packed = level.levelString
  const data = await codec('play', packed)
  if (!data.rows) throw Error('This download has no playable data.')
  return addCopy(scene, level, { packed, items: [] })
}
export async function duplicate(scene, level) {
  const source = level.sourceKey ? await file(level.sourceKey) : null
  if (level.sourceKey && !source) throw Error('Source file is missing.')
  return addCopy(
    scene,
    { ...level, levelName: level.levelName + ' copy', normalBest: 0, practiceBest: 0, status: 'Unverified' },
    await payload(level),
    source,
  )
}

export function thumbnail(scene, url, x, y) {
  const key = 'wd-thumb-' + crypto.randomUUID()
  const texture = scene.textures.createCanvas(key, 200, 100)
  const image = scene.add.image(x, y, key).setDisplaySize(98, 49)
  const source = new Image()
  source.onload = () => {
    if (!image.scene) return
    texture.context.drawImage(source, 0, 0, 200, 100)
    texture.refresh()
  }
  image.once('destroy', () => {
    source.onload = null
    if (scene.textures.exists(key)) scene.textures.remove(key)
  })
  if (/^data:image\/(webp|png|jpeg);base64,/.test(url)) source.src = url
  return image
}

async function persist(scene, l, filename, collection, original, open = () => true) {
  const m = l.meta
  const packed = await codec('pack', raw(l))
  if (!open()) return
  const official = Number(m.k8) || 0,
    custom = Number(m.k45) || 0
  const songId = custom > 0 ? custom : -official - 1
  const level = {
    fileKey: crypto.randomUUID(),
    sourceKey: crypto.randomUUID(),
    levelName: m.k2 || filename,
    importTitle: l.initial.k2 || filename,
    creator: m.k5 || '',
    importCreator: m.k5 || '',
    description: m.k3 || '',
    importDescription: l.initial.k3 || '',
    songId,
    importSong: songId,
    song: custom > 0 ? 'NG#' + custom : window.allLevels[official]?.[1] || 'Track ' + official,
    levelId: m.k1 || null,
    creatorId: m.k6,
    accountId: m.k60,
    levelLength: Number(m.k23) || 0,
    normalBest: 0,
    practiceBest: 0,
    version: Number(m.k16) || 1,
    importVersion: Number(m.k16) || 1,
    status: 'Unverified',
    collection,
    filename,
  }
  try {
    await file(level.sourceKey, {
      original: original || l.original,
      xml: l.xml,
      initial: l.initial,
      format: l.format,
      encoding: l.encoding,
    })
    await file(level.fileKey, { packed, items: l.embedded })
    if (!open()) {
      await forget(level)
      return
    }
    level.createdId = scene._getNextLocalId()
    storeLocal('created_levels', [...levels(), level])
  } catch (e) {
    await forget(level)
    throw e
  }
  return level
}

function lookup(id) {
  const level = levels().find((l) => String(l.createdId) === String(id))
  if (!level) throw Error('Unknown local level')
  return level
}
function summary({ createdId, levelName, description, creator, collection, songId, version }) {
  return { id: createdId, name: levelName, description, creator, collection, songId, version }
}
async function parseSource(data, name) {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data instanceof Blob ?
    new Uint8Array(await data.arrayBuffer()) : data
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > 33554432)
    throw Error('Expected level text, bytes or a file up to 32 MiB.')
  return read(bytes, name)
}
export const levelsAPI = Object.freeze({
  list: () => levels().map(summary),
  async get(id) {
    const level = lookup(id)
    const data = await unpackProject(level)
    return { ...summary(level), raw: raw(data), items: data.embedded, meta: data.meta }
  },
  async validate(data) {
    const result = await parseSource(data)
    return { objects: result.sorted.length, format: result.format, unknown: result.unknown, meta: result.meta }
  },
  async create({ data, name, description, collection = '' }) {
    const scene = window._gameScene
    if (!scene?._getNextLocalId) throw Error('Wait for the main menu.')
    const level = await parseSource(data, data?.name || 'Untitled')
    if (name != null) {
      level.meta.k2 = String(name).trim().slice(0, 100)
      if (!level.meta.k2) throw Error('Missing level name')
    }
    if (description != null) level.meta.k3 = String(description).slice(0, 1000)
    const saved = await persist(scene, level, data.name || 'custom.txt', String(collection).slice(0, 100))
    return summary(saved)
  },
  update(id, changes) {
    const original = lookup(id)
    const updated = { ...original }
    for (const [key, field] of [['name','levelName'],['description','description'],['collection','collection']])
      if (typeof changes[key] === 'string') updated[field] = changes[key].trim().slice(0, key === 'description' ? 1000 : 100)
    if (!updated.levelName) throw Error('Missing level name')
    storeLocal('created_levels', levels().map((l) => l.createdId === original.createdId ? updated : l))
    return summary(updated)
  },
  async export(id, kind = 'wd') {
    if (!['wd','gmd','gdlvl','raw'].includes(kind)) throw Error('Unsupported export format')
    const data = await unpackProject(lookup(id))
    if (kind === 'raw') return raw(data)
    return write(data, kind, [...installed(), ...data.embedded])
  },
})
