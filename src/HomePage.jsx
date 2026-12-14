import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Header from './Header'
import ActivityStrip from './ActivityStrip'
import { useAuth } from './AuthContext'
import { supabase } from './supabaseClient'

// Where you land after signing in. Only what needs you: things waiting on you (each links to where
// you act on it), then the latest from the collectors you follow. Nothing here repeats another page;
// a row appears only when there is something to do.
function HomePage() {
  const { user } = useAuth()
  const [name, setName] = useState('')
  const [todo, setTodo] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const head = { count: 'exact', head: true }
      const [profile, needsId, offers, toShip, toPay] = await Promise.all([
        supabase.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
        supabase.from('albums').select('id', head).eq('user_id', user.id).neq('is_in_collection', false)
          .or('pressing_status.is.null,pressing_status.not.in.(confirmed,verified)'),
        supabase.from('trade_offers').select('id', head).eq('seller_id', user.id).eq('status', 'pending'),
        supabase.from('orders').select('id', head).eq('seller_id', user.id).eq('status', 'pending_payment'),
        supabase.from('orders').select('id', head).eq('buyer_id', user.id).eq('status', 'pending_payment')
      ])
      if (cancelled) return
      setName(profile.data?.display_name || '')
      setTodo({
        needsId: needsId.count || 0,
        offers: offers.count || 0,
        awaitingBuyer: toShip.count || 0,
        toPay: toPay.count || 0
      })
    }
    load()
    return () => { cancelled = true }
  }, [user.id])

  const rows = todo ? [
    todo.offers > 0 && { to: '/trade-offers', text: `${todo.offers} trade offer${todo.offers === 1 ? '' : 's'} waiting for your answer`, cta: 'Review' },
    todo.toPay > 0 && { to: '/purchases', text: `${todo.toPay} purchase${todo.toPay === 1 ? '' : 's'} waiting for your payment`, cta: 'Open' },
    todo.awaitingBuyer > 0 && { to: '/orders', text: `${todo.awaitingBuyer} sale${todo.awaitingBuyer === 1 ? '' : 's'} waiting on the buyer's payment`, cta: 'Open' },
    todo.needsId > 0 && { to: `/profile/${user.id}`, text: `${todo.needsId} album${todo.needsId === 1 ? '' : 's'} still need an exact pressing`, cta: 'Identify' }
  ].filter(Boolean) : []

  return (
    <div className="min-h-screen bg-bg text-text">
      <Header />
      <main className="max-w-[1100px] mx-auto px-5 lg:px-10 py-6 pb-24 lg:pb-10">
        <h1 className="m-0 mb-6 font-serif italic font-normal text-[34px] leading-tight text-text">
          {name ? `Welcome back, ${name}` : 'Welcome back'}
        </h1>

        {todo && (
          <section className="mb-8">
            {rows.length > 0 ? (
              <>
                <p className="m-0 mb-2 font-mono text-[10px] tracking-wider uppercase text-text-muted">Needs you</p>
                <div className="flex flex-col gap-2">
                  {rows.map((r) => (
                    <Link key={r.to + r.cta} to={r.to} className="flex items-center justify-between gap-3 bg-surface border border-border rounded px-4 py-3 no-underline text-text font-sans text-sm hover:border-accent">
                      <span>{r.text}</span>
                      <span className="text-accent text-[13px] flex-shrink-0">{r.cta} &rarr;</span>
                    </Link>
                  ))}
                </div>
              </>
            ) : (
              <p className="m-0 font-sans text-sm text-text-muted">You&rsquo;re all caught up.</p>
            )}
          </section>
        )}

        <ActivityStrip />

        <div className="flex flex-wrap gap-3 font-sans text-sm">
          <Link to={`/profile/${user.id}`} className="bg-surface border border-border-strong text-text rounded px-4 py-2 no-underline">Open my shelf</Link>
          <Link to="/marketplace" className="bg-surface border border-border-strong text-text rounded px-4 py-2 no-underline">Browse the marketplace</Link>
          <Link to="/discover" className="bg-surface border border-border-strong text-text rounded px-4 py-2 no-underline">Discover collectors</Link>
        </div>
      </main>
    </div>
  )
}

export default HomePage
