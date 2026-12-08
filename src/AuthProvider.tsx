import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, UNAUTHORIZED_EVENT } from './api'
import { AuthContext, type StaffTab, type StudioTab, type StudioSession } from './auth'

function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StudioSession | null>(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    api<StudioSession>('/auth/session')
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setChecking(false))

    const signedOut = () => setSession(null)
    window.addEventListener(UNAUTHORIZED_EVENT, signedOut)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, signedOut)
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    setSession(await api<StudioSession>('/auth/login', { method: 'POST', body: { username, password } }))
  }, [])

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => undefined)
    setSession(null)
  }, [])

  // Admins can use everything; staff only the tabs an admin gave them.
  const can = useCallback((page: StudioTab) => {
    if (!session) return false
    if (session.role === 'admin') return true
    return session.permissions.includes(page as StaffTab)
  }, [session])

  const value = useMemo(() => ({ user: session?.user ?? null, session, checking, can, login, logout }), [session, checking, can, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthProvider
