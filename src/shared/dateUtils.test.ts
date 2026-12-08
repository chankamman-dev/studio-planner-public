import { describe, expect, it } from 'vitest'
import {
  addDays,
  enumerateDatesInclusive,
  getIsoWeekday,
  getTodayShanghai,
  getWeekDates,
  isValidDateStr,
  isWorkday
} from './dateUtils'

describe('dateUtils', () => {
  it('validates real calendar dates and rejects invalid ones', () => {
    expect(isValidDateStr('2026-12-08')).toBe(true)
    expect(isValidDateStr('2024-02-29')).toBe(true)
    expect(isValidDateStr('2026-02-29')).toBe(false)
    expect(isValidDateStr('2026-13-01')).toBe(false)
    expect(isValidDateStr('2026-12-8')).toBe(false)
    expect(isValidDateStr('invalid')).toBe(false)
  })

  it('computes Monday-Sunday week dates without timezone drift', () => {
    // 2026-12-08 is Tuesday
    expect(getIsoWeekday('2026-12-08')).toBe(2)
    expect(getWeekDates('2026-12-08')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13'
    ])
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('enumerates inclusive date ranges and identifies workdays', () => {
    expect(enumerateDatesInclusive('2026-12-07', '2026-12-09')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09'
    ])
    expect(isWorkday('2026-12-07', [1, 2, 3, 4, 5])).toBe(true) // Monday
    expect(isWorkday('2026-12-12', [1, 2, 3, 4, 5])).toBe(false) // Saturday
  })

  it('formats today in Asia/Shanghai regardless of UTC midnight boundary', () => {
    // 2026-12-07T16:30:00Z is 2026-12-08 00:30:00 in Asia/Shanghai
    const utcMoment = new Date('2026-12-07T16:30:00.000Z')
    expect(getTodayShanghai(utcMoment)).toBe('2026-12-08')
  })
})
