import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './supabaseClient'
import { useAuth } from './AuthContext'
import Header from './Header'
import { downloadMyData } from './profile/exportMyData'
import { useBlocks } from './useBlocks'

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
  const [resendMsg, setResendMsg] = useState('')
  const [shelfPublic, setShelfPublic] = useState(false)
  const [shelfMsg, setShelfMsg] = useState('')
  const [linkCopied, setLinkCopied] = useState(false)
  const { mine: blockedRows, unblock } = useBlocks()
  const [blockedNames, setBlockedNames] = useState({})
  const [confirmEmail, setConfirmEmail] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteErr, setDeleteErr] = useState('')
  const [deleteReasons, setDeleteReasons] = useState([])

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
      .select('display_name, shelf_public')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        setDisplayName(data?.display_name || '')
        setShelfPublic(!!data?.shelf_public)
      })
  }, [user])

  useEffect(() => {
    const ids = blockedRows.map((b) => b.blocked_id)
    if (ids.length === 0) return
    supabase.from('profiles').select('id, display_name').in('id', ids).then(({ data }) => {
      setBlockedNames(Object.fromEntries((data || []).map((p) => [p.id, p.display_name || 'A collector'])))
    })
  }, [blockedRows])

  const shelfUrl = `${window.location.origin}/u/${user?.id}`

  async function toggleShelf(next) {
    setShelfMsg('')
    const { error } = await supabase.from('profiles').update({ shelf_public: next }).eq('id', user.id)
    if (error) { setShelfMsg(error.message); return }
    setShelfPublic(next)
    setShelfMsg(next ? 'Your shelf is public. Anyone with the link can view it.' : 'Your shelf is private again. The link no longer works.')
  }

  async function copyShelfLink() {
    try {
      await navigator.clipboard.writeText(shelfUrl)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    } catch {
      window.prompt('Copy your public shelf link:', shelfUrl)
    }
  }

  async function resendEmailChange() {
    setResendMsg('')
    const { error } = await supabase.auth.resend({ type: 'email_change', email: user.new_email, options: { emailRedirectTo: `${window.location.origin}/settings` } })
    setResendMsg(error ? (/rate limit/i.test(error.message) ? 'Too many emails sent recently. Please try again in about an hour.' : error.message) : `Sent again to ${user.new_email}.`)
  }

  async function deleteAccount(e) {
    e.preventDefault()
    setDeleteErr('')
    setDeleteReasons([])
    setDeleting(true)
    const { error } = await supabase.functions.invoke('delete-account', { body: { confirmEmail } })
    if (error) {
      let payload = null
      try { payload = await error.context.json() } catch { /* no readable body */ }
      setDeleting(false)
      if (payload?.reasons?.length) setDeleteReasons(payload.reasons)
      else setDeleteErr(payload?.error || error.message)
      return
    }
    try { await supabase.auth.signOut() } catch { /* the account is already gone */ }
    window.location.assign('/')
  }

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
    setEmailMsg(`For security we sent a confirmation link to both ${user.email} and ${next}. Your sign-in email changes once you open both links. Until then, keep using ${user.email}.`)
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
            You currently sign in with <strong className="text-text">{user?.email}</strong>. This is also where we send password reset links and notifications.
          </p>
          {user?.new_email && (
            <div className="text-sm bg-bg border border-border rounded px-3 py-2.5 mb-3">
              <div>Waiting for you to confirm <strong>{user.new_email}</strong>. Open the link we emailed to {user.new_email} and the one sent to {user.email}; until both are opened, keep using {user.email}.</div>
              <button type="button" onClick={resendEmailChange} className="mt-2 bg-transparent border-0 p-0 text-accent text-sm cursor-pointer underline">Send the link again</button>
              {resendMsg && <span className="ml-3 text-text-muted">{resendMsg}</span>}
            </div>
          )}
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
            Can't open your old email any more? The change needs a link from both addresses, so contact{' '}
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
          <p className="text-sm text-text-muted mt-0">Download everything you have put on Vinyl Venue: every album with all its details, the history of each copy, your wishlist, listings, playlists, favorites and gear. You get one ZIP of spreadsheet (.csv) files.</p>
          <button onClick={exportData} disabled={exporting} className={`${btnClass} disabled:opacity-60`}>{exporting ? 'Preparing your download...' : 'Download my data'}</button>
          {exportMsg && <p className="text-sm text-text-muted mt-2 mb-0">{exportMsg}</p>}
          <p className="text-sm text-text-muted mt-3 mb-0">To edit your shelf in a spreadsheet and upload it back, use Export CSV and Import CSV under More on your shelf. <Link to={`/profile/${user?.id}`} className="text-accent">Go to my shelf</Link></p>
        </Section>

        <Section title="Public shelf">
          <p className="text-sm text-text-muted mt-0">
            Off by default. When on, anyone with your link can see your shelf (cover, title, artist and pressing details) without an account. Conditions, prices, notes, purchase history, wishlist and messages stay private.
          </p>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input type="checkbox" checked={shelfPublic} onChange={(e) => toggleShelf(e.target.checked)} className="w-4 h-4" />
            Make my shelf public
          </label>
          {shelfPublic && (
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <input readOnly value={shelfUrl} onFocus={(e) => e.target.select()} className={inputClass} />
              <button type="button" onClick={copyShelfLink} className={btnClass}>{linkCopied ? 'Copied' : 'Copy link'}</button>
              <a href={shelfUrl} target="_blank" rel="noreferrer" className="text-accent text-sm">Preview</a>
            </div>
          )}
          {shelfMsg && <p className="text-sm text-text-muted mt-2 mb-0">{shelfMsg}</p>}
        </Section>

        <Section title="Blocked collectors">
          {blockedRows.length === 0 ? (
            <p className="text-sm text-text-muted m-0">You haven't blocked anyone. To block someone, open their profile and choose Block.</p>
          ) : (
            <ul className="list-none p-0 m-0 flex flex-col gap-2">
              {blockedRows.map((b) => (
                <li key={b.blocked_id} className="flex items-center justify-between gap-3 text-sm">
                  <span>{blockedNames[b.blocked_id] || 'A collector'}</span>
                  <button type="button" onClick={() => unblock(b.blocked_id)} className="bg-transparent border border-border-strong px-3 py-1.5 text-sm cursor-pointer text-text">Unblock</button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Delete my account">
          <p className="text-sm text-text-muted mt-0">
            This permanently deletes your shelf, wishlist, crates, listings, messages, forum posts, photos and history, and then your sign-in. It cannot be undone. Download your data above first if you want a copy.
          </p>
          <form onSubmit={deleteAccount} className="flex flex-col gap-2.5">
            <label className="text-sm" htmlFor="confirm-delete-email">To confirm, type your account email: <strong>{user?.email}</strong></label>
            <input id="confirm-delete-email" type="email" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} className={inputClass} autoComplete="off" />
            <div>
              <button
                type="submit"
                disabled={deleting || confirmEmail.trim().toLowerCase() !== (user?.email || '').toLowerCase()}
                className="bg-[#c0392b] text-white border-0 px-4 py-2.5 rounded font-sans text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {deleting ? 'Deleting…' : 'Permanently delete my account'}
              </button>
            </div>
            {deleteReasons.length > 0 && (
              <div className="text-sm text-[#d97757]">
                <p className="m-0 mb-1">We can't delete your account yet:</p>
                <ul className="m-0 pl-5">{deleteReasons.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            )}
            {deleteErr && <p className="text-sm text-[#d97757] m-0">{deleteErr}</p>}
          </form>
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
