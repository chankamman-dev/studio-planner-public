import type { CSSProperties, ReactNode } from 'react'
import { ArrowUpRight, Box, CalendarCheck, ChevronRight, Flag, ImagePlus, Users } from 'lucide-react'
import { formatShortMonthDay, isValidDateStr } from '@shared/dateUtils'
import { PROJECT_STATUS_OPTIONS, type Person, type SaveProjectPayload } from '@shared/types'
import { getThumbnailUrl, getStatusTone } from '../utils/projectMeta'
import { getPoolReviewBadge } from '../utils/projectNode'
import { dayNumber, daysLabel } from '../utils/effort'
import { AnimatedNumber } from './AnimatedNumber'

export function Cover({ name, color, filename }: { name: string; color: string; filename?: string }) {
  if (filename) return <img src={getThumbnailUrl(filename)} alt={name + '封面'} draggable={false} />
  return (
    <span
      className="figure-placeholder"
      style={{ '--project-color': color } as CSSProperties}
      aria-hidden="true"
    >
      <Box strokeWidth={1.55} />
      <i />
      <i />
    </span>
  )
}

interface OverviewProps {
  project: SaveProjectPayload
  people: Person[]
  today: string
  readOnly?: boolean
  name: (s: string) => void
  owner: (id: string) => void
  status: (s: string) => void
  deadline: (s: string) => void
  open: (page: 'team' | 'media' | 'details') => void
  cover: () => void
  children: ReactNode
}
export function ProjectOverview({
  project: p,
  people,
  today,
  readOnly,
  name,
  owner,
  status,
  deadline,
  open,
  cover,
  children
}: OverviewProps) {
  const tone = getStatusTone(p.status || '')
  const photo = readOnly ? undefined : p.images?.[0]
  const byPerson = new Map<string, number>()
  let scheduled = 0
  let last = ''
  for (const row of p.allocations) {
    const id = row.personId || p.ownerId
    byPerson.set(id, (byPerson.get(id) || 0) + row.minutes)
    scheduled += row.minutes
    if (row.date > last) last = row.date
  }
  const participants = Array.from(byPerson).sort((a, b) => b[1] - a[1])
  const node = getPoolReviewBadge(p, today)
  const gap = p.plannedMinutes - scheduled
  const pct = p.plannedMinutes ? Math.min(100, Math.round((100 * scheduled) / p.plannedMinutes)) : 0
  const late = !!p.deadlineDate && last > p.deadlineDate
  return (
    <>
      <div className="summary-hero" style={{ '--project-color': p.color } as CSSProperties}>
        <button
          className="summary-cover"
          type="button"
          onClick={cover}
          title={photo ? '查看大图' : '添加参考图'}
          disabled={readOnly && !photo}
        >
          <Cover filename={photo?.filename} name={p.name} color={p.color} />
          {!readOnly && (
            <span>
              {photo ? (
                <>
                  <ArrowUpRight size={12} />
                  {p.images!.length} 张
                </>
              ) : (
                <>
                  <ImagePlus size={13} />
                  添加封面
                </>
              )}
            </span>
          )}
        </button>
        <div className="drawer-identity-block">
          <div className="overview-badges">
            <select
              aria-label="进度"
              style={{ backgroundColor: tone.bg, color: tone.color }}
              disabled={readOnly}
              value={p.status}
              onChange={(e) => status(e.target.value)}
            >
              <option value="">未设置进度</option>
              {p.status && !PROJECT_STATUS_OPTIONS.some((v) => v === p.status) && <option>{p.status}</option>}
              {PROJECT_STATUS_OPTIONS.map((st) => (
                <option key={st}>{st}</option>
              ))}
            </select>
            {p.grade && <b>{p.grade} 级</b>}
            <span>{[p.code, p.ip, p.sku && 'SKU ' + p.sku].filter(Boolean).join(' · ')}</span>
          </div>
          <input
            type="text"
            className="input overview-name"
            title={p.name}
            aria-label="项目名称"
            value={p.name}
            onChange={(e) => name(e.target.value)}
            placeholder="填写项目名称"
            disabled={readOnly}
          />
          <div className="overview-props">
            <label>
              负责人
              <select value={p.ownerId} disabled={readOnly} onChange={(e) => owner(e.target.value)}>
                {people.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              截止日期
              <span className="overview-deadline" data-empty={!p.deadlineDate || undefined}>
                <input
                  type="date"
                  value={p.deadlineDate || ''}
                  disabled={readOnly}
                  onChange={(e) => deadline(e.target.value)}
                />
              </span>
            </label>
          </div>
        </div>
      </div>
      <div className="overview-metrics">
        <div className="summary-plan">
          <div>
            <b>排期覆盖</b>
            <strong>
              {p.plannedMinutes ? (
                <>
                  <AnimatedNumber value={pct} />%
                </>
              ) : (
                '待估算'
              )}
            </strong>
          </div>
          <div className="summary-progress">
            <i
              style={{
                width: pct + '%',
                background: gap < 0 ? '#e15765' : pct === 100 ? '#13a78d' : 'var(--primary)'
              }}
            />
          </div>
          <small>
            {dayNumber(scheduled)} / {p.plannedMinutes ? daysLabel(p.plannedMinutes) : '待定'}{' '}
            {gap > 0 ? ' · 待排 ' + daysLabel(gap) : gap < 0 ? ' · 超出 ' + daysLabel(-gap) : ''}
          </small>
        </div>
        <button onClick={() => open('details')} className="summary-node">
          <div>
            <b>
              <Flag size={15} /> {node?.highlight ? '下一节点' : '项目节点'}
            </b>
            <ChevronRight size={15} />
          </div>
          <strong title={node?.text}>{node?.text || (readOnly ? '暂无关键节点' : '添加关键节点')}</strong>
          <small className={late ? 'late' : ''}>
            <CalendarCheck size={14} />
            {last && isValidDateStr(last)
              ? '已排至 ' + formatShortMonthDay(last) + (late ? ' · 超出截止日' : '')
              : '尚未排期'}
          </small>
        </button>
      </div>
      <button className="summary-team" onClick={() => open('team')}>
        <b>
          <Users size={15} />
          分工
        </b>
        {participants.length ? (
          participants.slice(0, 3).map(([id, minutes]) => (
            <span key={id}>
              <strong>{people.find((v) => v.id === id)?.name || '未知'}</strong> {daysLabel(minutes)}
            </span>
          ))
        ) : (
          <span>{readOnly ? '暂无分工' : '去安排成员'}</span>
        )}
        {participants.length > 3 && <small>+{participants.length - 3}</small>}
        <ChevronRight size={15} />
      </button>
      {children}
    </>
  )
}
