import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { supabase } from '../supabaseClient'
import Logo from '../Logo'
import { sidesOf, sideOfPosition, sideLabel } from './sides'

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

function Check({ on }) {
  return (
    <span className={`w-5 h-5 rounded-full border flex-shrink-0 flex items-center justify-center text-[11px] font-sans ${on ? 'bg-accent text-bg border-accent' : 'border-border-strong text-transparent'}`}>
      ✓
    </span>
  )
}

function EventGuestPage() {
  const { token } = useParams()
  const [loading, setLoading] = useState(true)
  const [ev, setEv] = useState(null)
  const [query, setQuery] = useState('')
  // Each pick: { kind: 'album'|'side'|'song', album_id, side?, title? }
  const [picks, setPicks] = useState([])
  const [openAlbumId, setOpenAlbumId] = useState(null)
  const [showMine, setShowMine] = useState(false)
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

  const albums = useMemo(() => ev?.albums || [], [ev])
  const albumsById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums])
  const budget = ev?.picks_per_guest || 0
  const allowAlbums = !!ev?.allow_albums
  const allowSides = !!ev?.allow_sides
  const allowSongs = !!ev?.allow_songs

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return albums
    return albums.filter((a) => `${a.title} ${a.artist} ${a.genre || ''} ${a.year || ''}`.toLowerCase().includes(q))
  }, [albums, query])

  const albumPicked = (id) => picks.some((p) => p.kind === 'album' && p.album_id === id)
  const sidePicked = (id, side) => picks.some((p) => p.kind === 'side' && p.album_id === id && p.side === side)
  const songPicked = (id, title) => picks.some((p) => p.kind === 'song' && p.album_id === id && p.title === title)
  const picksFor = (id) => picks.filter((p) => p.album_id === id).length

  function tryReplace(next) {
    if (next.length > budget) {
      setError(`You can make ${budget} pick${budget === 1 ? '' : 's'} in all. Remove one to add another.`)
      return
    }
    setError('')
    setPicks(next)
  }

  function toggleAlbum(id) {
    if (albumPicked(id)) {
      setError('')
      setPicks(picks.filter((p) => !(p.kind === 'album' && p.album_id === id)))
      return
    }
    // A whole album covers its sides and songs, so those picks fold into it.
    tryReplace([...picks.filter((p) => p.album_id !== id), { kind: 'album', album_id: id }])
  }

  function toggleSide(id, side) {
    if (sidePicked(id, side)) {
      setError('')
      setPicks(picks.filter((p) => !(p.kind === 'side' && p.album_id === id && p.side === side)))
      return
    }
    if (albumPicked(id)) {
      setError('You already picked the whole album, which includes this side.')
      return
    }
    const album = albumsById.get(id)
    const inSide = new Set((album?.tracks || []).filter((t) => sideOfPosition(t.position) === side).map((t) => t.title))
    const kept = picks.filter((p) => !(p.kind === 'song' && p.album_id === id && inSide.has(p.title)))
    tryReplace([...kept, { kind: 'side', album_id: id, side }])
  }

  function toggleSong(id, title, side) {
    if (songPicked(id, title)) {
      setError('')
      setPicks(picks.filter((p) => !(p.kind === 'song' && p.album_id === id && p.title === title)))
      return
    }
    if (albumPicked(id)) {
      setError('You already picked the whole album, which includes this song.')
      return
    }
    if (side && sidePicked(id, side)) {
      setError(`You already picked ${sideLabel(side)}, which includes this song.`)
      return
    }
    tryReplace([...picks, { kind: 'song', album_id: id, title }])
  }

  function removePick(p) {
    setError('')
    setPicks(picks.filter((x) => x !== p))
  }

  function pickLabel(p) {
    const a = albumsById.get(p.album_id)
    const t = a ? a.title : 'Album'
    if (p.kind === 'album') return `${t} (whole album)`
    if (p.kind === 'side') return `${t} · ${sideLabel(p.side)}`
    return `"${p.title}" (${t})`
  }

  function handleTileTap(a) {
    // Albums-only events skip the sheet: tapping the cover is the whole decision.
    if (allowAlbums && !allowSides && !allowSongs) {
      toggleAlbum(a.id)
      return
    }
    setError('')
    setOpenAlbumId(a.id)
  }

  async function handleSubmit() {
    setError('')
    if (!name.trim()) {
      setError('Please add your name so the host knows who asked for what.')
      return
    }
    if (picks.length === 0) {
      setError('Pick at least one album, side or song first.')
      return
    }
    setSubmitting(true)
    const { data, error: err } = await supabase.rpc('event_submit_picks', {
      p_token: token,
      p_name: name.trim(),
      p_album_ids: picks.filter((p) => p.kind === 'album').map((p) => p.album_id),
      p_sides: picks.filter((p) => p.kind === 'side').map((p) => ({ album_id: p.album_id, side: p.side })),
      p_songs: picks.filter((p) => p.kind === 'song').map((p) => ({ album_id: p.album_id, title: p.title }))
    })
    setSubmitting(false)
    if (err) {
      setError(err.message || 'Something went wrong. Please try again.')
      return
    }
    try { localStorage.setItem(nameKey, name.trim()) } catch (e) { /* storage can be unavailable */ }
    setDone(data)
  }

  const dateLabel = ev?.event_date
    ? new Date(ev.event_date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : null

  const shell = (children) => (
    <div className="min-h-screen bg-bg">
      <div className="max-w-3xl mx-auto px-5 py-6 pb-44">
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
    const parts = [
      done.albums > 0 ? `${done.albums} album${done.albums === 1 ? '' : 's'}` : null,
      done.sides > 0 ? `${done.sides} side${done.sides === 1 ? '' : 's'}` : null,
      done.songs > 0 ? `${done.songs} song${done.songs === 1 ? '' : 's'}` : null
    ].filter(Boolean)
    return shell(
      <div className="text-center">
        <h2 className="font-serif italic text-3xl m-0 mb-2">You're on the list</h2>
        <p className="text-text-muted font-sans text-sm mb-1">
          {ev.host_name} will see your {parts.join(', ').replace(/, ([^,]*)$/, ' and $1')} for {ev.title}.
        </p>
        <p className="text-text-faint font-sans text-xs mb-6">Changed your mind? Send new picks with the same name and they will replace these.</p>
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

  const kinds = [allowAlbums && 'whole albums', allowSides && 'sides', allowSongs && 'single songs'].filter(Boolean)
  const kindsText = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} or ${kinds[kinds.length - 1]}` : kinds[0]

  const openAlbum = openAlbumId != null ? albumsById.get(openAlbumId) : null

  function renderSheet(a) {
    const sides = sidesOf(a.tracks)
    const offerSides = allowSides && sides.length > 1
    const offerSongs = allowSongs && Array.isArray(a.tracks) && a.tracks.length > 0
    const nothing = !allowAlbums && !offerSides && !offerSongs
    return createPortal(
      <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={a.title}>
        <button aria-label="Close" onClick={() => setOpenAlbumId(null)} className="absolute inset-0 bg-black/40 border-0 cursor-default" />
        <div className="relative bg-bg w-full sm:max-w-md max-h-[85vh] overflow-y-auto rounded-t-xl sm:rounded-xl border border-border p-4">
          <div className="flex gap-3 items-center mb-4">
            <div className="w-16 flex-shrink-0"><Cover url={a.image_url} title={a.title} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-serif italic text-lg leading-tight">{a.title}</div>
              <div className="font-sans text-sm text-text-muted">{a.artist}{a.year ? ` · ${a.year}` : ''}</div>
            </div>
            <button onClick={() => setOpenAlbumId(null)} className="bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer">Done</button>
          </div>

          {error && <p className="m-0 mb-3 font-sans text-xs text-[#d97757]">{error}</p>}
          {nothing && <p className="font-sans text-sm text-text-muted m-0">This one has no track listing, so it can't be picked for this event.</p>}

          {allowAlbums && (
            <button onClick={() => toggleAlbum(a.id)} aria-pressed={albumPicked(a.id)}
              className={`w-full flex items-center gap-3 text-left font-sans text-sm px-3 py-3 rounded border cursor-pointer mb-2 ${albumPicked(a.id) ? 'border-accent bg-surface' : 'border-border bg-surface'}`}>
              <Check on={albumPicked(a.id)} />
              <span className="flex-1">Play the whole album</span>
            </button>
          )}

          {offerSides && sides.map((s) => (
            <button key={s.side} onClick={() => toggleSide(a.id, s.side)} aria-pressed={sidePicked(a.id, s.side)}
              className={`w-full flex items-center gap-3 text-left font-sans text-sm px-3 py-3 rounded border cursor-pointer mb-2 ${sidePicked(a.id, s.side) ? 'border-accent bg-surface' : 'border-border bg-surface'}`}>
              <Check on={sidePicked(a.id, s.side) || albumPicked(a.id)} />
              <span className="flex-1">{sideLabel(s.side)}</span>
              <span className="text-text-faint text-xs">{s.tracks.length} song{s.tracks.length === 1 ? '' : 's'}</span>
            </button>
          ))}

          {offerSongs && (
            <>
              <div className="font-sans text-[11px] uppercase tracking-wider text-text-muted mt-4 mb-2">Or pick single songs</div>
              <ul className="list-none m-0 p-0 flex flex-col gap-1">
                {a.tracks.map((t, i) => {
                  const side = sideOfPosition(t.position)
                  const covered = albumPicked(a.id) || (side && sidePicked(a.id, side))
                  const on = songPicked(a.id, t.title)
                  return (
                    <li key={`${t.position || i}-${t.title}`}>
                      <button onClick={() => toggleSong(a.id, t.title, side)} aria-pressed={on}
                        className={`w-full flex items-center gap-2 text-left font-sans text-sm px-2 py-2 rounded border cursor-pointer ${on ? 'border-accent bg-surface' : 'border-transparent bg-transparent'} ${covered ? 'text-text-faint' : 'text-text'}`}>
                        <Check on={on || !!covered} />
                        <span className="flex-1 truncate">{t.title}</span>
                        {t.position && <span className="text-text-faint text-xs">{t.position}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      </div>,
      document.body
    )
  }

  return shell(
    <>
      <div className="text-center mb-6">
        <p className="font-sans text-[10px] uppercase tracking-[0.3em] text-text-muted m-0 mb-2">{ev.host_name} is hosting</p>
        <h1 className="font-serif italic text-3xl m-0 mb-1">{ev.title}</h1>
        {dateLabel && <p className="font-sans text-sm text-text-muted m-0">{dateLabel}</p>}
        {ev.note && <p className="font-sans text-sm text-text mt-3 mb-0 whitespace-pre-line">{ev.note}</p>}
        <p className="font-sans text-sm text-text-muted mt-4 mb-0">
          Help build the soundtrack. Make up to <strong className="text-text">{budget} pick{budget === 1 ? '' : 's'}</strong> from {ev.host_name}'s shelf: {kindsText}.
        </p>
      </div>

      {albums.length === 0 ? (
        <p className="text-text-muted font-sans text-sm text-center">The host's shelf is empty right now.</p>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the shelf"
            className="w-full bg-surface border border-border text-text px-3 py-2.5 rounded font-sans text-sm mb-4"
          />
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
            {filtered.map((a) => {
              const n = picksFor(a.id)
              return (
                <button
                  key={a.id}
                  onClick={() => handleTileTap(a)}
                  className={`text-left bg-transparent p-1.5 rounded border-2 cursor-pointer ${n > 0 ? 'border-accent' : 'border-transparent'}`}
                >
                  <div className="relative">
                    <Cover url={a.image_url} title={a.title} />
                    {n > 0 && (
                      <span className="absolute top-1 right-1 bg-accent text-bg rounded-full min-w-5 h-5 px-1 text-xs flex items-center justify-center font-sans">{n > 1 ? n : '✓'}</span>
                    )}
                  </div>
                  <div className="font-sans text-xs text-text mt-1.5 leading-tight line-clamp-2">{a.title}</div>
                  <div className="font-sans text-[11px] text-text-muted leading-tight truncate">{a.artist}</div>
                </button>
              )
            })}
            {filtered.length === 0 && <p className="col-span-full text-text-muted font-sans text-sm">Nothing matches that search.</p>}
          </div>
        </>
      )}

      {openAlbum && renderSheet(openAlbum)}

      {/* Sticky submit bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-bg border-t border-border z-40" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="max-w-3xl mx-auto px-5 py-3 flex flex-col gap-2">
          {error && !openAlbum && <p className="m-0 font-sans text-xs text-[#d97757]">{error}</p>}
          <button
            onClick={() => setShowMine(!showMine)}
            aria-expanded={showMine}
            className="self-start bg-transparent border-0 p-0 font-sans text-xs text-text-muted cursor-pointer"
          >
            <strong className="text-text">{picks.length} of {budget}</strong> picks used {picks.length > 0 ? (showMine ? '▲' : '▼') : ''}
          </button>
          {showMine && picks.length > 0 && (
            <ul className="list-none m-0 p-0 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {picks.map((p, i) => (
                <li key={i}>
                  <button onClick={() => removePick(p)} aria-label={`Remove ${pickLabel(p)}`}
                    className="font-sans text-xs bg-surface border border-border rounded-full px-2.5 py-1 cursor-pointer text-text">
                    {pickLabel(p)} ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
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
              {submitting ? 'Sending...' : picks.length > 0 ? `Send ${picks.length} pick${picks.length === 1 ? '' : 's'}` : 'Send picks'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

export default EventGuestPage
