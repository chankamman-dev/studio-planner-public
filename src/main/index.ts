import { app, BrowserWindow, Menu, nativeImage, net, protocol } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AttachmentStore } from './attachments'
import { StudioDatabase } from './database'
import { registerIpcHandlers } from './ipc'

import { registerUpdater } from './updates'

const APP_DISPLAY_NAME = 'Studio Planner'
app.setName(APP_DISPLAY_NAME)

if (!app.isPackaged) {
  app.setPath('userData', join(app.getPath('appData'), 'Studio Planner Dev'))
}

// Register secure custom protocol for offline project image attachments
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'sp-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: false
    }
  }
])

let mainWindow: BrowserWindow | null = null
let db: StudioDatabase | null = null
let attachmentStore: AttachmentStore | null = null

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

function resolveAppIcon(): string | undefined {
  const candidates = [
    join(app.getAppPath(), 'build', 'icon.png'),
    join(process.resourcesPath, 'build', 'icon.png'),
    join(__dirname, '../../build/icon.png')
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return undefined
}

function createMainWindow(): void {
  const iconPath = resolveAppIcon()

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 880,
    minWidth: 1024,
    minHeight: 660,
    title: 'Studio Planner — 团队项目排期工具',
    backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
    show: false,
    icon: iconPath ? nativeImage.createFromPath(iconPath) : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })

  if (app.isPackaged) {
    Menu.setApplicationMenu(null)
  }

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  if (!gotLock) return
  registerUpdater(() => mainWindow)

  const userDataDir = app.getPath('userData')
  const dbPath = join(userDataDir, 'studio-planner.sqlite')
  const attachmentsDir = join(userDataDir, 'attachments')

  attachmentStore = new AttachmentStore(attachmentsDir)
  db = new StudioDatabase(dbPath, attachmentsDir)

  // Serve strictly validated single-segment filenames (and fast cached thumbnails) from local attachments dir
  protocol.handle('sp-media', (request) => {
    try {
      const url = new URL(request.url)
      const cleaned = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      let safePath: string | null = null
      if (cleaned.startsWith('thumb/')) {
        const filename = cleaned.slice('thumb/'.length)
        safePath = attachmentStore?.resolveOrCreateThumbPath(filename) ?? null
      } else {
        safePath = attachmentStore?.resolveSafePath(cleaned) ?? null
      }
      if (!safePath) {
        return new Response('Not Found', { status: 404 })
      }
      return net.fetch(pathToFileURL(safePath).toString())
    } catch {
      return new Response('Bad Request', { status: 400 })
    }
  })

  registerIpcHandlers(db, attachmentStore, () => mainWindow)
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  if (db) {
    try {
      db.close()
    } catch {
      // Ignore close errors on exit
    }
    db = null
  }
})
