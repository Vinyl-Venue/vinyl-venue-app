import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { useWantState, loadWants, findWant, addWant, removeWant } from './wantStore'

// "Add to want list" on any listing: saves that record (that exact pressing, when the listing has one)
// to the viewer's Want list, which also adds to the site-wide wanted total. Click again to remove it.
// Hidden on the viewer's own listings and when signed out.
function WantButton({ listing, compact = false, className = '' }) {
  const { user } = useAuth() || {}
  const { items, loaded } = useWantState()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (user?.id) loadWants(user.id) }, [user?.id])

  if (!user || !listing || listing.userId === user.id) return null
  const wanted = !!findWant(items, listing)

  async function toggle(e) {
    e.stopPropagation()
    if (busy || !loaded) return
    setBusy(true)
    setError('')
    const res = wanted ? await removeWant(user.id, listing) : await addWant(user.id, listing)
    if (!res.ok) setError(res.error)
    setBusy(false)
  }

  const label = wanted ? (compact ? 'On want list \u2713' : 'On your want list \u2713') : (compact ? '+ Want list' : 'Add to want list')
  const base = wanted
    ? 'border border-accent text-accent bg-transparent'
    : 'border border-border text-text-muted bg-transparent hover:border-accent hover:text-accent'
  return (
    <span className={`inline-block ${className}`}>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={wanted}
        title={wanted ? 'On your want list. Click to remove.' : 'Save this to your want list'}
        className={`font-sans cursor-pointer rounded disabled:opacity-60 ${base} ${compact ? 'text-[11px] px-2 py-0.5' : 'text-sm font-bold px-3 py-2'}`}
      >
        {busy ? '...' : label}
      </button>
      {wanted && !compact && <Link to="/want-list" className="ml-3 text-xs text-accent no-underline hover:underline">View want list</Link>}
      {error && <span className="block text-[11px] text-[#d97757] mt-1">{error}</span>}
    </span>
  )
}

export default WantButton
