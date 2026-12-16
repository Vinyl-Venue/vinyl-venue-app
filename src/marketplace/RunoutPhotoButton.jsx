import { useEffect, useRef, useState } from 'react'
import { readRunoutPhotos, clearLabelPhotos } from '../readRunout'

// "Read from photos" for the runout box. The etching is spread around the whole ring of dead wax, so
// add a close photo of each stretch (and, if you like, drag a box around just the etched text in a
// photo). All photos are read together, so a mark cut off in one can be completed from another. The
// etchings found are listed one per editable field (with how sure the reader was) so the collector can check
// and fix each one. onText(text, lines, extras) is called after a read and when "Update search" is pressed;
// onEdit(text, lines) is called on every edit and only updates the text. extras = { etchings, label } also
// carries what was printed on the centre label. Nothing is saved here.
let shotCounter = 0
let itemCounter = 0
const KIND_RANK = { matrix: 0, stamped: 1, handwritten: 2, other: 3 }
// The reader's own estimate of how likely the text is exactly right, shown as a range rather than a false-precise
// number. It is an estimate by the reading tool, not a measured accuracy.
function certaintyOf(e) {
  let p = Number.isFinite(e.certainty) ? e.certainty : null
  if (p === null) p = e.confidence === 'high' ? 90 : e.confidence === 'low' ? 35 : 65
  if (p >= 90) return { range: '90\u2013100%', cls: 'text-[#4f7a56] border-[#4f7a56]' }
  if (p >= 75) return { range: '75\u201390%', cls: 'text-[#4f7a56] border-[#4f7a56]' }
  if (p >= 50) return { range: '50\u201375%', cls: 'text-text-muted border-border-strong' }
  if (p >= 25) return { range: '25\u201350%', cls: 'text-[#b7791f] border-[#b7791f]' }
  return { range: 'under 25%', cls: 'text-[#b7791f] border-[#b7791f]' }
}
const KIND = { matrix: 'matrix number', stamped: 'stamped', handwritten: 'hand-scratched' }

// The lines handed to the search: blanks dropped, matrix numbers first (Discogs is searched with the first).
function linesOf(list) {
  return list
    .map((e) => ({ ...e, text: String(e.text || '').replace(/\s+/g, ' ').trim() }))
    .filter((e) => e.text)
    .sort((a, b) => (KIND_RANK[a.kind] ?? 3) - (KIND_RANK[b.kind] ?? 3))
    .map((e) => ({ side: e.side || null, text: e.text }))
}

function RunoutPhotoButton({ onText, onEdit = null, className = '' }) {
  const [items, setItems] = useState([])
  const [shots, setShots] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [found, setFound] = useState(null)
  const wrapRef = useRef(null)
  const dragStart = useRef(null)
  const urlsRef = useRef([])

  useEffect(() => () => { urlsRef.current.forEach((u) => URL.revokeObjectURL(u)) }, [])

  const active = shots.find((s) => s.id === activeId) || null

  function addFiles(event) {
    const files = [...(event.target.files || [])]
    event.target.value = ''
    if (files.length === 0) return
    const added = files.map((file) => {
      const url = URL.createObjectURL(file)
      urlsRef.current.push(url)
      return { id: ++shotCounter, file, url, box: null }
    })
    setShots((prev) => [...prev, ...added])
    setActiveId(added[0].id)
    setNote('')
    setError('')
  }

  function removeShot(id) {
    setShots((prev) => {
      const gone = prev.find((s) => s.id === id)
      if (gone) { URL.revokeObjectURL(gone.url); urlsRef.current = urlsRef.current.filter((u) => u !== gone.url) }
      const rest = prev.filter((s) => s.id !== id)
      if (rest.length === 0) clearLabelPhotos()
      if (id === activeId) setActiveId(rest[0]?.id ?? null)
      return rest
    })
  }

  function closeAll() {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u))
    urlsRef.current = []
    setShots([])
    setActiveId(null)
    setFound(null)
    setItems([])
    clearLabelPhotos()
  }

  function setBox(box) {
    setShots((prev) => prev.map((s) => (s.id === activeId ? { ...s, box } : s)))
  }
  function pointAt(e) {
    const r = wrapRef.current.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
  }
  function onDown(e) {
    if (busy) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStart.current = pointAt(e)
    setBox(null)
  }
  function onMove(e) {
    const s = dragStart.current
    if (!s) return
    const p = pointAt(e)
    setBox({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) })
  }
  function onUp() {
    dragStart.current = null
    setShots((prev) => prev.map((s) => (s.id === activeId && s.box && !(s.box.w > 0.04 && s.box.h > 0.04) ? { ...s, box: null } : s)))
  }

  async function read() {
    if (shots.length === 0) return
    setNote('')
    setError('')
    setFound(null)
    setItems([])
    setBusy('Preparing…')
    const r = await readRunoutPhotos(shots, (m) => setBusy(m))
    setBusy('')
    if (r.error) { setError(r.error); return }
    if (r.lines.length === 0 && !r.label) {
      setError(r.note || "Couldn't read anything. Tilt the record so the light rakes across the dead wax, take a close photo of each stretch, and drag a box around the etching.")
      return
    }
    setFound({ label: r.label })
    setItems(r.etchings.map((e) => ({ ...e, key: ++itemCounter, edited: false })))
    setNote(r.note || '')
    if (r.lines.length > 0 || r.label) onText(r.lines.map((l) => l.text).join(' / '), r.lines, { etchings: r.etchings, label: r.label })
  }

  function applyEdit(next) {
    setItems(next)
    if (onEdit) {
      const lines = linesOf(next)
      onEdit(lines.map((l) => l.text).join(' / '), lines)
    }
  }
  const editItem = (key, text) => applyEdit(items.map((e) => (e.key === key ? { ...e, text, edited: true } : e)))
  const removeItem = (key) => applyEdit(items.filter((e) => e.key !== key))
  const addItem = () => setItems((prev) => [...prev, { key: ++itemCounter, text: '', kind: 'other', confidence: 'high', photos: [], edited: true }])
  function useThese() {
    const lines = linesOf(items)
    onText(lines.map((l) => l.text).join(' / '), lines, { etchings: items, label: found?.label || null, edited: true })
  }
  const searchLine = linesOf(items)[0]?.text || ''

  const fileInput = (label, cls) => (
    <label className={cls}>
      {label}
      <input type="file" accept="image/*" multiple onChange={addFiles} className="hidden" aria-label="Add photos of the runout etching" />
    </label>
  )

  return (
    <div className={`${className} ${shots.length > 0 ? 'basis-full w-full' : ''}`}>
      {shots.length === 0 && fileInput('Read the runout from photos', 'inline-block font-sans text-[13px] text-text-muted underline cursor-pointer')}
      {shots.length > 0 && (
        <div className="font-sans">
          <p className="m-0 mb-1.5 text-[12px] text-text-muted">
            The etching runs all the way round the dead wax, so add a close photo of each stretch. In any photo you can drag a box around just the etched text for a sharper read.
          </p>
          {active && (
            <div
              ref={wrapRef}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              className="relative inline-block max-w-full select-none cursor-crosshair"
              style={{ touchAction: 'none' }}
            >
              <img src={active.url} alt="Your runout photo" draggable={false} className="block max-w-full rounded border border-border" style={{ maxHeight: 280 }} />
              {active.box && (
                <span
                  className="absolute border-2 border-accent pointer-events-none"
                  style={{ left: `${active.box.x * 100}%`, top: `${active.box.y * 100}%`, width: `${active.box.w * 100}%`, height: `${active.box.h * 100}%`, boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)' }}
                />
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {shots.map((s, i) => (
              <div key={s.id} className="relative">
                <button
                  type="button"
                  onClick={() => setActiveId(s.id)}
                  aria-label={`Photo ${i + 1}`}
                  className={`block p-0 bg-transparent rounded cursor-pointer border-2 ${s.id === activeId ? 'border-accent' : 'border-border'}`}
                >
                  <img src={s.url} alt="" draggable={false} className="block w-14 h-14 object-cover rounded-sm" />
                </button>
                <button
                  type="button"
                  onClick={() => removeShot(s.id)}
                  disabled={!!busy}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 leading-none rounded-full border border-border bg-surface text-text-muted text-[12px] cursor-pointer p-0"
                >
                  &times;
                </button>
              </div>
            ))}
            {fileInput('+ Add another photo', 'inline-flex items-center justify-center h-14 px-3 rounded border border-dashed border-border-strong text-[12px] text-text-muted cursor-pointer hover:border-accent hover:text-accent')}
          </div>
          <div className="flex items-center gap-3 mt-3">
            <button type="button" onClick={read} disabled={!!busy} className="bg-accent text-bg border-0 rounded px-3 py-1.5 text-[13px] cursor-pointer disabled:opacity-60">
              {busy || (shots.length === 1 ? 'Read this photo' : `Read all ${shots.length} photos together`)}
            </button>
            {active?.box && !busy && <button type="button" onClick={() => setBox(null)} className="bg-transparent border-0 p-0 text-[12px] text-text-muted underline cursor-pointer">Clear box</button>}
            <button type="button" onClick={closeAll} disabled={!!busy} className="bg-transparent border-0 p-0 text-[12px] text-text-muted underline cursor-pointer ml-auto">Close</button>
          </div>
        </div>
      )}
      {(items.length > 0 || found) && (
        <div className="mt-2 font-sans text-[12px] text-text-muted border border-border rounded p-2.5 bg-surface">
          <p className="m-0 mb-0.5 font-semibold text-text">Etched in the vinyl</p>
          <p className="m-0 mb-2">Each mark found in your photos is below. Check it against your record and fix anything wrong; ? marks a character that couldn&rsquo;t be read. The percentage range is the reader&rsquo;s own estimate of how likely the text is exactly right, not a guarantee.</p>
          {items.length === 0 && <p className="m-0 mb-2">Nothing readable was found. You can type any etching yourself.</p>}
          {items.map((e, i) => {
            const cert = certaintyOf(e)
            const conf = e.edited ? ['Edited by you', 'text-text-muted border-border-strong'] : [`${cert.range} sure`, cert.cls]
            return (
              <div key={e.key} className="mb-2">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <label htmlFor={`etch-${e.key}`} className="text-[12px] text-text">Etching {i + 1} identified as:</label>
                  <span className="flex items-center gap-1.5">
                    {KIND[e.kind] && !e.edited && <span className="text-[10px] text-text-faint">{KIND[e.kind]}{e.photos?.length > 1 ? ` \u00b7 seen in ${e.photos.length} photos` : ''}</span>}
                    <span title="The photo reader's own estimate of how likely this text is exactly right. Check it against your record." className={`text-[10px] font-mono tracking-wider uppercase border px-1.5 py-px ${conf[1]}`}>{conf[0]}</span>
                    <button type="button" onClick={() => removeItem(e.key)} aria-label={`Remove etching ${i + 1}`} className="w-5 h-5 leading-none rounded-full border border-border bg-surface text-text-muted text-[12px] cursor-pointer p-0">&times;</button>
                  </span>
                </div>
                <input
                  id={`etch-${e.key}`}
                  type="text"
                  value={e.text}
                  onChange={(ev) => editItem(e.key, ev.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full font-mono text-[13px] border border-border rounded px-2 py-1 bg-bg text-text"
                />
              </div>
            )
          })}
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <button type="button" onClick={addItem} className="bg-transparent border-0 p-0 text-[12px] text-text-muted underline cursor-pointer">+ Add an etching</button>
            {items.length > 0 && <button type="button" onClick={useThese} className="bg-accent text-bg border-0 rounded px-3 py-1 text-[12px] cursor-pointer">Update search with these</button>}
          </div>
          {searchLine && (
            <p className="m-0 mb-2 text-[11px] text-text-faint">
              Discogs can only be searched with one etching at a time, so it is searched with <span className="font-mono">{searchLine}</span>. All of your etchings are then used to rank the pressings it finds.
            </p>
          )}
          {found?.label && (found.label.labelName || found.label.catalogNumber || found.label.artist || found.label.design || found.label.printedMatrix) && (
            <>
              <p className="m-0 mb-1 font-semibold text-text">On the label</p>
              <p className="m-0">
                {[found.label.artist, found.label.title, found.label.labelName, found.label.catalogNumber, found.label.country, found.label.stereoMono, found.label.year && `\u00a9/\u2117 ${found.label.year}`, found.label.printedMatrix && `printed matrix ${found.label.printedMatrix}`].filter(Boolean).join(' \u00b7 ')}
              </p>
              {found.label.tracks?.length > 0 && <p className="m-0 mt-1">Tracks: {found.label.tracks.map((t) => t.title).join(', ')}</p>}
              {found.label.design && <p className="m-0 mt-1">Design: {found.label.design}</p>}
            </>
          )}
        </div>
      )}
      {note && <p className="m-0 mt-1 font-sans text-[12px] text-text-muted">{note}</p>}
      {error && <p role="alert" className="m-0 mt-1 font-sans text-[12px] text-[#a33]">{error}</p>}
    </div>
  )
}

export default RunoutPhotoButton
