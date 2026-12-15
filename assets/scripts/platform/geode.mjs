import { checks, target } from './extensions.mjs?v=3'
import { plugins, enabled, install, setPack } from './items.mjs?v=3'
import { sheet, row, el, input, button, choose, download, readLocal, storeLocal, run } from './controls.mjs?v=3'
import { manager, state, entries, logos, watches, stopWatch, loadFile, pickWatch, watchMod, detect, disconnect, forget } from './mod-loader.mjs'
export { adapter } from './mod-loader.mjs'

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
const api = 'https://api.geode-sdk.org/v1/mods'
const creator = (m) => Array.isArray(m.developers) ? m.developers.map((x) => x?.display_name || x).join(', ') : m.developer || m.author || 'Unknown developer'
const tabs = ['Installed', 'Featured', 'Download', 'Recent']
function sprite(parent, name) {
  const node = el(parent, 'span', '', 'ge-sprite ge-' + name)
  node.setAttribute('aria-hidden', 'true')
  parent.prepend(node)
}
function remoteInfo(record) {
  const version = record.versions[0]
  if (!version || !/^[\w.-]+$/.test(record.id)) throw Error('Invalid catalog response.')
  return { ...version, id: record.id, developers: record.developers, remote: true, downloads: record.download_count }
}
export function geode(scene) {
  const p = sheet(scene, 'Geode mods')
  p.root.classList.add('ge-manager')
  const header = p.root.querySelector('header')
  const back = header.querySelector('button')
  back.textContent = ''
  sprite(back, 'back')
  const waves = el(p.root, 'div', null, 'ge-waves')
  for (let i = 0; i < 4; i++) el(waves, 'i')
  const bar = el(p.inner, 'nav')
  const controls = el(p.inner, 'div', null, 'ge-controls')
  const q = input(controls, 'Filter packages')
  q.placeholder = 'Search mods…'
  q.type = 'search'
  const list = el(p.inner, 'div', null, 'ge-list')
  const foot = el(p.inner, 'div', null, 'ge-bottom')
  const buttons = el(p.footer, 'div', null, 'ge-actions')
  const first = !readLocal('wd.geodeIntroSeen', false)
  storeLocal('wd.geodeIntroSeen', true)
  scene._geodeBadge?.setVisible(false)
  let tab = 0, page = 1, serial = 0, pending, debounce, layout = readLocal('wd.layout', 'list')
  const tabsUI = tabs.map((name, i) => {
    const t = button(bar, name, () => {
      tab = i
      q.value = ''
      page = 1
      render()
    })
    sprite(t, ['install', 'featured', 'world', 'recent'][i])
    return t
  })
  const layouts = ['list', 'compact', 'grid'].map((name) => {
    const b = button(controls, '', () => {
      layout = name
      storeLocal('wd.layout', name)
      list.dataset.layout = layout
      layouts.forEach((node) => node.setAttribute('aria-pressed', node === b))
    }, 'ge-view')
    b.setAttribute('aria-label', name + ' view')
    b.setAttribute('aria-pressed', layout === name)
    sprite(b, name)
    return b
  })
  list.dataset.layout = layout
  const refresh = button(controls, '', () => tab ? render() : detect(true), 'ge-view')
  refresh.setAttribute('aria-label', 'Refresh')
  sprite(refresh, 'reload')
  const connect = button(buttons, 'Connect', async () => {
    if (readLocal('wd.connect', false)) return disconnect()
    storeLocal('wd.connect', true)
    await detect(true)
  })
  function afterLoad() {
    tab = 0
    page = 1
    q.value = ''
    render()
  }
  button(buttons, 'Custom load', () => choose('.geode,.json', async (file) => {
    if (!p.root.open) return
    await loadFile(file)
    afterLoad()
  }, true))
  if (window.showOpenFilePicker)
    button(buttons, 'Hotload', async () => { await pickWatch(); afterLoad() })
  button(buttons, 'Export list', () => download(JSON.stringify(entries(), null, 2), 'mods.json'))
  p.root.ondragover = (e) => { e.preventDefault(); e.stopPropagation() }
  p.root.ondrop = (event) => {
    event.preventDefault()
    event.stopPropagation()
    run(scene, async () => {
      for (const file of event.dataTransfer.files) await loadFile(file)
      afterLoad()
    })
  }

  function draw(m, all) {
    const pack = m.localPack
    const native = !pack && !m.remote
    const issues = native ? checks(m, all) : []
    const box = el(list, 'details', null, 'ge-entry')
    const head = el(box, 'summary')
    const src = m.remote ? api + '/' + m.id + '/logo' : logos.get(m.id)
    const thumb = el(head, 'div', null, 'ge-logo')
    if (src) {
      const logo = el(thumb, 'img')
      logo.alt = ''
      logo.loading = 'lazy'
      logo.onerror = () => logo.remove()
      logo.onload = () => thumb.classList.add('loaded')
      logo.src = src
    }
    const text = el(head, 'div', null, 'ge-label')
    el(text, 'b', m.name)
    el(text, 'span', 'v' + String(m.version).replace(/^v/, '') + '  •  ' + creator(m))
    if (m.description) el(text, 'small', m.description)
    const status = pack ? watches.has(m.id) ? 'Watching' : m.enabled ? 'Enabled' : 'Disabled' :
      m.remote ? Number(m.downloads).toLocaleString() + ' ↓' : issues.length ? 'Check' : 'Native'
    el(head, 'span', status, 'ge-state ' + (pack && m.enabled ? 'active' : issues.length ? 'warn' : ''))
    el(head, 'span', 'View', 'ge-open')
    box.ontoggle = () => {
      if (!box.open || box.childElementCount > 1) return
      const info = el(box, 'div', null, 'ge-info')
      el(info, 'h3', m.id)
      el(info, 'p', m.description || m.name)
      const actions = row(info)
      if (pack) {
        el(info, 'small', 'Web pack • ' + m.permissions.join(', '))
        for (const op of [m.enabled ? 'Disable' : 'Enable', 'Uninstall'])
          button(actions, op, () => {
            setPack(scene, m.id, op === 'Uninstall' ? 'remove' : op.toLowerCase())
            state.notice = ''
            render()
          })
        if (watches.has(m.id)) button(actions, 'Stop watching', () => stopWatch(m.id))
      } else {
        const win = m.gd?.win || (typeof m.gd === 'string' ? m.gd : 'unspecified')
        el(info, 'p', 'Windows GD ' + win + ' • Geode ' + (m.geode || 'unspecified') + '\nNative code runs in desktop Geode. Browser target ' + target + '.')
        if (issues.length) el(info, 'p', issues.join('\n'), 'warn')
        if (m.remote) {
          button(actions, 'Download .geode', () => {
            const url = api + '/' + m.id + '/versions/' + encodeURIComponent(m.version) + '/download'
            window.open(url, '_blank', 'noopener,noreferrer')
          })
          button(actions, 'Mod page', () => window.open('https://geode-sdk.org/mods/' + m.id, '_blank', 'noopener'))
        } else {
          const local = state.detected?.includes(m)
          el(info, 'small', (local ? 'Companion' : 'Imported') + ' • Dependencies ' + JSON.stringify(m.dependencies || {}))
          for (const ext of enabled().filter((x) => x.geode?.id === m.id))
            el(info, 'p', ext.name + ' • ' + ext.geode.note)
          if (m.webdashers?.apiVersion === 1) {
            button(actions, 'Load web pack', () => { if (install(scene, m.webdashers, 'replace')) render() })
            if (local) button(actions, 'Hotload pack', () => watchMod(m))
          }
          if (!local) button(actions, 'Forget', () => forget(m.id))
          if (m.settings) settings(info, m)
        }
      }
    }
  }
  function show(data, count, all) {
    list.replaceChildren()
    list.scrollTop = 0
    if (!data.length) {
      const empty = el(list, 'div', null, 'ge-empty')
      sprite(empty, 'mark')
      el(empty, 'h3', tab || q.value ? 'No matching mods' : 'Load your mods')
      if (!tab && !q.value) {
        el(empty, 'p', 'Connect to the local companion to read installed packages, or drop a .geode or JSON file here.')
        el(empty, 'p', 'Custom load installs compatible web packs. Hotload watches your edits while you play.')
        button(empty, 'Browse featured mods', () => tabsUI[1].click())
      }
    }
    for (const m of data) draw(m, all)
    foot.replaceChildren()
    const max = Math.max(1, Math.ceil(count / 12))
    const prev = button(foot, '‹', () => { page--; render() })
    prev.setAttribute('aria-label', 'Previous page')
    prev.disabled = page <= 1
    el(foot, 'span', count + ' mods   •   ' + page + ' / ' + max)
    const next = button(foot, '›', () => { page++; render() })
    next.setAttribute('aria-label', 'Next page')
    next.disabled = page >= max
  }
  async function render() {
    if (!p.root.open) return
    clearTimeout(debounce)
    pending?.abort()
    const current = ++serial
    tabsUI.forEach((node, i) => node.setAttribute('aria-pressed', tab === i))
    const online = readLocal('wd.connect', false)
    connect.textContent = online ? 'Disconnect' : 'Connect'
    connect.disabled = state.pending
    refresh.hidden = !tab && !online
    p.status.textContent = state.warning || state.notice || (state.pending ? 'Checking companion…' :
      state.detected ? state.detected.length + ' packages detected via local companion.' :
      first ? 'Supports .geode and JSON files.' : 'Desktop mods require Geode. Web packs can run here.')
    if (watches.size) p.status.textContent += ' • Watching ' + watches.size
    if (!tab) {
      const all = entries()
      const result = [...plugins().map((x) => ({ ...x, localPack: true })), ...all]
        .filter((m) => [m.id, m.name, creator(m)].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()))
      page = Math.min(page, Math.max(1, Math.ceil(result.length / 12)))
      return show(result.slice((page - 1) * 12, page * 12), result.length, all)
    }
    const params = new URLSearchParams({ page, per_page: 12, sort: tab === 3 ? 'recently_published' : 'downloads' })
    if (tab === 1) params.set('featured', 'true')
    if (q.value.trim()) params.set('query', q.value.trim())
    const controller = pending = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 16000)
    list.replaceChildren()
    foot.replaceChildren()
    el(list, 'div', 'Loading Geode catalog…', 'ge-empty')
    try {
      const response = await fetch(api + '?' + params, { signal: controller.signal, credentials: 'omit' })
      if (!response.ok) throw Error('HTTP ' + response.status)
      const { payload } = await response.json()
      if (serial === current) show(payload.data.map(remoteInfo), payload.count, [])
    } catch (error) {
      if (serial !== current) return
      list.replaceChildren()
      const box = el(list, 'div', 'Geode catalog unavailable. ' + error.message, 'ge-empty')
      button(box, 'Retry', render)
    } finally { clearTimeout(timeout) }
  }
  q.oninput = () => {
    page = 1
    clearTimeout(debounce)
    debounce = setTimeout(render, tab ? 350 : 60)
  }
  const update = () => { if (!tab) render() }
  manager.addEventListener('update', update)
  p.dispose = () => {
    manager.removeEventListener('update', update)
    serial++
    pending?.abort()
    clearTimeout(debounce)
  }
  render()
  if (readLocal('wd.connect', false)) detect(true)
}
