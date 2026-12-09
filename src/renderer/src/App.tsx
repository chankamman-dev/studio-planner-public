import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarRange,
  FolderKanban,
  GanttChart,
  KanbanSquare,
  Plus,
  RotateCcw,
  Settings,
  Users
} from 'lucide-react'
import { computePersonDaySummary } from '@shared/scheduler'
import type {
  AppSettings,
  Project,
  SavePersonPayload,
  SaveProjectPayload,
  WorkspaceSnapshot
} from '@shared/types'
import { ConfirmDialog } from './components/ConfirmDialog'
import { KanbanBoardView } from './components/KanbanBoardView'
import { PersonManagerModal } from './components/PersonManagerModal'
import { ProjectEditorDrawer } from './components/ProjectEditorDrawer'
import { ProjectGanttView } from './components/ProjectGanttView'
import { ProjectListView } from './components/ProjectListView'
import { SettingsModal } from './components/SettingsModal'
import { TimelineView } from './components/TimelineView'
import { useSlidingIndicator } from './utils/useSlidingIndicator'

type ActiveTab = 'timeline' | 'gantt' | 'kanban' | 'projects'

interface EditorState {
  open: boolean
  editingProject: Project | null
  initialOwnerId?: string
  initialStartDate?: string
  initialEndDate?: string
  focusDate?: string | null
}

interface ToastState {
  message: string
  isError?: boolean
  undoPayload?: SaveProjectPayload | null
}

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<ActiveTab>('timeline')
  const [filterPersonId, setFilterPersonId] = useState('')
  const [filterProjectId, setFilterProjectId] = useState('')

  const [peopleModalOpen, setPeopleModalOpen] = useState(false)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [demoBusy, setDemoBusy] = useState(false)
  const [pendingDeleteProject, setPendingDeleteProject] = useState<Project | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const [editor, setEditor] = useState<EditorState>({
    open: false,
    editingProject: null
  })

  const [toast, setToast] = useState<ToastState | null>(null)
  const navSlider = useSlidingIndicator(activeTab)

  const showToast = useCallback(
    (message: string, isError = false, undoPayload?: SaveProjectPayload | null) => {
      setToast({ message, isError, undoPayload })
    },
    []
  )

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.undoPayload ? 5200 : 3200)
    return () => clearTimeout(timer)
  }, [toast])

  const refreshSnapshot = useCallback(async () => {
    try {
      const res = await window.studioApi.getSnapshot()
      if (!res.ok || !res.data) {
        setLoadError(res.error ?? '读取本机数据失败')
        return
      }
      setSnapshot(res.data)
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '无法连接桌面数据服务')
    }
  }, [])

  useEffect(() => {
    void refreshSnapshot()
  }, [refreshSnapshot])

  useEffect(() => {
    if (!snapshot) return
    if (filterPersonId && !snapshot.people.some((p) => p.id === filterPersonId)) {
      setFilterPersonId('')
    }
    if (filterProjectId && !snapshot.projects.some((p) => p.id === filterProjectId)) {
      setFilterProjectId('')
    }
  }, [snapshot, filterPersonId, filterProjectId])

  // Global quick KPI counts for top bar
  const topStats = useMemo(() => {
    if (!snapshot) return { scheduledCount: 0, backlogCount: 0, overloadAlerts: 0 }
    const projWithAllocs = new Set(snapshot.allocations.map((a) => a.projectId))
    const scheduledCount = snapshot.projects.filter((p) => projWithAllocs.has(p.id)).length
    const backlogCount = snapshot.projects.length - scheduledCount

    const projectsById = new Map(snapshot.projects.map((p) => [p.id, p]))
    const peopleById = new Map(snapshot.people.map((p) => [p.id, p]))
    const checkedKeys = new Set<string>()
    let overloadAlerts = 0
    for (const a of snapshot.allocations) {
      const k = `${a.personId}|${a.date}`
      if (checkedKeys.has(k)) continue
      checkedKeys.add(k)
      const person = peopleById.get(a.personId)
      if (!person) continue
      const summary = computePersonDaySummary({
        person,
        date: a.date,
        workdays: snapshot.settings.workdays,
        allocations: snapshot.allocations,
        projectsById
      })
      if (summary.status === 'overload' || summary.status === 'non_workday_conflict') {
        overloadAlerts += 1
      }
    }
    return { scheduledCount, backlogCount, overloadAlerts }
  }, [snapshot])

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

  const handleSaveProject = async (
    payload: SaveProjectPayload
  ): Promise<{ ok: boolean; error?: string }> => {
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
    const res = await window.studioApi.saveProject(payload)
    if (!res.ok) {
      showToast(res.error ?? '拖拽排期保存失败', true)
      return
    }
    await refreshSnapshot()
    showToast(successMsg, false, undoPrevious)
  }

  const handleUndo = async () => {
    const undoPayload = toast?.undoPayload
    if (!undoPayload) return
    setToast(null)
    const res = await window.studioApi.saveProject(undoPayload)
    if (!res.ok) {
      showToast(res.error ?? '撤销失败', true)
      return
    }
    await refreshSnapshot()
    showToast('已撤销上一次拖拽排期')
  }

  const handleDeleteProject = async (project: Project): Promise<boolean> => {
    const res = await window.studioApi.deleteProject(project.id)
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
    setDemoBusy(true)
    const res = await window.studioApi.loadDemoData()
    setDemoBusy(false)
    if (!res.ok || !res.data) {
      showToast(res.error ?? '导入示例数据失败', true)
      return false
    }
    setSnapshot(res.data)
    showToast('已导入示例数据（3 位成员、4 个项目）')
    return true
  }

  const openCreateProject = (
    initialOwnerId?: string,
    initialStartDate?: string,
    initialEndDate?: string
  ) => {
    if (!snapshot || snapshot.people.length === 0) {
      showToast('请先新增至少一位团队成员，再新建项目', true)
      setPeopleModalOpen(true)
      return
    }
    setEditor({
      open: true,
      editingProject: null,
      initialOwnerId,
      initialStartDate: initialStartDate ?? snapshot.meta.today,
      initialEndDate: initialEndDate ?? initialStartDate ?? snapshot.meta.today,
      focusDate: null
    })
  }

  const openEditProject = (project: Project, focusDate?: string) => {
    setEditor({
      open: true,
      editingProject: project,
      focusDate: focusDate ?? null
    })
  }

  if (loadError) {
    return (
      <div className="empty-state" style={{ height: '100%' }}>
        <div className="empty-state-title">数据加载失败</div>
        <p className="empty-state-desc">{loadError}</p>
        <button type="button" className="btn btn-primary" onClick={() => void refreshSnapshot()}>
          重试加载
        </button>
      </div>
    )
  }

  if (!snapshot) {
    return (
      <div className="empty-state" style={{ height: '100%' }}>
        <div className="empty-state-desc">正在加载本地 SQLite 排期数据...</div>
      </div>
    )
  }

  const canLoadDemo = snapshot.people.length === 0 && snapshot.projects.length === 0

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <div className="brand-mark">SP</div>
            <div>
              <div className="brand-title">Studio Planner</div>
              <div className="brand-sub">团队项目排期工作室</div>
            </div>
          </div>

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
              onClick={() => setActiveTab('timeline')}
            >
              <CalendarRange size={15} />
              人员时间轴
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'gantt' ? 'active' : ''}`}
              onClick={() => setActiveTab('gantt')}
            >
              <GanttChart size={15} />
              项目甘特
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'kanban' ? 'active' : ''}`}
              onClick={() => setActiveTab('kanban')}
            >
              <KanbanSquare size={15} />
              进度看板
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'projects' ? 'active' : ''}`}
              onClick={() => setActiveTab('projects')}
            >
              <FolderKanban size={15} />
              项目库
              <span className="count-pill tabular">{snapshot.projects.length}</span>
            </button>
          </nav>

          <div className="topbar-stats tabular">
            <span className="stat-chip">已排 {topStats.scheduledCount}</span>
            <span className="stat-chip">待排 {topStats.backlogCount}</span>
            {snapshot.settings.showOverload && topStats.overloadAlerts > 0 && (
              <span className="stat-chip danger">
                <AlertTriangle size={12} />
                超负荷 {topStats.overloadAlerts} 处
              </span>
            )}
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openCreateProject()}
          >
            <Plus size={15} />
            新建项目
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setPeopleModalOpen(true)}
          >
            <Users size={15} />
            人员管理
            <span className="count-pill tabular">{snapshot.people.length}</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setSettingsModalOpen(true)}
            title="工作日与数据设置"
          >
            <Settings size={15} />
            设置
          </button>
        </div>
      </header>

      <main className="main-content">
        <div key={activeTab} className="view-stage">
        {activeTab === 'timeline' && (
          <TimelineView
            people={snapshot.people}
            projects={snapshot.projects}
            allocations={snapshot.allocations}
            settings={snapshot.settings}
            today={snapshot.meta.today}
            filterPersonId={filterPersonId}
            filterProjectId={filterProjectId}
            onFilterPersonChange={setFilterPersonId}
            onFilterProjectChange={setFilterProjectId}
            onOpenProject={(proj, date) => openEditProject(proj, date)}
            onQuickCreateRange={(personId, start, end) =>
              openCreateProject(personId, start, end)
            }
            onDirectSaveProject={handleDirectSaveProject}
            onOpenPeopleModal={() => setPeopleModalOpen(true)}
            onLoadDemo={() => void handleLoadDemo()}
            demoBusy={demoBusy}
          />
        )}
        {activeTab === 'gantt' && (
          <ProjectGanttView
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
            people={snapshot.people}
            projects={snapshot.projects}
            allocations={snapshot.allocations}
            onOpenProject={(proj) => openEditProject(proj)}
            onChangeProjectStatus={(payload, undo, msg) =>
              handleDirectSaveProject(payload, undo, msg)
            }
          />
        )}
        {activeTab === 'projects' && (
          <ProjectListView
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

      {editor.open && (
        <ProjectEditorDrawer
          editingProject={editor.editingProject}
          initialOwnerId={editor.initialOwnerId}
          initialStartDate={editor.initialStartDate}
          initialEndDate={editor.initialEndDate}
          focusDate={editor.focusDate}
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
          canLoadDemo={canLoadDemo}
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
              确定要删除项目「<strong>{pendingDeleteProject.name}</strong>」吗？该项目及其关联的全部每日分配与图片附件将被一并删除。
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
        <div className={`toast-banner ${toast.isError ? 'error' : ''}`} role="status">
          <span>{toast.message}</span>
          {toast.undoPayload && (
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
