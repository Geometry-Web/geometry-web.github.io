import { sheet, el, button, readLocal } from './controls.mjs?v=3'

const floors = [
  ['The Tower', 180, 270],
  ['The Sewers', 190, 210],
  ['The Cellar', 440, 270],
  ['The Secret Hollow', 1080, 390],
]
export const isTower = key => /^level_500[1-4]$/.test(key)
export function tower(scene) {
  if(!scene._levelSelectOverlay) return
  const p=sheet(scene,'The Tower')
  p.root.classList.add('wd-tower')
  const completed=new Set(readLocal('gd_completedSet'))
  const list=el(p.inner,'div',null,'wd-floors')
  const door=scene.textures.getBase64('GJ_GameSheet04','theTowerDoor_001.png')
  let busy=false
  floors.forEach(([name],i)=>{
    const id=5001+i
    const key='level_'+id
    const entry=button(list,name,async()=>{
      if(busy)return
      busy=true
      p.status.textContent='Loading '+name+'…'
      try {
        if(!scene.cache.text.exists(key)){
          const response=await fetch('assets/levels/'+id+'.txt',{signal:AbortSignal.timeout(25000)})
          if(!response.ok)throw Error('Could not load '+name)
          const data=(await response.text()).trim()
          if(!data.startsWith('H4sI'))throw Error('Invalid level data')
          scene.cache.text.add(key,data)
        }
        if(!p.root.open)return
        p.close()
        scene._closeLevelSelect(true)
        scene._audio.stopMusic()
        scene._audio.playEffect('playSound_01')
        window.currentlevel=[scene.cache.audio.exists('tower01')?'tower01':'',name,key,['RobTop','']]
        scene.game.registry.set('autoStartGame',true)
        scene.scene.restart()
      } catch(e){p.status.textContent=e.message}
      finally {busy=false}
    })
    entry.setAttribute('aria-label',name)
    const pic=el(entry,'img')
    pic.src=door
    pic.alt=''
    entry.prepend(pic)
    el(entry,'small',completed.has(key)?'Complete':'Level '+(i+1))
  })
  el(p.inner,'p','Move with A and D or the arrow keys. Jump with Space or tap the screen.')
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
