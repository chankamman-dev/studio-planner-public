import { Pai } from './Pai'
import React, { useEffect, useState, useMemo } from 'react'
import {
  Sparkles,
  CircleHelp,
  Ellipsis,
  AlertTriangle,
  Search,
  Bell,
  Clock3,
  FileDown,
  X,
  BriefcaseBusiness,
  Undo2,
  Redo2,
  MousePointer2
} from 'lucide-react'
import type {
  WorkspaceSnapshot,
  Project,
  Presence,
  WorkCommand,
  SaveProjectPayload,
  Activity
} from '@shared/types'
import { addDays } from '@shared/dateUtils'
import { waiting } from '@shared/figures'
import { usePreference } from '../utils/preferences'
import { download, renderSchedule } from '../utils/chart'

type Panel = '全局搜索' | '我的工作台' | '通知' | '操作历史' | '导入与导出' | ''
interface Props {
  paused: boolean
  guide: () => void
  ai: () => void
  agent: boolean
  overload: number
  data: WorkspaceSnapshot
  view: string
  editing?: string
  onOpen: (p: Project) => void
  refresh: () => Promise<void>
  message: (s: string, error?: boolean) => void
  team: () => void
}
const tabs = [
  ['我的工作台', BriefcaseBusiness],
  ['通知', Bell],
  ['操作历史', Clock3],
  ['导入与导出', FileDown]
] as const
export function WorkTools({
  data,
  paused,
  guide,
  ai,
  agent,
  overload,
  view,
  editing,
  onOpen,
  refresh,
  message,
  team
}: Props) {
  const [panel, show] = useState<Panel>('')
  const [query, search] = useState('')
  const [me, choose] = usePreference('person', '')
  const [seen, mark] = usePreference('read', 0)
  const [readDay, markDay] = usePreference('readDay', '')
  const [busy, lock] = useState(false)
  const { people, projects, allocations, meta } = data
  const [history, setHistory] = useState<Activity[]>([])
  const [backups, setBackups] = useState<string[]>([])
  const [path, dir] = useState('')
  const [from, start] = useState(meta.today)
  const [to, end] = useState(addDays(meta.today, 30))
  const [drafts, stage] = useState<SaveProjectPayload[]>([])
  const [peers, list] = useState<Presence[]>([])
  const [share, setShare] = usePreference('cursors', true)
  const [filter, setFilter] = useState('')
  const member = meta.mode === 'member'
  const live = !!meta.mode && meta.mode !== 'local' && !meta.cachedAt
  const activity = meta.activity ?? []
  const due = projects.filter(
    (p) =>
      !['模型已完成', '已发红蜡', '暂停'].includes(p.status) &&
      p.deadlineDate &&
      p.deadlineDate <= addDays(meta.today, 7)
  )
  const pending = projects.flatMap((p) =>
    (p.items ?? []).flatMap((s) => s.rounds.filter((r) => !r.feedback).map((r) => ({ p, s, r })))
  )
  const count =
    activity.filter((a) => a.id > seen).length + (readDay === meta.today ? 0 : due.length + pending.length)
  const mine = useMemo(
    () =>
      panel !== '我的工作台'
        ? []
        : projects.filter(
            (p) =>
              me &&
              (p.ownerId === me ||
                p.items?.some((s) => s.ownerId === me) ||
                allocations.some((a) => a.projectId === p.id && a.personId === me))
          ),
    [panel, me, projects, allocations]
  )
  const key = query.trim().toLowerCase()
  const matches = useMemo(
    () =>
      panel !== '全局搜索'
        ? []
        : projects.filter((p) => {
            const ids = new Set([
              p.ownerId,
              ...allocations.filter((a) => a.projectId === p.id).map((a) => a.personId),
              ...(p.items ?? []).map((s) => s.ownerId)
            ])
            return [
              p.name,
              p.ip,
              p.code,
              p.modelGroup,
              p.projectManager,
              p.status,
              p.sku,
              ...(p.items ?? []).map((s) => s.name),
              ...people.filter((m) => ids.has(m.id)).map((m) => m.name)
            ]
              .join(' ')
              .toLowerCase()
              .includes(key)
          }),
    [panel, projects, allocations, people, key]
  )
  const scope = paused ? 'private' : panel ? 'tools' : editing ? 'edit' : view
  useEffect(() => {
    if (!live) return
    const off = window.studioApi.subscribe((e) => {
      if (e.type === 'peers') list(e.peers)
      if (e.type === 'lost') list([])
    })
    return off
  }, [live])
  useEffect(() => {
    if (!live) return
    let last = 0
    const send = (e?: PointerEvent) => {
      if (e && performance.now() - last < 65) return
      last = performance.now()
      window.studioApi.move({
        editing,
        view: scope,
        ...(e && share && !paused ? { x: e.clientX / innerWidth, y: e.clientY / innerHeight } : {})
      })
    }
    const clear = () => send()
    send()
    if (share && !paused) window.addEventListener('pointermove', send)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('pointermove', send)
      window.removeEventListener('blur', clear)
    }
  }, [live, scope, editing, share, paused])
  async function task(fn: () => Promise<void>) {
    if (busy) return
    lock(true)
    try {
      await fn()
    } catch (e) {
      message(e instanceof Error ? e.message : '操作失败', true)
    } finally {
      lock(false)
    }
  }
  async function run(cmd: WorkCommand) {
    const res = await window.studioApi.work(cmd)
    if (!res.ok || !res.data) throw Error(res.error || '操作失败')
    return res.data
  }
  function undo(redo = false) {
    if (meta.cachedAt) return
    void task(async () => {
      await run({ kind: redo ? 'redo' : 'undo' })
      await refresh()
      message(redo ? '已重做' : '已撤销')
    })
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy && panel) {
        show('')
        return
      }
      if (!e.ctrlKey && !e.metaKey) return
      const key = e.key.toLowerCase()
      if (key === 'k' && !document.querySelector('.overlay')) {
        e.preventDefault()
        show('全局搜索')
        return
      }
      if (
        document.querySelector('.overlay') ||
        (e.target instanceof Element && e.target.closest('input,textarea,[contenteditable]'))
      )
        return
      if (key === 'y' || key === 'z') {
        e.preventDefault()
        undo(key === 'y' || e.shiftKey)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  async function loadHistory() {
    const { history } = await run({ kind: 'history' })
    setHistory(history || [])
    if (!member) {
      const result = await run({ kind: 'backups' })
      dir(result.path || '')
      setBackups(result.backups || [])
    }
  }
  useEffect(() => {
    if (panel === '操作历史' && !meta.cachedAt) void task(loadHistory)
  }, [panel])
  function openProject(p: Project) {
    show('')
    onOpen(p)
  }
  function row(p: Project, detail?: string) {
    const editors = peers.filter((peer) => peer.editing === p.id).map((peer) => peer.name)
    return (
      <button type="button" className="sp-row" key={p.id} onClick={() => openProject(p)}>
        <i style={{ background: p.color }} />
        <div className="team-grow">
          <b>{p.name}</b>
          <small>
            {detail ||
              [p.code, p.ip, p.modelGroup, p.status, people.find((m) => m.id === p.ownerId)?.name]
                .filter(Boolean)
                .join(' · ')}
          </small>
        </div>
        <span>{editors.length ? editors.join('、') + ' 编辑中' : p.deadlineDate || p.endDate || '待排'}</span>
      </button>
    )
  }
  function log(a: Activity, restore = false) {
    const p = projects.find((p) => p.id === a.ids[0])
    return (
      <div className="sp-row" key={a.id}>
        <div className="team-grow">
          <b>{a.actor}</b>　{a.summary}
          <small>
            #{a.id} · {new Date(a.at).toLocaleString('zh-CN', { hour12: false })}
          </small>
        </div>
        {p && (
          <button className="btn btn-sm" onClick={() => openProject(p)}>
            查看
          </button>
        )}
        {restore && !member && a.restorable && (
          <button
            className="btn btn-sm"
            disabled={busy}
            onClick={() => {
              if (
                !confirm(
                  '恢复到第 ' +
                    a.id +
                    ' 次操作之前？这将替换涉及的 ' +
                    a.ids.length +
                    ' 个项目及其后续修改，新建项目将被移除。'
                )
              )
                return
              void task(async () => {
                await run({ kind: 'restore', id: a.id, revision: meta.revision! })
                await refresh()
                await loadHistory()
                message('已恢复操作前版本')
              })
            }}
          >
            恢复到操作前
          </button>
        )}
      </div>
    )
  }
  return (
    <>
      <aside className="sp-tools" aria-label="工作区工具">
        <button
          className="sp-search"
          title="全局搜索 Ctrl+K"
          aria-label="全局搜索"
          aria-keyshortcuts="Control+k"
          onClick={() => {
            search('')
            show('全局搜索')
          }}
        >
          <Search />
          搜索
        </button>
        {tabs.slice(0, 2).map(([name, Icon]) => (
          <button
            key={name}
            className={name === '通知' ? 'sp-bell' : 'desk-button'}
            onClick={() => show(name)}
            title={name}
            aria-label={name === '通知' && count ? '通知，' + count + ' 条未读' : name}
          >
            <Icon key={name === '通知' ? count : name} />
            {name === '通知' ? name : '工作台'}
            {name === '通知' && count > 0 && <em key={count}>{count > 99 ? '99+' : count}</em>}
          </button>
        ))}
        {overload > 0 && (
          <button className="risk-btn" title={'查看 ' + overload + ' 处超负荷'} onClick={ai}>
            <AlertTriangle />
            超负荷<em>{overload > 99 ? '99+' : overload}</em>
          </button>
        )}
        <span className="sp-line" />
        <button
          className="undo-tool"
          title="撤销上次项目操作 Ctrl+Z"
          disabled={busy || !!meta.cachedAt}
          onClick={() => undo()}
        >
          <Undo2 />
          撤销
        </button>
        <button
          className="undo-tool"
          title="重做 Ctrl+Y"
          disabled={busy || !!meta.cachedAt}
          onClick={() => undo(true)}
        >
          <Redo2 />
          重做
        </button>
        <button
          className="tools-more"
          popoverTarget="tool-menu"
          title="操作历史、导入与导出"
          aria-label="更多工具"
        >
          <Ellipsis />
          更多
        </button>
        <div id="tool-menu" popover="auto">
          {tabs.slice(2).map(([name, Icon]) => (
            <button
              key={name}
              onClick={() => {
                document.getElementById('tool-menu')?.hidePopover()
                show(name)
              }}
            >
              <Icon size={16} />
              {name}
            </button>
          ))}
        </div>
        <div className="team-grow" />
        <button className="tool-guide" title="上手练习" aria-label="上手练习" onClick={guide}>
          <CircleHelp />
          练习
        </button>
        <button
          className="tool-assistant"
          title="排期体检、AI 问答与 Agent 设置"
          aria-label="小拍助手"
          onClick={ai}
        >
          <Sparkles />
          小拍{agent && <b>MCP</b>}
        </button>
      </aside>
      {(meta.backupError || live) && (
        <div className="studio-presence">
          {meta.backupError && (
            <span className="sp-error" title={meta.backupError}>
              {meta.backupError}
            </span>
          )}
          {live && (
            <>
              <button title={share ? '关闭光标共享' : '开启光标共享'} onClick={() => setShare(!share)}>
                <MousePointer2 size={14} />
                {share ? '共享光标' : '隐藏光标'}
              </button>
              <button onClick={team} className="sp-avatars">
                {peers.slice(0, 6).map((p, i) => (
                  <b
                    key={p.id}
                    style={{ background: colors[i % colors.length] }}
                    title={p.name + ' · ' + (projects.find((v) => v.id === p.editing)?.name || '在线')}
                  >
                    {p.name[0]}
                  </b>
                ))}
                {peers.length + 1} 人在线
              </button>
            </>
          )}
        </div>
      )}
      {live && peers.some((p) => p.editing) && (
        <div className="sp-editing">
          {peers
            .filter((p) => p.editing)
            .map(
              (p) =>
                p.name + ' 正在编辑「' + (projects.find((v) => v.id === p.editing)?.name || '新项目') + '」'
            )
            .join('　')}
        </div>
      )}
      {live &&
        share &&
        peers.map(
          (p, i) =>
            p.view === scope &&
            scope !== 'tools' &&
            (!editing || p.editing === editing) &&
            p.x !== undefined &&
            p.y !== undefined && (
              <div
                key={p.id}
                className="sp-cursor"
                style={{ left: p.x * 100 + '%', top: p.y * 100 + '%', color: colors[i % colors.length] }}
              >
                <MousePointer2 fill="currentColor" size={17} />
                <span style={{ background: colors[i % colors.length] }}>{p.name}</span>
              </div>
            )
        )}
      {live && editing && peers.some((p) => p.editing === editing) && (
        <div className="sp-warning">
          {peers
            .filter((p) => p.editing === editing)
            .map((p) => p.name)
            .join('、')}{' '}
          也在编辑此项目
        </div>
      )}
      {panel && (
        <div
          className="overlay overlay-center"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) show('')
          }}
        >
          <div className="modal sp-modal" role="dialog" aria-modal="true" aria-label={panel}>
            <div className="panel-header">
              <h3 className="panel-title">{panel}</h3>
              <button
                className="btn btn-icon btn-ghost"
                aria-label="关闭"
                disabled={busy}
                onClick={() => show('')}
              >
                <X size={16} />
              </button>
            </div>
            <div className="panel-body">
              {panel === '全局搜索' && (
                <>
                  <input
                    className="input"
                    placeholder="搜索项目、编号、IP、成员、款式或模型组"
                    autoFocus
                    value={query}
                    onChange={(e) => search(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && matches[0]) openProject(matches[0])
                    }}
                  />
                  {matches.length ? (
                    <small>{matches.length} 个项目 · 回车打开第一项</small>
                  ) : (
                    <div className="empty-state">
                      <Pai size={50} mood="looking" />
                      <div className="empty-state-title">
                        {query.trim() ? '没找到匹配的项目' : '还没有项目'}
                      </div>
                      {query.trim() && (
                        <button className="btn" onClick={() => search('')}>
                          清空搜索
                        </button>
                      )}
                    </div>
                  )}
                  {matches.map((p) => row(p))}
                </>
              )}
              {panel === '我的工作台' && (
                <>
                  <select
                    className="input"
                    aria-label="我的排期身份"
                    value={me}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">选择我对应的排期成员</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="sp-box">
                    <b>{mine.length} 个相关项目</b>　今日{' '}
                    {allocations
                      .filter((a) => a.personId === me && a.date === meta.today)
                      .reduce((n, a) => n + a.minutes, 0) / 60}{' '}
                    h · 仅影响个人视图
                  </div>
                  {mine.map((p) =>
                    row(
                      p,
                      [
                        p.ownerId === me ? '项目负责人' : '参与制作',
                        ...(p.items ?? [])
                          .filter((s) => s.ownerId === me)
                          .map((s) => s.name + ' / ' + s.status),
                        ...allocations
                          .filter((a) => a.projectId === p.id && a.personId === me && a.date >= meta.today)
                          .slice(0, 3)
                          .map((a) => a.date.slice(5) + ' ' + (a.note || '排期') + ' ' + a.minutes / 60 + 'h')
                      ].join(' · ')
                    )
                  )}
                </>
              )}
              {panel === '通知' && (
                <>
                  <div className="team-row">
                    <strong className="team-grow">七日内到期与已逾期 · {due.length}</strong>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        mark(activity[0]?.id || 0)
                        markDay(meta.today)
                      }}
                    >
                      全部标为已读
                    </button>
                  </div>
                  {due
                    .sort((a, b) => a.deadlineDate.localeCompare(b.deadlineDate))
                    .map((p) => row(p, p.deadlineDate < meta.today ? '已逾期' : '即将截止'))}
                  <strong>待反馈送审 · {pending.length}</strong>
                  {pending.map(({ p, s, r }) => (
                    <div key={p.id + r.id}>
                      {row(p, s.name + ' · ' + r.stage + ' · 已等待 ' + waiting(r, meta.today) + ' 天')}
                    </div>
                  ))}
                  <strong>项目动态 · 最近 30 条</strong>
                  {activity.map((a) => log(a))}
                </>
              )}
              {panel === '操作历史' && (
                <>
                  {!member && (
                    <div className="sp-box sp-stack">
                      <div className="team-row">
                        <b className="team-grow">每日自动备份 · {backups.length} 份</b>
                        <button
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void task(async () => {
                              await run({ kind: 'backup' })
                              await loadHistory()
                              message('备份完成')
                            })
                          }
                        >
                          立即备份
                        </button>
                      </div>
                      <small>
                        {path} · {backups[0] || '尚未备份'}
                      </small>
                    </div>
                  )}
                  <input
                    className="input"
                    value={filter}
                    placeholder="筛选已加载的操作人、项目名或动作"
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  {(meta.cachedAt ? activity : history)
                    .filter((a) => (a.actor + a.summary).includes(filter))
                    .map((a) => log(a, true))}
                  {!meta.cachedAt && history.length >= 60 && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void task(async () => {
                          const more = await run({ kind: 'history', before: history.at(-1)?.id })
                          if (!more.history?.length) message('已到最早记录')
                          setHistory([...history, ...(more.history || [])])
                        })
                      }
                    >
                      加载更早记录
                    </button>
                  )}
                </>
              )}
              {panel === '导入与导出' && (
                <>
                  <div className="sp-box sp-stack">
                    <strong>Excel 工作簿</strong>
                    <small>
                      导出全部项目、排期、款式、送审。导入只读取项目和排期两张表，已有项目以工作簿中的排期完整替换。新项目留空
                      ID 和版本，负责人须已存在。
                    </small>
                    <div className="team-row">
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          void task(async () =>
                            download(
                              await (await import('@shared/exchange')).workbook(data),
                              '工作室排期-' + meta.today + '.xlsx'
                            )
                          )
                        }
                      >
                        导出 Excel
                      </button>
                      {!meta.cachedAt && (
                        <label className="btn">
                          选择工作簿
                          <input
                            hidden
                            type="file"
                            accept=".xlsx"
                            disabled={busy}
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              e.target.value = ''
                              stage([])
                              if (f)
                                void task(async () =>
                                  stage(
                                    await (
                                      await import('@shared/exchange')
                                    ).parseWorkbook(await f.arrayBuffer(), data)
                                  )
                                )
                            }}
                          />
                        </label>
                      )}
                    </div>
                    {drafts.length > 0 && (
                      <>
                        <div>
                          新增 {drafts.filter((d) => !d.id).length} 个，更新{' '}
                          {drafts.filter((d) => d.id).length} 个，排期共{' '}
                          {drafts.reduce((n, d) => n + d.allocations.length, 0)} 条
                        </div>
                        <small>
                          {drafts
                            .map((d) => d.name + ' · ' + d.allocations.length + ' 条')
                            .join('，')
                            .slice(0, 500)}
                        </small>
                        <button
                          className="btn btn-primary"
                          disabled={busy}
                          onClick={() => {
                            if (confirm('确认导入所列项目？排期表中未保留的分配也将移除。'))
                              void task(async () => {
                                await run({ kind: 'batch', projects: drafts })
                                stage([])
                                await refresh()
                                message('已导入工作簿')
                              })
                          }}
                        >
                          确认导入
                        </button>
                      </>
                    )}
                  </div>
                  <div className="sp-box sp-stack">
                    <strong>人员排期图</strong>
                    <small>全部成员，按自然日展示。PDF 按 31 天和 18 行分页。</small>
                    <div className="team-row">
                      <input
                        className="input"
                        type="date"
                        value={from}
                        onChange={(e) => start(e.target.value)}
                      />
                      至
                      <input className="input" type="date" value={to} onChange={(e) => end(e.target.value)} />
                    </div>
                    <div className="team-row">
                      {(['png', 'pdf'] as const).map((f) => (
                        <button
                          key={f}
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            void task(async () =>
                              download(
                                await renderSchedule(data, from, to, f),
                                '人员排期-' + from + '-' + to + '.' + f
                              )
                            )
                          }
                        >
                          {f === 'png' ? '导出 PNG 长图' : '导出 PDF'}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="panel-footer">
              <small>
                {busy ? '正在处理…' : meta.cachedAt ? '离线快照' : member ? '团队工作区' : '本机工作区'}
              </small>
              <button className="btn" disabled={busy} onClick={() => show('')}>
                完成
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
const colors = ['#1767cb', '#8b51c7', '#0b8471', '#d36222', '#bb3666', '#347496']
