import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './programCompositor'
import { ZOOM_RANGE, type SetAngle, type SetScene, type VirtualStudioLook } from './virtualStudio'

// The 3D virtual set: a three.js scene with the cut-out presenter standing in it as a flat
// picture (it always turns to face the camera, so it never looks edge-on), a desk in front, a
// screen in the set that can show another source, and a virtual camera that moves between angles.
// This module (and three.js) is loaded only when a 3D set is used.

// Units are metres. The presenter stands at the origin facing +z; the camera is on the +z side.
type Pose = { position: THREE.Vector3; target: THREE.Vector3; fov: number }
const pose = (px: number, py: number, pz: number, tx: number, ty: number, tz: number, fov: number): Pose =>
  ({ position: new THREE.Vector3(px, py, pz), target: new THREE.Vector3(tx, ty, tz), fov })

export const ANGLES: Record<SetAngle, Pose> = {
  wide: pose(0, 1.55, 4.5, 0, 1.25, 0, 36),
  // Medium, close and the side angles are aimed low enough to keep the desk in shot.
  medium: pose(0, 1.18, 2.75, 0, 0.93, 0, 34),
  close: pose(0, 1.13, 1.95, 0, 0.99, 0, 31),
  left: pose(-1.5, 1.2, 2.35, 0.1, 0.94, 0, 34),
  right: pose(1.5, 1.2, 2.35, -0.1, 0.94, 0, 34),
}
// Roughly the presenter's eye level, where a zoomed-in camera aims.
const FACE_Y = 1.15
// Angle changes glide rather than cut, over this long.
const MOVE_SECONDS = 1.6

// The presenter picture: the whole camera frame, life-size for a head-and-shoulders webcam shot,
// its bottom edge low enough to be hidden behind the desk from every angle.
const PERSON_WIDTH = 1.25
const PERSON_HEIGHT = PERSON_WIDTH * (OUTPUT_HEIGHT / OUTPUT_WIDTH)
const PERSON_CENTER_Y = 0.72 + PERSON_HEIGHT / 2

const BRAND = { green: 0x1f5d47, deep: 0x0c1714, ink: 0x17211d, signal: 0xff7045, red: 0xd84b43, gold: 0xf2dfbe, purple: 0x5b2b85 }

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  draw(element.getContext('2d')!)
  const texture = new THREE.CanvasTexture(element)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(...repeat)
  }
  return texture
}

const standard = (color: number, roughness = 0.6, metalness = 0.1, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })
const glow = (color: number, intensity = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false })

function box(width: number, height: number, depth: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
  mesh.position.set(x, y, z)
  return mesh
}

// A curved wall: part of a cylinder around the presenter, seen from the inside.
function curvedWall(radius: number, height: number, arc: number, material: THREE.Material, y = height / 2, z = 0) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, 64, 1, true, Math.PI - arc / 2, arc)
  const mesh = new THREE.Mesh(geometry, material)
  material.side = THREE.BackSide
  mesh.position.set(0, y, z)
  return mesh
}

// A flat curved band (part of a ring) lying level, centred on the +z direction, \`thickness\` tall.
function arcBand(inner: number, outer: number, halfAngle: number, thickness: number, material: THREE.Material) {
  const start = -Math.PI / 2 - halfAngle
  const end = -Math.PI / 2 + halfAngle
  const shape = new THREE.Shape()
  shape.absarc(0, 0, outer, start, end, false)
  shape.absarc(0, 0, inner, end, start, true)
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 48 })
  // The shape's plane becomes the floor plane: its y becomes -z, and the extrusion goes up.
  geometry.rotateX(-Math.PI / 2)
  return new THREE.Mesh(geometry, material)
}

function glossyFloor(color: number, size = 30) {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), standard(color, 0.28, 0.35))
  floor.rotation.x = -Math.PI / 2
  return floor
}

// The GGTV logo, for the desk front and the screen when it shows nothing else.
const logoImage = new Image()
logoImage.src = '/GGTV_Logo_rmbg.png'
function logoTexture() {
  const texture = new THREE.Texture(logoImage)
  texture.colorSpace = THREE.SRGBColorSpace
  const ready = () => { texture.needsUpdate = true }
  if (logoImage.complete && logoImage.naturalWidth) ready()
  else logoImage.addEventListener('load', ready, { once: true })
  return texture
}

// A logo on a plane, sized to the picture's shape once it loads.
function logoPlane(height: number) {
  const material = new THREE.MeshBasicMaterial({ map: logoTexture(), transparent: true, toneMapped: false })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
  const size = () => mesh.scale.set(height * (logoImage.naturalWidth / logoImage.naturalHeight), height, 1)
  mesh.scale.set(height, height, 1)
  if (logoImage.complete && logoImage.naturalWidth) size()
  else logoImage.addEventListener('load', size, { once: true })
  return mesh
}

// ---------- the screen in the set ----------

// What the screen in the set shows: another source's picture, copied in every frame, or the logo.
class SetScreen {
  readonly canvas = document.createElement('canvas')
  readonly texture: THREE.CanvasTexture
  private showingLogo = false

  constructor() {
    this.canvas.width = 640
    this.canvas.height = 360
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
  }

  update(picture: CanvasImageSource | null, width: number, height: number) {
    const ctx = this.canvas.getContext('2d')!
    if (picture && width && height) {
      this.showingLogo = false
      const scale = Math.max(640 / width, 360 / height)
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, 640, 360)
      ctx.drawImage(picture, (640 - width * scale) / 2, (360 - height * scale) / 2, width * scale, height * scale)
      this.texture.needsUpdate = true
      return
    }
    if (this.showingLogo && logoImage.complete) return
    const gradient = ctx.createLinearGradient(0, 0, 640, 360)
    gradient.addColorStop(0, '#1f5d47')
    gradient.addColorStop(1, '#0c1714')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 640, 360)
    if (logoImage.complete && logoImage.naturalWidth) {
      const logoHeight = 170
      const logoWidth = logoHeight * (logoImage.naturalWidth / logoImage.naturalHeight)
      ctx.drawImage(logoImage, (640 - logoWidth) / 2, (360 - logoHeight) / 2, logoWidth, logoHeight)
      this.showingLogo = true
    }
    this.texture.needsUpdate = true
  }
}

// A framed screen facing the presenter's side of the set.
function screenMesh(screen: SetScreen, width: number, x: number, y: number, z: number, turn: number, frameColor = 0x0a0f0d) {
  const group = new THREE.Group()
  const height = width * 9 / 16
  group.add(box(width + 0.08, height + 0.08, 0.06, standard(frameColor, 0.4, 0.6), 0, 0, -0.035))
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false }))
  group.add(picture)
  group.position.set(x, y, z)
  group.rotation.y = turn
  return group
}

// ---------- the sets ----------

// environment: how strongly the room's reflections light the set; exposure: the camera's (bright sets use less).
type BuiltSet = { scene: THREE.Scene; desk: THREE.Object3D; animate?: (seconds: number) => void; environment?: number; exposure?: number }

// A desk in front of the presenter: a top whose back edge hides the bottom of the presenter's
// picture, and a front panel with the logo.
function newsDesk(top: THREE.Material, front: THREE.Material, strip: number, width = 2.5) {
  const desk = new THREE.Group()
  desk.add(box(width, 0.04, 0.52, top, 0, 0.8, 0.5))
  desk.add(box(width - 0.1, 0.78, 0.04, front, 0, 0.39, 0.74))
  for (const side of [-1, 1]) desk.add(box(0.04, 0.78, 0.5, front, side * (width / 2 - 0.05), 0.39, 0.5))
  desk.add(box(width - 0.1, 0.025, 0.01, glow(strip, 1.4), 0, 0.745, 0.765))
  desk.add(box(width - 0.1, 0.02, 0.01, glow(strip, 0.8), 0, 0.05, 0.765))
  const logo = logoPlane(0.3)
  logo.position.set(0, 0.42, 0.761)
  desk.add(logo)
  return desk
}

function newsroom(screen: SetScreen): BuiltSet {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x05090a)
  scene.fog = new THREE.Fog(0x05090a, 9, 22)
  scene.add(glossyFloor(0x0b1311))

  // Back wall: dark panels with upright light strips, curving round behind the presenter.
  const panels = canvasTexture(1024, 256, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 256)
    gradient.addColorStop(0, '#0f2620')
    gradient.addColorStop(1, '#07110e')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 1024, 256)
    ctx.fillStyle = '#163a30'
    for (let x = 0; x < 1024; x += 64) ctx.fillRect(x, 0, 2, 256)
    ctx.fillStyle = '#0a1a16'
    ctx.fillRect(0, 168, 1024, 6)
  }, [3, 1])
  scene.add(curvedWall(6.2, 4.6, Math.PI * 0.9, standard(0xffffff, 0.75, 0.1, { map: panels }), 2.3, -1.2))
  for (let index = -5; index <= 5; index++) {
    const angle = index * 0.13
    const strip = box(0.06, 3.6, 0.04, glow(index % 2 ? BRAND.green : BRAND.signal, index % 2 ? 1.6 : 1.1))
    strip.position.set(Math.sin(angle) * 6.05, 2.1, -1.2 - Math.cos(angle) * 6.05)
    strip.rotation.y = -angle
    if (Math.abs(index) > 1) scene.add(strip)
  }
  // A big screen behind, over the presenter's left shoulder, and a header band with the logo.
  scene.add(screenMesh(screen, 1.45, 1.25, 1.5, -1.7, -0.3))
  const band = box(4.4, 0.42, 0.06, standard(BRAND.ink, 0.5, 0.3), -1.1, 3.15, -3.4)
  band.rotation.y = 0.12
  scene.add(band)
  const bandLight = box(4.4, 0.025, 0.02, glow(BRAND.signal, 1.5), -1.1, 2.93, -3.36)
  bandLight.rotation.y = 0.12
  scene.add(bandLight)
  const bandLogo = logoPlane(0.3)
  bandLogo.position.set(-2.2, 3.15, -3.22)
  bandLogo.rotation.y = 0.12
  scene.add(bandLogo)
  // Overhead lighting rig.
  for (const z of [-0.5, 1.5, 3.5]) scene.add(box(7, 0.06, 0.06, standard(0x1a1f1d, 0.5, 0.7), 0, 4.2, z))
  for (const x of [-2.6, -1.3, 1.3, 2.6]) scene.add(box(0.5, 0.04, 0.3, glow(0xfff4e6, 1.2), x, 4.12, 1.5))

  const desk = newsDesk(standard(0x111816, 0.35, 0.4), standard(BRAND.ink, 0.5, 0.3), BRAND.signal)
  scene.add(desk)
  addLights(scene, 0xffffff, 0x9fd8c4)
  return { scene, desk }
}

// Backlit glass panels: violet light with slow, rippling water caustics, in a grid of thin frames.
const glassVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const glassFragment = /* glsl */ `
  uniform float time;
  uniform vec2 cells;
  varying vec2 vUv;
  float ripple(vec2 p, float t) {
    float v = sin(p.x * 3.1 + sin(p.y * 2.3 + t * 0.6) * 1.6 + t * 0.4);
    v += sin(p.y * 4.2 + sin(p.x * 1.7 - t * 0.5) * 1.9 - t * 0.3);
    return v * 0.5;
  }
  void main() {
    vec2 p = vUv * vec2(6.0, 4.0);
    float caustic = pow(1.0 - abs(ripple(p, time)), 9.0);
    vec3 deep = vec3(0.24, 0.16, 0.78);
    vec3 light = vec3(0.62, 0.58, 1.0);
    vec3 color = mix(deep, light, smoothstep(0.15, 0.95, vUv.y) * 0.55);
    color += vec3(0.85, 0.8, 1.0) * caustic * 0.3;
    vec2 cell = fract(vUv * cells);
    vec2 edge = min(cell, 1.0 - cell) * vec2(1.0 / cells.x, 1.0 / cells.y) * 400.0;
    float frame = 1.0 - smoothstep(0.6, 1.4, min(edge.x, edge.y));
    color = mix(color, vec3(0.06, 0.06, 0.09), frame * 0.92);
    gl_FragColor = vec4(color, 1.0);
  }
`

// A city skyline at dusk across the water, for the window behind the desk.
function skylineTexture() {
  return canvasTexture(1024, 768, (ctx) => {
    // The waterline sits about shoulder height behind the presenter, so the city rises behind them.
    const sky = ctx.createLinearGradient(0, 0, 0, 610)
    sky.addColorStop(0, '#3f74b3')
    sky.addColorStop(0.7, '#9fc0dd')
    sky.addColorStop(1, '#f0cfa8')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 1024, 610)
    let seed = 5
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const horizon = 610
    for (let layer = 0; layer < 2; layer++) {
      for (let x = 60 + layer * 30; x < 980;) {
        const width = 22 + random() * 46
        const middle = 1 - Math.abs(x - 520) / 520
        const height = (layer ? 80 : 150) + random() * (layer ? 110 : 150) + middle * (layer ? 70 : 120)
        ctx.fillStyle = layer ? '#4d5b72' : '#7b8aa3'
        ctx.fillRect(x, horizon - height, width, height)
        ctx.fillStyle = layer ? '#ffd98a' : '#ffe9b8'
        for (let wy = horizon - height + 6; wy < horizon - 4; wy += 7) {
          for (let wx = x + 3; wx < x + width - 3; wx += 5) if (random() > 0.55) ctx.fillRect(wx, wy, 2, 3)
        }
        x += width + 4 + random() * 10
      }
    }
    // A low bridge, then the water with the lights reflected in it.
    ctx.fillStyle = '#5d6672'
    ctx.fillRect(0, horizon - 4, 1024, 10)
    for (let x = 8; x < 1024; x += 40) ctx.fillRect(x, horizon + 6, 6, 14)
    const water = ctx.createLinearGradient(0, horizon + 20, 0, 768)
    water.addColorStop(0, '#6f8fbf')
    water.addColorStop(1, '#2c4b84')
    ctx.fillStyle = water
    ctx.fillRect(0, horizon + 6, 1024, 768 - horizon)
    for (let index = 0; index < 220; index++) {
      const x = 80 + random() * 860
      const y = horizon + 14 + random() * (768 - horizon - 20)
      ctx.fillStyle = random() > 0.4 ? 'rgba(255, 226, 150, 0.55)' : 'rgba(255, 255, 255, 0.35)'
      ctx.fillRect(x, y, 6 + random() * 14, 2)
    }
  })
}

// A news set with a window onto the city: violet backlit glass walls either side, grey pillars,
// a lit header, and a curved chrome-topped desk with a glowing front and a screen in it.
function ledWall(screen: SetScreen): BuiltSet {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0b0a12)
  scene.fog = new THREE.Fog(0x0b0a12, 12, 26)
  const floorTexture = canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = '#c9ad86'
    ctx.fillRect(0, 0, 512, 512)
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = `hsl(34, 35%, ${62 + ((y / 64) % 3) * 3}%)`
      ctx.fillRect(0, y + 1, 512, 62)
      ctx.fillStyle = 'rgba(120, 90, 60, 0.12)'
      for (let x = 0; x < 512; x += 7) ctx.fillRect(x, y + 1 + ((x * 13) % 50), 40, 1)
    }
  }, [8, 8])
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), standard(0xffffff, 0.3, 0.05, { map: floorTexture }))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  // The window behind the desk, with a slim frame and mullions.
  const backZ = -2.7
  const view = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.35), new THREE.MeshBasicMaterial({ map: skylineTexture(), toneMapped: false, color: 0xdddddd }))
  view.position.set(0, 1.95, backZ)
  scene.add(view)
  const mullion = standard(0x1b1c22, 0.5, 0.6)
  scene.add(box(2.6, 0.78, 0.08, standard(0x2a2a30, 0.8, 0.1), 0, 0.39, backZ))
  scene.add(box(0.04, 2.35, 0.05, mullion, 0, 1.95, backZ + 0.02))
  for (const y of [0.78, 2.6, 3.12]) scene.add(box(2.5, 0.04, 0.05, mullion, 0, y, backZ + 0.02))
  // Grey pillars either side of the window.
  const pillar = standard(0x6a6662, 0.85, 0.02)
  for (const side of [-1, 1]) scene.add(box(0.62, 3.6, 0.7, pillar, side * 1.56, 1.8, backZ + 0.2))
  // A lit header over the window and a metallic band across the set.
  scene.add(box(2.5, 0.5, 0.04, glow(0xdfe9f5, 1.05), 0, 3.55, backZ))
  scene.add(box(0.03, 0.5, 0.05, mullion, 0, 3.55, backZ + 0.02))
  const trim = standard(0xb59a6a, 0.3, 0.9)
  scene.add(box(2.5, 0.2, 0.12, trim, 0, 3.22, backZ + 0.08))

  // Violet backlit glass walls, angled in either side, on a dark base, with a metallic band on top.
  const glass = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, cells: { value: new THREE.Vector2(3, 3) } },
    vertexShader: glassVertex,
    fragmentShader: glassFragment,
    toneMapped: false,
  })
  for (const side of [-1, 1]) {
    const wall = new THREE.Group()
    wall.add(new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.9), glass).translateY(2.05))
    wall.add(box(4.2, 0.6, 0.05, standard(0x2a2a30, 0.8, 0.1), 0, 0.3, -0.03))
    wall.add(box(4.2, 0.2, 0.14, trim, 0, 3.6, 0.05))
    wall.add(box(4.2, 0.5, 0.04, glow(0xdfe9f5, 0.9), 0, 3.95, -0.02))
    wall.position.set(side * 3.75, 0, -1.75)
    wall.rotation.y = -side * 0.62
    scene.add(wall)
  }
  // Studio light panels overhead.
  for (const x of [-1.3, 1.3]) scene.add(box(1.1, 0.06, 0.6, glow(0xfff6e6, 1.3), x, 4.35, -0.6))

  // The curved desk: a chrome top whose back edge hides the bottom of the presenter's picture,
  // dark curved sides, a black plinth, and a glowing front panel with a screen in it.
  const desk = new THREE.Group()
  const centreZ = -1.4
  const chrome = standard(0xd2d5ee, 0.1, 0.95)
  const top = arcBand(1.62, 2.28, 0.78, 0.05, chrome)
  top.position.set(0, 0.78, centreZ)
  desk.add(top)
  const curve = (radius: number, height: number, material: THREE.Material, y: number, half = 0.74) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 64, 1, true, -half, half * 2), material)
    material.side = THREE.DoubleSide
    mesh.position.set(0, y, centreZ)
    return mesh
  }
  desk.add(curve(2.2, 0.7, standard(0x3a3a3f, 0.6, 0.2), 0.43))
  desk.add(curve(2.3, 0.08, standard(0x08080a, 0.4, 0.3), 0.04, 0.8))
  desk.add(curve(2.305, 0.015, chrome, 0.085, 0.8))
  const frontZ = centreZ + 2.2
  desk.add(box(1.3, 0.66, 0.04, glow(0xbfeaf2, 0.95), 0, 0.44, frontZ + 0.02))
  desk.add(box(1.02, 0.5, 0.03, chrome, 0, 0.44, frontZ + 0.045))
  const deskScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.44), new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false }))
  deskScreen.position.set(0, 0.44, frontZ + 0.062)
  desk.add(deskScreen)
  scene.add(desk)

  addLights(scene, 0xffffff, 0x9d86ff)
  return { scene, desk, animate: (seconds) => { glass.uniforms.time.value = seconds } }
}

function lounge(screen: SetScreen): BuiltSet {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0b0807)
  scene.fog = new THREE.Fog(0x0b0807, 10, 22)
  const floorTexture = canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = '#3a2a20'
    ctx.fillRect(0, 0, 512, 512)
    for (let y = 0; y < 512; y += 32) {
      const offset = (y / 32) % 2 ? 0 : 128
      for (let x = -offset; x < 512; x += 256) {
        ctx.fillStyle = `hsl(24, 30%, ${17 + ((x + y) % 7)}%)`
        ctx.fillRect(x + 1, y + 1, 254, 30)
      }
    }
  }, [12, 12])
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), standard(0xffffff, 0.45, 0.05, { map: floorTexture }))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  // Wood-slat wall behind, with a night-city window in the middle.
  const slats = canvasTexture(512, 256, (ctx) => {
    ctx.fillStyle = '#2a1c14'
    ctx.fillRect(0, 0, 512, 256)
    for (let x = 0; x < 512; x += 16) {
      ctx.fillStyle = `hsl(25, 38%, ${24 + (x % 48) / 16}%)`
      ctx.fillRect(x, 0, 12, 256)
    }
  }, [6, 1])
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.6), standard(0xffffff, 0.7, 0.05, { map: slats }))
  wall.position.set(0, 2.3, -3.2)
  scene.add(wall)
  const city = canvasTexture(1024, 512, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 512)
    sky.addColorStop(0, '#0b1230')
    sky.addColorStop(0.7, '#3b2a55')
    sky.addColorStop(1, '#b4573f')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 1024, 512)
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let layer = 0; layer < 2; layer++) {
      for (let x = 0; x < 1024;) {
        const width = 30 + random() * 70
        const height = (layer ? 120 : 200) + random() * (layer ? 140 : 220)
        ctx.fillStyle = layer ? '#0b0d18' : '#161a2c'
        ctx.fillRect(x, 512 - height, width, height)
        ctx.fillStyle = layer ? '#ffcf86' : '#7d86b8'
        for (let wy = 512 - height + 8; wy < 500; wy += 12) {
          for (let wx = x + 5; wx < x + width - 6; wx += 9) if (random() > 0.62) ctx.fillRect(wx, wy, 4, 5)
        }
        x += width + 2
      }
    }
  })
  const windowPane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.1), new THREE.MeshBasicMaterial({ map: city, toneMapped: false, color: 0xbbbbbb }))
  windowPane.position.set(-1.0, 2.0, -3.18)
  scene.add(windowPane)
  // Window frame: mullions and a sill.
  const frame = standard(0x120c09, 0.5, 0.2)
  for (const x of [-2.73, -1.0, 0.73]) scene.add(box(0.07, 2.22, 0.08, frame, x, 2.0, -3.12))
  for (const y of [0.92, 3.08]) scene.add(box(3.54, 0.07, 0.1, frame, -1.0, y, -3.12))

  // A TV on the side wall (to the presenter's left) shows the screen source.
  const side = new THREE.Mesh(new THREE.PlaneGeometry(8, 4.6), standard(0xffffff, 0.7, 0.05, { map: slats }))
  side.position.set(4.2, 2.3, 0.4)
  side.rotation.y = -Math.PI / 2 + 0.35
  scene.add(side)
  scene.add(screenMesh(screen, 1.5, 1.75, 1.6, -3.1, -0.12))

  // Hanging lamps and a shelf of glowing cubes on the right.
  for (const x of [-1.9, 1.9]) {
    scene.add(box(0.01, 1.4, 0.01, standard(0x111111), x, 3.9, -1.6))
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.26, 24, 1, true), standard(0xc98a3c, 0.35, 0.7, { side: THREE.DoubleSide }))
    shade.position.set(x, 3.1, -1.6)
    scene.add(shade)
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), glow(0xffd9a0, 2)).translateX(x).translateY(3.0).translateZ(-1.6))
  }
  // Warm light strips either side of the window.
  for (const x of [-2.95, 0.95]) scene.add(box(0.05, 2.4, 0.03, glow(0xffc27a, 1.1), x, 2.0, -3.1))

  const desk = newsDesk(standard(0x4a2e1e, 0.5, 0.05), standard(0x2a1c14, 0.6, 0.05), 0xffb566, 2.3)
  scene.add(desk)
  addLights(scene, 0xffe2c0, 0xffb47a)
  return { scene, desk }
}

// Wood grain: light oak by default (the daylight set), or another base colour (walnut).
function oakTexture(repeat: [number, number], base = '#a8744a') {
  return canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = base
    ctx.fillRect(0, 0, 512, 512)
    let seed = 11
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let y = 0; y < 512; y += 2) {
      ctx.fillStyle = `rgba(${120 + random() * 40}, ${80 + random() * 30}, ${45 + random() * 20}, ${0.08 + random() * 0.12})`
      ctx.fillRect(0, y, 512, 1 + random() * 2)
    }
  }, repeat)
}

// A potted plant: a round pot and a loose crown of leaves.
function plant(x: number, z: number, height: number, potColor = 0xe8e1d6) {
  const group = new THREE.Group()
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.42, 28), standard(potColor, 0.7, 0.02)).translateY(0.21))
  const leaves = [standard(0x3f7a3a, 0.8, 0), standard(0x2f6230, 0.8, 0), standard(0x5a9447, 0.8, 0)]
  let seed = Math.abs(Math.round(x * 100 + z * 10)) + 97
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let index = 0; index < 18; index++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.1 + random() * 0.12, 10, 8), leaves[index % 3])
    const up = 0.5 + random() * (height - 0.5)
    const spread = 0.12 + (up / height) * 0.3
    const angle = random() * Math.PI * 2
    leaf.position.set(Math.cos(angle) * spread * random(), up, Math.sin(angle) * spread * random())
    leaf.scale.set(1, 1.6, 0.5)
    leaf.rotation.set(random() - 0.5, angle, random() - 0.5)
    group.add(leaf)
  }
  group.add(box(0.03, height - 0.4, 0.03, standard(0x4b3a26), 0, 0.4 + (height - 0.4) / 2, 0))
  group.position.set(x, 0, z)
  return group
}

// A natural desk: a thick oak top on oak side panels, a stone-coloured front with oak slats
// either side of the logo.
function naturalDesk() {
  const desk = new THREE.Group()
  const oak = standard(0xffffff, 0.55, 0.02, { map: oakTexture([2, 1]) })
  const stone = standard(0xb3a48e, 0.85, 0.02)
  desk.add(box(2.6, 0.07, 0.56, oak, 0, 0.8, 0.5))
  for (const side of [-1, 1]) desk.add(box(0.07, 0.77, 0.56, oak, side * 1.265, 0.385, 0.5))
  desk.add(box(2.46, 0.74, 0.04, stone, 0, 0.395, 0.72))
  for (let index = -11; index <= 11; index++) {
    if (Math.abs(index) <= 3) continue
    desk.add(box(0.045, 0.7, 0.03, oak, index * 0.105, 0.395, 0.75))
  }
  const logo = logoPlane(0.3)
  logo.position.set(0, 0.42, 0.745)
  desk.add(logo)
  return desk
}

// A bright, natural studio: oak floor, warm plaster, a big window onto daylight and trees, plants.
function daylight(screen: SetScreen): BuiltSet {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xcfc6b8)
  scene.fog = new THREE.Fog(0xcfc6b8, 12, 26)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), standard(0xffffff, 0.5, 0.02, { map: oakTexture([10, 10]) }))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)
  // A round woven rug under the desk.
  const rug = new THREE.Mesh(new THREE.CircleGeometry(2.1, 64), standard(0x8c7b64, 0.95, 0))
  rug.rotation.x = -Math.PI / 2
  rug.position.set(0, 0.004, 0.3)
  scene.add(rug)

  const plaster = standard(0xd9d0c2, 0.92, 0)
  scene.add(box(14, 4.6, 0.1, plaster, 0, 2.3, -3.3))
  // The window: daylight sky, hills and trees, in thin black steel frames.
  const view = canvasTexture(1024, 512, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 512)
    sky.addColorStop(0, '#8cc4ee')
    sky.addColorStop(0.65, '#d8ecf7')
    sky.addColorStop(1, '#f2f0e4')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 1024, 512)
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    for (const [cx, cy, r] of [[180, 90, 40], [230, 80, 55], [290, 95, 38], [700, 60, 34], [750, 55, 48], [800, 68, 30]]) {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = '#9bb88a'
    ctx.beginPath(); ctx.moveTo(0, 330)
    for (let x = 0; x <= 1024; x += 32) ctx.lineTo(x, 320 - Math.sin(x / 160) * 40 - Math.sin(x / 61) * 12)
    ctx.lineTo(1024, 512); ctx.lineTo(0, 512); ctx.fill()
    let seed = 3
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let index = 0; index < 60; index++) {
      const x = random() * 1024
      const y = 330 + random() * 150
      const r = 26 + random() * 46
      ctx.fillStyle = ['#4f7f3f', '#3d6b33', '#6a9650', '#2f5a2a'][index % 4]
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = '#7f9e5f'
    ctx.fillRect(0, 470, 1024, 42)
  })
  const windowPane = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.7), new THREE.MeshBasicMaterial({ map: view, toneMapped: false, color: 0xcccccc }))
  windowPane.position.set(0.3, 2.05, -3.24)
  scene.add(windowPane)
  const steel = standard(0x1d1f1e, 0.5, 0.6)
  for (const x of [-2.4, -1.05, 0.3, 1.65, 3.0]) scene.add(box(0.05, 2.78, 0.06, steel, x, 2.05, -3.2))
  for (const y of [0.7, 2.75, 3.4]) scene.add(box(5.5, 0.05, 0.06, steel, 0.3, y, -3.2))
  // An oak slat feature wall to the left of the window.
  const slatWood = standard(0xffffff, 0.6, 0.02, { map: oakTexture([1, 2]) })
  for (let index = 0; index < 14; index++) scene.add(box(0.06, 4.4, 0.06, slatWood, -5.9 + index * 0.17, 2.2, -3.2))
  // The screen hangs on a plaster side wall to the presenter's left.
  const side = box(0.1, 4.6, 8, plaster, 4.6, 2.3, -0.2)
  side.rotation.y = 0.35
  scene.add(side)
  scene.add(screenMesh(screen, 1.4, 2.35, 1.6, -2.6, -0.32, 0x2b2b2b))
  // Plants, a low shelf and a pendant light.
  scene.add(plant(-2.9, -2.6, 1.7), plant(3.5, -2.5, 1.4), plant(-3.6, 0.2, 1.2, 0x9a7a5a))
  scene.add(box(1.8, 0.5, 0.4, standard(0xffffff, 0.55, 0.02, { map: oakTexture([1, 1]) }), 2.6, 0.25, -3.0))
  for (const [x, c] of [[2.0, 0xc96f4a], [2.5, 0x8aa07a], [3.0, 0xe0d4bf]] as const) {
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), standard(c, 0.7, 0)).translateX(x).translateY(0.63).translateZ(-3.0))
  }
  for (const x of [-1.2, 1.2]) {
    scene.add(box(0.01, 1.3, 0.01, standard(0x222222), x, 3.95, -1.0))
    const shade = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), standard(0xe8dfcf, 0.8, 0, { side: THREE.DoubleSide }))
    shade.position.set(x, 3.2, -1.0)
    scene.add(shade)
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), glow(0xfff1d6, 1.6)).translateX(x).translateY(3.18).translateZ(-1.0))
  }

  const desk = naturalDesk()
  scene.add(desk)
  addLights(scene, 0xfff4e4, 0xcfe4ff, 0.7)
  // Daylight from the window.
  const sun = new THREE.DirectionalLight(0xfff6e8, 0.8)
  sun.position.set(-2, 5, -6)
  scene.add(sun)
  return { scene, desk, environment: 0.45, exposure: 0.72 }
}

// A modern wooden desk: a walnut top and front, a slim black logo panel, and a thin cyan light
// line under the top and along the floor.
function modernDesk() {
  const desk = new THREE.Group()
  const walnut = standard(0xffffff, 0.42, 0.05, { map: oakTexture([2, 1], '#5a3822') })
  const walnutFront = standard(0xffffff, 0.5, 0.05, { map: oakTexture([3, 1], '#4a2d1b') })
  const black = standard(0x0d1215, 0.25, 0.4)
  desk.add(box(2.7, 0.06, 0.58, walnut, 0, 0.8, 0.5))
  for (const side of [-1, 1]) desk.add(box(0.06, 0.77, 0.58, walnut, side * 1.32, 0.385, 0.5))
  desk.add(box(2.58, 0.72, 0.04, walnutFront, 0, 0.39, 0.74))
  desk.add(box(1.0, 0.44, 0.014, black, 0, 0.42, 0.766))
  desk.add(box(2.58, 0.016, 0.01, glow(0x4fd6ff, 1.4), 0, 0.755, 0.765))
  desk.add(box(2.58, 0.012, 0.01, glow(0x4fd6ff, 0.9), 0, 0.04, 0.765))
  const logo = logoPlane(0.3)
  logo.position.set(0, 0.42, 0.775)
  desk.add(logo)
  return desk
}

// A tall brand screen: the logo over a dark brand gradient, with a LIVE tag.
function brandScreen(width: number, height: number, x: number, y: number, z: number, turn: number) {
  const texture = canvasTexture(360, 640, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 360, 640)
    gradient.addColorStop(0, '#1f5d47')
    gradient.addColorStop(1, '#071311')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 360, 640)
    ctx.strokeStyle = 'rgba(79, 214, 255, 0.35)'
    ctx.lineWidth = 2
    for (let line = 0; line < 9; line++) {
      ctx.beginPath()
      ctx.moveTo(0, 420 + line * 26)
      ctx.bezierCurveTo(120, 380 + line * 30, 240, 470 + line * 20, 360, 410 + line * 26)
      ctx.stroke()
    }
    ctx.fillStyle = '#d84b43'
    ctx.beginPath()
    ctx.roundRect(120, 60, 120, 44, 8)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 26px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('LIVE', 180, 92)
  })
  const group = new THREE.Group()
  group.add(box(width + 0.06, height + 0.06, 0.06, standard(0x15191c, 0.4, 0.6), 0, 0, -0.035))
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })))
  const logo = logoPlane(width * 0.42)
  logo.position.set(0, height * 0.08, 0.01)
  group.add(logo)
  group.position.set(x, y, z)
  group.rotation.y = turn
  return group
}

// A bright, clean modern studio: white curved wall with cool light lines, glossy floor, a big screen.
function modern(screen: SetScreen): BuiltSet {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xc9d0d5)
  scene.fog = new THREE.Fog(0xc9d0d5, 12, 26)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), standard(0x9aa3aa, 0.2, 0.1))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.75, 1.79, 96), glow(0x4fd6ff, 1.2))
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.004
  scene.add(ring)

  scene.add(curvedWall(6.4, 4.6, Math.PI * 1.1, standard(0xd4d9dc, 0.6, 0.02), 2.3, -0.8))
  // Recessed light lines across the wall, and slim vertical panels in brand green.
  for (const y of [0.35, 3.75]) scene.add(curvedWall(6.36, 0.035, Math.PI * 1.1, glow(0xdff6ff, 1.4), y, -0.8))
  scene.add(curvedWall(6.37, 0.02, Math.PI * 0.5, glow(0x4fd6ff, 1.3), 2.85, -0.8))
  for (const index of [-4, -3, 3, 4]) {
    const angle = index * 0.16
    const panel = box(0.42, 3.2, 0.05, standard(BRAND.green, 0.45, 0.1))
    panel.position.set(Math.sin(angle) * 6.3, 2.05, -0.8 - Math.cos(angle) * 6.3)
    panel.rotation.y = -angle
    scene.add(panel)
  }
  // Screens round the set: one either side of the presenter showing the chosen source, a wide
  // one high in the middle, and tall brand screens further out; the logo above them.
  scene.add(screenMesh(screen, 1.9, 1.85, 1.7, -4.3, -0.24, 0x15191c))
  scene.add(screenMesh(screen, 1.9, -1.85, 1.7, -4.3, 0.24, 0x15191c))
  scene.add(screenMesh(screen, 1.6, 0, 2.75, -5.4, 0, 0x15191c))
  scene.add(brandScreen(0.85, 1.5, -3.9, 1.65, -3.2, 0.62))
  scene.add(brandScreen(0.85, 1.5, 3.9, 1.65, -3.2, -0.62))
  const wallLogo = logoPlane(0.45)
  wallLogo.position.set(0, 3.75, -5.9)
  scene.add(wallLogo)
  // A ring light overhead.
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.03, 12, 96), glow(0xffffff, 1.6))
  halo.rotation.x = Math.PI / 2
  halo.position.set(0, 4.1, 0.2)
  scene.add(halo)
  scene.add(plant(-2.95, -3.0, 1.15, 0xf4f6f7), plant(2.95, -3.0, 1.15, 0x2a2f33))

  const desk = modernDesk()
  scene.add(desk)
  addLights(scene, 0xffffff, 0xd6f2ff, 0.7)
  return { scene, desk, environment: 0.45, exposure: 0.72 }
}

function addLights(scene: THREE.Scene, key: number, rim: number, hemisphere = 0.35) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x202020, hemisphere))
  const keyLight = new THREE.SpotLight(key, 60, 20, 0.6, 0.6, 1.4)
  keyLight.position.set(1.5, 4.5, 4.5)
  keyLight.target.position.set(0, 0.8, 0)
  scene.add(keyLight, keyLight.target)
  const fill = new THREE.SpotLight(rim, 40, 20, 0.7, 0.8, 1.4)
  fill.position.set(-3.5, 3.5, 2)
  fill.target.position.set(0, 1, -1)
  scene.add(fill, fill.target)
  const back = new THREE.PointLight(rim, 8, 10, 1.6)
  back.position.set(0, 3.2, -2.2)
  scene.add(back)
}

const BUILDERS: Record<SetScene, (screen: SetScreen) => BuiltSet> = { newsroom, ledwall: ledWall, lounge, daylight, modern }

// ---------- the renderer ----------

const easeInOut = (t: number) => t * t * (3 - 2 * t)

export class SetRenderer {
  readonly canvas = document.createElement('canvas')
  private renderer: THREE.WebGLRenderer
  private camera = new THREE.PerspectiveCamera(30, OUTPUT_WIDTH / OUTPUT_HEIGHT, 0.05, 60)
  private screen = new SetScreen()
  private personTexture: THREE.CanvasTexture | null = null
  private person: THREE.Mesh
  private built: BuiltSet | null = null
  private builtScene: SetScene | null = null
  private environment: THREE.Texture
  // The camera glides from `from` to the current angle's pose.
  private from: Pose = ANGLES.medium
  private angle: SetAngle = 'medium'
  private movedAt = 0
  private currentTarget = ANGLES.medium.target.clone()
  private started = performance.now()
  // The lens zoom eases towards the chosen one.
  private zoom = 1

  constructor() {
    this.canvas.width = OUTPUT_WIDTH
    this.canvas.height = OUTPUT_HEIGHT
    // preserveDrawingBuffer: the picture is copied into the 2D program canvas after rendering.
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(OUTPUT_WIDTH, OUTPUT_HEIGHT, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.person = new THREE.Mesh(
      new THREE.PlaneGeometry(PERSON_WIDTH, PERSON_HEIGHT),
      new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.02, toneMapped: false }),
    )
    this.person.position.y = PERSON_CENTER_Y
  }

  // Draws the set with the presenter (a canvas with a transparent background) in it.
  render(presenter: HTMLCanvasElement, look: VirtualStudioLook, screenPicture: { picture: CanvasImageSource; width: number; height: number } | null) {
    const { set } = look
    this.useScene(set.scene)
    const built = this.built!
    const now = performance.now()
    const seconds = (now - this.started) / 1000

    if (!this.personTexture || this.personTexture.image !== presenter) {
      this.personTexture?.dispose()
      this.personTexture = new THREE.CanvasTexture(presenter)
      this.personTexture.colorSpace = THREE.SRGBColorSpace
      const material = this.person.material as THREE.MeshBasicMaterial
      material.map = this.personTexture
      material.needsUpdate = true
    }
    this.personTexture.needsUpdate = true
    const { x, y, scale } = look.presenter
    this.person.scale.setScalar(scale)
    this.person.position.set(x * 2.4, PERSON_CENTER_Y + y * 1.2 - (1 - scale) * PERSON_HEIGHT * 0.5, 0)
    built.desk.visible = set.desk

    this.screen.update(screenPicture?.picture ?? null, screenPicture?.width ?? 0, screenPicture?.height ?? 0)
    built.animate?.(seconds)

    this.placeCamera(set.angle, set.motion, now, seconds, set.zoom)
    // The presenter turns (about the upright axis only) to face the camera.
    this.person.rotation.y = Math.atan2(this.camera.position.x - this.person.position.x, this.camera.position.z - this.person.position.z)
    this.renderer.render(built.scene, this.camera)
    return this.canvas
  }

  private useScene(id: SetScene) {
    if (this.builtScene === id && this.built) return
    if (this.built) {
      this.built.scene.remove(this.person)
      disposeScene(this.built.scene, this.screen.texture)
    }
    this.built = (BUILDERS[id] ?? BUILDERS.newsroom)(this.screen)
    this.built.scene.environment = this.environment
    this.built.scene.environmentIntensity = this.built.environment ?? 0.35
    this.renderer.toneMappingExposure = this.built.exposure ?? 1.05
    this.built.scene.add(this.person)
    this.builtScene = id
  }

  private placeCamera(angle: SetAngle, motion: boolean, now: number, seconds: number, zoom: number) {
    if (angle !== this.angle) {
      // Start the glide from wherever the camera is now (even mid-glide).
      this.from = { position: this.camera.position.clone(), target: this.currentTarget.clone(), fov: this.camera.fov }
      this.angle = angle
      this.movedAt = now
    }
    const to = ANGLES[angle] ?? ANGLES.medium
    const t = easeInOut(Math.min(1, (now - this.movedAt) / (MOVE_SECONDS * 1000)))
    const position = this.from.position.clone().lerp(to.position, t)
    this.currentTarget.copy(this.from.target).lerp(to.target, t)
    let fov = this.from.fov + (to.fov - this.from.fov) * t
    if (motion) {
      // A slow drift: sideways and a gentle push in and out, never far enough to show the
      // presenter is a flat picture.
      position.x += Math.sin(seconds * 0.21) * 0.16
      position.y += Math.sin(seconds * 0.13) * 0.03
      position.z += Math.sin(seconds * 0.09) * 0.12
      fov += Math.sin(seconds * 0.11) * 0.6
    }
    // Zoom narrows (or widens) the lens: the angle's field of view divided by the zoom.
    const wanted = Math.min(ZOOM_RANGE.set[1], Math.max(ZOOM_RANGE.set[0], zoom || 1))
    this.zoom += (wanted - this.zoom) * 0.12
    if (Math.abs(wanted - this.zoom) < 0.002) this.zoom = wanted
    fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) / this.zoom))
    this.camera.position.copy(position)
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
    // Zoomed in, the aim rises from the desk towards the presenter's face so the head stays in shot.
    const aim = this.currentTarget.clone()
    if (this.zoom > 1) aim.y += (FACE_Y - aim.y) * Math.min(1, (this.zoom - 1) / 1.2)
    this.camera.lookAt(aim)
  }

  dispose() {
    if (this.built) disposeScene(this.built.scene, this.screen.texture)
    this.personTexture?.dispose()
    this.screen.texture.dispose()
    this.environment.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

// Frees a set's geometry, materials and textures (but not \`keep\`, the screen, shared between sets).
function disposeScene(scene: THREE.Scene, keep: THREE.Texture) {
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    for (const material of [object.material].flat() as THREE.Material[]) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture && value !== keep) value.dispose()
      material.dispose()
    }
  })
}
