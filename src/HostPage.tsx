import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { CalendarClock, LogOut, Mail, Trash2, Upload } from 'lucide-react'
import { ApiError, api, errorMessage } from './api'
import { formatBytes, videoMinutes } from './studio/mediaStore'

type HostProgram = {
  title: string
  description: string
  schedule: string
  // The longest video that fits before the next event on the channel, or null for no limit.
  maxMinutes: number | null
  nextAiring: { start: string; end: string } | null
  locked: boolean
  lockMessage: string
  maxUploadBytes: number
  file: { name: string; size: number; durationMinutes: number; uploadedAt: string; airsAt: string | null; aired: boolean } | null
}

type HostState = { title: string; email: string; signedIn: boolean; program: HostProgram | null }

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// Uploads the host's video with progress (fetch can't report upload progress).
function uploadProgram(token: string, file: File, seconds: number, onProgress: (fraction: number) => void) {
  return new Promise<HostProgram>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `/api/host/${encodeURIComponent(token)}/file`)
    request.setRequestHeader('X-GGTV-Studio', '1')
    request.setRequestHeader('X-File-Name', encodeURIComponent(file.name))
    request.setRequestHeader('Content-Type', file.type || 'video/mp4')
    request.setRequestHeader('X-Duration-Seconds', String(Math.round(seconds)))
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total)
    request.onload = () => {
      let data: { error?: string } & Partial<HostProgram> = {}
      try {
        data = JSON.parse(request.responseText)
      } catch {
        // keep the empty body
      }
      if (request.status === 201) resolve(data as HostProgram)
      else reject(new ApiError(request.status, data.error ?? `Upload failed (${request.status})`))
    }
    request.onerror = () => reject(new ApiError(0, 'The upload was interrupted. Check your connection and try again.'))
    request.send(file)
  })
}

// The page a program's host opens from their invite email. They sign in with a code sent to
// their email, then upload one video for the next airing (removing the last one first).
function HostPage() {
  const { token = '' } = useParams()
  const [state, setState] = useState<HostState | null>(null)
  const [invalid, setInvalid] = useState('')
  const [codeSent, setCodeSent] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const base = `/host/${encodeURIComponent(token)}`

  useEffect(() => {
    document.title = 'GGTV program upload'
    api<HostState>(base)
      .then(setState)
      .catch((caught) => setInvalid(errorMessage(caught)))
  }, [base])

  // A sign-in that has run out sends the host back to the code step.
  function handle(caught: unknown) {
    if (caught instanceof ApiError && caught.status === 401) {
      setState((current) => current && { ...current, signedIn: false, program: null })
      setCodeSent('')
    }
    setNote(errorMessage(caught))
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setNote('')
    try {
      await action()
    } catch (caught) {
      handle(caught)
    } finally {
      setBusy(false)
    }
  }

  const askForCode = () => run(async () => {
    const sent = await api<{ sentTo: string; minutes: number }>(`${base}/code`, { method: 'POST' })
    setCodeSent(sent.sentTo)
    setCode('')
    setNote(`We emailed a 6-digit code to ${sent.sentTo}. It works for ${sent.minutes} minutes.`)
  })

  const verify = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      setState(await api<HostState>(`${base}/verify`, { method: 'POST', body: { code } }))
      setNote('')
    })
  }

  const signOut = () => run(async () => {
    await api(`${base}/logout`, { method: 'POST' })
    setState((current) => current && { ...current, signedIn: false, program: null })
    setCodeSent('')
  })

  const remove = () => {
    if (!window.confirm(`Remove "${state?.program?.file?.name}"? It won't air unless you upload it again.`)) return
    void run(async () => {
      const program = await api<HostProgram>(`${base}/file`, { method: 'DELETE' })
      setState((current) => current && { ...current, program })
      setNote('Removed. You can upload a new program now.')
    })
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    const program = state?.program
    if (!file || !program) return
    if (file.size > program.maxUploadBytes) {
      setNote(`That file is ${formatBytes(file.size)}. Files can be up to ${formatBytes(program.maxUploadBytes)}.`)
      return
    }
    await run(async () => {
      const minutes = await videoMinutes(file)
      if (program.maxMinutes !== null && minutes > program.maxMinutes + 1) {
        setNote(`Your video is ${Math.ceil(minutes)} minutes long, but this airing has room for ${program.maxMinutes} minutes. Upload a shorter version.`)
        return
      }
      setProgress(0)
      try {
        const next = await uploadProgram(token, file, minutes * 60, setProgress)
        setState((current) => current && { ...current, program: next })
        setNote(next.file?.airsAt ? `Uploaded. It airs ${when(next.file.airsAt)}.` : 'Uploaded.')
      } finally {
        setProgress(null)
      }
    })
  }

  const program = state?.program

  return (
    <main className="guest-page host-page">
      <header className="guest-header">
        <img className="brand-logo" src="/logo.png" alt="GGTV" />
        {state?.signedIn && (
          <button className="button button-muted" type="button" onClick={() => void signOut()} disabled={busy}><LogOut size={14} /> SIGN OUT</button>
        )}
      </header>

      {!state && !invalid && <p className="guest-copy">Checking your link…</p>}

      {invalid && (
        <section className="host-card">
          <h1>Link not valid</h1>
          <p className="guest-copy">{invalid}</p>
        </section>
      )}

      {state && !state.signedIn && (
        <section className="host-card">
          <span className="host-eyebrow">PROGRAM UPLOAD</span>
          <h1>{state.title}</h1>
          {!codeSent ? (
            <>
              <p className="guest-copy">To sign in, we'll email a 6-digit code to {state.email}.</p>
              <button className="button button-primary" type="button" onClick={() => void askForCode()} disabled={busy}><Mail size={14} /> EMAIL ME A CODE</button>
            </>
          ) : (
            <form className="host-code-form" onSubmit={verify}>
              <label className="field-label">6-digit code
                <input
                  className="text-input host-code-input" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus
                  value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </label>
              <button className="button button-primary" type="submit" disabled={busy || code.length !== 6}>SIGN IN</button>
              <button className="text-link" type="button" onClick={() => void askForCode()} disabled={busy}>Send a new code</button>
            </form>
          )}
          {note && <p className="host-note" role="status">{note}</p>}
        </section>
      )}

      {program && (
        <section className="host-card">
          <span className="host-eyebrow">PROGRAM UPLOAD</span>
          <h1>{program.title}</h1>
          <p className="host-schedule"><CalendarClock size={15} /> Airs {program.schedule}</p>
          {program.nextAiring && <p className="guest-copy">Next airing: <strong>{when(program.nextAiring.start)}</strong></p>}

          {program.file ? (
            <div className="host-file">
              <video src={`/api${base}/file`} controls preload="metadata" playsInline />
              <div className="host-file-copy">
                <strong>{program.file.name}</strong>
                <small>
                  {formatBytes(program.file.size)}{program.file.durationMinutes ? ` · ${program.file.durationMinutes < 1 ? 'under 1' : Math.round(program.file.durationMinutes)} min` : ''}
                  {' · '}uploaded {when(program.file.uploadedAt)}
                </small>
                <small>{program.file.aired ? 'This has aired and will be cleared shortly.' : program.file.airsAt ? `Airs ${when(program.file.airsAt)}` : ''}</small>
              </div>
              <button className="button button-danger" type="button" onClick={remove} disabled={busy || program.locked}><Trash2 size={14} /> REMOVE</button>
            </div>
          ) : program.nextAiring ? (
            <div className="host-upload">
              <p className="guest-copy">
                Upload your video for this airing. One video per airing, up to {program.maxMinutes !== null ? `${program.maxMinutes} minutes and ` : ''}{formatBytes(program.maxUploadBytes)}. It plays to its end.
              </p>
              <button className="button button-primary" type="button" onClick={() => fileInput.current?.click()} disabled={busy || program.locked}>
                <Upload size={14} /> {progress !== null ? `UPLOADING ${Math.round(progress * 100)}%` : 'CHOOSE VIDEO'}
              </button>
              {progress !== null && <progress className="host-progress" value={progress} max={1} />}
              <input ref={fileInput} type="file" accept="video/*" hidden onChange={(event) => void upload(event)} />
            </div>
          ) : (
            <p className="guest-copy">There are no more airings of this program scheduled.</p>
          )}

          {program.locked && <p className="host-note warn">{program.lockMessage}</p>}
          {!program.locked && program.file && !program.file.aired && <p className="guest-copy">To send a different video, remove this one first. {program.lockMessage}</p>}
          {note && <p className="host-note" role="status">{note}</p>}
        </section>
      )}
    </main>
  )
}

export default HostPage
