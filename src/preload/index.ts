import type { AboutLink } from '../shared/about'
import type { AiCommand, AiResult } from '../shared/insights'
import { contextBridge, ipcRenderer } from 'electron'
import type {
  StudioEvent,
  Presence,
  WorkCommand,
  WorkResult,
  TeamCommand,
  TeamStatus,
  AppSettings,
  IpcResult,
  Person,
  Project,
  ProjectImage,
  SavePersonPayload,
  SaveProjectPayload,
  WorkspaceSnapshot
} from '../shared/types'

const studioApi = {
  setFrameTheme: (dark: boolean) => ipcRenderer.send('studio:frame-theme', dark),
  assistant: (cmd: AiCommand): Promise<IpcResult<AiResult>> => ipcRenderer.invoke('studio:assistant', cmd),
  work: (cmd: WorkCommand): Promise<IpcResult<WorkResult>> => ipcRenderer.invoke('studio:work', cmd),
  move: (p: Partial<Presence>) => ipcRenderer.send('studio:move', p),
  subscribe: (fn: (event: StudioEvent) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, event: StudioEvent) => fn(event)
    ipcRenderer.on('studio:event', listener)
    return () => {
      ipcRenderer.removeListener('studio:event', listener)
    }
  },
  openAboutLink: (key: AboutLink): Promise<IpcResult<void>> => ipcRenderer.invoke('studio:aboutLink', key),
  checkForUpdates: (): Promise<void> => ipcRenderer.invoke('updates:check'),
  team: (cmd: TeamCommand): Promise<IpcResult<TeamStatus>> => ipcRenderer.invoke('team:command', cmd),
  getSnapshot: (since?: string): Promise<IpcResult<WorkspaceSnapshot | null>> =>
    ipcRenderer.invoke('workspace:getSnapshot', since),

  savePerson: (payload: SavePersonPayload): Promise<IpcResult<Person>> =>
    ipcRenderer.invoke('person:save', payload),

  deletePerson: (personId: string): Promise<IpcResult<void>> =>
    ipcRenderer.invoke('person:delete', personId),

  saveProject: (payload: SaveProjectPayload): Promise<IpcResult<Project>> =>
    ipcRenderer.invoke('project:save', payload),

  deleteProject: (projectId: string, expected: string): Promise<IpcResult<void>> =>
    ipcRenderer.invoke('project:delete', projectId, expected),

  saveSettings: (settings: AppSettings): Promise<IpcResult<AppSettings>> =>
    ipcRenderer.invoke('settings:save', settings),

  loadDemoData: (): Promise<IpcResult<WorkspaceSnapshot>> => ipcRenderer.invoke('demo:load'),

  pickImages: (): Promise<IpcResult<ProjectImage[]>> => ipcRenderer.invoke('attachment:pickImages'),

  saveImageDataUrl: (dataUrl: string, originalName?: string): Promise<IpcResult<ProjectImage>> =>
    ipcRenderer.invoke('attachment:saveDataUrl', { dataUrl, originalName }),

  deleteImage: (filename: string): Promise<IpcResult<void>> =>
    ipcRenderer.invoke('attachment:delete', filename)
}

contextBridge.exposeInMainWorld('studioApi', studioApi)
