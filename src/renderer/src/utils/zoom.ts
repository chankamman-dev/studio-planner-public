export const ZOOM_MIN = 20
export const ZOOM_MAX = 130
export const TRAVEL = 200
export const RIDGES = 56
// Turn through five sixths of a revolution from the widest overview to the closest detail.
const SWEEP = 300
// Keep pixel widths exactly representable while dragging across 105 columns.
export function dayScale(value: number) {
  if (!Number.isFinite(value)) return 56
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(value * 8) / 8))
}

// Relative motion gives the same proportional change at week and quarter scales.
export function rollScale(start: number, distance: number) {
  return start * Math.pow(ZOOM_MAX / ZOOM_MIN, Math.max(-1, Math.min(1, distance / TRAVEL)))
}
export function wheelDistance(event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>) {
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : -event.deltaY
  const pixels = event.deltaMode === 1 ? delta * 32 : event.deltaMode === 2 ? delta * 120 : delta
  return Math.max(-20, Math.min(20, pixels / 8)) * (event.shiftKey ? 0.2 : 1)
}
export function dialAngle(width: number) {
  return (SWEEP * Math.log(width / ZOOM_MIN)) / Math.log(ZOOM_MAX / ZOOM_MIN)
}
