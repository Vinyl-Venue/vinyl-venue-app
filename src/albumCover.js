import { supabase } from './supabaseClient'

// Makes one of the owner's own photos the cover for an album: on their shelf, in their
// crates, and on any of its active listings (a listing keeps its own copy of the image, so it
// is updated too). Other people then see the cover of the actual copy for sale.
export async function setAlbumCover({ albumId, url, userId }) {
  if (!albumId || !url || !userId) return { ok: false, error: 'Missing album or photo.' }

  const { error: albumError } = await supabase
    .from('albums')
    .update({ image_url: url })
    .eq('id', albumId)
    .eq('user_id', userId)

  if (albumError) {
    console.error('Error setting album cover:', albumError.message)
    return { ok: false, error: 'Could not update the album cover.' }
  }

  const { error: listingError } = await supabase
    .from('listings')
    .update({ image_url: url })
    .eq('album_id', albumId)
    .eq('user_id', userId)
    .eq('status', 'active')

  if (listingError) {
    console.error('Error updating listing cover:', listingError.message)
  }

  // Lets any open page (the shelf, the detail panel) show the new cover without a reload.
  window.dispatchEvent(new CustomEvent('vv:album-cover-changed', { detail: { albumId, url } }))
  return { ok: true, listingUpdated: !listingError }
}
