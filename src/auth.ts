import { createContext, useContext } from 'react'

// Studio tabs an admin can give a staff member (Settings and Staff are admin-only).
export const STAFF_PAGES = [
  { id: 'live', label: 'Go live' },
  { id: 'preview', label: 'Preview' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'guests', label: 'Guests' },
  { id: 'virtual', label: 'Virtual Studio' },
  { id: 'chat', label: 'Chat' },
] as const

export type StaffTab = (typeof STAFF_PAGES)[number]['id']
export type StudioTab = StaffTab | 'settings' | 'staff'

export type StudioSession = {
  user: string
  name: string
  role: 'admin' | 'staff'
  permissions: StaffTab[]
}

export type AuthState = {
  user: string | null
  session: StudioSession | null
  checking: boolean
  // The sign-in ran out while the studio was open. The studio stays up (and on air) behind a sign-in box.
  expired: boolean
  can: (page: StudioTab) => boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth() {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}
