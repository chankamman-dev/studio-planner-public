import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'

// The desktop icon and the interactive mark share the same paths.
const source = readFileSync(resolve('src/renderer/src/paipai.svg'), 'utf8')
function renderIcon(size) {
  const svg =
    size <= 24
      ? source.replace(
          /x="(41|75)" y="72" width="12"/g,
          (_, x) => 'x="' + (Number(x) - 1) + '" y="72" width="14"'
        )
      : source
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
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
writeFileSync(resolve(buildDir, 'icon.png'), renderIcon(512))
writeFileSync(resolve(buildDir, 'icon.ico'), buildIco([16, 24, 32, 48, 64, 128, 256]))
console.log('Generated build/icon.png and build/icon.ico')

if (process.argv.includes('--preview')) {
  const dir = 'release/design-check'
  mkdirSync(dir, { recursive: true })
  for (const size of [16, 24, 32, 48, 128, 256]) {
    writeFileSync(resolve(dir, 'mark-' + size + '.png'), renderIcon(size))
  }
}
