import { it, expect, describe, beforeEach, afterEach } from 'vitest'
import { join } from 'node:path'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { StudioDatabase } from './database'
import { ledger, Backups } from './ledger'
import { buildPersonTimelineLayout } from '../shared/timeline'
import { batchBars } from '../shared/batch'
import { workbook, parseWorkbook } from '../shared/exchange'
import { waiting } from '../shared/figures'
import type { SaveProjectPayload } from '../shared/types'

describe('studio collaboration workflow', () => {
  let dir: string, db: StudioDatabase, draft: SaveProjectPayload
  const staff = { id: 'member', name: '协作者' }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'studio-ops-'))
    db = new StudioDatabase(join(dir, 'test.sqlite'))
    mkdirSync(db.attachmentsDir)
    const p = db.savePerson({ name: '主责', dailyCapacityMinutes: 480 })
    draft = {
      name: '系列',
      ownerId: p.id,
      color: '#336699',
      notes: '初版',
      startDate: '2026-12-01',
      endDate: '2026-12-01',
      plannedMinutes: 480,
      images: [
        { id: 'a', filename: 'a.png', caption: '', originalName: '参考图', createdAt: '2026-12-01' }
      ],
      items: [
        {
          id: '1',
          name: '隐藏款',
          ownerId: p.id,
          hours: 8,
          status: '模型送审',
          images: ['a'],
          rounds: [
            {
              id: '2',
              stage: '模型送审',
              sent: '2026-12-01',
              feedback: '2026-12-04',
              notes: '修改颜色',
              hours: 2,
              images: ['a']
            }
          ]
        }
      ],
      allocations: [{ personId: p.id, date: '2026-12-01', minutes: 480, note: '建模', tentative: true }]
    }
  })
  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  it('handles multilevel undo/redo including recreation and restorable deletion with the same id', () => {
    const log = ledger(db)
    const [p] = log.save([draft])
    const [next] = log.save([{ ...draft, id: p.id, notes: '修改', expectedUpdatedAt: p.updatedAt }])
    log.delete(p.id, next.updatedAt)
    const deletion = log.list()[0]
    for (let i = 0; i < 3; i++) log.run({ kind: 'undo' })
    expect(db.listProjects()).toHaveLength(0)
    for (let i = 0; i < 3; i++) log.run({ kind: 'redo' })
    expect(db.listProjects()).toHaveLength(0)
    log.run({ kind: 'restore', id: deletion.id, revision: db.revision })
    expect(db.listProjects()[0]).toMatchObject({ id: p.id, items: draft.items, notes: '修改' })
    expect(db.listAllocations()[0].tentative).toBe(true)
    expect(waiting(db.listProjects()[0].items![0].rounds[0], '2026-12-12')).toBe(3)
  })
  it('blocks overwriting peer edits via undo and member history restore', () => {
    const log = ledger(db)
    const [p] = log.save([draft])
    log.save([{ ...draft, id: p.id, notes: '他人修改', expectedUpdatedAt: p.updatedAt }], staff)
    expect(() => log.run({ kind: 'undo' })).toThrow('不能覆盖')
    expect(() => log.run({ kind: 'restore', revision: db.revision, id: 1 }, staff)).toThrow('管理员')
    expect(log.list()[0].actor).toBe('协作者')
  })
  it('rolls back every write when any item in a batch fails', () => {
    const log = ledger(db)
    const [a, b] = log.save([draft, { ...draft, name: 'B' }])
    const version = db.revision
    expect(() =>
      log.save([
        { ...draft, id: a.id, name: 'C' },
        { ...draft, id: b.id, expectedUpdatedAt: 'stale' }
      ])
    ).toThrow()
    expect(db.revision).toEqual(version)
    expect(db.listProjects().map((p) => p.name)).not.toContain('C')
    expect(log.list()).toHaveLength(1)
  })
  it('preserves SKU metadata on move and rejects repeated assignments', () => {
    const p2 = db.savePerson({ name: '新成员', dailyCapacityMinutes: 480 })
    const log = ledger(db)
    log.save([draft])
    const data = db.getSnapshot('test')
    const bars = buildPersonTimelineLayout(data).flatMap((r) => r.bars)
    expect(() => batchBars(bars, data.allocations, 0, draft.ownerId, true)).toThrow('同一天')
    const move = batchBars(bars, data.allocations, 2, p2.id, false)
    const [p] = log.save(move)
    expect(p.ownerId).toBe(p2.id)
    expect(p.items).toEqual(draft.items)
    expect(db.listAllocations()[0]).toMatchObject({ date: '2026-12-03', personId: p2.id })
    expect(() => db.deletePerson(draft.ownerId)).toThrow('款式')
    log.run({ kind: 'undo' })
    expect(() => batchBars(bars, db.listAllocations(), 3, p2.id, true)).toThrow('变化')
    const latest = buildPersonTimelineLayout(db.getSnapshot('test')).flatMap((r) => r.bars)
    log.save(batchBars(latest, db.listAllocations(), 3, p2.id, true))
    expect(db.listProjects()[0].plannedMinutes).toBe(960)
    expect(db.listAllocations().length).toBe(2)
  })
  it('rejects invalid review dates or detached images', () => {
    const round = draft.items![0].rounds[0]
    round.feedback = '2026-11-30'
    expect(() => ledger(db).save([draft])).toThrow('早于')
    round.feedback = ''
    expect(() => ledger(db).save([{ ...draft, images: [] }])).toThrow('图片')
    expect(waiting(round, '2026-12-03')).toBe(2)
  })
  it('writes a reopenable daily backup with images and persistent history', async () => {
    writeFileSync(join(db.attachmentsDir, 'a.png'), 'data')
    ledger(db).save([draft])
    const backups = new Backups(db)
    await backups.run()
    await backups.run()
    const list = await backups.list()
    expect(list).toHaveLength(1)
    const copy = new StudioDatabase(join(backups.path, list[0]))
    try {
      expect(copy.listProjects()[0].items).toEqual(draft.items)
      expect(ledger(copy).list()).toHaveLength(1)
      expect(readFileSync(join(copy.attachmentsDir, 'a.png'), 'utf8')).toBe('data')
    } finally {
      copy.close()
    }
  })
  it('round trips Excel and keeps reviews and attachments on project updates', async () => {
    const log = ledger(db)
    log.save([draft])
    const data = db.getSnapshot('test')
    const bytes = await workbook(data)
    const imported = await parseWorkbook(bytes.buffer as ArrayBuffer, data)
    const [p] = log.save(imported)
    expect(p.items).toEqual(draft.items)
    expect(p.images).toEqual(draft.images)
    expect(db.listAllocations()[0]).toMatchObject(draft.allocations[0])
    await expect(parseWorkbook(bytes.buffer as ArrayBuffer, db.getSnapshot('test'))).rejects.toThrow('更新')
  })
})
