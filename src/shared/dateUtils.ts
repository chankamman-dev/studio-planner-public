export const SHANGHAI_TZ = 'Asia/Shanghai'

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const WEEKDAY_LABELS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'] as const

export function isValidDateStr(value: string): boolean {
  if (typeof value !== 'string') return false
  const m = DATE_RE.exec(value)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d
  )
}

export function parseDateParts(dateStr: string): { year: number; month: number; day: number } {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`非法日期格式: ${dateStr}`)
  }
  const [y, m, d] = dateStr.split('-').map(Number)
  return { year: y, month: m, day: d }
}

export function formatDateParts(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0')
  const m = String(month).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getTodayShanghai(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: SHANGHAI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
  const parts = formatter.formatToParts(now)
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

export function addDays(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseDateParts(dateStr)
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return formatDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

/**
 * Returns ISO weekday: 1 = Monday, ..., 7 = Sunday.
 */
export function getIsoWeekday(dateStr: string): number {
  const { year, month, day } = parseDateParts(dateStr)
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return dayOfWeek === 0 ? 7 : dayOfWeek
}

export function getWeekdayLabel(dateStr: string): string {
  return WEEKDAY_LABELS[getIsoWeekday(dateStr)]
}

export function getWeekdayLabelByIso(isoDay: number): string {
  return WEEKDAY_LABELS[isoDay] ?? ''
}

export function getWeekStartMonday(dateStr: string): string {
  const weekday = getIsoWeekday(dateStr)
  return addDays(dateStr, -(weekday - 1))
}

export function getWeekDates(anchorDateStr: string): string[] {
  const monday = getWeekStartMonday(anchorDateStr)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

export function compareDateStr(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

export function isDateInRange(dateStr: string, startDate: string, endDate: string): boolean {
  return dateStr >= startDate && dateStr <= endDate
}

export function enumerateDatesInclusive(startDate: string, endDate: string): string[] {
  if (!isValidDateStr(startDate) || !isValidDateStr(endDate)) {
    throw new Error('起止日期格式非法')
  }
  if (startDate > endDate) {
    return []
  }
  const result: string[] = []
  let cur = startDate
  // Safety upper bound (~5 years) to prevent pathological loops
  let guard = 0
  while (cur <= endDate && guard < 2000) {
    result.push(cur)
    cur = addDays(cur, 1)
    guard += 1
  }
  return result
}

export function formatMonthDay(dateStr: string): string {
  const { month, day } = parseDateParts(dateStr)
  return `${month}月${day}日`
}

export function formatShortMonthDay(dateStr: string): string {
  const { month, day } = parseDateParts(dateStr)
  return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`
}

export function isWorkday(dateStr: string, workdays: readonly number[]): boolean {
  return workdays.includes(getIsoWeekday(dateStr))
}
