import { useState, useEffect, useRef } from 'react'
import { supabase } from './supabaseClient'

// Add Album: while someone types an artist, title, catalog number, barcode or runout, this looks the pressing up in the
// Vinyl Venue pressing catalog (a private table behind the database function find_reference_pressings, signed-in users only)
// and lets them fill the form from a match. It shows nothing at all when the catalog has no match, so it never gets in the way.
// Owner switch: open the app with ?ref=0 to hide it on this browser, ?ref=1 to bring it back.

function hiddenByOwner() {
  try {
    const p = new URLSearchParams(window.location.search)
    if (p.get('ref') === '0') window.localStorage.setItem('vv_ref', '0')
    if (p.get('ref') === '1') window.localStorage.removeItem('vv_ref')
    return window.localStorage.getItem('vv_ref') === '0'
  } catch {
    return false
  }
}

const clean = (v) => String(v ?? '').trim()

// The list itself, kept separate from the searching so it can be tested on its own.
export function ReferenceResults({ rows, busy, precise, onApply }) {
  if (!rows || rows.length === 0) return null
  const n = rows.length
  return (
    <details open={precise} className="mb-3 border border-border rounded px-3 py-2 font-sans text-sm bg-surface">
      <summary className="cursor-pointer text-accent">
        In the Vinyl Venue catalog: {n >= 25 ? '25+' : n} pressing{n === 1 ? '' : 's'}{busy ? ' (updating…)' : ''}
      </summary>
      <ul className="list-none p-0 m-0 mt-2 flex flex-col gap-2 max-h-72 overflow-y-auto">
        {rows.map((x) => {
          const runouts = [x.matrix_side_a, x.matrix_side_b].filter(Boolean).join('  |  ')
          const line = [x.label, x.catalog_number, x.pressing_country, x.year_pressed, x.format, x.vinyl_color, x.edition].filter(Boolean).join(' · ')
          return (
            <li key={x.discogs_release_id} className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-2">
              <div className="min-w-0 text-xs">
                <div className="text-text">{line || 'Pressing'}</div>
                <div className="text-text-muted">{x.artist} — {x.title}</div>
                {runouts && <div className="text-text-faint break-words">Runout: {runouts}</div>}
                {x.pressing_plant && <div className="text-text-faint">Plant: {x.pressing_plant}</div>}
              </div>
              <button
                type="button"
                onClick={() => onApply(x)}
                aria-label={`Use this pressing: ${x.label || ''} ${x.catalog_number || ''}`.trim()}
                className="bg-transparent border border-border text-text-muted px-3 py-1 rounded text-xs cursor-pointer hover:border-accent hover:text-accent"
              >
                Use this pressing
              </button>
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-text-faint m-0 mt-2">Always check a match against your own record before using it.</p>
    </details>
  )
}

export default function ReferenceLookup({ artist, title, catalogNumber, barcode, runout, onApply }) {
  const [hidden] = useState(hiddenByOwner)
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  const a = clean(artist), t = clean(title), c = clean(catalogNumber)
  const b = clean(barcode).replace(/\D/g, '')
  const r = clean(runout).split(/\s+\/\s+/)[0].trim()
  const precise = c.length >= 3 || b.length >= 8 || r.length >= 5
  // Artist alone would list an artist's whole catalog, so a plain search waits for both artist and title.
  const hasQuery = precise || (a.length >= 2 && t.length >= 3)

  useEffect(() => {
    if (hidden) return undefined
    if (!hasQuery) { seq.current++; setRows([]); setBusy(false); return undefined }
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      setBusy(true)
      try {
        const { data, error } = await supabase.rpc('find_reference_pressings', {
          p_artist: a || null, p_title: t || null, p_catno: c || null, p_barcode: b || null, p_runout: r.length >= 5 ? r : null, p_limit: 25
        })
        if (mine !== seq.current) return
        setRows(error ? [] : (data || []))
      } catch {
        if (mine === seq.current) setRows([])
      } finally {
        if (mine === seq.current) setBusy(false)
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [hidden, a, t, c, b, r, hasQuery])

  if (hidden || !hasQuery) return null
  return <ReferenceResults rows={rows} busy={busy} precise={precise} onApply={onApply} />
}
