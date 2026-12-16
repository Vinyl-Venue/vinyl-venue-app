// Searches Discogs with several of the collector's etchings, not just one, and says how far each one narrows the
// list. Discogs matches one phrase per search, so each etching is searched on its own (exact phrase first, then
// without a trailing letter or number, then loosely) and the lists are combined: pressings that turn up for more
// of the etchings go first, and none is dropped because another etching was misread or never entered on Discogs.

const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const MIN_SEARCHABLE = 5   // "PR" or "D" would match thousands of unrelated pressings
const MAX_TERMS = 3
const MAX_RESULTS = 50

// Lines may be {side, text} objects or plain strings. Returns { terms, skipped }.
export function searchTerms(lines, max = MAX_TERMS) {
  const texts = (lines || []).map((l) => String(typeof l === 'string' ? l : l?.text || '').replace(/\s+/g, ' ').trim()).filter(Boolean)
  const seen = new Set()
  const terms = []
  const skipped = []
  for (const t of texts) {
    const n = norm(t)
    if (!n || seen.has(n)) continue
    seen.add(n)
    if (n.length >= MIN_SEARCHABLE && terms.length < max) terms.push(t)
    else if (n.length < MIN_SEARCHABLE) skipped.push(t)
  }
  return { terms, skipped }
}

// "ST-A-712286 D" -> "ST-A-712286": drops a short last token (a stamper letter or a version) when enough remains.
export function trimmedTerm(text) {
  const parts = String(text || '').trim().split(/\s+/)
  if (parts.length < 2) {
    // One run such as "ST-A-712286-6D" or "ST-A-712286D": drop the stamper suffix after the long number.
    const m = String(text || '').match(/^(.*\d{4,})(?:[-\s]\d{1,2}[A-Za-z]?|[-\s]?[A-Za-z])$/)
    return m && norm(m[1]).length >= MIN_SEARCHABLE ? m[1] : null
  }
  const last = parts[parts.length - 1]
  const rest = parts.slice(0, -1).join(' ')
  return norm(last).length <= 2 && norm(rest).length >= MIN_SEARCHABLE ? rest : null
}

async function searchOne(text, search, format) {
  let { results, error } = await search('', '', { runout: text, format })
  if (error) return { text, used: text, how: 'exact', results: [], error }
  let how = 'exact'
  let used = text
  if (results.length === 0) {
    const t = trimmedTerm(text)
    if (t) {
      ;({ results, error } = await search('', '', { runout: t, format }))
      if (error) return { text, used: text, how: 'exact', results: [], error }
      if (results.length > 0) { how = 'trimmed'; used = t }
    }
  }
  if (results.length === 0) {
    ;({ results, error } = await search('', '', { q: text, format }))
    if (error) return { text, used: text, how: 'loose', results: [], error }
    how = 'loose'
  }
  return { text, used, how, results, error: '' }
}

// search(title, artist, opts) -> { results, error } (utils.discogsSearch).
// Returns { results, terms:[{text, used, how, count}], stages:[n...], skipped, error }.
export async function searchEtchings(lines, search, format) {
  const { terms, skipped } = searchTerms(lines)
  if (terms.length === 0) return { results: [], terms: [], stages: [], skipped, error: '' }
  const per = await Promise.all(terms.map((t) => searchOne(t, search, format)))
  if (per.every((p) => p.error)) return { results: [], terms: [], stages: [], skipped, error: per[0].error }
  const good = per.filter((p) => !p.error)

  const byId = new Map()
  good.forEach((p, ti) => p.results.forEach((r, ri) => {
    const e = byId.get(r.id) || { r, hits: new Set(), rank: ti * 1000 + ri }
    e.hits.add(ti)
    byId.set(r.id, e)
  }))
  const results = [...byId.values()]
    .sort((a, b) => b.hits.size - a.hits.size || a.rank - b.rank)
    .slice(0, MAX_RESULTS)
    .map((e) => ({ ...e.r, _hits: e.hits.size, _terms: good.length }))

  // How the list narrows as each further etching is applied: pressings that list the first, then also the second, ...
  let cum = new Set(good[0].results.map((r) => r.id))
  const stages = [cum.size]
  for (let i = 1; i < good.length; i++) {
    const ids = new Set(good[i].results.map((r) => r.id))
    cum = new Set([...cum].filter((id) => ids.has(id)))
    stages.push(cum.size)
  }
  return {
    results,
    terms: good.map((p, i) => ({ text: p.text, used: p.used, how: p.how, count: p.results.length, stage: stages[i] })),
    stages,
    skipped,
    error: ''
  }
}

// The sentence shown above the list.
export function describeSearch(out, readCount = 0) {
  const q = (s) => `“${s}”`
  const t = out.terms
  const parts = []
  if (readCount > 1) parts.push(`Read ${readCount} etchings from your photos and searched Discogs with ${t.length === 1 ? 'the most reliable one' : `${t.length} of them`}.`)
  const first = t[0]
  const how = (x) => (x.how === 'loose' ? ' (loosely, as the exact phrase found nothing)' : x.how === 'trimmed' ? ` (as ${q(x.used)}, without its last part)` : '')
  const total = out.results.length
  let line = `${first.count} pressing${first.count === 1 ? '' : 's'} list ${q(first.text)}${how(first)}`
  for (let i = 1; i < t.length; i++) {
    line += `; ${t[i].stage} of those also list ${q(t[i].text)}${how(t[i])}`
  }
  parts.push(`${line}.`)
  if (total > first.count) parts.push(`${total - first.count} more list only a later etching and come after.`)
  if (t.length > 1) parts.push('Pressings that list more of your etchings are first; none are hidden, in case an etching was misread or Discogs never recorded it.')
  if (out.skipped.length > 0 && readCount > 1) parts.push(`Short marks such as ${out.skipped.slice(0, 3).join(', ')} are too short to search Discogs with, so they are checked against each pressing's runout once the list is shorter.`)
  parts.push('Check the title, year and country against your record, then pick the one that matches. Adding the title and artist narrows it further.')
  return parts.join(' ')
}
