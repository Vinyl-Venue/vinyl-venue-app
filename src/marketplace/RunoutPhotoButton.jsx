import { useEffect, useRef, useState } from 'react'
import { readRunoutFromPhoto } from '../readRunout'

// "Read from a photo" for the runout box. Pick a photo, optionally drag a box around just the etched
// text (much more accurate than the whole record), then read it. The text found is handed to onText so
// the collector can check and fix it; nothing is saved from here.
function RunoutPhotoButton({ onText, className = '' }) {
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [box, setBox] = useState(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const wrapRef = useRef(null)
  const dragStart = useRef(null)

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  function handleFile(event) {
    const f = event.target.files?.[0]
    event.target.value = ''
    if (!f) return
    setFile(f)
    setPreviewUrl(URL.createObjectURL(f))
    setBox(null)
    setNote('')
    setError('')
  }

  function close() {
    setFile(null)
    setPreviewUrl('')
    setBox(null)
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
    setBox((b) => (b && b.w > 0.04 && b.h > 0.04 ? b : null))
  }

  async function read() {
    if (!file) return
    setBusy(true)
    setNote('')
    setError('')
    const result = await readRunoutFromPhoto(file, box)
    setBusy(false)
    if (result.error) { setError(result.error); return }
    if (result.lines.length === 0) {
      setError(result.note || "Couldn't read any etching in that photo. Tilt the record so the light rakes across the dead wax, then drag a box around the etching and try again.")
      return
    }
    const text = result.lines.map((l) => l.text).join(' / ')
    setNote(`Read: ${text}.${result.note ? ` ${result.note}` : ''} Check each character against your record and fix anything wrong; ? marks a character that couldn't be read.`)
    onText(text, result.lines)
  }

  return (
    <div className={className}>
      {!file && (
        <label className="inline-block font-sans text-[13px] text-text-muted underline cursor-pointer">
          Read the runout from a photo
          <input type="file" accept="image/*" onChange={handleFile} className="hidden" aria-label="Upload a photo of the runout etching" />
        </label>
      )}
      {file && (
        <div className="font-sans">
          <p className="m-0 mb-1.5 text-[12px] text-text-muted">Drag a box around just the etched text for the best read, or read the whole photo.</p>
          <div
            ref={wrapRef}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            className="relative inline-block max-w-full select-none cursor-crosshair"
            style={{ touchAction: 'none' }}
          >
            <img src={previewUrl} alt="Your runout photo" draggable={false} className="block max-w-full rounded border border-border" style={{ maxHeight: 280 }} />
            {box && (
              <span
                className="absolute border-2 border-accent pointer-events-none"
                style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%`, boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)' }}
              />
            )}
          </div>
          <div className="flex items-center gap-3 mt-2">
            <button type="button" onClick={read} disabled={busy} className="bg-accent text-bg border-0 rounded px-3 py-1.5 text-[13px] cursor-pointer disabled:opacity-60">
              {busy ? 'Reading…' : box ? 'Read this area' : 'Read whole photo'}
            </button>
            {box && !busy && <button type="button" onClick={() => setBox(null)} className="bg-transparent border-0 p-0 text-[12px] text-text-muted underline cursor-pointer">Clear box</button>}
            <button type="button" onClick={close} disabled={busy} className="bg-transparent border-0 p-0 text-[12px] text-text-muted underline cursor-pointer ml-auto">Close</button>
          </div>
        </div>
      )}
      {note && <p className="m-0 mt-1 font-sans text-[12px] text-text-muted">{note}</p>}
      {error && <p role="alert" className="m-0 mt-1 font-sans text-[12px] text-[#a33]">{error}</p>}
    </div>
  )
}

export default RunoutPhotoButton
