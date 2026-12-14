export const MINUTES_STEP = 30
export const DEFAULT_DAILY_CAPACITY_MINUTES = 480 // 8h
export const DEFAULT_WORKDAYS: number[] = [1, 2, 3, 4, 5] // 周一至周五

export const PROJECT_STATUS_OPTIONS = [
  '等待启动',
  '插画绘制中',
  '建模中',
  '模型R1送审中',
  '模型R2修改中',
  '模型已完成',
  '已发红蜡',
  '色板R1送审中',
  'IP签约中',
  '暂停'
] as const

export const PROJECT_GRADE_OPTIONS = ['SS', 'S', 'A', 'B', 'C'] as const

export interface ProjectImage {
  id: string
  filename: string // single-segment filename in userData/attachments/
  originalName: string
  caption: string
  createdAt: string
}

export interface ProjectMilestone {
  id: string
  label: string
  date: string // YYYY-MM-DD
}

export const SKU_HOURS_PRESETS = [
  { label: '雕像化/手办', hours: 40 },
  { label: '长型体/搪胶毛绒', hours: 32 },
  { label: '可爱捏/Q版', hours: 24 },
  { label: '萌粒/小配件', hours: 16 }
] as const

export const STAGE_NOTE_PRESETS = [
  '模型R1反馈修改',
  '模型R2反馈修改',
  '一稿建模',
  '拆件精修',
  '红蜡前核查'
] as const

export interface Person {
  id: string
  name: string
  dailyCapacityMinutes: number
  createdAt: string
  updatedAt: string
}

export interface Project {
  markers?: TimelineMarker[]
  items?: FigureSku[]
  id: string
  name: string
  ownerId: string
  plannedMinutes: number // 0 means 待定 (unscheduled backlog)
  startDate: string // YYYY-MM-DD or ''
  endDate: string // YYYY-MM-DD or ''
  color: string
  notes: string
  // Studio metadata fields (all optional, default '')
  code: string
  status: string
  grade: string
  ip: string
  sku: string
  skuCount: number // e.g. 9 for "8+1", 0 if unset
  hoursPerSku: number // e.g. 40, 0 if unset
  deadlineDate: string // YYYY-MM-DD or '' (hard target deadline)
  milestones: ProjectMilestone[]
  projectType: string
  priority: string
  launchMonth: string
  redWaxDate: string
  cargoDate: string
  illustrator: string
  projectManager: string
  licensor: string
  modelGroup: string
  images: ProjectImage[]
  createdAt: string
  updatedAt: string
}

export interface Allocation {
  id: string
  projectId: string
  personId: string
  date: string // YYYY-MM-DD
  minutes: number // integer > 0, multiple of 30
  segmentId?: string // Set only on independent clips cut out of a stage
  note?: string // optional stage note on timeline bar, e.g. "模型R1反馈修改"
  tentative?: boolean // tentative / estimated placeholder (shown in grey dashed style)
}

export interface AppSettings {
  showOverload: boolean
  workdays: number[] // ISO weekdays 1..7
  defaultDailyCapacityMinutes: number
}

export const MARKER_COLORS = ['#f97316', '#ec456a', '#8b5cf6', '#3b82f6', '#0d9488', '#65a30d'] as const
export interface TimelineMarker {
  date: string
  note: string
  color: string
  version: string
}
export interface MarkerCommand {
  kind: 'marker'
  projectId: string
  date: string
  expectedVersion: string | null
  value: Pick<TimelineMarker, 'color' | 'note'> | null
}

export interface WorkspaceSnapshot {
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  settings: AppSettings
  meta: {
    timelineTools?: boolean
    revision?: string
    activity?: Activity[]
    profile?: string
    cachedAt?: string
    backupError?: string
    mode?: 'host' | 'member' | 'local'
    dbPath: string
    attachmentsDir: string
    appVersion: string
    today: string
  }
}

export interface DraftAllocation {
  personId?: string // defaults to project.ownerId when omitted
  date: string // YYYY-MM-DD
  minutes: number // integer >= 0, multiple of 30
  note?: string
  segmentId?: string
  tentative?: boolean
}

export interface SaveProjectPayload {
  items?: FigureSku[]
  expectedUpdatedAt?: string
  id?: string
  name: string
  ownerId: string
  plannedMinutes: number
  startDate: string
  endDate: string
  color: string
  notes: string
  code?: string
  status?: string
  grade?: string
  ip?: string
  sku?: string
  skuCount?: number
  hoursPerSku?: number
  deadlineDate?: string
  milestones?: ProjectMilestone[]
  projectType?: string
  priority?: string
  launchMonth?: string
  redWaxDate?: string
  cargoDate?: string
  illustrator?: string
  projectManager?: string
  licensor?: string
  modelGroup?: string
  images?: ProjectImage[]
  allocations: DraftAllocation[]
}

export interface SavePersonPayload {
  id?: string
  name: string
  dailyCapacityMinutes: number
}

export interface IpcResult<T = void> {
  ok: boolean
  data?: T
  error?: string
  code?: string
}

export type DayCellStatus = 'idle' | 'rest' | 'normal' | 'overload' | 'non_workday_conflict'

export interface PersonDayAllocationItem {
  allocationId: string
  projectId: string
  projectName: string
  projectColor: string
  minutes: number
}

export interface PersonDaySummary {
  personId: string
  date: string
  isWorkday: boolean
  capacityMinutes: number
  totalMinutes: number
  overMinutes: number
  status: DayCellStatus
  items: PersonDayAllocationItem[]
}

export interface DayConflictDetail {
  personId: string
  date: string
  isWorkday: boolean
  capacityMinutes: number
  otherProjectsMinutes: number
  thisProjectMinutes: number
  totalMinutes: number
  overMinutes: number
  kind: 'overload' | 'non_workday_conflict'
}

export interface ProjectValidationResult {
  valid: boolean
  blockingErrors: string[]
  outOfRangeDates: string[]
  scheduledMinutes: number
  unscheduledMinutes: number
  conflicts: DayConflictDetail[]
  ownerChanged: boolean
  previousOwnerId?: string
}

export interface GeneratedScheduleResult {
  allocations: DraftAllocation[]
  scheduledMinutes: number
  unscheduledMinutes: number
  insufficientCapacity: boolean
  workdayCount: number
}

export type TeamCommand =
  | { action: 'cache' | 'status' | 'stop' | 'leave' | 'resume' | 'forget' }
  | { action: 'host'; address: string }
  | { action: 'invite'; name: string }
  | { action: 'revoke'; id: string }
  | { action: 'join' | 'inspect'; invitation: string }
  | { action: 'cancelInvite' }

export interface TeamStatus {
  mode: 'host' | 'member' | 'local'
  addresses: string[]
  networks: { name:string; address:string; virtual:boolean }[]
  previousAddress?:string
  target?:string
  pending?:{name:string;expires:number;code:string}
  offline:boolean
  cacheAvailable:boolean
  address?: string
  name?: string
  remembered?: string
  invitation?: string
  members: Array<{ id: string; name: string; online: boolean }>
}

export interface ReviewRound {
  id: string
  stage: string
  sent: string
  feedback: string
  notes: string
  hours: number
  images: string[]
}
export interface FigureSku {
  id: string
  name: string
  ownerId: string
  hours: number
  status: string
  images: string[]
  rounds: ReviewRound[]
}
export interface Activity {
  id: number
  actor: string
  at: string
  summary: string
  ids: string[]
  restorable: boolean
}
export interface Presence {
  id: string
  name: string
  editing?: string
  view?: string
  x?: number
  y?: number
}
export type StudioEvent = {type:'changed'} | {type:'peers'; peers:Presence[]} | {type:'lost'}
export type WorkCommand =
  | MarkerCommand
  | { kind:'batch'; projects:SaveProjectPayload[] }
  | { kind:'undo'|'redo' }
  | { kind:'restore'; id:number; revision:string }
  | { kind:'backup'|'backups' }
  | { kind:'history'; before?:number }
export interface WorkResult {
  history?:Activity[]
  backups?:string[]
  path?:string
}
