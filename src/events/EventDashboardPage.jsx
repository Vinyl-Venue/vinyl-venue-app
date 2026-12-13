import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../AuthContext'
import Header from '../Header'
import { eventUrl, shareEventLink } from './eventLinks'
import {
  tallyPicks, crowdProfile, suggestMore, runningOrder,
  spotifySearchUrl, appleMusicSearchUrl, playlistAsText
} from './playlistSuggest'

function Thumb({ url, title, size = 'w-11 h-11' }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={`${size} object-cover rounded-sm bg-border flex-shrink-0`} />
  ) : (
    <div className={`${size} rounded-sm bg-border flex-shrink-0 flex items-center justify-center text-text-faint font-serif italic`}>
      {(title || '?').slice(0, 1).toUpperCase()}
    </div>
  )
}

function SectionTitle({ children, aside }) {
  return (
    <div className="flex items-baseline justify-between border-t-2 border-accent pt-2 mb-3 mt-8">
      <h3 className="font-sans text-xs uppercase tracking-[0.2em] text-text m-0">{children}</h3>
      {aside && <span className="font-sans text-xs text-text-faint">{aside}</span>}
    </div>
  )
}

function Votes({ n }) {
  return (
    <span className="font-sans text-[11px] uppercase tracking-wider text-accent flex-shrink-0">
      {n} {n === 1 ? 'request' : 'requests'}
    </span>
  )
}

function EventDashboardPage() {
  const { eventId } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [ev, setEv] = useState(null)
  const [guests, setGuests] = useState([])
  const [picks, setPicks] = useState([])
  const [shelf, setShelf] = useState([])
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [notice, setNotice] = useState('')
  const [mode, setMode] = useState('dj')

  const load = useCallback(async () => {
    const { data: e } = await supabase.from('events').select('*').eq('id', eventId).eq('host_id', user.id).maybeSingle()
    if (!e) { setMissing(true); setLoading(false); return }
    setEv(e)
    const [g, p, s] = await Promise.all([
      supabase.from('event_guests').select('id, guest_name, created_at').eq('event_id', eventId).order('created_at', { ascending: true }),
      supabase.from('event_picks').select('*').eq('event_id', eventId).order('created_at', { ascending: true }),
      supabase.from('albums').select('id, title, artist, year, pressing_year, genre, subgenre, image_url, tracklist').eq('user_id', user.id).eq('is_in_collection', true)
    ])
    setGuests(g.data || [])
    setPicks(p.data || [])
    setShelf(s.data || [])
    setLoading(false)
  }, [eventId, user.id])

  useEffect(() => { load() }, [load])

  // Pick up new responses when the host comes back to this tab.
  useEffect(() => {
    function onFocus() { load() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])

  const guestsById = useMemo(() => new Map(guests.map((g) => [g.id, g])), [guests])
  const shelfById = useMemo(() => new Map(shelf.map((a) => [a.id, a])), [shelf])
  const tally = useMemo(() => tallyPicks(picks, guestsById), [picks, guestsById])
  const crowd = useMemo(() => crowdProfile([...tally.albums, ...tally.sides], shelfById), [tally, shelfById])
  const suggestions = useMemo(() => suggestMore(tally.albums, tally.songs, shelf, 8, tally.sides), [tally, shelf])
  const order = useMemo(() => runningOrder(tally.albums, shelfById, tally.sides), [tally, shelfById])

  function flash(msg) {
    setNotice(msg)
    setTimeout(() => setNotice(''), 2500)
  }

  async function handleShare() {
    const r = await shareEventLink(ev)
    if (r === 'copied') flash('Link copied')
  }

  async function handleToggleOpen() {
    const next = !ev.is_open
    const { error } = await supabase.from('events').update({ is_open: next }).eq('id', ev.id)
    if (!error) setEv({ ...ev, is_open: next })
  }

  async function handleEditExpected() {
    const raw = window.prompt('How many guests did you invite? (leave empty to clear)', ev.expected_guests ? String(ev.expected_guests) : '')
    if (raw === null) return
    const n = raw.trim() === '' ? null : parseInt(raw, 10)
    if (n !== null && (!Number.isFinite(n) || n < 1 || n > 500)) { flash('Enter a number from 1 to 500'); return }
    const { error } = await supabase.from('events').update({ expected_guests: n }).eq('id', ev.id)
    if (error) { flash('Could not save that'); return }
    setEv({ ...ev, expected_guests: n })
  }

  async function handleDeleteEvent() {
    if (!window.confirm('Delete this event and all guest requests? This cannot be undone.')) return
    const { error } = await supabase.from('events').delete().eq('id', ev.id)
    if (!error) navigate('/events')
  }

  async function handleRemoveGuest(g) {
    if (!window.confirm(`Remove ${g.guest_name}'s requests?`)) return
    const { error } = await supabase.from('event_guests').delete().eq('id', g.id)
    if (!error) load()
  }

  async function handleCopyText() {
    const text = playlistAsText({ title: ev.title, tally, shelfById, suggestions })
    try {
      await navigator.clipboard.writeText(text)
      flash('Playlist copied')
    } catch (e) {
      window.prompt('Copy your playlist', text)
    }
  }

  if (loading) {
    return (
      <div>
        <Header />
        <div className="max-w-3xl mx-auto px-5 lg:px-10 py-7"><p className="text-text-muted font-sans text-sm">Loading...</p></div>
      </div>
    )
  }

  if (missing) {
    return (
      <div>
        <Header />
        <div className="max-w-3xl mx-auto px-5 lg:px-10 py-7">
          <p className="font-sans text-sm text-text-muted">We couldn't find that event. <Link to="/events" className="text-accent">Back to events</Link></p>
        </div>
      </div>
    )
  }

  const hasPicks = picks.length > 0
  const dateLabel = ev.event_date
    ? new Date(ev.event_date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : null

  return (
    <div>
      <Header />
      <div className="max-w-3xl mx-auto px-5 lg:px-10 py-5 lg:py-7 pb-24 lg:pb-7">
        <Link to="/events" className="font-sans text-xs text-text-muted no-underline hover:text-accent">← All events</Link>
        <h2 className="font-serif italic text-3xl m-0 mt-2">{ev.title}</h2>
        <p className="font-sans text-sm text-text-muted m-0 mt-1">
          {dateLabel ? `${dateLabel} · ` : ''}
          {ev.picks_per_guest} pick{ev.picks_per_guest === 1 ? '' : 's'} per guest ({[ev.allow_albums && 'albums', ev.allow_sides && 'sides', ev.allow_songs && 'songs'].filter(Boolean).join(', ')})
        </p>

        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button onClick={handleShare} className="bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer">Share link</button>
          <button onClick={handleToggleOpen}
            className="bg-transparent border border-border text-text-muted px-4 py-2 rounded font-sans text-sm cursor-pointer hover:border-accent">
            {ev.is_open ? 'Stop taking requests' : 'Reopen requests'}
          </button>
          <button onClick={load} className="bg-transparent border border-border text-text-muted px-4 py-2 rounded font-sans text-sm cursor-pointer hover:border-accent">Refresh</button>
          {notice && <span className="font-sans text-xs text-accent">{notice}</span>}
        </div>
        <p className="font-sans text-xs text-text-faint mt-2 mb-0 break-all">{eventUrl(ev.token)}</p>
        {!ev.is_open && <p className="font-sans text-xs text-[#d97757] mt-2 mb-0">Requests are closed. Guests who open the link will see a thank-you note.</p>}

        <SectionTitle aside={ev.expected_guests ? `${guests.length}/${ev.expected_guests} guests responded` : `${guests.length} ${guests.length === 1 ? 'guest' : 'guests'}`}>Responses</SectionTitle>
        {ev.expected_guests ? (
          <div className="mb-3">
            <div className="h-1.5 bg-border rounded-full overflow-hidden">
              <div className="h-full bg-accent" style={{ width: `${Math.min(100, Math.round((guests.length / ev.expected_guests) * 100))}%` }} />
            </div>
          </div>
        ) : null}
        <button onClick={handleEditExpected}
          className="bg-transparent border-0 p-0 mb-3 font-sans text-xs text-text-muted underline cursor-pointer">
          {ev.expected_guests ? 'Change guests invited' : 'Set how many guests you invited'}
        </button>
        {guests.length === 0 ? (
          <p className="font-sans text-sm text-text-muted">No one has responded yet. Share the link and check back. This page updates when you return to it.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {guests.map((g) => {
              const mine = picks.filter((p) => p.guest_id === g.id)
              return (
                <div key={g.id} className="bg-surface border border-border rounded px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-sans text-sm text-text">{g.guest_name}</span>
                    <button onClick={() => handleRemoveGuest(g)} aria-label={`Remove ${g.guest_name}'s requests`}
                      className="text-[10px] uppercase tracking-wider text-text-faint bg-transparent border-0 cursor-pointer hover:text-accent">Remove</button>
                  </div>
                  <div className="font-sans text-xs text-text-muted mt-1 leading-relaxed">
                    {mine.map((p) => (p.kind === 'side' ? `${p.album_title} · Side ${p.side} (${p.album_artist})` : p.track_title ? `"${p.track_title}" (${p.album_artist})` : `${p.album_title} (${p.album_artist})`)).join(' · ')}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {hasPicks && (
          <>
            {(crowd.genres.length > 0 || crowd.decades.length > 0) && (
              <>
                <SectionTitle>The room</SectionTitle>
                <p className="font-sans text-sm text-text m-0">
                  {crowd.genres.length > 0 && <>Leaning <strong>{crowd.genres.slice(0, 2).map((g) => g.key).join(' and ')}</strong></>}
                  {crowd.genres.length > 0 && crowd.decades.length > 0 && ', '}
                  {crowd.decades.length > 0 && <>mostly the <strong>{crowd.decades.slice(0, 2).map((d) => `${d.key}s`).join(' and ')}</strong></>}.
                </p>
              </>
            )}

            {tally.albums.length > 0 && (
              <>
                <SectionTitle aside={`${tally.albums.length} requested`}>Most requested albums</SectionTitle>
                <div className="flex flex-col gap-2">
                  {tally.albums.map((a) => (
                    <div key={a.key} className="flex items-center gap-3 bg-surface border border-border rounded px-3 py-2.5">
                      <Thumb url={a.imageUrl} title={a.title} />
                      <div className="flex-1 min-w-0">
                        <div className="font-sans text-sm text-text truncate">{a.title}</div>
                        <div className="font-sans text-xs text-text-muted truncate">{a.artist} · {a.guests.join(', ')}</div>
                      </div>
                      <Votes n={a.votes} />
                    </div>
                  ))}
                </div>
              </>
            )}

            {tally.sides.length > 0 && (
              <>
                <SectionTitle aside={`${tally.sides.length} requested`}>Most requested sides</SectionTitle>
                <div className="flex flex-col gap-2">
                  {tally.sides.map((s) => (
                    <div key={s.key} className="flex items-center gap-3 bg-surface border border-border rounded px-3 py-2.5">
                      <Thumb url={s.imageUrl} title={s.albumTitle} />
                      <div className="flex-1 min-w-0">
                        <div className="font-sans text-sm text-text truncate">{s.albumTitle} · Side {s.side}</div>
                        <div className="font-sans text-xs text-text-muted truncate">{s.artist} · {s.guests.join(', ')}</div>
                      </div>
                      <Votes n={s.votes} />
                    </div>
                  ))}
                </div>
              </>
            )}

            {tally.songs.length > 0 && (
              <>
                <SectionTitle aside={`${tally.songs.length} requested`}>Most requested songs</SectionTitle>
                <div className="flex flex-col gap-2">
                  {tally.songs.map((s) => (
                    <div key={s.key} className="flex items-center gap-3 bg-surface border border-border rounded px-3 py-2.5">
                      <Thumb url={s.imageUrl} title={s.albumTitle} size="w-9 h-9" />
                      <div className="flex-1 min-w-0">
                        <div className="font-sans text-sm text-text truncate">{s.title}</div>
                        <div className="font-sans text-xs text-text-muted truncate">{s.artist} · {s.albumTitle} · {s.guests.join(', ')}</div>
                      </div>
                      <Votes n={s.votes} />
                    </div>
                  ))}
                </div>
              </>
            )}

            {suggestions.length > 0 && (
              <>
                <SectionTitle aside="from your shelf">Suggested additions</SectionTitle>
                <p className="font-sans text-xs text-text-muted mt-0 mb-3">Records nobody asked for that sit close to what the room did ask for.</p>
                <div className="flex flex-col gap-2">
                  {suggestions.map((s) => (
                    <div key={s.album.id} className="flex items-center gap-3 bg-surface border border-border rounded px-3 py-2.5">
                      <Thumb url={s.album.image_url} title={s.album.title} />
                      <div className="flex-1 min-w-0">
                        <div className="font-sans text-sm text-text truncate">{s.album.title}</div>
                        <div className="font-sans text-xs text-text-muted truncate">{s.album.artist}</div>
                      </div>
                      <span className="font-sans text-[11px] text-text-faint text-right max-w-[45%]">{s.reason}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            <SectionTitle>Make it a night</SectionTitle>
            <div className="flex gap-2 mb-4 font-sans text-sm">
              {[{ key: 'dj', label: 'Spin the records' }, { key: 'stream', label: 'Make a playlist' }].map((t) => (
                <button key={t.key} onClick={() => setMode(t.key)}
                  className={`flex-1 py-2 rounded border cursor-pointer ${mode === t.key ? 'bg-text text-bg border-text' : 'bg-surface text-text-muted border-border'}`}>
                  {t.label}
                </button>
              ))}
            </div>

            {mode === 'dj' ? (
              <div>
                <p className="font-sans text-sm text-text-muted mt-0 mb-3">
                  Pull these off your shelf. Crowd favourites open the night, then the rest walk forward through the years.
                </p>
                <ol className="m-0 pl-5 font-sans text-sm text-text flex flex-col gap-1.5">
                  {[...order.opener, ...order.flow].map((a) => {
                    const s = a.albumId != null ? shelfById.get(a.albumId) : null
                    const yr = s ? (s.pressing_year || s.year) : null
                    return (
                      <li key={a.key}>
                        <strong className="font-medium">{a.title}</strong>{a.sideLabel ? <strong className="font-medium">, {a.sideLabel}</strong> : null} <span className="text-text-muted">{a.artist}{yr ? `, ${yr}` : ''}</span>
                        {a.votes >= 2 && <span className="text-accent text-xs ml-2">crowd favourite</span>}
                      </li>
                    )
                  })}
                  {tally.songs.length > 0 && order.opener.length + order.flow.length === 0 && <li className="list-none -ml-5 text-text-muted">Only songs were requested. Use "Make a playlist".</li>}
                </ol>
              </div>
            ) : (
              <div>
                <p className="font-sans text-sm text-text-muted mt-0 mb-3">
                  Search any request in Spotify or Apple Music and add it to a playlist, or copy the whole list.
                </p>
                <div className="flex flex-col gap-1.5 mb-4">
                  {[...tally.songs.map((s) => ({ key: s.key, artist: s.artist, title: s.title })),
                    ...tally.sides.map((x) => ({ key: x.key, artist: x.artist, title: x.albumTitle, side: x.side })),
                    ...tally.albums.map((a) => ({ key: a.key, artist: a.artist, title: a.title, album: true }))].map((r) => (
                    <div key={r.key} className="flex items-center gap-3 font-sans text-sm">
                      <span className="flex-1 min-w-0 truncate text-text">{r.title}{r.album ? ' (album)' : ''}{r.side ? ` (Side ${r.side})` : ''} <span className="text-text-muted">{r.artist}</span></span>
                      <a href={spotifySearchUrl(r.artist, r.title)} target="_blank" rel="noopener noreferrer" className="text-xs text-accent">Spotify</a>
                      <a href={appleMusicSearchUrl(r.artist, r.title)} target="_blank" rel="noopener noreferrer" className="text-xs text-accent">Apple Music</a>
                    </div>
                  ))}
                </div>
                <button onClick={handleCopyText}
                  className="bg-transparent border border-border text-text px-4 py-2 rounded font-sans text-sm cursor-pointer hover:border-accent">
                  Copy the full list
                </button>
              </div>
            )}
          </>
        )}

        <div className="mt-12 pt-4 border-t border-border">
          <button onClick={handleDeleteEvent}
            className="bg-transparent border-0 text-text-faint font-sans text-xs cursor-pointer hover:text-[#d97757] p-0">
            Delete this event
          </button>
        </div>
      </div>
    </div>
  )
}

export default EventDashboardPage
