import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'

// The green-screen key: removes the screen at full resolution on the graphics chip. It compares each
// colour (as YCbCr) with the screen's, evened out for brightness, so shadows, bright spots and a
// washed-out or blue-green webcam green all come out. Green light reflected onto the presenter
// (spill) is taken off.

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

// How solid each pixel is comes from how far its colour (Cb, Cr) is from the screen's, where 1 is as
// far as a grey; at or below the similarity the screen is gone, from there over the smoothness the
// edge fades in. Parts of the screen in shadow or a hot spot have the same hue but less or more
// colour, so the colour is evened out by brightness; pixels far darker than the screen count as
// further away, so dark clothes and hair stay solid.
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D frame;
uniform vec2 texel;       // one pixel of the camera picture
uniform bool enabled;     // off: the camera as it is
uniform vec2 keyChroma;   // the screen's colour (Cb, Cr)
uniform float keyLuma;    // and its brightness
uniform vec3 keyChannel;  // the screen's strongest colour channel (1 for it, 0 for the others)
uniform float similarity;
uniform float smoothness;
uniform float spill;      // 0 = keep the screen's tint on the presenter, 1 = take it all off
in vec2 uv;
out vec4 colour;

vec2 chroma(vec3 c) {
  return vec2(dot(c, vec3(-0.169, -0.331, 0.5)), dot(c, vec3(0.5, -0.419, -0.081)));
}
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

void main() {
  vec3 centre = texture(frame, uv).rgb;
  if (!enabled) {
    colour = vec4(centre, 1.0);
    return;
  }
  // Webcams store colour coarsely and noisily, so the key reads an average of the pixels around.
  vec3 near = centre * 4.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    if (x == 0 && y == 0) continue;
    near += texture(frame, uv + vec2(x, y) * texel * 1.5).rgb * ((x == 0 || y == 0) ? 2.0 : 1.0);
  }
  near /= 16.0;
  float ratio = luma(near) / keyLuma;
  float gain = mix(1.0, clamp(1.0 / max(ratio, 0.01), 0.75, 1.4), smoothstep(0.25, 0.4, ratio));
  float far = length(chroma(near) * gain - keyChroma) / length(keyChroma) + max(0.0, 0.4 - ratio) * 2.0;
  float clearBelow = similarity * 2.0;
  float alpha = smoothstep(clearBelow, clearBelow + max(smoothness * 2.0, 0.02), far);

  // Spill: the screen's channel is brought down towards the stronger of the other two.
  float own = dot(centre, keyChannel);
  vec3 others = centre * (1.0 - keyChannel);
  float excess = max(0.0, own - max(others.r, max(others.g, others.b)));
  colour = vec4(centre - keyChannel * excess * spill, alpha);
}`

type Keyer = { gl: WebGL2RenderingContext; uniform: (name: string) => WebGLUniformLocation | null }

function createKeyer(): Keyer {
  const canvas = document.createElement('canvas')
  canvas.width = OUTPUT_WIDTH
  canvas.height = OUTPUT_HEIGHT
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false, depth: false })
  if (!gl) throw new Error('WebGL is not available')
  const program = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'the key could not be prepared')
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

export type KeySettings = { similarity: number; smoothness: number; spill: number }

// The camera picture filling the frame with the screen transparent (1280×720), or null if this
// browser can't do it. enabled false: the camera as it is, nothing removed.
export function keyOut(video: HTMLVideoElement, key: Rgb, { similarity, smoothness, spill }: KeySettings, enabled = true) {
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
  const strongest = key.indexOf(Math.max(...key))
  const scale = Math.max(OUTPUT_WIDTH / video.videoWidth, OUTPUT_HEIGHT / video.videoHeight)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
  gl.uniform2f(uniform('crop'), OUTPUT_WIDTH / (video.videoWidth * scale), OUTPUT_HEIGHT / (video.videoHeight * scale))
  gl.uniform2f(uniform('texel'), 1 / video.videoWidth, 1 / video.videoHeight)
  gl.uniform1i(uniform('enabled'), enabled ? 1 : 0)
  // A grey key has no colour to match; it is nudged so the maths stays defined.
  gl.uniform2f(uniform('keyChroma'), Math.hypot(cb, cr) < 0.005 ? 0.005 : cb, cr)
  gl.uniform1f(uniform('keyLuma'), Math.max(lumaOf(key), 0.05))
  gl.uniform3f(uniform('keyChannel'), strongest === 0 ? 1 : 0, strongest === 1 ? 1 : 0, strongest === 2 ? 1 : 0)
  gl.uniform1f(uniform('similarity'), similarity)
  gl.uniform1f(uniform('smoothness'), smoothness)
  gl.uniform1f(uniform('spill'), Math.max(0, Math.min(1, spill)))
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  return gl.canvas as HTMLCanvasElement
}

// Finds the green screen's actual colour in a small copy of the frame: the middle value of its
// green-to-blue pixels (webcams often show a green screen pale or blue-green), leaving out greys.
// It looks first round the edges of the picture, where the screen is, then in the whole frame.
// Null when there is too little of that colour to be a screen.
export function findScreenColour({ data, width, height }: ImageData): Rgb | null {
  const pick = (edgesOnly: boolean, share: number) => {
    const channels: number[][] = [[], [], []]
    let looked = 0
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        if (edgesOnly && x > width * 0.2 && x < width * 0.8 && y > height * 0.15) continue
        looked++
        const index = (y * width + x) * 4
        const colour: Rgb = [data[index] / 255, data[index + 1] / 255, data[index + 2] / 255]
        const [cb, cr] = chromaOf(colour)
        if (Math.hypot(cb, cr) < 0.035 || cr > -0.02 || colour[1] < 0.12 || colour[1] < colour[0]) continue
        colour.forEach((value, channel) => channels[channel].push(value))
      }
    }
    if (channels[0].length < looked * share) return null
    return channels.map((values) => values.sort((a, b) => a - b)[values.length >> 1]) as Rgb
  }
  return pick(true, 0.2) ?? pick(false, 0.05)
}
