import { useState } from 'react'
import { supabase } from '../lib/supabase.js'
import ThemeToggle from './ThemeToggle.jsx'

const MAX_FILE_SIZE = 5 * 1024 * 1024
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf']

function VerificationPanel({ user, request, onSubmitted, onRefresh, onSignOut, theme, onToggleTheme }) {
  const [legalName, setLegalName] = useState('')
  const [evidence, setEvidence] = useState(null)
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setErrorMessage('')
    if (!user.email) {
      setErrorMessage('This account has no email address. Sign in with an email account to continue.')
      return
    }
    if (!evidence || !legalName.trim()) {
      setErrorMessage('Enter your legal name and choose a campus verification document.')
      return
    }
    if (!ALLOWED_TYPES.includes(evidence.type) || evidence.size > MAX_FILE_SIZE) {
      setErrorMessage('Choose a JPG, PNG, or PDF file smaller than 5 MB.')
      return
    }

    const extension = evidence.type === 'image/jpeg'
      ? 'jpg'
      : evidence.type === 'image/png'
        ? 'png'
        : 'pdf'
    const path = `${user.id}/${crypto.randomUUID()}.${extension}`
    setBusy(true)

    const { error: uploadError } = await supabase.storage
      .from('verification-documents')
      .upload(path, evidence, { contentType: evidence.type })

    if (uploadError) {
      setBusy(false)
      setErrorMessage(`Could not upload the verification document: ${uploadError.message}`)
      return
    }

    const { error } = await supabase.from('verification_requests').insert({
      user_id: user.id,
      college_email: user.email,
      legal_name: legalName.trim(),
      evidence_path: path,
    })

    setBusy(false)
    if (error) {
      await supabase.storage
        .from('verification-documents')
        .remove([path])
      setErrorMessage(`Could not submit your verification: ${error.message}`)
      return
    }
    setEvidence(null)
    onSubmitted()
  }

  return (
    <main className="account-page verification-page" data-theme={theme}>
      <header className="gate-header">
        <a className="brand account-brand" href="#" aria-label="Bloom home">
          <span className="brand-mark">b</span><span>bloom</span><small>BMSIT</small>
        </a>
        <div className="gate-actions">
          <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
          <button className="sign-out-button" onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      <section className="account-card verification-card">
        <span className="eyebrow">CAMPUS VERIFICATION</span>
        <h1>{request?.status === 'pending' ? 'Your account is in review.' : 'Let’s verify your campus account.'}</h1>
        <p className="account-intro">
          {request?.status === 'pending'
            ? 'Your account stays private while an administrator reviews your submission.'
            : 'Submit your name and a campus document. Only the moderation team can view your evidence.'}
        </p>

        {request?.status === 'pending' ? (
          <div className="verification-status">
            <strong>Verification pending</strong>
            <span>Submitted {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(request.created_at))}</span>
            <button type="button" className="account-submit" onClick={onRefresh}>Check status</button>
          </div>
        ) : (
          <>
            {request?.status === 'rejected' && (
              <div className="verification-rejected">
                <strong>More information is needed.</strong>
                <p>{request.decision_note || 'Please submit a new verification document for review.'}</p>
              </div>
            )}
            <form className="account-form" onSubmit={submit}>
              <label>
                Legal name
                <input required maxLength={120} value={legalName} onChange={(event) => setLegalName(event.target.value)} />
              </label>
              <label>
                College email
                <input type="email" value={user.email ?? ''} readOnly />
              </label>
              <label>
                Campus ID or other verification document
                <input
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  required
                  onChange={(event) => setEvidence(event.target.files?.[0] ?? null)}
                />
              </label>
              <p className="account-privacy">JPG, PNG, or PDF · maximum 5 MB. Your document is stored privately and is only available to you and authorized administrators.</p>
              {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
              <button className="account-submit" type="submit" disabled={busy}>
                {busy ? 'Submitting…' : 'Submit for approval'}
              </button>
            </form>
          </>
        )}
      </section>
      <footer className="app-footer">Made for campus connections <span>✦</span> Stay kind. Stay safe.</footer>
    </main>
  )
}

export default VerificationPanel
