import type { ProjectImage, ProjectMilestone, SaveProjectPayload } from '../shared/types'
import type { AttachmentStore } from './attachments'

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

export function projectInput(
  raw: unknown,
  attachments: Pick<AttachmentStore, 'isSafeFilename'>
): SaveProjectPayload {
  if (!isPlainObject(raw)) {
    throw new Error('项目参数格式无效')
  }
  const rawAllocs = Array.isArray(raw.allocations) ? raw.allocations : []
  const allocations = rawAllocs.map((item) => {
    if (!isPlainObject(item)) {
      throw new Error('每日分配参数格式无效')
    }
    if (
      item.segmentId !== undefined &&
      (typeof item.segmentId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.segmentId))
    ) {
      throw new Error('排期段编号无效，请重新打开项目')
    }
    return {
      segmentId: item.segmentId,
      personId: typeof item.personId === 'string' && item.personId ? item.personId : undefined,
      date: typeof item.date === 'string' ? item.date : '',
      minutes: Number(item.minutes),
      note: typeof item.note === 'string' ? item.note : undefined,
      tentative: Boolean(item.tentative)
    }
  })

  let images: ProjectImage[] | undefined
  if (Array.isArray(raw.images)) {
    images = raw.images
      .filter(isPlainObject)
      .filter(
        (img) =>
          typeof img.id === 'string' &&
          typeof img.filename === 'string' &&
          attachments.isSafeFilename(img.filename)
      )
      .map((img) => ({
        id: img.id as string,
        filename: img.filename as string,
        originalName: typeof img.originalName === 'string' ? img.originalName : '',
        caption: typeof img.caption === 'string' ? img.caption : '',
        createdAt: typeof img.createdAt === 'string' ? img.createdAt : ''
      }))
  }

  let milestones: ProjectMilestone[] | undefined
  if (Array.isArray(raw.milestones)) {
    milestones = raw.milestones
      .filter(isPlainObject)
      .filter((m) => typeof m.id === 'string' && typeof m.label === 'string' && typeof m.date === 'string')
      .map((m) => ({
        id: m.id as string,
        label: m.label as string,
        date: m.date as string
      }))
  }

  const payload: SaveProjectPayload = {
    items: raw.items as SaveProjectPayload['items'],
    expectedUpdatedAt: optStr(raw.expectedUpdatedAt),
    id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
    name: typeof raw.name === 'string' ? raw.name : '',
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
    plannedMinutes: Number(raw.plannedMinutes),
    startDate: typeof raw.startDate === 'string' ? raw.startDate : '',
    endDate: typeof raw.endDate === 'string' ? raw.endDate : '',
    color: typeof raw.color === 'string' ? raw.color : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    code: optStr(raw.code),
    status: optStr(raw.status),
    grade: optStr(raw.grade),
    ip: optStr(raw.ip),
    sku: optStr(raw.sku),
    skuCount: typeof raw.skuCount === 'number' ? raw.skuCount : undefined,
    hoursPerSku: typeof raw.hoursPerSku === 'number' ? raw.hoursPerSku : undefined,
    deadlineDate: optStr(raw.deadlineDate),
    milestones,
    projectType: optStr(raw.projectType),
    priority: optStr(raw.priority),
    launchMonth: optStr(raw.launchMonth),
    redWaxDate: optStr(raw.redWaxDate),
    cargoDate: optStr(raw.cargoDate),
    illustrator: optStr(raw.illustrator),
    projectManager: optStr(raw.projectManager),
    licensor: optStr(raw.licensor),
    modelGroup: optStr(raw.modelGroup),
    images,
    allocations
  }
  if (!Array.isArray(raw.allocations) || (payload.id && !payload.expectedUpdatedAt)) {
    throw new Error('缺少排期或项目版本，请重新打开项目')
  }
  if (images && (images.length !== (raw.images as unknown[]).length || images.length > 300)) {
    throw new Error('图片无效或数量超过 300 张')
  }
  return payload
}
