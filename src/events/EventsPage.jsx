import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../AuthContext'
import Header from '../Header'
import { shareEventLink } from './eventLinks'

const inputClass = 'bg-surface border border-border text-text px-3 py-2.5 rounded font-sans text-sm w-full'

function Stepper({ label, hint, value, onChange, min = 0, max = 20 }) {
  return (
    <div>
      <div className="font-sans text-xs uppercase tracking-wider text-text-muted mb-1">{label}</div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Fewer ${label}`} onClick={() => onChange(Math.max(min, value - 1))}
          className="w-9 h-9 rounded border border-border bg-surface text-text text-lg cursor-pointer">−</button>
        <span className="font-sans text-lg w-8 text-center">{value}</span>
        <button type="button" aria-label={`More ${label}`} onClick={() => onChange(Math.min(max, value + 1))}
          className="w-9 h-9 rounded border border-border bg-surface text-text text-lg cursor-pointer">+</button>
      </div>
      {hint && <div className="font-sans text-xs text-text-faint mt-1">{hint}</div>}
    </div>
  )
}

function KindToggle({ label, hint, on, onChange }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-1 accent-[#D62828]" />
      <span>
        <span className="font-sans text-sm text-text block">{label}</span>
        <span className="font-sans text-xs text-text-faint block">{hint}</span>
      </span>
    </label>
  )
}

function EventsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [picksPerGuest, setPicksPerGuest] = useState(3)
  const [allowAlbums, setAllowAlbums] = useState(true)
  const [allowSides, setAllowSides] = useState(true)
  const [allowSongs, setAllowSongs] = useState(true)
  const [expected, setExpected] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [copiedId, setCopiedId] = useState(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('events')
      .select('id, title, event_date, token, is_open, picks_per_guest, expected_guests, created_at, event_guests(count)')
      .eq('host_id', user.id)
      .order('created_at', { ascending: false })
    setEvents(data || [])
    setLoading(false)
  }, [user.id])

  useEffect(() => { load() }, [load])

  async function handleCreate(e) {
    e.preventDefault()
    setError('')
    if (!title.trim()) { setError('Give your event a name.'); return }
    if (!allowAlbums && !allowSides && !allowSongs) { setError('Allow at least one kind of pick.'); return }
    const exp = expected.trim() === '' ? null : parseInt(expected, 10)
    if (exp !== null && (!Number.isFinite(exp) || exp < 1 || exp > 500)) { setError('Guests invited should be a number from 1 to 500.'); return }
    setSaving(true)
    const { data, error: err } = await supabase
      .from('events')
      .insert({
        host_id: user.id,
        title: title.trim(),
        event_date: date ? new Date(date).toISOString() : null,
        note: note.trim() || null,
        picks_per_guest: picksPerGuest,
        allow_albums: allowAlbums,
        allow_sides: allowSides,
        allow_songs: allowSongs,
        expected_guests: exp
      })
      .select('id')
      .single()
    setSaving(false)
    if (err) { setError(err.message); return }
    navigate(`/events/${data.id}`)
  }

  async function handleShare(ev) {
    const result = await shareEventLink(ev)
    if (result === 'copied') {
      setCopiedId(ev.id)
      setTimeout(() => setCopiedId(null), 2000)
    }
  }

  return (
    <div>
      <Header />
      <div className="max-w-3xl mx-auto px-5 lg:px-10 py-5 lg:py-7 pb-24 lg:pb-7">
        <div className="flex items-start justify-between gap-4 mb-1">
          <h2 className="font-serif italic text-2xl m-0">Events</h2>
          {!showForm && (
            <button onClick={() => setShowForm(true)}
              className="bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer">
              New event
            </button>
          )}
        </div>
        <p className="text-text-muted font-sans text-sm mb-6">
          Hosting a party, dinner or listening night? Send friends a link. They pick records and songs from your shelf, you get a ranked request list and a suggested playlist.
        </p>

        {showForm && (
          <form onSubmit={handleCreate} className="bg-surface border border-border rounded p-4 mb-8 flex flex-col gap-4">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120}
              placeholder="Event name (e.g. Friday listening night)" aria-label="Event name" />
            <div>
              <label className="font-sans text-xs uppercase tracking-wider text-text-muted block mb-1" htmlFor="ev-date">Date (optional)</label>
              <input id="ev-date" type="datetime-local" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <textarea className={`${inputClass} min-h-[72px]`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
              placeholder="A note for your guests (optional)" aria-label="Note for guests" />
            <div className="flex gap-8 flex-wrap items-start">
              <Stepper label="Picks per guest" value={picksPerGuest} min={1} onChange={setPicksPerGuest} hint="Each pick can be an album, a side or a song" />
              <div>
                <label className="font-sans text-xs uppercase tracking-wider text-text-muted block mb-1" htmlFor="ev-expected">Guests invited (optional)</label>
                <input id="ev-expected" type="number" inputMode="numeric" min="1" max="500" className={`${inputClass} !w-28`}
                  value={expected} onChange={(e) => setExpected(e.target.value)} placeholder="e.g. 5" />
                <div className="font-sans text-xs text-text-faint mt-1">Shows “3/5 responded”</div>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <div className="font-sans text-xs uppercase tracking-wider text-text-muted">What guests can pick</div>
              <KindToggle label="Whole albums" hint="Play an album start to finish" on={allowAlbums} onChange={setAllowAlbums} />
              <KindToggle label="Sides" hint="Side A or Side B of an album" on={allowSides} onChange={setAllowSides} />
              <KindToggle label="Single songs" hint="Songs come from album track listings" on={allowSongs} onChange={setAllowSongs} />
            </div>
            {error && <p className="m-0 font-sans text-sm text-[#d97757]">{error}</p>}
            <div className="flex gap-3">
              <button type="submit" disabled={saving}
                className="bg-accent text-bg border-0 px-5 py-2.5 rounded font-sans text-sm cursor-pointer disabled:opacity-60">
                {saving ? 'Creating...' : 'Create event and get link'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); setError('') }}
                className="bg-transparent border border-border text-text-muted px-5 py-2.5 rounded font-sans text-sm cursor-pointer">
                Cancel
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="text-text-muted font-sans text-sm">Loading...</p>
        ) : events.length === 0 && !showForm ? (
          <div className="border border-dashed border-border rounded p-8 text-center">
            <p className="font-serif italic text-lg m-0 mb-1">No events yet</p>
            <p className="font-sans text-sm text-text-muted m-0">Create one and send the link to your guests.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {events.map((ev) => {
              const guests = ev.event_guests?.[0]?.count ?? 0
              return (
                <div key={ev.id} className="bg-surface border border-border rounded px-4 py-3 flex items-center gap-3">
                  <Link to={`/events/${ev.id}`} className="flex-1 min-w-0 no-underline text-text">
                    <div className="font-serif italic text-lg truncate">{ev.title}</div>
                    <div className="font-sans text-xs text-text-muted">
                      {ev.event_date ? `${new Date(ev.event_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ` : ''}
                      {ev.expected_guests ? `${guests}/${ev.expected_guests} guests responded` : `${guests} ${guests === 1 ? 'guest has' : 'guests have'} responded`}{ev.is_open ? '' : ' · closed'}
                    </div>
                  </Link>
                  <button onClick={() => handleShare(ev)}
                    className="text-[11px] uppercase tracking-wider text-accent bg-transparent border border-border rounded-full px-3 py-1.5 cursor-pointer hover:border-accent flex-shrink-0">
                    {copiedId === ev.id ? 'Link copied' : 'Share link'}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export default EventsPage
