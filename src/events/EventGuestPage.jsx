import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import Logo from '../Logo'

function Cover({ url, title }) {
  if (url) {
    return <img src={url} alt="" loading="lazy" className="w-full aspect-square object-cover rounded-sm bg-border" />
  }
  return (
    <div className="w-full aspect-square rounded-sm bg-border flex items-center justify-center text-text-faint font-serif italic text-2xl">
      {(title || '?').slice(0, 1).toUpperCase()}
    </div>
  )
}

function EventGuestPage() {
  const { token } = useParams()
  const [loading, setLoading] = useState(true)
  const [ev, setEv] = useState(null)
  const [tab, setTab] = useState('albums')
  const [query, setQuery] = useState('')
  const [pickedAlbums, setPickedAlbums] = useState([])
  const [pickedSongs, setPickedSongs] = useState([]) // [{ album_id, title }]
  const [openAlbumId, setOpenAlbumId] = useState(null)
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)

  const nameKey = `vvEventGuestName:${token}`

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error: err } = await supabase.rpc('event_public_view', { p_token: token })
      if (cancelled) return
      if (err || !data) {
        setEv(null)
      } else {
        setEv(data)
        try {
          const saved = localStorage.getItem(nameKey)
          if (saved) setName(saved)
        } catch (e) { /* storage can be unavailable (private mode); the name just isn't prefilled */ }
      }
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [token, nameKey])

  const albums = ev?.albums || []
  const albumPicks = ev?.album_picks || 0
  const songPicks = ev?.song_picks || 0

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return albums
    return albums.filter((a) => `${a.title} ${a.artist} ${a.genre || ''} ${a.year || ''}`.toLowerCase().includes(q))
  }, [albums, query])

  const songAlbums = useMemo(() => filtered.filter((a) => Array.isArray(a.tracks) && a.tracks.length > 0), [filtered])

  function toggleAlbum(id) {
    setError('')
    setPickedAlbums((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id)
      if (cur.length >= albumPicks) {
        setError(`You can pick up to ${albumPicks} album${albumPicks === 1 ? '' : 's'}. Tap one you picked to swap it out.`)
        return cur
      }
      return [...cur, id]
    })
  }

  function isSongPicked(albumId, title) {
    return pickedSongs.some((s) => s.album_id === albumId && s.title === title)
  }

  function toggleSong(albumId, title) {
    setError('')
    setPickedSongs((cur) => {
      if (cur.some((s) => s.album_id === albumId && s.title === title)) {
        return cur.filter((s) => !(s.album_id === albumId && s.title === title))
      }
      if (cur.length >= songPicks) {
        setError(`You can pick up to ${songPicks} song${songPicks === 1 ? '' : 's'}. Tap one you picked to swap it out.`)
        return cur
      }
      return [...cur, { album_id: albumId, title }]
    })
  }

  async function handleSubmit() {
    setError('')
    if (!name.trim()) {
      setError('Please add your name so the host knows who asked for what.')
      return
    }
    if (pickedAlbums.length + pickedSongs.length === 0) {
      setError('Pick at least one album or song first.')
      return
    }
    setSubmitting(true)
    const { data, error: err } = await supabase.rpc('event_submit_picks', {
      p_token: token,
      p_name: name.trim(),
      p_album_ids: pickedAlbums,
      p_songs: pickedSongs
    })
    setSubmitting(false)
    if (err) {
      setError(err.message || 'Something went wrong. Please try again.')
      return
    }
    try { localStorage.setItem(nameKey, name.trim()) } catch (e) { /* storage can be unavailable */ }
    setDone(data)
  }

  const total = pickedAlbums.length + pickedSongs.length
  const dateLabel = ev?.event_date
    ? new Date(ev.event_date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : null

  const shell = (children) => (
    <div className="min-h-screen bg-bg">
      <div className="max-w-3xl mx-auto px-5 py-6 pb-40">
        <div className="flex justify-center mb-6">
          <Logo layout="inline" size={34} />
        </div>
        {children}
      </div>
    </div>
  )

  if (loading) return shell(<p className="text-text-muted font-sans text-sm text-center">Loading...</p>)

  if (!ev) {
    return shell(
      <div className="text-center">
        <h2 className="font-serif italic text-2xl m-0 mb-2">This link isn't working</h2>
        <p className="text-text-muted font-sans text-sm mb-6">Ask your host to send you the link again.</p>
        <Link to="/" className="text-accent font-sans text-sm">Go to Vinyl Venue</Link>
      </div>
    )
  }

  if (done) {
    return shell(
      <div className="text-center">
        <h2 className="font-serif italic text-3xl m-0 mb-2">You're on the list</h2>
        <p className="text-text-muted font-sans text-sm mb-1">
          {ev.host_name} will see your {done.albums > 0 ? `${done.albums} album${done.albums === 1 ? '' : 's'}` : ''}
          {done.albums > 0 && done.songs > 0 ? ' and ' : ''}
          {done.songs > 0 ? `${done.songs} song${done.songs === 1 ? '' : 's'}` : ''} for {ev.title}.
        </p>
        <p className="text-text-faint font-sans text-xs mb-6">Changed your mind? You can send new picks with the same name and they will replace these.</p>
        <button
          onClick={() => setDone(null)}
          className="bg-transparent border border-border rounded px-5 py-2.5 font-sans text-sm text-text cursor-pointer hover:border-accent"
        >
          Change my picks
        </button>
        <div className="mt-10 pt-6 border-t border-border">
          <p className="text-text-muted font-sans text-sm mb-3">Have records of your own? Catalog them and trade with other collectors.</p>
          <Link to="/signup" className="inline-block px-6 py-2.5 rounded font-sans text-sm no-underline bg-accent text-bg">Join Vinyl Venue</Link>
        </div>
      </div>
    )
  }

  if (!ev.is_open) {
    return shell(
      <div className="text-center">
        <h2 className="font-serif italic text-2xl m-0 mb-2">{ev.title}</h2>
        <p className="text-text-muted font-sans text-sm">{ev.host_name} has stopped taking requests for this one. Thanks for stopping by.</p>
      </div>
    )
  }

  const limitsText = [
    albumPicks > 0 ? `${albumPicks} album${albumPicks === 1 ? '' : 's'}` : null,
    songPicks > 0 ? `${songPicks} song${songPicks === 1 ? '' : 's'}` : null
  ].filter(Boolean).join(' and ')

  return shell(
    <>
      <div className="text-center mb-6">
        <p className="font-sans text-[10px] uppercase tracking-[0.3em] text-text-muted m-0 mb-2">{ev.host_name} is hosting</p>
        <h1 className="font-serif italic text-3xl m-0 mb-1">{ev.title}</h1>
        {dateLabel && <p className="font-sans text-sm text-text-muted m-0">{dateLabel}</p>}
        {ev.note && <p className="font-sans text-sm text-text mt-3 mb-0 whitespace-pre-line">{ev.note}</p>}
        <p className="font-sans text-sm text-text-muted mt-4 mb-0">
          Help build the soundtrack. Pick up to <strong className="text-text">{limitsText}</strong> from {ev.host_name}'s shelf.
        </p>
      </div>

      {albums.length === 0 ? (
        <p className="text-text-muted font-sans text-sm text-center">The host's shelf is empty right now.</p>
      ) : (
        <>
          {albumPicks > 0 && songPicks > 0 && (
            <div className="flex gap-2 mb-4 font-sans text-sm">
              {[
                { key: 'albums', label: `Albums (${pickedAlbums.length}/${albumPicks})` },
                { key: 'songs', label: `Songs (${pickedSongs.length}/${songPicks})` }
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => { setTab(t.key); setError('') }}
                  className={`flex-1 py-2 rounded border cursor-pointer ${tab === t.key ? 'bg-text text-bg border-text' : 'bg-surface text-text-muted border-border'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the shelf"
            className="w-full bg-surface border border-border text-text px-3 py-2.5 rounded font-sans text-sm mb-4"
          />

          {(albumPicks > 0 && (songPicks === 0 || tab === 'albums')) && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {filtered.map((a) => {
                const on = pickedAlbums.includes(a.id)
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleAlbum(a.id)}
                    aria-pressed={on}
                    className={`text-left bg-transparent p-1.5 rounded border-2 cursor-pointer ${on ? 'border-accent' : 'border-transparent'}`}
                  >
                    <div className="relative">
                      <Cover url={a.image_url} title={a.title} />
                      {on && (
                        <span className="absolute top-1 right-1 bg-accent text-bg rounded-full w-5 h-5 text-xs flex items-center justify-center font-sans">✓</span>
                      )}
                    </div>
                    <div className="font-sans text-xs text-text mt-1.5 leading-tight line-clamp-2">{a.title}</div>
                    <div className="font-sans text-[11px] text-text-muted leading-tight truncate">{a.artist}</div>
                  </button>
                )
              })}
              {filtered.length === 0 && <p className="col-span-full text-text-muted font-sans text-sm">Nothing matches that search.</p>}
            </div>
          )}

          {(songPicks > 0 && (albumPicks === 0 || tab === 'songs')) && (
            <div className="flex flex-col gap-2">
              {songAlbums.map((a) => {
                const open = openAlbumId === a.id
                const pickedHere = pickedSongs.filter((s) => s.album_id === a.id).length
                return (
                  <div key={a.id} className="bg-surface border border-border rounded">
                    <button
                      onClick={() => setOpenAlbumId(open ? null : a.id)}
                      aria-expanded={open}
                      className="w-full flex items-center gap-3 p-2.5 bg-transparent border-0 cursor-pointer text-left"
                    >
                      <div className="w-12 flex-shrink-0"><Cover url={a.image_url} title={a.title} /></div>
                      <div className="flex-1 min-w-0">
                        <div className="font-sans text-sm text-text truncate">{a.title}</div>
                        <div className="font-sans text-xs text-text-muted truncate">{a.artist}</div>
                      </div>
                      {pickedHere > 0 && <span className="font-sans text-[10px] uppercase tracking-wider text-accent">{pickedHere} picked</span>}
                      <span className="text-text-faint text-xs">{open ? '▲' : '▼'}</span>
                    </button>
                    {open && (
                      <ul className="list-none m-0 px-3 pb-3 flex flex-col gap-1">
                        {a.tracks.map((t, i) => {
                          const on = isSongPicked(a.id, t.title)
                          return (
                            <li key={`${t.position || i}-${t.title}`}>
                              <button
                                onClick={() => toggleSong(a.id, t.title)}
                                aria-pressed={on}
                                className={`w-full flex items-center gap-2 text-left font-sans text-sm px-2 py-1.5 rounded border cursor-pointer ${on ? 'border-accent bg-bg text-text' : 'border-transparent bg-transparent text-text-muted'}`}
                              >
                                <span className={`w-4 h-4 rounded-full border flex-shrink-0 flex items-center justify-center text-[10px] ${on ? 'bg-accent text-bg border-accent' : 'border-border-strong'}`}>{on ? '✓' : ''}</span>
                                <span className="flex-1 truncate">{t.title}</span>
                                {t.position && <span className="text-text-faint text-xs">{t.position}</span>}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                )
              })}
              {songAlbums.length === 0 && <p className="text-text-muted font-sans text-sm">No track listings are available for those albums.</p>}
            </div>
          )}
        </>
      )}

      {/* Sticky submit bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-bg border-t border-border z-40" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="max-w-3xl mx-auto px-5 py-3 flex flex-col gap-2">
          {error && <p className="m-0 font-sans text-xs text-[#d97757]">{error}</p>}
          <div className="flex gap-2 items-center">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="Your name"
              autoComplete="given-name"
              className="flex-1 min-w-0 bg-surface border border-border text-text px-3 py-2.5 rounded font-sans text-sm"
            />
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="bg-accent text-bg border-0 px-4 py-2.5 rounded font-sans text-sm cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {submitting ? 'Sending...' : `Send ${total > 0 ? `${total} pick${total === 1 ? '' : 's'}` : 'picks'}`}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

export default EventGuestPage
