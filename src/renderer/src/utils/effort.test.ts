import { scheduleNewStage } from '@shared/timeline'
import { addDays, getIsoWeekday } from '@shared/dateUtils'
import { expect, test } from 'vitest'
import { estimateMinutes, dayAmount, daysLabel, workload, effortDays, effortMinutes } from './effort'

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

test('work estimates stay comparable when member capacities differ', () => {
  expect(daysLabel(592 * 60)).toBe('74 人天')
  expect(daysLabel(312 * 60)).toBe('39 人天')
  expect(daysLabel(24 * 60)).toBe('3 人天')
  expect(dayAmount(30)).toBe(0.0625)
  expect(workload(480, 360)).toBe('133%')
  expect(workload(0, 0)).toBe('—')
  expect(workload(30, 0)).toBe('休息日')
  expect(effortDays(480, 240)).toBe('2')
})

test('decimal estimates use the storage precision without changing an existing project', () => {
  expect(estimateMinutes('')).toBe(0)
  expect(estimateMinutes('0.1')).toBe(60)
  expect(estimateMinutes('3.5')).toBe(1680)
  for (const v of ['0', '0.001', '-1', 'nan', 'Infinity', '1e300']) expect(estimateMinutes(v)).toBeNull()
  for (let m = 30; m < 200000; m += 30) expect(estimateMinutes(String(dayAmount(m)))).toBe(m)
})
