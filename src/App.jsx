import { useState } from 'react'
import './App.css'

const profiles = [
  { id: 1, initials: 'AR', name: 'Anonymous 01', branch: 'ISE · 3rd year', note: 'Late-night chai, indie playlists, and conversations that go somewhere.', tags: ['Design', 'Music', 'Slow mornings'], score: 94, color: 'coral' },
  { id: 2, initials: 'KM', name: 'Anonymous 02', branch: 'CSE · 2nd year', note: 'Looking for someone who enjoys building things and getting lost in bookstores.', tags: ['Build in public', 'Books', 'Tennis'], score: 89, color: 'blue' },
  { id: 3, initials: 'NS', name: 'Anonymous 03', branch: 'ECE · 4th year', note: 'A little introverted, very curious. Always up for a walk around campus.', tags: ['Photography', 'Coffee', 'Film'], score: 86, color: 'yellow' },
]

function App() {
  const [activeTab, setActiveTab] = useState('Discover')
  const [liked, setLiked] = useState([])
  const [toast, setToast] = useState('')
  const [showPlans, setShowPlans] = useState(false)

  const handleLike = (profile) => {
    setLiked((current) => current.includes(profile.id) ? current.filter((id) => id !== profile.id) : [...current, profile.id])
    setToast(liked.includes(profile.id) ? 'Removed from your shortlist' : 'Added to your shortlist')
    window.setTimeout(() => setToast(''), 2200)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">b</span><span>bloom</span><small>BMSIT</small></div>
        <div className="profile-chip"><div className="mini-avatar">YU</div><div><strong>Your profile</strong><span>fully anonymous</span></div><span className="online-dot" /></div>
        <nav className="nav-list" aria-label="Main navigation">
          {['Discover', 'Shortlist', 'Messages'].map((item) => <button className={activeTab === item ? 'nav-item active' : 'nav-item'} onClick={() => setActiveTab(item)} key={item}><span className={`nav-icon ${item.toLowerCase()}`} />{item}<span className="nav-count">{item === 'Discover' ? '12' : item === 'Shortlist' ? liked.length || '' : '2'}</span></button>)}
        </nav>
        <div className="sidebar-bottom"><button className="nav-item"><span className="nav-icon settings" />Settings</button><button className="help-link">? <span>How anonymity works</span></button></div>
      </aside>

      <main className="main-content">
        <header className="topbar"><div><p className="eyebrow">BMSIT · ANONYMOUS CAMPUS MATCHING</p><h1>Find your kind of person.</h1></div><div className="top-actions"><button className="icon-button" aria-label="Notifications">♧<span className="notification-dot" /></button><button className="user-button"><span className="mini-avatar peach">YU</span><span>Yuvaraj</span><span className="chevron">⌄</span></button></div></header>

        <section className="notice"><span className="lock-icon">⌑</span><div><strong>You are anonymous by default.</strong><span>Your name, photo and contact details stay hidden until you choose to reveal them.</span></div><button onClick={() => setToast('Your privacy is always in your hands')}>Learn more <span>↗</span></button></section>

        {activeTab === 'Discover' && <>
          <section className="discovery-heading"><div><span className="section-label">CURATED FOR YOU</span><h2>People you might like</h2></div><div className="filter-row"><button className="filter active-filter">Best match <span>⌄</span></button><button className="filter">All branches <span>⌄</span></button><button className="filter-icon" aria-label="Filter">≡</button></div></section>
          <div className="profile-grid">{profiles.map((profile) => <article className="profile-card" key={profile.id}><div className={`avatar avatar-${profile.color}`}><span>{profile.initials}</span><i /></div><div className="match-score"><span>{profile.score}%</span> match</div><div className="profile-body"><div className="profile-title"><div><h3>{profile.name}</h3><p>{profile.branch}</p></div><button className={liked.includes(profile.id) ? 'like-button liked' : 'like-button'} onClick={() => handleLike(profile)} aria-label={`Shortlist ${profile.name}`}>{liked.includes(profile.id) ? '♥' : '♡'}</button></div><p className="profile-note">{profile.note}</p><div className="tag-row">{profile.tags.map((tag) => <span key={tag}>{tag}</span>)}</div><div className="card-footer"><span className="muted-label">CONTACT HIDDEN</span><button className="reveal-button" onClick={() => setShowPlans(true)}>View profile <span>→</span></button></div></div></article>)}</div>
          <div className="bottom-prompt"><span className="sparkle">✦</span><div><strong>Want better matches?</strong><span>Tell us a little more about what you’re looking for.</span></div><button onClick={() => setToast('Profile preferences are coming next')}>Update preferences <span>→</span></button></div>
        </>}
        {activeTab === 'Shortlist' && <section className="empty-state"><div className="empty-icon">♡</div><h2>Your shortlist</h2><p>{liked.length ? `${liked.length} profile${liked.length > 1 ? 's' : ''} saved for later.` : 'Save profiles you feel curious about and they’ll show up here.'}</p><button className="primary-button" onClick={() => setActiveTab('Discover')}>Browse matches <span>→</span></button></section>}
        {activeTab === 'Messages' && <section className="empty-state"><div className="empty-icon message-icon">⌁</div><h2>Private conversations</h2><p>When you both like each other, a conversation starts here. Your identity stays hidden.</p><button className="primary-button" onClick={() => setActiveTab('Discover')}>Find someone new <span>→</span></button></section>}
      </main>

      {showPlans && <div className="modal-backdrop" onClick={() => setShowPlans(false)}><section className="plans-modal" onClick={(event) => event.stopPropagation()}><button className="close-button" onClick={() => setShowPlans(false)}>×</button><span className="section-label">OPTIONAL REVEALS</span><h2>Choose your next step.</h2><p className="modal-copy">Stay anonymous as long as you like. Reveal only when it feels mutual.</p><div className="plan-option"><div><strong>Instagram reveal</strong><span>Weekly access · reveal your IG handle</span></div><b>₹20 <small>/ week</small></b><button onClick={() => setToast('Instagram reveal selected')}>Choose</button></div><div className="plan-option"><div><strong>WhatsApp reveal</strong><span>One-time access · reveal your number</span></div><b>₹500 <small>one-time</small></b><button onClick={() => setToast('WhatsApp reveal selected')}>Choose</button></div><p className="payment-note">Payments are only charged after both people agree to connect.</p></section></div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

export default App
