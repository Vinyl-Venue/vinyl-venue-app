import { Link, useParams } from 'react-router-dom'
import Header from './Header'
import { useAuth } from './AuthContext'
import { useBlocks } from './useBlocks'

// Wraps profile pages: if either person has blocked the other, the page is not shown.
// The person who did the blocking gets an Unblock button; the other side just sees "not available".
function BlockGate({ children }) {
  const { userId } = useParams()
  const { user } = useAuth()
  const { hidden, mine, loaded, unblock } = useBlocks()

  if (!loaded) return null
  if (!userId || userId === user?.id || !hidden.has(userId)) return children

  const iBlockedThem = mine.some((b) => b.blocked_id === userId)
  return (
    <div className="min-h-screen bg-bg text-text pb-24 lg:pb-0">
      <Header />
      <main className="max-w-[560px] mx-auto px-5 py-16 font-sans text-center">
        <h1 className="m-0 mb-3 font-serif italic font-normal text-3xl">This profile isn't available</h1>
        {iBlockedThem ? (
          <>
            <p className="text-text-muted mt-0 mb-5">You blocked this collector. You don't see each other's listings, and neither of you can message or follow the other.</p>
            <button onClick={() => unblock(userId)} className="min-h-11 px-5 bg-text text-bg border-0 text-sm cursor-pointer">Unblock</button>
          </>
        ) : (
          <p className="text-text-muted mt-0 mb-5">You can't view this page.</p>
        )}
        <div className="mt-6"><Link to="/home" className="text-accent text-sm">Back to home</Link></div>
      </main>
    </div>
  )
}

export default BlockGate
