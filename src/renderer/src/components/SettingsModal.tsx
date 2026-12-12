import React, { useState } from 'react'
import { Copy, Database, X } from 'lucide-react'
import { getWeekdayLabelByIso } from '@shared/dateUtils'
import { formatHours, hoursToMinutes } from '@shared/scheduler'
import type { AppSettings } from '@shared/types'

interface SettingsModalProps {
  settings: AppSettings
  dbPath: string
  attachmentsDir: string
  appVersion: string
  canLoadDemo: boolean
  sharing: boolean
  onSaveSettings: (settings: AppSettings) => Promise<boolean>
  onLoadDemo: () => Promise<boolean>
  onClose: () => void
}

const ALL_ISO_DAYS = [1, 2, 3, 4, 5, 6, 7]

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  dbPath,
  attachmentsDir,
  appVersion,
  canLoadDemo,
  sharing,
  onSaveSettings,
  onLoadDemo,
  onClose
}) => {
  const [workdays, setWorkdays] = useState<number[]>([...settings.workdays])
  const [defaultHours, setDefaultHours] = useState(
    formatHours(settings.defaultDailyCapacityMinutes)
  )
  const [showOverload, setShowOverload] = useState(settings.showOverload)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  const toggleDay = (isoDay: number) => {
    setErrorMsg(null)
    setWorkdays((prev) => {
      if (prev.includes(isoDay)) {
        return prev.filter((d) => d !== isoDay)
      }
      return [...prev, isoDay].sort((a, b) => a - b)
    })
  }

  const handleSave = async () => {
    setErrorMsg(null)
    if (workdays.length === 0) {
      setErrorMsg('请至少选择一天作为工作日')
      return
    }
    const mins = hoursToMinutes(Number(defaultHours))
    if (mins === null || mins <= 0 || mins > 1440) {
      setErrorMsg('默认每日可排工时需为 0.5 ~ 24 小时之间的 0.5 小时倍数')
      return
    }
    setBusy(true)
    const ok = await onSaveSettings({ showOverload, workdays, defaultDailyCapacityMinutes: mins })
    setBusy(false)
    if (ok) onClose()
  }

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(dbPath)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const handleLoadDemo = async () => {
    setBusy(true)
    const ok = await onLoadDemo()
    setBusy(false)
    if (ok) onClose()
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
          <h3 className="panel-title">排期设置与本机数据</h3>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} title="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="panel-body">
          <div className="field">
            <label className="field-label">每周工作日</label>
            <div className="workday-chips">
              {ALL_ISO_DAYS.map((day) => {
                const active = workdays.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    className={`workday-chip ${active ? 'active' : ''}`}
                    onClick={() => toggleDay(day)}
                  >
                    {getWeekdayLabelByIso(day)}
                  </button>
                )
              })}
            </div>
            <div className="field-hint">
              自动生成排期仅在工作日填入工时；非工作日默认为“休息”，手动安排会标示冲突。
            </div>
          </div>

          <div className="field" style={{ maxWidth: 220 }}>
            <label className="field-label">新增成员默认每日可排（小时）</label>
            <input
              type="number"
              className="input tabular"
              step="0.5"
              min="0.5"
              max="24"
              value={defaultHours}
              onChange={(e) => setDefaultHours(e.target.value)}
            />
            <div className="field-hint">仅作为新增成员时的默认值，不改动现有成员容量。</div>
          </div>

          <div className="field">
            <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={showOverload} onChange={e => setShowOverload(e.target.checked)} />
              显示超负荷提示
            </label>
            <div className="field-hint">控制顶部超负荷计数、成员超负荷天数和时间轴负荷标红。关闭后仍显示实际工时。</div>
          </div>

          <div className="field">
            <div className="field-label">软件更新</div>
            <div className="field-hint">当前版本 v{appVersion}</div>
            <div>
              <button type="button" className="btn btn-sm" onClick={() => void window.studioApi.checkForUpdates()}>
                检查更新
              </button>
            </div>
          </div>

          {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="field-label" style={{ marginBottom: 6 }}>
              示例数据（可选）
            </div>
            {canLoadDemo ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span className="field-hint">
                  当前工作区为空，可一键导入 3 位虚构成员与 4 个手办/盲盒项目用于体验。
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={handleLoadDemo}
                >
                  <Database size={13} />
                  加载示例数据
                </button>
              </div>
            ) : (
              <div className="field-hint">
                当前已有人员或项目数据，为避免覆盖正式排期，已禁用示例导入。
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 6
              }}
            >
              <span className="field-label">本机 SQLite 数据库路径（v{appVersion}）</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={handleCopyPath}>
                <Copy size={12} />
                {copied ? '已复制' : '复制路径'}
              </button>
            </div>
            <div className="db-path-box">{dbPath}</div>
            {attachmentsDir && (
              <div className="db-path-box" style={{ marginTop: 6 }}>
                图片附件目录：{attachmentsDir}
              </div>
            )}
            <div className="field-hint" style={{ marginTop: 4 }}>
              安全手动备份：先完全关闭 Studio Planner，再复制上述 `.sqlite` 文件与 `attachments` 文件夹即可完整备份数据与项目图片。
            </div>
          </div>
        </div>

        <div className="panel-footer">
          <div className="field-hint">时区：Asia/Shanghai · {sharing ? '局域网共享中' : '离线单机存储'}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={handleSave}>
              {busy ? '保存中...' : '保存设置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
