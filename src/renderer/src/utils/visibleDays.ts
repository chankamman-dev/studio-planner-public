// Include dates whose column centers are in the viewport, with an exclusive end index.
export function visibleDays(left: number, width: number, dayWidth: number, count: number) {
  const first = Math.max(0, Math.min(count - 1, Math.ceil(left / dayWidth - 0.5)))
  const end = Math.min(count, Math.max(first + 1, Math.ceil((left + width) / dayWidth - 0.5)))
  return { first, end }
}

export function summarizeDays(
  cells: { dayIdx: number; totalMinutes: number; overMinutes: number }[],
  span: { first: number; end: number }
) {
  let minutes = 0
  let overloadDays = 0
  for (const cell of cells) {
    if (cell.dayIdx < span.first || cell.dayIdx >= span.end) continue
    minutes += cell.totalMinutes
    if (cell.overMinutes > 0) overloadDays++
  }
  return { minutes, overloadDays }
}
