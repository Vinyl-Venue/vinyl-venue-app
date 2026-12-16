import { supabase } from '../supabaseClient'

// Sends the collector's label photos and each candidate pressing's Discogs photos to the compare-labels
// function, which judges label colour, text colour, logo and layout. `items` is [{ c, pv, title }] where
// pv is the loaded Discogs preview (images, formats, notes). The first Discogs image is normally the
// sleeve, so it is skipped when other photos exist.
export async function compareLabelArtwork(labelSet, items) {
  const candidates = items.map(({ c, pv, title }) => {
    const imgs = pv?.images || []
    const urls = (imgs.length > 1 ? imgs.slice(1) : []).slice(0, 5).map((i) => i.full).filter(Boolean)
    return {
      id: String(c.id),
      title,
      formats: (pv?.formats || []).flatMap((f) => [f.text, ...(f.descriptions || [])]).filter(Boolean).slice(0, 8),
      notes: pv?.notes || '',
      imageUrls: urls
    }
  })
  const { data, error } = await supabase.functions.invoke('compare-labels', {
    body: { photos: labelSet.photos, mine: labelSet.mine, candidates }
  })
  if (error) {
    let msg = 'Could not compare the labels. Please try again.'
    try { const b = await error.context.json(); if (b?.error) msg = b.error } catch { /* keep the generic message */ }
    return { candidates: [], mine: null, error: msg }
  }
  if (data?.error) return { candidates: [], mine: null, error: data.error }
  return { candidates: data.candidates || [], mine: data.mine || null, note: data.note || null, error: '' }
}
