import { useState } from 'react'
import RecordCard from '../RecordCard'
import { groupByAlbum, pressingSignature } from '../marketplace/pressings'

// The "Grid" view: a four-across cover grid. Search / sort / filter live in
// the shelf toolbar above it, so this only draws what it is given.
//
// Several copies / pressings of the same album are stacked into one tile so
// they take one cell instead of several. The arrows flip through them in
// place (same idea as the Crates view); clicking the cover opens the one showing.
function groupAlbums(albums) {
  // Wishlist items never stack with owned copies.
  const owned = groupByAlbum(albums.filter((a) => a?.isInCollection !== false)).map((g) => ({ ...g, key: `o|${g.key}` }))
  const wished = groupByAlbum(albums.filter((a) => a?.isInCollection === false)).map((g) => ({ ...g, key: `w|${g.key}` }))
  // Keep the order the shelf is sorted in: place each group where its first album sits.
  const all = [...owned, ...wished]
  const pos = new Map(albums.map((a, i) => [a, i]))
  return all.sort((x, y) => pos.get(x.items[0]) - pos.get(y.items[0]))
}

// The pressing switcher sits in its own bar under the cover so it never covers the art.
const bar = 'flex items-center justify-between gap-0.5 mt-1.5 bg-surface border border-border rounded px-0.5 py-0.5'
const arrow = 'w-6 h-7 flex-shrink-0 rounded border-0 bg-transparent text-text text-lg leading-none cursor-pointer hover:bg-bg hover:text-accent flex items-center justify-center'

// One stacked tile: the other pressings' covers peek out behind the front
// card toward the top-right, fading with depth, like the Crates view.
function PressingStack({ items, renderCard, onCompare }) {
  const [idx, setIdx] = useState(0)
  const n = items.length
  const cur = idx % n
  const layers = Math.min(n - 1, 3)
  const step = 9
  const pad = layers * step
  const opacities = [0.85, 0.65, 0.45]
  // What tells this pressing apart from the others in the stack.
  const front = items[cur] || {}
  const detail = [front.pressingYear || front.year, front.pressingCountry, front.label].filter(Boolean).join(' · ')
  const [listOpen, setListOpen] = useState(false)
  // Are these several copies of one pressing, or different pressings of the same album?
  const kindOf = (it) => (it.discogsReleaseId ? `d${it.discogsReleaseId}` : `s${pressingSignature(it)}`)
  const distinct = new Set(items.map(kindOf)).size
  const noun = distinct === 1 ? 'copy' : distinct === n ? 'pressing' : 'version'
  const nounPlural = distinct === 1 ? 'copies' : distinct === n ? 'pressings' : 'versions'

  function flip(delta, e) {
    e.stopPropagation()
    setIdx((i) => (i + delta + n) % n)
  }

  return (
    <div>
      {/* The peeking covers are positioned against this box only (card area), not the bar below. */}
      <div className="relative" style={{ paddingTop: pad, paddingRight: pad }}>
      {[3, 2, 1].filter((d) => layers >= d).map((d) => (
        <div
          key={d}
          aria-hidden
          className="absolute rounded border border-border bg-surface overflow-hidden"
          style={{ left: d * step, bottom: d * step, top: pad - d * step, right: pad - d * step }}
        >
          <img
            src={items[(cur + d) % n]?.imageUrl || 'https://placehold.co/400x400/1c1a15/a8a29a?text=No+cover+yet'}
            alt=""
            className="w-full h-full object-cover"
            style={{ opacity: opacities[d - 1] }}
          />
        </div>
      ))}
      <div className="relative">{renderCard(items[cur])}</div>
      </div>
      <div className={bar} style={{ marginRight: pad }}>
        <button type="button" aria-label={`Previous ${noun}`} className={arrow} onClick={(e) => flip(-1, e)}>&lsaquo;</button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setListOpen((v) => !v) }}
          aria-expanded={listOpen}
          title={`See all ${n} ${nounPlural}`}
          className="min-w-0 flex-1 text-center font-sans leading-tight bg-transparent border-0 p-0 cursor-pointer"
        >
          <p className="m-0 text-[11px] font-semibold text-text whitespace-nowrap">{n} {nounPlural} &middot; {cur + 1} of {n}</p>
          {detail && <p className="m-0 text-[10px] text-text-muted truncate">{detail}</p>}
        </button>
        <button type="button" aria-label={`Next ${noun}`} className={arrow} onClick={(e) => flip(1, e)}>&rsaquo;</button>
      </div>
      {onCompare && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onCompare(items) }}
          className="block w-full mt-1 py-1 text-[11px] text-accent bg-transparent border-0 underline cursor-pointer font-sans"
          style={{ paddingRight: pad }}
        >
          Compare {n === 2 ? 'both' : `all ${n}`} side by side
        </button>
      )}
      {listOpen && (
        <ul className="list-none m-0 mt-1 p-0 border border-border rounded bg-surface font-sans" style={{ marginRight: pad }}>
          {items.map((it, i) => (
            <li key={it.id ?? i}>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setIdx(i); setListOpen(false) }}
                className={`w-full text-left px-2 py-1.5 text-[11px] bg-transparent border-0 cursor-pointer hover:bg-bg ${i === cur ? 'text-accent font-semibold' : 'text-text'}`}
              >
                {[it.pressingYear || it.year, it.pressingCountry, it.label, it.catalogNumber].filter(Boolean).join(' · ') || `${noun[0].toUpperCase()}${noun.slice(1)} ${i + 1}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// stackPressings=false lists every pressing as its own tile (used when the shelf is grouped by pressing year).
function ShelfAlbumGrid({ albums, isOwnProfile, onDelete, onEdit, onSelect, onCompare, stackPressings = true, selectMode = false, selectedIds, onToggle }) {
  function card(album, i) {
    const picked = selectMode && !!selectedIds && selectedIds.has(album?.id)
    const tile = (
      <RecordCard
        key={album?.id ?? i}
        title={album?.title}
        artist={album?.artist}
        year={album?.year}
        genre={album?.genre}
        imageUrl={album?.imageUrl}
        isInCollection={album?.isInCollection}
        copyNumber={album?.copyNumber}
        editionSize={album?.editionSize}
        listing={album?.listing}
        rarityRank={album?.rarityRank}
        rarityBreakdown={album?.rarityBreakdown}
        // Edit and delete live in the detail panel (and in Select mode), not on every cover.
        onClick={() => (selectMode ? onToggle(album) : onSelect(album))}
      />
    )
    if (!selectMode) return tile
    return (
      <div key={album?.id ?? i} className={`relative ${picked ? 'outline outline-[3px] outline-accent -outline-offset-[3px]' : ''}`}>
        {tile}
        <span
          aria-hidden
          className={`absolute top-2 right-2 w-6 h-6 rounded-full border-2 flex items-center justify-center text-sm font-bold pointer-events-none ${picked ? 'bg-accent border-accent text-bg' : 'bg-black/50 border-white text-transparent'}`}
        >
          {'\u2713'}
        </span>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5">
      {!stackPressings && albums.map((a, i) => card(a, i))}
      {stackPressings && groupAlbums(albums).map((group) =>
        group.items.length === 1
          ? card(group.items[0], 0)
          : <PressingStack key={group.key} items={group.items} renderCard={card} onCompare={selectMode ? null : onCompare} />
      )}
    </div>
  )
}

export default ShelfAlbumGrid
