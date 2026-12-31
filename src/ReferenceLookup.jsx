import { useState, useEffect, useRef } from 'react'
import { supabase } from './supabaseClient'

// Add Album: while someone types an artist, title, catalog number, barcode or runout (or scans a barcode, or reads a runout
// from photos, which fill the same boxes), this looks the pressing up in the Vinyl Venue pressing catalog (a private table behind
// the database function find_reference_pressings, signed-in users only) and lets them fill the form from a match.
// It shows nothing at all when the catalog has no match, so it never gets in the way.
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
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

// A runout box can hold several etchings ("A-2 G 1 / B-2 G 1", one per line, or separated by |). Each one is searched on its own,
// so a pressing that matches both sides ranks above one that matches a single side.
export function splitEtchings(text) {
  const seen = new Set()
  const out = []
  for (const part of String(text ?? '').split(/\s+\/\s+|\r?\n|\s*\|\s*/)) {
    const p = part.trim()
    const k = norm(p)
    if (p.length >= 5 && k.length >= 4 && !seen.has(k)) { seen.add(k); out.push(p) }
  }
  return out.slice(0, 3)
}

const callDb = async (args) => {
  try {
    const { data, error } = await supabase.rpc('find_reference_pressings', {
      p_artist: null, p_title: null, p_catno: null, p_barcode: null, p_runout: null, p_limit: 25, ...args
    })
    return error ? [] : (data || [])
  } catch {
    return []
  }
}

function merge(lists) {
  const seen = new Set()
  const out = []
  for (const row of lists.flat()) {
    if (seen.has(row.discogs_release_id)) continue
    seen.add(row.discogs_release_id)
    out.push(row)
  }
  return out
}

// How many of the typed etchings appear in this pressing's recorded runouts (spacing and punctuation ignored).
function etchHits(row, lines) {
  const text = norm(row.matrix_side_a) + '|' + norm(row.matrix_side_b)
  return lines.reduce((n, l) => n + (text.includes(norm(l)) ? 1 : 0), 0)
}

// Looks everything up. Strict first (every box filled in must match). If nothing matches all of them, and more than one kind
// of detail was given, it falls back to matching on the most exact detail alone, so a single mistyped or misread detail does
// not hide the right pressing. `run` is the database call (a parameter so it can be tested).
export async function findPressings({ artist, title, catno, barcode, lines }, run = callDb) {
  const base = { p_artist: artist || null, p_title: title || null, p_catno: catno || null, p_barcode: barcode || null }
  const strictQueries = lines.length ? lines.map((l) => ({ ...base, p_runout: l })) : [base]
  let rows = merge(await Promise.all(strictQueries.map(run)))
  let loosened = ''
  const kinds = (artist && title ? 1 : 0) + (catno ? 1 : 0) + (barcode ? 1 : 0) + (lines.length ? 1 : 0)
  if (rows.length === 0 && kinds > 1) {
    const tiers = []
    if (barcode) tiers.push(['barcode', [{ p_barcode: barcode }]])
    if (catno) tiers.push(['catalog number', [{ p_catno: catno }]])
    if (lines.length) tiers.push(['runout', lines.map((l) => ({ p_runout: l }))])
    for (const [name, queries] of tiers) {
      rows = merge(await Promise.all(queries.map(run)))
      if (rows.length > 0) { loosened = name; break }
    }
  }
  const scored = rows.map((row, i) => ({ row: { ...row, _etchHits: etchHits(row, lines) }, i }))
  scored.sort((x, y) => (y.row._etchHits - x.row._etchHits) || (x.i - y.i))
  return { rows: scored.map((s) => s.row), loosened }
}

// The list itself, kept separate from the searching so it can be tested on its own.
export function ReferenceResults({ rows, busy, precise, loosened, etchingCount, onApply }) {
  if (!rows || rows.length === 0) return null
  const n = rows.length
  return (
    <details open={precise} className="mb-3 border border-border rounded px-3 py-2 font-sans text-sm bg-surface">
      <summary className="cursor-pointer text-accent">
        In the Vinyl Venue catalog: {n >= 25 ? '25+' : n} pressing{n === 1 ? '' : 's'}{busy ? ' (updating…)' : ''}
      </summary>
      {loosened && (
        <p className="text-xs text-text-muted m-0 mt-2">Nothing matched everything you entered, so these match on the {loosened} alone. Check the rest against your record.</p>
      )}
      <ul className="list-none p-0 m-0 mt-2 flex flex-col gap-2 max-h-72 overflow-y-auto">
        {rows.map((x) => {
          const runouts = [x.matrix_side_a, x.matrix_side_b].filter(Boolean).join('  |  ')
          const line = [x.label, x.catalog_number, x.pressing_country, x.year_pressed, x.format, x.vinyl_color, x.edition].filter(Boolean).join(' · ')
          const hits = x._etchHits || 0
          return (
            <li key={x.discogs_release_id} className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-2">
              <div className="min-w-0 text-xs">
                <div className="text-text">{line || 'Pressing'}</div>
                <div className="text-text-muted">{x.artist} — {x.title}</div>
                {runouts && <div className="text-text-faint break-words">Runout: {runouts}</div>}
                {x.pressing_plant && <div className="text-text-faint">Plant: {x.pressing_plant}</div>}
                {etchingCount > 1 && hits > 0 && (
                  <div className="text-accent">Matches {hits} of your {etchingCount} etchings</div>
                )}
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
  const [state, setState] = useState({ rows: [], loosened: '' })
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  const a = clean(artist), t = clean(title), c = clean(catalogNumber)
  const b = clean(barcode).replace(/\D/g, '')
  const lines = splitEtchings(runout)
  const linesKey = lines.join('\n')
  const precise = c.length >= 3 || b.length >= 8 || lines.length > 0
  // Artist alone would list an artist's whole catalog, so a plain search waits for both artist and title.
  const hasQuery = precise || (a.length >= 2 && t.length >= 3)

  useEffect(() => {
    if (hidden) return undefined
    if (!hasQuery) { seq.current++; setState({ rows: [], loosened: '' }); setBusy(false); return undefined }
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      setBusy(true)
      try {
        const out = await findPressings({
          artist: a.length >= 2 && t.length >= 3 ? a : '',
          title: a.length >= 2 && t.length >= 3 ? t : '',
          catno: c.length >= 3 ? c : '',
          barcode: b.length >= 8 ? b : '',
          lines: linesKey ? linesKey.split('\n') : []
        })
        if (mine === seq.current) setState(out)
      } catch {
        if (mine === seq.current) setState({ rows: [], loosened: '' })
      } finally {
        if (mine === seq.current) setBusy(false)
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [hidden, a, t, c, b, linesKey, hasQuery])

  if (hidden || !hasQuery) return null
  return (
    <ReferenceResults
      rows={state.rows}
      busy={busy}
      precise={precise}
      loosened={state.loosened}
      etchingCount={lines.length}
      onApply={onApply}
    />
  )
}
