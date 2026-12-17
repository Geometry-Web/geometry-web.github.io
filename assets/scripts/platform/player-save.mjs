import { item } from './extensions.mjs?v=5'

const limit = 24 * 1024 * 1024
const databases = { projects: ['WebDashersProjects', 'files'], levels: ['GDLevelDB', 'levels'] }
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value)
const oversized = () => Error('This save exceeds 24 MiB. Export large projects before removing them.')
function check(value, field) {
  if (!value) throw Error('Invalid player save (' + field + ').')
}

function localValues(store) {
  return Object.fromEntries(store.keys().map(key => [key, store.getItem(key)]))
}

// Derive allowed IndexedDB keys from My Levels and Saved. Neither other players'
// databases nor unlisted download caches are part of a player save.
function references(values, store) {
  check(isRecord(values), 'progress')
  const projects = new Map(), levels = new Map()
  for (const [key, raw] of Object.entries(values)) {
    check(store.scope(key) && typeof raw === 'string', 'player key')
    if (key === 'customCubeIconSrc') {
      check(raw.length <= 512 * 1024 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(raw), key)
      continue
    }
    if (key === 'playerName') continue
    if (key.startsWith('icon')) {
      check(/^[a-zA-Z0-9_-]{1,64}$/.test(raw), key)
      continue
    }
    let value
    try { value = JSON.parse(raw) } catch { throw Error('Invalid progress in ' + key + '.') }
    if (key === 'created_levels') {
      check(Array.isArray(value), key)
      for (const level of value) {
        check(isRecord(level) && typeof level.levelName === 'string' &&
          (level.fileKey || typeof level.levelString === 'string'), key)
        if (level.thumbnail) check(/^data:image\/(webp|png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(level.thumbnail), key)
        for (const field of ['fileKey', 'sourceKey']) {
          const id = level[field]
          if (id == null) continue
          check(typeof id === 'string' && /^[\w-]{1,128}$/.test(id) && !(id in Object.prototype), field)
          projects.set(id, field)
        }
      }
    } else if (key === 'gd_saved_online_levels') {
      check(Array.isArray(value), key)
      for (const level of value) {
        const id = String(level?.id).replace(/^online_/, '')
        check(/^\d{1,16}$/.test(id), key)
        levels.set(id, 'online')
      }
    } else if (key === 'wd.customSaves') {
      check(Array.isArray(value) && value.every(s => typeof s?.name === 'string' &&
        Array.isArray(s.rows) && s.rows.every(row => typeof row === 'string')), key)
    } else if (key === 'wd.paths') check(isRecord(value?.earned), key)
    else if (key === 'wd.quests') check(Array.isArray(value?.base) && Array.isArray(value.claimed), key)
    else if (key === 'wd.awards') check(isRecord(value) && Object.values(value).every(isRecord), key)
    else if (key === 'wd.displayName') check(typeof value === 'string', key)
    else if (key === 'wd.publicProfile') check(value === null || /^\d{1,12}$/.test(value), key)
    else if (/^(gd_completedSet$|gd_(secret|user)Coins_|wd\.(openedChests|wraithCodes)$)/.test(key))
      check(Array.isArray(value), key)
    else check(Number.isFinite(value), key)
  }
  return { projects, levels }
}

// A transaction captures the old values of exactly the keys it is about to
// replace. A failure aborts all changes to that database.
async function records(store, kind, keys, replacement) {
  const previous = new Map()
  if (!keys.size) return previous
  const [name, table] = databases[kind]
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(store.dbName(name), 1)
    open.onupgradeneeded = () => open.result.createObjectStore(table)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => resolve(open.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(table, replacement ? 'readwrite' : 'readonly')
      const target = tx.objectStore(table)
      tx.oncomplete = () => resolve(previous)
      tx.onabort = () => reject(tx.error || Error('Could not save level files.'))
      try {
        for (const id of keys) {
          const read = target.get(id)
          read.onsuccess = () => previous.set(id, read.result)
          if (!replacement) continue
          if (replacement.get(id) === undefined) target.delete(id)
          else target.put(replacement.get(id), id)
        }
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}

function encodeBytes(bytes) {
  check(bytes instanceof Uint8Array, 'source file')
  if (bytes.byteLength > limit) throw oversized()
  if (bytes.toBase64) return bytes.toBase64()
  const parts = []
  for (let n = 0; n < bytes.length; n += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(n, n + 8192)))
  return btoa(parts.join(''))
}

function validateFiles(data, refs, decode) {
  check(isRecord(data.files), 'files')
  const result = {}
  for (const kind of Object.keys(databases)) {
    const files = data.files[kind]
    check(isRecord(files), kind)
    const entries = new Map(Object.entries(files))
    if (kind === 'projects') check(entries.size === refs.projects.size, 'missing project file')
    for (const [id, file] of entries) {
      check(isRecord(file) && refs[kind].has(id), 'unexpected file')
      const type = refs[kind].get(id)
      if (type === 'sourceKey') {
        check(typeof file.original === 'string' && typeof file.xml === 'string' && isRecord(file.initial), 'source')
        if (decode) {
          const original = Uint8Array.fromBase64 ? Uint8Array.fromBase64(file.original) :
            Uint8Array.from(atob(file.original), c => c.charCodeAt(0))
          entries.set(id, { ...file, original })
        }
      } else if (type === 'fileKey') {
        check(typeof file.packed === 'string' && file.packed && Array.isArray(file.items), 'project')
        file.items.forEach(item)
      } else check(typeof file.levelString === 'string' && file.levelString, 'online level')
    }
    result[kind] = entries
  }
  return result
}

function checkSize(data) {
  if (new Blob([JSON.stringify(data)]).size > limit) throw oversized()
}

export async function capturePlayer(store = globalThis.WDStore) {
  const values = localValues(store)
  const refs = references(values, store)
  const data = { version: 1, values, files: {} }
  for (const kind of Object.keys(databases)) {
    const entries = await records(store, kind, new Set(refs[kind].keys()))
    const files = data.files[kind] = {}
    for (const [id, record] of entries) {
      // Saved online levels may have only metadata until first play.
      if (record === undefined) continue
      if (refs[kind].get(id) === 'sourceKey') record.original = encodeBytes(record.original)
      files[id] = record
    }
  }
  validateFiles(data, refs, false)
  checkSize(data)
  check(JSON.stringify(localValues(store)) === JSON.stringify(values), 'progress changed, retry')
  return data
}

function writeValues(store, values) {
  for (const key of store.keys()) store.removeItem(key)
  for (const [key, raw] of Object.entries(values)) store.setItem(key, raw)
}

export async function restorePlayer(data, store = globalThis.WDStore) {
  check(data?.version === 1, 'unsupported version')
  checkSize(data)
  const refs = references(data.values, store)
  const files = validateFiles(data, refs, true)
  const before = localValues(store)
  const oldRefs = references(before, store)
  const undo = []
  try {
    for (const kind of Object.keys(databases)) {
      const keys = new Set([...oldRefs[kind].keys(), ...refs[kind].keys()])
      const saved = await records(store, kind, keys, files[kind])
      undo.push(() => records(store, kind, keys, saved))
    }
    check(JSON.stringify(localValues(store)) === JSON.stringify(before), 'progress changed, retry')
    undo.push(() => writeValues(store, before))
    writeValues(store, data.values)
  } catch (error) {
    const rollback = await Promise.allSettled(undo.reverse().map(async revert => revert()))
    if (rollback.some(step => step.status === 'rejected'))
      throw Error('Restore failed and the original save could not be fully recovered on this device.')
    throw error
  }
}
