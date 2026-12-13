import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  LockKeyhole,
  Monitor,
  UserPlus,
  Wifi
} from 'lucide-react'
import type { TeamCommand, TeamStatus } from '@shared/types'
import { CompanionDialog } from './Guide'

type Route = 'pick' | 'host' | 'join'
export function TeamModal({
  onClose,
  onSwitch,
  joinDirect
}: {
  onClose: () => void
  onSwitch: (mode: TeamStatus['mode'], message?: string) => void
  joinDirect: boolean
}) {
  const [route, setRoute] = useState<Route>(joinDirect ? 'join' : 'pick')
  const [info, setInfo] = useState<TeamStatus>()
  const [address, setAddress] = useState('')
  const [name, setName] = useState('')
  const [incoming, setIncoming] = useState('')
  const [target, setTarget] = useState('')
  const [invalid, setInvalid] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, tick] = useState(Date.now())
  const sequence = useRef(0)

  useEffect(() => {
    let active = true
    const check = async () => {
      const seq = sequence.current
      const res = await window.studioApi.team({ action: 'status' })
      if (!active || seq !== sequence.current) return
      if (res.data) {
        const data = res.data
        setInfo(data)
        setAddress((current) => {
          if (data.addresses.includes(current)) return current
          return (
            data.networks.find((n) => n.address === data.previousAddress)?.address ||
            data.networks.find((n) => !n.virtual)?.address ||
            ''
          )
        })
      } else setError(res.error || '读取协作状态失败')
    }
    if (busy) return
    void check()
    const timer = setInterval(check, 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [busy])
  useEffect(() => {
    if (!info?.pending) return
    tick(Date.now())
    const t = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(t)
  }, [info?.pending?.expires])
  useEffect(() => {
    if (!incoming.trim()) return
    let alive = true
    const t = setTimeout(async () => {
      const r = await window.studioApi.team({ action: 'inspect', invitation: incoming })
      if (!alive) return
      if (r.data?.target) setTarget(r.data.target)
      else setInvalid(r.error || '邀请格式有误')
    }, 150)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [incoming])

  function change(code: string) {
    setTarget('')
    setError('')
    setInvalid('')
    setIncoming(code.trim())
  }
  function go(next: Route) {
    change('')
    setRoute(next)
  }
  async function run(cmd: TeamCommand) {
    if (busy) return
    sequence.current++
    setBusy(true)
    setError('')
    try {
      const r = await window.studioApi.team(cmd)
      if (!r.data) {
        setError(r.error || '操作未完成')
        return
      }
      const next = r.data
      setInfo(next)
      if (cmd.action === 'invite') {
        setCopied(false)
        setName('')
      }
      if (info?.mode !== next.mode || info?.offline !== next.offline)
        onSwitch(
          next.mode,
          next.mode === 'member'
            ? next.offline
              ? '已打开离线快照，仅供查看'
              : '已加入工作区 · ' + next.name + '，保存后自动同步'
            : next.mode === 'local'
              ? '已返回本机工作区'
              : undefined
        )
    } catch {
      setError('无法连接桌面服务')
    } finally {
      setBusy(false)
    }
  }
  const net = info?.networks.find((n) => n.address === address)
  const pending = info?.pending
  const seconds = pending ? Math.max(0, Math.ceil((pending.expires - now) / 1000)) : 0
  const changed = !!info?.previousAddress && address !== info.previousAddress
  const again = info?.remembered
  return (
    <CompanionDialog title="局域网协作" close={onClose} busy={busy} className="team-modal">
      {!info && !error && <p>正在查看网络状态…</p>}
      {info?.mode === 'local' && route === 'pick' && (
        <>
          <div className="team-intro">
            <h2>一起安排团队项目</h2>
            <p>两台电脑先连入同一办公室网络，再选择你的角色。</p>
          </div>
          {again && (
            <section className="team-section">
              <strong>上次的工作区 · {again}</strong>
              <div className="team-row">
                <button className="btn btn-primary" disabled={busy} onClick={() => run({ action: 'resume' })}>
                  重新连接
                </button>
                {info.cacheAvailable && (
                  <button className="btn" disabled={busy} onClick={() => run({ action: 'cache' })}>
                    离线查看
                  </button>
                )}
                <button
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('将删除本机记住的连接和离线快照。再次加入需要新的邀请，确定忘记？'))
                      void run({ action: 'forget' })
                  }}
                >
                  忘记连接
                </button>
              </div>
            </section>
          )}
          <div className="role-choices">
            <button onClick={() => go('host')} disabled={busy}>
              <Monitor />
              <b>邀请同事</b>
              <span>共享这台电脑的项目和参考图，管理加入的成员。</span>
              <strong>
                选择网络 <ArrowRight size={15} />
              </strong>
            </button>
            <button onClick={() => go('join')} disabled={busy}>
              <UserPlus />
              <b>我有邀请</b>
              <span>粘贴同事发来的一次性邀请。本机项目和图片不会上传。</span>
              <strong>
                粘贴邀请 <ArrowRight size={15} />
              </strong>
            </button>
          </div>
        </>
      )}
      {info?.mode === 'local' && route !== 'pick' && (
        <button className="back-role" disabled={busy} onClick={() => go('pick')}>
          <ArrowLeft size={14} />
          返回协作首页
        </button>
      )}
      {info?.mode === 'local' && route === 'host' && (
        <>
          <div className="team-intro">
            <h2>选择办公室网络</h2>
            <p>开启共享后，再为同事生成一次性邀请。共享期间请保持这台电脑和软件运行。</p>
          </div>
          <section className="team-section">
            <strong className="team-row">
              <Wifi size={16} />
              同事如何连接这台电脑
            </strong>
            {!info.networks.length ? (
              <div role="alert">没有找到局域网地址。连接办公室网络后将自动刷新。</div>
            ) : (
              <>
                <select
                  aria-label="主机 IP"
                  disabled={busy}
                  className="input"
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value)
                    setError('')
                  }}
                >
                  {!address && <option value="">请选择可供同事连接的网卡</option>}
                  {info.networks.map((n) => (
                    <option value={n.address} key={n.address}>
                      {n.name} · {n.address}
                      {n.address === info.previousAddress
                        ? '（上次使用）'
                        : n.virtual
                          ? '（可能为虚拟网卡）'
                          : ''}
                    </option>
                  ))}
                </select>
                <small>
                  {net?.virtual || !net
                    ? '可能是虚拟网络。请确认同事可访问此地址，优先选择办公室 Wi-Fi 或以太网。'
                    : net.address === info.previousAddress
                      ? '已选上次使用的地址。请确认仍在同一个网络。'
                      : '已优先列出常规网卡。请选择与同事同一网络的地址。'}{' '}
                  端口 TCP 47823
                </small>
              </>
            )}
            {changed && (
              <div className="team-warning">
                上次使用 {info.previousAddress}。改用新地址后，需要重新邀请原有成员。
              </div>
            )}
          </section>
          <div className="team-permissions">
            <b>共享范围</b> · 受邀成员可以查看、新建、编辑和删除全部项目及参考图。人员和工作设置只由你管理。
          </div>
          <button
            className="btn btn-primary"
            disabled={!net || busy}
            onClick={() => {
              if (!changed || window.confirm('更换主机地址会使原成员连接失效，继续开启共享？'))
                void run({ action: 'host', address })
            }}
          >
            开启共享
          </button>
        </>
      )}
      {info?.mode === 'local' && route === 'join' && (
        <>
          <div className="team-intro">
            <h2>加入同事的工作区</h2>
            <p>让管理员在「协作 → 邀请同事」中生成邀请，私下发给你。</p>
          </div>
          <section className="team-section">
            <div className="team-row">
              <b className="team-grow">一次性邀请</b>
              <button
                className="btn btn-sm"
                disabled={busy}
                onClick={async () => {
                  try {
                    const code = await navigator.clipboard.readText()
                    if (!code.trim().startsWith('SP1:')) {
                      change('')
                      setError('剪贴板中没有 SP1 邀请，请重新复制。')
                      return
                    }
                    change(code)
                  } catch {
                    setError('请在输入框中按 Ctrl+V 粘贴。')
                  }
                }}
              >
                <ClipboardPaste size={14} />
                从剪贴板粘贴
              </button>
            </div>
            <textarea
              aria-label="一次性邀请"
              maxLength={5000}
              disabled={busy}
              className="input"
              spellCheck={false}
              placeholder="粘贴以 SP1: 开头的完整邀请"
              value={incoming}
              onChange={(e) => change(e.target.value)}
            />
            {invalid && (
              <div role="alert" className="sp-error">
                {invalid}
              </div>
            )}
            {target && (
              <div className="join-check" role="status">
                <CheckCircle2 size={17} />
                目标主机 {target} · 格式已检查，加入时验证有效期
              </div>
            )}
          </section>
          <div className="team-permissions">
            只接受可信同事的邀请。加入后可共同编辑主机上的全部项目，本机排期和图片留在本机。
            {again && '加入新团队会替换上次记住的连接和快照。'}
          </div>
          <button
            className="btn btn-primary"
            disabled={busy || !target}
            onClick={() => run({ action: 'join', invitation: incoming })}
          >
            加入工作区
          </button>
        </>
      )}
      {info?.mode === 'host' && (
        <>
          <div className="team-row">
            <div className="team-grow">
              <b className="share-live">正在共享 · 管理员</b>
              <div className="field-hint">{info.address} · TCP 47823</div>
            </div>
            <button
              className="btn btn-sm"
              disabled={busy}
              onClick={() => {
                if (window.confirm('停止后所有成员将断开，未保存的内容无法提交。确定停止共享？'))
                  void run({ action: 'stop' })
              }}
            >
              停止共享
            </button>
          </div>
          <section className="team-section">
            {pending && seconds > 0 ? (
              <>
                <div className="team-row">
                  <strong className="team-grow">等待 {pending.name} 加入</strong>
                  <b className="share-live tabular">
                    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} 后过期
                  </b>
                </div>
                <div className="team-row">
                  <input
                    aria-label="待发送的邀请"
                    readOnly
                    className="input team-grow"
                    value={pending.code}
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(pending.code)
                        setCopied(true)
                      } catch {
                        setError('请选中邀请并按 Ctrl+C 手动复制')
                      }
                    }}
                  >
                    <Copy size={14} />
                    {copied ? '已复制' : '复制邀请'}
                  </button>
                </div>
                <small>
                  仅私发给本人。请对方点「协作 →
                  我有邀请」，粘贴后核对地址并加入。你可以关闭窗口，稍后回来继续查看。
                </small>
                <button
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => run({ action: 'cancelInvite' })}
                >
                  取消这条邀请
                </button>
              </>
            ) : (
              <>
                <strong>邀请新成员</strong>
                <form
                  className="team-row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (name.trim()) void run({ action: 'invite', name })
                  }}
                >
                  <input
                    className="input team-grow"
                    maxLength={32}
                    aria-label="成员名"
                    value={name}
                    placeholder="输入同事的姓名，例如小陈"
                    onChange={(e) => {
                      setName(e.target.value)
                      setError('')
                    }}
                  />
                  <button className="btn btn-primary" disabled={busy || !name.trim()}>
                    生成邀请
                  </button>
                </form>
                <small>
                  每次邀请一人，15 分钟内有效。协作账号用于登录，排期中的设计师在「人员管理」维护。
                </small>
              </>
            )}
          </section>
          <strong>
            团队成员 · {info.members.filter((m) => m.online).length} / {info.members.length} 在线
          </strong>
          {!info.members.length && <small>同事成功加入后，会自动出现在这里。</small>}
          {info.members.map((m) => (
            <div key={m.id} className="team-row">
              <b className="team-grow">{m.name}</b>
              <span className={m.online ? 'share-live' : 'field-hint'}>{m.online ? '在线' : '离线'}</span>
              <button
                className="btn btn-sm"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('确定撤销「' + m.name + '」的访问权限？'))
                    void run({ action: 'revoke', id: m.id })
                }}
              >
                撤销访问
              </button>
            </div>
          ))}
        </>
      )}
      {info?.mode === 'member' && (
        <>
          <div className="team-intro">
            <h2>{info.offline ? '正在查看离线快照' : '团队工作区'}</h2>
            <p>
              {info.name} · {info.address}
            </p>
          </div>
          <section className="team-section">
            {info.offline
              ? '快照只可查看。主机恢复共享后，重新连接即可编辑。'
              : '保存后同事会自动看到修改。工具栏可以查看在线成员、切换光标共享。断线时请保留编辑窗口，恢复连接后再保存。'}
          </section>
          {info.offline && (
            <button className="btn btn-primary" disabled={busy} onClick={() => run({ action: 'resume' })}>
              重新连接
            </button>
          )}
          <button className="btn" disabled={busy} onClick={() => run({ action: 'leave' })}>
            离开团队，返回本机
          </button>
        </>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
          {error.includes('无法连接') && (
            <div>请确认两台电脑在同一网络，主机仍显示「共享中」，邀请地址与当前地址一致。</div>
          )}
        </div>
      )}
      <div className="team-row collab-foot">
        <small className="team-grow">
          <LockKeyhole size={13} /> {busy ? '正在处理…' : '局域网 HTTPS · 仅限受邀成员'}
        </small>
        <button className="btn" disabled={busy} onClick={onClose}>
          完成
        </button>
      </div>
    </CompanionDialog>
  )
}
