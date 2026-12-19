import { useState } from 'react'
import { supabase } from '../lib/supabase.js'
import ThemeToggle from './ThemeToggle.jsx'

function AuthPanel({ onNotice, recoverySession = false, onRecoveryComplete, theme, onToggleTheme }) {
  const [mode, setMode] = useState(recoverySession ? 'update-password' : 'signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const redirectTo = window.location.origin

  const updateCursorGlow = (event) => {
    if (event.pointerType !== 'mouse') return
    const page = event.currentTarget
    const bounds = page.getBoundingClientRect()
    page.style.setProperty('--pointer-x', `${event.clientX - bounds.left}px`)
    page.style.setProperty('--pointer-y', `${event.clientY - bounds.top}px`)
  }

  const submit = async (event) => {
    event.preventDefault()
    setErrorMessage('')
    setBusy(true)
    let result
    if (mode === 'signup') result = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirectTo, data: { display_name: displayName.trim() } } })
    else if (mode === 'signin') result = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    else if (mode === 'reset') result = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo })
    else result = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (result.error) return setErrorMessage(result.error.message)
    if (mode === 'signup') onNotice('Account created. Check your email to confirm it, then sign in to submit campus verification.')
    if (mode === 'reset') { onNotice('If an account exists for that address, a password-reset link is on its way.'); setMode('signin') }
    if (mode === 'update-password') { onNotice('Password updated. You can continue securely.'); onRecoveryComplete?.() }
  }

  const resendConfirmation = async () => {
    if (!email.trim()) return setErrorMessage('Enter your email address first, then resend the confirmation link.')
    setBusy(true)
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: redirectTo } })
    setBusy(false)
    if (error) setErrorMessage(error.message)
    else onNotice('If the address is awaiting confirmation, a fresh confirmation link has been sent.')
  }

  const isRecovery = mode === 'update-password'
  const isReset = mode === 'reset'
  const isSignup = mode === 'signup'
  return (
    <main className={`account-page member-auth-page${!isRecovery && !isReset ? ' member-auth-page--landing' : ''}`} data-theme={theme} onPointerMove={updateCursorGlow}>
      <header className="member-gate-topbar">
        <a className="brand account-brand" href="#" aria-label="Bloom home"><span className="brand-mark">b</span><span>bloom</span><small>BMSIT</small></a>
        <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
      </header>
      {!isRecovery && !isReset && (
        <section className="landing-story" aria-label="About Bloom">
          <span className="eyebrow">A MORE INTENTIONAL WAY TO MEET</span>
          <h1>Find your person.<br /><em>Keep your story yours.</em></h1>
          <p>Meet verified people from your campus, connect at your own pace, and let a real connection come before sharing more of yourself.</p>
          <div className="landing-promises">
            <span><i>✦</i> Your alias, not your legal name</span>
            <span><i>♡</i> Private chats after you match</span>
            <span><i>✓</i> Campus accounts reviewed</span>
          </div>
        </section>
      )}
      <section className="account-card">
        <span className="eyebrow">A PRIVATE CAMPUS COMMUNITY</span>
        <h1>{isRecovery ? 'Choose a new password.' : isReset ? 'Reset your password.' : isSignup ? 'Start with a hello.' : 'Welcome back.'}</h1>
        <p className="account-intro">{isRecovery ? 'Set a new password to finish recovering your account.' : isReset ? 'We’ll email a secure link to reset your password.' : isSignup ? 'Create your account, confirm your email, and get verified before meeting the community.' : 'Sign in to pick up where your next meaningful connection begins.'}</p>
        <form className="account-form" onSubmit={submit}>
          {isSignup && <label>Choose a profile alias<input autoComplete="off" required maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>}
          {!isRecovery && <label>Email<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
          {!isReset && <label>Password<input type="password" autoComplete={isRecovery || isSignup ? 'new-password' : 'current-password'} minLength={isRecovery || isSignup ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
          {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
          <button className="account-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : isRecovery ? 'Save new password' : isReset ? 'Email reset link' : isSignup ? 'Create account' : 'Sign in'}</button>
        </form>
        {!isRecovery && <>
          {mode === 'signin' && <p className="account-switch"><button type="button" onClick={() => { setMode('reset'); setErrorMessage('') }}>Forgot password?</button><span>·</span><button type="button" onClick={resendConfirmation} disabled={busy}>Resend confirmation</button></p>}
          <p className="account-switch">{isSignup ? 'Already have an account?' : isReset ? 'Remembered your password?' : 'New to Bloom?'}<button type="button" onClick={() => { setMode(isSignup || isReset ? 'signin' : 'signup'); setErrorMessage('') }}>{isSignup || isReset ? 'Sign in' : 'Create an account'}</button></p>
        </>}
        <p className="account-privacy">Your legal name and verification documents are only for account review. Use an alias on your profile, and decide what personal details to share after you match.</p>
      </section>
      <footer className="app-footer">Made for campus connections <span>✦</span> Stay kind. Stay safe.</footer>
    </main>
  )
}

export default AuthPanel
