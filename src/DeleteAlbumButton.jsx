import { useState } from 'react'

// Owner-only "Delete album" control for the selected-record panel. One tap deletes; the shelf
// shows an Undo for a few seconds. A listed album asks one question first, because deleting it
// also cancels the listing.
function DeleteAlbumButton({ album, onDelete }) {
  const [confirming, setConfirming] = useState(false)

  // A listed album needs one clear question, because deleting it also takes the listing down.
  if (album.listing && confirming) {
    return (
      <div className="border p-3 font-sans" style={{ borderColor: '#b5453f' }}>
        <p className="m-0 mb-1 text-sm text-text font-semibold">Delete &ldquo;{album.title}&rdquo;?</p>
        <p className="m-0 mb-3 text-xs text-text-muted">
          It is listed on the marketplace. Deleting it cancels the listing too.
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setConfirming(false)} className="flex-1 min-h-11 bg-surface text-text border border-border-strong text-sm cursor-pointer">
            Keep it
          </button>
          <button
            type="button"
            onClick={() => onDelete(album.id, { cancelListing: true })}
            className="flex-1 min-h-11 text-white border-0 text-sm font-semibold cursor-pointer"
            style={{ background: '#b5453f' }}
          >
            Cancel listing and delete
          </button>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => (album.listing ? setConfirming(true) : onDelete(album.id))}
      className="min-h-11 bg-transparent text-sm cursor-pointer border font-sans"
      style={{ color: '#b5453f', borderColor: '#b5453f' }}
    >
      Delete album
    </button>
  )
}

export default DeleteAlbumButton
