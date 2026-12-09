import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import {
  AppSettings,
  IpcResult,
  Person,
  Project,
  ProjectImage,
  ProjectMilestone,
  SavePersonPayload,
  SaveProjectPayload,
  WorkspaceSnapshot
} from '../shared/types'
import { AttachmentStore } from './attachments'
import { StudioDatabase } from './database'
import { loadDemoData } from './demoSeed'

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

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

export function registerIpcHandlers(
  db: StudioDatabase,
  attachments: AttachmentStore,
  getMainWindow: () => BrowserWindow | null
): void {
  ipcMain.handle('workspace:getSnapshot', (): IpcResult<WorkspaceSnapshot> => {
    return wrapHandler(() => db.getSnapshot(app.getVersion()))
  })

  ipcMain.handle('person:save', (_event, raw: unknown): IpcResult<Person> => {
    return wrapHandler(() => {
      if (!isPlainObject(raw)) {
        throw new Error('人员参数格式无效')
      }
      const payload: SavePersonPayload = {
        id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
        name: typeof raw.name === 'string' ? raw.name : '',
        dailyCapacityMinutes: Number(raw.dailyCapacityMinutes)
      }
      return db.savePerson(payload)
    })
  })

  ipcMain.handle('person:delete', (_event, rawId: unknown): IpcResult<void> => {
    return wrapHandler(() => {
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error('人员 ID 无效')
      }
      db.deletePerson(rawId)
    })
  })

  ipcMain.handle('project:save', (_event, raw: unknown): IpcResult<Project> => {
    return wrapHandler(() => {
      if (!isPlainObject(raw)) {
        throw new Error('项目参数格式无效')
      }
      const rawAllocs = Array.isArray(raw.allocations) ? raw.allocations : []
      const allocations = rawAllocs.map((item) => {
        if (!isPlainObject(item)) {
          throw new Error('每日分配参数格式无效')
        }
        return {
          personId: typeof item.personId === 'string' && item.personId ? item.personId : undefined,
          date: typeof item.date === 'string' ? item.date : '',
          minutes: Number(item.minutes),
          note: typeof item.note === 'string' ? item.note : undefined,
          tentative: Boolean(item.tentative)
        }
      })

      let images: ProjectImage[] | undefined
      if (Array.isArray(raw.images)) {
        images = raw.images
          .filter(isPlainObject)
          .filter(
            (img) =>
              typeof img.id === 'string' &&
              typeof img.filename === 'string' &&
              attachments.isSafeFilename(img.filename)
          )
          .map((img) => ({
            id: img.id as string,
            filename: img.filename as string,
            originalName: typeof img.originalName === 'string' ? img.originalName : '',
            caption: typeof img.caption === 'string' ? img.caption : '',
            createdAt: typeof img.createdAt === 'string' ? img.createdAt : ''
          }))
      }

      let milestones: ProjectMilestone[] | undefined
      if (Array.isArray(raw.milestones)) {
        milestones = raw.milestones
          .filter(isPlainObject)
          .filter(
            (m) =>
              typeof m.id === 'string' &&
              typeof m.label === 'string' &&
              typeof m.date === 'string'
          )
          .map((m) => ({
            id: m.id as string,
            label: m.label as string,
            date: m.date as string
          }))
      }

      const payload: SaveProjectPayload = {
        id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
        name: typeof raw.name === 'string' ? raw.name : '',
        ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
        plannedMinutes: Number(raw.plannedMinutes),
        startDate: typeof raw.startDate === 'string' ? raw.startDate : '',
        endDate: typeof raw.endDate === 'string' ? raw.endDate : '',
        color: typeof raw.color === 'string' ? raw.color : '',
        notes: typeof raw.notes === 'string' ? raw.notes : '',
        code: optStr(raw.code),
        status: optStr(raw.status),
        grade: optStr(raw.grade),
        ip: optStr(raw.ip),
        sku: optStr(raw.sku),
        skuCount: typeof raw.skuCount === 'number' ? raw.skuCount : undefined,
        hoursPerSku: typeof raw.hoursPerSku === 'number' ? raw.hoursPerSku : undefined,
        deadlineDate: optStr(raw.deadlineDate),
        milestones,
        projectType: optStr(raw.projectType),
        priority: optStr(raw.priority),
        launchMonth: optStr(raw.launchMonth),
        redWaxDate: optStr(raw.redWaxDate),
        cargoDate: optStr(raw.cargoDate),
        illustrator: optStr(raw.illustrator),
        projectManager: optStr(raw.projectManager),
        licensor: optStr(raw.licensor),
        modelGroup: optStr(raw.modelGroup),
        images,
        allocations
      }
      return db.saveProject(payload)
    })
  })

  ipcMain.handle('project:delete', (_event, rawId: unknown): IpcResult<void> => {
    return wrapHandler(() => {
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error('项目 ID 无效')
      }
      const deletedImages = db.deleteProject(rawId)
      for (const img of deletedImages) {
        attachments.removeFile(img.filename)
      }
    })
  })

  ipcMain.handle('settings:save', (_event, raw: unknown): IpcResult<AppSettings> => {
    return wrapHandler(() => {
      if (!isPlainObject(raw)) {
        throw new Error('设置参数格式无效')
      }
      const workdays = Array.isArray(raw.workdays) ? raw.workdays.map(Number) : []
      const defaultDailyCapacityMinutes = Number(raw.defaultDailyCapacityMinutes)
      const showOverload = typeof raw.showOverload === 'boolean' ? raw.showOverload : db.getSettings().showOverload
      return db.saveSettings({ workdays, defaultDailyCapacityMinutes, showOverload })
    })
  })

  ipcMain.handle('demo:load', (): IpcResult<WorkspaceSnapshot> => {
    return wrapHandler(() => {
      loadDemoData(db)
      return db.getSnapshot(app.getVersion())
    })
  })

  ipcMain.handle('attachment:pickImages', async (): Promise<IpcResult<ProjectImage[]>> => {
    return wrapAsyncHandler(async () => {
      const win = getMainWindow()
      const opts: Electron.OpenDialogOptions = {
        title: '选择项目参考图 / 模型图',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }
        ]
      }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (res.canceled || res.filePaths.length === 0) {
        return []
      }
      return res.filePaths.slice(0, 10).map((fp) => attachments.importFromFilePath(fp))
    })
  })

  ipcMain.handle(
    'attachment:saveDataUrl',
    (_event, raw: unknown): IpcResult<ProjectImage> => {
      return wrapHandler(() => {
        if (!isPlainObject(raw) || typeof raw.dataUrl !== 'string') {
          throw new Error('图片数据无效')
        }
        const name = typeof raw.originalName === 'string' ? raw.originalName : '粘贴截图.png'
        return attachments.saveFromDataUrl(raw.dataUrl, name)
      })
    }
  )

  ipcMain.handle('attachment:delete', (_event, filename: unknown): IpcResult<void> => {
    return wrapHandler(() => {
      if (typeof filename !== 'string' || !attachments.isSafeFilename(filename)) {
        throw new Error('附件文件名无效')
      }
      attachments.removeFile(filename)
    })
  })
}
