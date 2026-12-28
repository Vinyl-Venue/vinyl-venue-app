import { supabase } from './supabaseClient'

// ---------- Identity & display ----------

export function displayNameFor(profile) {
  return profile?.display_name || 'Someone'
}

// Stand-in avatar for anyone without a photo: a dark disc carrying the
// person's initials (or a plain disc when no name is given, e.g. for album
// art fallbacks). Returned as an inline SVG so it needs no network request.
export function avatarPlaceholder(size = 40, name = '') {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  const initials = (words.length > 1
    ? words[0][0] + words[1][0]
    : (words[0] || '').slice(0, 1)
  ).toUpperCase()
  const label = initials
    ? `<text x="50" y="50" dy=".35em" text-anchor="middle" font-family="-apple-system,Segoe UI,Roboto,sans-serif" font-size="40" font-weight="600" fill="#FAFAF8">${initials.replace(/[<>&]/g, '')}</text>`
    : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#1C1A15"/>${label}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

// ---------- Time ----------

export function timeAgo(dateString) {
  const seconds = Math.floor((new Date() - new Date(dateString)) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return `${Math.floor(days / 7)}w ago`
}

// Exact date and time for messages and comments: "Today, 1:23 PM", "Yesterday, 4:05 PM",
// "Nov 12, 1:23 PM", or with the year when it isn't this year.
export function formatStamp(dateString) {
  if (!dateString) return ''
  const d = new Date(dateString)
  if (Number.isNaN(d.getTime())) return ''
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const now = new Date()
  const startOfDay = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / 86400000)
  if (dayDiff === 0) return `Today, ${time}`
  if (dayDiff === 1) return `Yesterday, ${time}`
  const sameYear = d.getFullYear() === now.getFullYear()
  const date = d.toLocaleDateString([], sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
  return `${date}, ${time}`
}

// ---------- Album/title matching ----------

export function matchKey(title, artist) {
  return `${(title || '').toLowerCase().trim()}::${(artist || '').toLowerCase().trim()}`
}

export function fuzzyMatchKey(item) {
  return matchKey(item.title, item.artist)
}

export function getDecade(year) {
  if (!year) return null
  return `${Math.floor(year / 10) * 10}s`
}

// ---------- Collection similarity (Jaccard, weighted) ----------
// Single source of truth for "how similar are two collections" — used by
// StatsPage, TryNewWidget, and BandSection. Keeping this in one place means
// "least similar" and "most similar" always mean the same thing everywhere.

export function uniqueValues(albums, getValue) {
  const values = albums.map(getValue).filter(Boolean)
  return [...new Set(values)]
}

export function jaccardSimilarity(setA, setB) {
  const intersection = setA.filter((item) => setB.includes(item))
  const union = [...new Set([...setA, ...setB])]
  if (union.length === 0) return 0
  return intersection.length / union.length
}

export function computeSimilarity(myAlbums, theirAlbums) {
  const myArtists = uniqueValues(myAlbums, (a) => a.artist)
  const theirArtists = uniqueValues(theirAlbums, (a) => a.artist)
  const myGenres = uniqueValues(myAlbums, (a) => a.genre)
  const theirGenres = uniqueValues(theirAlbums, (a) => a.genre)
  const mySubgenres = uniqueValues(myAlbums, (a) => a.subgenre)
  const theirSubgenres = uniqueValues(theirAlbums, (a) => a.subgenre)
  const myDecades = uniqueValues(myAlbums, (a) => getDecade(a.year))
  const theirDecades = uniqueValues(theirAlbums, (a) => getDecade(a.year))
  const myCountries = uniqueValues(myAlbums, (a) => a.pressing_country)
  const theirCountries = uniqueValues(theirAlbums, (a) => a.pressing_country)
  const myLabels = uniqueValues(myAlbums, (a) => a.label)
  const theirLabels = uniqueValues(theirAlbums, (a) => a.label)

  const metrics = [
    { score: jaccardSimilarity(myArtists, theirArtists), weight: 0.30 },
    { score: jaccardSimilarity(myGenres, theirGenres), weight: 0.25 },
    { score: jaccardSimilarity(mySubgenres, theirSubgenres), weight: 0.15 },
    { score: jaccardSimilarity(myLabels, theirLabels), weight: 0.10 },
    { score: jaccardSimilarity(myDecades, theirDecades), weight: 0.10 },
    { score: jaccardSimilarity(myCountries, theirCountries), weight: 0.10 }
  ]

  return Math.round(metrics.reduce((sum, m) => sum + m.score * m.weight, 0) * 100)
}

// ---------- Marketplace listings ----------

export const LISTING_TYPE_LABELS = {
  fixed: 'For sale',
  fixed_or_trade: 'For sale or trade',
  trade: 'Trade only',
  auction: 'Auction'
}

export function rowToListing(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    artist: row.artist,
    year: row.year,
    genre: row.genre,
    imageUrl: row.image_url,
    sleeveCondition: row.sleeve_condition,
    mediaCondition: row.media_condition,
    label: row.label,
    pressingCountry: row.pressing_country,
    matrixNumber: row.matrix_number,
    deadwax: row.deadwax,
    catalogNumber: row.catalog_number,
    format: row.format,
    vinylColor: row.vinyl_color,
    edition: row.edition,
    specialTags: row.special_tags || [],
    pressingYear: row.pressing_year,
    barcode: row.barcode,
    notes: row.notes,
    discogsReleaseId: row.discogs_release_id,
    discogsMasterId: row.discogs_master_id,
    styles: row.styles,
    discogsHave: row.discogs_have,
    discogsWant: row.discogs_want,
    pressingStatus: row.pressing_status,
    price: row.price,
    listingType: row.listing_type,
    listingTypeLabel: LISTING_TYPE_LABELS[row.listing_type],
    tradePreference: row.trade_preference,
    startsAt: row.starts_at,
    shippingPrice: row.shipping_price,
    endsAt: row.ends_at,
    status: row.status,
    soldPrice: row.sold_price,
    soldAt: row.sold_at
  }
}

// Attaches the current highest bid to each auction listing in one batched
// query, so grid cards show live bid prices instead of the frozen starting
// price. Used by both MarketplacePage and SellerMarketplacePage.
export async function attachHighestBids(listingsArr) {
  const auctionIds = listingsArr.filter((l) => l.listingType === 'auction').map((l) => l.id)
  if (auctionIds.length === 0) return listingsArr

  const { data, error } = await supabase
    .from('bids')
    .select('listing_id, amount')
    .in('listing_id', auctionIds)

  if (error) {
    console.error('Error fetching bids for listings:', error.message)
    return listingsArr
  }

  const highestByListing = {}
  for (const bid of data) {
    if (!(bid.listing_id in highestByListing) || bid.amount > highestByListing[bid.listing_id]) {
      highestByListing[bid.listing_id] = bid.amount
    }
  }

  return listingsArr.map((listing) =>
    listing.listingType === 'auction'
      ? { ...listing, currentBid: highestByListing[listing.id] ?? null }
      : listing
  )
}

// The API returns at most 1,000 rows per request, so a long list is read page by page.
// makePage(from, to) must return a query already ordered by something unique, ending in .range(from, to).
export async function fetchAllRows(makePage, pageSize = 1000) {
  const all = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await makePage(from, from + pageSize - 1)
    if (error) return { data: null, error }
    all.push(...(data || []))
    if (!data || data.length < pageSize) break
  }
  return { data: all, error: null }
}

// ---------- Rarity ----------

// Attaches precomputed rarity rank/breakdown to a list of albums, matched by
// title+artist. Used by DashboardPage and ProfilePage.
export async function attachRarity(albums) {
  if (albums.length === 0) return albums

  // One request per ~150 albums: a single request with thousands of keys is too long for the API
  // (and answers are capped at 1,000 rows), which silently dropped the rarity ranks on big shelves.
  const keys = [...new Set(albums.map((a) => matchKey(a.title, a.artist)))]
  const chunks = []
  for (let i = 0; i < keys.length; i += 150) chunks.push(keys.slice(i, i + 150))
  const data = []
  for (let i = 0; i < chunks.length; i += 5) {
    const wave = await Promise.all(chunks.slice(i, i + 5).map((chunk) => supabase.from('rarity_scores').select('*').in('composite_key', chunk)))
    for (const res of wave) {
      if (res.error) console.error('Error fetching rarity scores:', res.error.message)
      else data.push(...(res.data || []))
    }
  }

  const byKey = new Map(data.map((r) => [r.composite_key, r]))

  return albums.map((album) => {
    const r = byKey.get(matchKey(album.title, album.artist))
    if (!r) return album

    return {
      ...album,
      rarityRank: r.rank,
      rarityBreakdown: `Rarity #${r.rank} — scarcity: ${r.scarcity_raw} owner${r.scarcity_raw === 1 ? '' : 's'} platform-wide, demand: ${r.demand_raw}, best condition found: ${r.condition_raw}/6, tags: ${r.tags_raw}, active listings: ${r.availability_raw}`
    }
  })
}

// ---------- Discogs lookup ----------
// Wraps the discogs-lookup edge function call pattern, used by both
// AddAlbumForm (adding a new album) and AlbumModal (finding a tracklist for
// an existing one).

// Pressings of one album (Discogs "master"). Loads up to maxPages pages of 100
// (oldest first). Big albums have far more than that, so label / country /
// released (year) can be passed to also pull in the pressings that match what the
// user typed. Returns { versions, total, error }: total is how many Discogs lists.
export async function discogsVersions(masterId, format = 'Vinyl', opts = {}) {
  const { maxPages = 6, label = '', country = '', released = '', skipBase = false } = opts
  const fetchPage = async (page, filters = {}) => {
    const params = new URLSearchParams()
    params.set('action', 'versions')
    params.set('master_id', String(masterId))
    params.set('format', format)
    params.set('page', String(page))
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, String(v))
    const { data, error } = await supabase.functions.invoke(`discogs-lookup?${params.toString()}`, { method: 'GET' })
    if (error) return { error: 'Could not load the other pressings.' }
    if (data.error) return { error: data.error }
    const list = data.versions || []
    return { versions: list, pagination: data.pagination || { page, pages: 1, items: list.length } }
  }

  const byId = new Map()
  const add = (list) => { for (const v of list) if (!byId.has(v.id)) byId.set(v.id, v) }
  let total = 0

  if (!skipBase) {
    const first = await fetchPage(1)
    if (first.error) return { versions: [], total: 0, error: first.error }
    add(first.versions)
    total = first.pagination.items
    const pages = Math.min(first.pagination.pages, maxPages)
    if (pages > 1) {
      const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => fetchPage(i + 2)))
      for (const r of rest) if (!r.error) add(r.versions)
    }
  }

  const filters = { label, country, released }
  if (Object.values(filters).some(Boolean) && (skipBase || byId.size < total)) {
    const filtered = await fetchPage(1, filters)
    if (!filtered.error) add(filtered.versions)
  }

  const versions = [...byId.values()].sort((a, b) => String(a.year || '').localeCompare(String(b.year || '')))
  return { versions, total: Math.max(total, versions.length), error: null }
}

export async function discogsSearch(title, artist, extra = {}) {
  // extra: { label, year, country, catno, format } — sent as real structured
  // Discogs search parameters rather than blended into one free-text
  // string. format is optional here — the discogs-lookup Edge Function
  // already defaults to "Vinyl" server-side when it's omitted, since
  // this is a vinyl-only platform. Pass format explicitly only when a
  // caller wants to override that default (e.g. an "All formats" toggle).
  const { label = '', year = '', country = '', catno = '', format, barcode = '', runout = '', q = '' } = extra

  const params = new URLSearchParams()
  params.set('action', 'search')
  if (title) params.set('title', title)
  if (artist) params.set('artist', artist)
  if (label) params.set('label', label)
  if (year) params.set('year', String(year))
  if (country) params.set('country', country)
  if (catno) params.set('catno', catno)
  if (barcode) params.set('barcode', barcode)
  // Matrix / runout text etched in the vinyl: `runout` matches it as an exact phrase, `q` loosely.
  if (runout) params.set('runout', runout)
  if (q) params.set('q', q)
  if (format !== undefined) params.set('format', format)

  const query = `discogs-lookup?${params.toString()}`
  const { data, error } = await supabase.functions.invoke(query, { method: 'GET' })

  if (error) return { results: [], error: 'Discogs search failed — try again.' }
  if (data.error) return { results: [], error: data.error }
  return { results: data.results || [], error: null }
}

// Photos and identifying details for one release (for side-by-side comparison).
// Type-ahead from the Discogs catalogue. field is 'title' or 'artist'; the other
// field narrows the results (e.g. an artist limits the album titles).
export async function discogsSuggest(field, title, artist, exact = false) {
  const params = new URLSearchParams({ field, title: title || '', artist: artist || '' })
  if (exact) params.set('exact', '1')
  const { data, error } = await supabase.functions.invoke(`discogs-suggest?${params.toString()}`, { method: 'GET' })
  if (error || !data) return { items: [] }
  return { items: data.items || [] }
}

// Second opinion from MusicBrainz for the same barcode.
export async function musicbrainzByBarcode(barcode) {
  const code = String(barcode || '').replace(/\D/g, '')
  if (!code) return { releases: [], error: null }
  const { data, error } = await supabase.functions.invoke(`musicbrainz-lookup?barcode=${code}`, { method: 'GET' })
  if (error) return { releases: [], error: 'Could not reach MusicBrainz.' }
  return { releases: data?.releases || [], error: data?.error || null }
}

export async function discogsPreview(id) {
  const { data, error } = await supabase.functions.invoke(`discogs-lookup?action=preview&id=${id}`, { method: 'GET' })
  if (error) return { preview: null, error: 'Could not load photos for that pressing.' }
  if (data.error) return { preview: null, error: data.error }
  return { preview: data.preview, error: null }
}

export async function discogsFetchRelease(id) {
  const query = `discogs-lookup?action=release&id=${id}`
  const { data, error } = await supabase.functions.invoke(query, { method: 'GET' })

  if (error) return { release: null, error: 'Could not load that release — try another result.' }
  if (data.error) return { release: null, error: data.error }
  return { release: data.release, error: null }
}

// Collection-size tier — shared between the "Total Albums" stat card and
// (formerly) the Badges section, since both describe the exact same
// number. Single source of truth so the two never drift apart.
export const COLLECTION_TIERS = [
  { min: 250, label: 'Vault Keeper', icon: '📦' },
  { min: 100, label: 'Deep Crates', icon: '📦' },
  { min: 50, label: 'Serious Collector', icon: '📦' },
  { min: 10, label: 'Getting Started', icon: '📦' }
]

export function getCollectionTier(count) {
  return COLLECTION_TIERS.find((t) => count >= t.min) || null
}