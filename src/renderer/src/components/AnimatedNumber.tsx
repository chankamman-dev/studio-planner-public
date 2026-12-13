import { useLayoutEffect, useRef } from 'react'
import { movement } from '../utils/motion'

export function AnimatedNumber({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const previous = useRef(value)
  useLayoutEffect(() => {
    const node = ref.current!
    const from = previous.current
    previous.current = value
    if (from === value || movement() !== 'full') {
      node.textContent = String(value)
      return
    }
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / 300))
      node.textContent = String(Number((value + (from - value) * (1 - t) ** 3).toFixed(2)))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    tick(start)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return (
    <span ref={ref} className="count-motion">
      {value}
    </span>
  )
}
