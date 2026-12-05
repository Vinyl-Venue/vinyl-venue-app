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

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
  }
  return dp[a.length][b.length]
}

// 'exact' when the catalog numbers agree, 'close' when they differ by one character with the
// same letter prefix (a spine digit that is creased, glared or partly hidden is easily misread:
// 1-033 read as 1-035), otherwise null.
export function catalogMatch(a, b) {
  const x = norm(a)
  const y = norm(b)
  if (!x || !y) return null
  if (x === y) return 'exact'
  const prefix = (s) => (s.match(/^[a-z]+/) || [''])[0]
  if (x.length >= 5 && y.length >= 5 && prefix(x) === prefix(y) && editDistance(x, y) <= 1) return 'close'
  return null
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
    const cat = catalogNumber ? catalogMatch(r.catno, catalogNumber) : null
    if (cat === 'exact') { reasons.push('catalog number'); score += 10 }
    else if (cat === 'close') { reasons.push('catalog number (1 character off)'); score += 7 }
    if (label && sameLabel(r.label, label)) { reasons.push('label'); score += 4 }
    if (country && canonCountry(r.country) === canonCountry(country)) { reasons.push('country'); score += 2 }
    if (year && String(r.year || '') === String(year)) { reasons.push('year'); score += 2 }
    if (wantedTerms.length) {
      const have = `${r.format || ''} ${r.title || ''}`.toLowerCase()
      const hits = wantedTerms.filter((t) => have.includes(t))
      if (hits.length) { reasons.push('edition'); score += hits.length }
    }
    const spineMatch = cat === 'exact' ? 'catalog' : cat === 'close' ? 'catalog-close' : reasons.includes('label') ? 'label' : null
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

// ---- Telling look-alike listings apart --------------------------------------------------
// Discogs often holds several listings for what looks like one pressing. Two listings are treated
// as the same pressing only when everything Discogs records about them agrees: the label, catalog
// number, country, year and format wording from the search result, plus the label entries and
// every identifier on the full listing (runout / matrix etchings, barcode, label codes, plant
// codes). Listings that differ keep their own card, each marked with what only it lists.

function candidateSignature(c) {
  return [norm(c.label), norm(c.catno), canonCountry(c.country), String(c.year || ''), norm(c.format)].join('|')
}

function identifierMap(preview) {
  const m = new Map()
  for (const i of preview?.identifiers || []) {
    if (!i.value) continue
    m.set(`${norm(i.type)}:${norm(i.value)}`, `${i.type || 'Identifier'}: ${i.value}`)
  }
  return m
}

function labelsKey(preview) {
  return (preview?.labels || []).map((l) => `${norm(l.name)}:${norm(l.catno)}`).sort().join(',')
}

function fullKey(preview) {
  return `${[...identifierMap(preview).keys()].sort().join('|')}#${labelsKey(preview)}`
}

// cands: ranked results. fetchPreview(id) -> { preview }. pause(ms) spaces the requests out so
// Discogs does not throttle a busy scan. At most maxFetch listings are opened per record.
// Returns the list with identical listings merged into one (mergedCount / mergedIds on the one
// kept) and onlyHere (what that listing alone lists) on the listings that still look alike.
export async function dedupeIdentical(cands, fetchPreview, pause, maxFetch = 8) {
  const groups = new Map()
  cands.forEach((c, i) => {
    const sig = candidateSignature(c)
    if (!groups.has(sig)) groups.set(sig, [])
    groups.get(sig).push(i)
  })

  const previews = new Map()
  let fetched = 0
  const out = cands.map((c) => ({ ...c }))
  const removed = new Set()

  for (const idxs of groups.values()) {
    if (idxs.length < 2) continue
    for (const i of idxs) {
      if (fetched >= maxFetch) break
      try {
        await pause(250)
        const { preview } = await fetchPreview(cands[i].id)
        fetched += 1
        if (preview) previews.set(cands[i].id, preview)
      } catch {
        // Leave this one unchecked; it simply stays listed.
      }
    }
    const checked = idxs.filter((i) => previews.has(cands[i].id))
    if (checked.length < 2) continue

    // Merge listings whose full data is identical, keeping the best-ranked one.
    const byKey = new Map()
    for (const i of checked) {
      const k = fullKey(previews.get(cands[i].id))
      if (!byKey.has(k)) byKey.set(k, [])
      byKey.get(k).push(i)
    }
    for (const same of byKey.values()) {
      const [keep, ...rest] = same
      if (rest.length === 0) continue
      out[keep].mergedCount = rest.length
      out[keep].mergedIds = rest.map((i) => cands[i].id)
      rest.forEach((i) => removed.add(i))
    }

    // For the look-alikes that remain, note what only each one lists.
    const remaining = checked.filter((i) => !removed.has(i))
    if (remaining.length >= 2) {
      const maps = new Map(remaining.map((i) => [i, identifierMap(previews.get(cands[i].id))]))
      for (const i of remaining) {
        const others = remaining.filter((j) => j !== i)
        const only = []
        for (const [k, text] of maps.get(i)) {
          if (!others.some((j) => maps.get(j).has(k))) only.push(text)
        }
        out[i].onlyHere = only.slice(0, 4)
        out[i].lookAlike = true
      }
    }
  }

  return out.filter((_, i) => !removed.has(i))
}
