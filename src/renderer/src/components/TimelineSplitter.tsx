import React, { useLayoutEffect, useRef } from 'react'

const preference = 'sp_timeline_height_percent'
const minimum = 20
const maximum = 80

export function TimelineSplitter() {
  const handle = useRef<HTMLDivElement>(null)
  const grabOffset = useRef(0)

  useLayoutEffect(() => {
    const divider = handle.current!
    const column = divider.parentElement!
    const timeline = divider.previousElementSibling as HTMLElement
    try {
      const saved = Number(localStorage.getItem(preference))
      if (saved >= minimum && saved <= maximum) {
        column.style.setProperty('--timeline-height', `${saved}%`)
      }
    } catch { /* Storage is optional. */ }

    const measure = () => {
      if (!column.clientHeight) return
      const percent = Math.round(timeline.offsetHeight * 100 / column.clientHeight)
      divider.setAttribute('aria-valuenow', String(percent))
      divider.setAttribute('aria-valuetext', `时间轴占 ${percent}%`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(timeline)
    observer.observe(column)
    measure()
    return () => {
      observer.disconnect()
      column.style.removeProperty('--timeline-height')
    }
  }, [])

  function setHeight(percent: number) {
    const clamped = Math.max(minimum, Math.min(maximum, percent))
    handle.current!.parentElement!.style.setProperty('--timeline-height', `${clamped}%`)
  }

  function remember() {
    const value = handle.current!.parentElement!.style.getPropertyValue('--timeline-height')
    try {
      if (value) localStorage.setItem(preference, String(parseFloat(value)))
      else localStorage.removeItem(preference)
    } catch { /* Keep the current layout for this session. */ }
  }

  function reset() {
    handle.current!.parentElement!.style.removeProperty('--timeline-height')
    remember()
  }

  return (
    <div ref={handle} className="timeline-splitter" role="separator" tabIndex={0}
      aria-label="调整时间轴与工作台高度" aria-orientation="horizontal"
      aria-valuemin={minimum} aria-valuemax={maximum} aria-controls="person-timeline schedule-deck"
      title="上下拖动调整高度 · 双击恢复自动布局"
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return
        const divider = event.currentTarget
        grabOffset.current = event.clientY - divider.getBoundingClientRect().top
        divider.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        const divider = event.currentTarget
        if (!divider.hasPointerCapture(event.pointerId)) return
        const column = divider.parentElement!
        setHeight((event.clientY - grabOffset.current - column.getBoundingClientRect().top) * 100 / column.clientHeight)
      }}
      onLostPointerCapture={remember}
      onDoubleClick={reset}
      onKeyDown={event => {
        const current = Number(event.currentTarget.getAttribute('aria-valuenow'))
        switch (event.key) {
          case 'ArrowUp': setHeight(current - 5); break
          case 'ArrowDown': setHeight(current + 5); break
          case 'Home': setHeight(minimum); break
          case 'End': setHeight(maximum); break
          case 'Enter': reset(); break
          default: return
        }
        event.preventDefault()
        remember()
      }}
    />
  )
}
