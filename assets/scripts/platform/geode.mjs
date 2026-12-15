import { mod, checks, target } from './extensions.mjs'
import { codec } from './format.mjs'
import { enabled, install } from './items.mjs'
import { sheet, row, el, input, button, choose, download, readLocal, storeLocal } from './controls.mjs'
let detected = null,
  warning = ''
const manual = () => readLocal('wd.mods')
const entries = () => [...new Map([...manual(), ...(detected || [])].map((m) => [m.id, m])).values()]
export function adapter(id) {
  const m = entries().find((x) => x.id === id)
  if (!m) return null
  return structuredClone({
    manifest: m,
    warnings: checks(m, entries()),
    source: detected?.includes(m) ? 'companion' : 'import',
  })
}
async function detect() {
  detected = null
  try {
    const response = await fetch('http://127.0.0.1:21909/v1/mods', {
      headers: { 'X-Web-Dashers': '1' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    })
    const data = await response.json()
    if (!response.ok || data.protocol !== 1 || !Array.isArray(data.mods))
      throw Error('Invalid companion response')
    detected = data.mods.map(mod)
    warning = (data.warnings || []).join(' ')
    window.dispatchEvent(new CustomEvent('webdashers:mods', { detail: detected.map((x) => x.id) }))
  } catch {
    warning = 'Companion unavailable. Run npm run companion on this computer, or import a package.'
  }
}
function settings(box, m) {
  const fields = []
  for (const [key, s] of Object.entries(m.settings || {})) {
    if (!['bool', 'float', 'int', 'string'].includes(s?.type)) continue
    const control = input(
      box,
      s.name || key,
      s.default,
      s.type === 'bool' ? 'checkbox' : s.type === 'string' ? 'text' : 'number',
    )
    if (s.type === 'bool') control.checked = s.default === true
    fields.push([key, control, s])
  }
  if (!fields.length) return
  el(
    box,
    'small',
    'Settings start at manifest defaults. Export a draft for a compatible mod. Installed files stay unchanged.',
  )
  button(box, 'Export settings', () => {
    const values = Object.create(null)
    for (const [key, node, s] of fields) {
      if (s.type === 'bool') values[key] = node.checked
      else if (s.type === 'string') values[key] = node.value
      else {
        const n = node.valueAsNumber
        if (!Number.isFinite(n) || (s.type === 'int' && !Number.isInteger(n)) || n < s.min || n > s.max)
          throw Error('Invalid setting ' + key)
        values[key] = n
      }
    }
    download(
      JSON.stringify({ protocol: 1, id: m.id, version: m.version, settings: values }, null, 2),
      m.id + '.settings.json',
    )
  })
}
export function geode(scene) {
  const p = sheet(scene, 'Geode mods')
  if (!readLocal('wd.geodeIntroSeen', false)) {
    el(p.inner, 'p', 'Connect to the local companion to read installed mods, or use Import to select a mod file.')
    storeLocal('wd.geodeIntroSeen', true)
    scene._geodeBadge?.setVisible(false)
  }
  const bar = row(p.inner)
  const connect = button(bar, 'Connect', async () => {
    storeLocal('wd.connect', true)
    await refresh()
  })
  button(bar, 'Import', () =>
    choose(
      '.geode,.json',
      async (file) => {
        const data = /\.geode$/i.test(file.name)
          ? (await codec('geode', new Uint8Array(await file.arrayBuffer()))).manifest
          : JSON.parse(await file.text())
        const map = new Map(manual().map((m) => [m.id, m]))
        for (const m of Array.isArray(data) ? data : [data]) map.set(mod(m).id, m)
        storeLocal('wd.mods', [...map.values()])
        if (p.root.open) render()
      },
      true,
    ),
  )
  button(bar, 'Export list', () => download(JSON.stringify(entries(), null, 2), 'mods.json'))
  const stop = button(
    bar,
    'Disconnect',
    () => {
      detected = null
      warning = ''
      storeLocal('wd.connect', false)
      render()
    },
    'cancel',
  )
  const status = el(p.inner, 'p')
  const search = input(p.inner, 'Filter packages')
  const list = el(p.inner, 'div')
  search.oninput = render
  function render() {
    list.replaceChildren()
    stop.hidden = !readLocal('wd.connect', false)
    connect.textContent = detected ? 'Refresh' : 'Connect'
    status.textContent =
      (detected
        ? detected.length + ' packages detected via local companion. '
        : 'Run npm run companion on your computer. Connect to read Geode manifests when this menu opens and route public GD queries through the companion. ') +
      warning
    const mods = entries()
    for (const m of mods) {
      if (!(m.name + ' ' + m.id).toLowerCase().includes(search.value.toLowerCase())) continue
      const issues = checks(m, mods)
      const box = el(list, 'details')
      el(
        box,
        'summary',
        m.name +
          ' ' +
          m.version +
          (issues.length ? ' • Check' : '') +
          (detected?.includes(m) ? '' : ' • Imported'),
      )
      el(
        box,
        'p',
        m.id + '\n' + (m.developers || m.developer || 'Developer unknown') + '\n' + (m.description || ''),
      )
      el(
        box,
        'p',
        'Windows target ' +
          (m.gd?.win || (typeof m.gd === 'string' ? m.gd : 'unspecified')) +
          ' • WEB DASHERS ' +
          target +
          '\n' +
          (issues.join('\n') || 'Declared checks passed. Runtime support varies.'),
      )
      el(box, 'small', 'Dependencies • ' + JSON.stringify(m.dependencies || {}))
      for (const ext of enabled().filter((x) => x.geode?.id === m.id))
        el(box, 'p', ext.name + ' • ' + ext.geode.note)
      if (m.webdashers?.apiVersion === 1)
        button(box, 'Review editor pack', () => install(scene, m.webdashers))
      if (!detected?.includes(m))
        button(box, 'Forget', () => {
          storeLocal(
            'wd.mods',
            manual().filter((x) => x.id !== m.id),
          )
          render()
        })
      if (m.settings) {
        const d = el(box, 'details')
        el(d, 'summary', 'Settings')
        d.ontoggle = () => {
          if (d.open) {
            d.ontoggle = null
            settings(d, m)
            if (d.childElementCount === 1) el(d, 'p', 'No compatible settings exposed.')
          }
        }
      }
    }
  }
  async function refresh() {
    status.textContent = 'Checking companion…'
    connect.disabled = stop.disabled = true
    await detect()
    if (p.root.open) render()
    connect.disabled = stop.disabled = false
  }
  render()
  if (readLocal('wd.connect', false)) refresh()
}
