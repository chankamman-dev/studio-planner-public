import { sameStage } from '@shared/segments'
import { addDays, formatShortMonthDay } from '@shared/dateUtils'
import { validateProjectDraft } from '@shared/scheduler'
import {
  buildDropProjectPayload,
  buildMoveBarPayload,
  buildResizeBarPayload,
  type TimelineBarSegment
} from '@shared/timeline'
import type { Allocation, Person, Project, SaveProjectPayload } from '@shared/types'
import { daysLabel } from './effort'

export type DragMode = 'move' | 'resize-left' | 'resize-right'
export type Target =
  | { mode: 'pool'; personId: string; project: Project; date: string }
  | { mode: DragMode; personId: string; bar: TimelineBarSegment; delta: number }

export interface DropPlan {
  project: Project
  personId: string
  start: string
  end: string
  label: string
  message: string
  warning?: string
  error?: string
  payload?: SaveProjectPayload
  append?: boolean
}

interface Context {
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  workdays: number[]
}

// Both the timeline preview and the commit use the actual generated allocations.
// A stage can skip days, share a member with another stage, or be capped by SKU effort.
export function planDrop(target: Target, ctx: Context): DropPlan {
  const { people, allocations, projects, workdays } = ctx
  const { personId, mode } = target
  const person = people.find((p) => p.id === personId)
  const project = target.mode === 'pool' ? target.project : target.bar.project
  let start = target.mode === 'pool' ? target.date : target.bar.startDate
  let end = target.mode === 'pool' ? target.date : target.bar.endDate
  if (target.mode !== 'pool') {
    if (mode !== 'resize-right') start = addDays(start, target.delta)
    if (mode !== 'resize-left') end = addDays(end, target.delta)
    if (start > end) {
      if (mode === 'resize-left') start = end
      else end = start
    }
  }
  const base = { project, personId, start, end, label: person?.name || '', message: '' }
  if (!person || projects.find((p) => p.id === project.id)?.updatedAt !== project.updatedAt) {
    return { ...base, error: '排期已更新，请重新拖动' }
  }
  const current = allocations.filter((a) => a.projectId === project.id && a.personId === personId)
  if (target.mode === 'pool' && current.length) {
    return {
      ...base,
      label: person.name + ' · ' + formatShortMonthDay(start) + ' 起',
      append: true,
      message: '松开后追加阶段'
    }
  }
  try {
    const currentMinutes = new Map(current.map((r) => [r.date, r.minutes]))
    const common = { project, allAllocations: allocations, workdays }
    const payload =
      target.mode === 'pool'
        ? buildDropProjectPayload({ ...common, targetPerson: person, dropDate: start })
        : target.mode === 'move'
          ? buildMoveBarPayload({
              ...common,
              sourcePersonId: target.bar.personId,
              sourceNote: target.bar.note,
              segmentId: target.bar.segmentId,
              targetPersonId: person.id,
              deltaDays: target.delta
            })
          : buildResizeBarPayload({
              ...common,
              person,
              segmentNote: target.bar.note,
              segmentId: target.bar.segmentId,
              newSegStart: start,
              newSegEnd: end
            })
    const own = payload.allocations.filter((a) => a.personId === personId)
    const stage =
      target.mode === 'pool'
        ? own
        : target.bar.personId === personId
          ? own.filter((a) => sameStage(a, target.bar))
          : own.filter((a) => !currentMinutes.has(a.date))
    const dates = new Set(stage.map((a) => a.date))
    const ordered = [...dates].sort()
    if (!ordered.length) return { ...base, error: '这一段已无可用排期' }
    const minutes = stage.reduce((n, a) => n + a.minutes, 0)
    const first = ordered[0],
      last = ordered[ordered.length - 1]
    const range = formatShortMonthDay(first) + (last !== first ? ' – ' + formatShortMonthDay(last) : '')
    const label = person.name + '  ·  ' + range + '  ·  ' + daysLabel(minutes)
    const plan = { ...base, start: first, end: last, label }
    const originalDates =
      target.mode !== 'pool' && target.bar.personId === personId
        ? new Set(target.bar.allocations.map((row) => row.date))
        : null
    if (
      target.mode !== 'pool' &&
      originalDates &&
      stage.length === target.bar.allocations.length &&
      stage.every((a) => currentMinutes.get(a.date) === a.minutes && originalDates.has(a.date))
    ) {
      const locked =
        project.skuCount > 0 &&
        project.hoursPerSku > 0 &&
        payload.allocations.reduce((n, a) => n + a.minutes, 0) >= project.plannedMinutes
      return {
        ...plan,
        message: target.delta === 0 ? '拖动调整 · Esc 取消' : locked ? '款数估算已排满' : '没有新增工作日'
      }
    }
    const check = validateProjectDraft({
      payload,
      people,
      existingProjects: projects,
      existingAllocations: allocations,
      workdays
    })
    if (check.blockingErrors.length) return { ...plan, error: check.blockingErrors[0] }
    const conflicts = check.conflicts.filter(
      (c) =>
        c.personId === personId &&
        dates.has(c.date) &&
        (currentMinutes.get(c.date) ?? 0) < c.thisProjectMinutes
    )
    const rest = conflicts.filter((c) => !c.isWorkday).length
    const warnings = [
      rest ? rest + ' 天在休息日' : '',
      conflicts.length > rest ? conflicts.length - rest + ' 天超负荷' : '',
      project.deadlineDate && last > project.deadlineDate
        ? '晚于截止日 ' + formatShortMonthDay(project.deadlineDate)
        : '',
      mode === 'pool' && check.unscheduledMinutes > 0
        ? '仍有 ' + daysLabel(check.unscheduledMinutes) + ' 待排'
        : ''
    ].filter(Boolean)
    const message = (mode === 'pool' ? '已排入' : '已调整') + '「' + project.name + '」 · ' + label
    return { ...plan, message, payload, warning: warnings.join(' · ') || undefined }
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : '无法放入这个位置' }
  }
}

export function edgeSpeed(value: number, lo: number, hi: number) {
  if (value < lo || value > hi || hi <= lo) return 0
  const padding = Math.min((hi - lo) / 3, 46)
  const distance = Math.min(value - lo, hi - value)
  if (distance >= padding) return 0
  return (value - lo < hi - value ? -1 : 1) * Math.ceil(14 * (1 - distance / padding) ** 2)
}
