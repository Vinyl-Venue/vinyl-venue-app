import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../AuthContext'
import Header from '../Header'
import { shareEventLink } from './eventLinks'

const inputClass = 'bg-surface border border-border text-text px-3 py-2.5 rounded font-sans text-sm w-full'

function Stepper({ label, hint, value, onChange }) {
  return (
    <div>
      <div className="font-sans text-xs uppercase tracking-wider text-text-muted mb-1">{label}</div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Fewer ${label}`} onClick={() => onChange(Math.max(0, value - 1))}
          className="w-9 h-9 rounded border border-border bg-surface text-text text-lg cursor-pointer">−</button>
        <span className="font-sans text-lg w-8 text-center">{value}</span>
        <button type="button" aria-label={`More ${label}`} onClick={() => onChange(Math.min(20, value + 1))}
          className="w-9 h-9 rounded border border-border bg-surface text-text text-lg cursor-pointer">+</button>
      </div>
      {hint && <div className="font-sans text-xs text-text-faint mt-1">{hint}</div>}
    </div>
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
  const [albumPicks, setAlbumPicks] = useState(3)
  const [songPicks, setSongPicks] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [copiedId, setCopiedId] = useState(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('events')
      .select('id, title, event_date, token, is_open, album_picks_per_guest, song_picks_per_guest, created_at, event_guests(count)')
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
    if (albumPicks + songPicks === 0) { setError('Let each guest pick at least one album or song.'); return }
    setSaving(true)
    const { data, error: err } = await supabase
      .from('events')
      .insert({
        host_id: user.id,
        title: title.trim(),
        event_date: date ? new Date(date).toISOString() : null,
        note: note.trim() || null,
        album_picks_per_guest: albumPicks,
        song_picks_per_guest: songPicks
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
            <div className="flex gap-8 flex-wrap">
              <Stepper label="Albums per guest" value={albumPicks} onChange={setAlbumPicks} />
              <Stepper label="Songs per guest" value={songPicks} onChange={setSongPicks} hint="Songs come from album track listings" />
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
                      {guests} {guests === 1 ? 'guest has' : 'guests have'} responded{ev.is_open ? '' : ' · closed'}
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
