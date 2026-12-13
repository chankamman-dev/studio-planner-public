import { effortDays, effortMinutes } from '../utils/effort'
import { visibleDays, summarizeDays } from '../utils/visibleDays'
import { Pai } from './Pai'
import { usePreference } from '../utils/preferences'
import { useBarSelection } from './BarSelection'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FilterX,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PencilLine,
  Rows3,
  Search,
  UserPlus,
  Users,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { TimelineSplitter } from './TimelineSplitter'
import { pickStableColor } from '@shared/colors'
import {
  addDays,
  formatShortMonthDay,
  getIsoWeekday,
  getWeekStartMonday,
  getWeekdayLabel,
  isValidDateStr,
  isWorkday
} from '@shared/dateUtils'
import { formatHours, formatHoursWithUnit } from '@shared/scheduler'
import {
  buildAddCollaboratorPayload,
  buildDropProjectPayload,
  buildMoveBarPayload,
  buildPersonTimelineLayout,
  buildResizeBarPayload,
  buildTimelineDates,
  buildToggleBarTentativePayload,
  buildUpdateBarNotePayload,
  diffDays,
  findEndDateForWorkdays,
  TimelineBarSegment
} from '@shared/timeline'
import {
  Allocation,
  AppSettings,
  Person,
  Project,
  PROJECT_STATUS_OPTIONS,
  SaveProjectPayload,
  STAGE_NOTE_PRESETS
} from '@shared/types'
import {
  collectModelGroups,
  getGradeTone,
  getStatusTone,
  getThumbnailUrl,
  shortModelGroupLabel
} from '../utils/projectMeta'
import { useSlidingIndicator } from '../utils/useSlidingIndicator'

interface TimelineViewProps {
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  settings: AppSettings
  today: string
  filterPersonId: string
  filterProjectId: string
  onFilterPersonChange: (personId: string) => void
  onFilterProjectChange: (projectId: string) => void
  onOpenProject: (project: Project, focusDate?: string) => void
  onQuickCreateRange: (personId: string, startDate: string, endDate: string) => void
  onDirectSaveProject: (
    payload: SaveProjectPayload,
    undoPrevious: SaveProjectPayload | null,
    successMsg: string
  ) => Promise<void>
  onBatch:(items:SaveProjectPayload[])=>Promise<boolean>
}

type ZoomPreset = 'week' | 'biweek' | 'month' | 'quarter'
type RowDensity = 'comfortable' | 'compact'

const PRESET_WIDTHS: Record<ZoomPreset, number> = {
  week: 108,
  biweek: 56,
  month: 34,
  quarter: 22
}

const TOTAL_TIMELINE_DAYS = 105 // 15 weeks continuous window (fast & extendable)

interface ActiveBarDrag {
  mode: 'move' | 'resize-left' | 'resize-right'
  bar: TimelineBarSegment
  startClientX: number
  startClientY: number
  deltaDays: number
  targetPersonId: string
  moved: boolean
}

interface ActiveBrush {
  personId: string
  anchorIndex: number
  currentIndex: number
}

interface PoolHoverDrop {
  project: Project
  personId: string
  dayIndex: number
}

interface IndexedDayLoad {
  totalMinutes: number
  items: Array<{ projectName: string; minutes: number }>
}

function projectToUndoPayload(
  project: Project,
  allAllocations: readonly Allocation[]
): SaveProjectPayload {
  return {
    id: project.id,
    name: project.name,
    ownerId: project.ownerId,
    plannedMinutes: project.plannedMinutes,
    startDate: project.startDate,
    endDate: project.endDate,
    color: project.color,
    notes: project.notes,
    code: project.code,
    status: project.status,
    grade: project.grade,
    ip: project.ip,
    sku: project.sku,
    skuCount: project.skuCount,
    hoursPerSku: project.hoursPerSku,
    deadlineDate: project.deadlineDate,
    milestones: project.milestones,
    projectType: project.projectType,
    priority: project.priority,
    launchMonth: project.launchMonth,
    redWaxDate: project.redWaxDate,
    cargoDate: project.cargoDate,
    illustrator: project.illustrator,
    projectManager: project.projectManager,
    licensor: project.licensor,
    modelGroup: project.modelGroup,
    images: project.images,
    allocations: allAllocations
      .filter((a) => a.projectId === project.id)
      .map((a) => ({
        personId: a.personId,
        date: a.date,
        minutes: a.minutes,
        note: a.note ?? '',
        tentative: Boolean(a.tentative)
      }))
  }
}

type DockSortMode = 'urgency' | 'grade' | 'launch' | 'default'

const GRADE_RANK: Record<string, number> = { SS: 0, S: 1, A: 2, B: 3, C: 4 }

function isProjectDoneOrPaused(project: Project): boolean {
  const s = project.status ?? ''
  return s.includes('已完成') || s.includes('已发红蜡') || s === '暂停'
}

function getKeyDates(project: Project): string[] {
  const candidates: string[] = []
  for (const m of project.milestones ?? []) {
    if (m.date) candidates.push(m.date.replace(/\//g, '-'))
  }
  if (project.deadlineDate) candidates.push(project.deadlineDate.replace(/\//g, '-'))
  if (project.redWaxDate) {
    const norm = project.redWaxDate.replace(/\//g, '-')
    if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) candidates.push(norm)
  }
  candidates.sort()
  return candidates
}

function getNextUpcomingKeyDate(project: Project, today: string): string {
  const dates = getKeyDates(project)
  return dates.find((d) => d >= today) ?? ''
}

function getUrgencySortTuple(project: Project, today: string): [number, string, number] {
  const done = isProjectDoneOrPaused(project)
  const upcoming = getNextUpcomingKeyDate(project, today)
  const gradeRank = GRADE_RANK[project.grade.toUpperCase()] ?? 9
  if (upcoming && !done) return [0, upcoming, gradeRank]
  if (upcoming && done) return [1, upcoming, gradeRank]
  if (!done) return [2, '9999-99-99', gradeRank]
  return [3, '9999-99-99', gradeRank]
}

function parseLaunchMonthKey(raw: string): number {
  const m = /(\d{4})\D+(\d{1,2})/.exec(raw || '')
  if (!m) return 999999
  return Number(m[1]) * 100 + Number(m[2])
}

const MiniRing: React.FC<{
  percent: number
  size: number
  strokeWidth: number
  color: string
  trackColor?: string
  children?: React.ReactNode
}> = ({ percent, size, strokeWidth, color, trackColor = '#ebebeb', children }) => {
  const clamped = Math.max(0, Math.min(100, percent))
  const r = (size - strokeWidth) / 2
  const c = 2 * Math.PI * r
  const offset = c * (1 - clamped / 100)
  return (
    <div className="mini-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap={clamped ? 'round' : 'butt'}
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {children && <div className="mini-ring-center">{children}</div>}
    </div>
  )
}

export function getPoolReviewBadge(
  project: Project,
  today?: string
): { text: string; highlight: boolean } | null {
  const norm = (d: string) => d.replace(/\//g, '-')
  const isUpcoming = (d: string) => !today || norm(d) >= today

  const candidates: Array<{ label: string; date: string; priority: number }> = []
  for (const m of project.milestones ?? []) {
    if (m.date) {
      candidates.push({
        label: m.label,
        date: m.date,
        priority: m.label.includes('送审') || m.label.includes('审') ? 0 : 1
      })
    }
  }
  if (project.deadlineDate) {
    candidates.push({ label: '截止', date: project.deadlineDate, priority: 0 })
  }
  if (project.redWaxDate) {
    candidates.push({ label: '红蜡下放', date: project.redWaxDate, priority: 1 })
  }

  if (candidates.length > 0) {
    const upcoming = candidates
      .filter((c) => isUpcoming(c.date))
      .sort((a, b) => norm(a.date).localeCompare(norm(b.date)) || a.priority - b.priority)
    if (upcoming.length > 0) {
      return { text: `${upcoming[0].label} ${upcoming[0].date}`, highlight: true }
    }
    const latestPast = [...candidates].sort((a, b) => norm(b.date).localeCompare(norm(a.date)))[0]
    return { text: `${latestPast.label} ${latestPast.date} (已过)`, highlight: false }
  }
  if (project.launchMonth) {
    return { text: `上市 ${project.launchMonth}`, highlight: false }
  }
  return null
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  people,
  projects,
  allocations,
  settings,
  today,
  filterPersonId,
  filterProjectId,
  onFilterPersonChange,
  onFilterProjectChange,
  onOpenProject,
  onQuickCreateRange,
  onDirectSaveProject,
  onBatch
}) => {
  const [timelineStart, setTimelineStart] = useState<string>(() =>
    addDays(getWeekStartMonday(today), -14)
  )
  const [dayWidth, setDayWidth] = usePreference<number>('TimelineView.dayWidth', PRESET_WIDTHS.biweek)
  const [density, setDensity] = usePreference<RowDensity>('TimelineView.density', 'comfortable')
  const [dockOpen, setDockOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sp_dock_open') !== '0'
    } catch {
      return true
    }
  })
  const [bottomDeckOpen, setBottomDeckOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sp_bottom_deck') === '1'
    } catch {
      return false
    }
  })
  const [dockTab, setDockTab] = usePreference<'unscheduled' | 'all'>('TimelineView.dockTab', 'unscheduled')
  const [dockQuery, setDockQuery] = usePreference<string>('TimelineView.dockQuery', '')
  const [dockStatus, setDockStatus] = usePreference<string>('TimelineView.dockStatus', '')
  const [dockGroup, setDockGroup] = useState<string>(() => {
    try {
      return localStorage.getItem('sp_dock_group') ?? ''
    } catch {
      return ''
    }
  })
  const [dockSort, setDockSort] = useState<DockSortMode>(() => {
    try {
      const saved = localStorage.getItem('sp_dock_sort')
      if (saved === 'urgency' || saved === 'grade' || saved === 'launch' || saved === 'default') {
        return saved
      }
      return 'urgency'
    } catch {
      return 'urgency'
    }
  })
  const [jumpDate, setJumpDate] = useState<string>(today)

  const [barDrag, setBarDrag] = useState<ActiveBarDrag | null>(null)
  const [brush, setBrush] = useState<ActiveBrush | null>(null)
  const [poolDragProjectId, setPoolDragProjectId] = useState<string | null>(null)
  const [poolHover, setPoolHover] = useState<PoolHoverDrop | null>(null)
  const [quickCollab, setQuickCollab] = useState<{
    project: Project
    x: number
    y: number
    personId: string
    daysText: string
    startDate: string
    note: string
    tentative: boolean
  } | null>(null)
  const [quickNote, setQuickNote] = useState<{
    bar: TimelineBarSegment
    x: number
    y: number
    noteText: string
  } | null>(null)

  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const innerRef = useRef<HTMLDivElement | null>(null)
  const sliderRef = useRef<HTMLInputElement | null>(null)
  const dayWidthRef = useRef<number>(dayWidth)
  const zoomRafRef = useRef<number | null>(null)
  const zoomSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const hudRef = useRef<HTMLDivElement | null>(null)
  const didInitialScrollRef = useRef(false)

  // Keep ref synchronized when React dayWidth settles
  useEffect(() => {
    dayWidthRef.current = dayWidth
    if (innerRef.current) {
      innerRef.current.style.setProperty('--dw', `${dayWidth}px`)
    }
    if (sliderRef.current) {
      sliderRef.current.value = String(dayWidth)
    }
  }, [dayWidth])

  const toggleDock = () => {
    setDockOpen((prev) => {
      const next = !prev
      try {
        localStorage.setItem('sp_dock_open', next ? '1' : '0')
      } catch {}
      return next
    })
  }

  const toggleBottomDeck = () => {
    setBottomDeckOpen((prev) => {
      const next = !prev
      try {
        localStorage.setItem('sp_bottom_deck', next ? '1' : '0')
      } catch {}
      return next
    })
  }

  const barHeight = density === 'comfortable' ? 46 : 34
  const laneHeight = density === 'comfortable' ? 54 : 40
  const laneTopPad = 6
  const laneBottomPad = 8

  const dates = useMemo(
    () => buildTimelineDates(timelineStart, TOTAL_TIMELINE_DAYS),
    [timelineStart]
  )

  // Precompute workday flags + non-workday contiguous bands ONCE (drastically cuts DOM nodes!)
  const { workdayFlags, nonWorkdayBands, weekStartOffsets } = useMemo(() => {
    const flags: boolean[] = []
    const bands: Array<{ startIdx: number; span: number }> = []
    const mondayOffsets: number[] = []
    for (let i = 0; i < dates.length; i++) {
      const wd = isWorkday(dates[i], settings.workdays)
      flags.push(wd)
      if (!wd) {
        const last = bands[bands.length - 1]
        if (last && last.startIdx + last.span === i) {
          last.span += 1
        } else {
          bands.push({ startIdx: i, span: 1 })
        }
      }
      if (getIsoWeekday(dates[i]) === 1 && i > 0) {
        mondayOffsets.push(i)
      }
    }
    return { workdayFlags: flags, nonWorkdayBands: bands, weekStartOffsets: mondayOffsets }
  }, [dates, settings.workdays])

  // Keep all 15 weeks of cells, updating the summary only after scrolling settles.
  const [span, setSpan] = useState({ first: 0, end: 14 })
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const measure = () => {
      const label = el.querySelector('.tl-corner')?.getBoundingClientRect().width ?? 172
      const next = visibleDays(el.scrollLeft, el.clientWidth - label, dayWidthRef.current, dates.length)
      setSpan(prev => prev.first === next.first && prev.end === next.end ? prev : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scrollend', measure)
    const frame = requestAnimationFrame(measure)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      el.removeEventListener('scrollend', measure)
    }
  }, [dayWidth, dates.length])
  const spanLabel = [dates[span.first], dates[span.end - 1]].map(formatShortMonthDay).join(' – ')
  const windowWorkdayCount = useMemo(
    () => workdayFlags.slice(span.first, span.end).filter(Boolean).length,
    [workdayFlags, span]
  )

  const todayIndex = useMemo(() => {
    const idx = diffDays(timelineStart, today)
    return idx >= 0 && idx < dates.length ? idx : -1
  }, [timelineStart, today, dates.length])

  const monthSpans = useMemo(() => {
    const spans: Array<{ key: string; label: string; count: number }> = []
    for (const d of dates) {
      const ym = d.slice(0, 7)
      const [y, m] = ym.split('-')
      const last = spans[spans.length - 1]
      if (last && last.key === ym) {
        last.count += 1
      } else {
        spans.push({ key: ym, label: `${y}年${Number(m)}月`, count: 1 })
      }
    }
    return spans
  }, [dates])

  const projectsById = useMemo(() => {
    const m = new Map<string, Project>()
    for (const p of projects) m.set(p.id, p)
    return m
  }, [projects])

  const peopleById = useMemo(() => {
    const m = new Map<string, Person>()
    for (const p of people) m.set(p.id, p)
    return m
  }, [people])

  // O(N) Pre-indexed lookup tables: personId -> date -> load; projectId -> totalMinutes & participants
  const { loadIndex, allocMinutesByProject, participantsByProject } = useMemo(() => {
    const byPersonDate = new Map<string, Map<string, IndexedDayLoad>>()
    const byProjMins = new Map<string, number>()
    const byProjPeople = new Map<string, Map<string, number>>()

    for (const a of allocations) {
      if (a.minutes <= 0) continue
      const proj = projectsById.get(a.projectId)
      if (!proj) continue

      byProjMins.set(a.projectId, (byProjMins.get(a.projectId) ?? 0) + a.minutes)

      let pPeople = byProjPeople.get(a.projectId)
      if (!pPeople) {
        pPeople = new Map()
        byProjPeople.set(a.projectId, pPeople)
      }
      pPeople.set(a.personId, (pPeople.get(a.personId) ?? 0) + a.minutes)

      let dateMap = byPersonDate.get(a.personId)
      if (!dateMap) {
        dateMap = new Map()
        byPersonDate.set(a.personId, dateMap)
      }
      let cell = dateMap.get(a.date)
      if (!cell) {
        cell = { totalMinutes: 0, items: [] }
        dateMap.set(a.date, cell)
      }
      cell.totalMinutes += a.minutes
      cell.items.push({ projectName: proj.name, minutes: a.minutes })
    }

    return {
      loadIndex: byPersonDate,
      allocMinutesByProject: byProjMins,
      participantsByProject: byProjPeople
    }
  }, [allocations, projectsById])

  const unscheduledProjects = useMemo(
    () => projects.filter((p) => (allocMinutesByProject.get(p.id) ?? 0) === 0),
    [projects, allocMinutesByProject]
  )

  // Active scheduled projects for the bottom visual deck (fills bottom vertical whitespace meaningfully!)
  const activeScheduledProjects = useMemo(() => {
    return projects
      .filter((p) => (allocMinutesByProject.get(p.id) ?? 0) > 0 && (!filterProjectId || p.id === filterProjectId) && (!filterPersonId || participantsByProject.get(p.id)?.has(filterPersonId)))
      .sort((a, b) => {
        // Prioritize projects with gap or upcoming deadline
        const gapA = Math.max(0, a.plannedMinutes - (allocMinutesByProject.get(a.id) ?? 0))
        const gapB = Math.max(0, b.plannedMinutes - (allocMinutesByProject.get(b.id) ?? 0))
        if (gapA > 0 && gapB === 0) return -1
        if (gapB > 0 && gapA === 0) return 1
        return (a.startDate || '9999').localeCompare(b.startDate || '9999')
      })
  }, [projects, allocMinutesByProject, filterProjectId, filterPersonId, participantsByProject])

  const poolFiltered = Boolean(dockGroup || dockQuery.trim() || dockStatus)
  const allModelGroups = useMemo(() => collectModelGroups(projects), [projects])

  const handleSelectDockGroup = (grp: string) => {
    setDockGroup(grp)
    try {
      localStorage.setItem('sp_dock_group', grp)
    } catch {
      // Ignore storage errors
    }
  }

  const handleSelectDockSort = (mode: DockSortMode) => {
    setDockSort(mode)
    try {
      localStorage.setItem('sp_dock_sort', mode)
    } catch {
      // Ignore storage errors
    }
  }

  const upcomingNodes = useMemo(() => projects.flatMap(project => {
    if (filterProjectId && project.id !== filterProjectId) return []
    if (filterPersonId && !participantsByProject.get(project.id)?.has(filterPersonId)) return []
    if (dockGroup && project.modelGroup !== dockGroup) return []
    const rawNodes = [...(project.milestones ?? []),
      { label: '截止', date: project.deadlineDate },
      { label: '红蜡下放', date: project.redWaxDate }]
    const normalized = rawNodes
      .map((node) => ({ label: node.label, date: (node.date ?? '').trim().replace(/\//g, '-') }))
      .filter((node) => isValidDateStr(node.date) && node.date >= today)
    return normalized
      .filter((node, i) =>
        normalized.findIndex((other) => other.date === node.date && other.label === node.label) === i
      )
      .map((node) => ({ ...node, project }))
  }).sort((a, b) => a.date.localeCompare(b.date)), [projects, today, filterProjectId, filterPersonId, participantsByProject, dockGroup])

  const { scopedUnscheduledCount, scopedTotalCount } = useMemo(() => {
    if (!dockGroup) {
      return {
        scopedUnscheduledCount: unscheduledProjects.length,
        scopedTotalCount: projects.length
      }
    }
    return {
      scopedUnscheduledCount: unscheduledProjects.filter((p) => p.modelGroup === dockGroup).length,
      scopedTotalCount: projects.filter((p) => p.modelGroup === dockGroup).length
    }
  }, [dockGroup, unscheduledProjects, projects])

  const dockProjects = useMemo(() => {
    const base = dockTab === 'unscheduled' ? unscheduledProjects : projects
    const kw = dockQuery.trim().toLowerCase()
    const filtered = base.filter((p) => {
      if (dockGroup && p.modelGroup !== dockGroup) return false
      if (dockStatus && p.status !== dockStatus) return false
      if (kw) {
        const hay = `${p.name} ${p.code} ${p.ip} ${p.sku} ${p.status} ${p.modelGroup} ${p.notes}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })

    if (dockSort === 'default') return filtered
    return [...filtered].sort((a, b) => {
      if (dockSort === 'urgency') {
        const [ta, da, ga] = getUrgencySortTuple(a, today)
        const [tb, db, gb] = getUrgencySortTuple(b, today)
        if (ta !== tb) return ta - tb
        if (da !== db) return da < db ? -1 : 1
        return ga - gb
      }
      if (dockSort === 'grade') {
        const ga = GRADE_RANK[a.grade.toUpperCase()] ?? 9
        const gb = GRADE_RANK[b.grade.toUpperCase()] ?? 9
        if (ga !== gb) return ga - gb
        return (getNextUpcomingKeyDate(a, today) || '9999').localeCompare(
          getNextUpcomingKeyDate(b, today) || '9999'
        )
      }
      if (dockSort === 'launch') {
        const la = parseLaunchMonthKey(a.launchMonth)
        const lb = parseLaunchMonthKey(b.launchMonth)
        if (la !== lb) return la - lb
        return (GRADE_RANK[a.grade.toUpperCase()] ?? 9) - (GRADE_RANK[b.grade.toUpperCase()] ?? 9)
      }
      return 0
    })
  }, [dockTab, unscheduledProjects, projects, dockGroup, dockQuery, dockStatus, dockSort, today])

  const visiblePeople = useMemo(() => {
    let list = people
    if (filterPersonId) {
      list = list.filter((p) => p.id === filterPersonId)
    }
    if (filterProjectId) {
      const participants = new Set(
        allocations.filter((a) => a.projectId === filterProjectId).map((a) => a.personId)
      )
      const targetProj = projectsById.get(filterProjectId)
      if (targetProj) participants.add(targetProj.ownerId)
      list = list.filter((p) => participants.has(p.id))
    }
    return list
  }, [people, filterPersonId, filterProjectId, allocations, projectsById])

  const rowLayouts = useMemo(
    () =>
      buildPersonTimelineLayout({
        people: visiblePeople,
        projects,
        allocations,
        filterProjectId: filterProjectId || null
      }),
    [visiblePeople, projects, allocations, filterProjectId]
  )

  const selection=useBarSelection(useMemo(()=>rowLayouts.flatMap(r=>r.bars),[rowLayouts]),allocations,people,onBatch)
  // Precompute active load cells per person AND team-wide daily load footer in O(people * dates) using O(1) lookup!
  const { personWindowStats, teamDailyLoads, activeTeamCapacityPerWorkday } = useMemo(() => {
    const stats = new Map<
      string,
      {
        totalWindowMins: number
        overloadDays: number
        activeLoadCells: Array<{
          dayIdx: number
          date: string
          totalMinutes: number
          capacityMinutes: number
          overMinutes: number
          isWorkday: boolean
          tooltip: string
        }>
      }
    >()

    // Exclude placeholder "待分配" from team real workday capacity sum
    const realPeople = visiblePeople.filter((p) => !p.name.includes('待分配'))
    const capPerWorkday = realPeople.reduce((s, p) => s + p.dailyCapacityMinutes, 0)
    const teamTotals = new Array<number>(dates.length).fill(0)

    for (const person of visiblePeople) {
      const pDateMap = loadIndex.get(person.id)
      let totalWindowMins = 0
      let overloadDays = 0
      const activeLoadCells: Array<{
        dayIdx: number
        date: string
        totalMinutes: number
        capacityMinutes: number
        overMinutes: number
        isWorkday: boolean
        tooltip: string
      }> = []

      if (pDateMap) {
        for (let i = 0; i < dates.length; i++) {
          const date = dates[i]
          const cell = pDateMap.get(date)
          if (!cell || cell.totalMinutes <= 0) continue

          const wd = workdayFlags[i]
          const cap = wd ? person.dailyCapacityMinutes : 0
          const over = Math.max(0, cell.totalMinutes - cap)
          totalWindowMins += cell.totalMinutes
          teamTotals[i] += cell.totalMinutes
          if (over > 0 || !wd) overloadDays += 1

          const tooltip = [
            `${date} (${getWeekdayLabel(date)}) ${person.name}`,
            settings.showOverload && !wd
              ? `非工作日冲突：已排 ${formatHoursWithUnit(cell.totalMinutes)}（容量 0h）`
              : settings.showOverload && over > 0
                ? `超负荷：${formatHours(cell.totalMinutes)} / ${formatHours(cap)}h（超 ${formatHoursWithUnit(over)}）`
                : `负荷：${formatHours(cell.totalMinutes)} / ${formatHours(cap)}h`,
            ...cell.items.map((it) => `• ${it.projectName}：${formatHoursWithUnit(it.minutes)}`)
          ].join('\n')

          activeLoadCells.push({
            dayIdx: i,
            date,
            totalMinutes: cell.totalMinutes,
            capacityMinutes: cap,
            overMinutes: over,
            isWorkday: wd,
            tooltip
          })
        }
      }

      stats.set(person.id, { totalWindowMins, overloadDays, activeLoadCells })
    }

    const teamCells: Array<{
      dayIdx: number
      date: string
      totalMinutes: number
      capacityMinutes: number
    }> = []
    for (let i = 0; i < dates.length; i++) {
      if (teamTotals[i] > 0) {
        teamCells.push({
          dayIdx: i,
          date: dates[i],
          totalMinutes: teamTotals[i],
          capacityMinutes: workdayFlags[i] ? capPerWorkday : 0
        })
      }
    }

    return {
      personWindowStats: stats,
      teamDailyLoads: teamCells,
      activeTeamCapacityPerWorkday: capPerWorkday
    }
  }, [visiblePeople, dates, workdayFlags, loadIndex, settings.showOverload])

  const scrollToDate = useCallback(
    (targetDate: string, widthOverride?: number) => {
      const w = widthOverride ?? dayWidthRef.current
      let baseStart = timelineStart
      const offset = diffDays(baseStart, targetDate)
      if (offset < 3 || offset > TOTAL_TIMELINE_DAYS - 14) {
        baseStart = addDays(getWeekStartMonday(targetDate), -14)
        setTimelineStart(baseStart)
      }
      requestAnimationFrame(() => {
        const scroller = scrollerRef.current
        if (!scroller) return
        const idx = diffDays(baseStart, targetDate)
        scroller.scrollTo({ left: Math.max(0, (idx - 2) * w), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
      })
    },
    [timelineStart]
  )

  useEffect(() => {
    if (didInitialScrollRef.current || people.length === 0) return
    didInitialScrollRef.current = true
    const scroller = scrollerRef.current
    if (!scroller) return
    const idx = diffDays(timelineStart, today)
    // Show the current week when it fits. At high zoom keep today in view.
    const width = dayWidthRef.current
    const labelWidth = scroller.querySelector('.tl-corner')?.clientWidth ?? 172
    const visible = Math.floor((scroller.clientWidth - labelWidth) / width)
    const monday = diffDays(timelineStart, getWeekStartMonday(today))
    const start = visible >= 7 ? monday : idx - Math.max(0, Math.min(2, visible - 1))
    scroller.scrollLeft = Math.max(0, start * width)
  }, [people.length, timelineStart, today])

  /**
   * Zero-React-rerender live zoom: mutates CSS variable `--dw` and scrollLeft inside rAF,
   * then syncs React state ONCE after interaction settles (120ms) for text density thresholds.
   */
  const scheduleLiveZoom = useCallback(
    (nextWidth: number, anchorClientX?: number, immediateCommit = false) => {
      const clamped = Math.max(20, Math.min(130, Math.round(nextWidth)))
      const prevW = dayWidthRef.current
      if (clamped === prevW && !immediateCommit) return

      const scroller = scrollerRef.current
      let nextScrollLeft: number | null = null
      if (scroller) {
        if (anchorClientX !== undefined) {
          const rect = scroller.getBoundingClientRect()
          const cursorOffset = anchorClientX - rect.left - (scroller.querySelector('.tl-corner')?.getBoundingClientRect().width ?? 172)
          const cursorDayFloat = (cursorOffset + scroller.scrollLeft) / prevW
          nextScrollLeft = Math.max(0, Math.round(cursorDayFloat * clamped - cursorOffset))
        } else {
          const leftDayFloat = scroller.scrollLeft / prevW
          nextScrollLeft = Math.max(0, Math.round(leftDayFloat * clamped))
        }
      }

      dayWidthRef.current = clamped
      if (sliderRef.current) sliderRef.current.value = String(clamped)

      if (zoomRafRef.current !== null) cancelAnimationFrame(zoomRafRef.current)
      zoomRafRef.current = requestAnimationFrame(() => {
        zoomRafRef.current = null
        if (innerRef.current) {
          innerRef.current.style.setProperty('--dw', `${clamped}px`)
        }
        if (scroller && nextScrollLeft !== null) {
          scroller.scrollLeft = nextScrollLeft
        }
      })

      if (zoomSettleTimerRef.current) clearTimeout(zoomSettleTimerRef.current)
      if (immediateCommit) {
        setDayWidth(clamped)
      } else {
        zoomSettleTimerRef.current = setTimeout(() => {
          zoomSettleTimerRef.current = null
          setDayWidth(dayWidthRef.current)
        }, 120)
      }
    },
    []
  )

  // Bound ONCE — never detaches/reattaches during zoom!
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.14 : 0.88
      scheduleLiveZoom(dayWidthRef.current * factor, e.clientX, false)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      if (zoomRafRef.current !== null) cancelAnimationFrame(zoomRafRef.current)
      if (zoomSettleTimerRef.current) clearTimeout(zoomSettleTimerRef.current)
    }
  }, [scheduleLiveZoom])

  const handleFitViewport = () => {
    const el = scrollerRef.current
    if (!el) return
    const avail = Math.max(420, el.clientWidth - 172)
    const fitted = Math.max(22, Math.min(120, Math.floor(avail / 21)))
    scheduleLiveZoom(fitted, undefined, true)
    scrollToDate(today, fitted)
  }

  // Zero-re-render pointer drag: only updates React state when deltaDays / targetPersonId / moved ACTUALLY changes!
  useEffect(() => {
    if (!barDrag) return

    const onPointerMove = (e: PointerEvent) => {
      // Position floating HUD directly via DOM ref (ZERO React re-render per pixel!)
      if (hudRef.current) {
        hudRef.current.style.transform = `translate3d(${e.clientX + 14}px, ${e.clientY - 34}px, 0)`
      }

      const dx = e.clientX - barDrag.startClientX
      const dy = e.clientY - barDrag.startClientY
      const moved = barDrag.moved || Math.hypot(dx, dy) > 5
      const deltaDays = Math.round(dx / dayWidthRef.current)

      let targetPersonId = barDrag.bar.personId
      if (barDrag.mode === 'move') {
        for (const [pid, el] of rowRefs.current.entries()) {
          const r = el.getBoundingClientRect()
          if (e.clientY >= r.top && e.clientY <= r.bottom) {
            targetPersonId = pid
            break
          }
        }
      }

      if (
        moved !== barDrag.moved ||
        deltaDays !== barDrag.deltaDays ||
        targetPersonId !== barDrag.targetPersonId
      ) {
        setBarDrag((prev) =>
          prev ? { ...prev, deltaDays, targetPersonId, moved } : null
        )
      }
    }

    const onPointerUp = () => {
      const current = barDrag
      setBarDrag(null)

      if (!current.moved) {
        onOpenProject(current.bar.project, current.bar.startDate)
        return
      }

      const undoPayload = projectToUndoPayload(current.bar.project, allocations)

      try {
        if (current.mode === 'move') {
          if (current.deltaDays === 0 && current.targetPersonId === current.bar.personId) return
          const payload = buildMoveBarPayload({
            project: current.bar.project,
            sourcePersonId: current.bar.personId,
            sourceNote: current.bar.note,
            targetPersonId: current.targetPersonId,
            deltaDays: current.deltaDays,
            allAllocations: allocations
          })
          const targetName = peopleById.get(current.targetPersonId)?.name ?? ''
          const msg =
            current.targetPersonId !== current.bar.personId
              ? `已将「${current.bar.project.name}」的该段排期分配给 ${targetName}`
              : `已调整「${current.bar.project.name}」排期（${current.deltaDays > 0 ? `+${current.deltaDays}` : current.deltaDays}天）`
          void onDirectSaveProject(payload, undoPayload, msg)
        } else {
          if (current.deltaDays === 0) return
          const person = peopleById.get(current.bar.personId)
          if (!person) return
          let newStart = current.bar.startDate
          let newEnd = current.bar.endDate
          if (current.mode === 'resize-left') {
            newStart = addDays(current.bar.startDate, current.deltaDays)
            if (newStart > newEnd) newStart = newEnd
          } else {
            newEnd = addDays(current.bar.endDate, current.deltaDays)
            if (newEnd < newStart) newEnd = newStart
          }
          const payload = buildResizeBarPayload({
            project: current.bar.project,
            person,
            segmentNote: current.bar.note,
            newSegStart: newStart,
            newSegEnd: newEnd,
            allAllocations: allocations,
            workdays: settings.workdays
          })
          void onDirectSaveProject(
            payload,
            undoPayload,
            `已调整「${current.bar.project.name}」工期为 ${formatShortMonthDay(newStart)} ~ ${formatShortMonthDay(newEnd)}`
          )
        }
      } catch (error) {
        window.alert((error as Error).message)
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [barDrag, dayWidth, allocations, peopleById, settings.workdays, onOpenProject, onDirectSaveProject])

  useEffect(() => {
    if (!brush) return
    const onPointerUp = () => {
      const startIdx = Math.min(brush.anchorIndex, brush.currentIndex)
      const endIdx = Math.max(brush.anchorIndex, brush.currentIndex)
      const startDate = dates[Math.max(0, startIdx)]
      const endDate = dates[Math.min(dates.length - 1, endIdx)]
      const pid = brush.personId
      setBrush(null)
      if (startDate && endDate) {
        onQuickCreateRange(pid, startDate, endDate)
      }
    }
    window.addEventListener('pointerup', onPointerUp)
    return () => window.removeEventListener('pointerup', onPointerUp)
  }, [brush, dates, onQuickCreateRange])

  const getDayIndexFromClientX = (trackEl: HTMLElement, clientX: number): number => {
    const rect = trackEl.getBoundingClientRect()
    const x = clientX - rect.left
    return Math.max(0, Math.min(dates.length - 1, Math.floor(x / dayWidthRef.current)))
  }

  const handleTrackDragOver = (e: React.DragEvent<HTMLDivElement>, personId: string) => {
    const projId = poolDragProjectId || e.dataTransfer.getData('text/studio-project-id')
    if (!projId) return
    const project = projectsById.get(projId)
    if (!project) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    const dayIndex = getDayIndexFromClientX(e.currentTarget, e.clientX)
    setPoolHover((prev) =>
      prev && prev.personId === personId && prev.dayIndex === dayIndex && prev.project.id === projId
        ? prev
        : { project, personId, dayIndex }
    )
  }

  const handleTrackDrop = (e: React.DragEvent<HTMLDivElement>, person: Person) => {
    e.preventDefault()
    const projId = poolDragProjectId || e.dataTransfer.getData('text/studio-project-id')
    setPoolDragProjectId(null)
    setPoolHover(null)
    if (!projId) return
    const project = projectsById.get(projId)
    if (!project) return
    const dayIndex = getDayIndexFromClientX(e.currentTarget, e.clientX)
    const dropDate = dates[dayIndex]
    if (!dropDate) return

    if (allocations.some(a => a.projectId === project.id && a.personId === person.id)) {
      setQuickNote(null)
      setQuickCollab({ project, personId: person.id, startDate: dropDate,
        daysText: '1', note: '', tentative: false,
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - 330)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - 440)) })
      return
    }
    const undoPayload = projectToUndoPayload(project, allocations)
    const hadOtherParticipants = allocations.some(
      (a) => a.projectId === project.id && a.personId !== person.id
    )
    const payload = buildDropProjectPayload({
      project,
      targetPerson: person,
      dropDate,
      allAllocations: allocations,
      workdays: settings.workdays
    })
    const msg = hadOtherParticipants
      ? `已将 ${person.name} 加入「${project.name}」协作排期（自 ${formatShortMonthDay(dropDate)} 起）`
      : `已将「${project.name}」排入 ${person.name}（${formatShortMonthDay(payload.startDate)} ~ ${formatShortMonthDay(payload.endDate)}）`
    void onDirectSaveProject(payload, undoPayload, msg)
  }

  const handleOpenQuickCollab = (bar: TimelineBarSegment, e: React.MouseEvent, stage = false) => {
    e.stopPropagation()
    const proj = bar.project
    const existingPids = new Set(
      allocations.filter((a) => a.projectId === proj.id).map((a) => a.personId)
    )
    const candidate =
      people.find((p) => !existingPids.has(p.id) && !p.name.includes('待分配')) ??
      people.find((p) => !existingPids.has(p.id)) ??
      people[0]
    const scheduled = allocMinutesByProject.get(proj.id) ?? 0
    const gap = Math.max(0, proj.plannedMinutes - scheduled)
    const defaultHours =
      gap > 0
        ? formatHours(gap)
        : proj.hoursPerSku > 0
          ? String(proj.hoursPerSku)
          : '40'

    const popX = Math.min(window.innerWidth - 330, Math.max(16, e.clientX - 140))
    const popY = Math.min(window.innerHeight - 310, Math.max(64, e.clientY + 14))
    setQuickNote(null)
    setQuickCollab({
      project: proj,
      x: popX,
      y: popY,
      personId: stage ? bar.personId : candidate?.id ?? '',
      daysText: stage ? '1' : effortDays(Number(defaultHours)*60,candidate?.dailyCapacityMinutes || 480),
      startDate: stage ? addDays(bar.endDate, 1) : proj.startDate || today,
      note: '',
      tentative: false
    })
  }

  const handleToggleBarTentative = (bar: TimelineBarSegment, e: React.MouseEvent) => {
    e.stopPropagation()
    const nextTentative = !bar.tentative
    const undoPayload = projectToUndoPayload(bar.project, allocations)
    const payload = buildToggleBarTentativePayload({
      project: bar.project,
      personId: bar.personId,
      segmentNote: bar.note,
      tentative: nextTentative,
      allAllocations: allocations
    })
    void onDirectSaveProject(
      payload,
      undoPayload,
      nextTentative
        ? `已将「${bar.project.name}」此段排期标为「预估占位」`
        : `已将「${bar.project.name}」此段排期转为正式排期`
    )
  }

  const handleOpenQuickNote = (bar: TimelineBarSegment, e: React.MouseEvent) => {
    e.stopPropagation()
    const popX = Math.min(window.innerWidth - 330, Math.max(16, e.clientX - 140))
    const popY = Math.min(window.innerHeight - 240, Math.max(64, e.clientY + 14))
    setQuickCollab(null)
    setQuickNote({ bar, x: popX, y: popY, noteText: bar.note })
  }

  const handleSaveQuickNote = (overrideText?: string) => {
    if (!quickNote) return
    const nextNote = (overrideText !== undefined ? overrideText : quickNote.noteText).trim()
    const undoPayload = projectToUndoPayload(quickNote.bar.project, allocations)
    const payload = buildUpdateBarNotePayload({
      project: quickNote.bar.project,
      personId: quickNote.bar.personId,
      oldNote: quickNote.bar.note,
      newNote: nextNote,
      allAllocations: allocations
    })
    const projName = quickNote.bar.project.name
    setQuickNote(null)
    void onDirectSaveProject(
      payload,
      undoPayload,
      nextNote ? `已为「${projName}」补充备注：${nextNote}` : `已清空「${projName}」的排期条备注`
    )
  }

  const handleConfirmQuickCollab = () => {
    if (!quickCollab) return
    const collabPerson = peopleById.get(quickCollab.personId)
    const mins = effortMinutes(quickCollab.daysText,collabPerson?.dailyCapacityMinutes || 480)
    if (!collabPerson || !mins || mins <= 0) return

    const undoPayload = projectToUndoPayload(quickCollab.project, allocations)
    let payload: SaveProjectPayload
    try {
      payload = buildAddCollaboratorPayload({
        project: quickCollab.project,
        collaborator: collabPerson,
        startDate: quickCollab.startDate || today,
        targetMinutes: mins,
        note: quickCollab.note,
        tentative: quickCollab.tentative,
        allAllocations: allocations,
        workdays: settings.workdays
      })
    } catch (error) {
      window.alert((error as Error).message)
      return
    }
    const projName = quickCollab.project.name
    const noteSuffix = quickCollab.note.trim() ? `（${quickCollab.note.trim()}）` : ''
    setQuickCollab(null)
    void onDirectSaveProject(
      payload,
      undoPayload,
      `已将 ${collabPerson.name} 加入「${projName}」${noteSuffix}（${formatHoursWithUnit(mins)}）`
    )
  }

  const activePreset: ZoomPreset | null =
    dayWidth >= 92
      ? 'week'
      : dayWidth >= 48 && dayWidth <= 72
        ? 'biweek'
        : dayWidth >= 28 && dayWidth <= 42
          ? 'month'
          : dayWidth <= 25
            ? 'quarter'
            : null

  const zoomSlider = useSlidingIndicator(activePreset)
  const dockTabSlider = useSlidingIndicator(`${dockOpen}-${dockTab}-${scopedUnscheduledCount}-${scopedTotalCount}`)

  const hasFilter = Boolean(filterPersonId || filterProjectId)

  const dragHudText = useMemo(() => {
    if (!barDrag || !barDrag.moved) return null
    if (barDrag.mode === 'move') {
      const nextStart = addDays(barDrag.bar.startDate, barDrag.deltaDays)
      const nextEnd = addDays(barDrag.bar.endDate, barDrag.deltaDays)
      const targetName = peopleById.get(barDrag.targetPersonId)?.name ?? ''
      const changedPerson = barDrag.targetPersonId !== barDrag.bar.personId
      return `${changedPerson ? `改派给 ${targetName} · ` : ''}${formatShortMonthDay(nextStart)} ~ ${formatShortMonthDay(nextEnd)}`
    } else {
      let s = barDrag.bar.startDate
      let e = barDrag.bar.endDate
      if (barDrag.mode === 'resize-left') {
        s = addDays(s, barDrag.deltaDays)
        if (s > e) s = e
      } else {
        e = addDays(e, barDrag.deltaDays)
        if (e < s) e = s
      }
      const span = diffDays(s, e) + 1
      return `工期：${formatShortMonthDay(s)} ~ ${formatShortMonthDay(e)}（跨 ${span} 天）`
    }
  }, [barDrag, peopleById])

  // Pure CSS vertical day-line grid driven entirely by `--dw` (ZERO React re-render on zoom!)
  const timelineInnerStyle = useMemo<React.CSSProperties>(
    () =>
      ({
        '--dw': `${dayWidth}px`,
        '--total-days': dates.length
      }) as React.CSSProperties,
    [dayWidth, dates.length]
  )

  return (
    <>
      {selection.panel}
      <div className="toolbar">
        <div className="toolbar-group">
          {selection.control}
          <div className="bui-btn-group">
            <button
              type="button"
              className="bui-group-btn"
              onClick={() => setTimelineStart((s) => addDays(s, -14))}
            >
              <ChevronLeft size={14} />
              更早
            </button>
            <button
              type="button"
              className="bui-group-btn"
              onClick={() => {
                setJumpDate(today)
                scrollToDate(today)
              }}
            >
              今天
            </button>
            <button
              type="button"
              className="bui-group-btn"
              onClick={() => setTimelineStart((s) => addDays(s, 14))}
            >
              更晚
              <ChevronRight size={14} />
            </button>
          </div>

          <input
            type="date"
            className="input input-sm tabular"
            aria-label="跳转到日期"
            style={{ width: 124 }}
            value={jumpDate}
            onChange={(e) => {
              if (e.target.value) {
                setJumpDate(e.target.value)
                scrollToDate(e.target.value)
              }
            }}
          />

          <div ref={zoomSlider.containerRef} className="segmented has-slider" aria-label="缩放视图">
            {zoomSlider.indicator.ready && (
              <span
                className="sliding-thumb"
                style={{
                  transform: `translate3d(${zoomSlider.indicator.left}px, ${zoomSlider.indicator.top}px, 0)`,
                  width: zoomSlider.indicator.width,
                  height: zoomSlider.indicator.height
                }}
                aria-hidden="true"
              />
            )}
            {(
              [
                ['week', '周'],
                ['biweek', '双周'],
                ['month', '月'],
                ['quarter', '季度']
              ] as Array<[ZoomPreset, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`segmented-btn ${activePreset === key ? 'active' : ''}`}
                onClick={() => scheduleLiveZoom(PRESET_WIDTHS[key], undefined, true)}
              >
                {label}
              </button>
            ))}
          </div>

          <button className="btn btn-sm timeline-options-btn" popoverTarget="timeline-options"><Rows3 size={14}/>视图选项</button>
          <div popover="auto" id="timeline-options">
            <strong>缩放 · Ctrl + 滚轮</strong>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ZoomOut size={13} color="#64748b" />
            <input
              ref={sliderRef}
              type="range" aria-label="时间轴缩放"
              className="zoom-slider"
              min={20}
              max={130}
              defaultValue={dayWidth}
              onInput={(e) => scheduleLiveZoom(Number((e.target as HTMLInputElement).value), undefined, false)}
              onChange={(e) => scheduleLiveZoom(Number(e.target.value), undefined, false)}
              title="拖动缩放时间轴密度（也可 Ctrl + 滚轮）"
            />
            <ZoomIn size={13} color="#64748b" />
          </div>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={handleFitViewport}
            title="自适应当前窗口宽度"
          >
            <Maximize2 size={13} />
            自适应窗口
          </button>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
            title="切换行高密度（舒适双行 / 紧凑单行）"
          >
            <Rows3 size={13} />
            {density === 'comfortable' ? '切换为紧凑行高' : '切换为舒适行高'}
          </button>
          </div>
        </div>

        <div className="toolbar-group">
          <select
            className="select select-sm"
            value={filterPersonId}
            onChange={(e) => onFilterPersonChange(e.target.value)}
          >
            <option value="">全部人员 ({people.length})</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            className="select select-sm"
            style={{ maxWidth: 165 }}
            value={filterProjectId}
            onChange={(e) => onFilterProjectChange(e.target.value)}
          >
            <option value="">全部项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {hasFilter && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                onFilterPersonChange('')
                onFilterProjectChange('')
              }}
            >
              <FilterX size={13} />
              清除
            </button>
          )}
        </div>
      </div>

        <div className="timeline-workspace">
          {/* Collapsible Left Project Pool Sidebar */}
          {dockOpen ? (
            <aside className="pool-dock">
              <div className="pool-dock-header">
                <div className="pool-dock-title-row">
                  <span className="pool-dock-title">排期池</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <div ref={dockTabSlider.containerRef} className="segmented pool-dock-tabs has-slider">
                      {dockTabSlider.indicator.ready && (
                        <span
                          className="sliding-thumb"
                          style={{
                            transform: `translate3d(${dockTabSlider.indicator.left}px, ${dockTabSlider.indicator.top}px, 0)`,
                            width: dockTabSlider.indicator.width,
                            height: dockTabSlider.indicator.height
                          }}
                          aria-hidden="true"
                        />
                      )}
                      <button
                        type="button"
                        className={`segmented-btn ${dockTab === 'unscheduled' ? 'active' : ''}`}
                        onClick={() => setDockTab('unscheduled')}
                      >
                        待排 {scopedUnscheduledCount}
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn ${dockTab === 'all' ? 'active' : ''}`}
                        onClick={() => setDockTab('all')}
                      >
                        全部 {scopedTotalCount}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={toggleDock}
                      title="收起排期池"
                    >
                      <PanelLeftClose size={13} />
                    </button>
                  </div>
                </div>

                {allModelGroups.length > 0 && (
                  <div className="pool-group-pills" role="group" aria-label="模型组筛选">
                    <button
                      type="button"
                      className={`pool-group-pill ${dockGroup === '' ? 'active' : ''}`}
                      onClick={() => handleSelectDockGroup('')}
                    >
                      全部
                    </button>
                    {allModelGroups.map((grp) => (
                      <button
                        key={grp}
                        type="button"
                        className={`pool-group-pill ${dockGroup === grp ? 'active' : ''}`}
                        onClick={() => handleSelectDockGroup(dockGroup === grp ? '' : grp)}
                        title={grp}
                      >
                        {shortModelGroupLabel(grp)}
                      </button>
                    ))}
                  </div>
                )}

                <div className="bui-search-well">
                  <Search size={13} color="#a1a1a1" style={{ flexShrink: 0 }} />
                  <input
                    type="text"
                    className="bui-search-input"
                    placeholder="搜项目 / IP / 编码..."
                    aria-label="筛选排期池项目"
                    value={dockQuery}
                    onChange={(e) => setDockQuery(e.target.value)}
                  />
                </div>

                <div className="pool-dock-filters">
                  <select
                    className="select select-sm"
                    style={{ flex: 1, minWidth: 0 }}
                    aria-label="按进度筛选排期池"
                    value={dockStatus}
                    onChange={(e) => setDockStatus(e.target.value)}
                  >
                    <option value="">全部进度</option>
                    {PROJECT_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select select-sm"
                    style={{ flex: 1, minWidth: 0 }}
                    value={dockSort}
                    onChange={(e) => handleSelectDockSort(e.target.value as DockSortMode)}
                    title="项目排序方式"
                  >
                    <option value="urgency">按节点紧急</option>
                    <option value="grade">按等级优先</option>
                    <option value="launch">按上市月份</option>
                    <option value="default">默认顺序</option>
                  </select>
                </div>
              </div>

              <div className="pool-dock-list">
                {dockProjects.length === 0 ? (
                  <div className="pool-empty">
                    <Pai size={42} mood={poolFiltered ? 'looking' : 'happy'} />
                    {poolFiltered ? (
                      <>
                        没有匹配的项目
                        <button className="btn btn-sm" onClick={() => {
                          setDockQuery('')
                          setDockStatus('')
                          handleSelectDockGroup('')
                        }}>清除筛选</button>
                      </>
                    ) : projects.length ? '所有项目都已排入时间轴' : '新建项目后，在这里拖动排期'}
                  </div>
                ) : (
                  dockProjects.map((proj) => {
                    const statusTone = getStatusTone(proj.status)
                    const gradeTone = getGradeTone(proj.grade)
                    const schedMins = allocMinutesByProject.get(proj.id) ?? 0
                    const cover = proj.images[0]
                    const node = getPoolReviewBadge(proj, today)

                    return (
                      <div
                        key={proj.id}
                        className="pool-card"
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onOpenProject(proj)
                          }
                        }}
                        draggable
                        onDragStart={(e) => {
                          setPoolDragProjectId(proj.id)
                          e.dataTransfer.setData('text/studio-project-id', proj.id)
                          e.dataTransfer.effectAllowed = 'copy'
                        }}
                        onDragEnd={() => {
                          setPoolDragProjectId(null)
                          setPoolHover(null)
                        }}
                        onClick={() => onOpenProject(proj)}
                        title="拖到右侧成员行排期，或点击编辑"
                      >
                        {cover && (
                          <img
                            src={getThumbnailUrl(cover.filename)}
                            alt={proj.name}
                            className="pool-card-thumb"
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                          />
                        )}
                        <div className="pool-card-body">
                          <div className="pool-card-head">
                            {!cover && (
                              <span
                                className="pool-card-dot"
                                style={{ background: proj.color }}
                              />
                            )}
                            <div className="pool-card-name">{proj.name}</div>
                            {proj.grade && (
                              <span
                                className="pool-grade-tag"
                                style={{
                                  background: gradeTone.bg,
                                  color: gradeTone.color
                                }}
                              >
                                {proj.grade}
                              </span>
                            )}
                          </div>
                          <div className="pool-card-meta">
                            {proj.status && (
                              <span
                                className="soft-tag"
                                style={{
                                  background: statusTone.bg,
                                  color: statusTone.color
                                }}
                              >
                                {proj.status}
                              </span>
                            )}
                            {proj.sku && (
                              <span className="pool-meta-text tabular">SKU {proj.sku}</span>
                            )}
                            {schedMins === 0 && proj.plannedMinutes > 0 && (
                              <span className="pool-estimate tabular">待排 {formatHoursWithUnit(proj.plannedMinutes)}</span>
                            )}
                            {schedMins > 0 && (
                              <span className="pool-meta-ok tabular">
                                已排 {formatHoursWithUnit(schedMins)}
                              </span>
                            )}
                          </div>
                          {node && (
                            <div className={`pool-card-footer tabular ${node.highlight ? 'highlight' : ''}`}>
                              <span className="pool-node-dot" />
                              <span>{node.text}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </aside>
          ) : (
            <button
              type="button"
              className="pool-collapsed-rail"
              onClick={toggleDock}
              title="展开左侧项目排期池"
            >
              <PanelLeftOpen size={15} />
              <span className="rail-text">排期池</span>
              <span className="count-pill tabular">{unscheduledProjects.length}</span>
            </button>
          )}

          {/* Right Main Column: High-Speed Timeline + Bottom Active Projects Visual Deck */}
          <div className="timeline-main-col">
            <div id="person-timeline" className="timeline-card" ref={scrollerRef}>
              <div
                className="timeline-inner tl-var-inner"
                ref={innerRef}
                style={timelineInnerStyle}
              >
                {/* Sticky 2-tier Header */}
                <div className="tl-header">
                  <div className="tl-corner">
                    <div className="tl-corner-title">成员 · 可见时段</div>
                    <div className="tl-corner-sub tabular" title="按屏幕内的日期统计成员全部项目工时">{spanLabel}</div>
                  </div>
                  <div className="tl-header-dates tl-var-track-width">
                    <div className="tl-months-row">
                      {monthSpans.map((m) => (
                        <div
                          key={m.key}
                          className="tl-month-cell tl-var-span"
                          style={{ '--span': m.count } as React.CSSProperties}
                        >
                          <span>{m.label}</span>
                        </div>
                      ))}
                    </div>
                    <div className="tl-days-row">
                      {dates.map((date, i) => {
                        const isToday = i === todayIndex
                        const workday = workdayFlags[i]
                        const dayNum = Number(date.slice(8, 10))
                        const wk = getWeekdayLabel(date)
                        const isMonday = getIsoWeekday(date) === 1
                        return (
                          <div
                            key={date}
                            title={date + " " + wk}
                            className={`tl-day-header tl-var-day tabular ${isToday ? 'today' : ''} ${!workday ? 'nonworkday' : ''}`}
                            style={{
                              borderLeft: isMonday ? '1px solid #cbd5e1' : undefined
                            }}
                          >
                            <span className="tl-day-num">
                              {dayNum}
                            </span>
                            {dayWidth >= 28 && (
                              <span className="tl-day-wk">
                                {isToday && dayWidth >= 40 ? '今天' : dayWidth >= 48 ? wk : wk.slice(1)}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>

                {/* Person Rows (Ultra-lightweight DOM!) */}
                {rowLayouts.map(({ person, bars, laneCount }, rowIdx) => {
                  const lanesHeight =
                    Math.max(1, laneCount) * laneHeight + laneTopPad + laneBottomPad
                  const isDropTarget =
                    (barDrag?.moved &&
                      barDrag.mode === 'move' &&
                      barDrag.targetPersonId === person.id) ||
                    poolHover?.personId === person.id

                  const pStat = personWindowStats.get(person.id) ?? {
                    totalWindowMins: 0,
                    overloadDays: 0,
                    activeLoadCells: []
                  }
                  const visible = summarizeDays(pStat.activeLoadCells, span)
                  const capacity = windowWorkdayCount * person.dailyCapacityMinutes
                  const avatarColor = pickStableColor(rowIdx)
                  const cleanName = person.name.replace(/[（(].*?[）)]/g, '').trim() || person.name
                  const avatarChar =
                    cleanName.length <= 3 ? cleanName.slice(-1) : cleanName.slice(0, 1)

                  return (
                    <div
                      key={person.id}
                      className={`tl-row ${isDropTarget ? 'drop-target' : ''}`}
                      ref={(el) => {
                        if (el) rowRefs.current.set(person.id, el)
                        else rowRefs.current.delete(person.id)
                      }}
                    >
                      <div className="tl-person-col" title={
                        spanLabel + ' · 全部项目已排 ' + formatHoursWithUnit(visible.minutes) + ' / 容量 ' + formatHoursWithUnit(capacity) +
                        '\n完整 15 周已排 ' + formatHoursWithUnit(pStat.totalWindowMins) +
                        (settings.showOverload ? ' · 超负荷 ' + pStat.overloadDays + ' 天' : '')
                      }>
                        {(() => {
                          const capTotal = Math.max(1, capacity)
                          const loadPct = Math.round((visible.minutes / capTotal) * 100)
                          const ringColor =
                            settings.showOverload && visible.overloadDays > 0
                              ? '#e11d48'
                              : loadPct >= 80
                                ? '#5464e9'
                                : '#1ca58c'
                          return (
                            <MiniRing percent={loadPct} size={38} strokeWidth={3} color={ringColor}>
                              <div
                                className="person-avatar"
                                style={{ '--avatar-color': avatarColor } as React.CSSProperties}
                              >
                                {avatarChar}
                              </div>
                            </MiniRing>
                          )
                        })()}
                        <div className="person-col-info">
                          <div className="person-cell-name" title={person.name}>
                            {person.name}
                          </div>
                          <div className="person-cell-meta tabular">
                            <span>
                              {formatHoursWithUnit(person.dailyCapacityMinutes)}/日 · 已排{' '}
                              {formatHoursWithUnit(visible.minutes)}
                            </span>
                            {settings.showOverload && visible.overloadDays > 0 && (
                              <span className="person-overload-pill">
                                超负荷 {visible.overloadDays} 天
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="tl-track tl-var-track"
                        onDragOver={(e) => handleTrackDragOver(e, person.id)}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            setPoolHover((prev) => (prev?.personId === person.id ? null : prev))
                          }
                        }}
                        onDrop={(e) => handleTrackDrop(e, person)}
                      >
                        {/* Only render non-workday bands (~15 divs instead of 105!) + week dividers */}
                        {nonWorkdayBands.map((b) => (
                          <div
                            key={b.startIdx}
                            className="tl-weekend-band tl-var-pos-span"
                            style={{ '--i': b.startIdx, '--span': b.span } as React.CSSProperties}
                          />
                        ))}
                        {weekStartOffsets.map((idx) => (
                          <div
                            key={idx}
                            className="tl-week-divider tl-var-pos"
                            style={{ '--i': idx } as React.CSSProperties}
                          />
                        ))}
                        {todayIndex >= 0 && (
                          <div
                            className="tl-today-line tl-var-today"
                            style={{ '--i': todayIndex } as React.CSSProperties}
                          />
                        )}

                        {/* Sparse Daily Load Strip: calm at rest, partial/overload always clear */}
                        <div className="tl-load-strip">
                          {pStat.activeLoadCells.map((c) => {
                            const isDanger = settings.showOverload && (!c.isWorkday || c.overMinutes > 0)
                            const isFull = c.isWorkday && c.totalMinutes >= c.capacityMinutes && !isDanger
                            const isPartial = c.isWorkday && !isFull && !isDanger
                            const ratio =
                              c.capacityMinutes > 0
                                ? Math.min(1, c.totalMinutes / c.capacityMinutes)
                                : 1
                            const barColor = isDanger
                              ? '#e11d48'
                              : isFull
                                ? 'rgba(24, 24, 27, 0.16)'
                                : '#10b981'

                            return (
                              <div
                                key={c.dayIdx}
                                className={`tl-load-cell-abs tl-var-pos-day tabular ${
                                  isDanger && !c.isWorkday
                                    ? 'nonworkday-conflict'
                                    : isDanger
                                      ? 'overload'
                                      : isFull
                                        ? 'full'
                                        : isPartial
                                          ? 'partial'
                                          : ''
                                }`}
                                style={{ '--i': c.dayIdx } as React.CSSProperties}
                                title={c.tooltip}
                              >
                                <span className="tl-load-label">
                                  {dayWidth >= 52
                                    ? isDanger
                                      ? `${formatHours(c.totalMinutes)}/${formatHours(c.capacityMinutes)}!`
                                      : `${formatHours(c.totalMinutes)}/${formatHours(c.capacityMinutes)}h`
                                    : dayWidth >= 28
                                      ? `${formatHours(c.totalMinutes)}h`
                                      : isDanger
                                        ? '!'
                                        : ''}
                                </span>
                                <div className="tl-load-fill">
                                  <div
                                    className="tl-load-fill-bar"
                                    style={{ width: `${ratio * 100}%`, background: barColor }}
                                  />
                                </div>
                              </div>
                            )
                          })}
                        </div>

                        {/* Gantt Bars Area */}
                        <div
                          className="tl-lanes-area"
                          style={{
                            minHeight: lanesHeight,
                            '--lane-count': laneCount,
                            '--bar-base': `${barHeight}px`
                          } as React.CSSProperties}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return
                            if ((e.target as HTMLElement).closest('.tl-bar')) return
                            const idx = getDayIndexFromClientX(e.currentTarget, e.clientX)
                            setBrush({ personId: person.id, anchorIndex: idx, currentIndex: idx })
                          }}
                          onPointerMove={(e) => {
                            if (!brush || brush.personId !== person.id) return
                            const idx = getDayIndexFromClientX(e.currentTarget, e.clientX)
                            if (idx !== brush.currentIndex) {
                              setBrush((prev) => (prev ? { ...prev, currentIndex: idx } : null))
                            }
                          }}
                        >
                          {brush && brush.personId === person.id && (() => {
                            const sIdx = Math.min(brush.anchorIndex, brush.currentIndex)
                            const eIdx = Math.max(brush.anchorIndex, brush.currentIndex)
                            const sDate = dates[sIdx]
                            const eDate = dates[eIdx]
                            return (
                              <div
                                className="tl-brush-preview tl-var-bar"
                                style={{ '--i': sIdx, '--span': eIdx - sIdx + 1 } as React.CSSProperties}
                              >
                                {sDate && eDate
                                  ? `+ 新建 ${formatShortMonthDay(sDate)}${eIdx > sIdx ? ` ~ ${formatShortMonthDay(eDate)}` : ''}`
                                  : '+ 新建'}
                              </div>
                            )
                          })()}

                          {poolHover && poolHover.personId === person.id && (() => {
                            const dropDate = dates[poolHover.dayIndex]
                            const previewEnd = dropDate
                              ? findEndDateForWorkdays(dropDate, 5, settings.workdays)
                              : dropDate
                            const span =
                              dropDate && previewEnd ? diffDays(dropDate, previewEnd) + 1 : 5
                            return (
                              <div
                                className="tl-drop-ghost tl-var-bar"
                                style={{
                                  '--i': poolHover.dayIndex,
                                  '--span': span,
                                  '--lane': 0
                                } as React.CSSProperties}
                              >
                                放入「{poolHover.project.name}」({formatShortMonthDay(dropDate)} 起)
                              </div>
                            )
                          })()}

                          {bars.map((bar) => {
                            const isBeingDragged = barDrag?.bar.key === bar.key && barDrag.moved
                            let renderStart = bar.startDate
                            let renderEnd = bar.endDate
                            if (isBeingDragged) {
                              if (barDrag.mode === 'move') {
                                renderStart = addDays(bar.startDate, barDrag.deltaDays)
                                renderEnd = addDays(bar.endDate, barDrag.deltaDays)
                              } else if (barDrag.mode === 'resize-left') {
                                renderStart = addDays(bar.startDate, barDrag.deltaDays)
                                if (renderStart > renderEnd) renderStart = renderEnd
                              } else {
                                renderEnd = addDays(bar.endDate, barDrag.deltaDays)
                                if (renderEnd < renderStart) renderEnd = renderStart
                              }
                            }

                            const startIdx = diffDays(timelineStart, renderStart)
                            const endIdx = diffDays(timelineStart, renderEnd)
                            if (endIdx < 0 || startIdx >= dates.length) return null

                            const clampedStart = Math.max(0, startIdx)
                            const clampedEnd = Math.min(dates.length - 1, endIdx)
                            const spanDays = clampedEnd - clampedStart + 1
                            const widthPx = Math.max(24, spanDays * dayWidth - 4)
                            const cover = bar.project.images[0]
                            const totalProjSched = allocMinutesByProject.get(bar.project.id) ?? 0
                            const projGapMins = Math.max(
                              0,
                              bar.project.plannedMinutes - totalProjSched
                            )
                            const isOverdue = Boolean(
                              bar.project.deadlineDate && renderEnd > bar.project.deadlineDate
                            )
                            const skuEquiv =
                              bar.project.hoursPerSku > 0
                                ? Number(
                                    (bar.totalMinutes / (bar.project.hoursPerSku * 60)).toFixed(1)
                                  )
                                : null

                            return (
                              <div
                                key={bar.key}
                                data-select-bar={bar.key}
                                className={`tl-bar tl-var-bar ${selection.keys.has(bar.key)?'sp-selected':''} ${density === 'comfortable' ? 'comfortable' : ''} ${bar.tentative ? 'tentative' : ''} ${isBeingDragged ? 'dragging' : ''} ${isOverdue ? 'overdue' : ''}`}
                                style={
                                  {
                                    '--i': clampedStart,
                                    '--span': spanDays,
                                    '--lane': bar.laneIndex,
                                    '--bar-color': bar.project.color
                                  } as React.CSSProperties
                                }
                                title={`${bar.tentative ? '[预估占位] ' : ''}${bar.project.name}${bar.note ? ` · ${bar.note}` : ''}\n${person.name}：${bar.startDate} ~ ${bar.endDate}（${formatHoursWithUnit(bar.totalMinutes)}）${bar.project.deadlineDate ? `\n截止日：${bar.project.deadlineDate}` : ''}${projGapMins > 0 ? `\n项目尚缺：${formatHoursWithUnit(projGapMins)}` : ''}`}
                                onPointerDown={(e) => {
                                  if (e.button !== 0) return
                                  if ((e.target as HTMLElement).closest('.tl-bar-collab-btn')) return
                                  e.stopPropagation()
                                  setBarDrag({
                                    mode: 'move',
                                    bar,
                                    startClientX: e.clientX,
                                    startClientY: e.clientY,
                                    deltaDays: 0,
                                    targetPersonId: bar.personId,
                                    moved: false
                                  })
                                }}
                              >
                                <div
                                  className="tl-resize-handle left"
                                  onPointerDown={(e) => {
                                    if (e.button !== 0) return
                                    e.stopPropagation()
                                    setBarDrag({
                                      mode: 'resize-left',
                                      bar,
                                      startClientX: e.clientX,
                                      startClientY: e.clientY,
                                      deltaDays: 0,
                                      targetPersonId: bar.personId,
                                      moved: false
                                    })
                                  }}
                                />

                                <span className="tl-bar-accent" aria-hidden="true" />

                                {cover && widthPx >= 64 && (
                                  <img
                                    src={getThumbnailUrl(cover.filename)}
                                    alt=""
                                    className="tl-bar-thumb"
                                    style={
                                      density === 'comfortable'
                                        ? { width: 32, height: 32, borderRadius: 6 }
                                        : undefined
                                    }
                                    loading="lazy"
                                    decoding="async"
                                    draggable={false}
                                  />
                                )}

                                <div className="tl-bar-content">
                                  <div className="tl-bar-caption">
                                    <div className="tl-bar-line1">
                                      {bar.tentative && (
                                        <span className="tl-bar-tentative-tag">预估</span>
                                      )}
                                      <span className="tl-bar-name">{bar.project.name}</span>
                                      {bar.note && widthPx >= 110 && (
                                        <span className="tl-bar-note-tag">{bar.note}</span>
                                      )}
                                    </div>
                                    <div className="tl-short-details tabular">
                                      <span className="tl-short-stage">{bar.note || bar.project.status}</span>
                                      {isOverdue && <strong>超期</strong>}
                                      <span>{formatHoursWithUnit(bar.totalMinutes)}</span>
                                    </div>
                                    {density === 'comfortable' && widthPx >= 120 && (
                                      <div className="tl-bar-line2 tabular">
                                        {bar.project.status && <span>{bar.project.status}</span>}
                                        {bar.project.sku && <span>· SKU {bar.project.sku}</span>}
                                        {skuEquiv !== null && <span>· 约{skuEquiv}款</span>}
                                        {bar.project.deadlineDate && (
                                          <span style={{ color: isOverdue ? '#dc2626' : undefined }}>
                                            · 截{formatShortMonthDay(bar.project.deadlineDate)}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isOverdue && widthPx >= 110 && (
                                  <span className="pill pill-sm pill-danger">超期</span>
                                )}

                                {projGapMins > 0 && !isOverdue && widthPx >= 170 && (
                                  <span className="pill pill-sm pill-warn tabular">
                                    缺{formatHoursWithUnit(projGapMins)}
                                  </span>
                                )}

                                {bar.isMultiPerson && widthPx >= 135 && (
                                  <span className="tl-bar-multi">
                                    <Users size={10} />
                                    {bar.participantCount}
                                  </span>
                                )}

                                {widthPx >= 86 && (
                                  <span className="tl-bar-badge tabular">
                                    {formatHoursWithUnit(bar.totalMinutes)}
                                  </span>
                                )}

                                <div className="tl-bar-actions">
                                  {widthPx >= 75 && (
                                    <button
                                      type="button"
                                      className="tl-bar-collab-btn"
                                      title={bar.tentative ? '转为正式确认排期' : '标为预估占位（灰显）'}
                                      onClick={(e) => handleToggleBarTentative(bar, e)}
                                    >
                                      {bar.tentative ? '转正式' : '预估'}
                                    </button>
                                  )}

                                  {widthPx >= 95 && (
                                    <button
                                      type="button"
                                      className="tl-bar-collab-btn"
                                      title="补充阶段备注"
                                      onClick={(e) => handleOpenQuickNote(bar, e)}
                                    >
                                      <PencilLine size={10} />
                                      备注
                                    </button>
                                  )}

                                  {widthPx >= 95 && (
                                    <button type="button" className="tl-bar-collab-btn"
                                      title="为该成员追加下一段排期"
                                      onClick={e => handleOpenQuickCollab(bar, e, true)}>+ 阶段</button>
                                  )}

                                  {widthPx >= 135 && (
                                    <button
                                      type="button"
                                      className="tl-bar-collab-btn"
                                      title="快速添加协作成员"
                                      onClick={(e) => handleOpenQuickCollab(bar, e)}
                                    >
                                      <UserPlus size={10} />
                                      协作
                                    </button>
                                  )}

                                </div>
                                <div
                                  className="tl-resize-handle right"
                                  onPointerDown={(e) => {
                                    if (e.button !== 0) return
                                    e.stopPropagation()
                                    setBarDrag({
                                      mode: 'resize-right',
                                      bar,
                                      startClientX: e.clientX,
                                      startClientY: e.clientY,
                                      deltaDays: 0,
                                      targetPersonId: bar.personId,
                                      moved: false
                                    })
                                  }}
                                />
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  )
                })}

                {/* Team-wide Daily Capacity Summary Footer Row */}
                <div className="tl-team-footer">
                  <div className="tl-person-col tl-team-footer-label">
                    <div className="person-col-info">
                      <div style={{ fontWeight: 700, fontSize: 12 }}>团队每日总负荷</div>
                      <div className="field-hint tabular">
                        标准满载 {formatHoursWithUnit(activeTeamCapacityPerWorkday)}/天
                      </div>
                    </div>
                  </div>
                  <div className="tl-track tl-var-track tl-team-footer-track">
                    {nonWorkdayBands.map((b) => (
                      <div
                        key={b.startIdx}
                        className="tl-weekend-band tl-var-pos-span"
                        style={{ '--i': b.startIdx, '--span': b.span } as React.CSSProperties}
                      />
                    ))}
                    {todayIndex >= 0 && (
                      <div
                        className="tl-today-line tl-var-today"
                        style={{ '--i': todayIndex } as React.CSSProperties}
                      />
                    )}
                    {teamDailyLoads.map((c) => {
                      const pct =
                        c.capacityMinutes > 0
                          ? Math.min(100, Math.round((c.totalMinutes / c.capacityMinutes) * 100))
                          : 100
                      const over = settings.showOverload && c.totalMinutes > c.capacityMinutes
                      const free = Math.max(0, c.capacityMinutes - c.totalMinutes)
                      const level = over ? 'over' : pct >= 90 ? 'full' : 'calm'
                      return (
                        <div
                          key={c.dayIdx}
                          className={`tl-team-cell tl-var-pos-day tabular ${level}`}
                          style={{ '--i': c.dayIdx } as React.CSSProperties}
                          title={`${c.date} 团队总已排：${formatHoursWithUnit(c.totalMinutes)} / ${formatHoursWithUnit(c.capacityMinutes)}${free > 0 ? `（尚余空闲 ${formatHoursWithUnit(free)}）` : ''}`}
                        >
                          <span className="tl-team-pill">
                            {dayWidth >= 46
                              ? `${formatHours(c.totalMinutes)}/${formatHours(c.capacityMinutes)}`
                              : dayWidth >= 28
                                ? `${formatHours(c.totalMinutes)}`
                                : ''}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>

            {bottomDeckOpen && <TimelineSplitter />}
            <section id="schedule-deck" className={`bottom-deck ${bottomDeckOpen ? 'open' : 'collapsed'}`}>
              <div className="bottom-deck-header">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  style={{ fontWeight: 700, color: 'var(--text-primary)', gap: 5 }}
                  onClick={toggleBottomDeck}
                >
                  {bottomDeckOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                  排期工作台
                </button>
                <span className="field-hint">
                  {bottomDeckOpen ? '点击项目或节点查看详情' : '展开查看项目与后续节点'}
                </span>
              </div>

              {bottomDeckOpen && (
                <div className="schedule-workbench">
                  <section><h3>已排项目 <small>{activeScheduledProjects.length}</small></h3>
                  <div className="bottom-deck-cards">
                  {activeScheduledProjects.length === 0 ? (
                    <div className="field-hint" style={{ padding: '12px 6px' }}>
                      当前范围暂无已排项目。
                    </div>
                  ) : (
                    activeScheduledProjects.map((proj) => {
                      const sched = allocMinutesByProject.get(proj.id) ?? 0
                      const gap = Math.max(0, proj.plannedMinutes - sched)
                      const pct =
                        proj.plannedMinutes > 0
                          ? Math.min(100, Math.round((sched / proj.plannedMinutes) * 100))
                          : 100
                      const cover = proj.images[0]
                      const statusTone = getStatusTone(proj.status)
                      const node = getPoolReviewBadge(proj, today)
                      const pMap = participantsByProject.get(proj.id)
                      const memberTags = pMap
                        ? Array.from(pMap.entries()).map(([pid, mins]) => ({
                            pid,
                            name: peopleById.get(pid)?.name ?? '',
                            mins
                          }))
                        : []

                      return (
                        <div
                          key={proj.id}
                          className="deck-card"
                          onClick={() => onOpenProject(proj)}
                        >
                          <div className="deck-card-top">
                            {cover ? (
                              <img
                                src={getThumbnailUrl(cover.filename)}
                                alt=""
                                className="deck-card-thumb"
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <div
                                className="deck-card-thumb placeholder"
                                style={{ '--card-color': proj.color } as React.CSSProperties}
                              >
                                {proj.grade || proj.ip.slice(0, 2) || '项'}
                              </div>
                            )}
                            <div className="deck-card-heading">
                              <div className="deck-card-title" title={proj.name}>
                                {proj.name}
                              </div>
                              <div className="deck-card-sub">
                                {proj.status && (
                                  <span
                                    className="soft-tag"
                                    style={{
                                      background: statusTone.bg,
                                      color: statusTone.color
                                    }}
                                  >
                                    {proj.status}
                                  </span>
                                )}
                                {node && (
                                  <span className={`deck-node-text tabular ${node.highlight ? 'highlight' : ''}`}>
                                    {node.text}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="deck-card-progress tabular">
                            <div className="deck-progress-head">
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                                <MiniRing
                                  percent={pct}
                                  size={24}
                                  strokeWidth={3}
                                  color={gap > 0 ? '#ff8b1a' : proj.color}
                                />
                                <span className="deck-hours-summary">
                                  <strong>{formatHoursWithUnit(sched)}</strong>
                                  <span className="deck-hours-total">
                                    {' '}/ {proj.plannedMinutes > 0 ? formatHoursWithUnit(proj.plannedMinutes) : '待定'}
                                  </span>
                                </span>
                              </div>
                              {gap > 0 ? (
                                <span className="deck-status-gap">缺 {formatHoursWithUnit(gap)}</span>
                              ) : (
                                <span className="deck-status-ok">已排满</span>
                              )}
                            </div>
                            <div className="deck-progress-track">
                              <div
                                className="deck-progress-bar"
                                style={{
                                  width: `${pct}%`,
                                  background: gap > 0 ? '#ff8b1a' : proj.color
                                }}
                              />
                            </div>
                          </div>

                          {memberTags.length > 0 && (
                            <div className="deck-card-members">
                              {memberTags.map((m) => (
                                <span key={m.pid} className="deck-member-chip tabular">
                                  <span className="deck-member-name">{m.name}</span>
                                  <span className="deck-member-hrs">{formatHoursWithUnit(m.mins)}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                  </div>
                  </section>
                  <section className="schedule-nodes">
                    <h3>后续节点 <small>{upcomingNodes.length}</small></h3>
                    {upcomingNodes.length === 0 && <p className="field-hint">当前范围暂无后续节点。</p>}
                    <div className="node-timeline-list">
                      {upcomingNodes.map(({ project, date, label }) => {
                        const daysLeft = isValidDateStr(date) ? diffDays(today, date) : 999
                        const dotTone = label.includes('截止')
                          ? 'danger'
                          : label.includes('送审')
                            ? 'warn'
                            : 'info'
                        const countdownText =
                          daysLeft === 0 ? '今天' : daysLeft > 0 && daysLeft <= 30 ? `${daysLeft}天` : ''
                        return (
                          <button
                            type="button"
                            key={JSON.stringify([project.id, date, label])}
                            className="node-timeline-row"
                            onClick={() => onOpenProject(project)}
                            title={`${date} ${label} · ${project.name}`}
                          >
                            <span className={`node-rail-dot ${dotTone}`} aria-hidden="true" />
                            <time dateTime={date}>{isValidDateStr(date) ? formatShortMonthDay(date) : date}</time>
                            <b className={`node-tag ${dotTone}`}>{label}</b>
                            <span className="node-proj-name">{project.name}</span>
                            {countdownText && (
                              <em className={`node-countdown tabular ${daysLeft <= 7 ? 'soon' : ''}`}>
                                {countdownText}
                              </em>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </section>
                </div>
              )}
            </section>
          </div>
        </div>

      {/* Zero-rerender Floating Drag / Resize HUD positioned via ref */}
      {dragHudText && barDrag && (
        <div
          ref={hudRef}
          className="drag-hud tabular"
          style={{
            left: 0,
            top: 0,
            transform: `translate3d(${barDrag.startClientX + 14}px, ${barDrag.startClientY - 34}px, 0)`
          }}
        >
          {dragHudText}
        </div>
      )}

      {/* Quick Add Collaborator Popover */}
      {quickCollab && (() => {
        const proj = quickCollab.project
        const capacity = peopleById.get(quickCollab.personId)?.dailyCapacityMinutes || 480
        const scheduled = allocMinutesByProject.get(proj.id) ?? 0
        const gap = Math.max(0, proj.plannedMinutes - scheduled)
        return (
          <div className="collab-popover" style={{ left: quickCollab.x, top: Math.max(52,Math.min(quickCollab.y,window.innerHeight-435)) }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <strong style={{ fontSize: 13 }}>追加阶段排期</strong>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setQuickCollab(null)}
              >
                <X size={13} />
              </button>
            </div>
            <div className="field-hint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              项目：{proj.name}
            </div>
            <div className="field">
              <label className="field-label">协作成员</label>
              <select
                className="select select-sm"
                value={quickCollab.personId}
                onChange={(e) =>
                  setQuickCollab((prev) => (prev ? { ...prev, personId: e.target.value } : null))
                }
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatHoursWithUnit(p.dailyCapacityMinutes)}/天)
                  </option>
                ))}
              </select>
            </div>
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label">预计工作天数</label>
                <input
                  type="number"
                  className="input input-sm tabular"
                  step="any"
                  min="0"
                  value={quickCollab.daysText}
                  onChange={(e) =>
                    setQuickCollab((prev) => (prev ? { ...prev, daysText: e.target.value } : null))
                  }
                />
              </div>
              <div className="field">
                <label className="field-label">开始日期</label>
                <input
                  type="date"
                  className="input input-sm tabular"
                  value={quickCollab.startDate}
                  onChange={(e) =>
                    setQuickCollab((prev) => (prev ? { ...prev, startDate: e.target.value } : null))
                  }
                />
              </div>
            </div>
            <div className="preset-chips">
              {gap > 0 && (
                <button
                  type="button"
                  className="preset-chip"
                  onClick={() =>
                    setQuickCollab((prev) =>
                      prev ? { ...prev, daysText: effortDays(gap,capacity) } : null
                    )
                  }
                >
                  剩余 {effortDays(gap,capacity)} 天
                </button>
              )}
              {proj.hoursPerSku > 0
                ? [1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="preset-chip"
                      onClick={() =>
                        setQuickCollab((prev) =>
                          prev ? { ...prev, daysText: effortDays(n * proj.hoursPerSku*60,capacity) } : null
                        )
                      }
                    >
                      {n}款
                    </button>
                  ))
                : [1, 3, 5].map((h) => (
                    <button
                      key={h}
                      type="button"
                      className="preset-chip"
                      onClick={() =>
                        setQuickCollab((prev) => (prev ? { ...prev, daysText: String(h) } : null))
                      }
                    >
                      {h} 天
                    </button>
                  ))}
            </div>
            <div className="field">
              <label className="field-label">阶段备注（选填）</label>
              <input
                type="text"
                className="input input-sm"
                placeholder="如：模型R1反馈修改"
                value={quickCollab.note}
                onChange={(e) =>
                  setQuickCollab((prev) => (prev ? { ...prev, note: e.target.value } : null))
                }
              />
            </div>
            <div className="preset-chips">
              {STAGE_NOTE_PRESETS.slice(0, 3).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`preset-chip ${quickCollab.note === tag ? 'active' : ''}`}
                  onClick={() =>
                    setQuickCollab((prev) => (prev ? { ...prev, note: tag } : null))
                  }
                >
                  {tag}
                </button>
              ))}
            </div>
            <label className="tentative-check-row">
              <input
                type="checkbox"
                checked={quickCollab.tentative}
                onChange={(e) =>
                  setQuickCollab((prev) => (prev ? { ...prev, tentative: e.target.checked } : null))
                }
              />
              <span>预估占位（灰显，如品牌方预计反馈）</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="btn btn-sm" onClick={() => setQuickCollab(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!effortMinutes(quickCollab.daysText,capacity) || !isValidDateStr(quickCollab.startDate)} onClick={handleConfirmQuickCollab}
              >
                追加排期
              </button>
            </div>
          </div>
        )
      })()}

      {/* Quick Inline Stage Note Popover */}
      {quickNote && (
        <div className="collab-popover" style={{ left: quickNote.x, top: quickNote.y }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <strong style={{ fontSize: 13 }}>补充排期条备注</strong>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setQuickNote(null)}
            >
              <X size={13} />
            </button>
          </div>
          <div className="field-hint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {quickNote.bar.project.name}（{formatShortMonthDay(quickNote.bar.startDate)} ~{' '}
            {formatShortMonthDay(quickNote.bar.endDate)}）
          </div>
          <input
            type="text"
            className="input input-sm"
            placeholder="如：模型R1反馈修改、头雕精修..."
            value={quickNote.noteText}
            autoFocus
            onChange={(e) =>
              setQuickNote((prev) => (prev ? { ...prev, noteText: e.target.value } : null))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveQuickNote()
              if (e.key === 'Escape') setQuickNote(null)
            }}
          />
          <div className="preset-chips">
            {STAGE_NOTE_PRESETS.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`preset-chip ${quickNote.noteText === tag ? 'active' : ''}`}
                onClick={() => setQuickNote((prev) => (prev ? { ...prev, noteText: tag } : null))}
              >
                {tag}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => handleSaveQuickNote('')}
            >
              清空备注
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-sm" onClick={() => setQuickNote(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => handleSaveQuickNote()}
              >
                保存备注
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
