// Same convention as ShelfWallView's LISTING_BADGES, ShelfCrateGridView's
// LISTING_BADGES, and MarketplaceGrid's BADGE_COLORS, so a listed record
// reads the same everywhere it appears — including the plain Grid view,
// which previously showed no listing status at all while Wall and
// Crates both did.
const LISTING_BADGES = {
  fixed: { label: 'For sale', color: '#b5453f' },
  trade: { label: 'Trade only', color: '#7c9885' },
  fixed_or_trade: { label: 'For sale or trade', color: '#b08d57' },
  auction: { label: 'Auction', color: '#c1666b' }
}

function RecordCard({ title, artist, year, genre, imageUrl, isInCollection, copyNumber, editionSize, listing, onDelete, onClick, onEdit }) {
  const numbered = copyNumber ? `No. ${copyNumber}${editionSize ? `/${editionSize}` : ''}` : ''
  function handleDeleteClick(event) {
    event.stopPropagation()
    if (!window.confirm(`Delete "${title}" from your shelf? This can't be undone.`)) return
    onDelete()
  }

  return (
    <div
      className="aspect-square bg-surface border border-border rounded relative cursor-pointer transition-all hover:border-accent hover:-translate-y-0.5"
      onClick={onClick}
    >
      <img
        src={imageUrl || "https://placehold.co/400x400/1c1a15/a8a29a?text=No+cover+yet"}
        alt={title}
        className="w-full h-full object-cover rounded"
      />
      {/* Caption bar: the title gets the full width of the cover and can
          wrap to two lines instead of being clipped in a small pill, and
          the dark gradient keeps it readable over any cover art. The
          status badge moved to the top-left so it never competes with
          the title (and the edit/delete buttons own the top-right). */}
      <div
        className="absolute inset-x-0 bottom-0 rounded-b px-2.5 pb-2 pt-10 pointer-events-none"
        style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.6) 55%, rgba(0,0,0,0) 100%)' }}
      >
        <p
          className="m-0 font-serif font-semibold text-white text-[15px] leading-snug line-clamp-2"
          style={{ textShadow: '0 1px 3px rgba(0,0,0,0.7)' }}
        >
          {title}
        </p>
        <p className="m-0 mt-0.5 font-sans text-xs text-white/85 truncate">
          {artist}
        </p>
        {(year || genre || numbered || (listing && listing.listingType !== 'trade' && listing.price != null)) && (
          <p className="m-0 mt-0.5 font-sans text-[11px] text-white/60 truncate">
            {[year, genre, numbered].filter(Boolean).join(' · ')}
            {listing && listing.listingType !== 'trade' && listing.price != null && (
              <span className="text-white font-bold">{year || genre || numbered ? ' · ' : ''}${Number(listing.price).toFixed(2)}</span>
            )}
          </p>
        )}
      </div>
      {/* Wishlist and listing status are mutually exclusive — a
          wishlist item isn't something you own yet, so it can't also
          be something you're selling or trading — which is why they
          safely share this one badge slot instead of needing two. */}
      {isInCollection === false ? (
        <span className="absolute top-2 left-2 text-xs font-semibold text-white bg-black/70 px-2 py-0.5 rounded">
          Wishlist
        </span>
      ) : listing ? (
        <span
          className="absolute top-2 left-2 text-xs font-bold text-white px-2 py-0.5 rounded shadow"
          style={{ background: LISTING_BADGES[listing.listingType]?.color || '#1c1a15' }}
        >
          {LISTING_BADGES[listing.listingType]?.label || 'Listed'}
        </span>
      ) : null}
      {(onEdit || onDelete) && (
      <div className="absolute top-2 right-2 flex gap-1.5">
        <button
          onClick={onEdit}
          className="w-6 h-6 rounded-full border-0 bg-black/70 text-white text-sm leading-none cursor-pointer hover:bg-accent hover:text-bg"
        >
          ✎
        </button>
        <button
          onClick={handleDeleteClick}
          className="w-6 h-6 rounded-full border-0 bg-black/70 text-white text-base leading-none cursor-pointer hover:bg-accent hover:text-bg"
        >
          ×
        </button>
      </div>
      )}
    </div>
  )
}

export default RecordCard