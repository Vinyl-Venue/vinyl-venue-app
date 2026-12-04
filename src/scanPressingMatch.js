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

// Adds spineMatch ('catalog' | 'label' | null) to each result and sorts the spine matches first.
// The sort is stable, so Discogs' own relevance order is kept within each group.
export function rankCandidates(results, hints = {}) {
  const { label = '', catalogNumber = '' } = hints
  const scored = results.map((r, i) => {
    let spineMatch = null
    if (catalogNumber && sameCatalog(r.catno, catalogNumber)) spineMatch = 'catalog'
    else if (label && sameLabel(r.label, label)) spineMatch = 'label'
    return { ...r, spineMatch, _i: i }
  })
  const weight = { catalog: 2, label: 1 }
  scored.sort((a, b) => (weight[b.spineMatch] || 0) - (weight[a.spineMatch] || 0) || a._i - b._i)
  return scored.map(({ _i, ...rest }) => rest)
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
