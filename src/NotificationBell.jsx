import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './supabaseClient'
import { useAuth } from './AuthContext'

const TYPE_ICONS = {
  wishlist_match: '💿',
  event_response: '🎧',
  want_match: '🎯',
  want_expiring: '⏳',
  want_expired: '⌛',
  milestone: '🎉',
  auction_won: '🏆',
  auction_ended_sold: '💰',
  auction_ended_no_bids: '❌',
  auction_ending_soon: '⏳',
  auction_outbid: '📉',
  order_placed: '💵',
  order_cancelled: '↩️',
  trade_offer_received: '🔄',
  trade_offer_accepted: '✅',
  trade_offer_declined: '✋'
}

function timeAgo(iso) {
  if (!iso) return ''
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function NotificationBell() {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [toast, setToast] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function init() {
      // Same race as MessagesLink: right after sign-in, this can mount
      // and fire before the Supabase client has actually finished
      // attaching the new session to outgoing requests, producing a
      // 401 on the very first fetch. Waiting on getSession() resolving
      // first guarantees the client is actually ready.
      await supabase.auth.getSession()
      if (!cancelled) fetchNotifications()
    }

    init()

    const channel = supabase
      .channel('notifications-changes')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        () => fetchNotifications()
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [])

  async function fetchNotifications() {
    const { data, error } = await supabase
      .from('notifications')
      .select('*, profiles!notifications_from_user_id_fkey(display_name)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20)

    if (error) {
      console.error('Error fetching notifications:', error.message)
      return
    }

    const rows = data || []

    // Milestones ("50 records on your shelf") are celebrated once as a toast
    // and then filed away as read. The bell is kept for things that need you.
    const freshMilestones = rows.filter((n) => n.type === 'milestone' && !n.is_read)
    if (freshMilestones.length > 0) {
      const extra = freshMilestones.length - 1
      setToast(`🎉 ${displayText(freshMilestones[0])}${extra > 0 ? ` (+${extra} more)` : ''}`)
      setTimeout(() => setToast(null), 7000)
      supabase
        .from('notifications')
        .update({ is_read: true })
        .in('id', freshMilestones.map((n) => n.id))
        .then(() => {})
      for (const n of freshMilestones) n.is_read = true
    }

    setNotifications(rows)
  }

  async function markAllRead() {
    const ids = notifications.filter((n) => !n.is_read).map((n) => n.id)
    if (ids.length === 0) return
    await supabase.from('notifications').update({ is_read: true }).in('id', ids)
    setNotifications(notifications.map((n) => ({ ...n, is_read: true })))
  }

  async function markAsRead(notificationId) {
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)

    setNotifications(
      notifications.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n))
    )
  }

  // Milestones live in the toast, not the bell.
  const actionable = notifications.filter((n) => n.type !== 'milestone')
  const unreadCount = actionable.filter((n) => !n.is_read).length

  // Older wishlist-match rows predate the generic `message` column, so this
  // reconstructs the same text those rows always showed.
  function displayText(n) {
    if (n.message) return n.message
    return `${n.profiles?.display_name || 'Someone'} added ${n.album_title} by ${n.album_artist} — on your Most Wanted list!`
  }

  function NotificationRow({ n }) {
    const icon = TYPE_ICONS[n.type] || '💿'
    const rowClass = `block px-4 py-3 border-b border-border font-sans text-sm no-underline text-text hover:bg-bg ${
      n.is_read ? 'opacity-60' : ''
    }`
    const content = (
      <>
        <span className="mr-1.5">{icon}</span>
        {displayText(n)}
        <span className="block text-xs text-text-muted mt-0.5">{timeAgo(n.created_at)}</span>
      </>
    )

    // Only auction_ending_soon points at a listing that's still active and
    // therefore still visible on the seller's marketplace page — the ended
    // states (won/sold/no bids) reference a listing that's no longer active
    // and won't render there, so those stay plain, non-clickable text.
    // auction_ending_soon and auction_outbid both point at listings that are
    // still active, so both are safe to deep-link to the seller's marketplace.
    // A copy matching one of your Most Wanted requests was listed. It was active when the
    // notification was sent, so it deep-links to the seller's marketplace like the auction ones.
    if ((n.type === 'auction_ending_soon' || n.type === 'auction_outbid' || n.type === 'want_match') && n.listing_id) {
      return (
        <Link
          to={`/profile/${n.from_user_id}/marketplace?listing=${n.listing_id}`}
          onClick={() => markAsRead(n.id)}
          className={rowClass}
        >
          {content}
        </Link>
      )
    }

    // A guest answered (or updated) an event request: open that event's dashboard.
    if (n.type === 'event_response' && n.event_id) {
      return (
        <Link
          to={`/events/${n.event_id}`}
          onClick={() => markAsRead(n.id)}
          className={rowClass}
        >
          {content}
        </Link>
      )
    }

    // Trade offer notifications all point to the same review page now
    // that it exists — received offers land on the "Received" tab
    // (where they can act on it), accepted/declined land on "Sent"
    // (where the offerer sees the outcome and, if accepted, the
    // shelf-add prompt for what they just received).
    if (n.type === 'trade_offer_received' || n.type === 'trade_offer_accepted' || n.type === 'trade_offer_declined') {
      return (
        <Link
          to="/trade-offers"
          onClick={() => markAsRead(n.id)}
          className={rowClass}
        >
          {content}
        </Link>
      )
    }

    // A sale (or its cancellation) — both are seller-facing events, so
    // both land on the new Orders page rather than staying plain text
    // with nowhere to actually go.
    if (n.type === 'order_placed' || n.type === 'order_cancelled') {
      return (
        <Link
          to="/orders"
          onClick={() => markAsRead(n.id)}
          className={rowClass}
        >
          {content}
        </Link>
      )
    }

    // Alert reminders point back at your own profile, where My Most Wanted lives (from_user_id is you).
    // Milestones (first record, 10 records, first follower...) land on a profile too: your own,
    // or for a first follower, theirs (from_user_id is the new follower).
    if (!n.type || n.type === 'wishlist_match' || n.type === 'want_expiring' || n.type === 'want_expired' || n.type === 'milestone') {
      return (
        <Link
          to={`/profile/${n.from_user_id}`}
          onClick={() => markAsRead(n.id)}
          className={rowClass}
        >
          {content}
        </Link>
      )
    }

    return (
      <div onClick={() => markAsRead(n.id)} className={`${rowClass} cursor-pointer`}>
        {content}
      </div>
    )
  }

  return (
    <div className="relative">
      <button
        onClick={() => setShowDropdown(!showDropdown)}
        className="relative w-[30px] h-[30px] rounded-full bg-transparent border border-border text-text-muted flex items-center justify-center font-sans text-sm cursor-pointer hover:border-accent hover:text-accent"
      >
        🔔
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 bg-accent text-bg text-[0.65rem] font-bold rounded-full w-4 h-4 flex items-center justify-center">
            {unreadCount}
          </span>
        )}
      </button>

      {showDropdown && (
        <div className="absolute top-full right-0 mt-2 bg-surface border border-border rounded w-80 max-h-96 overflow-y-auto z-20">
          {actionable.length === 0 ? (
            <p className="text-text-muted font-sans text-sm p-4">You're all caught up.</p>
          ) : (
            <>
              {unreadCount > 0 && (
                <button
                  onClick={markAllRead}
                  className="block w-full text-right px-4 py-2 bg-transparent border-0 border-b border-border text-accent font-sans text-xs cursor-pointer"
                >
                  Mark all as read
                </button>
              )}
              {actionable.map((n) => <NotificationRow key={n.id} n={n} />)}
            </>
          )}
        </div>
      )}
      {toast && (
        <div
          role="status"
          onClick={() => setToast(null)}
          className="fixed left-1/2 -translate-x-1/2 bottom-24 lg:bottom-8 z-50 max-w-sm bg-text text-bg font-sans text-sm px-4 py-3 rounded shadow-lg cursor-pointer"
        >
          {toast}
        </div>
      )}
    </div>
  )
}

export default NotificationBell