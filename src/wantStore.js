import { useSyncExternalStore } from 'react'
import { supabase } from './supabaseClient'
import { matchKey } from './utils'

// The signed-in user's Want list (unlimited, unranked) and Most Wanted ranks (top 25), loaded once and
// shared by every Want button and the profile's Want list. Anything put on Most Wanted is added to the
// Want list by the database, so the Want list is always the larger of the two.
const MAX_RANK = 25
let state = { userId: null, items: [], mostWanted: [], loaded: false }
let loading = null
const subs = new Set()

function setState(next) {
  state = { ...state, ...next }
  subs.forEach((fn) => fn())
}

export function useWantState() {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn) }, () => state)
}

export async function loadWants(userId, force = false) {
  if (!userId) return
  if (!force && state.userId === userId && state.loaded) return
  if (loading) return loading
  loading = (async () => {
    const [wl, mw] = await Promise.all([
      supabase.from('want_list_items').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('wishlist_items').select('id, rank, title, artist, discogs_release_id').eq('user_id', userId).order('rank', { ascending: true })
    ])
    if (wl.error) console.error('Error loading want list:', wl.error.message)
    if (mw.error) console.error('Error loading Most Wanted:', mw.error.message)
    setState({ userId, items: wl.data || [], mostWanted: mw.data || [], loaded: !wl.error && !mw.error })
    loading = null
  })()
  return loading
}

// Something with a Discogs release is a want for that exact pressing; without one it is a want for the album.
// Works for a listing (camelCase) or a stored row (snake_case).
function identity(x) {
  return { rid: Number(x?.discogsReleaseId ?? x?.discogs_release_id) || null, key: matchKey(x?.title, x?.artist) }
}
export function findIn(rows, thing) {
  if (!thing) return null
  const t = identity(thing)
  return rows.find((r) => {
    const o = identity(r)
    return t.rid ? o.rid === t.rid : !o.rid && o.key === t.key
  }) || null
}
export const findWant = (items, thing) => findIn(items, thing)
export const findMostWanted = (mostWanted, thing) => findIn(mostWanted, thing)

export async function addWant(userId, listing) {
  await loadWants(userId)
  if (findIn(state.items, listing)) return { ok: true }
  const row = {
    user_id: userId,
    title: listing.title,
    artist: listing.artist,
    year: Number(listing.year) || null,
    genre: listing.genre || null,
    image_url: listing.imageUrl || '',
    label: listing.label || null,
    pressing_country: listing.pressingCountry || null,
    catalog_number: listing.catalogNumber || null,
    format: listing.format || null,
    vinyl_color: listing.vinylColor || null,
    pressing_year: Number(listing.pressingYear) || null,
    discogs_release_id: Number(listing.discogsReleaseId) || null
  }
  const { data, error } = await supabase.from('want_list_items').insert(row).select('*').single()
  if (error) {
    if (error.code === '23505') { await loadWants(userId, true); return { ok: true } }
    return { ok: false, error: 'Could not add it: ' + error.message }
  }
  setState({ items: [data, ...state.items] })
  return { ok: true }
}

// An item on Most Wanted has to stay on the Want list, so it is removed there first.
export async function removeWant(userId, thing) {
  await loadWants(userId)
  const hit = findIn(state.items, thing)
  if (!hit) return { ok: true }
  if (findIn(state.mostWanted, thing)) return { ok: false, error: 'It is on your Most Wanted list. Remove it there first.' }
  const { error } = await supabase.from('want_list_items').delete().eq('id', hit.id)
  if (error) return { ok: false, error: 'Could not remove it: ' + error.message }
  setState({ items: state.items.filter((i) => i.id !== hit.id) })
  return { ok: true }
}

// Moves a Want list item onto Most Wanted at the next open rank (re-rank it on the profile afterwards).
export async function promoteWant(userId, row) {
  await loadWants(userId)
  if (findIn(state.mostWanted, row)) return { ok: true }
  const taken = new Set(state.mostWanted.map((i) => i.rank))
  let rank = 1
  while (taken.has(rank) && rank <= MAX_RANK) rank += 1
  if (rank > MAX_RANK) return { ok: false, error: `Your Most Wanted list is full (${MAX_RANK}). Remove one to add another.` }
  const { data, error } = await supabase.from('wishlist_items').insert({
    user_id: userId,
    rank,
    title: row.title,
    artist: row.artist,
    year: row.year || null,
    genre: row.genre || null,
    image_url: row.image_url || '',
    label: row.label || null,
    pressing_country: row.pressing_country || null,
    discogs_release_id: row.discogs_release_id || null
  }).select('id, rank, title, artist, discogs_release_id').single()
  if (error) return { ok: false, error: 'Could not add it: ' + error.message }
  setState({ mostWanted: [...state.mostWanted, data] })
  return { ok: true, rank }
}
