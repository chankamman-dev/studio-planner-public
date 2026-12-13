import { test, expect } from 'vitest'
import type { Allocation, Project, WorkspaceSnapshot } from '@shared/types'
import { commandIndex } from './commands'
import { draftFor, withoutStage } from './projectActions'
import { getPoolReviewBadge } from './projectNode'

const project: Project = {
  id: 'one',
  ownerId: 'a',
  name: '旅行日历',
  code: 'F-014',
  status: '建模中',
  grade: 'S',
  ip: '小拍',
  sku: '1',
  skuCount: 1,
  hoursPerSku: 8,
  plannedMinutes: 1440,
  startDate: '2026-12-30',
  endDate: '2027-01-04',
  deadlineDate: '2027-01-03',
  createdAt: 'creation',
  updatedAt: 'revision',
  color: '#386bff',
  notes: '内部备注',
  images: [],
  milestones: [{ id: '1', label: '模型 R1', date: '2026-12-31' }],
  items: [{ id: 'sku', name: '冬季限定', hours: 8, ownerId: 'b', status: '建模中', images: [], rounds: [] }],
  projectType: '盲盒',
  priority: '',
  launchMonth: '',
  redWaxDate: '',
  cargoDate: '',
  illustrator: '',
  projectManager: '',
  licensor: '',
  modelGroup: '原型一组'
}
const first: Allocation = {
  id: '1',
  projectId: 'one',
  personId: 'a',
  date: '2026-12-30',
  minutes: 480,
  note: '初稿'
}
const second: Allocation = {
  ...first,
  id: '2',
  personId: 'b',
  date: '2027-01-04',
  minutes: 480,
  note: '精修',
  tentative: true
}

test('a quick edit carries the concurrency token, figures and only the selected project', () => {
  const draft = draftFor(project, [first, second, { ...first, id: '3', projectId: 'other' }])
  expect(draft.expectedUpdatedAt).toBe('revision')
  expect(draft.items).toEqual(project.items)
  expect(draft.allocations).toHaveLength(2)
  expect(draft.allocations[1].tentative).toBe(true)
  const removed = withoutStage(draft, { personId: 'a', note: '初稿' })
  expect(removed.startDate).toBe(second.date)
  expect(removed.allocations).toEqual(draft.allocations.slice(1))
  expect(removed.plannedMinutes).toBe(project.plannedMinutes)
  const empty = withoutStage(removed, { personId: 'b', note: '精修' })
  expect([empty.startDate, empty.endDate, empty.allocations]).toEqual(['', '', []])
  expect(draft.allocations).toHaveLength(2)
})

test('removing a stage keeps user-defined date margins and another member sharing its label', () => {
  const original = draftFor({ ...project, startDate: '2026-12-28', endDate: '2027-01-08' }, [
    first,
    { ...second, note: '初稿' }
  ])
  const result = withoutStage(original, { personId: 'b', note: '初稿' })
  expect(result.allocations).toHaveLength(1)
  expect(result.allocations[0].personId).toBe('a')
  expect(result.startDate).toBe('2026-12-28')
  expect(result.endDate).toBe('2027-01-08')
})

test('weekly commands include both week boundaries across years and locate the next overload', () => {
  const data: WorkspaceSnapshot = {
    meta: { today: '2027-01-01', dbPath: '', attachmentsDir: '', appVersion: '' },
    settings: { workdays: [1, 2, 3, 4, 5], showOverload: true, defaultDailyCapacityMinutes: 480 },
    people: [
      { id: 'a', name: '小溪', dailyCapacityMinutes: 360, createdAt: '', updatedAt: '' },
      { id: 'b', name: '小雪', dailyCapacityMinutes: 480, createdAt: '', updatedAt: '' }
    ],
    projects: [
      project,
      { ...project, id: 'two', deadlineDate: '2026-12-28' },
      { ...project, id: 'late', deadlineDate: '2027-01-04' },
      { ...project, id: 'done', status: '模型已完成' },
      { ...project, id: 'paused', status: '暂停' }
    ],
    allocations: [first, second, { ...first, id: '3', date: '2027-01-02', minutes: 120 }]
  }
  const index = commandIndex(data)
  expect([index.monday, index.sunday]).toEqual(['2026-12-28', '2027-01-03'])
  expect(index.due.map((x) => x.p.id)).toEqual(['two', 'one'])
  expect(index.risks).toHaveLength(1)
  expect(index.risks[0].count).toBe(2)
  expect(index.risks[0].first).toEqual({ date: '2027-01-02', over: 120 })
  for (const key of ['小溪', '小雪', '冬季限定', '原型一组', 'f-014', '精修'])
    expect(index.indexed[0].keywords).toContain(key)
})

test('milestone preview uses the nearest pending date and marks past projects', () => {
  expect(getPoolReviewBadge(project, '2026-12-30')).toEqual({ text: '模型 R1 2026-12-31', highlight: true })
  expect(getPoolReviewBadge(project, '2027-01-01')).toEqual({ text: '截止 2027-01-03', highlight: true })
  expect(getPoolReviewBadge(project, '2027-01-04')?.highlight).toBe(false)
})
