// Keep half-hour storage precision, even for people with a non-standard workday.
export function effortDays(minutes: number, capacity: number): string {
  return String(Number((minutes / capacity).toFixed(3)))
}

export function effortMinutes(days: string, capacity: number): number {
  const value = Number(days)
  if (!Number.isFinite(value) || value <= 0 || value > 1000) return 0
  return Math.round((value * capacity) / 30) * 30
}
