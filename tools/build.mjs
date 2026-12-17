import { build } from 'vite'
import { runInNewContext } from 'node:vm'
import { minifySync } from 'rolldown/utils'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, cpSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'
import { createHash } from 'node:crypto'
import { compressFireSheet, macroAtlas } from './texture.mjs'

const read = file => readFileSync(file, 'utf8')
const digest = data => createHash('sha256').update(data).digest('hex').slice(0, 16)
const minify = (src, file) => minifySync(file, src, { module: false, mangle: { toplevel: false } }).code
let html = read('index.html')
const css = [...html.matchAll(/<link rel="stylesheet" href="([^"?]+)/g)].map(match => match[1])
// Keep Phaser and its legacy scene globals as classic scripts. Vite handles
// the ESM dependency graph, dynamic imports, stylesheet URLs and minification.
const built = await build({
  configFile: false, publicDir: false, base: './',
  plugins: [{
    name: 'web-dashers-entry',
    resolveId(id) { if (id === 'web-dashers') return '\0web-dashers' },
    load(id) {
      if (id === '\0web-dashers') return [...css, 'assets/scripts/platform/integration.mjs']
        .map(path => 'import "/' + path + '"').join('\n')
    },
  }],
  build: {
    target: 'es2022', outDir: 'dist/app', cssCodeSplit: false, assetsInlineLimit: 0,
    manifest: false, reportCompressedSize: false,
    rolldownOptions: { input: 'web-dashers', output: { entryFileNames: '[name]-[hash].js',
      chunkFileNames: '[name]-[hash].js', assetFileNames: '[name]-[hash][extname]' } },
  },
})
const entry = 'app/' + built.output.find(item => item.isEntry).fileName
const style = 'app/' + built.output.find(item => item.fileName.endsWith('.css')).fileName
function emit(name, ext, data) {
  const path = 'app/' + name + '-' + digest(data) + ext
  writeFileSync('dist/' + path, data)
  return path
}

const files = [...html.matchAll(/<script (?:defer )?src="([^"?]+)/g)].map(match => match[1])
const classics = files.filter(file => !file.includes('/libs/') && !file.endsWith('/main.js'))
const engine = classics.map(file => {
  const src = read(file).replaceAll('\r\n', '\n')
  if (file.endsWith('/allObjects.js')) {
    // Parse this large data literal with the JSON parser instead of compiling
    // thousands of JavaScript object expressions on every visit.
    const objects = runInNewContext(src + '\nwindow.allobjects()', {window:{}})
    return 'window.allobjects = () => JSON.parse(' + JSON.stringify(JSON.stringify(objects)) + ')'
  }
  return src
}).join('\n;\n')
const engineURL = emit('engine', '.js', minify(engine, 'engine.js'))
const bootURL = emit('start', '.js', minify(read('assets/scripts/core/main.js'), 'start.js'))
const bc3 = process.env.NO_GPU ? null : emit('flames', '.bin',
  compressFireSheet(readFileSync('assets/ui-graphics/sheets/FireSheet_01-hd.png')))
const macros = macroAtlas()
const sheet = {url: emit('macro', '.png', macros.bytes), frames: macros.frames}
html = html.replace(/\s*<link rel="stylesheet"[^>]+>/g, '')
  .replace(/\s*<script (?:defer |type="module" )?src="assets\/scripts\/[^"]+"><\/script>/g, '')
  .replace('</head>', [
    '<link rel="stylesheet" href="' + style + '">',
    '<link rel="modulepreload" href="' + entry + '">',
    bc3 ? '<script>window.WD_BC3="' + bc3 + '"</script>' : '',
    process.env.NO_ATLAS ? '' : '<script>window.WD_MACROS=' + JSON.stringify(sheet) + '</script>',
    ...files.filter(file => file.includes('/libs/')).map(file => '<script defer src="' + file + '"></script>'),
    '<script defer src="' + engineURL + '"></script>',
    '<script type="module" src="' + entry + '"></script>',
    '<script defer src="' + bootURL + '"></script>',
    process.env.NO_SW ? '' : '<script defer src="register.js"></script>',
    '</head>',
  ].join('\n    '))

// Avoid copying thousands of unused script sources. The classic worker needs
// its original relative URLs for importScripts and its WASM decoder.
if (!process.env.BENCH_REUSE_MEDIA) for (const dir of ['assets', 'wd_branding']) {
  cpSync(dir, 'dist/' + dir, { recursive: true, filter(file) {
    const path = file.replaceAll('\\', '/')
    return path !== 'assets/scripts' && !path.endsWith('.py') && !path.endsWith('.partial.json')
  } })
}
mkdirSync('dist/assets/scripts/platform', { recursive: true })
for (const f of ['codec.js','level-scan.wasm']) {
  const path = 'assets/scripts/platform/' + f
  if (existsSync(path)) cpSync(path, 'dist/' + path)
}
cpSync('assets/scripts/libs', 'dist/assets/scripts/libs', {
  recursive: true, filter: file => !file.endsWith('puter-2.6.5.min.js'),
})
writeFileSync('dist/index.html', html)
if (!process.env.NO_SW) {
  cpSync('tools/register.js', 'dist/register.js')
  const revision = createHash('sha256')
  for (const file of ['index.html','register.js', ...readdirSync('dist/app').sort().map(f=>'app/'+f),
    ...readdirSync('dist/assets/scripts/platform').sort().map(f=>'assets/scripts/platform/'+f)]) {
    revision.update(readFileSync('dist/' + file))
  }
  // Include media revisions even if none of the referring scripts changed.
  const { execFileSync } = await import('node:child_process')
  try { revision.update(execFileSync('git', ['ls-files','-s','assets','wd_branding'], {maxBuffer:4*1024*1024})) }
  catch { revision.update(String(Date.now())) }
  const sw = read('tools/sw.js').replace('__REVISION__', revision.digest('hex').slice(0,16))
  writeFileSync('dist/sw.js', sw)
}
// Negotiated by servers which support precompressed sidecars. Pages can
// serve the originals with its own HTTP content encoding.
for (const path of ['index.html', ...readdirSync('dist/app').map(f => 'app/' + f),
  'assets/scripts/libs/phaser.min.js','assets/scripts/libs/pako.min.js',
  'assets/scripts/platform/codec.js', 'assets/scripts/platform/level-scan.wasm']) {
  if (!existsSync('dist/' + path) || !/\.(js|mjs|json|html|wasm|css)$/.test(path)) continue
  const data = readFileSync('dist/' + path)
  if (data.length < 1024) continue
  writeFileSync('dist/' + path + '.br', brotliCompressSync(data, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 8 },
  }))
}
