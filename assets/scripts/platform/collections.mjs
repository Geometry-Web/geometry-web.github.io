import { lettering } from './lettering.mjs'
import { el, row, button, sheet, input, readLocal } from './controls.mjs?v=3'
import { publicData } from './levels.mjs?v=4'

function rgb(value) {
  const parts = value?.split(',').map(Number)
  return parts?.length === 3 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
    ? parts : null
}

export function collectionDetails(info, kind) {
  if (kind === 'mapPacks') return {
    stars: +info[4], coins: +info[5], difficulty: +info[6],
    titleColor: rgb(info[7]), barColor: rgb(info[8]),
  }
  if (kind !== 'lists') return {}
  let description = ''
  if (info[3]) {
    try {
      const data = atob(info[3].replace(/-/g, '+').replace(/_/g, '/'))
      description = new TextDecoder().decode(Uint8Array.from(data, c => c.charCodeAt(0)))
    } catch { /* The remaining list data can still be shown. */ }
  }
  return {
    description, difficulty: +info[7], rated: +info[19] > 0,
    downloads: +info[10], likes: +info[14], diamonds: +info[55], required: +info[56],
  }
}

export function showCollections(scene, kind, title, route, parse, page = 0, filter = '') {
  const lists = kind === 'lists'
  const panel = sheet(scene, title)
  const { root, inner } = panel
  const stage = el(root, 'div', null, 'wd-books ' + kind)
  const art = new Map()
  function sprite(parent, name, cls, atlas = 'GJ_GameSheet03') {
    if (!art.has(name)) art.set(name, scene.textures.getBase64(atlas, name + '_001.png'))
    const img = el(parent, 'img', null, cls)
    img.alt = ''
    img.draggable = false
    img.src = art.get(name)
    return img
  }
  function control(parent, label, cls, frame, fn, atlas) {
    const b = button(parent, '', fn, cls)
    b.setAttribute('aria-label', label)
    b.title = label
    if (frame) sprite(b, frame, '', atlas)
    return b
  }
  function caption(parent, text, cls, font, tint) {
    const label = el(parent, 'span', null, cls)
    lettering(scene, label, text, font, tint)
    return label
  }
  let serial = 0, pages = 1
  const close = () => {
    if (!stage.hidden) return panel.close()
    root.classList.add('wd-books-open')
    stage.hidden = false
    inner.replaceChildren()
    root.focus({preventScroll:true})
  }
  const popup = heading => {
    stage.hidden = true
    root.classList.remove('wd-books-open')
    inner.replaceChildren()
    el(inner, 'h3', heading)
    root.focus({preventScroll:true})
  }
  root.querySelector('header button').onclick = close
  root.oncancel = event => { event.preventDefault(); close() }
  root.classList.add('wd-books-open')
  root.setAttribute('aria-label', title)
  root.focus({preventScroll:true})
  const list = el(stage, 'div', null, 'wd-pages')
  const stat = el(stage, 'div', null, 'wd-books-stat')
  const notice = el(stage, 'output', null, 'wd-books-note')
  sprite(stage, 'GJ_sideArt', 'bottomLeft')
  sprite(stage, 'GJ_sideArt', 'bottomRight')
  for (const [name, cls] of [['side','left'],['side','right'],['top','top'],['bottom','bottom']])
    sprite(stage, 'GJ_table_' + name, cls, 'GJ_WebSheet')
  if (lists) sprite(stage, 'topListsLabel', 'heading')
  else caption(stage, title, 'heading')
  control(stage, 'Back', 'back', 'GJ_arrow_01', close)
  const prev = control(stage, 'Previous page', 'prev', 'GJ_arrow_03', () => load(page - 1))
  const next = control(stage, 'Next page', 'next', 'GJ_arrow_03', () => load(page + 1))
  control(stage, 'Refresh', 'refresh', 'GJ_updateBtn', () => load(page, true))
  control(stage, title + ' information', 'help', 'GJ_infoIcon', () => {
    popup('Progress')
    el(inner, 'p', lists ? 'The bar tracks the levels required for the diamond reward. The check mark counts all levels completed.'
      : 'Each bar counts completed levels in the pack. Stars and coins show the reward listed by the game server.')
    el(inner, 'p', 'Progress uses this browser’s completed online levels.')
  })
  const pageButton = control(stage, 'Go to page', 'jump', '', () => {
    popup('Choose a page')
    const field = input(inner, 'Page 1 to ' + pages, String(page + 1), 'number')
    field.required = true
    field.min = 1
    field.max = pages
    const go = button(inner, 'Go', () => {
      if (!field.reportValidity()) return
      const n = +field.value
      close()
      load(n - 1)
    })
    field.onkeydown = e => { if (e.key === 'Enter') go.click() }
    field.focus()
  })
  if (lists) control(stage, 'Search lists', 'search', 'GJ_searchIcon', () => {
    popup('Search lists')
    const field = input(inner, 'List name or ID', filter)
    const actions = row(inner)
    function search(value) {
      filter = value
      close()
      load(0)
    }
    button(actions, 'Search', () => search(field.value.trim()))
    button(actions, 'Top Lists', () => search(''))
    field.onkeydown = e => { if (e.key === 'Enter') search(field.value.trim()) }
    field.focus()
    field.select()
  }, 'GJ_GameSheet04')
  root.addEventListener('keydown', e => {
    if (stage.hidden || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowRight' || e.code === 'KeyD') { if (!next.hidden) next.click() }
    if (e.key === 'ArrowLeft' || e.code === 'KeyA') { if (!prev.hidden) prev.click() }
  })
  function view(entry, start) {
    const ids = entry.ids.slice(start, start + 10)
    panel.close()
    scene._openOnlineLevelsScene({ type: 10, str: ids.join(',') }, () => scene._closeCreatorMenu(true),
      () => {
        scene._openCreatorMenu()
        showCollections(scene, kind, title, route, parse, page, filter)
      })
  }
  function open(entry) {
    if (entry.ids.length <= 10) return view(entry, 0)
    popup(entry.name)
    const ranges = row(inner)
    for (let i = 0; i < entry.ids.length; i += 10)
      button(ranges, 'Levels ' + (i + 1) + '–' + Math.min(i + 10, entry.ids.length), () => view(entry, i))
  }
  function draw(entry, completed) {
    const card = el(list, 'article')
    const n = entry.ids.filter(id => completed.has('online_' + id)).length
    let diff = entry.difficulty
    // Lists number the three lower demon faces differently from map packs.
    if (lists) diff = ({6:7,7:8,8:6})[diff] ?? diff
    const id = diff === 0 ? 'auto' : diff >= 1 && diff <= 10 ? String(diff).padStart(2,'0') : '00'
    const face = sprite(card, 'difficulty_' + id + '_btn', 'face')
    face.alt = ['N/A','Easy','Normal','Hard','Harder','Insane','Hard Demon','Easy Demon','Medium Demon','Insane Demon','Extreme Demon'][+id] || 'Auto'
    if (entry.rated) face.classList.add('rated')
    const line = el(card, 'div', null, 'title')
    caption(line, entry.name, 'name', 'bigFont', entry.titleColor)
    const goal = entry.required > 0 ? entry.required : entry.ids.length
    const gauge = el(card, 'div', null, 'meter')
    gauge.setAttribute('aria-label', n + ' levels completed, target ' + goal)
    const fill = el(gauge, 'div')
    fill.style.width = (Math.min(n / goal, 1) * 100) + '%'
    if (entry.barColor) fill.style.background = 'rgb(' + entry.barColor.join(',') + ')'
    caption(gauge, Math.min(n, goal) + '/' + goal)
    const stats = el(card, 'div', null, 'stats')
    if (lists) {
      control(line, entry.name + ' information', 'info', 'GJ_infoIcon', () => {
        popup(entry.name)
        el(inner, 'p', 'By ' + entry.author + ' • List ID ' + entry.id)
        if (entry.description) el(inner, 'p', entry.description)
        el(inner, 'p', n + ' of ' + entry.ids.length + ' completed')
        button(inner, 'View', () => open(entry))
      })
      caption(card, 'By ' + entry.author, 'author', 'goldFont')
      if (entry.diamonds > 0) {
        const reward = el(card, 'div', null, 'reward')
        caption(reward, entry.diamonds)
        sprite(reward, 'GJ_diamondsIcon')
        sprite(gauge, 'GJ_diamondsIcon')
      }
      for (const [icon, value] of [['downloads',entry.downloads], [entry.likes < 0 ? 'dislikes' : 'likes',entry.likes]]) {
        if (!Number.isFinite(value)) continue
        sprite(stats, 'GJ_' + icon + 'Icon')
        caption(stats, scene._formatStatCount(Math.abs(value)))
      }
      sprite(stats, 'GJ_completesIcon')
      caption(stats, n + '/' + entry.ids.length)
    } else {
      for (const [icon, value] of [['stars',entry.stars],['coins',entry.coins]]) {
        if (!Number.isFinite(value)) continue
        caption(stats, value)
        sprite(stats, 'GJ_' + icon + 'Icon')
      }
    }
    const viewBtn = control(card, 'View ' + entry.name, 'view', '', () => open(entry))
    caption(viewBtn, 'View')
  }
  async function load(index, refresh = false) {
    const request = ++serial
    root.focus({preventScroll:true})
    page = index
    pageButton.replaceChildren()
    caption(pageButton, page + 1)
    prev.hidden = next.hidden = true
    list.replaceChildren()
    list.scrollTop = 0
    stat.replaceChildren()
    notice.textContent = ''
    const pending = el(list, 'p', 'Loading…')
    const meta = {}
    try {
      const params = lists ? { type: filter ? 0 : 6, str: filter, page } : { page }
      const text = await publicData('/' + route + '.php', params, refresh, meta)
      if (!root.open || serial !== request) return
      const {data,count:remoteCount} = parse(text, kind)
      const count = meta.available ?? remoteCount
      const completed = new Set(readLocal('gd_completedSet'))
      pending.remove()
      if (!data.length) el(list, 'p', 'No results found.')
      for (const entry of data) draw(entry, completed)
      pages = Math.max(1, Math.ceil(count / 10))
      caption(stat, (page * 10 + 1) + ' to ' + (page * 10 + data.length) + ' of ' + count, '', 'goldFont')
      if (meta.saved) notice.textContent = meta.message
      next.hidden = page + 1 >= pages
    } catch (err) {
      if (!root.open || serial !== request) return
      list.replaceChildren()
      el(list, 'p', err.message)
    }
    prev.hidden = page === 0
  }
  load(page)
}
