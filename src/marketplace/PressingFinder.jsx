import { useEffect, useMemo, useRef, useState } from 'react'
import { discogsPreview, musicbrainzByBarcode } from '../utils'
import { labelCandidates, bestQuestion, applyAnswer, lookAlikeCounts, crossCheck, matchEntered, mismatchesEntered, hasFactsEntered, outwardKey } from './narrowPressings'
import { compareMarkings, commonRunoutPieces } from './pressingMarkings'
import RunoutPhotoButton from './RunoutPhotoButton'
import { getLabelPhotos } from '../readRunout'
import { compareLabelArtwork } from './labelCompare'

// Only fetch runout data for this many candidates at once (one request each).
const RUNOUT_LIMIT = 12
// Label artwork is compared for this many pressings at once (each one sends several Discogs photos).
const ART_LIMIT = 6
const ART_SCORE = { match: 2, likely: 1, unknown: 0, different: -1 }

const PLACEHOLDER = 'https://placehold.co/80x80/E4E2DC/E4E2DC'

// Discogs often holds several entries for what is physically the same pressing. Two entries that look
// the same from outside (year, country, label, catalogue number, edition words) are the same pressing when
// their identifiers also agree: the matrix / runout etchings, barcodes and other codes on the release.
const normId = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
function fingerprint(pv) {
  const ids = (pv.identifiers || []).map((i) => `${normId(i.type)}:${normId(i.value)}`).filter((x) => !x.endsWith(':'))
  return [...new Set(ids)].sort().join('|')
}
function collapseDuplicates(list, previews, enabled) {
  if (!enabled) return { list, removed: 0, dupIds: new Map() }
  const groups = new Map()
  for (const c of list) {
    const k = outwardKey(c)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(c)
  }
  const drop = new Set()
  const extra = new Map()
  const dupIds = new Map()
  for (const members of groups.values()) {
    if (members.length < 2 || members.some((m) => !previews[m.id])) continue
    const byFp = new Map()
    for (const m of members) {
      const fp = fingerprint(previews[m.id])
      if (!byFp.has(fp)) byFp.set(fp, [])
      byFp.get(fp).push(m)
    }
    for (const same of byFp.values()) {
      if (same.length < 2) continue
      // Keep the entry the most collectors own, so wants and counts land where the community is.
      const keep = same.reduce((a, b) => ((b.have || 0) > (a.have || 0) ? b : a))
      same.forEach((d) => { if (d !== keep) drop.add(d.id) })
      extra.set(keep.id, same.length - 1)
      dupIds.set(keep.id, same.filter((d) => d !== keep).map((d) => d.id))
    }
  }
  return { list: list.filter((c) => !drop.has(c.id)).map((c) => (extra.has(c.id) ? { ...c, dupes: extra.get(c.id) } : c)), removed: drop.size, dupIds }
}
function runoutLines(pv) {
  if (!pv) return []
  return (pv.identifiers || []).filter((i) => /matrix|runout|etch/i.test(i.type) && i.value).map((i) => i.value)
}

function summary(c) {
  return [c.year, c.country].filter(Boolean).join(' \u00b7 ') || c.title
}
function detail(c) {
  return [c.label, c.catno].filter(Boolean).join(' \u00b7 ')
}

// The format words that tell look-alike pressings apart (Limited Edition, Stereo, Test Pressing…).
function Traits({ c }) {
  const t = [...c.tokens]
  if (!t.length) return null
  return <span className="block text-[12px] text-text mt-0.5">{t.join(' \u00b7 ')}</span>
}

// What Discogs says that tells this pressing apart: the format note ("Aston Clinton Pressing") and the
// runout lines. Shown once the pressing's details have loaded, so look-alike rows are not identical.
const RUNOUT_KIND = /matrix|runout|etch|stamper/i
function Extras({ pv }) {
  if (!pv) return null
  const note = (pv.formats || []).map((f) => f.text).filter(Boolean).join(' \u00b7 ')
  const lines = (pv.identifiers || []).filter((i) => RUNOUT_KIND.test(i.type || '') && i.value).map((i) => i.value)
  if (!note && lines.length === 0) return null
  return (
    <span className="block mt-0.5">
      {note && <span className="block text-[12px] text-text">{note}</span>}
      {lines.length > 0 && (
        <span className="block text-[11px] font-mono text-text-muted truncate" title={lines.join('\n')}>
          Runout: {lines.slice(0, 3).join('  |  ')}{lines.length > 3 ? ` (+${lines.length - 3} more)` : ''}
        </span>
      )}
    </span>
  )
}

function RunoutBadge({ r }) {
  if (!r) return null
  if (r.status === 'match') return <span title="Most of what you typed appears in this pressing's Discogs runout text" className="text-[10px] font-mono tracking-wider uppercase border border-[#4f7a56] text-[#4f7a56] px-1.5 py-px">Runout matches {r.matched.length}/{r.total}</span>
  if (r.status === 'partial') return <span title={r.missing && r.missing.length ? `This pressing's runout also carries ${r.missing.join(' ')}, which you did not type.` : undefined} className="text-[10px] font-mono tracking-wider uppercase border border-border-strong text-text px-1.5 py-px">Runout partly matches {r.matched.length}/{r.total}</span>
  if (r.status === 'mismatch') return <span className="text-[10px] font-mono tracking-wider uppercase border border-[#b7791f] text-[#b7791f] px-1.5 py-px">Runout doesn&rsquo;t match</span>
  if (r.status === 'no_data') return <span title="Discogs has no runout text for this pressing, so it can't be checked" className="text-[10px] font-mono tracking-wider uppercase border border-border text-text-muted px-1.5 py-px">No runout on Discogs</span>
  return null
}

function ArtworkBadge({ art }) {
  if (!art) return null
  const why = [...(art.differences || []), ...(art.reasons || [])].join('\n')
  if (art.verdict === 'match') return <span title={why} className="text-[10px] font-mono tracking-wider uppercase border border-[#4f7a56] text-[#4f7a56] px-1.5 py-px">Label artwork matches</span>
  if (art.verdict === 'likely') return <span title={why} className="text-[10px] font-mono tracking-wider uppercase border border-[#4f7a56] text-[#4f7a56] px-1.5 py-px">Label looks similar</span>
  if (art.verdict === 'different') return <span title={why} className="text-[10px] font-mono tracking-wider uppercase border border-[#b7791f] text-[#b7791f] px-1.5 py-px">Label differs</span>
  return null
}

// One line of evidence under a pressing: the label colours seen on Discogs and what differs from the collector's label.
function ArtworkNote({ art }) {
  if (!art || (art.verdict === 'unknown' && !art.paper && !art.text)) return null
  const colours = [art.paper && `label ${art.paper}`, art.text && `text ${art.text}`].filter(Boolean).join(', ')
  const why = art.verdict === 'different' ? art.differences?.[0] : art.reasons?.[0]
  if (!colours && !why) return null
  return (
    <span className="block mt-0.5 text-[11px] text-text-muted">
      On Discogs: {colours || 'label photo'}{why ? `. ${why}` : ''}
    </span>
  )
}

function Badges({ c, popular, check, twins, runout, art }) {
  return (
    <span className="flex flex-wrap gap-1 mt-1">
      {c.entMatch?.fields.length > 0 && (
        <span title="Matches what you typed in the form" className="text-[10px] font-mono tracking-wider uppercase border border-accent text-accent px-1.5 py-px">Matches your entry: {c.entMatch.fields.join(', ')}</span>
      )}
      <RunoutBadge r={runout} />
      <ArtworkBadge art={art} />
      {check?.found && check.agree.length >= 2 && check.differ.length === 0 && (
        <span title={`MusicBrainz agrees on: ${check.agree.join(', ')}`} className="text-[10px] font-mono tracking-wider uppercase border border-[#4f7a56] text-[#4f7a56] px-1.5 py-px">2nd source agrees</span>
      )}
      {check?.found && check.differ.length > 0 && (
        <span title="Discogs and MusicBrainz disagree, so double-check these on your record" className="text-[10px] font-mono tracking-wider uppercase border border-[#b7791f] text-[#b7791f] px-1.5 py-px">2nd source differs: {check.differ.join(', ')}</span>
      )}
      {twins > 0 && (
        <span title="Same year, country, label, catalog number and edition. Only the runout etching tells them apart." className="text-[10px] font-mono tracking-wider uppercase border border-border-strong text-text-muted px-1.5 py-px">Looks identical to {twins} other{twins === 1 ? '' : 's'}</span>
      )}
      {c.kind && <span className="text-[10px] font-mono tracking-wider uppercase border border-border-strong px-1.5 py-px text-text">{c.kind}</span>}
      {c.barcodeMatch && <span className="text-[10px] font-mono tracking-wider uppercase border border-accent text-accent px-1.5 py-px">Barcode match</span>}
      {popular && <span className="text-[10px] font-mono tracking-wider uppercase border border-border text-text-muted px-1.5 py-px">Most common</span>}
    </span>
  )
}

// Guided "which pressing do you have?" — asks one easy question at a time,
// then shows photos side by side once only a few candidates are left.
function PressingFinder({ candidates, onPick, onCantTell, onReject = null, loadingId, barcode, entered = null, total = null, onLoadMore = null, wantMode = false }) {
  // What the user already typed in the form (label, catalogue no., country, year, edition).
  // Pressings that fit it are ranked first and badged, but nothing is hidden.
  const enteredKey = JSON.stringify(entered || {})
  const hasEntered = !!entered && Object.values(entered).some((v) => String(v || '').trim())
  const [showEverything, setShowEverything] = useState(false)
  const factsOn = hasFactsEntered(entered)
  // Everything, ranked by how well it fits what was typed.
  const ranked = useMemo(() => {
    const base = labelCandidates(candidates)
    if (!hasEntered) return base
    const scored = base.map((c, i) => ({ ...c, entMatch: matchEntered(c, entered), miss: mismatchesEntered(c, entered), _i: i }))
    return scored.sort((a, b) => a.miss.length - b.miss.length || b.entMatch.score - a.entMatch.score || a._i - b._i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, enteredKey])
  // Typed catalogue number, country and year narrow the list: pressings that contradict them drop out.
  // If nothing agrees with everything, the closest ones are kept so the list is never empty.
  const fit = useMemo(() => {
    if (!factsOn) return { list: ranked, closest: false, hidden: 0 }
    const best = Math.min(...ranked.map((c) => c.miss.length))
    const list = ranked.filter((c) => c.miss.length === best)
    return { list, closest: best > 0, hidden: ranked.length - list.length }
  }, [ranked, factsOn])
  const all = showEverything ? ranked : fit.list
  const [answers, setAnswers] = useState([])
  const [skipped, setSkipped] = useState(() => new Set())
  const [previews, setPreviews] = useState({})
  const [showAll, setShowAll] = useState(false)
  const [mb, setMb] = useState([])
  const [runoutText, setRunoutText] = useState(entered?.runout || '')
  const [fitsOnly, setFitsOnly] = useState(false)
  const requested = useRef(new Set())
  const [artResults, setArtResults] = useState({})
  const [artState, setArtState] = useState({ error: '', mine: null })
  const [artRetry, setArtRetry] = useState(0)
  const artFailed = useRef('')

  useEffect(() => {
    let cancelled = false
    if (!barcode) return undefined
    musicbrainzByBarcode(barcode).then(({ releases }) => { if (!cancelled) setMb(releases || []) })
    return () => { cancelled = true }
  }, [barcode])

  const remainingRaw = useMemo(
    () => answers.reduce((list, a) => applyAnswer(list, a.question, a.value), all),
    [all, answers]
  )
  const needIds = useMemo(() => remainingRaw.length > 1 && remainingRaw.length <= RUNOUT_LIMIT && lookAlikeCounts(remainingRaw).size > 0, [remainingRaw])
  const dedup = useMemo(() => collapseDuplicates(remainingRaw, previews, needIds), [remainingRaw, previews, needIds])
  const remaining = dedup.list
  const dedupePending = needIds && remainingRaw.some((c) => !previews[c.id])
  const question = useMemo(() => bestQuestion(remaining, skipped, wantMode), [remaining, skipped, wantMode])
  const popularId = useMemo(() => {
    const withHave = remaining.filter((c) => c.have != null)
    if (withHave.length < 2) return null
    return withHave.reduce((a, b) => ((b.have || 0) > (a.have || 0) ? b : a)).id
  }, [remaining])

  const bestEntered = useMemo(() => {
    const top = remaining[0]
    const second = remaining[1]
    if (!top?.entMatch || top.entMatch.score < 2) return false
    return !second || top.entMatch.score > (second.entMatch?.score || 0)
  }, [remaining])

  const compare = remaining.length > 0 && remaining.length <= 4
  const twinCounts = useMemo(() => lookAlikeCounts(remaining), [remaining])
  const checks = useMemo(() => new Map(remaining.map((c) => [c.id, crossCheck(c, mb)])), [remaining, mb])

  // Runout matching: the collector types what is etched near the label; each candidate's
  // Discogs runout text is compared with it. Indicative only, so it ranks and badges, never filters.
  const runoutOn = runoutText.trim().length >= 3 && remaining.length > 1 && remaining.length <= RUNOUT_LIMIT
  const runoutResults = useMemo(() => {
    const m = new Map()
    if (!runoutOn) return m
    // Pieces every candidate's runout shares (the catalogue prefix) cannot tell them apart, so they are ignored.
    const common = commonRunoutPieces(remaining.map((c) => previews[c.id]?.identifiers).filter(Boolean))
    for (const c of remaining) {
      const ids = previews[c.id]?.identifiers
      if (ids) m.set(c.id, compareMarkings({ matrixNumber: runoutText }, ids, { common }))
    }
    return m
  }, [runoutOn, runoutText, remaining, previews])
  const runoutLoading = runoutOn && remaining.some((c) => !previews[c.id])
  // Label artwork: the collector's label photos (kept from the photo reader) are compared with each pressing's
  // Discogs photos once the list is short enough. Results are cached per set of photos, so narrowing the list
  // only sends the pressings that have not been compared yet.
  const labelSet = getLabelPhotos()
  const artKey = (c) => `${labelSet.version}:${c.id}`
  const artReady = labelSet.photos.length > 0 && remaining.length > 1 && remaining.length <= ART_LIMIT && !dedupePending && remaining.every((c) => previews[c.id])
  const artPending = artReady && remaining.some((c) => !artResults[artKey(c)])
  const todoKey = artReady ? `${remaining.filter((c) => !artResults[artKey(c)]).map((c) => c.id).join(',')}:${labelSet.version}:${artRetry}` : ''
  useEffect(() => {
    if (!artReady) return undefined
    const todo = remaining.filter((c) => !artResults[artKey(c)])
    if (todo.length === 0 || artFailed.current === todoKey) return undefined
    let cancelled = false
    setArtState((s) => ({ ...s, error: '' }))
    compareLabelArtwork(labelSet, todo.map((c) => ({ c, pv: previews[c.id], title: `${summary(c)} \u00b7 ${detail(c)}` }))).then((r) => {
      if (cancelled) return
      if (r.error) { artFailed.current = todoKey; setArtState((s) => ({ ...s, error: r.error })); return }
      setArtResults((prev) => {
        const next = { ...prev }
        r.candidates.forEach((x) => { next[`${labelSet.version}:${x.id}`] = x })
        return next
      })
      setArtState({ error: '', mine: r.mine })
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todoKey])
  const artLoading = artPending && !artState.error
  const artOf = (c) => (artReady ? artResults[artKey(c)] : null)
  const shown = useMemo(() => {
    const useRunout = runoutOn && runoutResults.size > 0
    const useArt = artReady && remaining.some((c) => artResults[`${labelSet.version}:${c.id}`])
    if (!useRunout && !useArt) return remaining
    const score = (c) => {
      let s = 0
      if (useRunout) {
        const r = runoutResults.get(c.id)
        s += !r ? -1 : (r.status === 'match' ? 3 : r.status === 'partial' ? 2 : r.status === 'no_data' ? 1 : 0) * 100 + r.matched.length
      }
      if (useArt) s += (ART_SCORE[artResults[`${labelSet.version}:${c.id}`]?.verdict] ?? 0) * 40
      return s
    }
    const sorted = [...remaining].sort((a, b) => score(b) - score(a))
    // Optional: hide pressings whose Discogs runout clearly does not match what was entered (unknowns stay).
    return fitsOnly && useRunout ? sorted.filter((c) => runoutResults.get(c.id)?.status !== 'mismatch') : sorted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, runoutOn, runoutResults, artReady, artResults, labelSet.version, fitsOnly])
  const bestRunout = useMemo(() => {
    const strong = shown.filter((c) => runoutResults.get(c.id)?.status === 'match')
    return strong.length === 1 ? strong[0].id : null
  }, [shown, runoutResults])
  const allIdentical = remaining.length > 1 && twinCounts.size === remaining.length && new Set(remaining.map((c) => twinCounts.get(c.id))).size === 1 && twinCounts.get(remaining[0].id) === remaining.length - 1

  // With a short list, load each pressing's details so the rows can show what tells them apart.
  const preload = remainingRaw.length > 1 && remainingRaw.length <= RUNOUT_LIMIT
  useEffect(() => {
    if (!compare && !runoutOn && !needIds && !preload) return
    ;(needIds || preload ? remainingRaw : remaining).forEach(async (c) => {
      if (previews[c.id] || requested.current.has(c.id)) return
      requested.current.add(c.id)
      const { preview } = await discogsPreview(c.id)
      if (preview) setPreviews((p) => ({ ...p, [c.id]: preview }))
      else requested.current.delete(c.id)
    })
  }, [compare, runoutOn, needIds, preload, remainingRaw, remaining, previews])

  function answer(value, label) {
    setAnswers((a) => [...a, { question, value, label }])
  }
  function undoTo(i) {
    setAnswers((a) => a.slice(0, i))
    setSkipped(new Set())
  }

  if (all.length === 0) return null

  return (
    <div className="mb-3 max-w-xl border border-border rounded bg-surface p-3 font-sans">
      <p className="m-0 mb-2 font-mono text-[10px] tracking-wider uppercase text-text-faint">
        {remaining.length === 1 ? 'One pressing left' : `${remaining.length} possible pressing${remaining.length === 1 ? '' : 's'}`}
      </p>

      {needIds && dedupePending && (
        <p className="m-0 mb-2 text-[12px] text-text-faint">Checking for duplicate listings&hellip;</p>
      )}
      {dedup.removed > 0 && (
        <p className="m-0 mb-2 text-[12px] text-text-muted">
          {dedup.removed} duplicate Discogs listing{dedup.removed === 1 ? '' : 's'} of the same pressing {dedup.removed === 1 ? 'is' : 'are'} merged. Each one below is a genuinely different pressing.
        </p>
      )}

      {factsOn && (fit.hidden > 0 || showEverything) && (
        <p className="m-0 mb-2 text-[12px] text-text-muted">
          {showEverything
            ? `Showing all ${ranked.length}, best fits first. `
            : fit.closest
              ? `Nothing fits everything you entered, so these are the closest ${fit.list.length}. `
              : `${fit.list.length} fit what you entered; ${fit.hidden} that don't are hidden. `}
          <button type="button" onClick={() => { setShowEverything(!showEverything); setAnswers([]) }} className="text-accent bg-transparent border-0 p-0 underline cursor-pointer text-[12px]">
            {showEverything ? 'Show only the fits' : `Show all ${ranked.length}`}
          </button>
        </p>
      )}

      {((total != null && total > candidates.length) || onLoadMore) && (
        <p className="m-0 mb-2 text-[12px] text-text-muted">
          {total != null && total > candidates.length
            ? `Loaded ${candidates.length} of the ${total} pressings Discogs lists for this album. `
            : (wantMode ? 'Not seeing it? ' : 'Not seeing yours? ')}
          {onLoadMore && (
            <button type="button" onClick={onLoadMore} className="text-accent bg-transparent border-0 p-0 underline cursor-pointer text-[12px]">
              Search Discogs for ones matching what I typed
            </button>
          )}
        </p>
      )}

      {bestEntered && (
        <p className="m-0 mb-2 text-[12px] text-[#4f7a56]">The best match for what you typed is listed first. Check the photos before choosing.</p>
      )}

      {answers.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {answers.map((a, i) => (
            <button key={i} type="button" onClick={() => undoTo(i)} className="text-[12px] border border-border-strong rounded-full px-2.5 py-0.5 bg-bg text-text cursor-pointer">
              {a.label} ×
            </button>
          ))}
        </div>
      )}

      {question && remaining.length > 1 && (
        <div className="mb-3">
          <p className="m-0 text-[14px] font-semibold text-text">{question.ask}</p>
          <p className="m-0 mb-2 text-[12px] text-text-muted">{question.hint}</p>
          <div className="flex flex-wrap gap-2">
            {question.options.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => answer(o.value, question.flag ? `${o.label} \u2013 ${question.flag}` : o.value)}
                className="text-[13px] border border-border rounded px-3 py-1.5 bg-bg text-text cursor-pointer hover:border-accent"
              >
                {o.label || o.value} <span className="text-text-faint">{o.count}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSkipped((s) => new Set([...s, question.key]))}
              className="text-[13px] border border-dashed border-border rounded px-3 py-1.5 bg-transparent text-text-muted cursor-pointer hover:border-accent"
            >
              {wantMode ? 'Doesn’t matter' : 'Not sure'}
            </button>
          </div>
        </div>
      )}

      {allIdentical && (
        <div className="mb-3 border border-border-strong rounded p-2.5 bg-bg">
          <p className="m-0 text-[13px] font-semibold text-text">These can't be told apart from the outside</p>
          <p className="m-0 mt-1 text-[12px] text-text-muted">They share the same year, country, label, catalog number and edition. The difference is the matrix / runout text etched into the smooth ring of vinyl between the grooves and the label. Take the record out, tilt it in the light, and type what you see in the box below. If you can't read it, choose "I can't tell" and the listing will be marked as not confirmed.</p>
        </div>
      )}

      {remaining.length > 1 && remaining.length <= RUNOUT_LIMIT && (
        <div className="mb-3 border border-border rounded p-2.5 bg-bg">
          <p className="m-0 text-[13px] font-semibold text-text">Compare the label artwork and colours</p>
          {labelSet.photos.length === 0 ? (
            <p className="m-0 mt-1 text-[12px] text-text-muted">
              Add a photo of the printed centre label with the runout photos below. Labels differ between pressings in paper colour (a white promo label versus a coloured one), text colour (black versus silver), logo and layout, and your photos are compared with each pressing&rsquo;s Discogs photos.
            </p>
          ) : remaining.length > ART_LIMIT ? (
            <p className="m-0 mt-1 text-[12px] text-text-muted">Your label photos are ready. Once {ART_LIMIT} or fewer pressings are left, they&rsquo;re compared automatically with each one&rsquo;s Discogs photos.</p>
          ) : (
            <>
              {(dedupePending || remaining.some((c) => !previews[c.id])) && <p className="m-0 mt-1 text-[12px] text-text-faint">Loading the Discogs photos&hellip;</p>}
              {artLoading && <p className="m-0 mt-1 text-[12px] text-text-faint">Comparing your label photos with the Discogs photos&hellip;</p>}
              {artState.error && (
                <p className="m-0 mt-1 text-[12px] text-[#b7791f]">
                  {artState.error}{' '}
                  <button type="button" onClick={() => { artFailed.current = ''; setArtState((x) => ({ ...x, error: '' })); setArtRetry((n) => n + 1) }} className="text-accent bg-transparent border-0 p-0 underline cursor-pointer text-[12px]">Try again</button>
                </p>
              )}
              {artReady && !artPending && artState.mine && (
                <p className="m-0 mt-1 text-[12px] text-text-muted">
                  Your label: {[artState.mine.paper && `paper ${artState.mine.paper}`, artState.mine.text && `text ${artState.mine.text}`, artState.mine.logo && `logo ${artState.mine.logo}`].filter(Boolean).join(' \u00b7 ') || 'not clear in your photos'}
                  {artState.mine.lightingNote ? `. ${artState.mine.lightingNote}` : ''}
                  {' '}Pressings with a matching label are listed first. Check the photos before choosing.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {remaining.length > 1 && remaining.length <= RUNOUT_LIMIT && (
        <div className="mb-3 border border-border rounded p-2.5 bg-bg">
          <label className="block text-[13px] font-semibold text-text" htmlFor="pf-runout">Read the runout (optional)</label>
          <p className="m-0 mb-1.5 text-[12px] text-text-muted">The text etched in the smooth ring between the last groove and the label, for example &ldquo;ST-A-694612 -1&rdquo;. Type the longer codes; short marks like &ldquo;A1&rdquo; are ignored. We compare it with each pressing&rsquo;s Discogs runout text.</p>
          <input
            id="pf-runout"
            type="text"
            value={runoutText}
            onChange={(e) => setRunoutText(e.target.value)}
            placeholder="Type what you see"
            autoComplete="off"
            className="w-full text-[13px] border border-border rounded px-2.5 py-1.5 bg-surface text-text"
          />
          <RunoutPhotoButton className="mt-1.5" onText={(t) => setRunoutText(t)} onEdit={(t) => setRunoutText(t)} />
          {runoutOn && runoutLoading && <p className="m-0 mt-1.5 text-[12px] text-text-faint">Checking Discogs&hellip;</p>}
          {runoutOn && !runoutLoading && runoutResults.size > 0 && (() => {
            const vals = [...runoutResults.values()]
            const n = (st) => vals.filter((r) => r.status === st).length
            const m = n('match'); const p = n('partial'); const x = n('mismatch'); const nd = n('no_data')
            if (vals.every((r) => r.status === 'common_only')) return null
            return (
              <p className="m-0 mt-1.5 text-[12px] text-text-muted">
                Of {remaining.length} pressings: {m} match your etchings, {p} match partly, {x} don&rsquo;t match{nd ? `, ${nd} have no runout listed on Discogs` : ''}.{' '}
                {x > 0 && (
                  <button type="button" onClick={() => setFitsOnly((v) => !v)} className="text-accent bg-transparent border-0 p-0 underline cursor-pointer text-[12px]">
                    {fitsOnly ? `Show the ${x} that don\u2019t match` : `Hide the ${x} that don\u2019t match`}
                  </button>
                )}
              </p>
            )
          })()}
          {runoutOn && !runoutLoading && bestRunout && <p className="m-0 mt-1.5 text-[12px] text-[#4f7a56]">One pressing matches your runout. It&rsquo;s listed first. Check the photos before choosing.</p>}
          {runoutOn && !runoutLoading && runoutResults.size > 0 && [...runoutResults.values()].every((r) => r.status === 'common_only') && (
            <p className="m-0 mt-1.5 text-[12px] text-text-muted">What you typed is the same on every pressing here. Add the short code next to it, such as A3, B3 or 1A, which is what separates them.</p>
          )}
          {runoutOn && !runoutLoading && !bestRunout && runoutResults.size > 0 && ![...runoutResults.values()].some((r) => r.status === 'match' || r.status === 'common_only') && (
            <p className="m-0 mt-1.5 text-[12px] text-text-muted">No pressing matches clearly. Discogs may not list this runout, or a character was misread. You can still pick by photos.</p>
          )}
          {runoutOn && !runoutLoading && !bestRunout && [...runoutResults.values()].filter((r) => r.status === 'match').length > 1 && (
            <p className="m-0 mt-1.5 text-[12px] text-text-muted">Several pressings share this runout text. Use the photos and the other details to choose.</p>
          )}
        </div>
      )}

      {compare ? (
        <div className={`grid gap-2 ${shown.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {shown.map((c) => {
            const pv = previews[c.id]
            const imgs = (pv?.images || []).slice(0, 3)
            return (
              <div key={c.id} className="border border-border rounded p-2 bg-bg flex flex-col gap-2">
                <div className="flex gap-1">
                  {(imgs.length ? imgs : [{ thumb: c.thumb }]).map((im, i) => (
                    <img key={i} src={im.thumb || PLACEHOLDER} alt="" className="w-1/3 aspect-square object-cover rounded bg-border" style={imgs.length ? undefined : { width: 72, height: 72 }} />
                  ))}
                </div>
                <div>
                  <p className="m-0 text-[13px] font-semibold text-text">{summary(c)}</p>
                  <p className="m-0 text-[12px] text-text-muted">{detail(c)}</p>
                  <Traits c={c} />
                  <Extras pv={previews[c.id]} />
                  {runoutLines(pv).length > 0 && (
                    <span className="block mt-1 font-mono text-[11px] text-text break-all">Runout on Discogs: {runoutLines(pv).join(' | ')}</span>
                  )}
                  {c.dupes > 0 && <span className="block mt-1 text-[11px] text-text-faint">Discogs lists {c.dupes + 1} entries for this exact pressing.</span>}
                  <ArtworkNote art={artOf(c)} />
                  <Badges c={c} popular={c.id === popularId} check={checks.get(c.id)} twins={twinCounts.get(c.id)} runout={runoutResults.get(c.id)} art={artOf(c)} />
                </div>
                <div className="mt-auto flex flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={loadingId === c.id}
                    onClick={() => onPick(c, { runout: runoutResults.get(c.id)?.status, dupIds: dedup.dupIds.get(c.id) || [], rank: shown.findIndex((x) => x.id === c.id) + 1, listSize: shown.length, art: artOf(c)?.verdict || null })}
                    className="text-[13px] bg-accent text-bg border-0 rounded px-3 py-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {loadingId === c.id ? 'Loading...' : (wantMode ? 'This is the one I want' : 'This is mine')}
                  </button>
                  {onReject && (
                    <button
                      type="button"
                      onClick={() => onReject([c.id, ...(dedup.dupIds.get(c.id) || [])])}
                      className="text-[12px] text-text-muted bg-transparent border border-border rounded px-3 py-1 cursor-pointer hover:border-accent"
                    >
                      Not a match
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
          {(showAll ? shown : shown.slice(0, 8)).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onPick(c, { runout: runoutResults.get(c.id)?.status, dupIds: dedup.dupIds.get(c.id) || [], rank: shown.findIndex((x) => x.id === c.id) + 1, listSize: shown.length, art: artOf(c)?.verdict || null })}
              disabled={loadingId === c.id}
              className="flex items-center gap-3 bg-bg border border-border rounded px-3 py-2 text-left cursor-pointer hover:border-accent disabled:opacity-60"
            >
              <img src={c.thumb || PLACEHOLDER} alt="" className="w-10 h-10 object-cover rounded flex-shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] text-text">{summary(c)}</span>
                <span className="block text-[12px] text-text-muted">{detail(c)}</span>
                <Traits c={c} />
                  <Extras pv={previews[c.id]} />
                <ArtworkNote art={artOf(c)} />
                <Badges c={c} popular={c.id === popularId} check={checks.get(c.id)} twins={twinCounts.get(c.id)} runout={runoutResults.get(c.id)} art={artOf(c)} />
              </span>
            </button>
          ))}
          {remaining.length > 8 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[12px] text-accent bg-transparent border-0 p-0 text-left cursor-pointer">
              {showAll ? 'Show fewer' : `Show all ${remaining.length}`}
            </button>
          )}
        </div>
      )}

      {remaining.some((c) => c.barcodeMatch) && (
        <p className="m-0 mt-2 text-[11px] text-text-faint">Barcode match = this pressing lists the barcode you scanned. Other pressings of the album are shown too, since barcodes are often reused.</p>
      )}

      <button
        type="button"
        onClick={() => onCantTell(remaining.length ? remaining : all)}
        className="mt-3 text-[12px] text-text-muted bg-transparent border-0 p-0 underline cursor-pointer"
      >
        {wantMode ? 'I’m not sure which pressing I want' : 'I can’t tell which one is mine'}
      </button>
    </div>
  )
}

export default PressingFinder
