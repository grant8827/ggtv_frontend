import type { MouseEvent } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { CalendarClock, ExternalLink, LayoutDashboard, ListVideo, LogOut, MessageCircle, Mic, MonitorPlay, RadioTower, Settings, Sparkles, UserCog, Users, Volume2 } from 'lucide-react'
import { useAuth, type StudioTab } from '../auth'
import { useSwitcher } from './switcherContext'
import PageErrorBoundary from './PageErrorBoundary'

// page: the permission a staff member needs to see the tab (none for Overview).
const links: { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean; page?: StudioTab }[] = [
  { to: '/studio', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/studio/live', label: 'Go live', icon: RadioTower, page: 'live' },
  { to: '/studio/preview', label: 'Preview', icon: MonitorPlay, page: 'preview' },
  { to: '/studio/schedule', label: 'Schedule', icon: CalendarClock, page: 'schedule' },
  { to: '/studio/playlists', label: 'Playlists', icon: ListVideo, page: 'playlists' },
  { to: '/studio/guests', label: 'Guests', icon: Users, page: 'guests' },
  { to: '/studio/virtual', label: 'Virtual Studio', icon: Sparkles, page: 'virtual' },
  { to: '/studio/staff', label: 'Staff', icon: UserCog, page: 'staff' },
  { to: '/studio/settings', label: 'Settings', icon: Settings, page: 'settings' },
]

// Opens the chat in its own small window, or brings it to the front if it is already open.
function openChatWindow(event: MouseEvent) {
  const popup = window.open('', 'ggtv-chat', 'popup,width=440,height=720')
  // A blocked popup falls back to the link itself, which opens a tab.
  if (!popup) return
  event.preventDefault()
  if (popup.location.pathname !== '/studio/chat') popup.location.href = '/studio/chat'
  popup.focus()
}

function StudioLayout() {
  const { session, can, logout } = useAuth()
  const { pathname } = useLocation()
  const { output, live, guests, virtualStudio, chat } = useSwitcher()
  const badges: Record<string, string | null> = {
    '/studio/live': live?.isLive ? 'ON AIR' : output.state === 'streaming' ? 'SENDING' : null,
    '/studio/guests': guests.length ? `${guests.length} IN` : null,
    '/studio/virtual': virtualStudio.enabled ? 'ON' : null,
  }

  return (
    <div className="dash-shell">
      <aside className="dash-sidebar">
        <div className="brand dash-brand">
          <img className="brand-logo" src="/logo.png" alt="GGTV" />
          <span className="dash-brand-sub">STUDIO</span>
        </div>

        <nav className="dash-nav" aria-label="Studio navigation">
          {links.filter(({ page }) => !page || can(page)).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => isActive ? 'dash-link active' : 'dash-link'}>
              <Icon size={16} /> <span>{label}</span>
              {badges[to] && <small className={badges[to] === 'ON AIR' ? 'nav-badge live' : 'nav-badge'}>{badges[to]}</small>}
            </NavLink>
          ))}
          {can('chat') && (
            <a className="dash-link" href="/studio/chat" target="ggtv-chat" onClick={openChatWindow} title="Opens the live chat in its own window">
              <MessageCircle size={16} /> <span>Chat</span>
              {chat?.open && <small className="nav-badge">{chat.viewers} IN</small>}
            </a>
          )}
        </nav>

        <div className="dash-sidebar-footer">
          <a className="dash-link" href="/" target="_blank" rel="noreferrer"><ExternalLink size={15} /> <span>View channel</span></a>
          <div className="dash-user">
            <span className="dash-avatar">{session?.name.slice(0, 1).toUpperCase()}</span>
            <span className="dash-user-name" title={session?.role === 'admin' ? 'Admin' : 'Staff'}>{session?.name}</span>
            <button className="dash-icon-button" type="button" onClick={() => void logout()} aria-label="Sign out" title="Sign out"><LogOut size={15} /></button>
          </div>
        </div>
      </aside>

      <div className="dash-main">
        {guests.length > 0 && output.audioBlocked && (
          <div className="studio-sound-alert" role="alert">
            <Volume2 size={15} />
            <span>Sound is paused by the browser, so you can't hear guests and they can't hear you.</span>
            <button className="button button-primary" type="button" onClick={output.unlockAudio}>TURN SOUND ON</button>
          </div>
        )}
        {guests.length > 0 && !output.audioBlocked && !output.micOn && (
          <div className="studio-sound-alert" role="status">
            <Mic size={15} />
            <span>Your mic is off, so guests can't hear you.</span>
            <button className="button button-primary" type="button" onClick={() => void output.turnMicOn()}>TURN MIC ON</button>
          </div>
        )}
        <PageErrorBoundary key={pathname}><Outlet /></PageErrorBoundary>
      </div>
    </div>
  )
}

export default StudioLayout
