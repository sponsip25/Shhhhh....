import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase.js'
import AdminPanel from './components/AdminPanel.jsx'
import './App.css'

function AdminApp() {
  const [session, setSession] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [checkedUserId, setCheckedUserId] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState('')

  const user = session?.user ?? null
  const userId = user?.id
  const checkingAccess = Boolean(userId && checkedUserId !== userId)

  useEffect(() => {
    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      if (!nextSession) {
        setCheckedUserId('')
        setIsAdmin(false)
      }
    })

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) setErrorMessage(`Could not restore your session: ${error.message}`)
      setSession(data.session)
      setAuthReady(true)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId) return undefined

    let active = true
    supabase.rpc('is_admin')
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setIsAdmin(false)
          setErrorMessage(`Could not check admin access: ${error.message}`)
        }
        else setIsAdmin(Boolean(data))
      })
      .catch((error) => {
        if (active) {
          setIsAdmin(false)
          setErrorMessage(`Could not check admin access: ${error.message ?? error}`)
        }
      })
      .finally(() => {
        if (active) setCheckedUserId(userId)
      })

    return () => {
      active = false
    }
  }, [userId])

  const signIn = async (event) => {
    event.preventDefault()
    setErrorMessage('')
    setBusy(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (error) setErrorMessage(error.message)
    } catch (error) {
      setErrorMessage(`Sign-in failed: ${error.message ?? error}`)
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) setErrorMessage(`Could not sign out: ${error.message}`)
    } catch (error) {
      setErrorMessage(`Could not sign out: ${error.message ?? error}`)
    }
  }

  if (!authReady || checkingAccess) {
    return <main className="account-state"><span className="brand-mark">b</span><p>Checking administrator access…</p></main>
  }

  if (!user) {
    return (
      <main className="account-page admin-login-page">
        <a className="brand account-brand" href="/" aria-label="Bloom home">
          <span className="brand-mark">b</span><span>bloom</span><small>ADMIN</small>
        </a>
        <section className="account-card">
          <span className="eyebrow">RESTRICTED ACCESS</span>
          <h1>Admin sign in.</h1>
          <p className="account-intro">Sign in with an account that has been granted administrator access.</p>
          <form className="account-form" onSubmit={signIn}>
            <label>Email<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
            <button className="account-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in to admin portal'}</button>
          </form>
          <p className="account-privacy">Admin access is checked against the Supabase admin_users table.</p>
        </section>
        <footer className="app-footer"><a href="/">Return to Bloom</a></footer>
      </main>
    )
  }

  if (!isAdmin) {
    return (
      <main className="account-state">
        <span className="brand-mark">b</span>
        <h1>Admin access required</h1>
        <p>This signed-in account is not listed as an administrator for this Supabase project.</p>
        {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
        <div className="account-state-actions">
          <button className="text-action" onClick={signOut}>Sign out</button>
          <a className="text-action" href="/">Return to Bloom</a>
        </div>
      </main>
    )
  }

  return (
    <main className="admin-portal-shell">
      <header className="admin-portal-header">
        <a className="brand" href="/" aria-label="Bloom home">
          <span className="brand-mark">b</span><span>bloom</span><small>ADMIN</small>
        </a>
        <div>
          <span className="admin-signed-in">{user.email}</span>
          <button className="sign-out-button" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <AdminPanel adminId={user.id} onNotice={setNotice} />
      {notice && <div className="safety-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}
      <footer className="app-footer"><a href="/">Return to Bloom</a></footer>
    </main>
  )
}

export default AdminApp
