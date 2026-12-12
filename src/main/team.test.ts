import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StudioDatabase } from './database'
import { TeamClient, TeamHost, makeHost } from './team'
import type { SaveProjectPayload } from '../shared/types'

describe('LAN workspace over HTTPS', () => {
  let dir: string, db: StudioDatabase, host: TeamHost, one: TeamClient, two: TeamClient
  let draft: SaveProjectPayload
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'planner-lan-'))
    db = new StudioDatabase(join(dir, 'test.sqlite'))
    const person = db.savePerson({ name: '设计师', dailyCapacityMinutes: 480 })
    draft = {
      ownerId: person.id,
      name: '演示',
      color: '#336699',
      notes: '',
      plannedMinutes: 480,
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      allocations: [{ date: '2026-12-10', minutes: 480, tentative: true }]
    }
    const resolve = (file: string) => (existsSync(join(dir, file)) ? join(dir, file) : null)
    host = new TeamHost(
      await makeHost('127.0.0.1'),
      db,
      {
        isSafeFilename: (name) => name === 'a.png',
        resolveSafePath: resolve,
        resolveOrCreateThumbPath: resolve,
        saveFromDataUrl: (data, name) => {
          writeFileSync(join(dir, 'a.png'), data)
          return { id: 'a', filename: 'a.png', originalName: name ?? '', caption: '', createdAt: '' }
        },
        removeFile: (name) => unlinkSync(join(dir, name))
      },
      () => {}
    )
    await host.start(0)
    one = await TeamClient.join(host.invite('小李'))
    two = await TeamClient.join(host.invite('小杨'))
  })
  afterEach(() => {
    host?.stop()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('syncs changes and rejects stale updates, deletes and undos', async () => {
    const project = await one.save(draft)
    const first = (await two.snapshot())!
    expect(first.meta.dbPath).toBe('')
    expect(first.allocations[0].tentative).toBe(true)
    expect(await one.snapshot(first.meta.revision)).toBeNull()
    const edit = { ...draft, id: project.id, expectedUpdatedAt: project.updatedAt }
    const results = await Promise.allSettled([
      one.save({ ...edit, notes: 'A' }),
      two.save({ ...edit, notes: 'B' })
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await expect(one.save(edit)).rejects.toThrow('修改')
    await expect(two.save({ ...draft, id: project.id })).rejects.toThrow('版本')
    await expect(two.call('/delete', { id: project.id, expected: project.updatedAt })).rejects.toThrow(
      '未删除'
    )
    const next = (await two.snapshot(first.meta.revision))!
    expect(next.projects[0].updatedAt).not.toEqual(project.updatedAt)
    expect(db.listProjects()[0]).toEqual(next.projects[0])
    await one.call('/delete', { id: project.id, expected: next.projects[0].updatedAt })
    expect((await two.snapshot())!.projects).toEqual([])
  })

  it('does not block edits to unrelated projects or changes from the admin', async () => {
    const p = db.saveProject(draft)
    await one.save({ ...draft, name: '另一个' })
    await two.save({ ...draft, id: p.id, expectedUpdatedAt: p.updatedAt, name: '新名称' })
    expect((await one.snapshot())!.projects.map((x) => x.name)).toContain('新名称')
  })

  it('enforces one-time invitations, expiry, admin rights, certificate trust and revocation', async () => {
    const canceled=host.invite('撤销测试')
    expect(TeamClient.inspect(canceled)).toContain('127.0.0.1:')
    expect(host.pendingInvite?.name).toBe('撤销测试')
    host.cancelInvite()
    await expect(TeamClient.join(canceled)).rejects.toThrow('过期')
    const timed = host.invite('过期测试')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60000)
    try {
      expect(host.pendingInvite).toBeUndefined()
      await expect(TeamClient.join(timed)).rejects.toThrow('过期')
    } finally {
      clock.mockRestore()
    }
    const code = host.invite('同事')
    await TeamClient.join(code)
    await expect(TeamClient.join(code)).rejects.toThrow('过期')
    await expect(one.call('/settings', {})).rejects.toThrow('权限')
    const impostor = new TeamClient({ ...one.config, cert: (await makeHost('127.0.0.1')).cert })
    await expect(impostor.snapshot()).rejects.toThrow('验证')
    host.revoke(host.members[0].id)
    await expect(one.snapshot()).rejects.toThrow('拒绝')
    expect(await two.snapshot()).toBeTruthy()
  })

  it('restricts staged files to the uploader and shares saved images', async () => {
    const img = await one.upload('fake bytes', '测试.png')
    await expect(two.call('/media', img)).rejects.toThrow('图片')
    await expect(two.save({ ...draft, images: [img] })).rejects.toThrow('附件')
    await one.save({ ...draft, images: [img] })
    await one.call('/discard', img)
    expect((await two.call<Buffer>('/media', img)).toString()).toEqual('fake bytes')
    await expect(two.call('/media', { filename: '../test.sqlite' })).rejects.toThrow('图片')
  })
})
