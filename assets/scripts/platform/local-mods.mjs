import { webResource } from './dll-resources.mjs'
import { mod } from './extensions.mjs?v=5'
import { codec } from './format.mjs?v=5'

// Read only the Windows file header. The native code never leaves the file.
export async function inspectDLL(file) {
  const invalid = () => { throw Error('Expected a Windows DLL with a valid header.') }
  const head = new DataView(await file.slice(0,64).arrayBuffer())
  if (head.byteLength < 64 || head.getUint16(0,true) !== 0x5a4d) invalid()
  const start = head.getUint32(60,true)
  if (start < 64 || start + 26 > file.size) invalid()
  const pe = new DataView(await file.slice(start,start+26).arrayBuffer())
  if (pe.getUint32(0,true) !== 0x4550 || !(pe.getUint16(22,true) & 0x2000)) invalid()
  const arch = { 332:'x86', 34404:'x64', 43620:'ARM64' }[pe.getUint16(4,true)]
  const sections = pe.getUint16(6,true), size = pe.getUint16(20,true)
  if (!arch || !sections || sections > 96 || size < 96 || start+24+size+sections*40 > file.size ||
      pe.getUint16(24,true) !== (arch === 'x86' ? 267 : 523)) invalid()
  return { name:file.name, arch, bytes:file.size, resource:await webResource(file,start,size,sections,arch==='x86') }
}

async function json(file) {
  if (!file?.size || file.size > 512000) throw Error('Expected a JSON manifest under 512 KB.')
  return JSON.parse(await file.text())
}
export async function readMod(file, peers = new Map()) {
  if (!file?.size) throw Error('Empty mod file.')
  if (/\.dll$/i.test(file.name)) {
    const {resource,...dll} = await inspectDLL(file)
    const stem = file.name.slice(0,-4)
    const id = stem.toLowerCase()
    if (!/^[a-z0-9_.-]+$/.test(id)) throw Error('Use the mod ID as the DLL filename.')
    const meta = peers.get(id + '.mod.json') || peers.get('mod.json')
    const entry = meta ? mod(await json(meta)) : { id, name:stem, version:'unknown' }
    if (entry.id.toLowerCase() !== id) throw Error('The DLL filename and mod ID differ.')
    const sidecar = peers.get(id + '.webdashers.json') || peers.get('webdashers.json')
    if ([sidecar,resource,entry.webdashers].filter(Boolean).length>1) throw Error('Choose only one web definition.')
    const pack = sidecar ? await json(sidecar) : entry.webdashers || resource
    if (pack && pack.id !== entry.id && pack.geode?.id !== entry.id) throw Error('The web pack must reference ' + entry.id)
    const icon = peers.get('logo.png')
    const logo = icon && icon.size < 128000 ? new Uint8Array(await icon.arrayBuffer()) : undefined
    return { manifest: { ...entry, dll, webdashers: pack }, pack, logo }
  }
  if (/\.geode$/i.test(file.name)) {
    if (file.size > 96 * 1024 * 1024) throw Error('Geode package exceeds 96 MiB.')
    const { manifest, logo } = await codec('geode', new Uint8Array(await file.arrayBuffer()))
    return { manifest:mod(manifest), pack:manifest.webdashers, logo }
  }
  if (!/\.json$/i.test(file.name)) throw Error('Choose a .dll, .geode or JSON file.')
  const obj = await json(file)
  if (Array.isArray(obj)) return { list:obj.map(mod) }
  if (obj.apiVersion) return { pack:obj }
  return { manifest:mod(obj), pack:obj.webdashers }
}

// Resolve only the public package directory. Never walk the installation
// recursively or inspect native libraries, saved games or configuration files.
export async function modDirectory(root) {
  let dir=root
  try {
    if (!/^mods$/i.test(dir.name)) {
      if (!/^geode$/i.test(dir.name)) dir=await dir.getDirectoryHandle('geode')
      dir=await dir.getDirectoryHandle('mods')
    }
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
    throw Error('Choose the Geometry Dash, geode or mods folder.')
  }
  const files=[]
  for await (const handle of dir.values()) {
    if (handle.kind==='file' && /\.geode$/i.test(handle.name)) files.push(handle)
    if (files.length>512) throw Error('Scan up to 512 Geode packages at once.')
  }
  return files
}

// webkitdirectory includes every descendant in its FileList. Only pass the
// packages directly inside mods to the reader, even if another root was picked.
export function folderPackages(files) {
  return Array.from(files).filter(f=>/^(?:[^/]+\/geode\/|geode\/)?mods\/[^/]+\.geode$/i.test(f.webkitRelativePath))
}

// Allow only known mod filenames. Do not open player saves, crash logs or config.
const relevant = name => /\.(geode|dll)$/i.test(name) || /^(?:[\w.-]+\.)?(?:mod|webdashers)\.json$|^logo\.png$/i.test(name)
export function groupFiles(files, folder = false) {
  const groups = new Map()
  for (const f of files) {
    const path = (f.webkitRelativePath || f.name).split('/')
    path.pop()
    if (folder && (!relevant(f.name) || path.length > 4 || path.slice(1).some(p=>/^(config|logs|resources|temp|crashlogs)$/i.test(p)))) continue
    const key = path.join('/')
    if (!groups.has(key)) groups.set(key, new Map())
    const group = groups.get(key)
    if (group.has(f.name.toLowerCase())) throw Error('Choose one folder at a time to pair matching files.')
    group.set(f.name.toLowerCase(), f)
  }
  return [...groups.values()]
}
export function sources(group, folder = false) {
  const entries = [...group.keys()]
  const dlls = entries.filter(n=>n.endsWith('.dll'))
  const used = new Set()
  const files = []
  for (const dll of dlls) {
    const id = dll.slice(0,-4)
    const related = [dll, id+'.webdashers.json', id+'.mod.json']
    if (dlls.length === 1) related.push('mod.json','webdashers.json','logo.png')
    const peers = new Map()
    for (const name of related) if (group.has(name)) {
      used.add(name)
      peers.set(name, group.get(name))
    }
    files.push({name:dll, peers})
  }
  for (const name of entries) {
    if (used.has(name) || name === 'logo.png') continue
    if (folder && !name.endsWith('.geode') && name !== 'mod.json' && !name.endsWith('webdashers.json')) continue
    files.push({name, peers:new Map([[name, group.get(name)]])})
  }
  return files
}
export async function snapshot(source) {
  const files = new Map()
  for (const [key,handle] of source.peers)
    files.set(key, handle.getFile ? await handle.getFile() : handle)
  return { file:files.get(source.name), files, stamp:[...files.values()].map(f=>[f.lastModified,f.size].join(':')).join('|') }
}
