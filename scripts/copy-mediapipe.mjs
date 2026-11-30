// Copies MediaPipe's WebAssembly runtime into public/ so the studio serves it from its own
// domain (no Google CDN). Runs before `dev` and `build`; the copies are not committed.
import { cpSync, mkdirSync } from 'node:fs'

const from = 'node_modules/@mediapipe/tasks-vision/wasm'
const to = 'public/mediapipe/wasm'
mkdirSync(to, { recursive: true })
for (const name of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm']) {
  cpSync(`${from}/${name}`, `${to}/${name}`)
}
console.log(`MediaPipe runtime copied to ${to}`)
