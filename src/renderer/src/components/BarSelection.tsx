import React, { useEffect, useState } from 'react'
import type { TimelineBarSegment } from '@shared/timeline'
import type { Person, Allocation, SaveProjectPayload } from '@shared/types'
import { batchBars } from '@shared/batch'
export function useBarSelection(
  bars: TimelineBarSegment[],
  all: Allocation[],
  people: Person[],
  save: (payloads: SaveProjectPayload[]) => Promise<boolean>,
  readOnly = false,
  onToggle?: () => void
) {
  const [keys, set] = useState<Map<string, string>>(new Map())
  const [offset, shift] = useState(0)
  const [member, assign] = useState('')
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [active, toggle] = useState(false)
  useEffect(() => {
    if (readOnly) return
    let box: HTMLDivElement | undefined
    let x = 0,
      y = 0
    const start = (e: PointerEvent) => {
      if (
        busy ||
        e.button !== 0 ||
        !(e.target instanceof Element) ||
        !e.target.closest('.tl-track') ||
        e.target.closest('.project-date-pin') ||
        (!active && !e.shiftKey && !e.ctrlKey && !e.metaKey)
      )
        return
      e.stopPropagation()
      e.preventDefault()
      const key = e.target.closest<HTMLElement>('[data-select-bar]')?.dataset.selectBar
      const bar = bars.find((b) => b.key === key)
      if (bar) {
        const next = new Map(keys)
        if (next.has(bar.key)) next.delete(bar.key)
        else next.set(bar.key, bar.project.updatedAt)
        set(next)
        warn('')
        return
      }
      x = e.clientX
      y = e.clientY
      box = document.createElement('div')
      box.className = 'sp-marquee'
      document.body.append(box)
    }
    const move = (e: PointerEvent) => {
      if (!box) return
      Object.assign(box.style, {
        left: Math.min(x, e.clientX) + 'px',
        top: Math.min(y, e.clientY) + 'px',
        width: Math.abs(e.clientX - x) + 'px',
        height: Math.abs(e.clientY - y) + 'px'
      })
    }
    const end = (e: PointerEvent) => {
      if (!box) return
      move(e)
      const r = box.getBoundingClientRect()
      box.remove()
      box = undefined
      const selected = new Map(e.ctrlKey ? keys : [])
      document.querySelectorAll<HTMLElement>('[data-select-bar]').forEach((el) => {
        const b = el.getBoundingClientRect()
        if (b.left >= r.right || b.right <= r.left || b.top >= r.bottom || b.bottom <= r.top) return
        const bar = bars.find((v) => v.key === el.dataset.selectBar)
        if (bar) selected.set(bar.key, bar.project.updatedAt)
      })
      set(selected)
      warn('')
    }
    document.addEventListener('pointerdown', start, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    return () => {
      box?.remove()
      document.removeEventListener('pointerdown', start, true)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
    }
  }, [keys, active, bars, busy, readOnly])
  async function run(copy: boolean) {
    lock(true)
    warn('')
    try {
      const selected = bars.filter((b) => keys.has(b.key))
      if (selected.length !== keys.size || selected.some((b) => keys.get(b.key) !== b.project.updatedAt))
        throw Error('选中内容已变化，请取消并重新选择')
      const updates = batchBars(selected, all, offset, member, copy)
      const increase = updates.filter(
        (u) => u.plannedMinutes > selected.find((b) => b.project.id === u.id)!.project.plannedMinutes
      )
      if (
        increase.length &&
        !confirm('复制后有 ' + increase.length + ' 个项目超过计划，是否按实际排期增加预计人天？')
      )
        return
      if (await save(updates)) {
        set(new Map())
        toggle(false)
      }
    } catch (e) {
      warn((e as Error).message)
    } finally {
      lock(false)
    }
  }
  return {
    keys,
    control: (
      <button
        type="button"
        className={'btn btn-sm ' + (active ? 'btn-active-soft' : '')}
        onClick={() => {
          onToggle?.()
          toggle(!active)
        }}
        title="Ctrl 点选或 Shift 框选排期条"
      >
        多选
      </button>
    ),
    panel: (active || keys.size > 0) && (
      <div className="sp-batch team-row sp-flow">
        <b>{keys.size ? keys.size + ' 条排期' : '点选排期条或拖框选择'}</b>
        <label>
          偏移{' '}
          <input
            aria-label="偏移天数"
            className="input input-sm"
            type="number"
            value={offset}
            onChange={(e) => shift(+e.target.value)}
          />{' '}
          天
        </label>
        <select className="input input-sm" value={member} onChange={(e) => assign(e.target.value)}>
          <option value="">保留原成员</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              改派给 {p.name}
            </option>
          ))}
        </select>
        <button
          className="btn btn-sm btn-primary"
          disabled={!keys.size || busy}
          onClick={() => void run(false)}
        >
          移动或改派
        </button>
        <button className="btn btn-sm" disabled={!keys.size || busy} onClick={() => void run(true)}>
          复制排期
        </button>
        <button
          className="btn btn-sm"
          disabled={busy}
          onClick={() => {
            set(new Map())
            toggle(false)
            warn('')
          }}
        >
          取消
        </button>
        {error && <span role="alert">{error}</span>}
      </div>
    )
  }
}
