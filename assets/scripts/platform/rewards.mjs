import { readLocal, storeLocal, button, row, el, sheet } from './controls.mjs?v=3'
import { applyCodeRewards } from './wraith-rewards.mjs'

// Only orbs from level progress count towards Demon Keys. Room rewards
// never feed back into that calculation. The first five keys unlock entry.
export const vaultCost = 50
export const roomCost = 5
const orbStep = 500
// A finite subset of the one-key chest pool. Show the exact contents
// before the player chooses to spend a key. Each entry is claimed once.
const rewards = [
  ['orbs',50,41], ['orbs',100,50], ['orbs',200,40], ['orbs',300,8],
  ['orbs',500,12], ['orbs',1000,2], ['diamonds',5,33],
].flatMap(([type,amount,count]) => Array.from({length:count},(_,i)=>({type,amount,id:type+'-'+amount+'-'+i})))
// Interleave values so the player can choose from different rewards on each page.
rewards.sort((a,b)=>Number(a.id.split('-').at(-1))-Number(b.id.split('-').at(-1)))
const index = new Map(rewards.map(r=>[r.id,r]))
function opened() {
  return new Set(readLocal('wd.openedChests').filter(id=>index.has(id)))
}
export function addTreasure(t) {
  const used = opened()
  t.earnedKeys = Math.floor(t.orbs / orbStep)
  t.keys = t.earnedKeys
  t.nextKey = orbStep - t.orbs % orbStep
  applyCodeRewards(t)
  t.keys = Math.max(0, t.keys - used.size)
  for(const id of used) {
    const r = index.get(id)
    t[r.type] += r.amount
  }
}
export function claimChest(id, totals) {
  const used = opened()
  const balance = totals()
  if (!index.has(id) || used.has(id) || balance.earnedKeys < roomCost || balance.keys < 1) return false
  used.add(id)
  storeLocal('wd.openedChests',[...used])
  return true
}
function requirement(scene,title,text,amount,goal) {
  const p=sheet(scene,title)
  el(p.inner,'p',text)
  const bar=el(p.inner,'progress')
  bar.setAttribute('aria-label',title)
  bar.max=goal
  bar.value=amount
  el(p.inner,'b',amount+' / '+goal)
}
export function creatorDoors(scene,sw,sh) {
  const balance=window.WD.totals()
  const vault=balance.diamonds>=vaultCost
  const room=balance.earnedKeys>=roomCost
  function door(name,frame,x,y,max,action) {
    const btn=scene.add.image(x,y,'GJ_GameSheet03',frame+'.png')
      .setName('wd-'+name).setScrollFactor(0).setDepth(104).setInteractive()
    const scale=max/Math.max(btn.width,btn.height)
    btn.setScale(scale)
    scene._makeBouncyButton(btn,scale,action,()=>!window.WD.isOpen()&&!scene._secretVaultOverlayObjects)
    scene._creatorOverlayObjects.push(btn)
    return btn
  }
  const lock=door('Vault of Secrets',vault?'GJ_lock_open_001':'GJ_lock_001',sw-47,50,70,()=>{
    const {diamonds}=window.WD.totals()
    if(diamonds<vaultCost) return requirement(scene,'Vault of Secrets','Collect 50 diamonds to enter. You need '+(vaultCost-diamonds)+' more.',diamonds,vaultCost)
    scene._openSecretVault()
  })
  const keys=scene.add.bitmapText(sw-46,sh-133,'bigFont',String(balance.keys),25)
    .setOrigin(0,.5).setDepth(104).setScrollFactor(0)
  const key=scene.add.image(sw-70,sh-133,'GJ_GameSheet03','GJ_bigKey_001.png')
    .setDepth(104).setScrollFactor(0)
  key.setScale(36/Math.max(key.width,key.height))
  scene._creatorOverlayObjects.push(keys,key)
  door('Treasure Room','secretDoorBtn_'+(room?'open':'closed')+'_001',sw-58,sh-59,98,()=>{
    const t=window.WD.totals()
    if(t.earnedKeys<roomCost) return requirement(scene,'Treasure Room',
      'Earn five Demon Keys to enter. Each 500 mana orbs earned from levels gives one key. '+t.nextKey+' more orbs until your next key.',t.earnedKeys,roomCost)
    treasureRoom(scene,()=> {
      const current=window.WD.totals()
      keys.setText(String(current.keys))
      if(current.diamonds>=vaultCost)lock.setFrame('GJ_lock_open_001.png')
    })
  })
}
function treasureRoom(scene,refresh) {
  const p=sheet(scene,'Treasure Room')
  p.root.classList.add('wd-treasure')
  const chest=scene.textures.getBase64('GJ_GameSheet03','chestIcon_001.png')
  const status=el(p.inner,'p')
  const grid=el(p.inner,'div',null,'wd-chests')
  const nav=row(p.footer)
  let page=0
  const prev=button(nav,'Prev',()=>{page--;draw()})
  const label=el(nav,'span')
  const next=button(nav,'Next',()=>{page++;draw()})
  function draw(){
    const t=window.WD.totals()
    const taken=opened()
    status.textContent='Demon Keys  '+t.keys+'   •   '+t.nextKey+' orbs to your next key'
    grid.replaceChildren()
    const size=12
    for(const r of rewards.slice(page*size,(page+1)*size)){
      const reward=r.amount+' '+r.type
      const claimed=taken.has(r.id)
      const pick=button(grid,claimed?'Opened':reward,()=>{
        if(!claimChest(r.id,window.WD.totals))return draw()
        scene._audio.playEffect('gold02')
        p.status.textContent='Collected '+reward
        refresh()
        draw()
      })
      pick.disabled=claimed||!t.keys
      if(!claimed){
        const icon=el(pick,'img')
        icon.src=chest
        icon.alt=''
        pick.prepend(icon)
        el(pick,'small','1 key')
      }
    }
    label.textContent=(page+1)+' / '+Math.ceil(rewards.length/size)
    prev.disabled=page===0
    next.disabled=(page+1)*size>=rewards.length
  }
  draw()
}
