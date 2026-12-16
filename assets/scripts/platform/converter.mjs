import { readMod, groupFiles, sources, snapshot } from './local-mods.mjs?v=5'
import { plugin } from './extensions.mjs?v=5'
import { webAdapter, ports } from './web-adapters.mjs?v=6'
import { enabled, install } from './items.mjs?v=6'
import { el, row, button, download } from './controls.mjs?v=3'

export async function convertMod(files) {
  const selected=groupFiles(files).flatMap(g=>sources(g))
  const candidates=selected.filter(s=>/\.(dll|geode)$/.test(s.name))
  if(candidates.length!==1 || selected.length!==1)
    throw Error('Choose one DLL with its matching optional JSON files, or one .geode package.')
  const input=await snapshot(candidates[0])
  const {manifest,pack}=await readMod(input.file,input.files)
  const definition=pack || webAdapter(manifest)
  if (!definition) throw Error(manifest.name+' needs a browser port. No embedded web definition or known adapter was found. You can include a matching webdashers.json.')
  // Export only the documented declarative API. Do not carry DLL bytes, paths,
  // private settings or extra fields from a desktop package into the project.
  const checked=plugin(definition,definition.dependencies || [])
  if (!pack && !Object.hasOwn(ports,manifest.id)) throw Error('Unknown browser adapter.')
  const result={}
  for(const key of ['apiVersion','id','name','version','author','description','permissions','dependencies','gd','geode','items','labels','menu','theme'])
    if(checked[key]!==undefined) result[key]=checked[key]
  if (!result.items?.length && !result.menu && !result.theme && !Object.keys(result.labels||{}).length &&
      !(result.geode && Object.hasOwn(ports,result.geode.id) && result.id==='web.'+result.geode.id))
    throw Error('No supported browser behavior in this definition.')
  return { pack:result, source:manifest.id, arch:manifest.dll?.arch, mode:pack?'Web definition':'Browser adapter' }
}

export function converter(scene,popup,finish) {
  const panel=popup('DLL to Web')
  el(panel,'p','Choose a Geode DLL or .geode file. You can include mod.json and a matching webdashers.json with a DLL.')
  const actions=row(panel)
  const output=el(panel,'div',null,'ge-conversion')
  output.setAttribute('aria-live','polite')
  const description=el(panel,'small','Supports Rainbow Icon, Better Editor Trail, the Unlisted Objects secret coin, and compatible web definitions. Windows code stays on your device.')
  let generation=0
  async function convert(files) {
    const ticket=++generation
    output.textContent='Reading mod…'
    try {
      const {pack,source,arch,mode}=await convertMod(files)
      if(ticket!==generation || !panel.isConnected)return
      output.replaceChildren()
      el(output,'b',pack.name)
      el(output,'p',source+(arch?' • '+arch:'')+' • '+mode)
      el(output,'p',pack.description)
      const missing=pack.dependencies.filter(id=>!enabled().some(p=>p.id===id))
      if(missing.length)el(output,'p','Required web packs • '+missing.join(', '),'warn')
      const choices=row(output)
      button(choices,'Save web mod',()=>download(JSON.stringify(pack,null,2),pack.id+'.webdashers.json'))
      if(!missing.length)button(choices,'Install web mod',()=>{if(install(scene,pack,'replace'))finish()})
      description.hidden=true
    } catch(e) {
      if(ticket===generation) {output.textContent=e.message;description.hidden=false}
    }
  }
  button(actions,'Choose DLL or package',()=>{
    const pick=document.createElement('input')
    pick.type='file'
    pick.accept='.dll,.geode,.json,.png'
    pick.multiple=true
    pick.onchange=()=>convert(pick.files)
    pick.click()
  })
  panel.ondrop=e=>{e.stopPropagation();e.preventDefault();convert(e.dataTransfer.files)}
}
