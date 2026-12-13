import { test, expect } from 'vitest'
import { buildPersonTimelineLayout } from '@shared/timeline'
import type { Project, Allocation } from '@shared/types'
import { edgeSpeed, planDrop } from './dragPlan'

const people = ['园园', '小柏'].map((name, i) => ({
  id: 'p' + i,
  name,
  dailyCapacityMinutes: i ? 360 : 480,
  createdAt: '',
  updatedAt: ''
}))
const project: Project = {
  id: 'test',
  name: '盲盒',
  ownerId: 'p0',
  plannedMinutes: 1440,
  startDate: '',
  endDate: '',
  color: '#6286ef',
  status: '建模中',
  grade: 'S',
  skuCount: 0,
  hoursPerSku: 0,
  deadlineDate: '',
  images: [],
  milestones: [],
  createdAt: '',
  updatedAt: '2',
  notes: '',
  code: '',
  ip: '',
  sku: '',
  projectType: '',
  priority: '',
  launchMonth: '',
  redWaxDate: '',
  cargoDate: '',
  illustrator: '',
  projectManager: '',
  licensor: '',
  modelGroup: ''
}
const monday = '2026-12-14'
const context = (allocations: Allocation[] = []) => ({
  people,
  projects: [project],
  allocations,
  workdays: [1, 2, 3, 4, 5]
})
const original = { id: 'a', projectId: 'test', personId: 'p0', date: monday, minutes: 480, note: '原型' }
const bar = buildPersonTimelineLayout(context([original]))[0].bars[0]
const move = { mode: 'move' as const, bar, personId: 'p1', delta: 0 }

test('pool preview uses the generated dates and actual capacity, including skipped dates', () => {
  const plan = planDrop(
    { mode: 'pool', project, personId: 'p1', date: '2026-12-13' },
    context([{ ...original, personId: 'p1', projectId: 'busy' }])
  )
  expect(plan.start).toBe('2026-12-15')
  expect(plan.end).toBe('2026-12-18')
  expect(plan.payload?.allocations).toHaveLength(4)
  expect(plan.label).toContain('3 人天')
  expect(plan.payload?.expectedUpdatedAt).toBe(project.updatedAt)
  expect(plan.warning).toBeUndefined()
})

test('cross-row moves retain effort, surface capacity and weekend conflicts, and block stage collisions', () => {
  const plan = planDrop(move, context([original]))
  expect(plan.payload?.allocations[0].personId).toBe('p1')
  expect(plan.warning).toContain('超负荷')
  expect(plan.payload?.allocations[0].minutes).toBe(480)
  expect(planDrop({ ...move, delta: 5 }, context([original])).warning).toContain('休息日')
  const conflict = planDrop(move, context([original, { ...original, personId: 'p1', note: '上色' }]))
  expect(conflict.error).toContain('其他阶段')
  expect(conflict.payload).toBeUndefined()
  expect(
    planDrop({ ...move, bar: { ...bar, project: { ...project, updatedAt: '1' } } }, context([original])).error
  ).toContain('重新拖动')
})

test('resize snaps to actual working days and confirms only new conflicts', () => {
  const action = { ...move, mode: 'resize-right' as const, personId: 'p0', delta: 6 }
  const plan = planDrop(action, context([original, { ...original, projectId: 'other' }]))
  expect(plan.end).toBe('2026-12-18')
  expect(plan.warning).toBeUndefined()
  expect(plan.payload?.allocations).toHaveLength(5)
  expect(planDrop({ ...action, delta: 0 }, context([original])).payload).toBeUndefined()
  expect(planDrop({ mode: 'pool', project, personId: 'p0', date: monday }, context([original])).append).toBe(
    true
  )
})

test('edge scrolling is confined to the visible date area', () => {
  expect(edgeSpeed(90, 100, 600)).toBe(0)
  expect(edgeSpeed(101, 100, 600)).toBeLessThan(0)
  expect(edgeSpeed(300, 100, 600)).toBe(0)
  expect(edgeSpeed(595, 100, 600)).toBeGreaterThan(0)
  expect(edgeSpeed(601, 100, 600)).toBe(0)
})
