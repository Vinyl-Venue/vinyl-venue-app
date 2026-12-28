import { useState, useEffect, useRef } from 'react'
import { useParams, Link } from 'react-router-dom'
import Header from './Header'
import AlbumModal from './AlbumModal'
import ReviewsSection from './ReviewsSection'
import AddAlbumForm from './AddAlbumForm'
import ImportCsvModal from './ImportCsvModal'
import ShelfWallView from './ShelfWallView'
import ShelfCrateGridView from './ShelfCrateGridView'
import ShelfDetailPanel from './ShelfDetailPanel'
import FavoritesSection from './FavoritesSection'
import CrateSection from './CrateSection'
import RecommendedListenSection from './RecommendedListenSection'
import GearSection from './GearSection'
import AlbumDetailContent from './AlbumDetailContent'
import SidePanel from './SidePanel'
import ScanCrateModal from './ScanCrateModal'
import WelcomeChecklist from './WelcomeChecklist'
import ActivityStrip from './ActivityStrip'
import { supabase } from './supabaseClient'
import { acquisitionToEvent, hasAcquisition } from './history/eventData'
import { useAuth } from './AuthContext'
import { attachRarity, displayNameFor, fetchAllRows, fuzzyMatchKey, matchKey } from './utils'
import {
  rowToAlbum, albumToRow, attachListingStatus, countByField, uploadAlbumCover, wishlistItemToRow
} from './profile/profileData'
import { loadShelfComparison } from './profile/compareShelves'
import { downloadShelfCsv, applyShelfCsvUpdates } from './profile/shelfCsv'
import { useWishlist } from './profile/useWishlist'
import { useProfileEditor } from './profile/useProfileEditor'
import { BulkBar, BulkEditModal, BulkListModal, BulkToast, undoBulkEdit, undoBulkList } from './profile/BulkEdit'
import ProfileBanner from './profile/ProfileBanner'
import ProfileTabs from './profile/ProfileTabs'
import ProfileEditForm from './profile/ProfileEditForm'
import SellerDashboard from './profile/SellerDashboard'
import ComparisonPanel from './profile/ComparisonPanel'
import ShelfStats from './profile/ShelfStats'
import NowSpinningStrip from './profile/NowSpinningStrip'
import MostWantedBoard from './profile/MostWantedBoard'
import MiniCratesPreview from './profile/MiniCratesPreview'
import ShelfToolbar from './profile/ShelfToolbar'
import ShelfAlbumGrid from './profile/ShelfAlbumGrid'
import CopyCompare from './profile/CopyCompare'
import { groupByAlbum } from './marketplace/pressings'
import ShelfEmptyState from './profile/ShelfEmptyState'
import { PROFILE_COLS } from './profileCols'

const MAX_WISHLIST_RANK = 25

// How long a deleted album can be brought back before the delete is really carried out.
const UNDO_DELETE_MS = 8000

// The real delete. If the album is listed, the listing is cancelled first (only when asked to).
async function deleteAlbumRows(albumId, cancelListing) {
  const { data: openListings, error: listingError } = await supabase
    .from('listings')
    .select('id')
    .eq('album_id', albumId)
    .eq('status', 'active')
  if (listingError) return { ok: false, error: 'Could not check this album before deleting it.' }
  if (openListings && openListings.length > 0) {
    if (!cancelListing) return { ok: false, error: 'This album has an active listing.' }
    const { error: cancelError } = await supabase.from('listings').update({ status: 'cancelled' }).eq('album_id', albumId).eq('status', 'active')
    if (cancelError) return { ok: false, error: 'Could not cancel its listing.' }
  }
  const { error } = await supabase.from('albums').delete().eq('id', albumId)
  return error ? { ok: false, error: error.message } : { ok: true }
}

// Deletes many albums in a few requests (100 at a time) instead of one album at a time, so a
// large delete finishes in seconds. Returns the ids that were NOT deleted and the reason.
async function deleteAlbumsBatch(albumIds, cancelListing) {
  const failed = []
  for (let i = 0; i < albumIds.length; i += 100) {
    const chunk = albumIds.slice(i, i + 100)
    const { data: open, error: listingError } = await supabase.from('listings').select('album_id').in('album_id', chunk).eq('status', 'active')
    if (listingError) { chunk.forEach((id) => failed.push({ id, error: 'Could not check for listings.' })); continue }
    let deletable = chunk
    if ((open || []).length > 0) {
      if (cancelListing) {
        const { error: cancelError } = await supabase.from('listings').update({ status: 'cancelled' }).in('album_id', chunk).eq('status', 'active')
        if (cancelError) { chunk.forEach((id) => failed.push({ id, error: 'Could not cancel listings.' })); continue }
      } else {
        const listed = new Set(open.map((r) => r.album_id))
        listed.forEach((id) => failed.push({ id, error: 'This album has an active listing.' }))
        deletable = chunk.filter((id) => !listed.has(id))
      }
    }
    if (deletable.length === 0) continue
    const { error } = await supabase.from('albums').delete().in('id', deletable)
    if (error) deletable.forEach((id) => failed.push({ id, error: error.message }))
  }
  return failed
}

function ProfilePage() {
  const { userId } = useParams()
  const { user } = useAuth()
  const isOwnProfile = user.id === userId

  const [profile, setProfile] = useState(null)
  const [albums, setAlbums] = useState([])
  const [isFollowing, setIsFollowing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedAlbum, setSelectedAlbum] = useState(null)
  const [compareItems, setCompareItems] = useState(null)

  // A new cover photo set from the detail panel shows up on the shelf straight away.
  useEffect(() => {
    function onCover(e) {
      const { albumId, url } = e.detail || {}
      setAlbums((current) => current.map((a) => (a && a.id === albumId ? { ...a, imageUrl: url } : a)))
      setSelectedAlbum((current) => (current && current.id === albumId ? { ...current, imageUrl: url } : current))
    }
    window.addEventListener('vv:album-cover-changed', onCover)
    return () => window.removeEventListener('vv:album-cover-changed', onCover)
  }, [])
  const [editingAlbum, setEditingAlbum] = useState(null)
  // "Identify all": walks through the albums that still need an exact pressing, one at a time.
  const [queue, setQueue] = useState(null)
  const [queueResult, setQueueResult] = useState(null)
  const queueBarRef = useRef(null)
  const [showImportModal, setShowImportModal] = useState(false)
  const [showScanCrateModal, setShowScanCrateModal] = useState(false)
  const [showAddAlbum, setShowAddAlbum] = useState(false)
  const [shelfView, setShelfView] = useState('grid')
  const [collectionSearch, setCollectionSearch] = useState('')
  const [shelfSort, setShelfSort] = useState('recent')
  const [genreFilter, setGenreFilter] = useState('')
  const [pressingYearFilter, setPressingYearFilter] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [needsIdOnly, setNeedsIdOnly] = useState(false)
  // Bulk edit: pick several albums, then change them all at once.
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkListOpen, setBulkListOpen] = useState(false)
  const [bulkResult, setBulkResult] = useState(null)
  const [bulkUndoing, setBulkUndoing] = useState(false)
  // A deleted album stays recoverable for a few seconds: it is hidden at once and only really deleted afterwards.
  const [pendingDelete, setPendingDelete] = useState(null)
  const pendingRef = useRef(null)
  const albumsRef = useRef([])
  albumsRef.current = albums
  useEffect(() => () => {
    // Leaving the page makes the delete final straight away.
    const p = pendingRef.current
    if (p) { clearTimeout(p.timer); pendingRef.current = null; deleteAlbumsBatch(p.items.map((it) => it.album.id), p.cancelListing) }
  }, [])
  // Closing or reloading the tab right after a delete also makes it final (keepalive-free best effort).
  useEffect(() => {
    function flush() {
      const p = pendingRef.current
      if (p) { clearTimeout(p.timer); pendingRef.current = null; deleteAlbumsBatch(p.items.map((it) => it.album.id), p.cancelListing) }
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])
  const [followingCount, setFollowingCount] = useState(0)
  const [followersCount, setFollowersCount] = useState(0)
  const [ratingInfo, setRatingInfo] = useState({ average: 0, count: 0 })

  // Which body the page shows under the tab row: null is the profile home
  // (Most wanted, Mini-crates, the shelf); the rest replace it in place.
  const [tab, setTab] = useState(null)
  const [managingWishlist, setManagingWishlist] = useState(false)
  const [showComparison, setShowComparison] = useState(false)
  const [cratesReloadKey, setCratesReloadKey] = useState(0)
  const [addedToMostWanted, setAddedToMostWanted] = useState([])

  const [comparison, setComparison] = useState(null)
  const [comparisonLoading, setComparisonLoading] = useState(true)

  const [sellerStats, setSellerStats] = useState(null)
  const [sellerStatsLoading, setSellerStatsLoading] = useState(true)

  const editor = useProfileEditor({ viewerId: user.id, profile, setProfile })
  const wishlist = useWishlist({ viewerId: user.id, profileUserId: userId, isOwnProfile })

  useEffect(() => {
    setTab(null)
    setSelectedAlbum(null)
    setManagingWishlist(false)
    setShowComparison(false)
    loadProfile()
  }, [userId])

  async function loadProfile() {
    setLoading(true)

    const { data: profileData } = await supabase
      .from('profiles')
      .select(PROFILE_COLS)
      .eq('id', userId)
      .maybeSingle()

    setProfile(profileData)
    editor.hydrate(profileData)

    const { data: followData } = await supabase
      .from('follows')
      .select('*')
      .eq('follower_id', user.id)
      .eq('following_id', userId)
      .maybeSingle()

    const allowed = !!followData || isOwnProfile
    setIsFollowing(allowed)

    await Promise.all([loadNetworkCounts(), loadRating()])

    if (allowed) {
      await fetchAlbums()
    } else {
      const { count } = await supabase
        .from('albums')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)

      setAlbums(new Array(count || 0).fill(null))
    }

    if (isOwnProfile) {
      await wishlist.loadOwnWishlist()
      await loadSellerStats()
    } else if (allowed) {
      await loadComparison()
      await wishlist.loadTheirWishlist()
    }

    setLoading(false)
  }

  // Own-profile "My marketplace" tab leads with this: active listings,
  // pending trade offers and recent sales are what's useful to see at a
  // glance on your own account.
  async function loadSellerStats() {
    setSellerStatsLoading(true)

    const { count: activeListingsCount } = await supabase
      .from('listings')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'active')

    const { count: pendingOffersCount } = await supabase
      .from('trade_offers')
      .select('*', { count: 'exact', head: true })
      .eq('seller_id', user.id)
      .eq('status', 'pending')

    const startOfMonth = new Date()
    startOfMonth.setDate(1)
    startOfMonth.setHours(0, 0, 0, 0)

    const { count: salesThisMonthCount } = await supabase
      .from('listings')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'sold')
      .gte('sold_at', startOfMonth.toISOString())

    setSellerStats({
      activeListings: activeListingsCount || 0,
      pendingOffers: pendingOffersCount || 0,
      salesThisMonth: salesThisMonthCount || 0
    })
    setSellerStatsLoading(false)
  }

  // Following / Followers counts are public identity info shown on whichever
  // profile is being viewed — not gated behind follow-approval like the
  // album collection is. The full lists live on their own pages.
  async function loadNetworkCounts() {
    const [{ count: following }, { count: followers }] = await Promise.all([
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', userId),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', userId)
    ])
    setFollowingCount(following || 0)
    setFollowersCount(followers || 0)
  }

  async function loadRating() {
    const { data, error } = await supabase.from('reviews').select('rating').eq('seller_id', userId)
    if (error) {
      console.error('Error loading rating:', error.message)
      return
    }
    const ratings = data || []
    const average = ratings.length ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length : 0
    setRatingInfo({ average, count: ratings.length })
  }

  async function fetchAlbums() {
    // Read in pages of 1,000: the API never returns more than that in one request, so a bigger
    // shelf used to be cut off at its newest 1,000 albums.
    const { data, error } = await fetchAllRows((from, to) => supabase
      .from('albums')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to))

    if (error) {
      console.error('Error loading albums:', error.message)
      return
    }

    const albumsWithRarity = await attachRarity(data.map(rowToAlbum))
    setAlbums(await attachListingStatus(albumsWithRarity, userId))
  }

  // Album saves now trigger a rarity recompute in the database, so re-read the
  // ranks after any add / edit / delete instead of waiting for a page reload.
  async function refreshRarity(list) {
    const cleared = list.map(({ rarityRank, rarityBreakdown, ...rest }) => rest)
    setAlbums(await attachRarity(cleared))
  }

  async function loadComparison() {
    setComparisonLoading(true)
    setComparison(await loadShelfComparison(user.id, userId))
    setComparisonLoading(false)
  }

  async function handleAddAlbum(newAlbum) {
    const uploadedUrl = await uploadAlbumCover(newAlbum.imageFile, user.id)

    const acquisition = newAlbum.acquisition
    const albumForDb = { ...newAlbum, imageUrl: uploadedUrl || newAlbum.discogsImageUrl || '' }
    delete albumForDb.acquisition
    delete albumForDb.imageFile
    delete albumForDb.existingImageUrl
    delete albumForDb.discogsImageUrl

    const { data, error } = await supabase
      .from('albums')
      .insert({ ...albumToRow(albumForDb), user_id: user.id })
      .select()

    if (error) {
      console.error('Error adding album:', error.message)
      return { ok: false, error: error.message }
    }

    const withNew = [rowToAlbum(data[0]), ...albums]
    setAlbums(withNew)
    refreshRarity(withNew)
    // History is optional; a failure here must not undo or hide the saved album.
    if (hasAcquisition(acquisition)) {
      const { error: evError } = await supabase.from('album_events').insert({ ...acquisitionToEvent(acquisition), copy_id: data[0].copy_id, album_id: data[0].id, user_id: user.id })
      if (evError) {
        console.error('Error saving album history:', evError.message)
        return { ok: true, warning: 'Album saved, but its history entry could not be saved. You can add it from the album page.' }
      }
    }
    return { ok: true }
  }

  async function handleUpdateAlbum(updatedAlbum) {
    const uploadedUrl = await uploadAlbumCover(updatedAlbum.imageFile, user.id)

    const albumForDb = {
      ...updatedAlbum,
      imageUrl: uploadedUrl || updatedAlbum.discogsImageUrl || updatedAlbum.existingImageUrl
    }
    delete albumForDb.imageFile
    delete albumForDb.existingImageUrl
    delete albumForDb.discogsImageUrl

    const { data, error } = await supabase
      .from('albums')
      .update(albumToRow(albumForDb))
      .eq('id', updatedAlbum.id)
      .select()

    if (error) {
      console.error('Error updating album:', error.message)
      // Returning the failure keeps the form open with everything typed; before, the form cleared itself as if the save worked.
      return { ok: false, error: /timeout/i.test(error.message) ? 'The database took too long to save this. Nothing was lost; press Save changes again.' : `Could not save: ${error.message}` }
    }

    const updatedRow = rowToAlbum(data[0])
    const withUpdate = albums.map((album) => (album.id === updatedRow.id ? { ...album, ...updatedRow } : album))
    setAlbums(withUpdate)
    refreshRarity(withUpdate)
    if (queue && queue.ids[queue.index] === updatedRow.id) {
      // Saved without picking a pressing counts as skipped, so the summary stays honest.
      advanceQueue(withUpdate, updatedRow.pressingStatus === 'confirmed' || updatedRow.pressingStatus === 'verified' ? 'saved' : 'skipped')
    } else {
      setEditingAlbum(null)
    }
  }

  function startIdentifyQueue() {
    const ids = realAlbums.filter(needsId).map((a) => a.id)
    if (ids.length === 0) return
    const first = realAlbums.find((a) => a.id === ids[0])
    setQueueResult(null)
    setSelectedAlbum(null)
    setShowAddAlbum(false)
    setQueue({ ids, index: 0, saved: 0, skipped: 0 })
    setEditingAlbum({ ...first, __identify: true })
  }

  // Opens the next album that still needs an ID, or ends the queue and shows the tally.
  function advanceQueue(currentAlbums, outcome) {
    if (!queue) return false
    const saved = queue.saved + (outcome === 'saved' ? 1 : 0)
    const skipped = queue.skipped + (outcome === 'skipped' ? 1 : 0)
    for (let i = queue.index + 1; i < queue.ids.length; i++) {
      const next = currentAlbums.find((a) => a && a.id === queue.ids[i])
      if (next && needsId(next)) {
        setQueue({ ...queue, index: i, saved, skipped })
        setEditingAlbum({ ...next, __identify: true })
        return true
      }
    }
    setQueue(null)
    setQueueResult({ saved, skipped })
    setEditingAlbum(null)
    setShowAddAlbum(false)
    return false
  }

  function stopQueue() {
    if (queue && (queue.saved > 0 || queue.skipped > 0)) setQueueResult({ saved: queue.saved, skipped: queue.skipped, stopped: true })
    setQueue(null)
    setEditingAlbum(null)
    setShowAddAlbum(false)
  }

  useEffect(() => {
    if (queue && queueBarRef.current) queueBarRef.current.scrollIntoView({ block: 'nearest' })
  }, [queue?.index])

  // Carries out a pending delete now (timer ran out, or another delete is starting).
  async function commitPendingDelete() {
    const p = pendingRef.current
    if (!p) return
    clearTimeout(p.timer)
    pendingRef.current = null
    setPendingDelete(null)
    const errs = await deleteAlbumsBatch(p.items.map((it) => it.album.id), p.cancelListing)
    const errById = new Map(errs.map((e) => [e.id, e.error]))
    const failed = p.items.filter((it) => errById.has(it.album.id)).map((it) => ({ it, error: errById.get(it.album.id) }))
    if (failed.length) {
      console.error('Error deleting albums:', failed[0].error)
      const names = failed.length > 5 ? `${failed.length} albums` : failed.map((x) => `"${x.it.album.title}"`).join(', ')
      window.alert(`Could not delete ${names}: ${failed[0].error} ${failed.length === 1 ? 'It has' : 'They have'} been put back on your shelf.`)
      setAlbums((cur) => {
        const next = [...cur]
        failed.forEach(({ it }) => {
          if (!next.some((a) => a && a.id === it.album.id)) next.splice(Math.min(it.index, next.length), 0, it.album)
        })
        return next
      })
    }
    refreshRarity(albumsRef.current)
  }

  function undoDelete() {
    const p = pendingRef.current
    if (!p) return
    clearTimeout(p.timer)
    pendingRef.current = null
    setPendingDelete(null)
    setAlbums((cur) => {
      const next = [...cur]
      ;[...p.items].sort((x, y) => x.index - y.index).forEach((it) => {
        if (!next.some((a) => a && a.id === it.album.id)) next.splice(Math.min(it.index, next.length), 0, it.album)
      })
      return next
    })
  }

  // Delete = hide now, really delete after a short Undo window. A listed album asks once whether
  // to cancel its listing too (the caller can pass cancelListing when it has already asked).
  async function handleDeleteAlbum(idToDelete, opts = {}) {
    await commitPendingDelete()
    const index = albumsRef.current.findIndex((a) => a && a.id === idToDelete)
    if (index < 0) return
    const album = albumsRef.current[index]

    const { data: openListings, error: listingError } = await supabase
      .from('listings')
      .select('id')
      .eq('album_id', idToDelete)
      .eq('status', 'active')
      .limit(1)
    if (listingError) {
      console.error('Error checking listings before delete:', listingError.message)
      window.alert('Could not check this album before deleting it. Please try again.')
      return
    }
    let cancelListing = !!opts.cancelListing
    if (openListings && openListings.length > 0 && !cancelListing) {
      if (!window.confirm(`"${album.title}" is listed on the marketplace. Cancel the listing and delete the album?`)) return
      cancelListing = true
    }

    setAlbums((cur) => cur.filter((a) => !(a && a.id === idToDelete)))
    setSelectedAlbum((current) => (current && current.id === idToDelete ? null : current))
    const timer = setTimeout(commitPendingDelete, UNDO_DELETE_MS)
    pendingRef.current = { items: [{ album, index }], cancelListing, timer }
    setPendingDelete({ title: album.title, count: 1 })
  }

  // Deletes every selected album at once, with one Undo.
  async function handleBulkDelete() {
    const picked = selectedAlbums
    if (picked.length === 0) return
    await commitPendingDelete()
    const ids = picked.map((a) => a.id)
    const { data: openListings, error: listingError } = await supabase
      .from('listings')
      .select('album_id')
      .in('album_id', ids)
      .eq('status', 'active')
    if (listingError) {
      window.alert('Could not check these albums before deleting them. Please try again.')
      return
    }
    const listedCount = new Set((openListings || []).map((r) => r.album_id)).size
    const msg = `Delete ${picked.length} album${picked.length === 1 ? '' : 's'}?` +
      (listedCount > 0 ? ` ${listedCount} ${listedCount === 1 ? 'is' : 'are'} listed on the marketplace and ${listedCount === 1 ? 'that listing' : 'those listings'} will be cancelled.` : '') +
      ' You can undo for a few seconds.'
    if (!window.confirm(msg)) return

    const items = picked
      .map((album) => ({ album, index: albumsRef.current.findIndex((a) => a && a.id === album.id) }))
      .filter((it) => it.index >= 0)
    const idSet = new Set(items.map((it) => it.album.id))
    setAlbums((cur) => cur.filter((a) => !(a && idSet.has(a.id))))
    setSelectedAlbum((current) => (current && idSet.has(current.id) ? null : current))
    setSelectedIds(new Set())
    setSelectMode(false)
    const timer = setTimeout(commitPendingDelete, UNDO_DELETE_MS)
    pendingRef.current = { items, cancelListing: listedCount > 0, timer }
    setPendingDelete({ title: items[0]?.album.title || '', count: items.length })
  }

  function handleBulkListed({ count, listingIds }) {
    setBulkListOpen(false)
    setSelectMode(false)
    setSelectedIds(new Set())
    setBulkResult({ message: `Listed ${count} album${count === 1 ? '' : 's'} for sale`, listingUndo: listingIds })
  }

  async function handleImportAlbums(albumsToImport, onProgress) {
    // imageUrl falls back to '' only when absent — CSV import never
    // supplies one, so this preserves that exact behavior, while Scan
    // Crate's Discogs-enriched cover art now survives the import instead
    // of being silently stripped.
    const rowsToInsert = albumsToImport.map((album) => ({
      ...albumToRow({ ...album, isInCollection: true, imageUrl: album.imageUrl || '' }),
      user_id: user.id
    }))

    // Saved 200 at a time: every new album fires database checks (rarity, milestones, wishlist matches),
    // so one huge insert ran past the database's time limit and saved nothing.
    const CHUNK = 200
    const inserted = []
    let failure = ''
    for (let i = 0; i < rowsToInsert.length; i += CHUNK) {
      const part = rowsToInsert.slice(i, i + CHUNK)
      let res = await supabase.from('albums').insert(part).select()
      if (res.error) {
        await new Promise((r) => setTimeout(r, 1500))
        res = await supabase.from('albums').insert(part).select() // one retry for a one-off timeout
      }
      if (res.error) {
        console.error('Error importing albums:', res.error.message)
        failure = res.error.message
        break
      }
      inserted.push(...res.data)
      if (onProgress) onProgress(inserted.length, rowsToInsert.length)
    }

    fetchAlbums()
    // Returned in insert order — each chunk is one multi-row INSERT ... RETURNING and the chunks run
    // one after another, so Scan Crate and the CSV import can match each inserted album back to its
    // listing details by position, since neither title nor id exists on the client side until after
    // the insert completes. On a failure the albums saved so far are returned, with the message on .error.
    const result = inserted.map(rowToAlbum)
    result.error = failure
    result.attempted = rowsToInsert.length
    return result
  }

  async function handleExportShelf() {
    await downloadShelfCsv(realAlbums, user.id)
  }

  async function handleUpdateFromCsv(rows) {
    const result = await applyShelfCsvUpdates(rows, realAlbums, user.id)
    fetchAlbums()
    return result
  }

  function handleFollowChange(following) {
    setIsFollowing(following)
    if (following) loadProfile()
  }

  // Opens the About tab and brings the reviews into view.
  function openReviews() {
    setTab('marketplace')
    setTimeout(() => document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  function openCrates() {
    setTab('crates')
  }

  function leaveTab() {
    if (tab === 'crates') setCratesReloadKey((k) => k + 1)
    setTab(null)
  }

  function changeTab(next) {
    if (tab === 'crates') setCratesReloadKey((k) => k + 1)
    setTab(next)
  }

  function startEditAlbum(album, opts = {}) {
    setEditingAlbum(opts.identify ? { ...album, __identify: true } : album)
    // Editing opens in a side panel next to the shelf; the shelf stays where it is.
  }

  // Visitor action on the details panel: put this record on the viewer's own
  // Most wanted list at the next open rank (they can re-rank it afterwards).
  async function handleAddToMyMostWanted(album) {
    const { data: mine, error } = await supabase
      .from('wishlist_items')
      .select('title, artist, rank')
      .eq('user_id', user.id)

    if (error) {
      console.error('Error reading your Most wanted:', error.message)
      return
    }

    const alreadyThere = (mine || []).some((row) => matchKey(row.title, row.artist) === matchKey(album.title, album.artist))
    if (!alreadyThere) {
      const taken = new Set((mine || []).map((row) => row.rank))
      let rank = 1
      while (taken.has(rank) && rank <= MAX_WISHLIST_RANK) rank += 1
      if (rank > MAX_WISHLIST_RANK) {
        alert('Your Most Wanted list is full (25). Remove one to add another.')
        return
      }

      const { error: insertError } = await supabase.from('wishlist_items').insert({
        ...wishlistItemToRow({ ...album, specialTags: album.specialTags || [] }),
        user_id: user.id,
        rank
      })

      if (insertError) {
        console.error('Error adding to Most wanted:', insertError.message)
        return
      }
    }

    setAddedToMostWanted((current) => [...current, album.id])
  }

  if (loading) {
    return (
      <>
        <Header />
        <section className="px-10 pb-10"><p>Loading profile...</p></section>
      </>
    )
  }

  if (!profile) {
    return (
      <>
        <Header />
        <section className="px-10 pb-10"><p className="text-text-muted font-sans text-sm">User not found.</p></section>
      </>
    )
  }

  const realAlbums = albums.filter(Boolean)
  const artistCounts = countByField(realAlbums, (a) => a.artist)
  const genreCounts = countByField(realAlbums, (a) => a.genre)
  const topArtist = Object.entries(artistCounts).sort((a, b) => b[1] - a[1])[0]
  const topGenre = Object.entries(genreCounts).sort((a, b) => b[1] - a[1])[0]

  const dupCounts = {}
  for (const a of realAlbums) {
    const key = fuzzyMatchKey(a)
    if (!dupCounts[key]) dupCounts[key] = { count: 0, title: a.title, artist: a.artist }
    dupCounts[key].count += 1
  }
  const topDuplicate = Object.values(dupCounts).sort((a, b) => b.count - a.count)[0]

  const existingTitles = [...new Set(realAlbums.map((a) => a.title))]
  const existingArtists = [...new Set(realAlbums.map((a) => a.artist))]
  const existingLabels = [...new Set(realAlbums.map((a) => a.label).filter(Boolean))]
  const existingPressingCountries = [...new Set(realAlbums.map((a) => a.pressingCountry).filter(Boolean))]

  // The 15 rarest albums lead the shelf; everything else sits below them and
  // is what search / sort / genre act on. Scored albums come first by rank;
  // if fewer than 15 are scored, the open slots fill with unscored albums
  // (newest first) so a small collection isn't split across two sections.
  const SHELF_TOP_N = 15
  const scoredTop = realAlbums
    .filter((a) => a.rarityRank)
    .sort((a, b) => a.rarityRank - b.rarityRank)
    .slice(0, SHELF_TOP_N)
  const unscoredFill = realAlbums
    .filter((a) => !a.rarityRank)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, SHELF_TOP_N - scoredTop.length)
  const topRarest = [...scoredTop, ...unscoredFill]
  const topRarestIds = new Set(topRarest.map((a) => a.id))
  const restOfShelf = realAlbums.filter((a) => !topRarestIds.has(a.id))

  const normalizedSearch = collectionSearch.trim().toLowerCase()
  const shelfGenres = [...new Set(realAlbums.map((a) => a.genre).filter(Boolean))].sort()
  // The year a copy was pressed. Adding an album from a Discogs listing stores that listing's
  // year as the album year, so when no separate pressing year is set the album year stands in.
  const pressYear = (a) => Number(a.pressingYear) || Number(a.year) || 0
  const sorters = {
    recent: (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
    rarity: (a, b) => (a.rarityRank || Infinity) - (b.rarityRank || Infinity),
    title: (a, b) => (a.title || '').localeCompare(b.title || ''),
    artist: (a, b) => (a.artist || '').localeCompare(b.artist || ''),
    year: (a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999),
    // Albums without a confirmed pressing year always sort to the end.
    pressingOld: (a, b) => (pressYear(a) || 9999) - (pressYear(b) || 9999),
    pressingNew: (a, b) => (pressYear(b) || -1) - (pressYear(a) || -1)
  }
  const shelfPressingYears = [...new Set(realAlbums.map(pressYear).filter(Boolean))].sort((a, b) => a - b)
  const hasUnconfirmedYear = realAlbums.some((a) => !pressYear(a))
  const shelfTags = [...new Set(realAlbums.flatMap((a) => a.specialTags || []))].sort((a, b) => a.localeCompare(b))
  // Sorting by pressing year groups the whole shelf under year headings, so it starts from
  // every album (the rarest-15 strip is only a highlight, not a separate shelf).
  const groupByYear = shelfSort === 'pressingOld' || shelfSort === 'pressingNew'
  // Albums whose exact pressing has not been matched yet (own shelf only; wishlist items are not on it).
  const needsId = (a) => a.isInCollection !== false && a.pressingStatus !== 'confirmed' && a.pressingStatus !== 'verified'
  const needsIdCount = realAlbums.filter(needsId).length
  // One number for "how many albums" everywhere on the shelf: albums you own, wishlist items excluded.
  const ownedCount = realAlbums.filter((a) => a.isInCollection !== false).length
  const filtersActive = !!(genreFilter || tagFilter || pressingYearFilter || normalizedSearch || needsIdOnly)
  // The rarest-15 row is the opening of the shelf; any search, filter or grouping shows plain results across everything.
  const showStrip = !filtersActive && !groupByYear
  const visibleRest = (groupByYear || filtersActive ? realAlbums : restOfShelf)
    .filter((a) => !needsIdOnly || needsId(a))
    .filter((a) => !genreFilter || a.genre === genreFilter)
    .filter((a) => !tagFilter || (a.specialTags || []).includes(tagFilter))
    .filter((a) => !pressingYearFilter || (pressingYearFilter === 'unknown' ? !pressYear(a) : String(pressYear(a)) === pressingYearFilter))
    .filter((a) => {
      if (!normalizedSearch) return true
      const haystack = [a.title, a.artist, a.label, a.catalogNumber, a.pressingCountry, pressYear(a) || '', a.edition, ...(a.specialTags || [])].filter(Boolean).join(' ').toLowerCase()
      return haystack.includes(normalizedSearch)
    })
    .sort(sorters[shelfSort] || sorters.recent)

  // Bulk edit helpers. Only owned albums can be picked (wishlist items are not on the shelf).
  const pickable = (a) => a && a.isInCollection !== false
  const selectedAlbums = realAlbums.filter((a) => selectedIds.has(a.id) && pickable(a))
  const albumForm = (
    <AddAlbumForm
      onAddAlbum={async (album) => { const result = await handleAddAlbum(album); if (result?.ok !== false) setShowAddAlbum(false); return result }}
      onUpdateAlbum={(album) => { handleUpdateAlbum(album); setShowAddAlbum(false) }}
      editingAlbum={editingAlbum}
      onCancelEdit={() => { setQueue(null); setEditingAlbum(null); setShowAddAlbum(false) }}
      existingTitles={existingTitles}
      existingArtists={existingArtists}
      existingLabels={existingLabels}
      existingPressingCountries={existingPressingCountries}
      existingAlbums={realAlbums.filter((a) => a.isInCollection !== false)}
    />
  )

  const shownForSelectAll = [...(filtersActive || groupByYear ? [] : topRarest), ...visibleRest].filter(pickable)

  function toggleSelect(album) {
    if (!album || !pickable(album)) return
    setSelectedIds((cur) => {
      const next = new Set(cur)
      if (next.has(album.id)) next.delete(album.id); else next.add(album.id)
      return next
    })
  }
  function startSelecting() {
    setSelectMode(true)
    setSelectedAlbum(null)
    setBulkResult(null)
    setShelfView('grid')
  }
  function stopSelecting() {
    setSelectMode(false)
    setSelectedIds(new Set())
    setBulkOpen(false)
  }
  function handleBulkApplied({ count, patches, undo }) {
    const withChanges = albums.map((a) => (a && patches.has(a.id) ? { ...a, ...patches.get(a.id) } : a))
    setAlbums(withChanges)
    refreshRarity(withChanges)
    setCratesReloadKey((k) => k + 1)
    setBulkOpen(false)
    setSelectMode(false)
    setSelectedIds(new Set())
    setBulkResult({ message: `Updated ${count} album${count === 1 ? '' : 's'}`, undo })
  }
  async function handleBulkUndo() {
    if (!bulkResult) return
    setBulkUndoing(true)
    if (bulkResult.listingUndo) {
      await undoBulkList(bulkResult.listingUndo)
      setBulkUndoing(false)
      setBulkResult(null)
      return
    }
    const restored = await undoBulkEdit(bulkResult.undo, user.id)
    const reverted = albums.map((a) => (a && restored.has(a.id) ? { ...a, ...restored.get(a.id) } : a))
    setAlbums(reverted)
    refreshRarity(reverted)
    setCratesReloadKey((k) => k + 1)
    setBulkUndoing(false)
    setBulkResult(null)
  }

  // [{ key, label, albums }] oldest or newest first, albums with no pressing year last.
  const yearGroups = []
  if (groupByYear) {
    const byYear = new Map()
    visibleRest.forEach((a) => {
      const k = pressYear(a) ? String(pressYear(a)) : 'unknown'
      if (!byYear.has(k)) byYear.set(k, [])
      byYear.get(k).push(a)
    })
    const keys = [...byYear.keys()].filter((k) => k !== 'unknown').sort((x, y) => (shelfSort === 'pressingNew' ? y - x : x - y))
    if (byYear.has('unknown')) keys.push('unknown')
    keys.forEach((k) => yearGroups.push({
      key: k,
      label: k === 'unknown' ? 'Year not confirmed' : k,
      albums: byYear.get(k).sort((a, b) => (a.artist || '').localeCompare(b.artist || '') || (a.title || '').localeCompare(b.title || ''))
    }))
  }

  const name = displayNameFor(profile)
  const hasListings = realAlbums.some((a) => a.listing)

  // The other copies / pressings of the same album on this shelf (for "Compare side by side").
  function siblingsOf(album) {
    if (!album || album.isInCollection === false) return []
    const group = groupByAlbum(realAlbums.filter((a) => a.isInCollection !== false)).find((g) => g.items.some((i) => i.id === album.id))
    return group && group.items.length > 1 ? group.items : []
  }
  const selectedSiblings = siblingsOf(selectedAlbum)

  const stats = {
    albums: albums.length,
    rating: ratingInfo.count > 0 ? ratingInfo.average.toFixed(1) : null,
    following: followingCount,
    followers: followersCount
  }

  const sectionHeading = 'm-0 font-serif italic font-normal text-[28px] leading-tight'

  const aboutBody = (
    <div className="flex flex-col lg:flex-row gap-8 items-start">
      <div className="flex-1 min-w-0 flex flex-col gap-6 w-full">
        <GearSection
          userId={userId}
          isOwnProfile={isOwnProfile}
          profile={profile}
          onUpdated={(patch) => setProfile((current) => ({ ...current, ...patch }))}
        />
      </div>
      {isFollowing && (
        <div className="w-full lg:w-[360px] flex-none flex flex-col gap-2">
          {!isOwnProfile && <ComparisonPanel comparisonLoading={comparisonLoading} comparison={comparison} />}
          {realAlbums.length > 0 && (
            <ShelfStats
              realAlbums={realAlbums}
              topArtist={topArtist}
              topGenre={topGenre}
              topDuplicate={topDuplicate}
              userId={userId}
              isOwnProfile={isOwnProfile}
            />
          )}
          <div className="border-t border-border pt-4 mb-4">
            <RecommendedListenSection userId={userId} isOwnProfile={isOwnProfile} realAlbums={realAlbums} onOpenAlbum={setSelectedAlbum} />
          </div>
          <div className="border-t border-border pt-4">
            <FavoritesSection userId={userId} isOwnProfile={isOwnProfile} realAlbums={realAlbums} onOpenAlbum={setSelectedAlbum} compact />
          </div>
        </div>
      )}
    </div>
  )

  const listedAlbums = realAlbums.filter((a) => a.listing)
  const marketplaceBody = (
    <div className="flex flex-col gap-6 font-sans">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className={sectionHeading}>{isOwnProfile ? 'My marketplace' : `${name}'s marketplace`}</h2>
        <Link to={`/profile/${userId}/marketplace`} className="text-[13px] text-accent no-underline">Open the full page &rarr;</Link>
      </div>
      {isOwnProfile && <SellerDashboard sellerStatsLoading={sellerStatsLoading} sellerStats={sellerStats} />}
      {listedAlbums.length === 0 ? (
        <p className="text-sm text-text-muted m-0">
          {isOwnProfile ? 'Nothing is listed right now. List an album from your shelf and it will show up here.' : 'Nothing is listed right now.'}
        </p>
      ) : (
        <ShelfAlbumGrid
          onCompare={setCompareItems}
          albums={listedAlbums}
          isOwnProfile={false}
          onDelete={() => {}}
          onEdit={() => {}}
          onSelect={(album) => { setTab(null); setSelectedAlbum(album) }}
        />
      )}
      <div id="reviews" className="scroll-mt-4 border-t border-border pt-6"><ReviewsSection sellerId={userId} /></div>
    </div>
  )

  const homeBody = !isFollowing ? (
    <p className="text-text-muted font-sans text-sm mb-10">Follow {name} to see their shelf and marketplace.</p>
  ) : (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-8 items-start">
        {/* Most wanted beside Mini-crates. Visitors see Most wanted first so
            they can spot what they own that you want. */}
        <div className="basis-full min-w-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-x-8 gap-y-3.5 border-b border-border pb-6">
          <MostWantedBoard
            isOwnProfile={isOwnProfile}
            profileName={name}
            userId={userId}
            wishlist={wishlist}
            managing={managingWishlist}
            onToggleManaging={(forceOpen) => setManagingWishlist(forceOpen === true ? true : !managingWishlist)}
          />
          <MiniCratesPreview
            userId={userId}
            isOwnProfile={isOwnProfile}
            onViewAll={openCrates}
            onOpenAlbum={(albumId) => setSelectedAlbum(realAlbums.find((a) => a.id === albumId) || null)}
            reloadKey={cratesReloadKey}
          />
        </div>


        <div id="shelf" className="flex-1 basis-[560px] min-w-0 flex flex-col gap-6 scroll-mt-4">
          {isOwnProfile && (
            <WelcomeChecklist userId={user.id} albumCount={realAlbums.length} activeListingsCount={sellerStats?.activeListings} />
          )}

          <div className="flex items-baseline gap-3 flex-wrap">
            <h2 className={sectionHeading}>{isOwnProfile ? 'Your shelf' : `${name}'s shelf`}</h2>
            <span className="text-[13px] text-text-muted">
              {filtersActive ? `${visibleRest.length} of ${ownedCount} albums` : `${ownedCount} album${ownedCount === 1 ? '' : 's'}`}
            </span>
          </div>

          <ShelfToolbar
            search={collectionSearch}
            setSearch={setCollectionSearch}
            sort={shelfSort}
            setSort={setShelfSort}
            genre={genreFilter}
            setGenre={setGenreFilter}
            genres={shelfGenres}
            pressingYear={pressingYearFilter}
            setPressingYear={setPressingYearFilter}
            pressingYears={shelfPressingYears}
            hasUnconfirmedYear={hasUnconfirmedYear}
            tag={tagFilter}
            setTag={setTagFilter}
            tags={shelfTags}
            shelfView={shelfView}
            setShelfView={setShelfView}
            isOwnProfile={isOwnProfile}
            disabled={realAlbums.length === 0}
            onAddOne={() => setShowAddAlbum(true)}
            onScan={() => setShowScanCrateModal(true)}
            onImport={() => setShowImportModal(true)}
            onExport={handleExportShelf}
            selectMode={selectMode}
            onToggleSelect={() => (selectMode ? stopSelecting() : startSelecting())}
            needsIdCount={needsIdCount}
            needsIdOnly={needsIdOnly}
            onToggleNeedsId={() => setNeedsIdOnly((v) => !v)}
          />

          {isOwnProfile && showAddAlbum && !editingAlbum && (
            <div className="pb-4 border-b border-border">
              {albumForm}
            </div>
          )}

          {isOwnProfile && !editingAlbum && !selectMode && (needsIdCount > 0 || queueResult) && (
            <div className="flex items-center justify-between gap-3 flex-wrap bg-surface border border-border rounded px-4 py-3 font-sans text-sm">
              <span className="text-text">
                {queueResult
                  ? `${queueResult.stopped ? 'Stopped' : 'Finished'}: ${queueResult.saved} identified, ${queueResult.skipped} skipped.${needsIdCount > 0 ? ` ${needsIdCount} still need a pressing ID.` : ' Every album on your shelf has an exact pressing now.'}`
                  : `${needsIdCount} album${needsIdCount === 1 ? '' : 's'} on your shelf ${needsIdCount === 1 ? "doesn't" : "don't"} have an exact pressing yet.`}
              </span>
              <span className="flex items-center gap-3">
                {needsIdCount > 0 && (
                  <button type="button" onClick={startIdentifyQueue} className="bg-accent text-bg border-0 rounded px-3 py-1.5 text-[13px] cursor-pointer">
                    {queueResult ? 'Keep going' : 'Identify them one by one'}
                  </button>
                )}
                {queueResult && <button type="button" onClick={() => setQueueResult(null)} aria-label="Dismiss" className="bg-transparent border-0 text-text-muted text-lg cursor-pointer">&times;</button>}
              </span>
            </div>
          )}

          {showStrip && topRarest.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="m-0 font-mono text-[10px] tracking-wider uppercase text-text-muted">
                {topRarest.length === SHELF_TOP_N ? 'Rarest 15' : `Rarest ${topRarest.length}`}
                <span className="normal-case tracking-normal"> &middot; the best of {isOwnProfile ? 'your' : `${name}'s`} shelf</span>
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                {topRarest.map((a, i) => (
                  // A wrapper, not the button itself, so the edit and delete buttons are not nested inside another button.
                  <div key={a.id} className="relative aspect-square">
                    <button
                      onClick={() => (selectMode ? toggleSelect(a) : setSelectedAlbum(a))}
                      title={`${a.title} — ${a.artist}`}
                      className={`relative w-full h-full bg-border bg-cover bg-center p-0 cursor-pointer ${i === 0 ? 'border-2 border-accent' : 'border border-border'} ${selectMode && selectedIds.has(a.id) ? 'outline outline-[3px] outline-accent -outline-offset-[3px]' : ''}`}
                      style={{ backgroundImage: a.imageUrl ? `url(${a.imageUrl})` : undefined }}
                    >
                      {a.rarityRank ? (
                        <span className="absolute top-1.5 left-1.5 bg-accent text-bg font-mono text-[10px] px-1.5 py-0.5">#{i + 1}</span>
                      ) : (
                        <span title="Rarity score pending" className="absolute top-1.5 left-1.5 bg-text-muted text-bg font-mono text-[10px] px-1.5 py-0.5">New</span>
                      )}
                    </button>
                    {selectMode && (
                      <span
                        aria-hidden
                        className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full border-2 flex items-center justify-center text-sm font-bold pointer-events-none ${selectedIds.has(a.id) ? 'bg-accent border-accent text-bg' : 'bg-black/50 border-white text-transparent'}`}
                      >
                        {'\u2713'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
          </div>
          )}

          {showStrip && topRarest.length > 0 && restOfShelf.length > 0 && (
            <p className="m-0 font-mono text-[10px] tracking-wider uppercase text-text-muted">Everything else &middot; {restOfShelf.length}</p>
          )}

          {realAlbums.length === 0 ? (
            <ShelfEmptyState
              isOwnProfile={isOwnProfile}
              onAddOne={() => setShowAddAlbum(true)}
              onScan={() => setShowScanCrateModal(true)}
              onImport={() => setShowImportModal(true)}
            />
          ) : visibleRest.length === 0 ? (
            <p className="text-text-muted font-sans text-sm m-0">
              {restOfShelf.length === 0 && !filtersActive ? '' : 'No albums match.'}
            </p>
          ) : groupByYear ? (
            <div className="flex flex-col gap-8">
              {yearGroups.map((g) => (
                <section key={g.key} className="flex flex-col gap-3">
                  <h3 className="m-0 flex items-baseline gap-2 border-b border-border pb-1 font-serif text-xl text-text">
                    {g.label}
                    <span className="font-sans text-xs font-normal text-text-muted">{g.albums.length} {g.albums.length === 1 ? 'album' : 'albums'}</span>
                  </h3>
                  {shelfView === 'wall' ? (
                    <ShelfWallView albums={g.albums} onSelectAlbum={setSelectedAlbum} isOwnProfile={isOwnProfile} />
                  ) : shelfView === 'crates' ? (
                    <ShelfCrateGridView albums={g.albums} onSelectAlbum={setSelectedAlbum} />
                  ) : (
                    <ShelfAlbumGrid
                      onCompare={setCompareItems}
                      albums={g.albums}
                      stackPressings={false}
                      isOwnProfile={isOwnProfile}
                      onDelete={handleDeleteAlbum}
                      onEdit={startEditAlbum}
                      onSelect={setSelectedAlbum}
                      selectMode={selectMode}
                      selectedIds={selectedIds}
                      onToggle={toggleSelect}
                    />
                  )}
                </section>
              ))}
            </div>
          ) : shelfView === 'wall' ? (
            <ShelfWallView albums={visibleRest} onSelectAlbum={setSelectedAlbum} isOwnProfile={isOwnProfile} />
          ) : shelfView === 'crates' ? (
            <ShelfCrateGridView albums={visibleRest} onSelectAlbum={setSelectedAlbum} />
          ) : (
            <ShelfAlbumGrid
              onCompare={setCompareItems}
              albums={visibleRest}
              isOwnProfile={isOwnProfile}
              onDelete={handleDeleteAlbum}
              onEdit={startEditAlbum}
              onSelect={setSelectedAlbum}
              selectMode={selectMode}
              selectedIds={selectedIds}
              onToggle={toggleSelect}
            />
          )}

          {isOwnProfile && selectMode && (
            <BulkBar
              count={selectedAlbums.length}
              shownCount={shownForSelectAll.length}
              onSelectAll={() => setSelectedIds(new Set(shownForSelectAll.map((a) => a.id)))}
              onClear={() => setSelectedIds(new Set())}
              onEdit={() => setBulkOpen(true)}
              onList={() => setBulkListOpen(true)}
              onDelete={handleBulkDelete}
              onDone={stopSelecting}
            />
          )}
          {isOwnProfile && bulkOpen && selectedAlbums.length > 0 && (
            <BulkEditModal
              albums={selectedAlbums}
              userId={user.id}
              onClose={() => setBulkOpen(false)}
              onApplied={handleBulkApplied}
            />
          )}
          {isOwnProfile && bulkListOpen && selectedAlbums.length > 0 && (
            <BulkListModal albums={selectedAlbums} userId={user.id} onClose={() => setBulkListOpen(false)} onListed={handleBulkListed} />
          )}
          {isOwnProfile && pendingDelete && (
            <BulkToast message={pendingDelete.count > 1 ? `Deleted ${pendingDelete.count} albums` : `Deleted \u201c${pendingDelete.title}\u201d`} onUndo={undoDelete} onDismiss={commitPendingDelete} busy={false} />
          )}
          {isOwnProfile && bulkResult && !pendingDelete && !bulkOpen && !selectMode && (
            <BulkToast message={bulkResult.message} onUndo={handleBulkUndo} onDismiss={() => setBulkResult(null)} busy={bulkUndoing} />
          )}
        </div>

        {/* Reserved detail column — lg+ only; sticky, so the record you
            picked stays in view while the shelf scrolls. Below lg the
            SidePanel overlay below takes over. */}
        <div className="hidden lg:block lg:w-[360px] flex-none self-start sticky top-4">
          <ShelfDetailPanel
            album={selectedAlbum}
            siblingCount={selectedSiblings.length}
            onCompare={() => setCompareItems(selectedSiblings)}
            onClose={() => setSelectedAlbum(null)}
            isOwnAlbum={isOwnProfile}
            onEdit={startEditAlbum}
            onMoveToCrate={openCrates}
            onDelete={handleDeleteAlbum}
            onAddToMostWanted={handleAddToMyMostWanted}
            addedToMostWanted={!!selectedAlbum && addedToMostWanted.includes(selectedAlbum.id)}
          />
        </div>
      </div>
    </div>
  )

  const tabBody = {
    about: aboutBody,
    marketplace: marketplaceBody,
    activity: <ActivityStrip />,
    crates: (
      <CrateSection userId={userId} isOwnProfile={isOwnProfile} realAlbums={realAlbums} onOpenAlbum={(a) => { setTab(null); setSelectedAlbum(a) }} />
    )
  }[tab]

  return (
    <>
      <Header />

      <div className="max-w-[1200px] w-full mx-auto px-5 lg:px-10 pt-8 pb-16 flex flex-col gap-6 overflow-x-clip">
        <ProfileBanner
          profile={profile}
          avatarPreviewUrl={editor.avatarPreviewUrl}
          isOwnProfile={isOwnProfile}
          isFollowing={isFollowing}
          userId={userId}
          editingProfile={editor.editingProfile}
          onEditProfile={() => editor.setEditingProfile(true)}
          onFollowChange={handleFollowChange}
          onOpenReviews={openReviews}
          comparison={comparison}
          onToggleCompare={() => setShowComparison((v) => !v)}
          stats={stats}
          nowSpinning={(
            <NowSpinningStrip
              userId={userId}
              isOwnProfile={isOwnProfile}
              realAlbums={realAlbums}
              albumId={profile?.now_spinning_album_id}
              onUpdated={(patch) => setProfile((current) => ({ ...current, ...patch }))}
              onOpenAlbum={setSelectedAlbum}
            />
          )}
        />

        {isOwnProfile && editor.editingProfile && <ProfileEditForm editor={editor} />}

        {!isOwnProfile && showComparison && (
          <ComparisonPanel comparisonLoading={comparisonLoading} comparison={comparison} />
        )}

        <ProfileTabs
          active={tab === 'crates' ? null : tab}
          onChange={changeTab}
          isOwnProfile={isOwnProfile}
          hasMarketplace={isFollowing && (isOwnProfile || hasListings)}
        />

        {tab === null ? homeBody : (
          <div className="flex flex-col gap-4">
            <button onClick={leaveTab} className="self-start text-[13px] text-accent bg-transparent border-0 p-0 cursor-pointer">← Back to the shelf</button>
            {tabBody}
          </div>
        )}
      </div>

      {/* Narrow-screen fallback for the shelf's selected album — at lg+ the
          sticky panel above already handles it, so this renders nothing. */}
      {isOwnProfile && editingAlbum && (
        <SidePanel onClose={() => { setQueue(null); setEditingAlbum(null); setShowAddAlbum(false) }} width={520} dismissible={false}>
          <div className="p-5 pt-12">
            <p className="m-0 mb-3 font-mono text-[10px] tracking-wider uppercase text-text-muted">{queue ? 'Identify pressings' : 'Edit album'}</p>
            {queue && (
              <div ref={queueBarRef} className="mb-4 border border-accent bg-bg rounded p-3 font-sans">
                <div className="flex items-center justify-between gap-2">
                  <p className="m-0 text-[13px] font-semibold text-text">{queue.index + 1} of {queue.ids.length}</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => advanceQueue(albums, 'skipped')} className="text-[12px] border border-border-strong bg-surface text-text rounded px-2.5 py-1 cursor-pointer">Skip</button>
                    <button type="button" onClick={stopQueue} className="text-[12px] border border-border bg-transparent text-text-muted rounded px-2.5 py-1 cursor-pointer">Stop</button>
                  </div>
                </div>
                <div className="h-1 bg-border rounded mt-2"><div className="h-1 bg-accent rounded" style={{ width: `${(queue.index / queue.ids.length) * 100}%` }} /></div>
                <p className="m-0 mt-2 text-[12px] text-text-muted">Choose the pressing that matches your copy, then press Save changes and the next album opens. A photo of the runout (the etching by the label) is the surest match. If you can&rsquo;t tell, press Skip; it stays on your Needs pressing ID list.</p>
              </div>
            )}
            {albumForm}
          </div>
        </SidePanel>
      )}

      {selectedAlbum && !editingAlbum && (
        <SidePanel onClose={() => setSelectedAlbum(null)} width={480} overlayOnly>
          {selectedSiblings.length > 1 && (
            <div className="px-5 pt-3 font-sans">
              <button onClick={() => setCompareItems(selectedSiblings)} className="min-h-10 w-full bg-surface text-text border border-border-strong text-sm cursor-pointer hover:border-accent hover:text-accent">
                Compare {selectedSiblings.length === 2 ? 'both' : `all ${selectedSiblings.length}`} copies side by side
              </button>
            </div>
          )}
          <AlbumDetailContent
            key={selectedAlbum.id}
            album={selectedAlbum}
            isOwnAlbum={isOwnProfile}
            onIdentify={isOwnProfile ? () => { startEditAlbum(selectedAlbum, { identify: true }); setSelectedAlbum(null) } : null}
            onEdit={isOwnProfile ? (a, opts) => { startEditAlbum(a, opts); setSelectedAlbum(null) } : null}
            onMoveToCrate={isOwnProfile ? () => { setSelectedAlbum(null); openCrates() } : null}
            onDelete={isOwnProfile ? (id, opts) => { setSelectedAlbum(null); handleDeleteAlbum(id, opts) } : null}
          />
        </SidePanel>
      )}

      {compareItems && (
        <CopyCompare
          items={compareItems}
          isOwn={isOwnProfile}
          onClose={() => setCompareItems(null)}
          onOpen={(a) => { setCompareItems(null); setSelectedAlbum(a) }}
        />
      )}

      {wishlist.selectedWishlistItem && (
        <AlbumModal album={wishlist.selectedWishlistItem} onClose={() => wishlist.setSelectedWishlistItem(null)} />
      )}

      {showImportModal && (
        <ImportCsvModal onImport={handleImportAlbums} onUpdate={handleUpdateFromCsv} onListingsCreated={fetchAlbums} onClose={() => setShowImportModal(false)} />
      )}

      {showScanCrateModal && (
        <ScanCrateModal
          onClose={() => setShowScanCrateModal(false)}
          onImport={handleImportAlbums}
          existingAlbums={realAlbums}
        />
      )}
    </>
  )
}

export default ProfilePage
