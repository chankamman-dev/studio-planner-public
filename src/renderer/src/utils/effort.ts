import { DEFAULT_DAILY_CAPACITY_MINUTES } from '@shared/types'

// Keep half-hour storage precision, even for people with a non-standard workday.
export function effortDays(minutes: number, capacity: number): string {
  return String(Number((minutes / capacity).toFixed(3)))
}

export function effortMinutes(days: string, capacity: number): number {
  const value = Number(days)
  if (!Number.isFinite(value) || value <= 0 || value > 1000) return 0
  return Math.round((value * capacity) / 30) * 30
}

// A project estimate has a fixed unit, independent of the selected person's schedule.
export const standardDay = DEFAULT_DAILY_CAPACITY_MINUTES
export const dayHours = standardDay / 60
export const dayAmount = (minutes: number) => minutes / standardDay
export const dayNumber = (minutes: number) => String(Number(dayAmount(minutes).toFixed(2)))
export const daysLabel = (minutes: number) => dayNumber(minutes) + ' 人天'
export const workload = (minutes: number, capacity: number) =>
  capacity > 0 ? Math.round((minutes / capacity) * 100) + '%' : minutes > 0 ? '休息日' : '—'

// A typed fraction is rounded once at the project boundary. Unedited stored values round-trip exactly.
export function estimateMinutes(text: string) {
  if (!text.trim()) return 0
  const days = Number(text)
  if (!Number.isFinite(days) || days <= 0) return null
  const minutes = Math.round((days * standardDay) / 30) * 30
  return Number.isSafeInteger(minutes) && minutes >= 30 ? minutes : null
}
