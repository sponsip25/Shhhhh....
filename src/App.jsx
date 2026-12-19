import { useEffect, useRef, useState } from 'react'
import './App.css'
import { supabase } from './lib/supabase.js'
import AuthPanel from './components/AuthPanel.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import VerificationPanel from './components/VerificationPanel.jsx'

const avatarColors = ['coral', 'blue', 'yellow', 'lavender']

const getInitials = (name = '') => name
  .trim()
  .split(/\s+/)
  .slice(0, 2)
  .map((part) => part[0]?.toUpperCase() ?? '')
  .join('') || 'B'

const formatYear = (year) => {
  if (!year) return ''
  const suffix = year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th'
  return `${year}${suffix} year`
}

const formatMessageTime = (timestamp) => new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
}).format(new Date(timestamp))

async function addSignedPhoto(profile, bucket = 'profile-photos') {
  if (!profile.photo_path) return { ...profile, photoUrl: '' }

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(profile.photo_path, 3600)

  if (error) throw error
  return { ...profile, photoUrl: data.signedUrl }
}

function presentProfile(profile, index = 0) {
  return {
    ...profile,
    name: profile.display_name || 'Campus member',
    initials: getInitials(profile.display_name),
    detail: [profile.department, formatYear(profile.academic_year)].filter(Boolean).join(' · ') || 'BMSIT student',
    note: profile.bio || '',
    prompt: profile.campus_prompt || '',
    tags: profile.interests ?? [],
    color: avatarColors[index % avatarColors.length],
  }
}

function App() {
  const [theme, setTheme] = useState(() => (
    window.localStorage.getItem('bloom-theme') === 'dark' ? 'dark' : 'light'
  ))
  const [session, setSession] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [recoveryMode, setRecoveryMode] = useState(false)
  const [accountLoadedKey, setAccountLoadedKey] = useState('')
  const [profile, setProfile] = useState(null)
  const [verificationRequest, setVerificationRequest] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [activeTab, setActiveTab] = useState('discover')
  const [discoverProfiles, setDiscoverProfiles] = useState([])
  const [requests, setRequests] = useState([])
  const [conversations, setConversations] = useState([])
  const [blockedPeople, setBlockedPeople] = useState([])
  const [activeConversationId, setActiveConversationId] = useState('')
  const [workspaceLoadedKey, setWorkspaceLoadedKey] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [messageDraft, setMessageDraft] = useState('')
  const [profileDraft, setProfileDraft] = useState(null)
  const [reportCategories, setReportCategories] = useState([])
  const [reportTarget, setReportTarget] = useState(null)
  const [reportCategory, setReportCategory] = useState('')
  const [reportDetails, setReportDetails] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [exit, setExit] = useState(null)
  const [notice, setNotice] = useState('')
  const pointerStart = useRef(null)

  const user = session?.user ?? null
  const userId = user?.id
  const accountKey = userId ? `${userId}:${refreshKey}` : ''
  const accountLoading = Boolean(userId && accountLoadedKey !== accountKey)
  const canQueryWorkspace = Boolean(userId && profile?.verification_status === 'approved')
  const workspaceKey = userId ? `${userId}:${refreshKey}` : ''
  const workspaceLoading = Boolean(canQueryWorkspace && workspaceLoadedKey !== workspaceKey)
  const topProfile = discoverProfiles[0]
  const activeConversation = conversations.find((item) => item.id === activeConversationId)
    ?? conversations[0]
  const direction = Math.abs(drag.y) > Math.abs(drag.x) && drag.y < -35
    ? 'super'
    : drag.x > 20
      ? 'like'
      : drag.x < -20
        ? 'nope'
        : ''
  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark')

  useEffect(() => {
    window.localStorage.setItem('bloom-theme', theme)
    document.documentElement.dataset.bloomTheme = theme
    document.documentElement.style.colorScheme = theme
  }, [theme])

  useEffect(() => {
    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (active) setSession(nextSession)
      if (active && event === 'PASSWORD_RECOVERY') setRecoveryMode(true)
      if (!nextSession) setAccountLoadedKey('')
    })

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) setNotice(`Could not restore your session: ${error.message}`)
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

    async function loadAccount() {
      const { data: profileRow, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle()

      if (profileError) throw profileError

      const { data: adminResult, error: adminError } = await supabase.rpc('is_admin')
      if (adminError) throw adminError

      let latestRequest = null
      if (profileRow && profileRow.verification_status !== 'approved') {
        const { data, error } = await supabase
          .from('verification_requests')
          .select('id, status, decision_note, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (error) throw error
        latestRequest = data
      }

      const profileWithPhoto = profileRow ? await addSignedPhoto(profileRow) : null
      if (!active) return
      setProfile(profileWithPhoto)
      setProfileDraft(profileWithPhoto ? {
        display_name: profileWithPhoto.display_name ?? '',
        bio: profileWithPhoto.bio ?? '',
        academic_year: profileWithPhoto.academic_year ? String(profileWithPhoto.academic_year) : '',
        department: profileWithPhoto.department ?? '',
        gender: profileWithPhoto.gender ?? '',
        interests: (profileWithPhoto.interests ?? []).join(', '),
        campus_prompt: profileWithPhoto.campus_prompt ?? '',
        is_discoverable: profileWithPhoto.is_discoverable,
      } : null)
      setVerificationRequest(latestRequest)
      setIsAdmin(Boolean(adminResult))
    }

    loadAccount()
      .catch((error) => {
        if (active) setNotice(`Could not load your account: ${error.message ?? error}`)
      })
      .finally(() => {
        if (active) setAccountLoadedKey(`${userId}:${refreshKey}`)
      })

    return () => {
      active = false
    }
  }, [userId, refreshKey])

  useEffect(() => {
    if (!canQueryWorkspace) return undefined

    let active = true

    async function loadWorkspace() {
      const [discoverResult, requestResult, outgoingResult, swipeResult, matchResult, categoryResult, blocksResult] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, display_name, bio, academic_year, department, gender, interests, campus_prompt, photo_path, account_status')
          .eq('verification_status', 'approved')
          .eq('account_status', 'active')
          .eq('is_discoverable', true)
          .neq('id', userId)
          .limit(40),
        supabase
          .from('connection_requests')
          .select('id, sender_id, recipient_id, note, status, created_at')
          .eq('recipient_id', userId)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
        supabase
          .from('connection_requests')
          .select('recipient_id, status')
          .eq('sender_id', userId)
          .in('status', ['pending', 'accepted']),
        supabase
          .from('profile_swipes')
          .select('target_id')
          .eq('actor_id', userId),
        supabase
          .from('matches')
          .select('id, user_low_id, user_high_id, status')
          .or(`user_low_id.eq.${userId},user_high_id.eq.${userId}`),
        supabase.from('report_categories').select('code, label, description').order('label'),
        supabase
          .from('profile_blocks')
          .select('blocked_id, created_at')
          .eq('blocker_id', userId)
          .order('created_at', { ascending: false }),
      ])

      for (const result of [discoverResult, requestResult, outgoingResult, swipeResult, matchResult, categoryResult, blocksResult]) {
        if (result.error) throw result.error
      }

      const matches = matchResult.data ?? []
      const matchIds = matches.map((match) => match.id)
      let conversationRows = []
      if (matchIds.length) {
        const { data, error } = await supabase
          .from('conversations')
          .select('id, match_id')
          .in('match_id', matchIds)
        if (error) throw error
        conversationRows = data ?? []
      }

      const conversationIds = conversationRows.map((conversation) => conversation.id)
      let messageRows = []
      if (conversationIds.length) {
        const { data, error } = await supabase
          .from('messages')
          .select('id, conversation_id, sender_id, body, created_at')
          .in('conversation_id', conversationIds)
          .order('created_at', { ascending: true })
        if (error) throw error
        messageRows = data ?? []
      }

      const outgoingIds = new Set((outgoingResult.data ?? []).map((request) => request.recipient_id))
      const passedIds = new Set((swipeResult.data ?? []).map((swipe) => swipe.target_id))
      const pendingSenderIds = (requestResult.data ?? []).map((request) => request.sender_id)
      const ownBlockedIds = (blocksResult.data ?? []).map((block) => block.blocked_id)
      const matchUserIds = matches.map((match) => (
        match.user_low_id === userId ? match.user_high_id : match.user_low_id
      ))
      const matchedIdSet = new Set(matches
        .filter((match) => match.status === 'active')
        .map((match) => match.user_low_id === userId ? match.user_high_id : match.user_low_id)
        .filter((matchedId) => !ownBlockedIds.includes(matchedId)))
      const peopleIds = [...new Set([
        ...(discoverResult.data ?? []).filter((item) => !outgoingIds.has(item.id) && !passedIds.has(item.id)).map((item) => item.id),
        ...pendingSenderIds,
        ...matchUserIds,
        ...ownBlockedIds,
      ])]

      let peopleRows = []
      if (peopleIds.length) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, display_name, bio, academic_year, department, gender, interests, campus_prompt, photo_path, account_status')
          .in('id', peopleIds)
        if (error) throw error
        peopleRows = data ?? []
      }

      const people = await Promise.all(peopleRows.map(async (row, index) => (
        presentProfile(
          matchedIdSet.has(row.id) && row.account_status === 'active'
            ? await addSignedPhoto(row)
            : { ...row, photoUrl: '' },
          index,
        )
      )))
      const peopleById = new Map(people.map((person) => [person.id, person]))
      const conversationByMatch = new Map(conversationRows.map((row) => [row.match_id, row]))

      const nextConversations = matches
        .map((match) => {
          const conversation = conversationByMatch.get(match.id)
          const otherUserId = match.user_low_id === userId ? match.user_high_id : match.user_low_id
          const person = peopleById.get(otherUserId)
          if (!conversation || !person) return null
          return {
            id: conversation.id,
            matchId: match.id,
            status: ownBlockedIds.includes(otherUserId) || person.account_status !== 'active'
              ? 'blocked'
              : match.status,
            profile: person,
            messages: messageRows
              .filter((message) => message.conversation_id === conversation.id)
              .map((message) => ({
                ...message,
                text: message.body,
                sender: message.sender_id === userId ? 'you' : 'them',
                timestamp: message.created_at,
              })),
          }
        })
        .filter(Boolean)

      if (!active) return
      setDiscoverProfiles(
        (discoverResult.data ?? [])
          .filter((item) => (
            !outgoingIds.has(item.id)
            && !passedIds.has(item.id)
            && !ownBlockedIds.includes(item.id)
          ))
          .map((row, index) => peopleById.get(row.id) ?? presentProfile(row, index)),
      )
      setRequests((requestResult.data ?? []).map((request) => ({
        ...request,
        profile: peopleById.get(request.sender_id),
      })))
      setBlockedPeople(ownBlockedIds.map((blockedId) => peopleById.get(blockedId)).filter(Boolean))
      setConversations(nextConversations)
      setReportCategories(categoryResult.data ?? [])
      setActiveConversationId((current) => (
        nextConversations.some((conversation) => conversation.id === current)
          ? current
          : nextConversations[0]?.id ?? ''
      ))
    }

    loadWorkspace()
      .catch((error) => {
        if (!active) return
        if (error?.code === 'PGRST205' && error.message?.includes('profile_swipes')) {
          setNotice("Campus discovery needs the persistent swipes migration. Apply supabase/migrations/20261124000000_persistent_swipes_and_realtime.sql in Supabase SQL Editor. If it is already applied, run NOTIFY pgrst, 'reload schema'; then refresh.")
          return
        }
        setNotice(`Could not load app data: ${error.message ?? error}`)
      })
      .finally(() => {
        if (active) setWorkspaceLoadedKey(`${userId}:${refreshKey}`)
      })

    return () => {
      active = false
    }
  }, [userId, canQueryWorkspace, refreshKey])

  useEffect(() => {
    const conversationId = activeConversation?.id
    if (activeTab !== 'messages' || !conversationId || !userId) return undefined

    const channel = supabase
      .channel(`messages:${conversationId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, ({ new: message }) => {
        setConversations((current) => current.map((conversation) => {
          if (conversation.id !== conversationId || conversation.messages.some((item) => item.id === message.id)) return conversation
          return {
            ...conversation,
            messages: [...conversation.messages, {
              ...message,
              text: message.body,
              sender: message.sender_id === userId ? 'you' : 'them',
              timestamp: message.created_at,
            }],
          }
        }))
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setNotice('Live messages are temporarily unavailable. Please reopen this chat.')
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [activeTab, activeConversation?.id, userId])

  const signOut = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) setNotice(`Could not sign out: ${error.message}`)
  }

  const refreshAccount = () => setRefreshKey((value) => value + 1)

  const finishSwipe = async (swipeDirection) => {
    if (!topProfile || actionBusy || exit) return
    setActionBusy(true)
    setExit(swipeDirection)

    try {
      if (swipeDirection === 'nope') {
        const { error } = await supabase.from('profile_swipes').insert({
          actor_id: user.id,
          target_id: topProfile.id,
          action: 'pass',
        })
        if (error) throw error
      } else if (swipeDirection === 'like' || swipeDirection === 'super') {
        const { error } = await supabase.from('connection_requests').insert({
          sender_id: user.id,
          recipient_id: topProfile.id,
        })
        if (error) throw error
      }

      window.setTimeout(() => {
        setDiscoverProfiles((current) => current.filter((item) => item.id !== topProfile.id))
        setDrag({ x: 0, y: 0 })
        setExit(null)
        setActionBusy(false)
      }, 240)
    } catch (error) {
      setExit(null)
      setActionBusy(false)
      setNotice(`Could not save that action: ${error.message ?? error}`)
    }
  }

  const releaseCard = () => {
    if (!isDragging) return
    setIsDragging(false)
    pointerStart.current = null
    if (Math.abs(drag.x) > 110) finishSwipe(drag.x > 0 ? 'like' : 'nope')
    else if (drag.y < -120) finishSwipe('super')
    else setDrag({ x: 0, y: 0 })
  }

  const startPointer = (event) => {
    if (exit || actionBusy) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointerStart.current = { x: event.clientX, y: event.clientY }
    setIsDragging(true)
  }

  const movePointer = (event) => {
    if (!pointerStart.current || !isDragging) return
    setDrag({ x: event.clientX - pointerStart.current.x, y: event.clientY - pointerStart.current.y })
  }

  const respondToRequest = async (request, accepted) => {
    setActionBusy(true)
    const { data, error } = await supabase
      .from('connection_requests')
      .update({ status: accepted ? 'accepted' : 'declined' })
      .eq('id', request.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()

    setActionBusy(false)
    if (error) {
      setNotice(`Could not respond to the request: ${error.message}`)
      return
    }
    if (!data) {
      setNotice('This request has already been handled.')
      refreshAccount()
      return
    }
    setNotice(accepted ? 'Connection accepted. Your private chat is ready.' : 'Request declined.')
    refreshAccount()
  }

  const blockPerson = async (person) => {
    const confirmed = window.confirm(`Block ${person.name || 'this member'}? They won't be able to connect with or message you.`)
    if (!confirmed) return

    setActionBusy(true)
    const { error } = await supabase.from('profile_blocks').insert({
      blocker_id: user.id,
      blocked_id: person.id,
    })
    setActionBusy(false)
    if (error) {
      setNotice(`Could not block this member: ${error.message}`)
      return
    }

    onBlockedPerson(person)
    setNotice(`${person.name || 'This member'} has been blocked.`)
  }

  const unblockPerson = async (person) => {
    setActionBusy(true)
    const { error } = await supabase
      .from('profile_blocks')
      .delete()
      .eq('blocker_id', user.id)
      .eq('blocked_id', person.id)
    setActionBusy(false)
    if (error) {
      setNotice(`Could not unblock this member: ${error.message}`)
      return
    }
    refreshAccount()
    setNotice(`${person.name || 'This member'} has been unblocked.`)
  }

  const onBlockedPerson = (person) => {
    setDiscoverProfiles((current) => current.filter((item) => item.id !== person.id))
    setRequests((current) => current.filter((item) => item.sender_id !== person.id))
    setConversations((current) => current.map((conversation) => (
      conversation.profile.id === person.id ? { ...conversation, status: 'blocked' } : conversation
    )))
    setBlockedPeople((current) => current.some((item) => item.id === person.id) ? current : [person, ...current])
  }

  const sendMessage = async (event) => {
    event.preventDefault()
    const body = messageDraft.trim()
    if (!body || !activeConversation || activeConversation.status !== 'active') return

    setActionBusy(true)
    const { data, error } = await supabase
      .from('messages')
      .insert({
        conversation_id: activeConversation.id,
        sender_id: user.id,
        body,
      })
      .select('id, conversation_id, sender_id, body, created_at')
      .single()

    setActionBusy(false)
    if (error) {
      setNotice(`Could not send your message: ${error.message}`)
      return
    }

    setConversations((current) => current.map((conversation) => (
      conversation.id === activeConversation.id && !conversation.messages.some((message) => message.id === data.id)
        ? { ...conversation, messages: [...conversation.messages, { ...data, text: data.body, sender: 'you', timestamp: data.created_at }] }
        : conversation
    )))
    setMessageDraft('')
  }

  const saveProfile = async (event) => {
    event.preventDefault()
    if (!profileDraft) return

    const payload = {
      display_name: profileDraft.display_name.trim(),
      bio: profileDraft.bio.trim(),
      academic_year: profileDraft.academic_year ? Number(profileDraft.academic_year) : null,
      department: profileDraft.department.trim() || null,
      gender: profileDraft.gender || null,
      interests: profileDraft.interests.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 20),
      campus_prompt: profileDraft.campus_prompt.trim() || null,
      is_discoverable: profileDraft.is_discoverable,
    }

    setActionBusy(true)
    const { data, error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', user.id)
      .select('*')
      .single()
    setActionBusy(false)

    if (error) {
      setNotice(`Could not save your profile: ${error.message}`)
      return
    }

    try {
      setProfile(await addSignedPhoto(data))
      setNotice('Profile saved.')
      refreshAccount()
    } catch (photoError) {
      setNotice(`Profile saved, but its photo could not be loaded: ${photoError.message}`)
    }
  }

  const uploadProfilePhoto = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setNotice('Choose a JPG, PNG, or WebP image smaller than 5 MB.')
      return
    }

    const extension = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1]
    const path = `${user.id}/${crypto.randomUUID()}.${extension}`
    setActionBusy(true)
    const { error: uploadError } = await supabase.storage
      .from('profile-photos')
      .upload(path, file, { contentType: file.type })

    if (uploadError) {
      setActionBusy(false)
      setNotice(`Could not upload your photo: ${uploadError.message}`)
      return
    }

    const { data, error } = await supabase
      .from('profiles')
      .update({ photo_path: path })
      .eq('id', user.id)
      .select('*')
      .single()
    setActionBusy(false)

    if (error) {
      await supabase.storage
        .from('profile-photos')
        .remove([path])
      setNotice(`Photo uploaded, but profile update failed: ${error.message}`)
      return
    }

    try {
      setProfile(await addSignedPhoto(data))
      setNotice('Profile photo updated.')
    } catch (photoError) {
      setNotice(`Photo saved, but could not be displayed: ${photoError.message}`)
    }
  }

  const submitReport = async (event) => {
    event.preventDefault()
    if (!reportTarget || !reportCategory || reportDetails.trim().length < 10) return

    setReportBusy(true)
    const { error } = await supabase.from('reports').insert({
      reporter_id: user.id,
      reported_user_id: reportTarget.id,
      category_code: reportCategory,
      details: reportDetails.trim(),
    })
    setReportBusy(false)

    if (error) {
      setNotice(`Could not submit the report: ${error.message}`)
      return
    }

    setReportTarget(null)
    setReportDetails('')
    setNotice('Report submitted privately for review.')
  }

  if (!authReady || accountLoading) {
    return (
      <main className="account-state member-account-state" data-theme={theme}>
        <ThemeToggle theme={theme} onToggleTheme={toggleTheme} />
        <span className="brand-mark">b</span>
        <p>Connecting to Bloom…</p>
      </main>
    )
  }

  if (!user || recoveryMode) {
    return (
      <>
        <AuthPanel
          onNotice={setNotice}
          recoverySession={recoveryMode}
          onRecoveryComplete={() => setRecoveryMode(false)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        {notice && <Notice message={notice} onDismiss={() => setNotice('')} />}
      </>
    )
  }

  if (!profile) {
    return (
      <AccountState
        title="Your profile is still being set up"
        detail="We couldn't find the profile created for this account. Refresh to try again, or contact the administrator."
        onRefresh={refreshAccount}
        onSignOut={signOut}
        theme={theme}
        onToggleTheme={toggleTheme}
        notice={notice}
        onDismissNotice={() => setNotice('')}
      />
    )
  }

  if (profile.account_status === 'suspended' && !isAdmin) {
    return (
      <AccountState
        title="Account access is paused"
        detail="Please contact the campus moderation team if you believe this is a mistake."
        onSignOut={signOut}
        theme={theme}
        onToggleTheme={toggleTheme}
        notice={notice}
        onDismissNotice={() => setNotice('')}
      />
    )
  }

  const canUseCampusApp = profile.verification_status === 'approved' && profile.account_status === 'active'

  if (isAdmin && !canUseCampusApp) {
    return <AdminEntry onSignOut={signOut} />
  }

  if (!isAdmin && profile.verification_status !== 'approved') {
    return (
      <>
        <VerificationPanel
          user={user}
          request={verificationRequest}
          onSubmitted={refreshAccount}
          onRefresh={refreshAccount}
          onSignOut={signOut}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        {notice && <Notice message={notice} onDismiss={() => setNotice('')} />}
      </>
    )
  }

  return (
    <main className="swipe-app" data-theme={theme}>
      <header className="swipe-header">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setActiveTab('discover') }} aria-label="Bloom home">
          <span className="brand-mark">b</span><span>bloom</span><small>BMSIT</small>
        </a>
        <nav className="text-tabs" aria-label="App navigation">
          {canUseCampusApp && [
            ['discover', 'Discover'],
            ['requests', `Requests${requests.length ? ` · ${requests.length}` : ''}`],
            ['messages', `Messages${conversations.length ? ` · ${conversations.length}` : ''}`],
            ['profile', 'Profile'],
          ].map(([tab, label]) => (
            <button className={activeTab === tab ? 'text-tab active' : 'text-tab'} onClick={() => setActiveTab(tab)} key={tab}>
              {label}
            </button>
          ))}
          {isAdmin && <a className="text-tab portal-tab" href="/admin.html">Admin portal</a>}
        </nav>
        <div className="header-account">
          <ThemeToggle
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <span className="campus-pill"><i /> {canUseCampusApp ? 'BMSIT campus' : 'Admin portal'}</span>
          <button className="sign-out-button" onClick={signOut}>Sign out</button>
        </div>
      </header>

      {activeTab === 'discover' && canUseCampusApp && (
        <section className="discover-view">
          <div className="swipe-intro">
            <span className="eyebrow">YOUR CAMPUS, A LITTLE CLOSER</span>
            <h1>Meet someone<br /><em>worth knowing.</em></h1>
            <p>Discover verified BMSIT students and keep things at your own pace.</p>
            <div className="privacy-promise"><span>✦</span> Show up as your alias. Your legal name stays private, and you choose what to share after a match.</div>
          </div>

          <div className="discovery-column">
            <div className="deck-heading"><span>APPROVED CAMPUS PROFILES</span><span>{discoverProfiles.length}</span></div>
            <section className="deck-area" aria-label="Campus profiles">
              {workspaceLoading ? (
                <div className="deck-empty"><h2>Loading campus profiles…</h2></div>
              ) : topProfile ? (
                <div className="card-stack">
                  {discoverProfiles.slice(1, 4).map((item, index) => (
                    <div className={`stack-card stack-${Math.min(index + 1, 3)}`} key={item.id} />
                  ))}
                  <article
                    className={`swipe-card ${isDragging ? 'dragging' : ''} ${exit ? `exiting-${exit}` : ''}`}
                    style={{ transform: exit ? undefined : `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x / 18}deg)` }}
                    onPointerDown={startPointer}
                    onPointerMove={movePointer}
                    onPointerUp={releaseCard}
                    onPointerCancel={releaseCard}
                  >
                    <div className={`card-art avatar-${topProfile.color}`}>
                      {topProfile.photoUrl ? <img src={topProfile.photoUrl} alt="" /> : <span>{topProfile.initials}</span>}
                      <span className="art-orbit orbit-one" />
                      <span className="art-orbit orbit-two" />
                      <span className="art-sparkle">✦</span>
                      <span className="card-badge">BMSIT <i /> VERIFIED</span>
                      <span className={`swipe-stamp stamp-like ${direction === 'like' ? 'stamp-visible' : ''}`}>LIKE</span>
                      <span className={`swipe-stamp stamp-nope ${direction === 'nope' ? 'stamp-visible' : ''}`}>PASS</span>
                      <span className={`swipe-stamp stamp-super ${direction === 'super' ? 'stamp-visible' : ''}`}>SUPER LIKE</span>
                    </div>
                    <div className="card-copy">
                      <div className="card-heading">
                        <div><h2>{topProfile.name}</h2><p>{topProfile.detail}</p></div>
                        <span className="private-mark">✦ Verified</span>
                      </div>
                      <p className="bio-copy">{topProfile.note || 'A new campus connection.'}</p>
                      {topProfile.prompt && <div className="prompt-row"><span>THEIR CAMPUS PROMPT</span><strong>{topProfile.prompt}</strong></div>}
                      {topProfile.tags.length > 0 && <div className="tag-row">{topProfile.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
                      <div className="safety-row">
                        <span>Keep it kind, keep it campus.</span>
                        <button onClick={(event) => { event.stopPropagation(); blockPerson(topProfile) }} disabled={actionBusy}>Block</button>
                        <button onClick={(event) => { event.stopPropagation(); setReportTarget(topProfile); setReportCategory(reportCategories[0]?.code ?? '') }}>Report</button>
                      </div>
                    </div>
                  </article>
                </div>
              ) : (
                <div className="deck-empty">
                  <div className="empty-mark">✦</div>
                  <h2>No campus profiles yet.</h2>
                  <p>Only profiles that belong to approved accounts appear here. Check back after more students join.</p>
                </div>
              )}
            </section>
            {topProfile && (
              <>
                <div className="deck-actions">
                  <button className="deck-action action-nope" onClick={() => finishSwipe('nope')} disabled={actionBusy} aria-label="Pass">×</button>
                  <button className="deck-action action-like" onClick={() => finishSwipe('like')} disabled={actionBusy} aria-label="Like">♥</button>
                  <button className="deck-action action-super" onClick={() => finishSwipe('super')} disabled={actionBusy} aria-label="Super like">★</button>
                </div>
                <div className="deck-hint">Swipe to meet someone · Pass or like a verified profile</div>
              </>
            )}
          </div>
        </section>
      )}

      {activeTab === 'requests' && canUseCampusApp && (
        <section className="tab-panel requests-panel">
          <div className="section-heading"><span className="eyebrow">A LITTLE SPARK?</span><h1>Connection requests</h1><p>Accept to start a private chat. Your personal details stay yours.</p></div>
          {requests.length ? requests.map((request) => (
            <article className="request-card" key={request.id}>
              <div className={`request-avatar avatar-${request.profile?.color ?? 'coral'}`}>
                {request.profile?.photoUrl ? <img src={request.profile.photoUrl} alt="" /> : request.profile?.initials ?? 'B'}
              </div>
              <div className="request-copy">
                <strong>{request.profile?.name ?? 'Campus member'}</strong>
                <span>{request.profile?.detail ?? 'Verified BMSIT student'}</span>
                <p>{request.note || 'Would like to connect with you.'}</p>
              </div>
              <div className="request-actions">
                <button onClick={() => respondToRequest(request, true)} disabled={actionBusy}>Accept <span>♥</span></button>
                <button onClick={() => respondToRequest(request, false)} disabled={actionBusy}>Not now</button>
                <button onClick={() => blockPerson({
                  ...request.profile,
                  id: request.sender_id,
                  name: request.profile?.name || 'this member',
                })} disabled={actionBusy}>Block</button>
              </div>
            </article>
          )) : <div className="request-empty"><span>✦</span><strong>No requests yet</strong><p>New connection requests from approved students will appear here.</p></div>}
        </section>
      )}

      {activeTab === 'messages' && canUseCampusApp && (
        <section className="messages-panel">
          <div className="section-heading messages-heading"><span className="eyebrow">YOUR PRIVATE CORNER</span><h1>Messages</h1><p>Only matched students can read and send messages in a conversation.</p></div>
          <div className="messages-layout">
            <aside className="conversation-sidebar">
              <h2>Chats <span>{conversations.length}</span></h2>
              {conversations.length ? conversations.map((conversation) => {
                const lastMessage = conversation.messages.at(-1)
                return (
                  <button
                    className={`conversation-preview ${activeConversation?.id === conversation.id ? 'selected' : ''}`}
                    key={conversation.id}
                    onClick={() => setActiveConversationId(conversation.id)}
                  >
                    <span className={`conversation-avatar avatar-${conversation.profile.color}`}>
                      {conversation.profile.photoUrl ? <img src={conversation.profile.photoUrl} alt="" /> : conversation.profile.initials}
                    </span>
                    <span className="conversation-preview-copy">
                      <strong>{conversation.profile.name}</strong>
                      <span>{lastMessage?.text ?? 'Start the conversation!'}</span>
                    </span>
                    {conversation.status === 'active' && <span className="online-dot" />}
                  </button>
                )
              }) : <p className="conversation-empty">Accepted connection requests will appear here.</p>}
            </aside>
            <section className="chat-window" aria-label="Conversation">
              {activeConversation ? (
                <>
                  <header className="chat-header">
                    <span className={`conversation-avatar avatar-${activeConversation.profile.color}`}>
                      {activeConversation.profile.photoUrl ? <img src={activeConversation.profile.photoUrl} alt="" /> : activeConversation.profile.initials}
                    </span>
                    <span><strong>{activeConversation.profile.name}</strong><small>{activeConversation.profile.detail} · Verified</small></span>
                    <span className="chat-private">🔒 Private chat</span>
                    {activeConversation.status === 'active' && <button className="chat-block-button" onClick={() => blockPerson(activeConversation.profile)} disabled={actionBusy}>Block</button>}
                  </header>
                  <div className="chat-messages" aria-live="polite">
                    {activeConversation.messages.length === 0 && <div className="chat-date">Your campus connection starts here</div>}
                    {activeConversation.messages.map((message) => (
                      <article className={`message-bubble ${message.sender === 'you' ? 'from-you' : 'from-them'}`} key={message.id}>
                        <p>{message.text}</p><time dateTime={message.timestamp}>{formatMessageTime(message.timestamp)}</time>
                      </article>
                    ))}
                  </div>
                  {activeConversation.status === 'active' ? (
                    <>
                      <div className="icebreakers">
                        <span>Need an opener?</span>
                        {['☕ Coffee sometime?', '📚 Library or café?', '🎧 What are you listening to?'].map((prompt) => (
                          <button key={prompt} onClick={() => setMessageDraft((current) => current ? `${current} ${prompt}` : prompt)}>{prompt}</button>
                        ))}
                      </div>
                      <form className="message-form" onSubmit={sendMessage}>
                        <label className="sr-only" htmlFor="message-input">Write a message</label>
                        <input id="message-input" value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} placeholder="Write something nice..." autoComplete="off" maxLength={5000} />
                        <button type="submit" disabled={!messageDraft.trim() || actionBusy}>Send <span>↗</span></button>
                      </form>
                    </>
                  ) : <p className="chat-footnote">This conversation is paused. You can still read its message history.</p>}
                  <p className="chat-footnote">Take it at your own pace. Never share personal details unless you feel ready.</p>
                </>
              ) : (
                <div className="chat-placeholder"><span>💌</span><h2>Your next favorite conversation starts here.</h2><p>Accept a connection request to open a private chat.</p></div>
              )}
            </section>
          </div>
        </section>
      )}

      {activeTab === 'profile' && canUseCampusApp && profileDraft && (
        <section className="tab-panel profile-panel">
          <div className="section-heading"><span className="eyebrow">YOUR PROFILE</span><h1>Make your introduction.</h1><p>Share a little of what makes you, you. You’re always in control of what you share.</p></div>
          <div className="profile-photo-wrap">
            {profile.photoUrl ? <img src={profile.photoUrl} alt="Your profile" /> : <div className="profile-initials">{getInitials(profile.display_name)}</div>}
            <label className="upload-link">Change profile photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadProfilePhoto} /></label>
            <small>JPG, PNG, or WebP · up to 5 MB · private campus storage</small>
          </div>
          <form onSubmit={saveProfile}>
            <div className="form-grid">
              <label>Profile alias (shown before you match)<input required maxLength={80} value={profileDraft.display_name} onChange={(event) => setProfileDraft({ ...profileDraft, display_name: event.target.value })} /></label>
              <label>Year<select value={profileDraft.academic_year} onChange={(event) => setProfileDraft({ ...profileDraft, academic_year: event.target.value })}><option value="">Select year</option><option value="1">1st year</option><option value="2">2nd year</option><option value="3">3rd year</option><option value="4">4th year</option><option value="5">5th year</option><option value="6">6th year</option></select></label>
              <label>Department<input maxLength={100} value={profileDraft.department} onChange={(event) => setProfileDraft({ ...profileDraft, department: event.target.value })} placeholder="e.g. CSE" /></label>
              <label>Gender<select value={profileDraft.gender} onChange={(event) => setProfileDraft({ ...profileDraft, gender: event.target.value })}><option value="">Prefer not to say</option><option>Woman</option><option>Man</option><option>Non-binary</option><option>Prefer not to say</option></select></label>
              <label className="full-field">About me<textarea maxLength={1000} value={profileDraft.bio} onChange={(event) => setProfileDraft({ ...profileDraft, bio: event.target.value })} placeholder="A few honest lines about you" rows="3" /></label>
              <label className="full-field">Interests<input maxLength={500} value={profileDraft.interests} onChange={(event) => setProfileDraft({ ...profileDraft, interests: event.target.value })} placeholder="Music, coding, chai, films..." /></label>
              <label className="full-field">Campus prompt<input maxLength={300} value={profileDraft.campus_prompt} onChange={(event) => setProfileDraft({ ...profileDraft, campus_prompt: event.target.value })} placeholder="A green flag, perfect Sunday, or something you're learning..." /></label>
              <label className="discoverable-toggle"><input type="checkbox" checked={profileDraft.is_discoverable} onChange={(event) => setProfileDraft({ ...profileDraft, is_discoverable: event.target.checked })} /> Show my profile in campus discovery</label>
            </div>
            <div className="verification-box">
              <strong>Verified campus account</strong>
              <p>{user.email}</p>
            </div>
            <button className="save-profile" type="submit" disabled={actionBusy}>Save profile <span>✓</span></button>
          </form>
          <section className="blocked-members">
            <div>
              <h2>Blocked members</h2>
              <p>Blocked members can't send you requests or messages. You can unblock them here.</p>
            </div>
            {blockedPeople.length ? blockedPeople.map((person) => (
              <div className="blocked-member-row" key={person.id}>
                <span>{person.name || 'Campus member'}</span>
                <button type="button" onClick={() => unblockPerson(person)} disabled={actionBusy}>Unblock</button>
              </div>
            )) : <p className="blocked-members-empty">You haven't blocked anyone.</p>}
          </section>
        </section>
      )}

      {workspaceLoading && <div className="workspace-loading" role="status">Syncing with Supabase…</div>}

      {reportTarget && (
        <div className="modal-backdrop" role="presentation" onClick={() => setReportTarget(null)}>
          <form className="report-dialog" role="dialog" aria-modal="true" aria-labelledby="report-title" onSubmit={submitReport} onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" type="button" onClick={() => setReportTarget(null)} aria-label="Close report form">×</button>
            <span className="eyebrow">PRIVATE TO THE MODERATION TEAM</span>
            <h2 id="report-title">Report {reportTarget.name}</h2>
            <label>Issue type
              <select required value={reportCategory} onChange={(event) => setReportCategory(event.target.value)}>
                <option value="">Choose a category</option>
                {reportCategories.map((category) => <option value={category.code} key={category.code}>{category.label}</option>)}
              </select>
            </label>
            <label>What happened?
              <textarea required minLength={10} maxLength={5000} value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} rows="5" />
            </label>
            <button className="save-profile" type="submit" disabled={reportBusy || reportDetails.trim().length < 10}>
              {reportBusy ? 'Submitting…' : 'Submit report'}
            </button>
          </form>
        </div>
      )}

      <footer className="app-footer">Made for campus connections <span>✦</span> Stay kind. Stay safe.</footer>
      {notice && <Notice message={notice} onDismiss={() => setNotice('')} />}
    </main>
  )
}

function AdminEntry({ onSignOut }) {
  return (
    <main className="account-state">
      <span className="brand-mark">b</span>
      <h1>Administrator account</h1>
      <p>Your admin account can manage verification and reports in the separate moderation portal.</p>
      <div className="account-state-actions">
        <a className="account-submit" href="/admin.html">Open admin portal</a>
        <button className="text-action" onClick={onSignOut}>Sign out</button>
      </div>
    </main>
  )
}

function AccountState({ title, detail, onRefresh, onSignOut, notice, onDismissNotice, theme, onToggleTheme }) {
  return (
    <>
      <main className="account-state member-account-state" data-theme={theme}>
        <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
        <span className="brand-mark">b</span>
        <h1>{title}</h1>
        <p>{detail}</p>
        <div className="account-state-actions">
          {onRefresh && <button className="save-profile" onClick={onRefresh}>Try again</button>}
          <button className="text-action" onClick={onSignOut}>Sign out</button>
        </div>
      </main>
      {notice && <Notice message={notice} onDismiss={onDismissNotice} />}
    </>
  )
}

function Notice({ message, onDismiss }) {
  return <div className="safety-notice" role="status">{message}<button onClick={onDismiss} aria-label="Dismiss message">×</button></div>
}

export default App
