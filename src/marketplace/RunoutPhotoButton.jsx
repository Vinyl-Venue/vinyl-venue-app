import { useEffect, useRef, useState } from 'react'
import { readRunoutPhotos, clearLabelPhotos } from '../readRunout'

// "Read from photos" for the runout box. The etching is spread around the whole ring of dead wax, so
// add a close photo of each stretch (and, if you like, drag a box around just the etched text in a
// photo). All photos are read together, so a mark cut off in one can be completed from another. The
// etchings found are handed to onText(text, lines, extras) so the collector can check and fix them;
// extras = { etchings, label } also carries what was printed on the centre label. Nothing is saved here.
let shotCounter = 0
const confLabel = { high: '', medium: ' (probably)', low: ' (hard to read)' }

function RunoutPhotoButton({ onText, className = '' }) {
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
    setBusy('Preparing…')
    const r = await readRunoutPhotos(shots, (m) => setBusy(m))
    setBusy('')
    if (r.error) { setError(r.error); return }
    if (r.lines.length === 0 && !r.label) {
      setError(r.note || "Couldn't read anything. Tilt the record so the light rakes across the dead wax, take a close photo of each stretch, and drag a box around the etching.")
      return
    }
    setFound({ etchings: r.etchings, label: r.label })
    setNote(r.note || '')
    if (r.lines.length > 0 || r.label) onText(r.lines.map((l) => l.text).join(' / '), r.lines, { etchings: r.etchings, label: r.label })
  }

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
      {found && (
        <div className="mt-2 font-sans text-[12px] text-text-muted border border-border rounded p-2.5 bg-surface">
          <p className="m-0 mb-1 font-semibold text-text">Etched in the vinyl</p>
          {found.etchings.length === 0 ? (
            <p className="m-0 mb-2">Nothing readable found.</p>
          ) : (
            <ul className="m-0 mb-2 pl-4">
              {found.etchings.map((e, i) => (
                <li key={i}><span className="font-mono text-text">{e.text}</span>{confLabel[e.confidence] || ''}{e.kind === 'handwritten' ? ' · hand-scratched' : ''}</li>
              ))}
            </ul>
          )}
          {found.label && (found.label.labelName || found.label.catalogNumber || found.label.artist || found.label.design || found.label.printedMatrix) && (
            <>
              <p className="m-0 mb-1 font-semibold text-text">On the label</p>
              <p className="m-0">
                {[found.label.artist, found.label.title, found.label.labelName, found.label.catalogNumber, found.label.country, found.label.stereoMono, found.label.year && `\u00a9/\u2117 ${found.label.year}`, found.label.printedMatrix && `printed matrix ${found.label.printedMatrix}`].filter(Boolean).join(' \u00b7 ')}
              </p>
              {found.label.tracks?.length > 0 && <p className="m-0 mt-1">Tracks: {found.label.tracks.map((t) => t.title).join(', ')}</p>}
              {found.label.design && <p className="m-0 mt-1">Design: {found.label.design}</p>}
            </>
          )}
          <p className="m-0 mt-2">Check each character against your record and fix anything wrong; ? marks a character that couldn&rsquo;t be read.</p>
        </div>
      )}
      {note && <p className="m-0 mt-1 font-sans text-[12px] text-text-muted">{note}</p>}
      {error && <p role="alert" className="m-0 mt-1 font-sans text-[12px] text-[#a33]">{error}</p>}
    </div>
  )
}

export default RunoutPhotoButton
