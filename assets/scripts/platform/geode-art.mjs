import { el } from './controls.mjs?v=3'

// Reuse the loaded bitmap font and sprite frames without another texture atlas.
export function lettering(scene, node, text, style='') {
  node.textContent = text
  const font = scene.cache.bitmapFont.get(style==='gold'?'goldFont':'bigFont')
  if (!font || !text || text.length > 96) return node
  const chars = Array.from(text, c=>font.data.chars[c.codePointAt(0)])
  if (chars.some(c=>!c)) return node
  const canvas = el(node,'canvas')
  canvas.setAttribute('aria-hidden','true')
  canvas.width = chars.reduce((w,c)=>w+c.xAdvance,10)
  canvas.height = font.data.lineHeight+5
  const g=canvas.getContext('2d')
  const img=scene.textures.get(font.texture).getSourceImage()
  let x=5
  for (const c of chars) {
    if(c.width && c.height) g.drawImage(img,c.x,c.y,c.width,c.height,x+c.xOffset,2+c.yOffset,c.width,c.height)
    x+=c.xAdvance
  }
  if (style==='green') {
    g.globalCompositeOperation='multiply'
    g.fillStyle='#7cf323'
    g.fillRect(0,0,canvas.width,canvas.height)
    g.globalCompositeOperation='destination-in'
    x=5
    const alpha=document.createElement('canvas')
    alpha.width=canvas.width
    alpha.height=canvas.height
    const a=alpha.getContext('2d')
    for(const c of chars){
      if(c.width && c.height) a.drawImage(img,c.x,c.y,c.width,c.height,x+c.xOffset,2+c.yOffset,c.width,c.height)
      x+=c.xAdvance
    }
    g.drawImage(alpha,0,0)
  }
  node.classList.add('ge-type')
  return node
}

const atlas={
  top:[0,724,825,120],bottom:[0,406,778,70],install:[570,46,90,83],
  world:[691,155,85,85],grid:[783,155,42,42],pin:[70,848,56,58],
  reload:[133,848,60,57],reset:[201,848,59,57],settings:[563,848,61,61],packs:[264,173,60,41],
  clear:[262,0,47,46],
}
const frames={back:'arrow_03',featured:'starsIcon',recent:'timeIcon',sort:'sortIcon',filter:'filterIcon',yes:'checkOn',no:'checkOff'}
export function art(scene,parent,name) {
  const node=el(parent,'span','','ge-sprite ge-'+name)
  node.setAttribute('aria-hidden','true')
  if (atlas[name]) {
    const [x,y,w,h]=atlas[name]
    node.style.backgroundSize=(87300/w)+'% '+(121000/h)+'%'
    node.style.backgroundPosition=(x*100/(873-w))+'% '+(y*100/(1210-h))+'%'
  } else if (frames[name]) {
    const f=scene.textures.getFrame('GJ_GameSheet03','GJ_'+frames[name]+'_001.png')
    if (!f) return node
    const c=el(node,'canvas')
    c.width=f.cutWidth
    c.height=f.cutHeight
    c.getContext('2d').drawImage(f.source.image,f.cutX,f.cutY,f.cutWidth,f.cutHeight,0,0,c.width,c.height)
    if(f.rotated) c.style.transform='rotate(-90deg)'
  }
  return node
}
