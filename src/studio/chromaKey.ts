import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'

// The green-screen key: removes the screen at full resolution on the graphics chip. It compares how
// strongly a colour leans towards the screen's, relative to its brightness, so shadows, bright spots
// and a washed-out webcam green all come out. Like a broadcast keyer, the presenter is solid and the
// screen fully gone, with only the edge soft; the edge can be pulled in, the edges of the frame
// cropped off, and green light reflected onto the presenter is taken off.

export type Rgb = [number, number, number]

// Chroma (Cb, Cr) and brightness of a colour (0 to 1 in, same scale out).
const chromaOf = ([r, g, b]: Rgb) => [-0.169 * r - 0.331 * g + 0.5 * b, 0.5 * r - 0.419 * g - 0.081 * b]
const lumaOf = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b

// One triangle covering the frame. uv: where in the camera picture (cropped to fill 16:9);
// pos: where in the output frame (0 to 1, bottom up).
const VERTEX = `#version 300 es
in vec2 corner;
uniform vec2 crop;
out vec2 uv;
out vec2 pos;
void main() {
  uv = corner * 0.5 * crop + 0.5;
  pos = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`

const SHARED = `#version 300 es
precision highp float;
in vec2 uv;
in vec2 pos;
out vec4 colour;
vec2 chroma(vec3 c) {
  return vec2(dot(c, vec3(-0.169, -0.331, 0.5)), dot(c, vec3(0.5, -0.419, -0.081)));
}
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
uniform vec2 keyDir;     // direction of the screen's colour in the Cb/Cr plane
// How far a colour leans towards the screen's colour; other hues score nothing.
float lean(vec2 c) {
  return max(0.0, dot(c, keyDir) - 0.6 * abs(c.x * keyDir.y - c.y * keyDir.x));
}
`

// Pass 1, the matte: how solid each pixel is. Like a broadcast keyer's clip levels, the presenter is
// solid and the screen fully gone; only a narrow band of scores in between is partly see-through.
const MATTE = `${SHARED}
uniform sampler2D frame;
uniform vec2 texel;      // one pixel of the camera picture
uniform float keyAmount; // the screen colour's own score, which counts as 1
uniform float darkest;   // brightness below which green no longer counts extra (keeps dark hair solid)
uniform float opaqueAt;  // at or below this score the presenter is solid
uniform float clearAt;   // at or above it the screen is gone
uniform vec4 cropEdges;  // left, right, top, bottom: parts of the frame always removed
void main() {
  if (pos.x < cropEdges.x || pos.x > 1.0 - cropEdges.y || pos.y > 1.0 - cropEdges.z || pos.y < cropEdges.w) {
    colour = vec4(0.0);
    return;
  }
  // Webcams store colour coarsely and noisily, so the key reads an average of the pixels around.
  vec3 near = texture(frame, uv).rgb * 4.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    if (x == 0 && y == 0) continue;
    near += texture(frame, uv + vec2(x, y) * texel * 1.5).rgb * ((x == 0 || y == 0) ? 2.0 : 1.0);
  }
  near /= 16.0;
  float score = lean(chroma(near)) / max(luma(near), darkest) / keyAmount;
  colour = vec4(1.0 - smoothstep(opaqueAt, clearAt, score));
}`

// Pass 2, shrink edge: each pixel is only as solid as the least solid one around it, trimming the
// green fringe (and specks left on the screen).
const CHOKE = `${SHARED}
uniform sampler2D matte;
uniform vec2 reach;      // the shrink distance, in the frame's coordinates
void main() {
  float alpha = texture(matte, pos).r;
  for (int i = 0; i < 8; i++) {
    vec2 dir = vec2(cos(float(i) * 0.785398), sin(float(i) * 0.785398)) * reach;
    alpha = min(alpha, min(texture(matte, pos + dir).r, texture(matte, pos + dir * 0.5).r));
  }
  colour = vec4(alpha);
}`

// Pass 3: softens only the edge (inside and outside stay solid and clear), takes the screen's colour
// off what is left, keeping its brightness, and outputs the presenter, or the matte in black and white.
const FINAL = `${SHARED}
uniform sampler2D frame;
uniform sampler2D matte;
uniform vec2 soft;       // the softening distance, in the frame's coordinates
uniform float spill;     // 0 = keep the green tint, 1 = take it all off
uniform bool showMatte;
void main() {
  float alpha = 0.0;
  float total = 0.0;
  for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
    float weight = (3.0 - abs(float(x))) * (3.0 - abs(float(y)));
    alpha += texture(matte, pos + vec2(x, y) * soft * 0.5).r * weight;
    total += weight;
  }
  alpha /= total;
  if (showMatte) {
    colour = vec4(vec3(alpha), 1.0);
    return;
  }
  vec3 centre = texture(frame, uv).rgb;
  vec2 c = chroma(centre);
  c -= keyDir * lean(c) * spill;
  float y = luma(centre);
  vec3 clean = clamp(vec3(y + 1.402 * c.y, y - 0.344 * c.x - 0.714 * c.y, y + 1.772 * c.x), 0.0, 1.0);
  colour = vec4(clean * alpha, alpha);
}`

type Pass = { program: WebGLProgram; uniform: (name: string) => WebGLUniformLocation | null }
type Keyer = {
  gl: WebGL2RenderingContext
  camera: WebGLTexture
  matte: Pass; choke: Pass; final: Pass
  // The two in-between pictures (raw matte, shrunk matte) and where they are drawn.
  buffers: { texture: WebGLTexture; target: WebGLFramebuffer }[]
}

function createKeyer(): Keyer {
  const canvas = document.createElement('canvas')
  canvas.width = OUTPUT_WIDTH
  canvas.height = OUTPUT_HEIGHT
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false })
  if (!gl) throw new Error('WebGL is not available')
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)

  const pass = (fragment: string): Pass => {
    const program = gl.createProgram()
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'the key could not be prepared')
      gl.attachShader(program, shader)
    }
    gl.bindAttribLocation(program, 0, 'corner')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'the key could not be prepared')
    return { program, uniform: (name) => gl.getUniformLocation(program, name) }
  }
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  const texture = () => {
    const made = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, made)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR)
    return made
  }
  const buffers = [0, 1].map(() => {
    const made = texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, OUTPUT_WIDTH, OUTPUT_HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const target = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made, 0)
    return { texture: made, target }
  })
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  const camera = texture()
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  return { gl, camera, buffers, matte: pass(MATTE), choke: pass(CHOKE), final: pass(FINAL) }
}

// One keyer for the whole page; callers copy its picture out straight away.
let keyer: Keyer | null = null
let keyError = ''
export const chromaKeyError = () => keyError

export type KeySettings = {
  similarity: number // how much is removed
  smoothness: number // how soft the edge is
  shrink: number // how far the edge is pulled in (0 to 1)
  spill: number // how much green tint is taken off the presenter (0 to 1)
  crop: { left: number; right: number; top: number; bottom: number } // fractions of the frame always removed
}

// The camera picture filling the frame with the screen transparent (1280×720), or null if this
// browser can't do it. showMatte: the matte instead, white = presenter, black = removed.
export function keyOut(video: HTMLVideoElement, key: Rgb, settings: KeySettings, showMatte = false) {
  if (keyer?.gl.isContextLost()) keyer = null
  if (!keyer) {
    if (keyError) return null
    try {
      keyer = createKeyer()
    } catch (error) {
      keyError = `Green screen removal could not start: ${error instanceof Error ? error.message : 'unknown error'}`
      return null
    }
  }
  const { gl, camera, buffers, matte, choke, final } = keyer
  const [cb, cr] = chromaOf(key)
  const strength = Math.max(Math.hypot(cb, cr), 0.001)
  const keyDir = [cb / strength, cr / strength] as const
  const clearAt = Math.min(0.95, Math.max(0.15, 1 - settings.similarity * 2.2))
  const scale = Math.max(OUTPUT_WIDTH / video.videoWidth, OUTPUT_HEIGHT / video.videoHeight)
  const crop = [OUTPUT_WIDTH / (video.videoWidth * scale), OUTPUT_HEIGHT / (video.videoHeight * scale)] as const
  const start = ({ program, uniform }: Pass, target: WebGLFramebuffer | null) => {
    gl.useProgram(program)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.viewport(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT)
    gl.uniform2f(uniform('crop'), crop[0], crop[1])
    gl.uniform2f(uniform('keyDir'), keyDir[0], keyDir[1])
    return uniform
  }
  const bind = (unit: number, texture: WebGLTexture, uniform: WebGLUniformLocation | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(uniform, unit)
  }

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, camera)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)

  // 1. The matte, with a narrow see-through band: solid presenter, clean screen.
  let uniform = start(matte, buffers[0].target)
  bind(0, camera, uniform('frame'))
  gl.uniform2f(uniform('texel'), 1 / video.videoWidth, 1 / video.videoHeight)
  gl.uniform1f(uniform('keyAmount'), Math.max(strength / Math.max(lumaOf(key), 0.1), 0.05))
  gl.uniform1f(uniform('darkest'), Math.max(0.08, lumaOf(key) * 0.32))
  gl.uniform1f(uniform('clearAt'), clearAt)
  gl.uniform1f(uniform('opaqueAt'), Math.max(0.05, clearAt - 0.1))
  const { left, right, top, bottom } = settings.crop
  gl.uniform4f(uniform('cropEdges'), left, right, top, bottom)
  gl.drawArrays(gl.TRIANGLES, 0, 3)

  // 2. Shrink the edge by up to 3 pixels.
  uniform = start(choke, buffers[1].target)
  bind(1, buffers[0].texture, uniform('matte'))
  const shrink = Math.max(0, Math.min(1, settings.shrink)) * 3
  gl.uniform2f(uniform('reach'), shrink / OUTPUT_WIDTH, shrink / OUTPUT_HEIGHT)
  gl.drawArrays(gl.TRIANGLES, 0, 3)

  // 3. Soften the edge (up to 4 pixels), take off the green tint and draw the result.
  uniform = start(final, null)
  bind(0, camera, uniform('frame'))
  bind(1, buffers[1].texture, uniform('matte'))
  const soft = Math.max(0, Math.min(0.4, settings.smoothness)) * 10
  gl.uniform2f(uniform('soft'), soft / OUTPUT_WIDTH, soft / OUTPUT_HEIGHT)
  gl.uniform1f(uniform('spill'), Math.max(0, Math.min(1, settings.spill)))
  gl.uniform1i(uniform('showMatte'), showMatte ? 1 : 0)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  return gl.canvas as HTMLCanvasElement
}

// Finds the green screen's actual colour in a small copy of the frame: the middle value of its green
// pixels, leaving out greys. Null when there is too little green to be a screen.
export function findScreenColour({ data }: ImageData): Rgb | null {
  const channels: number[][] = [[], [], []]
  for (let index = 0; index < data.length; index += 16) {
    const [r, g, b] = [data[index], data[index + 1], data[index + 2]]
    if (g < 35 || g < r * 1.2 || g < b * 1.12) continue
    channels[0].push(r)
    channels[1].push(g)
    channels[2].push(b)
  }
  if (channels[0].length < (data.length / 16) * 0.05) return null
  return channels.map((values) => values.sort((a, b) => a - b)[values.length >> 1] / 255) as Rgb
}
