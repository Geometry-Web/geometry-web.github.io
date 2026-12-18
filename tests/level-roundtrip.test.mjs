import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { deflateSync, gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import serve from 'serve-handler'

test('2.209 trigger properties survive GMD container changes and metadata edits', async t => {
  const server = createServer((req,res) => serve(req,res,{ cleanUrls:false })).listen(0,'127.0.0.1')
  t.after(() => server.close())
  await once(server,'listening')
  const browser = await chromium.launch(process.env.CHROME_PATH ?
    { executablePath:process.env.CHROME_PATH } : { channel:'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port + '/assets/style.css')
  const raw = 'kA2,0;1,2900,2,15,3,6,166,4,167,2,169,1,170,2,171,1,172,0,173,4,368,1,582,1,583,-1.21,584,0,585,1,9999,x,9999,y;' +
    '1,2901,2,30,3,8,170,4,290,0,291,3;1,35,2,30,3,4,121,1;'
  const xml = ' \n<d><k>k4</k><s>' + deflateSync(raw).toString('base64url') +
    '</s><k>k50</k><i>51</i><k>other</k><d><k>future</k><t/></d></d>\n\0'
  for (const bytes of [deflateSync(xml), gzipSync(xml), Buffer.from(gzipSync(xml).toString('base64url'))]) {
    const result = await page.evaluate(async source => {
      const {read, write, raw} = await import('/assets/scripts/platform/format.mjs')
      const level = await read(Uint8Array.from(source))
      const original = await write(level,'original')
      level.meta.k2 = 'New & edited'
      level.edited = true
      level.rows[0] = level.rows[0].replace('173,4','173,7')
      const variants = []
      for (const kind of ['gmd','gdlvl','wd']) {
        const encoded = await write(level,kind)
        const parsed = await read(new TextEncoder().encode(encoded))
        variants.push([raw(parsed),parsed.meta.k2,parsed.meta.k50,parsed.xml.includes('<k>future</k>'),parsed.unknown])
      }
      return {original:Array.from(original),variants}
    }, Array.from(bytes))
    assert.deepEqual(result.original,Array.from(bytes))
    for (const fields of result.variants)
      assert.deepEqual(fields,[raw.replace('173,4','173,7'),'New & edited','51',true,['9999']])
  }
  const limits = await page.evaluate(async () => {
    const {codec} = await import('/assets/scripts/platform/format.mjs')
    const over = ';' + '1,8;'.repeat(300000) + '1,8'
    const out = []
    for (const op of ['play','unpack']) {
      try { await codec(op,over) } catch (e) { out.push(e.message) }
    }
    out.push((await codec('unpack',';1,8,9999,value  ')).rows[0])
    return out
  })
  assert.deepEqual(limits,['Maximum 300,000 objects','Maximum 300,000 objects','1,8,9999,value  '])
})
