// One private save per Puter account and web origin. Publish the manifest last,
// so a failed upload can't turn a partial set of pieces into a visible save.
const key = 'geometry-web.save.v1'
const chunkBytes = 240 * 1024
const maxJSON = 24 * 1024 * 1024
const maxGzip = maxJSON + 65536
const encoder = new TextEncoder()
const partKey = (save, i) => key + '.' + save.rev + '.' + i
const privateEntry = { disableSharing: true }
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

async function digest(bytes) {
  const buffer = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, '0')).join('')
}

export async function identity(puter) {
  if (!puter.auth.isSignedIn()) throw Error('Sign in to Puter to continue.')
  const user = await puter.auth.getUser()
  if (user?.is_temp || typeof user?.uuid !== 'string' || !user.uuid || !user.username)
    throw Error('Use a permanent Puter account to keep a cloud save.')
  return { id: await digest(encoder.encode(user.uuid)), name: user.username }
}

function check(save, owner) {
  if (!validHash(owner) || save?.owner !== owner || save.v !== 1 ||
      !Number.isSafeInteger(save.time) || save.time <= 0 ||
      typeof save.rev !== 'string' || !/^[0-9a-f-]{36}$/.test(save.rev) ||
      !validHash(save.hash) || !Number.isSafeInteger(save.bytes) ||
      save.bytes < 1 || save.bytes > maxGzip || save.count !== Math.ceil(save.bytes / chunkBytes))
    throw Error('The cloud save is invalid or belongs to another player.')
  return save
}

export async function cloudHead(kv, owner) {
  const save = await kv.get(key)
  return save === null ? null : check(save, owner)
}

function encode(bytes) {
  if (bytes.toBase64) return bytes.toBase64()
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

async function removeChunks(kv, save, count) {
  for (let i = 0; i < count; ++i) {
    try { await kv.del(partKey(save, i)) }
    catch { break } // Cleanup is best-effort. The committed save is independent.
  }
}

async function unchanged(kv, owner, expected) {
  const current = await cloudHead(kv, owner)
  if (current?.rev !== expected?.rev)
    throw Error('The cloud save changed on another device. Refresh before continuing.')
}

export async function upload(kv, owner, data, previous, progress = () => {}) {
  if (previous) check(previous, owner)
  if (!validHash(owner) || data?.version !== 1) throw Error('Invalid player or save version.')
  const raw = new Blob([JSON.stringify(data)])
  if (raw.size > maxJSON) throw Error('Cloud saves are limited to 24 MiB before compression.')
  await unchanged(kv, owner, previous)
  const zipped = raw.stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(zipped).arrayBuffer())
  const save = check({
    v: 1, owner, rev: crypto.randomUUID(), time: Date.now(), hash: await digest(bytes),
    bytes: bytes.length, count: Math.ceil(bytes.length / chunkBytes),
  }, owner)
  let written = 0
  try {
    for (; written < save.count; written++) {
      progress(written + 1, save.count)
      const start = written * chunkBytes
      if (!await kv.set(partKey(save, written), encode(bytes.subarray(start, start + chunkBytes)), privateEntry))
        throw Error('Puter did not accept a save chunk.')
    }
    await unchanged(kv, owner, previous)
  } catch (error) {
    await removeChunks(kv, save, written)
    throw error
  }
  // If the reply is lost during this request, keep both generations intact.
  if (!await kv.set(key, save, privateEntry)) throw Error('Puter did not confirm the save.')
  await unchanged(kv, owner, save)
  if (previous) await removeChunks(kv, previous, previous.count)
  return save
}

export async function downloadSave(kv, owner, save, progress = () => {}) {
  check(save, owner)
  await unchanged(kv, owner, save)
  const packed = new Uint8Array(save.bytes)
  for (let i = 0; i < save.count; i++) {
    progress(i + 1, save.count)
    const part = await kv.get(partKey(save, i))
    const start = i * chunkBytes
    const length = Math.min(chunkBytes, save.bytes - start)
    if (typeof part !== 'string' || part.length !== 4 * Math.ceil(length / 3))
      throw Error('The cloud save is incomplete.')
    const binary = atob(part)
    if (binary.length !== length) throw Error('Invalid save chunk.')
    for (let j = 0; j < length; j++) packed[start + j] = binary.charCodeAt(j)
  }
  if (await digest(packed) !== save.hash) throw Error('The cloud save failed its integrity check.')
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > maxJSON) {
      await reader.cancel()
      throw Error('Expanded save exceeds 24 MiB.')
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}
