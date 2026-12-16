import { el } from './controls.mjs?v=3'

// Use the loaded bitmap fonts for dynamic server text and keep a readable
// fallback for author names and titles with glyphs the game does not have.
export function lettering(scene, node, text, fontKey = 'bigFont', tint) {
  text = String(text)
  const font = scene.cache.bitmapFont.get(fontKey)
  const glyphs = Array.from(text, char => font?.data.chars[char.codePointAt(0)])
  if (!glyphs.length || glyphs.length > 80 || glyphs.some(g => !g)) {
    node.textContent = text
    return
  }
  const base = scene.textures.get(font.texture).getSourceImage()
  const canvas = el(node, 'canvas', text)
  const top = Math.min(...glyphs.map(g => g.yOffset))
  canvas.height = Math.max(...glyphs.map(g => g.yOffset + g.height)) - top + 4
  canvas.width = glyphs.reduce((n,g) => n + g.xAdvance, 12)
  canvas.style.width = (canvas.width / canvas.height) + 'em'
  const ctx = canvas.getContext('2d')
  let x = 6
  for (const g of glyphs) {
    if (g.width && g.height)
      ctx.drawImage(base, g.x, g.y, g.width, g.height, x + g.xOffset, g.yOffset - top + 2, g.width, g.height)
    x += g.xAdvance
  }
  if (tint) {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < image.data.length; i += 4) {
      for (let c = 0; c < 3; c++) image.data[i + c] *= tint[c] / 255
    }
    ctx.putImageData(image, 0, 0)
  }
}
