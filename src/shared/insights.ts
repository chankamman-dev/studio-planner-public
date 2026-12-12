import type { WorkspaceSnapshot } from './types'
import { addDays, isWorkday } from './dateUtils'

export interface AiSettings {
  endpoint: string
  model: string
  hasKey: boolean
  agentUrl: string
}
export type AiCommand =
  | { action: 'status' | 'clear' | 'enable' | 'disable' | 'config' | 'toml' }
  | { action: 'save'; endpoint: string; model: string; key: string }
  | { action: 'ask'; question: string; endpoint: string; model: string }
export interface AiResult extends AiSettings {
  text?: string
}

export function insights(s: WorkspaceSnapshot) {
  const {
    people,
    projects,
    allocations,
    meta: { today }
  } = s
  const through = addDays(today, 6)
  const minutes = new Map<string, number>()
  const days = new Map<string, Map<string, number>>()
  for (const a of allocations) {
    minutes.set(a.projectId, (minutes.get(a.projectId) ?? 0) + a.minutes)
    if (!days.has(a.personId)) days.set(a.personId, new Map())
    const row = days.get(a.personId)!
    row.set(a.date, (row.get(a.date) ?? 0) + a.minutes)
  }
  const load = people
    .map((p) => {
      let spare = 0,
        scheduled = 0
      const slots = []
      for (let i = 0; i < 7; i++) {
        const date = addDays(today, i)
        const capacity = isWorkday(date, s.settings.workdays) ? p.dailyCapacityMinutes : 0
        const used = days.get(p.id)?.get(date) ?? 0
        const free = Math.max(0, capacity - used)
        scheduled += used
        spare += free
        slots.push({ date, availableMinutes: free, scheduledMinutes: used, capacityMinutes: capacity })
      }
      return { person: p.name, availableMinutes: spare, scheduledMinutes: scheduled, slots }
    })
    .sort((a, b) => b.availableMinutes - a.availableMinutes)
  const overload = people
    .flatMap((p) =>
      Array.from(days.get(p.id) ?? [], ([date, used]) => {
        const capacity = isWorkday(date, s.settings.workdays) ? p.dailyCapacityMinutes : 0
        return { person: p.name, date, overMinutes: used - capacity, capacityMinutes: capacity }
      }).filter((d) => d.overMinutes > 0)
    )
    .sort((a, b) => a.date.localeCompare(b.date))
  const names = new Map(people.map((p) => [p.id, p.name]))
  const rows = projects.map((p) => {
    const booked = minutes.get(p.id) ?? 0
    const waiting = (p.items ?? []).reduce(
      (n, item) => n + item.rounds.filter((r) => r.sent && !r.feedback).length,
      0
    )
    return {
      id: p.id,
      name: p.name,
      code: p.code,
      owner: names.get(p.ownerId) ?? '',
      status: p.status,
      deadline: p.deadlineDate,
      plannedMinutes: p.plannedMinutes,
      scheduledMinutes: booked,
      gapMinutes: Math.max(0, p.plannedMinutes - booked),
      pendingReviews: waiting
    }
  })
  const active = rows.filter((p) => !['暂停', '模型已完成', '已发红蜡'].includes(p.status))
  const due = active
    .filter((p) => p.deadline && p.deadline <= through)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
  const summary = {
    today,
    through,
    projects: rows.length,
    unscheduled: rows.filter((p) => !p.scheduledMinutes).length,
    overdue: due.filter((p) => p.deadline < today).length,
    dueSoon: due.filter((p) => p.deadline >= today).length,
    pendingReviews: rows.reduce((n, p) => n + p.pendingReviews, 0),
    overloadDays: overload.filter((d) => d.date >= today && d.date <= through).length,
    availableMinutes: load.reduce((n, l) => n + l.availableMinutes, 0)
  }
  return { summary, rows, load, overload, due }
}

// Only aggregates and numbered capacity rows leave the application in a model request.
export function modelContext(s: WorkspaceSnapshot) {
  const { summary, load, due } = insights(s)
  return {
    summary,
    capacity: load
      .slice(0, 40)
      .map(({ scheduledMinutes, availableMinutes }, i) => ({
        rank: i + 1,
        scheduledMinutes,
        availableMinutes
      })),
    deadlines: due
      .slice(0, 30)
      .map(({ deadline, gapMinutes, pendingReviews }, i) => ({
        rank: i + 1,
        deadline,
        gapMinutes,
        pendingReviews
      }))
  }
}
