import { converter } from './converter.mjs?v=6'
import { checks, targets } from './extensions.mjs?v=5'
import { plugins, install, setPack } from './items.mjs?v=6'
import { sheet, row, el, input, button, download, readLocal, storeLocal, run } from './controls.mjs?v=3'
import { manager, state, entries, logos, watches, stopWatch, loadFiles, pickWatch, watchMod, canWatch, poll, forget } from './mod-loader.mjs?v=6'
import { art, lettering } from './geode-art.mjs'
import { webAdapter,ports } from './web-adapters.mjs?v=6'
import { modDirectory, folderPackages } from './local-mods.mjs?v=5'
export { adapter } from './mod-loader.mjs?v=6'

function settings(box, m) {
  const fields = []
  for (const [key, s] of Object.entries(m.settings || {})) {
    if (!['bool', 'float', 'int', 'string'].includes(s?.type)) continue
    const control = input(
      box,
      s.name || key,
      s.default,
      s.type === 'bool' ? 'checkbox' : s.type === 'string' ? 'text' : 'number',
    )
    if (s.type === 'bool') control.checked = s.default === true
    fields.push([key, control, s])
  }
  if (!fields.length) return
  el(
    box,
    'small',
    'Settings start at manifest defaults. Export a draft for a compatible mod. Installed files stay unchanged.',
  )
  button(box, 'Export settings', () => {
    const values = Object.create(null)
    for (const [key, node, s] of fields) {
      if (s.type === 'bool') values[key] = node.checked
      else if (s.type === 'string') values[key] = node.value
      else {
        const n = node.valueAsNumber
        if (!Number.isFinite(n) || (s.type === 'int' && !Number.isInteger(n)) || n < s.min || n > s.max)
          throw Error('Invalid setting ' + key)
        values[key] = n
      }
    }
    download(
      JSON.stringify({ protocol: 1, id: m.id, version: m.version, settings: values }, null, 2),
      m.id + '.settings.json',
    )
  })
}
const api = 'https://api.geode-sdk.org/v1/mods'
const creator = (m) => Array.isArray(m.developers) ? m.developers.map((x) => x?.display_name || x).join(', ') : m.developer || m.author || 'Unknown developer'
const tabs = ['Installed', 'Featured', 'Download', 'Recent']
function remoteInfo(record) {
  const version = record.versions[0]
  if (!version || !/^[\w.-]+$/.test(record.id)) throw Error('Invalid catalog response.')
  return { ...version, id: record.id, developers: record.developers, remote: true, downloads: record.download_count }
}

export function geode(scene) {
  const p=sheet(scene,'Geode mods')
  p.root.classList.add('ge-manager')
  const back=p.root.querySelector('header button')
  back.textContent=''
  const sprite=(parent,name)=>art(scene,parent,name)
  const label=(parent,text,style)=>lettering(scene,el(parent,'span'),String(text),style)
  const icon=(parent,title,artName,action,cls='ge-square')=>{
    const b=button(parent,'',action,cls)
    b.title=title
    b.setAttribute('aria-label',title)
    sprite(b,artName)
    return b
  }
  sprite(back,'back')
  const waves=el(p.root,'div',null,'ge-waves')
  for(let i=0;i<5;i++) el(waves,'i')
  sprite(p.inner,'top')
  sprite(p.inner,'bottom')
  const nav=el(p.inner,'nav')
  const tools=el(p.inner,'div',null,'ge-controls')
  const q=input(tools,'Filter packages')
  q.type='search'
  const hint=label(q.parentElement,'Search Mods')
  const list=el(p.inner,'div',null,'ge-list')
  const layouts=el(p.root,'div',null,'ge-layouts')
  const pageInfo=el(p.root,'div',null,'ge-page')
  const totals=el(pageInfo,'b')
  const windowBox=el(p.root,'div',null,'ge-pop')
  windowBox.hidden=true
  let previous
  function hide() {
    for(const sibling of p.root.children) sibling.inert=false
    windowBox.hidden=true
    windowBox.replaceChildren()
    previous?.focus?.()
  }
  function popup(title) {
    if(windowBox.hidden) previous=document.activeElement
    for(const sibling of p.root.children) sibling.inert=sibling!==windowBox
    windowBox.hidden=false
    windowBox.replaceChildren()
    const panel=el(windowBox,'div',null,'ge-info')
    panel.setAttribute('role','dialog')
    panel.setAttribute('aria-label',title)
    const close=button(panel,'×',hide,'ge-pop-close')
    close.setAttribute('aria-label','Back to mods')
    lettering(scene,el(panel,'h3'),title,'gold')
    close.focus()
    return panel
  }
  windowBox.onclick=e=>{if(e.target===windowBox)hide()}
  p.root.oncancel=e=>{e.preventDefault();if(windowBox.hidden)p.close();else hide()}
  let tab=0,page=1,serial=0,pending,debounce,sort='name',filter='all'
  let layout=readLocal('wd.layout','grid')
  const pinned=new Set(readLocal('wd.modPins'))
  storeLocal('wd.geodeIntroSeen',true)
  scene._geodeBadge?.setVisible(false)
  function reset() {
    q.value=''
    sort=tab===3?'recently_published':tab?'downloads':'name'
    filter='all'
    page=1
    render()
  }
  const tabsUI=tabs.map((name,i)=>{
    const b=button(nav,'',()=>{tab=i;reset()})
    sprite(b,['install','featured','world','recent'][i])
    label(b,name)
    return b
  })
  const layoutButtons=['compact','list','grid'].map(name=>{
    const b=icon(layouts,name+' view',name,()=>{
      layout=name
      storeLocal('wd.layout',name)
      setLayout()
    })
    return b
  })
  function setLayout() {
    list.dataset.layout=layout
    layoutButtons.forEach((b,i)=>b.setAttribute('aria-pressed',['compact','list','grid'][i]===layout))
  }
  setLayout()
  function options(title,values,current,set) {
    const panel=popup(title)
    const rowBox=row(panel)
    for(const [key,text] of Object.entries(values)) {
      const b=button(rowBox,text,()=>{set(key);page=1;hide();render()})
      b.setAttribute('aria-pressed',key===current)
    }
  }
  icon(tools,'Sort mods','sort',()=>options('Sort mods',tab?{downloads:'Downloads',recently_published:'Recently published',recently_updated:'Recently updated'}:{name:'Name',developer:'Developer',recent:'Last imported'},sort,v=>sort=v))
  icon(tools,'Filter mods','filter',()=>options('Filter mods',tab?{browser:'Browser mods',all:'All platforms',win:'Windows',mac:'macOS',android:'Android',ios:'iOS'}:{all:'All',enabled:'Enabled packs',packs:'Web packs',dll:'Windows DLLs',native:'Native packages',pinned:'Pinned'},filter,v=>{if(v==='browser')browserMods();else filter=v}))
  const clear=icon(tools,'Clear search and filters','clear',reset)
  const side=el(p.root,'div',null,'ge-side')
  icon(side,'Refresh','reload',async()=>{
    if(!tab && watches.size) await poll()
    else if(!tab) state.notice='Library refreshed.'
    render()
  },'ge-round')
  function afterLoad() {
    if(!p.root.open)return
    hide()
    tab=0
    reset()
  }
  function fileInput() {
    const picker=document.createElement('input')
    picker.type='file'
    picker.multiple=true
    picker.accept='.dll,.geode,.json,.png'
    picker.onchange=()=>run(scene,async()=>{
      if (!p.root.open || !picker.files.length)return
      await loadFiles(picker.files)
      afterLoad()
    })
    picker.click()
  }
  async function scanPackages(files) {
    if (!p.root.open) return
    if (!files.length) throw Error('No .geode packages found. Choose the geode/mods folder.')
    await loadFiles(files,true)
    afterLoad()
  }
  async function scanMods(note) {
    const report=error=>{
      if (error.name!=='AbortError') note.textContent=error.message
    }
    if (window.showDirectoryPicker) {
      try {
        const root=await window.showDirectoryPicker({id:'geode-mods',mode:'read'})
        note.textContent='Reading packages…'
        await scanPackages(await modDirectory(root))
      } catch (error) { report(error) }
      return
    }
    const picker=document.createElement('input')
    picker.type='file'
    picker.webkitdirectory=true
    picker.onchange=()=>{
      note.textContent='Reading packages…'
      scanPackages(folderPackages(picker.files)).catch(report)
    }
    picker.click()
  }
  const openConverter=()=>converter(scene,popup,afterLoad)
  function browserMods(){
    const panel=popup('Browser mods')
    el(panel,'small','These browser versions work directly in Geometry Web.')
    for (const id of Object.keys(ports)) {
      const pack=webAdapter({id})
      const item=el(panel,'div',null,'ge-port')
      el(item,'b',pack.name)
      el(item,'p',pack.description)
      const active=plugins().find(x=>x.id===pack.id)
      const controls=row(item)
      if(active)button(controls,active.enabled?'Disable':'Enable',()=>{
        setPack(scene,pack.id,active.enabled?'disable':'enable')
        browserMods()
      })
      else button(controls,'Install '+ports[id][0],()=>{if(install(scene,pack))afterLoad()})
    }
  }
  function loadActions(parent) {
    const buttons=row(parent)
    button(buttons,'Browser mods',browserMods)
    button(buttons,'DLL → Web',openConverter)
    button(buttons,'Custom load',()=>fileInput())
    if(window.showOpenFilePicker)button(buttons,'Hotload',async()=>{await pickWatch();afterLoad()})
  }
  function importPanel() {
    const panel=popup('Load mods')
    const note=el(panel,'p','Choose your geode/mods folder to import package details. Load a web version from View.')
    note.setAttribute('role','status')
    button(panel,'Scan mods',()=>scanMods(note))
    loadActions(panel)
    el(panel,'p','Custom load detects supported DLLs automatically. Add a matching webdashers.json for other mods. Windows code requires desktop Geode.')
    el(panel,'small','Hotload watches your chosen web pack while this tab is open.')
  }
  icon(side,'Load mods','packs',importPanel,'ge-round')
  icon(side,'Mod settings','settings',()=>{
    const panel=popup('Mod settings')
    const actions=row(panel)
    button(actions,'Load mods',importPanel)
    button(actions,'DLL → Web',openConverter)
    button(actions,'Editor packs',()=>window.WD.manage(scene))
    button(actions,'Export list',()=>download(JSON.stringify(entries(),null,2),'mods.json')).disabled=!entries().length
    for(const [id] of watches)button(panel,'Stop watching '+id,()=>{stopWatch(id);hide()})
    el(panel,'small','Installed shows the web packs and imports you chose in this browser.')
  },'ge-round')
  icon(p.root,'Reset view','reset',()=>{layout='grid';storeLocal('wd.layout',layout);setLayout();tab=0;reset()},'ge-round ge-reset-view')
  p.root.ondragover=e=>{e.preventDefault();e.stopPropagation()}
  p.root.ondrop=e=>{
    e.preventDefault()
    e.stopPropagation()
    const files=Array.from(e.dataTransfer.files)
    run(scene,async()=>{await loadFiles(files);afterLoad()})
  }
  const prev=icon(p.root,'Previous page','back',()=>{page--;render()},'ge-prev')
  const next=icon(p.root,'Next page','back',()=>{page++;render()},'ge-next')
  function draw(m,all) {
    const pack=m.localPack
    const issues=pack||m.remote?[]:checks(m,all)
    const box=el(list,'article',null,'ge-entry')
    const key=(pack?'pack:':'mod:')+m.id
    const head=el(box,'summary')
    head.onclick=()=>details()
    const src=pack && m.geode && Object.hasOwn(ports,m.geode.id)?'https://cdn.geode-sdk.org/mods/'+m.geode.id+'/logo.png':m.remote?'https://cdn.geode-sdk.org/mods/'+m.id+'/logo.png':logos.get(m.id)
    const thumb=el(head,'div',null,'ge-logo')
    if(src){
      const img=el(thumb,'img')
      img.alt=''
      img.referrerPolicy='no-referrer'
      img.loading='lazy'
      img.onerror=()=>img.remove()
      img.onload=()=>thumb.classList.add('loaded')
      img.src=src
    }
    const text=el(head,'div',null,'ge-label')
    label(text,m.name)
    label(text,m.version==='unknown'?'DLL · '+m.dll?.arch:'v'+String(m.version).replace(/^v/,''),'green')
    label(text,creator(m),'gold')
    const actions=row(box)
    if(!m.remote){
      const pin=icon(actions,pinned.has(key)?'Unpin':'Pin','pin',()=>{
        if(pinned.has(key))pinned.delete(key)
        else pinned.add(key)
        storeLocal('wd.modPins',[...pinned])
        render()
      },'ge-pin')
      pin.setAttribute('aria-pressed',pinned.has(key))
    }
    const builtin=!pack && webAdapter(m)
    const available=m.webdashers||builtin
    const active=pack?m:available?plugins().find(x=>x.id===available.id):null
    if(active){
      const toggle=icon(actions,active.enabled?'Disable pack':'Enable pack',active.enabled?'yes':'no',()=>{
        setPack(scene,active.id,active.enabled?'disable':'enable')
        render()
      },'ge-toggle')
      box.classList.toggle('ge-disabled',!active.enabled)
    } else if (!m.remote) el(actions,'small',available?'Web ready':m.dll?'DLL':'Native')
    if(watches.has(m.id))el(thumb,'span','●','ge-watching').title='Watching'
    label(button(actions,'',details),'View')
    function details(){
      const info=popup(m.name)
      el(info,'b',m.id)
      if(m.description)el(info,'p',m.description)
      const actions=row(info)
      if(pack) {
        el(info,'small','Web pack • '+m.permissions.join(', '))
        for(const op of [m.enabled?'Disable':'Enable','Uninstall'])button(actions,op,()=>{
          setPack(scene,m.id,op==='Uninstall'?'remove':op.toLowerCase())
          state.notice=''
          hide()
          render()
        })
        if(watches.has(m.id))button(actions,'Stop watching',()=>{stopWatch(m.id);hide()})
        return
      }
      const win=m.gd?.win||(typeof m.gd==='string'?m.gd:'unspecified')
      if(m.dll)el(info,'p',m.dll.name+' • '+m.dll.arch+' • '+Math.ceil(m.dll.bytes/1024)+' KiB')
      el(info,'p','Windows GD '+win+' • Geode '+(m.geode||'unspecified')+'\nNative code requires desktop Geode. Browser targets '+targets.join(' and ')+'.')
      if(issues.length)el(info,'p',issues.join('\n'),'warn')
      if(m.remote){
        if(builtin){
          el(info,'p','Browser version • '+builtin.description)
          if(!active)button(actions,'Install web version',()=>{if(install(scene,builtin))afterLoad()})
        }
        button(actions,'Download .geode',()=>window.open(api+'/'+m.id+'/versions/'+encodeURIComponent(m.version)+'/download','_blank','noopener,noreferrer'))
        button(actions,'Mod page',()=>window.open('https://geode-sdk.org/mods/'+m.id,'_blank','noopener'))
        return
      }
      if(m.dependencies)el(info,'small','Dependencies '+JSON.stringify(m.dependencies))
      if(available){
        if(builtin&&!m.webdashers)el(info,'p',builtin.description)
        if(!active)button(actions,'Load web pack',()=>{if(install(scene,available,'replace')){hide();render()}})
        if(m.webdashers&&canWatch(m.id))button(actions,'Hotload pack',async()=>{await watchMod(m);hide()})
      } else el(info,'small','Desktop only. Select a matching web pack to add browser features.')
      button(actions,'Forget',()=>{forget(m.id);hide()})
      if(m.settings)settings(info,m)
    }
  }
  const perPage=24
  function show(data,count,all) {
    list.replaceChildren()
    list.scrollTop=0
    if(!data.length) {
      const empty=el(list,'div',null,'ge-empty')
      sprite(empty,'mark')
      const clean=!tab&&!q.value&&filter==='all'
      lettering(scene,el(empty,'h3'),clean?'No mods installed':'No matching mods')
      if(clean){
        el(empty,'p','Browse web versions or convert a Geode mod.')
        const buttons=row(empty)
        button(buttons,'Browser mods',browserMods)
        button(buttons,'DLL → Web',openConverter)
        button(buttons,'Browse Geode',()=>tabsUI[2].click())
        el(empty,'small','Drop a .dll, .geode or JSON file to import it.')
      } else button(empty,'Show all',reset)
    }
    for(const m of data)draw(m,all)
    const max=Math.max(1,Math.ceil(count/perPage))
    lettering(scene,totals,'Page '+page+'/'+max+' (Total '+count+')','gold')
    prev.hidden=page<=1
    next.hidden=page>=max
  }
  async function render(){
    if(!p.root.open)return
    clearTimeout(debounce)
    pending?.abort()
    const current=++serial
    tabsUI.forEach((node,i)=>node.setAttribute('aria-pressed',tab===i))
    clear.disabled=!q.value && filter==='all' && sort===(tab===3?'recently_published':tab?'downloads':'name')
    hint.hidden=!!q.value
    p.status.textContent=state.pending?state.notice:tab?'':state.notice
    if(watches.size)p.status.textContent+=' • Watching '+watches.size
    if(!tab){
      const all=entries()
      const result=[...plugins().map(x=>({...x,localPack:true})),...all]
        .filter(m=>[m.id,m.name,creator(m)].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()))
        .map(m=>({...m,pinned:pinned.has((m.localPack?'pack:':'mod:')+m.id)}))
        .filter(m=>filter==='all'||(filter==='enabled'&&m.localPack&&m.enabled)||(filter==='native'&&!m.localPack)||(filter==='packs'&&m.localPack)||(filter==='dll'&&m.dll)||(filter==='pinned'&&m.pinned))
      if(sort==='recent')result.reverse()
      result.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||(sort==='recent'?0:sort==='developer'?creator(a).localeCompare(creator(b)):a.name.localeCompare(b.name)))
      page=Math.min(page,Math.max(1,Math.ceil(result.length/perPage)))
      return show(result.slice((page-1)*perPage,page*perPage),result.length,all)
    }
    const params=new URLSearchParams({page,per_page:perPage,sort})
    if(tab===1)params.set('featured','true')
    if(filter!=='all')params.set('platforms',filter)
    if(q.value.trim())params.set('query',q.value.trim())
    const controller = pending = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 16000)
    list.replaceChildren()
    prev.hidden=next.hidden=true;totals.replaceChildren()
    el(list, 'div', 'Loading Geode catalog…', 'ge-empty')
    try {
      const response = await fetch(api + '?' + params, { signal: controller.signal, credentials: 'omit' })
      if (!response.ok) throw Error('HTTP ' + response.status)
      const { payload } = await response.json()
      if (serial === current) show(payload.data.map(remoteInfo), payload.count, [])
    } catch (error) {
      if (serial !== current) return
      list.replaceChildren()
      const box = el(list, 'div', 'Geode catalog unavailable. ' + error.message, 'ge-empty')
      button(box, 'Retry', render)
    } finally { clearTimeout(timeout) }
  }
  q.oninput = () => {
    hint.hidden=!!q.value
    page = 1
    clearTimeout(debounce)
    debounce = setTimeout(render, tab ? 350 : 60)
  }
  const update = () => { if (!tab) render() }
  manager.addEventListener('update', update)
  p.dispose = () => {
    manager.removeEventListener('update', update)
    serial++
    pending?.abort()
    clearTimeout(debounce)
  }
  render()

}
