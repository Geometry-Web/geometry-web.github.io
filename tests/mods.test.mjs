import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { File } from 'node:buffer'
import { inspectDLL, groupFiles, sources, snapshot, readMod, modDirectory, folderPackages } from '../assets/scripts/platform/local-mods.mjs'

test('Folder scans only read .geode packages in geode/mods', async () => {
  const pkg={name:'sample.mod.geode',kind:'file'}
  const mods={name:'mods', async *values(){
    yield pkg
    yield {name:'ignore.dll',kind:'file'}
    yield {name:'disabled.geode.disabled',kind:'file'}
    yield {name:'archive.geode',kind:'directory'}
  }}
  const geode={name:'geode',getDirectoryHandle(name){assert.equal(name,'mods');return mods}}
  const game={name:'Geometry Dash',getDirectoryHandle(name){assert.equal(name,'geode');return geode}}
  for (const dir of [mods,geode,game]) assert.deepEqual(await modDirectory(dir),[pkg])
  const paths=['mods/a.geode','geode/mods/b.GEODE','Geometry Dash/geode/mods/c.geode',
    'mods/nested/d.geode','geode/logs/e.geode','mods/z.dll','mods/mod.json','config/user.json']
  const files=paths.map(webkitRelativePath=>({webkitRelativePath}))
  assert.deepEqual(folderPackages(files),files.slice(0,3))
})

test('Custom load pairs metadata with the matching DLL, independent of file order', async () => {
  const files=['one.mod.webdashers.json','two.mod.dll','one.mod.dll','two.mod.mod.json'].map(name=>new File(['{}'],name))
  const [group]=groupFiles(files)
  const inputs=sources(group)
  assert.equal(inputs.length,2)
  const paired=await snapshot(inputs.find(x=>x.name==='one.mod.dll'))
  assert.equal(paired.files.get('one.mod.webdashers.json'),files[0])
  assert.equal(paired.files.size,2)
  assert.throws(()=>groupFiles([...files,files[0]]),/pair matching files/)
})

test('Empty and malformed DLLs are rejected before adapter lookup', async () => {
  await assert.rejects(readMod(new File([], 'empty.dll')), /Empty mod/)
  await assert.rejects(inspectDLL(new File([new Uint8Array(1024)], 'wrong.dll')), /valid header/)
})

if (process.env.GD_HOME) test('A selected Geode DLL accepts only one matching web definition', async () => {
  const id='geode.node-ids', name=id+'.dll'
  const file=new File([await readFile(join(process.env.GD_HOME,'geode','unzipped',id,name))],name)
  const json=data=>new File([JSON.stringify(data)],'webdashers.json')
  const pack={id:'example.test',geode:{id,note:'Test'}}
  const peers=new Map([['webdashers.json',json(pack)]])
  const input=await readMod(file,peers)
  assert.equal(input.manifest.dll.arch,'x64')
  assert.deepEqual(input.pack,pack)
  peers.set('webdashers.json',json({id:'example.other'}))
  await assert.rejects(readMod(file,peers),/must reference/)
  peers.set('mod.json',json({id,name,version:'1.0.0',webdashers:pack}))
  await assert.rejects(readMod(file,peers),/only one web definition/)
})
