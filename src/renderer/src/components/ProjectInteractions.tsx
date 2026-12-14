import { useMarkers } from './TimelineMarkers'
import { timelineDayAt, CutDialog, type CutRequest } from './TimelineTools'
import { sameStage, previousClip, joinPrevious } from '@shared/segments'
import { buildToggleBarTentativePayload, buildUpdateBarNotePayload } from '@shared/timeline'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import {
  ArrowRightLeft,
  Bookmark,
  Merge,
  Scissors,
  CalendarDays,
  CalendarPlus,
  CircleDashed,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Flag,
  Focus,
  Images,
  ListFilter,
  PencilLine,
  Plus,
  RotateCcw,
  UserPlus,
  Users
} from 'lucide-react'
import { addDays, formatShortMonthDay } from '@shared/dateUtils'
import {
  STAGE_NOTE_PRESETS,
  PROJECT_STATUS_OPTIONS,
  type Project,
  type WorkspaceSnapshot,
  type SaveProjectPayload
} from '@shared/types'
import { daysLabel } from '../utils/effort'
import { draftFor, withoutStage, type StageId, type EditorIntent } from '../utils/projectActions'
import { getPoolReviewBadge } from '../utils/projectNode'
import { getStatusTone } from '../utils/projectMeta'
import { rememberOrigin } from '../utils/motion'
import { Cover } from './ProjectOverview'
import { HoursMeter } from './HoursMeter'
import { ConfirmDialog } from './ConfirmDialog'
import './interactions.css'

type Anchor = {
  source: HTMLElement
  x: number
  y: number
  projectId?: string
  stage?: StageId
  personId?: string
  date?: string
}
type Props = {
  data: WorkspaceSnapshot
  open: (p: Project, action?: EditorIntent) => void
  create: (personId: string, date: string) => void
  locate: (projectId: string, personId: string) => void
  save: (next: SaveProjectPayload, original: SaveProjectPayload, message: string) => Promise<void>
}

function anchorAt(element: Element, x: number, y: number): Anchor | undefined {
  const source = element.closest<HTMLElement>('.view-stage [data-project],.view-stage [data-row-person]')
  if (!source) return
  const { project, stagePerson, stageNote, rowPerson } = source.dataset
  if (project)
    return {
      source,
      x,
      y,
      projectId: project,
      date:
        element.closest<HTMLElement>('[data-project-marker]')?.dataset.projectMarker ??
        timelineDayAt(
          stagePerson
            ? source.closest('.tl-lanes-area')
            : (element.closest('.pg-main-bar')?.closest('.tl-track') ?? null),
          x
        )?.date,
      stage: stagePerson
        ? { personId: stagePerson, note: stageNote || '', segmentId: source.dataset.segmentId }
        : undefined
    }
  if (!rowPerson) return
  const lanes = source.querySelector<HTMLElement>('.tl-lanes-area')
  const offset = lanes
    ? Math.floor((x - lanes.getBoundingClientRect().left) / Number(lanes.dataset.step))
    : -1
  const date =
    lanes?.dataset.start &&
    !element.closest('.tl-person-col') &&
    offset >= 0 &&
    offset < Number(lanes.dataset.days)
      ? addDays(lanes.dataset.start, offset)
      : undefined
  return { source, x, y, personId: rowPerson, date }
}

function position(box: RefObject<HTMLElement | null>, anchor: Anchor, hover = false) {
  const el = box.current
  if (!el) return
  const { width, height } = el.getBoundingClientRect()
  const gap = hover ? 18 : 3
  const left = anchor.x + gap + width > innerWidth - 10 ? anchor.x - width - gap : anchor.x + gap
  const top = anchor.y + gap + height > innerHeight - 10 ? anchor.y - height - gap : anchor.y + gap
  el.style.left = Math.round(Math.max(10, Math.min(innerWidth - width - 10, left))) + 'px'
  el.style.top = Math.round(Math.max(46, Math.min(innerHeight - height - 10, top))) + 'px'
}

function Preview({
  data,
  project: p,
  anchor
}: {
  data: WorkspaceSnapshot
  project: Project
  anchor: Anchor
}) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => position(box, anchor, true))
  const node = getPoolReviewBadge(p, data.meta.today)
  const all = data.allocations.filter((a) => a.projectId === p.id)
  const rows = anchor.stage ? all.filter((a) => sameStage(a, anchor.stage!)) : all
  const dates = rows.map((r) => r.date).sort()
  const sum = all.reduce((v, r) => v + r.minutes, 0)
  const person = data.people.find((t) => t.id === (anchor.stage?.personId || p.ownerId))
  const tone = getStatusTone(p.status)
  const range = dates.length
    ? formatShortMonthDay(dates[0]) +
      (dates[0] !== dates.at(-1) ? ' – ' + formatShortMonthDay(dates.at(-1)!) : '')
    : '待排期'
  return (
    <div
      className="project-tip"
      ref={box}
      role="tooltip"
      style={{ '--project-color': p.color } as CSSProperties}
    >
      <div className="tip-intro">
        <div className="tip-cover">
          <Cover name={p.name} color={p.color} filename={p.images[0]?.filename} />
        </div>
        <div>
          <span style={{ background: tone.bg, color: tone.color }}>{p.status || '未设置进度'}</span>
          <strong>{p.name}</strong>
        </div>
      </div>
      <div className="tip-info">
        <div>
          <Users />
          {person?.name || '待分配'} <b>{anchor.stage ? anchor.stage.note || '分工' : '负责人'}</b>
        </div>
        <div>
          <CalendarDays />
          {range}
          <b>{rows.length > 0 && daysLabel(rows.reduce((v, r) => v + r.minutes, 0))}</b>
        </div>
        {node && (
          <div>
            <Flag />
            {node.text}
          </div>
        )}
      </div>
      <div className="tip-coverage">
        <span>项目总排期</span>
        <HoursMeter scheduled={sum} planned={p.plannedMinutes} />
      </div>
      <footer>
        点击查看详情<span>右键打开快捷操作</span>
      </footer>
    </div>
  )
}

function StageNoteDialog({
  data,
  project,
  stage,
  save,
  close
}: Pick<Props, 'data' | 'save'> & { project: Project; stage: StageId; close: () => void }) {
  const [value, setValue] = useState(stage.note)
  // Retain the opening revision so an incoming team update cannot be overwritten.
  const [original] = useState(() => ({ project, allocations: data.allocations }))
  const changed = original.project.updatedAt !== project.updatedAt
  function submit() {
    if (changed) return
    close()
    if (value.trim() === stage.note) return
    const next = buildUpdateBarNotePayload({
      project: original.project,
      personId: stage.personId,
      oldNote: stage.note,
      segmentId: stage.segmentId,
      newNote: value,
      allAllocations: original.allocations
    })
    void save(
      next,
      draftFor(original.project, original.allocations),
      '已更新「' + project.name + '」的阶段备注'
    )
  }
  return (
    <ConfirmDialog
      title="阶段备注"
      confirmLabel={changed ? '关闭' : '保存备注'}
      onCancel={close}
      onConfirm={changed ? close : submit}
      description={
        <div className="stage-note-edit">
          <span>
            {data.people.find((v) => v.id === stage.personId)?.name} · {project.name}
          </span>
          <input
            autoFocus
            className="input"
            aria-label="阶段备注"
            placeholder="例如，拆件精修"
            maxLength={60}
            value={value}
            disabled={changed}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) submit()
            }}
          />
          {changed ? (
            <span role="alert">同事刚刚更新了项目，请关闭后重新打开。</span>
          ) : (
            <div className="preset-chips">
              {STAGE_NOTE_PRESETS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="preset-chip"
                  aria-pressed={value === tag}
                  onClick={() => setValue(value === tag ? '' : tag)}
                >
                  {tag}
                </button>
              ))}
              {value && (
                <button className="preset-chip" onClick={() => setValue('')}>
                  清空
                </button>
              )}
            </div>
          )}
        </div>
      }
    />
  )
}

export function ProjectInteractions({ data, open, create, locate, save }: Props) {
  const { enabled: toolsEnabled, open: openMarker } = useMarkers()
  const [split, chooseCut] = useState<CutRequest | null>(null)
  const [tip, setTip] = useState<Anchor | null>(null)
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [note, setNote] = useState<{ projectId: string; stage: StageId } | null>(null)
  const noteProject = note && data.projects.find((p) => p.id === note.projectId)
  const [status, setStatus] = useState(false)
  const [remove, setRemove] = useState<{ stage: StageId; project: Project } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const readOnly = !!data.meta.cachedAt
  const project = menu && data.projects.find((p) => p.id === menu.projectId)
  const hoverProject = tip && data.projects.find((p) => p.id === tip.projectId)
  const person = menu && data.people.find((p) => p.id === menu.personId)
  const close = () => {
    setMenu(null)
    setStatus(false)
  }
  useEffect(() => {
    let current: HTMLElement | undefined
    let timer = 0
    let mouseX = 0,
      mouseY = 0
    const hide = () => {
      clearTimeout(timer)
      if (current) {
        current = undefined
        setTip(null)
      }
    }
    const dismiss = () => {
      hide()
      close()
    }
    const hover = (e: PointerEvent) => {
      if (
        e.buttons ||
        e.pointerType === 'touch' ||
        !(e.target instanceof Element) ||
        document.documentElement.dataset.hover !== 'true' ||
        document.documentElement.dataset.scheduling
      ) {
        hide()
        return
      }
      const el = e.target.closest<HTMLElement>('.view-stage [data-project]')
      if (
        !el ||
        e.target.closest(
          'input,select,textarea,.project-date-pin,.is-editing-track,.tl-resize-handle,.tl-bar-actions,.project-actions,.list-thumb,[title]'
        )
      ) {
        if (current) hide()
        return
      }
      mouseX = e.clientX
      mouseY = e.clientY
      if (el === current) return
      hide()
      current = el
      timer = window.setTimeout(() => {
        if (
          !el.isConnected ||
          document.querySelector('.overlay,.sp-menu,.project-context,.collab-popover,:popover-open') ||
          document.documentElement.dataset.hover !== 'true'
        )
          return
        const point = anchorAt(el, mouseX, mouseY)
        if (point) setTip(point)
      }, 420)
    }
    const context = (e: MouseEvent | KeyboardEvent) => {
      if (
        e.type === 'click' &&
        (!(e.target instanceof Element) || !e.target.closest('[data-context],[data-quick-note]'))
      )
        return
      if (
        !(e.target instanceof Element) ||
        e.target.closest('input,select,textarea,[contenteditable]') ||
        document.documentElement.dataset.scheduling ||
        document.querySelector('.overlay')
      )
        return
      const rect = e.target.getBoundingClientRect()
      const pointer = e instanceof MouseEvent && (e.clientX !== 0 || e.clientY !== 0)
      const anchor = anchorAt(
        e.target,
        pointer ? e.clientX : Math.max(12, rect.left + 20),
        pointer ? e.clientY : rect.bottom
      )
      if (!anchor) return
      e.preventDefault()
      hide()
      setStatus(false)
      if (e.type === 'click' && e.target.closest('[data-quick-note]') && anchor.stage && anchor.projectId) {
        setMenu(null)
        setNote({ projectId: anchor.projectId, stage: anchor.stage })
      } else setMenu(anchor)
    }
    const press = (e: PointerEvent) => {
      hide()
      if (!(e.target instanceof Element && e.target.closest('.project-context'))) close()
    }
    const key = (e: KeyboardEvent) => {
      hide()
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) context(e)
    }
    const scroll = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest('.project-context'))) dismiss()
    }
    document.addEventListener('pointermove', hover)
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('pointerleave', hide)
    document.addEventListener('click', context)
    document.addEventListener('contextmenu', context)
    document.addEventListener('keydown', key)
    document.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointermove', hover)
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('pointerleave', hide)
      document.removeEventListener('click', context)
      document.removeEventListener('contextmenu', context)
      document.removeEventListener('keydown', key)
      document.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [])

  useLayoutEffect(() => {
    if (!menu || !box.current) return
    position(box, menu)
    box.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [menu, status])
  useEffect(() => {
    if (!menu && !remove) return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (remove) setRemove(null)
        else if (status) setStatus(false)
        else {
          menu?.source.focus({ preventScroll: true })
          close()
        }
        return
      }
      if (!menu || !box.current) return
      if (event.key === 'Tab') {
        close()
        return
      }
      const items = Array.from(box.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      if (!items.length) return
      const i = items.indexOf(document.activeElement as HTMLButtonElement)
      if (event.key === 'ArrowLeft' && status) setStatus(false)
      if (event.key === 'ArrowRight' && items[i]?.dataset.action === 'status') setStatus(true)
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (i + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      items[next].focus()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [menu, status, remove])

  const edit = (intent?: EditorIntent) => {
    if (!project || !menu) return
    rememberOrigin(menu.source)
    close()
    open(project, intent)
  }
  const stage = menu?.stage
  const stageRows =
    stage && project ? data.allocations.filter((a) => a.projectId === project.id && sameStage(a, stage)) : []
  const clip = toolsEnabled && project && stage && !readOnly ? draftFor(project, data.allocations) : null
  const tentative = stageRows.length > 0 && stageRows.every((a) => a.tentative)
  const append = () => {
    if (!stage || !stageRows.length) return
    edit({
      action: 'assign',
      personId: stage.personId,
      date: addDays(
        stageRows
          .map((r) => r.date)
          .sort()
          .at(-1)!,
        1
      )
    })
  }
  const toggleStage = () => {
    if (!project || !stage || readOnly) return
    close()
    const next = buildToggleBarTentativePayload({
      project,
      personId: stage.personId,
      segmentNote: stage.note,
      segmentId: stage.segmentId,
      tentative: !tentative,
      allAllocations: data.allocations
    })
    void save(
      next,
      draftFor(project, data.allocations),
      tentative ? '这段预估已转为正式排期' : '已标记为预估占位'
    )
  }
  const changeStatus = (value: string) => {
    close()
    if (!project || readOnly || project.status === value) return
    const original = draftFor(project, data.allocations)
    void save({ ...original, status: value }, original, '已将「' + project.name + '」更新为' + value)
  }
  const cancelStage = () => {
    setRemove(null)
    if (!remove || readOnly) return
    const original = draftFor(remove.project, data.allocations)
    void save(
      withoutStage(original, remove.stage),
      original,
      '已取消「' + remove.project.name + '」的这段排期'
    )
  }

  return (
    <>
      {tip && hoverProject && tip.source.isConnected && (
        <Preview data={data} project={hoverProject} anchor={tip} />
      )}
      {menu && (project || person) && menu.source.isConnected && (
        <div
          className="project-context"
          ref={box}
          role="menu"
          aria-label="快捷操作"
          onContextMenu={(e) => e.preventDefault()}
        >
          {project &&
            (status ? (
              <>
                <button role="menuitem" onClick={() => setStatus(false)}>
                  <ChevronLeft />
                  返回项目
                </button>
                <hr />
                {PROJECT_STATUS_OPTIONS.map((value) => (
                  <button
                    key={value}
                    role="menuitemradio"
                    aria-checked={value === project.status}
                    onClick={() => changeStatus(value)}
                  >
                    <i style={{ background: getStatusTone(value).color }} />
                    {value}
                    {value === project.status && <Check className="right" />}
                  </button>
                ))}
              </>
            ) : (
              <>
                <header>
                  <i style={{ background: project.color }} />
                  <span>{project.name}</span>
                </header>
                <button role="menuitem" onClick={() => edit()}>
                  <ClipboardList />
                  查看项目详情
                </button>
                {toolsEnabled && !readOnly && (menu.date || stage) && (
                  <>
                    {menu.date && (
                      <button
                        role="menuitem"
                        data-action="mark"
                        onClick={() => {
                          close()
                          openMarker(menu.source, project.id, menu.date, menu.x)
                        }}
                      >
                        <Bookmark />
                        {project.markers?.some((m) => m.date === menu.date) ? '编辑标记' : '添加标记'}
                        <small className="right">{formatShortMonthDay(menu.date)}</small>
                      </button>
                    )}
                    {stage && (
                      <button
                        role="menuitem"
                        disabled={stageRows.length < 2}
                        title={stageRows.length < 2 ? '仅一天，无法切开' : '选择日期，将排期切成两段'}
                        data-action="cut"
                        onClick={() => {
                          close()
                          chooseCut({ project, stage, date: menu.date })
                        }}
                      >
                        <Scissors />
                        切开排期
                      </button>
                    )}
                    {stage && clip && previousClip(clip, stage) && (
                      <button
                        role="menuitem"
                        data-action="join"
                        onClick={() => {
                          close()
                          void save(joinPrevious(clip, stage), clip, '已与上一段合并')
                        }}
                      >
                        <Merge />
                        与上一段合并
                      </button>
                    )}
                    <hr />
                  </>
                )}
                {!readOnly && (
                  <button
                    role="menuitem"
                    data-action="status"
                    aria-haspopup="menu"
                    onClick={() => setStatus(true)}
                  >
                    <PencilLine />
                    更改进度
                    <ChevronRight className="right" />
                  </button>
                )}
                <button role="menuitem" onClick={() => edit({ action: 'details' })}>
                  <Flag />
                  节点与资料
                </button>
                <button role="menuitem" onClick={() => edit({ action: 'media' })}>
                  <Images />
                  款式与送审
                </button>
                <hr />
                {menu.stage && !readOnly ? (
                  <>
                    <button
                      role="menuitem"
                      data-action="adjust"
                      onClick={() => edit({ action: 'adjust', stage: menu.stage! })}
                    >
                      <CalendarDays />
                      调整工期
                    </button>
                    <button
                      role="menuitem"
                      data-action="note"
                      onClick={() => {
                        setNote({ projectId: project.id, stage: menu.stage! })
                        close()
                      }}
                    >
                      <PencilLine />
                      阶段备注
                    </button>
                    <button role="menuitem" data-action="append" onClick={append}>
                      <CalendarPlus />
                      追加下一阶段
                    </button>
                    <button role="menuitem" data-action="toggle" onClick={toggleStage}>
                      <CircleDashed />
                      {tentative ? '确认预估排期' : '标记为预估'}
                    </button>
                    <button
                      role="menuitem"
                      data-action="transfer"
                      onClick={() => edit({ action: 'transfer', stage: menu.stage! })}
                    >
                      <ArrowRightLeft />
                      改派成员
                    </button>
                  </>
                ) : (
                  <button role="menuitem" onClick={() => edit({ action: 'team' })}>
                    <Users />
                    排期分工
                  </button>
                )}
                {!readOnly && (
                  <button role="menuitem" data-action="assign" onClick={() => edit({ action: 'assign' })}>
                    <UserPlus />
                    添加分工
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={() => {
                    close()
                    locate(project.id, '')
                  }}
                >
                  <Focus />
                  在时间轴单独查看
                </button>
                {menu.stage && !readOnly && (
                  <>
                    <hr />
                    <button
                      role="menuitem"
                      className="context-remove"
                      data-action="remove"
                      onClick={() => {
                        setRemove({ stage: menu.stage!, project })
                        close()
                      }}
                    >
                      <RotateCcw />
                      取消这段排期
                    </button>
                  </>
                )}
              </>
            ))}
          {person && (
            <>
              <header>
                <span>
                  {person.name} · {menu.date || '成员排期'}
                </span>
              </header>
              {!readOnly && menu.date && (
                <button
                  role="menuitem"
                  data-action="new"
                  onClick={() => {
                    close()
                    create(person.id, menu.date || data.meta.today)
                  }}
                >
                  <Plus />
                  从这天新建项目
                </button>
              )}
              <button
                role="menuitem"
                onClick={() => {
                  close()
                  locate('', person.id)
                }}
              >
                <ListFilter />
                只看这位成员
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  close()
                  locate('', '')
                }}
              >
                <Users />
                查看全部排期
              </button>
            </>
          )}
        </div>
      )}
      {split && !readOnly && toolsEnabled && (
        <CutDialog
          request={split}
          project={data.projects.find((p) => p.id === split.project.id)}
          allocations={data.allocations}
          close={() => chooseCut(null)}
          save={save}
        />
      )}
      {note && noteProject && !readOnly && (
        <StageNoteDialog
          data={data}
          save={save}
          project={noteProject}
          stage={note.stage}
          close={() => setNote(null)}
        />
      )}
      {remove && !readOnly && (
        <ConfirmDialog
          title="取消这段排期？"
          confirmLabel="取消排期"
          cancelLabel="保留"
          danger
          description={
            <div className="drop-confirm">
              <strong>{remove.project.name}</strong>
              <span>
                {data.people.find((p) => p.id === remove.stage.personId)?.name} ·{' '}
                {remove.stage.note || '当前分工'}
              </span>
              <span>会释放这段排期。项目、预计人天和其他分工都会保留。</span>
            </div>
          }
          onCancel={() => setRemove(null)}
          onConfirm={cancelStage}
        />
      )}
    </>
  )
}
