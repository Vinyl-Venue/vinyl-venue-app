import { useState } from 'react'

const field = 'min-h-11 border border-border-strong bg-surface text-sm text-text px-3.5'
const menuItem = 'px-4 py-3 text-sm text-left bg-transparent border-0 border-b border-border cursor-pointer hover:bg-bg'

export const SORT_OPTIONS = [
  { value: 'recent', label: 'Recently added' },
  { value: 'rarity', label: 'Rarest first' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'artist', label: 'Artist A–Z' },
  { value: 'year', label: 'Year (oldest)' },
  { value: 'pressingOld', label: 'Group by pressing year (oldest)' },
  { value: 'pressingNew', label: 'Group by pressing year (newest)' }
]

// The shelf toolbar: search, sort, one Filters panel (genre, special tag, pressing year, needs
// pressing ID) with chips for whatever is active, the Crates / Grid / Wall switch, and on your
// own shelf the Add album button plus a "More" menu (select, scan, import, export).
function ShelfToolbar({
  search, setSearch, sort, setSort, genre, setGenre, genres,
  pressingYear, setPressingYear, pressingYears = [], hasUnconfirmedYear = false,
  tag = '', setTag = () => {}, tags = [],
  shelfView, setShelfView, isOwnProfile, onAddOne, onScan, onImport, onExport, disabled,
  selectMode = false, onToggleSelect = () => {},
  needsIdCount = 0, needsIdOnly = false, onToggleNeedsId = () => {}
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const run = (fn) => () => { setMoreOpen(false); fn() }

  const chips = []
  if (genre) chips.push({ key: 'genre', label: `Genre: ${genre}`, clear: () => setGenre('') })
  if (tag) chips.push({ key: 'tag', label: `Tag: ${tag}`, clear: () => setTag('') })
  if (pressingYear) chips.push({ key: 'year', label: `Pressing year: ${pressingYear === 'unknown' ? 'not confirmed' : pressingYear}`, clear: () => setPressingYear('') })
  if (needsIdOnly) chips.push({ key: 'needsId', label: 'Needs pressing ID', clear: onToggleNeedsId })
  const showNeedsId = isOwnProfile && (needsIdCount > 0 || needsIdOnly)

  function clearAll() {
    setGenre('')
    setTag('')
    setPressingYear('')
    if (needsIdOnly) onToggleNeedsId()
  }

  return (
    <div className="flex flex-col gap-3 font-sans">
      <div className="flex flex-wrap gap-3 items-center">
        <input
          type="text"
          placeholder="Search title, artist, year, label..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={disabled}
          className={`${field} flex-1 basis-64 min-w-0 placeholder:text-text-faint`}
        />
        <select value={sort} onChange={(e) => setSort(e.target.value)} disabled={disabled} className={field} aria-label="Sort">
          {SORT_OPTIONS.filter((o) => !o.value.startsWith('pressing')).map((o) => <option key={o.value} value={o.value}>Sort: {o.label}</option>)}
          <optgroup label="Group by pressing year">
            {SORT_OPTIONS.filter((o) => o.value.startsWith('pressing')).map((o) => <option key={o.value} value={o.value}>{o.label.replace('Group by pressing year ', 'Pressing year ')}</option>)}
          </optgroup>
        </select>
        <button
          onClick={() => setFiltersOpen((v) => !v)}
          disabled={disabled}
          aria-expanded={filtersOpen}
          className={`min-h-11 px-3.5 border text-sm cursor-pointer ${filtersOpen || chips.length > 0 ? 'bg-text text-bg border-text' : 'bg-surface text-text border-border-strong'}`}
        >
          Filters{chips.length > 0 ? ` (${chips.length})` : ''}
        </button>

        <div className="flex">
          {[['crates', 'Crates'], ['grid', 'Grid'], ['wall', 'Wall']].map(([value, label], i) => (
            <button
              key={value}
              onClick={() => setShelfView(value)}
              className={`min-h-11 px-4 text-sm cursor-pointer border ${i > 0 ? 'border-l-0' : ''} ${
                shelfView === value ? 'bg-text text-bg border-text' : 'bg-surface text-text border-border-strong'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {isOwnProfile && (
          <>
            <button onClick={onAddOne} className="min-h-11 px-4 bg-accent text-bg border-0 text-sm font-semibold cursor-pointer">+ Add album</button>
            {selectMode ? (
              <button onClick={onToggleSelect} className="min-h-11 px-3.5 bg-text text-bg border border-text text-sm cursor-pointer">Done selecting</button>
            ) : (
              <div className="relative">
                <button
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-label="More: select, scan, import, export"
                  aria-expanded={moreOpen}
                  className="min-h-11 px-3.5 bg-surface text-text border border-border-strong text-sm cursor-pointer"
                >
                  More &#9662;
                </button>
                {moreOpen && (
                  <>
                    <button aria-label="Close menu" onClick={() => setMoreOpen(false)} className="fixed inset-0 z-[9] cursor-default bg-transparent border-0" />
                    <div className="absolute top-12 right-0 z-10 w-64 bg-surface border border-border-strong shadow-lg flex flex-col">
                      {!disabled && <button onClick={run(onToggleSelect)} className={menuItem}>Select albums<span className="block text-xs text-text-muted">Edit, list or delete several at once</span></button>}
                      <button onClick={run(onScan)} className={menuItem}>Scan a crate<span className="block text-xs text-text-muted">Photograph a stack of records</span></button>
                      <button onClick={run(onImport)} className={menuItem}>Import from CSV</button>
                      {!disabled && <button onClick={run(onExport)} className={`${menuItem} border-b-0`}>Export CSV<span className="block text-xs text-text-muted">Download your whole shelf</span></button>}
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {filtersOpen && (
        <div className="flex flex-wrap gap-3 items-center p-3 border border-border bg-surface">
          <select value={genre} onChange={(e) => setGenre(e.target.value)} className={field} aria-label="Genre">
            <option value="">Any genre</option>
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          {tags.length > 0 && (
            <select value={tag} onChange={(e) => setTag(e.target.value)} className={field} aria-label="Special tag">
              <option value="">Any special tag</option>
              {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
          <select value={pressingYear} onChange={(e) => setPressingYear(e.target.value)} className={field} aria-label="Pressing year">
            <option value="">Any pressing year</option>
            {pressingYears.map((y) => <option key={y} value={String(y)}>{y}</option>)}
            {hasUnconfirmedYear && <option value="unknown">Year not confirmed</option>}
          </select>
          {showNeedsId && (
            <label className="flex items-center gap-2 text-sm text-text cursor-pointer" title="Albums whose exact pressing has not been matched yet">
              <input type="checkbox" checked={needsIdOnly} onChange={onToggleNeedsId} />
              Needs pressing ID ({needsIdCount})
            </label>
          )}
          {chips.length > 0 && (
            <button onClick={clearAll} className="ml-auto bg-transparent border-0 text-accent text-sm underline cursor-pointer">Clear filters</button>
          )}
        </div>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <button key={c.key} onClick={c.clear} aria-label={`Remove filter ${c.label}`} className="text-xs border border-border-strong bg-surface text-text px-2.5 py-1 rounded-full cursor-pointer hover:border-accent">
              {c.label} &times;
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default ShelfToolbar
