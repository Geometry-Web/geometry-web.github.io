import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { clearResponses, onlineAPI, publicData } from '../assets/scripts/platform/levels.mjs'

const page = '1:123:2:First:6:7:35:42:18:4|1:987:2:Second:6:8#7:Artist:93|8:Other:12#1~|~42~|~2~|~Track~|~4~|~Composer#800:0:10'
const offline = async () => { throw Error('Unavailable') }
const entries = new Map()
const href = key => key.url || String(key)

beforeEach(() => {
  clearResponses()
  entries.clear()
  globalThis.location = { origin: 'https://test.invalid' }
  globalThis.window = { fetchGdApi: async () => new Response(page) }
  globalThis.fetch = async () => Response.json({ pages: {}, time: 1 })
  globalThis.caches = {
    open: async name => {
      if (name !== 'wd-search-v1') return { match: async () => undefined }
      return {
        put: async (key, value) => entries.set(href(key), value),
        match: async key => entries.get(href(key))?.clone(),
        keys: async () => [...entries.keys()].map(url => new Request(url)),
        delete: async key => entries.delete(href(key)),
      }
    },
  }
})

test('offline ID lookup can reopen a public page after a reload without claiming a download', async () => {
  const saved = await onlineAPI.search('', { type: 6 })
  clearResponses()
  window.fetchGdApi = offline
  const hit = await onlineAPI.get(123)
  assert.equal(hit.source, 'cache')
  assert.equal(hit.saved, true)
  assert.equal(hit.time, saved.time)
  assert.equal(hit.total, 1)
  assert.deepEqual(hit.level, saved.levels[0])
  assert.equal(hit.level.creator, 'Artist')
  assert.equal(hit.level.songAuthor, 'Composer')
  assert.equal((await onlineAPI.search('123', { star:1 })).levels.length, 1)
  await assert.rejects(onlineAPI.search('123', { noStar:1 }), /Unavailable/)
  await assert.rejects(onlineAPI.search('123', { page:1 }), /Unavailable/)
  await assert.rejects(onlineAPI.download(123), /Unavailable/)
  assert.equal(entries.size, 1)
})

test('a pre-index page survives newer malformed, unrelated, or account-specific entries', async () => {
  await onlineAPI.search('', { type: 6 })
  const [url] = entries.keys()
  assert.equal(entries.get(url).headers.get('X-WD-Level-IDs'), '123,987')
  entries.set(url, Response.json({time:10, data:page}))
  entries.set(url + '&page=2', new Response('{'))
  entries.set(url + '&accountID=1', Response.json({time:12, data:page.replace('First', 'Private')}))
  entries.set(url + '&page=3', Response.json({time:13, data:page.replace('First', 'Payload:4:secret')}))
  let reads = 0
  entries.set(url + '&page=4', {
    clone: () => ({headers:new Headers({'X-WD-Level-IDs':'1234,987'}), json() { reads++ }}),
  })
  clearResponses()
  window.fetchGdApi = offline
  const hit = await onlineAPI.get(123)
  assert.equal(hit.level.name, 'First')
  assert.equal(hit.time, 10)
  assert.equal(reads, 0)
})

test('a scoped search must never supply an unrelated public ID lookup', async () => {
  await publicData('/getGJLevels21.php', { type:6, accountID:'1' })
  assert.equal(entries.size, 0)
  window.fetchGdApi = offline
  await assert.rejects(onlineAPI.get(123), /Unavailable/)
  clearResponses()
  await assert.rejects(onlineAPI.get(123), /Unavailable/)
})
