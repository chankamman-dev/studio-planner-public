import { dayHours, daysLabel } from '../utils/effort'
import React, { useState } from 'react'
import { Plus, ChevronDown, Layers, Trash2 } from 'lucide-react'
import type { FigureSku, Person, ProjectImage, ReviewRound } from '@shared/types'
import { phases, waiting } from '@shared/figures'
import { getAttachmentUrl, getThumbnailUrl } from '../utils/projectMeta'

interface Props {
  readOnly?: boolean
  items: FigureSku[]
  change: (s: FigureSku[]) => void
  people: Person[]
  images: ProjectImage[]
  today: string
  count: number
  hours: number
  preview: (id: number) => void
  sync: (count: number, hours: number) => void
}
export function Figures({
  readOnly,
  items,
  change,
  people,
  images,
  today,
  count,
  hours,
  preview,
  sync
}: Props) {
  const [open, setOpen] = useState(true)
  const [selected, pick] = useState('')
  const [left, setLeft] = useState('')
  const [right, setRight] = useState('')
  const [compare, toggle] = useState(false)
  const item = items.find((s) => s.id === selected) ?? items[0]
  const rounds = item?.rounds ?? []
  const total = items.reduce((n, s) => n + s.hours, 0)
  function add(n: number) {
    const more = Array.from({ length: Math.min(n, 200 - items.length) }, (_, i) => ({
      id: crypto.randomUUID(),
      name: '款式 ' + String(items.length + i + 1).padStart(2, '0'),
      hours,
      ownerId: '',
      status: phases[0],
      images: [],
      rounds: []
    }))
    if (!more.length) return
    change([...items, ...more])
    pick(more[0].id)
  }
  const edit = (patch: Partial<FigureSku>) => change(items.map((s) => (s === item ? { ...s, ...patch } : s)))
  const update = (r: ReviewRound, patch: Partial<ReviewRound>) =>
    edit({ rounds: rounds.map((v) => (v === r ? { ...v, ...patch } : v)) })
  const refs = (ids: string[], apply: (v: string[]) => void) =>
    readOnly ? null : (
      <details className="sp-pics">
        <summary>关联参考图或截图 · {ids.length} 张</summary>
        <div className="sp-thumb-list">
          {!readOnly &&
            images.map((img, i) => (
              <button
                type="button"
                key={img.id}
                className={ids.includes(img.id) ? 'chosen' : ''}
                title={img.originalName}
                onClick={() =>
                  apply(ids.includes(img.id) ? ids.filter((id) => id !== img.id) : [...ids, img.id])
                }
              >
                <img src={getThumbnailUrl(img.filename)} alt={img.originalName} />
                <span>{i + 1}</span>
              </button>
            ))}
        </div>
        <small>可先在此粘贴截图，或从上方「参考图」添加，再点选关联。</small>
      </details>
    )
  const version = (id: string, set: (s: string) => void, offset: number) => {
    const r = rounds.find((v) => v.id === id) ?? rounds[Math.max(0, rounds.length - offset)]
    if (!r) return null
    return (
      <div className="sp-box">
        <select
          className="input input-sm"
          aria-label="对比版本"
          value={r.id}
          onChange={(e) => set(e.target.value)}
        >
          {rounds.map((v, i) => (
            <option value={v.id} key={v.id}>
              R{i + 1} · {v.sent}
            </option>
          ))}
        </select>
        <div>
          {r.stage} · 修改 {daysLabel(r.hours * 60)} · 等待 {waiting(r, today)} 天
        </div>
        <div className="sp-wrap">{r.notes || '暂无反馈'}</div>
        {!readOnly &&
          images.map(
            (img, i) =>
              r.images.includes(img.id) && (
                <img
                  className="sp-compare"
                  onClick={() => preview(i)}
                  key={img.id}
                  src={getAttachmentUrl(img.filename)}
                  alt={img.originalName}
                />
              )
          )}
      </div>
    )
  }
  return (
    <div className="drawer-section">
      <button type="button" className="drawer-collapse-trigger" onClick={() => setOpen(!open)}>
        <span className="drawer-section-title">
          <Layers size={14} /> 款式与送审 · {items.length} 款
        </span>
        <span className="team-row">
          {daysLabel(total * 60)} <ChevronDown size={14} />
        </span>
      </button>
      {open && (
        <div className="sp-stack">
          {!readOnly && (
            <div className="team-row sp-flow">
              <button
                className="btn btn-sm"
                type="button"
                disabled={items.length >= 200}
                onClick={() => add(1)}
              >
                <Plus size={13} />
                添加款式
              </button>
              {count > items.length && (
                <button className="btn btn-sm" type="button" onClick={() => add(count - items.length)}>
                  按计划补到 {Math.min(count, 200)} 款
                </button>
              )}
              {!!items.length && (
                <button type="button" className="btn btn-sm" onClick={() => sync(items.length, total)}>
                  将 {items.length} 款 / {daysLabel(total * 60)} 写入项目计划
                </button>
              )}
            </div>
          )}
          {item && (
            <>
              <div className="team-row">
                <select
                  aria-label="选择款式"
                  className="input team-grow"
                  value={item.id}
                  onChange={(e) => pick(e.target.value)}
                >
                  {items.map((s, i) => (
                    <option value={s.id} key={s.id}>
                      {i + 1} · {s.name} / {s.status} /{' '}
                      {people.find((p) => p.id === s.ownerId)?.name || '待分配'}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={readOnly}
                  title="删除款式"
                  onClick={() => {
                    if (confirm('删除这款及其送审记录？保存项目后生效。'))
                      change(items.filter((s) => s !== item))
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="form-grid-2">
                <label>
                  款式名称
                  <input
                    disabled={readOnly}
                    className="input"
                    value={item.name}
                    maxLength={120}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                </label>
                <label>
                  负责人
                  <select
                    disabled={readOnly}
                    className="input"
                    value={item.ownerId}
                    onChange={(e) => edit({ ownerId: e.target.value })}
                  >
                    <option value="">待分配</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  预计人天
                  <input
                    disabled={readOnly}
                    className="input"
                    type="number"
                    min="0"
                    step="any"
                    value={item.hours / dayHours || ''}
                    onChange={(e) => edit({ hours: +e.target.value * dayHours })}
                  />
                </label>
                <label>
                  制作进度
                  <select
                    disabled={readOnly}
                    className="input"
                    value={item.status}
                    onChange={(e) => edit({ status: e.target.value })}
                  >
                    {phases.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              {refs(item.images, (images) => edit({ images }))}
              <div className="team-row sp-flow">
                <strong className="team-grow">
                  {rounds.length} 轮 · 等待 {rounds.reduce((n, r) => n + waiting(r, today), 0)} 天 · 修改{' '}
                  {daysLabel(rounds.reduce((n, r) => n + r.hours, 0) * 60)}
                </strong>
                {rounds.length >= 2 && (
                  <button type="button" className="btn btn-sm" onClick={() => toggle(!compare)}>
                    {compare ? '收起对比' : '版本对比'}
                  </button>
                )}
                <button
                  disabled={readOnly}
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    edit({
                      rounds: [
                        ...rounds,
                        {
                          id: crypto.randomUUID(),
                          stage: '模型送审',
                          sent: today,
                          feedback: '',
                          notes: '',
                          hours: 0,
                          images: []
                        }
                      ]
                    })
                  }
                >
                  新增送审
                </button>
              </div>
              {compare && rounds.length > 1 && (
                <div className="form-grid-2">
                  {version(left, setLeft, 2)}
                  {version(right, setRight, 1)}
                </div>
              )}
              {rounds
                .map((r, i) => (
                  <div key={r.id} className="sp-box sp-stack">
                    <div className="team-row">
                      <b>R{i + 1}</b>
                      <select
                        disabled={readOnly}
                        aria-label="送审类型"
                        className="input input-sm team-grow"
                        value={r.stage}
                        onChange={(e) => update(r, { stage: e.target.value })}
                      >
                        {['插画送审', '模型送审', '红蜡确认', '色板送审', '大货确认'].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <span>
                        {r.feedback ? '已反馈' : '等待中'} · {waiting(r, today)} 天
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={readOnly}
                        title="删除送审"
                        onClick={() => {
                          if (confirm('删除本轮送审？')) edit({ rounds: rounds.filter((v) => v !== r) })
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="form-grid-3">
                      <label>
                        送审日期
                        <input
                          disabled={readOnly}
                          className="input input-sm"
                          type="date"
                          value={r.sent}
                          onChange={(e) => update(r, { sent: e.target.value })}
                        />
                      </label>
                      <label>
                        反馈日期
                        <input
                          disabled={readOnly}
                          className="input input-sm"
                          type="date"
                          min={r.sent}
                          value={r.feedback}
                          onChange={(e) => update(r, { feedback: e.target.value })}
                        />
                      </label>
                      <label>
                        修改人天
                        <input
                          disabled={readOnly}
                          type="number"
                          className="input input-sm"
                          min="0"
                          step="any"
                          value={r.hours / dayHours || ''}
                          onChange={(e) => update(r, { hours: +e.target.value * dayHours })}
                        />
                      </label>
                    </div>
                    <textarea
                      readOnly={readOnly}
                      className="input"
                      rows={2}
                      placeholder="品牌反馈、修改意见与版本变化"
                      value={r.notes}
                      maxLength={5000}
                      onChange={(e) => update(r, { notes: e.target.value })}
                    />
                    {refs(r.images, (images) => update(r, { images }))}
                  </div>
                ))
                .reverse()}
            </>
          )}
        </div>
      )}
    </div>
  )
}
