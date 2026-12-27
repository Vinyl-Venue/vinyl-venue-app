import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'

// Live, public totals for the whole venue. Read-only counts (no names, no
// per-user data) from the platform_counts() function, so it is safe to show
// on the signed-out landing page too. The "+N this week" line is what makes
// the numbers feel alive: it only appears when there was real activity.
const STATS = [
  { key: 'collectors', label: 'Collectors', weekKey: 'collectors_7d' },
  { key: 'records', label: 'Records', weekKey: 'records_7d' },
  { key: 'listings', label: 'For sale or trade' },
  { key: 'wanted', label: 'On want lists' }
]

function PlatformCounters({ className = '' }) {
  const [counts, setCounts] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error } = await supabase.rpc('platform_counts')
      if (error || !data) {
        if (error) console.error('Error loading platform counts:', error.message)
        return
      }
      if (!cancelled) setCounts(data)
    }
    load()
    return () => { cancelled = true }
  }, [])

  // Nothing to show until the numbers arrive; no flash of zeros.
  if (!counts) return null

  return (
    <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-sans ${className}`}>
      {STATS.map((s) => {
        const week = s.weekKey ? Number(counts[s.weekKey] || 0) : 0
        return (
          <div key={s.key} className="bg-surface border border-border rounded px-3 py-2.5 text-center">
            <div className="font-serif italic text-2xl text-text leading-tight">
              {Number(counts[s.key] || 0).toLocaleString()}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-text-faint mt-0.5">{s.label}</div>
            {week > 0 && <div className="text-[11px] text-accent mt-1">+{week.toLocaleString()} this week</div>}
          </div>
        )
      })}
    </div>
  )
}

export default PlatformCounters
