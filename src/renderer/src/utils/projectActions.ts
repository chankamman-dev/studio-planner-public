import type { Allocation, Project, SaveProjectPayload } from '@shared/types'

export type StageId = { personId: string; note: string }
export type EditorIntent =
  | { action: 'assign'; personId?: string; date?: string }
  | { action: 'adjust' | 'transfer'; stage: StageId }
  | { action: 'details' | 'media' | 'team' }

// Keep every field (including approval history) and the concurrency token on quick edits.
export function draftFor(project: Project, all: readonly Allocation[]): SaveProjectPayload {
  const { createdAt: _, updatedAt, ...fields } = project
  const allocations = all
    .filter((a) => a.projectId === project.id)
    .map(({ personId, date, minutes, note, tentative }) => ({
      personId,
      date,
      minutes,
      note: note ?? '',
      tentative: !!tentative
    }))
  return { ...fields, expectedUpdatedAt: updatedAt, allocations }
}

export function withoutStage(original: SaveProjectPayload, stage: StageId): SaveProjectPayload {
  const allocations = original.allocations.filter(
    (a) => a.personId !== stage.personId || (a.note || '').trim() !== stage.note
  )
  const existing = original.allocations.map((a) => a.date).sort()
  const dates = allocations.map((a) => a.date).sort()
  return {
    ...original,
    allocations,
    startDate: !dates.length ? '' : original.startDate === existing[0] ? dates[0] : original.startDate,
    endDate: !dates.length ? '' : original.endDate === existing.at(-1) ? dates.at(-1)! : original.endDate
  }
}
