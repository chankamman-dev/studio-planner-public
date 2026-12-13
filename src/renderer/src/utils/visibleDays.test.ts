import { expect, test } from 'vitest'
import { visibleDays, summarizeDays } from './visibleDays'

test('visible dates follow scrolling, zoom and partially visible columns', () => {
  expect(visibleDays(784, 784, 56, 105)).toEqual({ first: 14, end: 28 })
  expect(visibleDays(28, 112, 56, 105)).toEqual({ first: 0, end: 2 })
  expect(visibleDays(29, 112, 56, 105)).toEqual({ first: 1, end: 3 })
  expect(visibleDays(2200, 180, 22, 105)).toEqual({ first: 100, end: 105 })
})

test('hidden days do not change the visible workload or its alerts', () => {
  const cells = [
    { dayIdx: 1, totalMinutes: 540, overMinutes: 60 },
    { dayIdx: 2, totalMinutes: 450, overMinutes: 0 },
    { dayIdx: 4, totalMinutes: 60, overMinutes: 60 },
    { dayIdx: 5, totalMinutes: 480, overMinutes: 0 }
  ]
  expect(summarizeDays(cells, { first: 2, end: 5 })).toEqual({ minutes: 510, overloadDays: 1 })
})
