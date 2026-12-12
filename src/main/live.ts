import { WebSocket, WebSocketServer } from 'ws'
import type { Server } from 'node:https'
import type { Presence, StudioEvent } from '../shared/types'
import type { Connection } from './team'
import { X509Certificate } from 'node:crypto'
import { checkServerIdentity } from 'node:tls'
import { admin } from './ledger'

export function pinned(cert: string) {
  return {
    ca: cert,
    checkServerIdentity: (hostname: string, peer: import('node:tls').PeerCertificate) => {
      if (!peer.raw.equals(new X509Certificate(cert).raw)) return Error('主机证书不匹配')
      return checkServerIdentity(hostname, peer)
    }
  }
}
type Identity = { id: string; name: string }
type Notify = (e: StudioEvent) => void
function update(who: Identity, p: Partial<Presence>): Presence {
  const valid = (n: unknown) => (typeof n === 'number' && n >= 0 && n <= 1 ? n : undefined)
  return {
    name: who.name,
    id: who.id,
    editing: typeof p.editing === 'string' ? p.editing.slice(0, 80) : undefined,
    view: typeof p.view === 'string' ? p.view.slice(0, 48) : undefined,
    x: valid(p.x),
    y: valid(p.y)
  }
}
export class LiveHub {
  private sockets = new Map<WebSocket, Presence>()
  private host: Presence = admin
  private wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  private timer?: ReturnType<typeof setInterval>
  notify: Notify = () => {}
  listen(server: Server, auth: (s: string) => Identity | undefined) {
    server.on('upgrade', (req, socket, head) => {
      const member = auth(req.headers.authorization ?? '')
      if (!member || req.headers.origin || req.url !== '/live') {
        socket.destroy()
        return
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.revoke(member.id)
        this.sockets.set(ws, update(member, {}))
        ws.on('error', () => ws.terminate())
        let alive = true
        ws.on('pong', () => {
          alive = true
        })
        const timer = setInterval(() => {
          if (!alive) ws.terminate()
          else {
            alive = false
            ws.ping()
          }
        }, 10000)
        ws.on('close', () => {
          clearInterval(timer)
          this.sockets.delete(ws)
          this.schedule()
        })
        ws.on('message', (raw) => {
          if (!this.sockets.has(ws)) return
          try {
            this.sockets.set(ws, update(member, JSON.parse(raw.toString())))
            this.schedule()
          } catch {
            ws.terminate()
          }
        })
        ws.send(JSON.stringify({ type: 'changed' }))
        this.schedule()
      })
    })
  }
  private send(ws: WebSocket, e: StudioEvent) {
    if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 65536) ws.send(JSON.stringify(e))
  }
  changed() {
    for (const ws of this.sockets.keys()) this.send(ws, { type: 'changed' })
  }
  move(p: Partial<Presence>) {
    this.host = update(admin, p)
    this.schedule()
  }
  private schedule() {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.notify({ type: 'peers', peers: [...this.sockets.values()] })
      for (const [ws, p] of this.sockets)
        this.send(ws, {
          type: 'peers',
          peers: [this.host, ...[...this.sockets.values()].filter((item) => item !== p)]
        })
    }, 55)
  }
  revoke(id: string) {
    for (const [ws, p] of this.sockets)
      if (p.id === id) {
        this.sockets.delete(ws)
        ws.terminate()
      }
  }
  online(id: string) {
    return [...this.sockets.values()].some((p) => p.id === id)
  }
  close() {
    this.notify = () => {}
    for (const ws of this.sockets.keys()) ws.terminate()
    this.sockets.clear()
    this.wss.close()
    clearTimeout(this.timer)
  }
}

export class LiveGuest {
  private ws?: WebSocket
  private last: Partial<Presence> = {}
  private timer?: ReturnType<typeof setTimeout>
  constructor(
    private config: Connection,
    private notify: Notify
  ) {
    this.open()
  }
  private open() {
    const { address, port, cert, token } = this.config
    const ws = (this.ws = new WebSocket('wss://' + address + ':' + port + '/live', {
      ...pinned(cert),
      headers: { Authorization: 'Bearer ' + token },
      handshakeTimeout: 5000,
      maxPayload: 65536,
      perMessageDeflate: false
    }))
    ws.on('open', () => this.move(this.last))
    ws.on('error', () => ws.terminate())
    ws.on('message', (data) => {
      if (this.ws !== ws) return
      try {
        const event = JSON.parse(data.toString())
        if (event.type === 'changed' || (event.type === 'peers' && Array.isArray(event.peers)))
          this.notify(event)
      } catch {
        ws.terminate()
      }
    })
    ws.on('close', () => {
      if (this.ws !== ws) return
      this.notify({ type: 'lost' })
      this.timer = setTimeout(() => this.open(), 2400)
    })
  }
  move(p: Partial<Presence>) {
    this.last = p
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(p))
  }
  close() {
    clearTimeout(this.timer)
    const ws = this.ws
    this.ws = undefined
    ws?.terminate()
  }
}
