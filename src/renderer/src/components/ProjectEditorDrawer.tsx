import { Figures } from './Figures'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Minus,
  Plus,
  Trash2,
  UserPlus,
  X
} from 'lucide-react'
import { isValidHexColor, pickStableColor, PROJECT_COLOR_PALETTE } from '@shared/colors'
import {
  formatShortMonthDay,
  getWeekdayLabel,
  isDateInRange,
  isValidDateStr,
  isWorkday
} from '@shared/dateUtils'
import { evaluateProjectFeasibility, parseSkuCount } from '@shared/feasibility'
import {
  formatHours,
  formatHoursWithUnit,
  hoursToMinutes,
  validateProjectDraft
} from '@shared/scheduler'
import { scheduleNewStage } from '@shared/timeline'
import {
  Allocation,
  AppSettings,
  DraftAllocation,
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

interface ProjectEditorDrawerProps {
  readOnly?:boolean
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
  hoursText: string
  note: string
  tentative: boolean
}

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
  const defaultEnd = editingProject
    ? editingProject.endDate
    : (initialEndDate ?? initialStartDate ?? today)

  const [name, setName] = useState(editingProject?.name ?? '')
  const [ownerId, setOwnerId] = useState(defaultOwnerId)
  const [plannedHoursText, setPlannedHoursText] = useState(() => {
    if (editingProject) {
      return editingProject.plannedMinutes > 0 ? formatHours(editingProject.plannedMinutes) : ''
    }
    return '40'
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
  const [milestones, setMilestones] = useState<ProjectMilestone[]>(
    editingProject?.milestones ?? []
  )
  const [newMilestoneLabel, setNewMilestoneLabel] = useState('')
  const [newMilestoneDate, setNewMilestoneDate] = useState(defaultEnd || today)

  const [color, setColor] = useState(
    editingProject?.color ?? pickStableColor(projects.length)
  )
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
  const [metaExpanded, setMetaExpanded] = useState<boolean>(false)
  const [dailyExpanded, setDailyExpanded] = useState<boolean>(Boolean(focusDate))

  // Offline image attachments
  const [items,setItems]=useState(editingProject?.items??[])
  const [images, setImages] = useState<ProjectImage[]>(editingProject?.images ?? [])
  const [imgDragOver, setImgDragOver] = useState(false)
  const stale = editingProject && projects.find(p => p.id === editingProject.id)?.updatedAt !== editingProject.updatedAt
  const [copiedDraft, setCopiedDraft] = useState(false)
  const [imgBusy, setImgBusy] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  // Multi-person daily allocations draft
  const [rows, setRows] = useState<DraftRow[]>(() => {
    if (!editingProject) return []
    return allocations
      .filter((a) => a.projectId === editingProject.id)
      .sort((a, b) =>
        a.date !== b.date
          ? a.date < b.date
            ? -1
            : 1
          : a.personId.localeCompare(b.personId)
      )
      .map((a) => ({
        personId: a.personId,
        date: a.date,
        hoursText: formatHours(a.minutes),
        note: a.note ?? '',
        tentative: Boolean(a.tentative)
      }))
  })

  // Quick Add Collaborator form inside「参与成员与分工」card
  const [showAddCollab, setShowAddCollab] = useState<boolean>(false)
  const [collabPersonId, setCollabPersonId] = useState<string>(() => {
    const other = people.find((p) => p.id !== defaultOwnerId)
    return other?.id ?? defaultOwnerId
  })
  const [collabHoursText, setCollabHoursText] = useState<string>('40')
  const [collabStartDate, setCollabStartDate] = useState<string>(defaultStart || today)
  const [collabNote, setCollabNote] = useState<string>('')
  const [collabTentative, setCollabTentative] = useState<boolean>(false)
  const [collabNotice, setCollabNotice] = useState<{ kind: 'info' | 'warn'; text: string } | null>(
    null
  )

  const [addPersonId, setAddPersonId] = useState(defaultOwnerId)
  const [addDate, setAddDate] = useState(defaultStart || today)
  const [addHoursText, setAddHoursText] = useState('8')
  const [addRowError, setAddRowError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [showSaveConfirm, setShowSaveConfirm] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const cancelEdit = useCallback(() => {
    if (busy || imgBusy) return
    for (const img of images) {
      if (!editingProject?.images.some(saved => saved.filename === img.filename)) {
        void window.studioApi.deleteImage(img.filename)
      }
    }
    onClose()
  }, [busy, imgBusy, images, editingProject, onClose])

  const focusRowRef = useRef<HTMLDivElement | null>(null)
  const focusInputRef = useRef<HTMLInputElement | null>(null)
  const collabBoxRef = useRef<HTMLDivElement | null>(null)

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  useEffect(() => {
    if (focusDate && focusRowRef.current) {
      focusRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setTimeout(() => {
        focusInputRef.current?.focus()
        focusInputRef.current?.select()
      }, 80)
    }
  }, [focusDate])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        lightboxIndex === null &&
        !showSaveConfirm &&
        !showDeleteConfirm &&
        !busy
      ) {
        cancelEdit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightboxIndex, showSaveConfirm, showDeleteConfirm, busy, cancelEdit])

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
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '导入图片失败')
    } finally {
      setImgBusy(false)
    }
  }, [])

  useEffect(() => {
    if(readOnly)return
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
  }, [handleSaveImageFiles,readOnly])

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

  const otherOccupiedByKey = useMemo(() => {
    const map = new Map<string, number>()
    for (const alloc of allocations) {
      if (editingProject && alloc.projectId === editingProject.id) continue
      const key = `${alloc.personId}|${alloc.date}`
      map.set(key, (map.get(key) ?? 0) + alloc.minutes)
    }
    return map
  }, [allocations, editingProject])

  // Per-person summary cards for「参与成员与分工」
  const participantCards = useMemo(() => {
    const map = new Map<
      string,
      { personId: string; minutes: number; dates: string[]; tentativeCount: number; totalCount: number }
    >()
    for (const r of rows) {
      const mins = hoursToMinutes(Number(r.hoursText))
      if (!mins || mins <= 0) continue
      const cur = map.get(r.personId) ?? {
        personId: r.personId,
        minutes: 0,
        dates: [],
        tentativeCount: 0,
        totalCount: 0
      }
      cur.minutes += mins
      cur.dates.push(r.date)
      cur.totalCount += 1
      if (r.tentative) cur.tentativeCount += 1
      map.set(r.personId, cur)
    }
    return Array.from(map.values())
      .map((entry) => {
        const sorted = [...entry.dates].sort()
        return {
          personId: entry.personId,
          name: peopleById.get(entry.personId)?.name ?? '未知成员',
          dailyCap: peopleById.get(entry.personId)?.dailyCapacityMinutes ?? 480,
          minutes: entry.minutes,
          dayCount: sorted.length,
          firstDate: sorted[0] ?? '',
          lastDate: sorted[sorted.length - 1] ?? '',
          isLead: entry.personId === ownerId,
          allTentative: entry.totalCount > 0 && entry.tentativeCount === entry.totalCount
        }
      })
      .sort((a, b) => (a.isLead ? -1 : b.isLead ? 1 : b.minutes - a.minutes))
  }, [rows, peopleById, ownerId])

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

    const draftAllocations: DraftAllocation[] = []
    for (const row of rows) {
      const trimmed = row.hoursText.trim()
      if (trimmed === '') {
        parseErrors.push(`日期 ${row.date} 的工时不能为空（如需移除请填 0 或点删除）`)
        continue
      }
      const mins = hoursToMinutes(Number(trimmed))
      if (mins === null || mins < 0) {
        parseErrors.push(`日期 ${row.date} 的工时必须为非负数，且符合 0.5 小时步长`)
        continue
      }
      draftAllocations.push({
        personId: row.personId,
        date: row.date,
        minutes: mins,
        note: row.note,
        tentative: row.tentative
      })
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
      allocations: draftAllocations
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

  // Open the inline Add Collaborator panel pre-filled with the exact gap & an unallocated member
  const openAddCollaboratorWithGap = () => {
    const assignedIds = new Set(participantCards.map((c) => c.personId))
    const candidate =
      people.find((p) => !assignedIds.has(p.id) && !p.name.includes('待分配')) ??
      people.find((p) => !assignedIds.has(p.id)) ??
      people[0]
    if (candidate) setCollabPersonId(candidate.id)
    if (feasibility.unscheduledMinutes > 0) {
      setCollabHoursText(formatHours(feasibility.unscheduledMinutes))
    } else if (hoursPerSkuNum > 0) {
      setCollabHoursText(String(hoursPerSkuNum))
    } else {
      setCollabHoursText('40')
    }
    setCollabStartDate(startDate || today)
    setShowAddCollab(true)
    setCollabNotice(null)
    setTimeout(() => {
      collabBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
  }

  // Generate schedule for one collaborator (either new or updating existing collaborator) in draft
  const handleAssignCollaborator = () => {
    setCollabNotice(null)
    setSubmitError(null)
    const person = peopleById.get(collabPersonId)
    if (!person) {
      setCollabNotice({ kind: 'warn', text: '请选择要加入的成员' })
      return
    }
    const targetMins = hoursToMinutes(Number(collabHoursText))
    if (targetMins === null || targetMins <= 0) {
      setCollabNotice({ kind: 'warn', text: '分配工时必须大于 0（0.5 小时步长）' })
      return
    }
    const effectiveStart = isValidDateStr(collabStartDate) ? collabStartDate : startDate || today

    let newPersonRows: DraftRow[]
    try {
      newPersonRows = scheduleNewStage(
        person,
        effectiveStart,
        targetMins,
        collabNote,
        rows,
        allocations.filter((a) => a.projectId !== editingProject?.id),
        settings.workdays,
        collabTentative
      ).map((a) => ({
        personId: person.id,
        date: a.date,
        hoursText: formatHours(a.minutes),
        note: a.note ?? '',
        tentative: Boolean(a.tentative)
      }))
    } catch (error) {
      setCollabNotice({ kind: 'warn', text: (error as Error).message })
      return
    }
    const combined = [...rows, ...newPersonRows].sort((a, b) =>
      a.date !== b.date
        ? a.date < b.date
          ? -1
          : 1
        : a.personId.localeCompare(b.personId)
    )
    setRows(combined)

    // Ensure project startDate/endDate range encloses all allocations
    const allDates = combined.map((r) => r.date).sort()
    const minD = allDates[0]
    const maxD = allDates[allDates.length - 1]
    if (minD && (!startDate || minD < startDate)) setStartDate(minD)
    if (maxD && (!endDate || maxD > endDate)) setEndDate(maxD)

    // If planned total was unset (待定), set it to total scheduled; NEVER overwrite existing planned total if >= scheduled
    const newTotalScheduled = combined.reduce(
      (s, r) => s + (hoursToMinutes(Number(r.hoursText)) ?? 0),
      0
    )
    const curPlanned = hoursToMinutes(Number(plannedHoursText)) ?? 0
    if (curPlanned < newTotalScheduled) {
      setPlannedHoursText(formatHours(newTotalScheduled))
    }

    const assignedMins = newPersonRows.reduce(
      (s, r) => s + (hoursToMinutes(Number(r.hoursText)) ?? 0),
      0
    )
    const firstD = newPersonRows[0]?.date ?? ''
    const lastD = newPersonRows[newPersonRows.length - 1]?.date ?? ''

    setCollabNotice({
      kind: 'info',
      text: `已为「${person.name}」分配 ${formatHoursWithUnit(assignedMins)}（${formatShortMonthDay(firstD)} ~ ${formatShortMonthDay(lastD)}，共 ${newPersonRows.length} 个工作日）。点击底部「保存项目」生效。`
    })
    setShowAddCollab(false)
  }

  const handleRemoveParticipant = (personId: string) => {
    setRows((prev) => prev.filter((r) => r.personId !== personId))
    setCollabNotice(null)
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
    setItems(list=>list.map(s=>({...s,images:s.images.filter(id=>id!==img.id),rounds:s.rounds.map(r=>({...r,images:r.images.filter(id=>id!==img.id)}))})))
    setImages((prev) => prev.filter((i) => i.id !== img.id))
    const wasPersisted = editingProject?.images.some((i) => i.filename === img.filename)
    if (!wasPersisted) {
      void window.studioApi.deleteImage(img.filename)
    }
  }

  const handleAddManualRow = () => {
    setAddRowError(null)
    setSubmitError(null)
    if (!peopleById.has(addPersonId)) {
      setAddRowError('请选择参与成员')
      return
    }
    if (!isValidDateStr(addDate)) {
      setAddRowError('请选择有效日期')
      return
    }
    if (rows.some((r) => r.personId === addPersonId && r.date === addDate)) {
      const pName = peopleById.get(addPersonId)?.name ?? ''
      setAddRowError(`${pName} 在 ${addDate} 已有分配，请在下方直接修改工时`)
      return
    }
    const mins = hoursToMinutes(Number(addHoursText))
    if (mins === null || mins <= 0) {
      setAddRowError('工时必须大于 0，且为 0.5 小时步长')
      return
    }
    if (!startDate || addDate < startDate) setStartDate(addDate)
    if (!endDate || addDate > endDate) setEndDate(addDate)

    setRows((prev) =>
      [...prev, { personId: addPersonId, date: addDate, hoursText: formatHours(mins), note: '', tentative: false }].sort(
        (a, b) =>
          a.date !== b.date
            ? a.date < b.date
              ? -1
              : 1
            : a.personId.localeCompare(b.personId)
      )
    )
  }

  const updateRowHoursText = (personId: string, date: string, nextText: string) => {
    setSubmitError(null)
    setRows((prev) =>
      prev.map((r) =>
        r.personId === personId && r.date === date ? { ...r, hoursText: nextText } : r
      )
    )
  }

  const stepRowHours = (personId: string, date: string, deltaMinutes: number) => {
    setSubmitError(null)
    setRows((prev) => {
      const next: DraftRow[] = []
      for (const r of prev) {
        if (r.personId !== personId || r.date !== date) {
          next.push(r)
          continue
        }
        const curMins = hoursToMinutes(Number(r.hoursText)) ?? 0
        const updated = curMins + deltaMinutes
        if (updated <= 0) continue
        next.push({ ...r, hoursText: formatHours(updated) })
      }
      return next
    })
  }

  const handleRowBlur = (personId: string, date: string) => {
    setRows((prev) => {
      const target = prev.find((r) => r.personId === personId && r.date === date)
      if (!target) return prev
      const mins = hoursToMinutes(Number(target.hoursText))
      if (mins === 0 && target.hoursText.trim() !== '') {
        return prev.filter((r) => !(r.personId === personId && r.date === date))
      }
      return prev
    })
  }

  const removeRow = (personId: string, date: string) => {
    setSubmitError(null)
    setRows((prev) => prev.filter((r) => !(r.personId === personId && r.date === date)))
  }

  const handleOwnerChange = (nextOwnerId: string) => {
    const oldOwnerId = ownerId
    setOwnerId(nextOwnerId)
    setAddPersonId(nextOwnerId)
    setSubmitError(null)
    const allBelongToOldOwner =
      rows.length > 0 && rows.every((r) => r.personId === oldOwnerId)
    if (allBelongToOldOwner) {
      setRows((prev) => prev.map((r) => ({ ...r, personId: nextOwnerId })))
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
    if (
      parsedDraft.validation.conflicts.length > 0 ||
      parsedDraft.validation.ownerChanged
    ) {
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

  return (
    <div
      className="overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) cancelEdit()
      }}
    >
      <div className="drawer" role="dialog" aria-modal="true">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <span
              className="color-dot"
              style={{ background: color, width: 11, height: 11, borderRadius: 99 }}
            />
            <h3 className="panel-title">{editingProject ? '编辑项目' : '新建项目'}</h3>
            {participantCards.length > 1 && (
              <span className="pill pill-sm pill-ok">{participantCards.length} 人协作</span>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={cancelEdit} disabled={busy || imgBusy} title="关闭 (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="panel-body" data-readonly={readOnly||undefined}>
          {/* 1. Core Identity + Compact Color Dots */}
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
                placeholder="输入项目名称..."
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
                  onChange={(e) => handleOwnerChange(e.target.value)}
                >
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatHoursWithUnit(p.dailyCapacityMinutes)})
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

          {/* 2. Unified Workload, Dates, Compact Progress Bar & Milestones */}
          <div className="drawer-section">
            <div className="drawer-section-head">
              <span className="drawer-section-title">工时与周期</span>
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
            </div>

            <div className="form-grid-3">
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
              <div className="field">
                <label className="field-label">总工时 (h)</label>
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
            </div>

            <div className="form-grid-3">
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

            {/* Compact Single-Card Progress & Feasibility Summary */}
            <div className="drawer-kpi-bar tabular">
              <div className="drawer-kpi-top">
                <div className="drawer-kpi-main">
                  <span className="drawer-kpi-lbl">已排</span>
                  <strong className="drawer-kpi-num">{formatHoursWithUnit(scheduledMins)}</strong>
                  <span className="drawer-kpi-den">
                    / {plannedMins > 0 ? formatHoursWithUnit(plannedMins) : '待定'}
                  </span>
                </div>

                <div className="drawer-kpi-badges">
                  {isOverPlanned ? (
                    <span className="pill pill-sm pill-danger">
                      超排 {formatHoursWithUnit(scheduledMins - plannedMins)}
                    </span>
                  ) : plannedMins > 0 && unscheduledMins > 0 ? (
                    <>
                      <span className="pill pill-sm pill-warn">
                        缺 {formatHoursWithUnit(unscheduledMins)}
                        {feasibility.unscheduledSkus !== null
                          ? ` · ≈${feasibility.unscheduledSkus}款`
                          : ` · ${feasibility.unscheduledPersonDays}天`}
                      </span>
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        onClick={openAddCollaboratorWithGap}
                      >
                        + 补齐缺口
                      </button>
                    </>
                  ) : plannedMins > 0 ? (
                    <span className="pill pill-sm pill-ok">
                      已排满
                      {feasibility.latestScheduledDate
                        ? ` · ${formatShortMonthDay(feasibility.latestScheduledDate)} 完`
                        : ''}
                    </span>
                  ) : null}

                  {feasibility.overdueWorkdays > 0 && (
                    <span className="pill pill-sm pill-danger">
                      超截止 {feasibility.overdueWorkdays} 天
                      {feasibility.minPeopleNeeded > 1 ? ` · 建议≥${feasibility.minPeopleNeeded}人` : ''}
                    </span>
                  )}
                </div>
              </div>

              {plannedMins > 0 && (
                <div className="deck-progress-track">
                  <div
                    className="deck-progress-bar"
                    style={{
                      width: `${Math.min(100, Math.round((scheduledMins / plannedMins) * 100))}%`,
                      background:
                        isOverPlanned || feasibility.overdueWorkdays > 0
                          ? '#e11d48'
                          : unscheduledMins > 0
                            ? '#ff8b1a'
                            : '#00c758'
                    }}
                  />
                </div>
              )}
            </div>

            {/* Compact Milestones */}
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
                        onClick={() =>
                          setMilestones((prev) => prev.filter((item) => item.id !== m.id))
                        }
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
          </div>

          {/* 3. Multi-Person Participation + Embedded Collapsible Daily Rows */}
          <div className="drawer-section" ref={collabBoxRef}>
            <div className="drawer-section-head">
              <span className="drawer-section-title">
                排期分工
                <span className="count-pill tabular">{participantCards.length}</span>
              </span>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={() => {
                  if (!showAddCollab) {
                    openAddCollaboratorWithGap()
                  } else {
                    setShowAddCollab(false)
                  }
                }}
              >
                <UserPlus size={12} />
                {showAddCollab ? '收起' : '添加分工'}
              </button>
            </div>

            {participantCards.length === 0 ? (
              <div className="field-hint">暂无成员排期，点击右上角「添加分工」分配工时。</div>
            ) : (
              <div className="participant-list">
                {participantCards.map((pc) => {
                  const skuEquiv =
                    hoursPerSkuNum > 0
                      ? Number((pc.minutes / (hoursPerSkuNum * 60)).toFixed(1))
                      : null
                  return (
                    <div key={pc.personId} className="participant-row">
                      <div className="participant-row-left">
                        <span style={{ fontWeight: 600 }}>{pc.name}</span>
                        {pc.isLead && <span className="pill pill-sm pill-ok">主责</span>}
                        {pc.allTentative && <span className="pill pill-sm pill-muted">预估</span>}
                        <span className="pill pill-sm pill-muted tabular">
                          {formatHoursWithUnit(pc.minutes)}
                          {skuEquiv !== null ? ` · ≈${skuEquiv}款` : ''}
                        </span>
                        <span className="field-hint tabular">
                          {formatShortMonthDay(pc.firstDate)} ~ {formatShortMonthDay(pc.lastDate)} ({pc.dayCount}天)
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                        {!pc.isLead && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost"
                            onClick={() => setOwnerId(pc.personId)}
                          >
                            设为主责
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => {
                            setCollabPersonId(pc.personId)
                            setCollabHoursText(formatHours(pc.minutes))
                            setCollabStartDate(pc.firstDate || startDate || today)
                            setShowAddCollab(true)
                          }}
                        >
                          重调
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          onClick={() => handleRemoveParticipant(pc.personId)}
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {showAddCollab && (
              <div className="participant-add-box">
                <div className="form-grid-3">
                  <div className="field">
                    <label className="field-label">成员</label>
                    <select
                      className="select select-sm"
                      value={collabPersonId}
                      onChange={(e) => setCollabPersonId(e.target.value)}
                    >
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatHoursWithUnit(p.dailyCapacityMinutes)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="field-label">工时 (h)</label>
                    <input
                      type="number"
                      className="input input-sm tabular"
                      step="0.5"
                      min="0.5"
                      value={collabHoursText}
                      onChange={(e) => setCollabHoursText(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">起始日期</label>
                    <input
                      type="date"
                      className="input input-sm tabular"
                      value={collabStartDate}
                      onChange={(e) => setCollabStartDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="preset-chips">
                  {feasibility.unscheduledMinutes > 0 && (
                    <button
                      type="button"
                      className="preset-chip"
                      onClick={() => setCollabHoursText(formatHours(feasibility.unscheduledMinutes))}
                    >
                      补缺口 {formatHoursWithUnit(feasibility.unscheduledMinutes)}
                    </button>
                  )}
                  {hoursPerSkuNum > 0
                    ? [1, 2, 3, 4].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className="preset-chip"
                          onClick={() => setCollabHoursText(String(n * hoursPerSkuNum))}
                        >
                          {n}款 ({n * hoursPerSkuNum}h)
                        </button>
                      ))
                    : [8, 24, 40, 80].map((h) => (
                        <button
                          key={h}
                          type="button"
                          className="preset-chip"
                          onClick={() => setCollabHoursText(String(h))}
                        >
                          {h}h
                        </button>
                      ))}
                </div>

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

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setShowAddCollab(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={handleAssignCollaborator}
                  >
                    确认追加
                  </button>
                </div>
              </div>
            )}

            {collabNotice && (
              <div className={`alert ${collabNotice.kind === 'warn' ? 'alert-warn' : 'alert-info'}`}>
                {collabNotice.text}
              </div>
            )}

            {/* Embedded Collapsible Fine-grained Daily Rows */}
            <div className="drawer-daily-collapse">
              <button
                type="button"
                className="drawer-collapse-trigger"
                onClick={() => setDailyExpanded((v) => !v)}
              >
                <span>
                  按天微调明细 <small className="tabular">({rows.length} 天)</small>
                </span>
                {dailyExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              {dailyExpanded && (
                <div className="alloc-section" style={{ marginTop: 8 }}>
                  <div className="alloc-add-bar">
                    <select
                      className="select select-sm"
                      style={{ width: 112 }}
                      value={addPersonId}
                      onChange={(e) => {
                        setAddPersonId(e.target.value)
                        setAddRowError(null)
                      }}
                    >
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      className="input input-sm tabular"
                      style={{ width: 136 }}
                      value={addDate}
                      onChange={(e) => {
                        setAddDate(e.target.value)
                        setAddRowError(null)
                      }}
                    />
                    <input
                      type="number"
                      className="input input-sm hours-input tabular"
                      step="0.5"
                      min="0.5"
                      value={addHoursText}
                      onChange={(e) => {
                        setAddHoursText(e.target.value)
                        setAddRowError(null)
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>h</span>
                    <button type="button" className="btn btn-sm" onClick={handleAddManualRow}>
                      <Plus size={13} />
                      添加
                    </button>
                    {addRowError && (
                      <div style={{ width: '100%', color: 'var(--danger)', fontSize: 12 }}>
                        {addRowError}
                      </div>
                    )}
                  </div>

                  <div className="alloc-list">
                    {rows.length === 0 ? (
                      <div style={{ padding: 14, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                        暂无每日记录
                      </div>
                    ) : (
                      rows.map((row) => {
                        const rowKey = `${row.personId}|${row.date}`
                        const rowPerson = peopleById.get(row.personId)
                        const isFocused = focusDate === row.date
                        const rowMins = hoursToMinutes(Number(row.hoursText))
                        const outOfRange =
                          isValidDateStr(startDate) &&
                          isValidDateStr(endDate) &&
                          !isDateInRange(row.date, startDate, endDate)
                        const workday =
                          isValidDateStr(row.date) && isWorkday(row.date, settings.workdays)
                        const otherMins = otherOccupiedByKey.get(rowKey) ?? 0
                        const capMins = rowPerson && workday ? rowPerson.dailyCapacityMinutes : 0
                        const totalMins = otherMins + Math.max(0, rowMins ?? 0)
                        const overMins = Math.max(0, totalMins - capMins)

                        return (
                          <div
                            key={rowKey}
                            ref={isFocused ? focusRowRef : undefined}
                            className={`alloc-row ${isFocused ? 'focused' : ''} ${outOfRange ? 'out-of-range' : ''}`}
                          >
                            <div className="alloc-date-info">
                              <div className="alloc-date-main tabular">
                                <span className="pill pill-sm pill-muted">
                                  {rowPerson?.name ?? '未知'}
                                </span>
                                <span>
                                  {row.date}{' '}
                                  {isValidDateStr(row.date) && (
                                    <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
                                      ({getWeekdayLabel(row.date)})
                                    </span>
                                  )}
                                </span>
                                {outOfRange && <span className="pill pill-sm pill-danger">超出范围</span>}
                                {!workday && <span className="pill pill-sm pill-danger">休息日</span>}
                                {workday && overMins > 0 && (
                                  <span className="pill pill-sm pill-danger tabular">
                                    超 {formatHours(overMins)}h
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="alloc-controls">
                              <button
                                type="button"
                                className="btn btn-sm btn-icon"
                                onClick={() => stepRowHours(row.personId, row.date, -30)}
                              >
                                <Minus size={12} />
                              </button>
                              <input
                                ref={isFocused ? focusInputRef : undefined}
                                type="number"
                                className="input input-sm hours-input tabular"
                                step="0.5"
                                min="0"
                                value={row.hoursText}
                                onChange={(e) =>
                                  updateRowHoursText(row.personId, row.date, e.target.value)
                                }
                                onBlur={() => handleRowBlur(row.personId, row.date)}
                              />
                              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>h</span>
                              <button
                                type="button"
                                className="btn btn-sm btn-icon"
                                onClick={() => stepRowHours(row.personId, row.date, 30)}
                              >
                                <Plus size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost btn-icon"
                                onClick={() => removeRow(row.personId, row.date)}
                              >
                                <Trash2 size={13} color="#e11d48" />
                              </button>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 4. Compact Reference Images Tile Grid */}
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
              if(!readOnly)void handleSaveImageFiles(Array.from(e.dataTransfer.files))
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

          <Figures items={items} change={setItems} images={images} people={people} today={today}
            count={skuCountNum} hours={hoursPerSkuNum} preview={setLightboxIndex}
            sync={(count,total)=>{
              setSkuCountText(String(count))
              setHoursPerSkuText(String(total/count))
              setPlannedHoursText(String(total))
            }} />

          {/* 5. Collapsible Extra Studio Attributes & Compact Notes */}
          <div className="drawer-section">
            <button
              type="button"
              className="drawer-collapse-trigger"
              onClick={() => setMetaExpanded((v) => !v)}
            >
              <span className="drawer-section-title">更多研发属性</span>
              {metaExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {metaExpanded && (
              <>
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
              </>
            )}
          </div>

          <div className="field">
            <label className="field-label">备注</label>
            <textarea
              className="textarea"
              placeholder="交付节点、拆件公差、送审修改意见等..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {parsedDraft.blockingErrors.length > 0 && (
            <div className="alert alert-danger">
              <strong>保存前需先处理以下问题：</strong>
              {parsedDraft.blockingErrors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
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

          {submitError && <div className="alert alert-danger">{submitError}</div>}
        </div>

        {stale && <div className="team-notice" role="alert">
          项目已被他人修改或删除。请先保留草稿，再关闭并重新打开项目。
          <button className="btn btn-sm" type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(JSON.stringify(parsedDraft.payload, null, 2))
              setCopiedDraft(true)
            } catch { setSubmitError('无法复制，请手动保留所需内容') }
          }}>{copiedDraft ? '已复制文字' : '复制草稿文本'}</button>
        </div>}
        <div className="panel-footer">
          <div>
            {editingProject && (
              <button
                type="button"
                className="btn btn-danger"
                disabled={readOnly || busy || !!stale}
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 size={14} />
                删除项目
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" disabled={busy || imgBusy} onClick={cancelEdit}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={readOnly || busy || imgBusy || !!stale || !parsedDraft.canSave}
              onClick={handleSaveClick}
            >
              {readOnly?'离线只读':busy ? '保存中...' : '保存项目'}
            </button>
          </div>
        </div>
      </div>

      {showSaveConfirm && (
        <ConfirmDialog
          title="确认保存排期变更"
          description={
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {parsedDraft.validation.ownerChanged && previousOwner && owner && (
                <div className="alert alert-info">
                  主负责人已从「<strong>{previousOwner.name}</strong>」变更为「<strong>{owner.name}</strong>」。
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
              确定要删除项目「<strong>{editingProject.name}</strong>」吗？项目和排期将从列表移除，历史版本与原图保留以供恢复。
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
