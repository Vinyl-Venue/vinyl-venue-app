import { useSyncExternalStore } from 'react'
import { supabase } from './supabaseClient'
import { matchKey } from './utils'

// The signed-in user's Most Wanted list, loaded once and shared by every Want button on the page.
// Adding here is the same as adding on the profile: the row lands in wishlist_items, so the
// "On wishlists" total and the demand counts pick it up with no extra work.
const MAX_RANK = 25
let state = { userId: null, items: [], loaded: false }
let loading = null
const subs = new Set()

function setState(next) {
  state = { ...state, ...next }
  subs.forEach((fn) => fn())
}

export function useWantState() {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn) }, () => state)
}

export async function loadWants(userId) {
  if (!userId) return
  if (state.userId === userId && state.loaded) return
  if (loading) return loading
  loading = (async () => {
    const { data, error } = await supabase
      .from('wishlist_items')
      .select('id, rank, title, artist, discogs_release_id')
      .eq('user_id', userId)
      .order('rank', { ascending: true })
    if (error) console.error('Error loading wants:', error.message)
    setState({ userId, items: data || [], loaded: !error })
    loading = null
  })()
  return loading
}

// A listing with a Discogs release is a want for that exact pressing; without one it is a want for the album.
export function findWant(items, listing) {
  if (!listing) return null
  const rid = Number(listing.discogsReleaseId) || null
  if (rid) return items.find((i) => Number(i.discogs_release_id) === rid) || null
  const key = matchKey(listing.title, listing.artist)
  return items.find((i) => !i.discogs_release_id && matchKey(i.title, i.artist) === key) || null
}

export async function addWant(userId, listing) {
  await loadWants(userId)
  if (findWant(state.items, listing)) return { ok: true }
  const taken = new Set(state.items.map((i) => i.rank))
  let rank = 1
  while (taken.has(rank) && rank <= MAX_RANK) rank += 1
  if (rank > MAX_RANK) return { ok: false, error: `Your Most wanted list is full (${MAX_RANK}). Remove one on your profile to add another.` }
  const row = {
    user_id: userId,
    rank,
    title: listing.title,
    artist: listing.artist,
    year: listing.year || null,
    genre: listing.genre || null,
    image_url: listing.imageUrl || '',
    label: listing.label || null,
    pressing_country: listing.pressingCountry || null,
    discogs_release_id: Number(listing.discogsReleaseId) || null
  }
  const { data, error } = await supabase.from('wishlist_items').insert(row).select('id, rank, title, artist, discogs_release_id').single()
  if (error) return { ok: false, error: 'Could not add it: ' + error.message }
  setState({ items: [...state.items, data] })
  return { ok: true }
}

// Removing closes the gap, as on the profile: everything ranked below moves up one.
export async function removeWant(userId, listing) {
  await loadWants(userId)
  const hit = findWant(state.items, listing)
  if (!hit) return { ok: true }
  const { error } = await supabase.from('wishlist_items').delete().eq('id', hit.id)
  if (error) return { ok: false, error: 'Could not remove it: ' + error.message }
  const below = state.items.filter((i) => i.rank > hit.rank)
  for (const i of below) await supabase.from('wishlist_items').update({ rank: i.rank - 1 }).eq('id', i.id)
  setState({ items: state.items.filter((i) => i.id !== hit.id).map((i) => (i.rank > hit.rank ? { ...i, rank: i.rank - 1 } : i)) })
  return { ok: true }
}
