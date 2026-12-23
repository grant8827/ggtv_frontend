import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError, UNAUTHORIZED_EVENT } from './api'
import { AuthContext, type StaffTab, type StudioTab, type StudioSession } from './auth'

function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StudioSession | null>(null)
  const [checking, setChecking] = useState(true)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    api<StudioSession>('/auth/session')
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setChecking(false))

    // Ask again before believing it: the refusal may be for a request sent before signing back in.
    const signedOut = () => {
      api<StudioSession>('/auth/session')
        .then((current) => { setSession(current); setExpired(false) })
        .catch((caught) => { if (caught instanceof ApiError && caught.status === 401) setExpired(true) })
    }
    window.addEventListener(UNAUTHORIZED_EVENT, signedOut)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, signedOut)
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    setSession(await api<StudioSession>('/auth/login', { method: 'POST', body: { username, password } }))
    setExpired(false)
  }, [])

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => undefined)
    setSession(null)
    setExpired(false)
  }, [])

  // Admins can use everything; staff only the tabs an admin gave them.
  const can = useCallback((page: StudioTab) => {
    if (!session) return false
    if (session.role === 'admin') return true
    return session.permissions.includes(page as StaffTab)
  }, [session])

  const value = useMemo(() => ({ user: session?.user ?? null, session, checking, expired, can, login, logout }), [session, checking, expired, can, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthProvider
