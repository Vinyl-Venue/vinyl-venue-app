import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from './supabaseClient'
import { avatarPlaceholder, displayNameFor } from './utils'
import { useWantState, loadWants } from './wantStore'

// One place for everything about *you* as an account: your profile, settings,
// the people-you-follow feed, events, legal pages and sign out. Works at every
// screen width (the old Sign out button was hidden on phones and tablets).
function AccountMenu({ user, profile }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  const { items: wantItems, loaded: wantLoaded } = useWantState()
  useEffect(() => { if (user?.id) loadWants(user.id) }, [user?.id])

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function signOut() {
    setOpen(false)
    await supabase.auth.signOut()
    navigate('/')
  }

  const itemClass =
    'block w-full text-left px-4 py-2.5 font-sans text-sm text-text no-underline bg-transparent border-0 cursor-pointer hover:bg-bg'

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Account menu"
        aria-expanded={open}
        className="p-0 bg-transparent border-0 cursor-pointer rounded-full flex"
      >
        <img
          src={profile?.avatar_url || avatarPlaceholder(30, displayNameFor(profile))}
          alt=""
          className="w-[30px] h-[30px] object-cover rounded-full border border-border"
        />
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-2 w-56 bg-surface border border-border rounded z-30 py-1 shadow-lg">
          <div className="px-4 py-2.5 border-b border-border">
            <div className="font-sans text-sm text-text truncate">{displayNameFor(profile) || 'You'}</div>
            <div className="font-sans text-xs text-text-muted truncate">{user.email}</div>
          </div>
          <Link to={`/profile/${user.id}`} className={itemClass} onClick={() => setOpen(false)}>My profile</Link>
          <Link to="/want-list" className={itemClass} onClick={() => setOpen(false)}>
            Want list{wantLoaded && wantItems.length > 0 ? <span className="text-text-muted"> ({wantItems.length})</span> : null}
          </Link>
          <Link to="/activity" className={itemClass} onClick={() => setOpen(false)}>Following feed</Link>
          <Link to="/events" className={itemClass} onClick={() => setOpen(false)}>Events</Link>
          <Link to="/settings" className={itemClass} onClick={() => setOpen(false)}>Account settings</Link>
          <div className="border-t border-border my-1" />
          <Link to="/terms" className={`${itemClass} text-text-muted`} onClick={() => setOpen(false)}>Terms</Link>
          <Link to="/privacy" className={`${itemClass} text-text-muted`} onClick={() => setOpen(false)}>Privacy</Link>
          <Link to="/rules" className={`${itemClass} text-text-muted`} onClick={() => setOpen(false)}>Community rules</Link>
          <div className="border-t border-border my-1" />
          <button onClick={signOut} className={itemClass}>Sign out</button>
        </div>
      )}
    </div>
  )
}

export default AccountMenu
