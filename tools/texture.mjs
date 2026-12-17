import { PNG } from 'pngjs'
import dxt from 'dxt-js'
import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'

// These buttons are drawn together and use the same blend state. Pack them
// horizontally, with space for linear filtering, without changing their size.
export function macroAtlas() {
  const frames = {}
  const names = ['recordMacro','stopRecord','playbackMacro','stopPlayback','macroBot','importMacro']
  const images = names.map(key => PNG.sync.read(readFileSync('assets/ui-graphics/sprites/' + key + '.png')))
  const width = images.reduce((n, image) => n + image.width + 2, 0)
  const height = Math.max(...images.map(image => image.height)) + 2
  const png = new PNG({width, height})
  png.data.fill(0)
  let x = 1
  for (const [i, image] of images.entries()) {
    const { width:w, height:h } = image
    PNG.bitblt(image, png, 0, 0, w, h, x, 1)
    frames[names[i]] = {frame:{x, y:1, w, h}, rotated:false, trimmed:false, sourceSize:{w,h}}
    x += w + 2
  }
  return {bytes: PNG.sync.write(png, {deflateStrategy: 0}), frames}
}

// The flame atlas is sampled only by the renderer. Its premultiplied RGBA
// pixels are padded on the right/bottom to full BC3 blocks; frame coords stay
// unchanged. Other atlases still serve readable pixels to the editor and UI.
export function compressFireSheet(png) {
  const source = PNG.sync.read(png)
  const width = (source.width + 3) & ~3
  const height = (source.height + 3) & ~3
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const offset = 4 * (y * source.width + x)
      const dest = 4 * (y * width + x)
      const a = source.data[offset + 3]
      for (let c = 0; c < 3; c++) pixels[dest+c] = Math.round(source.data[offset+c] * a / 255)
      pixels[dest+3] = a
    }
  }
  // Strip processing bounds the build-time encoder heap.
  const encoded = Buffer.alloc(width * height + 8)
  encoded.writeUInt32LE(width, 0)
  encoded.writeUInt32LE(height, 4)
  for (let y = 0; y < height; y += 64) {
    const rows = Math.min(height-y, 64)
    const part = pixels.subarray(y * width * 4, (y + rows) * width * 4)
    encoded.set(dxt.compress(part, width, rows, dxt.flags.DXT5 | dxt.flags.ColourClusterFit), 8 + y * width)
  }
  return gzipSync(encoded, { level: 9 })
}
