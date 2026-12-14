import {
  enumerateDatesInclusive,
  isDateInRange,
  isValidDateStr,
  isWorkday
} from './dateUtils'
import {
  Allocation,
  DayCellStatus,
  DayConflictDetail,
  DraftAllocation,
  GeneratedScheduleResult,
  MINUTES_STEP,
  Person,
  PersonDayAllocationItem,
  PersonDaySummary,
  Project,
  ProjectValidationResult,
  SaveProjectPayload
} from './types'

export function isValidStepMinutes(minutes: number, allowZero = false): boolean {
  if (!Number.isInteger(minutes)) return false
  if (allowZero ? minutes < 0 : minutes <= 0) return false
  return minutes % MINUTES_STEP === 0
}

export function hoursToMinutes(hours: number): number | null {
  if (!Number.isFinite(hours)) return null
  const mins = Math.round(hours * 60)
  if (Math.abs(hours * 60 - mins) > 1e-6) return null
  if (mins % MINUTES_STEP !== 0) return null
  return mins
}

export function minutesToHours(minutes: number): number {
  return minutes / 60
}

export function formatHours(minutes: number): string {
  const hours = minutes / 60
  if (Number.isInteger(hours)) return String(hours)
  return hours.toFixed(1).replace(/\.0$/, '')
}

export function formatHoursWithUnit(minutes: number): string {
  return `${formatHours(minutes)}h`
}

export function sortDraftAllocations(
  allocations: readonly DraftAllocation[],
  fallbackPersonId?: string
): Array<{
  personId: string
  date: string
  minutes: number
  note: string
  tentative: boolean
  segmentId?: string
}> {
  return allocations
    .filter((a) => a.minutes > 0)
    .map((a) => ({
      personId: a.personId || fallbackPersonId || '',
      date: a.date,
      minutes: a.minutes,
      note: (a.note ?? '').trim(),
      tentative: Boolean(a.tentative),
      ...(a.segmentId ? { segmentId: a.segmentId } : {})
    }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0
    })
}

export function computeProjectHoursSummary(
  plannedMinutes: number,
  allocations: readonly { minutes: number }[]
): { plannedMinutes: number; scheduledMinutes: number; unscheduledMinutes: number } {
  const scheduledMinutes = allocations.reduce((sum, item) => sum + item.minutes, 0)
  const unscheduledMinutes = Math.max(0, plannedMinutes - scheduledMinutes)
  return {
    plannedMinutes,
    scheduledMinutes,
    unscheduledMinutes
  }
}

/**
 * Earliest-first schedule generation by remaining personal workday capacity.
 * - Supports generating for a specific `ownerId` (or participant) while excluding
 *   `editingProjectId`'s old allocations for that person.
 * - Never modifies other projects, never exceeds capacity, never schedules on non-workdays,
 *   never extends past `endDate`.
 */
export function generateProjectSchedule(params: {
  ownerId: string
  plannedMinutes: number
  startDate: string
  endDate: string
  editingProjectId?: string | null
  personDailyCapacityMinutes: number
  workdays: readonly number[]
  existingAllocations: readonly Allocation[]
}): GeneratedScheduleResult {
  const {
    ownerId,
    plannedMinutes,
    startDate,
    endDate,
    editingProjectId,
    personDailyCapacityMinutes,
    workdays,
    existingAllocations
  } = params

  if (
    !isValidDateStr(startDate) ||
    !isValidDateStr(endDate) ||
    startDate > endDate ||
    !isValidStepMinutes(plannedMinutes, false)
  ) {
    return {
      allocations: [],
      scheduledMinutes: 0,
      unscheduledMinutes: Math.max(0, plannedMinutes),
      insufficientCapacity: plannedMinutes > 0,
      workdayCount: 0
    }
  }

  const occupiedByDate = new Map<string, number>()
  for (const alloc of existingAllocations) {
    if (alloc.personId !== ownerId) continue
    if (editingProjectId && alloc.projectId === editingProjectId) continue
    occupiedByDate.set(alloc.date, (occupiedByDate.get(alloc.date) ?? 0) + alloc.minutes)
  }

  const allDates = enumerateDatesInclusive(startDate, endDate)
  let remaining = plannedMinutes
  let workdayCount = 0
  const result: DraftAllocation[] = []

  for (const date of allDates) {
    if (!isWorkday(date, workdays)) continue
    workdayCount += 1
    if (remaining <= 0) continue

    const used = occupiedByDate.get(date) ?? 0
    const freeRaw = Math.max(0, personDailyCapacityMinutes - used)
    const freeAligned = Math.floor(freeRaw / MINUTES_STEP) * MINUTES_STEP
    if (freeAligned <= 0) continue

    const assign = Math.min(remaining, freeAligned)
    if (assign > 0) {
      result.push({ personId: ownerId, date, minutes: assign })
      remaining -= assign
    }
  }

  const scheduledMinutes = plannedMinutes - remaining
  return {
    allocations: result,
    scheduledMinutes,
    unscheduledMinutes: remaining,
    insufficientCapacity: remaining > 0,
    workdayCount
  }
}

/**
 * Validate a project draft (supporting multi-person participation) before saving,
 * and compute all per-person daily capacity / non-workday conflicts.
 */
export function validateProjectDraft(params: {
  payload: SaveProjectPayload
  people: readonly Person[]
  existingProjects: readonly Project[]
  existingAllocations: readonly Allocation[]
  workdays: readonly number[]
}): ProjectValidationResult {
  const { payload, people, existingProjects, existingAllocations, workdays } = params
  const blockingErrors: string[] = []
  const outOfRangeDates: string[] = []
  const conflicts: DayConflictDetail[] = []

  const peopleById = new Map(people.map((p) => [p.id, p]))
  const existingProject = payload.id
    ? existingProjects.find((p) => p.id === payload.id)
    : undefined

  const trimmedName = (payload.name ?? '').trim()
  if (!trimmedName) {
    blockingErrors.push('项目名称不能为空')
  }

  const owner = peopleById.get(payload.ownerId)
  if (!owner) {
    blockingErrors.push('请选择有效的项目负责人')
  }

  const rawAllocs = payload.allocations ?? []
  const hasAnyPositiveAlloc = rawAllocs.some((a) => Number.isFinite(a.minutes) && a.minutes > 0)

  const plannedIsUnset = payload.plannedMinutes === 0
  if (plannedIsUnset) {
    if (hasAnyPositiveAlloc) {
      blockingErrors.push('已有每日分配时，计划总工时必须大于 0（0.5 小时步长）')
    }
  } else if (!isValidStepMinutes(payload.plannedMinutes, false)) {
    blockingErrors.push('计划总工时必须大于 0（或无排期时留空），且为 0.5 小时的整数倍')
  }

  const startEmpty = (payload.startDate ?? '') === ''
  const endEmpty = (payload.endDate ?? '') === ''
  const datesUnset = startEmpty && endEmpty
  const startValid = !startEmpty && isValidDateStr(payload.startDate)
  const endValid = !endEmpty && isValidDateStr(payload.endDate)

  if (datesUnset) {
    if (hasAnyPositiveAlloc) {
      blockingErrors.push('已有每日分配时，必须填写排期开始日期和结束日期')
    }
  } else if (startEmpty !== endEmpty) {
    blockingErrors.push('排期开始日期和结束日期需同时填写，或同时留空（待定）')
  } else {
    if (!startValid) {
      blockingErrors.push('排期开始日期格式非法')
    }
    if (!endValid) {
      blockingErrors.push('排期结束日期格式非法')
    }
    if (startValid && endValid && payload.endDate < payload.startDate) {
      blockingErrors.push('排期结束日期不能早于开始日期')
    }
  }

  const seenKeys = new Set<string>()
  let scheduledMinutes = 0
  const activeAllocations: Array<{ personId: string; date: string; minutes: number }> = []

  for (const item of rawAllocs) {
    const pid = item.personId || payload.ownerId
    if (!peopleById.has(pid)) {
      blockingErrors.push(`分配记录包含无效成员 ID：${pid || '空'}`)
      continue
    }
    if (!isValidDateStr(item.date)) {
      blockingErrors.push(`存在非法分配日期：${String(item.date)}`)
      continue
    }
    const key = `${pid}|${item.date}`
    if (seenKeys.has(key)) {
      const pName = peopleById.get(pid)?.name ?? pid
      blockingErrors.push(`${pName} 在 ${item.date} 存在重复的分配记录，请合并为一条`)
      continue
    }
    seenKeys.add(key)

    if (!isValidStepMinutes(item.minutes, true)) {
      blockingErrors.push(`日期 ${item.date} 的分配工时必须为非负数且符合 0.5 小时步长`)
      continue
    }

    if (item.minutes === 0) continue

    if (startValid && endValid && !isDateInRange(item.date, payload.startDate, payload.endDate)) {
      if (!outOfRangeDates.includes(item.date)) {
        outOfRangeDates.push(item.date)
      }
    }

    scheduledMinutes += item.minutes
    activeAllocations.push({ personId: pid, date: item.date, minutes: item.minutes })
  }

  if (outOfRangeDates.length > 0) {
    blockingErrors.push(
      `以下已分配日期超出项目起止范围（${payload.startDate} 至 ${payload.endDate}）：${outOfRangeDates.join('、')}。请先手动调整/移除，或点击“重新生成排期”后再保存。`
    )
  }

  if (
    isValidStepMinutes(payload.plannedMinutes, false) &&
    scheduledMinutes > payload.plannedMinutes
  ) {
    blockingErrors.push(
      `本项目已排工时（${formatHoursWithUnit(scheduledMinutes)}）超过计划总工时（${formatHoursWithUnit(payload.plannedMinutes)}），请先调小每日分配或调大计划总工时后再保存。`
    )
  }

  // Evaluate daily capacity conflicts across ALL participating people
  const otherOccupiedByKey = new Map<string, number>()
  for (const alloc of existingAllocations) {
    if (payload.id && alloc.projectId === payload.id) continue
    const key = `${alloc.personId}|${alloc.date}`
    otherOccupiedByKey.set(key, (otherOccupiedByKey.get(key) ?? 0) + alloc.minutes)
  }

  for (const item of sortDraftAllocations(activeAllocations)) {
    const person = peopleById.get(item.personId)
    if (!person) continue
    const workday = isWorkday(item.date, workdays)
    const capacityMinutes = workday ? person.dailyCapacityMinutes : 0
    const otherProjectsMinutes = otherOccupiedByKey.get(`${person.id}|${item.date}`) ?? 0
    const totalMinutes = otherProjectsMinutes + item.minutes
    const overMinutes = Math.max(0, totalMinutes - capacityMinutes)

    if (!workday && item.minutes > 0) {
      conflicts.push({
        personId: person.id,
        date: item.date,
        isWorkday: false,
        capacityMinutes: 0,
        otherProjectsMinutes,
        thisProjectMinutes: item.minutes,
        totalMinutes,
        overMinutes: totalMinutes,
        kind: 'non_workday_conflict'
      })
    } else if (overMinutes > 0) {
      conflicts.push({
        personId: person.id,
        date: item.date,
        isWorkday: true,
        capacityMinutes,
        otherProjectsMinutes,
        thisProjectMinutes: item.minutes,
        totalMinutes,
        overMinutes,
        kind: 'overload'
      })
    }
  }

  const unscheduledMinutes = Math.max(0, payload.plannedMinutes - scheduledMinutes)
  const ownerChanged = Boolean(existingProject && existingProject.ownerId !== payload.ownerId)

  return {
    valid: blockingErrors.length === 0,
    blockingErrors,
    outOfRangeDates,
    scheduledMinutes,
    unscheduledMinutes,
    conflicts,
    ownerChanged,
    previousOwnerId: existingProject?.ownerId
  }
}

export function computePersonDaySummary(params: {
  person: Person
  date: string
  workdays: readonly number[]
  allocations: readonly Allocation[]
  projectsById: ReadonlyMap<string, Project>
  filterProjectId?: string | null
}): PersonDaySummary {
  const { person, date, workdays, allocations, projectsById, filterProjectId } = params
  const workday = isWorkday(date, workdays)
  const capacityMinutes = workday ? person.dailyCapacityMinutes : 0

  let totalMinutesAllProjects = 0
  const items: PersonDayAllocationItem[] = []

  for (const alloc of allocations) {
    if (alloc.personId !== person.id || alloc.date !== date || alloc.minutes <= 0) continue
    const project = projectsById.get(alloc.projectId)
    if (!project) continue
    totalMinutesAllProjects += alloc.minutes
    if (filterProjectId && project.id !== filterProjectId) continue
    items.push({
      allocationId: alloc.id,
      projectId: project.id,
      projectName: project.name,
      projectColor: project.color,
      minutes: alloc.minutes
    })
  }

  items.sort((a, b) => a.projectName.localeCompare(b.projectName, 'zh-CN'))

  const overMinutes = Math.max(0, totalMinutesAllProjects - capacityMinutes)
  let status: DayCellStatus
  if (!workday) {
    status = totalMinutesAllProjects > 0 ? 'non_workday_conflict' : 'rest'
  } else if (totalMinutesAllProjects === 0) {
    status = 'idle'
  } else if (totalMinutesAllProjects > capacityMinutes) {
    status = 'overload'
  } else {
    status = 'normal'
  }

  return {
    personId: person.id,
    date,
    isWorkday: workday,
    capacityMinutes,
    totalMinutes: totalMinutesAllProjects,
    overMinutes,
    status,
    items
  }
}
