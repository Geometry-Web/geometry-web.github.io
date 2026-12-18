import { sheet, el, button, readLocal } from './controls.mjs?v=3'
import { claimCode, claimedRewards } from './wraith-rewards.mjs'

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

function showSecretRoom(scene, room, back) {
  const sprite = (parent, frame, sheet = 'GJ_GameSheet03') => {
    const image = el(parent, 'img')
    image.src = scene.textures.getBase64(sheet, frame + '_001.png')
    image.alt = ''
    image.draggable = false
  }
  const exit = button(room, '', back, 'wd-wraith-back')
  exit.setAttribute('aria-label', 'Back to floors')
  sprite(exit, 'GJ_arrow_01')
  for (const side of ['left', 'right']) {
    const torch = el(room, 'span', null, 'wd-wraith-torch ' + side)
    if (scene._reduceMenuMotion) torch.classList.add('still')
  }
  const form = el(room, 'form', null, 'wd-wraith-form')
  const input = el(form, 'input')
  input.setAttribute('aria-label', 'Secret Room code')
  input.maxLength = 48
  input.placeholder = '...'
  input.autocomplete = 'off'
  input.spellcheck = false
  input.enterKeyHint = 'go'
  const figure = el(form, 'div', null, 'wd-wraith-figure')
  const submit = el(figure, 'button', null, 'wd-wraith-submit')
  submit.setAttribute('aria-label', 'Redeem code')
  submit.title = 'Redeem code'
  sprite(submit, 'GJ_secretLock4', 'SecretSheet')
  const feedback = el(room, 'output')
  feedback.setAttribute('aria-live', 'polite')
  const history = el(figure, 'details')
  const lock = el(history, 'summary')
  lock.setAttribute('aria-label', 'Claimed rewards')
  lock.title = 'Claimed rewards'
  sprite(lock, 'GJ_lockGray')
  const list = el(history, 'div', null, 'wd-wraith-rewards')
  function refresh() {
    list.replaceChildren()
    const entries = claimedRewards()
    el(list, 'strong', 'Claimed rewards (' + entries.length + ')')
    if (!entries.length) el(list, 'p', 'Enter a code and tap the Wraith to claim a reward.')
    for (const { label, icon } of entries.reverse()) {
      const line = el(list, 'div', null, 'row')
      el(line, 'strong', label)
      if (!icon) continue
      const equip = button(line, 'Equip', async () => {
        try {
          await new Promise(resolve => loadIconAtlases(scene, [icon.base], resolve))
          if (!line.isConnected) return
          if (!iconAtlasReady(scene, icon.base)) throw Error('Icon could not load.')
          if (icon.prop === 'currentPlayer' && window.customCubeIconSrc)
            throw Error('Remove your custom cube in the Garage before equipping this icon.')
          const store = globalThis.WDStore || localStorage
          store.setItem('icon' + icon.prop[0].toUpperCase() + icon.prop.slice(1), icon.base)
          window[icon.prop] = icon.base
          feedback.textContent = 'Equipped ' + label
          history.open = false
          lock.focus({ preventScroll: true })
        } catch (err) { feedback.textContent = err.message }
      })
      equip.type = 'button'
    }
    list.scrollTop = 0
  }
  input.oninput = () => {
    history.open = false
    feedback.textContent = ''
  }
  form.onsubmit = event => {
    event.preventDefault()
    try {
      const reward = claimCode(input.value)
      feedback.textContent = (reward.claimed ? 'Received ' : 'Already claimed • ') + reward.label
      if (reward.claimed) scene._audio.playEffect('gold02')
      refresh()
      history.open = !!reward.icon
      input.value = ''
    } catch (err) {
      feedback.textContent = err.message
      input.select()
    }
    if (history.open) lock.focus({ preventScroll: true })
    else input.focus({ preventScroll: true })
  }
  refresh()
  if (matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true })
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
  const roomPanel = el(p.root, 'section', null, 'wd-wraith-panel')
  roomPanel.hidden = true
  let loading
  const stop = () => {
    loading?.abort()
    loading = null
  }
  const returnKey = event => {
    if (event.key !== 'Escape' || !p.root.open) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) back()
  }
  window.addEventListener('keydown', returnKey, true)
  p.dispose = () => {
    window.removeEventListener('keydown', returnKey, true)
    stop()
  }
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
    if (['info', 'secret'].includes(stage.dataset.room)) show('interior')
    else if (stage.dataset.room === 'interior') show('exterior')
    else p.close()
  }
  function show(room) {
    stop()
    p.status.textContent = ''
    stage.replaceChildren()
    stage.dataset.room = room
    p.root.classList.toggle('wd-tower', room in menuSizes)
    p.root.classList.toggle('wd-secret', room === 'secret')
    roomPanel.replaceChildren()
    roomPanel.hidden = room !== 'secret'
    p.root.setAttribute('aria-label', { exterior: 'The Tower entrance', interior: 'Tower floors', info: 'Tower information', secret: 'Secret Room' }[room])
    p.root.focus({ preventScroll: true })
    if (room === 'info') return
    if (room === 'secret') return showSecretRoom(scene, roomPanel, back)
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
      mapButton(stage, 'Secret Room', [2373, 1250, 180, 181], () => show('secret'), 'wraith')
    }
    mapButton(stage, 'Back', [23, 11, 184, 205], back, 'back')
  }
  p.root.oncancel = event => {
    event.preventDefault()
    back()
  }
  p.root.addEventListener('keydown', event => {
    if (!(stage.dataset.room in menuSizes)) return
    const entries = [...stage.querySelectorAll('.door')]
    const i = entries.indexOf(document.activeElement)
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const key = { KeyW: 'ArrowUp', KeyA: 'ArrowLeft', KeyD: 'ArrowRight' }[event.code] || event.key
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(key)) {
      event.preventDefault()
      const up = key === 'ArrowUp' || key === 'ArrowRight'
      const next = i < 0 ? (up ? 0 : entries.length - 1) : (i + (up ? 1 : -1) + entries.length) % entries.length
      entries[next].focus()
    } else if (event.target === p.root && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      if (!event.repeat) entries[0].click()
    }
  })
  closeInfo.onclick = back
  closeInfo.setAttribute('aria-label', 'Back to floors')
  el(p.inner, 'p', 'Select a door with the arrow keys or W, A and D. Press Enter to play.')
  const list = el(p.inner, 'ol', null, 'wd-floor-progress')
  floors.forEach(([name], i) => {
    const { done, slots } = progress[i]
    el(list, 'li', name + (done ? ' • Complete' : '') + ' • ' + slots.length + '/3 coins')
  })
  el(p.inner, 'p', 'Move with A/D or ←/→. Jump with W, ↑, Space or a tap.')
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
  const held={left:new Set(),right:new Set()}
  const clearDirections=()=>{
    held.left.clear()
    held.right.clear()
    t.left=t.right=false
  }
  // A tab switch or app switch can swallow both pointerup and touchend.
  // Clear Phaser's active pointer too, or it reasserts jump on the next frame.
  const releaseInput=()=>{
    clearDirections()
    scene.input.resetPointers()
    scene._spaceWasDown=false
    scene._releaseButton(true)
  }
  const visibility=()=>{if(document.hidden)releaseInput()}
  window.addEventListener('blur',releaseInput)
  window.addEventListener('pagehide',releaseInput)
  document.addEventListener('visibilitychange',visibility)
  for(const [dir,glyph] of [['left','◀'],['right','▶']]){
    const b=document.createElement('button')
    b.setAttribute('aria-label','Move '+dir)
    b.textContent=glyph
    b.onpointerdown=e=>{
      if(e.button!==0 || controls.hidden)return
      e.preventDefault()
      b.setPointerCapture?.(e.pointerId)
      held[dir].add(e.pointerId)
      t[dir]=true
    }
    b.onpointerup=b.onlostpointercapture=b.onpointercancel=e=>{
      held[dir].delete(e.pointerId)
      t[dir]=held[dir].size>0
    }
    if(!b.setPointerCapture)b.onpointerleave=b.onpointerup
    controls.append(b)
  }
  const sync=()=>{
    const hidden=!!(scene._paused||scene._levelWon||scene._menuActive)
    if(controls.hidden===hidden)return
    controls.hidden=hidden
    if(hidden)clearDirections()
  }
  sync()
  document.body.append(controls)
  scene.events.on('postupdate',sync)
  scene.events.once('shutdown',()=>{
    window.removeEventListener('blur',releaseInput)
    window.removeEventListener('pagehide',releaseInput)
    document.removeEventListener('visibilitychange',visibility)
    controls.remove()
    scene.events.off('postupdate',sync)
    scene._tower=null
  })
  // Spawn-only checkpoints must not become active just by crossing the marker.
  t.checkpoints=window.levelObjects.filter(o=>+o.id===2063 && +o._raw?.[62]!==1 && +o._raw?.[121]!==1)
    .map(o=>({x:o.x*2,y:o.y*2}))
}
export function towerSpawn(scene) {
  const t=scene._tower
  t.speed=0
  t.finish=false
  scene._attemptsLabel?.setVisible(false)
  const {x,y}=t.spawn
  t.respawnEvent=t.visited.size>0
  scene._playerWorldX=x
  scene._cameraX=x-centerX
  scene._cameraY=Math.max(0,y-220)
  scene._state.y=scene._state.lastY=y
  scene._state.yVelocity=0
  scene._state.onGround=scene._state.canJump=false
  scene._player._towerSupport=null
  scene._player._lastCollisionWorldX=null
  scene._player._lastCollisionWorldY=null
}
export function towerMove(scene,forward,dt) {
  const t=scene._tower
  if(t.respawnEvent && scene._level?._wdPushEvent){
    scene._level._wdPushEvent(64,scene._state)
    t.respawnEvent=false
  }
  const direction=Number(t.right || window.kbDirectionDown('right'))-
    Number(t.left || window.kbDirectionDown('left'))
  const motion = scene._level?._wdEffects?.motion
  const limit=dt*(direction ? 8 : motion?.slide ? 4 : 13)
  t.speed+=Math.max(-limit,Math.min(limit,direction-t.speed))
  const x=scene._playerWorldX
  const y=scene._state.y
  for(const flag of t.checkpoints) {
    if(Math.abs(x-flag.x)>46 || Math.abs(y-flag.y)>68 || t.visited.has(flag))continue
    t.visited.add(flag)
    t.spawn={x,y}
    scene._level?._wdPushEvent?.(60,scene._state)
    scene._audio.playEffect('gold02',{volume:.6})
  }
  // Rotated and reversed travel is bounded on the active axis in motionStep.
  if (motion?.vertical || motion?.reversed) return t.speed * forward
  return Math.max(30-x,t.speed*forward)
}
