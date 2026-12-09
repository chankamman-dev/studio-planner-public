import { describe, expect, it } from 'vitest'
import {
  buildDropProjectPayload,
  buildMoveBarPayload,
  buildPersonTimelineLayout,
  buildResizeBarPayload,
  buildToggleBarTentativePayload,
  buildUpdateBarNotePayload,
  diffDays
} from './timeline'
import { Allocation, DEFAULT_WORKDAYS, Person, Project } from './types'

const p1: Person = {
  id: 'p1',
  name: '林小川',
  dailyCapacityMinutes: 480, // 8h
  createdAt: '',
  updatedAt: ''
}

const p2: Person = {
  id: 'p2',
  name: '周念',
  dailyCapacityMinutes: 480, // 8h
  createdAt: '',
  updatedAt: ''
}

function makeProject(partial: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    name: '森系盲盒第一弹',
    ownerId: p1.id,
    plannedMinutes: 0,
    startDate: '',
    endDate: '',
    color: '#7C3AED',
    notes: '',
    code: 'SP001',
    status: '建模中',
    grade: 'S',
    ip: '森系原创',
    sku: '8+1',
    skuCount: 0,
    hoursPerSku: 0,
    deadlineDate: '',
    milestones: [],
    projectType: '雕像化盲盒',
    priority: '1',
    launchMonth: '',
    redWaxDate: '',
    cargoDate: '',
    illustrator: '',
    projectManager: '',
    licensor: '',
    modelGroup: '',
    images: [],
    createdAt: '',
    updatedAt: '',
    ...partial
  }
}

describe('timeline drag/drop/resize & multi-person layout engine', () => {
  it('computes day differences accurately across month/year boundaries', () => {
    expect(diffDays('2026-12-07', '2026-12-11')).toBe(4)
    expect(diffDays('2026-12-30', '2027-01-02')).toBe(3)
  })

  it('drops an unscheduled backlog project onto a person and schedules 5 workdays at 8h/day', () => {
    const project = makeProject({ plannedMinutes: 0, startDate: '', endDate: '' })
    const payload = buildDropProjectPayload({
      project,
      targetPerson: p1,
      dropDate: '2026-12-07', // Monday
      allAllocations: [],
      workdays: DEFAULT_WORKDAYS
    })

    expect(payload.ownerId).toBe(p1.id)
    expect(payload.startDate).toBe('2026-12-07')
    expect(payload.endDate).toBe('2026-12-11')
    expect(payload.plannedMinutes).toBe(2400) // 5 * 8h = 40h
    expect(payload.allocations).toHaveLength(5)
    expect(payload.allocations.every((a) => a.personId === p1.id && a.minutes === 480)).toBe(true)
  })

  it('supports dropping an already-scheduled project onto a SECOND person for multi-person collaboration', () => {
    const project = makeProject({
      ownerId: p1.id,
      plannedMinutes: 1440, // 24h
      startDate: '2026-12-07',
      endDate: '2026-12-09'
    })
    const existingAllocs: Allocation[] = [
      { id: 'a1', projectId: project.id, personId: p1.id, date: '2026-12-07', minutes: 480 },
      { id: 'a2', projectId: project.id, personId: p1.id, date: '2026-12-08', minutes: 480 },
      { id: 'a3', projectId: project.id, personId: p1.id, date: '2026-12-09', minutes: 480 }
    ]

    // Drop same project onto p2 starting Tue (12-08) for 3 workdays
    const payload = buildDropProjectPayload({
      project,
      targetPerson: p2,
      dropDate: '2026-12-08',
      allAllocations: existingAllocs,
      workdays: DEFAULT_WORKDAYS,
      defaultWorkdaySpan: 3
    })

    // Lead owner stays p1; BOTH p1 and p2 have allocations!
    expect(payload.ownerId).toBe(p1.id)
    const p1Allocs = payload.allocations.filter((a) => a.personId === p1.id)
    const p2Allocs = payload.allocations.filter((a) => a.personId === p2.id)
    expect(p1Allocs).toHaveLength(3)
    expect(p2Allocs).toHaveLength(3)
    expect(payload.startDate).toBe('2026-12-07')
    expect(payload.endDate).toBe('2026-12-10')
    expect(payload.plannedMinutes).toBe(2880) // 6 person-days * 8h = 48h

    // Timeline layout renders the project bar on BOTH p1 and p2 rows with isMultiPerson=true
    const newAllocs: Allocation[] = payload.allocations.map((a, idx) => ({
      id: `n-${idx}`,
      projectId: project.id,
      personId: a.personId!,
      date: a.date,
      minutes: a.minutes
    }))
    const rows = buildPersonTimelineLayout({
      people: [p1, p2],
      projects: [{ ...project, startDate: payload.startDate, endDate: payload.endDate }],
      allocations: newAllocs
    })
    expect(rows[0].bars).toHaveLength(1)
    expect(rows[1].bars).toHaveLength(1)
    expect(rows[0].bars[0].isMultiPerson).toBe(true)
    expect(rows[1].bars[0].participantCount).toBe(2)
  })

  it('moves one participant bar horizontally and resizes right edge without touching co-participants', () => {
    const project = makeProject({
      ownerId: p1.id,
      plannedMinutes: 1920, // 32h
      startDate: '2026-12-07',
      endDate: '2026-12-08'
    })
    const existingAllocs: Allocation[] = [
      { id: 'a1', projectId: project.id, personId: p1.id, date: '2026-12-07', minutes: 480 },
      { id: 'a2', projectId: project.id, personId: p1.id, date: '2026-12-08', minutes: 480 },
      { id: 'a3', projectId: project.id, personId: p2.id, date: '2026-12-07', minutes: 480 },
      { id: 'a4', projectId: project.id, personId: p2.id, date: '2026-12-08', minutes: 480 }
    ]

    // Shift p2's bar +2 days
    const moved = buildMoveBarPayload({
      project,
      sourcePersonId: p2.id,
      targetPersonId: p2.id,
      deltaDays: 2,
      allAllocations: existingAllocs
    })
    expect(moved.allocations.filter((a) => a.personId === p1.id).map((a) => a.date)).toEqual([
      '2026-12-07',
      '2026-12-08'
    ])
    expect(moved.allocations.filter((a) => a.personId === p2.id).map((a) => a.date)).toEqual([
      '2026-12-09',
      '2026-12-10'
    ])
    expect(moved.endDate).toBe('2026-12-10')

    // Stretch p1's bar right edge to 2026-12-09 (adds Wed 8h)
    const resized = buildResizeBarPayload({
      project,
      person: p1,
      newSegStart: '2026-12-07',
      newSegEnd: '2026-12-09',
      allAllocations: existingAllocs,
      workdays: DEFAULT_WORKDAYS
    })
    expect(resized.allocations.filter((a) => a.personId === p1.id).map((a) => a.date)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09'
    ])
    expect(resized.plannedMinutes).toBe(2400) // expanded to cover 5 person-days
  })

  it('updates inline bar stage note and separates distinct stage notes into distinct bars', () => {
    const project = makeProject({
      ownerId: p1.id,
      plannedMinutes: 1920,
      startDate: '2026-12-07',
      endDate: '2026-12-10'
    })
    const allocs: Allocation[] = [
      { id: 'a1', projectId: project.id, personId: p1.id, date: '2026-12-07', minutes: 480, note: '' },
      { id: 'a2', projectId: project.id, personId: p1.id, date: '2026-12-08', minutes: 480, note: '' },
      { id: 'a3', projectId: project.id, personId: p2.id, date: '2026-12-09', minutes: 480, note: '' }
    ]

    const updated = buildUpdateBarNotePayload({
      project,
      personId: p1.id,
      oldNote: '',
      newNote: '模型R1反馈修改',
      allAllocations: allocs
    })
    expect(updated.allocations.filter((a) => a.personId === p1.id).every((a) => a.note === '模型R1反馈修改')).toBe(true)
    expect(updated.allocations.filter((a) => a.personId === p2.id).every((a) => a.note === '')).toBe(true)
  })

  it('toggles tentative flag per bar and preserves it across move and resize', () => {
    const project = makeProject({
      ownerId: p1.id,
      plannedMinutes: 1920,
      startDate: '2026-12-07',
      endDate: '2026-12-10'
    })
    const allocs: Allocation[] = [
      { id: 'a1', projectId: project.id, personId: p1.id, date: '2026-12-07', minutes: 480, note: 'R1反馈预估', tentative: false },
      { id: 'a2', projectId: project.id, personId: p1.id, date: '2026-12-08', minutes: 480, note: 'R1反馈预估', tentative: false },
      { id: 'a3', projectId: project.id, personId: p2.id, date: '2026-12-09', minutes: 480, note: '', tentative: false }
    ]

    const toggled = buildToggleBarTentativePayload({
      project,
      personId: p1.id,
      segmentNote: 'R1反馈预估',
      tentative: true,
      allAllocations: allocs
    })
    expect(toggled.allocations.filter((a) => a.personId === p1.id).every((a) => a.tentative === true)).toBe(true)
    expect(toggled.allocations.filter((a) => a.personId === p2.id).every((a) => a.tentative === false)).toBe(true)

    const updatedAllocs: Allocation[] = toggled.allocations.map((a, idx) => ({
      id: `t-${idx}`,
      projectId: project.id,
      personId: a.personId ?? project.ownerId,
      date: a.date,
      minutes: a.minutes,
      note: a.note,
      tentative: a.tentative
    }))
    const rows = buildPersonTimelineLayout({
      people: [p1],
      projects: [project],
      allocations: updatedAllocs
    })
    expect(rows[0].bars).toHaveLength(1)
    expect(rows[0].bars[0].tentative).toBe(true)

    const moved = buildMoveBarPayload({
      project,
      sourcePersonId: p1.id,
      targetPersonId: p1.id,
      sourceNote: 'R1反馈预估',
      deltaDays: 1,
      allAllocations: updatedAllocs
    })
    expect(moved.allocations.filter((a) => a.personId === p1.id).every((a) => a.tentative === true)).toBe(true)

    const resized = buildResizeBarPayload({
      project,
      person: p1,
      segmentNote: 'R1反馈预估',
      newSegStart: '2026-12-07',
      newSegEnd: '2026-12-09',
      allAllocations: updatedAllocs,
      workdays: DEFAULT_WORKDAYS
    })
    expect(resized.allocations.filter((a) => a.personId === p1.id).every((a) => a.tentative === true)).toBe(true)
  })
})
