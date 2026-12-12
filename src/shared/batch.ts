import type { TimelineBarSegment } from './timeline'
import type { Allocation, SaveProjectPayload } from './types'
import { addDays } from './dateUtils'
export function batchBars(
  bars: TimelineBarSegment[],
  all: Allocation[],
  delta: number,
  person: string,
  copy: boolean
): SaveProjectPayload[] {
  if (!bars.length || !Number.isInteger(delta) || Math.abs(delta) > 3650)
    throw Error('请选择排期条，偏移天数须为 ±3650 以内的整数')
  if (!delta && !person) throw Error('请指定偏移天数或新的成员')
  const selected = new Set(bars.flatMap((b) => b.allocations.map((a) => a.id)))
  const projects = new Map(bars.map((b) => [b.project.id, b.project]))
  return [...projects.values()].map((p) => {
    const old = all.filter((a) => a.projectId === p.id)
    const moved = old
      .filter((a) => selected.has(a.id))
      .map((a) => ({
        ...a,
        date: addDays(a.date, delta),
        personId: person || a.personId,
        note: copy
          ? (a.note || '排期').slice(0, 42) + ' · 副本 ' + addDays(bars[0].startDate, delta)
          : a.note
      }))
    if (
      moved.length !==
      bars.filter((b) => b.project.id === p.id).reduce((n, b) => n + b.allocations.length, 0)
    )
      throw Error('排期已变化，请重新选择')
    const allocations = [...old.filter((a) => copy || !selected.has(a.id)), ...moved]
    const keys = allocations.map((a) => a.personId + '@' + a.date)
    if (new Set(keys).size !== keys.length)
      throw Error('「' + p.name + '」目标成员在同一天已有排期，请调整偏移或成员')
    const dates = allocations.map((a) => a.date).sort()
    const ownerId =
      !copy &&
      person &&
      moved.some((a) => old.some((v) => v.id === a.id && v.personId === p.ownerId)) &&
      !allocations.some((a) => a.personId === p.ownerId)
        ? person
        : p.ownerId
    return {
      ...p,
      plannedMinutes: Math.max(
        p.plannedMinutes,
        allocations.reduce((n, a) => n + a.minutes, 0)
      ),
      ownerId,
      expectedUpdatedAt: p.updatedAt,
      allocations,
      startDate: dates[0],
      endDate: dates[dates.length - 1]
    }
  })
}
