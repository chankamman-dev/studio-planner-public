import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { resolve } from 'node:path'

// Minimal PNG encoder for RGBA buffer
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const raw = Buffer.alloc(height * (1 + width * 4))
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4)
    raw[rowStart] = 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4)
  }
  const idat = deflateSync(raw, { level: 9 })
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4)
  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    const idx = (y * size + x) * 4
    const alpha = a / 255
    const inv = 1 - alpha
    buf[idx] = Math.round(r * alpha + buf[idx] * inv)
    buf[idx + 1] = Math.round(g * alpha + buf[idx + 1] * inv)
    buf[idx + 2] = Math.round(b * alpha + buf[idx + 2] * inv)
    buf[idx + 3] = Math.min(255, Math.round(a + buf[idx + 3] * inv))
  }

  const fillRoundedRect = (x0, y0, w, h, r, color) => {
    const x1 = x0 + w
    const y1 = y0 + h
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
      for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
        const cx = Math.max(x0 + r, Math.min(x + 0.5, x1 - r))
        const cy = Math.max(y0 + r, Math.min(y + 0.5, y1 - r))
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        const dist = Math.hypot(dx, dy)
        if (dist <= r + 0.5) {
          const cov = Math.max(0, Math.min(1, r + 0.5 - dist))
          const [cr, cg, cb, ca = 255] = typeof color === 'function' ? color(x, y) : color
          setPixel(x, y, cr, cg, cb, Math.round(ca * cov))
        }
      }
    }
  }

  const pad = size * 0.06
  const radius = size * 0.22
  // Deep slate-indigo rounded app tile
  fillRoundedRect(pad, pad, size - pad * 2, size - pad * 2, radius, (x, y) => {
    const t = (x + y) / (size * 2)
    return [
      Math.round(30 + t * 22),
      Math.round(41 + t * 28),
      Math.round(59 + t * 44),
      255
    ]
  })

  // Calendar header bar (warm terracotta/coral accent)
  const cardPad = size * 0.17
  const cardW = size - cardPad * 2
  const cardH = size - cardPad * 2
  const cardR = size * 0.1
  fillRoundedRect(cardPad, cardPad, cardW, cardH, cardR, [248, 250, 252, 255])
  fillRoundedRect(cardPad, cardPad, cardW, cardH * 0.28, cardR, [37, 99, 235, 255])
  fillRoundedRect(cardPad, cardPad + cardH * 0.16, cardW, cardH * 0.12, 0, [37, 99, 235, 255])

  // Three horizontal schedule blocks inside the calendar grid
  const innerX = cardPad + cardW * 0.1
  const innerW = cardW * 0.8
  const rowH = cardH * 0.14
  const gap = cardH * 0.06
  const startY = cardPad + cardH * 0.37

  // Row 1: Indigo + Amber blocks
  fillRoundedRect(innerX, startY, innerW * 0.58, rowH, rowH * 0.35, [59, 130, 246, 255])
  fillRoundedRect(innerX + innerW * 0.64, startY, innerW * 0.36, rowH, rowH * 0.35, [245, 158, 11, 255])

  // Row 2: Emerald block
  fillRoundedRect(innerX + innerW * 0.16, startY + rowH + gap, innerW * 0.72, rowH, rowH * 0.35, [16, 185, 129, 255])

  // Row 3: Rose + Violet blocks
  fillRoundedRect(innerX, startY + (rowH + gap) * 2, innerW * 0.42, rowH, rowH * 0.35, [244, 63, 94, 255])
  fillRoundedRect(innerX + innerW * 0.48, startY + (rowH + gap) * 2, innerW * 0.52, rowH, rowH * 0.35, [139, 92, 246, 255])

  return encodePng(size, size, buf)
}

function buildIco(sizes) {
  const images = sizes.map((s) => ({ size: s, png: renderIcon(s) }))
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // ICO
  header.writeUInt16LE(images.length, 4)

  const dirEntries = []
  let offset = 6 + images.length * 16
  for (const img of images) {
    const entry = Buffer.alloc(16)
    entry[0] = img.size >= 256 ? 0 : img.size
    entry[1] = img.size >= 256 ? 0 : img.size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(img.png.length, 8)
    entry.writeUInt32LE(offset, 12)
    dirEntries.push(entry)
    offset += img.png.length
  }

  return Buffer.concat([header, ...dirEntries, ...images.map((i) => i.png)])
}

const buildDir = resolve(process.cwd(), 'build')
mkdirSync(buildDir, { recursive: true })
writeFileSync(resolve(buildDir, 'icon.png'), renderIcon(256))
writeFileSync(resolve(buildDir, 'icon.ico'), buildIco([16, 24, 32, 48, 64, 128, 256]))
console.log('Generated build/icon.png and build/icon.ico')
