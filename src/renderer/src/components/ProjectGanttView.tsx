import { ProjectPins, useMarkers } from './TimelineMarkers'
import { stageKey } from '@shared/segments'
import type { ViewMemory } from '../utils/navigation'
import { Pai } from './Pai'
import { usePreference } from '../utils/preferences'
import React, { useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Flag } from 'lucide-react'
import {
  addDays,
  formatShortMonthDay,
  getWeekStartMonday,
  getIsoWeekday,
  getWeekdayLabel,
  isWorkday
} from '@shared/dateUtils'
import { dayNumber, daysLabel } from '../utils/effort'
import { buildTimelineDates, diffDays } from '@shared/timeline'
import { Allocation, AppSettings, Person, Project, PROJECT_STATUS_OPTIONS } from '@shared/types'
import { getGradeTone, getStatusTone, getThumbnailUrl } from '../utils/projectMeta'
import { useSlidingIndicator } from '../utils/useSlidingIndicator'

interface ProjectGanttViewProps {
  memory: ViewMemory
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  settings: AppSettings
  today: string
  onOpenProject: (project: Project) => void
}

const TOTAL_DAYS = 120

export const ProjectGanttView: React.FC<ProjectGanttViewProps> = ({
  memory,
  people,
  projects,
  allocations,
  settings,
  today,
  onOpenProject
}) => {
  const [timelineStart, setTimelineStart] = useState<string>(
    () => memory.start || addDays(getWeekStartMonday(today), -14)
  )
  React.useLayoutEffect(() => {
    memory.start = timelineStart
  }, [memory, timelineStart])
  const [dayWidth, setDayWidth] = usePreference<number>('ProjectGanttView.dayWidth', 30)
  const [onlyScheduled, setOnlyScheduled] = usePreference<boolean>('ProjectGanttView.onlyScheduled', true)
  const [statusFilter, setStatusFilter] = usePreference<string>('ProjectGanttView.statusFilter', '')
  const [keyword, setKeyword] = usePreference<string>('ProjectGanttView.keyword', '')
  const { enabled: toolsEnabled } = useMarkers()
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const ganttZoomSlider = useSlidingIndicator(dayWidth)

  const dates = useMemo(() => buildTimelineDates(timelineStart, TOTAL_DAYS), [timelineStart])
  const totalTrackWidth = dates.length * dayWidth

  const { workdayFlags, nonWorkdayBands } = useMemo(() => {
    const flags: boolean[] = []
    const bands: Array<{ startIdx: number; span: number }> = []
    for (let i = 0; i < dates.length; i++) {
      const wd = isWorkday(dates[i], settings.workdays)
      flags.push(wd)
      if (!wd) {
        const last = bands[bands.length - 1]
        if (last && last.startIdx + last.span === i) last.span += 1
        else bands.push({ startIdx: i, span: 1 })
      }
    }
    return { workdayFlags: flags, nonWorkdayBands: bands }
  }, [dates, settings.workdays])

  const monthSpans = useMemo(() => {
    const spans: Array<{ key: string; label: string; count: number }> = []
    for (const d of dates) {
      const ym = d.slice(0, 7)
      const [y, m] = ym.split('-')
      const last = spans[spans.length - 1]
      if (last && last.key === ym) last.count += 1
      else spans.push({ key: ym, label: `${y}年${Number(m)}月`, count: 1 })
    }
    return spans
  }, [dates])

  const todayIndex = useMemo(() => {
    const idx = diffDays(timelineStart, today)
    return idx >= 0 && idx < dates.length ? idx : -1
  }, [timelineStart, today, dates.length])

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  const allocsByProject = useMemo(() => {
    const map = new Map<string, Allocation[]>()
    for (const a of allocations) {
      if (a.minutes <= 0) continue
      const list = map.get(a.projectId) ?? []
      list.push(a)
      map.set(a.projectId, list)
    }
    return map
  }, [allocations])

  const rows = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return projects
      .map((proj) => {
        const list = allocsByProject.get(proj.id) ?? []
        const scheduledMins = list.reduce((s, a) => s + a.minutes, 0)
        const byStage = new Map<
          string,
          {
            personId: string
            note: string
            start: string
            end: string
            mins: number
            tentativeCount: number
            totalCount: number
          }
        >()
        for (const a of list) {
          const key = stageKey(a)
          const cur = byStage.get(key)
          if (!cur) {
            byStage.set(key, {
              personId: a.personId,
              note: a.note || '',
              start: a.date,
              end: a.date,
              mins: a.minutes,
              tentativeCount: a.tentative ? 1 : 0,
              totalCount: 1
            })
          } else {
            if (a.date < cur.start) cur.start = a.date
            if (a.date > cur.end) cur.end = a.date
            cur.mins += a.minutes
            cur.totalCount += 1
            if (a.tentative) cur.tentativeCount += 1
          }
        }
        const memberSpans = Array.from(byStage.entries()).map(([key, info]) => ({
          key,
          name: (peopleById.get(info.personId)?.name ?? '未知') + (info.note ? ' · ' + info.note : ''),
          start: info.start,
          end: info.end,
          mins: info.mins,
          tentative: info.totalCount > 0 && info.tentativeCount === info.totalCount
        }))
        const allTentative = list.length > 0 && list.every((a) => Boolean(a.tentative))
        const sortedDates = list.map((a) => a.date).sort()
        const spanStart = proj.startDate || sortedDates[0] || ''
        const spanEnd = proj.endDate || sortedDates[sortedDates.length - 1] || ''
        return { proj, scheduledMins, memberSpans, spanStart, spanEnd, allTentative }
      })
      .filter((r) => {
        if (onlyScheduled && r.scheduledMins === 0 && !r.proj.deadlineDate) return false
        if (statusFilter && r.proj.status !== statusFilter) return false
        if (kw) {
          const hay = `${r.proj.name} ${r.proj.ip} ${r.proj.code} ${r.proj.status}`.toLowerCase()
          if (!hay.includes(kw)) return false
        }
        return true
      })
  }, [projects, allocsByProject, peopleById, onlyScheduled, statusFilter, keyword])

  const trackGridStyle = useMemo<React.CSSProperties>(
    () => ({
      width: totalTrackWidth,
      backgroundImage: `linear-gradient(to right, var(--day-rule,#eef2f6) 1px, transparent 1px)`,
      backgroundSize: `${dayWidth}px 100%`
    }),
    [totalTrackWidth, dayWidth]
  )

  return (
    <>
      <div className="toolbar">
        <div className="toolbar-group">
          <div className="bui-btn-group">
            <button
              type="button"
              className="bui-group-btn"
              onClick={() => setTimelineStart((s) => addDays(s, -21))}
            >
              <ChevronLeft size={14} />
              更早
            </button>
            <button
              type="button"
              className="bui-group-btn"
              onClick={() => {
                const s = addDays(getWeekStartMonday(today), -14)
                setTimelineStart(s)
                requestAnimationFrame(() => {
                  if (scrollerRef.current) scrollerRef.current.scrollLeft = Math.max(0, 12 * dayWidth)
                })
              }}
            >
              今天
            </button>
            <button
              type="button"
              className="bui-group-btn"
              onClick={() => setTimelineStart((s) => addDays(s, 21))}
            >
              更晚
              <ChevronRight size={14} />
            </button>
          </div>

          <div ref={ganttZoomSlider.containerRef} className="segmented has-slider">
            {ganttZoomSlider.indicator.ready && (
              <span
                className="sliding-thumb"
                style={{
                  transform: `translate3d(${ganttZoomSlider.indicator.left}px, ${ganttZoomSlider.indicator.top}px, 0)`,
                  width: ganttZoomSlider.indicator.width,
                  height: ganttZoomSlider.indicator.height
                }}
                aria-hidden="true"
              />
            )}
            {[
              { label: '双周', w: 54 },
              { label: '月', w: 30 },
              { label: '季度', w: 18 }
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                className={`segmented-btn ${dayWidth === p.w ? 'active' : ''}`}
                onClick={() => setDayWidth(p.w)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="toolbar-group">
          <input
            type="text"
            className="input input-sm"
            style={{ width: 180 }}
            placeholder="搜项目 / IP / 编码..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <select
            className="select select-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">全部进度</option>
            {PROJECT_STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <label
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={onlyScheduled}
              onChange={(e) => setOnlyScheduled(e.target.checked)}
            />
            仅看已排期/有截止日
          </label>
        </div>
      </div>

      <div className="timeline-card gantt-calendar" ref={scrollerRef}>
        {rows.length === 0 ? (
          <div className="empty-state">
            <Pai size={64} mood="looking" />
            <div className="empty-state-title">{projects.length ? '没有符合条件的项目' : '还没有项目'}</div>
            {projects.length > 0 && (
              <button
                className="btn"
                onClick={() => {
                  setOnlyScheduled(false)
                  setKeyword('')
                  setStatusFilter('')
                }}
              >
                显示全部项目
              </button>
            )}
          </div>
        ) : (
          <div className="timeline-inner" style={{ width: 268 + totalTrackWidth }}>
            <div className="tl-header">
              <div className="tl-corner" style={{ width: 268 }}>
                <div className="tl-corner-title">项目总览甘特（{rows.length} 个项目）</div>
                <div className="tl-corner-sub">按项目查看跨月工期、协作成员与关键节点</div>
              </div>
              <div className="tl-header-dates" style={{ width: totalTrackWidth }}>
                <div className="tl-months-row">
                  {monthSpans.map((m) => (
                    <div key={m.key} className="tl-month-cell" style={{ width: m.count * dayWidth }}>
                      <span>{m.label}</span>
                    </div>
                  ))}
                </div>
                <div className="tl-days-row">
                  {dates.map((date, i) => {
                    const isToday = i === todayIndex
                    const wd = workdayFlags[i]
                    const isMonday = getIsoWeekday(date) === 1
                    return (
                      <div
                        key={date}
                        className={`tl-day-header tabular ${isToday ? 'today' : ''} ${!wd ? 'nonworkday' : ''}`}
                        style={{
                          width: dayWidth,
                          borderLeft: isMonday ? '1px solid var(--week-rule,#cbd5e1)' : undefined
                        }}
                      >
                        <span className="tl-day-num">{Number(date.slice(8, 10))}</span>
                        {dayWidth >= 26 && (
                          <span className="tl-day-wk">{getWeekdayLabel(date).slice(1)}</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {rows.map(({ proj, scheduledMins, memberSpans, spanStart, spanEnd, allTentative }) => {
              const cover = proj.images[0]
              const statusTone = getStatusTone(proj.status)
              const gradeTone = getGradeTone(proj.grade)
              const gapMins = Math.max(0, proj.plannedMinutes - scheduledMins)
              // Keep nearby milestones in separate lanes, clear of member allocations.
              const lanes: number[] = []
              const markers = (proj.milestones ?? [])
                .map((ms) => ({ ms, day: diffDays(timelineStart, ms.date) }))
                .filter(({ day }) => day >= 0 && day < dates.length)
                .sort((a, b) => a.day - b.day)
                .map(({ ms, day }) => {
                  const width = Math.min(116, 28 + ms.label.length * 11)
                  const left = Math.max(
                    0,
                    Math.min(totalTrackWidth - width, (day + 0.5) * dayWidth - width / 2)
                  )
                  const available = lanes.findIndex((right) => right + 4 <= left)
                  const lane = available === -1 ? lanes.length : available
                  lanes[lane] = left + width
                  return { ms, lane, left, width }
                })
              const rowH = Math.max(66, 38 + memberSpans.length * 20 + lanes.length * 19)

              const spanStartIdx = spanStart ? diffDays(timelineStart, spanStart) : -1
              const spanEndIdx = spanEnd ? diffDays(timelineStart, spanEnd) : -1
              const hasVisibleBar = spanStart && spanEnd && spanEndIdx >= 0 && spanStartIdx < dates.length

              const deadlineIdx = proj.deadlineDate ? diffDays(timelineStart, proj.deadlineDate) : -1

              return (
                <div
                  key={proj.id}
                  data-project={proj.id}
                  className="tl-row"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onOpenProject(proj)
                    }
                  }}
                  style={{ minHeight: rowH, cursor: 'pointer' }}
                  onClick={() => onOpenProject(proj)}
                >
                  <div className="tl-person-col" style={{ width: 268, alignItems: 'center' }}>
                    {cover ? (
                      <img
                        src={getThumbnailUrl(cover.filename)}
                        alt=""
                        className="pool-card-thumb"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span
                        className="color-dot"
                        style={{ background: proj.color, width: 10, height: 34, borderRadius: 4 }}
                      />
                    )}
                    <div className="person-col-info">
                      <div className="person-cell-name" title={proj.name}>
                        {proj.name}
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                        {proj.grade && (
                          <span
                            className="pill pill-sm"
                            style={{
                              background: gradeTone.bg,
                              color: gradeTone.color,
                              borderColor: gradeTone.border
                            }}
                          >
                            {proj.grade}
                          </span>
                        )}
                        {proj.status && (
                          <span
                            className="pill pill-sm"
                            style={{
                              background: statusTone.bg,
                              color: statusTone.color,
                              borderColor: statusTone.border
                            }}
                          >
                            {proj.status}
                          </span>
                        )}
                        <span className="pill pill-sm pill-muted tabular">
                          {proj.plannedMinutes ? dayNumber(scheduledMins) : daysLabel(scheduledMins)}
                          {proj.plannedMinutes > 0 ? `/${daysLabel(proj.plannedMinutes)}` : ''}
                        </span>
                        {gapMins > 0 && (
                          <span className="pill pill-sm pill-warn tabular">缺{daysLabel(gapMins)}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className="tl-track"
                    data-start={dates[0]}
                    data-days={dates.length}
                    style={{ ...trackGridStyle, minHeight: rowH }}
                  >
                    {nonWorkdayBands.map((b) => (
                      <div
                        key={b.startIdx}
                        className="tl-weekend-band"
                        style={{ left: b.startIdx * dayWidth, width: b.span * dayWidth }}
                      />
                    ))}
                    {todayIndex >= 0 && (
                      <div
                        className="tl-today-line"
                        style={{ left: todayIndex * dayWidth, width: dayWidth }}
                      />
                    )}

                    {/* Overall project span bar */}
                    {hasVisibleBar &&
                      (() => {
                        const cs = Math.max(0, spanStartIdx)
                        const ce = Math.min(dates.length - 1, spanEndIdx)
                        const left = cs * dayWidth + 2
                        const width = (ce - cs + 1) * dayWidth - 4
                        return (
                          <div
                            title={spanStart + ' – ' + spanEnd + ' · ' + daysLabel(scheduledMins)}
                            className={`pg-main-bar ${allTentative ? 'tentative' : ''}`}
                            style={
                              {
                                left,
                                width,
                                top: 8,
                                paddingInline: width < 24 ? 0 : undefined,
                                '--bar-color': proj.color
                              } as React.CSSProperties
                            }
                          >
                            {toolsEnabled && !!proj.markers?.length && (
                              <ProjectPins
                                project={proj}
                                from={dates[cs]}
                                to={dates[ce]}
                                dayWidth={dayWidth}
                              />
                            )}
                            {width >= 118 && <span className="pg-bar-dot" aria-hidden="true" />}
                            {width >= 46 && (
                              <span className="tabular">
                                {width >= 92
                                  ? formatShortMonthDay(spanStart) + ' – ' + formatShortMonthDay(spanEnd)
                                  : formatShortMonthDay(spanStart)}
                              </span>
                            )}
                            {width >= 170 && <span>{daysLabel(scheduledMins)}</span>}
                          </div>
                        )
                      })()}

                    {/* Individual member sub-bars */}
                    {memberSpans.map((ms, idx) => {
                      const sIdx = diffDays(timelineStart, ms.start)
                      const eIdx = diffDays(timelineStart, ms.end)
                      if (eIdx < 0 || sIdx >= dates.length) return null
                      const cs = Math.max(0, sIdx)
                      const ce = Math.min(dates.length - 1, eIdx)
                      return (
                        <div
                          key={ms.key}
                          title={ms.name + ' · ' + daysLabel(ms.mins)}
                          className={`pg-sub-bar tabular ${ms.tentative ? 'tentative' : ''}`}
                          style={
                            {
                              left: cs * dayWidth + 2,
                              width: (ce - cs + 1) * dayWidth - 4,
                              top: 34 + idx * 20,
                              '--bar-color': proj.color
                            } as React.CSSProperties
                          }
                        >
                          <span>
                            {ms.name} · {daysLabel(ms.mins)}
                          </span>
                        </div>
                      )
                    })}

                    {/* Red Deadline Marker Line */}
                    {deadlineIdx >= 0 && deadlineIdx < dates.length && (
                      <div
                        className="pg-deadline-pin"
                        style={{ left: (deadlineIdx + 1) * dayWidth - 2 }}
                        title={`项目截止日：${proj.deadlineDate}`}
                      >
                        <span className="pg-deadline-tag">截 {formatShortMonthDay(proj.deadlineDate)}</span>
                      </div>
                    )}

                    {markers.map(({ ms, lane, left, width }) => (
                      <div
                        key={ms.id}
                        className="pg-milestone-pin"
                        style={{ left, maxWidth: width, bottom: 4 + lane * 19 }}
                        title={ms.label + ' · ' + ms.date}
                      >
                        <Flag size={10} />
                        <span>{ms.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}
