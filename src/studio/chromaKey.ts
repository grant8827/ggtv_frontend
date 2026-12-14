import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'

// The green-screen key: removes the screen at full resolution on the graphics chip. It compares how
// strongly a colour leans towards the screen's, relative to its brightness, so shadows, bright spots
// and a washed-out webcam green all come out. Green light reflected onto the presenter is taken off.

export type Rgb = [number, number, number]

// Chroma (Cb, Cr) and brightness of a colour (0 to 1 in, same scale out).
const chromaOf = ([r, g, b]: Rgb) => [-0.169 * r - 0.331 * g + 0.5 * b, 0.5 * r - 0.419 * g - 0.081 * b]
const lumaOf = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b

const VERTEX = `#version 300 es
in vec2 corner;
uniform vec2 crop;
out vec2 uv;
void main() {
  uv = corner * 0.5 * crop + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D frame;
uniform vec2 texel;      // one pixel of the camera picture
uniform vec2 keyDir;     // direction of the screen's colour in the Cb/Cr plane
uniform float keyAmount; // the screen colour's own score, which counts as 1
uniform float darkest;   // brightness below which green no longer counts extra (keeps dark hair solid)
uniform float opaqueAt;  // at or below this score the presenter is solid
uniform float clearAt;   // at or above it the screen is gone
in vec2 uv;
out vec4 colour;

vec2 chroma(vec3 c) {
  return vec2(dot(c, vec3(-0.169, -0.331, 0.5)), dot(c, vec3(0.5, -0.419, -0.081)));
}
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
// How far a colour leans towards the screen's colour; other hues score nothing.
float lean(vec2 c) {
  return max(0.0, dot(c, keyDir) - 0.6 * abs(c.x * keyDir.y - c.y * keyDir.x));
}

void main() {
  vec3 centre = texture(frame, uv).rgb;
  // Webcams store colour coarsely and noisily, so the key reads an average of the pixels around.
  vec3 near = centre * 4.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    if (x == 0 && y == 0) continue;
    near += texture(frame, uv + vec2(x, y) * texel * 1.5).rgb * ((x == 0 || y == 0) ? 2.0 : 1.0);
  }
  near /= 16.0;
  float score = lean(chroma(near)) / max(luma(near), darkest) / keyAmount;
  float alpha = 1.0 - smoothstep(opaqueAt, clearAt, score);

  // Take the screen's colour off what is left, keeping its brightness.
  vec2 c = chroma(centre);
  c -= keyDir * lean(c);
  float y = luma(centre);
  vec3 clean = clamp(vec3(y + 1.402 * c.y, y - 0.344 * c.x - 0.714 * c.y, y + 1.772 * c.x), 0.0, 1.0);
  colour = vec4(clean * alpha, alpha);
}`

type Keyer = { gl: WebGL2RenderingContext; uniform: (name: string) => WebGLUniformLocation | null }

function createKeyer(): Keyer {
  const canvas = document.createElement('canvas')
  canvas.width = OUTPUT_WIDTH
  canvas.height = OUTPUT_HEIGHT
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false })
  if (!gl) throw new Error('WebGL is not available')
  const program = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'the key could not be prepared')
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'corner')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  return { gl, uniform: (name) => gl.getUniformLocation(program, name) }
}

// One keyer for the whole page; callers copy its picture out straight away.
let keyer: Keyer | null = null
let keyError = ''
export const chromaKeyError = () => keyError

// The camera picture filling the frame with the screen transparent (1280×720), or null if this
// browser can't do it. similarity: how much is removed; smoothness: how soft the edge is.
export function keyOut(video: HTMLVideoElement, key: Rgb, similarity: number, smoothness: number) {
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
  const { gl, uniform } = keyer
  const [cb, cr] = chromaOf(key)
  const strength = Math.max(Math.hypot(cb, cr), 0.001)
  const clearAt = Math.min(0.95, Math.max(0.15, 1 - similarity * 2.2))
  const scale = Math.max(OUTPUT_WIDTH / video.videoWidth, OUTPUT_HEIGHT / video.videoHeight)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
  gl.uniform2f(uniform('crop'), OUTPUT_WIDTH / (video.videoWidth * scale), OUTPUT_HEIGHT / (video.videoHeight * scale))
  gl.uniform2f(uniform('texel'), 1 / video.videoWidth, 1 / video.videoHeight)
  gl.uniform2f(uniform('keyDir'), cb / strength, cr / strength)
  gl.uniform1f(uniform('keyAmount'), Math.max(strength / Math.max(lumaOf(key), 0.1), 0.05))
  gl.uniform1f(uniform('darkest'), Math.max(0.08, lumaOf(key) * 0.32))
  gl.uniform1f(uniform('clearAt'), clearAt)
  gl.uniform1f(uniform('opaqueAt'), Math.max(0.05, clearAt - Math.max(0.03, smoothness * 3)))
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
