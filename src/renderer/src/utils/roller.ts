import { dayScale, dialAngle, rollScale, ZOOM_MAX, ZOOM_MIN, RIDGES } from './zoom'

function clamp(value: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value))
}

// Work in log space. Keep a floating point target so the smallest touchpad
// deltas accumulate, even when one delta is less than a renderable grid step.
export class Roller {
  position: number
  target: number
  private frameTime: number
  private inputTime: number
  private speed = 0
  private travel = 0

  constructor(width: number, now: number) {
    this.position = this.target = width
    this.frameTime = this.inputTime = now
  }

  private aim(delta: number, now: number) {
    const remaining = this.target - this.position
    // Stop the previous coast immediately on a reversal.
    if (delta * remaining < 0) this.target = this.position
    if (this.target === this.position) this.frameTime = now
    this.target = clamp(rollScale(this.target, delta))
    this.inputTime = now
  }

  scroll(delta: number, now: number) {
    if (delta !== 0) this.aim(delta, now)
  }
  drag(delta: number, now: number, fine: boolean) {
    const dt = Math.max(5, now - this.inputTime)
    if (this.speed * delta <= 0 || dt > 65 || fine) {
      this.travel = 0
      this.speed = 0
    }
    this.travel += Math.abs(delta)
    this.speed = fine ? 0 : this.speed * 0.4 + (0.6 * delta) / dt
    this.inputTime = now
    this.position = this.target = clamp(rollScale(this.position, delta * (fine ? 0.2 : 1)))
  }
  release(now: number) {
    // Only a purposeful flick coasts. A deliberate stop, a small scrub and
    // Shift adjustment all land exactly where the user lets go.
    const age = Math.max(0, now - this.inputTime)
    if (this.travel < 12 || age >= 50) return
    const distance = Math.min(13, Math.max(0, (Math.abs(this.speed) - 0.38) * 19)) * (1 - age / 50)
    if (distance > 0.6) this.aim(Math.sign(this.speed) * distance, now)
  }
  advance(now: number, smooth: boolean) {
    const dt = Math.max(1, now - this.frameTime)
    this.frameTime = now
    const next = this.target * (this.position / this.target) ** Math.exp(-dt / 28)
    if (!smooth || now - this.inputTime >= 115 || Math.abs(next - this.target) < 0.04)
      this.position = this.target
    else this.position = next
    return dayScale(this.position)
  }
  get moving() {
    return this.target !== this.position
  }
}

// Each pair of grooves can trip one detent. It does not quantise the zoom.
// Suppress jitter near a tooth and never enqueue a backlog of clicks.
export class ClickTrack {
  private since = 0
  private lastTime = -Infinity
  private lastStop = -Infinity
  private tooth = 0

  step(from: number, to: number, now: number, tap = false) {
    if (from === to) return
    const interval = now - this.lastTime
    const stop = to === ZOOM_MIN || to === ZOOM_MAX
    const travel = ((dialAngle(to) - dialAngle(from)) * RIDGES) / 360
    this.since += travel
    if (stop) {
      if (now - this.lastStop < 80) return
      this.lastStop = now
    } else if (interval < 36 || (!tap && Math.abs(this.since) < (interval > 210 ? 0.48 : 2))) return
    this.since = 0
    this.lastTime = now
    const weight = interval < 64 ? 0.72 : interval < 100 ? 0.85 : 1
    // A small repeatable variation gives successive contacts distinct timbres.
    const pitch = [1, 0.978, 1.025, 0.993][this.tooth++ % 4] * (to > from ? 1.02 : 0.98)
    return {
      tone: stop ? ('stop' as const) : ('tick' as const),
      strength: stop ? 1.05 : weight,
      pitch: stop ? 1 : pitch
    }
  }
}
