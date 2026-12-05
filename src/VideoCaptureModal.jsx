import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient'
import { useAuth } from './AuthContext'

// Turns one short video of a copy (cover, sleeve, disc, labels, runout) into labelled still
// photos for a listing. The video never leaves the phone: frames are pulled out here in the
// browser, the sharpest ones are offered, and only the stills the seller keeps are uploaded.

export const SHOT_TYPES = [
  'Front cover',
  'Back cover',
  'Spine',
  'Corners and edges',
  'Inside sleeve',
  'Disc, side A',
  'Disc, side B',
  'Label, side A',
  'Label, side B',
  'Runout / matrix',
  'Wear or flaw',
  'Other'
]

// The order a seller should film things, shown before recording.
const CHECKLIST = [
  'Front cover, then back cover, held steady for a second each',
  'Spine and the corners (these show ring wear and splits)',
  'The disc out of its sleeve: tilt it slowly under one light so scratches catch the glare, side A then side B',
  'Both centre labels',
  'The runout area (the blank ring by the label), with light low and to the side',
  'Any flaw you want the buyer to see, up close'
]

const MAX_FRAMES_SAMPLED = 150
const MAX_CANDIDATES = 24
const MIN_GAP_SECONDS = 0.6
const STILL_MAX_EDGE = 1400

function seekTo(video, time) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('seek timeout')), 5000)
    video.onseeked = () => { clearTimeout(timer); resolve() }
    video.onerror = () => { clearTimeout(timer); reject(new Error('video error')) }
    video.currentTime = time
  })
}

// Variance of a Laplacian over a small greyscale copy: high = sharp, low = blurry.
function sharpness(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h)
  const g = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) g[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114
  let sum = 0
  let sumSq = 0
  let n = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]
      sum += lap
      sumSq += lap * lap
      n++
    }
  }
  const mean = sum / n
  return sumSq / n - mean * mean
}

function canvasToBlob(canvas, quality = 0.88) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

// Samples the video, scores every frame for sharpness, and returns the best spread-out
// frames in the order they were filmed.
async function extractCandidates(file, onProgress) {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url

  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve
      video.onerror = () => reject(new Error('unreadable'))
    })
    const duration = video.duration
    if (!isFinite(duration) || duration <= 0 || !video.videoWidth) throw new Error('unreadable')

    const count = Math.min(MAX_FRAMES_SAMPLED, Math.max(8, Math.floor(duration / 0.2)))
    const step = duration / count

    const scale = Math.min(1, STILL_MAX_EDGE / Math.max(video.videoWidth, video.videoHeight))
    const sw = Math.round(video.videoWidth * scale)
    const sh = Math.round(video.videoHeight * scale)
    const still = document.createElement('canvas')
    still.width = sw
    still.height = sh
    const stillCtx = still.getContext('2d')

    const tw = 240
    const th = Math.max(2, Math.round((video.videoHeight / video.videoWidth) * tw))
    const small = document.createElement('canvas')
    small.width = tw
    small.height = th
    const smallCtx = small.getContext('2d', { willReadFrequently: true })

    const scored = []
    for (let i = 0; i < count; i++) {
      const t = Math.min(duration - 0.05, i * step + step / 2)
      try {
        await seekTo(video, t)
      } catch {
        continue
      }
      smallCtx.drawImage(video, 0, 0, tw, th)
      scored.push({ time: t, score: sharpness(smallCtx, tw, th) })
      onProgress(Math.round(((i + 1) / count) * 100))
    }
    if (scored.length === 0) throw new Error('unreadable')

    // Best frames first, skipping any that sit too close in time to one already chosen.
    // Frames far blurrier than the typical frame in this video (camera moving, refocusing) are
    // dropped, unless that would leave almost nothing to choose from.
    const byScore = [...scored].sort((a, b) => b.score - a.score)
    const median = byScore[Math.floor(byScore.length / 2)].score
    const sharpEnough = byScore.filter((f) => f.score >= median * 0.25)
    const pool = sharpEnough.length >= 4 ? sharpEnough : byScore

    const chosen = []
    for (const f of pool) {
      if (chosen.length >= MAX_CANDIDATES) break
      if (chosen.every((c) => Math.abs(c.time - f.time) >= MIN_GAP_SECONDS)) chosen.push(f)
    }
    chosen.sort((a, b) => a.time - b.time)

    const out = []
    for (const f of chosen) {
      await seekTo(video, f.time)
      stillCtx.drawImage(video, 0, 0, sw, sh)
      const blob = await canvasToBlob(still)
      if (blob) out.push({ id: crypto.randomUUID(), time: f.time, score: f.score, blob, previewUrl: URL.createObjectURL(blob) })
    }
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

function VideoCaptureModal({ listingId, existingCount = 0, onClose, onSaved }) {
  const { user } = useAuth()
  const [stage, setStage] = useState('intro') // intro | working | pick | saving
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [frames, setFrames] = useState([])
  const [keep, setKeep] = useState({}) // id -> shot type label
  const framesRef = useRef([])
  const overlayRef = useRef(null)

  // The listing panel closes itself on any mousedown outside it. This window is drawn on the
  // page body (outside the panel), so stop those clicks from reaching the panel's listener.
  useEffect(() => {
    const el = overlayRef.current
    if (!el) return undefined
    const stop = (e) => e.stopPropagation()
    el.addEventListener('mousedown', stop)
    return () => el.removeEventListener('mousedown', stop)
  }, [])

  useEffect(() => {
    framesRef.current = frames
  }, [frames])

  // Free the preview images when the window closes.
  useEffect(() => () => {
    framesRef.current.forEach((f) => URL.revokeObjectURL(f.previewUrl))
  }, [])

  async function handleVideo(event) {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setProgress(0)
    setStage('working')
    try {
      const found = await extractCandidates(file, setProgress)
      setFrames(found)
      // Pre-select nothing: the seller decides what the buyer sees.
      setKeep({})
      setStage('pick')
    } catch {
      setStage('intro')
      setError("This browser couldn't read that video. If it came from an iPhone, try filming with Settings > Camera > Formats > Most Compatible, or open this page on your phone and film from here.")
    }
  }

  function toggle(frame) {
    setKeep((current) => {
      const next = { ...current }
      if (next[frame.id]) delete next[frame.id]
      else next[frame.id] = SHOT_TYPES[Math.min(Object.keys(current).length, SHOT_TYPES.length - 1)]
      return next
    })
  }

  function setLabel(frameId, label) {
    setKeep((current) => ({ ...current, [frameId]: label }))
  }

  const keptFrames = frames.filter((f) => keep[f.id])

  async function handleSave() {
    if (keptFrames.length === 0) return
    setStage('saving')
    setError('')
    let order = existingCount
    let failed = 0
    const savedIds = new Set()
    for (const frame of keptFrames) {
      const fileName = `${user.id}/${listingId}/${crypto.randomUUID()}.jpg`
      const { error: uploadError } = await supabase.storage
        .from('listing-photos')
        .upload(fileName, frame.blob, { contentType: 'image/jpeg' })
      if (uploadError) {
        console.error('Error uploading frame:', uploadError.message)
        failed++
        continue
      }
      const { data: urlData } = supabase.storage.from('listing-photos').getPublicUrl(fileName)
      const { error: insertError } = await supabase.from('listing_photos').insert({
        listing_id: listingId,
        image_url: urlData.publicUrl,
        sort_order: order,
        label: keep[frame.id],
        source: 'video'
      })
      if (insertError) {
        console.error('Error saving frame:', insertError.message)
        failed++
        continue
      }
      savedIds.add(frame.id)
      order++
    }
    if (failed > 0) {
      // Drop the ones that did save so a retry doesn't add them twice.
      setFrames((current) => current.filter((f) => !savedIds.has(f.id)))
      setKeep((current) => {
        const next = { ...current }
        savedIds.forEach((id) => delete next[id])
        return next
      })
      setStage('pick')
      setError(`${failed} of ${keptFrames.length} photos didn't save. The others are already on the listing, so tap Save again to retry just these.`)
      if (savedIds.size > 0) onSaved()
      return
    }
    onSaved()
    onClose()
  }

  const btn = 'font-sans text-sm rounded px-3.5 py-2 cursor-pointer border'

  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-[1100] bg-black/70 flex items-start sm:items-center justify-center p-0 sm:p-6 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="bg-bg text-text w-full max-w-2xl sm:rounded-lg border border-border font-sans min-h-screen sm:min-h-0">
        <div className="flex items-start justify-between gap-3 p-5 pb-2">
          <div>
            <h2 className="m-0 font-serif italic text-2xl text-text">Film your copy</h2>
            <p className="m-0 mt-1 text-sm text-text-muted">One short video becomes labelled photos for this listing.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="bg-transparent border-0 text-2xl leading-none text-text-muted cursor-pointer hover:text-accent">×</button>
        </div>

        <div className="p-5 pt-3">
          {stage === 'intro' && (
            <div>
              <p className="text-sm text-text mb-2 mt-0">Film these in one go, about 20 to 40 seconds. Move slowly and hold each one still for a second:</p>
              <ol className="text-sm text-text-muted pl-5 mt-0 mb-4 leading-relaxed">
                {CHECKLIST.map((c) => <li key={c}>{c}</li>)}
              </ol>
              <p className="text-xs text-text-muted mt-0 mb-4">
                Tip: use one light from the side, and keep your phone steady. Nothing is uploaded until you choose which photos to keep.
              </p>
              {error && <p className="text-sm text-[#c1666b] mb-3">{error}</p>}
              <label className={`${btn} inline-block bg-accent text-white border-accent`}>
                Record or choose a video
                <input type="file" accept="video/*" capture="environment" onChange={handleVideo} className="hidden" />
              </label>
            </div>
          )}

          {stage === 'working' && (
            <div className="py-8 text-center">
              <p className="text-sm text-text m-0">Finding the sharpest frames… {progress}%</p>
              <div className="mt-3 h-1.5 bg-border rounded overflow-hidden"><div className="h-full bg-accent" style={{ width: `${progress}%` }} /></div>
              <p className="text-xs text-text-muted mt-3 mb-0">Keep this tab open. This can take a minute for a long video.</p>
            </div>
          )}

          {(stage === 'pick' || stage === 'saving') && (
            <div>
              <p className="text-sm text-text mt-0 mb-1">Tap the photos you want buyers to see, then say what each one shows. They are in the order you filmed them.</p>
              <p className="text-xs text-text-muted mt-0 mb-3">{keptFrames.length} selected</p>
              {error && <p className="text-sm text-[#c1666b] mb-3">{error}</p>}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {frames.map((f) => {
                  const on = Boolean(keep[f.id])
                  return (
                    <div key={f.id} className={`rounded border ${on ? 'border-accent' : 'border-border'} bg-surface overflow-hidden`}>
                      <button type="button" onClick={() => toggle(f)} disabled={stage === 'saving'} className="block w-full p-0 border-0 bg-transparent cursor-pointer relative">
                        <img src={f.previewUrl} alt="" className="w-full aspect-[4/3] object-cover block" />
                        {on && <span className="absolute top-1.5 right-1.5 bg-accent text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">✓</span>}
                      </button>
                      {on ? (
                        <select value={keep[f.id]} onChange={(e) => setLabel(f.id, e.target.value)} disabled={stage === 'saving'} className="w-full text-xs bg-bg border-0 border-t border-border px-1.5 py-1.5 text-text">
                          {SHOT_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      ) : (
                        <p className="m-0 text-[11px] text-text-muted px-1.5 py-1.5 border-t border-border">{f.time.toFixed(1)}s</p>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-5">
                <button type="button" onClick={handleSave} disabled={keptFrames.length === 0 || stage === 'saving'} className={`${btn} bg-accent text-white border-accent disabled:opacity-50`}>
                  {stage === 'saving' ? 'Saving…' : `Save ${keptFrames.length || ''} photo${keptFrames.length === 1 ? '' : 's'} to listing`}
                </button>
                <button type="button" onClick={() => { setFrames([]); setKeep({}); setStage('intro') }} disabled={stage === 'saving'} className={`${btn} bg-transparent text-text border-border`}>
                  Film again
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

export default VideoCaptureModal
