import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from './supabaseClient'
import Logo from './Logo'
import { avatarPlaceholder } from './utils'

// A read-only shelf anyone with the link can open, no account needed. It only exists while the owner
// has switched "Public shelf" on in Settings; the database function returns nothing otherwise.
// It shows what the shelf holds (artist, title, pressing basics) and nothing private:
// no conditions, prices, notes, purchase history, wishlist or messages.
function PublicShelfPage() {
  const { userId } = useParams()
  const [state, setState] = useState({ loading: true, data: null })
  const [q, setQ] = useState('')

  useEffect(() => {
    let cancelled = false
    supabase.rpc('public_shelf', { p_user: userId }).then(({ data, error }) => {
      if (cancelled) return
      setState({ loading: false, data: error ? null : data })
    })
    return () => { cancelled = true }
  }, [userId])

  const profile = state.data?.profile
  useEffect(() => {
    if (profile?.display_name) document.title = `${profile.display_name}'s shelf · Vinyl Venue`
    return () => { document.title = 'Vinyl Venue' }
  }, [profile?.display_name])

  const albums = state.data?.albums
  const shown = useMemo(() => {
    const list = albums || []
    const needle = q.trim().toLowerCase()
    if (!needle) return list
    return list.filter((a) => `${a.artist || ''} ${a.title || ''} ${a.label || ''} ${a.year || ''}`.toLowerCase().includes(needle))
  }, [albums, q])

  const topBar = (
    <header className="border-b border-border bg-surface">
      <div className="max-w-[1100px] mx-auto px-5 lg:px-10 py-3 flex items-center justify-between gap-3">
        <Link to="/" className="no-underline"><Logo layout="inline" size={34} /></Link>
        <Link to="/signup" className="min-h-10 px-4 inline-flex items-center bg-text text-bg text-sm no-underline">Join Vinyl Venue</Link>
      </div>
    </header>
  )

  if (state.loading) {
    return <div className="min-h-screen bg-bg text-text">{topBar}<p className="text-center text-text-muted font-sans text-sm mt-16">Loading…</p></div>
  }

  if (!state.data) {
    return (
      <div className="min-h-screen bg-bg text-text">
        {topBar}
        <main className="max-w-[560px] mx-auto px-5 py-16 text-center font-sans">
          <h1 className="m-0 mb-3 font-serif italic font-normal text-3xl">This shelf is private</h1>
          <p className="text-text-muted mt-0">Either it doesn't exist or its owner hasn't made it public.</p>
          <Link to="/signin" className="text-accent text-sm">Sign in</Link>
        </main>
      </div>
    )
  }

  const since = profile.since ? new Date(profile.since).getFullYear() : null
  const meta = [profile.band_name, since ? `On Vinyl Venue since ${since}` : null].filter(Boolean).join(' · ')

  return (
    <div className="min-h-screen bg-bg text-text">
      {topBar}
      <main className="max-w-[1100px] mx-auto px-5 lg:px-10 py-8 pb-20 font-sans">
        <div className="flex items-center gap-5 mb-6 flex-wrap">
          <img src={profile.avatar_url || avatarPlaceholder(88, profile.display_name || '')} alt="" className="w-[88px] h-[88px] object-cover rounded-full flex-shrink-0" />
          <div className="min-w-0">
            <h1 className="m-0 font-serif italic font-normal text-4xl leading-tight break-words">{profile.display_name || 'A collector'}</h1>
            {meta && <div className="text-sm text-text-muted mt-1">{meta}</div>}
            {profile.bio && <div className="text-[15px] mt-2 max-w-[560px]">{profile.bio}</div>}
          </div>
        </div>

        <div className="flex items-center gap-3 mb-5 flex-wrap">
          <h2 className="m-0 font-serif italic font-normal text-[28px] leading-tight">Shelf</h2>
          <span className="text-sm text-text-muted">{albums.length} album{albums.length === 1 ? '' : 's'}</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search this shelf"
            aria-label="Search this shelf"
            className="ml-auto bg-bg border border-border text-text px-3 py-2 rounded text-sm w-full sm:w-64"
          />
        </div>

        {albums.length === 0 ? (
          <p className="text-text-muted text-sm">Nothing on this shelf yet.</p>
        ) : shown.length === 0 ? (
          <p className="text-text-muted text-sm">No albums match "{q}".</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {shown.map((a) => {
              const detail = [a.pressing_year || a.year, a.country, a.label].filter(Boolean).join(' · ')
              return (
                <div key={a.id} className="min-w-0">
                  {a.image_url
                    ? <img src={a.image_url} alt="" loading="lazy" className="w-full aspect-square object-cover rounded-sm bg-border" />
                    : <div className="w-full aspect-square rounded-sm bg-border flex items-center justify-center text-text-faint font-serif italic text-3xl">{(a.title || '?').slice(0, 1).toUpperCase()}</div>}
                  <div className="mt-2 font-serif italic text-[15px] leading-snug break-words">{a.title}</div>
                  <div className="text-[13px] text-text-muted truncate">{a.artist}</div>
                  {detail && <div className="text-[11px] text-text-faint truncate">{detail}</div>}
                </div>
              )
            })}
          </div>
        )}

        <footer className="mt-12 pt-6 border-t border-border text-xs text-text-muted flex gap-4 flex-wrap">
          <span>Shared from Vinyl Venue</span>
          <Link to="/terms" className="text-text-muted">Terms</Link>
          <Link to="/privacy" className="text-text-muted">Privacy</Link>
        </footer>
      </main>
    </div>
  )
}

export default PublicShelfPage
