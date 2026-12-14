import { Link } from 'react-router-dom'

// A one-line summary. Fulfilling orders and answering trade offers happens on the Orders page,
// so this links there instead of repeating it.
function SellerDashboard({ sellerStatsLoading, sellerStats }) {
  if (sellerStatsLoading || !sellerStats) return null
  const parts = [
    `${sellerStats.activeListings} listed`,
    `${sellerStats.pendingOffers} trade offer${sellerStats.pendingOffers === 1 ? '' : 's'} waiting`,
    `${sellerStats.salesThisMonth} sold this month`
  ]
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap bg-surface border border-border rounded px-4 py-3 font-sans text-sm">
      <span className={sellerStats.pendingOffers > 0 ? 'text-text' : 'text-text-muted'}>{parts.join(' · ')}</span>
      <Link to="/orders" className="text-accent no-underline text-[13px]">Manage orders &rarr;</Link>
    </div>
  )
}

export default SellerDashboard
