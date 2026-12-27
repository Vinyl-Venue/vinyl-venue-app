import { useEffect, useMemo, useState } from 'react'
import { useWantState, loadWants, findMostWanted, promoteWant, removeWant } from '../wantStore'
import ShelfAlbumGrid from './ShelfAlbumGrid'
import ShelfWallView from '../ShelfWallView'
import ShelfCrateGridView from '../ShelfCrateGridView'
import AlbumModal from '../AlbumModal'

const PAGE = 20
const PAGE_COVERS = 60
const field = 'min-h-10 border border-border-strong bg-surface text-sm text-text px-3'
const SORTS = [
  ['recent', 'Recently added'],
  ['title', 'Title A\u2013Z'],
  ['artist', 'Artist A\u2013Z'],
  ['year', 'Year (oldest)']
]

// A stored want-list row, shaped like a shelf album so the shelf's Crates, Grid and Wall views can draw it.
function toAlbum(row) {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    year: row.year,
    genre: row.genre,
    imageUrl: row.image_url,
    label: row.label,
    pressingCountry: row.pressing_country,
    catalogNumber: row.catalog_number,
    format: row.format,
    vinylColor: row.vinyl_color,
    pressingYear: row.pressing_year,
    discogsReleaseId: row.discogs_release_id || null,
    specialTags: [],
    isInCollection: false
  }
}
const PLACEHOLDER = 'https://placehold.co/120x120/E4E2DC/E4E2DC'

// Your Want list: every record you have saved, with no limit and no ranking. Most Wanted (the ranked
// top 25) is a subset of it. Own profile only.
function WantListSection({ userId, onMostWantedChanged, alwaysOpen = false }) {
  const { items, mostWanted, loaded } = useWantState()
  const [openState, setOpen] = useState(false)
  const open = alwaysOpen || openState
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('recent')
  const [genre, setGenre] = useState('')
  const [view, setView] = useState('grid')
  const [selected, setSelected] = useState(null)
  const [shown, setShown] = useState(PAGE_COVERS)
  const [busyId, setBusyId] = useState(null)
  const [message, setMessage] = useState('')

  // Reload when this section mounts so Most Wanted changes made in the board above are reflected.
  useEffect(() => { loadWants(userId, true) }, [userId])

  const q = search.trim().toLowerCase()
  const genres = useMemo(() => [...new Set(items.map((i) => i.genre).filter(Boolean))].sort(), [items])
  const filtered = useMemo(() => {
    let list = items.filter((i) => (!q || `${i.title} ${i.artist} ${i.label || ''} ${i.catalog_number || ''}`.toLowerCase().includes(q)) && (!genre || i.genre === genre))
    const by = { title: (a, b) => a.title.localeCompare(b.title), artist: (a, b) => a.artist.localeCompare(b.artist), year: (a, b) => (a.pressing_year || a.year || 9999) - (b.pressing_year || b.year || 9999) }[sort]
    if (by) list = [...list].sort(by)
    return list
  }, [items, q, genre, sort])
  const limit = view === 'list' ? PAGE : PAGE_COVERS
  const visible = filtered.slice(0, Math.max(shown, limit))
  const albums = useMemo(() => visible.map(toAlbum), [visible])
  function switchView(v) { setView(v); setShown(v === 'list' ? PAGE : PAGE_COVERS) }

  async function promote(row) {
    setBusyId(row.id); setMessage('')
    const res = await promoteWant(userId, row)
    if (!res.ok) setMessage(res.error)
    else if (onMostWantedChanged) await onMostWantedChanged()
    setBusyId(null)
  }
  async function remove(row) {
    setBusyId(row.id); setMessage('')
    const res = await removeWant(userId, row)
    if (!res.ok) setMessage(res.error)
    setBusyId(null)
  }

  return (
    <div className={`basis-full min-w-0 font-sans ${alwaysOpen ? '' : 'border-b border-border pb-6'}`}>
      <div className="flex items-baseline gap-3 flex-wrap">
        {alwaysOpen
          ? <h1 className="m-0 font-serif italic font-normal text-3xl leading-tight">Want list</h1>
          : <h2 className="m-0 font-serif italic font-normal text-[28px] leading-tight">Want list</h2>}
        <span className="text-[13px] text-text-muted">{loaded ? `${items.length} record${items.length === 1 ? '' : 's'}` : 'Loading...'} &middot; only you can see this</span>
        {!alwaysOpen && <button onClick={() => setOpen(!openState)} className="text-accent bg-transparent border-0 p-0 cursor-pointer text-[13px]">{openState ? 'Hide' : 'Show'}</button>}
      </div>
      <p className="text-xs text-text-muted mt-1 mb-0">Everything you save with &ldquo;Add to want list&rdquo; lands here, plus everything on Most Wanted. Star your favourites to rank them on Most Wanted (top 25).</p>

      {open && (
        <div className="mt-3">
          {items.length > 0 && (
            <div className="flex flex-wrap gap-3 items-center mb-3">
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setShown(limit) }}
                placeholder="Search title, artist, label..."
                className={`${field} flex-1 basis-56 min-w-0 placeholder:text-text-faint`}
              />
              <select value={sort} onChange={(e) => setSort(e.target.value)} className={field} aria-label="Sort">
                {SORTS.map(([v, l]) => <option key={v} value={v}>Sort: {l}</option>)}
              </select>
              {genres.length > 0 && (
                <select value={genre} onChange={(e) => { setGenre(e.target.value); setShown(limit) }} className={field} aria-label="Genre">
                  <option value="">Any genre</option>
                  {genres.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              )}
              <div className="flex">
                {[['crates', 'Crates'], ['grid', 'Grid'], ['wall', 'Wall'], ['list', 'List']].map(([v, l], i) => (
                  <button
                    key={v}
                    onClick={() => switchView(v)}
                    className={`min-h-10 px-3.5 text-sm cursor-pointer border ${i > 0 ? 'border-l-0' : ''} ${view === v ? 'bg-text text-bg border-text' : 'bg-surface text-text border-border-strong'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}
          {message && <p className="text-[13px] text-[#d97757] m-0 mb-2">{message}</p>}
          {items.length === 0 && <p className="text-sm text-text-muted m-0">Nothing yet. Tap &ldquo;Add to want list&rdquo; on any listing in the marketplace.</p>}
          {items.length > 0 && filtered.length === 0 && <p className="text-sm text-text-muted m-0">No records match.</p>}
          {filtered.length > 0 && view === 'grid' && (
            <ShelfAlbumGrid albums={albums} isOwnProfile={false} onSelect={setSelected} onCompare={null} />
          )}
          {filtered.length > 0 && view === 'wall' && (
            <ShelfWallView albums={albums} onSelectAlbum={setSelected} isOwnProfile={false} />
          )}
          {filtered.length > 0 && view === 'crates' && (
            <ShelfCrateGridView albums={albums} onSelectAlbum={setSelected} />
          )}
          {view === 'list' && (
          <div className="flex flex-col">
            {visible.map((row) => {
              const mw = findMostWanted(mostWanted, row)
              const detail = [row.label, row.catalog_number, row.pressing_country, row.pressing_year || row.year, row.vinyl_color].filter(Boolean).join(' \u00b7 ')
              return (
                <div key={row.id} className="flex items-center gap-3 py-2 border-t border-border">
                  <img src={row.image_url || PLACEHOLDER} alt="" className="w-12 h-12 object-cover rounded flex-shrink-0 bg-border" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-text truncate">{row.title}</div>
                    <div className="text-xs text-text-muted truncate">{row.artist}</div>
                    {detail && <div className="text-[11px] text-text-faint truncate">{detail}</div>}
                    {row.discogs_release_id && <div className="text-[10px] text-text-faint">Exact pressing</div>}
                  </div>
                  {mw ? (
                    <span className="font-mono text-[10px] bg-text text-bg px-1.5 py-0.5 flex-shrink-0">Most Wanted #{mw.rank}</span>
                  ) : (
                    <button
                      onClick={() => promote(row)}
                      disabled={busyId === row.id}
                      className="bg-transparent border border-border text-text-muted text-xs px-2 py-1 rounded cursor-pointer hover:border-accent hover:text-accent disabled:opacity-60 flex-shrink-0"
                    >
                      Add to Most Wanted
                    </button>
                  )}
                  {!mw && (
                    <button
                      onClick={() => remove(row)}
                      disabled={busyId === row.id}
                      aria-label={`Remove ${row.title} from your want list`}
                      className="bg-transparent border-0 text-text-faint text-lg leading-none cursor-pointer hover:text-accent disabled:opacity-60 flex-shrink-0"
                    >
                      &times;
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          )}
          {filtered.length > visible.length && (
            <button onClick={() => setShown(visible.length + limit)} className="mt-3 bg-transparent border border-border text-text-muted text-sm px-3 py-1.5 rounded cursor-pointer hover:border-accent hover:text-accent">
              Show more ({filtered.length - visible.length} left)
            </button>
          )}
        </div>
      )}
      {selected && <AlbumModal album={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

export default WantListSection
