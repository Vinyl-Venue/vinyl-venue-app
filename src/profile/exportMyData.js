import { supabase } from '../supabaseClient'
import { PROFILE_COLS } from '../profileCols'

// "Download my data": everything a person has put on Vinyl Venue, as spreadsheet files (CSV) inside one
// ZIP. Read straight from the database, so it covers every album and every field, not just what the
// shelf has loaded. The files open in Excel, Numbers and Google Sheets.

const PAGE = 1000

async function fetchAll(table, build) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(supabase.from(table).select('*')).range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

function cell(v) {
  if (v === null || v === undefined) return ''
  if (Array.isArray(v)) return v.join('; ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
function csvEscape(v) {
  const s = cell(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
// A leading byte-order mark makes Excel read accented names correctly.
function toCsv(headers, rows) {
  return '﻿' + [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n')
}

const tracklistText = (t) => (Array.isArray(t) ? t.map((x) => `${x.position ? x.position + ' ' : ''}${x.title || ''}${x.duration ? ` (${x.duration})` : ''}`).join(' | ') : '')
const creditsText = (c) => (Array.isArray(c) ? c.map((x) => (x.role ? `${x.name} - ${x.role}` : x.name)).join(' | ') : '')

function albumsCsv(albums, listingByAlbum) {
  const headers = ['id', 'title', 'artist', 'year', 'genre', 'subgenre', 'on_shelf', 'label', 'catalog_number', 'pressing_country', 'pressing_year', 'format', 'vinyl_color', 'edition',
    'copy_number', 'edition_size', 'matrix_number', 'deadwax', 'barcode', 'sleeve_condition', 'media_condition', 'special_tags', 'notes', 'pressing_status',
    'discogs_release_id', 'discogs_master_id', 'discogs_styles', 'discogs_have', 'discogs_want', 'cover_image_url', 'listing_status', 'listing_price', 'tracklist', 'credits', 'added_on', 'copy_id']
  const rows = albums.map((a) => {
    const l = listingByAlbum.get(a.id)
    return [a.id, a.title, a.artist, a.year, a.genre, a.subgenre, a.is_in_collection === false ? 'no (wishlist)' : 'yes', a.label, a.catalog_number, a.pressing_country, a.pressing_year, a.format, a.vinyl_color, a.edition,
      a.copy_number, a.edition_size, a.matrix_number, a.deadwax, a.barcode, a.sleeve_condition, a.media_condition, a.special_tags, a.notes, a.pressing_status,
      a.discogs_release_id, a.discogs_master_id, a.styles, a.discogs_have, a.discogs_want, a.image_url, l ? l.listing_type : 'not_listed', l ? l.price : '', tracklistText(a.tracklist), creditsText(a.credits), (a.created_at || '').slice(0, 10), a.copy_id]
  })
  return toCsv(headers, rows)
}

// ---- A minimal ZIP writer (stored, no compression), so no extra library is needed. ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function buildZip(files) {
  const enc = new TextEncoder()
  const now = new Date()
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const parts = []
  const central = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const data = enc.encode(f.content)
    const crc = crc32(data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // UTF-8 file names
    local.setUint16(8, 0, true)
    local.setUint16(10, dosTime, true)
    local.setUint16(12, dosDate, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, data.length, true)
    local.setUint16(26, name.length, true)
    local.setUint16(28, 0, true)
    parts.push(new Uint8Array(local.buffer), name, data)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true)
    cen.setUint16(4, 20, true)
    cen.setUint16(6, 20, true)
    cen.setUint16(8, 0x0800, true)
    cen.setUint16(10, 0, true)
    cen.setUint16(12, dosTime, true)
    cen.setUint16(14, dosDate, true)
    cen.setUint32(16, crc, true)
    cen.setUint32(20, data.length, true)
    cen.setUint32(24, data.length, true)
    cen.setUint16(28, name.length, true)
    cen.setUint32(42, offset, true)
    central.push(new Uint8Array(cen.buffer), name)
    offset += 30 + name.length + data.length
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true)
  end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' })
}

// Returns { albums, files } so the page can say what was downloaded.
export async function downloadMyData(userId) {
  // Your own sign-in address comes from your session (profiles.email is hidden from everyone but the database).
  const myEmail = (await supabase.auth.getUser()).data?.user?.email || ''
  const [profile, albums, listings, events, wishlist, crates, favorites, gear] = await Promise.all([
    supabase.from('profiles').select(PROFILE_COLS).eq('id', userId).maybeSingle().then((r) => r.data),
    fetchAll('albums', (q) => q.eq('user_id', userId).order('id')),
    fetchAll('listings', (q) => q.eq('user_id', userId).order('id')),
    fetchAll('album_events', (q) => q.eq('user_id', userId).order('id')),
    fetchAll('wishlist_items', (q) => q.eq('user_id', userId).order('rank')),
    fetchAll('crates', (q) => q.eq('user_id', userId).order('sort_order')),
    fetchAll('favorites', (q) => q.eq('user_id', userId).order('sort_order')),
    fetchAll('gear_items', (q) => q.eq('user_id', userId).order('sort_order'))
  ])
  const crateIds = crates.map((c) => c.id)
  let crateAlbums = []
  if (crateIds.length > 0) {
    const { data, error } = await supabase.from('crate_albums').select('*').in('crate_id', crateIds).order('sort_order')
    if (error) throw new Error(`crate_albums: ${error.message}`)
    crateAlbums = data || []
  }

  const albumById = new Map(albums.map((a) => [a.id, a]))
  const listingByAlbum = new Map(listings.filter((l) => l.status === 'active').map((l) => [l.album_id, l]))
  const crateById = new Map(crates.map((c) => [c.id, c]))
  const day = new Date().toISOString().slice(0, 10)

  const files = [
    { name: 'albums.csv', content: albumsCsv(albums, listingByAlbum) },
    {
      name: 'history.csv',
      content: toCsv(['album_id', 'title', 'artist', 'event', 'date', 'source', 'place', 'price', 'counted_in_stats', 'notes', 'copy_id'],
        events.map((e) => [e.album_id, albumById.get(e.album_id)?.title, albumById.get(e.album_id)?.artist, e.event_type, e.occurred_on, e.source, e.place, e.price, e.price_in_stats, e.notes, e.copy_id]))
    },
    {
      name: 'wishlist.csv',
      content: toCsv(['rank', 'title', 'artist', 'year', 'genre', 'subgenre', 'label', 'pressing_country', 'matrix_number', 'deadwax', 'sleeve_condition', 'media_condition', 'special_tags', 'discogs_release_id', 'added_on'],
        wishlist.map((w) => [w.rank, w.title, w.artist, w.year, w.genre, w.subgenre, w.label, w.pressing_country, w.matrix_number, w.deadwax, w.sleeve_condition, w.media_condition, w.special_tags, w.discogs_release_id, (w.created_at || '').slice(0, 10)]))
    },
    {
      name: 'listings.csv',
      content: toCsv(['id', 'album_id', 'title', 'artist', 'type', 'status', 'price', 'shipping_price', 'sold_price', 'sold_on', 'trade_preference', 'listed_on', 'auction_ends'],
        listings.map((l) => [l.id, l.album_id, l.title, l.artist, l.listing_type, l.status, l.price, l.shipping_price, l.sold_price, (l.sold_at || '').slice(0, 10), l.trade_preference, (l.created_at || '').slice(0, 10), l.ends_at]))
    },
    {
      name: 'playlists.csv',
      content: toCsv(['crate', 'description', 'position', 'album_id', 'title', 'artist'],
        crateAlbums.map((ca) => [crateById.get(ca.crate_id)?.name, crateById.get(ca.crate_id)?.description, ca.sort_order, ca.album_id, albumById.get(ca.album_id)?.title, albumById.get(ca.album_id)?.artist]))
    },
    {
      name: 'favorites_and_gear.csv',
      content: toCsv(['kind', 'category_or_type', 'name_or_title', 'artist', 'note'],
        [...favorites.map((f) => ['favorite', f.type, f.title, f.artist, f.note]), ...gear.map((g) => ['gear', g.category, g.name, '', ''])])
    },
    {
      name: 'profile.csv',
      content: toCsv(['display_name', 'email', 'band_or_project', 'bio', 'gear_notes', 'joined_on'],
        [[profile?.display_name, myEmail, profile?.band_name, profile?.bio, profile?.gear_notes, (profile?.created_at || '').slice(0, 10)]])
    },
    {
      name: 'README.txt',
      content: `Your Vinyl Venue data, downloaded ${day}.\r\n\r\nalbums.csv - every record you added, with every field (including tracklist and credits as text)\r\nhistory.csv - the history of each copy (purchases, sales, notes)\r\nwishlist.csv - your wishlist / Most Wanted\r\nlistings.csv - everything you have listed, including sold and cancelled\r\ncrates.csv - which records are in which crate\r\nfavorites_and_gear.csv - your favorites and listening gear\r\nprofile.csv - your profile details\r\n\r\nOpen the .csv files in Excel, Numbers or Google Sheets.\r\n`
    }
  ]

  const blob = buildZip(files)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `vinyl-venue-my-data-${day}.zip`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return { albums: albums.length, files: files.length }
}
