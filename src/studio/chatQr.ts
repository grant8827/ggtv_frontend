import qrcode from 'qrcode-generator'

// Each square of the code is a whole number of pixels, so it stays sharp enough to scan off a TV.
const SQUARE = 6
// The empty border scanners need around the code.
const QUIET = 4
const CAPTION = 46

// The "join the chat" panel drawn over PROGRAM: the QR code with the address typed underneath, for
// people watching on the phone they would scan with.
export function createChatQr(url: string) {
  const code = qrcode(0, 'M')
  code.addData(url)
  code.make()
  const count = code.getModuleCount()
  const size = (count + QUIET * 2) * SQUARE
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size + CAPTION
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(0, 0, canvas.width, canvas.height, 10)
  ctx.fill()
  ctx.fillStyle = '#000000'
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (code.isDark(row, column)) ctx.fillRect((column + QUIET) * SQUARE, (row + QUIET) * SQUARE, SQUARE, SQUARE)
    }
  }
  ctx.textAlign = 'center'
  ctx.font = '700 26px "Barlow Condensed", "Arial Narrow", sans-serif'
  ctx.fillText('JOIN THE LIVE CHAT', size / 2, size + 6, size - 20)
  ctx.font = '600 17px "IBM Plex Mono", monospace'
  ctx.fillText(url.replace(/^https?:\/\/(www\.)?/, ''), size / 2, size + 30, size - 20)
  return canvas
}
