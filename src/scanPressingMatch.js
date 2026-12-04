// Helpers for Scan Crate: use what the spine says (label, catalog number) to find the
// right pressing on Discogs, and to put the pressings that agree with the spine first.

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)

// "MFSL 1-087" and "MFSL1087" are the same catalog number.
export function sameCatalog(a, b) {
  const x = norm(a)
  const y = norm(b)
  return !!x && !!y && x === y
}

// "Mobile Fidelity Sound Lab" matches "Mobile Fidelity Sound Lab, Inc." and the acronym "MFSL".
export function sameLabel(a, b) {
  const x = norm(a)
  const y = norm(b)
  if (!x || !y) return false
  if (x === y || x.includes(y) || y.includes(x)) return true
  const ignore = new Set(['inc', 'ltd', 'llc', 'co', 'corp', 'limited', 'the'])
  const initials = (s) => words(s).filter((w) => !ignore.has(w)).map((w) => w[0]).join('')
  return initials(a) === y || initials(b) === x
}

// Discogs result titles look like "Artist - Title". Guards against a misread catalog number
// returning some unrelated record.
export function looksRelated(candidate, title, artist) {
  const hay = norm(candidate.title)
  const tokens = [...words(title), ...words(artist)].filter((w) => w.length > 3)
  if (tokens.length === 0) return true
  return tokens.some((w) => hay.includes(w))
}

const COUNTRY_ALIASES = {
  us: 'us', usa: 'us', unitedstates: 'us', unitedstatesofamerica: 'us',
  uk: 'uk', gb: 'uk', unitedkingdom: 'uk', england: 'uk', greatbritain: 'uk',
  jp: 'japan', japan: 'japan', de: 'germany', germany: 'germany', ca: 'canada', canada: 'canada'
}
const canonCountry = (c) => { const n = norm(c); return COUNTRY_ALIASES[n] || n }

// Wording on a spine that Discogs also records in a release's format description.
const EDITION_TERMS = [
  ['limited', 'limited edition'], ['numbered', 'numbered'], ['remaster', 'remaster'],
  ['180', '180'], ['200', '200'], ['45 rpm', '45 rpm'], ['45rpm', '45 rpm'],
  ['reissue', 'reissue'], ['mono', 'mono'], ['stereo', 'stereo'], ['picture', 'picture disc']
]
function editionTerms(text) {
  const t = String(text || '').toLowerCase()
  return [...new Set(EDITION_TERMS.filter(([needle]) => t.includes(needle)).map(([, term]) => term))]
}

// Everything on the spine is a clue. Catalog number and label are the strong ones; country,
// year and edition wording add weight and break ties between pressings from the same label.
// Each result gets spineMatch (the strongest of catalog / label, or null), spineReasons (every
// clue it agrees with) and is sorted best first. The sort is stable, so Discogs' own relevance
// order is kept between pressings that score the same.
export function rankCandidates(results, hints = {}) {
  const { label = '', catalogNumber = '', country = '', year = '', edition = '', extraText = '' } = hints
  const wantedTerms = editionTerms(`${edition} ${extraText}`)
  const scored = results.map((r, i) => {
    const reasons = []
    let score = 0
    if (catalogNumber && sameCatalog(r.catno, catalogNumber)) { reasons.push('catalog number'); score += 10 }
    if (label && sameLabel(r.label, label)) { reasons.push('label'); score += 4 }
    if (country && canonCountry(r.country) === canonCountry(country)) { reasons.push('country'); score += 2 }
    if (year && String(r.year || '') === String(year)) { reasons.push('year'); score += 2 }
    if (wantedTerms.length) {
      const have = `${r.format || ''} ${r.title || ''}`.toLowerCase()
      const hits = wantedTerms.filter((t) => have.includes(t))
      if (hits.length) { reasons.push('edition'); score += hits.length }
    }
    const spineMatch = reasons.includes('catalog number') ? 'catalog' : reasons.includes('label') ? 'label' : null
    return { ...r, spineMatch, spineReasons: reasons, _score: score, _i: i }
  })
  scored.sort((a, b) => b._score - a._score || a._i - b._i)
  return scored.map(({ _i, _score, ...rest }) => rest)
}

// The clues on an item, in the shape rankCandidates and searchPlan expect.
export function hintsOf(item) {
  return {
    label: item.label || '',
    catalogNumber: item.catalogNumber || '',
    edition: item.edition || '',
    country: item.country || '',
    year: item.year || '',
    extraText: item.extraText || ''
  }
}

// The searches to try, most specific first. The first one that returns related results wins.
export function searchPlan(title, artist, hints = {}) {
  const { label = '', catalogNumber = '' } = hints
  const plan = []
  if (catalogNumber) {
    plan.push({ kind: 'catalog', title: '', artist, extra: { catno: catalogNumber } })
    plan.push({ kind: 'catalog', title: '', artist: '', extra: { catno: catalogNumber } })
  }
  if (label) plan.push({ kind: 'label', title, artist, extra: { label } })
  plan.push({ kind: 'plain', title, artist, extra: {} })
  return plan
}

export const MATCH_LABELS = { catalog: 'catalog number', label: 'label' }
