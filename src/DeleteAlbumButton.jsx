import { useState } from 'react'

// Owner-only "Delete album" control for the selected-record panel. Two steps
// (button, then an inline confirmation) so one stray tap can't remove a record,
// and it refuses while the album is listed: deleting an album detaches its
// listing, which would leave a live listing with no record behind it.
function DeleteAlbumButton({ album, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  if (album.listing) {
    return (
      <p className="m-0 text-xs text-text-muted font-sans">
        This album is listed on the marketplace. Take the listing down first, then you can delete it from your shelf.
      </p>
    )
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="min-h-11 bg-transparent text-sm cursor-pointer border font-sans"
        style={{ color: '#b5453f', borderColor: '#b5453f' }}
      >
        Delete album
      </button>
    )
  }

  async function handleConfirm() {
    setBusy(true)
    await onDelete(album.id)
    // On success this component unmounts with the selection; on failure we
    // are still here, so let the person try again.
    setBusy(false)
    setConfirming(false)
  }

  return (
    <div className="border p-3 font-sans" style={{ borderColor: '#b5453f' }}>
      <p className="m-0 mb-1 text-sm text-text font-semibold">Delete &ldquo;{album.title}&rdquo;?</p>
      <p className="m-0 mb-3 text-xs text-text-muted">
        It comes off your shelf and out of any crates, and its comments are removed. This can&rsquo;t be undone.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setConfirming(false)}
          disabled={busy}
          className="flex-1 min-h-11 bg-surface text-text border border-border-strong text-sm cursor-pointer disabled:opacity-60"
        >
          Keep it
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy}
          className="flex-1 min-h-11 text-white border-0 text-sm font-semibold cursor-pointer disabled:opacity-60"
          style={{ background: '#b5453f' }}
        >
          {busy ? 'Deleting...' : 'Yes, delete'}
        </button>
      </div>
    </div>
  )
}

export default DeleteAlbumButton
