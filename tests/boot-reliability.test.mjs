import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../tools/sw.js', import.meta.url), 'utf8')
const scope = 'https://example.org/game/'
const home = scope + 'index.html'

function worker(fetch, initial = 'saved') {
  let saved = initial, timer
  const handlers = {}
  runInNewContext(source, {
    URL, fetch,
    self: { registration: {scope}, addEventListener(type, handler) { handlers[type] = handler } },
    setTimeout(fn) { timer = fn; return 1 },
    clearTimeout() { timer = null },
    caches: { async open() { return {
      async match(url) { return url === home && saved ? new Response(saved) : undefined },
      async put(url, response) { assert.equal(url, home); saved = await response.text() },
    } } },
  })
  return {
    expire() { assert.ok(timer, 'a stalled navigation needs a deadline'); timer() },
    saved() { return saved },
    async navigate(url = home) {
      let response, pending
      handlers.fetch({
        request: {url, method:'GET', mode:'navigate', headers:new Headers()},
        respondWith(result) { response = result },
        waitUntil(task) { pending = task },
      })
      await pending
      return response
    },
  }
}

test('cached home survives transient server errors, but real 404s stay visible', async () => {
  for (const status of [408, 500, 503, 504, 404]) {
    const sw = worker(async () => new Response('server error', {status}))
    const response = await sw.navigate(scope + '?v=5')
    assert.equal(response.status, status === 404 ? 404 : 200)
    assert.equal(await response.text(), status === 404 ? 'server error' : 'saved')
    assert.equal(sw.saved(), 'saved')
  }
})

test('a stalled reload serves the working shell and a late response cannot replace it', async () => {
  const {promise, resolve} = Promise.withResolvers()
  const sw = worker(() => promise)
  const navigation = sw.navigate()
  sw.expire()
  assert.equal(await (await navigation).text(), 'saved')
  resolve(new Response('late'))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sw.saved(), 'saved')
})

test('a cache miss waits for a slow server and saves the fresh entry', async () => {
  const {promise, resolve} = Promise.withResolvers()
  const sw = worker(() => promise, null)
  const navigation = sw.navigate()
  sw.expire()
  await new Promise(resolve => setImmediate(resolve))
  resolve(new Response('fresh'))
  assert.equal(await (await navigation).text(), 'fresh')
  assert.equal(sw.saved(), 'fresh')
})

test('successful reloads renew the offline entry, without intercepting unrelated URLs', async () => {
  let online = true
  const sw = worker(async () => {
    if (!online) throw Error('offline')
    return new Response('current')
  })
  assert.equal(await (await sw.navigate()).text(), 'current')
  online = false
  assert.equal(await (await sw.navigate(scope)).text(), 'current')
  assert.equal(await sw.navigate(scope + 'another-page'), undefined)
})
