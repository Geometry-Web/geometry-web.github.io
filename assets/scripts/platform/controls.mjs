// The scene owns navigation. These short-lived sheets host text inputs, file
// controls and scrollable details over the current Phaser view.
let visible
export function el(parent, tag, text, cls) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (cls) node.className = cls
  parent.append(node)
  return node
}
export const row = (p) => el(p, 'div', null, 'row')
export function sheet(scene, title) {
  visible?.close()
  const root = el(document.body, 'dialog', null, 'gj-sheet')
  const accent = readLocal('wd.plugins').findLast((ext) => ext.enabled && ext.theme)?.theme
  if (/^#[a-f0-9]{6}$/i.test(accent)) root.style.setProperty('--green', accent)
  const heading = el(root, 'header')
  const h = el(heading, 'h2', title)
  bitmapHeading(scene, h, title)
  const inner = el(root, 'section')
  const footer = el(root, 'footer')
  const status = el(footer, 'output')
  const before = scene?._editorTextInputFocused
  if (scene) {
    scene._activeInput = null
    scene._editorTextInputFocused = true
  }
  window._kbDown?.clear()
  for (const type of ['pointerdown', 'pointerup', 'wheel', 'touchstart', 'touchend', 'keydown', 'keyup'])
    root.addEventListener(type, (e) => e.stopPropagation())
  const close = () => {
    if (visible !== panel) return
    visible = null
    if (scene) {
      scene._editorTextInputFocused = before
      scene.events.off('shutdown', close)
    }
    root.close()
    root.remove()
    panel.dispose?.()
  }
  const panel = { root, inner, footer, status, close }
  visible = panel
  scene?.events.once('shutdown', close)
  const back = el(heading, 'button', '×', 'cancel')
  back.setAttribute('aria-label', 'Close')
  back.onclick = close
  root.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  root.showModal()
  return panel
}
export function button(p, label, fn, cls) {
  const b = el(p, 'button', label, cls)
  b.onclick = async () => {
    b.disabled = true
    try {
      await fn()
    } catch (err) {
      problem(err)
    } finally {
      b.disabled = false
    }
  }
  return b
}
export function problem(err, scene) {
  console.warn(err)
  const panel = visible ?? sheet(scene, 'Web Dashers')
  panel.status.textContent = err?.message || String(err)
}
export async function run(scene, fn) {
  try {
    return await fn()
  } catch (err) {
    problem(err, scene)
    return false
  }
}
export function input(p, label, value = '', type = 'text') {
  const wrap = el(p, 'label', label)
  const node = el(wrap, 'input')
  node.type = type
  node.value = value ?? ''
  return node
}
export function choose(accept, callback, multiple = false) {
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = accept
  file.multiple = multiple
  file.onchange = () =>
    run(null, async () => {
      for (const f of file.files) {
        if (f.size > 33554432) throw Error('Files must be under 32 MiB.')
        await callback(f)
      }
    })
  file.click()
}
export function download(value, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([value]))
  link.download = name.replace(/[^\w .-]/g, '_')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
export function gameButton(scene, container, x, y, label, callback, width = 128, height = 50) {
  const bg = scene.add
    .nineslice(x, y, 'GJ_button01', null, width, height, 20, 20, 20, 20)
    .setInteractive()
    .setName('wd-' + label)
  const caption = scene.add.bitmapText(x, y - 2, 'bigFont', label, 27).setOrigin(0.5)
  scene._fitBitmapText(caption, width - 18)
  container.add([bg, caption])
  scene._makeCompositeBouncyButton(bg, [bg, caption], 1, callback, () => !visible)
  return bg
}
export function readLocal(key, initial = []) {
  try {
    const value = JSON.parse((globalThis.WDStore || localStorage).getItem(key) ?? 'null') ?? initial
    return Array.isArray(initial) && !Array.isArray(value) ? initial : value
  } catch {
    return initial
  }
}
export function storeLocal(key, entries) {
  ;(globalThis.WDStore || localStorage).setItem(key, JSON.stringify(entries))
}
export const isOpen = () => !!visible

// Render the same cached glyphs as Phaser while keeping a selectable heading.
function bitmapHeading(scene, heading, title) {
  const font = scene?.cache.bitmapFont.get('goldFont')
  if (!font) return
  const glyphs = Array.from(title, (c) => font.data.chars[c.codePointAt(0)])
  if (glyphs.some((g) => !g)) return
  const source = scene.textures.get(font.texture).getSourceImage()
  const canvas = document.createElement('canvas')
  canvas.width = glyphs.reduce((w, g) => w + g.xAdvance, 16)
  canvas.height = font.data.lineHeight + 6
  const ctx = canvas.getContext('2d')
  let x = 8
  for (const g of glyphs) {
    if (g.width && g.height)
      ctx.drawImage(source, g.x, g.y, g.width, g.height, x + g.xOffset, g.yOffset + 2, g.width, g.height)
    x += g.xAdvance
  }
  canvas.setAttribute('aria-hidden', 'true')
  heading.classList.add('bitmap')
  heading.append(canvas)
}
