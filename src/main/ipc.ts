import { Assistant } from './assistant'
import type { AiCommand } from '../shared/insights'
import { ledger } from './ledger'
import { basename, extname } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { projectInput } from './projectInput'
import { Workspace } from './workspace'
import type { TeamCommand } from '../shared/types'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import {
  AppSettings,
  IpcResult,
  Person,
  Project,
  ProjectImage,
  SavePersonPayload,
  WorkspaceSnapshot
} from '../shared/types'
import { AttachmentStore } from './attachments'
import { StudioDatabase } from './database'
import { loadDemoData } from './demoSeed'
import { aboutLinks } from '../shared/about'

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function wrapHandler<T>(fn: () => T): IpcResult<T> {
  try {
    return { ok: true, data: fn() }
  } catch (err) {
    const message = err instanceof Error ? err.message : '操作失败，请重试'
    return { ok: false, error: message }
  }
}

async function wrapAsyncHandler<T>(fn: () => Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (err) {
    const message = err instanceof Error ? err.message : '操作失败，请重试'
    return { ok: false, error: message }
  }
}

export function registerIpcHandlers(
  db: StudioDatabase,
  attachments: AttachmentStore,
  team: Workspace,
  getMainWindow: () => BrowserWindow | null
): void {
  ipcMain.on('studio:frame-theme', (event, dark: unknown) => {
    const win = getMainWindow()
    if (!win || win.isDestroyed() || typeof dark !== 'boolean' || event.sender !== win.webContents ||
        event.senderFrame !== event.sender.mainFrame) return
    win.setBackgroundColor(dark ? '#111827' : '#F3F5FB')
    if (process.platform === 'win32') {
      win.setTitleBarOverlay({
        color: dark ? '#1A2438' : '#FFFFFF', symbolColor: dark ? '#E4EBFC' : '#495473', height: 52
      })
    }
  })
  const assistant = new Assistant(() => {
    team.adminOnly()
    return db.getSnapshot(app.getVersion())
  })
  ipcMain.handle('studio:assistant', (event, cmd: AiCommand) => wrapAsyncHandler(async () => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame)
      throw Error('仅限主窗口使用助手')
    team.adminOnly()
    return assistant.run(cmd)
  }))
  ipcMain.handle('studio:aboutLink', (event, key: unknown) => wrapAsyncHandler(async () => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame)
      throw Error('仅限主窗口打开链接')
    if (key !== 'author' && key !== 'x' && key !== 'project' && key !== 'issues') throw Error('未知链接')
    await shell.openExternal(aboutLinks[key])
  }))
  ipcMain.handle('studio:work', (_event, cmd) => wrapAsyncHandler(() => team.work(cmd)))
  ipcMain.on('studio:move', (_event, p) => team.move(p))
  ipcMain.handle('team:command', (_event, cmd: TeamCommand) => wrapAsyncHandler(() => {
    if (['join', 'resume', 'cache'].includes(cmd.action)) assistant.agent.stop()
    return team.command(cmd)
  }))
  ipcMain.handle('workspace:getSnapshot', (_event, since?: string) =>
    wrapAsyncHandler(() => team.snapshot(since))
  )

  ipcMain.handle('person:save', (_event, raw: unknown): IpcResult<Person> => {
    return wrapHandler(() => {
      team.adminOnly()
      if (!isPlainObject(raw)) {
        throw new Error('人员参数格式无效')
      }
      const payload: SavePersonPayload = {
        id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
        name: typeof raw.name === 'string' ? raw.name : '',
        dailyCapacityMinutes: Number(raw.dailyCapacityMinutes)
      }
      return db.atomic(() => {
        const person = db.savePerson(payload)
        ledger(db).note((payload.id ? '修改成员 · ' : '新增成员 · ') + person.name)
        return person
      })
    })
  })

  ipcMain.handle('person:delete', (_event, rawId: unknown): IpcResult<void> => {
    return wrapHandler(() => {
      team.adminOnly()
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error('人员 ID 无效')
      }
      db.atomic(() => {
        const name = db.listPeople().find((p) => p.id === rawId)?.name
        db.deletePerson(rawId)
        ledger(db).note('删除成员 · ' + name)
      })
    })
  })

  ipcMain.handle('project:save', (_event, raw: unknown) => {
    return wrapAsyncHandler<Project>(async () => {
      team.writable()
      if (team.client) return team.client.save(raw)
      const payload = projectInput(raw, attachments)
      return ledger(db).save([payload])[0]
    })
  })

  ipcMain.handle('project:delete', (_event, rawId: unknown, expected: string) => {
    return wrapAsyncHandler<void>(async () => {
      team.writable()
      if (typeof expected !== 'string') throw new Error('缺少项目版本')
      if (team.client) return team.client.call('/delete', { id: rawId, expected })
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error('项目 ID 无效')
      }
      ledger(db).delete(rawId, expected)
    })
  })

  ipcMain.handle('settings:save', (_event, raw: unknown): IpcResult<AppSettings> => {
    return wrapHandler(() => {
      team.adminOnly()
      if (!isPlainObject(raw)) {
        throw new Error('设置参数格式无效')
      }
      const workdays = Array.isArray(raw.workdays) ? raw.workdays.map(Number) : []
      const defaultDailyCapacityMinutes = Number(raw.defaultDailyCapacityMinutes)
      const showOverload =
        typeof raw.showOverload === 'boolean' ? raw.showOverload : db.getSettings().showOverload
      return db.atomic(() => {
        const result = db.saveSettings({ workdays, defaultDailyCapacityMinutes, showOverload })
        ledger(db).note('修改工作日及容量设置')
        return result
      })
    })
  })

  ipcMain.handle('demo:load', (): IpcResult<WorkspaceSnapshot> => {
    return wrapHandler(() => {
      team.adminOnly()
      db.atomic(() => {
        loadDemoData(db)
        ledger(db).note('导入示例数据')
      })
      return db.getSnapshot(app.getVersion())
    })
  })

  ipcMain.handle('attachment:pickImages', async (): Promise<IpcResult<ProjectImage[]>> => {
    return wrapAsyncHandler(async () => {
      team.writable()
      const win = getMainWindow()
      const opts: Electron.OpenDialogOptions = {
        title: '选择项目参考图 / 模型图',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
      }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (res.canceled || res.filePaths.length === 0) {
        return []
      }
      const client = team.client
      if (client) {
        const images: ProjectImage[] = []
        try {
          for (const fp of res.filePaths.slice(0, 10)) {
            const ext = extname(fp).slice(1).toLowerCase()
            if ((await stat(fp)).size > 20 * 1024 * 1024) throw new Error('单张图片不能超过 20MB')
            const data = (await readFile(fp)).toString('base64')
            images.push(await client.upload('data:image/' + ext + ';base64,' + data, basename(fp)))
          }
          return images
        } catch (e) {
          await Promise.allSettled(images.map((img) => client.call('/discard', img)))
          throw e
        }
      }
      return res.filePaths.slice(0, 10).map((fp) => attachments.importFromFilePath(fp))
    })
  })

  ipcMain.handle('attachment:saveDataUrl', (_event, raw: unknown) => {
    return wrapAsyncHandler<ProjectImage>(async () => {
      team.writable()
      if (!isPlainObject(raw) || typeof raw.dataUrl !== 'string') {
        throw new Error('图片数据无效')
      }
      const name = typeof raw.originalName === 'string' ? raw.originalName : '粘贴截图.png'
      if (team.client) return team.client.upload(raw.dataUrl, name)
      return attachments.saveFromDataUrl(raw.dataUrl, name)
    })
  })

  ipcMain.handle('attachment:delete', (_event, filename: unknown) => {
    return wrapAsyncHandler<void>(async () => {
      team.writable()
      if (team.client) return team.client.call('/discard', { filename })
      if (typeof filename !== 'string' || !attachments.isSafeFilename(filename)) {
        throw new Error('附件文件名无效')
      }
      if (!db.listProjects().some((p) => p.images.some((i) => i.filename === filename)))
        attachments.removeFile(filename)
    })
  })
}
