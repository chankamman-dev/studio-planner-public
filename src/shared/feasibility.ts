import {
  addDays,
  enumerateDatesInclusive,
  isValidDateStr,
  isWorkday
} from './dateUtils'
import { DEFAULT_DAILY_CAPACITY_MINUTES } from './types'

/**
 * Parses studio SKU notation into total count:
 * "8+1" -> 9, "6+1" -> 7, "8+2" -> 10, "8" -> 8, "" -> 0.
 */
export function parseSkuCount(skuText: string): number {
  if (!skuText || typeof skuText !== 'string') return 0
  const cleaned = skuText.trim()
  if (!cleaned) return 0
  const plusMatch = /^(\d+)\s*\+\s*(\d+)$/.exec(cleaned)
  if (plusMatch) {
    return Number(plusMatch[1]) + Number(plusMatch[2])
  }
  const numMatch = /^(\d+)$/.exec(cleaned)
  if (numMatch) {
    return Number(numMatch[1])
  }
  return 0
}

export interface ProjectFeasibilityReport {
  plannedMinutes: number
  scheduledMinutes: number
  unscheduledMinutes: number
  unscheduledPersonDays: number // based on 8h standard day
  unscheduledSkus: number | null
  hasDeadline: boolean
  deadlineDate: string
  windowStartDate: string
  workdaysUntilDeadline: number
  singlePersonMaxMinutes: number
  latestScheduledDate: string
  overdueWorkdays: number
  projectedSoloEndDate: string | null
  minPeopleNeeded: number
  status: 'unset' | 'ok' | 'gap' | 'overdue' | 'gap_and_overdue'
}

/**
 * Pure, objective mathematical evaluation of project workload vs deadline vs scheduled capacity.
 */
export function evaluateProjectFeasibility(params: {
  plannedMinutes: number
  skuCount: number
  hoursPerSku: number
  startDate: string
  deadlineDate: string
  allocations: readonly { date: string; minutes: number }[]
  ownerDailyCapacityMinutes?: number
  workdays: readonly number[]
  today: string
}): ProjectFeasibilityReport {
  const {
    plannedMinutes,
    hoursPerSku,
    startDate,
    deadlineDate,
    allocations,
    ownerDailyCapacityMinutes = DEFAULT_DAILY_CAPACITY_MINUTES,
    workdays,
    today
  } = params

  const activeAllocs = allocations.filter((a) => a.minutes > 0 && isValidDateStr(a.date))
  const scheduledMinutes = activeAllocs.reduce((sum, a) => sum + a.minutes, 0)
  const unscheduledMinutes = Math.max(0, plannedMinutes - scheduledMinutes)
  const dailyCap = ownerDailyCapacityMinutes > 0 ? ownerDailyCapacityMinutes : DEFAULT_DAILY_CAPACITY_MINUTES
  const unscheduledPersonDays = Number((unscheduledMinutes / dailyCap).toFixed(1))
  const unscheduledSkus =
    hoursPerSku > 0 ? Number((unscheduledMinutes / (hoursPerSku * 60)).toFixed(1)) : null

  const sortedDates = activeAllocs.map((a) => a.date).sort()
  const earliestAlloc = sortedDates[0] ?? ''
  const latestScheduledDate = sortedDates[sortedDates.length - 1] ?? ''

  const windowStartDate = isValidDateStr(startDate)
    ? startDate
    : earliestAlloc || today

  const hasDeadline = isValidDateStr(deadlineDate)
  let workdaysUntilDeadline = 0
  if (hasDeadline && windowStartDate <= deadlineDate) {
    workdaysUntilDeadline = enumerateDatesInclusive(windowStartDate, deadlineDate).filter((d) =>
      isWorkday(d, workdays)
    ).length
  }

  const singlePersonMaxMinutes = workdaysUntilDeadline * dailyCap

  let overdueWorkdays = 0
  if (hasDeadline && latestScheduledDate && latestScheduledDate > deadlineDate) {
    overdueWorkdays = enumerateDatesInclusive(
      addDays(deadlineDate, 1),
      latestScheduledDate
    ).filter((d) => isWorkday(d, workdays)).length
  }

  // Project when a single person working full dailyCap would finish the remaining unscheduled hours
  let projectedSoloEndDate: string | null = null
  if (unscheduledMinutes > 0 && workdays.length > 0) {
    const neededWorkdays = Math.ceil(unscheduledMinutes / dailyCap)
    let cursor = latestScheduledDate ? addDays(latestScheduledDate, 1) : windowStartDate
    let count = 0
    for (let i = 0; i < 600; i++) {
      if (isWorkday(cursor, workdays)) {
        count += 1
        if (count >= neededWorkdays) {
          projectedSoloEndDate = cursor
          break
        }
      }
      cursor = addDays(cursor, 1)
    }
  } else if (latestScheduledDate) {
    projectedSoloEndDate = latestScheduledDate
  }

  const minPeopleNeeded =
    hasDeadline && singlePersonMaxMinutes > 0 && plannedMinutes > 0
      ? Math.ceil(plannedMinutes / singlePersonMaxMinutes)
      : plannedMinutes > 0
        ? 1
        : 0

  let status: ProjectFeasibilityReport['status'] = 'ok'
  if (plannedMinutes === 0) {
    status = 'unset'
  } else if (unscheduledMinutes > 0 && overdueWorkdays > 0) {
    status = 'gap_and_overdue'
  } else if (overdueWorkdays > 0) {
    status = 'overdue'
  } else if (unscheduledMinutes > 0) {
    status = 'gap'
  }

  return {
    plannedMinutes,
    scheduledMinutes,
    unscheduledMinutes,
    unscheduledPersonDays,
    unscheduledSkus,
    hasDeadline,
    deadlineDate: hasDeadline ? deadlineDate : '',
    windowStartDate,
    workdaysUntilDeadline,
    singlePersonMaxMinutes,
    latestScheduledDate,
    overdueWorkdays,
    projectedSoloEndDate,
    minPeopleNeeded,
    status
  }
}
