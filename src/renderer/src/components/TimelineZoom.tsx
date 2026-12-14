import { createPortal } from 'react-dom'
import { Minus, Plus } from 'lucide-react'
import {
  useEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type RefObject,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import { formatShortMonthDay } from '@shared/dateUtils'
import { movement, play, useAppearance } from '../utils/motion'
import { ClickTrack, Roller } from '../utils/roller'
import { playTooth, prepareWheel, type WheelSound } from '../utils/wheelSound'
import { RIDGES, dayScale, dialAngle, rollScale, wheelDistance, ZOOM_MAX, ZOOM_MIN } from '../utils/zoom'
import './timeline-zoom.css'

type Frame = { width: number; first: number; end: number }
export type ZoomDisplay = {
  draw: (view: Frame) => void
  wheel: (e: WheelEvent, x: number) => void
  stop: () => void
}
type Props = {
  display: Ref<ZoomDisplay>
  rangeTarget: HTMLDivElement | null
  current: RefObject<number>
  dates: string[]
  zoom: (width: number, anchor?: number, commit?: boolean) => void
  fit: () => void
}

// Keep only one scheduled paint, even with high frequency mouse or touchpad input.
function rollerControl(
  { current, zoom }: Pick<Props, 'current' | 'zoom'>,
  el: RefObject<HTMLDivElement | null>,
  sound: WheelSound
) {
  const clicks = new ClickTrack()
  let motion: Roller | undefined
  let anchor: number | undefined
  let held = false
  let frame = 0
  let quiet = 0
  let settle = 0

  function update(width: number, commit = false, tap = false) {
    const from = current.current
    const next = dayScale(width)
    zoom(next, anchor, commit)
    const tick = clicks.step(from, next, performance.now(), tap)
    if (tick) playTooth(sound, tick.tone, tick.strength, tick.pitch)
    if (tick?.tone === 'stop') {
      // Only the wheel compresses against its stop. The date grid never bounces.
      const shift = next === ZOOM_MAX ? '1.5px' : '-1.5px'
      play(
        el.current?.querySelector('.zoom-sleeve') ?? null,
        [
          { transform: 'none' },
          { transform: 'translateX(' + shift + ') scaleX(.97)', offset: 0.28 },
          { transform: 'none' }
        ],
        170,
        'ease-out'
      )
    }
  }
  function stop() {
    cancelAnimationFrame(frame)
    clearTimeout(settle)
    frame = 0
    held = false
    if (motion) zoom(current.current, anchor, true)
    motion = undefined
    anchor = undefined
    if (el.current) delete el.current.dataset.spinning
  }
  function paint() {
    frame = 0
    if (!motion) return
    update(motion.advance(performance.now(), movement() === 'full'))
    if (motion.moving) request()
    else if (!held) settle = window.setTimeout(stop, 75)
  }
  function request() {
    clearTimeout(settle)
    if (!frame) frame = requestAnimationFrame(paint)
    if (el.current) el.current.dataset.spinning = 'true'
  }
  function turning() {
    if (el.current) el.current.dataset.turning = 'true'
    clearTimeout(quiet)
    quiet = window.setTimeout(() => {
      if (el.current) delete el.current.dataset.turning
    }, 550)
  }
  return {
    stop,
    dispose() {
      stop()
      clearTimeout(quiet)
      if (el.current) delete el.current.dataset.turning
    },
    wheel(e: WheelEvent, x?: number) {
      e.preventDefault()
      if (held || document.documentElement.dataset.scheduling) return
      if ((anchor === undefined) !== (x === undefined)) stop()
      anchor = x
      const now = performance.now()
      prepareWheel(sound)
      motion ??= new Roller(current.current, now)
      motion.scroll(wheelDistance(e), now)
      if (x === undefined) turning()
      request()
    },
    start() {
      stop()
      prepareWheel(sound)
      held = true
      motion = new Roller(current.current, performance.now())
    },
    drag(dx: number, fine: boolean) {
      if (!motion || !held) return
      motion.drag(dx, performance.now(), fine)
      request()
    },
    release(cancelWidth?: number, coast = false) {
      if (!motion || !held) return
      held = false
      if (cancelWidth !== undefined) {
        zoom(cancelWidth, undefined, true)
        stop()
        return
      }
      update(motion.position)
      if (coast && movement() === 'full') motion.release(performance.now())
      if (motion.moving) {
        turning()
        request()
      } else stop()
    },
    step(value: number) {
      stop()
      update(value, true, true)
      turning()
    }
  }
}

// A single transform moves the entire drum.
const ridges = Array.from({ length: RIDGES }, (_, i) => (
  <i key={i} style={{ transform: 'rotateY(' + (i * 360) / RIDGES + 'deg) translateZ(var(--radius))' }} />
))

export function TimelineZoom({ display, rangeTarget, current, dates, zoom, fit }: Props) {
  const control = useRef<HTMLDivElement>(null)
  const { wheelSound } = useAppearance()
  const input = useMemo(
    () => rollerControl({ current, zoom }, control, wheelSound),
    [current, zoom, wheelSound]
  )
  const press = useRef<{ id: number; x: number; start: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [frame, paint] = useState<Frame>({ width: current.current, first: 0, end: 14 })
  useImperativeHandle(
    display,
    () => ({
      wheel: input.wheel,
      stop: input.stop,
      draw(next) {
        paint((old) =>
          old.width === next.width && old.first === next.first && old.end === next.end ? old : next
        )
      }
    }),
    [input]
  )
  const { width, first, end } = frame
  const count = end - first
  const range = formatShortMonthDay(dates[first]) + ' – ' + formatShortMonthDay(dates[end - 1])

  useEffect(() => {
    const el = control.current!
    const wheel = (e: WheelEvent) => input.wheel(e)
    const interrupt = (event: Event) => {
      if (!press.current && !el.contains(event.target as Node)) input.stop()
    }
    document.addEventListener('pointerdown', interrupt, true)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      document.removeEventListener('pointerdown', interrupt, true)
      el.removeEventListener('wheel', wheel)
      input.dispose()
    }
  }, [input])

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary || press.current || document.documentElement.dataset.scheduling) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    input.start()
    press.current = { id: e.pointerId, x: e.clientX, start: current.current }
    setDragging(true)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = press.current
    if (!p || p.id !== e.pointerId || p.x === e.clientX) return
    input.drag(e.clientX - p.x, e.shiftKey)
    p.x = e.clientX
  }
  function finish(el: HTMLDivElement, cancel = false, coast = false) {
    const p = press.current
    if (!p) return
    press.current = null
    if (el.hasPointerCapture(p.id)) el.releasePointerCapture(p.id)
    setDragging(false)
    input.release(cancel ? p.start : undefined, coast)
  }
  function fitDrum() {
    const before = current.current
    fit()
    if (current.current !== before) playTooth(wheelSound, 'tick', 0.9, 0.89)
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey) return
    if (press.current) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish(e.currentTarget, true)
      }
      return
    }
    const step = e.shiftKey ? 0.25 : 1
    const values: Record<string, number> = {
      ArrowLeft: current.current - step,
      ArrowDown: current.current - step,
      ArrowRight: current.current + step,
      ArrowUp: current.current + step,
      PageUp: current.current + 10,
      PageDown: current.current - 10,
      Home: ZOOM_MIN,
      End: ZOOM_MAX
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      fitDrum()
    } else if (Object.hasOwn(values, e.key)) {
      e.preventDefault()
      input.step(values[e.key])
    }
  }
  const bump = (direction: number) => input.step(rollScale(current.current, direction * 14))
  return (
    <div
      ref={control}
      className="timeline-zoom"
      role="group"
      aria-label="时间轴无级缩放"
      data-dragging={dragging}
    >
      <button type="button" aria-label="缩小时间轴" disabled={width <= ZOOM_MIN} onClick={() => bump(-1)}>
        <Minus size={14} strokeWidth={2.4} />
      </button>
      <div
        role="slider"
        tabIndex={0}
        className="zoom-drum"
        aria-label="时间轴缩放"
        aria-orientation="horizontal"
        aria-valuemin={ZOOM_MIN}
        aria-valuemax={ZOOM_MAX}
        aria-valuenow={width}
        aria-valuetext={'可见 ' + count + ' 天，' + range}
        aria-description="左右拖动或滚动滚轮，按住 Shift 细调。方向键调整，双击或按回车自适应窗口。"
        onKeyDown={key}
        onDoubleClick={fitDrum}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => {
          if (press.current?.id === e.pointerId) {
            move(e)
            finish(e.currentTarget, false, !e.shiftKey)
          }
        }}
        onPointerCancel={(e) => {
          if (press.current?.id === e.pointerId) finish(e.currentTarget, true)
        }}
        onLostPointerCapture={(e) => {
          if (press.current?.id === e.pointerId) finish(e.currentTarget)
        }}
        onBlur={(e) => finish(e.currentTarget)}
      >
        <span className="zoom-sleeve" aria-hidden="true">
          <span className="zoom-spindle" style={{ transform: 'rotateY(' + dialAngle(width) + 'deg)' }}>
            {ridges}
          </span>
        </span>
      </div>
      <button type="button" aria-label="放大时间轴" disabled={width >= ZOOM_MAX} onClick={() => bump(1)}>
        <Plus size={14} strokeWidth={2.4} />
      </button>
      {rangeTarget && createPortal(range, rangeTarget)}
      <div className="zoom-readout" aria-hidden="true">
        <span>
          <b>
            {range}　·　{count} 天
          </b>
          <small>{dragging ? '按住 Shift 细调 · Esc 还原' : '拖动或滚动 · 双击自适应'}</small>
        </span>
      </div>
    </div>
  )
}
