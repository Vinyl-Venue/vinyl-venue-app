// Searches Discogs with several of the collector's etchings, not just one, and says how far each one narrows the
// list. Discogs matches one phrase per search, so each etching is searched on its own (exact phrase first, then
// without a trailing letter or number, then loosely) and the lists are combined: pressings that turn up for more
// of the etchings go first, and none is dropped because another etching was misread or never entered on Discogs.

import { catnoMatch, countryKey, labelsAgree } from './narrowPressings'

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

// The catalogue number printed on the label is searched too: Discogs files it as its own field, so a pressing whose
// catalogue number matches is found even if it never recorded the etching. With an artist it is narrower; without, wider.
async function searchCatno(catno, artist, search, format) {
  if (artist) {
    const r = await search('', artist, { catno, format })
    if (r.error) return { results: [], error: r.error, used: catno }
    if (r.results.length > 0) return { results: r.results, error: '', used: catno }
  }
  const r = await search('', '', { catno, format })
  return { results: r.results || [], error: r.error || '', used: catno }
}

// Points for how well a pressing fits everything read from the photos. The printed catalogue number and the label
// are facts on the record itself, so they count for more than one etching that many pressings share.
function fitOf(r, hits, ctx) {
  const why = []
  let score = hits * 30
  if (hits > 0) why.push(hits === 1 ? '1 etching' : `${hits} etchings`)
  const cat = ctx.catno ? catnoMatch(ctx.catno, r.catno) : null
  if (cat === 'exact') { score += 60; why.unshift('catalogue no.') }
  else if (cat === 'similar') { score += 30; why.unshift('catalogue no. (similar)') }
  if (ctx.label && labelsAgree(ctx.label, r.label, r.catno) === true) { score += 10; why.push('label') }
  const ck = countryKey(ctx.country)
  if (ck && r.country && countryKey(r.country) === ck) { score += 10; why.push('country') }
  return { score, why, cat }
}

// search(title, artist, opts) -> { results, error } (utils.discogsSearch). ctx = { catno, label, country, artist } from
// the centre label. Returns { results, terms:[{text, used, how, count, stage}], stages, skipped, cat, summary, error }.
export async function searchEtchings(lines, search, format, ctx = {}) {
  const { terms, skipped } = searchTerms(lines)
  const catno = String(ctx.catno || '').trim()
  const useCat = norm(catno).length >= 4
  if (terms.length === 0 && !useCat) return { results: [], terms: [], stages: [], skipped, cat: null, summary: null, error: '' }

  const [per, catOut] = await Promise.all([
    Promise.all(terms.map((t) => searchOne(t, search, format))),
    useCat ? searchCatno(catno, ctx.artist, search, format) : Promise.resolve(null)
  ])
  const failed = per.filter((p) => p.error).length === per.length && (!catOut || catOut.error)
  if (failed) return { results: [], terms: [], stages: [], skipped, cat: null, summary: null, error: (per[0] && per[0].error) || (catOut && catOut.error) || 'Discogs search failed.' }
  const good = per.filter((p) => !p.error)

  const byId = new Map()
  const add = (r, ti, ri) => {
    const e = byId.get(r.id) || { r, hits: new Set(), rank: ti * 1000 + ri, cat: false }
    if (ti >= 0) e.hits.add(ti)
    else e.cat = true
    byId.set(r.id, e)
  }
  good.forEach((p, ti) => p.results.forEach((r, ri) => add(r, ti, ri)))
  if (catOut && !catOut.error) catOut.results.forEach((r, ri) => add(r, -1, ri))

  const ctxFull = { ...ctx, catno: useCat ? catno : '' }
  const ranked = [...byId.values()].map((e) => ({ e, f: fitOf(e.r, e.hits.size, ctxFull) }))
  ranked.sort((a, b) => b.f.score - a.f.score || b.e.hits.size - a.e.hits.size || a.e.rank - b.e.rank)
  const results = ranked.slice(0, MAX_RESULTS).map(({ e, f }) => ({ ...e.r, _hits: e.hits.size, _terms: good.length, _score: f.score, _why: f.why, _catMatch: f.cat === 'exact' }))

  // How the list narrows as each further etching is applied: pressings that list the first, then also the second, ...
  const stages = []
  if (good.length > 0) {
    let cum = new Set(good[0].results.map((r) => r.id))
    stages.push(cum.size)
    for (let i = 1; i < good.length; i++) {
      const ids = new Set(good[i].results.map((r) => r.id))
      cum = new Set([...cum].filter((id) => ids.has(id)))
      stages.push(cum.size)
    }
  }
  const catHit = ranked.filter((x) => x.f.cat === 'exact')
  const summary = {
    catUsed: useCat && !!catOut && !catOut.error,
    both: catHit.filter((x) => x.e.hits.size > 0).length,
    catOnly: catHit.filter((x) => x.e.hits.size === 0).length,
    etchOnly: ranked.filter((x) => x.f.cat !== 'exact' && x.e.hits.size > 0).length
  }
  return {
    results,
    terms: good.map((p, i) => ({ text: p.text, used: p.used, how: p.how, count: p.results.length, stage: stages[i] })),
    stages,
    skipped,
    cat: useCat ? { text: catno, count: catOut && !catOut.error ? catOut.results.length : 0 } : null,
    summary,
    error: ''
  }
}

// Two pieces of text for above the list: a short one that is always shown, and the full explanation behind a toggle.
export function describeSearch(out, readCount = 0) {
  const q = (s) => `\u201c${s}\u201d`
  const t = out.terms
  const sm = out.summary || { both: 0, catOnly: 0, etchOnly: 0, catUsed: false }
  const used = []
  if (t.length > 0) used.push(readCount > 1 ? `${t.length} of your ${readCount} etchings` : 'your etching')
  if (sm.catUsed && out.cat) used.push(`catalogue no. ${out.cat.text}`)
  let short = `Searched Discogs with ${used.join(' and ')}. `
  if (sm.catUsed && t.length > 0) {
    short += sm.both > 0
      ? `${sm.both} pressing${sm.both === 1 ? ' matches' : 's match'} both the catalogue number and an etching, shown first.`
      : sm.catOnly > 0
        ? `No pressing lists both; the ${sm.catOnly} that match the catalogue number are shown first.`
        : 'Nothing matched the catalogue number, so the etching matches are shown.'
  } else if (sm.catUsed) {
    short += `${sm.catOnly} pressing${sm.catOnly === 1 ? ' matches' : 's match'} the catalogue number.`
  } else {
    short += `${t[0].count} list ${q(t[0].text)}; the best fits are first.`
  }
  short += ' Check the year and country against your record, then pick yours.'

  const how = (x) => (x.how === 'loose' ? ' (loosely, as the exact phrase found nothing)' : x.how === 'trimmed' ? ` (as ${q(x.used)}, without its last part)` : '')
  const d = []
  if (out.cat) d.push(`Catalogue number ${q(out.cat.text)} from your label: ${out.cat.count} pressing${out.cat.count === 1 ? '' : 's'} on Discogs.`)
  t.forEach((x, i) => d.push(i === 0 ? `${x.count} pressing${x.count === 1 ? '' : 's'} list ${q(x.text)}${how(x)}.` : `${x.stage} of those also list ${q(x.text)}${how(x)}.`))
  d.push('Each pressing is scored on the catalogue number, the label and country, and how many of your etchings it lists. The catalogue number and label count most, because they are printed on the record itself while one etching is often shared by many pressings from the same plant. Nothing is hidden, in case something was misread or Discogs never recorded it.')
  if (out.skipped.length > 0) d.push(`Short marks such as ${out.skipped.slice(0, 3).join(', ')} are too short to search Discogs with, so they are checked against each pressing's runout once the list is shorter.`)
  d.push('Discogs returns at most 25 pressings per search, so a very common etching can have more than are shown.')
  return { short, detail: d.join(' ') }
}
