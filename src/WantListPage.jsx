import { Link } from 'react-router-dom'
import Header from './Header'
import { useAuth } from './AuthContext'
import WantListSection from './profile/WantListSection'

// Your whole Want list on its own page: private, unlimited, with the same views as your shelf.
// The profile only carries a short card that links here.
function WantListPage() {
  const { user } = useAuth()
  return (
    <div className="min-h-screen bg-bg text-text">
      <Header />
      <main className="max-w-[1100px] mx-auto px-5 lg:px-10 py-6 pb-24 lg:pb-10">
        <Link to={`/profile/${user.id}`} className="text-xs text-text-muted no-underline hover:underline">
          &larr; Back to profile
        </Link>
        <div className="mt-2">
          <WantListSection userId={user.id} alwaysOpen />
        </div>
      </main>
    </div>
  )
}

export default WantListPage
