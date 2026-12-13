import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Database,
  Folder,
  GitBranch,
  HardDrive,
  Info,
  MessageSquare,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import { getWeekdayLabelByIso } from '@shared/dateUtils'
import { formatHours, hoursToMinutes } from '@shared/scheduler'
import { aboutLinks, authorName, githubHandle, xHandle, type AboutLink } from '@shared/about'
import type { AppSettings, WorkResult } from '@shared/types'
import { CompanionDialog } from './Guide'
import { Pai } from './Pai'
import { Appearance } from './Appearance'
import { Paintbrush } from 'lucide-react'

interface SettingsModalProps {
  settings: AppSettings
  dbPath: string
  attachmentsDir: string
  appVersion: string
  canLoadDemo: boolean
  mode: 'local' | 'host' | 'member'
  onSaveSettings: (settings: AppSettings) => Promise<boolean>
  onLoadDemo: () => Promise<boolean>
  onRefresh: () => Promise<void>
  onClose: () => void
}

const days = [1, 2, 3, 4, 5, 6, 7]
const pages = [
  ['排期规则', CalendarDays],
  ['数据与备份', HardDrive],
  ['外观与动效', Paintbrush],
  ['关于', Info]
] as const
type Page = (typeof pages)[number][0]

function PathRow({ title, path, icon: Icon }: { title: string; path: string; icon: typeof Folder }) {
  const [label, setLabel] = useState('复制')
  useEffect(() => {
    if (label === '复制') return
    const id = setTimeout(() => setLabel('复制'), 1800)
    return () => clearTimeout(id)
  }, [label])
  return (
    <div className="settings-path">
      <Icon size={17} />
      <div>
        <strong>{title}</strong>
        <code title={path}>{path}</code>
      </div>
      <button
        className="btn btn-sm btn-ghost"
        aria-label={'复制' + title + '路径'}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(path)
            setLabel('已复制')
          } catch {
            setLabel('请手动复制')
          }
        }}
      >
        {label === '已复制' ? <Check size={14} /> : <Copy size={14} />}
        <span aria-live="polite">{label}</span>
      </button>
    </div>
  )
}

function About({
  version,
  busy,
  run
}: {
  version: string
  busy: boolean
  run: (task: () => Promise<void>) => void
}) {
  const visit = (target: AboutLink) =>
    run(async () => {
      const result = await window.studioApi.openAboutLink(target)
      if (!result.ok) throw Error('无法打开浏览器，请访问 ' + aboutLinks[target])
    })
  return (
    <>
      <div className="about-banner">
        <div className="about-calendar" aria-hidden="true">
          <i />
          <i />
          <i />
          <Pai size={102} mood="happy" />
        </div>
        <h2>
          Studio <span>Planner</span>
        </h2>
        <p>手办与盲盒设计团队的项目排期工具</p>
      </div>
      <div className="settings-line app-version">
        <div>
          <strong>{import.meta.env.DEV ? '开发测试版' : '当前版本'}</strong>{' '}
          <span className="version-tag">v{version}</span>
        </div>
        {import.meta.env.DEV ? (
          <span className="live-update-hint" title="界面实时刷新，主进程更新会重启开发版。请及时保存草稿。">
            <RefreshCw size={14} />
            跟随本地代码更新
          </span>
        ) : (
          <button
            className="btn btn-sm"
            disabled={busy}
            onClick={() => run(() => window.studioApi.checkForUpdates())}
          >
            <RefreshCw size={14} />
            检查更新
          </button>
        )}
      </div>
      <div className="credit-row">
        <div className="author-info">
          <span className="author-mark" aria-hidden="true">
            C
          </span>
          <strong>{authorName}</strong>
          <small>设计与开发</small>
        </div>
        <div className="author-links">
          {(
            [
              ['author', 'GitHub', githubHandle],
              ['x', 'X', xHandle]
            ] as const
          ).map(([key, label, handle]) => (
            <button
              key={key}
              data-link={key}
              disabled={busy}
              title={aboutLinks[key]}
              onClick={() => visit(key)}
            >
              <b>{label}</b> @{handle} <ArrowUpRight size={15} />
            </button>
          ))}
        </div>
      </div>
      <div className="about-links">
        <button
          className="btn btn-ghost"
          disabled={busy}
          data-link="project"
          title={aboutLinks.project}
          onClick={() => visit('project')}
        >
          <GitBranch size={16} />
          项目仓库
          <ArrowUpRight size={14} />
        </button>
        <button
          className="btn btn-ghost"
          disabled={busy}
          data-link="issues"
          title={aboutLinks.issues}
          onClick={() => visit('issues')}
        >
          <MessageSquare size={16} />
          反馈问题
          <ArrowUpRight size={14} />
        </button>
      </div>
    </>
  )
}

export function SettingsModal({
  settings,
  dbPath,
  attachmentsDir,
  appVersion,
  canLoadDemo,
  mode,
  onSaveSettings,
  onLoadDemo,
  onClose,
  onRefresh
}: SettingsModalProps) {
  const member = mode === 'member'
  const [page, setPage] = useState<Page>(member ? '关于' : '排期规则')
  const [workdays, setWorkdays] = useState(settings.workdays)
  const [hours, setHours] = useState(formatHours(settings.defaultDailyCapacityMinutes))
  const [overload, setOverload] = useState(settings.showOverload)
  const [backup, setBackup] = useState<WorkResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [discard, setDiscard] = useState(false)
  const minutes = hoursToMinutes(Number(hours))
  const validHours = minutes !== null && minutes > 0 && minutes <= 1440
  const dirty =
    !member &&
    (minutes !== settings.defaultDailyCapacityMinutes ||
      overload !== settings.showOverload ||
      days.some((d) => workdays.includes(d) !== settings.workdays.includes(d)))
  const invalid = !workdays.length
    ? '请至少选择一个工作日'
    : !validHours
      ? '每日工时应为 0.5 至 24 小时，以半小时为单位'
      : ''

  useEffect(() => {
    if (page !== '数据与备份' || member || backup) return
    let current = true
    window.studioApi
      .work({ kind: 'backups' })
      .then((result) => {
        if (!current) return
        if (result.ok && result.data) setBackup(result.data)
        else setError(result.error || '无法读取备份记录')
      })
      .catch(() => {
        if (current) setError('无法读取备份记录')
      })
    return () => {
      current = false
    }
  }, [page, member, backup])

  const clear = () => {
    setDiscard(false)
    setError('')
    setNote('')
  }
  const close = () => {
    if (busy) return
    if (dirty) setDiscard(true)
    else onClose()
  }
  const run = async (task: () => Promise<void>) => {
    if (busy) return
    clear()
    setBusy(true)
    try {
      await task()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  const save = () => {
    if (member || !dirty || invalid || !validHours) return
    void run(async () => {
      if (await onSaveSettings({ workdays, defaultDailyCapacityMinutes: minutes, showOverload: overload }))
        onClose()
      else setError('未能保存排期规则，请重试')
    })
  }
  const backupNow = () =>
    run(async () => {
      const result = await window.studioApi.work({ kind: 'backup' })
      if (!result.ok || !result.data) throw Error(result.error || '备份失败，请检查可用空间')
      setBackup(result.data)
      setNote('已备份数据库与项目图片')
      await onRefresh()
    })
  const step = (by: number) => {
    clear()
    const base = validHours ? minutes : settings.defaultDailyCapacityMinutes
    setHours(formatHours(Math.min(1440, Math.max(30, base + by))))
  }
  const status = member ? '团队成员' : mode === 'host' ? '共享中' : '本机工作区'
  return (
    <CompanionDialog title="设置" close={close} busy={busy} className="settings-modal">
      <div className="settings-layout">
        {
          <nav aria-label="设置分类">
            {pages
              .filter(([label]) => !member || label === '关于' || label === '外观与动效')
              .map(([label, Icon]) => (
                <button
                  key={label}
                  disabled={busy}
                  aria-pressed={page === label}
                  onClick={() => {
                    clear()
                    setPage(label)
                  }}
                >
                  <Icon size={17} />
                  {label}
                  {label === '排期规则' && dirty && <i aria-label="有未保存的修改" />}
                </button>
              ))}
            <div className="settings-scope">
              <span className={mode} />
              {status}
            </div>
          </nav>
        }
        <section key={page} className="settings-content" aria-label={page}>
          {page === '外观与动效' && <Appearance />}
          {page === '排期规则' && !member && (
            <>
              <div className="settings-line">
                <h2>排期规则</h2>
                <small>上海时间 · UTC+8</small>
              </div>
              <fieldset className="week-plan" disabled={busy}>
                <div className="settings-line">
                  <strong>每周工作日</strong>
                  <div className="week-presets">
                    {[5, 6].map((n) => (
                      <button
                        key={n}
                        onClick={() => {
                          clear()
                          setWorkdays(days.slice(0, n))
                        }}
                      >
                        {n === 5 ? '周一至周五' : '周一至周六'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="day-buttons" role="group" aria-label="每周工作日">
                  {days.map((d) => {
                    const active = workdays.includes(d)
                    return (
                      <button
                        key={d}
                        aria-label={getWeekdayLabelByIso(d)}
                        aria-pressed={active}
                        onClick={() => {
                          clear()
                          setWorkdays(active ? workdays.filter((day) => day !== d) : [...workdays, d].sort())
                        }}
                      >
                        {getWeekdayLabelByIso(d)}
                        {active ? <Check size={16} strokeWidth={2.5} /> : <span>休</span>}
                      </button>
                    )
                  })}
                </div>
                <div className="week-capacity" aria-live="polite">
                  <Clock3 size={15} />
                  {invalid ? (
                    '请检查工作日和每日工时'
                  ) : (
                    <>
                      每周 {workdays.length} 天，新增成员默认每周可排{' '}
                      <b>{formatHours(minutes! * workdays.length)} 小时</b>
                    </>
                  )}
                </div>
              </fieldset>
              <div className="settings-line rule-row">
                <div>
                  <label htmlFor="default-hours">每日默认工时</label>
                  <small>仅用于新增成员，已有成员的工时保持不变。</small>
                </div>
                <div className="hours-step">
                  <button disabled={busy || minutes === 30} aria-label="减少半小时" onClick={() => step(-30)}>
                    <Minus size={15} />
                  </button>
                  <input
                    id="default-hours"
                    aria-invalid={!validHours}
                    type="number"
                    min="0.5"
                    max="24"
                    step="0.5"
                    value={hours}
                    disabled={busy}
                    onChange={(e) => {
                      clear()
                      setHours(e.target.value)
                    }}
                  />
                  <span>小时</span>
                  <button
                    disabled={busy || minutes === 1440}
                    aria-label="增加半小时"
                    onClick={() => step(30)}
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>
              <div className="settings-line rule-row">
                <div>
                  <strong>超负荷提醒</strong>
                  <small>在侧栏和时间轴标出超出可用工时的排期。</small>
                </div>
                <button
                  className="rule-switch"
                  role="switch"
                  aria-label="超负荷提醒"
                  aria-checked={overload}
                  disabled={busy}
                  onClick={() => {
                    clear()
                    setOverload(!overload)
                  }}
                >
                  <span />
                </button>
              </div>
            </>
          )}
          {page === '数据与备份' && !member && (
            <>
              <h2>数据与备份</h2>
              <div className="settings-line backup-summary">
                <ShieldCheck size={24} />
                <div>
                  <strong>本机自动备份</strong>
                  <small>
                    {backup?.backups?.length
                      ? '最近备份于 ' +
                        backup.backups[0].slice(0, 10) +
                        ' · 共 ' +
                        backup.backups.length +
                        ' 份'
                      : backup
                        ? '暂无备份，可先创建一份。'
                        : '每天自动保存数据库与项目图片。'}
                  </small>
                </div>
                <button className="btn btn-sm" disabled={busy} onClick={backupNow}>
                  立即备份
                </button>
              </div>
              <PathRow title="排期数据库" icon={Database} path={dbPath} />
              {attachmentsDir && <PathRow title="项目图片" icon={Folder} path={attachmentsDir} />}
              {backup?.path && <PathRow title="备份目录" icon={HardDrive} path={backup.path} />}
              <div className="settings-line demo-row">
                <div>
                  <strong>示例工作区</strong>
                  <small>
                    {canLoadDemo
                      ? '加载 3 位虚构成员和 4 个项目，体验完整排期。'
                      : '仅空白的本机工作区可加载示例。'}
                  </small>
                </div>
                {canLoadDemo && (
                  <button
                    className="btn btn-sm"
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        if (await onLoadDemo()) onClose()
                        else setError('示例数据加载失败，请重试')
                      })
                    }
                  >
                    加载示例数据
                  </button>
                )}
              </div>
            </>
          )}
          {page === '关于' && <About version={appVersion} busy={busy} run={run} />}
        </section>
      </div>
      <div className="settings-footer">
        {discard ? (
          <>
            <span role="alert">排期规则尚未保存，要放弃修改吗？</span>
            <button className="btn btn-ghost" onClick={onClose}>
              放弃修改
            </button>
            <button className="btn btn-primary" onClick={() => setDiscard(false)}>
              继续编辑
            </button>
          </>
        ) : (
          <>
            {error || (invalid && dirty) ? (
              <span role="alert">{error || invalid}</span>
            ) : (
              <span role="status">
                {note ||
                  (dirty
                    ? '排期规则有未保存的修改'
                    : page === '排期规则'
                      ? '自动排期会跳过休息日。'
                      : page === '数据与备份'
                        ? '手动复制数据前，请先退出软件。'
                        : '')}
              </span>
            )}
            {dirty ? (
              <>
                <button className="btn btn-ghost" disabled={busy} onClick={close}>
                  取消
                </button>
                <button className="btn btn-primary" disabled={busy || !!invalid} onClick={save}>
                  保存设置
                </button>
              </>
            ) : (
              <button className="btn" disabled={busy} onClick={close}>
                完成
              </button>
            )}
          </>
        )}
      </div>
    </CompanionDialog>
  )
}
