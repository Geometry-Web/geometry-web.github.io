// Phaser owns the texture, GL context restore, frame parsing and batching.
// Canvas, unsupported hardware and failed downloads all use the PNG atlas.
export function compressedAtlas(scene, key) {
  const url = window.WD_BC3
  const renderer = scene.game.renderer
  const internalFormat = 0x83f3 // COMPRESSED_RGBA_S3TC_DXT5_EXT
  if (!url || !globalThis.DecompressionStream ||
      !renderer.supportsCompressedTexture?.('S3TC', internalFormat)) return false

  const base = 'assets/ui-graphics/sheets/' + key
  const task = new Phaser.Loader.File(scene.load, { key, type: 'bc3', url, cache: false })
  task.load = async function () {
    try {
      const signal = AbortSignal.timeout(12000)
      const [binary, meta] = await Promise.all([fetch(url, { signal }), fetch(base + '.json', { signal })])
      if (!binary.ok || !meta.ok) throw Error('Missing compressed atlas')
      const [buffer, frames] = await Promise.all([
        new Response(binary.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
        meta.json(),
      ])
      const header = new DataView(buffer)
      const width = header.getUint32(0, true), height = header.getUint32(4, true)
      if (width !== ((frames.meta.size.w + 3) & ~3) || height !== ((frames.meta.size.h + 3) & ~3) ||
          buffer.byteLength !== width * height + 8 || !width || !height) throw Error('Invalid atlas')
      scene.textures.addCompressedTexture(key, {
        width, height, internalFormat, compressed: true, generateMipmap: false,
        format: renderer.getCompressedTextureName('S3TC', internalFormat),
        mipmaps: [{ width, height, data: new Uint8Array(buffer, 8) }],
      }, frames)
    } catch {
      if (this.loader && !scene.textures.exists(key)) this.loader.atlas(key, base + '.png', base + '.json')
    } finally {
      this.loader?.nextFile(this, true)
    }
  }
  scene.load.addFile(task)
  return true
}
