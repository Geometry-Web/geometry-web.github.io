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
  assert.deepEqual(checks({ ...m, gd: { win: '2.2091' } }, []), ['Missing lib'])
  assert.deepEqual(checks({ gd: '2.2091' }, []), [])
  assert.deepEqual(checks({ gd: '*' }, []), [])
  assert.match(checks({ gd: '2.20912' }, [])[0], /Declared for GD/)
  assert.deepEqual(checks({ gd: { mac:'2.2091' } }, []), ['Platform not listed'])
  assert.deepEqual(checks(m, [{ id: 'lib', version: 'v1.10.0' }]), [])
  assert.equal(checks(m, [{ id: 'lib', version: 'v1.0.0' }], 'mac').length, 2)
})
test('Geode skips optional dependencies in map and array manifests while enforcing required ones', () => {
  const optional = { required: false, version: '>=v4.3.0' }
  const required = { required: true, version: '>=v4.3.0' }
  for (const dependencies of [
    { helper: optional, library: required },
    [{ id: 'helper', ...optional }, { id: 'library', ...required }],
  ]) {
    const manifest = { gd: { win: '2.2091' }, dependencies }
    assert.deepEqual(checks(manifest, []), ['Missing library'])
    assert.deepEqual(checks(manifest, [{ id: 'library', version: 'v4.2.0' }]), ['Version mismatch library >=v4.3.0'])
    assert.deepEqual(checks(manifest, [{ id: 'library', version: 'v4.3.1' }]), [])
  }
})
test('Geode dependency comparisons handle tags, numbers, minimum versions and major boundaries', () => {
  const issues = (version, rule) => checks({ gd: '*', dependencies: { lib: rule } }, [{ id:'lib', version }])
  for (const [version, rule] of [
    ['v4.7.0-beta.1', '>=v4.7.0-alpha.4'],
    ['4.7.0-beta.12', '>4.7.0-beta.2'],
    ['v4.7.0-pr.1', '=4.7.0-prerelease.1'],
    ['4.7.0', '>=v4.7.0-pr.7'],
    ['4.7.0-alpha', '<4.7.0-alpha.1'],
    ['4.7.1', 'v4.7.0-beta.3'],
    ['4.8.0', '4.7.0'],
    ['5.0.0', '*'],
  ]) assert.deepEqual(issues(version, rule), [], version + ' satisfies ' + rule)
  for (const [version, rule] of [
    ['4.7.0-beta.2', '>=4.7.0-beta.12'],
    ['4.7.0-beta.9', '4.7.0'],
    ['v4.7.0-pr.1', '<=4.7.0-beta.3'],
    ['4.8.0', '=4.7.0'],
    ['5.0.0', '>=4.7.0'],
    ['3.9.9', '<=4.7.0'],
  ]) assert.deepEqual(issues(version, rule), ['Version mismatch lib ' + rule], version)
  assert.deepEqual(issues('4.7.0', '^4.7.0'), ['Verify constraint lib ^4.7.0'])
  assert.deepEqual(issues('unknown', '4.7.0'), ['Verify constraint lib 4.7.0'])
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
  assert.equal(plugin({ ...p, permissions: ['items'], gd: '2.2091' }).gd, '2.2091')
  assert.throws(() => plugin({ ...p, permissions: ['items'], gd: '2.208' }), /Incompatible/)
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

test('Profile identity must match the requested GD account ID', async () => {
  const { profile } = await import('../assets/scripts/platform/levels.mjs')
  const sample = '1:Test:2:42:3:50:4:6:8:8:16:7'
  assert.throws(() => profile(sample, 8))
  assert.equal(profile(sample, 7).creator, '8')
})
