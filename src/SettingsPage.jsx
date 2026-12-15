import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './supabaseClient'
import { useAuth } from './AuthContext'
import Header from './Header'
import { downloadMyData } from './profile/exportMyData'

// Shown to people who can't get into the email they signed up with.
// Set this to a real inbox before launch; while empty, the help line points to the site owner.
const SUPPORT_EMAIL = ''

function Section({ title, children }) {
  return (
    <section className="border border-border rounded p-5 mb-5 bg-surface">
      <h3 className="m-0 mb-3 text-lg">{title}</h3>
      {children}
    </section>
  )
}

function SettingsPage() {
  const { user } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [nameMsg, setNameMsg] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [emailMsg, setEmailMsg] = useState('')
  const [emailErr, setEmailErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetMsg, setResetMsg] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportMsg, setExportMsg] = useState('')

  async function exportData() {
    setExporting(true)
    setExportMsg('')
    try {
      const r = await downloadMyData(user.id)
      setExportMsg(`Downloaded ${r.albums} album${r.albums === 1 ? '' : 's'} and your history, wishlist, listings and crates. Open the .csv files in Excel, Numbers or Google Sheets.`)
    } catch (e) {
      setExportMsg(`Could not build the download: ${e.message}`)
    }
    setExporting(false)
  }

  useEffect(() => {
    if (!user) return
    supabase
      .from('profiles')
      .select('display_name')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => setDisplayName(data?.display_name || ''))
  }, [user])

  async function saveName(e) {
    e.preventDefault()
    setNameMsg('')
    const name = displayName.trim()
    if (!name) {
      setNameMsg('Please enter a name.')
      return
    }
    const { error } = await supabase.from('profiles').update({ display_name: name }).eq('id', user.id)
    setNameMsg(error ? error.message : 'Saved.')
  }

  async function changeEmail(e) {
    e.preventDefault()
    setEmailMsg('')
    setEmailErr('')
    const next = newEmail.trim().toLowerCase()
    if (!next || next === (user.email || '').toLowerCase()) {
      setEmailErr('Enter a different email address.')
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/settings` })
    setBusy(false)
    if (error) {
      setEmailErr(/rate limit/i.test(error.message) ? 'Too many emails sent recently. Please try again in about an hour.' : error.message)
      return
    }
    setEmailMsg(`We sent a confirmation link to ${next}. Your sign-in email changes once you open it. Until then, keep using ${user.email}.`)
    setNewEmail('')
  }

  async function sendReset() {
    setResetMsg('')
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${window.location.origin}/reset-password`
    })
    setResetMsg(error ? error.message : `Reset link sent to ${user.email}.`)
  }

  const inputClass = 'bg-bg border border-border text-text px-3 py-2.5 rounded font-sans text-sm w-full max-w-sm'
  const btnClass = 'bg-accent text-bg border-0 px-4 py-2.5 rounded font-sans text-sm cursor-pointer disabled:opacity-60'

  return (
    <div className="min-h-screen pb-24 lg:pb-0">
      <Header />
      <main className="px-5 md:px-10 py-8 max-w-2xl mx-auto font-sans">
        <h2 className="mt-0 mb-6 text-2xl">Account settings</h2>

        <Section title="Display name">
          <form onSubmit={saveName} className="flex flex-col gap-2.5">
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} maxLength={40} />
            <div className="flex items-center gap-3">
              <button type="submit" className={btnClass}>Save name</button>
              {nameMsg && <span className="text-sm text-text-muted">{nameMsg}</span>}
            </div>
            <p className="text-xs text-text-muted m-0">This is the name other collectors see. It is separate from the email you sign in with.</p>
          </form>
        </Section>

        <Section title="Sign-in email">
          <p className="text-sm text-text-muted mt-0">
            You currently sign in with <strong className="text-text">{user?.email}</strong>.
          </p>
          <form onSubmit={changeEmail} className="flex flex-col gap-2.5">
            <input
              type="email"
              placeholder="New email address"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className={inputClass}
              autoComplete="email"
            />
            <div>
              <button type="submit" disabled={busy} className={btnClass}>{busy ? 'Sending…' : 'Change sign-in email'}</button>
            </div>
            {emailMsg && <p className="text-sm text-accent m-0">{emailMsg}</p>}
            {emailErr && <p className="text-sm text-[#d97757] m-0">{emailErr}</p>}
          </form>
          <p className="text-xs text-text-muted mb-0 mt-3">
            Can't open your old email any more? If you are still signed in, change it here. If you are signed out, contact{' '}
            {SUPPORT_EMAIL ? (
              <a href={`mailto:${SUPPORT_EMAIL}?subject=Can%27t%20access%20my%20sign-in%20email`} className="text-accent">{SUPPORT_EMAIL}</a>
            ) : (
              'the Vinyl Venue team'
            )}{' '}
            and we'll help you move your account.
          </p>
        </Section>

        <Section title="Password">
          <button onClick={sendReset} className={btnClass}>Email me a password reset link</button>
          {resetMsg && <p className="text-sm text-text-muted mt-2 mb-0">{resetMsg}</p>}
        </Section>

        <Section title="Your data">
          <p className="text-sm text-text-muted mt-0">Download everything you have put on Vinyl Venue: every album with all its details, the history of each copy, your wishlist, listings, crates, favorites and gear. You get one ZIP of spreadsheet (.csv) files.</p>
          <button onClick={exportData} disabled={exporting} className={`${btnClass} disabled:opacity-60`}>{exporting ? 'Preparing your download...' : 'Download my data'}</button>
          {exportMsg && <p className="text-sm text-text-muted mt-2 mb-0">{exportMsg}</p>}
          <p className="text-sm text-text-muted mt-3 mb-0">To edit your shelf in a spreadsheet and upload it back, use Export CSV and Import CSV under More on your shelf. <Link to={`/profile/${user?.id}`} className="text-accent">Go to my shelf</Link></p>
        </Section>

        <Section title="Legal">
          <div className="flex gap-5 text-sm">
            <Link to="/terms" className="text-accent">Terms</Link>
            <Link to="/privacy" className="text-accent">Privacy</Link>
            <Link to="/rules" className="text-accent">Community rules</Link>
          </div>
        </Section>
      </main>
    </div>
  )
}

export default SettingsPage
