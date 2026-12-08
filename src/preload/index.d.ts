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

export interface StudioApi {
  checkForUpdates: () => Promise<void>
  getSnapshot: () => Promise<IpcResult<WorkspaceSnapshot>>
  savePerson: (payload: SavePersonPayload) => Promise<IpcResult<Person>>
  deletePerson: (personId: string) => Promise<IpcResult<void>>
  saveProject: (payload: SaveProjectPayload) => Promise<IpcResult<Project>>
  deleteProject: (projectId: string) => Promise<IpcResult<void>>
  saveSettings: (settings: AppSettings) => Promise<IpcResult<AppSettings>>
  loadDemoData: () => Promise<IpcResult<WorkspaceSnapshot>>
  pickImages: () => Promise<IpcResult<ProjectImage[]>>
  saveImageDataUrl: (dataUrl: string, originalName?: string) => Promise<IpcResult<ProjectImage>>
  deleteImage: (filename: string) => Promise<IpcResult<void>>
}

declare global {
  interface Window {
    studioApi: StudioApi
  }
}
