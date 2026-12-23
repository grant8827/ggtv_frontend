import { useState, type FormEvent } from 'react'
import { LockKeyhole } from 'lucide-react'
import { errorMessage } from '../api'
import { useAuth } from '../auth'

// Shown over the studio when the sign-in runs out, so the broadcast behind it keeps going.
function SignInAgain() {
  const { session, login } = useAuth()
  const [username, setUsername] = useState(session?.user ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(username, password)
    } catch (caught) {
      setError(errorMessage(caught))
      setBusy(false)
    }
  }

  return (
    <div className="sign-in-again" role="dialog" aria-modal="true" aria-label="Sign in again">
      <form className="login-card" onSubmit={(event) => void submit(event)}>
        <div>
          <h1>Sign in again</h1>
          <p>Your studio sign-in has ended. Don't close or reload this page: any video you are sending keeps going.</p>
        </div>
        <label className="field-label">Username
          <input className="text-input" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required />
        </label>
        <label className="field-label">Password
          <input className="text-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" autoFocus required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary login-submit" type="submit" disabled={busy}><LockKeyhole size={14} /> {busy ? 'SIGNING IN…' : 'SIGN IN'}</button>
      </form>
    </div>
  )
}

export default SignInAgain
