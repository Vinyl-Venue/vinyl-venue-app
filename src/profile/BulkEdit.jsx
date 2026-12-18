import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import SpecialTagsInput from '../SpecialTagsInput'
import { CONDITION_OPTIONS, GENRE_OPTIONS, SUBGENRE_MAP } from '../AddAlbumForm'
import AcquisitionFields from '../history/AcquisitionFields'
import { EMPTY_ACQUISITION, acquisitionToEvent, hasAcquisition } from '../history/eventData'
import { pressingExtrasToRow } from './profileData'

const field = 'bg-surface border border-border text-text px-3 py-2 rounded font-sans text-sm'
const label = 'block font-sans text-[11px] uppercase tracking-wider text-text-muted mb-1'

// Runs up to `size` requests at a time.
async function inChunks(items, size, fn) {
  const out = []
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))))
  }
  return out
}

// Turns the panel's choices into a description of what will happen, for the confirmation.
function describe(c, count) {
  const parts = []
  if (c.addTags.length) parts.push(`add ${c.addTags.map((t) => `"${t}"`).join(', ')} to the special tags`)
  if (c.removeTags.size) parts.push(`remove ${[...c.removeTags].map((t) => `"${t}"`).join(', ')} from the special tags`)
  if (c.genre) parts.push(`set the genre to ${c.genre}${c.subgenre ? ` / ${c.subgenre}` : ''}`)
  if (c.sleeve) parts.push(`set the sleeve condition to ${c.sleeve}`)
  if (c.media) parts.push(`set the media condition to ${c.media}`)
  if (c.label.trim()) parts.push(`set the label to "${c.label.trim()}"`)
  if (c.country.trim()) parts.push(`set the pressing country to "${c.country.trim()}"`)
  if (c.note.trim()) parts.push('add a note')
  if (c.crateId) parts.push(`add them to the playlist "${c.crateName}"`)
  if (hasAcquisition(c.acq)) parts.push('add an acquisition entry to each album’s history')
  return `For ${count} album${count === 1 ? '' : 's'}: ${parts.join('; ')}.`
}

export function hasAnyChange(c) {
  return !!(c.addTags.length || c.removeTags.size || c.genre || c.sleeve || c.media || c.label.trim() ||
    c.country.trim() || c.note.trim() || c.crateId || hasAcquisition(c.acq))
}

// Applies the changes to every selected album and returns what an undo needs.
export async function applyChanges(albums, c, userId) {
  const ids = albums.map((a) => a.id)
  const undo = { albums: [], crateRowIds: [], eventIds: [] }
  const patches = new Map() // id -> camelCase fields, for the page's own copy of the albums

  // 1. The same value on every album: one update for all of them.
  const uniform = {}
  const uniformCamel = {}
  if (c.genre) { uniform.genre = c.genre; uniform.subgenre = c.subgenre || null; uniformCamel.genre = c.genre; uniformCamel.subgenre = c.subgenre || null }
  if (c.sleeve) { uniform.sleeve_condition = c.sleeve; uniformCamel.sleeveCondition = c.sleeve }
  if (c.media) { uniform.media_condition = c.media; uniformCamel.mediaCondition = c.media }
  if (c.label.trim()) { uniform.label = c.label.trim(); uniformCamel.label = c.label.trim() }
  if (c.country.trim()) { uniform.pressing_country = c.country.trim(); uniformCamel.pressingCountry = c.country.trim() }

  // 2. Values that depend on what each album already has: tags and notes.
  const perAlbum = new Map() // id -> { row, camel }
  const touch = (a, row, camel) => {
    const cur = perAlbum.get(a.id) || { row: {}, camel: {} }
    Object.assign(cur.row, row)
    Object.assign(cur.camel, camel)
    perAlbum.set(a.id, cur)
  }
  if (c.addTags.length || c.removeTags.size) {
    for (const a of albums) {
      const before = a.specialTags || []
      const after = [...new Set([...before, ...c.addTags])].filter((t) => !c.removeTags.has(t))
      if (after.length !== before.length || after.some((t, i) => t !== before[i])) touch(a, { special_tags: after }, { specialTags: after })
    }
  }
  if (c.note.trim()) {
    for (const a of albums) {
      const next = a.notes ? `${a.notes}\n${c.note.trim()}` : c.note.trim()
      touch(a, { notes: next }, { notes: next })
    }
  }

  // Remember how each album looked, for undo.
  const touched = new Set([...Object.keys(uniformCamel), ...[...perAlbum.values()].flatMap((v) => Object.keys(v.camel))])
  const rowKey = { genre: 'genre', subgenre: 'subgenre', sleeveCondition: 'sleeve_condition', mediaCondition: 'media_condition', label: 'label', pressingCountry: 'pressing_country', specialTags: 'special_tags', notes: 'notes' }
  for (const a of albums) {
    const prev = {}
    const prevCamel = {}
    for (const k of touched) { prev[rowKey[k]] = a[k] === undefined ? null : a[k]; prevCamel[k] = a[k] }
    undo.albums.push({ id: a.id, row: prev, camel: prevCamel })
  }

  if (Object.keys(uniform).length) {
    const { error } = await supabase.from('albums').update(uniform).in('id', ids).eq('user_id', userId)
    if (error) throw new Error(`Could not update the albums: ${error.message}`)
    ids.forEach((id) => patches.set(id, { ...(patches.get(id) || {}), ...uniformCamel }))
  }
  if (perAlbum.size) {
    const results = await inChunks([...perAlbum.entries()], 8, async ([id, v]) => {
      const { error } = await supabase.from('albums').update(v.row).eq('id', id).eq('user_id', userId)
      return { id, error, camel: v.camel }
    })
    const failed = results.filter((r) => r.error)
    if (failed.length) throw new Error(`${failed.length} album${failed.length === 1 ? '' : 's'} could not be updated: ${failed[0].error.message}`)
    results.forEach((r) => patches.set(r.id, { ...(patches.get(r.id) || {}), ...r.camel }))
  }

  // 3. Add to a crate (skipping albums already in it).
  if (c.crateId) {
    const { data: existing } = await supabase.from('crate_albums').select('album_id, sort_order').eq('crate_id', c.crateId)
    const have = new Set((existing || []).map((r) => r.album_id))
    let next = (existing || []).reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), -1) + 1
    const rows = ids.filter((id) => !have.has(id)).map((id) => ({ crate_id: c.crateId, album_id: id, sort_order: next++ }))
    if (rows.length) {
      const { data, error } = await supabase.from('crate_albums').insert(rows).select('id')
      if (error) throw new Error(`The albums were updated, but adding them to the playlist failed: ${error.message}`)
      undo.crateRowIds = (data || []).map((r) => r.id)
    }
  }

  // 4. Acquisition entry in each album's history.
  if (hasAcquisition(c.acq)) {
    const rows = albums.filter((a) => a.copyId).map((a) => ({ ...acquisitionToEvent(c.acq), copy_id: a.copyId, album_id: a.id, user_id: userId }))
    const { data, error } = rows.length ? await supabase.from('album_events').insert(rows).select('id') : { data: [], error: null }
    if (error) throw new Error(`The albums were updated, but adding the history entries failed: ${error.message}`)
    undo.eventIds = (data || []).map((r) => r.id)
  }

  return { patches, undo }
}

// Puts everything back the way it was.
export async function undoBulkEdit(undo, userId) {
  const restored = new Map()
  await inChunks(undo.albums.filter((a) => Object.keys(a.row).length), 8, async (a) => {
    const { error } = await supabase.from('albums').update(a.row).eq('id', a.id).eq('user_id', userId)
    if (!error) restored.set(a.id, a.camel)
  })
  if (undo.crateRowIds.length) await supabase.from('crate_albums').delete().in('id', undo.crateRowIds)
  if (undo.eventIds.length) await supabase.from('album_events').delete().in('id', undo.eventIds)
  return restored
}

const EMPTY = { addTags: [], removeTags: new Set(), genre: '', subgenre: '', sleeve: '', media: '', label: '', country: '', note: '', crateId: '', crateName: '', acq: EMPTY_ACQUISITION }

function Section({ title, hint, children }) {
  return (
    <fieldset className="border border-border rounded p-3 m-0 mb-3">
      <legend className="px-1 font-sans text-[12px] text-text">{title}</legend>
      {hint && <p className="m-0 mb-2 font-sans text-[12px] text-text-muted">{hint}</p>}
      {children}
    </fieldset>
  )
}

// The panel where the changes are chosen. Everything starts as "leave unchanged".
export function BulkEditModal({ albums, userId, onClose, onApplied }) {
  const [c, setC] = useState(EMPTY)
  const [crates, setCrates] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => setC((cur) => ({ ...cur, ...patch }))

  useEffect(() => {
    let live = true
    supabase.from('crates').select('id, name').eq('user_id', userId).order('sort_order', { ascending: true })
      .then(({ data }) => { if (live) setCrates(data || []) })
    return () => { live = false }
  }, [userId])

  // Tags the selected albums already have, with how many have each.
  const existingTags = useMemo(() => {
    const m = new Map()
    albums.forEach((a) => (a.specialTags || []).forEach((t) => m.set(t, (m.get(t) || 0) + 1)))
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [albums])

  const subs = SUBGENRE_MAP[c.genre] || []
  const changed = hasAnyChange(c)

  async function handleApply() {
    setError('')
    if (!changed) return
    if (!window.confirm(`${describe(c, albums.length)}\n\nApply these changes? You can undo right after.`)) return
    setBusy(true)
    try {
      const { patches, undo } = await applyChanges(albums, c, userId)
      onApplied({ count: albums.length, patches, undo, crateChanged: !!c.crateId })
    } catch (e) {
      setError(e.message || 'Something went wrong.')
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Edit selected albums">
      <button type="button" aria-label="Close" onClick={busy ? undefined : onClose} className="absolute inset-0 bg-black/40 border-0 cursor-default" />
      <div className="relative bg-bg w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-xl sm:rounded-xl border border-border p-4 font-sans">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h3 className="m-0 font-serif italic font-normal text-2xl">Edit {albums.length} album{albums.length === 1 ? '' : 's'}</h3>
          <button type="button" onClick={onClose} disabled={busy} className="bg-transparent border-0 text-text-muted text-sm cursor-pointer">Cancel</button>
        </div>
        <p className="m-0 mb-4 text-[13px] text-text-muted">Only the fields you fill in change. Everything else stays as it is.</p>

        <Section title="Special tags" hint="Added to what each album already has. Nothing is replaced.">
          <label className={label}>Add tags</label>
          <SpecialTagsInput selectedTags={c.addTags} onChange={(tags) => set({ addTags: tags })} />
          {existingTags.length > 0 && (
            <div className="mt-3">
              <label className={label}>Remove tags</label>
              <div className="flex flex-wrap gap-1.5">
                {existingTags.map(([t, n]) => {
                  const on = c.removeTags.has(t)
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={on}
                      onClick={() => { const next = new Set(c.removeTags); if (on) next.delete(t); else next.add(t); set({ removeTags: next }) }}
                      className={`text-xs rounded-full px-2.5 py-1 border cursor-pointer ${on ? 'bg-accent text-bg border-accent line-through' : 'bg-surface text-text border-border'}`}
                    >
                      {t} <span className="opacity-70">({n})</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </Section>

        <Section title="Condition">
          <div className="flex gap-2.5 flex-wrap">
            <select aria-label="Sleeve condition" value={c.sleeve} onChange={(e) => set({ sleeve: e.target.value })} className={field}>
              <option value="">Sleeve: leave unchanged</option>
              {CONDITION_OPTIONS.filter((o) => o.value).map((o) => <option key={o.value} value={o.value}>Sleeve: {o.label}</option>)}
            </select>
            <select aria-label="Media condition" value={c.media} onChange={(e) => set({ media: e.target.value })} className={field}>
              <option value="">Media: leave unchanged</option>
              {CONDITION_OPTIONS.filter((o) => o.value).map((o) => <option key={o.value} value={o.value}>Media: {o.label}</option>)}
            </select>
          </div>
        </Section>

        <Section title="Genre">
          <div className="flex gap-2.5 flex-wrap">
            <select aria-label="Genre" value={c.genre} onChange={(e) => set({ genre: e.target.value, subgenre: '' })} className={field}>
              <option value="">Leave unchanged</option>
              {GENRE_OPTIONS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select aria-label="Subgenre" value={c.subgenre} onChange={(e) => set({ subgenre: e.target.value })} disabled={!c.genre || subs.length === 0} className={field}>
              <option value="">{c.genre ? 'No subgenre' : 'Pick a genre first'}</option>
              {subs.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </Section>

        <Section title="Pressing" hint="Leave blank to keep what each album has.">
          <div className="flex gap-2.5 flex-wrap">
            <input type="text" aria-label="Label" placeholder="Label" value={c.label} onChange={(e) => set({ label: e.target.value })} className={`${field} flex-1 min-w-[160px]`} />
            <input type="text" aria-label="Pressing country" placeholder="Pressing country" value={c.country} onChange={(e) => set({ country: e.target.value })} className={`${field} flex-1 min-w-[140px]`} />
          </div>
          <input type="text" aria-label="Note to add" placeholder="Add a note to each (added after any existing notes)" value={c.note} onChange={(e) => set({ note: e.target.value })} className={`${field} w-full mt-2.5`} />
        </Section>

        <Section title="Playlist">
          <select aria-label="Add to playlist" value={c.crateId} onChange={(e) => set({ crateId: e.target.value, crateName: crates.find((x) => String(x.id) === e.target.value)?.name || '' })} className={field}>
            <option value="">Don&rsquo;t add to a playlist</option>
            {crates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          {crates.length === 0 && <p className="m-0 mt-1.5 text-[12px] text-text-faint">You have no playlists yet. Create one from Playlists on your profile first.</p>}
        </Section>

        <Section title="Purchase details" hint="Adds an acquisition entry to each album's history. Leave empty to skip.">
          <AcquisitionFields value={c.acq} onChange={(acq) => set({ acq })} />
        </Section>

        {error && <p role="alert" className="m-0 mb-3 text-[13px] text-[#d97757]">{error}</p>}

        <div className="sticky bottom-0 -mx-4 -mb-4 px-4 py-3 bg-bg border-t border-border flex gap-2 items-center justify-end">
          <span className="text-[12px] text-text-muted mr-auto">{changed ? 'Ready to apply' : 'Nothing to change yet'}</span>
          <button type="button" onClick={onClose} disabled={busy} className="bg-transparent border border-border rounded px-4 py-2 text-sm text-text cursor-pointer">Cancel</button>
          <button type="button" onClick={handleApply} disabled={!changed || busy} className="bg-accent text-bg border-0 rounded px-4 py-2 text-sm cursor-pointer disabled:opacity-50">
            {busy ? 'Applying...' : `Apply to ${albums.length}`}
          </button>
        </div>
      </div>
    </div>
  )
}

// The bar that stays at the bottom while albums are being picked.
export function BulkBar({ count, shownCount, onSelectAll, onClear, onEdit, onList, onDelete, onDone }) {
  return (
    <div className="fixed left-0 right-0 bottom-[72px] lg:bottom-4 z-40 flex justify-center px-3 pointer-events-none">
      <div className="pointer-events-auto bg-text text-bg rounded-lg shadow-lg px-4 py-2.5 flex items-center gap-3 flex-wrap font-sans text-sm max-w-full">
        <strong>{count} selected</strong>
        <button type="button" onClick={onSelectAll} className="bg-transparent border-0 text-bg underline cursor-pointer text-sm p-0">Select all shown ({shownCount})</button>
        {count > 0 && <button type="button" onClick={onClear} className="bg-transparent border-0 text-bg underline cursor-pointer text-sm p-0">Clear</button>}
        <button type="button" onClick={onEdit} disabled={count === 0} className="bg-accent text-bg border-0 rounded px-3.5 py-1.5 cursor-pointer text-sm disabled:opacity-40">Edit</button>
        <button type="button" onClick={onList} disabled={count === 0} className="bg-transparent border border-bg/50 text-bg rounded px-3 py-1.5 cursor-pointer text-sm disabled:opacity-40">List</button>
        <button type="button" onClick={onDelete} disabled={count === 0} className="bg-transparent border border-bg/50 text-bg rounded px-3 py-1.5 cursor-pointer text-sm disabled:opacity-40">Delete</button>
        <button type="button" onClick={onDone} className="bg-transparent border border-bg/50 text-bg rounded px-3 py-1.5 cursor-pointer text-sm">Done</button>
      </div>
    </div>
  )
}

// Shown after a bulk edit, with the way back.
export function BulkToast({ message, onUndo, onDismiss, busy }) {
  return (
    <div role="status" className="fixed left-0 right-0 bottom-[72px] lg:bottom-4 z-40 flex justify-center px-3 pointer-events-none">
      <div className="pointer-events-auto bg-text text-bg rounded-lg shadow-lg px-4 py-2.5 flex items-center gap-3 font-sans text-sm">
        <span>{message}</span>
        <button type="button" onClick={onUndo} disabled={busy} className="bg-transparent border-0 text-bg underline cursor-pointer text-sm p-0 font-semibold">{busy ? 'Undoing...' : 'Undo'}</button>
        <button type="button" aria-label="Dismiss" onClick={onDismiss} className="bg-transparent border-0 text-bg cursor-pointer text-base p-0 leading-none">{'×'}</button>
      </div>
    </div>
  )
}

// Lists several albums for sale at once: a price for each (blank = skip), one shared shipping price.
// Albums that already have an active listing are left out.
export function BulkListModal({ albums, userId, onClose, onListed }) {
  const [prices, setPrices] = useState({})
  const [sameFor, setSameFor] = useState('')
  const [shipping, setShipping] = useState('')
  const [alreadyListed, setAlreadyListed] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    supabase.from('listings').select('album_id').eq('status', 'active').in('album_id', albums.map((a) => a.id))
      .then(({ data, error: e }) => {
        if (!live) return
        if (e) { setError('Could not check which of these are already listed.'); setAlreadyListed(new Set()); return }
        setAlreadyListed(new Set((data || []).map((r) => r.album_id)))
      })
    return () => { live = false }
  }, [albums])

  const open = alreadyListed ? albums.filter((a) => !alreadyListed.has(a.id)) : []
  const priced = open.filter((a) => String(prices[a.id] ?? '').trim() !== '')
  const bad = priced.filter((a) => !(Number(prices[a.id]) >= 0))
  const shipBad = shipping.trim() !== '' && !(Number(shipping) >= 0)
  const ready = priced.length > 0 && bad.length === 0 && !shipBad

  function applySame() {
    if (sameFor.trim() === '' || !(Number(sameFor) >= 0)) return
    const next = {}
    open.forEach((a) => { next[a.id] = sameFor.trim() })
    setPrices(next)
  }

  async function handleList() {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    const rows = priced.map((album) => ({
      album_id: album.id,
      user_id: userId,
      price: Number(prices[album.id]),
      listing_type: 'fixed',
      trade_preference: null,
      starts_at: null,
      ends_at: null,
      shipping_price: shipping.trim() === '' ? null : Number(shipping),
      status: 'active',
      title: album.title,
      artist: album.artist,
      year: album.year,
      genre: album.genre,
      image_url: album.imageUrl,
      sleeve_condition: album.sleeveCondition,
      media_condition: album.mediaCondition,
      label: album.label,
      pressing_country: album.pressingCountry,
      ...pressingExtrasToRow(album),
      ...(album.matrixNumber ? { matrix_number: album.matrixNumber } : {}),
      ...(album.deadwax ? { deadwax: album.deadwax } : {})
    }))
    const { data, error: e } = await supabase.from('listings').insert(rows).select('id')
    if (e) {
      setError(`Nothing was listed: ${e.message}`)
      setBusy(false)
      return
    }
    onListed({ count: rows.length, listingIds: (data || []).map((r) => r.id) })
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="List selected albums">
      <button type="button" aria-label="Close" onClick={busy ? undefined : onClose} className="absolute inset-0 bg-black/40 border-0 cursor-default" />
      <div className="relative bg-bg w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-xl sm:rounded-xl border border-border p-4 font-sans">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h3 className="m-0 font-serif italic font-normal text-2xl">List {albums.length} album{albums.length === 1 ? '' : 's'} for sale</h3>
          <button type="button" onClick={onClose} disabled={busy} className="bg-transparent border-0 text-text-muted text-sm cursor-pointer">Cancel</button>
        </div>
        <p className="m-0 mb-4 text-[13px] text-text-muted">Enter a price for each record you want to list. Leave a price blank to skip that record. Condition and pressing details come from each album.</p>

        {alreadyListed === null ? (
          <p className="text-sm text-text-muted">Checking...</p>
        ) : (
          <>
            {alreadyListed.size > 0 && (
              <p className="m-0 mb-3 text-[13px] text-text-muted">{alreadyListed.size} already listed and left out.</p>
            )}
            <div className="flex flex-wrap items-end gap-2 mb-3">
              <div>
                <label className={label}>Same price for all ($)</label>
                <input type="number" min="0" step="0.01" value={sameFor} onChange={(e) => setSameFor(e.target.value)} className={`${field} w-28`} />
              </div>
              <button type="button" onClick={applySame} className="bg-transparent border border-border rounded px-3 py-2 text-sm text-text cursor-pointer">Apply</button>
              <div className="ml-auto">
                <label className={label}>Shipping, each ($, optional)</label>
                <input type="number" min="0" step="0.01" value={shipping} onChange={(e) => setShipping(e.target.value)} className={`${field} w-28`} />
              </div>
            </div>
            <ul className="list-none m-0 p-0 flex flex-col gap-2">
              {open.map((a) => (
                <li key={a.id} className="flex items-center gap-3 border border-border rounded p-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{a.title}</div>
                    <div className="text-[12px] text-text-muted truncate">{a.artist}{a.mediaCondition ? ` \u00b7 media ${a.mediaCondition}` : ''}</div>
                  </div>
                  <span className="text-text-muted text-sm">$</span>
                  <input type="number" min="0" step="0.01" aria-label={`Price for ${a.title}`} value={prices[a.id] ?? ''} onChange={(e) => setPrices((cur) => ({ ...cur, [a.id]: e.target.value }))} className={`${field} w-24`} />
                </li>
              ))}
            </ul>
            {open.length === 0 && <p className="text-sm text-text-muted">Every selected album already has an active listing.</p>}
          </>
        )}

        {error && <p className="mt-3 mb-0 text-sm text-[#a33]">{error}</p>}
        {bad.length > 0 && <p className="mt-3 mb-0 text-sm text-[#a33]">Prices must be $0 or more.</p>}

        <div className="flex justify-end gap-2 mt-4">
          <button type="button" onClick={onClose} disabled={busy} className="bg-transparent border border-border rounded px-4 py-2 text-sm text-text cursor-pointer">Cancel</button>
          <button type="button" onClick={handleList} disabled={!ready || busy} className="bg-accent text-bg border-0 rounded px-4 py-2 text-sm cursor-pointer disabled:opacity-50">
            {busy ? 'Listing...' : `List ${priced.length} for sale`}
          </button>
        </div>
      </div>
    </div>
  )
}

// Cancels listings made by BulkListModal.
export async function undoBulkList(listingIds) {
  if (!listingIds.length) return
  await supabase.from('listings').update({ status: 'cancelled' }).in('id', listingIds).eq('status', 'active')
}
