import { describe, it, expect } from 'vitest'
import { dayScale, dialAngle, rollScale, wheelDistance, ZOOM_MIN, ZOOM_MAX } from './zoom'
import { visibleDays } from './visibleDays'

describe('timeline zoom', () => {
  it('keeps old presets and clamps bad or fractional preferences', () => {
    for (const v of [22, 34, 56, 108]) expect(dayScale(v)).toBe(v)
    expect(dayScale(-12)).toBe(ZOOM_MIN)
    expect(dayScale(200)).toBe(ZOOM_MAX)
    expect(dayScale(NaN)).toBe(56)
    expect(dayScale(22.34)).toBe(22.375)
  })
  it('maps continuous travel to perspective drum rotation and supports fine adjustment', () => {
    for (const start of [22, 34, 56, 108]) {
      const next = rollScale(start, 12)
      expect(next).toBeGreaterThan(start)
      expect(dialAngle(next) - dialAngle(start)).toBeCloseTo(18, 9)
      expect(rollScale(next, -12)).toBeCloseTo(start, 9)
    }
    expect(dayScale(rollScale(20, 300))).toBe(130)
    expect(dayScale(rollScale(130, -300))).toBe(20)
  })
  it('normalizes touchpad, wheel and line input and limits large jumps', () => {
    const wheel = { deltaX: 0, deltaY: -120, deltaMode: 0, shiftKey: false }
    expect(wheelDistance(wheel)).toBe(15)
    expect(wheelDistance({ ...wheel, deltaY: 120, shiftKey: true })).toBe(-3)
    expect(wheelDistance({ ...wheel, deltaY: 0, deltaX: 40 })).toBe(5)
    expect(wheelDistance({ ...wheel, deltaY: -3, deltaMode: 1 })).toBe(12)
    expect(wheelDistance({ ...wheel, deltaY: 1, deltaMode: 2 })).toBe(-15)
    expect(wheelDistance({ ...wheel, deltaY: -8000 })).toBe(20)
  })
  it('uses the same visible dates as the workload readout at fractional zoom', () => {
    for (const width of [20, 22.5, 39.875, 77.25, 130]) {
      const { first, end } = visibleDays(14 * width, 20.6 * width, width, 105)
      expect([first, end]).toEqual([14, 35])
    }
  })
})
