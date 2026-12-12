import { usePreference } from '../utils/preferences'
import React, { useMemo, useState } from 'react'
import { Flag, Users } from 'lucide-react'
import { formatHoursWithUnit } from '@shared/scheduler'
import type { Allocation, Person, Project, SaveProjectPayload } from '@shared/types'
import {
  collectModelGroups,
  getGradeTone,
  getStatusTone,
  getThumbnailUrl,
  shortModelGroupLabel
} from '../utils/projectMeta'
import { getPoolReviewBadge } from './TimelineView'

interface KanbanBoardViewProps {
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  onOpenProject: (project: Project) => void
  onChangeProjectStatus: (
    payload: SaveProjectPayload,
    undoPrevious: SaveProjectPayload,
    msg: string
  ) => Promise<void>
}

interface KanbanColumnDef {
  id: string
  title: string
  accent: string
  targetStatus: string
  match: (status: string) => boolean
}

const COLUMNS: KanbanColumnDef[] = [
  {
    id: 'backlog',
    title: '等待启动 / 插画中',
    accent: '#6366f1',
    targetStatus: '等待启动',
    match: (s) => !s || s === '等待启动' || s.includes('插画')
  },
  {
    id: 'modeling',
    title: '建模中',
    accent: '#2563eb',
    targetStatus: '建模中',
    match: (s) => s === '建模中'
  },
  {
    id: 'review',
    title: '送审 / 修改中',
    accent: '#d97706',
    targetStatus: '模型R1送审中',
    match: (s) => s.includes('送审') || s.includes('修改')
  },
  {
    id: 'done',
    title: '模型完成 / 已发红蜡',
    accent: '#059669',
    targetStatus: '模型已完成',
    match: (s) => s.includes('已完成') || s.includes('红蜡')
  },
  {
    id: 'paused',
    title: '暂停 / IP签约中',
    accent: '#dc2626',
    targetStatus: '暂停',
    match: (s) => s === '暂停' || s.includes('签约')
  }
]

export const KanbanBoardView: React.FC<KanbanBoardViewProps> = ({
  people,
  projects,
  allocations,
  onOpenProject,
  onChangeProjectStatus
}) => {
  const [keyword, setKeyword] = usePreference('KanbanBoardView.keyword', '')
  const [ipFilter, setIpFilter] = usePreference('KanbanBoardView.ipFilter', '')
  const [groupFilter, setGroupFilter] = usePreference('KanbanBoardView.groupFilter', '')
  const [dragProjId, setDragProjId] = useState<string | null>(null)
  const [hoverColId, setHoverColId] = useState<string | null>(null)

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

  const allIps = useMemo(
    () =>
      Array.from(new Set(projects.map((p) => p.ip).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'zh-CN')
      ),
    [projects]
  )

  const allGroups = useMemo(() => collectModelGroups(projects), [projects])

  const filteredProjects = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return projects.filter((p) => {
      if (ipFilter && p.ip !== ipFilter) return false
      if (groupFilter && p.modelGroup !== groupFilter) return false
      if (kw) {
        const hay = `${p.name} ${p.ip} ${p.code} ${p.sku} ${p.status} ${p.modelGroup}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [projects, keyword, ipFilter, groupFilter])

  const handleDropOnColumn = (col: KanbanColumnDef) => {
    const pid = dragProjId
    setDragProjId(null)
    setHoverColId(null)
    if (!pid) return
    const proj = projects.find((p) => p.id === pid)
    if (!proj) return
    if (col.match(proj.status)) return

    const projAllocs = (allocsByProject.get(proj.id) ?? []).map((a) => ({
      personId: a.personId,
      date: a.date,
      minutes: a.minutes,
      note: a.note ?? '',
      tentative: Boolean(a.tentative)
    }))
    const base: SaveProjectPayload = {
      id: proj.id,
      expectedUpdatedAt: proj.updatedAt,
      name: proj.name,
      ownerId: proj.ownerId,
      plannedMinutes: proj.plannedMinutes,
      startDate: proj.startDate,
      endDate: proj.endDate,
      color: proj.color,
      notes: proj.notes,
      code: proj.code,
      status: proj.status,
      grade: proj.grade,
      ip: proj.ip,
      sku: proj.sku,
      skuCount: proj.skuCount,
      hoursPerSku: proj.hoursPerSku,
      deadlineDate: proj.deadlineDate,
      milestones: proj.milestones,
      projectType: proj.projectType,
      priority: proj.priority,
      launchMonth: proj.launchMonth,
      redWaxDate: proj.redWaxDate,
      cargoDate: proj.cargoDate,
      illustrator: proj.illustrator,
      projectManager: proj.projectManager,
      licensor: proj.licensor,
      modelGroup: proj.modelGroup,
      images: proj.images,
      allocations: projAllocs
    }

    void onChangeProjectStatus(
      { ...base, status: col.targetStatus },
      base,
      `已将「${proj.name}」进度更新为「${col.targetStatus}」`
    )
  }

  return (
    <>
      <div className="toolbar">
        <div className="toolbar-group">
          <input
            type="text"
            className="input input-sm"
            style={{ width: 210 }}
            placeholder="搜索项目名称 / IP / 编码..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          {allGroups.length > 0 && (
            <select
              className="select select-sm"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="">全部模型组</option>
              {allGroups.map((g) => (
                <option key={g} value={g}>
                  {shortModelGroupLabel(g)}
                </option>
              ))}
            </select>
          )}
          {allIps.length > 0 && (
            <select
              className="select select-sm"
              value={ipFilter}
              onChange={(e) => setIpFilter(e.target.value)}
            >
              <option value="">全部 IP</option>
              {allIps.map((ip) => (
                <option key={ip} value={ip}>
                  {ip}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="field-hint">拖动项目卡片到不同列即可快速更新项目进度，点击卡片编辑排期与参考图</div>
      </div>

      <div className="kanban-board">
        {COLUMNS.map((col) => {
          const items = filteredProjects.filter((p) => col.match(p.status))
          const isOver = hoverColId === col.id
          return (
            <div
              key={col.id}
              style={{ '--column': col.accent } as React.CSSProperties}
              className={`kanban-col ${isOver ? 'drag-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setHoverColId(col.id)
              }}
              onDragLeave={() => setHoverColId((c) => (c === col.id ? null : c))}
              onDrop={(e) => {
                e.preventDefault()
                handleDropOnColumn(col)
              }}
            >
              <div className="kanban-col-head">
                <span className="kanban-col-title">
                  <span className="kanban-col-dot" style={{ background: col.accent }} />
                  {col.title}
                </span>
                <span className="count-pill tabular">{items.length}</span>
              </div>

              <div className="kanban-col-body">
                {items.map((proj) => {
                  const list = allocsByProject.get(proj.id) ?? []
                  const schedMins = list.reduce((s, a) => s + a.minutes, 0)
                  const gapMins = Math.max(0, proj.plannedMinutes - schedMins)
                  const pct =
                    proj.plannedMinutes > 0
                      ? Math.min(100, Math.round((schedMins / proj.plannedMinutes) * 100))
                      : 0
                  const participantNames = Array.from(new Set(list.map((a) => a.personId)))
                    .map((id) => peopleById.get(id)?.name)
                    .filter((n): n is string => Boolean(n))
                  const cover = proj.images[0]
                  const gradeTone = getGradeTone(proj.grade)
                  const statusTone = getStatusTone(proj.status)
                  const node = getPoolReviewBadge(proj)

                  return (
                    <div
                      key={proj.id}
                      className={`kanban-card ${dragProjId === proj.id ? 'dragging' : ''}`}
                      draggable
                      onDragStart={() => setDragProjId(proj.id)}
                      onDragEnd={() => {
                        setDragProjId(null)
                        setHoverColId(null)
                      }}
                      onClick={() => onOpenProject(proj)}
                    >
                      {cover && (
                        <img
                          src={getThumbnailUrl(cover.filename)}
                          alt={proj.name}
                          className="kanban-card-cover"
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                        />
                      )}
                      <div className="kanban-card-head">
                        <span className="pool-card-dot" style={{ background: proj.color }} />
                        <div className="kanban-card-title">{proj.name}</div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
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
                        {proj.sku && (
                          <span className="pill pill-sm pill-muted tabular">SKU {proj.sku}</span>
                        )}
                        {proj.ip && <span className="pill pill-sm pill-muted">{proj.ip}</span>}
                      </div>

                      {node && (
                        <div>
                          <span className={`pool-card-node tabular ${node.highlight ? '' : 'subtle'}`}>
                            <Flag size={10} />
                            {node.text}
                          </span>
                        </div>
                      )}

                      {proj.plannedMinutes > 0 && (
                        <div className="deck-card-progress tabular" style={{ marginTop: 2 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                            <span>
                              {formatHoursWithUnit(schedMins)} / {formatHoursWithUnit(proj.plannedMinutes)}
                            </span>
                            {gapMins > 0 ? (
                              <span style={{ color: 'var(--warn)', fontWeight: 700 }}>
                                缺 {formatHoursWithUnit(gapMins)}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--success)', fontWeight: 600 }}>已排满</span>
                            )}
                          </div>
                          <div className="deck-progress-track">
                            <div
                              className="deck-progress-bar"
                              style={{
                                width: `${pct}%`,
                                background: gapMins > 0 ? '#f59e0b' : proj.color
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                        {participantNames.length > 0 ? (
                          <span className="pill pill-sm pill-muted">
                            <Users size={10} />
                            {participantNames.join('、')}
                          </span>
                        ) : (
                          <span className="field-hint">
                            负责人：{peopleById.get(proj.ownerId)?.name ?? '待分配'}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
