import { publicData } from './levels.mjs?v=3'
import { sheet, input, row, el, button, readLocal } from './controls.mjs?v=3'

function songID(id) {
  if (!/^[1-9]\d{0,6}$/.test(String(id))) throw Error('Enter a numeric Newgrounds song ID.')
  return String(id)
}
export async function songInfo(id) {
  const song = songID(id)
  const raw = await publicData('/getGJSongInfo.php', { songID: song })
  const pieces = raw.split('~|~')
  const data = new Map()
  for (let i = 0; i + 1 < pieces.length; i += 2) data.set(pieces[i], pieces[i+1])
  if (data.get('1') !== song || !data.get('2') || !data.get('4')) throw Error('Invalid song response.')
  const url = new URL(decodeURIComponent(data.get('10') || 'about:blank'))
  if (url.origin !== 'https://audio.ngfiles.com' || url.username || url.password ||
      !new RegExp('^/\\d+/' + song + '(?:_|\\.)').test(url.pathname) || !url.pathname.endsWith('.mp3'))
    throw Error('No permitted Newgrounds download was returned for this song.')
  return { id: song, name: data.get('2'), artist: data.get('4'), sizeMB: +data.get('5'), url: url.href }
}
export async function saveSong(id, signal) {
  const track = await songInfo(id)
  if (track.sizeMB > 32) throw Error('Song exceeds the 32 MiB limit.')
  const timeout = AbortSignal.timeout(150000)
  const response = await window.fetchSongById(track.id, {
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : signal || timeout,
  }, track.url)
  if (!response.ok || !response.body || !/^(audio\/|application\/octet-stream)/i.test(response.headers.get('content-type') || ''))
    throw Error('Audio unavailable. Check the companion and try again.')
  const reader = response.body.getReader()
  const parts = []
  let total = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > 32 * 1024 * 1024) {
      await reader.cancel()
      throw Error('Song exceeds the 32 MiB limit.')
    }
    parts.push(value)
  }
  if (total < 256) throw Error('Empty song')
  const bytes = await new Blob(parts).arrayBuffer()
  const head = new Uint8Array(bytes, 0, 3)
  if (!(head[0] === 255 && (head[1] & 224) === 224) && String.fromCharCode(...head) !== 'ID3')
    throw Error('Song is not an MP3.')
  signal?.throwIfAborted()
  await window.SongDB.save(track.id, bytes)
  localStorage.setItem('wd.track.' + track.id, JSON.stringify(track))
  return track
}
export function music(scene, editor = false) {
  const p = sheet(scene, 'Newgrounds')
  const form = row(p.inner)
  const id = input(form, 'Song ID', editor && scene._editorPendingSongId > 0 ? scene._editorPendingSongId : '')
  id.inputMode = 'numeric'
  const body = el(p.inner, 'div')
  const saved = el(p.inner, 'div')
  let audio, url, current = 0, active
  function clear() {
    active?.abort()
    audio?.pause()
    if (url) URL.revokeObjectURL(url)
    url = audio = null
    body.replaceChildren()
  }
  p.dispose = () => { current++; clear() }
  async function view(track) {
    const number = ++current
    clear()
    id.value = track.id
    el(body, 'h3', track.name)
    el(body, 'p', track.artist + ' • ' + track.sizeMB + ' MB')
    const actions = row(body)
    const bytes = await window.SongDB.load(track.id)
    if (current !== number) return
    if (bytes) {
      audio = el(body, 'audio')
      audio.controls = true
      audio.src = url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }))
      if (editor) button(actions, 'Use song', () => {
        scene._setEditorSongDraft(+track.id, track.name)
        window._onlineSongTitle = track.name
        window._onlineSongArtist = track.artist
        window._onlineSongBuffer = bytes
        window._onlineSongKey = 'ng_song_' + track.id
        p.close()
      })
      button(actions, 'Remove download', async () => {
        await window.SongDB.delete(track.id)
        localStorage.removeItem('wd.track.' + track.id)
        if (current === number) { library(); await view(track) }
      })
    } else {
      button(actions, 'Download', async () => {
        const controller = active = new AbortController()
        p.status.textContent = 'Downloading audio…'
        try {
          await saveSong(track.id, controller.signal)
          if (number === current) { library(); await view(track) }
        } catch (err) {
          if (!controller.signal.aborted && number === current) p.status.textContent = err.message
        }
      })
    }
    p.status.textContent = bytes ? 'Saved on this device.' : 'Available for Geometry Dash.'
  }
  const find = button(form, 'Look up', async () => {
    const number = ++current
    clear()
    p.status.textContent = 'Checking Newgrounds song…'
    try {
      const track = await songInfo(id.value.trim())
      if (number === current) await view(track)
    } catch (e) {
      if (number === current) p.status.textContent = e.message + ' Check the ID and companion connection.'
    }
  })
  id.onkeydown = (e) => { if (e.key === 'Enter') find.click() }
  function library() {
    saved.replaceChildren()
    const tracks = Object.keys(localStorage)
      .filter((key) => key.startsWith('wd.track.'))
      .map((key) => readLocal(key, null))
      .filter((t) => t?.name && t.id)
    if (tracks.length) el(saved, 'h3', 'On this device')
    for (const t of tracks) button(saved, t.name, () => view(t))
  }
  library()
  el(p.inner, 'small', 'Look up game-approved Newgrounds songs by ID. Connect the local companion if the song service is unavailable.')
  button(p.footer, 'Companion', () => window.WD.geode(scene))
}
