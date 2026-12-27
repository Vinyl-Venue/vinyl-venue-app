import { Link } from 'react-router-dom'
import { useWantState } from '../wantStore'

// About, My marketplace and (own profile only) the Want list link, which opens its own page.
// About and My marketplace (or "Their marketplace", which also holds seller reviews)
// switch what the page body shows. Nothing is highlighted on the profile home.
// The people-you-follow feed is not a tab here: it has its own "Feed" page in the main navigation.
function ProfileTabs({ active, onChange, isOwnProfile, hasMarketplace }) {
  const { items: wants, loaded: wantsLoaded } = useWantState()
  const tabClass = (on) =>
    `flex items-center min-h-11 px-[18px] text-sm no-underline bg-transparent border-0 border-b-2 -mb-px cursor-pointer ${
      on ? 'text-text font-semibold border-b-accent' : 'text-text-muted border-b-transparent hover:text-text'
    }`
  return (
    <div className="flex flex-wrap gap-1 border-b border-border font-sans">
      <button onClick={() => onChange(active === 'about' ? null : 'about')} className={tabClass(active === 'about')}>About</button>
      {hasMarketplace && (
        <button onClick={() => onChange(active === 'marketplace' ? null : 'marketplace')} className={tabClass(active === 'marketplace')}>
          {isOwnProfile ? 'My marketplace' : 'Their marketplace'}
        </button>
      )}
      {isOwnProfile && (
        <Link to="/want-list" className={tabClass(false)}>
          Want list{wantsLoaded && wants.length > 0 ? <span className="ml-1.5 font-mono text-[11px] text-text-faint">{wants.length}</span> : null}
        </Link>
      )}
    </div>
  )
}

export default ProfileTabs
