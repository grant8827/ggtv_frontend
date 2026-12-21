import type { ImageSegmenter } from '@mediapipe/tasks-vision'
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'
import { findScreenColour, keyOut, type KeySettings, type Rgb } from './chromaKey'

// The virtual studio: the presenter's camera with its background removed (AI segmentation in
// the browser, or a green-screen key), drawn over a virtual background, with a desk in front.
// The result replaces that camera's picture everywhere it is drawn, so it is in the broadcast.

export type StudioImage = { id: string; name: string; url: string }

// The 3D sets (drawn with three.js) and the virtual camera's angles in them.
export type SetScene = 'newsroom' | 'ledwall' | 'lounge' | 'daylight' | 'modern'
export type SetAngle = 'wide' | 'medium' | 'close' | 'left' | 'right'
export const SET_SCENES: { id: SetScene; name: string; note: string }[] = [
  { id: 'newsroom', name: 'News desk', note: 'Dark newsroom, light strips, big screen' },
  { id: 'ledwall', name: 'LED wall', note: 'City window, violet glass walls, curved chrome desk' },
  { id: 'lounge', name: 'Lounge', note: 'Warm wood, city window, TV on the wall' },
  { id: 'daylight', name: 'Daylight', note: 'Natural light, oak desk, window onto trees, plants' },
  { id: 'modern', name: 'Modern', note: 'Bright white studio, walnut desk, screens all round' },
]
export const SET_ANGLES: { id: SetAngle; name: string }[] = [
  { id: 'wide', name: 'WIDE' }, { id: 'medium', name: 'MEDIUM' }, { id: 'close', name: 'CLOSE' }, { id: 'left', name: 'LEFT' }, { id: 'right', name: 'RIGHT' },
]
// What the screen in the set shows: '' = the GGTV logo, otherwise a source id. zoom: the camera
// zoom (1 = the angle as framed; in a 3D set the lens zooms, with a picture the whole frame does).
export type SetLook = { scene: SetScene; angle: SetAngle; motion: boolean; desk: boolean; screen: string; zoom: number }
export const ZOOM_RANGE = { set: [0.6, 2.5], picture: [1, 2.5] } as const

// Another source's picture, for the screen in the 3D set.
export type ScreenPicture = { picture: CanvasImageSource; width: number; height: number } | null

export type VirtualStudioLook = {
  background: {
    // Off = the camera's own background (nothing removed).
    enabled: boolean
    removal: 'ai' | 'chroma'
    // What goes behind the presenter: a picture, a 3D set (see \`set\`), or another input's
    // picture, such as a playlist or video (\`source\`, a source id).
    mode: 'picture' | 'set3d' | 'source'
    image: StudioImage | null
    source: string
    // Offset of the image's centre (fractions of the frame) and zoom (1 = fills the frame).
    x: number
    y: number
    scale: number
    // Green screen: on or off, the key colour (auto = measured from the camera picture), how much is
    // removed (similarity), how soft the edge is (smoothness) and how much tint comes off (spill).
    // version 2: the settings' current meaning (older ones are reset).
    chroma: { active: boolean; auto: boolean; color: string; version: 2 } & KeySettings
  }
  // Where the presenter sits: centre offset (fractions of the frame) and size (1 = full frame).
  presenter: { x: number; y: number; scale: number }
  // The desk: centre across (0-1), bottom edge down (0-1), width (fraction of the frame).
  desk: { enabled: boolean; image: StudioImage | null; x: number; y: number; width: number }
  set: SetLook
}

export type VirtualStudioConfig = VirtualStudioLook & {
  enabled: boolean
  // The camera source the look applies to ('' = the first camera).
  presenterId: string
}

export const DEFAULT_LOOK: VirtualStudioLook = {
  background: { enabled: false, removal: 'ai', mode: 'picture', image: null, source: '', x: 0, y: 0, scale: 1,
    chroma: { active: true, auto: true, color: '#00b140', version: 2, similarity: 0.26, smoothness: 0.05, spill: 0.85 } },
  presenter: { x: 0, y: 0, scale: 1 },
  desk: { enabled: false, image: null, x: 0.5, y: 1, width: 0.9 },
  set: { scene: 'newsroom', angle: 'medium', motion: true, desk: true, screen: '', zoom: 1 },
}

export const DEFAULT_CONFIG: VirtualStudioConfig = { enabled: false, presenterId: '', ...DEFAULT_LOOK }

// Green-screen settings saved for an earlier key were tuned for different maths, so its sliders
// start afresh; the colour is kept when it was chosen by hand.
function normalizeChroma(saved: Partial<VirtualStudioLook['background']['chroma']> | undefined) {
  const fresh = DEFAULT_LOOK.background.chroma
  if (!saved) return fresh
  if (saved.version === 2) return { ...fresh, ...saved }
  const handPicked = saved.auto === false || (saved.auto === undefined && saved.color !== undefined && !isGreen(saved.color))
  return handPicked && saved.color ? { ...fresh, auto: false, color: saved.color } : fresh
}
const isGreen = (hex: string) => {
  const [r, g, b] = hexToRgb(hex)
  return g >= r && g >= b
}

// Fills in anything an older saved config or preset doesn't have.
export function normalizeLook(look: Partial<VirtualStudioLook> | undefined): VirtualStudioLook {
  return {
    background: { ...DEFAULT_LOOK.background, ...look?.background, chroma: normalizeChroma(look?.background?.chroma) },
    presenter: { ...DEFAULT_LOOK.presenter, ...look?.presenter },
    desk: { ...DEFAULT_LOOK.desk, ...look?.desk },
    set: { ...DEFAULT_LOOK.set, ...look?.set },
  }
}

export const lookOf = ({ background, presenter, desk, set }: VirtualStudioLook): VirtualStudioLook => ({ background, presenter, desk, set })

export const usesSet = (look: VirtualStudioLook) => look.background.enabled && look.background.mode === 'set3d'
// The other input whose picture the look shows: the 3D set's screen, or the background ('' = none).
export const pictureSourceOf = (look: VirtualStudioLook) =>
  usesSet(look) ? look.set.screen : look.background.enabled && look.background.mode === 'source' ? look.background.source : ''

// ---------- 3D sets (three.js, loaded only when a set is used) ----------

type SetEngine = typeof import('./virtualSet3d')
let setEngine: SetEngine | null = null
let setLoading: Promise<SetEngine | null> | null = null
let setError = ''
export const setEngineError = () => setError

function loadSetEngine() {
  setLoading ??= import('./virtualSet3d')
    .then((engine) => (setEngine = engine))
    .catch((error) => {
      setError = `The 3D set could not load: ${error instanceof Error ? error.message : 'unknown error'}`
      return null
    })
  return setLoading
}
export const preloadSetEngine = () => void loadSetEngine()

// ---------- segmentation (one shared MediaPipe segmenter) ----------

let segmenter: ImageSegmenter | null = null
let loading: Promise<ImageSegmenter | null> | null = null
let loadError = ''
let lastTimestamp = 0

export const segmenterError = () => loadError

function loadSegmenter() {
  loading ??= (async () => {
    try {
      // Loaded only when the virtual studio is used, so viewers never download it.
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision')
      // Served by this site (copied from node_modules at build time), not a CDN.
      const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm')
      const options = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: '/mediapipe/selfie_segmenter_landscape.tflite', delegate },
        runningMode: 'VIDEO' as const,
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      })
      try {
        segmenter = await ImageSegmenter.createFromOptions(fileset, options('GPU'))
      } catch {
        segmenter = await ImageSegmenter.createFromOptions(fileset, options('CPU'))
      }
      return segmenter
    } catch (error) {
      loadError = `Background removal could not start: ${error instanceof Error ? error.message : 'unknown error'}`
      return null
    }
  })()
  return loading
}

// ---------- images ----------

const images = new Map<string, HTMLImageElement>()
function imageFor(ref: StudioImage | null) {
  if (!ref) return null
  let image = images.get(ref.url)
  if (!image) {
    image = new Image()
    image.decoding = 'async'
    image.src = ref.url
    images.set(ref.url, image)
  }
  return image.complete && image.naturalWidth ? image : null
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element
}

const hexToRgb = (hex: string) => {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => channel / 255) as Rgb
}
// The AI mask is worked out on a small copy of the frame, then stretched (smoothly) over the full one.
const MASK_W = 480
const MASK_H = 270

export class VirtualStudioRenderer {
  private out = canvas(OUTPUT_WIDTH, OUTPUT_HEIGHT)
  private person = canvas(OUTPUT_WIDTH, OUTPUT_HEIGHT)
  private small = canvas(MASK_W, MASK_H)
  private mask = canvas(MASK_W, MASK_H)
  private maskPixels = new ImageData(MASK_W, MASK_H)
  private lastRender = 0
  private lastVideo: HTMLVideoElement | null = null
  private set: InstanceType<SetEngine['SetRenderer']> | null = null
  private zoomed = canvas(OUTPUT_WIDTH, OUTPUT_HEIGHT)
  // The picture zoom eases towards the chosen one, like a zoom lens.
  private zoom = 1
  private setFailed = false
  // The green screen's colour as last measured, and when.
  private screenColour: Rgb | null = null
  private lastMeasured = 0
  // Whether the last look at the camera picture found a green screen (null: not looked yet), and
  // the key colour last used.
  screenFound: boolean | null = null
  keyColour: Rgb | null = null
  // The AI's previous confidence (for steady edges) and working space for smoothing it.
  private steady = new Float32Array(MASK_W * MASK_H)
  private hasSteady = false
  private blurred = new Float32Array(MASK_W * MASK_H)

  // Draws one frame of the virtual studio for this camera and returns it (1280×720). Calls within
  // 30 ms reuse the last frame, so PROGRAM and the monitors don't each run the segmentation.
  // checker (the preview only): a checkerboard behind the presenter instead, to check the edges.
  render(video: HTMLVideoElement, look: VirtualStudioLook, screen: ScreenPicture = null, checker = false) {
    const now = performance.now()
    if (video === this.lastVideo && now - this.lastRender < 30) return this.out
    if (video !== this.lastVideo) {
      this.screenColour = null
      this.screenFound = null
      this.hasSteady = false
    }
    this.lastVideo = video
    this.lastRender = now
    const ctx = this.out.getContext('2d')!
    ctx.fillStyle = '#080d0b'
    ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)

    const masked = look.background.enabled && this.cutOut(video, look)
    const set = masked && usesSet(look) ? this.setRenderer() : null
    if (set) {
      ctx.drawImage(set.render(this.person, look, screen), 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
      // The set has its own desk; the desk picture is only for picture backgrounds.
      return this.out
    }
    if (masked) {
      if (checker) drawChecker(ctx)
      else if (look.background.mode === 'source') {
        if (screen) drawCover(ctx, screen.picture, screen.width, screen.height, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
      } else {
        const background = imageFor(look.background.image)
        if (background) this.drawBackground(ctx, background, look)
      }
      this.drawPresenter(ctx, look)
    } else {
      // Original camera background (or segmentation still starting): the camera as it is.
      drawCover(ctx, video, video.videoWidth, video.videoHeight, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    }

    const desk = look.desk.enabled ? imageFor(look.desk.image) : null
    if (desk) {
      const width = look.desk.width * OUTPUT_WIDTH
      const height = width * (desk.naturalHeight / desk.naturalWidth)
      ctx.drawImage(desk, look.desk.x * OUTPUT_WIDTH - width / 2, look.desk.y * OUTPUT_HEIGHT - height, width, height)
    }
    this.zoomFrame(ctx, look.set.zoom)
    return this.out
  }

  // Zooms the finished picture in about the presenter's head height (a little above the middle).
  private zoomFrame(ctx: CanvasRenderingContext2D, wanted: number) {
    const target = Math.min(ZOOM_RANGE.picture[1], Math.max(ZOOM_RANGE.picture[0], wanted || 1))
    this.zoom += (target - this.zoom) * 0.15
    if (Math.abs(target - this.zoom) < 0.002) this.zoom = target
    if (this.zoom <= 1.001) return
    const width = OUTPUT_WIDTH / this.zoom
    const height = OUTPUT_HEIGHT / this.zoom
    const x = (OUTPUT_WIDTH - width) / 2
    const y = Math.min(OUTPUT_HEIGHT - height, Math.max(0, OUTPUT_HEIGHT * 0.42 - height / 2))
    const copy = this.zoomed.getContext('2d')!
    copy.drawImage(this.out, 0, 0)
    ctx.drawImage(this.zoomed, x, y, width, height, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
  }

  // The camera picture without its background, into this.person. False while that can't be done.
  private cutOut(video: HTMLVideoElement, look: VirtualStudioLook) {
    const { removal, chroma } = look.background
    const person = this.person.getContext('2d')!
    if (removal === 'chroma') {
      // Measured even with a hand-picked colour, so the page can say when there's no green screen.
      const measured = this.measureScreen(video)
      const key = (chroma.auto && measured) || hexToRgb(chroma.color)
      this.keyColour = key
      const keyed = keyOut(video, key, chroma, chroma.active)
      if (!keyed) return false
      person.globalCompositeOperation = 'copy'
      person.drawImage(keyed, 0, 0)
      person.globalCompositeOperation = 'source-over'
      return true
    }
    if (!this.updateMask(video)) return false
    person.globalCompositeOperation = 'copy'
    drawCover(person, video, video.videoWidth, video.videoHeight, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    person.globalCompositeOperation = 'destination-in'
    person.imageSmoothingQuality = 'high'
    person.drawImage(this.mask, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    person.globalCompositeOperation = 'source-over'
    return true
  }

  // The small copy of the frame, cropped the same way as the full one so the two line up.
  private drawSmall(video: HTMLVideoElement) {
    const small = this.small.getContext('2d', { willReadFrequently: true })!
    drawCover(small, video, video.videoWidth, video.videoHeight, 0, 0, MASK_W, MASK_H)
    return small
  }

  // The green screen's colour, checked twice a second and followed gradually as the light changes.
  private measureScreen(video: HTMLVideoElement) {
    const now = performance.now()
    if (now - this.lastMeasured < 500 && this.screenColour) return this.screenColour
    if (now - this.lastMeasured < 100) return this.screenColour
    this.lastMeasured = now
    const found = findScreenColour(this.drawSmall(video).getImageData(0, 0, MASK_W, MASK_H))
    const last = this.screenColour
    this.screenFound = Boolean(found)
    if (found) this.screenColour = last ? found.map((value, index) => last[index] + (value - last[index]) * 0.3) as Rgb : found
    return this.screenColour
  }

  // The AI's mask of where the presenter is.
  private updateMask(video: HTMLVideoElement) {
    this.drawSmall(video)
    if (!segmenter) {
      void loadSegmenter()
      return false
    }
    // MediaPipe needs strictly increasing timestamps, also across the renderers sharing it.
    lastTimestamp = Math.max(performance.now(), lastTimestamp + 1)
    const result = segmenter.segmentForVideo(this.small, lastTimestamp)
    const confidence = result.confidenceMasks?.[0]
    if (!confidence) {
      result.close()
      return false
    }
    const values = confidence.getAsFloat32Array()
    // Steady: each pixel follows the AI slowly while it only wavers (so the edge doesn't crawl or
    // flicker) and quickly when it really changes (so moving doesn't leave a trail).
    const steady = this.steady
    for (let pixel = 0; pixel < values.length; pixel++) {
      const value = values[pixel]
      if (!this.hasSteady) steady[pixel] = value
      else {
        const change = value - steady[pixel]
        steady[pixel] += change * (Math.abs(change) > 0.3 ? 0.8 : 0.35)
      }
    }
    this.hasSteady = true
    // Smooth, then cut firmly: ragged edges become a clean outline, small holes in the presenter fill
    // in and specks of room disappear. Inside the outline the presenter is fully solid; only about
    // a pixel or two at the edge (after stretching) is soft.
    boxBlur(steady, this.blurred, MASK_W, MASK_H, 2)
    const alpha = this.maskPixels.data
    for (let pixel = 0; pixel < values.length; pixel++) {
      const value = (this.blurred[pixel] - 0.42) / 0.16
      alpha[pixel * 4 + 3] = value <= 0 ? 0 : value >= 1 ? 255 : value * value * (3 - 2 * value) * 255
    }
    result.close()
    this.mask.getContext('2d')!.putImageData(this.maskPixels, 0, 0)
    return true
  }

  private drawBackground(ctx: CanvasRenderingContext2D, image: HTMLImageElement, look: VirtualStudioLook) {
    const { x, y, scale } = look.background
    const fill = Math.max(OUTPUT_WIDTH / image.naturalWidth, OUTPUT_HEIGHT / image.naturalHeight) * scale
    const width = image.naturalWidth * fill
    const height = image.naturalHeight * fill
    ctx.drawImage(image, (OUTPUT_WIDTH - width) / 2 + x * OUTPUT_WIDTH, (OUTPUT_HEIGHT - height) / 2 + y * OUTPUT_HEIGHT, width, height)
  }

  // The 3D set renderer, once three.js has loaded (null until then, or if WebGL isn't available).
  private setRenderer() {
    if (this.set || this.setFailed) return this.set
    if (!setEngine) {
      void loadSetEngine()
      return null
    }
    try {
      this.set = new setEngine.SetRenderer()
    } catch (error) {
      this.setFailed = true
      setError = `The 3D set needs WebGL, which this browser could not start: ${error instanceof Error ? error.message : 'unknown error'}`
    }
    return this.set
  }

  // Frees the 3D set's graphics memory (a renderer that is no longer used).
  dispose() {
    this.set?.dispose()
    this.set = null
  }

  private drawPresenter(ctx: CanvasRenderingContext2D, look: VirtualStudioLook) {
    const { x, y, scale } = look.presenter
    const width = OUTPUT_WIDTH * scale
    const height = OUTPUT_HEIGHT * scale
    ctx.drawImage(this.person, (OUTPUT_WIDTH - width) / 2 + x * OUTPUT_WIDTH, (OUTPUT_HEIGHT - height) / 2 + y * OUTPUT_HEIGHT, width, height)
  }
}

// The see-through checkerboard, for checking the presenter's edges.
function drawChecker(ctx: CanvasRenderingContext2D) {
  const size = 32
  for (let y = 0; y < OUTPUT_HEIGHT; y += size) {
    for (let x = 0; x < OUTPUT_WIDTH; x += size) {
      ctx.fillStyle = (x / size + y / size) % 2 ? '#9a9a9a' : '#d9d9d9'
      ctx.fillRect(x, y, size, size)
    }
  }
}

// A box blur of radius r (across, then down) from source into target, which may not be the same array.
const blurRow = new Float32Array(Math.max(MASK_W, MASK_H))
function boxBlur(source: Float32Array, target: Float32Array, width: number, height: number, r: number) {
  const pass = (from: Float32Array, to: Float32Array, length: number, lines: number, along: number, across: number) => {
    for (let line = 0; line < lines; line++) {
      const base = line * across
      let sum = 0
      for (let i = -r; i <= r; i++) sum += from[base + Math.min(length - 1, Math.max(0, i)) * along]
      for (let i = 0; i < length; i++) {
        blurRow[i] = sum / (2 * r + 1)
        sum += from[base + Math.min(length - 1, i + r + 1) * along] - from[base + Math.max(0, i - r) * along]
      }
      for (let i = 0; i < length; i++) to[base + i * along] = blurRow[i]
    }
  }
  pass(source, target, width, height, 1, width)
  pass(target, target, height, width, width, 1)
}

// Fills a rect with a picture, cropping whatever doesn't fit.
export function drawCover(ctx: CanvasRenderingContext2D, picture: CanvasImageSource, pictureWidth: number, pictureHeight: number, x: number, y: number, width: number, height: number) {
  if (!pictureWidth || !pictureHeight) return
  const scale = Math.max(width / pictureWidth, height / pictureHeight)
  const drawWidth = pictureWidth * scale
  const drawHeight = pictureHeight * scale
  ctx.drawImage(picture, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight)
}

// Starts loading background removal ahead of time (e.g. when the Virtual Studio tab opens).
export const preloadSegmenter = () => void loadSegmenter()
