import { supabase } from './supabaseClient'
import { downscaleImage } from './readTracklist'

// Runout etchings are small, so keep more detail than the tracklist reader does.
const RUNOUT_MAX_SIDE = 2400

// Sends a photo of the runout (dead wax) to the read-runout function.
// Returns { lines: [{ side, text }], note, error }.
export async function readRunoutFromPhoto(file) {
  let image
  try { image = await downscaleImage(file, RUNOUT_MAX_SIDE) } catch (e) { return { lines: [], note: null, error: e.message } }
  const { data, error } = await supabase.functions.invoke('read-runout', {
    body: { imageBase64: image.base64, mediaType: image.mediaType }
  })
  if (error) return { lines: [], note: null, error: 'Could not read the photo. Please try again.' }
  if (data?.error) return { lines: [], note: null, error: data.error }
  return { lines: data.lines || [], note: data.note || null, error: '' }
}
