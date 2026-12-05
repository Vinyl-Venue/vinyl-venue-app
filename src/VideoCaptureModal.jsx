import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient'
import { useAuth } from './AuthContext'
import { setAlbumCover } from './albumCover'

// Turns one short video of a copy (cover, sleeve, disc, labels, runout) into labelled still
// photos for a listing. The video never leaves the phone: frames are pulled out here in the
// browser, the sharpest ones are offered, and only the stills the seller keeps are uploaded.

export const SHOT_TYPES = [
  'Front cover',
  'Back cover',
  'Spine',
  'Corners and edges',
  'Gatefold, inside spread',
  'Inner sleeve',
  'Inserts and extras',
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

// Extra steps shown only when the seller says the album is a gatefold.
const GATEFOLD_STEP = 'Open the gatefold flat and film the whole inside spread, including the seams and corners'
const EXTRAS_STEP = 'Any inner sleeve, poster, booklet or obi strip that comes with it'

const MAX_FRAMES_SAMPLED = 150
const MAX_CANDIDATES = 24
const MIN_GAP_SECONDS = 0.6
const STILL_MAX_EDGE = 1400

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

// Plays the video muted at double speed and takes a frame every few tenths of a second,
// scoring each for sharpness. Playing is far more reliable on phones than asking a big 4K
// video to jump to hundreds of exact times. Returns the best spread-out frames in the order
// they were filmed.
async function extractCandidates(file, onProgress, signal) {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.setAttribute('playsinline', '')
  video.setAttribute('muted', '')
  video.preload = 'auto'
  // Some phone browsers will not decode a video that is not on the page.
  video.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none'
  document.body.appendChild(video)
  video.src = url

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('unreadable')), 20000)
      video.onloadedmetadata = () => { clearTimeout(timer); resolve() }
      video.onerror = () => { clearTimeout(timer); reject(new Error('unreadable')) }
      video.load()
    })
    const duration = video.duration
    if (!isFinite(duration) || duration <= 0) throw new Error('unreadable')

    const step = Math.max(0.25, duration / MAX_FRAMES_SAMPLED)
    // Wait until the first real frame exists, so its size is known.
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('unreadable')), 20000)
      video.onplaying = () => { clearTimeout(timer); resolve() }
      video.onerror = () => { clearTimeout(timer); reject(new Error('unreadable')) }
      video.playbackRate = 2
      const p = video.play()
      if (p && p.catch) p.catch(() => { clearTimeout(timer); reject(new Error('unreadable')) })
    })
    if (!video.videoWidth) throw new Error('unreadable')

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

    const samples = []
    const pending = []
    let nextAt = 0
    let lastProgressAt = Date.now()

    function take(mediaTime) {
      if (mediaTime < nextAt) return
      nextAt = mediaTime + step
      lastProgressAt = Date.now()
      smallCtx.drawImage(video, 0, 0, tw, th)
      const score = sharpness(smallCtx, tw, th)
      stillCtx.drawImage(video, 0, 0, sw, sh)
      // Encoded now, while this frame is on screen, so no second pass over the video is needed.
      pending.push(canvasToBlob(still).then((blob) => {
        if (blob) samples.push({ time: mediaTime, score, blob })
      }))
      onProgress(Math.min(99, Math.round((mediaTime / duration) * 100)))
    }

    await new Promise((resolve, reject) => {
      let done = false
      const finish = () => { if (!done) { done = true; clearInterval(watchdog); resolve() } }
      const fail = (err) => { if (!done) { done = true; clearInterval(watchdog); reject(err) } }
      video.onended = finish
      video.onerror = () => fail(new Error('unreadable'))
      // Gives up if the video stops delivering frames for 20 seconds.
      const watchdog = setInterval(() => {
        if (signal && signal.cancelled) return fail(new Error('cancelled'))
        if (Date.now() - lastProgressAt > 20000) return fail(new Error('unreadable'))
        if (video.ended) finish()
      }, 500)
      if (typeof video.requestVideoFrameCallback === 'function') {
        const onFrame = (_now, meta) => {
          if (done) return
          take(meta.mediaTime)
          video.requestVideoFrameCallback(onFrame)
        }
        video.requestVideoFrameCallback(onFrame)
      } else {
        const tick = setInterval(() => {
          if (done) { clearInterval(tick); return }
          take(video.currentTime)
        }, 120)
      }
    })

    await Promise.all(pending)
    if (samples.length === 0) throw new Error('unreadable')
    samples.sort((a, b) => a.time - b.time)

    // Frames far blurrier than the typical frame in this video (camera moving, refocusing) are
    // dropped, unless that would leave almost nothing to choose from.
    const byScore = [...samples].sort((a, b) => b.score - a.score)
    const median = byScore[Math.floor(byScore.length / 2)].score
    const sharpEnough = byScore.filter((f) => f.score >= median * 0.25)
    const pool = sharpEnough.length >= 4 ? sharpEnough : byScore

    // Best frames first, skipping any that sit too close in time to one already chosen.
    const chosen = []
    for (const f of pool) {
      if (chosen.length >= MAX_CANDIDATES) break
      if (chosen.every((c) => Math.abs(c.time - f.time) >= MIN_GAP_SECONDS)) chosen.push(f)
    }
    chosen.sort((a, b) => a.time - b.time)

    onProgress(100)
    return chosen.map((f) => ({ id: crypto.randomUUID(), time: f.time, score: f.score, blob: f.blob, previewUrl: URL.createObjectURL(f.blob) }))
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    URL.revokeObjectURL(url)
  }
}

function VideoCaptureModal({ listingId, albumId, existingCount = 0, onClose, onSaved }) {
  const { user } = useAuth()
  const [stage, setStage] = useState('intro') // intro | working | pick | saving
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [gatefold, setGatefold] = useState(false)
  const [frames, setFrames] = useState([])
  const [keep, setKeep] = useState({}) // id -> shot type label
  const framesRef = useRef([])
  const overlayRef = useRef(null)
  const cancelRef = useRef({ cancelled: false })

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
    cancelRef.current.cancelled = true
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
      cancelRef.current = { cancelled: false }
      const found = await extractCandidates(file, setProgress, cancelRef.current)
      setFrames(found)
      // Pre-select nothing: the seller decides what the buyer sees.
      setKeep({})
      setStage('pick')
    } catch (err) {
      setStage('intro')
      if (err && err.message === 'cancelled') return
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
    let frontCoverUrl = null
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
      if (!frontCoverUrl && keep[frame.id] === 'Front cover') frontCoverUrl = urlData.publicUrl
      order++
    }
    // The first photo marked "Front cover" becomes this album's cover for everyone who sees it.
    if (frontCoverUrl && albumId) {
      await setAlbumCover({ albumId, url: frontCoverUrl, userId: user.id })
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
              <div className="flex gap-2 mb-3" role="radiogroup" aria-label="Cover type">
                {[[false, 'Standard cover'], [true, 'Gatefold']].map(([val, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={gatefold === val}
                    onClick={() => setGatefold(val)}
                    className={`${btn} ${gatefold === val ? 'bg-text text-bg border-text' : 'bg-transparent text-text border-border'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <ol className="text-sm text-text-muted pl-5 mt-0 mb-4 leading-relaxed">
                {[...CHECKLIST.slice(0, 2), ...(gatefold ? [GATEFOLD_STEP] : []), ...CHECKLIST.slice(2), EXTRAS_STEP].map((c) => <li key={c}>{c}</li>)}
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
              <p className="text-sm text-text m-0">{progress === 0 ? 'Opening your video…' : `Finding the sharpest frames… ${progress}%`}</p>
              <div className="mt-3 h-1.5 bg-border rounded overflow-hidden"><div className="h-full bg-accent" style={{ width: `${progress}%` }} /></div>
              <p className="text-xs text-text-muted mt-3 mb-3">Keep this tab open and your screen on. It plays through your video once, so it takes about half the video's length.</p>
              <button type="button" onClick={() => { cancelRef.current.cancelled = true }} className={`${btn} bg-transparent text-text border-border`}>Cancel</button>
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
