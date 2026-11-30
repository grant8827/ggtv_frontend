import type { ImageSegmenter } from '@mediapipe/tasks-vision'
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'

// The virtual studio: the presenter's camera with its background removed (AI segmentation in
// the browser, or a green-screen key), drawn over a virtual background, with a desk in front.
// The result replaces that camera's picture everywhere it is drawn, so it is in the broadcast.

export type StudioImage = { id: string; name: string; url: string }

export type VirtualStudioLook = {
  background: {
    // Off = the camera's own background (nothing removed).
    enabled: boolean
    removal: 'ai' | 'chroma'
    image: StudioImage | null
    // Offset of the image's centre (fractions of the frame) and zoom (1 = fills the frame).
    x: number
    y: number
    scale: number
    // Green screen: the key colour, how close a colour must be to count, and how soft the edge is.
    chroma: { color: string; similarity: number; smoothness: number }
  }
  // Where the presenter sits: centre offset (fractions of the frame) and size (1 = full frame).
  presenter: { x: number; y: number; scale: number }
  // The desk: centre across (0-1), bottom edge down (0-1), width (fraction of the frame).
  desk: { enabled: boolean; image: StudioImage | null; x: number; y: number; width: number }
}

export type VirtualStudioConfig = VirtualStudioLook & {
  enabled: boolean
  // The camera source the look applies to ('' = the first camera).
  presenterId: string
}

export const DEFAULT_LOOK: VirtualStudioLook = {
  background: { enabled: false, removal: 'ai', image: null, x: 0, y: 0, scale: 1, chroma: { color: '#00b140', similarity: 0.22, smoothness: 0.1 } },
  presenter: { x: 0, y: 0, scale: 1 },
  desk: { enabled: false, image: null, x: 0.5, y: 1, width: 0.9 },
}

export const DEFAULT_CONFIG: VirtualStudioConfig = { enabled: false, presenterId: '', ...DEFAULT_LOOK }

// Fills in anything an older saved config or preset doesn't have.
export function normalizeLook(look: Partial<VirtualStudioLook> | undefined): VirtualStudioLook {
  return {
    background: { ...DEFAULT_LOOK.background, ...look?.background, chroma: { ...DEFAULT_LOOK.background.chroma, ...look?.background?.chroma } },
    presenter: { ...DEFAULT_LOOK.presenter, ...look?.presenter },
    desk: { ...DEFAULT_LOOK.desk, ...look?.desk },
  }
}

export const lookOf = ({ background, presenter, desk }: VirtualStudioLook): VirtualStudioLook => ({ background, presenter, desk })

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
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}
// Chroma (Cb, Cr) of a colour, so the key ignores brightness (shadows on the screen).
const chromaOf = (r: number, g: number, b: number) => [-0.169 * r - 0.331 * g + 0.5 * b, 0.5 * r - 0.419 * g - 0.081 * b]

// The mask is worked out on a small copy of the frame, then stretched (smoothly) over the full one.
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

  // Draws one frame of the virtual studio for this camera and returns it (1280×720). Calls within
  // 30 ms reuse the last frame, so PROGRAM and the monitors don't each run the segmentation.
  render(video: HTMLVideoElement, look: VirtualStudioLook) {
    const now = performance.now()
    if (video === this.lastVideo && now - this.lastRender < 30) return this.out
    this.lastVideo = video
    this.lastRender = now
    const ctx = this.out.getContext('2d')!
    ctx.fillStyle = '#080d0b'
    ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)

    const masked = look.background.enabled && this.updateMask(video, look)
    if (masked) {
      const background = imageFor(look.background.image)
      if (background) this.drawBackground(ctx, background, look)
      this.drawPresenter(ctx, video, look)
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
    return this.out
  }

  private updateMask(video: HTMLVideoElement, look: VirtualStudioLook) {
    const small = this.small.getContext('2d', { willReadFrequently: true })!
    small.drawImage(video, 0, 0, MASK_W, MASK_H)
    const alpha = this.maskPixels.data
    if (look.background.removal === 'chroma') {
      const { data } = small.getImageData(0, 0, MASK_W, MASK_H)
      const [kr, kg, kb] = hexToRgb(look.background.chroma.color)
      const [kcb, kcr] = chromaOf(kr, kg, kb)
      const low = look.background.chroma.similarity * 255
      const high = low + Math.max(1, look.background.chroma.smoothness * 255)
      for (let index = 0; index < data.length; index += 4) {
        const [cb, cr] = chromaOf(data[index], data[index + 1], data[index + 2])
        const distance = Math.hypot(cb - kcb, cr - kcr)
        alpha[index + 3] = distance <= low ? 0 : distance >= high ? 255 : ((distance - low) / (high - low)) * 255
      }
    } else {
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
      // Firm up the edge: below 0.35 is background, above 0.65 is the person.
      for (let pixel = 0; pixel < values.length; pixel++) {
        const value = (values[pixel] - 0.35) / 0.3
        alpha[pixel * 4 + 3] = value <= 0 ? 0 : value >= 1 ? 255 : value * 255
      }
      result.close()
    }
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

  private drawPresenter(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, look: VirtualStudioLook) {
    // The camera picture with the mask as its transparency.
    const person = this.person.getContext('2d')!
    person.globalCompositeOperation = 'copy'
    drawCover(person, video, video.videoWidth, video.videoHeight, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    person.globalCompositeOperation = 'destination-in'
    person.imageSmoothingQuality = 'high'
    person.drawImage(this.mask, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    person.globalCompositeOperation = 'source-over'

    const { x, y, scale } = look.presenter
    const width = OUTPUT_WIDTH * scale
    const height = OUTPUT_HEIGHT * scale
    ctx.drawImage(this.person, (OUTPUT_WIDTH - width) / 2 + x * OUTPUT_WIDTH, (OUTPUT_HEIGHT - height) / 2 + y * OUTPUT_HEIGHT, width, height)
  }
}

// Fills a rect with a picture, cropping whatever doesn't fit.
function drawCover(ctx: CanvasRenderingContext2D, picture: CanvasImageSource, pictureWidth: number, pictureHeight: number, x: number, y: number, width: number, height: number) {
  if (!pictureWidth || !pictureHeight) return
  const scale = Math.max(width / pictureWidth, height / pictureHeight)
  const drawWidth = pictureWidth * scale
  const drawHeight = pictureHeight * scale
  ctx.drawImage(picture, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight)
}

// Starts loading background removal ahead of time (e.g. when the Virtual Studio tab opens).
export const preloadSegmenter = () => void loadSegmenter()
