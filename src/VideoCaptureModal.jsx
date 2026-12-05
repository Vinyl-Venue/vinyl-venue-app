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

// Reading a video happens in the browser. Phones can be fussy about it (iPhone videos are
// HEVC and some browsers will not play a video that is hidden), so there are two methods:
// first play it through and grab frames as it goes, and if that does not work, jump to a
// smaller set of exact times instead. Either way, a failure says exactly where it stopped.

function fail(code) {
  return new Error(code)
}

// Puts the video on the page (visible when a host is given: iPhones refuse to play a hidden
// video) and waits until its size and length are known.
async function openVideo(file, host) {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.setAttribute('playsinline', '')
  video.setAttribute('webkit-playsinline', '')
  video.setAttribute('muted', '')
  video.preload = 'auto'
  if (host) {
    video.style.cssText = 'width:100%;max-height:200px;border-radius:6px;background:#000;display:block'
    host.appendChild(video)
  } else {
    video.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none'
    document.body.appendChild(video)
  }
  const cleanup = () => {
    try { video.pause() } catch { /* ignore */ }
    video.removeAttribute('src')
    video.load()
    video.remove()
    URL.revokeObjectURL(url)
  }
  try {
    video.src = url
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(fail('open-timeout')), 20000)
      video.onloadedmetadata = () => { clearTimeout(timer); resolve() }
      video.onerror = () => {
        clearTimeout(timer)
        reject(fail(`open-error-${video.error ? video.error.code : 0}`))
      }
      video.load()
    })
    if (!isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) throw fail('no-size')
    return { video, cleanup }
  } catch (err) {
    cleanup()
    throw err
  }
}

// Draws the current frame, scores it, and encodes it, so no second pass is needed.
function makeSampler(video) {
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
  return (time) => {
    smallCtx.drawImage(video, 0, 0, tw, th)
    const score = sharpness(smallCtx, tw, th)
    stillCtx.drawImage(video, 0, 0, sw, sh)
    return canvasToBlob(still).then((blob) => (blob ? { time, score, blob } : null))
  }
}

// Method 1: play it quietly at double speed and sample as it goes.
async function captureByPlaying(video, grab, onProgress, signal) {
  const duration = video.duration
  const step = Math.max(0.25, duration / MAX_FRAMES_SAMPLED)
  const pending = []
  let nextAt = 0
  let lastFrameAt = Date.now()

  video.playbackRate = 2
  try {
    await video.play()
  } catch {
    throw fail('play-blocked')
  }

  await new Promise((resolve, reject) => {
    let done = false
    const end = (err) => {
      if (done) return
      done = true
      clearInterval(watchdog)
      if (err) reject(err); else resolve()
    }
    const take = (mediaTime) => {
      if (mediaTime < nextAt) return
      nextAt = mediaTime + step
      lastFrameAt = Date.now()
      pending.push(grab(mediaTime))
      onProgress(Math.min(99, Math.round((mediaTime / duration) * 100)))
    }
    video.onended = () => end()
    video.onerror = () => end(fail('play-error'))
    const watchdog = setInterval(() => {
      if (signal && signal.cancelled) return end(fail('cancelled'))
      if (video.ended) return end()
      if (Date.now() - lastFrameAt > 15000) end(fail('stalled'))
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
        if (done) clearInterval(tick); else take(video.currentTime)
      }, 120)
    }
  })

  return (await Promise.all(pending)).filter(Boolean)
}

// Method 2: jump to a smaller number of exact times. Slower, but needs no playback.
async function captureBySeeking(video, grab, onProgress, signal) {
  const duration = video.duration
  const count = Math.min(40, Math.max(8, Math.floor(duration / 0.5)))
  const samples = []
  for (let i = 0; i < count; i++) {
    if (signal && signal.cancelled) throw fail('cancelled')
    const time = Math.min(duration - 0.05, (i + 0.5) * (duration / count))
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(fail('seek-timeout')), 8000)
        video.onseeked = () => { clearTimeout(timer); resolve() }
        video.onerror = () => { clearTimeout(timer); reject(fail('seek-error')) }
        video.currentTime = time
      })
      const sample = await grab(time)
      if (sample) samples.push(sample)
    } catch (err) {
      if (err.message === 'cancelled') throw err
    }
    onProgress(Math.round(((i + 1) / count) * 100))
  }
  return samples
}

function pickBest(samples) {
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
  return chosen
}

// A blank frame (what some browsers return when they cannot draw a video) scores near zero.
const usable = (samples) => samples.length >= 3 && Math.max(...samples.map((s) => s.score)) > 1

async function extractCandidates(file, onProgress, signal, host) {
  const { video, cleanup } = await openVideo(file, host)
  try {
    const grab = makeSampler(video)
    let samples = []
    let firstFailure = ''
    try {
      samples = await captureByPlaying(video, grab, onProgress, signal)
    } catch (err) {
      if (err.message === 'cancelled') throw err
      firstFailure = err.message
    }
    if (!usable(samples)) {
      if (!firstFailure) firstFailure = 'no-usable-frames'
      onProgress(0)
      try {
        video.pause()
        video.currentTime = 0
        samples = await captureBySeeking(video, grab, onProgress, signal)
      } catch (err) {
        if (err.message === 'cancelled') throw err
        throw fail(`${firstFailure}+${err.message}`)
      }
      if (!usable(samples)) throw fail(`${firstFailure}+seek-no-frames`)
    }
    onProgress(100)
    return pickBest(samples).map((f) => ({ id: crypto.randomUUID(), time: f.time, score: f.score, blob: f.blob, previewUrl: URL.createObjectURL(f.blob) }))
  } finally {
    cleanup()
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
  const hostRef = useRef(null)
  const [detail, setDetail] = useState('')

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
      // Let the progress view draw first so the video can be shown in it.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const found = await extractCandidates(file, setProgress, cancelRef.current, hostRef.current)
      setFrames(found)
      // Pre-select nothing: the seller decides what the buyer sees.
      setKeep({})
      setStage('pick')
    } catch (err) {
      setStage('intro')
      if (err && err.message === 'cancelled') return
      setDetail((err && err.message) || 'unknown')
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
              {error && <p className="text-sm text-[#c1666b] mb-1">{error}</p>}
              {error && detail && <p className="text-[11px] text-text-muted mb-3 mt-0">Technical detail (send this if it keeps happening): {detail}</p>}
              <label className={`${btn} inline-block bg-accent text-white border-accent`}>
                Record or choose a video
                <input type="file" accept="video/*" capture="environment" onChange={handleVideo} className="hidden" />
              </label>
            </div>
          )}

          {stage === 'working' && (
            <div className="py-4 text-center">
              <div ref={hostRef} className="mb-4" />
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
