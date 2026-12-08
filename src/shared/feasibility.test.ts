import { describe, expect, it } from 'vitest'
import { enumerateDatesInclusive, isWorkday } from './dateUtils'
import { evaluateProjectFeasibility, parseSkuCount } from './feasibility'
import { DEFAULT_WORKDAYS } from './types'

describe('feasibility & SKU estimation', () => {
  it('parses SKU strings cleanly', () => {
    expect(parseSkuCount('8+1')).toBe(9)
    expect(parseSkuCount('6+1')).toBe(7)
    expect(parseSkuCount('8+2')).toBe(10)
    expect(parseSkuCount('8')).toBe(8)
    expect(parseSkuCount('')).toBe(0)
  })

  it('accurately computes a 9-SKU x 40h = 360h gap vs 2026-12-08 ~ 2027-01-29 deadline', () => {
    // 39 workdays between 2026-12-08 and 2027-01-29 => 312h max for 1 person
    const workdates = enumerateDatesInclusive('2026-12-08', '2027-01-29').filter((d) =>
      isWorkday(d, DEFAULT_WORKDAYS)
    )
    expect(workdates).toHaveLength(39)

    const soloAllocs = workdates.map((date) => ({ date, minutes: 480 })) // 312h

    const report = evaluateProjectFeasibility({
      plannedMinutes: 9 * 40 * 60, // 360h = 21600m
      skuCount: 9,
      hoursPerSku: 40,
      startDate: '2026-12-08',
      deadlineDate: '2027-01-29',
      allocations: soloAllocs,
      ownerDailyCapacityMinutes: 480,
      workdays: DEFAULT_WORKDAYS,
      today: '2026-12-08'
    })

    expect(report.workdaysUntilDeadline).toBe(39)
    expect(report.singlePersonMaxMinutes).toBe(312 * 60)
    expect(report.scheduledMinutes).toBe(312 * 60)
    expect(report.unscheduledMinutes).toBe(48 * 60) // 48h gap
    expect(report.unscheduledPersonDays).toBe(6)
    expect(report.unscheduledSkus).toBe(1.2)
    expect(report.minPeopleNeeded).toBe(2)
    expect(report.projectedSoloEndDate).toBe('2027-02-08')
    expect(report.status).toBe('gap')
  })

  it('detects overdue workdays when scheduled past deadline', () => {
    const report = evaluateProjectFeasibility({
      plannedMinutes: 4800, // 80h
      skuCount: 2,
      hoursPerSku: 40,
      startDate: '2026-12-07',
      deadlineDate: '2026-12-11', // Friday
      allocations: [
        { date: '2026-12-07', minutes: 480 },
        { date: '2026-12-14', minutes: 480 }, // Mon (+1 workday)
        { date: '2026-12-15', minutes: 480 }  // Tue (+2 workdays)
      ],
      ownerDailyCapacityMinutes: 480,
      workdays: DEFAULT_WORKDAYS,
      today: '2026-12-08'
    })

    expect(report.overdueWorkdays).toBe(2)
    expect(report.status).toBe('gap_and_overdue')
  })
})
