import { daysLabel } from '../utils/effort'
import { HoursMeter } from './HoursMeter'
import { Pai, CalendarWelcome } from './Pai'
import { usePreference } from '../utils/preferences'
import React, { useMemo, useState } from 'react'
import { Image as ImageIcon, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { computeProjectHoursSummary } from '@shared/scheduler'
import { Allocation, Person, Project, PROJECT_STATUS_OPTIONS, ProjectImage } from '@shared/types'
import {
  collectModelGroups,
  getGradeTone,
  getStatusTone,
  getThumbnailUrl,
  shortModelGroupLabel
} from '../utils/projectMeta'
import { ImageLightbox } from './ImageLightbox'

interface ProjectListViewProps {
  readOnly?: boolean
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  onCreateProject: () => void
  onEditProject: (project: Project) => void
  onDeleteProject: (project: Project) => void
}

export const ProjectListView: React.FC<ProjectListViewProps> = ({
  people,
  projects,
  allocations,
  readOnly,
  onCreateProject,
  onEditProject,
  onDeleteProject
}) => {
  const [ownerFilter, setOwnerFilter] = usePreference('ProjectListView.ownerFilter', '')
  const [statusFilter, setStatusFilter] = usePreference('ProjectListView.statusFilter', '')
  const [ipFilter, setIpFilter] = usePreference('ProjectListView.ipFilter', '')
  const [groupFilter, setGroupFilter] = usePreference('ProjectListView.groupFilter', '')
  const [keyword, setKeyword] = usePreference('ProjectListView.keyword', '')
  const [onlyUnscheduled, setOnlyUnscheduled] = usePreference('ProjectListView.onlyUnscheduled', false)
  const [lightboxImages, setLightboxImages] = useState<ProjectImage[] | null>(null)
  const [lightboxIdx, setLightboxIdx] = useState(0)

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  const allocsByProject = useMemo(() => {
    const map = new Map<string, Allocation[]>()
    for (const a of allocations) {
      const list = map.get(a.projectId) ?? []
      list.push(a)
      map.set(a.projectId, list)
    }
    return map
  }, [allocations])

  const allIps = useMemo(() => {
    return Array.from(new Set(projects.map((p) => p.ip).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, 'zh-CN')
    )
  }, [projects])

  const allGroups = useMemo(() => collectModelGroups(projects), [projects])

  const rows = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return projects
      .map((project) => {
        const list = allocsByProject.get(project.id) ?? []
        const summary = computeProjectHoursSummary(project.plannedMinutes, list)
        const participantIds = Array.from(new Set(list.map((a) => a.personId)))
        const participantNames = participantIds
          .map((id) => peopleById.get(id)?.name)
          .filter((n): n is string => Boolean(n))
        return {
          project,
          ownerName: peopleById.get(project.ownerId)?.name ?? '未知成员',
          participantIds,
          participantNames,
          dayCount: new Set(list.map((a) => a.date)).size,
          ...summary
        }
      })
      .filter((row) => {
        if (ownerFilter && row.project.ownerId !== ownerFilter && !row.participantIds.includes(ownerFilter)) {
          return false
        }
        if (statusFilter && row.project.status !== statusFilter) return false
        if (ipFilter && row.project.ip !== ipFilter) return false
        if (groupFilter && row.project.modelGroup !== groupFilter) return false
        if (onlyUnscheduled && row.unscheduledMinutes <= 0 && row.project.plannedMinutes > 0) {
          return false
        }
        if (kw) {
          const hay =
            `${row.project.name} ${row.project.code} ${row.project.ip} ${row.project.sku} ${row.project.modelGroup} ${row.ownerName} ${row.participantNames.join(' ')} ${row.project.notes}`.toLowerCase()
          if (!hay.includes(kw)) return false
        }
        return true
      })
  }, [
    projects,
    allocsByProject,
    peopleById,
    ownerFilter,
    statusFilter,
    ipFilter,
    groupFilter,
    keyword,
    onlyUnscheduled
  ])

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        planned: acc.planned + r.plannedMinutes,
        scheduled: acc.scheduled + r.scheduledMinutes,
        unscheduled: acc.unscheduled + r.unscheduledMinutes
      }),
      { planned: 0, scheduled: 0, unscheduled: 0 }
    )
  }, [rows])

  return (
    <>
      <div className="toolbar">
        <div className="toolbar-group">
          <input
            type="text"
            className="input input-sm"
            style={{ width: 210 }}
            placeholder="搜索名称、编码、IP、备注..."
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
          <select
            className="select select-sm"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
          >
            <option value="">全部成员</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <label
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={onlyUnscheduled}
              onChange={(e) => setOnlyUnscheduled(e.target.checked)}
            />
            仅看未排满/待定
          </label>
        </div>

        <div className="toolbar-group tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          <span>共 {rows.length} 个项目</span>
          <span>·</span>
          <span>计划 {daysLabel(totals.planned)}</span>
          <span>·</span>
          <span>已排 {daysLabel(totals.scheduled)}</span>
          <span>·</span>
          <span
            style={{
              color: totals.unscheduled > 0 ? 'var(--warn)' : 'var(--text-secondary)',
              fontWeight: 600
            }}
          >
            未排 {daysLabel(totals.unscheduled)}
          </span>
        </div>
      </div>

      <div className="table-card">
        {projects.length === 0 ? (
          <div className="empty-state">
            <CalendarWelcome />
            <div className="empty-state-title">还没有项目</div>
            <p className="empty-state-desc">先填写名称并确认负责人。保存后，可以在时间轴拖动项目安排成员。</p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={readOnly || people.length === 0}
              onClick={onCreateProject}
            >
              <Plus size={15} />
              新建项目
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <Pai size={64} mood="looking" />
            <div className="empty-state-title">没有符合筛选条件的项目</div>
            <button
              className="btn"
              onClick={() => {
                setKeyword('')
                setGroupFilter('')
                setIpFilter('')
                setStatusFilter('')
                setOwnerFilter('')
                setOnlyUnscheduled(false)
              }}
            >
              清除筛选
            </button>
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '32%' }}>项目</th>
                <th>等级与进度</th>
                <th>负责人 / 参与成员</th>
                <th>排期范围</th>
                <th>已排 / 计划</th>
                <th style={{ width: 124, textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const statusTone = getStatusTone(row.project.status)
                const gradeTone = getGradeTone(row.project.grade)
                const cover = row.project.images[0]

                return (
                  <tr
                    key={row.project.id}
                    data-project={row.project.id}
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        !event.target.closest('button,img,.project-actions') &&
                        !window.getSelection()?.toString()
                      )
                        onEditProject(row.project)
                    }}
                  >
                    <td>
                      <div className="project-name-cell">
                        {cover ? (
                          <img
                            src={getThumbnailUrl(cover.filename)}
                            alt={row.project.name}
                            className="list-thumb"
                            loading="lazy"
                            decoding="async"
                            title={`查看参考图（共 ${row.project.images.length} 张）`}
                            onClick={() => {
                              setLightboxImages(row.project.images)
                              setLightboxIdx(0)
                            }}
                          />
                        ) : (
                          <span
                            className="color-dot"
                            style={{ background: row.project.color, width: 11, height: 11 }}
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <button
                              type="button"
                              className="project-open"
                              onClick={() => onEditProject(row.project)}
                            >
                              {row.project.name}
                            </button>
                            {row.project.images.length > 0 && (
                              <span className="pill pill-sm pill-muted" title="已附参考图">
                                <ImageIcon size={10} />
                                {row.project.images.length}
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: 5,
                              marginTop: 3,
                              fontSize: 11,
                              color: 'var(--text-muted)'
                            }}
                          >
                            {[
                              row.project.code,
                              row.project.modelGroup && shortModelGroupLabel(row.project.modelGroup),
                              row.project.ip,
                              row.project.sku && 'SKU ' + row.project.sku,
                              row.project.projectType,
                              row.project.launchMonth && '上市 ' + row.project.launchMonth
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                        {row.project.grade && (
                          <span
                            className="pill"
                            style={{
                              background: gradeTone.bg,
                              color: gradeTone.color,
                              borderColor: gradeTone.border
                            }}
                          >
                            {row.project.grade}
                          </span>
                        )}
                        {row.project.status ? (
                          <span
                            className="pill"
                            style={{
                              background: statusTone.bg,
                              color: statusTone.color,
                              borderColor: statusTone.border
                            }}
                          >
                            {row.project.status}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>—</span>
                        )}
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <span style={{ fontWeight: 600 }}>{row.ownerName}</span>
                        {row.participantNames.length > 1 && (
                          <span
                            className="pill pill-sm pill-muted"
                            style={{ alignSelf: 'flex-start' }}
                            title={`参与成员：${row.participantNames.join('、')}`}
                          >
                            <Users size={10} />
                            {row.participantNames.join('、')}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                      {row.project.startDate && row.project.endDate ? (
                        <div>
                          <div>
                            {row.project.startDate} ~ {row.project.endDate}
                          </div>
                          <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                            {row.dayCount} 天有排期
                            {row.project.deadlineDate && (
                              <span
                                style={{
                                  marginLeft: 6,
                                  color:
                                    row.project.endDate > row.project.deadlineDate
                                      ? 'var(--danger)'
                                      : 'var(--text-secondary)',
                                  fontWeight: 600
                                }}
                              >
                                · 截止 {row.project.deadlineDate}
                              </span>
                            )}
                          </div>
                        </div>
                      ) : row.project.deadlineDate ? (
                        <span style={{ color: 'var(--warn)', fontWeight: 600 }}>
                          截止 {row.project.deadlineDate}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>待定</span>
                      )}
                    </td>

                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                      <HoursMeter scheduled={row.scheduledMinutes} planned={row.plannedMinutes} />
                    </td>

                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="project-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => onEditProject(row.project)}
                        >
                          <Pencil size={12} />
                          {readOnly ? '查看' : '编辑'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={readOnly}
                          onClick={() => onDeleteProject(row.project)}
                          title="删除项目"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {lightboxImages && (
        <ImageLightbox
          images={lightboxImages}
          index={lightboxIdx}
          onIndexChange={setLightboxIdx}
          onClose={() => setLightboxImages(null)}
        />
      )}
    </>
  )
}
