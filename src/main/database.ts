import { validateSkus } from '../shared/figures'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isValidHexColor, pickStableColor } from '../shared/colors'
import { getTodayShanghai, isValidDateStr } from '../shared/dateUtils'
import { parseSkuCount } from '../shared/feasibility'
import {
  isValidStepMinutes,
  sortDraftAllocations,
  validateProjectDraft
} from '../shared/scheduler'
import {
  Allocation,
  AppSettings,
  DEFAULT_DAILY_CAPACITY_MINUTES,
  DEFAULT_WORKDAYS,
  Person,
  Project,
  ProjectImage,
  ProjectMilestone,
  SavePersonPayload,
  SaveProjectPayload,
  WorkspaceSnapshot
} from '../shared/types'

interface PersonRow {
  id: string
  name: string
  daily_capacity_minutes: number
  created_at: string
  updated_at: string
}

interface ProjectRow {
  id: string
  name: string
  owner_id: string
  planned_minutes: number
  start_date: string
  end_date: string
  color: string
  notes: string
  code: string
  status: string
  grade: string
  ip: string
  sku: string
  sku_count: number
  hours_per_sku: number
  deadline_date: string
  milestones_json: string
  project_type: string
  priority: string
  launch_month: string
  red_wax_date: string
  cargo_date: string
  illustrator: string
  project_manager: string
  licensor: string
  model_group: string
  markers_json: string
  items_json: string
  images_json: string
  created_at: string
  updated_at: string
}

interface AllocationRow {
  id: string
  project_id: string
  person_id: string
  date: string
  minutes: number
  note: string
  tentative: number
  segment_id: string
}

interface SettingRow {
  key: string
  value: string
}

const EXTRA_PROJECT_COLUMNS: Array<[string, string]> = [
  ['code', "TEXT NOT NULL DEFAULT ''"],
  ['status', "TEXT NOT NULL DEFAULT ''"],
  ['grade', "TEXT NOT NULL DEFAULT ''"],
  ['ip', "TEXT NOT NULL DEFAULT ''"],
  ['sku', "TEXT NOT NULL DEFAULT ''"],
  ['sku_count', 'INTEGER NOT NULL DEFAULT 0'],
  ['hours_per_sku', 'REAL NOT NULL DEFAULT 0'],
  ['deadline_date', "TEXT NOT NULL DEFAULT ''"],
  ['milestones_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['project_type', "TEXT NOT NULL DEFAULT ''"],
  ['priority', "TEXT NOT NULL DEFAULT ''"],
  ['launch_month', "TEXT NOT NULL DEFAULT ''"],
  ['red_wax_date', "TEXT NOT NULL DEFAULT ''"],
  ['cargo_date', "TEXT NOT NULL DEFAULT ''"],
  ['illustrator', "TEXT NOT NULL DEFAULT ''"],
  ['project_manager', "TEXT NOT NULL DEFAULT ''"],
  ['licensor', "TEXT NOT NULL DEFAULT ''"],
  ['model_group', "TEXT NOT NULL DEFAULT ''"],
  ['markers_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['items_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['images_json', "TEXT NOT NULL DEFAULT '[]'"]
]

function parseImagesJson(raw: string): ProjectImage[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is ProjectImage =>
          typeof item === 'object' &&
          item !== null &&
          typeof item.id === 'string' &&
          typeof item.filename === 'string'
      )
      .map((item) => ({
        id: item.id,
        filename: item.filename,
        originalName: typeof item.originalName === 'string' ? item.originalName : item.filename,
        caption: typeof item.caption === 'string' ? item.caption : '',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : ''
      }))
  } catch {
    return []
  }
}

function sanitizeImages(images?: ProjectImage[]): ProjectImage[] {
  if (!Array.isArray(images)) return []
  return images
    .filter((img) => img && typeof img.id === 'string' && typeof img.filename === 'string')
    .slice(0, 300)
    .map((img) => ({
      id: img.id,
      filename: img.filename,
      originalName: (img.originalName ?? '').slice(0, 120),
      caption: (img.caption ?? '').slice(0, 120),
      createdAt: img.createdAt ?? new Date().toISOString()
    }))
}

function parseMilestonesJson(raw: string): ProjectMilestone[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (m): m is ProjectMilestone =>
          typeof m === 'object' &&
          m !== null &&
          typeof m.id === 'string' &&
          typeof m.label === 'string' &&
          typeof m.date === 'string' &&
          isValidDateStr(m.date)
      )
      .map((m) => ({
        id: m.id,
        label: m.label.trim().slice(0, 40),
        date: m.date
      }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  } catch {
    return []
  }
}

function sanitizeMilestones(milestones?: ProjectMilestone[]): ProjectMilestone[] {
  if (!Array.isArray(milestones)) return []
  return milestones
    .filter(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        typeof m.label === 'string' &&
        m.label.trim().length > 0 &&
        typeof m.date === 'string' &&
        isValidDateStr(m.date)
    )
    .slice(0, 20)
    .map((m) => ({
      id: m.id,
      label: m.label.trim().slice(0, 40),
      date: m.date
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

export class StudioDatabase {
  private readonly db: DatabaseSync
  private changeId = randomUUID()

  get revision(): string {
    return this.changeId + ':' + getTodayShanghai()
  }

  public readonly dbPath: string
  public readonly attachmentsDir: string

  constructor(dbPath: string, attachmentsDir?: string) {
    this.dbPath = dbPath
    this.attachmentsDir =
      attachmentsDir ??
      (dbPath === ':memory:' ? '' : join(dirname(dbPath), 'attachments'))
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.initSchema()
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS people (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        daily_capacity_minutes INTEGER NOT NULL CHECK (daily_capacity_minutes > 0 AND daily_capacity_minutes % 30 = 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
        planned_minutes INTEGER NOT NULL DEFAULT 0 CHECK (planned_minutes >= 0 AND planned_minutes % 30 = 0),
        start_date TEXT NOT NULL DEFAULT '',
        end_date TEXT NOT NULL DEFAULT '' CHECK ((start_date = '' AND end_date = '') OR (start_date != '' AND end_date >= start_date)),
        color TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        code TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        grade TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT '',
        sku TEXT NOT NULL DEFAULT '',
        sku_count INTEGER NOT NULL DEFAULT 0,
        hours_per_sku REAL NOT NULL DEFAULT 0,
        deadline_date TEXT NOT NULL DEFAULT '',
        milestones_json TEXT NOT NULL DEFAULT '[]',
        project_type TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT '',
        launch_month TEXT NOT NULL DEFAULT '',
        red_wax_date TEXT NOT NULL DEFAULT '',
        cargo_date TEXT NOT NULL DEFAULT '',
        illustrator TEXT NOT NULL DEFAULT '',
        project_manager TEXT NOT NULL DEFAULT '',
        licensor TEXT NOT NULL DEFAULT '',
        model_group TEXT NOT NULL DEFAULT '',
        images_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS allocations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
        date TEXT NOT NULL,
        minutes INTEGER NOT NULL CHECK (minutes > 0 AND minutes % 30 = 0),
        note TEXT NOT NULL DEFAULT '',
        tentative INTEGER NOT NULL DEFAULT 0,
        segment_id TEXT NOT NULL DEFAULT '',
        UNIQUE(project_id, person_id, date)
      );

      CREATE INDEX IF NOT EXISTS idx_allocations_person_date ON allocations(person_id, date);
      CREATE INDEX IF NOT EXISTS idx_allocations_project ON allocations(project_id);
    `)

    const insertSetting = this.db.prepare(
      'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
    )
    insertSetting.run('workdays', JSON.stringify(DEFAULT_WORKDAYS))
    insertSetting.run('defaultDailyCapacityMinutes', String(DEFAULT_DAILY_CAPACITY_MINUTES))

    // Migrate older strict projects table if needed
    const tableSqlRow = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'projects'")
      .get() as { sql?: string } | undefined
    if (tableSqlRow?.sql && tableSqlRow.sql.includes('planned_minutes > 0')) {
      this.db.exec('PRAGMA foreign_keys = OFF;')
      this.withTransaction(() => {
        this.db.exec(`
          CREATE TABLE projects_new (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            owner_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
            planned_minutes INTEGER NOT NULL DEFAULT 0 CHECK (planned_minutes >= 0 AND planned_minutes % 30 = 0),
            start_date TEXT NOT NULL DEFAULT '',
            end_date TEXT NOT NULL DEFAULT '' CHECK ((start_date = '' AND end_date = '') OR (start_date != '' AND end_date >= start_date)),
            color TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO projects_new SELECT * FROM projects;
          DROP TABLE projects;
          ALTER TABLE projects_new RENAME TO projects;
        `)
      })
      this.db.exec('PRAGMA foreign_keys = ON;')
    }

    // Add studio metadata columns idempotently to existing databases
    const existingCols = new Set(
      (
        this.db.prepare('PRAGMA table_info(projects)').all() as unknown as Array<{
          name: string
        }>
      ).map((c) => c.name)
    )
    for (const [colName, colDef] of EXTRA_PROJECT_COLUMNS) {
      if (!existingCols.has(colName)) {
        this.db.exec(`ALTER TABLE projects ADD COLUMN ${colName} ${colDef}`)
      }
    }

    // Add stage note column idempotently to existing allocations table
    const allocCols = new Set(
      (
        this.db.prepare('PRAGMA table_info(allocations)').all() as unknown as Array<{
          name: string
        }>
      ).map((c) => c.name)
    )
    if (!allocCols.has('note')) {
      this.db.exec("ALTER TABLE allocations ADD COLUMN note TEXT NOT NULL DEFAULT ''")
    }
    if (!allocCols.has('tentative')) {
      this.db.exec('ALTER TABLE allocations ADD COLUMN tentative INTEGER NOT NULL DEFAULT 0')
    }

    if (!allocCols.has('segment_id')) {
      this.db.exec("ALTER TABLE allocations ADD COLUMN segment_id TEXT NOT NULL DEFAULT ''")
    }

    // Backfill structured metadata from pipe-delimited notes if present (for previously imported rows)
    this.backfillStructuredNotes()

    // Backfill model_group from notes ("模型组：...") where model_group is still empty
    this.backfillModelGroup()

    // Auto-populate sku_count from sku string ("8+1" -> 9) where sku_count is still 0
    const skuRows = this.db
      .prepare("SELECT id, sku FROM projects WHERE sku != '' AND sku_count = 0")
      .all() as unknown as Array<{ id: string; sku: string }>
    if (skuRows.length > 0) {
      const updSku = this.db.prepare('UPDATE projects SET sku_count = ? WHERE id = ?')
      this.withTransaction(() => {
        for (const r of skuRows) {
          const cnt = parseSkuCount(r.sku)
          if (cnt > 0) updSku.run(cnt, r.id)
        }
      })
    }
  }

  private backfillStructuredNotes(): void {
    const rows = this.db
      .prepare(
        "SELECT id, name, notes, status, code, grade, ip, sku, project_type FROM projects WHERE notes LIKE '%进度:%' AND status = ''"
      )
      .all() as unknown as Array<{ id: string; name: string; notes: string }>
    if (rows.length === 0) return

    const update = this.db.prepare(
      `UPDATE projects
       SET code = ?, status = ?, grade = ?, ip = ?, sku = ?, project_type = ?, priority = ?,
           launch_month = ?, red_wax_date = ?, cargo_date = ?, illustrator = ?, project_manager = ?, licensor = ?
       WHERE id = ?`
    )

    this.withTransaction(() => {
      for (const row of rows) {
        const kv = new Map<string, string>()
        for (const part of row.notes.split('|')) {
          const idx = part.indexOf(':')
          if (idx > 0) {
            kv.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim())
          }
        }
        let status = kv.get('进度') ?? ''
        if (status.startsWith('模型已完成')) status = '模型已完成'
        update.run(
          kv.get('编码') ?? '',
          status,
          kv.get('等级') ?? '',
          kv.get('IP') ?? '',
          kv.get('SKU') ?? '',
          kv.get('类型') ?? '',
          kv.get('建模优先级') ?? '',
          kv.get('上市') ?? '',
          kv.get('红蜡下放') ?? '',
          kv.get('大货到仓') ?? '',
          kv.get('插画') ?? '',
          kv.get('项目主责') ?? '',
          kv.get('授权方') ?? '',
          row.id
        )
      }
    })
  }

  private backfillModelGroup(): void {
    const rows = this.db
      .prepare("SELECT id, notes FROM projects WHERE model_group = '' AND notes LIKE '%模型组：%'")
      .all() as unknown as Array<{ id: string; notes: string }>
    if (rows.length === 0) return

    const update = this.db.prepare('UPDATE projects SET model_group = ? WHERE id = ?')
    this.withTransaction(() => {
      for (const row of rows) {
        const m = /模型组：([^|\r\n]+)/.exec(row.notes)
        const grp = m ? m[1].trim() : ''
        if (grp) {
          update.run(grp, row.id)
        }
      }
    })
  }

  public close(): void {
    this.db.close()
  }

  public onChange?: () => void
  private nested = false
  public atomic<T>(fn: () => T): T {
    return this.withTransaction(() => {
      this.nested = true
      try { return fn() } finally { this.nested = false }
    })
  }
  public sql(sql: string) { return this.db.prepare(sql) }

  private withTransaction<T>(fn: () => T): T {
    if (this.nested) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      this.changeId = randomUUID()
      queueMicrotask(() => this.onChange?.())
      return result
    } catch (err) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // Ignore rollback error if transaction already aborted
      }
      throw err
    }
  }

  public getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as unknown as SettingRow[]
    const map = new Map(rows.map((r) => [r.key, r.value]))

    let workdays = [...DEFAULT_WORKDAYS]
    const rawWorkdays = map.get('workdays')
    if (rawWorkdays) {
      try {
        const parsed = JSON.parse(rawWorkdays)
        if (Array.isArray(parsed)) {
          const valid = Array.from(
            new Set(
              parsed.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7)
            )
          ).sort((a, b) => a - b)
          if (valid.length > 0) {
            workdays = valid
          }
        }
      } catch {
        // Keep defaults
      }
    }

    let defaultDailyCapacityMinutes = DEFAULT_DAILY_CAPACITY_MINUTES
    const rawCap = map.get('defaultDailyCapacityMinutes')
    if (rawCap) {
      const parsed = Number(rawCap)
      if (isValidStepMinutes(parsed, false) && parsed <= 1440) {
        defaultDailyCapacityMinutes = parsed
      }
    }

    return { workdays, defaultDailyCapacityMinutes, showOverload: map.get('showOverload') !== 'false' }
  }

  public saveSettings(settings: AppSettings): AppSettings {
    if (!Array.isArray(settings.workdays) || settings.workdays.length === 0) {
      throw new Error('请至少保留一天作为每周工作日')
    }
    const normalizedWorkdays = Array.from(
      new Set(settings.workdays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))
    ).sort((a, b) => a - b)
    if (normalizedWorkdays.length === 0) {
      throw new Error('每周工作日配置无效')
    }
    const cap = settings.defaultDailyCapacityMinutes
    if (!isValidStepMinutes(cap, false) || cap > 1440) {
      throw new Error('默认每日可排工时必须为 0.5 ~ 24 小时之间（0.5 小时步长）')
    }

    this.withTransaction(() => {
      const upsert = this.db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      upsert.run('showOverload', String(settings.showOverload))
      upsert.run('workdays', JSON.stringify(normalizedWorkdays))
      upsert.run('defaultDailyCapacityMinutes', String(cap))
    })

    return this.getSettings()
  }

  public listPeople(): Person[] {
    const rows = this.db
      .prepare(
        'SELECT id, name, daily_capacity_minutes, created_at, updated_at FROM people ORDER BY created_at ASC, name ASC'
      )
      .all() as unknown as PersonRow[]
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      dailyCapacityMinutes: r.daily_capacity_minutes,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }))
  }

  public listProjects(): Project[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, owner_id, planned_minutes, start_date, end_date, color, notes,
                code, status, grade, ip, sku, sku_count, hours_per_sku, deadline_date, milestones_json,
                project_type, priority, launch_month,
                red_wax_date, cargo_date, illustrator, project_manager, licensor, model_group, images_json, items_json, markers_json,
                created_at, updated_at
         FROM projects
         ORDER BY CASE WHEN start_date = '' THEN 1 ELSE 0 END ASC, start_date ASC, created_at ASC`
      )
      .all() as unknown as ProjectRow[]
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      ownerId: r.owner_id,
      plannedMinutes: r.planned_minutes,
      startDate: r.start_date,
      endDate: r.end_date,
      color: r.color,
      notes: r.notes,
      code: r.code ?? '',
      status: r.status ?? '',
      grade: r.grade ?? '',
      ip: r.ip ?? '',
      sku: r.sku ?? '',
      skuCount: Number.isFinite(r.sku_count) ? r.sku_count : 0,
      hoursPerSku: Number.isFinite(r.hours_per_sku) ? r.hours_per_sku : 0,
      deadlineDate: r.deadline_date ?? '',
      milestones: parseMilestonesJson(r.milestones_json ?? '[]'),
      projectType: r.project_type ?? '',
      priority: r.priority ?? '',
      launchMonth: r.launch_month ?? '',
      redWaxDate: r.red_wax_date ?? '',
      cargoDate: r.cargo_date ?? '',
      illustrator: r.illustrator ?? '',
      projectManager: r.project_manager ?? '',
      licensor: r.licensor ?? '',
      modelGroup: r.model_group ?? '',
      ...(r.markers_json !== '[]' ? { markers: JSON.parse(r.markers_json) } : {}),
      items: JSON.parse(r.items_json),
      images: parseImagesJson(r.images_json),
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }))
  }

  public listAllocations(): Allocation[] {
    const rows = this.db
      .prepare(
        'SELECT id, project_id, person_id, date, minutes, note, tentative, segment_id FROM allocations ORDER BY date ASC, project_id ASC'
      )
      .all() as unknown as AllocationRow[]
    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      personId: r.person_id,
      date: r.date,
      minutes: r.minutes,
      note: r.note ?? '',
      tentative: Boolean(r.tentative),
      ...(r.segment_id ? { segmentId: r.segment_id } : {})
    }))
  }

  public getSnapshot(appVersion: string): WorkspaceSnapshot {
    return {
      people: this.listPeople(),
      projects: this.listProjects(),
      allocations: this.listAllocations(),
      settings: this.getSettings(),
      meta: {
        timelineTools: true,
        revision: this.revision,
        dbPath: this.dbPath,
        attachmentsDir: this.attachmentsDir,
        appVersion,
        today: getTodayShanghai()
      }
    }
  }

  public savePerson(payload: SavePersonPayload): Person {
    const name = (payload.name ?? '').trim()
    if (!name) {
      throw new Error('人员姓名不能为空')
    }
    if (name.length > 40) {
      throw new Error('人员姓名不能超过 40 个字符')
    }
    if (!isValidStepMinutes(payload.dailyCapacityMinutes, false) || payload.dailyCapacityMinutes > 1440) {
      throw new Error('每日可排工时必须大于 0 且不超过 24 小时，并符合 0.5 小时步长')
    }

    const now = new Date().toISOString()

    return this.withTransaction(() => {
      if (payload.id) {
        const existing = this.db
          .prepare('SELECT id, created_at FROM people WHERE id = ?')
          .get(payload.id) as { id: string; created_at: string } | undefined
        if (!existing) {
          throw new Error('要编辑的人员不存在')
        }
        this.db
          .prepare(
            'UPDATE people SET name = ?, daily_capacity_minutes = ?, updated_at = ? WHERE id = ?'
          )
          .run(name, payload.dailyCapacityMinutes, now, payload.id)
        return {
          id: existing.id,
          name,
          dailyCapacityMinutes: payload.dailyCapacityMinutes,
          createdAt: existing.created_at,
          updatedAt: now
        }
      } else {
        const id = randomUUID()
        this.db
          .prepare(
            'INSERT INTO people (id, name, daily_capacity_minutes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
          )
          .run(id, name, payload.dailyCapacityMinutes, now, now)
        return {
          id,
          name,
          dailyCapacityMinutes: payload.dailyCapacityMinutes,
          createdAt: now,
          updatedAt: now
        }
      }
    })
  }

  public deletePerson(personId: string): void {
    if (!personId || typeof personId !== 'string') {
      throw new Error('人员 ID 无效')
    }

    this.withTransaction(() => {
      const existing = this.db
        .prepare('SELECT id, name FROM people WHERE id = ?')
        .get(personId) as { id: string; name: string } | undefined
      if (!existing) {
        throw new Error('要删除的人员不存在')
      }

      const linkedProjects = this.db
        .prepare(
          `SELECT DISTINCT p.name
           FROM projects p
           LEFT JOIN allocations a ON a.project_id = p.id
           WHERE p.owner_id = ? OR a.person_id = ?
           ORDER BY p.name ASC`
        )
        .all(personId, personId) as unknown as { name: string }[]

      if (this.listProjects().some(p=>p.items?.some(s=>s.ownerId===personId))) {
        throw new Error('该成员仍负责项目中的款式，请先移交')
      }
      if (linkedProjects.length > 0) {
        const preview = linkedProjects
          .slice(0, 3)
          .map((p) => `「${p.name}」`)
          .join('、')
        const extra = linkedProjects.length > 3 ? ` 等 ${linkedProjects.length} 个项目` : ''
        throw new Error(
          `无法删除「${existing.name}」：该人员仍负责 ${preview}${extra}。请先将关联项目转移给其他负责人或删除项目后再试。`
        )
      }

      this.db.prepare('DELETE FROM people WHERE id = ?').run(personId)
    })
  }

  public saveProject(
    payload: SaveProjectPayload,
    revive?: Pick<Project, 'id' | 'createdAt' | 'markers'>
  ): Project {
    return this.withTransaction(() => {
      const people = this.listPeople()
      const projects = this.listProjects()
      const allocations = this.listAllocations()
      const settings = this.getSettings()

      const validation = validateProjectDraft({
        payload,
        people,
        existingProjects: projects,
        existingAllocations: allocations,
        workdays: settings.workdays
      })

      if (!validation.valid) {
        throw new Error(validation.blockingErrors[0] ?? '项目数据校验未通过')
      }

      const existing = payload.id ? projects.find((p) => p.id === payload.id) : undefined
      if (payload.id && !existing) {
        throw new Error('要编辑的项目不存在')
      }

      if (existing && payload.expectedUpdatedAt !== undefined && existing.updatedAt !== payload.expectedUpdatedAt) {
        throw new Error('项目已被其他人修改，请保留所需内容，重新打开后再编辑。')
      }
      // Even two commits in the same millisecond must have distinct versions.
      const now = new Date(Math.max(Date.now(), existing ? Date.parse(existing.updatedAt) + 1 || 0 : 0)).toISOString()
      const trimmedName = payload.name.trim()
      const trimmedNotes = (payload.notes ?? '').trim()
      const cleanAllocations = sortDraftAllocations(payload.allocations, payload.ownerId)

      const code = (payload.code ?? existing?.code ?? '').trim()
      const status = (payload.status ?? existing?.status ?? '').trim()
      const grade = (payload.grade ?? existing?.grade ?? '').trim()
      const ip = (payload.ip ?? existing?.ip ?? '').trim()
      const sku = (payload.sku ?? existing?.sku ?? '').trim()
      const skuCount =
        typeof payload.skuCount === 'number' && Number.isFinite(payload.skuCount) && payload.skuCount >= 0
          ? Math.floor(payload.skuCount)
          : (existing?.skuCount ?? parseSkuCount(sku))
      const hoursPerSku =
        typeof payload.hoursPerSku === 'number' && Number.isFinite(payload.hoursPerSku) && payload.hoursPerSku >= 0
          ? Math.round(payload.hoursPerSku * 2) / 2
          : (existing?.hoursPerSku ?? 0)
      const rawDeadline = (payload.deadlineDate ?? existing?.deadlineDate ?? '').trim()
      const deadlineDate = rawDeadline && isValidDateStr(rawDeadline) ? rawDeadline : ''
      const milestones =
        payload.milestones !== undefined
          ? sanitizeMilestones(payload.milestones)
          : (existing?.milestones ?? [])
      const milestonesJson = JSON.stringify(milestones)
      const projectType = (payload.projectType ?? existing?.projectType ?? '').trim()
      const priority = (payload.priority ?? existing?.priority ?? '').trim()
      const launchMonth = (payload.launchMonth ?? existing?.launchMonth ?? '').trim()
      const redWaxDate = (payload.redWaxDate ?? existing?.redWaxDate ?? '').trim()
      const cargoDate = (payload.cargoDate ?? existing?.cargoDate ?? '').trim()
      const illustrator = (payload.illustrator ?? existing?.illustrator ?? '').trim()
      const projectManager = (payload.projectManager ?? existing?.projectManager ?? '').trim()
      const licensor = (payload.licensor ?? existing?.licensor ?? '').trim()
      const modelGroup = (payload.modelGroup ?? existing?.modelGroup ?? '').trim()
      const images =
        payload.images !== undefined ? sanitizeImages(payload.images) : (existing?.images ?? [])
      const items = validateSkus(payload.items === undefined ? existing?.items ?? [] : payload.items, people, images)
      const imagesJson = JSON.stringify(images)

      let projectId: string
      let createdAt: string
      let color: string

      if (existing) {
        projectId = existing.id
        createdAt = existing.createdAt
        color = isValidHexColor(payload.color) ? payload.color : existing.color

        this.db
          .prepare(
            `UPDATE projects
             SET name = ?, owner_id = ?, planned_minutes = ?, start_date = ?, end_date = ?, color = ?, notes = ?,
                 code = ?, status = ?, grade = ?, ip = ?, sku = ?, sku_count = ?, hours_per_sku = ?, deadline_date = ?, milestones_json = ?,
                 project_type = ?, priority = ?,
                 launch_month = ?, red_wax_date = ?, cargo_date = ?, illustrator = ?, project_manager = ?, licensor = ?, model_group = ?,
                 images_json = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            trimmedName,
            payload.ownerId,
            payload.plannedMinutes,
            payload.startDate,
            payload.endDate,
            color,
            trimmedNotes,
            code,
            status,
            grade,
            ip,
            sku,
            skuCount,
            hoursPerSku,
            deadlineDate,
            milestonesJson,
            projectType,
            priority,
            launchMonth,
            redWaxDate,
            cargoDate,
            illustrator,
            projectManager,
            licensor,
            modelGroup,
            imagesJson,
            now,
            projectId
          )
      } else {
        projectId = revive?.id ?? randomUUID()
        createdAt = revive?.createdAt ?? now
        color = isValidHexColor(payload.color)
          ? payload.color
          : pickStableColor(projects.length)

        this.db
          .prepare(
            `INSERT INTO projects (
               id, name, owner_id, planned_minutes, start_date, end_date, color, notes,
               code, status, grade, ip, sku, sku_count, hours_per_sku, deadline_date, milestones_json,
               project_type, priority,
               launch_month, red_wax_date, cargo_date, illustrator, project_manager, licensor, model_group,
               images_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            projectId,
            trimmedName,
            payload.ownerId,
            payload.plannedMinutes,
            payload.startDate,
            payload.endDate,
            color,
            trimmedNotes,
            code,
            status,
            grade,
            ip,
            sku,
            skuCount,
            hoursPerSku,
            deadlineDate,
            milestonesJson,
            projectType,
            priority,
            launchMonth,
            redWaxDate,
            cargoDate,
            illustrator,
            projectManager,
            licensor,
            modelGroup,
            imagesJson,
            createdAt,
            now
          )
      }

      this.db.prepare('UPDATE projects SET items_json = ? WHERE id = ?').run(JSON.stringify(items), projectId)

      // Normal project forms do not own timeline annotations. Only history restoration
      // may replace them here, including restoring a version before the first marker.
      const markers = revive ? revive.markers : existing?.markers
      if (revive)
        this.db
          .prepare('UPDATE projects SET markers_json = ? WHERE id = ?')
          .run(JSON.stringify(markers ?? []), projectId)

      // Atomically replace all allocations for this project (supporting multi-person participation)
      this.db.prepare('DELETE FROM allocations WHERE project_id = ?').run(projectId)

      const insertAlloc = this.db.prepare(
        'INSERT INTO allocations (id, project_id, person_id, date, minutes, note, tentative, segment_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      for (const item of cleanAllocations) {
        insertAlloc.run(
          randomUUID(),
          projectId,
          item.personId || payload.ownerId,
          item.date,
          item.minutes,
          (item.note ?? '').trim().slice(0, 60),
          item.tentative ? 1 : 0,
          item.segmentId || ''
        )
      }

      return {
        id: projectId,
        name: trimmedName,
        ownerId: payload.ownerId,
        plannedMinutes: payload.plannedMinutes,
        startDate: payload.startDate,
        endDate: payload.endDate,
        color,
        notes: trimmedNotes,
        code,
        status,
        grade,
        ip,
        sku,
        skuCount,
        hoursPerSku,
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
        images,
        items,
        ...(markers?.length ? { markers } : {}),
        createdAt,
        updatedAt: now
      }
    })
  }

  public deleteProject(projectId: string, expectedUpdatedAt?: string): ProjectImage[] {
    if (!projectId || typeof projectId !== 'string') {
      throw new Error('项目 ID 无效')
    }

    return this.withTransaction(() => {
      const existing = this.db
        .prepare('SELECT id, images_json, updated_at FROM projects WHERE id = ?')
        .get(projectId) as { id: string; images_json?: string; updated_at: string } | undefined
      if (!existing) {
        throw new Error('要删除的项目不存在')
      }
      if (expectedUpdatedAt !== undefined && existing.updated_at !== expectedUpdatedAt) {
        throw new Error('项目已被其他人修改，未删除。请先查看最新版本。')
      }
      const images = parseImagesJson(existing.images_json ?? '[]')
      this.db.prepare('DELETE FROM allocations WHERE project_id = ?').run(projectId)
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
      return images
    })
  }

  public isEmpty(): boolean {
    const pCount = (
      this.db.prepare('SELECT COUNT(*) AS cnt FROM people').get() as { cnt: number }
    ).cnt
    const prjCount = (
      this.db.prepare('SELECT COUNT(*) AS cnt FROM projects').get() as { cnt: number }
    ).cnt
    return pCount === 0 && prjCount === 0
  }
}
