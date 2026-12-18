// Optional read-only metadata fallback for a static host. Only send public
// level queries, never the game's POST body, secrets or account information.
const modes = new Map([
  [1,'mostdownloaded'], [2,'mostliked'], [3,'trending'], [4,'recent'],
  [6,'featured'], [7,'magic'], [11,'awarded'],
])
const filters = new Map([
  ['diff','diff'], ['len','length'], ['demonFilter','demonFilter'],
  ['star','starred'], ['noStar','noStar'], ['featured','featured'], ['epic','epic'], ['coins','coins'],
])
const transport = new Set(['gameVersion','binaryVersion','secret','str','page','type'])
const grades = ['na','easy','normal','hard','harder','insane']
const lengths = ['tiny','short','medium','long','xl']
const demons = new Map([['easy demon',3],['medium demon',4],['hard demon',0],
  ['insane demon',5],['extreme demon',6]])
const id = value => /^[1-9]\d{0,9}$/.test(String(value))
const safe = value => String(value ?? '').replace(/[:#|~\x00-\x1f]/g, ' ').trim()
const integer = value => Number.isSafeInteger(+value) ? +value : 0

function requestURL(query) {
  const mode = Number(query.get('type') || 0)
  const term = (query.get('str') || '').trim()
  const page = Number(query.get('page') || 0)
  if (!Number.isSafeInteger(page) || page < 0 || term.length > 256 || /^\.{1,2}$/.test(term)) return
  if (mode !== 0 && mode !== 10 && !modes.has(mode)) return
  if (mode === 10 && !term.split(',').every(id)) return
  const url = new URL('https://gdbrowser.com/api/search/' + (encodeURIComponent(term) || '*'))
  if (mode === 10) url.searchParams.set('list', '1')
  if (modes.has(mode)) url.searchParams.set('type', modes.get(mode))
  if (page || mode) url.searchParams.set('page', page)
  for (const [key,value] of query) {
    if (!value || transport.has(key)) continue
    if (!filters.has(key) || !/^-?\d+(?:,-?\d+)*$/.test(value)) return
    if (value !== '0' || key === 'len') url.searchParams.set(filters.get(key),value)
  }
  return url
}

// Preserve the existing level-list wire format and separators. A result
// without playable object data must never count as a successful download.
export async function browserSearch(query, signal) {
  const url = requestURL(query)
  if (!url) return
  const response = await fetch(url, {signal, credentials:'omit', referrerPolicy:'no-referrer'})
  if (!response.ok) return
  const rows = await response.json()
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) return
  const term = (query.get('str') || '').trim()
  const requested = query.get('type') === '10' ? term.split(',') : id(term) ? [term] : null
  const users = new Set(), songs = new Set(), records = new Map()
  for (const row of rows) {
    if (!row || !id(row.id) || !safe(row.name) || !id(row.playerID) ||
        (requested && !requested.includes(String(row.id)))) continue
    const diff = String(row.difficulty).toLowerCase()
    const demon = demons.has(diff) || diff === 'demon'
    const length = row.platformer ? 5 : lengths.indexOf(String(row.length).toLowerCase())
    const song = id(row.customSong) ? row.customSong : 0
    const fields = {
      1:row.id, 2:safe(row.name), 5:integer(row.version), 6:row.playerID,
      9:demon ? 50 : Math.max(0,grades.indexOf(diff))*10, 10:integer(row.downloads),
      12:integer(row.officialSong), 13:Math.round((Number(row.gameVersion)||0)*10),
      14:row.disliked ? -Math.abs(integer(row.likes)) : integer(row.likes),
      15:length, 17:+demon, 18:integer(row.stars), 19:integer(row.featuredPosition) || +!!row.featured,
      25:+(diff==='auto'), 35:song, 37:integer(row.coins), 38:+!!row.verifiedCoins,
      42:integer(row.epicValue), 43:demons.get(diff) ?? 0, 45:integer(row.objects),
    }
    if (row.description) {
      const bytes = new TextEncoder().encode(String(row.description).slice(0,4096))
      fields[3] = btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_')
    }
    records.set(String(row.id),Object.entries(fields).flat().join(':'))
    if (row.author) users.add([row.playerID,safe(row.author),integer(row.accountID)].join(':'))
    if (song && row.songName) songs.add([1,song,2,safe(row.songName),4,safe(row.songAuthor)].join('~|~'))
  }
  if (!records.size) return
  const ordered = requested ? [...new Set(requested)].map(key=>records.get(key)).filter(Boolean) : [...records.values()]
  const offset = Number(query.get('page') || 0)*10
  const total = requested ? ordered.length : Math.max(offset + ordered.length,integer(rows[0]?.results))
  return [ordered.join('|'), [...users].join('|'), [...songs].join('~:~'), [total,offset,10].join(':')].join('#')
}
