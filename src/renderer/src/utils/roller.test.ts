import { afterEach, describe, expect, it, vi } from 'vitest'
import { Roller, ClickTrack } from './roller'
import { wheelSamples, playTooth, previewWheel } from './wheelSound'
import { dayScale, rollScale, ZOOM_MIN, ZOOM_MAX } from './zoom'

describe('roller motion', () => {
  it('accumulates tiny deltas and ends at the same scale at 30, 60, 120 and 240 Hz', () => {
    for (const hz of [30, 60, 120, 240]) {
      const r = new Roller(34, 0)
      for (let i = 0; i < 100; i++) r.scroll(0.06, i / 10)
      let last = 34
      for (let t = 10; t < 180; t += 1000 / hz) {
        const width = r.advance(t, true)
        expect(width).toBeGreaterThanOrEqual(last)
        expect(width).toBeLessThanOrEqual(dayScale(r.target))
        last = width
      }
      expect(r.moving).toBe(false)
      expect(last).toBe(dayScale(rollScale(34, 6)))
    }
  })
  it('reverses on the next frame and has no dead travel after hitting either stop', () => {
    const r = new Roller(56, 0)
    r.scroll(20, 0)
    const before = r.advance(16, true)
    r.scroll(-5, 17)
    expect(r.advance(30, true)).toBeLessThan(before)
    r.drag(-1000, 44, false)
    expect(r.position).toBe(ZOOM_MIN)
    r.drag(2, 48, false)
    expect(r.position).toBeGreaterThan(ZOOM_MIN)
    r.drag(1000, 60, false)
    expect(r.position).toBe(ZOOM_MAX)
    r.drag(-2, 64, false)
    expect(r.position).toBeLessThan(ZOOM_MAX)
  })
  it('glides briefly only on a decisive flick, never after a pause, fine scrub or small nudge', () => {
    for (const [dx, time, delay, fine, coast] of [
      [25, 16, 1, false, true],
      [-22, 11, 2, false, true],
      [7, 5, 1, false, false],
      [22, 110, 1, false, false],
      [25, 16, 1, true, false],
      [25, 16, 65, false, false]
    ] as const) {
      const r = new Roller(56, 0)
      r.drag(dx, time, fine)
      const drop = r.position
      r.release(time + delay)
      expect(r.moving).toBe(coast)
      expect(Math.abs(Math.log(r.target / drop))).toBeLessThanOrEqual(0.123)
      if (coast) expect(Math.sign(r.target - drop)).toBe(Math.sign(dx))
      r.advance(time + delay + 120, true)
      expect(r.moving).toBe(false)
    }
  })
  it('honours reduced motion without losing a wheel step', () => {
    const r = new Roller(56, 0)
    r.scroll(14, 1)
    expect(r.advance(2, false)).toBe(dayScale(rollScale(56, 14)))
    expect(r.moving).toBe(false)
  })
})
describe('roller feedback', () => {
  it('suppresses jitter and limits ticks by both groove travel and time', () => {
    const c = new ClickTrack()
    expect(c.step(56, 56, 0)).toBeUndefined()
    for (let i = 0; i < 80; i++) {
      expect(c.step(56, 56.125, i * 2)).toBeUndefined()
      expect(c.step(56.125, 56, i * 2 + 1)).toBeUndefined()
    }
    const stamps: number[] = []
    for (let i = 0; i < 128; i++) if (c.step(34 + i * 0.55, 34 + (i + 1) * 0.55, 200 + i)) stamps.push(i)
    expect(stamps.length).toBeGreaterThan(2)
    expect(stamps.length).toBeLessThan(5)
    expect(stamps.slice(1).every((n, i) => n - stamps[i] >= 36)).toBe(true)
    expect(c.step(129, 130, 390)?.tone).toBe('stop')
    expect(c.step(130, 130, 450)).toBeUndefined()
    expect(c.step(129.875, 130, 460)).toBeUndefined()
    expect(c.step(22, 20, 590)?.tone).toBe('stop')
  })
  it('uses short, bounded, zero-ended transients at common hardware sample rates', () => {
    for (const rate of [22050, 44100, 48000, 96000])
      for (const soft of [false, true]) {
        for (const tone of ['tick', 'stop'] as const) {
          const clip = wheelSamples(rate, tone, soft)
          expect(clip.length).toBe(Math.round(rate * (tone === 'stop' ? 0.044 : 0.03)))
          expect(Math.abs(clip[0]) + Math.abs(clip[clip.length - 1])).toBe(0)
          expect(Math.max(...clip.map(Math.abs))).toBeCloseTo(1)
          const energy = clip.reduce((sum, v) => sum + v * v, 0)
          const tail = clip.slice(Math.round(rate * 0.018)).reduce((sum, v) => sum + v * v, 0)
          expect(tail / energy).toBeLessThan(0.02)
        }
        expect(wheelSamples(rate, 'tick', true)).not.toEqual(wheelSamples(rate, 'tick', false))
      }
  })
  afterEach(() => {
    previewWheel('off')
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  it('remains usable with audio disabled or the output device unavailable', () => {
    const audio = vi.fn(function () {
      throw new Error('no device')
    })
    vi.stubGlobal('AudioContext', audio)
    playTooth('off', 'tick')
    expect(audio).not.toHaveBeenCalled()
    expect(() => playTooth('soft', 'stop')).not.toThrow()
    expect(audio).toHaveBeenCalledTimes(1)
  })
  it('drops queued sounds after a late wakeup or mute, and releases idle audio', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', globalThis)
    let resolve!: () => void
    const wake = new Promise<void>((done) => {
      resolve = done
    })
    const close = vi.fn(async () => {})
    const source = vi.fn(() => {
      throw new Error('obsolete sound')
    })
    const context = { state: 'suspended', resume: () => wake, close, createBuffer: source }
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function () {
        return context
      })
    )
    playTooth('soft', 'tick')
    playTooth('soft', 'tick')
    vi.advanceTimersByTime(200)
    context.state = 'running'
    resolve()
    await wake
    expect(source).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30000)
    expect(close).toHaveBeenCalledOnce()
  })
})
