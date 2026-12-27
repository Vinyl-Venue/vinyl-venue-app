import { useEffect, useState } from 'react'
import { useWantState, loadWants, findMostWanted, promoteWant, removeWant } from '../wantStore'

const PAGE = 20
const PLACEHOLDER = 'https://placehold.co/120x120/E4E2DC/E4E2DC'

// Your Want list: every record you have saved, with no limit and no ranking. Most Wanted (the ranked
// top 25) is a subset of it. Own profile only.
function WantListSection({ userId, onMostWantedChanged }) {
  const { items, mostWanted, loaded } = useWantState()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [busyId, setBusyId] = useState(null)
  const [message, setMessage] = useState('')

  // Reload when this section mounts so Most Wanted changes made in the board above are reflected.
  useEffect(() => { loadWants(userId, true) }, [userId])

  const q = search.trim().toLowerCase()
  const filtered = q ? items.filter((i) => `${i.title} ${i.artist} ${i.label || ''}`.toLowerCase().includes(q)) : items
  const visible = filtered.slice(0, shown)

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
    <div className="basis-full min-w-0 border-b border-border pb-6 font-sans">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h2 className="m-0 font-serif italic font-normal text-[28px] leading-tight">Want list</h2>
        <span className="text-[13px] text-text-muted">{loaded ? `${items.length} record${items.length === 1 ? '' : 's'}` : 'Loading...'} &middot; only you can see this</span>
        <button onClick={() => setOpen(!open)} className="text-accent bg-transparent border-0 p-0 cursor-pointer text-[13px]">{open ? 'Hide' : 'Show'}</button>
      </div>
      <p className="text-xs text-text-muted mt-1 mb-0">Everything you save with &ldquo;Add to want list&rdquo; lands here, plus everything on Most Wanted. Star your favourites to rank them on Most Wanted (top 25).</p>

      {open && (
        <div className="mt-3">
          {items.length > 0 && (
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setShown(PAGE) }}
              placeholder="Search your want list"
              className="bg-surface border border-border text-text px-3 py-2 rounded text-sm w-full max-w-sm mb-3"
            />
          )}
          {message && <p className="text-[13px] text-[#d97757] m-0 mb-2">{message}</p>}
          {items.length === 0 && <p className="text-sm text-text-muted m-0">Nothing yet. Tap &ldquo;Add to want list&rdquo; on any listing in the marketplace.</p>}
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
          {filtered.length > shown && (
            <button onClick={() => setShown(shown + PAGE)} className="mt-3 bg-transparent border border-border text-text-muted text-sm px-3 py-1.5 rounded cursor-pointer hover:border-accent hover:text-accent">
              Show more ({filtered.length - shown} left)
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default WantListSection
