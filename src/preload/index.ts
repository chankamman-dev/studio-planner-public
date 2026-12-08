import { contextBridge, ipcRenderer } from 'electron'
import type {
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
  checkForUpdates: (): Promise<void> => ipcRenderer.invoke('updates:check'),
  getSnapshot: (): Promise<IpcResult<WorkspaceSnapshot>> =>
    ipcRenderer.invoke('workspace:getSnapshot'),

  savePerson: (payload: SavePersonPayload): Promise<IpcResult<Person>> =>
    ipcRenderer.invoke('person:save', payload),

  deletePerson: (personId: string): Promise<IpcResult<void>> =>
    ipcRenderer.invoke('person:delete', personId),

  saveProject: (payload: SaveProjectPayload): Promise<IpcResult<Project>> =>
    ipcRenderer.invoke('project:save', payload),

  deleteProject: (projectId: string): Promise<IpcResult<void>> =>
    ipcRenderer.invoke('project:delete', projectId),

  saveSettings: (settings: AppSettings): Promise<IpcResult<AppSettings>> =>
    ipcRenderer.invoke('settings:save', settings),

  loadDemoData: (): Promise<IpcResult<WorkspaceSnapshot>> =>
    ipcRenderer.invoke('demo:load'),

  pickImages: (): Promise<IpcResult<ProjectImage[]>> =>
    ipcRenderer.invoke('attachment:pickImages'),

  saveImageDataUrl: (dataUrl: string, originalName?: string): Promise<IpcResult<ProjectImage>> =>
    ipcRenderer.invoke('attachment:saveDataUrl', { dataUrl, originalName }),

  deleteImage: (filename: string): Promise<IpcResult<void>> =>
    ipcRenderer.invoke('attachment:delete', filename)
}

contextBridge.exposeInMainWorld('studioApi', studioApi)
