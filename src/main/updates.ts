import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

export function registerUpdater(getWindow: () => BrowserWindow | null): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  let busy = false
  let downloadedVersion: string | undefined

  const check = async (manual: boolean): Promise<void> => {
    const window = getWindow()
    if (!window || window.isDestroyed()) return

    const tell = (message: string) => dialog.showMessageBox(window, { message, type: 'info' })
    if (!app.isPackaged || process.platform !== 'win32' || process.arch !== 'x64') {
      if (manual) await tell('请在 Windows x64 安装版中检查更新。')
      return
    }
    if (busy) {
      if (manual) await tell('正在检查或下载更新，请稍候。')
      return
    }

    busy = true
    let requestedDownload = false
    try {
      if (!downloadedVersion) {
        const result = await autoUpdater.checkForUpdates()
        if (!result?.isUpdateAvailable) {
          if (manual) await tell(`当前已是最新版本（v${app.getVersion()}）。`)
          return
        }
        const version = result.updateInfo.version
        const choice = await dialog.showMessageBox(window, {
          type: 'info', message: `发现 Studio Planner v${version}`,
          detail: '下载完成后可选择何时重启安装。',
          buttons: ['下载更新', '稍后'], defaultId: 0, cancelId: 1
        })
        if (choice.response !== 0) return
        requestedDownload = true
        let lastPercent = -1
        const report = ({ percent }: { percent: number }) => {
          const next = Math.floor(percent)
          if (next === lastPercent || window.isDestroyed()) return
          lastPercent = next
          window.setProgressBar(percent / 100)
        }
        window.setProgressBar(2)
        autoUpdater.on('download-progress', report)
        try {
          await autoUpdater.downloadUpdate()
          downloadedVersion = version
        } finally {
          autoUpdater.off('download-progress', report)
          if (!window.isDestroyed()) window.setProgressBar(-1)
        }
      }

      if (window.isDestroyed()) return
      const choice = await dialog.showMessageBox(window, {
        type: 'info', message: `v${downloadedVersion} 已下载`,
        detail: '请先保存正在编辑的项目，再重启安装。',
        buttons: ['稍后', '重启并安装'], defaultId: 0, cancelId: 0
      })
      if (choice.response === 1) autoUpdater.quitAndInstall(false, true)
    } catch {
      if ((manual || requestedDownload) && !window.isDestroyed()) await tell('暂时无法检查或下载更新，请稍后重试。')
    } finally {
      busy = false
    }
  }

  ipcMain.handle('updates:check', event => {
    if (event.sender === getWindow()?.webContents) return check(true)
  })
  app.once('browser-window-created', (_event, window) => {
    window.once('ready-to-show', () => {
      const timer = setTimeout(() => void check(false), 5000)
      window.once('closed', () => clearTimeout(timer))
    })
  })
}
