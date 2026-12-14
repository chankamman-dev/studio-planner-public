import { Bookmark, Check, CornerDownLeft, Crosshair, Pencil, ChevronDown, Trash2, X } from 'lucide-react'
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { getWeekdayLabel, isValidDateStr } from '@shared/dateUtils'
import { diffDays } from '@shared/timeline'
import { MARKER_COLORS, type Project, type MarkerCommand, type TimelineMarker } from '@shared/types'
import { DevDraftFlag } from './DevDraftFlag'
import './timeline-tools.css'

const colors = ['柑橘', '莓红', '紫罗兰', '湖蓝', '青绿', '草绿']
type MarkerRequest = { source: HTMLElement; projectId?: string; date?: string; x?: number }
type MarkerState = {
  enabled: boolean
  count: number
  readOnly: boolean
  open: (source: HTMLElement, projectId?: string, date?: string, x?: number) => void
}
type Props = Pick<MarkerState, 'enabled' | 'readOnly'> & {
  projects: Project[]
  save: (command: MarkerCommand) => Promise<void>
  jump: (projectId: string, date: string) => void
}
const MarkerContext = createContext<MarkerState>({ enabled: false, count: 0, readOnly: true, open: () => {} })
export const useMarkers = () => useContext(MarkerContext)
const paint = (color: string) => ({ '--mark': color }) as CSSProperties

export function MarkerProvider({ children, ...props }: Props & { children: ReactNode }) {
  const [request, show] = useState<MarkerRequest>()
  const { projects, readOnly, enabled } = props
  const value = useMemo<MarkerState>(
    () => ({
      enabled,
      count: projects.reduce((n, p) => n + (p.markers?.length ?? 0), 0),
      readOnly,
      open: (source, projectId, date, x) => show({ source, projectId, date, x })
    }),
    [projects, readOnly, enabled]
  )
  return (
    <MarkerContext.Provider value={value}>
      {children}
      {request && enabled && (
        <MarkerPanel
          {...props}
          request={request}
          close={() => {
            show(undefined)
            if (request.source.isConnected) request.source.focus({ preventScroll: true })
          }}
        />
      )}
    </MarkerContext.Provider>
  )
}

function MarkerPanel({
  projects,
  request,
  readOnly,
  close,
  save,
  jump
}: Props & { request: MarkerRequest; close: () => void }) {
  const [projectId, pickProject] = useState(request.projectId)
  const project = projects.find((p) => p.id === projectId)
  const [date, choose] = useState(request.date ?? '')
  const [query, search] = useState('')
  const list = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    return projects
      .flatMap((p) => (p.markers ?? []).map((m) => ({ ...m, name: p.name, id: p.id, code: p.code || '' })))
      .filter((m) => !q || [m.name, m.code, m.date, m.note].some((k) => k.toLocaleLowerCase().includes(q)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
  }, [projects, query])
  const [original, select] = useState(() => project?.markers?.find((m) => m.date === date))
  const [color, paintMark] = useState<string>(original?.color ?? MARKER_COLORS[0])
  const [note, write] = useState(original?.note ?? '')
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [discard, ask] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const current = project?.markers?.find((m) => m.date === date)
  const stale = !project || current?.version !== original?.version
  const dirty = !!date && (note !== (original?.note ?? '') || color !== (original?.color ?? MARKER_COLORS[0]))
  function edit(day: string, id = projectId) {
    if (!isValidDateStr(day)) return
    const marker = projects.find((p) => p.id === id)?.markers?.find((m) => m.date === day)
    pickProject(id)
    choose(day)
    select(marker)
    write(marker?.note ?? '')
    paintMark(marker?.color ?? MARKER_COLORS[0])
    ask(false)
    warn('')
  }
  function cancel() {
    if (busy) return
    if (discard) ask(false)
    else if (dirty && !readOnly) ask(true)
    else close()
  }
  async function submit(remove = false) {
    if (busy || readOnly || stale || !project || !date || discard || (!remove && original && !dirty)) return
    lock(true)
    warn('')
    try {
      await save({
        kind: 'marker',
        projectId: project.id,
        date,
        expectedVersion: original?.version ?? null,
        value: remove ? null : { note, color }
      })
      close()
    } catch (e) {
      warn(e instanceof Error ? e.message : '标记未保存，请重试')
      lock(false)
    }
  }
  useLayoutEffect(() => {
    const el = box.current!
    const locate = () => {
      const r = request.source.getBoundingClientRect()
      const x = request.x ?? r.left + r.width / 2
      const left = Math.max(10, Math.min(window.innerWidth - el.offsetWidth - 10, x - el.offsetWidth / 2))
      const above = r.bottom + el.offsetHeight + 22 > innerHeight && r.top - el.offsetHeight - 10 > 56
      const top = Math.max(
        56,
        Math.min(
          above ? r.top - el.offsetHeight - 10 : r.bottom + 10,
          window.innerHeight - el.offsetHeight - 12
        )
      )
      el.style.left = left + 'px'
      el.style.top = top + 'px'
      el.style.setProperty('--pointer', Math.max(18, Math.min(el.offsetWidth - 18, x - left)) + 'px')
      el.classList.toggle('has-pointer', Math.abs(top - r.bottom - 10) < 2)
    }
    locate()
    const observer = new ResizeObserver(locate)
    observer.observe(el)
    window.addEventListener('resize', locate)
    el.querySelector<HTMLElement>(
      discard ? '[data-continue]' : date ? 'textarea' : 'input, [data-locate]'
    )?.focus({ preventScroll: true })
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', locate)
    }
  }, [request, date, discard])
  function key(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
      e.preventDefault()
      if (date) void submit()
    }
    if (e.key === 'Tab') {
      const inputs = [
        ...box.current!.querySelectorAll<HTMLElement>('button:enabled,textarea:enabled,input:enabled')
      ]
      const at = inputs.indexOf(document.activeElement as HTMLElement)
      if (at === -1 || (e.shiftKey ? at === 0 : at === inputs.length - 1)) {
        e.preventDefault()
        inputs[e.shiftKey ? inputs.length - 1 : 0]?.focus()
      }
    }
  }
  return createPortal(
    <div
      className="overlay marker-layer"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault()
          cancel()
        }
      }}
    >
      <div
        ref={box}
        tabIndex={-1}
        className="marker-panel"
        onKeyDown={key}
        role="dialog"
        aria-modal="true"
        aria-labelledby="marker-heading"
        style={paint(color)}
      >
        <header>
          <span className={'marker-icon' + (!date ? ' all' : '')}>
            <Bookmark size={18} fill={date ? 'currentColor' : 'none'} />
          </span>
          <div>
            <b id="marker-heading">{date ? date + '  ' + getWeekdayLabel(date) : '项目日期标记'}</b>
            <small title={project?.name}>
              {readOnly ? '只读 · ' : ''}
              {date ? project?.name || '项目已删除' : '点击项目定位到标记日期'}
            </small>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="关闭标记"
            onClick={cancel}
            disabled={busy}
          >
            <X size={16} />
          </button>
        </header>
        {date ? (
          <>
            {!readOnly && (
              <div className="marker-palette" role="group" aria-label="标记颜色">
                {MARKER_COLORS.map((c, i) => (
                  <button
                    disabled={busy || discard}
                    key={c}
                    type="button"
                    aria-label={colors[i]}
                    title={colors[i]}
                    onClick={() => paintMark(c)}
                    style={paint(c)}
                    aria-pressed={c === color}
                  >
                    {c === color && <Check size={14} strokeWidth={3} />}
                  </button>
                ))}
              </div>
            )}
            <div className="marker-field">
              <textarea
                aria-label="日期备注"
                readOnly={readOnly || busy || discard}
                value={note}
                placeholder={readOnly ? '这一天没有备注' : '添加备注，例如「模型送审」或「样品签收」'}
                maxLength={200}
                onChange={(e) => write(e.target.value)}
              />
              {!readOnly && <small>{note.length} / 200</small>}
            </div>
            {import.meta.env.DEV && (dirty || busy) && <DevDraftFlag quiet />}
            {stale && !busy ? (
              <p role="alert">
                {project ? '标记已被其他成员修改。请先复制要保留的内容。' : '项目已删除，无法保存标记。'}
                {project && (
                  <button className="btn btn-sm" onClick={() => edit(date)}>
                    载入最新标记
                  </button>
                )}
              </p>
            ) : (
              error && <p role="alert">{error}</p>
            )}
            {!readOnly && (
              <footer>
                {discard ? (
                  <>
                    <b>放弃这次修改？</b>
                    <button className="btn btn-sm" data-continue="" onClick={() => ask(false)}>
                      继续编辑
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={close}>
                      放弃修改
                    </button>
                  </>
                ) : (
                  <>
                    {original && (
                      <button
                        className="btn btn-ghost btn-sm btn-danger"
                        data-remove-marker=""
                        title="删除标记，可撤销"
                        onClick={() => void submit(true)}
                        disabled={busy || stale}
                      >
                        <Trash2 size={14} />
                        删除
                      </button>
                    )}
                    <span />
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={cancel}>
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      data-save-marker=""
                      title="保存标记 (Ctrl+Enter)"
                      onClick={() => void submit()}
                      disabled={busy || stale || (!!original && !dirty)}
                    >
                      {busy ? '保存中…' : original ? '保存修改' : '添加标记'}
                      <CornerDownLeft size={13} />
                    </button>
                  </>
                )}
              </footer>
            )}
          </>
        ) : (
          <>
            <input
              className="input input-sm"
              type="search"
              aria-label="搜索项目标记"
              placeholder="搜索项目、日期或备注"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div className="marker-list">
              {!list.length && (
                <div className="marker-empty">
                  <Bookmark size={22} />
                  <b>{query ? '没有符合条件的标记' : '还没有项目标记'}</b>
                  {!readOnly && <span>在项目排期条上右键，选择「添加标记」。</span>}
                </div>
              )}
              {list.map((m) => (
                <div key={m.id + m.date} style={paint(m.color)}>
                  <button
                    type="button"
                    data-locate={m.date}
                    data-mark-project={m.id}
                    title={'定位到 ' + m.date}
                    onClick={() => {
                      close()
                      jump(m.id, m.date)
                    }}
                  >
                    <Bookmark fill="currentColor" size={16} />
                    <span>
                      <b title={m.name}>{m.name}</b>
                      <small>
                        {m.date} · {m.note || '无备注'}
                      </small>
                    </span>
                    <Crosshair size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon btn-sm btn-ghost"
                    aria-label={(readOnly ? '查看' : '编辑') + m.date + ' ' + m.name + ' 标记'}
                    onClick={() => edit(m.date, m.id)}
                  >
                    {readOnly ? <Bookmark size={14} /> : <Pencil size={14} />}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}

export function MarkerListButton({ onOpen }: { onOpen?: () => void }) {
  const { open, count, enabled, readOnly } = useMarkers()
  if (!enabled) return null
  return (
    <button
      type="button"
      aria-label="标记清单"
      aria-haspopup="dialog"
      className="btn btn-sm marker-btn marker-list-button"
      title={'查看项目标记 · ' + count + ' 条'}
      onClick={(e) => {
        onOpen?.()
        open(e.currentTarget)
      }}
    >
      {readOnly && (
        <>
          <Bookmark size={15} />
          标记
        </>
      )}
      {!!count && <small>{count}</small>}
      <ChevronDown size={14} />
    </button>
  )
}

function ProjectPin({
  project,
  marker,
  offset,
  dayWidth
}: {
  project: Project
  marker: TimelineMarker
  offset: number
  dayWidth?: number
}) {
  const { open, readOnly } = useMarkers()
  const [point, peek] = useState<{ left: number; top: number; above: boolean }>()
  useLayoutEffect(() => {
    if (!point) return
    const close = () => peek(undefined)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [point])
  const show = (source: HTMLElement) => {
    if (source.closest('.is-editing-track') || document.querySelector('.overlay,.project-context')) return
    const r = source.getBoundingClientRect()
    const above = r.top > 257
    peek({
      left: Math.max(128, Math.min(innerWidth - 128, r.left + r.width / 2)),
      top: above
        ? r.top - 8
        : (source.closest('.tl-bar,.pg-main-bar')?.getBoundingClientRect().bottom ?? r.bottom) + 7,
      above
    })
  }
  const style = {
    ...paint(marker.color),
    left: 'calc(' + (offset + 0.5) + ' * ' + (dayWidth ? dayWidth + 'px' : 'var(--dw)') + ' - 2px)'
  }
  return (
    <>
      <button
        type="button"
        className="project-date-pin"
        aria-haspopup="dialog"
        data-project-marker={marker.date}
        aria-label={
          (readOnly ? '查看' : '编辑') + '标记 · ' + project.name + ' · ' + marker.date + ' · ' + marker.note
        }
        style={style}
        onPointerDown={(e) => {
          peek(undefined)
          e.stopPropagation()
        }}
        onClick={(e) => {
          e.stopPropagation()
          peek(undefined)
          open(e.currentTarget, project.id, marker.date)
        }}
        onPointerEnter={(e) => show(e.currentTarget)}
        onPointerLeave={() => peek(undefined)}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget)
        }}
        onBlur={() => peek(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
          if (e.key === 'Escape') peek(undefined)
        }}
      />
      {point &&
        createPortal(
          <div
            role="tooltip"
            className="marker-peek"
            style={{
              ...paint(marker.color),
              left: point.left,
              top: point.top,
              translate: point.above ? '0 -100%' : undefined
            }}
          >
            <b>
              <Bookmark size={14} fill="currentColor" />
              {marker.date}　{getWeekdayLabel(marker.date)}
            </b>
            <small>{project.name}</small>
            {marker.note && <span>{marker.note}</span>}
          </div>,
          document.body
        )}
    </>
  )
}

// Pins belong to the project and calendar date, never to a lane or a clip ID.
export function ProjectPins({
  project,
  from,
  to,
  dayWidth
}: {
  project: Project
  from: string
  to: string
  dayWidth?: number
}) {
  return project.markers
    ?.filter((m) => m.date >= from && m.date <= to)
    .map((m) => (
      <ProjectPin
        key={m.version}
        project={project}
        marker={m}
        offset={diffDays(from, m.date)}
        dayWidth={dayWidth}
      />
    ))
}
