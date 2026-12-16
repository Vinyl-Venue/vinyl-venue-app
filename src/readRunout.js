import { supabase } from './supabaseClient'

// Runout etchings are small and low-contrast, so keep more detail than the tracklist reader does.
const RUNOUT_MAX_SIDE = 2400

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be read as a photo.')) }
    img.src = url
  })
}

// Pale etching on shiny black vinyl barely differs from the background. This turns the photo grey,
// removes uneven lighting (a blurred copy is subtracted) and stretches what is left to full contrast.
function enhance(canvas) {
  const w = canvas.width
  const h = canvas.height
  const ctx = canvas.getContext('2d')
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const n = w * h
  const gray = new Float32Array(n)
  for (let i = 0; i < n; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]

  let bg = null
  try {
    const c2 = document.createElement('canvas')
    c2.width = w
    c2.height = h
    const x2 = c2.getContext('2d')
    if ('filter' in x2) {
      x2.filter = `blur(${Math.max(8, Math.round(Math.max(w, h) / 40))}px)`
      x2.drawImage(canvas, 0, 0)
      x2.filter = 'none'
      const b = x2.getImageData(0, 0, w, h).data
      const arr = new Float32Array(n)
      let diff = 0
      for (let i = 0; i < n; i++) {
        arr[i] = 0.299 * b[i * 4] + 0.587 * b[i * 4 + 1] + 0.114 * b[i * 4 + 2]
        diff += Math.abs(arr[i] - gray[i])
      }
      // If the browser ignored the blur the copy equals the photo and subtracting it would erase everything.
      if (diff / n > 0.5) bg = arr
    }
  } catch { /* no flat-field on this browser; contrast stretch alone still helps */ }

  const val = new Float32Array(n)
  const hist = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, Math.min(255, bg ? gray[i] - bg[i] + 128 : gray[i]))
    val[i] = v
    hist[v | 0]++
  }
  let acc = 0
  let lo = 0
  let hi = 255
  for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * 0.02) { lo = k; break } }
  acc = 0
  for (let k = 255; k >= 0; k--) { acc += hist[k]; if (acc >= n * 0.02) { hi = k; break } }
  const span = Math.max(24, hi - lo)
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, Math.min(255, ((val[i] - lo) / span) * 255))
    d[i * 4] = v
    d[i * 4 + 1] = v
    d[i * 4 + 2] = v
  }
  ctx.putImageData(img, 0, 0)
}

// crop: optional { x, y, w, h } as fractions (0 to 1) of the photo. A tight crop keeps far more detail.
async function prepare(file, crop, doEnhance, maxSide = RUNOUT_MAX_SIDE, quality = 0.92) {
  const img = await loadImage(file)
  const sw = crop ? Math.max(1, Math.round(crop.w * img.naturalWidth)) : img.naturalWidth
  const sh = crop ? Math.max(1, Math.round(crop.h * img.naturalHeight)) : img.naturalHeight
  const sx = crop ? Math.round(crop.x * img.naturalWidth) : 0
  const sy = crop ? Math.round(crop.y * img.naturalHeight) : 0
  const scale = Math.min(crop ? 2 : 1, maxSide / Math.max(sw, sh))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sw * scale))
  canvas.height = Math.max(1, Math.round(sh * scale))
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  if (doEnhance) enhance(canvas)
  return canvas.toDataURL('image/jpeg', quality).split(',')[1]
}

async function readOnce(base64) {
  const { data, error } = await supabase.functions.invoke('read-runout', { body: { imageBase64: base64, mediaType: 'image/jpeg' } })
  if (error) return { lines: [], note: null, error: 'Could not read the photo. Please try again.' }
  if (data?.error) return { lines: [], note: null, error: data.error }
  return { lines: data.lines || [], note: data.note || null, error: '' }
}

// Higher is better: readable characters count, guessed ones (?) cost double.
function quality(lines) {
  return lines.reduce((sum, l) => sum + (l.text.match(/[A-Za-z0-9]/g) || []).length - 2 * (l.text.match(/\?/g) || []).length, 0)
}
function unsure(lines) {
  const all = lines.map((l) => l.text).join('')
  return all.length === 0 ? 1 : (all.match(/\?/g) || []).length / all.length
}

// Sends a photo of the runout (dead wax) to the read-runout function. First with the contrast-enhanced
// picture; if nothing readable comes back, or too much is guessed, again with the plain photo, and the
// better of the two is kept. Returns { lines: [{ side, text }], note, error }.
export async function readRunoutFromPhoto(file, crop = null) {
  let best = null
  let lastError = ''
  for (const doEnhance of [true, false]) {
    let base64
    try { base64 = await prepare(file, crop, doEnhance) } catch (e) { return { lines: [], note: null, error: e.message } }
    const r = await readOnce(base64)
    if (r.error) { lastError = r.error; continue }
    if (!best || quality(r.lines) > quality(best.lines)) best = r
    if (best.lines.length > 0 && unsure(best.lines) < 0.15) break
  }
  if (!best) return { lines: [], note: null, error: lastError || 'Could not read the photo. Please try again.' }
  if (best.lines.length > 0 && unsure(best.lines) >= 0.15) {
    best = { ...best, note: [best.note, 'Several characters could not be read. Drag a box tightly around the etching and read again.'].filter(Boolean).join(' ') }
  }
  return { ...best, error: '' }
}

// ---------- Several photos of one runout ----------
// Etching runs all the way round the dead wax, so one picture rarely shows every mark sharply.
// Each photo is read on its own and the lines are merged: a line seen in two photos is kept once, a
// half-read line (with ?) is replaced by a cleaner reading of the same line, and a short line is
// absorbed into a longer one that contains it.

const norm = (t) => t.toUpperCase().replace(/[\s\-_.,/\\]+/g, '')

function sameWithUnknowns(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && a[i] !== '?' && b[i] !== '?') return false
  return true
}
const unknowns = (t) => (t.match(/\?/g) || []).length

export function mergeRunoutLines(groups) {
  const out = []
  for (const line of groups.flat()) {
    const n = norm(line.text)
    if (n.length === 0) continue
    let handled = false
    for (let i = 0; i < out.length && !handled; i++) {
      const on = norm(out[i].text)
      if (n === on || sameWithUnknowns(n, on)) {
        if (unknowns(line.text) < unknowns(out[i].text)) out[i] = { ...line, side: line.side || out[i].side }
        else if (!out[i].side && line.side) out[i] = { ...out[i], side: line.side }
        handled = true
      } else if (n.length >= 6 && on.includes(n) && unknowns(n) === 0) {
        handled = true // already inside a longer line
      } else if (on.length >= 6 && n.includes(on) && unknowns(on) === 0) {
        out[i] = { ...line, side: line.side || out[i].side } // the new reading is the fuller one
        handled = true
      }
    }
    if (!handled) out.push(line)
  }
  return out.slice(0, 20)
}

// shots: [{ file, box }]. Returns { lines, note, error }. Photos that fail or show nothing do not stop the others.
export async function readRunoutFromPhotos(shots, onProgress = null) {
  const results = []
  for (let i = 0; i < shots.length; i++) {
    if (onProgress) onProgress(i + 1, shots.length)
    results.push(await readRunoutFromPhoto(shots[i].file, shots[i].box || null))
  }
  return combineRunoutResults(results)
}

// Merges results already read for each photo (so the page can keep and reuse them).
export function combineRunoutResults(results) {
  const ok = results.filter((r) => !r.error)
  if (ok.length === 0) return { lines: [], note: null, error: results.find((r) => r.error)?.error || 'Could not read the photos. Please try again.' }
  const lines = mergeRunoutLines(ok.map((r) => r.lines))
  const notes = []
  results.forEach((r, i) => {
    if (r.error) notes.push(`Photo ${i + 1} could not be read.`)
    else if (r.lines.length === 0) notes.push(`Photo ${i + 1}: ${r.note || 'no etching found'}.`)
  })
  if (lines.length > 0 && unsure(lines) >= 0.15) notes.push('Several characters could not be read. Add a closer photo of that stretch.')
  return { lines, note: notes.join(' ') || null, error: '' }
}

// ---------- All photos in ONE request (dead wax etchings and the printed centre label) ----------
// Each photo goes as it was shot (colour, which the label needs) plus a contrast-enhanced copy (which
// the etching needs). If the collector drew a box, the enhanced copy is just that area. The server reads
// them together, so a mark cut off in one photo can be completed from another.
// Returns { lines, etchings, label, note, error }. `lines` is ordered matrix numbers first.
const KIND_RANK = { matrix: 0, stamped: 1, handwritten: 2, other: 3 }

// The last photos that were read are kept (small, colour) so the pressing finder can compare the printed
// centre label with each candidate's Discogs photos without asking for the photos again.
let labelPhotos = []
let labelRead = null
let labelVersion = 0
export function getLabelPhotos() { return { photos: labelPhotos, mine: labelRead, version: labelVersion } }
export function clearLabelPhotos() { if (labelPhotos.length) { labelPhotos = []; labelRead = null; labelVersion += 1 } }

export async function readRunoutPhotos(shots, onProgress = null) {
  const tight = shots.length > 5
  const images = []
  const smalls = []
  for (let i = 0; i < shots.length; i++) {
    if (onProgress) onProgress(`Preparing photo ${i + 1} of ${shots.length}…`)
    const s = shots[i]
    try {
      images.push({ base64: await prepare(s.file, null, false, tight ? 1400 : 1600, 0.8), mediaType: 'image/jpeg', caption: `Photo ${i + 1}, original colour` })
      if (smalls.length < 6) smalls.push({ base64: await prepare(s.file, null, false, 1000, 0.72), mediaType: 'image/jpeg' })
      images.push({
        base64: await prepare(s.file, s.box || null, true, tight ? 1600 : 1800, 0.85),
        mediaType: 'image/jpeg',
        caption: s.box ? `Photo ${i + 1}, close-up of the area the collector marked, contrast-enhanced` : `Photo ${i + 1}, contrast-enhanced copy`
      })
    } catch (e) {
      return { lines: [], etchings: [], label: null, note: null, error: e.message }
    }
  }
  if (onProgress) onProgress(`Reading ${shots.length} photo${shots.length === 1 ? '' : 's'}…`)
  const { data, error } = await supabase.functions.invoke('read-runout', { body: { images } })
  if (error) return { lines: [], etchings: [], label: null, note: null, error: 'Could not read the photos. Please try again.' }
  if (data?.error) return { lines: [], etchings: [], label: null, note: null, error: data.error }
  labelPhotos = smalls
  labelRead = data.label || null
  labelVersion += 1
  const etchings = (data.etchings || []).slice().sort((a, b) => (KIND_RANK[a.kind] ?? 3) - (KIND_RANK[b.kind] ?? 3) || b.text.length - a.text.length)
  return {
    lines: etchings.map((e) => ({ side: e.side || null, text: e.text })),
    etchings,
    label: data.label || null,
    note: data.note || null,
    error: ''
  }
}
