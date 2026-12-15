import { test } from 'node:test'
import assert from 'node:assert/strict'
import { item, plugin, checks } from '../assets/scripts/platform/extensions.mjs'
import { request, results } from '../assets/scripts/platform/levels.mjs'
test('Compatibility targets, optional dependencies and version checks', () => {
  const m = {
    gd: { win: '2.209', mac: '2.208' },
    dependencies: { lib: '>=v1.1.0', optional: { importance: 'suggested' } },
  }
  assert.deepEqual(checks(m, []), ['Missing lib'])
  assert.deepEqual(checks(m, [{ id: 'lib', version: 'v1.10.0' }]), [])
  assert.equal(checks(m, [{ id: 'lib', version: 'v1.0.0' }], 'mac').length, 2)
})
test('Declarative extensions enforce permissions and item IDs', () => {
  const p = {
    id: 'demo',
    version: '1',
    apiVersion: 1,
    description: 'Demo',
    name: 'Test',
    author: 'Test',
    dependencies: [],
    permissions: [],
    items: [{ id: 'demo:tile', name: 'Tile' }],
  }
  assert.throws(() => plugin(p))
  assert.equal(plugin({ ...p, permissions: ['items'] }).items[0].category, 'Custom')
  assert.throws(() => plugin({ ...p, permissions: ['network'] }))
  assert.throws(() => item({ name: 'x', id: 'a:b', texture: 'https://example.org/x.png' }))
  assert.throws(() => item({ name: 'x', id: '123' }))
})
test('GD transport deduplicates requests and rejects malformed responses', async () => {
  const fixture = '1:123:2:Example:6:22:10:54#22:ExampleCreator:1##1:0:10'
  let count = 0
  globalThis.window = {
    fetchGdApi: async () => {
      count++
      return new Response(fixture)
    },
  }
  const [data] = await Promise.all([request(false, { page: 0 }), request(false, { page: 0 })])
  assert.equal(count, 1)
  assert.equal(data.levels[0].creator, 'ExampleCreator')
  assert.throws(() => results('<html>'))
  await assert.rejects(request(true, { levelID: 123 }))
})

test('Companion only shares the manifest route with permitted browser origins', async () => {
  const { companion } = await import('../companion/server.mjs')
  const { once } = await import('node:events')
  const origin = 'http://127.0.0.1:3000'
  const server = companion('tests', [origin]).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const headers = { Origin: origin, 'X-Web-Dashers': '1' }
  try {
    assert.equal((await fetch(url + '/v1/mods', { headers: { Origin: origin } })).status, 403)
    assert.equal(
      (await fetch(url + '/v1/mods', { headers: { ...headers, Origin: 'https://invalid.example' } })).status,
      403,
    )
    assert.equal((await fetch(url + '/v1/gd/invalid.php', { headers })).status, 404)
    assert.equal((await fetch(url + '/v1/mods', { method: 'POST', headers })).status, 403)
    const data = await (await fetch(url + '/v1/mods', { headers })).json()
    assert.deepEqual(data, { protocol: 1, mods: [], warnings: [] })
  } finally {
    server.close()
  }
})
test('Profile identity must match the requested GD account ID', async () => {
  const { profile } = await import('../assets/scripts/platform/levels.mjs')
  const sample = '1:Test:2:42:3:50:4:6:8:8:16:7'
  assert.throws(() => profile(sample, 8))
  assert.equal(profile(sample, 7).creator, '8')
})
