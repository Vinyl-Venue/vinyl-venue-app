import { useEffect, useMemo, useRef, useState } from 'react'
import { discogsPreview } from '../utils'
import { labelCandidates, matchEntered, mismatchesEntered } from './narrowPressings'
import { compareMarkings, commonRunoutPieces } from './pressingMarkings'
import { getLabelPhotos } from '../readRunout'
import { compareLabelArtwork } from './labelCompare'

// Side-by-side comparison of the pressing the collector picked with up to three others from the same
// Discogs results. Every row is checked for differences between the pressings, the differences are
// highlighted, and a summary says what to look for on the record to tell them apart.

const MAX_OTHERS = 3
const LETTERS = ['A', 'B', 'C', 'D']
const RUNOUT_KIND = /matrix|runout|etch|stamper/i
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

const WHERE = {
  year: 'Look for a year on the label or the back cover. A copyright year is not always the pressing year.',
  country: 'Look for “Made in …” on the label or the back cover.',
  label: 'Compare the logo and company name on your label.',
  catno: 'Compare the catalogue number printed on your label, spine and back cover.',
  format: 'Check your sleeve (gatefold, inserts, stickers) and any notes printed on the record.',
  runout: 'Look in the smooth dead wax by the label for these etchings.',
  barcode: 'Compare the barcode on your back cover.',
  other: 'Look for these codes and credits on your label and sleeve.',
  art: 'Compare label colours, text colour, logo and layout with the photos.'
}

function summaryOf(c) {
  return [c.year, c.country].filter(Boolean).join(' · ') || c.title || 'Pressing'
}
function detailOf(c) {
  return [c.label, c.catno].filter(Boolean).join(' · ')
}

// Format words from Discogs' format block, or from the short format string when the details haven't loaded.
function formatTokens(c, pv) {
  if (pv?.formats?.length) {
    const out = []
    pv.formats.forEach((f) => {
      if (f.name) out.push(f.name)
      if (Number(f.qty) > 1) out.push(`${f.qty}×`)
      ;(f.descriptions || []).forEach((d) => out.push(d))
      if (f.text) out.push(f.text)
    })
    return [...new Set(out.map((t) => String(t).trim()).filter(Boolean))]
  }
  return String(c.format || '').split(',').map((t) => t.trim()).filter(Boolean)
}
const runoutOf = (pv) => (pv ? (pv.identifiers || []).filter((i) => RUNOUT_KIND.test(i.type || '') && i.value).map((i) => String(i.value).trim()) : null)
const barcodeOf = (pv) => (pv ? (pv.identifiers || []).filter((i) => /barcode/i.test(i.type || '') && i.value).map((i) => String(i.value).trim()) : null)
const otherOf = (pv) => (pv ? (pv.identifiers || []).filter((i) => !RUNOUT_KIND.test(i.type || '') && !/barcode/i.test(i.type || '') && i.value).map((i) => `${i.type ? `${i.type}: ` : ''}${i.value}`.trim()).slice(0, 6) : null)

// For a row whose cells are lists of values, a value "differs" when not every pressing carries it.
function uniqueFlags(lists) {
  const known = lists.filter((l) => l !== null)
  return lists.map((l) => (l === null ? new Set() : new Set(l.filter((v) => !known.every((k) => k.some((x) => norm(x) === norm(v)))).map(norm))))
}

function Chip({ children, hot }) {
  return (
    <span className={`inline-block text-[11px] rounded px-1.5 py-px mr-1 mb-1 border ${hot ? 'bg-[#fbf0d9] border-[#b7791f] text-text font-semibold' : 'border-border text-text-muted'}`}>
      {children}
    </span>
  )
}

const VERDICT = {
  match: ['Matches your label photos', 'text-[#4f7a56] border-[#4f7a56]'],
  likely: ['Looks similar', 'text-[#4f7a56] border-[#4f7a56]'],
  different: ['Differs from your label', 'text-[#b7791f] border-[#b7791f]'],
  unknown: ['Label photo unclear', 'text-text-faint border-border']
}

export default function PressingCompare({ pool, selectedId, selectedDetails = null, entered = null, onPick, onReject, loadingId = null }) {
  const sel = String(selectedId)
  const [chosen, setChosen] = useState([])
  const [showAllChoices, setShowAllChoices] = useState(false)
  const [previews, setPreviews] = useState({})
  const requested = useRef(new Set())
  const [artResults, setArtResults] = useState({})
  const [artError, setArtError] = useState('')
  const [artRetry, setArtRetry] = useState(0)
  const artFailed = useRef('')

  // Everything parsed once so the same ranking and "fits what you entered" checks the finder uses apply here.
  const enriched = useMemo(() => {
    const list = pool.map((c) => ({ ...c }))
    if (!list.some((c) => String(c.id) === sel) && selectedDetails) {
      list.push({ id: selectedId, title: selectedDetails.title || '', year: selectedDetails.year, country: selectedDetails.country, label: selectedDetails.label, catno: selectedDetails.catno, format: selectedDetails.format || '', thumb: '' })
    }
    const out = labelCandidates(list)
    const hasEntered = !!entered && Object.values(entered).some((v) => String(v || '').trim())
    return out.map((c, i) => ({ ...c, _i: i, ent: hasEntered ? matchEntered(c, entered) : { score: 0, fields: [] }, miss: hasEntered ? mismatchesEntered(c, entered) : [] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, selectedId, JSON.stringify(entered || {})])

  const selected = enriched.find((c) => String(c.id) === sel)
  const others = useMemo(
    () => enriched.filter((c) => String(c.id) !== sel).sort((a, b) => a.miss.length - b.miss.length || b.ent.score - a.ent.score || a._i - b._i),
    [enriched, sel]
  )
  const chosenIds = chosen.filter((id) => others.some((c) => String(c.id) === id))
  const columns = useMemo(() => [selected, ...chosenIds.map((id) => others.find((c) => String(c.id) === id))].filter(Boolean), [selected, chosenIds.join(','), others])

  // Load each shown pressing's Discogs details (photos, runout text, format notes, identifiers).
  useEffect(() => {
    columns.forEach(async (c) => {
      const id = String(c.id)
      if (previews[id] || requested.current.has(id)) return
      requested.current.add(id)
      const { preview } = await discogsPreview(c.id)
      if (preview) setPreviews((p) => ({ ...p, [id]: preview }))
      else requested.current.delete(id)
    })
  }, [columns, previews])

  function toggle(id) {
    const key = String(id)
    setChosen((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : prev.length >= MAX_OTHERS ? prev : [...prev, key]))
  }

  const loaded = columns.every((c) => previews[String(c.id)])
  const pvs = columns.map((c) => previews[String(c.id)] || null)

  // Label artwork and colours against the collector's own label photos (kept from the photo reader).
  const labelSet = getLabelPhotos()
  const artKey = (c) => `${labelSet.version}:${c.id}`
  const artReady = labelSet.photos.length > 0 && columns.length > 1 && loaded
  const artTodo = artReady ? columns.filter((c) => !artResults[artKey(c)]) : []
  const todoKey = artReady ? `${artTodo.map((c) => c.id).join(',')}:${labelSet.version}:${artRetry}` : ''
  useEffect(() => {
    if (!artReady || artTodo.length === 0 || artFailed.current === todoKey) return undefined
    let cancelled = false
    setArtError('')
    compareLabelArtwork(labelSet, artTodo.map((c) => ({ c, pv: previews[String(c.id)], title: `${summaryOf(c)} · ${detailOf(c)}` }))).then((r) => {
      if (cancelled) return
      if (r.error) { artFailed.current = todoKey; setArtError(r.error); return }
      setArtResults((prev) => {
        const next = { ...prev }
        r.candidates.forEach((x) => { next[`${labelSet.version}:${x.id}`] = x })
        return next
      })
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todoKey])
  const artLoading = artReady && artTodo.length > 0 && !artError

  // ---------- rows ----------
  const rows = useMemo(() => {
    const out = []
    const scalar = (key, label, get, note) => {
      const vals = columns.map(get)
      const normed = vals.map(norm)
      const present = normed.filter(Boolean)
      if (present.length === 0) return
      out.push({ key, label, kind: 'scalar', vals, differs: new Set(normed).size > 1, note })
    }
    scalar('year', 'Year', (c) => (c.year ? String(c.year) : ''))
    scalar('country', 'Country', (c) => c.country || '')
    scalar('label', 'Label', (c) => c.label || '')
    scalar('catno', 'Catalogue no.', (c) => c.catno || '')

    const fmt = columns.map((c, i) => formatTokens(c, pvs[i]))
    const fmtFlags = uniqueFlags(fmt)
    out.push({ key: 'format', label: 'Format and edition', kind: 'list', lists: fmt, flags: fmtFlags, differs: fmtFlags.some((s) => s.size > 0) })

    const runouts = pvs.map(runoutOf)
    if (runouts.some((l) => l && l.length > 0)) {
      const flags = uniqueFlags(runouts)
      out.push({ key: 'runout', label: 'Runout text on Discogs', kind: 'list', mono: true, lists: runouts, flags, differs: flags.some((s) => s.size > 0), emptyText: 'Discogs lists none' })
    }
    const typed = String(entered?.runout || '').trim()
    if (typed.length >= 3 && runouts.some((l) => l && l.length > 0)) {
      const common = commonRunoutPieces(pvs.filter(Boolean).map((p) => p.identifiers))
      const res = pvs.map((p) => (p ? compareMarkings({ matrixNumber: typed }, p.identifiers, { common }) : null))
      out.push({ key: 'runoutmatch', label: 'Your runout vs Discogs', kind: 'runoutmatch', res, differs: new Set(res.map((r) => r?.status)).size > 1 })
    }
    const barcodes = pvs.map(barcodeOf)
    if (barcodes.some((l) => l && l.length > 0)) {
      const flags = uniqueFlags(barcodes)
      out.push({ key: 'barcode', label: 'Barcode', kind: 'list', mono: true, lists: barcodes, flags, differs: flags.some((s) => s.size > 0), emptyText: 'none listed' })
    }
    const others2 = pvs.map(otherOf)
    if (others2.some((l) => l && l.length > 0)) {
      const flags = uniqueFlags(others2)
      out.push({ key: 'other', label: 'Other codes and credits', kind: 'list', lists: others2, flags, differs: flags.some((s) => s.size > 0), emptyText: 'none listed' })
    }
    if (artReady) {
      const res = columns.map((c) => artResults[artKey(c)] || null)
      const done = res.filter(Boolean)
      if (done.length > 0) {
        const colourKey = (r) => `${norm(r?.paper)}|${norm(r?.text)}`
        out.push({ key: 'art', label: 'Label artwork vs your photos', kind: 'art', res, differs: new Set(done.map((r) => r.verdict)).size > 1 || new Set(done.map(colourKey)).size > 1 })
      }
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, previews, artResults, artReady, entered?.runout])

  // ---------- "what to look for" ----------
  const findings = useMemo(() => {
    const name = (i) => `${LETTERS[i]} (${summaryOf(columns[i])})`
    const list = []
    for (const r of rows) {
      if (!r.differs) continue
      if (r.kind === 'scalar') {
        list.push({ key: r.key, title: `${r.label} differs`, detail: columns.map((c, i) => `${LETTERS[i]}: ${r.vals[i] || 'not listed'}`).join('  ·  '), where: WHERE[r.key] })
      } else if (r.kind === 'list') {
        const parts = []
        columns.forEach((c, i) => {
          const only = (r.lists[i] || []).filter((v) => r.flags[i].has(norm(v)))
          if (only.length) parts.push(`${LETTERS[i]} lists ${only.slice(0, 4).join(', ')}${only.length > 4 ? '…' : ''}`)
        })
        if (parts.length) list.push({ key: r.key, title: r.key === 'format' ? 'Format and edition notes differ' : r.key === 'runout' ? 'Runout etchings differ' : `${r.label} differ`, detail: parts.join('  ·  '), where: WHERE[r.key] })
      } else if (r.kind === 'runoutmatch') {
        const label = { match: 'matches', partial: 'partly matches', mismatch: 'does not match', no_data: 'has no runout on Discogs', common_only: 'cannot be told apart', nothing_entered: '' }
        list.push({ key: r.key, title: 'Your runout fits some better than others', detail: columns.map((c, i) => `${LETTERS[i]} ${label[r.res[i]?.status] || '…'}`).join('  ·  '), where: 'Re-check your etching against the runout lines listed above; fix any misread characters in the Etched in the vinyl fields.' })
      } else if (r.kind === 'art') {
        const diffs = columns.map((c, i) => (r.res[i]?.verdict === 'different' ? `${LETTERS[i]}: ${r.res[i].differences?.[0] || 'label looks different'}` : null)).filter(Boolean)
        const cols = columns.map((c, i) => (r.res[i]?.paper || r.res[i]?.text ? `${LETTERS[i]}: label ${r.res[i].paper || '?'}, text ${r.res[i].text || '?'}` : null)).filter(Boolean)
        list.push({ key: r.key, title: 'Label artwork and colours differ', detail: [...diffs, ...cols].join('  ·  '), where: WHERE.art })
      }
    }
    const order = ['runoutmatch', 'runout', 'catno', 'art', 'label', 'country', 'year', 'format', 'barcode', 'other']
    list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    void name
    return list
  }, [rows, columns])
  const same = rows.filter((r) => !r.differs && r.kind !== 'runoutmatch' && r.kind !== 'art').map((r) => r.label.toLowerCase())

  const gridStyle = { display: 'grid', gridTemplateColumns: `96px repeat(${columns.length}, minmax(165px, 1fr))` }
  const cell = 'p-2 border-t border-border text-[12px]'

  if (!selected) return null

  return (
    <div className="mt-3 border border-border rounded bg-surface p-3 font-sans max-w-full">
      <p className="m-0 text-[14px] font-semibold text-text">Compare pressings side by side</p>
      <p className="m-0 mb-2 text-[12px] text-text-muted">
        Tick up to {MAX_OTHERS} other pressings from your results to put beside the one you picked. Differences are highlighted and summed up below the table, so you know what to check on your record.
      </p>

      {others.length === 0 ? (
        <p className="m-0 text-[12px] text-text-muted">There are no other pressings left to compare.</p>
      ) : (
        <div className="mb-3 flex flex-col gap-1 max-h-56 overflow-y-auto border border-border rounded p-1.5 bg-bg">
          {(showAllChoices ? others : others.slice(0, 8)).map((c) => {
            const on = chosenIds.includes(String(c.id))
            const full = !on && chosenIds.length >= MAX_OTHERS
            return (
              <label key={c.id} className={`flex items-center gap-2 px-1.5 py-1 rounded cursor-pointer ${on ? 'bg-surface' : ''} ${full ? 'opacity-50' : ''}`}>
                <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(c.id)} className="flex-shrink-0" />
                {c.thumb ? <img src={c.thumb} alt="" className="w-8 h-8 object-cover rounded flex-shrink-0" /> : <span className="w-8 h-8 rounded bg-border flex-shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] text-text truncate">{summaryOf(c)}</span>
                  <span className="block text-[11px] text-text-muted truncate">{[detailOf(c), [...c.tokens].join(', ')].filter(Boolean).join(' · ')}</span>
                </span>
                {c.ent.fields.length > 0 && <span className="text-[10px] font-mono uppercase text-accent flex-shrink-0">fits your entry</span>}
              </label>
            )
          })}
          {others.length > 8 && (
            <button type="button" onClick={() => setShowAllChoices((v) => !v)} className="text-[12px] text-accent bg-transparent border-0 p-1 text-left cursor-pointer">
              {showAllChoices ? 'Show fewer' : `Show all ${others.length}`}
            </button>
          )}
        </div>
      )}

      {columns.length < 2 ? (
        <p className="m-0 text-[12px] text-text-muted">Tick at least one pressing above to compare it with your pick.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <div style={{ ...gridStyle, minWidth: 96 + columns.length * 165 }} className="text-text">
              {/* header */}
              <div className="p-2" />
              {columns.map((c, i) => {
                const pv = pvs[i]
                const img = pv?.images?.[0]?.thumb || c.thumb
                const isSel = i === 0
                return (
                  <div key={c.id} className="p-2 flex flex-col gap-1.5">
                    <div className="flex items-start gap-2">
                      <span className={`flex-shrink-0 w-5 h-5 rounded-full text-[11px] flex items-center justify-center ${isSel ? 'bg-accent text-bg' : 'bg-border text-text'}`}>{LETTERS[i]}</span>
                      {img ? <img src={img} alt="" className="w-10 h-10 object-cover rounded flex-shrink-0" /> : null}
                    </div>
                    <div>
                      <p className="m-0 text-[12px] font-semibold">{summaryOf(c)}</p>
                      <p className="m-0 text-[11px] text-text-muted">{isSel ? 'The one you picked' : 'Option to compare'}</p>
                    </div>
                    {c.ent.fields.length > 0 && <span className="text-[10px] font-mono uppercase text-accent">Matches your entry: {c.ent.fields.join(', ')}</span>}
                    {c.miss.length > 0 && <span className="text-[10px] font-mono uppercase text-[#b7791f]">Differs from your entry: {c.miss.join(', ')}</span>}
                    {!isSel && (
                      <div className="flex flex-col gap-1">
                        <button type="button" disabled={loadingId === c.id} onClick={() => onPick(c)} className="text-[12px] bg-accent text-bg border-0 rounded px-2 py-1 cursor-pointer disabled:opacity-60">
                          {loadingId === c.id ? 'Loading...' : 'This is mine'}
                        </button>
                        <button type="button" onClick={() => { setChosen((prev) => prev.filter((x) => x !== String(c.id))); onReject([c.id]) }} className="text-[11px] text-text-muted bg-transparent border border-border rounded px-2 py-1 cursor-pointer hover:border-accent">
                          Not a match
                        </button>
                        <button type="button" onClick={() => toggle(c.id)} className="text-[11px] text-text-muted bg-transparent border-0 p-0 underline cursor-pointer text-left">Remove from comparison</button>
                      </div>
                    )}
                  </div>
                )
              })}

              {/* photos */}
              <div className={`${cell} text-text-muted font-semibold`}>Photos</div>
              {columns.map((c, i) => (
                <div key={c.id} className={cell}>
                  {pvs[i] ? (
                    <div className="grid grid-cols-3 gap-1">
                      {(pvs[i].images || []).slice(0, 6).map((im, k) => (
                        <a key={k} href={im.full || im.thumb} target="_blank" rel="noreferrer" title="Open larger">
                          <img src={im.thumb} alt="" className="w-full aspect-square object-cover rounded bg-border" />
                        </a>
                      ))}
                    </div>
                  ) : <span className="text-text-faint">Loading&hellip;</span>}
                </div>
              ))}

              {/* data rows */}
              {rows.map((r) => (
                <div key={r.key} style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'subgrid' }} className={r.differs ? 'bg-[#fdf8ec]' : ''}>
                  <div className={`${cell} font-semibold ${r.differs ? 'text-[#8a5a12]' : 'text-text-muted'}`}>
                    {r.label}
                    {r.differs && <span className="block text-[10px] font-mono uppercase tracking-wider">differs</span>}
                  </div>
                  {columns.map((c, i) => (
                    <div key={c.id} className={cell}>
                      {r.kind === 'scalar' && (
                        <span className={r.differs ? 'font-semibold' : 'text-text-muted'}>
                          {r.vals[i] || <span className="text-text-faint font-normal">not listed</span>}
                        </span>
                      )}
                      {r.kind === 'list' && (
                        r.lists[i] === null ? <span className="text-text-faint">Loading&hellip;</span>
                          : r.lists[i].length === 0 ? <span className="text-text-faint">{r.emptyText || 'none'}</span>
                            : r.mono
                              ? r.lists[i].map((v, k) => (
                                <span key={k} className={`block font-mono text-[11px] break-all mb-0.5 ${r.flags[i].has(norm(v)) ? 'bg-[#fbf0d9] text-text font-semibold px-1 rounded' : 'text-text-muted'}`}>{v}</span>
                              ))
                              : r.lists[i].map((v, k) => <Chip key={k} hot={r.flags[i].has(norm(v))}>{v}</Chip>)
                      )}
                      {r.kind === 'runoutmatch' && (() => {
                        const st = r.res[i]?.status
                        const t = { match: ['Matches yours', 'text-[#4f7a56]'], partial: ['Partly matches', 'text-[#8a5a12]'], mismatch: ['Does not match', 'text-[#b7791f]'], no_data: ['Discogs lists none', 'text-text-faint'], common_only: ['Same on all', 'text-text-faint'] }[st]
                        return t ? <span className={`font-semibold ${t[1]}`}>{t[0]}</span> : <span className="text-text-faint">&hellip;</span>
                      })()}
                      {r.kind === 'art' && (() => {
                        const a = r.res[i]
                        if (!a) return <span className="text-text-faint">{artLoading ? 'Comparing…' : '…'}</span>
                        const v = VERDICT[a.verdict] || VERDICT.unknown
                        return (
                          <span className="block">
                            <span className={`inline-block text-[10px] font-mono uppercase tracking-wider border px-1.5 py-px ${v[1]}`}>{v[0]}</span>
                            {(a.paper || a.text) && <span className="block mt-1 text-text-muted">Label {a.paper || '?'}, text {a.text || '?'}</span>}
                            {a.differences?.[0] && <span className="block mt-0.5 text-[11px] text-[#8a5a12]">{a.differences[0]}</span>}
                          </span>
                        )
                      })()}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {!loaded && <p className="m-0 mt-2 text-[12px] text-text-faint">Loading the Discogs details for each pressing&hellip;</p>}
          {artLoading && <p className="m-0 mt-2 text-[12px] text-text-faint">Comparing your label photos with the Discogs photos&hellip;</p>}
          {artError && (
            <p className="m-0 mt-2 text-[12px] text-[#b7791f]">
              {artError}{' '}
              <button type="button" onClick={() => { artFailed.current = ''; setArtError(''); setArtRetry((n) => n + 1) }} className="text-accent bg-transparent border-0 p-0 underline cursor-pointer text-[12px]">Try again</button>
            </p>
          )}
          {labelSet.photos.length === 0 && (
            <p className="m-0 mt-2 text-[12px] text-text-faint">Read your photos with the photo tool (include the centre label) to also compare label colours and artwork here.</p>
          )}

          {loaded && (
            <div className="mt-3 border border-border rounded p-2.5 bg-bg">
              <p className="m-0 text-[13px] font-semibold text-text">What to look for</p>
              {findings.length === 0 ? (
                <p className="m-0 mt-1 text-[12px] text-text-muted">Nothing on Discogs tells these pressings apart. They share the same details, so only the etching in the dead wax or the label artwork can separate them.</p>
              ) : (
                <ul className="m-0 mt-1.5 pl-0 list-none">
                  {findings.map((f) => (
                    <li key={f.key} className="mb-2">
                      <span className="block text-[12px] font-semibold text-text">{f.title}</span>
                      {f.detail && <span className="block text-[12px] text-text">{f.detail}</span>}
                      <span className="block text-[11px] text-text-muted">{f.where}</span>
                    </li>
                  ))}
                </ul>
              )}
              {same.length > 0 && <p className="m-0 mt-1 text-[11px] text-text-faint">The same on every pressing here, so no use for telling them apart: {same.join(', ')}.</p>}
              <p className="m-0 mt-1 text-[11px] text-text-faint">Discogs entries are written by collectors, so a missing detail does not prove a pressing lacks it. Check your record before choosing.</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
