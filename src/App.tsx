import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import './App.css'
import './GGTV.css'
import './Dashboard.css'
import AuthProvider from './AuthProvider'
import { useAuth, type StudioTab } from './auth'
import WatchPage from './WatchPage'
import PrivacyPage from './PrivacyPage'
import SupportPage from './SupportPage'
import StudioPage from './StudioPage'
import SignInAgain from './studio/SignInAgain'
import LoginPage from './studio/LoginPage'
import StudioLayout from './studio/StudioLayout'
import SwitcherProvider from './studio/SwitcherProvider'
import OverviewPage from './studio/OverviewPage'
import PreviewPage from './studio/PreviewPage'
import SchedulePage from './studio/SchedulePage'
import PlaylistsPage from './studio/PlaylistsPage'
import GuestsPage from './studio/GuestsPage'
import SettingsPage from './studio/SettingsPage'
import VirtualStudioPage from './studio/VirtualStudioPage'
import StaffPage from './studio/StaffPage'
import GuestPage from './GuestPage'
import HostPage from './HostPage'
import ChatPage from './ChatPage'
import ChatWindow from './studio/ChatWindow'
import ggHighTechLogo from './assets/gghightech-logo.jpg'

function ViewerLayout() {
  const [clock, setClock] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="GGTV home">
          <img className="brand-logo" src="/logo.png" alt="GGTV" />
        </Link>

        <nav className="viewer-nav" aria-label="Site">
          <NavLink to="/" end>Watch</NavLink>
          <NavLink to="/support">Support</NavLink>
          <NavLink to="/privacy">Privacy</NavLink>
        </nav>

        <div className="topbar-status">
          <span className="status-light" />
          <span>BROADCAST NETWORK</span>
          <time>{clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
        </div>
      </header>

      <Outlet />

      <footer className="site-footer">
        <p className="site-footer-copy">© {clock.getFullYear()} Good Gospel Television (GGTV). All rights reserved.</p>
        <a className="site-footer-parent" href="https://www.gghightech.org/" target="_blank" rel="noopener">
          <span>A <strong>GGHighTech</strong> company</span>
          <img src={ggHighTechLogo} alt="" width="40" height="40" />
        </a>
      </footer>
    </div>
  )
}

function RequireLogin({ children }: { children: React.ReactNode }) {
  const { user, checking, expired } = useAuth()
  const location = useLocation()

  if (checking) return <div className="dash-loading">Checking studio session…</div>
  if (!user) return <Navigate to="/studio/login" replace state={{ from: location.pathname }} />
  return <>{children}{expired && <SignInAgain />}</>
}

// A studio tab the signed-in staff member wasn't given shows a note instead of the page.
function RequirePage({ page, children }: { page: StudioTab; children: React.ReactNode }) {
  const { can } = useAuth()
  if (can(page)) return children
  return (
    <main className="studio-page">
      <header className="studio-heading"><div><div className="eyebrow">GGTV STUDIO</div><h1>No access</h1></div></header>
      <p className="empty-note">Your staff account can't use this tab. Ask an admin to add it on the Staff page. <Link to="/studio">Back to Overview</Link></p>
    </main>
  )
}

function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/studio/login" element={<LoginPage />} />
        <Route path="/guest/:token" element={<GuestPage />} />
        <Route path="/host/:token" element={<HostPage />} />
        <Route path="/chat" element={<ChatPage />} />
        {/* The chat popup stays outside the switcher: a second switcher would take over guests and the output. */}
        <Route path="/studio/chat" element={<RequireLogin><RequirePage page="chat"><ChatWindow /></RequirePage></RequireLogin>} />
        {/* The switcher lives above the studio pages so sources and the output survive navigation. */}
        <Route path="/studio" element={<RequireLogin><SwitcherProvider><StudioLayout /></SwitcherProvider></RequireLogin>}>
          <Route index element={<OverviewPage />} />
          <Route path="live" element={<RequirePage page="live"><StudioPage /></RequirePage>} />
          <Route path="preview" element={<RequirePage page="preview"><PreviewPage /></RequirePage>} />
          <Route path="switcher" element={<Navigate to="/studio/live" replace />} />
          <Route path="schedule" element={<RequirePage page="schedule"><SchedulePage /></RequirePage>} />
          <Route path="playlists" element={<RequirePage page="playlists"><PlaylistsPage /></RequirePage>} />
          <Route path="guests" element={<RequirePage page="guests"><GuestsPage /></RequirePage>} />
          <Route path="virtual" element={<RequirePage page="virtual"><VirtualStudioPage /></RequirePage>} />
          <Route path="staff" element={<RequirePage page="staff"><StaffPage /></RequirePage>} />
          <Route path="settings" element={<RequirePage page="settings"><SettingsPage /></RequirePage>} />
          <Route path="*" element={<Navigate to="/studio" replace />} />
        </Route>
        <Route element={<ViewerLayout />}>
          <Route path="/" element={<WatchPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="*" element={<WatchPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  )
}

export default App
