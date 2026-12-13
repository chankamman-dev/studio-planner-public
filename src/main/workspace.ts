import { rankNetworks } from './networks'
import { LiveGuest } from './live'
import { ledger, Backups } from './ledger'
import { projectInput } from './projectInput'
import type { Presence, StudioEvent, WorkCommand, WorkResult, WorkspaceSnapshot } from '../shared/types'
import { createHash } from 'node:crypto'
import { unlinkSync } from 'node:fs'
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { X509Certificate } from 'node:crypto'
import type { TeamCommand, TeamStatus } from '../shared/types'
import type { AttachmentStore } from './attachments'
import type { StudioDatabase } from './database'
import { makeHost, TeamClient, TeamHost, type Connection, type HostConfig } from './team'

interface Preferences {
  host?: HostConfig
  last?: Connection
}

export class Workspace {
  private prefsPath = join(app.getPath('userData'), 'team.dat')
  private host?: TeamHost
  private busy = false
  client?: TeamClient

  private guest?: LiveGuest
  private cached?: WorkspaceSnapshot
  private backups: Backups
  private cacheFile = join(app.getPath('userData'), 'offline.dat')
  private schedule: ReturnType<typeof setInterval>
  constructor(
    private db: StudioDatabase,
    private files: AttachmentStore,
    private notify: (event: StudioEvent) => void
  ) {
    ledger(db)
    let started = !db.isEmpty()
    db.onChange = () => {
      if (!started) {
        started = true
        daily()
      }
      this.host?.live.changed()
      if (this.host) this.notify({ type: 'changed' })
    }
    this.backups = new Backups(db)
    const daily = () => {
      if (!db.isEmpty()) void this.backups.run().catch(() => this.notify({ type: 'changed' }))
    }
    daily()
    this.schedule = setInterval(daily, 15 * 60 * 1000)
    app.once('before-quit', () => {
      db.onChange = undefined
      clearInterval(this.schedule)
    })
  }

  move(p: Partial<Presence>) {
    this.guest?.move(p)
    this.host?.live.move(p)
  }
  get offline() {
    return !!this.cached
  }
  writable() {
    if (this.offline) throw Error('离线缓存仅供查看，请重新连接主机')
  }
  async work(cmd: WorkCommand): Promise<WorkResult> {
    this.writable()
    if (this.client) return this.client.call('/work', cmd)
    if (cmd.kind === 'backup' || cmd.kind === 'backups') {
      if (cmd.kind === 'backup') await this.backups.run(true)
      return { path: this.backups.path, backups: await this.backups.list() }
    }
    if (cmd.kind === 'batch') {
      ledger(this.db).save(cmd.projects.map((p) => projectInput(p, this.files)))
      return {}
    }
    return ledger(this.db).run(cmd)
  }

  private profile(config: Connection) {
    return createHash('sha256').update(config.token).digest('hex').slice(0, 20)
  }
  private clearCache() {
    if (existsSync(this.cacheFile)) unlinkSync(this.cacheFile)
  }
  private remember(data: WorkspaceSnapshot, client: TeamClient) {
    data.meta.profile = this.profile(client.config)
    try {
      const bytes = safeStorage.encryptString(
        JSON.stringify({ ...data, meta: { ...data.meta, cachedAt: new Date().toISOString() } })
      )
      writeFileSync(this.cacheFile + '.tmp', bytes)
      renameSync(this.cacheFile + '.tmp', this.cacheFile)
    } catch {
      data.meta.backupError = '无法保存离线缓存'
    }
  }

  private load(): Preferences {
    if (!existsSync(this.prefsPath)) return {}
    return JSON.parse(safeStorage.decryptString(readFileSync(this.prefsPath)))
  }

  private save(prefs: Preferences) {
    const temp = this.prefsPath + '.tmp'
    writeFileSync(temp, safeStorage.encryptString(JSON.stringify(prefs)))
    renameSync(temp, this.prefsPath)
  }

  private networks() {
    return rankNetworks(networkInterfaces())
  }

  private status(): TeamStatus {
    const {last,host}=this.load()
    const networks=this.networks()
    const addresses=networks.map(n=>n.address)
    return {
      mode: this.host ? 'host' : this.client || this.cached ? 'member' : 'local',
      addresses, networks, previousAddress:host?.address,
      pending:this.host?.pendingInvite,offline:this.offline,
      cacheAvailable:!!last&&existsSync(this.cacheFile),
      name: this.client?.config.name ?? (this.cached ? last?.name : undefined),
      address:
        this.host?.config.address ??
        this.client?.config.address ??
        (this.cached ? last?.address : undefined),
      remembered: last ? last.name + ' · ' + last.address : undefined,
      members: this.host?.members ?? []
    }
  }

  async command(cmd: TeamCommand): Promise<TeamStatus> {
    if (cmd.action === 'status') return this.status()
    if (cmd.action === 'inspect') return {...this.status(),target:TeamClient.inspect(cmd.invitation)}
    if (this.busy) throw new Error('正在切换工作区')
    this.busy = true
    try {
      const prefs = this.load()
      if (cmd.action === 'stop' || cmd.action === 'leave') {
        this.stop()
      } else if (cmd.action === 'invite' && this.host) {
        const invitation=this.host.invite(cmd.name)
        return {...this.status(), invitation}
      } else if (cmd.action === 'cancelInvite' && this.host) {
        this.host.cancelInvite()
      } else if (cmd.action === 'revoke' && this.host) {
        this.host.revoke(cmd.id)
      } else if (this.host || this.client || (this.cached && cmd.action !== 'resume')) {
        throw new Error('请先退出当前协作')
      } else if (cmd.action === 'host') {
        if (!this.networks().some(n=>n.address===cmd.address)) throw new Error('请选择可用的局域网地址')
        let config = prefs.host
        if (
          !config ||
          config.address !== cmd.address ||
          Date.parse(new X509Certificate(config.cert).validTo) <= Date.now()
        ) {
          config = await makeHost(cmd.address)
        }
        const host = new TeamHost(config, this.db, this.files, (next) =>
          this.save({ ...prefs, host: next })
        )
        host.live.notify = this.notify
        try { await host.start() } catch(e) {
          host.stop()
          if ((e as NodeJS.ErrnoException).code==='EADDRINUSE') throw Error('端口 47823 已占用，请检查是否已有共享服务在运行')
          throw Error('未能开启共享，请确认所选网卡仍连接办公室网络')
        }
        try {
          this.save({ ...prefs, host: config })
        } catch (error) {
          host.stop()
          throw error
        }
        this.host = host
      } else if (cmd.action === 'forget') {
        this.clearCache()
        this.save({ ...prefs, last: undefined })
      } else if (cmd.action === 'cache') {
        if (!existsSync(this.cacheFile) || !prefs.last) throw Error('未找到上次的离线排期')
        const cache = JSON.parse(
          safeStorage.decryptString(readFileSync(this.cacheFile))
        ) as WorkspaceSnapshot
        if (!cache.meta.cachedAt || cache.meta.profile !== this.profile(prefs.last))
          throw Error('离线排期不属于当前连接')
        cache.meta.appVersion = app.getVersion()
        this.cached = cache
      } else if (cmd.action === 'join' || cmd.action === 'resume') {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统无法安全保存连接凭据')
        const guest =
          cmd.action === 'join'
            ? await TeamClient.join(cmd.invitation)
            : prefs.last && new TeamClient(prefs.last)
        if (!guest) throw new Error('需要新的邀请')
        this.save({ ...prefs, last: guest.config })
        if (cmd.action === 'join') this.clearCache()
        const initial = await guest.snapshot().catch((err) => {
          if (err.message.includes('拒绝')) this.clearCache()
          throw err
        })
        if (initial) this.remember(initial, guest)
        this.cached = undefined
        this.client = guest
        this.guest = new LiveGuest(guest.config, this.notify)
      }
      return this.status()
    } finally {
      this.busy = false
    }
  }

  stop() {
    this.cached = undefined
    this.guest?.close()
    this.guest = undefined
    this.host?.stop()
    this.host = undefined
    this.client = undefined
  }

  adminOnly() {
    this.writable()
    if (this.client) throw new Error('请由主机管理员操作')
  }

  async snapshot(since?: string) {
    if (this.cached) return this.cached
    const client = this.client
    if (client) {
      const result = await client.snapshot(since).catch((err) => {
        if (this.client === client && err.message.includes('拒绝')) this.clearCache()
        throw err
      })
      if (client !== this.client) return null
      if (result) {
        result.meta.appVersion = app.getVersion()
        result.meta.mode = 'member'
        this.remember(result, client)
      }
      return result
    }
    if (since === this.db.revision) return null
    const result = this.db.getSnapshot(app.getVersion())
    result.meta.activity = ledger(this.db).list(undefined, 30)
    result.meta.backupError = this.backups.error
    result.meta.mode = this.host ? 'host' : 'local'
    return result
  }
}
