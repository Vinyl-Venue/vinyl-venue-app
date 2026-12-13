import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { supabase } from './supabaseClient'
import Logo from './Logo'

// The page a password-reset email links to. A link can arrive in three shapes depending on how
// Supabase is set up (a session in the address after #, a ?code=, or a ?token_hash=), and it
// can arrive already used up or expired (some email apps open links to scan them, which uses
// them). This page handles each of those and, when it cannot continue, says why and offers a
// fresh link, instead of showing a form that fails when you press the button.

// Supabase reports a bad link in the address, after # or after ?.
function readLinkProblem() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  const code = hash.get('error_code') || query.get('error_code')
  const error = hash.get('error') || query.get('error')
  if (!code && !error) return null
  return { code: code || error }
}

function explain(problem) {
  if (problem && problem.code === 'otp_expired') {
    return 'This reset link has expired or was already used. Some email apps open links automatically, which uses them up. Request a new link and open it right away.'
  }
  return 'This reset link is not valid any more. Request a new one and open it right away.'
}

function ResetPasswordPage() {
  const [stage, setStage] = useState('checking') // checking | ready | invalid
  const [invalidReason, setInvalidReason] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    let cancelled = false
    // Both return true so check() can tell the caller it has settled.
    const ok = () => { if (!cancelled) setStage('ready'); return true }
    const bad = (reason) => { if (!cancelled) { setInvalidReason(reason); setStage('invalid') } return true }

    async function check() {
      const problem = readLinkProblem()
      if (problem) return bad(explain(problem))

      const query = new URLSearchParams(window.location.search)
      const tokenHash = query.get('token_hash')
      const code = query.get('code')

      // Link that carries a token for this page to confirm.
      if (tokenHash) {
        const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: query.get('type') || 'recovery' })
        if (error) return bad(explain({ code: 'otp_expired' }))
        window.history.replaceState({}, '', window.location.pathname)
        return ok()
      }

      // Link that carries a one-time code (only works in the browser that asked for the reset).
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        if (error) {
          return bad('This link only works in the same browser where you asked for it. Request a new link here and open it in this browser.')
        }
        window.history.replaceState({}, '', window.location.pathname)
        return ok()
      }

      // Link that put a session in the address: the Supabase client reads it on start-up.
      const { data } = await supabase.auth.getSession()
      if (data && data.session) return ok()
      return false
    }

    check().then((settled) => {
      // Nothing to use yet: give the client a moment to finish reading the address.
      if (!cancelled && !settled) {
        setTimeout(async () => {
          if (cancelled) return
          const { data } = await supabase.auth.getSession()
          if (data && data.session) ok()
          else bad('Open the reset link from your email to set a new password. If you did, it may have expired. Request a new one.')
        }, 3000)
      }
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN')) ok()
    })

    return () => {
      cancelled = true
      listener.subscription.unsubscribe()
    }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    setMessage('')
    setErrorMessage('')
    setIsSubmitting(true)

    const { error } = await supabase.auth.updateUser({ password: password })

    setIsSubmitting(false)

    if (error) {
      if (/session/i.test(error.message)) {
        setInvalidReason('Your reset session ran out. Request a new link and open it right away.')
        setStage('invalid')
        return
      }
      setErrorMessage(error.message)
      return
    }

    setMessage('Password updated! Redirecting...')
    setTimeout(() => navigate('/dashboard'), 1500)
  }

  const inputClass = "bg-surface border border-border text-text px-3 py-2.5 rounded font-sans text-sm"

  if (stage === 'checking') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <p className="text-text-muted font-sans text-sm m-0">Checking your reset link…</p>
      </div>
    )
  }

  if (stage === 'invalid') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 px-6">
        <Logo size={110} className="mb-1" />
      <h2 className="text-2xl m-0">Link problem</h2>
        <p className="text-text-muted font-sans text-sm max-w-xs text-center m-0">{invalidReason}</p>
        <Link
          to="/forgot-password"
          className="bg-accent text-bg px-4 py-2.5 rounded font-sans text-sm no-underline"
        >
          Send me a new link
        </Link>
        <Link to="/signin" className="text-accent font-sans text-sm">Back to sign in</Link>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3">
      <Logo size={110} className="mb-1" />
      <h2 className="text-2xl m-0">Set a new password</h2>
      <form className="flex flex-col gap-2.5 w-72" onSubmit={handleSubmit}>
        <input
          type="password"
          name="password"
          id="reset-password"
          autoComplete="new-password"
          placeholder="New password (at least 8 characters)"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={8}
          className={inputClass}
        />
        {message && <p className="text-accent text-sm m-0">{message}</p>}
        {errorMessage && <p className="text-[#d97757] text-sm m-0">{errorMessage}</p>}
        <button
          type="submit"
          disabled={isSubmitting}
          className="bg-accent text-bg border-0 px-2.5 py-2.5 rounded font-sans text-sm cursor-pointer"
        >
          {isSubmitting ? 'Updating...' : 'Update password'}
        </button>
      </form>
    </div>
  )
}

export default ResetPasswordPage
