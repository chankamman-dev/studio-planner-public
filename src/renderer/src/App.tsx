import { MarkerProvider } from './components/TimelineMarkers'
import { useWorkspaceNavigation } from './utils/navigation'
import { ProjectInteractions } from './components/ProjectInteractions'
import type { EditorIntent } from './utils/projectActions'
import { rememberOrigin } from './utils/motion'
import { CalendarBrand, Pai } from './components/Pai'
import { WorkTools } from './components/WorkTools'
import { Profile } from './utils/preferences'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarRange,
  Focus,
  Minimize2,
  FolderKanban,
  GanttChart,
  Info,
  KanbanSquare,
  Plus,
  Network,
  RotateCcw,
  Settings,
  Users
} from 'lucide-react'
import { insights } from '@shared/insights'
import { FirstTip, Practice, Start } from './components/Guide'
import { AssistantPanel } from './components/AssistantPanel'
import type {
  AppSettings,
  Project,
  SavePersonPayload,
  SaveProjectPayload,
  WorkspaceSnapshot
} from '@shared/types'
import { TeamModal } from './components/TeamModal'
import { ConfirmDialog } from './components/ConfirmDialog'
import { KanbanBoardView } from './components/KanbanBoardView'
import { PersonManagerModal } from './components/PersonManagerModal'
import { ProjectEditorDrawer } from './components/ProjectEditorDrawer'
import { ProjectGanttView } from './components/ProjectGanttView'
import { ProjectListView } from './components/ProjectListView'
import { SettingsModal } from './components/SettingsModal'
import { TimelineView } from './components/TimelineView'
import { useSlidingIndicator } from './utils/useSlidingIndicator'

interface EditorState {
  open: boolean
  editingProject: Project | null
  initialOwnerId?: string
  initialStartDate?: string
  initialEndDate?: string
  intent?: EditorIntent
}

interface ToastState {
  id: number
  message: string
  isError?: boolean
  undoable?: boolean
}

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null)
  const [teamOpen, setTeamOpen] = useState(false)
  const [joinDirect, setJoinDirect] = useState(false)
  const [offline, setOffline] = useState('')
  const [retrying, setRetrying] = useState(false)
  const current = useRef<WorkspaceSnapshot | null>(null)
  const sequence = useRef(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const nav = useWorkspaceNavigation(snapshot ? snapshot.meta.profile || 'local' : undefined)
  const { activeTab, change: setActiveTab } = nav
  const [jump, setJump] = useState<{ date: string; markerProject?: string }>()
  const [filterPersonId, setFilterPersonId] = useState('')
  const [filterProjectId, setFilterProjectId] = useState('')

  const [peopleModalOpen, setPeopleModalOpen] = useState(false)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [tool, companion] = useState<'' | 'guide' | 'ai'>('')
  const [agent, setAgent] = useState(false)
  const [pendingDeleteProject, setPendingDeleteProject] = useState<Project | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const [editor, setEditor] = useState<EditorState>({
    open: false,
    editingProject: null
  })

  const [toast, setToast] = useState<ToastState | null>(null)
  const [holdToast, hold] = useState(false)
  const toastCount = useRef(0)
  const navSlider = useSlidingIndicator(snapshot && !loadError ? activeTab : null)

  const showToast = useCallback((message: string, isError = false, undoable?: boolean) => {
    hold(false)
    setToast({ id: ++toastCount.current, message, isError, undoable })
  }, [])

  useEffect(() => {
    if (!toast || holdToast) return
    const timer = setTimeout(() => setToast(null), toast.undoable ? 5200 : 3200)
    return () => clearTimeout(timer)
  }, [toast, holdToast])

  const refreshSnapshot = useCallback(async (poll = false) => {
    const seq = ++sequence.current
    try {
      const res = await window.studioApi.getSnapshot(poll ? current.current?.meta.revision : undefined)
      if (seq !== sequence.current) return
      if (!res.ok) throw new Error(res.error || '读取排期失败')
      if (res.data) {
        if (!current.current) {
          const scope = 'studio.' + (res.data.meta.profile || 'local')
          const person = localStorage.getItem(scope + '.filterPersonId')
          const project = localStorage.getItem(scope + '.filterProjectId')
          if (person && res.data.people.some((p) => p.id === person)) setFilterPersonId(person)
          if (project && res.data.projects.some((p) => p.id === project)) setFilterProjectId(project)
        }
        current.current = res.data
        setSnapshot(res.data)
      }
      setLoadError(null)
      setOffline('')
    } catch (err) {
      if (seq !== sequence.current) return
      const message = err instanceof Error ? err.message : '无法连接桌面数据服务'
      if (current.current) setOffline(message)
      else setLoadError(message)
    }
  }, [])

  useEffect(() => {
    void refreshSnapshot()
  }, [refreshSnapshot])
  const mode = snapshot?.meta.mode || 'local'
  const member = mode === 'member'
  useEffect(() => {
    if (mode === 'local' || snapshot?.meta.cachedAt) return
    const unsubscribe = window.studioApi.subscribe((event) => {
      if (event.type === 'changed' || event.type === 'lost') void refreshSnapshot(true)
    })
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      await refreshSnapshot(true)
      if (!stopped) timer = setTimeout(check, 12000)
    }
    timer = setTimeout(check, 12000)
    return () => {
      stopped = true
      clearTimeout(timer)
      unsubscribe()
    }
  }, [mode, snapshot?.meta.cachedAt, refreshSnapshot])

  const switchTeam = (next: 'member' | 'host' | 'local') => {
    companion('')
    if (next === 'member') setAgent(false)
    if (next !== 'host') setTeamOpen(false)
    setFilterPersonId('')
    setJump(undefined)
    setFilterProjectId('')
    setEditor({ open: false, editingProject: null })
    setOffline('')
    setToast(null)
    setSnapshot(null)
    current.current = null
    setLoadError(null)
    void refreshSnapshot()
  }

  useEffect(() => {
    if (!snapshot) return
    if (filterPersonId && !snapshot.people.some((p) => p.id === filterPersonId)) {
      setFilterPersonId('')
    }
    if (filterProjectId && !snapshot.projects.some((p) => p.id === filterProjectId)) {
      setFilterProjectId('')
    }
  }, [snapshot, filterPersonId, filterProjectId])

  const overloadCount = useMemo(
    () => (snapshot?.settings.showOverload ? insights(snapshot).overload.length : 0),
    [snapshot]
  )

  async function retryConnection() {
    setRetrying(true)
    try {
      if (snapshot?.meta.cachedAt) {
        const r = await window.studioApi.team({ action: 'resume' })
        if (!r.ok) return showToast(r.error || '主机仍不可用，继续显示快照', true)
        switchTeam('member')
        showToast('已重新连接工作区')
      } else await refreshSnapshot()
    } finally {
      setRetrying(false)
    }
  }

  const handleSavePerson = async (payload: SavePersonPayload): Promise<boolean> => {
    const res = await window.studioApi.savePerson(payload)
    if (!res.ok) {
      showToast(res.error ?? '保存人员失败', true)
      return false
    }
    await refreshSnapshot()
    showToast(payload.id ? '已更新成员信息' : `已新增成员「${payload.name.trim()}」`)
    return true
  }

  const handleDeletePerson = async (personId: string): Promise<boolean> => {
    const res = await window.studioApi.deletePerson(personId)
    if (!res.ok) {
      showToast(res.error ?? '删除人员失败', true)
      return false
    }
    await refreshSnapshot()
    showToast('已删除成员')
    return true
  }

  const handleSaveProject = async (payload: SaveProjectPayload): Promise<{ ok: boolean; error?: string }> => {
    const res = await window.studioApi.saveProject(payload)
    if (!res.ok) {
      showToast(res.error ?? '保存项目失败', true)
      return { ok: false, error: res.error }
    }
    await refreshSnapshot()
    showToast(payload.id ? `已保存项目「${payload.name.trim()}」` : `已新建项目「${payload.name.trim()}」`)
    return { ok: true }
  }

  const handleDirectSaveProject = async (
    payload: SaveProjectPayload,
    undoPrevious: SaveProjectPayload | null,
    successMsg: string
  ): Promise<void> => {
    if (snapshot?.meta.cachedAt) return
    const res = await window.studioApi.saveProject(payload)
    if (!res.ok) {
      showToast(res.error ?? '更新项目失败', true)
      return
    }
    await refreshSnapshot()
    showToast(successMsg, false, !!undoPrevious && !!res.data)
  }

  const handleUndo = async () => {
    setToast(null)
    const res = await window.studioApi.work({ kind: 'undo' })
    if (!res.ok) return showToast(res.error || '撤销失败', true)
    await refreshSnapshot()
    showToast('已撤销上次操作')
  }

  const batch = async (projects: SaveProjectPayload[]) => {
    const res = await window.studioApi.work({ kind: 'batch', projects })
    if (!res.ok) {
      showToast(res.error || '批量更新失败', true)
      return false
    }
    await refreshSnapshot()
    showToast('已更新 ' + projects.length + ' 个项目')
    return true
  }

  const handleDeleteProject = async (project: Project): Promise<boolean> => {
    const res = await window.studioApi.deleteProject(project.id, project.updatedAt)
    if (!res.ok) {
      showToast(res.error ?? '删除项目失败', true)
      return false
    }
    await refreshSnapshot()
    showToast(`已删除项目「${project.name}」`)
    return true
  }

  const handleSaveSettings = async (settings: AppSettings): Promise<boolean> => {
    const res = await window.studioApi.saveSettings(settings)
    if (!res.ok) {
      showToast(res.error ?? '保存设置失败', true)
      return false
    }
    await refreshSnapshot()
    showToast('已保存排期设置')
    return true
  }

  const handleLoadDemo = async (): Promise<boolean> => {
    const res = await window.studioApi.loadDemoData()
    if (!res.ok || !res.data) {
      showToast(res.error ?? '导入示例数据失败', true)
      return false
    }
    await refreshSnapshot()
    showToast('已导入示例数据（3 位成员、4 个项目）')
    return true
  }

  const openCreateProject = (initialOwnerId?: string, initialStartDate?: string, initialEndDate?: string) => {
    if (snapshot?.meta.cachedAt) {
      showToast('离线排期仅供查看', true)
      return
    }
    if (member && !snapshot?.people.length) {
      showToast('请先联系管理员添加设计师', true)
      return
    }
    if (!snapshot || snapshot.people.length === 0) {
      showToast('请先新增至少一位团队成员，再新建项目', true)
      setPeopleModalOpen(true)
      return
    }
    setEditor({
      open: true,
      editingProject: null,
      initialOwnerId,
      initialStartDate,
      initialEndDate: initialEndDate ?? initialStartDate,
      intent: undefined
    })
  }

  const openEditProject = (project: Project, intent?: EditorIntent) => {
    nav.mark(project.id)
    setEditor({
      open: true,
      editingProject: project,
      intent
    })
  }

  function filterTimeline(projectId: string, personId: string) {
    const prefix = 'studio.' + (snapshot?.meta.profile || 'local') + '.'
    localStorage.setItem(prefix + 'filterProjectId', projectId)
    localStorage.setItem(prefix + 'filterPersonId', personId)
    setFilterPersonId(personId)
    setFilterProjectId(projectId)
  }
  function locate(projectId: string, personId: string, date?: string, marker = false) {
    if (!snapshot) return
    filterTimeline(projectId, personId)
    const entries = projectId
      ? snapshot.allocations
          .filter((a) => a.projectId === projectId)
          .map((a) => a.date)
          .sort()
      : []
    nav.mark(projectId)
    setJump({
      markerProject: marker ? projectId : undefined,
      date: date || entries.find((d) => d >= snapshot.meta.today) || entries.at(-1) || snapshot.meta.today
    })
    setActiveTab('timeline')
  }
  const teamModal = teamOpen && (
    <TeamModal
      joinDirect={joinDirect}
      onClose={() => {
        setJoinDirect(false)
        setTeamOpen(false)
      }}
      onSwitch={(next, message) => {
        setJoinDirect(false)
        switchTeam(next)
        if (message) showToast(message)
      }}
    />
  )
  if (loadError) {
    return (
      <div className="empty-state" style={{ height: '100%' }}>
        <Pai size={64} mood="quiet" />
        <div className="empty-state-title">数据加载失败</div>
        <p className="empty-state-desc">{loadError}</p>
        <button type="button" className="btn btn-primary" onClick={() => void refreshSnapshot()}>
          重试加载
        </button>
        <button className="btn" onClick={() => setTeamOpen(true)}>
          管理协作连接
        </button>
        {teamModal}
      </div>
    )
  }

  if (!snapshot) {
    return (
      <div className="empty-state" style={{ height: '100%' }}>
        <Pai size={64} mood="loading" />
        <div className="empty-state-desc">正在加载工作区…</div>
      </div>
    )
  }

  const canLoadDemo = snapshot.people.length === 0 && snapshot.projects.length === 0

  return (
    <div
      className="app-shell"
      data-focus={nav.focused}
      onPointerDownCapture={(event) => {
        if (!editor.open) rememberOrigin(event.target)
      }}
      onKeyDownCapture={(event) => {
        if (!editor.open && event.key === 'Enter') rememberOrigin(event.target)
      }}
    >
      <header className="topbar">
        <div className="topbar-left">
          <CalendarBrand
            today={snapshot.meta.today}
            mood={toast?.isError || offline ? 'quiet' : toast ? 'happy' : 'idle'}
          />
          <nav
            ref={navSlider.containerRef as React.RefObject<HTMLElement>}
            className="nav-tabs has-slider"
            aria-label="主视图切换"
          >
            {navSlider.indicator.ready && (
              <span
                className="sliding-thumb"
                style={{
                  transform: `translate3d(${navSlider.indicator.left}px, ${navSlider.indicator.top}px, 0)`,
                  width: navSlider.indicator.width,
                  height: navSlider.indicator.height
                }}
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              className={`nav-tab ${activeTab === 'timeline' ? 'active' : ''}`}
              aria-pressed={activeTab === 'timeline'}
              title="看谁有空，拖动项目安排日期"
              onClick={() => setActiveTab('timeline')}
            >
              <CalendarRange size={15} />
              人员时间轴
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'gantt' ? 'active' : ''}`}
              aria-pressed={activeTab === 'gantt'}
              title="对照项目周期和送审节点"
              onClick={() => setActiveTab('gantt')}
            >
              <GanttChart size={15} />
              项目甘特
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'kanban' ? 'active' : ''}`}
              aria-pressed={activeTab === 'kanban'}
              title="拖动卡片更新进度"
              onClick={() => setActiveTab('kanban')}
            >
              <KanbanSquare size={15} />
              进度看板
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'projects' ? 'active' : ''}`}
              aria-pressed={activeTab === 'projects'}
              title="查找项目，点名称编辑资料"
              onClick={() => setActiveTab('projects')}
            >
              <FolderKanban size={15} />
              项目库
            </button>
          </nav>
        </div>

        <div className="topbar-actions">
          {!!snapshot.people.length && (
            <button
              className="btn workspace-focus"
              type="button"
              aria-keyshortcuts="F8"
              title={nav.focused ? '退出专注模式 (F8 或 Esc)' : '专注模式 (F8)'}
              aria-label={nav.focused ? '退出专注模式' : '专注模式'}
              aria-pressed={nav.focused}
              onClick={nav.focus}
            >
              {nav.focused ? (
                <>
                  <Minimize2 size={15} />
                  <span>退出专注</span>
                </>
              ) : (
                <Focus size={16} />
              )}
            </button>
          )}
          <button
            type="button"
            data-team-control=""
            className={'btn ' + (offline ? 'team-offline' : mode !== 'local' ? 'team-online' : '')}
            onClick={() => setTeamOpen(true)}
            title="局域网协作与成员邀请"
          >
            <Network size={15} />
            {offline ? '连接中断' : member ? '团队协作' : mode === 'host' ? '共享中' : '协作'}
          </button>
          {!member && (
            <button
              type="button"
              className="btn compact-action"
              title="人员管理"
              aria-label="人员管理"
              onClick={() => setPeopleModalOpen(true)}
            >
              <Users size={15} />
              <span>人员管理</span>
            </button>
          )}
          <button
            type="button"
            className="btn compact-action"
            aria-label={member ? '关于' : '设置'}
            onClick={() => setSettingsModalOpen(true)}
            title={member ? '外观与动效、关于 Studio Planner' : '排期规则、数据与备份、外观与动效、关于'}
          >
            {member ? <Info size={15} /> : <Settings size={15} />}
            <span>{member ? '关于' : '设置'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-launch=""
            disabled={!!snapshot.meta.cachedAt}
            onClick={() => openCreateProject()}
          >
            <Plus size={15} />
            新建项目
          </button>
        </div>
      </header>

      {teamModal}
      {offline && (
        <div role="alert" className="team-notice">
          {offline} · 请保留未保存的内容，恢复后再提交。
          <button disabled={retrying} onClick={retryConnection}>
            {retrying ? '连接中…' : '立即重试'}
          </button>
        </div>
      )}
      <Profile.Provider value={snapshot.meta.profile || 'local'}>
        <WorkTools
          commands={{
            focused: nav.focused,
            focus: nav.focus,
            change: setActiveTab,
            create: () => openCreateProject(),
            add: () => setPeopleModalOpen(true),
            settings: () => setSettingsModalOpen(true),
            locate
          }}
          key={snapshot.meta.profile || mode}
          data={snapshot}
          paused={teamOpen || !!tool || peopleModalOpen || settingsModalOpen}
          guide={() => companion('guide')}
          ai={() => companion('ai')}
          agent={agent}
          overload={overloadCount}
          view={activeTab}
          editing={editor.open ? editor.editingProject?.id || 'new' : undefined}
          onOpen={(p) => openEditProject(p)}
          refresh={refreshSnapshot}
          message={showToast}
          team={() => setTeamOpen(true)}
        />
        {snapshot.meta.cachedAt && (
          <div className="team-notice">
            离线只读 · {new Date(snapshot.meta.cachedAt).toLocaleString()} 的排期快照 · 图片需联网查看
            <button disabled={retrying} onClick={retryConnection}>
              {retrying ? '连接中…' : '重新连接'}
            </button>
          </div>
        )}
        <MarkerProvider
          projects={snapshot.projects}
          enabled={!!snapshot.meta.timelineTools}
          readOnly={!!snapshot.meta.cachedAt}
          jump={(projectId, date) => locate(projectId, '', date, true)}
          save={async (cmd) => {
            const res = await window.studioApi.work(cmd)
            await refreshSnapshot()
            if (!res.ok) throw Error(res.error || '标记未保存')
            showToast(cmd.date + (cmd.value ? ' · 已保存项目标记' : ' · 已删除项目标记'), false, true)
          }}
        >
          <main className="main-content">
            <div
              key={activeTab}
              className="view-stage"
              ref={nav.stage}
              data-direction={nav.direction}
              onScrollCapture={nav.remember}
            >
              {activeTab === 'timeline' && !snapshot.people.length && (
                <Start
                  member={member}
                  local={mode === 'local'}
                  people={() => setPeopleModalOpen(true)}
                  team={() => {
                    setJoinDirect(true)
                    setTeamOpen(true)
                  }}
                  guide={() => companion('guide')}
                />
              )}
              {activeTab === 'timeline' &&
                snapshot.people.length > 0 &&
                !snapshot.allocations.length &&
                !snapshot.meta.cachedAt && (
                  <FirstTip
                    key={snapshot.meta.profile || mode}
                    empty={!snapshot.projects.length}
                    create={() => openCreateProject()}
                    guide={() => companion('guide')}
                  />
                )}
              {activeTab === 'timeline' && snapshot.people.length > 0 && (
                <TimelineView
                  memory={nav.memory}
                  notify={showToast}
                  readOnly={!!snapshot.meta.cachedAt}
                  people={snapshot.people}
                  projects={snapshot.projects}
                  allocations={snapshot.allocations}
                  settings={snapshot.settings}
                  today={snapshot.meta.today}
                  filterPersonId={filterPersonId}
                  filterProjectId={filterProjectId}
                  jump={jump}
                  onJump={() => setJump(undefined)}
                  onFilterPersonChange={(id) => filterTimeline(filterProjectId, id)}
                  onFilterProjectChange={(id) => filterTimeline(id, filterPersonId)}
                  onClearFilters={() => filterTimeline('', '')}
                  onOpenProject={(proj) => openEditProject(proj)}
                  onQuickCreateRange={(personId, start, end) => openCreateProject(personId, start, end)}
                  onBatch={batch}
                  onDirectSaveProject={handleDirectSaveProject}
                />
              )}
              {activeTab === 'gantt' && (
                <ProjectGanttView
                  memory={nav.memory}
                  people={snapshot.people}
                  projects={snapshot.projects}
                  allocations={snapshot.allocations}
                  settings={snapshot.settings}
                  today={snapshot.meta.today}
                  onOpenProject={(proj) => openEditProject(proj)}
                />
              )}
              {activeTab === 'kanban' && (
                <KanbanBoardView
                  readOnly={!!snapshot.meta.cachedAt}
                  today={snapshot.meta.today}
                  people={snapshot.people}
                  projects={snapshot.projects}
                  allocations={snapshot.allocations}
                  onOpenProject={(proj) => openEditProject(proj)}
                  onChangeProjectStatus={(payload, undo, msg) => handleDirectSaveProject(payload, undo, msg)}
                />
              )}
              {activeTab === 'projects' && (
                <ProjectListView
                  readOnly={!!snapshot.meta.cachedAt}
                  people={snapshot.people}
                  projects={snapshot.projects}
                  allocations={snapshot.allocations}
                  onCreateProject={() => openCreateProject()}
                  onEditProject={(proj) => openEditProject(proj)}
                  onDeleteProject={(proj) => setPendingDeleteProject(proj)}
                />
              )}
            </div>
          </main>
          <ProjectInteractions
            key={'actions-' + activeTab}
            data={snapshot}
            open={openEditProject}
            locate={locate}
            create={(personId, date) => openCreateProject(personId, date, date)}
            save={handleDirectSaveProject}
          />
        </MarkerProvider>
        {tool === 'guide' && (
          <Practice
            close={() => companion('')}
            label={
              snapshot.meta.cachedAt
                ? '返回工作区'
                : !snapshot.people.length
                  ? member
                    ? '返回工作区'
                    : '添加成员'
                  : !snapshot.projects.length
                    ? '新建项目'
                    : '回到时间轴'
            }
            start={() => {
              companion('')
              setActiveTab('timeline')
              if (snapshot.meta.cachedAt) return
              if (!snapshot.people.length) {
                if (!member) setPeopleModalOpen(true)
              } else if (!snapshot.projects.length) openCreateProject()
            }}
          />
        )}
        {tool === 'ai' && (
          <AssistantPanel
            data={snapshot}
            status={setAgent}
            close={() => companion('')}
            open={(p) => {
              companion('')
              openEditProject(p)
            }}
          />
        )}
      </Profile.Provider>

      {editor.open && (
        <ProjectEditorDrawer
          readOnly={!!snapshot.meta.cachedAt}
          editingProject={editor.editingProject}
          initialOwnerId={editor.initialOwnerId}
          initialStartDate={editor.initialStartDate}
          initialEndDate={editor.initialEndDate}
          intent={editor.intent}
          today={snapshot.meta.today}
          people={snapshot.people}
          projects={snapshot.projects}
          allocations={snapshot.allocations}
          settings={snapshot.settings}
          onSave={handleSaveProject}
          onDelete={handleDeleteProject}
          onClose={() => setEditor({ open: false, editingProject: null })}
        />
      )}

      {peopleModalOpen && (
        <PersonManagerModal
          people={snapshot.people}
          projects={snapshot.projects}
          defaultDailyCapacityMinutes={snapshot.settings.defaultDailyCapacityMinutes}
          onSavePerson={handleSavePerson}
          onDeletePerson={handleDeletePerson}
          onClose={() => setPeopleModalOpen(false)}
        />
      )}

      {settingsModalOpen && (
        <SettingsModal
          settings={snapshot.settings}
          dbPath={snapshot.meta.dbPath}
          attachmentsDir={snapshot.meta.attachmentsDir}
          appVersion={snapshot.meta.appVersion}
          canLoadDemo={canLoadDemo && mode === 'local'}
          mode={mode}
          onRefresh={refreshSnapshot}
          onSaveSettings={handleSaveSettings}
          onLoadDemo={handleLoadDemo}
          onClose={() => setSettingsModalOpen(false)}
        />
      )}

      {pendingDeleteProject && (
        <ConfirmDialog
          title="确认删除项目"
          description={
            <p style={{ margin: 0 }}>
              确定要删除项目「<strong>{pendingDeleteProject.name}</strong>
              」吗？项目和排期将从列表移除，历史版本与原图保留以供恢复。
            </p>
          }
          confirmLabel="确认删除"
          danger
          busy={deleteBusy}
          onConfirm={async () => {
            setDeleteBusy(true)
            await handleDeleteProject(pendingDeleteProject)
            setDeleteBusy(false)
            setPendingDeleteProject(null)
          }}
          onCancel={() => setPendingDeleteProject(null)}
        />
      )}

      {toast && (
        <div
          className={`toast-banner ${toast.isError ? 'error' : ''}`}
          key={toast.id}
          role={toast.isError ? 'alert' : 'status'}
          onPointerEnter={() => hold(true)}
          onPointerLeave={() => hold(false)}
          onFocus={() => hold(true)}
          onBlur={() => hold(false)}
        >
          <Pai size={28} mood={toast.isError ? 'quiet' : 'happy'} />
          <span>{toast.message}</span>
          {toast.undoable && (
            <button type="button" className="toast-undo-btn" onClick={() => void handleUndo()}>
              <RotateCcw size={11} style={{ verticalAlign: -1, marginRight: 3 }} />
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default App
