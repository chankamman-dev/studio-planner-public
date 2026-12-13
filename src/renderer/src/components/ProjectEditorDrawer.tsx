import { Pai } from './Pai'
import { ClipboardList, Users, Images, Flag, ArrowRight, Check } from 'lucide-react'
import { effortDays, effortMinutes } from '../utils/effort'
import { Figures } from './Figures'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ImagePlus, Plus, Trash2, UserPlus, X } from 'lucide-react'
import { isValidHexColor, pickStableColor, PROJECT_COLOR_PALETTE } from '@shared/colors'
import { formatShortMonthDay, getWeekdayLabel, isValidDateStr } from '@shared/dateUtils'
import { evaluateProjectFeasibility, parseSkuCount } from '@shared/feasibility'
import { formatHours, formatHoursWithUnit, hoursToMinutes, validateProjectDraft } from '@shared/scheduler'
import { scheduleNewStage } from '@shared/timeline'
import {
  Allocation,
  AppSettings,
  Person,
  Project,
  PROJECT_GRADE_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  ProjectImage,
  ProjectMilestone,
  SaveProjectPayload,
  SKU_HOURS_PRESETS,
  STAGE_NOTE_PRESETS
} from '@shared/types'
import { getThumbnailUrl } from '../utils/projectMeta'
import { ConfirmDialog } from './ConfirmDialog'
import { ImageLightbox } from './ImageLightbox'

type EditorPage = 'basic' | 'team' | 'media' | 'details'

interface ProjectEditorDrawerProps {
  readOnly?: boolean
  editingProject: Project | null
  initialOwnerId?: string
  initialStartDate?: string
  initialEndDate?: string
  focusDate?: string | null
  today: string
  people: Person[]
  projects: Project[]
  allocations: Allocation[]
  settings: AppSettings
  onSave: (payload: SaveProjectPayload) => Promise<{ ok: boolean; error?: string }>
  onDelete: (project: Project) => Promise<boolean>
  onClose: () => void
}

interface DraftRow {
  personId: string
  date: string
  minutes: number
  note: string
  tentative: boolean
}

const stageKey = (r: DraftRow) => JSON.stringify([r.personId, r.note, r.tentative])

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取图片文件失败'))
    reader.readAsDataURL(file)
  })
}

export const ProjectEditorDrawer: React.FC<ProjectEditorDrawerProps> = ({
  editingProject,
  readOnly,
  initialOwnerId,
  initialStartDate,
  initialEndDate,
  focusDate,
  today,
  people,
  projects,
  allocations,
  settings,
  onSave,
  onDelete,
  onClose
}) => {
  const defaultOwnerId = editingProject?.ownerId ?? initialOwnerId ?? people[0]?.id ?? ''
  const defaultStart = editingProject ? editingProject.startDate : (initialStartDate ?? today)
  const defaultEnd = editingProject ? editingProject.endDate : (initialEndDate ?? initialStartDate ?? today)

  const [name, setName] = useState(editingProject?.name ?? '')
  const [ownerId, setOwnerId] = useState(defaultOwnerId)
  const [plannedHoursText, setPlannedHoursText] = useState(() => {
    if (editingProject) {
      return editingProject.plannedMinutes > 0 ? formatHours(editingProject.plannedMinutes) : ''
    }
    return ''
  })
  const [startDate, setStartDate] = useState(defaultStart)
  const [endDate, setEndDate] = useState(defaultEnd)
  const [deadlineDate, setDeadlineDate] = useState(editingProject?.deadlineDate ?? '')
  const [skuCountText, setSkuCountText] = useState(() => {
    if (!editingProject) return ''
    const c = editingProject.skuCount || parseSkuCount(editingProject.sku)
    return c > 0 ? String(c) : ''
  })
  const [hoursPerSkuText, setHoursPerSkuText] = useState(() =>
    editingProject && editingProject.hoursPerSku > 0 ? String(editingProject.hoursPerSku) : ''
  )
  const [milestones, setMilestones] = useState<ProjectMilestone[]>(editingProject?.milestones ?? [])
  const [newMilestoneLabel, setNewMilestoneLabel] = useState('')
  const [newMilestoneDate, setNewMilestoneDate] = useState(defaultEnd || today)

  const [color, setColor] = useState(editingProject?.color ?? pickStableColor(projects.length))
  const [notes, setNotes] = useState(editingProject?.notes ?? '')

  // Rich studio metadata
  const [code, setCode] = useState(editingProject?.code ?? '')
  const [status, setStatus] = useState(editingProject?.status ?? '建模中')
  const [grade, setGrade] = useState(editingProject?.grade ?? '')
  const [ip, setIp] = useState(editingProject?.ip ?? '')
  const [sku, setSku] = useState(editingProject?.sku ?? '')
  const [projectType, setProjectType] = useState(editingProject?.projectType ?? '')
  const [priority, setPriority] = useState(editingProject?.priority ?? '')
  const [launchMonth, setLaunchMonth] = useState(editingProject?.launchMonth ?? '')
  const [redWaxDate, setRedWaxDate] = useState(editingProject?.redWaxDate ?? '')
  const [cargoDate, setCargoDate] = useState(editingProject?.cargoDate ?? '')
  const [illustrator, setIllustrator] = useState(editingProject?.illustrator ?? '')
  const [projectManager, setProjectManager] = useState(editingProject?.projectManager ?? '')
  const [licensor, setLicensor] = useState(editingProject?.licensor ?? '')
  const [modelGroup, setModelGroup] = useState(editingProject?.modelGroup ?? '')

  const [page, setPage] = useState<EditorPage>(focusDate ? 'team' : 'basic')
  const [discard, setDiscard] = useState(false)

  // Offline image attachments
  const [items, setItems] = useState(editingProject?.items ?? [])
  const [images, setImages] = useState<ProjectImage[]>(editingProject?.images ?? [])
  const [imgDragOver, setImgDragOver] = useState(false)
  const stale =
    editingProject && projects.find((p) => p.id === editingProject.id)?.updatedAt !== editingProject.updatedAt
  const [copiedDraft, setCopiedDraft] = useState(false)
  const [imgBusy, setImgBusy] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  // Multi-person daily allocations draft
  const [rows, setRows] = useState<DraftRow[]>(() => {
    if (!editingProject) return []
    return allocations
      .filter((a) => a.projectId === editingProject.id)
      .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.personId.localeCompare(b.personId)))
      .map((a) => ({
        personId: a.personId,
        date: a.date,
        minutes: a.minutes,
        note: a.note ?? '',
        tentative: Boolean(a.tentative)
      }))
  })

  // Quick Add Collaborator form inside「参与成员与分工」card
  const [showAddCollab, setShowAddCollab] = useState<boolean>(false)
  const [collabPersonId, setCollabPersonId] = useState(defaultOwnerId)
  const [days, setDays] = useState('')
  const [adjusting, setAdjusting] = useState('')
  const [collabStartDate, setCollabStartDate] = useState<string>(defaultStart || today)
  const [collabNote, setCollabNote] = useState<string>('')
  const [collabTentative, setCollabTentative] = useState<boolean>(false)
  const [collabNotice, setCollabNotice] = useState<string | null>(null)

  const [submitError, setSubmitError] = useState<string | null>(null)
  const [showSaveConfirm, setShowSaveConfirm] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const cancelEdit = useCallback(() => {
    if (busy || imgBusy) return
    for (const img of images) {
      if (!editingProject?.images.some((saved) => saved.filename === img.filename)) {
        void window.studioApi.deleteImage(img.filename)
      }
    }
    onClose()
  }, [busy, imgBusy, images, editingProject, onClose])

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  const handleSaveImageFiles = useCallback(async (files: File[]) => {
    const imgFiles = files.filter((f) => f.type.startsWith('image/'))
    if (imgFiles.length === 0) return
    setImgBusy(true)
    setSubmitError(null)
    try {
      const added: ProjectImage[] = []
      for (const file of imgFiles.slice(0, 6)) {
        const dataUrl = await fileToDataUrl(file)
        const res = await window.studioApi.saveImageDataUrl(dataUrl, file.name || '粘贴截图.png')
        if (res.ok && res.data) {
          added.push(res.data)
        } else {
          setSubmitError(res.error ?? '保存图片失败')
        }
      }
      if (added.length > 0) {
        setImages((prev) => [...prev, ...added])
        setPage('media')
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '导入图片失败')
    } finally {
      setImgBusy(false)
    }
  }, [])

  useEffect(() => {
    if (readOnly || discard || showSaveConfirm || showDeleteConfirm) return
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      const files: File[] = []
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile()
          if (f) files.push(f)
        }
      }
      if (files.length > 0) {
        e.preventDefault()
        void handleSaveImageFiles(files)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [handleSaveImageFiles, readOnly, discard, showSaveConfirm, showDeleteConfirm])

  // Auto-recompute planned hours when user edits SKU count or hours-per-SKU
  const applySkuFormula = (nextSkuStr: string, nextHoursStr: string) => {
    setSkuCountText(nextSkuStr)
    setHoursPerSkuText(nextHoursStr)
    const cnt = Number(nextSkuStr)
    const hps = Number(nextHoursStr)
    if (Number.isFinite(cnt) && cnt > 0 && Number.isFinite(hps) && hps > 0) {
      const total = Math.round(cnt * hps * 2) / 2
      setPlannedHoursText(String(total))
      setSubmitError(null)
    }
  }

  const owner = useMemo(() => peopleById.get(ownerId), [peopleById, ownerId])
  const previousOwner = useMemo(
    () => (editingProject ? peopleById.get(editingProject.ownerId) : undefined),
    [editingProject, peopleById]
  )

  const stages = useMemo(() => {
    const groups = new Map<string, DraftRow[]>()
    for (const row of rows) {
      const key = stageKey(row)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(row)
    }
    return Array.from(groups, ([key, entries]) => ({
      key,
      first: entries[0],
      last: entries[entries.length - 1],
      minutes: entries.reduce((sum, r) => sum + r.minutes, 0)
    }))
  }, [rows])

  const skuCountNum = Math.max(0, Math.floor(Number(skuCountText) || 0))
  const hoursPerSkuNum = Math.max(0, Number(hoursPerSkuText) || 0)

  const parsedDraft = useMemo(() => {
    const parseErrors: string[] = []
    const plannedTrimmed = plannedHoursText.trim()
    let plannedMinutes = 0
    if (plannedTrimmed !== '') {
      const mins = hoursToMinutes(Number(plannedTrimmed))
      if (mins === null || mins <= 0) {
        parseErrors.push('计划总工时必须大于 0，且为 0.5 小时的整数倍')
      } else {
        plannedMinutes = mins
      }
    }

    const payload: SaveProjectPayload = {
      id: editingProject?.id,
      expectedUpdatedAt: editingProject?.updatedAt,
      name,
      ownerId,
      plannedMinutes,
      startDate,
      endDate,
      color: isValidHexColor(color) ? color : PROJECT_COLOR_PALETTE[0],
      notes,
      code,
      status,
      grade,
      ip,
      sku,
      skuCount: skuCountNum,
      hoursPerSku: hoursPerSkuNum,
      deadlineDate,
      milestones,
      projectType,
      priority,
      launchMonth,
      redWaxDate,
      cargoDate,
      illustrator,
      projectManager,
      licensor,
      modelGroup,
      items,
      images,
      allocations: rows
    }

    const validation = validateProjectDraft({
      payload,
      people,
      existingProjects: projects,
      existingAllocations: allocations,
      workdays: settings.workdays
    })

    const combinedErrors = Array.from(new Set([...parseErrors, ...validation.blockingErrors]))

    return {
      payload,
      validation,
      blockingErrors: combinedErrors,
      canSave: combinedErrors.length === 0
    }
  }, [
    editingProject,
    name,
    ownerId,
    plannedHoursText,
    startDate,
    endDate,
    color,
    notes,
    code,
    status,
    grade,
    ip,
    sku,
    skuCountNum,
    hoursPerSkuNum,
    deadlineDate,
    milestones,
    projectType,
    priority,
    launchMonth,
    redWaxDate,
    cargoDate,
    illustrator,
    projectManager,
    licensor,
    modelGroup,
    items,
    images,
    rows,
    people,
    projects,
    allocations,
    settings.workdays
  ])

  const feasibility = useMemo(() => {
    return evaluateProjectFeasibility({
      plannedMinutes: parsedDraft.payload.plannedMinutes,
      skuCount: skuCountNum,
      hoursPerSku: hoursPerSkuNum,
      startDate,
      deadlineDate,
      allocations: parsedDraft.payload.allocations,
      ownerDailyCapacityMinutes: owner?.dailyCapacityMinutes ?? 480,
      workdays: settings.workdays,
      today
    })
  }, [
    parsedDraft.payload.plannedMinutes,
    parsedDraft.payload.allocations,
    skuCountNum,
    hoursPerSkuNum,
    startDate,
    deadlineDate,
    owner,
    settings.workdays,
    today
  ])

  const assignee = peopleById.get(collabPersonId)
  const capacity = assignee?.dailyCapacityMinutes || 480
  const beginAssignment = (stage?: (typeof stages)[number]) => {
    const assigned = new Set(rows.map((r) => r.personId))
    const candidate =
      stage?.first.personId ??
      (!assigned.has(ownerId)
        ? ownerId
        : (people.find((p) => !assigned.has(p.id) && !p.name.includes('待分配'))?.id ?? ownerId))
    const cap = peopleById.get(candidate)?.dailyCapacityMinutes || 480
    setAdjusting(stage?.key ?? '')
    setCollabPersonId(candidate)
    setDays(effortDays(stage?.minutes ?? (feasibility.unscheduledMinutes || cap), cap))
    setCollabStartDate(stage?.first.date || startDate || today)
    setCollabNote(stage?.first.note || '')
    setCollabTentative(stage?.first.tentative ?? false)
    setCollabNotice(null)
    setShowAddCollab(true)
  }

  const assignment = useMemo(() => {
    if (!showAddCollab || !assignee) return { error: '请选择成员' }
    if (!isValidDateStr(collabStartDate)) return { error: '请选择开始日期' }
    const target = effortMinutes(days, capacity)
    if (!target) return { error: '请填写有效的工作天数' }
    const original = stages.find((stage) => stage.key === adjusting)
    if (
      original &&
      original.first.personId === assignee.id &&
      original.first.date === collabStartDate &&
      original.minutes === target &&
      original.first.note === collabNote &&
      original.first.tentative === collabTentative
    ) {
      return {
        combined: rows,
        total: rows.reduce((sum, r) => sum + r.minutes, 0),
        first: original.first.date,
        last: original.last.date
      }
    }
    const kept = rows.filter((r) => stageKey(r) !== adjusting)
    try {
      const next = scheduleNewStage(
        assignee,
        collabStartDate,
        target,
        collabNote,
        kept,
        allocations.filter((a) => a.projectId !== editingProject?.id),
        settings.workdays,
        collabTentative
      ).map((a) => ({ ...a, personId: assignee.id, note: a.note ?? '', tentative: !!a.tentative }))
      const combined = [...kept, ...next].sort(
        (a, b) => a.date.localeCompare(b.date) || a.personId.localeCompare(b.personId)
      )
      const total = combined.reduce((sum, r) => sum + r.minutes, 0)
      return { combined, total, first: next[0].date, last: next[next.length - 1].date }
    } catch (error) {
      return { error: (error as Error).message }
    }
  }, [
    showAddCollab,
    assignee,
    collabStartDate,
    days,
    capacity,
    rows,
    adjusting,
    collabNote,
    stages,
    allocations,
    editingProject,
    settings.workdays,
    collabTentative
  ])

  const applyAssignment = () => {
    if (!assignment.combined || !assignee) return
    if (assignment.combined === rows) {
      setShowAddCollab(false)
      return
    }
    const { combined, total, last } = assignment
    setRows(combined)
    const firstDay = combined[0].date
    const lastDay = combined[combined.length - 1].date
    if (
      !startDate ||
      firstDay < startDate ||
      (!editingProject && !rows.length) ||
      rows[0]?.date === startDate
    )
      setStartDate(firstDay)
    if (
      !endDate ||
      endDate < lastDay ||
      (!editingProject && !rows.length) ||
      rows[rows.length - 1]?.date === endDate
    )
      setEndDate(lastDay)
    if (total > parsedDraft.payload.plannedMinutes) setPlannedHoursText(formatHours(total))
    setCollabNotice(
      assignee.name + ' 的分工已更新，预计 ' + formatShortMonthDay(last) + ' 完成。保存项目后生效。'
    )
    setShowAddCollab(false)
  }

  const handleAddMilestone = () => {
    const label = newMilestoneLabel.trim()
    if (!label || !isValidDateStr(newMilestoneDate)) return
    setMilestones((prev) =>
      [...prev, { id: `ms-${Date.now()}`, label, date: newMilestoneDate }].sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : 0
      )
    )
    setNewMilestoneLabel('')
  }

  const handlePickImages = async () => {
    setImgBusy(true)
    setSubmitError(null)
    const res = await window.studioApi.pickImages()
    setImgBusy(false)
    if (!res.ok) {
      setSubmitError(res.error ?? '选择图片失败')
      return
    }
    if (res.data && res.data.length > 0) {
      setImages((prev) => [...prev, ...res.data!])
    }
  }

  const handleRemoveImage = (img: ProjectImage) => {
    setItems((list) =>
      list.map((s) => ({
        ...s,
        images: s.images.filter((id) => id !== img.id),
        rounds: s.rounds.map((r) => ({ ...r, images: r.images.filter((id) => id !== img.id) }))
      }))
    )
    setImages((prev) => prev.filter((i) => i.id !== img.id))
    const wasPersisted = editingProject?.images.some((i) => i.filename === img.filename)
    if (!wasPersisted) {
      void window.studioApi.deleteImage(img.filename)
    }
  }

  const executeSave = async () => {
    setBusy(true)
    setSubmitError(null)
    const res = await onSave(parsedDraft.payload)
    setBusy(false)
    setShowSaveConfirm(false)
    if (!res.ok) {
      setSubmitError(res.error ?? '保存失败，请检查输入后重试')
      return
    }
    onClose()
  }

  const handleSaveClick = () => {
    setSubmitError(null)
    if (!parsedDraft.canSave) {
      setSubmitError(parsedDraft.blockingErrors[0] ?? '存在校验错误，请先修正')
      return
    }
    if (parsedDraft.validation.conflicts.length > 0 || parsedDraft.validation.ownerChanged) {
      setShowSaveConfirm(true)
      return
    }
    void executeSave()
  }

  const handleConfirmDelete = async () => {
    if (!editingProject) return
    setBusy(true)
    const ok = await onDelete(editingProject)
    setBusy(false)
    setShowDeleteConfirm(false)
    if (ok) onClose()
  }

  const scheduledMins = parsedDraft.validation.scheduledMinutes
  const plannedMins = parsedDraft.payload.plannedMinutes
  const isOverPlanned = plannedMins > 0 && scheduledMins > plannedMins
  const unscheduledMins = Math.max(0, plannedMins - scheduledMins)

  const snapshot = JSON.stringify([parsedDraft.payload, plannedHoursText, skuCountText, hoursPerSkuText])
  const initial = useRef(snapshot)
  const dirty = initial.current !== snapshot || !!newMilestoneLabel.trim() || showAddCollab
  const requestClose = () => {
    if (busy || imgBusy) return
    if (dirty && !readOnly) setDiscard(true)
    else cancelEdit()
  }

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || lightboxIndex !== null || showSaveConfirm || showDeleteConfirm) return
      if (discard) setDiscard(false)
      else requestClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  })

  const error = parsedDraft.blockingErrors[0]
  const problemPage = error?.includes('日期') || error?.includes('起止范围') ? 'team' : 'basic'
  const full = plannedMins > 0 && scheduledMins === plannedMins
  const pages = [
    [
      'basic',
      ClipboardList,
      '基本信息',
      editingProject
        ? '修改项目名称、负责人和工时预算。'
        : '填好名称、确认负责人就能保存，排期可以以后再安排。'
    ],
    ['team', Users, '排期分工', '选成员、定开始日期、填工作天数。小拍会避开休息日，按可用产能排期。'],
    ['media', Images, '款式与送审', '粘贴参考图，记录每一款的进度和送审反馈。'],
    ['details', Flag, '节点与资料', '标记重要交付日期，补充项目编码、IP 和研发资料。']
  ] as const
  const counts = {
    basic: 0,
    team: new Set(rows.map((r) => r.personId)).size,
    media: items.length,
    details: milestones.length
  }
  const [, , title, hint] = pages.find(([key]) => key === page)!
  const go = setPage
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = dialog.current!
    const previous = document.activeElement
    if (!root.contains(previous)) root.querySelector<HTMLElement>('[aria-current=page]')?.focus()
    return () => {
      if (previous instanceof HTMLElement && !root.contains(previous)) previous.focus()
    }
  }, [])
  const shortcuts = (event: React.KeyboardEvent) => {
    const root = dialog.current!
    if (event.key === 'Tab' && lightboxIndex === null) {
      const panel = root.querySelector('.modal') || root
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:enabled,input:enabled,select:enabled,textarea:enabled,summary'
        )
      ).filter((el) => el.getClientRects().length > 0)
      const last = controls[controls.length - 1]
      if (
        controls.length &&
        (!panel.contains(document.activeElement) ||
          document.activeElement === (event.shiftKey ? controls[0] : last))
      ) {
        event.preventDefault()
        ;(event.shiftKey ? last : controls[0]).focus()
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      if (!discard && !showSaveConfirm && !showDeleteConfirm && lightboxIndex === null)
        root.querySelector<HTMLButtonElement>('.panel-footer .btn-primary')?.click()
    }
  }

  return (
    <div
      ref={dialog}
      onKeyDown={shortcuts}
      className="overlay overlay-center project-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div
        className="drawer project-editor"
        role="dialog"
        aria-modal="true"
        aria-label={editingProject ? '编辑项目' : '新建项目'}
      >
        <header className="project-head">
          <Pai key={String(full)} size={33} mood={full ? 'happy' : 'looking'} />
          <b>{editingProject ? '编辑项目' : '新建项目'}</b>
          {name.trim() && (
            <>
              <i style={{ background: color }} />
              <strong title={name}>{name}</strong>
            </>
          )}
          <button
            className="btn btn-icon btn-ghost"
            aria-label="关闭"
            title="关闭 (Esc)"
            onClick={requestClose}
          >
            <X size={17} />
          </button>
        </header>
        <div className="project-layout">
          <nav className="project-rail" aria-label="编辑内容">
            {pages.map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                aria-current={page === key ? 'page' : undefined}
                data-page={key}
                onClick={() => go(key)}
              >
                <Icon size={17} />
                {label}
                {counts[key] > 0 && <small>{counts[key]}</small>}
              </button>
            ))}
            <div className="project-budget">
              <span>工时安排</span>
              <b>
                {formatHoursWithUnit(scheduledMins)}{' '}
                <small>/ {plannedMins ? formatHoursWithUnit(plannedMins) : '待定'}</small>
              </b>
              <div>
                <i
                  style={{
                    width: Math.min(100, (scheduledMins / (plannedMins || 1)) * 100) + '%',
                    background: isOverPlanned ? '#dc4052' : full ? '#11ad89' : color
                  }}
                />
              </div>
              {full ? (
                <span>
                  <Check size={14} /> 已排满
                </span>
              ) : isOverPlanned ? (
                '已超出预算'
              ) : unscheduledMins ? (
                '待安排 ' + formatHoursWithUnit(unscheduledMins)
              ) : (
                '尚未估时'
              )}
            </div>
          </nav>
          <div className="project-content">
            <div className="project-heading" key={page}>
              <div className="project-art" aria-hidden="true">
                <i />
                <i />
                <i />
              </div>
              <h3>{title}</h3>
              <span>{hint}</span>
            </div>
            <div className="panel-body" data-readonly={readOnly || undefined}>
              <section hidden={page !== 'basic'}>
                <div className="drawer-identity-block">
                  <div className="field">
                    <div className="drawer-name-head">
                      <label className="field-label">项目名称 *</label>
                      <div className="color-swatches" aria-label="排期条配色">
                        {PROJECT_COLOR_PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`color-swatch ${color.toLowerCase() === hex.toLowerCase() ? 'selected' : ''}`}
                            style={{ background: hex }}
                            onClick={() => setColor(hex)}
                            title={`排期条颜色 ${hex}`}
                          />
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      className="input"
                      placeholder="例如，星际漫游系列盲盒"
                      aria-label="项目名称"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value)
                        setSubmitError(null)
                      }}
                      autoFocus={!editingProject}
                    />
                  </div>

                  <div className="form-grid-3">
                    <div className="field">
                      <label className="field-label">负责人 *</label>
                      <select
                        className="select select-sm"
                        value={ownerId}
                        onChange={(e) => setOwnerId(e.target.value)}
                      >
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label className="field-label">进度</label>
                      <select
                        className="select select-sm"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                      >
                        <option value="">未设置</option>
                        {PROJECT_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label className="field-label">等级</label>
                      <select
                        className="select select-sm"
                        value={grade}
                        onChange={(e) => setGrade(e.target.value)}
                      >
                        <option value="">未分级</option>
                        {PROJECT_GRADE_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g} 级
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="basic-pair">
                  <div className="field">
                    <label className="field-label">预计总工时（小时，可选）</label>
                    <input
                      type="number"
                      className="input input-sm tabular"
                      style={{ fontWeight: 600 }}
                      step="0.5"
                      min="0.5"
                      placeholder="待定"
                      value={plannedHoursText}
                      onChange={(e) => {
                        setPlannedHoursText(e.target.value)
                        setSubmitError(null)
                      }}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">截止日期</label>
                    <input
                      type="date"
                      className="input input-sm tabular"
                      value={deadlineDate}
                      onChange={(e) => setDeadlineDate(e.target.value)}
                    />
                  </div>
                </div>
                <details className="estimator">
                  <summary>
                    按款数估算工时 <span>款数 × 单款工时</span>
                    <ChevronDown size={15} />
                  </summary>
                  <div className="basic-pair">
                    <div className="field">
                      <label className="field-label">款数</label>
                      <input
                        type="number"
                        className="input input-sm tabular"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={skuCountText}
                        onChange={(e) => applySkuFormula(e.target.value, hoursPerSkuText)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">单款工时 (h)</label>
                      <input
                        type="number"
                        className="input input-sm tabular"
                        min="0"
                        step="0.5"
                        placeholder="40"
                        value={hoursPerSkuText}
                        onChange={(e) => applySkuFormula(skuCountText, e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="preset-chips">
                    {SKU_HOURS_PRESETS.map((preset) => {
                      const shortLabel = preset.label.split('/')[0]
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          className={`preset-chip ${Number(hoursPerSkuText) === preset.hours ? 'active' : ''}`}
                          onClick={() => applySkuFormula(skuCountText || '1', String(preset.hours))}
                          title={`${preset.label}：单款 ${preset.hours}h`}
                        >
                          {shortLabel} {preset.hours}h
                        </button>
                      )
                    })}
                  </div>
                </details>
                <div className="field">
                  <label className="field-label">备注</label>
                  <textarea
                    className="textarea"
                    placeholder="交付节点、拆件公差、送审修改意见等..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <div className="project-links">
                  <button className="btn" onClick={() => go('team')}>
                    <Users size={16} />
                    安排成员
                    <ArrowRight size={14} />
                  </button>
                  <button className="btn" onClick={() => go('media')}>
                    <Images size={16} />
                    添加参考图
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>

              <section hidden={page !== 'team'}>
                {showAddCollab ? (
                  <div className="participant-add-box">
                    <h4>{adjusting ? '调整分工' : '添加分工'}</h4>
                    <div className="form-grid-3">
                      <label className="field">
                        <span className="field-label">成员</span>
                        <select
                          className="select"
                          value={collabPersonId}
                          onChange={(e) => setCollabPersonId(e.target.value)}
                        >
                          {people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span className="field-label">开始日期</span>
                        <input
                          type="date"
                          className="input"
                          value={collabStartDate}
                          onChange={(e) => setCollabStartDate(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">预计工作天数</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="input"
                          value={days}
                          onChange={(e) => setDays(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="day-choices">
                      {[0.5, 1, 3, 5, 10].map((n) => (
                        <button
                          key={n}
                          className={'preset-chip ' + (Number(days) === n ? 'active' : '')}
                          onClick={() => setDays(String(n))}
                        >
                          {n} 天
                        </button>
                      ))}
                      {!adjusting && unscheduledMins > 0 && (
                        <button
                          className="preset-chip"
                          onClick={() => setDays(effortDays(unscheduledMins, capacity))}
                        >
                          安排全部剩余工作
                        </button>
                      )}
                    </div>
                    <div className="finish-preview" aria-live="polite">
                      <Pai size={38} mood={assignment.error ? 'quiet' : 'happy'} />
                      {assignment.combined ? (
                        <div>
                          <b>
                            {assignment.first} 至 {assignment.last}
                          </b>
                          <span>
                            {deadlineDate && assignment.last > deadlineDate ? '预计超过截止日期。' : ''}
                            {assignment.total > plannedMins
                              ? '项目总工时将更新为 ' + formatHoursWithUnit(assignment.total)
                              : '已计入其他项目占用的时间'}
                          </span>
                        </div>
                      ) : (
                        assignment.error
                      )}
                    </div>
                    <details
                      className="stage-options"
                      open={!!adjusting && !!(collabNote || collabTentative)}
                    >
                      <summary>阶段备注与预估占位（选填）</summary>
                      <div className="field">
                        <label className="field-label">阶段备注（选填）</label>
                        <input
                          type="text"
                          className="input input-sm"
                          placeholder="如：模型R1反馈修改..."
                          value={collabNote}
                          onChange={(e) => setCollabNote(e.target.value)}
                        />
                      </div>
                      <div className="preset-chips">
                        {STAGE_NOTE_PRESETS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className={`preset-chip ${collabNote === tag ? 'active' : ''}`}
                            onClick={() => setCollabNote(collabNote === tag ? '' : tag)}
                          >
                            {tag}
                          </button>
                        ))}
                      </div>

                      <label className="tentative-check-row">
                        <input
                          type="checkbox"
                          checked={collabTentative}
                          onChange={(e) => setCollabTentative(e.target.checked)}
                        />
                        <span>预估占位（灰显，如品牌方预计反馈）</span>
                      </label>
                    </details>
                    <div className="assignment-actions">
                      <button className="btn" onClick={() => setShowAddCollab(false)}>
                        取消分工编辑
                      </button>
                      <button
                        disabled={!assignment.combined}
                        className="btn btn-primary"
                        onClick={applyAssignment}
                      >
                        {adjusting ? '更新分工' : '确认分工'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="assignment-title">
                      <b>{counts.team ? counts.team + ' 人参与' : '还没有安排成员'}</b>
                      <button className="btn btn-primary" onClick={() => beginAssignment()}>
                        <UserPlus size={15} />
                        添加分工
                      </button>
                    </div>
                    {!stages.length && (
                      <div className="finish-preview">
                        <Pai size={42} mood="looking" />
                        先选负责人试试。也可以先保存项目，稍后在时间轴上拖动排期。
                      </div>
                    )}
                    {stages.map((stage) => {
                      const { first, last, key, minutes } = stage
                      const person = peopleById.get(first.personId)
                      return (
                        <div className="stage-card" key={key}>
                          <div className="stage-initial">{person?.name.slice(-1)}</div>
                          <div className="stage-info">
                            <b>
                              {person?.name}
                              {first.personId === ownerId && <small>主责</small>}{' '}
                              {first.tentative ? '预估 ' : ''}
                              {first.note}
                            </b>
                            <span>
                              {first.date} 至 {last.date} ·{' '}
                              {effortDays(minutes, person?.dailyCapacityMinutes || 480)} 人天
                            </span>
                          </div>
                          {first.personId !== ownerId && (
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => setOwnerId(first.personId)}
                            >
                              设为主责
                            </button>
                          )}
                          <button className="btn btn-sm adjust-stage" onClick={() => beginAssignment(stage)}>
                            调整
                          </button>
                          <button
                            className="btn btn-sm btn-ghost btn-danger"
                            onClick={() => {
                              setRows(rows.filter((r) => stageKey(r) !== key))
                              setCollabNotice(null)
                            }}
                          >
                            移除
                          </button>
                        </div>
                      )
                    })}
                    {collabNotice && <div className="alert alert-info">{collabNotice}</div>}
                    {feasibility.overdueWorkdays > 0 && (
                      <div className="alert alert-warn">
                        预计超过截止日期 {feasibility.overdueWorkdays} 个工作日，建议调整分工。
                      </div>
                    )}
                    <details className="estimator" open={problemPage === 'team'}>
                      <summary>
                        项目起止范围{' '}
                        <span>
                          {startDate || '待定'} 至 {endDate || '待定'}
                        </span>
                        <ChevronDown size={15} />
                      </summary>
                      <div className="basic-pair">
                        <div className="field">
                          <label className="field-label">开始日期</label>
                          <input
                            type="date"
                            className="input input-sm tabular"
                            value={startDate}
                            onChange={(e) => {
                              setStartDate(e.target.value)
                              setSubmitError(null)
                            }}
                          />
                        </div>
                        <div className="field">
                          <label className="field-label">结束日期</label>
                          <input
                            type="date"
                            className="input input-sm tabular"
                            value={endDate}
                            onChange={(e) => {
                              setEndDate(e.target.value)
                              setSubmitError(null)
                            }}
                          />
                        </div>
                      </div>
                    </details>
                  </>
                )}
                {parsedDraft.canSave && parsedDraft.validation.conflicts.length > 0 && (
                  <div className="alert alert-warn">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
                      <AlertTriangle size={14} />
                      存在 {parsedDraft.validation.conflicts.length} 条超负荷 / 非工作日冲突（可确认后保存）
                    </div>
                    {parsedDraft.validation.conflicts.slice(0, 6).map((c) => {
                      const pName = peopleById.get(c.personId)?.name ?? ''
                      return (
                        <div key={`${c.personId}|${c.date}`} className="tabular">
                          • {pName} · {c.date}（{getWeekdayLabel(c.date)}）：
                          {c.kind === 'non_workday_conflict'
                            ? `非工作日安排 ${formatHoursWithUnit(c.totalMinutes)}`
                            : `合计 ${formatHours(c.totalMinutes)} / ${formatHours(c.capacityMinutes)}h，超 ${formatHoursWithUnit(c.overMinutes)}`}
                        </div>
                      )
                    })}
                    {parsedDraft.validation.conflicts.length > 6 && (
                      <div>… 另有 {parsedDraft.validation.conflicts.length - 6} 条冲突</div>
                    )}
                  </div>
                )}
              </section>
              <section hidden={page !== 'media'}>
                <div
                  className={`drawer-section ${imgDragOver ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setImgDragOver(true)
                  }}
                  onDragLeave={() => setImgDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setImgDragOver(false)
                    if (!readOnly) void handleSaveImageFiles(Array.from(e.dataTransfer.files))
                  }}
                >
                  <div className="drawer-section-head">
                    <span className="drawer-section-title">
                      参考图
                      {images.length > 0 && <span className="count-pill tabular">{images.length}</span>}
                    </span>
                    <span className="field-hint">支持拖入或 Ctrl+V 粘贴</span>
                  </div>

                  <div className="image-grid" style={{ marginTop: 0 }}>
                    {images.map((img, idx) => (
                      <div
                        key={img.id}
                        className="image-tile"
                        onClick={() => setLightboxIndex(idx)}
                        title={`${img.originalName}（点击预览）`}
                      >
                        <img
                          src={getThumbnailUrl(img.filename)}
                          alt={img.originalName}
                          loading="lazy"
                          decoding="async"
                        />
                        {idx === 0 && <span className="image-tile-cover">封面</span>}
                        <button
                          type="button"
                          className="image-tile-del"
                          title="移除"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRemoveImage(img)
                          }}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="image-add-tile"
                      disabled={imgBusy}
                      onClick={() => void handlePickImages()}
                    >
                      <ImagePlus size={16} />
                      <span>{imgBusy ? '导入中' : '添加图片'}</span>
                    </button>
                  </div>
                </div>

                <Figures
                  items={items}
                  change={setItems}
                  images={images}
                  people={people}
                  today={today}
                  count={skuCountNum}
                  hours={hoursPerSkuNum}
                  preview={setLightboxIndex}
                  sync={(count, total) => {
                    setSkuCountText(String(count))
                    setHoursPerSkuText(String(total / count))
                    setPlannedHoursText(String(total))
                  }}
                />
              </section>
              <section hidden={page !== 'details'}>
                <div className="drawer-milestones-block">
                  <div className="drawer-section-head">
                    <span className="field-label">关键节点</span>
                    <div className="preset-chips">
                      {['R1送审', 'R2送审', '红蜡下放'].map((lbl) => (
                        <button
                          key={lbl}
                          type="button"
                          className={`preset-chip ${newMilestoneLabel === lbl ? 'active' : ''}`}
                          onClick={() => setNewMilestoneLabel(lbl)}
                        >
                          + {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  {milestones.length > 0 && (
                    <div className="milestone-chips">
                      {milestones.map((m) => (
                        <span key={m.id} className="milestone-chip tabular">
                          {m.label} · {m.date}
                          <button
                            type="button"
                            onClick={() => setMilestones((prev) => prev.filter((item) => item.id !== m.id))}
                            title="移除节点"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="drawer-milestone-form">
                    <input
                      type="text"
                      className="input input-sm"
                      style={{ flex: 1, minWidth: 0 }}
                      placeholder="节点名称（如 R1送审）"
                      value={newMilestoneLabel}
                      onChange={(e) => setNewMilestoneLabel(e.target.value)}
                    />
                    <input
                      type="date"
                      className="input input-sm tabular"
                      style={{ width: 136 }}
                      value={newMilestoneDate}
                      onChange={(e) => setNewMilestoneDate(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!newMilestoneLabel.trim() || !isValidDateStr(newMilestoneDate)}
                      onClick={handleAddMilestone}
                    >
                      添加
                    </button>
                  </div>
                </div>

                <h4>研发资料</h4>
                <div className="form-grid-3">
                  <div className="field">
                    <label className="field-label">项目编码</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">IP</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={ip}
                      onChange={(e) => setIp(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">SKU 规格</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={sku}
                      onChange={(e) => {
                        setSku(e.target.value)
                        const parsed = parseSkuCount(e.target.value)
                        if (parsed > 0) applySkuFormula(String(parsed), hoursPerSkuText)
                      }}
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field">
                    <label className="field-label">项目类型</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={projectType}
                      onChange={(e) => setProjectType(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">建模优先级</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">上市月份</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={launchMonth}
                      onChange={(e) => setLaunchMonth(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field">
                    <label className="field-label">红蜡下放</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={redWaxDate}
                      onChange={(e) => setRedWaxDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">大货到仓</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={cargoDate}
                      onChange={(e) => setCargoDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">授权方</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={licensor}
                      onChange={(e) => setLicensor(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field">
                    <label className="field-label">插画主责</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={illustrator}
                      onChange={(e) => setIllustrator(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">项目主责</label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={projectManager}
                      onChange={(e) => setProjectManager(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">模型组</label>
                    <input
                      type="text"
                      className="input input-sm"
                      placeholder="如 原型三组-淦民"
                      value={modelGroup}
                      onChange={(e) => setModelGroup(e.target.value)}
                    />
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
        {submitError && (
          <div role="alert" className="alert alert-danger">
            {submitError}
          </div>
        )}

        {stale && (
          <div className="team-notice" role="alert">
            项目已被他人修改或删除。请先保留草稿，再关闭并重新打开项目。
            <button
              className="btn btn-sm"
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(JSON.stringify(parsedDraft.payload, null, 2))
                  setCopiedDraft(true)
                } catch {
                  setSubmitError('无法复制，请手动保留所需内容')
                }
              }}
            >
              {copiedDraft ? '已复制文字' : '复制草稿文本'}
            </button>
          </div>
        )}
        <div className="panel-footer">
          <div>
            {editingProject && (
              <button
                type="button"
                className="btn btn-ghost btn-danger"
                disabled={readOnly || busy || !!stale}
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 size={14} />
                删除项目
              </button>
            )}
          </div>

          {showAddCollab && page !== 'team' ? (
            <button className="project-issue" onClick={() => go('team')}>
              请先确认或取消分工
            </button>
          ) : (
            error &&
            !readOnly && (
              <button className="project-issue" title={error} onClick={() => go(problemPage)}>
                <AlertTriangle size={14} />
                <span>{!name.trim() ? '请先填写项目名称' : error}</span>
                <ArrowRight size={13} />
              </button>
            )
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" disabled={busy || imgBusy} onClick={requestClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={readOnly || busy || imgBusy || !!stale || showAddCollab || !parsedDraft.canSave}
              onClick={handleSaveClick}
              aria-keyshortcuts="Control+s"
              title="保存项目 (Ctrl+S)"
            >
              {readOnly ? '离线只读' : busy ? '保存中...' : '保存项目'}
            </button>
          </div>
        </div>
      </div>

      {discard && (
        <ConfirmDialog
          title="放弃这次修改？"
          description="尚未保存的项目内容和新添加的图片将丢失。"
          danger
          confirmLabel="放弃修改"
          cancelLabel="继续编辑"
          onCancel={() => setDiscard(false)}
          onConfirm={cancelEdit}
        />
      )}

      {showSaveConfirm && (
        <ConfirmDialog
          title="确认保存排期变更"
          description={
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {parsedDraft.validation.ownerChanged && previousOwner && owner && (
                <div className="alert alert-info">
                  主负责人已从「<strong>{previousOwner.name}</strong>」变更为「<strong>{owner.name}</strong>
                  」。
                </div>
              )}
              {parsedDraft.validation.conflicts.length > 0 && (
                <div className="alert alert-warn">
                  <strong>存在 {parsedDraft.validation.conflicts.length} 条超负荷或非工作日冲突：</strong>
                  {parsedDraft.validation.conflicts.slice(0, 6).map((c) => {
                    const pName = peopleById.get(c.personId)?.name ?? ''
                    return (
                      <div key={`${c.personId}|${c.date}`} className="tabular">
                        • {pName} · {c.date}（{getWeekdayLabel(c.date)}）：
                        {c.kind === 'non_workday_conflict'
                          ? `非工作日安排 ${formatHoursWithUnit(c.totalMinutes)}`
                          : `${formatHours(c.totalMinutes)} / ${formatHours(c.capacityMinutes)}h（超 ${formatHoursWithUnit(c.overMinutes)}）`}
                      </div>
                    )
                  })}
                </div>
              )}
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>确认按当前内容保存吗？</p>
            </div>
          }
          confirmLabel="确认保存"
          cancelLabel="返回修改"
          busy={busy}
          onConfirm={() => void executeSave()}
          onCancel={() => setShowSaveConfirm(false)}
        />
      )}

      {showDeleteConfirm && editingProject && (
        <ConfirmDialog
          title="确认删除项目"
          description={
            <p style={{ margin: 0 }}>
              确定要删除项目「<strong>{editingProject.name}</strong>
              」吗？项目和排期将从列表移除，历史版本与原图保留以供恢复。
            </p>
          }
          confirmLabel="确认删除"
          danger
          busy={busy}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {lightboxIndex !== null && (
        <ImageLightbox
          images={images}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  )
}
