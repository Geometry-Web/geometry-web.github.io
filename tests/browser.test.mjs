import { test, before, after } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import serve from 'serve-handler'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
let browser, page
const server = createServer((req, res) => serve(req, res, { cleanUrls: false }))
before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' },
  )
  page = await browser.newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto('http://127.0.0.1:' + server.address().port + '/assets/style.css')
})
after(async () => {
  await browser?.close()
  server.close()
})
for (const path of [
  ...readdirSync('assets/levels')
    .filter((x) => x.endsWith('.txt'))
    .map((x) => x.slice(0, -4)),
  ...(process.env.GMD_SAMPLE?.split(';') || []),
]) {
  test('round trip ' + path, async () => {
    const result = await page.evaluate(
      async ({ path, file }) => {
        const { raw, read, write } = await import('/assets/studio/format.mjs')
        const level = await read(
          file
            ? Uint8Array.from(atob(file), (c) => c.charCodeAt(0))
            : new Uint8Array(await (await fetch('/assets/levels/' + path + '.txt')).arrayBuffer()),
        )

        const original = raw(level)
        for (const kind of ['gmd', 'gdlvl']) {
          const reopened = await read(new TextEncoder().encode(await write(level, kind)))
          if (raw(reopened) !== original) return false
        }
        return level.rows.length
      },
      { path, file: path.includes('.') ? readFileSync(path).toString('base64') : null },
    )
    assert.ok(result)
  })
}
test('Studio navigation, save, placement, undo, Create and service status', async () => {
  page.setDefaultTimeout(12000)
  await page.goto(new URL('/index.html', page.url()).href, { waitUntil: 'domcontentloaded' })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  if (!(await page.locator('#wd').isVisible())) await page.locator('#wd-open').click()
  await click('+ New level')
  await page.getByLabel('Title').fill('Workshop test')
  await page.evaluate(() =>
    WebDashers.registerItem({ id: 'sample:test', name: 'Demo', properties: { solid: true } }),
  )
  await click('Home')
  await click('Editor')
  await page.locator('summary').filter({ hasText: 'Browse' }).click()
  await click('sample:test · Demo')
  await page.getByText('Record 1', { exact: false }).first().waitFor()
  await click('↓ .gmd')
  await page.locator('#wd footer').filter({ hasText: 'Custom objects require' }).waitFor()
  await click('Undo')
  await click('Redo')
  await click('Save to library')
  await page.locator('#wd footer').filter({ hasText: 'Saved locally' }).waitFor()
  await click('Collections')
  await click('Open')
  await page.locator('#wd canvas').waitFor()
  await page.locator('#wd canvas').click()
  await page.getByLabel('Property number').fill('1')
  await page.getByLabel('Apply to selection').fill('1')
  await click('Apply')
  await page.locator('#wd h3').filter({ hasText: '#1 · Record' }).waitFor()
  if (process.env.WD_PREVIEW) await page.screenshot({ path: process.env.WD_PREVIEW })
  await click('Copy to Create')
  await page.waitForFunction(() => localStorage.getItem('created_levels')?.includes('Workshop test'))
  for (const name of [
    'Geode Mods',
    'Account',
    'Leaderboards',
    'API Explorer',
    'Custom Items',
    'Settings',
    'Integration status',
    'Levels',
  ])
    await page.locator('#wd nav').getByRole('button', { name, exact: true }).click()
  if (process.env.LIVE_GD) {
    await page.getByLabel('Level name or ID').fill('Retray')
    await click('Search')
    await page.waitForFunction(
      () => !document.querySelector('#wd footer').textContent.includes('Requesting'),
      null,
      { timeout: 25000 },
    )
    console.log(
      await page.locator('#wd footer').textContent(),
      (await page.locator('#wd main').innerText()).slice(-260),
    )
  }
  await click('Back to game ×')
  assert.equal(await page.locator('#wd').isVisible(), false)
})

test('Unknown XML and object fields survive edits, malformed files rejected', async () => {
  const result = await page.evaluate(async () => {
    const { read, write, raw } = await import('/assets/studio/format.mjs')
    const bytes = (s) => new TextEncoder().encode(s)
    const xml =
      '<d><k>k4</k><s>kA1,1;1,1913,2,0,3,1,9999,abc,9999,def,kA2,2;</s><k>future</k><d><k>flag</k><t/></d></d>'
    const l = await read(bytes(xml))
    l.meta.k2 = 'A & B'
    l.meta.k3 = '測試'
    l.edited = true
    l.rows[0] = l.rows[0].replace('2,0,', '2,10,')
    const reopened = await read(bytes(await write(l, 'gdlvl')))
    for (const bad of [
      'abc',
      '<d/>',
      '<d><k>k4</k><s>a</s><k>k4</k><s>b</s></d>',
      ';1,5,2,bad',
      ';1,3,2',
      'PKstuff',
    ]) {
      try {
        await read(bytes(bad))
        return false
      } catch {}
    }
    return (
      reopened.xml.includes('future') &&
      reopened.meta.k3 === '測試' &&
      reopened.meta.k2 === 'A & B' &&
      raw(l) === raw(reopened) &&
      reopened.unknown.includes('9999')
    )
  })
  assert.ok(result)
})
test('Geode archive only extracts manifest', async () => {
  const { zipSync, strToU8 } = await import('fflate')
  const manifest = process.env.MOD_SAMPLE
    ? JSON.parse(readFileSync(process.env.MOD_SAMPLE, 'utf8'))
    : { name: 'Sample', version: 'v1.0.0', id: 'sample.test', gd: { win: '2.209' } }
  const bytes = zipSync({ 'mod.json': strToU8(JSON.stringify(manifest)), 'ignore.bin': strToU8('ignored') })
  const actual = await page.evaluate(async (data) => {
    const { codec } = await import('/assets/studio/format.mjs')
    return (await codec('geode', new Uint8Array(data))).manifest
  }, Array.from(bytes))
  assert.deepEqual(actual, manifest)
})

test('Portable item references and data remain project-local', async () => {
  const ok = await page.evaluate(async () => {
    const { read, write } = await import('/assets/studio/format.mjs')
    const bytes = (s) => new TextEncoder().encode(s)
    const l = await read(bytes(';1,portable:tile,2,10,3,0;'))
    const file = await write(l, 'wd', [
      { id: 'portable:tile', name: 'Portable tile', properties: { solid: true } },
    ])
    const reopened = await read(bytes(file))
    return (
      reopened.embedded[0].properties.solid && !localStorage.getItem('wd.items').includes('portable:tile')
    )
  })
  assert.ok(ok)
})
test('Small screen navigation and Phaser level decoding', async () => {
  await page.setViewportSize({ width: 390, height: 820 })
  if (!(await page.locator('#wd').isVisible())) await page.locator('#wd-open').click()
  await page.locator('#wd nav').getByText('Home', { exact: true }).click()
  assert.ok(
    await page.evaluate(
      () =>
        document.querySelector('#wd main').scrollWidth <= document.querySelector('#wd main').clientWidth + 1,
    ),
  )
  assert.ok(
    await page.evaluate(
      async () => parseLevel(await (await fetch('/assets/levels/22.txt')).text()).objects.length > 100,
    ),
  )
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 720 })
})
if (process.env.STRESS)
  test('Repeat loading a large level', async () => {
    const samples = await page.evaluate(async () => {
      const { read } = await import('/assets/studio/format.mjs')
      const bytes = new Uint8Array(await (await fetch('/assets/levels/56199846.txt')).arrayBuffer())
      let beats = 0
      const timer = setInterval(() => beats++, 16)
      const memory = []
      for (let i = 0; i < 30; i++) {
        await read(bytes)
        if (i % 5 === 4) memory.push(performance.memory?.usedJSHeapSize)
      }
      clearInterval(timer)
      return { beats, memory }
    })
    console.log(samples)
    assert.ok(samples.beats > 30)
  })

