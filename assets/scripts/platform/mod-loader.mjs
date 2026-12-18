import { webAdapter } from './web-adapters.mjs?v=6'
import { checks } from './extensions.mjs?v=5'
import { install, plugins } from './items.mjs?v=6'
import { readLocal, storeLocal } from './controls.mjs?v=3'
import { readMod, groupFiles, snapshot, sources } from './local-mods.mjs?v=5'

export const manager = new EventTarget()
export const watches = new Map()
export const logos = new Map()
export const entries = () => readLocal('wd.mods')
export const state = { notice:'', pending:false }
const handles = new Map()

export function adapter(id) {
  const mods = entries()
  const m = mods.find((x)=>x.id === id)
  if(m) return {manifest:m, warnings:checks(m,mods), source:m.dll ? 'dll' : 'import'}
  const pack=plugins().find(entry=>entry.geode?.id===id)
  return pack?{manifest:pack, warnings:[], source:'web'}:null
}
function notify(message) {
  if (message !== undefined) state.notice = message
  manager.dispatchEvent(new Event('update'))
}
function announce() {
  window.dispatchEvent(new CustomEvent('webdashers:mods', {detail:entries().map(m=>m.id)}))
}
function logo(id, bytes) {
  const prev = logos.get(id)
  if (prev) URL.revokeObjectURL(prev)
  logos.delete(id)
  if (bytes?.length && bytes.length <= 128000) logos.set(id,URL.createObjectURL(new Blob([bytes], {type:'image/png'})))
}
function remember(results) {
  const map = new Map(entries().map(m=>[m.id,m]))
  for (const {manifest} of results) {
    // Keep only public manifest fields. Never trust UI flags on imported data.
    const clean = {}
    for (const key of ['id','name','version','gd','geode','developer','developers','description','settings','dependencies','webdashers','dll'])
      if (manifest[key] != null) clean[key] = manifest[key]
    map.set(clean.id, clean)
  }
  storeLocal('wd.mods',[...map.values()])
  for (const {manifest,logo:bytes,source} of results) {
    logo(manifest.id,bytes)
    if (source?.peers.get(source.name)?.getFile) handles.set(manifest.id,source)
    else handles.delete(manifest.id)
  }
  announce()
}
export function forget(id) {
  storeLocal('wd.mods',entries().filter(m=>m.id!==id))
  handles.delete(id)
  for (const [key,w] of watches) if (w.sourceId===id) watches.delete(key)
  logo(id)
  announce()
  notify('Removed from this browser.')
}
function approve(pack, source, stamp, sourceId) {
  const approval=install(window._gameScene,pack,'replace')
  if (!approval) { notify('Installation cancelled.'); return }
  if (source) watches.set(approval.id,{source,stamp,sourceId,approval})
  notify((source?'Watching ':'Loaded ')+approval.name+' '+approval.version)
}
async function readInstallable(file, files) {
  const parsed=await readMod(file,files)
  if (!parsed.pack && parsed.manifest && /\.(dll|geode)$/i.test(file.name)) {
    parsed.pack=webAdapter(parsed.manifest)
  }
  return parsed
}
export async function importGroups(groups, {folder=false,watch=false}={}) {
  if (state.pending) throw Error('Another import is in progress.')
  const selected = groups.flatMap(g=>sources(g,folder))
  if (!selected.length || selected.length>512) throw Error('Select between 1 and 512 mod files.')
  const results=[], packs=[], errors=[]
  state.pending=true
  notify('Reading local files…')
  try {
    for (const source of selected) {
      try {
        const {file,files,stamp}=await snapshot(source)
        const parsed=await readInstallable(file,files)
        if (watch && !parsed.pack) throw Error('Hotload needs a web pack. Use Custom load for desktop DLLs.')
        if (parsed.list) for(const manifest of parsed.list) results.push({manifest})
        if (parsed.manifest && (folder || !parsed.pack)) results.push({...parsed,source})
        if (parsed.pack && !folder) packs.push({pack:parsed.pack,source,stamp,sourceId:parsed.manifest?.id})
      } catch(e) { errors.push(source.name+' — '+e.message) }
    }
    if (results.length) remember(results)
    for (const entry of packs) {
      try { approve(entry.pack,watch?entry.source:null,entry.stamp,entry.sourceId) }
      catch(e) { errors.push(e.message) }
    }
    if (errors.length) state.notice = results.length+' imported. '+errors[0]+(errors.length>1?' (+'+(errors.length-1)+' more)':'')
    else if (!packs.length) {
      const web=results.filter(({manifest:m})=>m.webdashers || webAdapter(m)).length
      state.notice=results.length+' imported. '+(web ? web+' with web support. Select View to load.' : 'Desktop only. A web pack is required.')
    }
  } finally { state.pending=false; notify() }
}
export function loadFile(file,handle) {
  return importGroups(groupFiles([handle || file]),{watch:!!handle})
}
export function loadFiles(files,folder=false) {
  return importGroups(groupFiles(files,folder),{folder})
}
export async function pickWatch() {
  try {
    const picked=await window.showOpenFilePicker({multiple:true,types:[{description:'Web pack and optional DLL',accept:{'application/octet-stream':['.geode','.dll','.json']}}]})
    await importGroups(groupFiles(picked),{watch:true})
  } catch(e) { if(e.name!=='AbortError') throw e }
}
export const canWatch = id => handles.has(id)
export async function watchMod(m) {
  const source=handles.get(m.id)
  const {file,files,stamp}=await snapshot(source)
  const {manifest,pack}=await readInstallable(file,files)
  if (!pack || manifest.id!==m.id) throw Error('Choose a compatible web pack again.')
  approve(pack,source,stamp,m.id)
}
export function stopWatch(id) {
  watches.delete(id)
  notify('Hotloading stopped.')
}
let polling=false
export async function poll() {
  if (polling || document.hidden || !watches.size || state.pending) return
  polling=true
  try {
    for (const [id,watch] of [...watches]) {
      try {
        const {file,files,stamp}=await snapshot(watch.source)
        if (stamp===watch.stamp && !watch.error) continue
        const next=await readInstallable(file,files)
        if (!next.pack || next.manifest?.id!==watch.sourceId) throw Error('The watched package identity changed.')
        if (watches.get(id)!==watch) continue
        install(window._gameScene,next.pack,'hot',watch.approval)
        watches.set(id,watch)
        watch.stamp=stamp
        watch.error=''
        notify('Hotloaded '+next.pack.name+' '+next.pack.version)
      } catch(e) {
        if (watch.error!==e.message) {
          watch.error=e.message
          notify('Keeping the last working version. '+e.message)
        }
      }
    }
  } finally { polling=false }
}
let timer
function schedule() {
  clearInterval(timer)
  if (watches.size && !document.hidden) timer=setInterval(poll,1500)
}
document.addEventListener('visibilitychange',schedule)
manager.addEventListener('update',schedule)
window.addEventListener('webdashers:pack',({detail})=>{watches.delete(detail.id);schedule()})
window.addEventListener('pagehide',()=>clearInterval(timer))
window.addEventListener('pageshow',schedule)
