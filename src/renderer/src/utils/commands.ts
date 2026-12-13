import { addDays, getWeekStartMonday, isWorkday } from '@shared/dateUtils'
import type { WorkspaceSnapshot } from '@shared/types'

export function commandIndex({ projects, allocations, people, settings, meta }: WorkspaceSnapshot) {
  const monday = getWeekStartMonday(meta.today)
  const sunday = addDays(monday, 6)
  const names = new Map(people.map((p) => [p.id, p.name]))
  const dates = new Map<string, Map<string, number>>()
  const participants = new Map<string, Set<string>>()
  for (const row of allocations) {
    let days = dates.get(row.personId)
    if (!days) {
      days = new Map()
      dates.set(row.personId, days)
    }
    days.set(row.date, (days.get(row.date) || 0) + row.minutes)
    let tags = participants.get(row.projectId)
    if (!tags) {
      tags = new Set()
      participants.set(row.projectId, tags)
    }
    tags.add(names.get(row.personId) || '')
    if (row.note) tags.add(row.note)
  }
  const indexed = projects.map((p) => {
    const owner = names.get(p.ownerId) || ''
    const keywords = [
      p.name,
      p.ip,
      p.code,
      p.modelGroup,
      p.projectManager,
      p.status,
      p.sku,
      p.deadlineDate,
      owner,
      ...(p.items ?? []).flatMap((s) => [s.name, names.get(s.ownerId || '')]),
      ...(participants.get(p.id) || [])
    ]
      .join(' ')
      .toLowerCase()
    return { p, owner, keywords }
  })
  const due = indexed
    .filter(
      ({ p }) =>
        p.deadlineDate >= monday &&
        p.deadlineDate <= sunday &&
        !['模型已完成', '已发红蜡', '暂停'].includes(p.status)
    )
    .sort((a, b) => a.p.deadlineDate.localeCompare(b.p.deadlineDate))
  const risks = people.flatMap((person) => {
    const conflicts = Array.from(dates.get(person.id) || [], ([date, minutes]) => ({
      date,
      over: minutes - (isWorkday(date, settings.workdays) ? person.dailyCapacityMinutes : 0)
    }))
      .filter((d) => d.over > 0)
      .sort((a, b) => a.date.localeCompare(b.date))
    if (!conflicts.length) return []
    const first = conflicts.find((c) => c.date >= meta.today) || conflicts.at(-1)!
    return [{ person, first, count: conflicts.length }]
  })
  return { monday, sunday, indexed, due, risks }
}
