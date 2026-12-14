import { isValidDateStr } from './dateUtils'
import type { Allocation, DraftAllocation, Project, SaveProjectPayload } from './types'

/** A clip can share the same stage label (including an empty one) with its neighbours. */
export interface StageId {
  personId: string
  note: string
  segmentId?: string
}

export function sameStage(row: Pick<DraftAllocation, 'personId' | 'note' | 'segmentId'>, stage: StageId) {
  return (
    row.personId === stage.personId &&
    (row.note ?? '').trim() === stage.note.trim() &&
    (row.segmentId ?? '') === (stage.segmentId ?? '')
  )
}

export function stageKey(row: Allocation) {
  return JSON.stringify([row.projectId, row.personId, (row.note ?? '').trim(), row.segmentId ?? ''])
}

export function asDraft(a: Allocation) {
  return {
    personId: a.personId,
    date: a.date,
    minutes: a.minutes,
    note: (a.note ?? '').trim(),
    tentative: Boolean(a.tentative),
    ...(a.segmentId ? { segmentId: a.segmentId } : {})
  }
}

// Keep every field (including approval history) and the concurrency token on quick edits.
export function draftFor(project: Project, all: readonly Allocation[]): SaveProjectPayload {
  const { createdAt: _, updatedAt, ...fields } = project
  const allocations = all.filter((a) => a.projectId === project.id).map(asDraft)
  return { ...fields, expectedUpdatedAt: updatedAt, allocations }
}

export function withoutStage(original: SaveProjectPayload, stage: StageId): SaveProjectPayload {
  const allocations = original.allocations.filter((a) => !sameStage(a, stage))
  const existing = original.allocations.map((a) => a.date).sort()
  const dates = allocations.map((a) => a.date).sort()
  return {
    ...original,
    allocations,
    startDate: !dates.length ? '' : original.startDate === existing[0] ? dates[0] : original.startDate,
    endDate: !dates.length ? '' : original.endDate === existing.at(-1) ? dates.at(-1)! : original.endDate
  }
}

// A cut is a boundary at the beginning of a calendar date. Gaps carry no effort.
export function cutPreview(rows: readonly Pick<Allocation, 'date' | 'minutes'>[], date: string) {
  if (!isValidDateStr(date)) return null
  let before = 0,
    after = 0,
    lastLeft = '',
    firstRight = ''
  for (const row of rows) {
    if (row.minutes <= 0) continue
    if (row.date < date) {
      before += row.minutes
      if (row.date > lastLeft) lastLeft = row.date
    } else {
      after += row.minutes
      if (!firstRight || row.date < firstRight) firstRight = row.date
    }
  }
  return before && after ? { before, after, lastLeft, firstRight } : null
}

export function splitStage(original: SaveProjectPayload, stage: StageId, date: string): SaveProjectPayload {
  const rows = original.allocations.filter((a) => sameStage(a, stage))
  if (!cutPreview(rows, date)) throw Error('切点前后都需要有排期')
  const segmentId = crypto.randomUUID()
  return {
    ...original,
    allocations: original.allocations.map((a) =>
      sameStage(a, stage) && a.date >= date ? { ...a, segmentId } : a
    )
  }
}

// Joining is offered only when the preceding clip is unambiguous and has the same attributes.
export function previousClip(original: SaveProjectPayload, stage: StageId): StageId | null {
  const rows = original.allocations
    .filter((a) => a.personId === stage.personId)
    .sort((a, b) => a.date.localeCompare(b.date))
  const index = rows.findIndex((a) => sameStage(a, stage))
  if (index <= 0) return null
  const previous = rows[index - 1]
  const neighbor = {
    personId: stage.personId,
    note: (previous.note ?? '').trim(),
    segmentId: previous.segmentId
  }
  if (neighbor.note !== stage.note || neighbor.segmentId === stage.segmentId) return null
  if (rows.slice(index).some((a) => sameStage(a, neighbor))) return null
  if (
    rows.some(
      (a) => (sameStage(a, stage) || sameStage(a, neighbor)) && !!a.tentative !== !!previous.tentative
    )
  )
    return null
  return neighbor
}

export function joinPrevious(original: SaveProjectPayload, stage: StageId): SaveProjectPayload {
  const previous = previousClip(original, stage)
  if (!previous) throw Error('没有可以合并的上一段排期')
  return {
    ...original,
    allocations: original.allocations.map((a) =>
      sameStage(a, stage) ? { ...a, segmentId: previous.segmentId } : a
    )
  }
}
