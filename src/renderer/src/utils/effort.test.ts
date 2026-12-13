import { scheduleNewStage } from '@shared/timeline'
import { addDays, getIsoWeekday } from '@shared/dateUtils'
import { expect, test } from 'vitest'
import { effortDays, effortMinutes } from './effort'

test('days reflect individual capacity and keep the half-hour scheduling unit', () => {
  expect(effortMinutes('3', 480)).toBe(1440)
  expect(effortMinutes('3', 360)).toBe(1080)
  expect(effortMinutes('0.5', 450)).toBe(240)
  for (const value of ['0', '', 'NaN', 'Infinity', '-1', '1000000000']) {
    expect(effortMinutes(value, 480)).toBe(0)
  }
})

test('opening and accepting an existing estimate preserves partial days exactly', () => {
  for (let capacity = 30; capacity <= 1440; capacity += 30) {
    for (const total of [30, 150, 420, 450, 1230, 17760]) {
      expect(effortMinutes(effortDays(total, capacity), capacity)).toBe(total)
    }
  }
})

test('a 74-day stage skips existing commitments and weekends beyond 120 calendar days', () => {
  const person = { id: 'one', name: 'A', dailyCapacityMinutes: 480, createdAt: '', updatedAt: '' }
  const start = '2026-12-14'
  const busy = Array.from({ length: 42 }, (_, i) => ({
    id: String(i),
    projectId: 'other',
    personId: 'one',
    date: addDays(start, i),
    minutes: 480
  }))
  const rows = scheduleNewStage(person, start, effortMinutes('74', 480), '', [], busy, [1, 2, 3, 4, 5])
  expect(rows).toHaveLength(74)
  expect(rows[0].date).toBe(addDays(start, 42))
  expect(rows.every((r) => getIsoWeekday(r.date) <= 5)).toBe(true)
})
