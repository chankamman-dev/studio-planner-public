import {
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type PointerEvent as ReactPointerEvent
} from 'react'
import type { TimelineBarSegment } from '@shared/timeline'
import { edgeSpeed, type Target, type DragMode } from '../utils/dragPlan'

type BarTarget = Exclude<Target, { mode: 'pool' }>
type Refs = {
  scroller: RefObject<HTMLDivElement | null>
  rows: RefObject<Map<string, HTMLDivElement>>
  width: RefObject<number>
  hud: RefObject<HTMLDivElement | null>
}

export function positionHint(element: HTMLElement | null, x: number, y: number) {
  if (!element) return
  const left = Math.max(8, Math.min(x + 14, innerWidth - element.offsetWidth - 12))
  const top = y - element.offsetHeight - 16
  element.style.transform = 'translate3d(' + left + 'px,' + (top < 45 ? y + 20 : top) + 'px,0)'
}

function bounds(scroller: HTMLElement) {
  const rect = scroller.getBoundingClientRect()
  return {
    left: rect.left + (scroller.querySelector('.tl-corner')?.clientWidth || 172),
    right: rect.left + scroller.clientWidth,
    top: rect.top + (scroller.querySelector('.tl-header')?.clientHeight || 0),
    bottom: rect.top + scroller.clientHeight - (scroller.querySelector('.tl-team-footer')?.clientHeight || 0)
  }
}

// Pointer state stays outside React. Only a change of date or member rerenders the grid.
export function useScheduleDrag(
  refs: Refs,
  readOnly: boolean,
  open: (bar: TimelineBarSegment) => void,
  commit: (target: BarTarget) => void
) {
  const [drag, setDrag] = useState<BarTarget | null>(null)
  const cancel = useRef<(() => void) | null>(null)
  const cursor = useRef({ x: 0, y: 0 })
  const latest = useRef({ open, commit })
  useLayoutEffect(() => {
    latest.current = { open, commit }
    if (drag) positionHint(refs.hud.current, cursor.current.x, cursor.current.y)
  })
  useLayoutEffect(() => () => cancel.current?.(), [readOnly])

  function start(event: ReactPointerEvent, bar: TimelineBarSegment, mode: DragMode) {
    const scroller = refs.scroller.current
    if (event.button !== 0 || !scroller || cancel.current) return
    event.stopPropagation()
    event.preventDefault()
    const { clientX: x0, clientY: y0, pointerId } = event
    const initialScroll = scroller.scrollLeft
    const capture = event.currentTarget
    if (capture instanceof HTMLElement && event.isTrusted) capture.setPointerCapture(pointerId)
    let frame = 0
    let moved = false
    let active: BarTarget | null = null
    cursor.current = { x: x0, y: y0 }
    const update = (autoScroll: boolean) => {
      if (!moved || readOnly) return
      const { x, y } = cursor.current
      const b = bounds(scroller)
      const inside = x >= b.left && x <= b.right && y >= b.top && y < b.bottom
      if (autoScroll && inside) {
        const dx = edgeSpeed(x, b.left, b.right)
        const dy = mode === 'move' ? edgeSpeed(y, b.top, b.bottom) : 0
        const left = scroller.scrollLeft,
          top = scroller.scrollTop
        if (dx) scroller.scrollLeft += dx
        if (dy) scroller.scrollTop += dy
        if (scroller.scrollLeft !== left || scroller.scrollTop !== top) frame = requestAnimationFrame(tick)
      }
      const delta = Math.round((x - x0 + scroller.scrollLeft - initialScroll) / refs.width.current)
      let personId = ''
      if (inside) {
        if (mode !== 'move') personId = bar.personId
        else
          for (const [id, element] of refs.rows.current) {
            const rect = element.getBoundingClientRect()
            if (y >= rect.top && y < rect.bottom) {
              personId = id
              break
            }
          }
      }
      if (active?.delta !== delta || active?.personId !== personId) {
        active = { bar, mode, delta, personId }
        setDrag(active)
      }
      positionHint(refs.hud.current, x, y)
    }
    const tick = () => {
      frame = 0
      update(true)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      cursor.current = { x: e.clientX, y: e.clientY }
      moved ||= Math.hypot(e.clientX - x0, e.clientY - y0) > 5
      if (moved && !frame) frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      if (capture.hasPointerCapture(pointerId)) capture.releasePointerCapture(pointerId)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      window.removeEventListener('keydown', escape, true)
      document.documentElement.removeAttribute('data-scheduling')
      cancel.current = null
      setDrag(null)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      stop()
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      move(e)
      update(false)
      stop()
      if (!moved) latest.current.open(bar)
      else if (active?.personId && !readOnly) latest.current.commit(active)
    }
    cancel.current = stop
    document.documentElement.dataset.scheduling = mode
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('keydown', escape, true)
  }
  return { start, drag }
}

export function scrollPoolTarget(scroller: HTMLElement | null, x: number, y: number) {
  if (!scroller) return
  const b = bounds(scroller)
  if (x < b.left || x > b.right || y < b.top || y > b.bottom) return
  scroller.scrollLeft += edgeSpeed(x, b.left, b.right)
  scroller.scrollTop += edgeSpeed(y, b.top, b.bottom)
}
