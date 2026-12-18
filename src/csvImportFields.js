// What the "Import from CSV" screen can fill in, how column headings are matched to those fields,
// and the clean-up applied to each value before it is saved as an album.

export const FIELD_OPTIONS = [
  { value: '', label: '-- Skip this column --' },
  { value: 'title', label: 'Title' },
  { value: 'artist', label: 'Artist' },
  { value: 'year', label: 'Year' },
  { value: 'yearBoth', label: 'Year + pressing year' },
  { value: 'pressingYear', label: 'Pressing year' },
  { value: 'pressingCountry', label: 'Pressing country' },
  { value: 'genre', label: 'Genre' },
  { value: 'subgenre', label: 'Subgenre' },
  { value: 'label', label: 'Label' },
  { value: 'catalogNumber', label: 'Catalog number' },
  { value: 'labelCatalog', label: 'Label + catalog number (one column)' },
  { value: 'format', label: 'Format (LP, 2xLP, 12")' },
  { value: 'vinylColor', label: 'Vinyl colour' },
  { value: 'edition', label: 'Edition' },
  { value: 'barcode', label: 'Barcode' },
  { value: 'matrixNumber', label: 'Matrix / runout' },
  { value: 'deadwax', label: 'Dead wax' },
  { value: 'mediaCondition', label: 'Media condition' },
  { value: 'sleeveCondition', label: 'Sleeve condition' },
  { value: 'obi', label: 'OBI (added to notes)' },
  { value: 'notes', label: 'Notes' },
  { value: 'copyNumber', label: 'Copy number' },
  { value: 'editionSize', label: 'Edition size' },
  { value: 'specialTags', label: 'Special tags (separate with ;)' },
  { value: 'tagsGenre', label: 'Shop tags (finds the genre)' },
  { value: 'price', label: 'Price (list for sale)' },
  { value: 'listingType', label: 'Listing type (Fixed price / Open to trade / Trade only / Auction)' },
  { value: 'availability', label: 'Availability (TRUE = Fixed price, FALSE = Fixed price or trade)' },
  { value: 'tradePreference', label: 'Trade wanted (what you would accept)' }
]

// Headings are compared in lower case with spaces, dashes and underscores removed.
const EXACT = {
  title: 'title', album: 'title', albumtitle: 'title',
  artist: 'artist', band: 'artist',
  year: 'year', releaseyear: 'year', pressingyear: 'pressingYear',
  country: 'pressingCountry', pressingcountry: 'pressingCountry',
  genre: 'genre', style: 'genre', subgenre: 'subgenre',
  label: 'label', catalogno: 'catalogNumber', catalognumber: 'catalogNumber', catalog: 'catalogNumber', catno: 'catalogNumber',
  labelcatalogno: 'labelCatalog', labelcatalog: 'labelCatalog', labelcatalognumber: 'labelCatalog',
  format: 'format', vinylcolor: 'vinylColor', vinylcolour: 'vinylColor', color: 'vinylColor', colour: 'vinylColor',
  edition: 'edition', barcode: 'barcode', matrix: 'matrixNumber', matrixnumber: 'matrixNumber', matrixrunout: 'matrixNumber',
  deadwax: 'deadwax', mediacondition: 'mediaCondition', media: 'mediaCondition',
  sleevecondition: 'sleeveCondition', sleeve: 'sleeveCondition', covercondition: 'sleeveCondition', cover: 'sleeveCondition',
  obi: 'obi', notes: 'notes', note: 'notes', comment: 'notes', comments: 'notes',
  copynumber: 'copyNumber', editionsize: 'editionSize', specialtags: 'specialTags',
  tags: 'tagsGenre', shoptags: 'tagsGenre',
  price: 'price', priceusd: 'price', askingprice: 'price', listprice: 'price',
  available: 'availability', availability: 'availability', instock: 'availability',
  listingtype: 'listingType', listas: 'listingType',
  tradepreference: 'tradePreference', tradewanted: 'tradePreference'
}

export function guessMapping(fields) {
  const norm = (h) => h.toLowerCase().replace(/[\s_\-]+/g, '')
  const mapping = {}
  const used = new Set()
  fields.forEach((header) => {
    const field = EXACT[norm(header)]
    if (field && !used.has(field)) { mapping[header] = field; used.add(field) }
  })
  // Looser matching for headings from other tools ("Album Name", "Record Label", "Release Year"...).
  fields.forEach((header) => {
    if (mapping[header]) return
    const lower = header.toLowerCase()
    let field = ''
    if (lower.includes('title') || lower.includes('album')) field = 'title'
    else if (lower.includes('artist') || lower.includes('band')) field = 'artist'
    else if (lower.includes('year')) field = 'year'
    else if (lower.includes('genre')) field = 'genre'
    else if (lower.includes('label')) field = 'label'
    else if (lower.includes('country')) field = 'pressingCountry'
    if (field && !used.has(field)) { mapping[header] = field; used.add(field) }
  })
  // A sheet that carries per-copy condition and a combined label + catalog column describes
  // pressings, so its Year is the pressing year too.
  const looksLikePressings = Object.values(mapping).some((f) => f === 'mediaCondition' || f === 'labelCatalog')
  if (looksLikePressings) {
    for (const h of Object.keys(mapping)) if (mapping[h] === 'year' && !used.has('pressingYear')) mapping[h] = 'yearBoth'
  }
  return mapping
}

// Grades are saved the way the album form saves them: M, NM, VG+, VG, G+, F/P.
export function normalizeCondition(value) {
  const v = String(value || '').trim().toUpperCase().replace(/\s+/g, '')
  if (!v || v === 'NONE' || v === 'N/A') return { grade: '', sealed: false }
  if (['S', 'SEALED', 'NEW', 'NEWSEALED', 'NEW/SEALED'].includes(v)) return { grade: 'M', sealed: true }
  if (v === 'M' || v === 'MINT') return { grade: 'M', sealed: false }
  if (v === 'NM' || v === 'NM-' || v === 'M-' || v === 'NEARMINT') return { grade: 'NM', sealed: false }
  if (v === 'VG++' || v === 'VG+') return { grade: 'VG+', sealed: false }
  if (v === 'VG') return { grade: 'VG', sealed: false }
  if (v === 'VG-' || v === 'G+' || v === 'G' || v === 'GOOD') return { grade: 'G+', sealed: false }
  if (v === 'F' || v === 'P' || v === 'F/P' || v === 'FAIR' || v === 'POOR') return { grade: 'F/P', sealed: false }
  return { grade: '', sealed: false }
}

// "TOMMY BOY TB 1149" -> label "TOMMY BOY", catalog "TB 1149".  Splits at the first word that has a
// digit in it, and moves one short trailing prefix (TB, SOPL, WB...) over to the catalog number.
export function splitLabelCatalog(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  if (!raw) return { label: '', catalogNumber: '' }
  const words = raw.split(' ')
  const at = words.findIndex((w) => /\d/.test(w))
  if (at <= 0) return { label: at === 0 ? '' : raw, catalogNumber: at === 0 ? raw : '' }
  let labelWords = words.slice(0, at)
  let catWords = words.slice(at)
  const last = labelWords[labelWords.length - 1]
  if (labelWords.length >= 2 && /^[A-Z]{2,5}$/.test(last)) { catWords = [last, ...catWords]; labelWords = labelWords.slice(0, -1) }
  const label = labelWords.join(' ').replace(/\s*[–—-]\s*$/, '').trim()
  return { label, catalogNumber: catWords.join(' ') }
}

// The four ways a record can be listed, in the app's own words: fixed, fixed_or_trade, trade, auction.
export function normalizeListingType(value) {
  const v = String(value || '').trim().toLowerCase().replace(/[^a-z]+/g, ' ').trim()
  if (!v) return ''
  if (v.includes('auction')) return 'auction'
  if (v.includes('trade') && (v.includes('only') || v === 'trade')) return 'trade'
  if (v.includes('trade')) return 'fixed_or_trade'
  if (v.includes('fixed') || v.includes('buy') || v === 'sale' || v === 'for sale') return 'fixed'
  return ''
}

// TRUE / FALSE availability becomes a listing type: TRUE = fixed price, FALSE = fixed price or trade.
export function listingTypeFromAvailability(value) {
  const v = String(value || '').trim().toLowerCase()
  if (['true', 'yes', 'y', '1', 'available', 'in stock'].includes(v)) return 'fixed'
  if (['false', 'no', 'n', '0', 'sold out', 'unavailable'].includes(v)) return 'fixed_or_trade'
  return ''
}

// The shop's tags ("Hiphop; New In Stock", "Funk / Soul; ...", "...; Rock / Pops") name the genre.
export function genreFromTags(text) {
  const t = String(text || '').toLowerCase()
  if (t.replace(/[\s\-/]/g, '').includes('hiphop')) return { genre: 'Hip Hop', subgenre: '' }
  if (t.includes('funk / soul') || t.includes('funk/soul') || t.includes('soul')) return { genre: 'R&B / Soul', subgenre: 'Funk Soul' }
  if (t.includes('rock')) return { genre: 'Rock', subgenre: '' }
  if (t.includes('jazz')) return { genre: 'Jazz', subgenre: '' }
  return { genre: '', subgenre: '' }
}

const toInt = (v) => {
  const n = parseInt(String(v || '').replace(/[^\d]/g, ''), 10)
  return Number.isFinite(n) ? n : null
}

// Turns one CSV row into the album object the shelf saves.
export function rowToImportedAlbum(row, mapping) {
  const get = (field) => {
    const header = Object.keys(mapping).find((h) => mapping[h] === field)
    return header ? String(row[header] ?? '').trim() : ''
  }
  const yearText = get('year') || get('yearBoth')
  const pressingYearText = get('pressingYear') || get('yearBoth')
  let label = get('label')
  let catalogNumber = get('catalogNumber')
  const combined = get('labelCatalog')
  if (combined) {
    const split = splitLabelCatalog(combined)
    label = label || split.label
    catalogNumber = catalogNumber || split.catalogNumber
  }
  const media = normalizeCondition(get('mediaCondition'))
  const sleeve = normalizeCondition(get('sleeveCondition'))
  const obi = get('obi')
  const notes = [
    media.sealed || sleeve.sealed ? 'Sealed' : '',
    obi && !/^none$/i.test(obi) ? `OBI: ${obi}` : '',
    get('notes')
  ].filter(Boolean).join('. ')
  const tags = get('specialTags').split(/[;|]/).map((t) => t.trim()).filter(Boolean)
  const fromTags = genreFromTags(get('tagsGenre'))
  const price = parseFloat(get('price').replace(/[^0-9.]/g, ''))
  const listingType = normalizeListingType(get('listingType')) || listingTypeFromAvailability(get('availability'))
  const listing = listingType && Number.isFinite(price) && price >= 0
    ? { type: listingType, price, tradePreference: get('tradePreference') }
    : null
  return {
    listing,
    listingSkipped: !!listingType && !listing,
    title: get('title'),
    artist: get('artist'),
    year: toInt(yearText),
    genre: get('genre') || fromTags.genre,
    subgenre: get('subgenre') || (get('genre') ? '' : fromTags.subgenre),
    label,
    catalogNumber,
    pressingCountry: get('pressingCountry'),
    pressingYear: toInt(pressingYearText),
    format: get('format'),
    vinylColor: get('vinylColor'),
    edition: get('edition'),
    barcode: get('barcode'),
    matrixNumber: get('matrixNumber'),
    deadwax: get('deadwax'),
    mediaCondition: media.grade,
    sleeveCondition: sleeve.grade,
    notes,
    copyNumber: toInt(get('copyNumber')),
    editionSize: toInt(get('editionSize')),
    specialTags: tags
  }
}
