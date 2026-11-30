export const OUTPUT_WIDTH = 1280
export const OUTPUT_HEIGHT = 720

export type Source = {
  id: string
  name: string
  kind: 'pattern' | 'camera' | 'screen' | 'media' | 'guest' | 'layout' | 'image'
  stream?: MediaStream
  // A still picture (image sources).
  image?: HTMLImageElement
  // The layout this source belongs to. It lives only inside that layout's screen, so it has no
  // tile of its own in the input bank and is removed with the layout.
  owner?: string
  // A video element the source plays into (loaded playlists).
  element?: HTMLVideoElement
  // What to reconnect after a reload; saved sources start offline until reconnected.
  saved?: SavedSource
  offline?: boolean
  // Added and removed by schedule automation rather than by the operator.
  auto?: boolean
  // A layout shows other sources together; an empty slot waits for the operator to fill it.
  layout?: Layout
  // A guest who turned their camera off (or was turned off by the studio) shows a card instead.
  cameraOff?: boolean
}

// split: two side by side. pip: main + a movable corner screen. trio: three side by side.
// stack: main on the left, two stacked on the right. quad: a 2×2 grid.
export type LayoutMode = 'split' | 'pip' | 'trio' | 'stack' | 'quad'

export const MAX_SLOTS = 4
export const SLOT_COUNT: Record<LayoutMode, number> = { split: 2, pip: 2, trio: 3, stack: 3, quad: 4 }
export const SLOT_NAMES: Record<LayoutMode, string[]> = {
  split: ['Left screen', 'Right screen'],
  pip: ['Main screen', 'Corner screen'],
  trio: ['Left screen', 'Middle screen', 'Right screen'],
  stack: ['Main screen', 'Top right screen', 'Bottom right screen'],
  quad: ['Top left screen', 'Top right screen', 'Bottom left screen', 'Bottom right screen'],
}

export type Layout = {
  mode: LayoutMode
  // Always MAX_SLOTS long; the mode shows the first SLOT_COUNT of them, so switching to a smaller
  // view and back keeps who was where. null is an empty screen waiting for a guest.
  slots: (string | null)[]
  // The corner screen's position and width, as fractions of the frame.
  pip: { x: number; y: number; width: number }
  // Name tags: a custom name per screen (blank = the guest's own name), and whether to show them.
  labels: string[]
  showNames: boolean
}

export const DEFAULT_PIP = { x: 0.69, y: 0.05, width: 0.28 }

// Fills in what older saved layouts (two screens, no names) don't have.
export function normalizeLayout(layout: Partial<Layout> & { mode: LayoutMode }): Layout {
  const pad = <T,>(list: T[] | undefined, fill: T) => Array.from({ length: MAX_SLOTS }, (_, index) => list?.[index] ?? fill)
  return {
    mode: layout.mode,
    slots: pad(layout.slots, null),
    pip: { ...DEFAULT_PIP, ...layout.pip },
    labels: pad(layout.labels, ''),
    showNames: layout.showNames ?? true,
  }
}

// The screens the current mode shows.
export const visibleSlots = (layout: Layout) => layout.slots.slice(0, SLOT_COUNT[layout.mode])

// Where each slot of a layout is drawn, in output pixels.
export function layoutRects(layout: Layout) {
  const W = OUTPUT_WIDTH
  const H = OUTPUT_HEIGHT
  if (layout.mode === 'split') return [{ x: 0, y: 0, width: W / 2, height: H }, { x: W / 2, y: 0, width: W / 2, height: H }]
  if (layout.mode === 'trio') return [0, 1, 2].map((index) => ({ x: (W / 3) * index, y: 0, width: W / 3, height: H }))
  if (layout.mode === 'stack') {
    return [{ x: 0, y: 0, width: W / 2, height: H }, { x: W / 2, y: 0, width: W / 2, height: H / 2 }, { x: W / 2, y: H / 2, width: W / 2, height: H / 2 }]
  }
  if (layout.mode === 'quad') {
    return [0, 1, 2, 3].map((index) => ({ x: (index % 2) * (W / 2), y: Math.floor(index / 2) * (H / 2), width: W / 2, height: H / 2 }))
  }
  const width = layout.pip.width * OUTPUT_WIDTH
  const height = width * 9 / 16
  return [
    { x: 0, y: 0, width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT },
    { x: layout.pip.x * OUTPUT_WIDTH, y: layout.pip.y * OUTPUT_HEIGHT, width, height },
  ]
}

type Rect = { x: number; y: number; width: number; height: number }
export type Resolve = (id: string) => Source | undefined

export type SavedSource =
  | { kind: 'camera'; deviceId: string }
  | { kind: 'screen' }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'layout'; layout: Layout }
  | { kind: 'image'; dataUrl: string }

export type ProgramScene = {
  source: Source
  lowerThird: { title: string; detail: string } | null
  ticker: string
  logo: { image: HTMLImageElement; corner: LogoCorner } | null
  // When the scheduled breaks start (ms since 1970), for the "BK:10" countdown before each.
  breakStarts: number[]
  black: boolean
}

export type LogoCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'

export type Transition = {
  from: Source
  mode: string
  start: number
  duration: number
}

const BAR_COLORS = ['#f4f4ed', '#e7d44f', '#54ba85', '#45a8c7', '#505ec6', '#b84b9d', '#dc6047']
const STRIP_COLORS = ['#161a1b', '#dddddd', '#343a37', '#222222', '#111111']
const SIGNAL = '#ff7045'
const DISPLAY_FONT = '"Barlow Condensed", "Arial Narrow", sans-serif'
const MONO_FONT = '"IBM Plex Mono", monospace'

function drawBars(ctx: CanvasRenderingContext2D) {
  const width = OUTPUT_WIDTH / BAR_COLORS.length
  BAR_COLORS.forEach((color, index) => {
    ctx.fillStyle = color
    ctx.fillRect(index * width, 0, width + 1, OUTPUT_HEIGHT * 0.66)
  })
  const stripWidth = OUTPUT_WIDTH / STRIP_COLORS.length
  STRIP_COLORS.forEach((color, index) => {
    ctx.fillStyle = color
    ctx.fillRect(index * stripWidth, OUTPUT_HEIGHT * 0.66, stripWidth + 1, OUTPUT_HEIGHT * 0.34)
  })
}

function drawSlate(ctx: CanvasRenderingContext2D, label: string, rect: Rect = FULL, text = 'NO SIGNAL') {
  ctx.fillStyle = '#17211d'
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
  ctx.fillStyle = '#88958f'
  const size = Math.max(14, Math.round(28 * Math.min(1, rect.width / OUTPUT_WIDTH * 1.6)))
  ctx.font = `600 ${size}px ${MONO_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label ? `${label} · ${text}` : text, rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width - 24)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

const FULL: Rect = { x: 0, y: 0, width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT }

// Draws a video into a rect: letterboxed when it fills the frame, cropped to fill a layout screen.
function drawPicture(ctx: CanvasRenderingContext2D, picture: CanvasImageSource, pictureWidth: number, pictureHeight: number, rect: Rect, cover: boolean) {
  const fit = cover ? Math.max : Math.min
  const scale = fit(rect.width / pictureWidth, rect.height / pictureHeight)
  const width = pictureWidth * scale
  const height = pictureHeight * scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.width, rect.height)
  ctx.clip()
  ctx.drawImage(picture, rect.x + (rect.width - width) / 2, rect.y + (rect.height - height) / 2, width, height)
  ctx.restore()
}

// Lets the studio replace a camera's picture before it is drawn (the virtual studio). Returns
// null to draw the camera as it is.
type FrameFilter = (source: Source, video: HTMLVideoElement) => HTMLCanvasElement | null
let frameFilter: FrameFilter | null = null
export function setFrameFilter(filter: FrameFilter | null) {
  frameFilter = filter
}

function drawInto(ctx: CanvasRenderingContext2D, source: Source, rect: Rect, cover: boolean, videos: Map<string, HTMLVideoElement>) {
  ctx.fillStyle = '#080d0b'
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
  if (source.cameraOff) {
    drawSlate(ctx, source.name.replace(/^GUEST:\s*/, ''), rect, 'CAMERA OFF')
    return
  }
  const video = videos.get(source.id)
  const image = source.image
  const filtered = video && video.readyState >= 2 && video.videoWidth && source.kind === 'camera' ? frameFilter?.(source, video) : null
  if (filtered) drawPicture(ctx, filtered, filtered.width, filtered.height, rect, cover)
  else if (video && video.readyState >= 2 && video.videoWidth) drawPicture(ctx, video, video.videoWidth, video.videoHeight, rect, cover)
  // Pictures (logos, slides) always show whole; video is cropped to fill a layout screen.
  else if (image?.complete && image.naturalWidth) drawPicture(ctx, image, image.naturalWidth, image.naturalHeight, rect, false)
  else if (source.kind === 'pattern' && rect === FULL) drawBars(ctx)
  else drawSlate(ctx, source.name, rect)
}

// A screen of a grid view, pulled in 2px from every edge it shares with another screen, so the
// screens are separated by even 4px dividers.
function gridCell(rect: Rect): Rect {
  const left = rect.x > 0 ? 2 : 0
  const top = rect.y > 0 ? 2 : 0
  const right = rect.x + rect.width < OUTPUT_WIDTH - 1 ? 2 : 0
  const bottom = rect.y + rect.height < OUTPUT_HEIGHT - 1 ? 2 : 0
  return { x: rect.x + left, y: rect.y + top, width: rect.width - left - right, height: rect.height - top - bottom }
}

// A participant's name in the bottom-left of their screen, in the lower-third style.
function drawNameTag(ctx: CanvasRenderingContext2D, name: string, rect: Rect) {
  const height = Math.round(Math.min(48, Math.max(30, rect.height * 0.1)))
  const fontSize = Math.round(height * 0.62)
  ctx.save()
  ctx.font = `700 ${fontSize}px ${DISPLAY_FONT}`
  const width = Math.min(rect.width - 24, ctx.measureText(name).width + height * 0.9 + 10)
  const x = rect.x + Math.round(rect.width * 0.03)
  const y = rect.y + rect.height - height - Math.round(rect.height * 0.05)
  ctx.fillStyle = 'rgba(19, 43, 38, 0.9)'
  ctx.fillRect(x, y, width, height)
  ctx.fillStyle = SIGNAL
  ctx.fillRect(x, y, 5, height)
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, x + 5 + height * 0.35, y + height / 2 + 1, width - 5 - height * 0.5)
  ctx.restore()
}

function drawLayout(ctx: CanvasRenderingContext2D, layout: Layout, videos: Map<string, HTMLVideoElement>, resolve: Resolve) {
  const rects = layoutRects(layout)
  const grid = layout.mode !== 'pip'
  if (grid) {
    ctx.fillStyle = '#080d0b'
    ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
  }
  visibleSlots(layout).forEach((id, index) => {
    const rect = grid ? gridCell(rects[index]) : rects[index]
    const slotSource = id ? resolve(id) : undefined
    // Video fills a grid screen or the corner screen (cropped); the pip main screen is letterboxed.
    if (slotSource && slotSource.kind !== 'layout') drawInto(ctx, slotSource, rect, grid || index === 1, videos)
    else drawSlate(ctx, '', rect, id ? 'SOURCE REMOVED' : 'WAITING FOR GUEST')
    if (layout.mode === 'pip' && index === 1) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
      ctx.lineWidth = 3
      ctx.strokeRect(rect.x + 1.5, rect.y + 1.5, rect.width - 3, rect.height - 3)
    }
    const name = layout.labels[index]?.trim() || (slotSource?.kind === 'guest' ? slotSource.name.replace(/^GUEST:\s*/, '') : '')
    if (layout.showNames && name && slotSource) drawNameTag(ctx, name.toUpperCase(), rect)
  })
}

// Draws one source filling the whole frame (a layout draws the sources it holds).
export function drawSource(ctx: CanvasRenderingContext2D, source: Source, videos: Map<string, HTMLVideoElement>, resolve: Resolve) {
  if (source.layout) drawLayout(ctx, source.layout, videos, resolve)
  else drawInto(ctx, source, FULL, false, videos)
}

function drawLowerThird(ctx: CanvasRenderingContext2D, title: string, detail: string) {
  const height = 96
  const top = OUTPUT_HEIGHT * 0.83 - height
  const gradient = ctx.createLinearGradient(0, 0, OUTPUT_WIDTH, 0)
  gradient.addColorStop(0, 'rgba(19, 43, 38, 0.95)')
  gradient.addColorStop(0.75, 'rgba(19, 43, 38, 0.72)')
  gradient.addColorStop(1, 'rgba(19, 43, 38, 0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, top, OUTPUT_WIDTH, height)
  ctx.fillStyle = SIGNAL
  ctx.fillRect(0, top, 8, height)

  ctx.fillStyle = '#ffffff'
  ctx.font = `700 40px ${DISPLAY_FONT}`
  ctx.fillText(title, 40, top + 46)
  ctx.fillStyle = '#c6d4ce'
  ctx.font = `500 22px ${MONO_FONT}`
  ctx.fillText(detail, 40, top + 78)
}

function drawTicker(ctx: CanvasRenderingContext2D, text: string, now: number) {
  const height = 44
  const top = OUTPUT_HEIGHT - height
  ctx.fillStyle = SIGNAL
  ctx.fillRect(0, top, OUTPUT_WIDTH, height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, top, OUTPUT_WIDTH, height)
  ctx.clip()
  ctx.fillStyle = '#17211d'
  ctx.font = `700 22px ${MONO_FONT}`
  const textWidth = ctx.measureText(text).width
  const travel = OUTPUT_WIDTH + textWidth
  const x = OUTPUT_WIDTH - ((now / 1000) * 140) % travel
  ctx.fillText(text, x, top + 30)
  ctx.restore()
}

// The channel logo ("bug") as a small rounded badge in a corner, kept clear of the ticker.
function drawLogo(ctx: CanvasRenderingContext2D, image: HTMLImageElement, corner: LogoCorner, tickerOn: boolean) {
  if (!image.complete || !image.naturalWidth) return
  const height = 72
  const width = image.naturalWidth * (height / image.naturalHeight)
  const margin = 28
  const x = corner.endsWith('right') ? OUTPUT_WIDTH - margin - width : margin
  const y = corner.startsWith('top') ? margin : OUTPUT_HEIGHT - margin - height - (tickerOn ? 44 : 0)
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'
  ctx.shadowBlur = 12
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, 8)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.clip()
  ctx.drawImage(image, x, y, width, height)
  ctx.restore()
}

// "BK:10" … "BK:01" in the top-right corner for the last ten seconds before a break (below the
// logo when the logo is in that corner). Matches the countdown the server draws on its playout.
const COUNTDOWN_MS = 10_000
function drawBreakCountdown(ctx: CanvasRenderingContext2D, breakStarts: number[], logoTopRight: boolean) {
  const now = Date.now()
  const breakAt = breakStarts.find((start) => start > now && start - now <= COUNTDOWN_MS)
  if (breakAt === undefined) return
  const remaining = breakAt - now
  const seconds = Math.ceil(remaining / 1000)
  const width = 224
  const height = 76
  const x = OUTPUT_WIDTH - 32 - width
  const y = logoTopRight ? 28 + 72 + 14 : 32
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, 10)
  ctx.fillStyle = 'rgba(12, 21, 17, 0.86)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.stroke()
  ctx.beginPath()
  ctx.roundRect(x + 18, y + 22, 54, 32, 5)
  ctx.fillStyle = '#d81f26'
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.font = '800 26px "Helvetica Neue", Arial, sans-serif'
  ctx.fillText('BK', x + 26, y + 39)
  ctx.font = '800 46px "Helvetica Neue", Arial, sans-serif'
  ctx.fillText(`:${String(seconds).padStart(2, '0')}`, x + 84, y + 40)
  ctx.restore()
}

// Draws one frame of the program output. What this draws is exactly what the output sends.
export function drawProgram(
  ctx: CanvasRenderingContext2D,
  scene: ProgramScene,
  transition: Transition | null,
  videos: Map<string, HTMLVideoElement>,
  now: number,
  resolve: Resolve,
) {
  const progress = transition ? Math.min(1, (now - transition.start) / transition.duration) : 1

  if (transition && progress < 1) {
    if (transition.mode === 'WIPE') {
      drawSource(ctx, transition.from, videos, resolve)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, OUTPUT_WIDTH * progress, OUTPUT_HEIGHT)
      ctx.clip()
      drawSource(ctx, scene.source, videos, resolve)
      ctx.restore()
    } else if (transition.mode === 'FADE') {
      // Dip through black: old source fades out, new source fades in.
      const outgoing = progress < 0.5
      drawSource(ctx, outgoing ? transition.from : scene.source, videos, resolve)
      ctx.fillStyle = `rgba(0, 0, 0, ${outgoing ? progress * 2 : (1 - progress) * 2})`
      ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    } else {
      drawSource(ctx, transition.from, videos, resolve)
      ctx.globalAlpha = progress
      drawSource(ctx, scene.source, videos, resolve)
      ctx.globalAlpha = 1
    }
  } else {
    drawSource(ctx, scene.source, videos, resolve)
  }

  if (scene.lowerThird) drawLowerThird(ctx, scene.lowerThird.title, scene.lowerThird.detail)
  if (scene.ticker) drawTicker(ctx, scene.ticker, now)
  if (scene.logo) drawLogo(ctx, scene.logo.image, scene.logo.corner, Boolean(scene.ticker))
  if (scene.breakStarts.length) drawBreakCountdown(ctx, scene.breakStarts, scene.logo?.corner === 'top-right')
  if (scene.black) {
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
  }
}
