import { useMarkers, MarkerListButton } from './TimelineMarkers'
import { Bookmark, Scissors } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { formatShortMonthDay, addDays } from '@shared/dateUtils'
import { cutPreview, draftFor, sameStage, splitStage, type StageId } from '@shared/segments'
import type { TimelineBarSegment } from '@shared/timeline'
import type { Allocation, Project, SaveProjectPayload } from '@shared/types'
import { daysLabel } from '../utils/effort'
import { ConfirmDialog } from './ConfirmDialog'

type Save = (next: SaveProjectPayload, original: SaveProjectPayload, message: string) => Promise<void>
export interface CutRequest {
  project: Project
  stage: StageId
  date?: string
}
type Proposal = ReturnType<typeof cutPreview>

// Use the full track, not the bar bounding box. Bars can be clipped at either edge,
// and the live zoom updates CSS before committing the zoom factor to React.
export function timelineDayAt(lanes: HTMLElement | null, x: number) {
  if (!lanes?.dataset.start) return
  const rect = lanes.getBoundingClientRect()
  const count = Number(lanes.dataset.days)
  if (!count || !rect.width || x < rect.left || x >= rect.right) return
  const step = rect.width / count
  const index = Math.floor((x - rect.left) / step)
  return {
    date: addDays(lanes.dataset.start, index),
    left: rect.left + index * step,
    center: rect.left + (index + 0.5) * step
  }
}

function commitCut(original: SaveProjectPayload, stage: StageId, date: string, save: Save) {
  return save(
    splitStage(original, stage, date),
    original,
    '已在 ' + formatShortMonthDay(date) + ' 前切开 · 两段可分别拖动'
  )
}

export function CutDialog({
  request,
  project,
  allocations,
  close,
  save
}: {
  request: CutRequest
  project?: Project
  allocations: Allocation[]
  close: () => void
  save: Save
}) {
  const { stage } = request
  const [original] = useState(() => draftFor(request.project, allocations))
  const rows = useMemo(
    () =>
      original.allocations.filter((a) => sameStage(a, stage)).sort((a, b) => a.date.localeCompare(b.date)),
    [original, stage]
  )
  const [date, pick] = useState(() =>
    request.date && cutPreview(rows, request.date)
      ? request.date
      : (rows[Math.floor(rows.length / 2)]?.date ?? '')
  )
  const plan = cutPreview(rows, date)
  const stale = !project || request.project.updatedAt !== project.updatedAt || rows.length < 2
  const submit = () => {
    if (stale || !plan) return
    close()
    void commitCut(original, stage, date, save)
  }
  return (
    <ConfirmDialog
      title="切开排期"
      confirmLabel="确认切开"
      confirmDisabled={stale || !plan}
      onCancel={close}
      onConfirm={submit}
      description={
        stale ? (
          <div role="alert">排期已变化，请重新选择。</div>
        ) : (
          <div className="cut-dialog">
            <strong>
              {request.project.name}
              {stage.note ? ' · ' + stage.note : ''}
            </strong>
            <label>
              右段从这天开始
              <input
                type="date"
                aria-label="切分日期"
                className="input"
                value={date}
                min={addDays(rows[0].date, 1)}
                max={rows.at(-1)?.date}
                onChange={(e) => pick(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    submit()
                  }
                }}
              />
            </label>
            {plan ? (
              <div className="cut-pair">
                <div>
                  <b>{daysLabel(plan.before)}</b>
                  <span>
                    {formatShortMonthDay(rows[0].date)} – {formatShortMonthDay(plan.lastLeft)}
                  </span>
                </div>
                <Scissors size={17} />
                <div>
                  <b>{daysLabel(plan.after)}</b>
                  <span>
                    {formatShortMonthDay(plan.firstRight)} – {formatShortMonthDay(rows.at(-1)!.date)}
                  </span>
                </div>
              </div>
            ) : (
              <p role="alert">
                请选择 {addDays(rows[0].date, 1)} 至 {rows.at(-1)?.date} 之间的日期。
              </p>
            )}
            <small>保留原项目、备注和总人天。切开后可以分别移动两段。</small>
          </div>
        )
      }
    />
  )
}

export type TimelineTool = '' | 'mark' | 'cut'
interface HoverCut {
  source: HTMLElement
  bar: TimelineBarSegment
  x: number
  y: number
  height: number
  date: string
  plan: Proposal
}

export function TimelineTools({
  active,
  setActive,
  selection,
  bars,
  scroller,
  allocations,
  save,
  notify
}: {
  active: TimelineTool
  setActive: (next: TimelineTool) => void
  selection: boolean
  bars: TimelineBarSegment[]
  scroller: RefObject<HTMLDivElement | null>
  allocations: Allocation[]
  save: Save
  notify: (message: string, error?: boolean) => void
}) {
  const { open } = useMarkers()
  const marking = active === 'mark'
  const [preview, show] = useState<HoverCut>()
  const pending = useRef(false)
  const [dialog, choose] = useState<CutRequest>()
  const byKey = useMemo(() => new Map(bars.map((b) => [b.key, b])), [bars])
  useEffect(() => {
    const toggle = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.documentElement.dataset.scheduling ||
        document.querySelector(
          '.overlay,.project-context,.collab-popover,.timeline-zoom[data-dragging=true],:popover-open'
        ) ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]'))
      )
        return
      const key = e.key.toLowerCase()
      if (!selection && !e.shiftKey && (key === 'm' || key === 'c')) {
        e.preventDefault()
        const next = key === 'm' ? 'mark' : 'cut'
        setActive(active === next ? '' : next)
      } else if (active && (key === 'escape' || key === 'v')) {
        e.preventDefault()
        e.stopPropagation()
        setActive('')
      }
    }
    window.addEventListener('keydown', toggle, true)
    return () => window.removeEventListener('keydown', toggle, true)
  }, [active, selection, setActive])

  useEffect(() => {
    const grid = scroller.current
    if (!active || !grid) return
    let press: { x: number; y: number; key: string; revision: string; date: string } | undefined
    let last: HoverCut | undefined
    const clear = () => {
      press = undefined
      if (last) {
        last = undefined
        show(undefined)
      }
    }
    const get = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return
      const el = e.target.closest<HTMLElement>('[data-select-bar]')
      if (!el) return
      const bar = byKey.get(el.dataset.selectBar!)
      const point = timelineDayAt(el.closest('.tl-lanes-area'), e.clientX)
      if (!bar || !point) return
      const box = el.getBoundingClientRect()
      const x = marking ? point.center : point.left
      if (last && last.bar === bar && last.date === point.date && last.x === x && last.y === box.top)
        return last
      return {
        source: el,
        bar,
        x,
        y: box.top,
        height: box.height,
        date: point.date,
        plan: marking ? null : cutPreview(bar.allocations, point.date)
      }
    }
    const move = (e: PointerEvent) => {
      const target = get(e)
      if (last !== target) {
        last = target
        show(target)
      }
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !(e.target instanceof Element) || !e.target.closest('.tl-lanes-area')) return
      e.stopPropagation()
      e.preventDefault()
      const hit = get(e)
      if (hit)
        press = {
          x: e.clientX,
          y: e.clientY,
          key: hit.bar.key,
          revision: hit.bar.project.updatedAt,
          date: hit.date
        }
    }
    const click = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.tl-lanes-area')) return
      e.stopPropagation()
      e.preventDefault()
      const hit = get(e),
        start = press
      press = undefined
      if (
        !start ||
        !hit ||
        pending.current ||
        hit.bar.key !== start.key ||
        hit.date !== start.date ||
        start.revision !== hit.bar.project.updatedAt ||
        Math.hypot(start.x - e.clientX, start.y - e.clientY) > 6
      )
        return
      if (marking) {
        clear()
        setActive('')
        open(hit.source, hit.bar.project.id, hit.date, hit.x)
        return
      }
      if (!hit.plan) {
        notify(hit.bar.dayCount === 1 ? '这段只有一天，无法切开' : '切点前需要有排期，请向右移动一天')
        return
      }
      clear()
      pending.current = true
      void commitCut(draftFor(hit.bar.project, allocations), hit.bar, hit.date, save).finally(() => {
        pending.current = false
      })
    }
    const enter = (e: KeyboardEvent) => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== ' ') || !(e.target instanceof HTMLElement)) return
      const bar = byKey.get(e.target.dataset.selectBar || '')
      if (!bar) return
      e.preventDefault()
      e.stopPropagation()
      clear()
      if (marking) {
        setActive('')
        open(e.target, bar.project.id, bar.startDate)
      } else if (bar.dayCount < 2) notify('这段只有一天，无法切开')
      else choose({ project: bar.project, stage: bar })
    }
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest('#person-timeline,.timeline-toolbar,#timeline-options,.overlay')
      )
        setActive('')
    }
    const menu = () => {
      clear()
      setActive('')
    }
    grid.addEventListener('pointermove', move)
    grid.addEventListener('pointerdown', down, true)
    grid.addEventListener('click', click, true)
    grid.addEventListener('keydown', enter, true)
    grid.addEventListener('contextmenu', menu, true)
    grid.addEventListener('pointerleave', clear)
    grid.addEventListener('pointercancel', clear)
    grid.addEventListener('scroll', clear)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('blur', clear)
    window.addEventListener('resize', clear)
    return () => {
      clear()
      grid.removeEventListener('pointermove', move)
      grid.removeEventListener('pointerdown', down, true)
      grid.removeEventListener('click', click, true)
      grid.removeEventListener('keydown', enter, true)
      grid.removeEventListener('contextmenu', menu, true)
      grid.removeEventListener('pointerleave', clear)
      grid.removeEventListener('pointercancel', clear)
      grid.removeEventListener('scroll', clear)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('blur', clear)
      window.removeEventListener('resize', clear)
    }
  }, [active, byKey, scroller, allocations, save, notify, setActive, open, marking])
  return (
    <>
      <div className="timeline-tools">
        <button
          type="button"
          className={'btn btn-sm marker-btn' + (marking ? ' btn-active-soft' : '')}
          aria-label="标记"
          aria-pressed={marking}
          aria-keyshortcuts="M"
          title={
            selection
              ? '请先退出多选'
              : marking
                ? '点击项目条上的某一天打标 · Esc 退出'
                : '标记 (M) · 点击项目排期条上的某一天'
          }
          disabled={selection}
          onClick={() => setActive(marking ? '' : 'mark')}
        >
          <Bookmark size={15} />
          <span>标记</span>
        </button>
        <MarkerListButton onOpen={() => setActive('')} />
        <button
          type="button"
          className={'btn btn-sm clip-tool' + (active === 'cut' ? ' btn-active-soft' : '')}
          aria-label="剪刀"
          aria-pressed={active === 'cut'}
          aria-keyshortcuts="C"
          title={
            selection
              ? '请先退出多选'
              : active === 'cut'
                ? '点击排期条切开 · Esc 退出'
                : '剪刀 (C) · 点击排期条，从当天切开'
          }
          disabled={selection}
          onClick={() => setActive(active === 'cut' ? '' : 'cut')}
        >
          <Scissors size={15} />
          <span>剪刀</span>
        </button>
      </div>
      {active &&
        createPortal(
          preview ? (
            <CutGuide {...preview} marking={marking} />
          ) : (
            !dialog && (
              <div className="cut-instruction" role="status">
                {marking ? (
                  <>
                    <Bookmark size={15} />
                    点击项目排期条上的某一天
                  </>
                ) : (
                  <>
                    <Scissors size={15} />
                    点击排期条，从当天切开
                  </>
                )}{' '}
                <kbd>Esc</kbd> 退出
              </div>
            )
          ),
          document.body
        )}
      {dialog && (
        <CutDialog
          request={dialog}
          project={
            bars.find((b) => b.project.id === dialog.project.id && sameStage(b, dialog.stage))?.project
          }
          allocations={allocations}
          close={() => choose(undefined)}
          save={save}
        />
      )}
    </>
  )
}

function CutGuide({ x, y, height, date, bar, plan, marking }: HoverCut & { marking: boolean }) {
  // Keep the selected date readable while working just below the sticky header.
  const labelX = y < 254 ? (x < innerWidth - 260 ? x + 132 : x - 132) : x
  const left = Math.min(innerWidth - 125, Math.max(125, labelX))
  const top = y > 182 ? y - 69 : y + height + 12
  if (marking) {
    const marker = bar.project.markers?.find((m) => m.date === date)
    return (
      <div className="cut-guide mark-guide" data-mark-date={date} aria-hidden="true">
        <i style={{ left: x, top: y - 3, height: height + 6 }} />
        <div style={{ left, top }}>
          <b>{bar.project.name}</b>
          <Bookmark size={15} fill={marker?.color ?? 'none'} />
          <strong>{formatShortMonthDay(date)}</strong>
          <span>{marker ? '编辑标记' : '添加标记'}</span>
        </div>
      </div>
    )
  }
  return (
    <div className={'cut-guide' + (plan ? '' : ' blocked')} data-cut-date={date} aria-hidden="true">
      <i style={{ left: x, top: y - 6, height: height + 12 }} />
      <div style={{ left, top }}>
        <b>{bar.project.name}</b>
        <Scissors size={15} />
        {plan ? (
          <>
            <strong>{formatShortMonthDay(date)} 起</strong>
            <span>{daysLabel(plan.before)}</span>
            <em /> <span>{daysLabel(plan.after)}</span>
          </>
        ) : bar.dayCount === 1 ? (
          '仅一天，无法切开'
        ) : (
          '从第二个排期日开始切开'
        )}
      </div>
    </div>
  )
}
