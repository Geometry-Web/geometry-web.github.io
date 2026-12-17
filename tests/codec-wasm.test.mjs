import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createContext, runInContext } from 'node:vm'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const source = readFileSync('assets/scripts/platform/codec.js', 'utf8')
const binary = readFileSync('assets/scripts/platform/level-scan.wasm')
const module = new WebAssembly.Module(binary)
const bytes = text => new TextEncoder().encode(text)

// Run the actual classic worker with and without its optional dependencies.
// An instrumented entry point proves the test exercised compiled code.
function createWorker(fast) {
  let result, scans = 0
  const context = createContext({
    Uint8Array, TextEncoder, TextDecoder, setTimeout, clearTimeout, Blob, atob, btoa,
    DecompressionStream: fast ? DecompressionStream : undefined,
    WebAssembly: fast && {
      compile: async () => module,
      Instance: function (compiled, imports) {
        const wasm = new WebAssembly.Instance(compiled, imports).exports
        return { exports: { ...wasm, scan: (...args) => {
          const n = wasm.scan(...args)
          if (n >= 0) scans++
          return n
        } } }
      },
    },
    fetch: async () => ({ ok: true, arrayBuffer: () => binary }),
    importScripts: () => runInContext(readFileSync('assets/scripts/libs/pako.min.js', 'utf8'), context),
    postMessage: message => { result = structuredClone(message) },
  })
  context.self = context
  runInContext(source, context)
  return {
    get scans() { return scans },
    async run(value, op = 'unpack') {
      result = undefined
      await context.onmessage({ data: { value, op } })
      if (result.body !== undefined) {
        result.rows = result.body.split(';')
        delete result.body
      }
      return result
    },
  }
}

test('WASM decoding preserves coordinates, ties, metadata and original spelling', async () => {
  const fast = createWorker(true), fallback = createWorker(false)
  const data = 'kA1,1;' +
    '1,32,2,4.125,3,-9,1,01,65000,A,kA22,15;;1,mod:deco,2,-0,3,.5,999,V,;'.repeat(800) +
    '1,123456,2,2,3,0,01,4,001,5,2,1.5'
  const expected = await fallback.run(bytes(data))
  assert.ok(expected.sorted.length)
  assert.deepEqual(await fast.run(bytes(data)), expected)
  const game = await fast.run(data, 'play')
  assert.deepEqual(game.rows, expected.rows)
  assert.equal(game.header, expected.header)
  assert.equal(game.sorted, undefined)
  assert.equal(game.points, undefined)
  assert.equal(fast.scans, 2)
})

test('large bundled levels decode identically without WASM or native inflation', async () => {
  const fast = createWorker(true), fallback = createWorker(false)
  for (const id of [22,5002,56199846]) {
    const input = readFileSync('assets/levels/' + id + '.txt')
    const expected = await fallback.run(input)
    assert.ok(expected.sorted.length)
    assert.deepEqual(await fast.run(input), expected)
  }
  assert.equal(fast.scans, 3)
})

test('unsupported number spellings and non-ASCII values use the full parser', async () => {
  const fast = createWorker(true), fallback = createWorker(false)
  const data = ';' + '1,5,2,1,3,5;'.repeat(2000)
  for (const suffix of ['1,2,2,-1.23e-5', '1,3,31,測試', '1,3,2,+23.']) {
    const input = bytes(data + suffix)
    assert.deepEqual(await fast.run(input), await fallback.run(input))
  }
  assert.equal(fast.scans, 0)
})

test('both decoders reject invalid data and recover for the next operation', async () => {
  const fast = createWorker(true), fallback = createWorker(false)
  const data = ';' + '1,5,2,1,3,5;'.repeat(2000)
  for (const suffix of ['1,2,3', '1,', '1,bad!', '1,4,2,', '1,2,33,foo,!,5', '1,2,3,1000000000001']) {
    const input = bytes(data + suffix)
    const expected = await fallback.run(input)
    assert.ok(expected.error)
    assert.deepEqual(await fast.run(input), expected)
  }
  assert.match((await fast.run(bytes(';'.repeat(300002)))).error, /300,000/)
  const compressed = gzipSync(data)
  assert.match((await fast.run(compressed.subarray(0, -2))).error, /incomplete/)
  assert.equal((await fast.run(compressed)).sorted.length, 2000)
  const combined = Buffer.concat([compressed, gzipSync('1,8,3,7;')])
  assert.equal((await fast.run(combined)).sorted.length, 2001)
})

test('200,000 objects have a complete stable spatial index', async () => {
  const fast = createWorker(true)
  const { sorted, points } = await fast.run(bytes(';' + '1,7,2,8.25,3,9;1,8,2,-3,3,7;'.repeat(100000)))
  assert.equal(fast.scans, 1)
  assert.equal(sorted.length, 200000)
  assert.equal(points.length, 400002)
  for (let i = 0; i < 100000; i++) {
    assert.equal(sorted[i], i * 2 + 1)
    assert.equal(sorted[i + 100000], i * 2)
  }
})
