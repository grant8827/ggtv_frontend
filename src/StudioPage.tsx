import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BadgeCheck,
  Bot,
  Camera,
  Captions,
  MessageCircle,
  Columns2,
  ImagePlus,
  Image as ImageIcon,
  UserRound,
  ListVideo,
  MonitorUp,
  Pause,
  Play,
  Radio,
  RadioTower,
  RefreshCw,
  ScreenShare,
  Signal,
  SkipForward,
  Square,
  Video,
  X,
} from 'lucide-react'
import { describeEntry, formatDay, formatTime, type LogoSettings } from './api'
import { OUTPUT_HEIGHT, OUTPUT_WIDTH, type LayoutMode, type LogoCorner, type Source } from './studio/programCompositor'
import { useSwitcher } from './studio/switcherContext'
import { MicControl, RestreamControl } from './studio/OutputControls'
import { AddCameraControl, LayoutCanvas, LayoutOverlay } from './studio/LayoutControls'
import { VIEW_MODES } from './studio/viewModes'
import SetCameraControl from './studio/SetCameraControl'
import MicMeter from './studio/MicMeter'
import { usesSet } from './studio/virtualStudio'

// The tile icon for a layout, matching its view.
function LayoutIcon({ mode }: { mode: LayoutMode }) {
  const Icon = VIEW_MODES.find((view) => view.mode === mode)?.icon ?? Columns2
  return <Icon size={20} />
}

const OUTPUT_LABELS = { idle: 'OUTPUT OFF', connecting: 'CONNECTING', streaming: 'SENDING TO ORIGIN', error: 'OUTPUT ERROR' }

function PreviewMonitor({ source }: { source: Source }) {
  const { virtualStudio, presenterOf } = useSwitcher()
  // The presenter camera with the virtual studio on is drawn through it, as PROGRAM shows it.
  const virtual = source.kind === 'camera' && virtualStudio.enabled && presenterOf(virtualStudio) === source.id
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // Playlist sources play in an element owned by their player; mirror it onto a canvas.
  useEffect(() => {
    const element = source.element
    const context = canvasRef.current?.getContext('2d')
    if (!element || !context) return
    const timer = window.setInterval(() => {
      context.fillStyle = '#080d0b'
      context.fillRect(0, 0, 640, 360)
      if (element.readyState < 2 || !element.videoWidth) return
      const scale = Math.min(640 / element.videoWidth, 360 / element.videoHeight)
      const width = element.videoWidth * scale
      const height = element.videoHeight * scale
      context.drawImage(element, (640 - width) / 2, (360 - height) / 2, width, height)
    }, 1000 / 15)
    return () => window.clearInterval(timer)
  }, [source.element])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !source.stream) return
    video.srcObject = source.stream
    void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [source.stream])

  return (
    <section className="monitor-panel preview">
      <div className="monitor-header"><span>PREVIEW</span><small>PVW 01</small></div>
      <div className="monitor-screen">
        {source.layout || virtual || source.kind === 'image' ? (
          <LayoutCanvas source={source} />
        ) : source.element ? (
          <canvas ref={canvasRef} width={640} height={360} aria-label={`${source.name} source`} />
        ) : source.stream ? (
          <video ref={videoRef} autoPlay muted playsInline aria-label={`${source.name} source`} />
        ) : source.offline ? (
          <div className="offline-slate">{source.name} · OFFLINE</div>
        ) : (
          <div className={`test-pattern ${source.kind}`} />
        )}
        <span className="screen-caption">{source.name}</span>
        {source.layout && <LayoutOverlay source={source} />}
      </div>
      <p className="monitor-source">SOURCE: {source.name}</p>
    </section>
  )
}

// The channel logo as every screen shows it. The server adds it to the channel feed (website, TV apps,
// YouTube, Facebook), so it is shown over the monitor here rather than drawn into what is sent.
function ProgramLogo({ logo }: { logo: LogoSettings }) {
  const [vertical, horizontal] = logo.position.split('-')
  return (
    <div className="layout-overlay" aria-hidden="true">
      <img
        className="program-logo"
        src="/logo-dark.png"
        alt=""
        style={{
          width: `${logo.size}%`,
          opacity: logo.opacity / 100,
          [vertical]: `${(logo.margin * 16) / 9}%`,
          [horizontal]: `${logo.margin}%`,
        }}
      />
    </div>
  )
}

// Shows the studio-wide PROGRAM canvas; it keeps drawing (and sending) when this page is closed.
function ProgramMonitor() {
  const { programCanvas, programSource, isBlack, logo } = useSwitcher()
  const slot = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = slot.current
    if (!container) return
    container.appendChild(programCanvas)
    return () => {
      programCanvas.remove()
    }
  }, [programCanvas])

  return (
    <section className="monitor-panel program">
      <div className="monitor-header"><span>PROGRAM</span><small>PGM 01 · {OUTPUT_WIDTH}×{OUTPUT_HEIGHT}</small></div>
      <div className="monitor-screen">
        <div className="program-canvas-slot" ref={slot} />
        {programSource.layout && <LayoutOverlay source={programSource} />}
        {logo?.enabled && !isBlack && <ProgramLogo logo={logo} />}
      </div>
      <p className="monitor-source">SOURCE: {programSource.name}{isBlack ? ' · BLACK' : ''}</p>
    </section>
  )
}

function countdown(toIso: string, now: number) {
  const seconds = Math.max(0, Math.round((Date.parse(toIso) - now) / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}:${secs}`
}

// Plays the fill playlist, and hands PROGRAM to scheduled shows when their time comes.
function AutomationPanel() {
  const { automation, setAutomation, automationStatus, schedule, playlists, sources } = useSwitcher()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const nowIso = new Date(now).toISOString()
  const upcoming = schedule.filter((entry) => entry.end > nowIso).slice(0, 6)
  const next = upcoming.find((entry) => entry.start > nowIso)
  const liveInputs = sources.filter((source) => !source.owner && (source.kind === 'camera' || source.kind === 'screen' || source.kind === 'layout'))

  return (
    <section className="control-panel automation-panel" aria-label="Schedule automation">
      <div className="control-panel-heading">
        <h2><Bot size={14} /> Schedule</h2>
        <button
          className={automation.on ? 'button button-danger automation-toggle' : 'button button-primary automation-toggle'}
          type="button"
          onClick={() => setAutomation({ on: !automation.on })}
          aria-pressed={automation.on}
        >
          {automation.on ? 'TURN SCHEDULE OFF' : 'TURN SCHEDULE ON'}
        </button>
      </div>
      <div className="automation-grid">
        <div className="graphics-form">
          <label className="field-label">Fill playlist (plays between shows)
            <select className="text-input" value={automation.fillPlaylistId} onChange={(event) => setAutomation({ fillPlaylistId: event.target.value })}>
              <option value="">None</option>
              {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name} ({playlist.items.length})</option>)}
            </select>
          </label>
          <label className="field-label">Live shows cut to
            <select className="text-input" value={automation.liveSourceId} onChange={(event) => setAutomation({ liveSourceId: event.target.value })}>
              <option value="">{liveInputs.length ? 'Choose a camera or screen…' : 'Add a camera or screen first'}</option>
              {liveInputs.map((source) => <option key={source.id} value={source.id}>{source.name}{source.offline ? ' (offline)' : ''}</option>)}
            </select>
          </label>
          <p className={`automation-status mode-${automationStatus.mode}`} role="status">
            <strong>{automation.on ? 'NOW' : 'OFF'}</strong> {automationStatus.text}
            {next && automation.on && <><br /><span>Next: "{next.title}" in {countdown(next.start, now)}</span></>}
          </p>
          {automationStatus.warning && <p className="form-error">{automationStatus.warning}</p>}
          <p className="empty-note">
            Build playlists on <Link to="/studio/playlists">Playlists</Link> and set show times on <Link to="/studio/schedule">Schedule</Link>.
            While the schedule is on it controls PROGRAM; start the output and go live as usual.
          </p>
        </div>
        <div>
          <div className="rundown-heading">RUNDOWN</div>
          {upcoming.length === 0 ? (
            <p className="empty-note">Nothing scheduled. The fill playlist plays all day.</p>
          ) : (
            <ol className="rundown">
              {upcoming.map((entry) => {
                const isNow = entry.start <= nowIso
                return (
                  <li key={entry.id} className={['rundown-row', isNow ? 'current' : '', entry.kind === 'break' ? 'is-break' : ''].join(' ')}>
                    <span className="rundown-time">{formatDay(entry.start)}<br />{formatTime(entry.start)}–{formatTime(entry.end)}</span>
                    <span className="rundown-copy">
                      <strong>{entry.title}</strong>
                      <small>{describeEntry(entry)}</small>
                    </span>
                    {isNow ? <span className="pill pill-live">NOW</span> : entry === next ? <span className="pill pill-next">{countdown(entry.start, now)}</span> : null}
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      </div>
    </section>
  )
}

function StudioPage() {
  const switcher = useSwitcher()
  const imageInput = useRef<HTMLInputElement>(null)
  const { output, live, sources, previewSource, programSource } = switcher
  const [playlistId, setPlaylistId] = useState('')
  const loadedPlaylists = sources.filter((source) => source.saved?.kind === 'playlist' && !source.offline)
  const offlineCount = sources.filter((source) => source.offline).length
  // Cameras, screens and pictures that belong to a layout only show inside that layout.
  const bankSources = sources.filter((source) => !source.owner)
  const sending = output.state === 'streaming'

  return (
    <main className="studio-page">
      <header className="studio-heading">
        <div>
          <div className="eyebrow"><Radio size={13} /> GGTV STUDIO <span>/</span> GO LIVE</div>
          <h1>Go live</h1>
        </div>
        <div className="heading-badges">
          {live?.isLive && <div className="on-air-badge live"><span className="status-light" /> ON AIR</div>}
          <div className={`studio-mode output-${output.state}`}><span className="status-light" /> {OUTPUT_LABELS[output.state]}</div>
        </div>
      </header>

      <section className="control-panel output-panel" aria-label="Program output">
        <div className="output-copy">
          <h2>Program output</h2>
          <p className={output.state === 'error' ? 'output-message error' : 'output-message'} role="status">
            {output.message || '1. Start the output to send PROGRAM to the server. 2. Go live to show it on the home page. It keeps running while you use other studio pages.'}
          </p>
        </div>
        <div className="output-actions">
          <MicControl />
          <RestreamControl platform="youtube" />
          <RestreamControl platform="facebook" />
          {sending || output.state === 'connecting' ? (
            <button className="button button-muted" type="button" onClick={output.stop}><Square size={13} /> STOP OUTPUT</button>
          ) : (
            <button className="button button-dark" type="button" onClick={() => void output.start()}><RadioTower size={14} /> START OUTPUT</button>
          )}
          {live?.isLive ? (
            <button className="button button-danger" type="button" onClick={() => void switcher.endBroadcast()} disabled={switcher.liveBusy}><Square size={13} /> END BROADCAST</button>
          ) : (
            <button className="button button-primary" type="button" onClick={() => void switcher.goLive()} disabled={switcher.liveBusy || !live}><RadioTower size={14} /> GO LIVE</button>
          )}
        </div>
      </section>

      <div className="studio-notice"><AlertTriangle size={15} /><span>PROGRAM shows exactly what is sent. You can switch to other tabs and studio pages while sending; closing this tab or letting the computer sleep stops the output.</span></div>

      <div className="monitor-grid">
        <PreviewMonitor source={previewSource} />
        <ProgramMonitor />
      </div>

      <section className="switcher-bar" aria-label="Transition controls">
        <MicMeter />
        <div className="transition-options" role="group" aria-label="Transition type">
          {['CUT', 'FADE', 'MERGE', 'WIPE'].map((mode) => (
            <button
              className={switcher.transition === mode ? 'transition-option selected' : 'transition-option'}
              key={mode}
              type="button"
              aria-pressed={switcher.transition === mode}
              onClick={() => switcher.setTransition(mode)}
            >{mode}</button>
          ))}
        </div>
        <label className="duration-control">DURATION
          <input type="range" min="0" max="2000" step="50" value={switcher.duration} onChange={(event) => switcher.setDuration(Number(event.target.value))} />
          <span className="duration-value">{switcher.duration} ms</span>
        </label>
        <button className="take-button" type="button" onClick={switcher.takeProgram}>TAKE <span>↗</span></button>
        <button className={switcher.isBlack ? 'ftb-button active' : 'ftb-button'} type="button" onClick={switcher.toggleBlack}>
          <Square size={13} /> FTB
        </button>
      </section>

      {switcher.virtualStudio.enabled && (
        <section className="control-panel set-camera-panel" aria-label="Virtual studio camera">
          <SetCameraControl
            label={usesSet(switcher.virtualStudio) ? '3D camera' : 'Studio camera'}
            threeD={usesSet(switcher.virtualStudio)}
            set={switcher.virtualStudio.set}
            onChange={(patch) => switcher.applyVirtualStudio({ ...switcher.virtualStudio, set: { ...switcher.virtualStudio.set, ...patch } })}
          />
        </section>
      )}

      <div className="studio-lower-grid">
        <section className="control-panel">
          <div className="control-panel-heading"><h2>Input bank</h2><span>{bankSources.length.toString().padStart(2, '0')} SOURCES · SAVED IN THIS BROWSER</span></div>
          <div className="input-bank">
            {bankSources.map((source, index) => (
              <div key={source.id} className="input-tile-wrap">
                <button
                  className={[
                    'input-tile',
                    previewSource.id === source.id ? 'previewing' : '',
                    programSource.id === source.id ? 'on-program' : '',
                    source.offline ? 'offline' : '',
                  ].join(' ')}
                  type="button"
                  onClick={() => switcher.selectPreview(source)}
                  aria-pressed={previewSource.id === source.id}
                  title={source.offline ? 'Click to reconnect' : undefined}
                >
                  <span className={`input-art ${source.kind}`}>
                    {source.offline ? <RefreshCw size={18} /> : source.kind === 'guest' ? <UserRound size={20} /> : source.layout ? <LayoutIcon mode={source.layout.mode} /> : source.kind === 'camera' ? <Camera size={20} /> : source.kind === 'image' ? <ImageIcon size={20} /> : source.kind === 'screen' ? <MonitorUp size={20} /> : source.kind === 'media' ? <Video size={20} /> : <Signal size={20} />}
                  </span>
                  <span className="input-label">{String(index + 1).padStart(2, '0')} · {source.name}{source.offline ? ' · RECONNECT' : ''}</span>
                </button>
                {source.saved?.kind === 'playlist' && !source.offline && (
                  <button
                    className="tile-play"
                    type="button"
                    onClick={() => switcher.togglePlay(source)}
                    aria-label={`${switcher.mediaPaused[source.id] ? 'Play' : 'Pause'} ${source.name}`}
                    title={switcher.mediaPaused[source.id] ? 'Play (TAKE always starts it from the beginning)' : 'Pause'}
                  >
                    {switcher.mediaPaused[source.id] ? <Play size={12} /> : <Pause size={12} />}
                  </button>
                )}
                {source.id !== 'bars' && (
                  <button className="tile-remove" type="button" onClick={() => switcher.removeSource(source)} aria-label={`Remove ${source.name}`}><X size={11} /></button>
                )}
              </div>
            ))}
          </div>
          <div className="capture-actions">
            <AddCameraControl />
            <button className="capture-button" type="button" onClick={() => void switcher.addCapture('screen')}><ScreenShare size={14} /> SHARE SCREEN</button>
            <button className="capture-button" type="button" onClick={() => imageInput.current?.click()}><ImagePlus size={14} /> ADD IMAGE</button>
            <input
              ref={imageInput}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void switcher.addImage(file)
              }}
            />
            {offlineCount > 0 && (
              <button className="capture-button primary" type="button" onClick={() => void switcher.reconnectAll()}><RefreshCw size={14} /> RECONNECT {offlineCount} SAVED</button>
            )}
          </div>
          <div className="playlist-loader">
            <select className="text-input" aria-label="Playlist to load" value={playlistId} onChange={(event) => setPlaylistId(event.target.value)}>
              <option value="">{switcher.playlists.length ? 'Choose a playlist…' : 'No playlists yet'}</option>
              {switcher.playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name} ({playlist.items.length})</option>)}
            </select>
            <button className="capture-button" type="button" onClick={() => switcher.loadPlaylist(playlistId)} disabled={!playlistId}><ListVideo size={14} /> LOAD PLAYLIST</button>
          </div>
          {loadedPlaylists.length > 0 && (
            <ul className="loaded-playlists">
              {loadedPlaylists.map((source) => (
                <li key={source.id}>
                  <span className="loaded-name"><strong>{source.name}</strong><small className={switcher.playerStatus[source.id]?.isError ? 'error' : ''}>{switcher.playerStatus[source.id]?.text ?? 'Loading…'}</small></span>
                  <button className="dash-icon-button light" type="button" onClick={() => switcher.togglePlay(source)} aria-label={`${switcher.mediaPaused[source.id] ? 'Play' : 'Pause'} ${source.name}`}>{switcher.mediaPaused[source.id] ? <Play size={13} /> : <Pause size={13} />}</button>
                  <button className="dash-icon-button light" type="button" onClick={() => switcher.skip(source)} aria-label={`Skip to the next video in ${source.name}`}><SkipForward size={13} /></button>
                </li>
              ))}
            </ul>
          )}
          <p className="studio-message" role="status">{switcher.message}</p>
        </section>

        <section className="control-panel">
          <div className="control-panel-heading"><h2>On-air graphics</h2><span>LOWER THIRD · TICKER · LOGO · CHAT</span></div>
          <div className="graphics-form">
            <label className="field-label">Headline
              <input className="text-input" value={switcher.lowerTitle} onChange={(event) => switcher.setLowerTitle(event.target.value)} maxLength={48} />
            </label>
            <label className="field-label">Subheading
              <input className="text-input" value={switcher.lowerDetail} onChange={(event) => switcher.setLowerDetail(event.target.value)} maxLength={72} />
            </label>
            <label className="field-label">Ticker message
              <input className="text-input" value={switcher.ticker} onChange={(event) => switcher.setTicker(event.target.value)} maxLength={100} />
            </label>
            <label className="field-label">Logo position
              <select className="text-input" value={switcher.logoCorner} disabled={!switcher.logo} onChange={(event) => switcher.setLogoCorner(event.target.value as LogoCorner)}>
                <option value="top-right">Top right</option>
                <option value="top-left">Top left</option>
                <option value="bottom-right">Bottom right</option>
                <option value="bottom-left">Bottom left</option>
              </select>
            </label>
            <div className="graphics-actions">
              <button className={switcher.lowerOnAir ? 'button button-danger' : 'button button-dark'} type="button" onClick={switcher.toggleLower}>
                <Captions size={14} /> {switcher.lowerOnAir ? 'TAKE LOWER OFF' : 'TAKE LOWER'}
              </button>
              <button className={switcher.tickerOnAir ? 'button button-danger' : 'button button-muted'} type="button" onClick={switcher.toggleTicker}>
                <Signal size={14} /> {switcher.tickerOnAir ? 'TAKE TICKER OFF' : 'TAKE TICKER'}
              </button>
              <button className={switcher.logoOnAir ? 'button button-danger' : 'button button-muted'} type="button" onClick={switcher.toggleLogo} aria-pressed={switcher.logoOnAir} disabled={!switcher.logo}
                title="The channel logo from Settings → Logo, on the website, TV apps, YouTube and Facebook">
                <BadgeCheck size={14} /> {switcher.logoOnAir ? 'TAKE LOGO OFF' : 'TAKE LOGO'}
              </button>
              <button className={switcher.chatQrOnAir ? 'button button-danger' : 'button button-muted'} type="button" onClick={switcher.toggleChatQr} aria-pressed={switcher.chatQrOnAir}
                title="Opens the live chat and shows its QR code in the bottom left corner">
                <MessageCircle size={14} /> {switcher.chatQrOnAir ? 'TAKE CHAT OFF' : 'TAKE CHAT'}
              </button>
            </div>
          </div>
        </section>
      </div>

      <AutomationPanel />

      <footer className="studio-footer"><span><Signal size={12} /> PVW {previewSource.name}</span><span>PGM {programSource.name} {switcher.isBlack ? '· BLACK' : ''}</span></footer>
    </main>
  )
}

export default StudioPage
