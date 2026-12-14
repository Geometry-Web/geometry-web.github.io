import { codec } from './format.mjs'
const labels = {
  1: 'Object ID',
  2: 'X',
  3: 'Y',
  4: 'Flip X',
  5: 'Flip Y',
  6: 'Rotation',
  10: 'Duration',
  20: 'Layer',
  21: 'Base color',
  22: 'Detail color',
  24: 'Z layer',
  25: 'Z order',
  32: 'Scale',
  51: 'Target group',
  57: 'Groups',
  61: 'Layer 2',
  62: 'Spawn triggered',
  64: 'Don’t fade',
  85: 'Easing rate',
  96: 'No glow',
  128: 'Scale X',
  129: 'Scale Y',
}
function field(row, key) {
  const pairs = row.split(',')
  for (let i = pairs.length - 2 - (pairs.length % 2); i >= 0; i -= 2)
    if (pairs[i] === key) return pairs[i + 1]
  return ''
}
function patch(row, key, value) {
  const pairs = row.split(',')
  let index = -1
  for (let i = 0; i < pairs.length - 1; i += 2) if (pairs[i] === key) index = i + 1
  if (index !== -1) pairs[index] = value
  else pairs.splice(pairs.length - (pairs.length % 2), 0, key, value)
  return pairs.join(',')
}
export function inspect(parent, l, ui, defs, items, names, measure) {
  const { panel, row, el, input, button, select, msg, note, details } = ui
  const box = panel(parent, 'Structure preview')
  const tools = row(box)
  const canvas = el(box, 'canvas'),
    ctx = canvas.getContext('2d')
  const timeline = el(box, 'input')
  timeline.type = 'range'
  timeline.style.width = '100%'
  timeline.setAttribute('aria-label', 'Timeline')
  const info = msg(box, '')
  const catalog = details(box, 'Browse & place objects')
  const props = panel(parent, 'Object inspector')
  const custom = new Map(items.map((x) => [x.id, x])),
    images = new Map()
  const entries = [
    ...items,
    ...Object.entries(defs).map(([id, x]) => ({
      id,
      name: names[id] || x.frame || 'Object',
      category: x.type || 'Other',
    })),
  ]
  let selected = new Set(),
    clipboard = [],
    undo = [],
    redo = [],
    zoom = 1,
    cx = 0,
    cy = 0,
    raf,
    disposed = false
  let sorted = [],
    minY = 0,
    maxY = 0
  const xs = (i) => l.points[i * 2],
    ys = (i) => l.points[i * 2 + 1]
  const width = () => canvas.clientWidth,
    height = () => canvas.clientHeight
  function index() {
    if (!l.sorted) {
      const order = []
      minY = Infinity
      maxY = -Infinity
      l.rows.forEach((s, i) => {
        if (!s) return
        order.push(i)
        minY = Math.min(minY, ys(i))
        maxY = Math.max(maxY, ys(i))
      })
      order.sort((a, b) => xs(a) - xs(b))
      l.sorted = Uint32Array.from(order)
      l.minY = order.length ? minY : 0
      l.maxY = order.length ? maxY : 0
    }
    sorted = l.sorted
    minY = l.minY
    maxY = l.maxY
    timeline.min = xs(sorted[0]) || 0
    timeline.max = xs(sorted.at(-1)) || 0
  }
  function fit() {
    cx = (+timeline.max + +timeline.min) / 2
    cy = (maxY + minY) / 2
    zoom = Math.min(
      1,
      (width() - 32) / (+timeline.max - +timeline.min + 30),
      (height() - 32) / (maxY - minY + 30),
    )
    schedule()
  }
  function schedule() {
    if (!disposed && !raf) raf = requestAnimationFrame(draw)
  }
  function draw() {
    raf = null
    const start = performance.now(),
      w = width(),
      h = height()
    if (!w || !h) return
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.clearRect(0, 0, w, h)
    const left = cx - w / 2 / zoom,
      top = cy + h / 2 / zoom
    const step = 30 * zoom
    if (step >= 9) {
      ctx.fillStyle = '#1b3150'
      for (let x = (-left * zoom) % step; x < w; x += step) ctx.fillRect(x, 0, 1, h)
      for (let y = (top * zoom) % step; y < h; y += step) ctx.fillRect(0, y, w, 1)
    }
    let lo = 0,
      hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (xs(sorted[mid]) < left - 30) lo = mid + 1
      else hi = mid
    }
    const size = Math.max(2, step * 0.86)
    ctx.fillStyle = '#62cafa'
    for (let j = lo; j < sorted.length; j++) {
      const i = sorted[j],
        x = (xs(i) - left) * zoom,
        y = (top - ys(i)) * zoom
      if (x > w + size) break
      if (y < -size || y > h + size) continue
      const entry = custom.size && l.rows[i].includes(':') ? custom.get(field(l.rows[i], '1')) : null
      if (entry) ctx.fillStyle = entry.color
      ctx.fillRect(x - size / 2, y - size / 2, size, size)
      if (entry) {
        ctx.fillStyle = '#62cafa'
        const src = entry.texture || entry.sprite || entry.icon
        if (src && !images.has(src)) {
          const img = new Image()
          images.set(src, img)
          img.onload = schedule
          img.src = src
        }
        const img = images.get(src)
        if (img?.naturalWidth) ctx.drawImage(img, x - size / 2, y - size / 2, size, size)
      }
      if (selected.has(i)) {
        ctx.strokeStyle = '#c1fb3d'
        ctx.lineWidth = 3
        ctx.strokeRect(x - size / 2 - 2, y - size / 2 - 2, size + 4, size + 4)
      }
    }
    timeline.value = cx
    info.textContent =
      sorted.length +
      (sorted.length === 1 ? ' object' : ' objects') +
      '  ·  ' +
      selected.size +
      ' selected  ·  ' +
      Math.round(zoom * 10000) / 100 +
      '%   /   Select a point, Shift-click to add, drag to pan or scroll to zoom.'
    measure(performance.now() - start)
  }
  function refresh() {
    l.sorted = null
    matches.replaceChildren()
    index()
    selected = new Set([...selected].filter((i) => l.rows[i]))
    l.edited = l.dirty = true
    inspectSelection()
    schedule()
  }
  function apply(delta, forward) {
    const length = forward ? delta.after : delta.before
    if (length !== l.rows.length) {
      const points = new Float64Array(length * 2)
      points.set(l.points.subarray(0, length * 2))
      l.points = points
      l.rows.length = length
      if (forward && delta.trailing) l.rows[length - 1] = ''
    }
    for (const [i, old, next] of delta.changes) {
      if (i >= length) continue
      const value = forward ? next : old
      l.rows[i] = value
      l.points[2 * i] = +field(value, '2') || 0
      l.points[2 * i + 1] = +field(value, '3') || 0
    }
    refresh()
  }
  async function edit(changes, added = 0) {
    if (!changes.length) return
    if (l.rows.length + added > 300002) throw Error('Too many records')
    const delta = {
      before: l.rows.length,
      after: l.rows.length + added,
      changes,
      trailing: l.rows.at(-1) === '',
    }
    const candidate = ';' + changes.map((x) => x[2]).join(';')
    await codec('unpack', new TextEncoder().encode(candidate))
    if (disposed || delta.before !== l.rows.length || changes.some(([i, old]) => l.rows[i] !== old))
      throw Error('Selection changed. Retry the edit.')
    if (added) selected = new Set(changes.map((x) => x[0]))
    undo.push(delta)
    if (undo.length > 60) undo.shift()
    redo = []
    apply(delta, true)
  }
  function add(rows) {
    const offset = l.rows.length - (l.rows.at(-1) === '' ? 1 : 0)
    return edit(
      rows.map((value, i) => [offset + i, l.rows[offset + i], value]),
      rows.length,
    )
  }
  function change(key, value) {
    if (!/^(?:\d+|k\w+)$/.test(key) || /[,;]/.test(value))
      throw Error('Use a property key and a single value')
    return edit([...selected].map((i) => [i, l.rows[i], patch(l.rows[i], key, value)]))
  }
  function inspectSelection() {
    props.replaceChildren()
    if (!selected.size) {
      msg(props, 'Select a point to inspect its properties, or browse objects to place one.')
      return
    }
    const i = [...selected][0],
      s = l.rows[i],
      id = field(s, '1')
    el(
      props,
      'h3',
      (custom.get(id)?.name || names[id] || defs[id]?.frame || 'Object') +
        '  #' +
        id +
        ' · Record ' +
        (i + 1),
    )
    const controls = row(props)
    const key = input(controls, 'Property number', '57')
    const value = input(controls, 'Apply to selection', field(s, '57'))
    key.oninput = () => (value.value = field(s, key.value))
    button(controls, 'Apply', () => change(key.value, value.value), 'primary')
    const pairs = s.split(','),
      r = row(props)
    for (let j = 0; j < pairs.length - 1; j += 2) {
      const k = pairs[j]
      button(r, (labels[k] || 'Raw ' + k) + ' · ' + pairs[j + 1].slice(0, 40), () => {
        key.value = k
        value.value = field(s, k)
      })
    }
    if (custom.has(id)) msg(props, JSON.stringify(custom.get(id).properties || {}))
    const raw = el(props, 'textarea')
    raw.rows = 3
    raw.value = s
    button(props, 'Replace first record', () => {
      if (!raw.value || raw.value.includes(';')) throw Error('Expected one record')
      return edit([[i, l.rows[i], raw.value]])
    })
  }
  button(tools, 'Fit', fit)
  button(tools, '−', () => {
    zoom = Math.max(1e-6, zoom / 1.5)
    schedule()
  })
  button(tools, '+', () => {
    zoom = Math.min(6, zoom * 1.5)
    schedule()
  })
  button(tools, 'Undo', () => {
    if (undo.length) {
      const d = undo.pop()
      redo.push(d)
      apply(d, false)
    }
  })
  button(tools, 'Redo', () => {
    if (redo.length) {
      const d = redo.pop()
      undo.push(d)
      apply(d, true)
    }
  })
  button(tools, 'Copy', () => {
    clipboard = [...selected].map((i) => l.rows[i])
    note(clipboard.length + ' copied')
  })
  button(tools, 'Paste', () => add(clipboard.map((s) => patch(s, '2', String(+field(s, '2') + 30)))))
  button(tools, 'Delete', () => edit([...selected].map((i) => [i, l.rows[i], ''])))
  const snap = select(tools, [
    ['30', 'Snap 30'],
    ['15', 'Snap 15'],
    ['1', 'Free placement'],
  ])
  const filter = row(catalog)
  const query = input(filter, 'Search ID or name', '', () => browse())
  const category = select(
    filter,
    [['', 'All categories'], ...[...new Set(entries.map((x) => x.category))].map((c) => [c, c])],
    () => browse(),
  )
  const choices = row(catalog)
  function browse(page = 0) {
    choices.replaceChildren()
    const hits = entries.filter(
      (x) =>
        (!category.value || x.category === category.value) &&
        (x.id + ' ' + x.name).toLowerCase().includes(query.value.toLowerCase()),
    )
    for (const entry of hits.slice(page * 12, page * 12 + 12)) {
      button(choices, entry.id + ' · ' + entry.name, () => {
        const grid = +snap.value,
          round = (x) => Math.round(x / grid) * grid
        return add(['1,' + entry.id + ',2,' + round(cx) + ',3,' + round(cy)])
      })
    }
    if (page) button(choices, 'Previous', () => browse(page - 1))
    if (hits.length > (page + 1) * 12) button(choices, 'Next', () => browse(page + 1))
  }
  msg(catalog, 'Choose an object to place it at the viewport center.')
  const find = details(box, 'Find triggers, groups & layers')
  const search = row(find)
  const kind = select(search, [
    ['trigger', 'Trigger ID'],
    ['1', 'Object ID'],
    ['57', 'Group'],
    ['51', 'Target group'],
    ['20', 'Layer'],
    ['61', 'Layer 2'],
    ['record', 'Record number'],
  ])
  const term = input(search, 'Value (blank for all triggers)')
  const matches = el(find, 'div')
  button(search, 'Find', () => {
    const key = kind.value,
      value = term.value.trim()
    const hits = []
    l.rows.forEach((s, i) => {
      if (!s) return
      if (key === 'trigger') {
        const id = field(s, '1')
        if (defs[id]?.type === 'trigger' && (!value || value === id)) hits.push(i)
      } else if (
        key === 'record' ? String(i + 1) === value : value && field(s, key).split('.').includes(value)
      )
        hits.push(i)
    })
    function render(start) {
      matches.replaceChildren()
      msg(matches, hits.length + ' matches')
      const r = row(matches)
      for (const i of hits.slice(start, start + 10)) {
        button(r, '#' + (i + 1) + ' · ID ' + field(l.rows[i], '1'), () => {
          selected = new Set([i])
          cx = xs(i)
          cy = ys(i)
          zoom = Math.max(zoom, 0.5)
          inspectSelection()
          schedule()
        })
      }
      if (start) button(r, 'Previous', () => render(start - 10))
      if (hits.length > start + 10) button(r, 'Next', () => render(start + 10))
    }
    render(0)
  })
  browse()
  timeline.oninput = () => {
    cx = +timeline.value
    schedule()
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoom = Math.min(6, Math.max(0.000001, zoom * (e.deltaY > 0 ? 0.8 : 1.25)))
    schedule()
  }
  let drag
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, cx, cy }
  }
  canvas.onpointermove = (e) => {
    if (!drag) return
    cx = drag.cx - (e.clientX - drag.x) / zoom
    cy = drag.cy + (e.clientY - drag.y) / zoom
    schedule()
  }
  canvas.onpointercancel = () => (drag = null)
  canvas.onpointerup = (e) => {
    if (!drag) return
    const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y)
    drag = null
    if (moved > 4) return
    let best = Math.max(10, zoom * 20),
      hit
    for (const i of sorted) {
      const dist = Math.hypot(
        (xs(i) - cx) * zoom + width() / 2 - e.offsetX,
        (cy - ys(i)) * zoom + height() / 2 - e.offsetY,
      )
      if (dist < best) {
        best = dist
        hit = i
      }
    }
    if (!e.shiftKey) selected.clear()
    if (hit != null) {
      if (selected.has(hit)) selected.delete(hit)
      else selected.add(hit)
    }
    inspectSelection()
    schedule()
  }
  index()
  inspectSelection()
  const observer = new ResizeObserver(schedule)
  observer.observe(canvas)
  requestAnimationFrame(() => {
    if (!disposed) fit()
  })
  return () => {
    disposed = true
    observer.disconnect()
    cancelAnimationFrame(raf)
    for (const img of images.values()) img.onload = null
  }
}
