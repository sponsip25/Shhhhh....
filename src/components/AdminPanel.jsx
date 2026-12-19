import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'

function AdminPanel({ adminId, onNotice }) {
  const [verificationQueue, setVerificationQueue] = useState([])
  const [memberAccounts, setMemberAccounts] = useState([])
  const [verificationStats, setVerificationStats] = useState({ approved: 0, rejected: 0, pending: 0 })
  const [reports, setReports] = useState([])
  const [reportCategories, setReportCategories] = useState([])
  const [notes, setNotes] = useState({})
  const [existingNotes, setExistingNotes] = useState({})
  const [showHistory, setShowHistory] = useState(false)
  const [resolutions, setResolutions] = useState({})
  const [decisionNotes, setDecisionNotes] = useState({})
  const [refreshKey, setRefreshKey] = useState(0)
  const [loadedRefreshKey, setLoadedRefreshKey] = useState(-1)
  const loading = loadedRefreshKey !== refreshKey
  const [busyId, setBusyId] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    let active = true

    async function loadQueues() {
      const countProfiles = (status) => supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('verification_status', status)

      const [
        verificationResult,
        reportResult,
        categoriesResult,
        memberAccountsResult,
        approvedCountResult,
        rejectedCountResult,
        pendingCountResult,
      ] = await Promise.all([
        supabase
          .from('verification_requests')
          .select('id, user_id, college_email, legal_name, evidence_path, status, decision_note, created_at')
          .eq('status', 'pending')
          .order('created_at', { ascending: true }),
        supabase
          .from('reports')
          .select('id, reporter_id, reported_user_id, match_id, category_code, details, status, resolution, created_at')
          .in('status', ['open', 'in_review', 'resolved', 'dismissed'])
          .order('created_at', { ascending: false }),
        supabase.from('report_categories').select('code, label').order('label'),
        supabase
          .from('profiles')
          .select('id, display_name, bio, academic_year, department, gender, interests, campus_prompt, photo_path, account_status, verification_status, created_at')
          .order('created_at', { ascending: false }),
        countProfiles('approved'),
        countProfiles('rejected'),
        countProfiles('pending'),
      ])

      for (const result of [
        verificationResult,
        reportResult,
        categoriesResult,
        memberAccountsResult,
        approvedCountResult,
        rejectedCountResult,
        pendingCountResult,
      ]) {
        if (result.error) throw result.error
      }

      const verificationRows = verificationResult.data ?? []
      const reportRows = reportResult.data ?? []
      const reportIds = reportRows.map((report) => report.id)
      let noteRows = []
      if (reportIds.length) {
        const { data, error } = await supabase
          .from('report_notes')
          .select('id, report_id, admin_id, note, created_at')
          .in('report_id', reportIds)
          .order('created_at', { ascending: true })
        if (error) throw error
        noteRows = data ?? []
      }
      const userIds = [...new Set([
        ...verificationRows.map((request) => request.user_id),
        ...reportRows.flatMap((report) => [report.reporter_id, report.reported_user_id]).filter(Boolean),
        ...noteRows.map((note) => note.admin_id).filter(Boolean),
      ])]

      let profileRows = []
      if (userIds.length) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, display_name, department, academic_year, account_status')
          .in('id', userIds)
        if (error) throw error
        profileRows = data ?? []
      }
      const profilesById = new Map(profileRows.map((profile) => [profile.id, profile]))

      const verification = await Promise.all(verificationRows.map(async (request) => {
        const { data, error } = await supabase.storage
          .from('verification-documents')
          .createSignedUrl(request.evidence_path, 3600)
        if (error) throw error
        return {
          ...request,
          profile: profilesById.get(request.user_id),
          evidenceUrl: data.signedUrl,
        }
      }))
      const members = await Promise.all((memberAccountsResult.data ?? []).map(async (member) => {
        if (!member.photo_path) return { ...member, photoUrl: '' }
        const { data, error } = await supabase.storage
          .from('profile-photos')
          .createSignedUrl(member.photo_path, 3600)
        if (error) throw error
        return { ...member, photoUrl: data.signedUrl }
      }))

      if (!active) return
      setVerificationQueue(verification)
      setMemberAccounts(members)
      setVerificationStats({
        approved: approvedCountResult.count ?? 0,
        rejected: rejectedCountResult.count ?? 0,
        pending: pendingCountResult.count ?? 0,
      })
      setReports(reportRows.map((report) => ({
        ...report,
        reporter: profilesById.get(report.reporter_id),
        reported: profilesById.get(report.reported_user_id),
      })))
      setExistingNotes(noteRows.reduce((byReport, note) => {
        byReport[note.report_id] = [...(byReport[note.report_id] ?? []), {
          ...note,
          admin: profilesById.get(note.admin_id),
        }]
        return byReport
      }, {}))
      setReportCategories(categoriesResult.data ?? [])
    }

    loadQueues()
      .catch((error) => {
        if (active) setErrorMessage(`Could not load moderation queues: ${error.message ?? error}`)
      })
      .finally(() => {
        if (active) setLoadedRefreshKey(refreshKey)
      })

    return () => {
      active = false
    }
  }, [refreshKey])

  const reviewVerification = async (request, status) => {
    setBusyId(request.id)
    setErrorMessage('')
    const { data, error } = await supabase
      .from('verification_requests')
      .update({
        status,
        decision_note: decisionNotes[request.id]?.trim() || null,
      })
      .eq('id', request.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()
    setBusyId('')

    if (error) {
      setErrorMessage(`Could not review this account: ${error.message}`)
      return
    }
    if (!data) {
      setErrorMessage('This verification request has already been reviewed.')
      setRefreshKey((value) => value + 1)
      return
    }
    onNotice(status === 'approved' ? 'Account approved.' : 'Verification request rejected.')
    setRefreshKey((value) => value + 1)
  }

  const updateReport = async (report) => {
    setBusyId(report.id)
    setErrorMessage('')
    const { data, error } = await supabase
      .from('reports')
      .update({
        status: 'resolved',
        resolution: resolutions[report.id]?.trim() || null,
      })
      .eq('id', report.id)
      .select('id')
      .maybeSingle()
    setBusyId('')

    if (error) {
      setErrorMessage(`Could not resolve this report: ${error.message}`)
      return
    }
    if (!data) {
      setErrorMessage('This report could not be resolved because it no longer exists.')
      setRefreshKey((value) => value + 1)
      return
    }
    onNotice('Report marked resolved.')
    setRefreshKey((value) => value + 1)
  }

  const changeReportStatus = async (report, status) => {
    setBusyId(report.id)
    setErrorMessage('')
    const { data, error } = await supabase
      .from('reports')
      .update({ status })
      .eq('id', report.id)
      .select('id')
      .maybeSingle()
    setBusyId('')

    if (error) {
      setErrorMessage(`Could not update this report: ${error.message}`)
      return
    }
    if (!data) {
      setErrorMessage('This report no longer exists.')
      setRefreshKey((value) => value + 1)
      return
    }
    setRefreshKey((value) => value + 1)
  }

  const addInternalNote = async (report) => {
    const note = notes[report.id]?.trim()
    if (!note) return

    setBusyId(report.id)
    setErrorMessage('')
    const { error } = await supabase.from('report_notes').insert({
      report_id: report.id,
      admin_id: adminId,
      note,
    })
    setBusyId('')

    if (error) {
      setErrorMessage(`Could not add the internal note: ${error.message}`)
      return
    }
    setNotes((current) => ({ ...current, [report.id]: '' }))
    onNotice('Internal note added.')
    setRefreshKey((value) => value + 1)
  }

  const changeAccountStatus = async (profile) => {
    const nextStatus = profile.account_status === 'suspended' ? 'active' : 'suspended'
    const action = nextStatus === 'suspended' ? 'Suspend' : 'Restore'
    if (!window.confirm(`${action} ${profile.display_name || 'this account'}?`)) return
    const note = window.prompt('Add an internal reason for the moderation audit log (optional):', '')
    if (note === null) return

    setBusyId(profile.id)
    setErrorMessage('')
    const { error } = await supabase.rpc('admin_set_account_status', {
      target_user_id: profile.id,
      next_status: nextStatus,
      action_note: note.trim() || null,
    })
    setBusyId('')

    if (error) {
      setErrorMessage(`Could not update account access: ${error.message}`)
      return
    }
    onNotice(nextStatus === 'suspended' ? 'Account suspended.' : 'Account access restored.')
    setRefreshKey((value) => value + 1)
  }

  const categoriesByCode = new Map(reportCategories.map((category) => [category.code, category.label]))
  const activeReports = reports.filter((report) => ['open', 'in_review'].includes(report.status))
  const historicalReports = reports.filter((report) => ['resolved', 'dismissed'].includes(report.status))

  return (
    <section className="admin-panel">
      <header className="admin-heading">
        <div>
          <span className="eyebrow">CAMPUS MODERATION</span>
          <h1>Admin portal</h1>
          <p>Review verification requests and handle community reports.</p>
        </div>
        <button className="secondary-button" onClick={() => { setErrorMessage(''); setRefreshKey((value) => value + 1) }} disabled={loading}>
          Refresh queues
        </button>
      </header>

      {errorMessage && <p className="form-error admin-error" role="alert">{errorMessage}</p>}
      {loading ? <p className="admin-empty">Loading moderation queues…</p> : (
        <>
          <section className="admin-stats" aria-label="Profile verification totals">
            <article className="admin-stat-card stat-approved">
              <span>Approved profiles</span>
              <strong>{verificationStats.approved}</strong>
            </article>
            <article className="admin-stat-card stat-pending">
              <span>Pending profiles</span>
              <strong>{verificationStats.pending}</strong>
            </article>
            <article className="admin-stat-card stat-rejected">
              <span>Rejected profiles</span>
              <strong>{verificationStats.rejected}</strong>
            </article>
          </section>

          <section className="admin-section">
            <div className="admin-section-heading">
              <h2>Member accounts</h2>
              <span>{memberAccounts.length} total · {memberAccounts.filter((member) => member.verification_status === 'approved').length} approved</span>
            </div>
            {memberAccounts.length ? memberAccounts.map((member) => (
              <details className="admin-card accepted-member" key={member.id}>
                <summary>
                  <span className="member-admin-avatar">
                    {member.photoUrl ? <img src={member.photoUrl} alt="" /> : (member.display_name || 'B').trim().slice(0, 1).toUpperCase()}
                  </span>
                  <span className="accepted-member-summary">
                    <strong>{member.display_name || 'Campus member'}</strong>
                    <small>{member.department || 'Department not provided'} · {member.verification_status} · {member.account_status}</small>
                  </span>
                  <span className="accepted-member-expand">View profile</span>
                </summary>
                <div className={`accepted-member-details ${member.photoUrl ? '' : 'without-photo'}`}>
                  {member.photoUrl && <a href={member.photoUrl} target="_blank" rel="noreferrer" aria-label={`Open ${member.display_name || 'member'} profile photo`}>
                    <img className="accepted-member-photo" src={member.photoUrl} alt={`${member.display_name || 'Member'} profile`} />
                  </a>}
                  <div className="admin-card-copy">
                    <strong>{member.display_name || 'Campus member'}</strong>
                    <span>{member.department || 'Department not provided'} · {member.academic_year ? `Year ${member.academic_year}` : 'Year not provided'}</span>
                    {member.gender && <span>{member.gender}</span>}
                    {member.bio && <p>{member.bio}</p>}
                    {member.campus_prompt && <span>Prompt: {member.campus_prompt}</span>}
                    {member.interests?.length > 0 && <span>Interests: {member.interests.join(', ')}</span>}
                    <span>Verification status: {member.verification_status}</span>
                    <span>Joined {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(member.created_at))}</span>
                    <span>Account status: {member.account_status}</span>
                  </div>
                  <button
                    className="admin-secondary-action member-status-action"
                    onClick={() => changeAccountStatus(member)}
                    disabled={busyId === member.id}
                  >
                    {member.account_status === 'suspended' ? 'Restore account' : 'Suspend account'}
                  </button>
                </div>
              </details>
            )) : <p className="admin-empty">No member accounts yet.</p>}
          </section>

              <section className="admin-section">
            <div className="admin-section-heading">
              <h2>Account verification</h2>
              <span>{verificationQueue.length} pending</span>
            </div>
            {verificationQueue.length ? verificationQueue.map((request) => (
              <article className="admin-card" key={request.id}>
                <div className="admin-card-copy">
                  <strong>{request.profile?.display_name || request.legal_name}</strong>
                  <span>{request.college_email}</span>
                  <span>{request.profile?.department || 'Department not provided'} · {request.profile?.academic_year ? `Year ${request.profile.academic_year}` : 'Year not provided'}</span>
                  <span>Submitted {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(request.created_at))}</span>
                  <div className="verification-evidence">
                    {/\.(png|jpe?g)$/i.test(request.evidence_path) ? (
                      <a href={request.evidenceUrl} target="_blank" rel="noreferrer" aria-label="Open full-size verification image">
                        <img src={request.evidenceUrl} alt="Uploaded verification document" />
                      </a>
                    ) : (
                      <iframe
                        src={request.evidenceUrl}
                        title={`Verification document for ${request.legal_name}`}
                        loading="lazy"
                      />
                    )}
                    <a href={request.evidenceUrl} target="_blank" rel="noreferrer">
                      Open full-size {request.evidence_path.toLowerCase().endsWith('.pdf') ? 'PDF' : 'image'}
                    </a>
                  </div>
                </div>
                <label className="admin-input-label">
                  Decision note
                  <input
                    maxLength={1000}
                    value={decisionNotes[request.id] ?? ''}
                    onChange={(event) => setDecisionNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                    placeholder="Optional note for the student"
                  />
                </label>
                <div className="admin-actions">
                  <button onClick={() => reviewVerification(request, 'approved')} disabled={busyId === request.id}>Approve</button>
                  <button className="admin-secondary-action" onClick={() => reviewVerification(request, 'rejected')} disabled={busyId === request.id}>Reject</button>
                </div>
              </article>
            )) : <p className="admin-empty">No verification requests need review.</p>}
          </section>

          <section className="admin-section">
            <div className="admin-section-heading">
              <h2>Reports and complaints</h2>
              <span>{activeReports.length} active</span>
            </div>
            {activeReports.length ? activeReports.map((report) => (
              <article className="admin-card report-admin-card" key={report.id}>
                <div className="admin-card-copy">
                  <strong>{categoriesByCode.get(report.category_code) || report.category_code}</strong>
                  <span>Reported by {report.reporter?.display_name || 'Campus member'} · {report.reported?.display_name || 'General concern'}</span>
                  <p>{report.details}</p>
                  <span>Status: {report.status.replace('_', ' ')}</span>
                </div>
                {report.reported && (
                  <button className="admin-secondary-action" onClick={() => changeAccountStatus(report.reported)} disabled={busyId === report.reported.id}>
                    {report.reported.account_status === 'suspended' ? 'Restore reported account' : 'Suspend reported account'}
                  </button>
                )}
                <label className="admin-input-label">
                  Resolution for the reporter
                  <textarea
                    maxLength={2000}
                    rows="2"
                    value={resolutions[report.id] ?? report.resolution ?? ''}
                    onChange={(event) => setResolutions((current) => ({ ...current, [report.id]: event.target.value }))}
                    placeholder="Resolution or follow-up"
                  />
                </label>
                {(existingNotes[report.id] ?? []).length > 0 && <div className="admin-card-copy"><strong>Internal notes</strong>{existingNotes[report.id].map((note) => <span key={note.id}>{note.admin?.display_name || 'Administrator'} · {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(note.created_at))}<br />{note.note}</span>)}</div>}
                <label className="admin-input-label">
                  Internal note
                  <input
                    maxLength={5000}
                    value={notes[report.id] ?? ''}
                    onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))}
                    placeholder="Visible only to admins"
                  />
                </label>
                <div className="admin-actions">
                  <button onClick={() => addInternalNote(report)} disabled={busyId === report.id || !notes[report.id]?.trim()}>Add note</button>
                  {report.status === 'open' && <button className="admin-secondary-action" onClick={() => changeReportStatus(report, 'in_review')} disabled={busyId === report.id}>Mark in review</button>}
                  <button className="admin-secondary-action" onClick={() => updateReport(report)} disabled={busyId === report.id}>Resolve</button>
                  <button className="admin-secondary-action" onClick={() => changeReportStatus(report, 'dismissed')} disabled={busyId === report.id}>Dismiss</button>
                </div>
              </article>
            )) : <p className="admin-empty">No open reports or complaints.</p>}
          </section>
          <section className="admin-section">
            <div className="admin-section-heading">
              <h2>Report history</h2>
              <button className="secondary-button" onClick={() => setShowHistory((value) => !value)}>{showHistory ? 'Hide history' : `Show ${historicalReports.length} closed`}</button>
            </div>
            {showHistory && (historicalReports.length ? historicalReports.map((report) => (
              <article className="admin-card report-admin-card" key={report.id}>
                <div className="admin-card-copy"><strong>{categoriesByCode.get(report.category_code) || report.category_code}</strong><span>Reported by {report.reporter?.display_name || 'Campus member'} · {report.reported?.display_name || 'General concern'}</span><p>{report.details}</p><span>Status: {report.status} · {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(report.created_at))}</span>{report.resolution && <span>Resolution: {report.resolution}</span>}</div>
                {(existingNotes[report.id] ?? []).length > 0 && <div className="admin-card-copy"><strong>Internal notes</strong>{existingNotes[report.id].map((note) => <span key={note.id}>{note.admin?.display_name || 'Administrator'} · {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(note.created_at))}<br />{note.note}</span>)}</div>}
              </article>
            )) : <p className="admin-empty">There are no resolved or dismissed reports yet.</p>)}
          </section>
        </>
      )}
    </section>
  )
}

export default AdminPanel
