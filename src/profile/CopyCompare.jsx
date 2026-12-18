import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../supabaseClient'
import { SOURCES } from '../history/eventData'

// Side-by-side comparison of several copies (or pressings) of one album. One column per copy,
// every row checked for differences, and "Only differences" hides the rows that are identical so
// what sets the copies apart stands out. The owner also sees their private rows: what they paid,
// when and where they got each copy, and whether it is listed. Visitors only see public details.

const MAX_COLUMNS = 4
const LETTERS = ['A', 'B', 'C', 'D']
const norm = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const sourceLabel = (v) => SOURCES.find((s) => s.value === v)?.label || v || ''
const money = (n) => (n == null || n === '' ? '' : `$${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const LISTING = { fixed: 'For sale', trade: 'Open to trade', auction: 'Auction' }

function formatDate(d) {
  if (!d) return ''
  const [y, m, day] = String(d).split('-').map(Number)
  if (!y) return ''
  return new Date(y, (m || 1) - 1, day || 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function buildRows(isOwn, eventsFor) {
  const rows = [
    { group: 'Condition', rows: [
      ['Media', (a) => a.mediaCondition],
      ['Sleeve', (a) => a.sleeveCondition]
    ] },
    { group: 'Pressing', rows: [
      ['Pressing year', (a) => a.pressingYear],
      ['Country', (a) => a.pressingCountry],
      ['Label', (a) => a.label],
      ['Catalog #', (a) => a.catalogNumber],
      ['Format', (a) => a.format],
      ['Colour', (a) => a.vinylColor],
      ['Edition', (a) => a.edition],
      ['Copy number', (a) => (a.copyNumber ? `No. ${a.copyNumber}${a.editionSize ? `/${a.editionSize}` : ''}` : '')],
      ['Barcode', (a) => a.barcode]
    ] },
    { group: 'Markings', rows: [
      ['Matrix / runout', (a) => a.matrixNumber],
      ['Dead wax', (a) => a.deadwax]
    ] },
    { group: 'Tags and notes', rows: [
      ['Special tags', (a) => (a.specialTags || []).join(', ')],
      ['Notes', (a) => a.notes]
    ] }
  ]
  if (isOwn) {
    const acquired = (a) => eventsFor(a).find((e) => e.event_type === 'acquired') || eventsFor(a)[0] || null
    rows.push({ group: 'Your records (only you see these)', rows: [
      ['Acquired', (a) => formatDate(acquired(a)?.occurred_on)],
      ['Got it from', (a) => { const e = acquired(a); if (!e) return ''; const src = sourceLabel(e.source); return [src, e.place && e.place !== 'Vinyl Venue' ? e.place : ''].filter(Boolean).join(' · ') }],
      ['Paid', (a) => money(acquired(a)?.price)],
      ['History entries', (a) => { const n = eventsFor(a).length; return n ? String(n) : '' }],
      ['Listing', (a) => (a.listing ? `${LISTING[a.listing.listingType] || 'Listed'}${a.listing.price != null ? ` · ${money(a.listing.price)}` : ''}` : 'Not listed')]
    ] })
  }
  return rows
}

export default function CopyCompare({ items, isOwn, onClose, onOpen }) {
  const [picked, setPicked] = useState(() => items.slice(0, MAX_COLUMNS).map((a) => a.id))
  const [onlyDiffs, setOnlyDiffs] = useState(true)
  const [events, setEvents] = useState([])

  const shown = useMemo(() => items.filter((a) => picked.includes(a.id)), [items, picked])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  // Private purchase details. Only requested for the owner; the database also only returns their own rows.
  useEffect(() => {
    if (!isOwn) return
    const ids = items.map((a) => a.id).filter(Boolean)
    const copyIds = items.map((a) => a.copyId).filter(Boolean)
    if (ids.length === 0) return
    const filter = [`album_id.in.(${ids.join(',')})`, copyIds.length ? `copy_id.in.(${copyIds.join(',')})` : null].filter(Boolean).join(',')
    let off = false
    supabase.from('album_events').select('*').or(filter).order('occurred_on', { ascending: true, nullsFirst: false }).then(({ data }) => { if (!off) setEvents(data || []) })
    return () => { off = true }
  }, [isOwn, items])

  const eventsFor = (a) => events.filter((e) => (a.copyId && e.copy_id === a.copyId) || (!a.copyId && e.album_id === a.id))
  const groups = useMemo(() => buildRows(isOwn, eventsFor), [isOwn, events]) // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(id) {
    setPicked((list) => {
      if (list.includes(id)) return list.length > 2 ? list.filter((x) => x !== id) : list
      return list.length >= MAX_COLUMNS ? list : [...list, id]
    })
  }

  let identical = 0
  const evaluated = groups.map((g) => ({
    group: g.group,
    rows: g.rows.map(([label, get]) => {
      const vals = shown.map((a) => String(get(a) ?? '').trim())
      const differs = new Set(vals.map(norm)).size > 1
      const empty = vals.every((v) => v === '')
      if (!differs) identical += 1
      return { label, vals, differs, empty }
    })
  }))

  const cols = `150px repeat(${shown.length}, minmax(170px, 1fr))`
  const visible = (r) => (onlyDiffs ? r.differs : !r.empty || r.differs)
  const differingCount = evaluated.reduce((n, g) => n + g.rows.filter((r) => r.differs).length, 0)

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/60 flex items-stretch sm:items-center justify-center p-0 sm:p-6" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Compare copies" onClick={(e) => e.stopPropagation()}
        className="bg-bg text-text w-full max-w-[1100px] max-h-full sm:max-h-[92vh] flex flex-col sm:rounded border border-border font-sans">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-border">
          <div className="min-w-0">
            <div className="font-serif italic text-xl truncate">{items[0]?.title}</div>
            <div className="text-xs text-text-muted truncate">{items[0]?.artist} · comparing {shown.length} of {items.length}</div>
          </div>
          <button onClick={onClose} aria-label="Close comparison" className="ml-auto bg-transparent border-0 text-2xl leading-none text-text-muted cursor-pointer hover:text-accent">×</button>
        </div>

        <div className="px-5 py-2.5 border-b border-border flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={onlyDiffs} onChange={(e) => setOnlyDiffs(e.target.checked)} className="w-4 h-4" />
            Only differences
          </label>
          <span className="text-text-muted text-xs">
            {differingCount === 0 ? 'These copies match on every detail we have.' : `${differingCount} row${differingCount === 1 ? '' : 's'} differ${differingCount === 1 ? 's' : ''}${onlyDiffs && identical ? `, ${identical} identical row${identical === 1 ? '' : 's'} hidden` : ''}.`}
          </span>
          {items.length > 2 && (
            <span className="inline-flex items-center gap-2 flex-wrap">
              <span className="text-text-muted text-xs">Compare:</span>
              {items.map((a, i) => (
                <label key={a.id} className={`inline-flex items-center gap-1.5 text-xs px-2 py-1 border cursor-pointer ${picked.includes(a.id) ? 'border-accent text-text' : 'border-border text-text-muted'}`}>
                  <input type="checkbox" checked={picked.includes(a.id)} onChange={() => toggle(a.id)} className="w-3.5 h-3.5" />
                  {[a.pressingYear || a.year, a.pressingCountry, a.mediaCondition].filter(Boolean).join(' · ') || `Copy ${i + 1}`}
                </label>
              ))}
            </span>
          )}
        </div>

        <div className="overflow-auto flex-1">
          <div className="min-w-max sm:min-w-0">
            {/* column headers: cover, which copy, open button */}
            <div className="grid sticky top-0 z-10 bg-bg border-b border-border" style={{ gridTemplateColumns: cols }}>
              <div className="sticky left-0 bg-bg" />
              {shown.map((a, i) => (
                <div key={a.id} className="p-3 min-w-0">
                  {a.imageUrl
                    ? <img src={a.imageUrl} alt="" className="w-full aspect-square object-cover rounded-sm bg-border" />
                    : <div className="w-full aspect-square rounded-sm bg-border flex items-center justify-center font-serif italic text-3xl text-text-faint">{(a.title || '?').slice(0, 1)}</div>}
                  <div className="mt-2 text-sm font-semibold">Copy {LETTERS[i]}</div>
                  <div className="text-[11px] text-text-muted truncate">{[a.pressingYear || a.year, a.pressingCountry, a.label].filter(Boolean).join(' · ') || 'Pressing not set'}</div>
                  <button onClick={() => onOpen(a)} className="mt-2 min-h-9 w-full bg-surface text-text border border-border-strong text-xs cursor-pointer hover:border-accent hover:text-accent">Open this copy</button>
                </div>
              ))}
            </div>

            {evaluated.map((g) => {
              const rows = g.rows.filter(visible)
              if (rows.length === 0) return null
              return (
                <div key={g.group}>
                  <div className="px-3 pt-4 pb-1 font-mono text-[10px] tracking-wider uppercase text-text-muted sticky left-0">{g.group}</div>
                  {rows.map((r) => (
                    <div key={r.label} className="grid border-t border-border" style={{ gridTemplateColumns: cols }}>
                      <div className="sticky left-0 bg-bg px-3 py-2 text-xs text-text-muted">{r.label}</div>
                      {r.vals.map((v, i) => (
                        <div key={i} className={`px-3 py-2 text-sm break-words ${r.differs ? 'bg-accent/10 font-semibold' : ''}`}>
                          {v || <span className="text-text-faint font-normal">Not recorded</span>}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )
            })}

            {differingCount === 0 && onlyDiffs && (
              <p className="px-5 py-8 text-sm text-text-muted m-0">Nothing differs. Turn off "Only differences" to see every detail side by side.</p>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
