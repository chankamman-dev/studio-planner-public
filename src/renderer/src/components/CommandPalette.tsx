import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CalendarRange,
  ChevronRight,
  ClipboardList,
  CornerDownLeft,
  FileDown,
  Focus,
  FolderKanban,
  GanttChart,
  KanbanSquare,
  Plus,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
  type LucideIcon
} from 'lucide-react'
import type { Project, WorkspaceSnapshot } from '@shared/types'
import { formatShortMonthDay } from '@shared/dateUtils'
import { commandIndex } from '../utils/commands'
import { daysLabel } from '../utils/effort'
import { Pai } from './Pai'

export type ViewId = 'timeline' | 'gantt' | 'kanban' | 'projects'
export interface Commands {
  create: () => void
  add: () => void
  settings: () => void
  change: (view: ViewId) => void
  focus: () => void
  focused: boolean
  locate: (id: string, person: string, date?: string) => void
}
type Props = {
  data: WorkspaceSnapshot
  commands: Commands
  open: (p: Project) => void
  editors: (id: string) => string
  close: () => void
  exports: () => void
}
type Option = {
  title: string
  meta?: string
  note?: string
  keywords?: string
  color?: string
  icon: LucideIcon
  run: () => void
}
type Page = '搜索' | '本周交付' | '超负荷成员' | '快捷操作'

export function CommandPalette({ data, commands, open, editors, close, exports }: Props) {
  const [query, search] = useState('')
  const [page, setPage] = useState<Page>('搜索')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { indexed, due, risks, monday, sunday } = useMemo(() => commandIndex(data), [data])
  const key = query.trim().toLowerCase()
  const tokens = key.split(/\s+/)
  const contains = (text: string) => tokens.every((t) => text.toLowerCase().includes(t))
  function go(target: Page) {
    search('')
    setPage(target)
    setActive(0)
    input.current?.focus()
  }
  const run = (act: () => void) => () => {
    close()
    act()
  }
  const actions: Option[] = [
    ...(!data.meta.cachedAt
      ? [{ title: '新建项目', icon: Plus, keywords: '创建 添加 项目', run: run(commands.create) }]
      : []),
    {
      title: '本周交付',
      icon: CalendarCheck,
      keywords: '到期 截止 周 排期',
      note: due.length + ' 项',
      run: () => go('本周交付')
    },
    {
      title: '查看超负荷成员',
      icon: AlertTriangle,
      keywords: '冲突 风险 过载',
      note: risks.length + ' 人',
      run: () => go('超负荷成员')
    },
    {
      title: commands.focused ? '退出专注模式' : '进入专注模式',
      icon: Focus,
      keywords: '专心 收起 侧栏 视图 F8',
      note: 'F8',
      run: run(commands.focus)
    },
    ...(data.meta.mode !== 'member' && !data.meta.cachedAt
      ? [{ title: '添加成员', icon: UserPlus, keywords: '新建 人员管理 设计师', run: run(commands.add) }]
      : []),
    {
      title: '切换到人员时间轴',
      icon: CalendarRange,
      keywords: '日历 排期',
      run: run(() => commands.change('timeline'))
    },
    {
      title: '切换到项目甘特',
      icon: GanttChart,
      keywords: '视图 进度',
      run: run(() => commands.change('gantt'))
    },
    {
      title: '切换到进度看板',
      icon: KanbanSquare,
      keywords: '视图 阶段',
      run: run(() => commands.change('kanban'))
    },
    {
      title: '切换到项目库',
      icon: FolderKanban,
      keywords: '视图 列表',
      run: run(() => commands.change('projects'))
    },
    { title: '导入与导出', icon: FileDown, keywords: 'Excel PNG PDF 备份', run: exports },
    { title: '打开设置', icon: Settings, keywords: '外观 颜色 动效 关于 主题', run: run(commands.settings) }
  ]
  const projectOptions: Option[] = (page === '本周交付' ? due : indexed)
    .filter((t) => contains(t.keywords))
    .map(({ p, owner }) => ({
      title: p.name,
      icon: ClipboardList,
      color: p.color,
      meta: [p.code || p.ip, p.status, owner].filter(Boolean).join(' · '),
      note: editors(p.id) || p.deadlineDate || p.endDate || '待排',
      run: () => open(p)
    }))
  const riskOptions: Option[] = risks
    .filter((r) => contains(r.person.name))
    .map((r) => ({
      title: r.person.name,
      icon: Users,
      meta: r.first.date + ' 超出 ' + daysLabel(r.first.over),
      note: r.count + ' 天',
      run: run(() => commands.locate('', r.person.id, r.first.date))
    }))
  const projectGroup = { label: projectOptions.length + ' 个项目', items: projectOptions }
  const actionGroup = {
    label: '快捷操作',
    items: actions.filter((a) => contains(a.title + ' ' + (a.keywords || '')))
  }
  const groups: { label: string; items: Option[] }[] =
    page === '本周交付'
      ? [projectGroup]
      : page === '超负荷成员'
        ? [{ label: riskOptions.length + ' 位成员 · 选择后定位到冲突日期', items: riskOptions }]
        : page === '快捷操作'
          ? [actionGroup]
          : key
            ? [actionGroup, projectGroup]
            : [
                {
                  label: '常用操作',
                  items: [
                    ...actions.slice(0, data.meta.cachedAt ? 3 : 4),
                    { title: '全部快捷操作', icon: ChevronRight, run: () => go('快捷操作') }
                  ]
                },
                projectGroup
              ]
  const options = groups.flatMap((g) => g.items)
  const cursor = Math.max(0, Math.min(active, options.length - 1))
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
    if (cursor === 0 && list.current) list.current.scrollTop = 0
  }, [cursor, page, query])
  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape' && page !== '搜索') {
      e.stopPropagation()
      go('搜索')
      return
    }
    if (e.key === 'Backspace' && !query && page !== '搜索') {
      e.preventDefault()
      go('搜索')
      return
    }
    if (!options.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      options[cursor].run()
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((cursor + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
    }
  }
  let row = 0
  return (
    <div className="commands">
      <div className="command-input">
        {page === '搜索' ? (
          <Search size={20} />
        ) : (
          <button aria-label="返回搜索" onClick={() => go('搜索')}>
            <ArrowLeft size={17} />
            {page}
          </button>
        )}
        <input
          ref={input}
          className="input"
          role="combobox"
          aria-label="搜索项目或操作"
          aria-expanded="true"
          aria-controls="command-options"
          aria-activedescendant={options.length ? 'result-' + cursor : undefined}
          placeholder={page === '搜索' ? '搜索项目、成员、款式，或输入操作…' : '在结果中查找…'}
          autoFocus
          value={query}
          onChange={(e) => {
            search(e.target.value)
            setActive(0)
          }}
          onKeyDown={keys}
        />
        {query && (
          <button aria-label="清空搜索" onClick={() => go(page)}>
            <X size={16} />
          </button>
        )}
      </div>
      {page === '本周交付' && (
        <small className="command-period">
          {formatShortMonthDay(monday)} – {formatShortMonthDay(sunday)} ·
          按项目截止日期排序，已完成和暂停的项目已隐藏
        </small>
      )}
      <div id="command-options" role="listbox" ref={list}>
        {groups.map(
          (g) =>
            g.items.length > 0 && (
              <div className="command-group" key={g.label} role="group" aria-label={g.label}>
                <small>{g.label}</small>
                {g.items.map((item) => {
                  const index = row++,
                    Icon = item.icon
                  return (
                    <button
                      key={index}
                      type="button"
                      role="option"
                      id={'result-' + index}
                      tabIndex={-1}
                      aria-selected={index === cursor}
                      onPointerMove={() => setActive(index)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={item.run}
                    >
                      <i style={item.color ? { color: item.color } : undefined}>
                        <Icon size={16} />
                      </i>
                      <span>
                        <strong>{item.title}</strong>
                        {item.meta && <small>{item.meta}</small>}
                      </span>
                      <span className="command-note">{item.note}</span>
                      {index === cursor && <CornerDownLeft size={14} />}
                    </button>
                  )
                })}
              </div>
            )
        )}
        {!options.length && (
          <div className="empty-state">
            <Pai mood={key ? 'looking' : 'happy'} size={52} />
            <b>{key ? '没有找到匹配项' : page === '本周交付' ? '本周没有待交付项目' : '没有超负荷成员'}</b>
            <button className="btn" onClick={() => go(key ? page : '搜索')}>
              {key ? '清空搜索' : '返回搜索'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
