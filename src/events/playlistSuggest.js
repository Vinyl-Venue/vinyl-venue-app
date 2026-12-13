// Turns guest picks into a ranked request list and a suggested playlist.
// Everything here is plain data in, plain data out so it is easy to test.

export function decadeOf(year) {
  const y = Number(year)
  if (!y) return null
  return Math.floor(y / 10) * 10
}

function albumYear(a) {
  return Number(a.pressing_year) || Number(a.year) || 0
}

function normKey(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function pickAlbumKey(p) {
  return p.album_id != null ? `id:${p.album_id}` : `t:${normKey(p.album_title)}|${normKey(p.album_artist)}`
}

function pickKind(p) {
  if (p.kind === 'side' || p.kind === 'song' || p.kind === 'album') return p.kind
  return p.track_title ? 'song' : 'album'
}

// Picks are rows from event_picks: kind 'album' (whole album), 'side' (one side, letter in `side`) or 'song'.
export function tallyPicks(picks, guestsById) {
  const albums = new Map()
  const songs = new Map()
  const sides = new Map()
  for (const p of picks) {
    const guest = guestsById.get(p.guest_id)
    const guestName = guest ? guest.guest_name : 'Guest'
    const key = pickAlbumKey(p)
    const kind = pickKind(p)
    if (kind === 'side') {
      const sk = `${key}|side|${String(p.side || '').toUpperCase()}`
      const row = sides.get(sk) || {
        key: sk, albumKey: key, albumId: p.album_id, side: String(p.side || '').toUpperCase(),
        albumTitle: p.album_title, artist: p.album_artist, imageUrl: p.image_url, votes: 0, guests: [], first: p.created_at
      }
      row.votes += 1
      row.guests.push(guestName)
      sides.set(sk, row)
    } else if (kind === 'song') {
      const sk = `${key}|${normKey(p.track_title)}`
      const row = songs.get(sk) || {
        key: sk, albumKey: key, albumId: p.album_id, title: p.track_title,
        albumTitle: p.album_title, artist: p.album_artist, imageUrl: p.image_url, votes: 0, guests: [], first: p.created_at
      }
      row.votes += 1
      row.guests.push(guestName)
      songs.set(sk, row)
    } else {
      const row = albums.get(key) || {
        key, albumId: p.album_id, title: p.album_title, artist: p.album_artist,
        imageUrl: p.image_url, votes: 0, guests: [], first: p.created_at
      }
      row.votes += 1
      row.guests.push(guestName)
      albums.set(key, row)
    }
  }
  const byVotes = (a, b) => b.votes - a.votes || String(a.first).localeCompare(String(b.first))
  return {
    albums: [...albums.values()].sort(byVotes),
    sides: [...sides.values()].sort(byVotes),
    songs: [...songs.values()].sort(byVotes)
  }
}

// What the room has in common: top genres and decades across everything requested.
export function crowdProfile(requestedAlbums, shelfById) {
  const genres = new Map()
  const decades = new Map()
  for (const r of requestedAlbums) {
    const a = r.albumId != null ? shelfById.get(r.albumId) : null
    if (!a) continue
    const w = r.votes
    if (a.genre) genres.set(a.genre, (genres.get(a.genre) || 0) + w)
    const d = decadeOf(albumYear(a))
    if (d) decades.set(d, (decades.get(d) || 0) + w)
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, weight: v }))
  return { genres: top(genres), decades: top(decades) }
}

// Albums from the host's shelf nobody asked for, ranked by how close they are to what guests did ask for.
// Each suggestion carries a plain-English reason.
export function suggestMore(requestedAlbums, requestedSongs, shelf, limit = 8, requestedSides = []) {
  if (!requestedAlbums.length && !requestedSongs.length && !requestedSides.length) return []
  const shelfById = new Map(shelf.map((a) => [a.id, a]))
  const picked = new Set(requestedAlbums.map((r) => r.albumId).filter((x) => x != null))
  for (const s of requestedSongs) if (s.albumId != null) picked.add(s.albumId)
  for (const s of requestedSides) if (s.albumId != null) picked.add(s.albumId)

  // Treat every requested song as half a vote for its album so song-only guests still shape suggestions.
  const seeds = new Map()
  for (const r of requestedAlbums) if (r.albumId != null) seeds.set(r.albumId, (seeds.get(r.albumId) || 0) + r.votes)
  for (const s of requestedSongs) if (s.albumId != null) seeds.set(s.albumId, (seeds.get(s.albumId) || 0) + s.votes * 0.5)
  // A requested side counts for three quarters of a vote for its album.
  for (const s of requestedSides) if (s.albumId != null) seeds.set(s.albumId, (seeds.get(s.albumId) || 0) + s.votes * 0.75)

  const out = []
  for (const cand of shelf) {
    if (picked.has(cand.id)) continue
    let score = 0
    let best = { weight: 0, reason: '' }
    for (const [seedId, votes] of seeds) {
      const seed = shelfById.get(seedId)
      if (!seed) continue
      let s = 0
      let reason = ''
      if (cand.artist && seed.artist && normKey(cand.artist) === normKey(seed.artist)) {
        s += 4
        reason = `Same artist as ${seed.title}`
      }
      if (cand.genre && seed.genre && cand.genre === seed.genre) {
        s += 2
        if (!reason) reason = `${cand.genre}, like ${seed.title}`
      }
      if (cand.subgenre && seed.subgenre && cand.subgenre === seed.subgenre) s += 1.5
      const dc = decadeOf(albumYear(cand))
      const ds = decadeOf(albumYear(seed))
      if (dc && ds) {
        const gap = Math.abs(dc - ds)
        if (gap === 0) {
          s += 1.5
          if (!reason) reason = `Same decade as ${seed.title}`
        } else if (gap === 10) s += 0.5
      }
      const weighted = s * (1 + Math.log2(1 + votes))
      score += weighted
      if (weighted > best.weight) best = { weight: weighted, reason }
    }
    if (score > 0) out.push({ album: cand, score, reason: best.reason || 'Fits the mood of the requests' })
  }
  out.sort((a, b) => b.score - a.score)
  return out.slice(0, limit)
}

// Order the night: crowd favourites first, then a gentle walk through the decades so it flows.
export function runningOrder(requestedAlbums, shelfById, requestedSides = []) {
  // A side is a record to pull too, so it sits in the order beside whole albums, tagged with its side.
  const all = [
    ...requestedAlbums,
    ...requestedSides.map((s) => ({ ...s, title: s.albumTitle, sideLabel: `Side ${s.side}` }))
  ]
  const favourites = all.filter((r) => r.votes >= 2)
  const rest = all.filter((r) => r.votes < 2)
  const byYear = (a, b) => {
    const ya = a.albumId != null && shelfById.get(a.albumId) ? albumYear(shelfById.get(a.albumId)) : 9999
    const yb = b.albumId != null && shelfById.get(b.albumId) ? albumYear(shelfById.get(b.albumId)) : 9999
    return ya - yb
  }
  return { opener: [...favourites].sort((a, b) => b.votes - a.votes), flow: [...rest].sort(byYear) }
}

export function spotifySearchUrl(artist, title) {
  return `https://open.spotify.com/search/${encodeURIComponent(`${artist} ${title}`.trim())}`
}

export function appleMusicSearchUrl(artist, title) {
  return `https://music.apple.com/us/search?term=${encodeURIComponent(`${artist} ${title}`.trim())}`
}

// Plain text version for pasting into Notes, a text, or a Spotify/Apple playlist importer.
export function playlistAsText({ title, tally, shelfById, suggestions }) {
  const lines = [`${title} — requests`, '']
  if (tally.songs.length) {
    lines.push('Requested songs')
    tally.songs.forEach((s, i) => lines.push(`${i + 1}. ${s.artist} - ${s.title}${s.votes > 1 ? ` (${s.votes} requests)` : ''}`))
    lines.push('')
  }
  if (tally.sides && tally.sides.length) {
    lines.push('Requested sides')
    tally.sides.forEach((s, i) => {
      lines.push(`${i + 1}. ${s.artist} - ${s.albumTitle}, Side ${s.side}${s.votes > 1 ? ` (${s.votes} requests)` : ''}`)
      const shelf = s.albumId != null ? shelfById.get(s.albumId) : null
      if (shelf && Array.isArray(shelf.tracklist)) {
        shelf.tracklist
          .filter((t) => String(t.position || '').trim().toUpperCase().startsWith(s.side))
          .forEach((t) => lines.push(`  ${t.position ? `${t.position} ` : ''}${t.title}`))
      }
    })
    lines.push('')
  }
  if (tally.albums.length) {
    lines.push('Requested albums')
    tally.albums.forEach((a, i) => lines.push(`${i + 1}. ${a.artist} - ${a.title}${a.votes > 1 ? ` (${a.votes} requests)` : ''}`))
    lines.push('')
    const withTracks = tally.albums
      .map((a) => ({ a, shelf: a.albumId != null ? shelfById.get(a.albumId) : null }))
      .filter((x) => x.shelf && Array.isArray(x.shelf.tracklist) && x.shelf.tracklist.length)
    if (withTracks.length) {
      lines.push('Tracks from requested albums')
      for (const { a, shelf } of withTracks) {
        lines.push(`${a.artist} - ${a.title}`)
        shelf.tracklist.forEach((t) => lines.push(`  ${t.position ? `${t.position} ` : ''}${t.title}`))
      }
      lines.push('')
    }
  }
  if (suggestions && suggestions.length) {
    lines.push('Suggested additions from the shelf')
    suggestions.forEach((s) => lines.push(`- ${s.album.artist} - ${s.album.title} (${s.reason})`))
  }
  return lines.join('\n').trim()
}
