import type { StudioDatabase } from './database'
import type { Activity, Project, SaveProjectPayload, WorkCommand, WorkResult } from '../shared/types'
import { randomUUID } from 'node:crypto'
import { join, dirname } from 'node:path'
import { mkdir, readdir, copyFile, rename } from 'node:fs/promises'
import { getTodayShanghai } from '../shared/dateUtils'

type Author = { id: string; name: string }
export const admin = { id: 'host', name: '主机管理员' }
type Entry = { id: number; summary: string; prior: string; next: string; ids: string }
type RecordSet = Array<SaveProjectPayload & { id: string; createdAt: string }>
const instances = new WeakMap<StudioDatabase, Ledger>()
export function ledger(db: StudioDatabase) {
  if (!instances.has(db)) instances.set(db, new Ledger(db))
  return instances.get(db)!
}

function describe(before: RecordSet, after: RecordSet) {
  const a = before[0],
    b = after[0]
  const label =
    after.length > 1 || before.length > 1
      ? '批量调整 ' + Math.max(before.length, after.length) + ' 个项目'
      : !a
        ? '新建项目'
        : !b
          ? '删除项目'
          : '修改项目'
  const names = [...new Set([...after, ...before].map((p) => p.name))].slice(0, 5).join('、')
  if (!a || !b || before.length > 1 || after.length > 1) return label + ' · ' + names
  const changes: string[] = []
  if (a.status !== b.status) changes.push('进度 ' + (a.status || '未设') + ' → ' + (b.status || '未设'))
  if (a.deadlineDate !== b.deadlineDate) changes.push('截止日 ' + (b.deadlineDate || '已清除'))
  if (a.ownerId !== b.ownerId) changes.push('负责人')
  if (JSON.stringify(a.allocations) !== JSON.stringify(b.allocations)) changes.push('排期变更')
  if (JSON.stringify(a.items) !== JSON.stringify(b.items)) {
    const prior = (a.items ?? []).flatMap((s) => s.rounds)
    const rounds = (b.items ?? []).flatMap((s) => s.rounds)
    const feedback = rounds.some(
      (r) =>
        r.feedback && !prior.some((v) => v.id === r.id && v.feedback === r.feedback && v.notes === r.notes)
    )
    changes.push(feedback ? '收到送审反馈' : rounds.length > prior.length ? '新增送审' : '更新款式与送审')
  }
  if (JSON.stringify(a.images) !== JSON.stringify(b.images)) changes.push('图片')
  if (a.notes !== b.notes) changes.push('备注')
  if (a.plannedMinutes !== b.plannedMinutes)
    changes.push('计划工时 ' + a.plannedMinutes / 60 + ' → ' + b.plannedMinutes / 60 + 'h')
  if (a.startDate !== b.startDate || a.endDate !== b.endDate)
    changes.push('工期 ' + b.startDate + ' 至 ' + b.endDate)
  if (!changes.length) changes.push('项目资料')
  return label + ' · ' + names + ' ' + changes.join('、')
}
export class Ledger {
  constructor(private db: StudioDatabase) {
    db.sql(
      `CREATE TABLE IF NOT EXISTS work_log(id INTEGER PRIMARY KEY, actor TEXT, uid TEXT, at TEXT, summary TEXT, ids TEXT, prior TEXT, next TEXT, state TEXT)`
    ).run()
  }
  list(before = Number.MAX_SAFE_INTEGER, limit = 60): Activity[] {
    const rows = this.db
      .sql('SELECT id,actor,at,summary,ids FROM work_log WHERE id<? ORDER BY id DESC LIMIT ?')
      .all(before, limit)
    return rows.map((r) => ({
      ...r,
      ids: JSON.parse(String(r.ids)),
      restorable: r.ids !== '[]'
    })) as Activity[]
  }
  note(summary: string, actor = admin) {
    this.append(actor, summary, [], [], [], 'log')
  }
  private append(
    actor: Author,
    summary: string,
    ids: string[],
    before: RecordSet,
    after: RecordSet,
    state: string
  ) {
    this.db
      .sql('INSERT INTO work_log(actor,uid,at,summary,ids,prior,next,state) VALUES(?,?,?,?,?,?,?,?)')
      .run(
        actor.name,
        actor.id,
        new Date().toISOString(),
        summary,
        JSON.stringify(ids),
        JSON.stringify(before),
        JSON.stringify(after),
        state
      )
  }
  private capture(ids: string[]): RecordSet {
    const allocations = this.db.listAllocations()
    return this.db
      .listProjects()
      .filter((p) => ids.includes(p.id))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => {
        const { updatedAt, ...rest } = p
        return {
          ...rest,
          allocations: allocations
            .filter((a) => a.projectId === p.id)
            .map(({ personId, date, minutes, note, tentative }) => ({
              personId,
              date,
              minutes,
              note,
              tentative
            }))
            .sort((a, b) => (a.date + a.personId).localeCompare(b.date + b.personId))
        }
      })
  }
  private commit(actor: Author, ids: string[], before: RecordSet) {
    const after = this.capture(ids)
    this.db.sql("UPDATE work_log SET state='log' WHERE uid=? AND state='redo'").run(actor.id)
    this.append(actor, describe(before, after), ids, before, after, 'undo')
  }
  save(payloads: SaveProjectPayload[], actor = admin): Project[] {
    if (!payloads.length || payloads.length > 500) throw Error('每次请提交 1 至 500 个项目')
    const existing = payloads.flatMap((p) => (p.id ? [p.id] : []))
    if (new Set(existing).size !== existing.length) throw Error('同一批次项目重复')
    return this.db.atomic(() => {
      const before = this.capture(existing)
      const projects = payloads.map((p) => this.db.saveProject(p))
      this.commit(
        actor,
        projects.map((p) => p.id),
        before
      )
      return projects
    })
  }
  delete(id: string, expected: string, actor = admin) {
    this.db.atomic(() => {
      const before = this.capture([id])
      this.db.deleteProject(id, expected)
      // Keep referenced originals for rollback. Only current references are served over LAN.
      this.commit(actor, [id], before)
    })
  }
  run(cmd: WorkCommand, actor = admin): WorkResult {
    if (cmd.kind === 'history') return { history: this.list(cmd.before) }
    if (cmd.kind !== 'undo' && cmd.kind !== 'redo' && cmd.kind !== 'restore') throw Error('无效操作')
    return this.db.atomic(() => {
      const redo = cmd.kind === 'redo'
      const restore = cmd.kind === 'restore'
      if (restore && (actor.id !== admin.id || cmd.revision !== this.db.revision))
        throw Error('请主机管理员刷新后再恢复')
      const row = (
        restore
          ? this.db.sql('SELECT * FROM work_log WHERE id=?').get(cmd.id)
          : this.db
              .sql(
                'SELECT * FROM work_log WHERE uid=? AND state=? ORDER BY id ' +
                  (redo ? 'ASC' : 'DESC') +
                  ' LIMIT 1'
              )
              .get(actor.id, cmd.kind)
      ) as Entry | undefined
      if (!row || row.ids === '[]') throw Error(redo ? '没有可重做的操作' : '没有可撤销的项目操作')
      const ids: string[] = JSON.parse(row.ids)
      const now = this.capture(ids)
      if (!restore && JSON.stringify(now) !== (redo ? row.prior : row.next))
        throw Error('项目已被修改，不能覆盖后续编辑。请查看历史记录。')
      const target: RecordSet = JSON.parse(redo ? row.next : row.prior)
      for (const p of now) if (!target.some((t) => t.id === p.id)) this.db.deleteProject(p.id)
      for (const p of target) {
        const exists = now.some((n) => n.id === p.id)
        this.db.saveProject({ ...p, id: exists ? p.id : undefined }, p)
      }
      if (!restore)
        this.db.sql('UPDATE work_log SET state=? WHERE id=?').run(redo ? 'undo' : 'redo', row.id)
      else this.db.sql("UPDATE work_log SET state='log' WHERE uid=? AND state='redo'").run(actor.id)
      this.append(
        actor,
        (restore ? '恢复操作前版本' : redo ? '重做' : '撤销') +
          ' #' +
          row.id +
          ' · ' +
          row.summary.slice(0, 150),
        ids,
        now,
        this.capture(ids),
        restore ? 'undo' : 'log'
      )
      return {}
    })
  }
}

export class Backups {
  readonly path: string
  error = ''
  private running?: Promise<void>
  constructor(private db: StudioDatabase) {
    this.path = join(dirname(db.dbPath), 'daily-backups')
  }
  async list() {
    await mkdir(this.path, { recursive: true })
    return (await readdir(this.path))
      .filter((n) => n.endsWith('.sqlite'))
      .sort()
      .reverse()
  }
  async run(manual = false) {
    if (!this.running)
      this.running = this.create(manual)
        .then(() => {
          this.error = ''
        })
        .catch((e) => {
          this.error = '备份失败，请检查磁盘空间和写入权限'
          throw e
        })
        .finally(() => {
          this.running = undefined
        })
    return this.running
  }
  private async create(manual: boolean) {
    const name = getTodayShanghai() + (manual ? '-' + Date.now() : '') + '.sqlite'
    if ((await this.list()).includes(name)) return
    const dir = join(this.path, 'attachments')
    await mkdir(dir, { recursive: true })
    const temp = join(this.path, randomUUID() + '.tmp')
    this.db.sql('VACUUM INTO ?').run(temp)
    const existing = new Set(await readdir(dir))
    const images = await readdir(this.db.attachmentsDir)
    for (const file of images) {
      if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/i.test(file) || existing.has(file)) continue
      const dest = join(dir, file)
      await copyFile(join(this.db.attachmentsDir, file), dest + '.tmp')
      await rename(dest + '.tmp', dest)
    }
    await rename(temp, join(this.path, name))
  }
}
