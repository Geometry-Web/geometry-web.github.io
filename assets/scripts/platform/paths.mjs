import { lettering } from './lettering.mjs'
import { button, el, readLocal, sheet, storeLocal } from './controls.mjs?v=3'

// The starting icon and ranks 1–10, in Garage atlas order. Numbers are
// palette swatches. Rank data: https://geometrydash.wiki.gg/wiki/Achievements
const pathsByName = {
  Fire:   ['player_213',48,'player_236',54,'dart_60',51,'robot_35','ship_143','dart_46','robot_55','bird_79'],
  Ice:    ['spider_49',47,'player_394',44,'player_ball_66',106,'ship_130','bird_135','robot_29','player_ball_76','ship_99'],
  Poison: ['player_274',73,'robot_42',79,'swing_08',80,'player_276','spider_57','bird_121','player_ball_110','player_342'],
  Shadow: ['player_188',93,'player_232',99,'spider_36',96,'ship_141','dart_72','player_ball_61','player_385','ship_127'],
  Lava:   ['ship_60',56,'player_239',51,'bird_47',57,'player_429','robot_47','player_ball_79','player_221','spider_28'],
  Earth:  ['player_227',65,'ship_79',68,'bird_102',45,'robot_32','dart_53','player_ball_77','spider_23','player_247'],
  Blood:  ['player_431',54,'player_ball_92',53,'swing_23',57,'dart_81','spider_53','bird_127','player_237','player_ball_83'],
  Metal:  ['player_217',102,'spider_51',94,'player_ball_105',91,'ship_150','bird_85','player_299','robot_56','spider_44'],
  Light:  ['player_ball_93',71,'player_415',105,'spider_20',62,'ship_162','dart_84','spider_42','player_329','ship_114'],
  Soul:   ['player_172',95,'robot_60',100,'player_178',103,'robot_39','dart_58','bird_93','player_ball_68','spider_24'],
}
const palette = {
  44:'00ffc0',45:'50320e',47:'b680ff',48:'ff3a3a',51:'fdd4ce',53:'700000',54:'520200',
  56:'804f4f',57:'7a3535',62:'ffb972',65:'5b2700',68:'6d5339',71:'fde0a0',73:'b1ff6d',
  79:'006000',80:'004000',91:'e0e0e0',93:'370860',94:'404040',95:'6f49a4',96:'54367f',
  99:'af57af',100:'824382',102:'808080',103:'66033e',105:'d2ff32',106:'76bdff',
}
const colors = ['#fb6419','#38bffe','#67e336','#cd37ce','#ff950c','#a35331','#da180e','#a1a3aa','#ffe12f','#fc72ea']
const names = Object.keys(pathsByName)
const title = name => 'Path of ' + (name === 'Soul' ? 'Souls' : name)
const icon = i => 'pathIcon_' + String(i + 1).padStart(2, '0')

// Composite the same trimmed atlas frames the Garage uses. Robot and spider
// thumbnails need all the body parts from their first idle pose.
function drawIcon(scene, canvas, base, tint) {
  if (!canvas.isConnected || !iconAtlasReady(scene, base)) return
  const atlas = scene.textures.get('icon_' + base)
  const ctx = canvas.getContext('2d')
  const kind = base.startsWith('robot') ? 'Robot' : base.startsWith('spider') ? 'Spider' : null
  const idle = kind && scene.cache.json.get(kind + '_AnimDesc')?.animationContainer?.[kind + '_idle_001.png']
  const parts = idle ? Object.values(idle).filter(p => p.texture).sort((a,b) => a.zValue - b.zValue)
    : [{ texture: base + '_001.png' }]
  const pair = (raw, fallback) => raw ? raw.slice(1,-1).split(',').map(Number) : fallback
  const layer = document.createElement('canvas')
  const paint = layer.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  for (const part of parts) {
    const root = part.texture.replace(/^(robot|spider)_01/, base).replace(/_001\.png$/, '')
    const [x,y] = pair(part.position, [0,0])
    const [sx,sy] = pair(part.scale, [1,1])
    const [fx,fy] = pair(part.flipped, [0,0])
    ctx.save()
    ctx.translate(x * 2, -y * 2)
    ctx.rotate((+part.rotation || 0) * Math.PI / 180)
    ctx.scale(fx ? -sx : sx, fy ? -sy : sy)
    for (const suffix of ['_3', '_2', '', '_extra']) {
      const key = root + suffix + '_001.png'
      if (!atlas.has(key)) continue
      const f = atlas.get(key)
      layer.width = f.cutWidth
      layer.height = f.cutHeight
      paint.drawImage(f.source.image, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, layer.width, layer.height)
      if (suffix !== '_extra') {
        paint.globalCompositeOperation = 'multiply'
        paint.fillStyle = suffix ? tint[1] : tint[0]
        paint.fillRect(0,0,layer.width,layer.height)
        paint.globalCompositeOperation = 'destination-in'
        paint.drawImage(f.source.image, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, layer.width, layer.height)
      }
      ctx.drawImage(layer, f.x - f.realWidth / 2, f.y - f.realHeight / 2)
    }
    ctx.restore()
  }
}

// Draw short, stepped path titles at the current panel size.
const letters = {
  A:[14,31,27,31,27,27,27],B:[30,31,27,30,27,31,30],C:[15,31,24,24,24,31,15],
  D:[30,31,27,27,27,31,30],E:[31,31,24,30,24,31,31],F:[31,31,24,30,24,24,16],
  G:[15,31,24,27,25,31,15],H:[27,27,27,31,31,27,27],I:[15,15,6,6,6,15,15],
  L:[24,24,24,24,24,31,31],M:[17,27,31,31,27,27,27],N:[27,27,31,31,31,27,27],
  O:[14,31,27,27,27,31,14],P:[30,31,27,31,30,24,16],R:[30,31,27,30,28,30,27],
  S:[15,31,24,14,3,31,30],T:[31,31,12,12,12,12,8],U:[27,27,27,27,27,31,14],
  V:[27,27,27,27,27,14,4],W:[27,27,27,31,31,27,17],
}
function pathTitle(label, text, color) {
  const canvas=el(label,'canvas',text)
  const ctx=canvas.getContext('2d')
  const path=new Path2D()
  let x=6
  for(const char of text.toUpperCase()){
    const rows=letters[char]
    if(!rows){ x+=30; continue }
    rows.forEach((bits,y)=>{
      for(let i=0;i<5;i++)if(bits & (16 >> i))path.rect(x+i*8,6+y*8,8.2,8.2)
    })
    x+=46
  }
  canvas.width=x
  canvas.height=69
  const fill=ctx.createLinearGradient(0,6,0,62)
  for(const [stop,c] of [[0,'#ffed89'],[.13,'#ffad60'],[.42,color],[.43,'#ffffff33'],[1,'#0006']])
    fill.addColorStop(stop,c)
  ctx.strokeStyle='black'
  ctx.lineJoin='round'
  ctx.lineWidth=9
  ctx.stroke(path)
  ctx.fillStyle=color
  ctx.fill(path)
  ctx.fillStyle=fill
  ctx.fill(path)
}

function rankRow(scene, board, name, points, started) {
  const list = el(board, 'ol', null, 'path-ranks')
  const previews = []
  pathsByName[name].forEach((item, rank) => {
    const node = el(list, 'li')
    const reward = typeof item === 'number' ? 'Color ' + item : item.replaceAll('_',' ')
    node.title = (rank ? rank * 100 + ' stars or moons' : 'Activation') + ' • ' + reward
    node.setAttribute('aria-label', node.title)
    if (started && points >= rank * 100) node.classList.add('earned')
    if (typeof item === 'number') {
      el(node, 'span').style.background = '#' + palette[item]
    } else {
      const canvas = el(node, 'canvas')
      canvas.width = canvas.height = 94
      previews.push([canvas, item])
    }
  })
  const tint = name === 'Earth' ? ['#c79062', '#ffdfad'] : [colors[names.indexOf(name)], '#fff3da']
  loadIconAtlases(scene, previews.map(([,base]) => base), () => {
    for (const [canvas, base] of previews) drawIcon(scene, canvas, base, tint)
  })
}

export function paths(scene, advancePath) {
  advancePath()
  const record = readLocal('wd.paths', { earned: {} })
  const points = name => Math.min(1000, Math.max(0, Number(record.earned?.[name]) || 0))
  const p = sheet(scene, 'Paths of Power')
  p.root.classList.add('wd-paths')
  const wheel = el(p.root, 'div', null, 'path-wheel')
  const board = el(p.root, 'div', null, 'path-board')
  const picture = (parent, frame, cls) => {
    const pic = el(parent, 'img', null, cls)
    pic.alt = ''
    pic.draggable = false
    pic.src = scene.textures.getBase64('GJ_GameSheet03', frame + '_001.png')
    return pic
  }
  const control = (parent, label, frame, cls, action) => {
    const b = button(parent, '', action, cls)
    b.setAttribute('aria-label', label)
    if (frame) picture(b, frame)
    return b
  }
  const badge = (parent, i) => {
    const stamp = el(parent, 'span', null, 'path-badge')
    const gem = i < 5 ? names[i].toLowerCase() : 'shard020' + (i - 4)
    picture(stamp, icon(i)).style.translate = '0 ' + [-20,6,12,0,12,-5,15,0,0,0][i] + '%'
    picture(stamp, gem + 'ShardBig', 'path-gem')
  }
  el(wheel, 'div', null, 'path-stone')
  const heading = el(wheel, 'div', null, 'path-heading')
  for (const word of ['paths','of','power']) picture(heading, 'label_' + word)
  const choices = names.map((name, i) => {
    const b = control(wheel, title(name), null, 'path-choice', () => detail(name, i))
    badge(b, i)
    const angle = i * Math.PI / 5
    b.style.left = 50 + 36.5 * Math.sin(angle) + '%'
    b.style.top = 52 - 36.5 * Math.cos(angle) + '%'
    return b
  })
  control(wheel, 'Close', 'GJ_closeBtn', 'path-close', p.close)
  function overview() {
    board.hidden = true
    board.replaceChildren()
    wheel.inert = false
    p.root.setAttribute('aria-label', 'Paths of Power')
    choices.forEach((b, i) => {
      const name = names[i]
      b.classList.toggle('active', record.active === name)
      b.classList.toggle('complete', points(name) === 1000)
      b.title = title(name) + ' • ' + points(name) + ' / 1000'
      b.setAttribute('aria-description', b.title)
    })
    p.root.oncancel = e => { e.preventDefault(); p.close() }
  }
  function detail(name, i) {
    const back = () => { overview(); choices[i].focus({ preventScroll: true }) }
    const active = record.active === name
    const score = points(name)
    wheel.inert = true
    board.hidden = false
    board.replaceChildren()
    board.style.setProperty('--path-color', colors[i])
    p.root.setAttribute('aria-label', title(name))
    const previous = control(board, 'Back to paths', 'backArrowPlain_01', 'path-back', back)
    const label = el(board, 'div', null, 'path-label')
    pathTitle(label,title(name),colors[i])
    badge(label, i)
    rankRow(scene, board, name, score, active || score > 0)
    const track = el(board, 'div', null, 'path-track')
    track.setAttribute('role','progressbar')
    track.setAttribute('aria-label', title(name))
    track.setAttribute('aria-valuemax', '1000')
    track.setAttribute('aria-valuenow', String(score))
    el(track, 'div').style.width = score / 10 + '%'
    for (let j = 0; j <= 10; j++) {
      const earned = (active || score > 0) && j * 100 <= score
      el(track, 'span', null, earned ? 'earned' : '').style.left = (j * 10) + '%'
    }
    const total = el(board, 'div', null, 'path-score')
    lettering(scene,total,score + '/1000','goldFont')
    picture(total, 'GJ_starsIcon')
    picture(total, 'GJ_moonsIcon')
    const help = el(board, 'div', null, 'path-explanation')
    help.hidden = true
    el(help, 'b', 'Rank ' + Math.floor(score / 100) + ' / 10')
    el(help, 'div', 'Each new star or moon adds one point to the active path. Gain a rank every 100 points. Switching paths keeps your progress.')
    const info = control(board, 'Path information', 'GJ_infoIcon', 'path-info', () => {
      help.hidden = !help.hidden
      info.setAttribute('aria-expanded', String(!help.hidden))
    })
    if (score < 1000 && !active) {
      const activate = button(board, null, () => {
        advancePath()
        const balance = window.WD.totals()
        const previous = readLocal('wd.paths', record)
        const next = { ...previous, active: name, base: balance.stars + balance.moons }
        storeLocal('wd.paths', next)
        Object.assign(record, next)
        detail(name, i)
      }, 'path-activate')
      lettering(scene, activate, 'Activate')
      activate.setAttribute('aria-label', 'Activate ' + name)
    } else if (active && score < 1000) lettering(scene, el(board, 'b', null, 'path-active'), 'Active', 'bigFont', [160,255,54])
    previous.focus({ preventScroll: true })
    p.root.oncancel = e => {
      e.preventDefault()
      if (!help.hidden) info.click()
      else back()
    }
  }
  p.root.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (!event.repeat) p.root.oncancel(event)
  })
  overview()
}
