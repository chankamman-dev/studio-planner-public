import { beforeEach, afterEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { StudioDatabase } from './database'
import { ledger } from './ledger'
import { projectInput } from './projectInput'
import { MARKER_COLORS, type MarkerCommand, type SaveProjectPayload } from '../shared/types'
import {
  buildPersonTimelineLayout,
  buildMoveBarPayload,
  buildResizeBarPayload,
  buildUpdateBarNotePayload,
  buildToggleBarTentativePayload,
  buildAddCollaboratorPayload
} from '../shared/timeline'
import { batchBars } from '../shared/batch'
import { workbook, parseWorkbook } from '../shared/exchange'
import {
  cutPreview,
  draftFor,
  joinPrevious,
  previousClip,
  splitStage,
  withoutStage
} from '../shared/segments'

const member = { name: '小齐', id: 'q' }
const date = '2027-01-02'
const note = '第二轮送审\n核对配色'
const marker: MarkerCommand = {
  kind: 'marker',
  projectId: '',
  date,
  expectedVersion: null,
  value: { color: MARKER_COLORS[1], note }
}
let dir: string, db: StudioDatabase, file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'studio-cut-'))
  file = join(dir, 'data.sqlite')
  db = new StudioDatabase(file)
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

it('migrates an existing studio without rewriting allocations, history or notes', () => {
  const { project } = seed()
  const expected = db.listAllocations()
  db.sql('ALTER TABLE allocations DROP COLUMN segment_id').run()
  db.sql('ALTER TABLE projects DROP COLUMN markers_json').run()
  db.close()
  db = new StudioDatabase(file)
  expect(db.listAllocations()).toEqual(expected)
  expect(marks()).toEqual([])
  expect(ledger(db).list()[0].ids).toEqual([project.id])
  ledger(db).run({ kind: 'undo' })
  expect(db.listProjects()).toHaveLength(0)
  ledger(db).run({ kind: 'redo' })
  expect(bars()[0].note).toBe('精修')
})

it('persists optional marker notes and supports removal, per-person undo, redo and admin restore', () => {
  const { project } = seed()
  const initial = db.listAllocations()
  const log = ledger(db)
  const old = db.revision
  log.run(marker, member)
  const first = marks()[0]
  expect(db.listAllocations()).toEqual(initial)
  expect(db.revision).not.toBe(old)
  expect(db.getSnapshot('test').projects[0].markers).toEqual([
    { ...marker.value, date, version: first.version }
  ])
  log.run(
    { ...marker, expectedVersion: first.version, value: { color: MARKER_COLORS[2], note: '  ' } },
    member
  )
  const edit = log.list()[0]
  expect(edit).toMatchObject({ actor: member.name, restorable: true, ids: [project.id] })
  const blank = marks()[0]
  expect(blank.note).toBe('')
  log.run({ ...marker, expectedVersion: blank.version, value: null }, member)
  expect(marks()).toHaveLength(0)
  log.run({ kind: 'undo' }, member)
  expect(marks()[0]).toEqual(blank)
  log.run({ kind: 'undo' }, member)
  expect(marks()[0]).toEqual(first)
  log.run({ kind: 'redo' }, member)
  expect(marks()[0]).toEqual(blank)
  log.run({ kind: 'restore', id: edit.id, revision: db.revision })
  db.close()
  db = new StudioDatabase(file)
  expect(db.getSnapshot('test').projects[0].markers).toEqual([first])
})

it('does not let a stale editor overwrite another member or roll back their marker', () => {
  seed()
  const log = ledger(db)
  log.run(marker)
  const first = marks()[0]
  const edit = { ...marker, expectedVersion: first.version, value: { color: MARKER_COLORS[0], note: '打样' } }
  log.run(edit, member)
  const changed = db.revision
  expect(() => log.run(marker)).toThrow('已变化')
  expect(() => log.run(edit)).toThrow('已变化')
  expect(() => log.run({ ...edit, value: null })).toThrow('已变化')
  expect(() => log.run({ kind: 'undo' })).toThrow('不能覆盖')
  expect(db.revision).toBe(changed)
  expect(marks()[0].note).toBe('打样')
  log.run({ ...marker, date: '2027-01-03' })
  expect(marks()).toHaveLength(2)
  expect(() => log.run({ kind: 'restore', id: 1, revision: db.revision }, member)).toThrow('管理员')
})

it('undoes only this actor’s marker without replacing sibling dates, project edits or allocation ids', () => {
  const { a } = seed()
  const log = ledger(db)
  log.run(marker, member)
  const clip = bars().find((b) => b.personId === a.id)!
  save({ ...splitStage(draft(), clip, date), name: '已改名' })
  const unchanged = db.listAllocations()
  const later = { ...marker, date: '2027-01-03' }
  log.run(later)
  const laterMarker = marks()[1]
  log.run({ kind: 'undo' }, member)
  expect(marks()).toEqual([laterMarker])
  expect(db.listAllocations()).toEqual(unchanged)
  expect(db.listProjects()[0].name).toBe('已改名')
  log.run({ kind: 'redo' }, member)
  expect(marks().map((m) => m.date)).toEqual([date, later.date])
  expect(db.listAllocations()).toEqual(unchanged)
  log.run({ kind: 'undo' })
  expect(marks().map((m) => m.date)).toEqual([date])
  expect(db.listAllocations()).toEqual(unchanged)
})

it('validates marker dates, colors and lengths at the host boundary', () => {
  seed()
  const log = ledger(db)
  const before = db.revision
  for (const cmd of [
    { ...marker, date: '2027-02-29' },
    { ...marker, value: { note, color: 'other' } },
    { ...marker, value: { note: '图'.repeat(201), color: MARKER_COLORS[0] } },
    { ...marker, expectedVersion: undefined }
  ]) {
    expect(() => log.run(cmd as MarkerCommand)).toThrow()
  }
  expect(db.revision).toBe(before)
  expect(log.list()).toHaveLength(1)
})
function seed(label = '精修') {
  const a = db.savePerson({ name: '甲', dailyCapacityMinutes: 480 })
  const b = db.savePerson({ name: '乙', dailyCapacityMinutes: 480 })
  const c = db.savePerson({ name: '丙', dailyCapacityMinutes: 360 })
  const [project] = ledger(db).save([
    {
      name: '样品',
      ownerId: a.id,
      plannedMinutes: 2400,
      startDate: '2026-12-29',
      endDate: '2027-01-08',
      color: '#2563eb',
      notes: '系列',
      deadlineDate: '2027-01-09',
      milestones: [{ id: '1', label: '送审', date: '2027-01-07' }],
      items: [
        { id: 'sku1', name: '主角', ownerId: b.id, hours: 20, status: '模型送审', images: [], rounds: [] }
      ],
      allocations: ['2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05']
        .map((date, i) => ({
          personId: a.id,
          minutes: i === 2 ? 210 : 480,
          date,
          note: label,
          tentative: true
        }))
        .concat([{ personId: b.id, date: '2027-01-04', minutes: 240, note: label, tentative: false }])
    }
  ])
  marker.projectId = project.id
  return { a, b, c, project }
}
function marks(projectId = marker.projectId) {
  return db.listProjects().find((p) => p.id === projectId)?.markers ?? []
}
it('keeps overlapping projects independent, across edits, splitting, removal and restoring a project', () => {
  const { project } = seed()
  const log = ledger(db)
  const [other] = log.save([{ ...draft(), name: '第二个项目', id: undefined, expectedUpdatedAt: undefined }])
  const forOther = {
    ...marker,
    projectId: other.id,
    value: { color: MARKER_COLORS[0], note: '只给第二个项目' }
  }
  log.run(marker)
  log.run(forOther, member)
  expect(marks(project.id)[0].note).toBe(note)
  expect(marks(other.id)[0].note).toBe('只给第二个项目')
  expect(() => log.run({ ...forOther, expectedVersion: marks(project.id)[0].version, value: null })).toThrow(
    '已变化'
  )
  const updated = db.listProjects().find((p) => p.id === project.id)!
  const bar = bars().find((b) => b.project.id === project.id && b.personId === project.ownerId)!
  const next = save(splitStage(draftFor(updated, db.listAllocations()), bar, date))
  expect(next.markers).toEqual(marks(project.id))
  expect(marks(project.id)).toHaveLength(1)
  log.delete(project.id, next.updatedAt)
  expect(marks(project.id)).toHaveLength(0)
  log.run({ kind: 'undo' })
  expect(marks(project.id)[0].note).toBe(note)
  expect(marks(other.id)[0].note).toBe('只给第二个项目')
  log.run({ ...marker, value: null, expectedVersion: marks(project.id)[0].version })
  expect(marks(project.id)).toHaveLength(0)
  expect(marks(other.id)[0].note).toBe('只给第二个项目')
})
function bars() {
  return buildPersonTimelineLayout(db.getSnapshot('test')).flatMap((r) => r.bars)
}
const draft = () => draftFor(db.listProjects()[0], db.listAllocations())
function save(next: SaveProjectPayload) {
  return ledger(db).save([projectInput(next, { isSafeFilename: () => true })])[0]
}

it('cuts before a date across a weekend, preserving partial days, budget, status and the other member', async () => {
  const { a, b, project } = seed()
  const original = draft()
  const stage = bars().find((v) => v.personId === a.id)!
  expect(cutPreview(stage.allocations, date)).toEqual({
    before: 960,
    after: 690,
    lastLeft: '2027-01-01',
    firstRight: '2027-01-04'
  })
  expect(() => splitStage(original, stage, stage.startDate)).toThrow()
  expect(() => splitStage(original, stage, '2027-01-06')).toThrow()
  expect(() => splitStage(original, stage, '2026-12-32')).toThrow()
  const changed = save(splitStage(original, stage, date))
  expect(changed).toEqual({ ...project, updatedAt: changed.updatedAt })
  expect(draft().allocations.map(({ segmentId: _, ...row }) => row)).toEqual(original.allocations)
  expect(
    bars()
      .filter((v) => v.personId === a.id)
      .map((v) => [v.note, v.totalMinutes, v.tentative])
  ).toEqual([
    ['精修', 960, true],
    ['精修', 690, true]
  ])
  expect(bars().filter((v) => v.personId === b.id)).toHaveLength(1)
  expect(ledger(db).list()[0].summary).toContain('切开排期')
  const data = db.getSnapshot('test')
  const bytes = await workbook(data)
  const [imported] = await parseWorkbook(bytes.buffer as ArrayBuffer, data)
  save(imported)
  db.close()
  db = new StudioDatabase(file)
  expect(bars()).toHaveLength(3)
  expect(db.listAllocations().filter((r) => r.segmentId).length).toBe(2)
  expect(db.listProjects()[0].items).toEqual(project.items)
})

it('supports several cuts with empty notes, joining and undo/redo interleaved with a marker', () => {
  const { a } = seed('')
  const clips = () => bars().filter((v) => v.personId === a.id)
  save(splitStage(draft(), clips()[0], date))
  const log = ledger(db)
  log.run(marker)
  save(splitStage(draft(), clips()[1], '2027-01-05'))
  expect(clips().map((v) => v.totalMinutes)).toEqual([960, 210, 480])
  expect(new Set(clips().map((v) => v.key)).size).toEqual(3)
  expect(() => splitStage(draft(), clips()[1], '2027-01-04')).toThrow()
  log.run({ kind: 'undo' })
  expect(clips().length).toBe(2)
  log.run({ kind: 'undo' })
  expect(marks()).toEqual([])
  log.run({ kind: 'undo' })
  expect(clips().length).toBe(1)
  for (let i = 0; i < 3; i++) log.run({ kind: 'redo' })
  expect(clips().length).toBe(3)
  expect(marks()[0].note).toEqual(note)
  save(joinPrevious(draft(), clips()[2]))
  save(joinPrevious(draft(), clips()[1]))
  expect(clips().map((v) => v.totalMinutes)).toEqual([1650])
})

it('moves, edits, resizes and removes only the selected clip, preserving other clips across batch operations', () => {
  const { a, c } = seed()
  const clips = () => bars().filter((v) => v.personId === a.id)
  save(splitStage(draft(), clips()[0], date))
  const left = clips()[0],
    right = clips()[1]
  const context = () => ({ ...db.getSnapshot('test'), workdays: [1, 2, 3, 4, 5] })
  save(
    buildMoveBarPayload({
      project: right.project,
      sourcePersonId: a.id,
      sourceNote: right.note,
      segmentId: right.segmentId,
      targetPersonId: a.id,
      deltaDays: 1,
      allAllocations: db.listAllocations()
    })
  )
  expect(clips()[1].startDate).toBe('2027-01-05')
  expect(clips()[1].endDate).toBe('2027-01-06')
  expect(clips()[0].startDate).toBe(left.startDate)
  const common = () => ({
    project: db.listProjects()[0],
    allAllocations: db.listAllocations(),
    personId: a.id,
    segmentId: right.segmentId,
    segmentNote: '精修'
  })
  expect(() =>
    buildMoveBarPayload({
      ...common(),
      sourcePersonId: a.id,
      targetPersonId: a.id,
      sourceNote: right.note,
      deltaDays: -5
    })
  ).toThrow('其他阶段')
  save(
    buildResizeBarPayload({
      ...common(),
      person: a,
      newSegStart: '2027-01-05',
      newSegEnd: '2027-01-07',
      workdays: context().workdays
    })
  )
  expect(clips().map((v) => v.totalMinutes)).toEqual([960, 1170])
  save(buildToggleBarTentativePayload({ ...common(), tentative: false }))
  expect(clips().map((v) => v.tentative)).toEqual([true, false])
  expect(previousClip(draft(), clips()[1])).toBeNull()
  save(buildUpdateBarNotePayload({ ...common(), oldNote: '精修', newNote: '拆件' }))
  expect(clips().map((v) => v.note)).toEqual(['精修', '拆件'])
  save(
    buildAddCollaboratorPayload({
      ...common(),
      collaborator: c,
      startDate: '2027-01-06',
      targetMinutes: 360,
      workdays: context().workdays
    })
  )
  expect(clips()[1].segmentId).toBe(right.segmentId)
  save(batchBars([clips()[0]], db.listAllocations(), -1, '', false)[0])
  expect(clips()[1].startDate).toBe('2027-01-05')
  save(withoutStage(draft(), clips()[1]))
  expect(clips().map((v) => v.totalMinutes)).toEqual([960])
})
