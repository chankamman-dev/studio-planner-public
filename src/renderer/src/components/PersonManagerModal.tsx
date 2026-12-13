import React, { useMemo, useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { formatHours, formatHoursWithUnit, hoursToMinutes } from '@shared/scheduler'
import type { Person, Project, SavePersonPayload } from '@shared/types'
import { ConfirmDialog } from './ConfirmDialog'

interface PersonManagerModalProps {
  people: Person[]
  projects: Project[]
  defaultDailyCapacityMinutes: number
  onSavePerson: (payload: SavePersonPayload) => Promise<boolean>
  onDeletePerson: (personId: string) => Promise<boolean>
  onClose: () => void
}

export const PersonManagerModal: React.FC<PersonManagerModalProps> = ({
  people,
  projects,
  defaultDailyCapacityMinutes,
  onSavePerson,
  onDeletePerson,
  onClose
}) => {
  const [newName, setNewName] = useState('')
  const [newHours, setNewHours] = useState(formatHours(defaultDailyCapacityMinutes))
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editHours, setEditHours] = useState('6')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Person | null>(null)

  const projectCountByPerson = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of projects) {
      map.set(p.ownerId, (map.get(p.ownerId) ?? 0) + 1)
    }
    return map
  }, [projects])

  const parseCapacity = (raw: string): number | null => {
    const num = Number(raw)
    if (!Number.isFinite(num) || num <= 0 || num > 24) return null
    return hoursToMinutes(num)
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    const trimmed = newName.trim()
    if (!trimmed) {
      setErrorMsg('请输入人员姓名')
      return
    }
    const mins = parseCapacity(newHours)
    if (mins === null) {
      setErrorMsg('每日可排工时需为 0.5 ~ 24 小时之间的 0.5 小时倍数')
      return
    }
    setBusy(true)
    const ok = await onSavePerson({ name: trimmed, dailyCapacityMinutes: mins })
    setBusy(false)
    if (ok) {
      setNewName('')
      setNewHours(formatHours(defaultDailyCapacityMinutes))
    }
  }

  const startEdit = (person: Person) => {
    setErrorMsg(null)
    setEditingId(person.id)
    setEditName(person.name)
    setEditHours(formatHours(person.dailyCapacityMinutes))
  }

  const handleSaveEdit = async () => {
    if (!editingId) return
    setErrorMsg(null)
    const trimmed = editName.trim()
    if (!trimmed) {
      setErrorMsg('姓名不能为空')
      return
    }
    const mins = parseCapacity(editHours)
    if (mins === null) {
      setErrorMsg('每日可排工时需为 0.5 ~ 24 小时之间的 0.5 小时倍数')
      return
    }
    setBusy(true)
    const ok = await onSavePerson({ id: editingId, name: trimmed, dailyCapacityMinutes: mins })
    setBusy(false)
    if (ok) {
      setEditingId(null)
    }
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    setBusy(true)
    const ok = await onDeletePerson(pendingDelete.id)
    setBusy(false)
    if (ok) {
      setPendingDelete(null)
    } else {
      setPendingDelete(null)
    }
  }

  return (
    <div
      className="overlay overlay-center"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="modal" role="dialog" aria-modal="true">
        <div className="panel-header">
          <h3 className="panel-title">人员管理</h3>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} title="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="panel-body">
          <form onSubmit={handleAdd} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">新增成员姓名</label>
              <input
                type="text"
                className="input"
                placeholder="例如：林小川"
                autoFocus aria-label="新增成员姓名"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={busy}
              />
            </div>
            <div className="field" style={{ width: 126 }}>
              <label className="field-label">每日可排（小时）</label>
              <input
                type="number"
                className="input tabular"
                step="0.5"
                min="0.5"
                max="24"
                value={newHours}
                onChange={(e) => setNewHours(e.target.value)}
                disabled={busy}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Plus size={14} />
              添加
            </button>
          </form>

          <div className="field-hint">
            提示：修改某人的每日可排工时仅更新日历负荷与超负荷判断，不会自动改动已保存的排期记录。
          </div>

          {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

          <div className="alloc-section">
            <div className="alloc-section-header">
              <span style={{ fontWeight: 600 }}>团队成员列表（{people.length} 人）</span>
            </div>
            {people.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                暂无成员，请在上方新增团队成员。
              </div>
            ) : (
              <div>
                {people.map((person) => {
                  const linkedCount = projectCountByPerson.get(person.id) ?? 0
                  const isEditing = editingId === person.id

                  return (
                    <div key={person.id} className="alloc-row">
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%' }}>
                          <input
                            type="text"
                            className="input input-sm"
                            style={{ flex: 1 }}
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            disabled={busy}
                          />
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="number"
                              className="input input-sm hours-input tabular"
                              step="0.5"
                              min="0.5"
                              max="24"
                              value={editHours}
                              onChange={(e) => setEditHours(e.target.value)}
                              disabled={busy}
                            />
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>h/天</span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy}
                            onClick={handleSaveEdit}
                          >
                            <Check size={13} />
                            保存
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => setEditingId(null)}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="alloc-date-info">
                            <div className="alloc-date-main">
                              <span>{person.name}</span>
                              <span className="pill pill-muted tabular">
                                日容量 {formatHoursWithUnit(person.dailyCapacityMinutes)}
                              </span>
                            </div>
                            <span className="field-hint">
                              {linkedCount > 0 ? `当前负责 ${linkedCount} 个项目` : '暂无关联项目'}
                            </span>
                          </div>
                          <div className="alloc-controls">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => startEdit(person)}
                            >
                              <Pencil size={12} />
                              编辑
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              title={
                                linkedCount > 0
                                  ? '该成员仍有关联项目，请先转移或删除项目后再删除'
                                  : '删除人员'
                              }
                              onClick={() => {
                                if (linkedCount > 0) {
                                  setErrorMsg(
                                    `无法删除「${person.name}」：该人员仍负责 ${linkedCount} 个项目，请先转移负责人或删除关联项目。`
                                  )
                                } else {
                                  setErrorMsg(null)
                                  setPendingDelete(person)
                                }
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="panel-footer">
          <div />
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title="确认删除成员"
          description={
            <p style={{ margin: 0 }}>
              确定要删除成员「<strong>{pendingDelete.name}</strong>」吗？此操作无法撤销。
            </p>
          }
          confirmLabel="确认删除"
          danger
          busy={busy}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  )
}
