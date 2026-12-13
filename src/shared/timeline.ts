import {
  addDays,
  enumerateDatesInclusive,
  isValidDateStr,
  isWorkday,
  parseDateParts
} from './dateUtils'
import { generateProjectSchedule, sortDraftAllocations } from './scheduler'
import type { Allocation, DraftAllocation, Person, Project, SaveProjectPayload } from './types'

export function diffDays(startDate: string, endDate: string): number {
  const a = parseDateParts(startDate)
  const b = parseDateParts(endDate)
  const msA = Date.UTC(a.year, a.month - 1, a.day)
  const msB = Date.UTC(b.year, b.month - 1, b.day)
  return Math.round((msB - msA) / 86_400_000)
}

export function buildTimelineDates(startDate: string, totalDays: number): string[] {
  return Array.from({ length: totalDays }, (_, i) => addDays(startDate, i))
}

export interface TimelineBarSegment {
  key: string // `${projectId}::${personId}::${note}`
  project: Project
  personId: string
  note: string
  tentative: boolean
  startDate: string
  endDate: string
  totalMinutes: number
  dayCount: number
  laneIndex: number
  isMultiPerson: boolean
  participantCount: number
  allocations: Allocation[]
}

export interface PersonTimelineRowLayout {
  person: Person
  bars: TimelineBarSegment[]
  laneCount: number
}

/**
 * Computes non-overlapping Gantt bar lanes for each person.
 * A project with multiple participating members produces one bar on each participant's row!
 */
export function buildPersonTimelineLayout(params: {
  people: readonly Person[]
  projects: readonly Project[]
  allocations: readonly Allocation[]
  filterProjectId?: string | null
}): PersonTimelineRowLayout[] {
  const { people, projects, allocations, filterProjectId } = params
  const projectsById = new Map(projects.map((p) => [p.id, p]))

  // Count distinct participants per project
  const participantsByProject = new Map<string, Set<string>>()
  for (const a of allocations) {
    if (a.minutes <= 0) continue
    let set = participantsByProject.get(a.projectId)
    if (!set) {
      set = new Set<string>()
      participantsByProject.set(a.projectId, set)
    }
    set.add(a.personId)
  }

  // Group allocations by personId -> (projectId::note) so distinct stage notes show as distinct bars
  const byPersonGroup = new Map<string, Map<string, { projectId: string; note: string; allocs: Allocation[] }>>()
  for (const alloc of allocations) {
    if (alloc.minutes <= 0) continue
    if (filterProjectId && alloc.projectId !== filterProjectId) continue
    if (!projectsById.has(alloc.projectId)) continue
    let pMap = byPersonGroup.get(alloc.personId)
    if (!pMap) {
      pMap = new Map()
      byPersonGroup.set(alloc.personId, pMap)
    }
    const note = (alloc.note ?? '').trim()
    const gKey = `${alloc.projectId}::${note}`
    const existing = pMap.get(gKey)
    if (existing) {
      existing.allocs.push(alloc)
    } else {
      pMap.set(gKey, { projectId: alloc.projectId, note, allocs: [alloc] })
    }
  }

  return people.map((person) => {
    const pMap = byPersonGroup.get(person.id)
    const rawBars: Omit<TimelineBarSegment, 'laneIndex'>[] = []

    if (pMap) {
      for (const { projectId, note, allocs } of pMap.values()) {
        const project = projectsById.get(projectId)
        if (!project) continue
        const sorted = [...allocs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        const startDate = sorted[0].date
        const endDate = sorted[sorted.length - 1].date
        const totalMinutes = sorted.reduce((s, a) => s + a.minutes, 0)
        const participantCount = participantsByProject.get(projectId)?.size ?? 1
        rawBars.push({
          key: `${projectId}::${person.id}::${note}`,
          project,
          personId: person.id,
          note,
          tentative: sorted.length > 0 && sorted.every((a) => Boolean(a.tentative)),
          startDate,
          endDate,
          totalMinutes,
          dayCount: sorted.length,
          isMultiPerson: participantCount > 1,
          participantCount,
          allocations: sorted
        })
      }
    }

    // Sort by startDate asc, then longer spans first for clean Gantt packing
    rawBars.sort((a, b) => {
      if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1
      if (a.endDate !== b.endDate) return a.endDate > b.endDate ? -1 : 1
      return a.project.name.localeCompare(b.project.name, 'zh-CN')
    })

    // Greedy interval packing into non-overlapping lanes
    const laneEndDates: string[] = []
    const bars: TimelineBarSegment[] = rawBars.map((bar) => {
      let assignedLane = -1
      for (let i = 0; i < laneEndDates.length; i++) {
        if (bar.startDate > laneEndDates[i]) {
          assignedLane = i
          laneEndDates[i] = bar.endDate
          break
        }
      }
      if (assignedLane === -1) {
        assignedLane = laneEndDates.length
        laneEndDates.push(bar.endDate)
      }
      return { ...bar, laneIndex: assignedLane }
    })

    return {
      person,
      bars,
      laneCount: Math.max(1, laneEndDates.length)
    }
  })
}

export function uniqueNote(note: string, siblings: readonly { note?: string }[]): string {
  const base = note.trim().slice(0, 60)
  const names = new Set(siblings.map(a => (a.note ?? '').trim()))
  if (!names.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const next = (base || '阶段').slice(0, 60 - suffix.length) + suffix
    if (!names.has(next)) return next
  }
}

export function scheduleNewStage(person: Person, start: string, minutes: number, note: string,
  previous: readonly { personId?: string; date: string; note?: string }[],
  others: readonly Allocation[], workdays: readonly number[], tentative = false): DraftAllocation[] {
  const prior = previous.filter(a => a.personId === person.id)
  const stage = uniqueNote(note, prior)
  // One project/person/date is one database row, including partially booked days.
  const reserved = prior.map(a => ({ id: '', projectId: '', personId: person.id,
    date: a.date, minutes: person.dailyCapacityMinutes }))
  // Allow one extra workday per occupied date, even for long-running parallel projects.
  const busy = new Set([...others, ...reserved].filter(a => a.personId === person.id && a.date >= start).map(a => a.date))
  const days = Math.ceil(minutes / person.dailyCapacityMinutes) + busy.size
  const result = generateProjectSchedule({
    ownerId: person.id, startDate: start, endDate: findEndDateForWorkdays(start, days, workdays),
    plannedMinutes: minutes, personDailyCapacityMinutes: person.dailyCapacityMinutes,
    existingAllocations: [...others, ...reserved], workdays
  })
  if (!result.allocations.length || result.unscheduledMinutes > 0) {
    throw new Error('该日期之后可用工时不足，请调整开始日期或工时。')
  }
  return result.allocations.map(a => ({ ...a, personId: person.id, note: stage, tentative }))
}

function projectToBasePayload(project: Project): Omit<SaveProjectPayload, 'allocations'> {
  return {
    id: project.id,
    expectedUpdatedAt: project.updatedAt,
    name: project.name,
    ownerId: project.ownerId,
    plannedMinutes: project.plannedMinutes,
    startDate: project.startDate,
    endDate: project.endDate,
    color: project.color,
    notes: project.notes,
    code: project.code,
    status: project.status,
    grade: project.grade,
    ip: project.ip,
    sku: project.sku,
    skuCount: project.skuCount,
    hoursPerSku: project.hoursPerSku,
    deadlineDate: project.deadlineDate,
    milestones: project.milestones,
    projectType: project.projectType,
    priority: project.priority,
    launchMonth: project.launchMonth,
    redWaxDate: project.redWaxDate,
    cargoDate: project.cargoDate,
    illustrator: project.illustrator,
    projectManager: project.projectManager,
    licensor: project.licensor,
    modelGroup: project.modelGroup,
    images: project.images
  }
}

function expandProjectRange(
  currentStart: string,
  currentEnd: string,
  allocations: readonly { date: string }[]
): { startDate: string; endDate: string } {
  let start = currentStart
  let end = currentEnd
  for (const a of allocations) {
    if (!start || a.date < start) start = a.date
    if (!end || a.date > end) end = a.date
  }
  return { startDate: start, endDate: end }
}

/**
 * Find the endDate covering `workdayCount` workdays starting from `startDate`.
 */
export function findEndDateForWorkdays(
  startDate: string,
  workdayCount: number,
  workdays: readonly number[]
): string {
  let cur = startDate
  let found = 0
  for (let i = 0; i < 2000; i++) {
    if (isWorkday(cur, workdays)) {
      found += 1
      if (found >= workdayCount) return cur
    }
    cur = addDays(cur, 1)
  }
  return addDays(startDate, Math.max(0, workdayCount - 1))
}

/**
 * Drop a project from the Backlog / Project Pool onto `(targetPerson, dropDate)`.
 * - If the project has NO allocations yet: assigns `targetPerson` as owner, creates an initial
 *   schedule (5 workdays or filling existing plannedMinutes), and returns SaveProjectPayload.
 * - If the project ALREADY has allocations on OTHER people (multi-person collaboration!):
 *   keeps existing participants untouched and ADDS `targetPerson` starting at `dropDate`,
 *   expanding project date range and plannedMinutes as needed!
 */
export function buildDropProjectPayload(params: {
  project: Project
  targetPerson: Person
  dropDate: string
  allAllocations: readonly Allocation[]
  workdays: readonly number[]
  defaultWorkdaySpan?: number
}): SaveProjectPayload {
  const {
    project,
    targetPerson,
    dropDate,
    allAllocations,
    workdays,
    defaultWorkdaySpan = 5
  } = params

  const projectAllocs = allAllocations.filter((a) => a.projectId === project.id)
  if (projectAllocs.some(a => a.personId === targetPerson.id)) {
    return buildAddCollaboratorPayload({ project, collaborator: targetPerson, startDate: dropDate,
      targetMinutes: targetPerson.dailyCapacityMinutes * defaultWorkdaySpan, allAllocations, workdays })
  }
  const otherPeopleAllocs: DraftAllocation[] = projectAllocs
    .filter((a) => a.personId !== targetPerson.id)
    .map((a) => ({
      personId: a.personId,
      date: a.date,
      minutes: a.minutes,
      note: a.note ?? '',
      tentative: Boolean(a.tentative)
    }))
  const otherScheduledMins = otherPeopleAllocs.reduce((s, a) => s + a.minutes, 0)

  // Decide how many minutes to schedule for targetPerson
  let targetMinutes: number
  let targetEndDate: string

  const remainingPlanned = Math.max(0, project.plannedMinutes - otherScheduledMins)
  if (remainingPlanned > 0) {
    targetMinutes = remainingPlanned
    const estDays = Math.max(1, Math.ceil(targetMinutes / targetPerson.dailyCapacityMinutes))
    targetEndDate = findEndDateForWorkdays(dropDate, estDays + 2, workdays)
  } else {
    // Unset planned hours OR adding a new collaborator -> default span (e.g. 5 workdays)
    targetEndDate = findEndDateForWorkdays(dropDate, defaultWorkdaySpan, workdays)
    const dates = enumerateDatesInclusive(dropDate, targetEndDate).filter((d) =>
      isWorkday(d, workdays)
    )
    targetMinutes = Math.max(targetPerson.dailyCapacityMinutes, dates.length * targetPerson.dailyCapacityMinutes)
  }

  const gen = generateProjectSchedule({
    ownerId: targetPerson.id,
    plannedMinutes: targetMinutes,
    startDate: dropDate,
    endDate: targetEndDate,
    editingProjectId: project.id,
    personDailyCapacityMinutes: targetPerson.dailyCapacityMinutes,
    workdays,
    existingAllocations: allAllocations
  })

  // Fallback if all days in span were already full: assign targetPerson on dropDate (or first workday)
  let newPersonAllocs: DraftAllocation[] = gen.allocations.map((a) => ({
    personId: targetPerson.id,
    date: a.date,
    minutes: a.minutes
  }))
  if (newPersonAllocs.length === 0) {
    const fallbackDates = enumerateDatesInclusive(dropDate, targetEndDate).filter((d) =>
      isWorkday(d, workdays)
    )
    const chosenDate = fallbackDates[0] ?? dropDate
    newPersonAllocs = [
      {
        personId: targetPerson.id,
        date: chosenDate,
        minutes: Math.min(targetMinutes, targetPerson.dailyCapacityMinutes)
      }
    ]
  }

  const combined = sortDraftAllocations([...otherPeopleAllocs, ...newPersonAllocs])
  const totalScheduled = combined.reduce((s, a) => s + a.minutes, 0)
  const finalPlanned = Math.max(project.plannedMinutes, totalScheduled)
  const range = expandProjectRange(
    otherPeopleAllocs.length > 0 ? project.startDate : '',
    otherPeopleAllocs.length > 0 ? project.endDate : '',
    combined
  )

  return {
    ...projectToBasePayload(project),
    // Update lead owner if this project had no other active participants yet
    ownerId: otherPeopleAllocs.length === 0 ? targetPerson.id : project.ownerId,
    plannedMinutes: finalPlanned,
    startDate: range.startDate,
    endDate: range.endDate,
    allocations: combined
  }
}

/**
 * Move a person's bar segment horizontally by `deltaDays` and/or vertically to `targetPersonId`.
 * Other co-participants' allocations on the same project remain untouched.
 */
export function buildMoveBarPayload(params: {
  project: Project
  sourcePersonId: string
  sourceNote?: string
  targetPersonId: string
  deltaDays: number
  allAllocations: readonly Allocation[]
}): SaveProjectPayload {
  const { project, sourcePersonId, sourceNote, targetPersonId, deltaDays, allAllocations } = params
  const projectAllocs = allAllocations.filter((a) => a.projectId === project.id)

  const untouched: DraftAllocation[] = []
  const moved: DraftAllocation[] = []

  for (const a of projectAllocs) {
    const aNote = (a.note ?? '').trim()
    const matchesSegment =
      a.personId === sourcePersonId && (sourceNote === undefined || aNote === sourceNote.trim())
    if (matchesSegment) {
      moved.push({
        personId: targetPersonId,
        date: deltaDays === 0 ? a.date : addDays(a.date, deltaDays),
        minutes: a.minutes,
        note: aNote,
        tentative: Boolean(a.tentative)
      })
    } else {
      untouched.push({
        personId: a.personId,
        date: a.date,
        minutes: a.minutes,
        note: aNote,
        tentative: Boolean(a.tentative)
      })
    }
  }

  const siblings = untouched.filter(row => row.personId === targetPersonId)
  const reserved = new Set(siblings.map(row => row.date))
  if (moved.some(row => reserved.has(row.date))) {
    throw new Error('目标日期已有该成员的其他阶段，请选择空闲日期。')
  }
  if (sourceNote !== undefined && sourcePersonId !== targetPersonId) {
    const name = uniqueNote(sourceNote, siblings)
    for (const row of moved) row.note = name
  }
  const finalAllocs = sortDraftAllocations([...untouched, ...moved])
  const totalScheduled = finalAllocs.reduce((s, a) => s + a.minutes, 0)

  // If moving the sole participant, shift project range cleanly; otherwise ensure range covers all
  const range =
    untouched.length === 0
      ? expandProjectRange('', '', finalAllocs)
      : expandProjectRange(project.startDate, project.endDate, finalAllocs)

  const newOwnerId =
    project.ownerId === sourcePersonId && untouched.length === 0
      ? targetPersonId
      : project.ownerId

  return {
    ...projectToBasePayload(project),
    ownerId: newOwnerId,
    plannedMinutes: Math.max(project.plannedMinutes, totalScheduled),
    startDate: range.startDate,
    endDate: range.endDate,
    allocations: finalAllocs
  }
}

/**
 * Resize a person's bar segment on the timeline by dragging its left or right handle.
 * - Shrinking removes that person's allocations outside `[newSegStart, newSegEnd]`
 *   (always keeping at least 1 day).
 * - Stretching fills newly exposed workdays for that person using their remaining capacity
 *   (or their daily capacity if already occupied), and expands `plannedMinutes` & project range
 *   if needed so stretching a bar immediately reflects extended work!
 */
export function buildResizeBarPayload(params: {
  project: Project
  person: Person
  segmentNote?: string
  newSegStart: string
  newSegEnd: string
  allAllocations: readonly Allocation[]
  workdays: readonly number[]
}): SaveProjectPayload {
  const { project, person, segmentNote, newSegStart, newSegEnd, allAllocations, workdays } = params
  if (!isValidDateStr(newSegStart) || !isValidDateStr(newSegEnd) || newSegEnd < newSegStart) {
    throw new Error('调整后的起止日期无效')
  }

  const targetNote = (segmentNote ?? '').trim()
  const projectAllocs = allAllocations.filter((a) => a.projectId === project.id)
  const otherPeopleAllocs: DraftAllocation[] = []
  const existingPersonByDate = new Map<string, number>()
  let segmentTentativeCount = 0
  let segmentTotalCount = 0

  for (const a of projectAllocs) {
    const aNote = (a.note ?? '').trim()
    const inThisSegment =
      a.personId === person.id && (segmentNote === undefined || aNote === targetNote)
    if (inThisSegment) {
      existingPersonByDate.set(a.date, a.minutes)
      segmentTotalCount += 1
      if (a.tentative) segmentTentativeCount += 1
    } else {
      otherPeopleAllocs.push({
        personId: a.personId,
        date: a.date,
        minutes: a.minutes,
        note: aNote,
        tentative: Boolean(a.tentative)
      })
    }
  }
  const isSegmentTentative = segmentTotalCount > 0 && segmentTentativeCount === segmentTotalCount

  // Other projects occupying `person`
  const otherProjectsUsed = new Map<string, number>()
  for (const a of allAllocations) {
    if (a.personId !== person.id || a.projectId === project.id) continue
    otherProjectsUsed.set(a.date, (otherProjectsUsed.get(a.date) ?? 0) + a.minutes)
  }

  if (otherPeopleAllocs.some(a => a.personId === person.id && a.date >= newSegStart && a.date <= newSegEnd)) {
    throw new Error('日期范围包含该成员的其他阶段，请调整起止日期。')
  }
  const newDates = enumerateDatesInclusive(newSegStart, newSegEnd)
  const resizedPersonAllocs: DraftAllocation[] = []

  // Respect locked SKU budget when stretching so dragging a bar never silently inflates objective SKU hours
  const hasLockedBudget = project.skuCount > 0 && project.hoursPerSku > 0 && project.plannedMinutes > 0
  const otherPeopleMins = otherPeopleAllocs.reduce((s, a) => s + a.minutes, 0)
  const existingKeptMins = newDates.reduce(
    (s, d) => s + (existingPersonByDate.get(d) ?? 0),
    0
  )
  let budgetLeftForAddedDays = hasLockedBudget
    ? Math.max(0, project.plannedMinutes - otherPeopleMins - existingKeptMins)
    : Number.POSITIVE_INFINITY

  for (const date of newDates) {
    if (existingPersonByDate.has(date)) {
      resizedPersonAllocs.push({
        personId: person.id,
        date,
        minutes: existingPersonByDate.get(date)!,
        note: targetNote,
        tentative: isSegmentTentative
      })
    } else if (isWorkday(date, workdays)) {
      const usedOther = otherProjectsUsed.get(date) ?? 0
      const free = Math.max(0, person.dailyCapacityMinutes - usedOther)
      const desired = free > 0 ? free : person.dailyCapacityMinutes
      const assign = hasLockedBudget ? Math.min(desired, budgetLeftForAddedDays) : desired
      if (assign > 0) {
        resizedPersonAllocs.push({
          personId: person.id,
          date,
          minutes: assign,
          note: targetNote,
          tentative: isSegmentTentative
        })
        if (hasLockedBudget) budgetLeftForAddedDays -= assign
      }
    }
  }

  // Ensure resizing onto a single weekend/non-workday doesn't accidentally wipe the bar to 0 days
  if (resizedPersonAllocs.length === 0) {
    resizedPersonAllocs.push({
      personId: person.id,
      date: newSegStart,
      minutes: person.dailyCapacityMinutes,
      note: targetNote,
      tentative: isSegmentTentative
    })
  }

  const combined = sortDraftAllocations([...otherPeopleAllocs, ...resizedPersonAllocs])
  const totalScheduled = combined.reduce((s, a) => s + a.minutes, 0)
  const range =
    otherPeopleAllocs.length === 0
      ? { startDate: newSegStart, endDate: newSegEnd }
      : expandProjectRange(project.startDate, project.endDate, combined)

  // NEVER shrink existing objective plannedMinutes when resizing a bar
  return {
    ...projectToBasePayload(project),
    plannedMinutes: Math.max(project.plannedMinutes, totalScheduled),
    startDate: range.startDate,
    endDate: range.endDate,
    allocations: combined
  }
}

/**
 * Updates the inline stage note on a specific timeline bar segment (e.g. "模型R1反馈修改").
 */
export function buildUpdateBarNotePayload(params: {
  project: Project
  personId: string
  oldNote: string
  newNote: string
  allAllocations: readonly Allocation[]
}): SaveProjectPayload {
  const { project, personId, oldNote, newNote, allAllocations } = params
  const cleanOld = oldNote.trim()
  const cleanNew = uniqueNote(newNote, allAllocations.filter(a => a.projectId === project.id &&
    a.personId === personId && (a.note ?? '').trim() !== cleanOld))

  const updated = allAllocations
    .filter((a) => a.projectId === project.id)
    .map((a) => {
      const aNote = (a.note ?? '').trim()
      if (a.personId === personId && aNote === cleanOld) {
        return {
          personId: a.personId,
          date: a.date,
          minutes: a.minutes,
          note: cleanNew,
          tentative: Boolean(a.tentative)
        }
      }
      return {
        personId: a.personId,
        date: a.date,
        minutes: a.minutes,
        note: aNote,
        tentative: Boolean(a.tentative)
      }
    })

  return {
    ...projectToBasePayload(project),
    allocations: sortDraftAllocations(updated)
  }
}

/**
 * Toggles the tentative (grey dashed placeholder) flag on a specific timeline bar segment.
 */
export function buildToggleBarTentativePayload(params: {
  project: Project
  personId: string
  segmentNote: string
  tentative: boolean
  allAllocations: readonly Allocation[]
}): SaveProjectPayload {
  const { project, personId, segmentNote, tentative, allAllocations } = params
  const cleanNote = segmentNote.trim()
  const updated = allAllocations
    .filter((a) => a.projectId === project.id)
    .map((a) => {
      const aNote = (a.note ?? '').trim()
      if (a.personId === personId && aNote === cleanNote) {
        return { personId: a.personId, date: a.date, minutes: a.minutes, note: aNote, tentative }
      }
      return {
        personId: a.personId,
        date: a.date,
        minutes: a.minutes,
        note: aNote,
        tentative: Boolean(a.tentative)
      }
    })

  return {
    ...projectToBasePayload(project),
    allocations: sortDraftAllocations(updated)
  }
}

/**
 * Adds a collaborating member (or new stage segment) to a project starting on `startDate`
 * for `targetMinutes`, without touching any existing participants' allocations.
 */
export function buildAddCollaboratorPayload(params: {
  project: Project
  collaborator: Person
  startDate: string
  targetMinutes: number
  note?: string
  tentative?: boolean
  allAllocations: readonly Allocation[]
  workdays: readonly number[]
}): SaveProjectPayload {
  const {
    project,
    collaborator,
    startDate,
    targetMinutes,
    note = '',
    tentative = false,
    allAllocations,
    workdays
  } = params
  if (!isValidDateStr(startDate) || targetMinutes <= 0) {
    throw new Error('请填写有效的协作开始日期和分配工时')
  }

  const previous = allAllocations.filter(a => a.projectId === project.id)
  const added = scheduleNewStage(collaborator, startDate, targetMinutes, note, previous,
    allAllocations.filter(a => a.projectId !== project.id), workdays, tentative)
  const combined = sortDraftAllocations([
    ...previous.map(({ personId, date, minutes, note, tentative }) => ({
      personId,
      date,
      minutes,
      note,
      tentative: Boolean(tentative)
    })),
    ...added
  ])
  const totalScheduled = combined.reduce((s, a) => s + a.minutes, 0)
  const range = expandProjectRange(project.startDate, project.endDate, combined)

  return {
    ...projectToBasePayload(project),
    plannedMinutes: Math.max(project.plannedMinutes, totalScheduled),
    startDate: range.startDate,
    endDate: range.endDate,
    allocations: combined
  }
}
