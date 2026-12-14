import { createHash, randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { createServer, request, type Server } from 'node:https'
import { LiveHub, pinned } from './live'
import { ledger } from './ledger'
import type { WorkCommand } from '../shared/types'
import { isIPv4 } from 'node:net'
import { generate } from 'selfsigned'
import type { Project, ProjectImage, WorkspaceSnapshot } from '../shared/types'
import type { AttachmentStore } from './attachments'
import type { StudioDatabase } from './database'
import { projectInput } from './projectInput'

const MAX_BYTES = 30 * 1024 * 1024
const secret = () => randomBytes(32).toString('base64url')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const expired = '邀请无效、已使用或已过期，请联系管理员重新邀请'
const denied = '访问已被拒绝，请联系主机管理员重新邀请'

interface Member {
  id: string
  name: string
  hash: string
}
export interface HostConfig {
  address: string
  key: string
  cert: string
  members: Member[]
}
export interface Connection {
  address: string
  port: number
  cert: string
  token: string
  name: string
}

export function privateAddress(address: string): boolean {
  return isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.1$)/.test(address)
}

export async function makeHost(address: string): Promise<HostConfig> {
  if (!privateAddress(address)) throw new Error('请选择局域网 IPv4 地址')
  const keys = await generate([{ name: 'commonName', value: 'Studio Planner' }], {
    algorithm: 'sha256',
    keyType: 'ec',
    curve: 'P-256',
    notBeforeDate: new Date(Date.now() - 3600000),
    notAfterDate: new Date(Date.now() + 365 * 86400000),
    extensions: [
      { name: 'basicConstraints', cA: true, pathLenConstraint: 0 },
      { name: 'keyUsage', digitalSignature: true, keyCertSign: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [{ type: 7, ip: address }] }
    ]
  })
  return { address, key: keys.private, cert: keys.cert, members: [] }
}

async function readBody(stream: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new Error('数据太大，请减小图片或项目大小')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

type Files = Pick<
  AttachmentStore,
  'isSafeFilename' | 'resolveSafePath' | 'resolveOrCreateThumbPath' | 'saveFromDataUrl' | 'removeFile'
>

export class TeamHost {
  readonly live = new LiveHub()
  private server?: Server
  private pending?: { hash: string; name: string; expires: number; code:string }
  private seen = new Map<string, number>()
  private staged = new Map<string, string>()
  private port = 0

  constructor(
    readonly config: HostConfig,
    private db: StudioDatabase,
    private files: Files,
    private persist: (next: HostConfig) => void
  ) {}

  get members() {
    return this.config.members.map(({ id, name }) => ({
      id,
      name,
      online: this.live.online(id) || Date.now() - (this.seen.get(id) ?? 0) < 10000
    }))
  }

  invite(name: string): string {
    name = name.trim()
    if (!name || name.length > 32 || this.members.some((m) => m.name === name)) {
      throw new Error('请填写未使用的成员名称（1 至 32 字）')
    }
    const token = secret()
    const cert = new X509Certificate(this.config.cert).raw.toString('base64url')
    const code = ['SP1', this.config.address, this.port, cert, token].join(':')
    this.pending = { hash: digest(token), name, expires: Date.now() + 15 * 60000, code }
    return code
  }

  get pendingInvite() {
    if (!this.pending) return
    const {name,expires,code}=this.pending
    if (expires <= Date.now()) {this.pending=undefined; return}
    return {name,expires,code}
  }

  cancelInvite(){
    this.pending=undefined
  }

  private updateMembers(members: Member[]) {
    this.persist({ ...this.config, members })
    this.config.members = members
  }

  revoke(id: string) {
    this.updateMembers(this.config.members.filter((m) => m.id !== id))
    this.live.revoke(id)
    this.seen.delete(id)
    this.clearStaged(id)
  }

  private clearStaged(id?: string) {
    for (const [file, owner] of this.staged) {
      if (id && id !== owner) continue
      this.staged.delete(file)
      if (!this.linked(file)) this.files.removeFile(file)
    }
  }

  private refs?: { revision: string; images: Set<string> }
  private linked(filename: string) {
    const revision = this.db.revision
    if (this.refs?.revision !== revision)
      this.refs = {
        revision,
        images: new Set(this.db.listProjects().flatMap((p) => p.images.map((i) => i.filename)))
      }
    return this.refs.images.has(filename)
  }

  private exchange(token: string) {
    const invite = this.pending
    if (!invite || invite.expires <= Date.now() || invite.hash !== digest(token)) throw new Error(expired)
    const access = secret()
    this.updateMembers([
      ...this.config.members,
      { id: randomUUID(), name: invite.name, hash: digest(access) }
    ])
    this.pending = undefined
    return { token: access, name: invite.name }
  }

  async start(port = 47823): Promise<void> {
    const { cert, key, address } = this.config
    const server = createServer(
      { cert, key, minVersion: 'TLSv1.2', requestTimeout: 30000 },
      async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Content-Type', 'application/json')
        const fail = (status: number, error: string) => {
          res.statusCode = status
          res.end(JSON.stringify({ error }))
        }
        try {
          const path = req.url
          if (
            req.method !== 'POST' ||
            req.headers.origin ||
            req.headers['content-type'] !== 'application/json'
          ) {
            return fail(403, denied)
          }
          const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
          if (!token || this.server !== server) return fail(401, denied)
          if (path === '/join') {
            res.end(JSON.stringify(this.exchange(token)))
            return
          }
          const hash = digest(token)
          const member = this.config.members.find((m) => m.hash === hash)
          if (!member) return fail(401, denied)
          const bytes = await readBody(req, path === '/upload' ? MAX_BYTES : 4 * 1024 * 1024)
          // Recheck after reading a potentially slow upload, before any writes.
          if (this.server !== server || !this.config.members.includes(member)) return fail(401, denied)
          this.seen.set(member.id, Date.now())
          const body = JSON.parse(bytes.toString())
          if (path === '/media') {
            const file = body.filename
            if (
              !this.files.isSafeFilename(file) ||
              !(this.staged.get(file) === member.id || this.linked(file))
            ) {
              return fail(404, '图片不存在')
            }
            const src = body.thumb
              ? this.files.resolveOrCreateThumbPath(file)
              : this.files.resolveSafePath(file)
            if (!src || statSync(src).size > MAX_BYTES) return fail(404, '图片不存在或过大')
            res.setHeader('Content-Type', 'application/octet-stream')
            res.end(readFileSync(src))
            return
          }
          const data = this.execute(path, member, body)
          res.end(JSON.stringify(data))
        } catch (e) {
          const msg = e instanceof Error ? e.message : ''
          fail(
            400,
            /[\u4e00-\u9fff]/.test(msg) && !/SQLITE|ENOENT|EACCES|EPERM|[\\/]/.test(msg)
              ? msg
              : '请求失败，请检查数据格式和主机存储'
          )
        }
      }
    )
    this.live.listen(server, (auth) => {
      if (this.server !== server || !auth.startsWith('Bearer ')) return
      const hash = digest(auth.slice(7))
      return this.config.members.find((m) => m.hash === hash)
    })
    server.maxConnections = 100
    server.setTimeout(30000)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, address, () => {
        this.server = server
        this.port = (server.address() as { port: number }).port
        resolve()
      })
    })
  }

  private execute(path: string | undefined, member: Member, body: Record<string, unknown>) {
    switch (path) {
      case '/snapshot': {
        if (body.since === this.db.revision) return null
        const result = this.db.getSnapshot('')
        result.meta = {
          ...result.meta,
          activity: ledger(this.db).list(undefined, 30),
          dbPath: '',
          attachmentsDir: '',
          mode: 'member'
        }
        return result
      }
      case '/work':
      case '/save': {
        if (path === '/work' && body.kind !== 'batch') {
          return ledger(this.db).run(body as WorkCommand, member)
        }
        const raw = path === '/save' ? [body] : body.projects
        if (!Array.isArray(raw) || raw.length > 500) throw Error('批量操作格式无效')
        const payloads = raw.map((item) => projectInput(item, this.files))
        // An older client groups clips by note alone. Never silently join a split project on save.
        if (
          body.segmentSupport !== true &&
          this.db.listAllocations().some((a) => a.segmentId && payloads.some((p) => p.id === a.projectId))
        ) {
          throw Error('项目含有已切开的排期，请更新 Studio Planner 后再编辑')
        }
        for (const payload of payloads)
          for (const image of payload.images ?? []) {
            if (!(this.staged.get(image.filename) === member.id || this.linked(image.filename))) {
              throw new Error('附件已失效，请重新选择图片')
            }
          }
        const saved = ledger(this.db).save(payloads, member)
        for (const project of saved) for (const file of project.images) this.staged.delete(file.filename)
        return path === '/save' ? saved[0] : {}
      }
      case '/delete': {
        if (typeof body.id !== 'string' || typeof body.expected !== 'string')
          throw new Error('缺少项目版本')
        ledger(this.db).delete(body.id, body.expected, member)
        return null
      }
      case '/upload': {
        if (typeof body.dataUrl !== 'string' || typeof body.name !== 'string')
          throw new Error('图片格式无效')
        if ([...this.staged.values()].filter((id) => id === member.id).length >= 20) {
          throw new Error('待保存的图片已达上限，请先保存或移除图片')
        }
        const img = this.files.saveFromDataUrl(body.dataUrl, body.name)
        this.staged.set(img.filename, member.id)
        return img
      }
      case '/discard':
        if (typeof body.filename === 'string' && this.staged.get(body.filename) === member.id) {
          this.staged.delete(body.filename)
          if (!this.linked(body.filename)) this.files.removeFile(body.filename)
        }
        return null
      default:
        throw new Error('成员无此权限')
    }
  }

  stop() {
    this.live.close()
    this.server?.close()
    this.server?.closeAllConnections()
    this.server = undefined
    this.pending = undefined
    this.clearStaged()
  }
}

export class TeamClient {
  constructor(readonly config: Connection) {}

  private static parse(code: string) {
    const [tag, address, port, cert, token, extra] = code.trim().split(':')
    if (
      tag !== 'SP1' ||
      !privateAddress(address) ||
      !/^\d{1,5}$/.test(port) ||
      +port < 1 || +port > 65535 ||
      !/^[\w-]{80,4096}$/.test(cert) ||
      !/^[\w-]{43}$/.test(token) ||
      extra !== undefined
    ) {
      throw new Error('请粘贴主机生成的完整邀请')
    }
    try {
      const parsed = new X509Certificate(Buffer.from(cert, 'base64url'))
      if(!parsed.checkIP(address)||Date.parse(parsed.validTo)<=Date.now()) throw Error()
      return {address,port:+port,cert:parsed.toString(),token,name:''}
    } catch {
      throw Error('邀请中的主机信息无效或已过期，请让管理员重新生成')
    }
  }

  static inspect(code:string){
    const {address,port}=TeamClient.parse(code)
    return address+':'+port
  }

  static async join(code: string) {
    const client = new TeamClient(TeamClient.parse(code))
    const session = await client.call<{ token: string; name: string }>('/join', {})
    client.config.name = session.name
    client.config.token = session.token
    return client
  }

  call<T>(path: string, data: unknown): Promise<T> {
    const { address, port, token, cert } = this.config
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: address,
          port,
          method: 'POST',
          path,
          ...pinned(cert),
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          signal: AbortSignal.timeout(path === '/snapshot' ? 5500 : 30000)
        },
        async (res) => {
          try {
            const bytes = await readBody(res, MAX_BYTES)
            if (res.statusCode !== 200) throw new Error(JSON.parse(bytes.toString()).error || denied)
            resolve(path === '/media' ? bytes : JSON.parse(bytes.toString()))
          } catch (e) {
            reject(e)
          }
        }
      )
      req.on('error', () => reject(new Error('无法连接或验证主机，请检查网络和共享状态')))
      const write = path === '/save' || path === '/work'
      req.end(
        JSON.stringify(write && data && typeof data === 'object' ? { ...data, segmentSupport: true } : data)
      )
    })
  }

  snapshot(since?: string) {
    return this.call<WorkspaceSnapshot | null>('/snapshot', { since })
  }
  save(data: unknown) {
    return this.call<Project>('/save', data)
  }
  upload(dataUrl: string, name: string) {
    return this.call<ProjectImage>('/upload', { dataUrl, name })
  }
}
