import { supabase } from './supabaseClient'

// Records each step of an "identify this pressing" attempt (photo read, search, pick, reject, save) in the
// identification_events table, so how well the flow finds the right pressing can be measured. Text only; no photos.
// Logging is best-effort: it never blocks or breaks the form, and a failure is ignored.
function makeId() {
  try { return crypto.randomUUID() } catch { return `s${Date.now()}${Math.random().toString(36).slice(2, 8)}` }
}
let sessionId = makeId()

// One attempt = one record being identified. Call when the form is cleared or a different record is loaded.
export function newIdentificationSession() { sessionId = makeId() }

export function logIdentification(event, data = {}) {
  try {
    const clean = JSON.parse(JSON.stringify(data))
    if (JSON.stringify(clean).length > 8000) return
    supabase.from('identification_events').insert({ session_id: sessionId, event, data: clean }).then(
      ({ error }) => { if (error) console.debug('identification log skipped:', error.message) },
      () => {}
    )
  } catch { /* never let logging break the form */ }
}

// What the photo reader found, in a compact form.
export function summarizeRead(lines, extras) {
  const src = extras?.etchings?.length ? extras.etchings : (lines || [])
  const l = extras?.label || null
  return {
    etchings: src.map((e) => ({
      text: String(e.text || '').slice(0, 80),
      kind: e.kind || null,
      certainty: Number.isFinite(e.certainty) ? e.certainty : null,
      edited: !!e.edited
    })),
    label: l ? { artist: l.artist || null, title: l.title || null, labelName: l.labelName || null, catalogNumber: l.catalogNumber || null, country: l.country || null } : null
  }
}
