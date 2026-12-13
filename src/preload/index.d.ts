import type { AboutLink } from '../shared/about'
import type { AiCommand, AiResult } from '../shared/insights'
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

export interface StudioApi {
  setFrameTheme: (dark: boolean) => void
  assistant: (cmd: AiCommand) => Promise<IpcResult<AiResult>>
  work: (cmd: WorkCommand) => Promise<IpcResult<WorkResult>>
  move: (p: Partial<Presence>) => void
  subscribe: (fn: (event: StudioEvent) => void) => () => void
  openAboutLink: (key: AboutLink) => Promise<IpcResult<void>>
  checkForUpdates: () => Promise<void>
  team: (cmd: TeamCommand) => Promise<IpcResult<TeamStatus>>
  getSnapshot: (since?: string) => Promise<IpcResult<WorkspaceSnapshot | null>>
  savePerson: (payload: SavePersonPayload) => Promise<IpcResult<Person>>
  deletePerson: (personId: string) => Promise<IpcResult<void>>
  saveProject: (payload: SaveProjectPayload) => Promise<IpcResult<Project>>
  deleteProject: (projectId: string, expected: string) => Promise<IpcResult<void>>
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
