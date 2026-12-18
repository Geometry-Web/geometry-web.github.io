// Run manually to refresh the public metadata shipped with GitHub Pages.
// No accounts, song files, downloadable level contents or timed rewards.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, renameSync, existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const directory = new URL('../assets/data/', import.meta.url)
const file = new URL('gd-pages.json', directory)
const part = new URL('gd-pages.partial.json', directory)
const {time, pages} = process.argv.includes('--resume') && existsSync(part)
  ? JSON.parse(readFileSync(part,'utf8')) : {time: Date.now(), pages: {}}
mkdirSync(directory, {recursive: true})
const ids = new Set()
async function get(name, params = {}, suffix = '') {
  const route = name + '.php'
  const form = new URLSearchParams({gameVersion: '22', binaryVersion: '51', secret: 'Wmfd2893gb7', ...params})
  const key = name + ':' + suffix + (params.page || 0) + (params.str ? ':' + params.str.toLowerCase() : '')
  if (pages[key]) return pages[key].split('#')[0].split('|').filter(Boolean)
  await wait(900)
  const text = execFileSync('curl', ['--fail', '--silent', '--show-error', '--max-time', '20',
    '-H', 'User-Agent:', '--data', form.toString(), 'https://www.boomlings.com/database/' + route],
    {encoding: 'utf8', windowsHide: true}).trim()
  if (text === '-1' && params.type === 10) return []
  if (!/^1:\d+:/.test(text) || !text.includes('#')) throw Error('Invalid server response for ' + key)
  pages[key] = text
  writeFileSync(part, JSON.stringify({time, pages}, null, 2) + '\n')
  console.log(key, text.length)
  return text.split('#')[0].split('|').filter(Boolean)
}

function collect(entries, key) {
  for (const entry of entries) {
    const parts = entry.split(':')
    for (let j = 0; j < parts.length; j += 2) {
      if (parts[j] !== key) continue
      for (const id of parts[j + 1].split(',')) if (/^[1-9]\d*$/.test(id)) ids.add(id)
    }
  }
}
const lists = await get('getGJLevelLists', {type: 6, str: '', page: 0})
collect(lists.slice(0, 10), '51')
const packs = await get('getGJMapPacks21', {page: 0})
collect(packs, '3')
const total = Number(pages['getGJMapPacks21:0'].split('#')[1].split(':')[0])
for (let page = 1; page < Math.min(10, Math.ceil(total / 10)); page++)
  collect(await get('getGJMapPacks21', {page}), '3')
collect((await get('getGJGauntlets21')).slice(0,10), '3')
for (let page = 1; page < 3; page++) await get('getGJLevelLists', {type: 6, page, str: ''})
for (const type of [6, 1, 2]) await get('getGJLevels21', {type, page: 0}, type + ':')
await get('getGJLevels21', { type:10, page:0, str:'5703070,137409445,137677336,116489424,4284013,56199846,10565740,13519' }, '10:')
for (const str of ['Retray', 'Speed Racer']) await get('getGJLevels21', {type: 0, page: 0, str}, '0:')
for (const [key, text] of Object.entries(pages)) {
  if (!key.startsWith('getGJLevels21:')) continue
  for (const row of text.split('#')[0].split('|')) ids.delete(row.split(':')[1])
}
const batch = [...ids].slice(0, 1500)
let misses = 0
while (batch.length) {
  const str = batch.splice(0, 10).join(',')
  const rows = await get('getGJLevels21', {type: 10, page: 0, str}, '10:')
  misses = rows.length ? 0 : misses + 1
  if (misses >= 3) throw Error('No results in three successive batches. Stopping refresh.')
}

// Publish only a complete refresh. Leave the previous snapshot intact on failure.
renameSync(part, file)
