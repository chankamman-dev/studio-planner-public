import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export interface SlidingIndicatorStyle {
  left: number
  width: number
  height: number
  top: number
  ready: boolean
}

/**
 * Measures the active child button inside a segmented/nav container and returns
 * pixel coordinates for a BoardUI-style sliding capsule thumb.
 */
export function useSlidingIndicator(activeKey: string | number | null) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [indicator, setIndicator] = useState<SlidingIndicatorStyle>({
    left: 0,
    width: 0,
    height: 0,
    top: 0,
    ready: false
  })

  const measure = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    const activeEl = container.querySelector<HTMLElement>('.active')
    if (!activeEl) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }
    const next = {
      left: activeEl.offsetLeft,
      top: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      ready: true
    }
    setIndicator((prev) =>
      prev.ready === next.ready &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next
    )
  }, [])

  useLayoutEffect(() => {
    measure()
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure())
    ro.observe(container)
    for (const child of Array.from(container.children)) {
      if (child instanceof HTMLElement && !child.classList.contains('sliding-thumb')) {
        ro.observe(child)
      }
    }
    return () => ro.disconnect()
  }, [activeKey, measure])

  return { containerRef, indicator }
}
