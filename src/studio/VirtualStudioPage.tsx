import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Armchair, Box, Check, Film, Image as ImageIcon, Save, Sparkles, Trash2, Undo2, Upload, UserRound, Wand2, X } from 'lucide-react'
import { api, errorMessage } from '../api'
import { useSwitcher } from './switcherContext'
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'
import {
  DEFAULT_LOOK, drawCover, lookOf, normalizeLook, preloadSegmenter, preloadSetEngine, segmenterError, setEngineError, SET_SCENES, usesSet, VirtualStudioRenderer,
  type SetLook, type StudioImage, type VirtualStudioConfig, type VirtualStudioLook,
} from './virtualStudio'
import { chromaKeyError } from './chromaKey'
import SetCameraControl from './SetCameraControl'

type Asset = StudioImage & { kind: 'background' | 'desk'; type: string; size: number; uploadedAt: string }
type Preset = { id: string; name: string; config: VirtualStudioLook; updatedAt: string }
type Library = { backgrounds: StudioImage[]; desks: StudioImage[] }

const rgbToHex = (rgb: [number, number, number]) => `#${rgb.map((value) => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, '0')).join('')}`

// The built-in library: images in public/virtual-studio, listed in its library.json.
async function loadLibrary(): Promise<Library> {
  const response = await fetch('/virtual-studio/library.json', { cache: 'no-cache' })
  if (!response.ok) return { backgrounds: [], desks: [] }
  const data = await response.json() as { backgrounds?: { name: string; file: string }[]; desks?: { name: string; file: string }[] }
  const list = (items: { name: string; file: string }[] | undefined, folder: string) =>
    (items ?? []).map(({ name, file }) => ({ id: `library:${folder}/${file}`, name, url: `/virtual-studio/${folder}/${file}` }))
  return { backgrounds: list(data.backgrounds, 'backgrounds'), desks: list(data.desks, 'desks') }
}

async function uploadAsset(file: File, kind: 'background' | 'desk') {
  const response = await fetch(`/api/studio/assets?kind=${kind}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-GGTV-Studio': '1', 'X-File-Name': encodeURIComponent(file.name), 'Content-Type': file.type },
    body: file,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? `Upload failed (${response.status})`)
  return data as Asset
}

// A desk should be see-through around the desk itself; warn if the picture has no transparency.
async function hasTransparency(file: File) {
  const bitmap = await createImageBitmap(file)
  const probe = document.createElement('canvas')
  probe.width = 64
  probe.height = 64
  const context = probe.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, 64, 64)
  bitmap.close()
  const { data } = context.getImageData(0, 0, 64, 64)
  for (let index = 3; index < data.length; index += 4) if (data[index] < 250) return true
  return false
}

function Slider({ label, value, min, max, step, onChange, format = (v) => v.toFixed(2) }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; format?: (value: number) => string
}) {
  return (
    <label className="field-label vs-slider">
      <span>{label} <b>{format(value)}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  )
}

function Switch({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={on ? 'logo-switch on' : 'logo-switch'} onClick={() => onChange(!on)}>
      <span className="logo-switch-track"><span className="logo-switch-knob" /></span>
      <span>{children}</span>
    </button>
  )
}

// A grid of pictures to choose from: the built-in library, then uploads (which can be deleted).
function ImagePicker({ library, uploads, selected, onSelect, onUpload, onDelete, busy, kind }: {
  library: StudioImage[]; uploads: Asset[]; selected: StudioImage | null; onSelect: (image: StudioImage) => void
  onUpload: (file: File) => void; onDelete: (asset: Asset) => void; busy: boolean; kind: 'background' | 'desk'
}) {
  const input = useRef<HTMLInputElement>(null)
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onUpload(file)
  }
  const tile = (image: StudioImage, asset?: Asset) => (
    <div key={image.id} className={selected?.id === image.id ? 'vs-tile selected' : 'vs-tile'}>
      <button type="button" onClick={() => onSelect(image)} title={image.name} aria-pressed={selected?.id === image.id}>
        <img src={image.url} alt="" loading="lazy" />
        <span>{image.name}</span>
      </button>
      {asset && <button type="button" className="vs-tile-remove" onClick={() => onDelete(asset)} aria-label={`Delete ${image.name}`} title="Delete"><X size={11} /></button>}
    </div>
  )
  return (
    <div className="vs-picker">
      {library.length === 0 && uploads.length === 0 && (
        <p className="empty-note">No {kind}s yet. Upload {kind === 'desk' ? 'a PNG with a transparent background' : 'a JPG, PNG or WebP picture'}.</p>
      )}
      <div className="vs-tiles">
        {library.map((image) => tile(image))}
        {uploads.map((asset) => tile(asset, asset))}
        <button type="button" className="vs-tile vs-upload" onClick={() => input.current?.click()} disabled={busy}>
          <Upload size={16} /> {busy ? 'UPLOADING…' : 'UPLOAD'}
        </button>
      </div>
      <input ref={input} type="file" hidden accept={kind === 'desk' ? 'image/png,image/webp' : 'image/jpeg,image/png,image/webp'} onChange={pick} />
    </div>
  )
}

function VirtualStudioPage() {
  const { sources, virtualStudio, applyVirtualStudio, presenterOf, screenPictureOf, videoFor } = useSwitcher()
  // The draft being edited and previewed; APPLY puts it on air.
  const [draft, setDraft] = useState<VirtualStudioConfig>(virtualStudio)
  const [library, setLibrary] = useState<Library>({ backgrounds: [], desks: [] })
  const [assets, setAssets] = useState<Asset[]>([])
  const [presets, setPresets] = useState<Preset[]>([])
  const [presetName, setPresetName] = useState('')
  const [busy, setBusy] = useState<string>('')
  const [message, setMessage] = useState('')
  const [engineNote, setEngineNote] = useState('')
  // Green screen chosen, but the camera picture has no green screen in it.
  const [noScreen, setNoScreen] = useState(false)
  const preview = useRef<HTMLCanvasElement>(null)
  const draftRef = useRef(draft)
  // Green screen tools for the preview only: picking the key colour by clicking the camera picture,
  // and a checkerboard behind the presenter to check the edges. keyHex: the key colour in use.
  const [picking, setPicking] = useState(false)
  const [checker, setChecker] = useState(false)
  const [keyHex, setKeyHex] = useState('')
  const toolsRef = useRef({ picking, checker })

  useEffect(() => {
    draftRef.current = draft
    toolsRef.current = { picking, checker }
  })

  const cameras = sources.filter((source) => source.kind === 'camera' && !source.offline)
  const presenterId = presenterOf(draft)
  const changed = JSON.stringify(draft) !== JSON.stringify(virtualStudio)

  useEffect(() => {
    preloadSegmenter()
    preloadSetEngine()
    loadLibrary().then(setLibrary).catch(() => undefined)
    api<Asset[]>('/studio/assets').then(setAssets).catch((caught) => setMessage(errorMessage(caught)))
    api<Preset[]>('/studio/presets').then(setPresets).catch(() => undefined)
  }, [])

  // The live preview: the presenter's camera with the draft look, at 30 fps.
  useEffect(() => {
    const context = preview.current?.getContext('2d')
    if (!context) return
    const renderer = new VirtualStudioRenderer()
    let frame = 0
    let lastHex = 0
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const video = presenterId ? videoFor(presenterId) : undefined
      if (!video || video.readyState < 2 || !video.videoWidth) {
        context.fillStyle = '#17211d'
        context.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
        return
      }
      const config = draftRef.current
      const tools = toolsRef.current
      if (tools.picking) {
        // The raw camera, so a click samples the screen's real colour.
        drawCover(context, video, video.videoWidth, video.videoHeight, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
        return
      }
      const picture = config.enabled ? renderer.render(video, config, screenPictureOf(config), tools.checker) : video
      context.drawImage(picture, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
      const now = performance.now()
      if (renderer.keyColour && now - lastHex > 500) {
        lastHex = now
        setKeyHex(rgbToHex(renderer.keyColour))
      }
      const { background } = config
      setNoScreen(config.enabled && background.enabled && background.removal === 'chroma' && renderer.screenFound === false)
      const error = segmenterError() || chromaKeyError() || setEngineError()
      if (error) setEngineNote(error)
    }
    draw()
    return () => {
      cancelAnimationFrame(frame)
      renderer.dispose()
    }
  }, [presenterId, videoFor, screenPictureOf])

  const setLook = useCallback((patch: (look: VirtualStudioConfig) => Partial<VirtualStudioConfig>) => {
    setDraft((current) => ({ ...current, ...patch(current) }))
  }, [])
  const setBackground = (patch: Partial<VirtualStudioLook['background']>) => setLook((current) => ({ background: { ...current.background, ...patch } }))
  const setPresenter = (patch: Partial<VirtualStudioLook['presenter']>) => setLook((current) => ({ presenter: { ...current.presenter, ...patch } }))
  const setDesk = (patch: Partial<VirtualStudioLook['desk']>) => setLook((current) => ({ desk: { ...current.desk, ...patch } }))
  const setSet = (patch: Partial<SetLook>) => setLook((current) => ({ set: { ...current.set, ...patch } }))
  // Camera moves (angle, zoom) are live: with the virtual studio on air they go straight to the broadcast too.
  const moveCamera = (patch: Partial<SetLook>) => {
    setSet(patch)
    if (virtualStudio.enabled) applyVirtualStudio({ ...virtualStudio, set: { ...virtualStudio.set, ...patch } })
  }

  // The key colour from where the preview (showing the raw camera) was clicked: the average of the
  // pixels around that spot, so camera noise doesn't throw it off.
  const pickColour = (event: MouseEvent<HTMLCanvasElement>) => {
    const canvas = preview.current
    if (!picking || !canvas) return
    const box = canvas.getBoundingClientRect()
    const x = Math.round(((event.clientX - box.left) / box.width) * OUTPUT_WIDTH)
    const y = Math.round(((event.clientY - box.top) / box.height) * OUTPUT_HEIGHT)
    const { data } = canvas.getContext('2d')!.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5)
    const sum = [0, 0, 0]
    for (let index = 0; index < data.length; index += 4) for (let channel = 0; channel < 3; channel++) sum[channel] += data[index + channel]
    const color = rgbToHex(sum.map((total) => total / (data.length / 4) / 255) as [number, number, number])
    setChroma({ auto: false, color })
    setPicking(false)
    setMessage(`Key colour set to ${color.toUpperCase()} from the camera picture.`)
  }

  const apply = (config = draft) => {
    applyVirtualStudio(config)
    setDraft(config)
    setMessage(config.enabled ? 'Applied. The broadcast shows the new studio now.' : 'Applied. The virtual studio is off.')
  }

  // Turning the whole virtual studio on or off takes effect on air straight away.
  const toggleOnAir = (enabled: boolean) => apply({ ...draft, enabled })

  const upload = async (file: File, kind: 'background' | 'desk') => {
    setBusy(kind)
    setMessage('')
    try {
      if (kind === 'desk' && !(await hasTransparency(file))) {
        setMessage('This desk picture has no transparent areas, so it will cover the presenter as a solid block. Use a PNG with a transparent background.')
      }
      const asset = await uploadAsset(file, kind)
      setAssets((current) => [...current, asset])
      if (kind === 'background') setBackground({ image: asset, enabled: true })
      else setDesk({ image: asset, enabled: true })
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'The upload failed.')
    } finally {
      setBusy('')
    }
  }

  const removeAsset = async (asset: Asset) => {
    if (!window.confirm(`Delete "${asset.name}"?`)) return
    try {
      await api(`/studio/assets/${asset.id}`, { method: 'DELETE' })
      setAssets((current) => current.filter((item) => item.id !== asset.id))
      if (draft.background.image?.id === asset.id) setBackground({ image: null })
      if (draft.desk.image?.id === asset.id) setDesk({ image: null, enabled: false })
    } catch (caught) {
      setMessage(errorMessage(caught))
    }
  }

  const savePreset = async (existing?: Preset) => {
    const name = existing?.name ?? presetName.trim()
    if (!name) return
    try {
      const body = { name, config: lookOf(draft) }
      const saved = existing
        ? await api<Preset>(`/studio/presets/${existing.id}`, { method: 'PUT', body })
        : await api<Preset>('/studio/presets', { method: 'POST', body })
      setPresets((current) => existing ? current.map((item) => item.id === saved.id ? saved : item) : [...current, saved])
      setPresetName('')
      setMessage(existing ? `Preset "${name}" updated.` : `Preset "${name}" saved.`)
    } catch (caught) {
      setMessage(errorMessage(caught))
    }
  }

  const renamePreset = async (preset: Preset) => {
    const name = window.prompt('Preset name', preset.name)?.trim()
    if (!name || name === preset.name) return
    try {
      const saved = await api<Preset>(`/studio/presets/${preset.id}`, { method: 'PUT', body: { name, config: preset.config } })
      setPresets((current) => current.map((item) => item.id === saved.id ? saved : item))
    } catch (caught) {
      setMessage(errorMessage(caught))
    }
  }

  const deletePreset = async (preset: Preset) => {
    if (!window.confirm(`Delete the preset "${preset.name}"?`)) return
    try {
      await api(`/studio/presets/${preset.id}`, { method: 'DELETE' })
      setPresets((current) => current.filter((item) => item.id !== preset.id))
    } catch (caught) {
      setMessage(errorMessage(caught))
    }
  }

  // Loads a preset into the preview; APPLY puts it on air (or APPLY NOW does both).
  const loadPreset = (preset: Preset, andApply: boolean) => {
    const next = { ...draft, ...normalizeLook(preset.config), enabled: true }
    if (andApply) apply(next)
    else {
      setDraft(next)
      setMessage(`Preset "${preset.name}" loaded into the preview. Press APPLY TO BROADCAST to use it.`)
    }
  }

  const { background, presenter, desk, set } = draft
  const chroma = background.chroma
  const setChroma = (patch: Partial<VirtualStudioLook['background']['chroma']>) => setBackground({ chroma: { ...chroma, ...patch } })
  const keying = draft.enabled && background.enabled && background.removal === 'chroma'
  const threeD = usesSet(draft)
  const screenSources = sources.filter((source) => source.kind !== 'layout' && source.kind !== 'pattern' && source.id !== presenterId)
  const percent = (value: number) => `${Math.round(value * 100)}%`
  const offset = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`

  return (
    <main className="studio-page">
      <header className="studio-heading">
        <div>
          <div className="eyebrow"><Sparkles size={13} /> GGTV STUDIO <span>/</span> VIRTUAL STUDIO</div>
          <h1>Virtual Studio</h1>
        </div>
        <div className={virtualStudio.enabled ? 'on-air-badge live' : 'on-air-badge'}>
          <span className="status-light" /> {virtualStudio.enabled ? 'VIRTUAL STUDIO ON AIR' : 'VIRTUAL STUDIO OFF'}
        </div>
      </header>

      {cameras.length === 0 && (
        <p className="form-error">No camera is connected. Add one on <Link to="/studio/live">Go live</Link> (ADD CAMERA), then come back.</p>
      )}

      <div className="vs-grid">
        <section className="control-panel vs-preview-panel">
          <div className="control-panel-heading"><h2><Wand2 size={14} /> Preview</h2><span>{changed ? 'NOT ON AIR YET' : 'SAME AS ON AIR'}</span></div>
          <canvas ref={preview} className={picking ? 'vs-preview picking' : 'vs-preview'} width={OUTPUT_WIDTH} height={OUTPUT_HEIGHT} aria-label="Virtual studio preview" onClick={pickColour} />
          {picking && <p className="studio-message" role="status">Showing the plain camera. Click on the green screen to use its colour, or press PICK again to cancel.</p>}
          {checker && keying && !picking && <p className="settings-hint">CHECKERBOARD: the squares show where the picture is see-through. Look for a clean edge round the presenter, with no green or dark fringe. Viewers still see the background.</p>}
          <div className="vs-preview-controls">
            <Switch on={draft.enabled} onChange={toggleOnAir}>{draft.enabled ? 'Virtual studio is ON' : 'Virtual studio is OFF'}</Switch>
            <label className="field-label vs-presenter">Presenter camera
              <select className="text-input" value={presenterId} onChange={(event) => setLook(() => ({ presenterId: event.target.value }))} disabled={!cameras.length}>
                {cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.name}</option>)}
              </select>
            </label>
          </div>
          <SetCameraControl set={set} onChange={moveCamera} label="Camera" threeD={threeD} />
          <div className="graphics-actions">
            <button className="button button-primary" type="button" onClick={() => apply()} disabled={!changed}><Check size={13} /> APPLY TO BROADCAST</button>
            <button className="button button-muted" type="button" onClick={() => setDraft(virtualStudio)} disabled={!changed}><Undo2 size={13} /> UNDO CHANGES</button>
            <button className="button button-muted" type="button" onClick={() => setDraft({ ...draft, ...DEFAULT_LOOK })}>RESTORE DEFAULTS</button>
          </div>
          {(message || engineNote) && <p className="studio-message" role="status">{engineNote || message}</p>}
          <p className="settings-hint">
            The look applies to the presenter camera wherever it appears: full screen and inside split, 3-way and 4-way views.
            Logos, lower thirds and the ticker stay on top. Background removal runs on this computer, so it needs a reasonably fast machine
            (a 3D set needs a little more: a recent computer with a graphics chip).
            {' Camera moves (zoom'}{threeD ? ' and angles' : ''}{') change on air straight away; they are also on the Go live page.'}
          </p>
        </section>

        <div className="vs-settings">
          <section className="control-panel">
            <div className="control-panel-heading"><h2><ImageIcon size={14} /> Background</h2><span>{background.enabled ? `${background.removal === 'ai' ? 'AI REMOVAL' : 'GREEN SCREEN'} · ${threeD ? '3D SET' : background.mode === 'source' ? 'VIDEO / INPUT' : 'PICTURE'}` : 'ORIGINAL CAMERA'}</span></div>
            <div className="graphics-form">
              <Switch on={background.enabled} onChange={(enabled) => setBackground({ enabled })}>
                {background.enabled ? 'Virtual background' : 'Original camera background'}
              </Switch>
              {background.enabled && (
                <>
                  <div className="vs-segmented" role="radiogroup" aria-label="How to remove the background">
                    <button type="button" role="radio" aria-checked={background.removal === 'ai'} className={background.removal === 'ai' ? 'selected' : ''} onClick={() => setBackground({ removal: 'ai' })}>AI (NO GREEN SCREEN)</button>
                    <button type="button" role="radio" aria-checked={background.removal === 'chroma'} className={background.removal === 'chroma' ? 'selected' : ''} onClick={() => setBackground({ removal: 'chroma' })}>GREEN SCREEN</button>
                  </div>
                  {background.removal === 'chroma' && (
                    <>
                    {noScreen && (
                      <div className="form-error" role="alert">
                        No green screen found in the camera picture. Green screen mode needs a green cloth or board covering
                        everything behind you; without one it removes random parts of you and the room.
                        {' '}<button className="button button-muted" type="button" onClick={() => setBackground({ removal: 'ai' })}>USE AI (NO GREEN SCREEN)</button>
                      </div>
                    )}
                    <Switch on={chroma.active} onChange={(active) => setChroma({ active })}>
                      {chroma.active ? 'Green screen removal on' : 'Green screen removal off (plain camera)'}
                    </Switch>
                    <Switch on={chroma.auto} onChange={(auto) => setChroma({ auto })}>
                      {chroma.auto ? 'Screen colour matched automatically' : 'Screen colour chosen by hand'}
                    </Switch>
                    <div className="vs-key-colour">
                      <label className="field-label">Key colour
                        <span className="vs-key-row">
                          <input type="color" value={chroma.auto && keyHex ? keyHex : chroma.color} onChange={(event) => setChroma({ auto: false, color: event.target.value })} />
                          <code>{(chroma.auto ? keyHex || chroma.color : chroma.color).toUpperCase()}</code>
                          {chroma.auto && <small>AUTO</small>}
                        </span>
                      </label>
                      <button className="button button-muted" type="button" onClick={() => setChroma({ auto: false, color: '#00b140' })}>STUDIO GREEN</button>
                      <button className="button button-muted" type="button" onClick={() => setChroma({ auto: false, color: '#0047bb' })}>CHROMA BLUE</button>
                      <button className={picking ? 'button button-primary' : 'button button-muted'} type="button" onClick={() => setPicking(!picking)} disabled={!draft.enabled} aria-pressed={picking}>{picking ? 'CANCEL PICK' : 'PICK'}</button>
                      <button className={checker ? 'button button-primary' : 'button button-muted'} type="button" onClick={() => setChecker(!checker)} disabled={!keying} aria-pressed={checker}>CHECKERBOARD</button>
                    </div>
                    <div className="vs-chroma">
                      <Slider label="Similarity" value={chroma.similarity} min={0.05} max={0.85} step={0.01} onChange={(similarity) => setChroma({ similarity })} />
                      <Slider label="Smoothness" value={chroma.smoothness} min={0} max={0.5} step={0.01} onChange={(smoothness) => setChroma({ smoothness })} />
                      <Slider label="Spill suppression" value={chroma.spill} min={0} max={1} step={0.01} onChange={(spill) => setChroma({ spill })} />
                    </div>
                    <p className="settings-hint">Green still showing? Raise “Similarity”. Parts of the presenter disappearing? Lower it. “Smoothness” softens the edge; “Spill suppression” takes the green tint off skin, hair and clothes. The green screen must fill the camera picture behind the presenter, and green clothes will disappear too.</p>
                    </>
                  )}
                  <div className="vs-segmented" role="radiogroup" aria-label="What goes behind the presenter">
                    <button type="button" role="radio" aria-checked={background.mode === 'picture'} className={background.mode === 'picture' ? 'selected' : ''} onClick={() => setBackground({ mode: 'picture' })}><ImageIcon size={11} /> PICTURE</button>
                    <button type="button" role="radio" aria-checked={threeD} className={threeD ? 'selected' : ''} onClick={() => setBackground({ mode: 'set3d' })}><Box size={11} /> 3D SET</button>
                    <button type="button" role="radio" aria-checked={background.mode === 'source'} className={background.mode === 'source' ? 'selected' : ''} onClick={() => setBackground({ mode: 'source' })}><Film size={11} /> VIDEO / INPUT</button>
                  </div>
                  {background.mode === 'source' ? (
                    <>
                      <label className="field-label">Background input
                        <select className="text-input" value={background.source} onChange={(event) => setBackground({ source: event.target.value })}>
                          <option value="">Choose an input</option>
                          {screenSources.map((source) => <option key={source.id} value={source.id}>{source.name}{source.offline ? ' (offline)' : ''}</option>)}
                          {background.source && !screenSources.some((source) => source.id === background.source) && <option value={background.source}>Input no longer connected</option>}
                        </select>
                      </label>
                      <p className="settings-hint">Any input can be the background: a playlist or video, a picture, a screen share or another camera. Add videos as a playlist on Go live first. With no input chosen, the presenter is shown over black.</p>
                    </>
                  ) : threeD ? (
                    <>
                      <div className="vs-tiles" role="radiogroup" aria-label="3D set">
                        {SET_SCENES.map((scene) => (
                          <div key={scene.id} className={set.scene === scene.id ? 'vs-tile selected' : 'vs-tile'}>
                            <button type="button" role="radio" aria-checked={set.scene === scene.id} onClick={() => setSet({ scene: scene.id })} title={scene.note}>
                              <img src={`/virtual-studio/sets/${scene.id}.jpg`} alt="" loading="lazy" />
                              <span>{scene.name}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                      <label className="field-label">Screen in the set
                        <select className="text-input" value={set.screen} onChange={(event) => setSet({ screen: event.target.value })}>
                          <option value="">GGTV logo</option>
                          {screenSources.map((source) => <option key={source.id} value={source.id}>{source.name}{source.offline ? ' (offline)' : ''}</option>)}
                          {set.screen && !screenSources.some((source) => source.id === set.screen) && <option value={set.screen}>Source no longer connected</option>}
                        </select>
                      </label>
                      <p className="settings-hint">The screen can show any input, such as a guest, a playlist or a picture. Use the angle buttons under the preview to move the camera.</p>
                    </>
                  ) : (
                    <>
                    <ImagePicker
                      kind="background"
                      library={library.backgrounds}
                      uploads={assets.filter((asset) => asset.kind === 'background')}
                      selected={background.image}
                      onSelect={(image) => setBackground({ image })}
                      onUpload={(file) => void upload(file, 'background')}
                      onDelete={(asset) => void removeAsset(asset)}
                      busy={busy === 'background'}
                    />
                    {!background.image && <p className="settings-hint">With no picture chosen, the presenter is shown over black.</p>}
                    <div className="vs-sliders">
                      <Slider label="Zoom" value={background.scale} min={1} max={2.5} step={0.01} onChange={(scale) => setBackground({ scale })} format={percent} />
                      <Slider label="Left / right" value={background.x} min={-0.5} max={0.5} step={0.01} onChange={(x) => setBackground({ x })} format={offset} />
                      <Slider label="Up / down" value={background.y} min={-0.5} max={0.5} step={0.01} onChange={(y) => setBackground({ y })} format={offset} />
                    </div>
                    </>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="control-panel">
            <div className="control-panel-heading"><h2><UserRound size={14} /> Presenter</h2><span>{background.enabled ? 'POSITION AND SIZE' : 'NEEDS A VIRTUAL BACKGROUND'}</span></div>
            <div className="vs-sliders">
              <Slider label="Size" value={presenter.scale} min={0.3} max={1.6} step={0.01} onChange={(scale) => setPresenter({ scale })} format={percent} />
              <Slider label="Left / right" value={presenter.x} min={-0.6} max={0.6} step={0.01} onChange={(x) => setPresenter({ x })} format={offset} />
              <Slider label="Up / down" value={presenter.y} min={-0.6} max={0.6} step={0.01} onChange={(y) => setPresenter({ y })} format={offset} />
            </div>
            {!background.enabled && <p className="settings-hint">Moving the presenter needs the background removed (turn on Virtual background).</p>}
            {threeD && <p className="settings-hint">In a 3D set this moves the presenter in the room. Keep the bottom of the picture behind the desk.</p>}
          </section>

          <section className="control-panel">
            <div className="control-panel-heading"><h2><Armchair size={14} /> Desk</h2><span>{threeD ? 'PART OF THE 3D SET' : 'IN FRONT OF THE PRESENTER'}</span></div>
            {threeD ? (
              <div className="graphics-form">
                <Switch on={set.desk} onChange={(on) => setSet({ desk: on })}>{set.desk ? 'Set desk on' : 'No desk'}</Switch>
                <p className="settings-hint">Each 3D set has its own desk with the GGTV logo. Without it, lower the presenter so the bottom edge of the camera picture is out of shot.</p>
              </div>
            ) : (
            <div className="graphics-form">
              {/* Turning the desk on with none chosen picks the first built-in desk, so it shows straight away. */}
              <Switch on={desk.enabled} onChange={(enabled) => setDesk(enabled && !desk.image && library.desks[0] ? { enabled, image: library.desks[0] } : { enabled })}>{desk.enabled ? 'Desk on' : 'No desk'}</Switch>
              {desk.enabled && (
                <>
                  <ImagePicker
                    kind="desk"
                    library={library.desks}
                    uploads={assets.filter((asset) => asset.kind === 'desk')}
                    selected={desk.image}
                    onSelect={(image) => setDesk({ image })}
                    onUpload={(file) => void upload(file, 'desk')}
                    onDelete={(asset) => void removeAsset(asset)}
                    busy={busy === 'desk'}
                  />
                  <div className="vs-sliders">
                    <Slider label="Width" value={desk.width} min={0.2} max={1.4} step={0.01} onChange={(width) => setDesk({ width })} format={percent} />
                    <Slider label="Left / right" value={desk.x} min={0} max={1} step={0.01} onChange={(x) => setDesk({ x })} format={percent} />
                    <Slider label="Bottom edge" value={desk.y} min={0.4} max={1.3} step={0.01} onChange={(y) => setDesk({ y })} format={percent} />
                  </div>
                </>
              )}
            </div>
            )}
          </section>

          <section className="control-panel">
            <div className="control-panel-heading"><h2><Save size={14} /> Presets</h2><span>{presets.length} SAVED</span></div>
            <form className="invite-form" onSubmit={(event) => { event.preventDefault(); void savePreset() }}>
              <input className="text-input" value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="Preset name, e.g. Morning news desk" maxLength={60} aria-label="Preset name" />
              <button className="button button-primary" type="submit" disabled={!presetName.trim()}><Save size={13} /> SAVE</button>
            </form>
            <p className="settings-hint">A preset saves the background (picture, 3D set with its camera angle and screen, or video / input), the green screen settings, presenter position and desk shown in the preview.</p>
            {presets.length > 0 && (
              <ul className="vs-presets">
                {presets.map((preset) => (
                  <li key={preset.id}>
                    <strong>{preset.name}</strong>
                    <div className="graphics-actions">
                      <button className="button button-primary" type="button" onClick={() => loadPreset(preset, true)}>APPLY NOW</button>
                      <button className="button button-muted" type="button" onClick={() => loadPreset(preset, false)}>LOAD TO PREVIEW</button>
                      <button className="button button-muted" type="button" onClick={() => void savePreset(preset)} title="Replace this preset with what the preview shows">UPDATE</button>
                      <button className="button button-muted" type="button" onClick={() => void renamePreset(preset)}>RENAME</button>
                      <button className="dash-icon-button light" type="button" onClick={() => void deletePreset(preset)} aria-label={`Delete preset ${preset.name}`} title="Delete"><Trash2 size={13} /></button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  )
}

export default VirtualStudioPage
