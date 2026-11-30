import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, Mic, MicOff, PhoneOff, Radio, Star, Trash2, UserPlus, Users, Video, VideoOff } from 'lucide-react'
import { api, errorMessage } from '../api'
import { useSwitcher } from './switcherContext'
import { SLOT_NAMES, visibleSlots, type Source } from './programCompositor'
import type { GuestInfo } from './guestLink'

type Invite = { id: string; name: string; token: string; createdAt: string; connected: boolean }

const inviteLink = (token: string) => `${window.location.origin}/guest/${token}`

const STEPS = [
  { title: 'Create an invite link', text: 'Type the guest\'s name below and press CREATE LINK. Each guest gets their own private link.' },
  { title: 'Send the link', text: 'Press COPY and send it by text, email or chat. The guest opens it in Chrome, Edge or Safari on a computer or phone. No app or account is needed.' },
  { title: 'The guest joins', text: 'They allow their camera and microphone, check how they look, and press JOIN. They appear in the list below and in the Input bank on Go live.' },
  { title: 'Put them on air', text: 'On Go live, press ADD CAMERA and choose a split, corner, 3-way or 4-way view. Guests join backstage: press ADD TO BROADCAST below to put a guest on an empty screen of the layout on PROGRAM. BACKSTAGE and the screen menu move them off air or to another screen.' },
  { title: 'Talk to them', text: 'Guests hear your studio mic (turn MIC ON) and see PROGRAM, so they know when they are on. You hear them on this computer: wear headphones so they don\'t hear an echo.' },
]

const MAX_GUESTS = 3

// A guest's camera, live, in their card.
function GuestVideo({ stream, off }: { stream?: MediaStream; off: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video || !stream) return
    video.srcObject = stream
    void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream])
  return (
    <div className="guest-card-video">
      <video ref={ref} autoPlay muted playsInline aria-hidden="true" />
      {(off || !stream) && <span>{off ? 'CAMERA OFF' : 'NO VIDEO YET'}</span>}
    </div>
  )
}

const STATE_PILL: Record<string, { label: string; className: string }> = {
  connecting: { label: 'CONNECTING', className: 'pill' },
  reconnecting: { label: 'RECONNECTING', className: 'pill pill-warn' },
  failed: { label: "COULDN'T CONNECT", className: 'pill pill-error' },
  backstage: { label: 'BACKSTAGE', className: 'pill pill-backstage' },
  onAir: { label: 'ON AIR', className: 'pill pill-live' },
}

// One connected guest: their video, status, and the controls to put them on or off air.
function GuestCard({ guest, source }: { guest: GuestInfo; source?: Source }) {
  const { sources, programSource, previewSource, onAirGuests, controlGuest, removeGuest, putGuestOnAir, takeGuestOffAir, moveGuestToScreen, spotlightGuest } = useSwitcher()
  const sourceId = `guest-${guest.guestId}`
  const onAir = onAirGuests.has(sourceId)
  const ready = guest.state === 'connected' && Boolean(source)
  const status = guest.state === 'connected' ? (source ? (onAir ? 'onAir' : 'backstage') : 'connecting') : guest.state
  const pill = STATE_PILL[status]

  // Where they are: the screen they're on, on PROGRAM first, then PREVIEW, then any other layout.
  const layouts = [programSource, previewSource, ...sources].filter((item, index, all) => item.layout && all.indexOf(item) === index)
  const home = layouts.find((item) => visibleSlots(item.layout!).includes(sourceId))
  const position = home?.layout ? `${SLOT_NAMES[home.layout.mode][visibleSlots(home.layout).indexOf(sourceId)]} of ${home.name}` : 'Not on a screen'
  // The screen menu offers the layout on PROGRAM (or PREVIEW if PROGRAM isn't a layout).
  const target = programSource.layout ? programSource : previewSource.layout ? previewSource : null
  const targetSlots = target?.layout ? visibleSlots(target.layout) : []
  const currentSlot = targetSlots.indexOf(sourceId)

  return (
    <li className="guest-card">
      <GuestVideo stream={source?.stream} off={!guest.media.camera} />
      <div className="guest-card-body">
        <div className="invite-top">
          <strong>{guest.name}</strong>
          <span className={pill.className}>{pill.label}</span>
        </div>
        <div className="guest-card-media">
          <span className={guest.media.mic ? 'media-on' : 'media-off'}>{guest.media.mic ? <Mic size={12} /> : <MicOff size={12} />} {guest.media.mic ? 'MIC ON' : 'MUTED'}</span>
          <span className={guest.media.camera ? 'media-on' : 'media-off'}>{guest.media.camera ? <Video size={12} /> : <VideoOff size={12} />} {guest.media.camera ? 'CAMERA ON' : 'CAMERA OFF'}</span>
        </div>
        <small className="guest-status">
          {guest.state === 'failed' ? 'Their network may block video calls. Ask them to try another Wi-Fi or mobile data.'
            : guest.state === 'reconnecting' ? 'Their connection dropped. Trying to restore it…'
              : `Screen: ${position}`}
        </small>

        <div className="guest-card-actions">
          {onAir
            ? <button className="button button-muted" type="button" onClick={() => takeGuestOffAir(guest.guestId)} disabled={!ready}>BACKSTAGE</button>
            : <button className="button button-primary" type="button" onClick={() => putGuestOnAir(guest.guestId)} disabled={!ready}><Radio size={13} /> ADD TO BROADCAST</button>}
          <button className="button button-muted" type="button" onClick={() => spotlightGuest(guest.guestId)} disabled={!ready || !onAir} title="Move to the main screen of the layout on PROGRAM"><Star size={13} /> SPOTLIGHT</button>
          {guest.media.mic
            ? <button className="button button-muted" type="button" onClick={() => controlGuest(guest.guestId, 'mute')} disabled={!ready}><MicOff size={13} /> MUTE</button>
            : <button className="button button-muted" type="button" onClick={() => controlGuest(guest.guestId, 'request-unmute')} disabled={!ready} title="The guest is asked to unmute; it stays their choice"><Mic size={13} /> ASK TO UNMUTE</button>}
          {guest.media.camera
            ? <button className="button button-muted" type="button" onClick={() => controlGuest(guest.guestId, 'camera-off')} disabled={!ready}><VideoOff size={13} /> VIDEO OFF</button>
            : <button className="button button-muted" type="button" onClick={() => controlGuest(guest.guestId, 'request-camera')} disabled={!ready} title="The guest is asked to turn their camera on; it stays their choice"><Video size={13} /> ASK FOR VIDEO</button>}
        </div>

        <div className="guest-card-actions">
          {target?.layout && (
            <label className="guest-screen-select">
              <span>SCREEN</span>
              <select
                className="text-input"
                value={currentSlot >= 0 ? String(currentSlot) : ''}
                disabled={!ready}
                onChange={(event) => event.target.value !== '' && moveGuestToScreen(guest.guestId, target.id, Number(event.target.value))}
                aria-label={`Screen for ${guest.name} on ${target.name}`}
              >
                <option value="">{currentSlot >= 0 ? '' : 'Choose a screen…'}</option>
                {targetSlots.map((id, index) => {
                  const occupant = id ? sources.find((item) => item.id === id) : undefined
                  const blocked = Boolean(occupant && occupant.kind !== 'guest')
                  const who = id === sourceId ? 'this guest' : occupant ? occupant.name.replace(/^GUEST:\s*/, '') : 'empty'
                  return <option key={index} value={index} disabled={blocked}>{SLOT_NAMES[target.layout!.mode][index]} ({who})</option>
                })}
              </select>
            </label>
          )}
          <button className="button button-danger" type="button" onClick={() => removeGuest(guest.guestId)}><PhoneOff size={13} /> DISCONNECT</button>
        </div>
      </div>
    </li>
  )
}

function GuestsPage() {
  const { guests, departedGuests, guestLinkOpen, sources } = useSwitcher()
  const [invites, setInvites] = useState<Invite[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  const refresh = useCallback(() => api<Invite[]>('/studio/guests').then(setInvites).catch(() => undefined), [])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      setInvites(await api<Invite[]>('/studio/guests', { method: 'POST', body: { name } }))
      setName('')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (invite: Invite) => {
    if (!window.confirm(`Delete the invite for ${invite.name}? The link stops working${invite.connected ? ' and they are disconnected' : ''}.`)) return
    try {
      setInvites(await api<Invite[]>(`/studio/guests/${invite.id}`, { method: 'DELETE' }))
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }

  const copy = async (invite: Invite) => {
    try {
      await navigator.clipboard.writeText(inviteLink(invite.token))
      setCopied(invite.id)
      window.setTimeout(() => setCopied((current) => current === invite.id ? '' : current), 2000)
    } catch {
      setError('Copying was blocked. Select the link and copy it by hand.')
    }
  }

  return (
    <main className="studio-page">
      <header className="studio-heading">
        <div>
          <div className="eyebrow"><Users size={13} /> GGTV STUDIO <span>/</span> GUESTS</div>
          <h1>Guests</h1>
        </div>
        <div className="heading-badges">
          <div className={guests.length ? 'studio-mode output-streaming' : 'studio-mode output-idle'}>
            <span className="status-light" /> {guests.length} OF {MAX_GUESTS} GUESTS CONNECTED
          </div>
        </div>
      </header>

      <section className="control-panel">
        <div className="control-panel-heading"><h2>How to invite a guest</h2><span>VIDEO LINK</span></div>
        <ol className="guide-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="guide-number">{index + 1}</span>
              <span><strong>{step.title}</strong><small>{step.text}</small></span>
            </li>
          ))}
        </ol>
        <p className="empty-note">
          Keep the <Link to="/studio/live">Go live</Link> page's browser tab open: guests connect to this studio browser.
          Opening the studio in a second tab moves guests to that tab.
        </p>
      </section>

      <div className="studio-lower-grid">
        <section className="control-panel">
          <div className="control-panel-heading"><h2>Invite links</h2><span>{invites.length} SAVED</span></div>
          <form className="invite-form" onSubmit={(event) => void create(event)}>
            <input className="text-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Guest name, e.g. Jane Doe" maxLength={60} required aria-label="Guest name" />
            <button className="button button-primary" type="submit" disabled={busy}><UserPlus size={14} /> CREATE LINK</button>
          </form>
          {error && <p className="form-error">{error}</p>}
          {invites.length === 0 ? (
            <p className="empty-note">No invites yet.</p>
          ) : (
            <ul className="invite-list">
              {invites.map((invite) => (
                <li key={invite.id}>
                  <div className="invite-top">
                    <strong>{invite.name}</strong>
                    <span className={invite.connected ? 'pill pill-live' : 'pill'}>{invite.connected ? 'JOINED' : 'NOT JOINED'}</span>
                  </div>
                  <div className="invite-link">
                    <input className="text-input" value={inviteLink(invite.token)} readOnly onFocus={(event) => event.target.select()} aria-label={`Invite link for ${invite.name}`} />
                    <button className="capture-button" type="button" onClick={() => void copy(invite)}>
                      {copied === invite.id ? <><Check size={13} /> COPIED</> : <><Copy size={13} /> COPY</>}
                    </button>
                    <button className="dash-icon-button light" type="button" onClick={() => void remove(invite)} aria-label={`Delete the invite for ${invite.name}`} title="Delete invite"><Trash2 size={13} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="control-panel">
          <div className="control-panel-heading"><h2>In the studio now</h2><span>{guestLinkOpen ? 'READY FOR GUESTS' : 'CONNECTING…'}</span></div>
          {guests.length === 0 && departedGuests.length === 0 ? (
            <p className="empty-note">Nobody has joined yet. Guests appear here as soon as they press JOIN. Up to {MAX_GUESTS} guests can be in the studio at once.</p>
          ) : (
            <ul className="invite-list">
              {guests.map((guest) => (
                <GuestCard key={guest.guestId} guest={guest} source={sources.find((item) => item.id === `guest-${guest.guestId}`)} />
              ))}
              {departedGuests.map((guest) => (
                <li key={guest.guestId} className="guest-card departed">
                  <div className="invite-top">
                    <strong>{guest.name}</strong>
                    <span className="pill">DISCONNECTED</span>
                  </div>
                  <small className="guest-status">Left the studio. They can rejoin with the same link.</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}

export default GuestsPage
