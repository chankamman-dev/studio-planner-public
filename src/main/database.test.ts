import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { StudioDatabase } from './database'
import { buildAddCollaboratorPayload, buildPersonTimelineLayout, buildMoveBarPayload } from '../shared/timeline'
import { loadDemoData } from './demoSeed'

const tempDirs: string[] = []

function makeTempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'studio-planner-test-'))
  tempDirs.push(dir)
  return join(dir, 'test.sqlite')
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('StudioDatabase SQLite persistence & consistency', () => {
  it('persists people, projects, allocations, and settings across close & reopen', () => {
    const dbPath = makeTempDbPath()

    const db1 = new StudioDatabase(dbPath)
    const alice = db1.savePerson({ name: '林小川', dailyCapacityMinutes: 360 })
    expect(db1.getSettings().showOverload).toBe(true)
    db1.saveSettings({ showOverload: false, workdays: [1, 2, 3, 4, 5, 6], defaultDailyCapacityMinutes: 420 })
    const project = db1.saveProject({
      name: '限定手办主体',
      ownerId: alice.id,
      plannedMinutes: 720,
      startDate: '2026-12-07',
      endDate: '2026-12-08',
      color: '#2563EB',
      notes: '测试持久化',
      allocations: [
        { date: '2026-12-07', minutes: 360 },
        { date: '2026-12-08', minutes: 360 }
      ]
    })
    db1.close()

    // Reopen fresh connection on same SQLite file
    const db2 = new StudioDatabase(dbPath)
    const snap = db2.getSnapshot('0.1.0')
    expect(snap.people).toHaveLength(1)
    expect(snap.people[0].name).toBe('林小川')
    expect(snap.projects).toHaveLength(1)
    expect(snap.projects[0].id).toBe(project.id)
    expect(snap.allocations).toHaveLength(2)
    expect(snap.settings.showOverload).toBe(false)
    expect(snap.settings.workdays).toEqual([1, 2, 3, 4, 5, 6])
    expect(snap.settings.defaultDailyCapacityMinutes).toBe(420)
    db2.close()
  })

  it('appends feedback rounds for the same member and preserves each bar after reopening', () => {
    const path = makeTempDbPath()
    const db = new StudioDatabase(path)
    const person = db.savePerson({ name: '模型师', dailyCapacityMinutes: 480 })
    const project = db.saveProject({
      name: '模型', ownerId: person.id, plannedMinutes: 240, color: '#123456', notes: '',
      startDate: '2026-12-07', endDate: '2026-12-07',
      allocations: [{ date: '2026-12-07', minutes: 240, note: 'R1 送审' }]
    })
    for (const startDate of ['2026-12-10', '2026-12-10']) {
      db.saveProject(buildAddCollaboratorPayload({
        project: db.listProjects()[0], collaborator: person, startDate,
        targetMinutes: 240, note: 'R2 反馈', workdays: [1, 2, 3, 4, 5], allAllocations: db.listAllocations()
      }))
    }
    db.close()
    const reopened = new StudioDatabase(path)
    try {
      const allocations = reopened.listAllocations()
      const [row] = buildPersonTimelineLayout({ people: [person], projects: reopened.listProjects(), allocations })
      expect(row.bars.map(bar => [bar.note, bar.startDate, bar.totalMinutes])).toEqual([
        ['R1 送审', '2026-12-07', 240], ['R2 反馈', '2026-12-10', 240], ['R2 反馈 (2)', '2026-12-11', 240]
      ])
      expect(() => buildMoveBarPayload({
        project, sourcePersonId: person.id, targetPersonId: person.id, sourceNote: 'R2 反馈',
        deltaDays: -3, allAllocations: allocations
      })).toThrow(/目标日期/)
    } finally {
      reopened.close()
    }
  })
  it('Scenario 5: moving hours between dates and migrating owner updates allocations atomically', () => {
    const db = new StudioDatabase(makeTempDbPath())
    const p1 = db.savePerson({ name: '林小川', dailyCapacityMinutes: 360 })
    const p2 = db.savePerson({ name: '周念', dailyCapacityMinutes: 360 })

    const proj = db.saveProject({
      name: '盲盒素体',
      ownerId: p1.id,
      plannedMinutes: 360,
      startDate: '2026-12-07',
      endDate: '2026-12-11',
      color: '#0D9488',
      notes: '',
      allocations: [
        { date: '2026-12-08', minutes: 180 }, // Tue 3h
        { date: '2026-12-09', minutes: 180 }  // Wed 3h
      ]
    })

    // Move 3h from Tue (12-08) to Thu (12-10)
    db.saveProject({
      id: proj.id,
      name: proj.name,
      ownerId: p1.id,
      plannedMinutes: 360,
      startDate: '2026-12-07',
      endDate: '2026-12-11',
      color: proj.color,
      notes: '',
      allocations: [
        { date: '2026-12-08', minutes: 0 },   // removed
        { date: '2026-12-09', minutes: 180 },
        { date: '2026-12-10', minutes: 180 }  // moved to Thu
      ]
    })

    const afterMove = db.listAllocations()
    expect(afterMove.map((a) => [a.personId, a.date, a.minutes])).toEqual([
      [p1.id, '2026-12-09', 180],
      [p1.id, '2026-12-10', 180]
    ])

    // Migrate owner from p1 to p2
    db.saveProject({
      id: proj.id,
      name: proj.name,
      ownerId: p2.id,
      plannedMinutes: 360,
      startDate: '2026-12-07',
      endDate: '2026-12-11',
      color: proj.color,
      notes: '',
      allocations: [
        { date: '2026-12-09', minutes: 180 },
        { date: '2026-12-10', minutes: 180 }
      ]
    })

    const afterMigrate = db.listAllocations()
    expect(afterMigrate.every((a) => a.personId === p2.id)).toBe(true)
    expect(afterMigrate).toHaveLength(2)

    // Now p1 has no projects and can be deleted; p2 cannot
    expect(() => db.deletePerson(p2.id)).toThrow(/无法删除/)
    db.deletePerson(p1.id)
    expect(db.listPeople().map((p) => p.id)).toEqual([p2.id])

    // Deleting project removes allocations atomically
    db.deleteProject(proj.id)
    expect(db.listProjects()).toHaveLength(0)
    expect(db.listAllocations()).toHaveLength(0)
    db.close()
  })

  it('rolls back failed project updates without corrupting existing data', () => {
    const db = new StudioDatabase(makeTempDbPath())
    const p1 = db.savePerson({ name: '陈屿', dailyCapacityMinutes: 360 })
    const proj = db.saveProject({
      name: '手办底座',
      ownerId: p1.id,
      plannedMinutes: 480,
      startDate: '2026-12-07',
      endDate: '2026-12-09',
      color: '#D97706',
      notes: '',
      allocations: [
        { date: '2026-12-07', minutes: 240 },
        { date: '2026-12-08', minutes: 240 }
      ]
    })

    // Attempt invalid save: total shrunk to 360 while allocations sum to 480
    expect(() =>
      db.saveProject({
        id: proj.id,
        name: '已修改名字但不应生效',
        ownerId: p1.id,
        plannedMinutes: 360,
        startDate: '2026-12-07',
        endDate: '2026-12-09',
        color: '#D97706',
        notes: '',
        allocations: [
          { date: '2026-12-07', minutes: 240 },
          { date: '2026-12-08', minutes: 240 }
        ]
      })
    ).toThrow(/超过计划总工时/)

    // Original data intact
    expect(db.listProjects()[0].name).toBe('手办底座')
    expect(db.listProjects()[0].plannedMinutes).toBe(480)
    expect(db.listAllocations()).toHaveLength(2)
    db.close()
  })

  it('loads demo data once into empty workspace and refuses duplicate overwrite', () => {
    const db = new StudioDatabase(makeTempDbPath())
    loadDemoData(db)
    expect(db.listPeople()).toHaveLength(3)
    expect(db.listProjects()).toHaveLength(4)
    expect(() => loadDemoData(db)).toThrow(/已有人员或项目数据/)
    db.close()
  })

  it('persists modelGroup and tentative allocations across reloads', () => {
    const dbPath = makeTempDbPath()
    const db1 = new StudioDatabase(dbPath)
    const p1 = db1.savePerson({ name: '陈淦民', dailyCapacityMinutes: 480 })
    db1.saveProject({
      name: '预估反馈测试',
      ownerId: p1.id,
      plannedMinutes: 960,
      startDate: '2026-12-07',
      endDate: '2026-12-08',
      color: '#2563EB',
      notes: '',
      modelGroup: '原型三组-淦民',
      allocations: [
        { personId: p1.id, date: '2026-12-07', minutes: 480, note: '正式', tentative: false },
        { personId: p1.id, date: '2026-12-08', minutes: 480, note: '品牌方反馈', tentative: true }
      ]
    })
    db1.close()

    const db2 = new StudioDatabase(dbPath)
    expect(db2.listProjects()[0].modelGroup).toBe('原型三组-淦民')
    const allocs = db2.listAllocations()
    expect(allocs).toHaveLength(2)
    expect(allocs[0].tentative).toBe(false)
    expect(allocs[1].tentative).toBe(true)
    db2.close()
  })
})
