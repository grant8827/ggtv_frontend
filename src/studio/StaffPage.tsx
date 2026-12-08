import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Eye, EyeOff, Save, Trash2, UserPlus } from 'lucide-react'
import { api, errorMessage } from '../api'
import { STAFF_PAGES, type StaffTab } from '../auth'

type StaffMember = {
  id: string
  name: string
  username: string
  permissions: StaffTab[]
  active: boolean
  createdAt: string
  lastLoginAt: string | null
}

type Draft = { id: string | null; name: string; username: string; password: string; permissions: StaffTab[]; active: boolean }

const blankDraft = (): Draft => ({ id: null, name: '', username: '', password: '', permissions: [], active: true })
const pageLabel = (id: StaffTab) => STAFF_PAGES.find((page) => page.id === id)?.label ?? id

function lastSeen(member: StaffMember) {
  if (!member.lastLoginAt) return 'NEVER SIGNED IN'
  return `LAST SIGN-IN ${new Date(member.lastLoginAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toUpperCase()}`
}

function StaffPage() {
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [isError, setIsError] = useState(false)

  const load = useCallback(() => api<StaffMember[]>('/studio/staff').then(setStaff), [])

  useEffect(() => {
    api<StaffMember[]>('/studio/staff').then(setStaff).catch((caught) => {
      setIsError(true)
      setMessage(errorMessage(caught))
    })
  }, [])

  function open(member: StaffMember | null) {
    setDraft(member ? { ...member, password: '' } : blankDraft())
    setShowPassword(false)
    setMessage('')
  }

  function togglePage(page: StaffTab) {
    if (!draft) return
    const permissions = draft.permissions.includes(page) ? draft.permissions.filter((item) => item !== page) : [...draft.permissions, page]
    setDraft({ ...draft, permissions })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    setBusy(true)
    try {
      const body = { name: draft.name, username: draft.username, password: draft.password, permissions: draft.permissions, active: draft.active }
      const saved = draft.id
        ? await api<StaffMember>(`/studio/staff/${draft.id}`, { method: 'PUT', body })
        : await api<StaffMember>('/studio/staff', { method: 'POST', body })
      await load()
      setDraft({ ...saved, password: '' })
      setIsError(false)
      setMessage(draft.id
        ? `Saved ${saved.name}.${draft.password ? ' Their new password works now; they were signed out everywhere.' : ''}`
        : `Added ${saved.name}. They sign in at ${window.location.origin}/studio with username "${saved.username}" and the password you set.`)
    } catch (caught) {
      setIsError(true)
      setMessage(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!draft?.id || !window.confirm(`Remove ${draft.name}? They are signed out right away and can no longer sign in.`)) return
    try {
      await api(`/studio/staff/${draft.id}`, { method: 'DELETE' })
      setDraft(null)
      await load()
      setIsError(false)
      setMessage('Staff member removed.')
    } catch (caught) {
      setIsError(true)
      setMessage(errorMessage(caught))
    }
  }

  return (
    <main className="studio-page">
      <header className="studio-heading">
        <div>
          <div className="eyebrow">GGTV STUDIO <span>/</span> STAFF</div>
          <h1>Staff</h1>
        </div>
        <button className="button button-primary" type="button" onClick={() => open(null)}>
          <UserPlus size={14} /> ADD STAFF
        </button>
      </header>

      <div className="split-grid playlists">
        <section className="control-panel">
          <div className="control-panel-heading"><h2>Team</h2><span>{String(staff.length).padStart(2, '0')} STAFF</span></div>
          {staff.length === 0 ? (
            <p className="empty-note">No staff yet. Add someone to give them their own studio sign-in.</p>
          ) : (
            <div className="channel-list">
              {staff.map((member) => (
                <button key={member.id} type="button" className={draft?.id === member.id ? 'channel-row selected' : 'channel-row'} onClick={() => open(member)} aria-pressed={draft?.id === member.id}>
                  <span className="channel-number">{member.name.slice(0, 1).toUpperCase()}</span>
                  <span className="channel-copy">
                    <strong>{member.name}{!member.active && <em className="staff-off"> · DISABLED</em>}</strong>
                    <small>{member.username} · {member.permissions.length ? member.permissions.map(pageLabel).join(', ') : 'Overview only'}</small>
                    <small>{lastSeen(member)}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          <p className="empty-note staff-note">
            Staff sign in at /studio with their own username and password. They see Overview plus the tabs you tick. Settings and Staff are for admins only.
          </p>
        </section>

        <section className="control-panel">
          {!draft ? (
            <p className="empty-note">Select a staff member to edit them, or add a new one.</p>
          ) : (
            <form className="graphics-form" onSubmit={(event) => void save(event)}>
              <div className="control-panel-heading">
                <h2>{draft.id ? 'Edit staff member' : 'New staff member'}</h2>
                <span>{draft.permissions.length} TABS</span>
              </div>
              <label className="field-label">Name
                <input className="text-input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={80} required />
              </label>
              <label className="field-label">Username
                <input className="text-input" value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value.toLowerCase() })} minLength={3} maxLength={40} pattern="[a-zA-Z0-9._\-]+" autoComplete="off" required />
              </label>
              <label className="field-label">{draft.id ? 'New password (leave blank to keep the current one)' : 'Password'}
                <span className="staff-password">
                  <input className="text-input" type={showPassword ? 'text' : 'password'} value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} minLength={8} maxLength={200} autoComplete="new-password" required={!draft.id} placeholder="At least 8 characters" />
                  <button className="dash-icon-button light" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </span>
              </label>

              <fieldset className="staff-pages">
                <legend className="field-label">Tabs they can use</legend>
                {STAFF_PAGES.map((page) => (
                  <label key={page.id} className="toggle-label">
                    <input type="checkbox" checked={draft.permissions.includes(page.id)} onChange={() => togglePage(page.id)} /> {page.label.toUpperCase()}
                  </label>
                ))}
              </fieldset>

              <label className="toggle-label">
                <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} /> ACCOUNT ACTIVE (UNTICK TO BLOCK SIGN-IN)
              </label>

              <div className="graphics-actions">
                <button className="button button-primary" type="submit" disabled={busy}><Save size={14} /> {draft.id ? 'SAVE CHANGES' : 'ADD STAFF MEMBER'}</button>
                {draft.id && <button className="button button-muted" type="button" onClick={() => void remove()}><Trash2 size={13} /> REMOVE</button>}
              </div>
            </form>
          )}
          {message && <p className={isError ? 'form-error playlist-message' : 'studio-message'} role={isError ? 'alert' : 'status'}>{message}</p>}
        </section>
      </div>
    </main>
  )
}

export default StaffPage
