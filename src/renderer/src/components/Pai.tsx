import { movement, play, spring } from '../utils/motion'
import { memo, useEffect, useId, useState, useRef } from 'react'
import mark from '../paipai.svg?raw'

type Mood = 'idle' | 'happy' | 'quiet' | 'looking' | 'loading'

// Only the bundled SVG is inlined. Scope its paint servers to this instance so
// removing an overlay can never invalidate a gradient used by another mark.
export const Pai = memo(function Pai({ size, mood = 'idle' }: { size: number; mood?: Mood }) {
  const id = 'p' + useId().replace(/[^a-z0-9]/gi, '')
  const svg = mark.replaceAll('id="pai-', 'id="' + id + '-').replaceAll('url(#pai-', 'url(#' + id + '-')
  return (
    <span
      className={'pai pai-' + mood}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
})

function DevStatus() {
  const [label, setLabel] = useState('实时更新')
  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const updated = () => setLabel('已更新 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }))
    const disconnected = () => setLabel('等待连接')
    const connected = () => setLabel('实时更新')
    hot.on('vite:afterUpdate', updated)
    hot.on('vite:ws:disconnect', disconnected)
    hot.on('vite:ws:connect', connected)
    return () => {
      hot.off('vite:afterUpdate', updated)
      hot.off('vite:ws:disconnect', disconnected)
      hot.off('vite:ws:connect', connected)
    }
  }, [])
  return (
    <span className="dev-status" title="开发数据库与安装版分离。主进程更新会重启窗口，请及时保存。">
      开发版 · {label}
    </span>
  )
}

export function CalendarBrand({ today, mood = 'idle' }: { today: string; mood?: Mood }) {
  const [turn, flip] = useState(0)
  const [expression, express] = useState<Mood>('idle')
  const face = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = face.current
    if (!el) return
    let frame = 0,
      reset = true
    const center = () => {
      cancelAnimationFrame(frame)
      frame = 0
      if (reset) return
      el.style.removeProperty('--gaze-x')
      el.style.removeProperty('--gaze-y')
      reset = true
    }
    const look = (event: PointerEvent) => {
      if (
        event.pointerType === 'touch' ||
        event.buttons ||
        event.clientX > 340 ||
        event.clientY > 300 ||
        movement() !== 'full'
      ) {
        center()
        return
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        const rect = el.getBoundingClientRect()
        const x = event.clientX - rect.left - rect.width / 2
        const y = event.clientY - rect.top - rect.height / 2
        const distance = Math.hypot(x, y)
        if (distance > 275 || document.querySelector('.overlay')) {
          center()
          return
        }
        const amount = Math.min(1, (275 - distance) / 90) / Math.max(50, distance)
        el.style.setProperty('--gaze-x', (7 * x * amount).toFixed(1) + 'px')
        el.style.setProperty('--gaze-y', (5 * y * amount).toFixed(1) + 'px')
        reset = false
      })
    }
    window.addEventListener('pointermove', look)
    window.addEventListener('blur', center)
    document.addEventListener('pointerleave', center)
    return () => {
      center()
      window.removeEventListener('pointermove', look)
      window.removeEventListener('blur', center)
      document.removeEventListener('pointerleave', center)
    }
  }, [])
  useEffect(() => {
    if (!turn) return
    const timer = setTimeout(() => express('idle'), 1050)
    if (turn % 3 === 2)
      play(
        face.current,
        [
          { rotate: '0deg' },
          { rotate: '-12deg', offset: 0.3 },
          { rotate: '6deg', offset: 0.65 },
          { rotate: '0deg' }
        ],
        470,
        spring
      )
    if (turn % 3 === 0)
      play(
        face.current,
        [
          { scale: '1' },
          { scale: '1.05 .88', offset: 0.2 },
          { scale: '.98 1.08', translate: '0 -4px', offset: 0.59 },
          { scale: '1', translate: '0' }
        ],
        390,
        spring
      )
    return () => clearTimeout(timer)
  }, [turn])
  const date = new Date(today + 'T12:00:00').toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long'
  })
  return (
    <div className="brand">
      <button
        type="button"
        className="brand-pai"
        ref={face}
        title="给小拍翻一页"
        aria-label="给小拍翻一页"
        onClick={() => {
          express(turn % 3 === 1 ? 'looking' : 'happy')
          flip((n) => n + 1)
        }}
      >
        <Pai key={today + '-' + turn} size={38} mood={expression !== 'idle' ? expression : mood} />
      </button>
      <div>
        <div className="brand-title">
          Studio <span>Planner</span>
        </div>
        <div className="brand-sub tabular">{import.meta.env.DEV ? <DevStatus /> : date}</div>
      </div>
    </div>
  )
}

export function CalendarWelcome() {
  return (
    <div className="pai-scene" aria-hidden="true">
      <i className="pai-sheet" />
      <i className="pai-sheet" />
      <Pai size={102} mood="happy" />
    </div>
  )
}
