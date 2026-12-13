// Keep electron-vite's monitored files separate from the assets used to package a release.
const fs = require('node:fs')
const { name, version, description } = require('../package.json')
fs.mkdirSync('.live', { recursive: true })
fs.writeFileSync(
  '.live/package.json',
  JSON.stringify({ name: name + '-dev', version, description, main: './main/index.js' })
)
