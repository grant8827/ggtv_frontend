import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeftRight, Camera, Columns2, Columns3, ImageIcon, LayoutGrid, LayoutPanelLeft, Maximize, MonitorUp, PictureInPicture2, Plus, RotateCw, Tag, UserRound, Video } from 'lucide-react'
import { layoutRects, OUTPUT_HEIGHT, OUTPUT_WIDTH, SLOT_COUNT, SLOT_NAMES, type LayoutMode, type Source } from './programCompositor'
import { Popover } from './Popover'
import { usePopover } from './usePopover'
import { useSwitcher } from './switcherContext'
import { VIEW_MODES } from './viewModes'

// Draws a layout source for the PREVIEW monitor (PROGRAM already has its own canvas).
export function LayoutCanvas({ source }: { source: Source }) {
  const { drawSourceFrame } = useSwitcher()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const current = useRef(source)

  useEffect(() => {
    current.current = source
  })

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d')
    if (!context) return
    context.setTransform(640 / OUTPUT_WIDTH, 0, 0, 360 / OUTPUT_HEIGHT, 0, 0)
    const timer = window.setInterval(() => drawSourceFrame(context, current.current), 1000 / 15)
    return () => window.clearInterval(timer)
  }, [drawSourceFrame])

  return <canvas ref={canvasRef} width={640} height={360} aria-label={`${source.name} layout`} />
}

const PIP_SIZES = [{ label: 'S', width: 0.22 }, { label: 'M', width: 0.28 }, { label: 'L', width: 0.36 }]
const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max)

// Sits over a monitor showing a layout: switch views, right-click a screen to change it, move
// everyone round the screens, show or hide names, and move or resize the corner screen.
export function LayoutOverlay({ source }: { source: Source }) {
  const { updateLayout } = useSwitcher()
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null)
  const layout = source.layout
  const [dragging, setDragging] = useState(false)
  const [menu, setMenu] = useState<{ slot: number; x: number; y: number } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!layout) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, startY: event.clientY, x: layout.pip.x, y: layout.pip.y }
    setDragging(true)
  }, [layout])

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const box = frame.current?.getBoundingClientRect()
    if (!drag.current || !box || !layout) return
    const width = layout.pip.width
    // In a 16:9 frame the corner screen's height, as a fraction, equals its width fraction.
    const x = clamp(drag.current.x + (event.clientX - drag.current.startX) / box.width, 1 - width)
    const y = clamp(drag.current.y + (event.clientY - drag.current.startY) / box.height, 1 - width)
    updateLayout(source.id, { pip: { ...layout.pip, x, y } })
  }, [layout, source.id, updateLayout])

  const endDrag = useCallback(() => {
    drag.current = null
    setDragging(false)
  }, [])

  if (!layout) return null
  const { pip } = layout

  function openMenu(event: ReactMouseEvent, slot: number) {
    event.preventDefault()
    setMenu({ slot, x: event.clientX, y: event.clientY })
  }

  const setMode = (mode: LayoutMode) => updateLayout(source.id, { mode })
  const count = SLOT_COUNT[layout.mode]
  // Two screens swap; three or four move round one place (the last screen's source goes first).
  const rotate = () => {
    const shown = layout.slots.slice(0, count)
    updateLayout(source.id, { slots: [shown[count - 1], ...shown.slice(0, count - 1), ...layout.slots.slice(count)] })
  }
  const resize = (width: number) => updateLayout(source.id, {
    pip: { width, x: clamp(pip.x, 1 - width), y: clamp(pip.y, 1 - width) },
  })

  return (
    <div className="layout-overlay" ref={frame}>
      {/* Right-click a screen to change what it shows. */}
      {layout.mode !== 'pip' ? layoutRects(layout).map((rect, index) => (
        <div
          key={index}
          className="slot-area"
          style={{ left: `${(rect.x / OUTPUT_WIDTH) * 100}%`, top: `${(rect.y / OUTPUT_HEIGHT) * 100}%`, width: `${(rect.width / OUTPUT_WIDTH) * 100}%`, height: `${(rect.height / OUTPUT_HEIGHT) * 100}%` }}
          onContextMenu={(event) => openMenu(event, index)}
          title={`${SLOT_NAMES[layout.mode][index]}: right-click to change it`}
        />
      )) : (
        <div className="slot-area" style={{ inset: 0 }} onContextMenu={(event) => openMenu(event, 0)} title="Right-click to change the main screen" />
      )}
      {layout.mode === 'pip' && (
        <div
          className={dragging ? 'pip-handle dragging' : 'pip-handle'}
          style={{ left: `${pip.x * 100}%`, top: `${pip.y * 100}%`, width: `${pip.width * 100}%`, height: `${pip.width * 100}%` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onContextMenu={(event) => openMenu(event, 1)}
          title="Drag to move the corner screen. Right-click to change it."
          role="slider"
          aria-label="Corner screen position"
          aria-valuetext={`${Math.round(pip.x * 100)}% across, ${Math.round(pip.y * 100)}% down`}
        />
      )}
      <div className="layout-toolbar">
        {VIEW_MODES.map(({ mode, label, icon: Icon }) => (
          <button key={mode} type="button" className={layout.mode === mode ? 'selected' : ''} onClick={() => setMode(mode)} title={label} aria-label={label} aria-pressed={layout.mode === mode}>
            <Icon size={12} />
          </button>
        ))}
        <span className="layout-toolbar-gap" />
        <button type="button" onClick={rotate} title={count === 2 ? 'Swap the two screens' : 'Move everyone round one screen'} aria-label={count === 2 ? 'Swap screens' : 'Rotate screens'}>
          {count === 2 ? <ArrowLeftRight size={12} /> : <RotateCw size={12} />}
        </button>
        <button type="button" className={layout.showNames ? 'selected' : ''} onClick={() => updateLayout(source.id, { showNames: !layout.showNames })} title={layout.showNames ? 'Hide name tags' : 'Show name tags'} aria-pressed={layout.showNames}>
          <Tag size={12} />
        </button>
        {layout.mode === 'pip' && PIP_SIZES.map((size) => (
          <button key={size.label} type="button" className={Math.abs(pip.width - size.width) < 0.01 ? 'selected' : ''} onClick={() => resize(size.width)} title={`Corner screen size ${size.label}`}>{size.label}</button>
        ))}
      </div>
      {menu && <SlotMenu layoutId={source.id} slot={menu.slot} x={menu.x} y={menu.y} onClose={closeMenu} />}
    </div>
  )
}

// A small live picture of a guest's camera, so the operator can tell guests apart in the menu.
function GuestThumb({ stream }: { stream?: MediaStream }) {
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
  return <video className="guest-thumb" ref={ref} autoPlay muted playsInline aria-hidden="true" />
}

// The right-click menu for one layout screen: a camera, a picture, a screen share, a guest, or empty.
function SlotMenu({ layoutId, slot, x, y, onClose }: { layoutId: string; slot: number; x: number; y: number; onClose: () => void }) {
  const { sources, setLayoutSlot, updateLayout, guests: calls } = useSwitcher()
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const menuRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const layout = sources.find((source) => source.id === layoutId)?.layout
  const current = layout?.slots[slot] ?? null
  const guests = sources.filter((source) => source.kind === 'guest')
  // Guests who opened their link but whose video call hasn't finished connecting yet. They can't
  // go on a screen until it does, but listing them shows the operator where the call is stuck.
  const pending = calls.filter((call) => !guests.some((guest) => guest.id === `guest-${call.guestId}`))
  const shared = sources.filter((source) => !source.owner && !source.layout && !source.auto && source.kind !== 'guest' && source.kind !== 'pattern' && !source.offline)

  useEffect(() => {
    navigator.mediaDevices.enumerateDevices()
      .then((all) => setCameras(all.filter((device) => device.kind === 'videoinput')))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onClose, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])

  const choose = (choice: Parameters<typeof setLayoutSlot>[2]) => {
    onClose()
    void setLayoutSlot(layoutId, slot, choice)
  }

  // Keep the menu on screen near where it was opened.
  const left = Math.max(8, Math.min(x, window.innerWidth - 248))
  const top = Math.max(8, Math.min(y, window.innerHeight - 420))
  const title = layout ? SLOT_NAMES[layout.mode][slot] : 'Screen'
  const currentSource = sources.find((source) => source.id === current)
  const guestName = currentSource?.kind === 'guest' ? currentSource.name.replace(/^GUEST:\s*/, '') : ''
  const setLabel = (label: string) => {
    if (!layout) return
    updateLayout(layoutId, { labels: layout.labels.map((item, index) => index === slot ? label : item) })
  }

  return createPortal(
    <div className="slot-menu" ref={menuRef} style={{ left, top }} role="menu" aria-label={`Change the ${title.toLowerCase()}`}>
      <div className="slot-menu-title">{title}</div>
      <label className="slot-menu-name">
        <span>Name on screen</span>
        <input
          className="text-input"
          value={layout?.labels[slot] ?? ''}
          onChange={(event) => setLabel(event.target.value.slice(0, 40))}
          onKeyDown={(event) => event.key === 'Enter' && onClose()}
          placeholder={guestName || 'e.g. the host’s name'}
          maxLength={40}
        />
      </label>
      <div className="slot-menu-group">Guest</div>
      {/* Connected guests show their live video, so the operator can tell them apart. */}
      {guests.map((guest) => (
        <button key={guest.id} type="button" role="menuitem" className={guest.id === current ? 'guest-item current' : 'guest-item'} onClick={() => choose({ kind: 'source', id: guest.id })}>
          <GuestThumb stream={guest.stream} />
          <span>{guest.name.replace(/^GUEST:\s*/, '')}{guest.id === current ? ' · ON THIS SCREEN' : ''}</span>
        </button>
      ))}
      {pending.map((call) => (
        <div key={call.guestId} className={call.state === 'failed' ? 'slot-menu-pending failed' : 'slot-menu-pending'} role="status">
          <UserRound size={13} />
          <span>{call.name} · {call.state === 'failed' ? "couldn't connect (network)" : 'connecting…'}</span>
        </div>
      ))}
      <button type="button" role="menuitem" className={current === null ? 'current' : ''} onClick={() => choose({ kind: 'empty' })}>
        <UserRound size={13} /> Empty screen
      </button>
      <div className="slot-menu-group">Camera</div>
      {(cameras.length ? cameras : [{ deviceId: '', label: '' } as MediaDeviceInfo]).map((camera, index) => (
        <button key={`camera-${index}`} type="button" role="menuitem" onClick={() => choose({ kind: 'camera', deviceId: camera.deviceId })}>
          <Camera size={13} /> {camera.label || (cameras.length > 1 ? `Camera ${index + 1}` : 'Camera')}
        </button>
      ))}
      <div className="slot-menu-group">Other</div>
      <button type="button" role="menuitem" onClick={() => fileRef.current?.click()}><ImageIcon size={13} /> Image…</button>
      <button type="button" role="menuitem" onClick={() => choose({ kind: 'screen' })}><MonitorUp size={13} /> Share screen</button>
      {shared.map((item) => (
        <button key={item.id} type="button" role="menuitem" className={item.id === current ? 'current' : ''} onClick={() => choose({ kind: 'source', id: item.id })}>
          {item.kind === 'camera' ? <Camera size={13} /> : item.kind === 'screen' ? <MonitorUp size={13} /> : item.kind === 'image' ? <ImageIcon size={13} /> : <Video size={13} />} {item.name}
        </button>
      ))}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) choose({ kind: 'image', file })
          else onClose()
        }}
      />
    </div>,
    document.body,
  )
}

const LAYOUT_CHOICES: { mode: 'full' | LayoutMode; label: string; note: string; icon: typeof Maximize }[] = [
  { mode: 'full', label: 'Full screen', note: 'The camera on its own', icon: Maximize },
  { mode: 'split', label: 'Split screen', note: 'Camera left, guest right', icon: Columns2 },
  { mode: 'pip', label: 'Corner screen', note: 'Guest in a small screen you can move', icon: PictureInPicture2 },
  { mode: 'trio', label: '3-way', note: 'Camera and two guests side by side', icon: Columns3 },
  { mode: 'stack', label: '3-way stacked', note: 'Camera left, two guests stacked right', icon: LayoutPanelLeft },
  { mode: 'quad', label: '4-way', note: 'Camera and three guests in a grid', icon: LayoutGrid },
]

// ADD CAMERA: choose which camera, and whether it goes on its own or in a layout with a guest.
export function AddCameraControl() {
  const { addCamera } = useSwitcher()
  const { open, setOpen, ref, show } = usePopover()
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [mode, setMode] = useState<'full' | LayoutMode>('full')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loadCameras = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      const found = all.filter((device) => device.kind === 'videoinput')
      setCameras(found)
      return found
    } catch {
      setError('This browser cannot list cameras.')
      return []
    }
  }, [])

  useEffect(() => {
    if (!open) return
    navigator.mediaDevices.addEventListener('devicechange', loadCameras)
    return () => navigator.mediaDevices.removeEventListener('devicechange', loadCameras)
  }, [open, loadCameras])

  // Browsers hide the cameras' names and ids (so they can't be chosen) until the page has been
  // allowed to use a camera; ask for that straight away, then list them again.
  const allowAccess = useCallback(async () => {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      stream.getTracks().forEach((track) => track.stop())
      await loadCameras()
    } catch {
      setError('Camera access is blocked. Click the camera icon in the address bar, choose Allow, then try again.')
    }
  }, [loadCameras])

  const onClick = () => {
    setError('')
    if (!open) {
      void loadCameras().then((found) => {
        if (found.some((camera) => !camera.deviceId || !camera.label)) void allowAccess()
      })
    }
    show()
  }

  const add = async () => {
    setBusy(true)
    setError('')
    const problem = await addCamera(cameras.some((camera) => camera.deviceId === deviceId) ? deviceId : '', mode)
    setBusy(false)
    // Stay open on a problem so it can be read and fixed here.
    if (problem) setError(problem)
    else setOpen(false)
  }

  const namesHidden = cameras.length > 0 && cameras.some((camera) => !camera.deviceId || !camera.label)
  const choosable = cameras.filter((camera) => camera.deviceId)

  return (
    <div className="output-control" ref={ref}>
      <button className="capture-button" type="button" onClick={onClick} aria-expanded={open}><Camera size={14} /> ADD CAMERA</button>
      {open && (
        <Popover title="Add camera">
          <label className="field-label">Camera
            <select className="text-input" value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
              <option value="">Default camera</option>
              {choosable.map((camera, index) => <option key={camera.deviceId} value={camera.deviceId}>{camera.label || `Camera ${index + 1}`}</option>)}
            </select>
          </label>
          {namesHidden && <button className="popover-link" type="button" onClick={() => void allowAccess()}>Allow camera access to list your cameras</button>}
          <div className="layout-choices" role="radiogroup" aria-label="Screen layout">
            {LAYOUT_CHOICES.map((choice) => (
              <button
                key={choice.mode}
                type="button"
                role="radio"
                aria-checked={mode === choice.mode}
                className={mode === choice.mode ? 'layout-choice selected' : 'layout-choice'}
                onClick={() => setMode(choice.mode)}
              >
                <span className={`layout-thumb ${choice.mode}`}><span /><span /><span /><span /></span>
                <strong>{choice.label}</strong>
                <small>{choice.note}</small>
              </button>
            ))}
          </div>
          {mode !== 'full' && <p className="popover-note">Guests join backstage. Put them on the empty screens with ADD TO BROADCAST on the Guests tab, or right-click a screen.</p>}
          {error && <p className="popover-note error">{error}</p>}
          <div className="popover-actions">
            <button className="button button-primary" type="button" onClick={() => void add()} disabled={busy}><Plus size={13} /> ADD TO PREVIEW</button>
          </div>
        </Popover>
      )}
    </div>
  )
}
