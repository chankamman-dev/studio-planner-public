import { describe, expect, it } from 'vitest'
import {
  computePersonDaySummary,
  computeProjectHoursSummary,
  formatHoursWithUnit,
  generateProjectSchedule,
  validateProjectDraft
} from './scheduler'
import { Allocation, DEFAULT_WORKDAYS, Person, Project, SaveProjectPayload } from './types'

const personA: Person = {
  id: 'p1',
  name: '林小川',
  dailyCapacityMinutes: 360, // 6h
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z'
}

const personB: Person = {
  id: 'p2',
  name: '周念',
  dailyCapacityMinutes: 360, // 6h
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z'
}

function makeProject(partial: Partial<Project> & { id: string; name: string; ownerId: string }): Project {
  return {
    plannedMinutes: 360,
    startDate: '2026-12-07',
    endDate: '2026-12-07',
    color: '#2563EB',
    notes: '',
    code: '',
    status: '',
    grade: '',
    ip: '',
    sku: '',
    skuCount: 0,
    hoursPerSku: 0,
    deadlineDate: '',
    milestones: [],
    projectType: '',
    priority: '',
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

// 2026-12-07 = Monday, 2026-12-08 = Tuesday, 2026-12-09 = Wednesday, 2026-12-10 = Thursday
// 2026-12-12 = Saturday (non-workday)

describe('Studio Planner scheduling & validation rules', () => {
  it('Scenario 1: Basic scheduling — 12h over Mon-Tue with 6h/day capacity', () => {
    const res = generateProjectSchedule({
      ownerId: personA.id,
      plannedMinutes: 720, // 12h
      startDate: '2026-12-07',
      endDate: '2026-12-08',
      personDailyCapacityMinutes: 360,
      workdays: DEFAULT_WORKDAYS,
      existingAllocations: []
    })

    expect(res.allocations).toEqual([
      { personId: personA.id, date: '2026-12-07', minutes: 360 },
      { personId: personA.id, date: '2026-12-08', minutes: 360 }
    ])
    expect(res.scheduledMinutes).toBe(720)
    expect(res.unscheduledMinutes).toBe(0)
    expect(res.insufficientCapacity).toBe(false)
  })

  it('Scenario 2: Multi-project stacking — 4h used on Mon, 8h new project fills Mon 2h + Tue 6h', () => {
    const existing: Allocation[] = [
      {
        id: 'a1',
        projectId: 'proj-a',
        personId: personA.id,
        date: '2026-12-07',
        minutes: 240 // 4h
      }
    ]

    const res = generateProjectSchedule({
      ownerId: personA.id,
      plannedMinutes: 480, // 8h
      startDate: '2026-12-07',
      endDate: '2026-12-08',
      personDailyCapacityMinutes: 360,
      workdays: DEFAULT_WORKDAYS,
      existingAllocations: existing
    })

    expect(res.allocations).toEqual([
      { personId: personA.id, date: '2026-12-07', minutes: 120 }, // 2h
      { personId: personA.id, date: '2026-12-08', minutes: 360 }  // 6h
    ])
    expect(res.unscheduledMinutes).toBe(0)
    // Existing allocation array is untouched
    expect(existing[0].minutes).toBe(240)
  })

  it('Scenario 3: Insufficient capacity & manual over-allocation warning', () => {
    // 8h project allowed only on Monday (6h capacity)
    const gen = generateProjectSchedule({
      ownerId: personA.id,
      plannedMinutes: 480,
      startDate: '2026-12-07',
      endDate: '2026-12-07',
      personDailyCapacityMinutes: 360,
      workdays: DEFAULT_WORKDAYS,
      existingAllocations: []
    })

    expect(gen.allocations).toEqual([{ personId: personA.id, date: '2026-12-07', minutes: 360 }])
    expect(gen.scheduledMinutes).toBe(360)
    expect(gen.unscheduledMinutes).toBe(120) // 2h unscheduled
    expect(gen.insufficientCapacity).toBe(true)

    // User manually sets Monday to 8h -> valid (allowed with warning), conflict detected
    const manualPayload: SaveProjectPayload = {
      name: '限定手办头雕',
      ownerId: personA.id,
      plannedMinutes: 480,
      startDate: '2026-12-07',
      endDate: '2026-12-07',
      color: '#2563EB',
      notes: '',
      allocations: [{ date: '2026-12-07', minutes: 480 }]
    }

    const validation = validateProjectDraft({
      payload: manualPayload,
      people: [personA],
      existingProjects: [],
      existingAllocations: [],
      workdays: DEFAULT_WORKDAYS
    })

    expect(validation.valid).toBe(true)
    expect(validation.conflicts).toHaveLength(1)
    expect(validation.conflicts[0]).toMatchObject({
      date: '2026-12-07',
      capacityMinutes: 360,
      totalMinutes: 480,
      overMinutes: 120,
      kind: 'overload'
    })

    // Calendar cell reflects 8 / 6h overload
    const projectMap = new Map<string, Project>([
      [
        'proj-1',
        makeProject({
          id: 'proj-1',
          name: '限定手办头雕',
          ownerId: personA.id,
          plannedMinutes: 480,
          startDate: '2026-12-07',
          endDate: '2026-12-07',
          color: '#2563EB'
        })
      ]
    ])
    const cell = computePersonDaySummary({
      person: personA,
      date: '2026-12-07',
      workdays: DEFAULT_WORKDAYS,
      allocations: [
        { id: 'alloc-1', projectId: 'proj-1', personId: personA.id, date: '2026-12-07', minutes: 480 }
      ],
      projectsById: projectMap
    })
    expect(cell.status).toBe('overload')
    expect(cell.totalMinutes).toBe(480)
    expect(cell.capacityMinutes).toBe(360)
    expect(cell.overMinutes).toBe(120)
  })

  it('Scenario 4: Re-generating excludes own old allocations and does not duplicate; shrinking total below scheduled blocks save', () => {
    const existingAllocations: Allocation[] = [
      { id: 'a1', projectId: 'proj-edit', personId: personA.id, date: '2026-12-07', minutes: 360 },
      { id: 'a2', projectId: 'proj-edit', personId: personA.id, date: '2026-12-08', minutes: 240 }
    ]

    // Regenerating for the same project must exclude its own old allocations
    const first = generateProjectSchedule({
      ownerId: personA.id,
      plannedMinutes: 600,
      startDate: '2026-12-07',
      endDate: '2026-12-09',
      editingProjectId: 'proj-edit',
      personDailyCapacityMinutes: 360,
      workdays: DEFAULT_WORKDAYS,
      existingAllocations
    })
    const second = generateProjectSchedule({
      ownerId: personA.id,
      plannedMinutes: 600,
      startDate: '2026-12-07',
      endDate: '2026-12-09',
      editingProjectId: 'proj-edit',
      personDailyCapacityMinutes: 360,
      workdays: DEFAULT_WORKDAYS,
      existingAllocations
    })

    expect(first.allocations).toEqual([
      { personId: personA.id, date: '2026-12-07', minutes: 360 },
      { personId: personA.id, date: '2026-12-08', minutes: 240 }
    ])
    expect(second.allocations).toEqual(first.allocations)

    // Reducing total planned hours to 8h (480m) while draft still has 10h (600m) blocks save
    const shrinkValidation = validateProjectDraft({
      payload: {
        id: 'proj-edit',
        name: '盲盒素体调整',
        ownerId: personA.id,
        plannedMinutes: 480,
        startDate: '2026-12-07',
        endDate: '2026-12-09',
        color: '#0D9488',
        notes: '',
        allocations: [
          { date: '2026-12-07', minutes: 360 },
          { date: '2026-12-08', minutes: 240 }
        ]
      },
      people: [personA],
      existingProjects: [],
      existingAllocations,
      workdays: DEFAULT_WORKDAYS
    })
    expect(shrinkValidation.valid).toBe(false)
    expect(shrinkValidation.blockingErrors.some((e) => e.includes('超过计划总工时'))).toBe(true)
  })

  it('Blocks save when shortening project range leaves allocations outside bounds', () => {
    const res = validateProjectDraft({
      payload: {
        id: 'p-range',
        name: '特典底座',
        ownerId: personA.id,
        plannedMinutes: 600,
        startDate: '2026-12-07',
        endDate: '2026-12-08', // shortened from Dec 10
        color: '#2563EB',
        notes: '',
        allocations: [
          { date: '2026-12-07', minutes: 360 },
          { date: '2026-12-10', minutes: 180 } // out of range!
        ]
      },
      people: [personA],
      existingProjects: [],
      existingAllocations: [],
      workdays: DEFAULT_WORKDAYS
    })

    expect(res.valid).toBe(false)
    expect(res.outOfRangeDates).toEqual(['2026-12-10'])
  })

  it('Detects owner migration and recalculates conflicts for new owner', () => {
    const existingProject: Project = makeProject({
      id: 'proj-1',
      name: '涂装打样',
      ownerId: personA.id,
      plannedMinutes: 360,
      startDate: '2026-12-07',
      endDate: '2026-12-08',
      color: '#D97706'
    })
    const existingAllocations: Allocation[] = [
      { id: 'a-old', projectId: 'proj-1', personId: personA.id, date: '2026-12-07', minutes: 360 },
      { id: 'b-busy', projectId: 'proj-other', personId: personB.id, date: '2026-12-07', minutes: 240 }
    ]

    const res = validateProjectDraft({
      payload: {
        id: 'proj-1',
        name: '涂装打样',
        ownerId: personB.id,
        plannedMinutes: 360,
        startDate: '2026-12-07',
        endDate: '2026-12-08',
        color: '#D97706',
        notes: '',
        allocations: [{ date: '2026-12-07', minutes: 360 }]
      },
      people: [personA, personB],
      existingProjects: [existingProject],
      existingAllocations,
      workdays: DEFAULT_WORKDAYS
    })

    expect(res.valid).toBe(true)
    expect(res.ownerChanged).toBe(true)
    expect(res.previousOwnerId).toBe(personA.id)
    expect(res.conflicts).toHaveLength(1)
    expect(res.conflicts[0]).toMatchObject({
      date: '2026-12-07',
      otherProjectsMinutes: 240,
      thisProjectMinutes: 360,
      totalMinutes: 600,
      overMinutes: 240,
      kind: 'overload'
    })
  })

  it('Handles non-workday rest and manual non-workday conflict without divide-by-zero', () => {
    const projects = new Map<string, Project>([
      [
        'p1',
        makeProject({
          id: 'p1',
          name: '紧急修件',
          ownerId: personA.id,
          plannedMinutes: 180,
          startDate: '2026-12-12',
          endDate: '2026-12-12',
          color: '#E11D48'
        })
      ]
    ])

    const restCell = computePersonDaySummary({
      person: personA,
      date: '2026-12-12', // Saturday
      workdays: DEFAULT_WORKDAYS,
      allocations: [],
      projectsById: projects
    })
    expect(restCell.status).toBe('rest')
    expect(restCell.capacityMinutes).toBe(0)

    const conflictCell = computePersonDaySummary({
      person: personA,
      date: '2026-12-12', // Saturday
      workdays: DEFAULT_WORKDAYS,
      allocations: [
        { id: 'a-sat', projectId: 'p1', personId: personA.id, date: '2026-12-12', minutes: 180 }
      ],
      projectsById: projects
    })
    expect(conflictCell.status).toBe('non_workday_conflict')
    expect(conflictCell.capacityMinutes).toBe(0)
    expect(conflictCell.totalMinutes).toBe(180)
    expect(conflictCell.overMinutes).toBe(180)
  })

  it('Computes project hours summary accurately (20h planned, 16h scheduled -> 4h unscheduled)', () => {
    const summary = computeProjectHoursSummary(1200, [
      { minutes: 360 },
      { minutes: 360 },
      { minutes: 240 }
    ])
    expect(summary).toEqual({
      plannedMinutes: 1200,
      scheduledMinutes: 960,
      unscheduledMinutes: 240
    })
    expect(formatHoursWithUnit(90)).toBe('1.5h')
    expect(formatHoursWithUnit(360)).toBe('6h')
  })

  it('Allows backlog projects with unset planned hours (0) and unset dates when unscheduled, but blocks allocations until filled', () => {
    const okBacklog = validateProjectDraft({
      payload: {
        name: '待排期项目',
        ownerId: personA.id,
        plannedMinutes: 0,
        startDate: '',
        endDate: '',
        color: '#2563EB',
        notes: '',
        allocations: []
      },
      people: [personA],
      existingProjects: [],
      existingAllocations: [],
      workdays: DEFAULT_WORKDAYS
    })
    expect(okBacklog.valid).toBe(true)

    const blockedWithAlloc = validateProjectDraft({
      payload: {
        name: '待排期项目',
        ownerId: personA.id,
        plannedMinutes: 0,
        startDate: '',
        endDate: '',
        color: '#2563EB',
        notes: '',
        allocations: [{ date: '2026-12-07', minutes: 120 }]
      },
      people: [personA],
      existingProjects: [],
      existingAllocations: [],
      workdays: DEFAULT_WORKDAYS
    })
    expect(blockedWithAlloc.valid).toBe(false)
  })
})
