import type { StageId } from '@shared/segments'
export { draftFor, withoutStage, type StageId } from '@shared/segments'
export type EditorIntent =
  | { action: 'assign'; personId?: string; date?: string }
  | { action: 'adjust' | 'transfer'; stage: StageId }
  | { action: 'details' | 'media' | 'team' }
