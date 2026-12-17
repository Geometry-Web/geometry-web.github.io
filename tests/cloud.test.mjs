import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { cloudHead, downloadSave, identity, upload } from '../assets/scripts/platform/cloud.mjs'

const owner = 'a'.repeat(64)
const save = { version: 1, values: { playerName: '玩家', 'wd.wraithCodes': '["well met"]' }, files: {} }

function storage() {
  const data = new Map()
  return {
    data,
    async get(k) { return structuredClone(data.get(k) ?? null) },
    async set(k, v, config) {
      assert.equal(config.disableSharing, true)
      assert.ok(Buffer.byteLength(JSON.stringify(v)) < 399000)
      data.set(k, structuredClone(v))
      return true
    },
    async del(k) { data.delete(k) },
  }
}

test('cloud profiles use stable provider identities, rejecting temporary and missing sessions', async () => {
  const user = { uuid: 'profile one', username: 'Player' }
  const auth = { isSignedIn: () => true, getUser: async () => user }
  const first = await identity({ auth })
  assert.match(first.id, /^[a-f0-9]{64}$/)
  user.username = 'Rename'
  assert.deepEqual(await identity({ auth }), { id: first.id, name: 'Rename' })
  user.uuid = 'profile two'
  assert.notEqual((await identity({ auth })).id, first.id)
  user.is_temp = true
  await assert.rejects(identity({ auth }), /permanent/)
  auth.isSignedIn = () => false
  await assert.rejects(identity({ auth }), /Sign in/)
})

test('multi-piece cloud saves round trip, clean up superseded data and isolate accounts', async () => {
  const kv = storage()
  const data = { ...save, files: { project: randomBytes(700000).toString('base64') } }
  assert.equal(await cloudHead(kv, owner), null)
  const a = await upload(kv, owner, data, null)
  assert.ok(a.count > 2)
  const fetched = await cloudHead(kv, owner)
  assert.deepEqual(await downloadSave(kv, owner, fetched), data)
  await assert.rejects(cloudHead(kv, 'b'.repeat(64)), /another player/)
  const b = await upload(kv, owner, save, fetched)
  assert.equal(kv.data.size, 2)
  assert.deepEqual(await downloadSave(kv, owner, b), save)
  await assert.rejects(upload(kv, owner, save, a), /changed/)
  await assert.rejects(downloadSave(kv, owner, a), /changed/)
})

test('interrupted write leaves the last save usable, bad or missing chunks cannot restore', async () => {
  const kv = storage()
  const a = await upload(kv, owner, save, null)
  const put = kv.set
  let writes = 0
  kv.set = async (...args) => ++writes === 2 ? false : put(...args)
  await assert.rejects(upload(kv, owner, { ...save, files: randomBytes(500000).toString('base64') }, a), /accept/)
  assert.equal(kv.data.size, 2)
  assert.deepEqual(await downloadSave(kv, owner, a), save)
  const key = [...kv.data.keys()].find(k => k.includes(a.rev))
  kv.data.set(key, kv.data.get(key).replace(/^./, 'A'))
  await assert.rejects(downloadSave(kv, owner, a), /integrity/)
  kv.data.delete(key)
  await assert.rejects(downloadSave(kv, owner, a), /incomplete/)
  await assert.rejects(downloadSave(kv, owner, { ...a, count: 1e9 }), /invalid/)
})
