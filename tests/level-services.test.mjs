import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { clearResponses, onlineAPI } from '../assets/scripts/platform/levels.mjs'

const reply = '1:123:2:First:6:7:35:42:18:4|1:987:2:Second:6:8#7:Artist:93|8:Other:12#1~|~42~|~2~|~Track~|~4~|~Composer#2:0:10'

beforeEach(() => {
  clearResponses()
  globalThis.window = { fetchGdApi: async () => new Response(reply) }
  globalThis.fetch = async () => Response.json({ pages: {}, time: 1 })
})

test('a mismatched relay response cannot replace the last correct ID result', async () => {
  window.fetchGdApi = async () => new Response('1:123:2:First:6:7#7:Artist:93##1:0:10')
  await onlineAPI.get(123)
  window.fetchGdApi = async () => new Response('1:987:2:Second:6:8#8:Other:12##1:0:10')
  const hit = await onlineAPI.get(123, { refresh: true })
  assert.equal(hit.source, 'memory')
  assert.equal(hit.level.name, 'First')
})

test('offline ID lookup can reuse public results while respecting filters and page', async () => {
  const page = await onlineAPI.search('', { type: 6 })
  window.fetchGdApi = async () => { throw new TypeError('offline') }
  const hit = await onlineAPI.get(123)
  assert.equal(hit.source, 'memory')
  assert.equal(hit.time, page.time)
  assert.equal(hit.total, 1)
  assert.equal(hit.level.creator, 'Artist')
  assert.equal(hit.level.songName, 'Track')
  await assert.rejects(onlineAPI.search('123', { noStar: 1 }))
  await assert.rejects(onlineAPI.search('123', { page: 1 }))
  await assert.rejects(onlineAPI.download(123))
})
