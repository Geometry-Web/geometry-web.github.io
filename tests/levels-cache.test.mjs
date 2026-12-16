import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { onlineAPI, publicData, levelFetch, clearResponses, results, status } from '../assets/scripts/platform/levels.mjs'

const search = '/getGJLevels21.php', download = '/downloadGJLevel22.php'
const lists = '/getGJLevelLists.php', packs = '/getGJMapPacks21.php'
const offline = async () => { throw Error('Unavailable') }
const saved = JSON.parse(await readFile(new URL('../assets/data/gd-pages.json', import.meta.url)))
const livePack = '1:2:2:Updated:3:100,101,102#1:0:10'

beforeEach(() => {
  clearResponses()
  globalThis.window = { fetchGdApi: offline }
  globalThis.location = { origin: 'https://test.invalid' }
  globalThis.fetch = async (url) => {
    assert.ok(url.pathname.endsWith('/assets/data/gd-pages.json'))
    return Response.json(saved)
  }
  const stores = new Map()
  globalThis.caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map())
      const entries = stores.get(name)
      return {
        match: async (key) => entries.get(String(key))?.clone(),
        put: async (key, value) => entries.set(String(key), value),
        keys: async () => [...entries.keys()],
        delete: async (key) => entries.delete(String(key)),
      }
    },
  }
})

test('live responses win, deduplicated callers get their own source metadata, and exact pages persist', async () => {
  const requests = [[packs, { page: 0 }, livePack], [lists, { type: 6, page: 0 }, '1:33:2:New:51:1,2#1:0:10'],
    [search, { type: 0, str: 'abc' }, '1:100:2:ABC:6:9#9:Author:17##1:0:10']]
  for (const [path, query, text] of requests) {
    let calls = 0
    window.fetchGdApi = async () => { calls++; return new Response(text) }
    const first = {}, second = {}
    const replies = await Promise.all([first, second].map((meta) => publicData(path, query, false, meta)))
    assert.deepEqual(replies, [text, text])
    assert.equal(calls, 1)
    assert.equal(first.source, 'live')
    assert.deepEqual(first, second)
    window.fetchGdApi = offline
    assert.equal(await publicData(path, query, false, second), text)
    assert.equal(second.source, 'memory')
    clearResponses()
    assert.equal(await publicData(path, query, true, second), text)
    assert.equal(second.source, 'cache')
    assert.equal(second.saved, true)
    assert.match(second.message, /Saved results/)
    assert.equal(status.message, second.message)
    window.fetchGdApi = async () => new Response(text + '#updated')
    assert.equal(await publicData(path, query), text + '#updated')
  }
  assert.equal(status.active, 0)
})

test('the shipped server snapshot covers the collection pages and search by name, ID and ordered batches', async () => {
  const meta = {}
  for (const [path, params, key] of [
    [lists, { type: 6, page: 0, str: '' }, 'getGJLevelLists:0'],
    [packs, { page: 1 }, 'getGJMapPacks21:1'],
    ['/getGJGauntlets21.php', {}, 'getGJGauntlets21:0'],
    [search, { type: 6 }, 'getGJLevels21:6:0'],
  ]) {
    assert.equal(await publicData(path, params, false, meta), saved.pages[key])
    assert.equal(meta.source, 'snapshot')
    assert.equal(meta.time, saved.time)
  }
  const [a, b] = results(saved.pages['getGJLevels21:1:0']).levels
  const byId = results(await publicData(search, { type: 0, str: a[1] }))
  assert.equal(byId.levels[0].creator, a.creator)
  assert.equal(byId.levels.length, 1)
  const byName = results(await publicData(search, { type: 0, str: a[2].toUpperCase() }))
  assert.ok(byName.levels.some((x) => x[1] === a[1]))
  const ordered = results(await publicData(search, { type: 10, str: [b[1], a[1], b[1]].join(',') }))
  assert.deepEqual(ordered.levels.map((x) => x[1]), [b[1], a[1]])
  assert.equal(ordered.paging, '2:0:10')
  const id = saved.pages['getGJLevelLists:0'].split(':')[1]
  assert.ok((await publicData(lists, { type: 0, str: id })).startsWith('1:' + id + ':'))
})

test('search filters narrow saved data and unsupported requests never get unfiltered records', async () => {
  const data = results(await publicData(search, { type: 0, diff: '-2', demonFilter: 5 }))
  assert.ok(data.levels.length)
  assert.ok(data.levels.every((x) => x[17] === '1' && x[43] === '6'))
  await assert.rejects(publicData(search, { type: 6, unknownFilter: '1' }), /Unavailable/)
  await assert.rejects(publicData(search, { type: 10, str: '99999999999' }), /Unavailable/)
  await assert.rejects(publicData(search, { type: 0, str: 'no-matching-level-12345678' }), /Unavailable/)
})

test('only a previously fetched matching positive-ID level can be downloaded offline', async () => {
  const record = '1:123:2:Example:4:payload:6:99#author'
  window.fetchGdApi = async () => new Response(record)
  const meta = {}
  assert.equal(await publicData(download, { levelID: 123 }, false, meta), record)
  assert.equal(meta.saved, false)
  await assert.rejects(publicData(download, { levelID: 456 }), /mismatched/)
  clearResponses()
  window.fetchGdApi = offline
  const response = await levelFetch(download, { body: 'levelID=123' })
  assert.equal(response.headers.get('X-WD-Source'), 'cache')
  assert.equal(await response.text(), record)
  await assert.rejects(publicData(download, { levelID: 456 }), /Unavailable/)
})

test('timed results, negative-ID downloads and daily timers are never reused', async () => {
  for (const type of [21, 22, 23]) {
    for (const [route, params, text] of [
      [search, { type }, '1:123:2:Example:6:9#9:Creator:17##1:0:10'],
      [download, { levelID: 20 - type }, '1:123:2:Example:4:levelData'],
      ['/getGJDailyLevel.php', { type: type - 21 }, '100|3600'],
    ]) {
      window.fetchGdApi = async () => new Response(text)
      assert.equal(await publicData(route, params), text)
      window.fetchGdApi = offline
      await assert.rejects(publicData(route, params), /Unavailable/)
    }
  }
})

test('slow first-page collection requests use saved data only when a fallback exists', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  window.fetchGdApi = (path, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
    setTimeout(() => resolve(new Response(livePack)), 3000)
  })
  const quick = publicData(packs, { page: 0 })
  const missing = publicData(packs, { page: 987 })
  t.mock.timers.tick(2000)
  assert.equal(await quick, saved.pages['getGJMapPacks21:0'])
  t.mock.timers.tick(1000)
  assert.equal(await missing, livePack)
})

test('public API finds actual saved metadata by ID and name, without inventing files', async () => {
  const page = await onlineAPI.search('Speed Racer')
  assert.equal(page.source,'snapshot')
  const {level,saved: local} = await onlineAPI.get(page.levels[0].id)
  assert.equal(level.name,'Speed Racer')
  assert.equal(local,true)
  assert.ok(level.creator)
  await assert.rejects(onlineAPI.download(level.id),/Unavailable/)
  await assert.rejects(onlineAPI.get(-1),/positive/)
  await assert.rejects(onlineAPI.search('',{page:-1}),/Invalid/)
})
