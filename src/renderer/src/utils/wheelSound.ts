export const wheelSoundOptions = { soft: '轻柔', clear: '清晰', off: '关闭' }
export type WheelSound = keyof typeof wheelSoundOptions
type Tone = 'tick' | 'stop'

// The axle and the case resonate at different, non-harmonic frequencies.
// A filtered noise burst excites the tooth, a weaker return contact follows.
export function wheelSamples(rate: number, tone: Tone, soft: boolean) {
  const stop = tone === 'stop'
  const out = new Float32Array(Math.round(rate * (stop ? 0.044 : 0.03)))
  const body = stop ? 305 : soft ? 560 : 645
  const top = stop ? 1350 : soft ? 1780 : 2820
  const smoothing = 1 - Math.exp(-(soft ? 16800 : 24700) / rate)
  const tau = Math.PI * 2
  let seed = 1729,
    damped = 0,
    peak = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    damped += (seed / 2147483648 - 1 - damped) * smoothing
    const attack = 1 - Math.exp(-t * 9200)
    const f = body * t * (1 + 0.15 * Math.exp(-t * 680))
    const bearing =
      0.62 * Math.sin(tau * f) * Math.exp(-t * (stop ? 145 : 295)) +
      0.34 * Math.sin(tau * (f * 1.47 + 0.2)) * Math.exp(-t * 343) +
      0.28 * Math.sin(tau * (f * 2.37 + 0.29)) * Math.exp(-t * 362)
    const contact =
      (0.54 * Math.sin(tau * top * t) + 0.58 * Math.sin(tau * top * 1.37 * t) + 2.4 * damped) *
      Math.exp(-t * 745)
    const dt = Math.max(0, t - (stop ? 0.007 : 0.0042))
    const rebound =
      (1 - Math.exp(-dt * 8700)) *
      (0.36 * Math.sin(tau * dt * top * 0.82) + 0.74 * damped) *
      Math.exp(-dt * 620)
    const sample = attack * (bearing + (soft ? 0.47 : 1.02) * contact + rebound)
    out[i] = sample * Math.min(1, (out.length - 1 - i) / (rate * 0.002))
    peak = Math.max(peak, Math.abs(out[i]))
  }
  for (let i = 0; i < out.length; i++) out[i] /= peak
  return out
}

let device: AudioContext | undefined
let idleTimer: number | undefined
let latest = 0
const clips = new Map<string, AudioBuffer>()
function closeDevice() {
  clearTimeout(idleTimer)
  const old = device
  device = undefined
  clips.clear()
  if (old && old.state !== 'closed') void old.close().catch(() => {})
}

// Allocate audio resources only on an intentional interaction. No downloads,
// device permission, or changes to the system output volume.
export function prepareWheel(level: WheelSound) {
  if (level === 'off' || device) return
  try {
    device = new AudioContext({ latencyHint: 'interactive' })
    idleTimer = window.setTimeout(closeDevice, 30000)
  } catch {
    // A disconnected or unavailable device must never prevent navigation.
  }
}

export function playTooth(level: WheelSound, tone: Tone, strength = 1, pitch = 1) {
  if (level === 'off') return
  prepareWheel(level)
  const context = device
  if (!context) return
  const token = ++latest
  clearTimeout(idleTimer)
  idleTimer = window.setTimeout(closeDevice, 30000)
  if (context.state === 'suspended') {
    // Ignore stale ticks on output-device changes or a delayed autoplay grant.
    const started = performance.now()
    void context
      .resume()
      .then(() => {
        if (
          token === latest &&
          context === device &&
          context.state === 'running' &&
          performance.now() - started < 90
        )
          playTooth(level, tone, strength, pitch)
      })
      .catch(() => {})
    return
  }
  try {
    const key = level + tone
    let buffer = clips.get(key)
    if (!buffer) {
      const samples = wheelSamples(context.sampleRate, tone, level === 'soft')
      buffer = context.createBuffer(1, samples.length, context.sampleRate)
      buffer.copyToChannel(samples, 0)
      clips.set(key, buffer)
    }
    const source = context.createBufferSource()
    const volume = context.createGain()
    source.buffer = buffer
    source.playbackRate.value = pitch
    volume.gain.value = (level === 'soft' ? 0.135 : 0.235) * strength
    source.connect(volume).connect(context.destination)
    source.start()
  } catch {
    // A missing audio endpoint must never prevent timeline navigation.
    closeDevice()
  }
}

export function previewWheel(level: WheelSound) {
  if (level === 'off') closeDevice()
  else playTooth(level, 'tick')
}
