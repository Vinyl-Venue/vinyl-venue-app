import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useWantState, loadWants } from '../wantStore'

const PLACEHOLDER = 'https://placehold.co/120x120/E4E2DC/E4E2DC'

// Own profile only: one line that points to the full Want list page, with the latest few covers.
function WantListCard({ userId }) {
  const { items, loaded } = useWantState()
  useEffect(() => { loadWants(userId) }, [userId])
  const recent = [...items].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 6)
  return (
    <Link
      to="/want-list"
      className="basis-full min-w-0 flex items-center gap-4 flex-wrap border border-border bg-surface px-4 py-3 no-underline text-text font-sans hover:border-accent"
    >
      <div className="min-w-0">
        <div className="font-serif italic text-[22px] leading-tight">Want list</div>
        <div className="text-xs text-text-muted">
          {loaded ? `${items.length} record${items.length === 1 ? '' : 's'}` : 'Loading...'} &middot; only you can see this
        </div>
      </div>
      <div className="flex gap-1 flex-1 min-w-0 overflow-hidden">
        {recent.map((r) => (
          <img key={r.id} src={r.image_url || PLACEHOLDER} alt="" className="w-10 h-10 object-cover rounded-sm bg-border flex-shrink-0" />
        ))}
      </div>
      <span className="text-sm text-accent flex-shrink-0">View all &rarr;</span>
    </Link>
  )
}

export default WantListCard
