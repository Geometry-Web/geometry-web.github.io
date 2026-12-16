import { sheet, el, button, readLocal } from './controls.mjs?v=3'

const floors = [
  ['The Tower', 180, 270],
  ['The Sewers', 190, 210],
  ['The Cellar', 440, 270],
  ['The Secret Hollow', 1080, 390],
]
export const isTower = key => /^level_500[1-4]$/.test(key)

// Bounds in the two supplied menu images. Each door keeps its position relative
// to the stairs when the game is letterboxed or the device rotates.
const doors = [
  [665, 1011, 321, 241],
  [1561, 762, 321, 241],
  [665, 514, 321, 241],
  [1418, 270, 252, 241],
]
const coinArches = [[856, 951], [1751, 700], [856, 454], [1544, 202]]
const menuSizes = { exterior: [2554, 1443], interior: [2560, 1447] }

function place(stage, node, [x, y, w, h]) {
  const [width, height] = menuSizes[stage.dataset.room]
  Object.assign(node.style, {
    left: x / width * 100 + '%', top: y / height * 100 + '%',
    width: w / width * 100 + '%', height: h / height * 100 + '%',
  })
  return node
}

function mapButton(stage, label, bounds, action, kind = 'door') {
  const b = button(stage, '', action, 'wd-tower-target ' + kind)
  b.setAttribute('aria-label', label)
  return place(stage, b, bounds)
}

function drawCoins(icons, stage, index, slots) {
  // Replace the reference player's coin display with this player's progress.
  const [cx, cy] = coinArches[index]
  for (let slot = 0; slot < 3; slot++) {
    const coin = el(stage, 'img', null, 'wd-tower-coin')
    coin.alt = ''
    coin.src = slots.includes(slot) ? icons.gold : icons.gray
    place(stage, coin, [cx + (slot - 1) * 90 - 39, cy + (slot === 1 ? 0 : 36) - 39, 78, 78])
  }
}

async function openFloor(scene, panel, index, signal) {
  const id = 5001 + index
  const key = 'level_' + id
  const name = floors[index][0]
  panel.status.textContent = 'Loading ' + name + '…'
  if (!scene.cache.text.exists(key)) {
    const response = await fetch('assets/levels/' + id + '.txt', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    })
    if (!response.ok) throw Error('Could not load ' + name)
    const data = (await response.text()).trim()
    if (!data.startsWith('H4sI')) throw Error('Invalid level data')
    if (signal.aborted) return
    scene.cache.text.add(key, data)
  }
  if (signal.aborted || !panel.root.open) return
  panel.close()
  scene._closeLevelSelect(true)
  scene._audio.stopMusic()
  scene._audio.playEffect('playSound_01')
  window.currentlevel = [scene.cache.audio.exists('tower01') ? 'tower01' : '', name, key, ['RobTop', '']]
  scene.game.registry.set('autoStartGame', true)
  scene.scene.restart()
}

export function tower(scene) {
  if (!scene._levelSelectOverlay) return
  const p = sheet(scene, 'The Tower')
  const view = el(p.root, 'div', null, 'wd-tower-view')
  const stage = el(view, 'div', null, 'wd-tower-stage')
  const completed = new Set(readLocal('gd_completedSet'))
  const progress = floors.map((_, i) => ({
    done: completed.has('level_' + (5001 + i)),
    slots: readLocal('gd_secretCoins_level_' + (5001 + i) + '_slots'),
  }))
  const icons = {
    gold: scene.textures.getBase64('GJ_GameSheet03', 'GJ_coinsIcon_001.png'),
    gray: scene.textures.getBase64('GJ_GameSheet03', 'GJ_coinsIcon_gray_001.png'),
  }
  // Start fetching the stairs when the portal opens. Reuse both images on Back.
  const artwork = {}
  for (const room of Object.keys(menuSizes)) {
    const art = new Image()
    art.alt = ''
    art.className = 'wd-tower-art'
    art.fetchPriority = room === 'exterior' ? 'high' : 'low'
    art.onload = () => {
      if (stage.contains(art)) stage.classList.add('ready')
    }
    art.src = 'assets/ui-graphics/sprites/tower-' + room + '.png'
    artwork[room] = art
  }
  if (scene._reduceMenuMotion) stage.classList.add('still')
  const closeInfo = p.root.querySelector('header button')
  let loading
  const stop = () => {
    loading?.abort()
    loading = null
  }
  p.dispose = stop
  const play = async index => {
    if (loading) return
    const task = new AbortController()
    loading = task
    try {
      await openFloor(scene, p, index, task.signal)
    } catch (err) {
      if (!task.signal.aborted) p.status.textContent = err.message
    } finally {
      if (loading === task) loading = null
    }
  }
  const back = () => {
    if (stage.dataset.room === 'info') show('interior')
    else if (stage.dataset.room === 'interior') show('exterior')
    else p.close()
  }
  function show(room) {
    stop()
    p.status.textContent = ''
    stage.replaceChildren()
    stage.dataset.room = room
    p.root.classList.toggle('wd-tower', room !== 'info')
    p.root.setAttribute('aria-label', { exterior: 'The Tower entrance', interior: 'Tower floors', info: 'Tower information' }[room])
    p.root.focus({ preventScroll: true })
    if (room === 'info') return
    const art = artwork[room]
    stage.append(art)
    stage.classList.toggle('ready', art.naturalWidth > 0)
    if (room === 'exterior') {
      mapButton(stage, 'Enter The Tower', [1194, 960, 183, 202], () => show('interior'))
      place(stage, el(stage, 'span', null, 'wd-torch'), [1356, 953, 180, 210])
    } else {
      floors.forEach(([name], i) => {
        const entry = mapButton(stage, name, doors[i], () => play(i))
        const { done, slots } = progress[i]
        entry.setAttribute('aria-description', (done ? 'Complete. ' : '') + slots.length + ' of 3 coins')
        if (done) entry.classList.add('complete')
        if (i < 3 || done || slots.length) drawCoins(icons, stage, i, slots)
      })
      for (const x of [409, 2160])
        place(stage, el(stage, 'span', null, 'wd-torch'), [x - 210, 368, 420, 420])
      mapButton(stage, 'Tower information', [2396, 23, 157, 151], () => show('info'), 'info')
    }
    mapButton(stage, 'Back', [23, 11, 184, 205], back, 'back')
  }
  p.root.oncancel = event => {
    event.preventDefault()
    back()
  }
  p.root.addEventListener('keydown', event => {
    if (stage.dataset.room === 'info') return
    const entries = [...stage.querySelectorAll('.door')]
    const i = entries.indexOf(document.activeElement)
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const up = event.key === 'ArrowUp'
      const next = i < 0 ? (up ? 0 : entries.length - 1) : (i + (up ? 1 : -1) + entries.length) % entries.length
      entries[next].focus()
    } else if (event.target === p.root && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      if (!event.repeat) entries[0].click()
    }
  })
  closeInfo.onclick = back
  closeInfo.setAttribute('aria-label', 'Back to floors')
  el(p.inner, 'p', 'Choose a door from the bottom up. Use ↑ and ↓ to select a floor and Enter to play.')
  const list = el(p.inner, 'ol', null, 'wd-floor-progress')
  floors.forEach(([name], i) => {
    const { done, slots } = progress[i]
    el(list, 'li', name + (done ? ' • Complete' : '') + ' • ' + slots.length + '/3 coins')
  })
  el(p.inner, 'p', 'Move with A and D or the arrow keys. Jump with Space or tap the screen.')
  show('exterior')
  if(!scene.cache.audio.exists('tower01')) button(p.footer,'Choose Tower music',()=>{
    const pick=document.createElement('input')
    pick.type='file'
    pick.accept='audio/*'
    pick.onchange=async()=>{
      const f=pick.files[0]
      if(!f)return
      try {
        if(f.size>64000000)throw Error('Choose an audio file under 64 MB.')
        const data=await scene.sound.context.decodeAudioData(await f.arrayBuffer())
        if(!p.root.open)return
        scene.cache.audio.add('tower01',data)
        p.status.textContent='Music ready'
        pick.value=''
      } catch(e){p.status.textContent=e.message}
    }
    pick.click()
  })
}

export function startTower(scene) {
  const index=Number(window.currentlevel[2].at(-1))-1
  const [,x,y]=floors[index]
  const t=scene._tower={spawn:{x,y},speed:0,left:false,right:false,visited:new Set(),finish:false}
  scene._level._groundLine?.setVisible(false)
  const controls=document.createElement('div')
  controls.className='wd-tower-controls'
  for(const [dir,glyph] of [['left','◀'],['right','▶']]){
    const b=document.createElement('button')
    b.setAttribute('aria-label','Move '+dir)
    b.textContent=glyph
    b.onpointerdown=e=>{
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      t[dir]=true
    }
    b.onpointerup=b.onlostpointercapture=b.onpointercancel=()=>{t[dir]=false}
    controls.append(b)
  }
  const sync=()=>{
    controls.hidden=!!(scene._paused||scene._levelWon||scene._menuActive)
    if(controls.hidden)t.left=t.right=false
  }
  document.body.append(controls)
  scene.events.on('postupdate',sync)
  scene.events.once('shutdown',()=>{
    controls.remove()
    scene.events.off('postupdate',sync)
    scene._tower=null
  })
  t.checkpoints=window.levelObjects.filter(o=>+o.id===2063).map(o=>({x:o.x*2,y:o.y*2}))
}
export function towerSpawn(scene) {
  const t=scene._tower
  t.speed=0
  t.finish=false
  scene._attemptsLabel?.setVisible(false)
  const {x,y}=t.spawn
  scene._playerWorldX=x
  scene._cameraX=x-centerX
  scene._cameraY=Math.max(0,y-220)
  scene._state.y=scene._state.lastY=y
  scene._state.yVelocity=0
  scene._state.onGround=false
  scene._player._lastCollisionWorldX=null
  scene._player._lastCollisionWorldY=null
}
export function towerMove(scene,forward,dt) {
  const t=scene._tower
  const direction=Number(t.right || scene._rightKey.isDown || scene._dKey.isDown)-
    Number(t.left || scene._leftKey.isDown || scene._aKey.isDown)
  const limit=dt*(direction?8:13)
  t.speed+=Math.max(-limit,Math.min(limit,direction-t.speed))
  const x=scene._playerWorldX
  const y=scene._state.y
  for(const flag of t.checkpoints) {
    if(Math.abs(x-flag.x)>46 || Math.abs(y-flag.y)>68 || t.visited.has(flag))continue
    t.visited.add(flag)
    t.spawn={x,y}
    scene._audio.playEffect('gold02',{volume:.6})
  }
  return Math.max(30-x,t.speed*forward)
}
