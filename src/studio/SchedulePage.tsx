import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, CalendarPlus, Link2, Mail, Pencil, Plus, Radio, RefreshCw, Repeat, Server, Trash2, Upload, UserRound, X } from 'lucide-react'
import {
  api, ApiError, describeEntry, errorMessage, everyLabel, formatDay, formatTime, repeatSummary, uploadMedia, WEEKDAYS,
  type BreakRepeat, type MediaLibrary, type Playlist, type PlaylistItem, type ProgramSource, type RepeatFrequency, type ScheduleEntry, type ScheduleKind, type StudioLive,
} from '../api'
import { videoMinutes } from './mediaStore'
import CopyField from './CopyField'

type Draft = {
  title: string
  description: string
  start: string
  end: string
  kind: ScheduleKind
  playlistId: string
  // A playlist slot plays a saved playlist, or its own list of video links and uploads.
  playlistSource: 'playlist' | 'videos'
  items: PlaylistItem[]
  repeat: RepeatDraft
  // Programs: who adds the video. A host gets an emailed upload link (sent now if sendInvite);
  // the studio picks a video from Server media (programFileId, added once the program is saved).
  programSource: ProgramSource
  hostEmail: string
  sendInvite: boolean
  programFileId: string
}

// How often a break plays, as edited in the form.
type RepeatDraft = {
  frequency: RepeatFrequency
  weekdays: number[]
  everyMinutes: number
  untilTime: string
  endDate: string // '' = no end
}

const FREQUENCY_LABELS: Record<RepeatFrequency, string> = { once: 'ONCE', daily: 'EVERY DAY', weekly: 'EVERY WEEK', monthly: 'EVERY MONTH' }
const EVERY_CHOICES = [0, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240]

function emptyRepeat(start: string): RepeatDraft {
  return { frequency: 'once', weekdays: [new Date(start).getDay()], everyMinutes: 0, untilTime: '17:00', endDate: '' }
}

function repeatBody(draft: RepeatDraft): BreakRepeat | null {
  if (draft.frequency === 'once') return null
  return {
    frequency: draft.frequency,
    weekdays: draft.frequency === 'weekly' ? draft.weekdays : [],
    everyMinutes: draft.everyMinutes,
    untilTime: draft.everyMinutes ? draft.untilTime : null,
    endDate: draft.endDate || null,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
}

// A picked date and time as ISO, or '' while either is blank or unfinished (converting that would throw).
function isoOf(local: string) {
  const date = new Date(local)
  return local && !Number.isNaN(date.getTime()) ? date.toISOString() : ''
}

// A date and a time picked separately (stored together as 'YYYY-MM-DDTHH:MM' local time).
function DateTimeFields({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [date = '', time = ''] = value.split('T')
  return (
    <div className="field-label">{label}
      <div className="date-time-fields">
        <input className="text-input" type="date" aria-label={`${label} date`} value={date} onChange={(event) => onChange(`${event.target.value}T${time || '00:00'}`)} required />
        <input className="text-input" type="time" aria-label={`${label} time`} value={time} onChange={(event) => onChange(`${date}T${event.target.value}`)} required />
      </div>
    </div>
  )
}

// How often a break plays: once, or every day / week / month, and optionally again and again
// during each of those days.
// Programs air once on each of their days, so they don't repeat during the day.
function RepeatFields({ repeat, start, onChange, noun = 'break' }: { repeat: RepeatDraft; start: string; onChange: (repeat: RepeatDraft) => void; noun?: 'break' | 'program' | 'movie' }) {
  const duringDay = noun !== 'program'
  const set = (patch: Partial<RepeatDraft>) => onChange({ ...repeat, ...patch })
  const startTime = start.split('T')[1] ?? ''
  const toggleDay = (day: number) => {
    const days = repeat.weekdays.includes(day) ? repeat.weekdays.filter((item) => item !== day) : [...repeat.weekdays, day].sort()
    set({ weekdays: days })
  }
  const custom = !EVERY_CHOICES.includes(repeat.everyMinutes)
  const body = repeatBody(repeat)
  const startIso = isoOf(start)

  return (
    <fieldset className="repeat-fields">
      <legend><Repeat size={13} /> Repeat</legend>
      <div className="field-label">How often
        <div className="transition-options" role="group" aria-label={`How often the ${noun} plays`}>
          {(['once', 'daily', 'weekly', 'monthly'] as const).map((frequency) => (
            <button key={frequency} type="button" className={repeat.frequency === frequency ? 'transition-option selected' : 'transition-option'} aria-pressed={repeat.frequency === frequency} onClick={() => set(frequency === 'weekly' && repeat.frequency !== 'weekly' && startIso ? { frequency, weekdays: [new Date(startIso).getDay()] } : { frequency })}>
              {FREQUENCY_LABELS[frequency]}
            </button>
          ))}
        </div>
      </div>

      {repeat.frequency === 'weekly' && (
        <div className="field-label">On these days
          <div className="weekday-picker" role="group" aria-label="Days of the week">
            {WEEKDAYS.map((name, day) => (
              <button key={name} type="button" className={repeat.weekdays.includes(day) ? 'weekday selected' : 'weekday'} aria-pressed={repeat.weekdays.includes(day)} onClick={() => toggleDay(day)}>{name}</button>
            ))}
          </div>
        </div>
      )}

      {repeat.frequency === 'weekly' && startIso && repeat.weekdays.length > 0 && !repeat.weekdays.includes(new Date(startIso).getDay()) && (
        <p className="form-error">The first {noun === 'program' ? 'airing' : noun} date is a {WEEKDAYS[new Date(startIso).getDay()]}, which isn't selected, so it starts on the next selected day.</p>
      )}

      {repeat.frequency === 'monthly' && startIso && (
        <p className="empty-note">Plays on day {new Date(startIso).getDate()} of every month (the last day in shorter months).</p>
      )}

      {duringDay && <div className="field-row">
        <label className="field-label">Repeat during the day
          <select className="text-input" value={custom ? 'custom' : repeat.everyMinutes} onChange={(event) => set({ everyMinutes: event.target.value === 'custom' ? 25 : Number(event.target.value) })}>
            {EVERY_CHOICES.map((minutes) => <option key={minutes} value={minutes}>{minutes ? `Every ${everyLabel(minutes)}` : 'No, just once'}</option>)}
            <option value="custom">Custom…</option>
          </select>
        </label>
        {repeat.everyMinutes > 0 && (
          <label className="field-label">Last one at
            <input className="text-input" type="time" value={repeat.untilTime} onChange={(event) => set({ untilTime: event.target.value })} required />
          </label>
        )}
      </div>}
      {duringDay && custom && (
        <label className="field-label minutes-field">Every
          <input className="text-input" type="number" min="5" max="720" step="1" value={repeat.everyMinutes} onChange={(event) => set({ everyMinutes: Math.round(Number(event.target.value)) })} aria-label="Repeat every how many minutes" />
          <span>MIN</span>
        </label>
      )}
      {duringDay && repeat.everyMinutes > 0 && repeat.untilTime && startTime && repeat.untilTime < startTime && (
        <p className="form-error">The last one is before the start time ({startTime}), so it plays once a day.</p>
      )}

      {repeat.frequency !== 'once' && (
        <div className="field-row">
          <label className="field-label">Ends
            <select className="text-input" value={repeat.endDate ? 'date' : 'never'} onChange={(event) => set({ endDate: event.target.value === 'date' ? (start.split('T')[0] ?? '') : '' })}>
              <option value="never">Never</option>
              <option value="date">On a date</option>
            </select>
          </label>
          {repeat.endDate && (
            <label className="field-label">Last day
              <input className="text-input" type="date" value={repeat.endDate} min={start.split('T')[0]} onChange={(event) => set({ endDate: event.target.value })} required />
            </label>
          )}
        </div>
      )}

      {startIso && <p className="repeat-summary"><strong>{noun === 'program' ? 'AIRS' : 'PLAYS'}</strong> {repeatSummary(body, startIso)}</p>}
    </fieldset>
  )
}

const KIND_LABELS: Record<ScheduleKind, string> = { live: 'LIVE SHOW', playlist: 'PLAYLIST', break: 'BREAK', program: 'PROGRAM', movie: 'MOVIE' }
const newId = () => `new-${Date.now()}-${Math.random().toString(36).slice(2)}`
const totalMinutes = (items: PlaylistItem[]) => items.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0)

// The server's own channel: what plays when nobody is live from the studio.
function OffAirChannel({ playlists }: { playlists: Playlist[] }) {
  const [fillPlaylistId, setFillPlaylistId] = useState<string | null>(null)
  const [live, setLive] = useState<StudioLive | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    api<{ fillPlaylistId: string }>('/studio/channel').then((channel) => setFillPlaylistId(channel.fillPlaylistId)).catch(() => undefined)
    const refresh = () => api<StudioLive>('/studio/live').then(setLive).catch(() => undefined)
    void refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => window.clearInterval(timer)
  }, [])

  async function choose(id: string) {
    setFillPlaylistId(id)
    try {
      await api('/studio/channel', { method: 'PUT', body: { fillPlaylistId: id } })
      setNote(id ? 'Saved. The server plays this whenever nobody is live from the studio.' : 'Saved. The channel is off air when nobody is live and nothing is scheduled.')
    } catch (caught) {
      setNote(errorMessage(caught))
    }
  }

  const playout = live?.playout
  const now = live?.isLive ? 'The studio is live, so the server channel is paused.'
    : playout?.state === 'playing' || playout?.state === 'starting'
      ? `${playout.kind === 'break' ? 'Break' : playout.kind === 'program' ? 'Program' : playout.kind === 'movie' ? 'Movie' : playout.kind === 'slot' ? 'Scheduled' : 'Fill'}: "${playout.slotTitle}"${playout.itemTitle ? ` · ${playout.itemTitle}` : ''}`
      : playout?.state === 'error' ? `Can't play: ${playout.error}` : 'Nothing playing (off air).'

  return (
    <section className="control-panel dash-section off-air-panel">
      <div className="control-panel-heading"><h2><Radio size={14} /> Off-air channel</h2><span>RUNS ON THE SERVER · NO STUDIO NEEDED</span></div>
      <div className="off-air-grid">
        <label className="field-label">Fill playlist when nobody is live
          <select className="text-input" value={fillPlaylistId ?? ''} onChange={(event) => void choose(event.target.value)} disabled={fillPlaylistId === null}>
            <option value="">None (off air between shows)</option>
            {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
          </select>
        </label>
        <p className={`automation-status mode-${live?.isLive ? 'live' : playout?.kind === 'break' ? 'break' : playout?.kind === 'slot' || playout?.kind === 'program' || playout?.kind === 'movie' ? 'playlist' : playout?.state === 'playing' ? 'fill' : 'off'}`}>
          <strong>NOW</strong> {now}
        </p>
      </div>
      <p className="empty-note">
        With the studio closed, the server plays breaks, movies, programs and playlist slots on time and this fill playlist in between (resuming where it paused).
        Live shows need the studio's Go live. Uploaded videos and links play here; browser-only files don't. The fill runs around the clock, which uses server CPU.
        {note && <><br /><strong>{note}</strong></>}
      </p>
    </section>
  )
}

// The videos a break plays once (or a playlist slot loops), picked like playlist items:
// uploaded videos or links.
function BreakVideos({ items, onChange, library, onUploaded, setMessage, label = 'Break videos (play once, in order)', noun = 'break' }: {
  label?: string
  noun?: string
  items: PlaylistItem[]
  onChange: (items: PlaylistItem[]) => void
  library: MediaLibrary | null
  onUploaded: () => void
  setMessage: (text: string) => void
}) {
  const [mediaId, setMediaId] = useState('')
  const [uploading, setUploading] = useState(false)
  const uploadInput = useRef<HTMLInputElement>(null)

  const update = (index: number, patch: Partial<PlaylistItem>) => onChange(items.map((item, i) => i === index ? { ...item, ...patch } : item))
  const move = (index: number, offset: number) => {
    const next = [...items]
    const target = index + offset
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  function addFromLibrary() {
    const media = library?.items.find((item) => item.id === mediaId)
    if (!media) return
    const durationMinutes = Math.round(((media.durationSeconds ?? 0) / 60) * 100) / 100
    onChange([...items, { id: newId(), title: media.name.replace(/\.[^.]+$/, '').slice(0, 120), url: null, mediaId: media.id, fileName: media.name, durationMinutes }])
    setMediaId('')
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (!files.length) return
    setUploading(true)
    const added: PlaylistItem[] = []
    try {
      for (const [index, file] of files.entries()) {
        const durationMinutes = await videoMinutes(file)
        const media = await uploadMedia(file, (fraction) => setMessage(`Uploading ${file.name} (${index + 1} of ${files.length}) · ${Math.round(fraction * 100)}%`), durationMinutes)
        added.push({ id: newId(), title: file.name.replace(/\.[^.]+$/, '').slice(0, 120), url: null, mediaId: media.id, fileName: media.name, durationMinutes })
      }
      setMessage(`${added.length} video${added.length > 1 ? 's' : ''} uploaded and added to the ${noun}.`)
    } catch (caught) {
      setMessage(errorMessage(caught))
    } finally {
      onChange([...items, ...added])
      setUploading(false)
      onUploaded()
    }
  }

  return (
    <div className="field-label">{label}
      {items.length === 0 ? (
        <p className="empty-note">No videos yet. Add uploaded videos, upload new ones, or add a link.</p>
      ) : (
        <ol className="playlist-items">
          {items.map((item, index) => (
            <li key={item.id ?? index} className="playlist-item">
              <span className="channel-number">{String(index + 1).padStart(2, '0')}</span>
              <div className="playlist-item-fields">
                <input className="text-input" placeholder="Title" aria-label={`Video ${index + 1} title`} value={item.title} onChange={(event) => update(index, { title: event.target.value })} maxLength={120} />
                {item.mediaId ? (
                  <span className="file-pill server" title={item.fileName}><Server size={13} /> <span>{item.fileName}</span><small>ON SERVER</small></span>
                ) : (
                  <input className="text-input" placeholder="https://media.example/video.mp4" aria-label={`Video ${index + 1} URL`} type="url" value={item.url ?? ''} onChange={(event) => update(index, { url: event.target.value })} />
                )}
                <label className="minutes-field">
                  <input className="text-input" type="number" min="0" max="1440" step="0.01" aria-label={`Video ${index + 1} minutes`} value={item.durationMinutes} onChange={(event) => update(index, { durationMinutes: Number(event.target.value) })} />
                  <span>MIN</span>
                </label>
              </div>
              <div className="playlist-item-actions">
                <button className="dash-icon-button light" type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up"><ArrowUp size={13} /></button>
                <button className="dash-icon-button light" type="button" onClick={() => move(index, 1)} disabled={index === items.length - 1} aria-label="Move down"><ArrowDown size={13} /></button>
                <button className="dash-icon-button light danger" type="button" onClick={() => onChange(items.filter((_, i) => i !== index))} aria-label="Remove video"><X size={13} /></button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="playlist-loader">
        <select className="text-input" aria-label="Uploaded video to add" value={mediaId} onChange={(event) => setMediaId(event.target.value)}>
          <option value="">{library?.items.length ? 'Choose an uploaded video…' : 'No uploaded videos yet'}</option>
          {library?.items.map((media) => <option key={media.id} value={media.id}>{media.name}</option>)}
        </select>
        <button className="capture-button" type="button" onClick={addFromLibrary} disabled={!mediaId}><Plus size={14} /> ADD</button>
      </div>
      <div className="capture-actions">
        <button className="capture-button primary" type="button" onClick={() => uploadInput.current?.click()} disabled={uploading}><Upload size={14} /> UPLOAD VIDEOS</button>
        <button className="capture-button" type="button" onClick={() => onChange([...items, { id: newId(), title: '', url: '', durationMinutes: 0 }])}><Link2 size={14} /> ADD LINK</button>
        <input ref={uploadInput} type="file" accept="video/*" multiple hidden onChange={(event) => void upload(event)} />
      </div>
    </div>
  )
}

// Picks a program's video from Server media, or uploads a new one there and picks it.
function ProgramFilePicker({ library, value, onPick, onUploaded, setMessage, disabled = false }: {
  library: MediaLibrary | null
  value: string
  onPick: (mediaId: string) => void
  onUploaded: () => void
  setMessage: (text: string) => void
  disabled?: boolean
}) {
  const uploadInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  // A host's upload is deleted after it airs, so it isn't offered here.
  const choices = library?.items.filter((media) => !media.programId) ?? []

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const durationMinutes = await videoMinutes(file)
      const media = await uploadMedia(file, (fraction) => setMessage(`Uploading ${file.name} · ${Math.round(fraction * 100)}%`), durationMinutes)
      onPick(media.id)
      setMessage(`${file.name} uploaded to Server media.`)
      onUploaded()
    } catch (caught) {
      setMessage(errorMessage(caught))
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      <select className="text-input" aria-label="Program video" value={value} onChange={(event) => onPick(event.target.value)} disabled={disabled || uploading}>
        <option value="">{choices.length ? 'Choose a video from Server media…' : 'No videos in Server media yet'}</option>
        {choices.map((media) => (
          <option key={media.id} value={media.id}>{media.name}{media.durationSeconds ? ` (${Math.ceil(media.durationSeconds / 60)} min)` : ''}</option>
        ))}
      </select>
      <div className="capture-actions">
        <button className="capture-button" type="button" onClick={() => uploadInput.current?.click()} disabled={disabled || uploading}>
          <Upload size={14} /> {uploading ? 'UPLOADING…' : 'UPLOAD A NEW VIDEO'}
        </button>
        <input ref={uploadInput} type="file" accept="video/*" hidden onChange={(event) => void upload(event)} />
      </div>
    </>
  )
}

// A saved studio program: the video set for its next airing, or a picker to add one.
function StudioFilePanel({ entry, library, onChanged, onUploaded, setMessage }: {
  entry: ScheduleEntry
  library: MediaLibrary | null
  onChanged: () => Promise<void>
  onUploaded: () => void
  setMessage: (text: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [mediaId, setMediaId] = useState('')
  const file = entry.occurrences ? entry.fileAirsAt : entry.items?.length ? entry.start : null
  const fileName = entry.items?.[0]?.fileName

  async function act(method: 'POST' | 'DELETE', done: string, body?: object) {
    setBusy(true)
    try {
      await api(`/studio/schedule/${entry.id}/file`, { method, body })
      setMessage(done)
      setMediaId('')
      await onChanged()
    } catch (caught) {
      setMessage(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className="repeat-fields host-panel">
      <legend><Server size={13} /> Program video</legend>
      <p className={`automation-status mode-${file ? 'playlist' : 'off'}`}>
        <strong>FILE</strong> {file ? `"${fileName}" airs ${formatDay(file)} at ${formatTime(file)}` : entry.nextAiring ? `No video yet for ${formatDay(entry.nextAiring.start)} at ${formatTime(entry.nextAiring.start)}. The fill playlist plays if none is added.` : 'No more airings scheduled.'}
      </p>
      {file ? (
        <div className="capture-actions">
          <button className="capture-button danger" type="button" disabled={busy} onClick={() => window.confirm(`Take "${fileName}" off this program? It stays in Server media.`) && void act('DELETE', 'Video removed from the program. Add another one for the next airing.')}>
            <Trash2 size={14} /> REMOVE FILE
          </button>
        </div>
      ) : entry.nextAiring && (
        <>
          <ProgramFilePicker library={library} value={mediaId} onPick={setMediaId} onUploaded={onUploaded} setMessage={setMessage} disabled={busy} />
          <button className="capture-button primary" type="button" disabled={busy || !mediaId} onClick={() => void act('POST', 'Video added. It airs at the next airing.', { mediaId })}>
            <Plus size={14} /> ADD FILE TO PROGRAM
          </button>
        </>
      )}
    </fieldset>
  )
}

// A saved program's host: their private upload link, the invite email, and the file they sent.
function HostPanel({ entry, onChanged, setMessage }: { entry: ScheduleEntry; onChanged: () => Promise<void>; setMessage: (text: string) => void }) {
  const [busy, setBusy] = useState(false)
  if (!entry.host) return null
  const link = `${window.location.origin}/host/${entry.host.token}`
  const file = entry.occurrences ? entry.fileAirsAt : entry.items?.length ? entry.start : null
  const fileName = entry.items?.[0]?.fileName

  async function act(path: string, method: string, done: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(true)
    try {
      await api(`/studio/schedule/${entry.id}${path}`, { method })
      setMessage(done)
      await onChanged()
    } catch (caught) {
      setMessage(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className="repeat-fields host-panel">
      <legend><UserRound size={13} /> Host</legend>
      <CopyField label="Host's upload link" value={link} />
      <p className="empty-note">
        {entry.host.invitedAt ? `Invite emailed to ${entry.host.email} on ${formatDay(entry.host.invitedAt)} at ${formatTime(entry.host.invitedAt)}.` : `Not emailed to ${entry.host.email} yet.`}
        {' '}The host opens the link, gets a 6-digit code by email, and uploads one video for each airing.
      </p>
      <p className={`automation-status mode-${file ? 'playlist' : 'off'}`}>
        <strong>FILE</strong> {file ? `"${fileName}" airs ${formatDay(file)} at ${formatTime(file)}` : entry.nextAiring ? `Nothing uploaded yet for ${formatDay(entry.nextAiring.start)} at ${formatTime(entry.nextAiring.start)}. The fill playlist plays if nothing arrives.` : 'No more airings scheduled.'}
      </p>
      <div className="capture-actions">
        <button className="capture-button primary" type="button" disabled={busy} onClick={() => void act('/invite', 'POST', `Invite emailed to ${entry.host!.email}.`)}>
          <Mail size={14} /> {entry.host.invitedAt ? 'RESEND INVITE' : 'EMAIL INVITE'}
        </button>
        <button className="capture-button" type="button" disabled={busy} onClick={() => void act('/new-link', 'POST', 'New link made. The old one no longer works; send the new invite to the host.', 'Make a new link? The current link stops working and the host is signed out.')}>
          <RefreshCw size={14} /> NEW LINK
        </button>
        {file && (
          <button className="capture-button danger" type="button" disabled={busy} onClick={() => void act('/file', 'DELETE', 'Host file removed. The host can upload another one.', `Remove "${fileName}"? It won't air, and the host can upload another.`)}>
            <Trash2 size={14} /> REMOVE FILE
          </button>
        )}
      </div>
    </fieldset>
  )
}

function toLocalInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

function emptyDraft(): Draft {
  const start = new Date()
  start.setMinutes(0, 0, 0)
  start.setHours(start.getHours() + 1)
  return {
    title: '',
    description: '',
    start: toLocalInput(start),
    end: toLocalInput(new Date(start.getTime() + 60 * 60000)),
    kind: 'live',
    playlistId: '',
    playlistSource: 'playlist',
    items: [],
    repeat: emptyRepeat(start.toISOString()),
    programSource: 'host',
    hostEmail: '',
    sendInvite: true,
    programFileId: '',
  }
}

function fetchScheduleData() {
  return Promise.all([api<ScheduleEntry[]>('/studio/schedule'), api<Playlist[]>('/studio/playlists')])
}

function SchedulePage() {
  const [entries, setEntries] = useState<ScheduleEntry[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [library, setLibrary] = useState<MediaLibrary | null>(null)

  function loadLibrary() {
    api<MediaLibrary>('/studio/media').then(setLibrary).catch(() => undefined)
  }

  useEffect(() => {
    api<MediaLibrary>('/studio/media').then(setLibrary).catch(() => undefined)
  }, [])

  async function load() {
    const [schedule, lists] = await fetchScheduleData()
    setEntries(schedule)
    setPlaylists(lists)
  }

  useEffect(() => {
    fetchScheduleData()
      .then(([schedule, lists]) => {
        setEntries(schedule)
        setPlaylists(lists)
      })
      .catch((caught) => setMessage(errorMessage(caught)))
  }, [])

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function edit(entry: ScheduleEntry) {
    setEditingId(entry.id)
    setDraft({
      title: entry.title,
      description: entry.description,
      start: toLocalInput(new Date(entry.start)),
      end: toLocalInput(new Date(entry.end)),
      kind: entry.kind,
      playlistId: entry.playlistId ?? '',
      playlistSource: entry.kind === 'playlist' && entry.items ? 'videos' : 'playlist',
      items: (entry.items ?? []).map((item) => ({ ...item })),
      repeat: entry.repeat
        ? { ...entry.repeat, untilTime: entry.repeat.untilTime ?? '17:00', endDate: entry.repeat.endDate ?? '' }
        : emptyRepeat(entry.start),
      programSource: entry.programSource ?? (entry.host ? 'host' : 'studio'),
      hostEmail: entry.host?.email ?? '',
      sendInvite: false,
      programFileId: '',
    })
    setMessage('')
  }

  function reset() {
    setEditingId(null)
    setDraft(emptyDraft())
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const items = draft.items.filter((item) => item.title.trim() || item.url?.trim() || item.mediaId)
    const playsOnce = draft.kind === 'break' || draft.kind === 'movie'
    const ownVideos = draft.kind === 'playlist' && draft.playlistSource === 'videos'
    if (ownVideos) {
      const problem = !items.length ? 'Add at least one video link or upload to this slot.'
        : items.findIndex((item) => !item.title.trim()) >= 0 ? `Video ${items.findIndex((item) => !item.title.trim()) + 1} needs a title.`
          : items.findIndex((item) => !item.mediaId && !item.url?.trim()) >= 0 ? `Video ${items.findIndex((item) => !item.mediaId && !item.url?.trim()) + 1} needs a link.`
            : null
      if (problem) {
        setMessage(problem)
        return
      }
    }
    if (draft.kind === 'program') {
      const problem = draft.programSource === 'host' && !draft.hostEmail.trim() ? "Enter the host's email address."
        : draft.repeat.frequency === 'weekly' && !draft.repeat.weekdays.length ? 'Choose at least one day of the week.'
          : null
      if (problem) {
        setMessage(problem)
        return
      }
    }
    if (playsOnce) {
      const problem = !items.length ? `Add at least one video to the ${draft.kind}.`
        : items.findIndex((item) => !item.title.trim()) >= 0 ? `Video ${items.findIndex((item) => !item.title.trim()) + 1} needs a title.`
          : items.findIndex((item) => !item.mediaId && !item.url?.trim()) >= 0 ? `Video ${items.findIndex((item) => !item.mediaId && !item.url?.trim()) + 1} needs a link.`
            : draft.kind === 'movie' && items.some((item) => !item.durationMinutes) ? `Enter how many minutes "${items.find((item) => !item.durationMinutes)!.title}" is, so the schedule knows when the movie ends.`
              : null
      const repeatProblem = draft.repeat.frequency === 'weekly' && !draft.repeat.weekdays.length ? 'Choose at least one day of the week.'
        : draft.repeat.everyMinutes && (draft.repeat.everyMinutes < 5 || draft.repeat.everyMinutes > 720) ? 'Repeat during the day must be every 5 to 720 minutes.'
          : draft.repeat.everyMinutes && draft.repeat.everyMinutes < totalMinutes(items) ? `The ${draft.kind} is ${Math.ceil(totalMinutes(items))} minutes long, so it can't repeat every ${draft.repeat.everyMinutes} minutes.`
            : null
      if (problem || repeatProblem) {
        setMessage(problem ?? repeatProblem ?? '')
        return
      }
    }
    const start = isoOf(draft.start)
    const end = isoOf(draft.end)
    if (!start || (!end && (draft.kind === 'live' || draft.kind === 'playlist'))) {
      setMessage(`Enter a full date and time for when it ${start ? 'ends' : 'starts'}.`)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const body = {
        ...draft,
        start,
        end,
        playlistId: draft.kind === 'playlist' && !ownVideos ? draft.playlistId : null,
        source: ownVideos ? 'videos' : undefined,
        items: playsOnce || ownVideos ? items : undefined,
        repeat: playsOnce ? repeatBody(draft.repeat)
          : draft.kind === 'program' ? repeatBody({ ...draft.repeat, everyMinutes: 0 }) : undefined,
        programSource: draft.kind === 'program' ? draft.programSource : undefined,
        hostEmail: draft.kind === 'program' && draft.programSource === 'host' ? draft.hostEmail.trim() : undefined,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }
      const saved = await api<ScheduleEntry>(editingId ? `/studio/schedule/${editingId}` : '/studio/schedule', { method: editingId ? 'PUT' : 'POST', body })
      let done = playsOnce ? `${draft.kind === 'movie' ? 'Movie' : 'Break'} saved. It plays when its time comes.` : editingId ? 'Slot updated.' : 'Slot added to the schedule.'
      if (draft.kind === 'program') {
        done = editingId ? 'Program updated.' : 'Program added.'
        if (!editingId && draft.programSource === 'studio' && draft.programFileId) {
          try {
            await api(`/studio/schedule/${saved.id}/file`, { method: 'POST', body: { mediaId: draft.programFileId } })
            done = 'Program added with its video. It airs at the first airing.'
          } catch (caught) {
            done = `Program added, but its video wasn't added: ${errorMessage(caught)} Edit the program to add one.`
          }
        }
        if (!editingId && draft.programSource === 'host' && draft.sendInvite) {
          try {
            await api(`/studio/schedule/${saved.id}/invite`, { method: 'POST' })
            done = `Program added and the upload link was emailed to ${draft.hostEmail.trim()}.`
          } catch (caught) {
            done = `Program added, but the invite wasn't sent: ${errorMessage(caught)} Edit the program to try again or copy its link.`
          }
        }
      }
      setMessage(done)
      reset()
      await load()
    } catch (caught) {
      setMessage(errorMessage(caught))
      // The time is already taken: say so in a pop-up, naming the event that has it.
      if (caught instanceof ApiError && caught.status === 409) window.alert(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  async function remove(entry: ScheduleEntry) {
    const repeats = entry.repeat && entry.repeat.frequency !== 'once'
    const what = entry.kind === 'program' || entry.kind === 'movie' ? entry.kind : 'break'
    const hostNote = entry.kind === 'program' && entry.host ? ' Its host link stops working and any uploaded video is deleted.' : ''
    if (!window.confirm(repeats ? `Remove the repeating ${what} "${entry.title}"? Every repeat is removed.${hostNote}` : `Remove "${entry.title}" from the schedule?${hostNote}`)) return
    try {
      await api(`/studio/schedule/${entry.id}`, { method: 'DELETE' })
      if (editingId === entry.id) reset()
      await load()
    } catch (caught) {
      setMessage(errorMessage(caught))
    }
  }

  const editingEntry = editingId ? entries.find((entry) => entry.id === editingId && entry.kind === 'program') ?? null : null
  const now = new Date().toISOString()
  const isRepeating = (entry: ScheduleEntry) => Boolean(entry.repeat && entry.repeat.frequency !== 'once')
  const repeating = entries.filter((entry) => isRepeating(entry) && (showPast || !entry.finished))
  const visible = (showPast ? entries : entries.filter((entry) => entry.end > now)).filter((entry) => !isRepeating(entry))
  const days = visible.reduce<Map<string, ScheduleEntry[]>>((groups, entry) => {
    const day = formatDay(entry.start)
    groups.set(day, [...(groups.get(day) ?? []), entry])
    return groups
  }, new Map())

  return (
    <main className="studio-page">
      <header className="studio-heading">
        <div>
          <div className="eyebrow">GGTV STUDIO <span>/</span> SCHEDULE</div>
          <h1>Program schedule</h1>
        </div>
      </header>

      <OffAirChannel playlists={playlists} />

      <div className="split-grid">
        <form className="control-panel schedule-form" onSubmit={save}>
          <div className="control-panel-heading">
            <h2>{editingId ? 'Edit slot' : 'New slot'}</h2>
            {editingId && <button className="text-link" type="button" onClick={reset}><X size={12} /> CANCEL</button>}
          </div>
          <div className="graphics-form">
            <label className="field-label">Program title
              <input className="text-input" value={draft.title} onChange={(event) => update('title', event.target.value)} maxLength={120} required />
            </label>
            <div className="field-label">Type
              <div className="transition-options" role="group" aria-label="Slot type">
                {(['live', 'playlist', 'break', 'movie', 'program'] as const).map((kind) => (
                  <button key={kind} type="button" className={draft.kind === kind ? 'transition-option selected' : 'transition-option'} aria-pressed={draft.kind === kind} onClick={() => update('kind', kind)}>
                    {KIND_LABELS[kind]}
                  </button>
                ))}
              </div>
            </div>
            <div className="date-time-stack">
              <DateTimeFields label={draft.repeat.frequency !== 'once' && draft.kind === 'break' ? 'First break' : draft.repeat.frequency !== 'once' && draft.kind === 'movie' ? 'First showing' : draft.repeat.frequency !== 'once' && draft.kind === 'program' ? 'First airing' : 'Starts'} value={draft.start} onChange={(value) => update('start', value)} />
              {draft.kind === 'break' || draft.kind === 'movie' ? (
                <div className="field-label">Ends about
                  <span className="computed-end">
                    {isoOf(draft.start) ? formatTime(new Date(Date.parse(draft.start) + (totalMinutes(draft.items) || 1) * 60000).toISOString()) : '—'}
                    <small>{totalMinutes(draft.items).toFixed(1)} MIN OF VIDEO</small>
                  </span>
                </div>
              ) : draft.kind === 'program' ? (
                <div className="field-label">Ends
                  <span className="computed-end">
                    WHEN ITS VIDEO ENDS
                    <small>ONLY THE START TIME IS NEEDED</small>
                  </span>
                </div>
              ) : (
                <DateTimeFields label="Ends" value={draft.end} onChange={(value) => update('end', value)} />
              )}
            </div>
            {draft.kind === 'break' && (
              <>
                <RepeatFields repeat={draft.repeat} start={draft.start} onChange={(repeat) => update('repeat', repeat)} />
                <p className="empty-note">A break interrupts whatever is on air in Go live (the playlist or a live show), plays these videos once, then goes back to what it paused.</p>
                <BreakVideos items={draft.items} onChange={(items) => update('items', items)} library={library} onUploaded={loadLibrary} setMessage={setMessage} />
              </>
            )}
            {draft.kind === 'movie' && (
              <>
                <RepeatFields repeat={draft.repeat} start={draft.start} onChange={(repeat) => update('repeat', repeat)} noun="movie" />
                <p className="empty-note">Only the start time is needed. The movie plays once to its end, then the channel goes back to the playlist. A break during the movie pauses it, and it carries on from the same spot, ending that much later.</p>
                <BreakVideos items={draft.items} onChange={(items) => update('items', items)} library={library} onUploaded={loadLibrary} setMessage={setMessage} label="Movie video (several parts play in order)" noun="movie" />
              </>
            )}
            {draft.kind === 'program' && (
              <>
                <RepeatFields repeat={draft.repeat} start={draft.start} onChange={(repeat) => update('repeat', repeat)} noun="program" />
                <p className="empty-note">Only the start time is needed. Each airing plays its video once to the end, then the channel goes back to the playlist. A break during the program pauses it, and it carries on from the same spot. The video can't run into the next event on the schedule.</p>
                <div className="field-label">Who adds the video
                  <div className="transition-options" role="group" aria-label="Who adds the program's video">
                    {([['host', 'HOST UPLOADS (EMAIL LINK)'], ['studio', 'STUDIO ADDS FILE']] as const).map(([source, label]) => (
                      <button key={source} type="button" className={draft.programSource === source ? 'transition-option selected' : 'transition-option'} aria-pressed={draft.programSource === source} onClick={() => update('programSource', source)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {draft.programSource === 'host' ? (
                  <>
                    <label className="field-label">Host email
                      <input className="text-input" type="email" placeholder="host@example.com" value={draft.hostEmail} onChange={(event) => update('hostEmail', event.target.value)} maxLength={254} required />
                    </label>
                    {!editingId && (
                      <label className="toggle-label"><input type="checkbox" checked={draft.sendInvite} onChange={(event) => update('sendInvite', event.target.checked)} /> EMAIL THE HOST THEIR UPLOAD LINK NOW</label>
                    )}
                    <p className="empty-note">
                      The host uploads one video for each airing from their link. To change it they remove the old one first. Uploads close 1 hour before air,
                      and each video is cleared after it airs. If nothing is uploaded, the fill playlist plays. Changing the email gives the new host a new link.
                    </p>
                    {editingEntry?.host && <HostPanel entry={editingEntry} onChanged={load} setMessage={setMessage} />}
                    {editingEntry && !editingEntry.host && <p className="empty-note">Save the changes to create the host's upload link.</p>}
                  </>
                ) : (
                  <>
                    {!editingId && (
                      <div className="field-label">Video for the first airing (optional, you can add it later)
                        <ProgramFilePicker library={library} value={draft.programFileId} onPick={(id) => update('programFileId', id)} onUploaded={loadLibrary} setMessage={setMessage} />
                      </div>
                    )}
                    <p className="empty-note">
                      You add one video from Server media for each airing. It's cleared from the program after it airs (the video stays in Server media), then you add the next one.
                      If no video is added, the fill playlist plays.{editingEntry?.host ? ' Saving switches this program to studio files: the host link stops working.' : ''}
                    </p>
                    {editingEntry && !editingEntry.host && <StudioFilePanel entry={editingEntry} library={library} onChanged={load} onUploaded={loadLibrary} setMessage={setMessage} />}
                  </>
                )}
              </>
            )}
            {draft.kind === 'playlist' && (
              <>
                <div className="field-label">What plays
                  <div className="transition-options" role="group" aria-label="What the slot plays">
                    {([['playlist', 'SAVED PLAYLIST'], ['videos', 'VIDEO LINKS / UPLOADS']] as const).map(([source, label]) => (
                      <button key={source} type="button" className={draft.playlistSource === source ? 'transition-option selected' : 'transition-option'} aria-pressed={draft.playlistSource === source} onClick={() => update('playlistSource', source)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {draft.playlistSource === 'playlist' ? (
                  <label className="field-label">Playlist
                    <select className="text-input" value={draft.playlistId} onChange={(event) => update('playlistId', event.target.value)} required>
                      <option value="">{playlists.length ? 'Choose a playlist…' : 'Create a playlist first'}</option>
                      {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <>
                    <p className="empty-note">Paste video links (MP4, M3U8/HLS or WebM, starting with https://) or upload videos. They play in order and loop until the slot ends.</p>
                    <BreakVideos items={draft.items} onChange={(items) => update('items', items)} library={library} onUploaded={loadLibrary} setMessage={setMessage} label="Videos (play in order, loop until the slot ends)" noun="slot" />
                  </>
                )}
              </>
            )}
            <label className="field-label">Description
              <textarea className="text-input text-area" value={draft.description} onChange={(event) => update('description', event.target.value)} maxLength={500} rows={3} />
            </label>
            <button className="button button-primary" type="submit" disabled={busy}>
              <CalendarPlus size={14} /> {editingId ? 'SAVE CHANGES' : 'ADD TO SCHEDULE'}
            </button>
            {message && <p className="studio-message" role="status">{message}</p>}
          </div>
        </form>

        <section className="control-panel">
          <div className="control-panel-heading">
            <h2>Lineup</h2>
            <label className="toggle-label"><input type="checkbox" checked={showPast} onChange={(event) => setShowPast(event.target.checked)} /> SHOW PAST</label>
          </div>
          {repeating.length > 0 && (
            <div className="schedule-day">
              <h3>Repeating breaks, movies and programs</h3>
              <ol className="rundown">
                {repeating.map((entry) => {
                  const nowPlay = entry.occurrences?.find((time) => time.start <= now && time.end > now)
                  const nextPlay = entry.occurrences?.find((time) => time.start > now)
                  return (
                    <li key={entry.id} className={[nowPlay ? 'current' : '', entry.id === editingId ? 'editing' : '', entry.kind === 'break' ? 'is-break' : '', 'rundown-row'].join(' ')}>
                      <span className="rundown-time"><Repeat size={13} /></span>
                      <span className="rundown-copy">
                        <strong>{entry.title}</strong>
                        <small>{repeatSummary(entry.repeat, entry.start)}</small>
                        <small>
                          {entry.finished ? 'FINISHED'
                            : nextPlay ? `NEXT · ${formatDay(nextPlay.start)} ${formatTime(nextPlay.start)}`
                              : 'NEXT · MORE THAN 2 DAYS AWAY'}
                          {' · '}{describeEntry(entry)}
                        </small>
                      </span>
                      {nowPlay && <span className="pill pill-live">NOW</span>}
                      <button className="dash-icon-button light" type="button" onClick={() => edit(entry)} aria-label={`Edit ${entry.title}`}><Pencil size={13} /></button>
                      <button className="dash-icon-button light danger" type="button" onClick={() => void remove(entry)} aria-label={`Delete ${entry.title}`}><Trash2 size={13} /></button>
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
          {days.size === 0 && repeating.length === 0 ? (
            <p className="empty-note">No programs scheduled yet.</p>
          ) : (
            [...days].map(([day, dayEntries]) => (
              <div key={day} className="schedule-day">
                <h3>{day}</h3>
                <ol className="rundown">
                  {dayEntries.map((entry) => {
                    const isNow = entry.start <= now && entry.end > now
                    return (
                      <li key={entry.id} className={[isNow ? 'current' : '', entry.id === editingId ? 'editing' : '', entry.kind === 'break' ? 'is-break' : '', 'rundown-row'].join(' ')}>
                        <span className="rundown-time">{formatTime(entry.start)}<br />{formatTime(entry.end)}</span>
                        <span className="rundown-copy">
                          <strong>{entry.title}</strong>
                          <small>{describeEntry(entry)}</small>
                        </span>
                        {isNow && <span className="pill pill-live">NOW</span>}
                        <button className="dash-icon-button light" type="button" onClick={() => edit(entry)} aria-label={`Edit ${entry.title}`}><Pencil size={13} /></button>
                        <button className="dash-icon-button light danger" type="button" onClick={() => void remove(entry)} aria-label={`Delete ${entry.title}`}><Trash2 size={13} /></button>
                      </li>
                    )
                  })}
                </ol>
              </div>
            ))
          )}
        </section>
      </div>
    </main>
  )
}

export default SchedulePage
