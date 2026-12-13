import { useEffect, useState, useMemo } from 'react'
import type { WorkspaceSnapshot, Project } from '@shared/types'
import { insights, type AiSettings, type AiCommand, type AiResult } from '@shared/insights'
import { CompanionDialog } from './Guide'
import { ArrowUpRight, Copy, Send } from 'lucide-react'
import { daysLabel } from '../utils/effort'
type Page = '排期体检' | 'AI 问答' | '模型设置' | 'Agent 接入'
const pages: Page[] = ['排期体检', 'AI 问答', '模型设置', 'Agent 接入']
interface Props {
  data: WorkspaceSnapshot
  close: () => void
  open: (p: Project) => void
  status: (v: boolean) => void
}
export function AssistantPanel({ data, close, open, status }: Props) {
  const admin = data.meta.mode !== 'member' && !data.meta.cachedAt
  const [page, go] = useState<Page>('排期体检')
  const [cfg, update] = useState<AiSettings>({ model: '', endpoint: '', hasKey: false, agentUrl: '' })
  const [endpoint, url] = useState('')
  const [model, name] = useState('')
  const [key, secret] = useState('')
  const [question, edit] = useState('未来七天有哪些交期风险？请给出三条优先处理建议。')
  const [reply, answer] = useState('')
  const [busy, lock] = useState(false)
  const [notice, tell] = useState('')
  const [err, warn] = useState('')
  const report = useMemo(() => insights(data), [data])
  const { summary: s, load, due, overload, rows } = report
  function apply(r: AiResult) {
    const { model, endpoint, hasKey, agentUrl } = r
    update({ model, endpoint, hasKey, agentUrl })
    status(!!agentUrl)
  }
  useEffect(() => {
    if (!admin) return
    let valid = true
    window.studioApi.assistant({ action: 'status' }).then((r) => {
      if (!valid) return
      if (r.data) {
        apply(r.data)
        url(r.data.endpoint)
        name(r.data.model)
      } else warn(r.error || '读取失败')
    })
    return () => {
      valid = false
    }
  }, [admin])
  function tab(v: Page) {
    go(v)
    tell('')
    warn('')
  }
  async function run(cmd: AiCommand) {
    lock(true)
    tell('')
    warn('')
    try {
      const res = await window.studioApi.assistant(cmd)
      if (!res.ok || !res.data) throw Error(res.error || '操作失败')
      const r = res.data
      apply(r)
      if (cmd.action === 'config' || cmd.action === 'toml') {
        await navigator.clipboard.writeText(r.text!)
        tell('已复制含访问令牌的配置，仅粘贴到可信客户端。')
      }
      if (cmd.action === 'ask') answer(r.text || '')
      if (cmd.action === 'save' || cmd.action === 'clear') {
        url(r.endpoint)
        name(r.model)
        secret('')
        answer('')
        tell(r.model ? '模型已保存在本机，可切换到 AI 问答。' : '已清除本机模型和密钥。')
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : '操作失败')
    } finally {
      lock(false)
    }
  }
  const todo = rows.filter((p) => p.pendingReviews)
  const issue = (p: (typeof rows)[number], hint: string) => (
    <button key={p.id} className="check-row" onClick={() => open(data.projects.find((v) => v.id === p.id)!)}>
      <span>{p.name}</span>
      <small>{hint}</small>
      <ArrowUpRight size={14} />
    </button>
  )
  return (
    <CompanionDialog title="小拍助手" close={close}>
      {admin && (
        <nav className="assistant-pages">
          {pages.map((v) => (
            <button key={v} disabled={busy} aria-pressed={page === v} onClick={() => tab(v)}>
              {v}
            </button>
          ))}
        </nav>
      )}
      {page === '排期体检' && (
        <div className="check-list">
          <small>
            本机统计 · {s.today} 至 {s.through}，含暂排。{!admin && '模型与 Agent 由主机管理员配置。'}
          </small>
          <div className="ai-metrics">
            {[
              ['可用人天', daysLabel(s.availableMinutes)],
              ['七天内到期', s.dueSoon],
              ['已逾期', s.overdue],
              ['待反馈', s.pendingReviews]
            ].map(([k, v]) => (
              <span key={k} className={k === '已逾期' && Number(v) > 0 ? 'alert-count' : ''}>
                {k}
                <b>{v}</b>
              </span>
            ))}
          </div>
          {!load.length ? (
            <p>添加成员后，就能看到每个人的可用人天。</p>
          ) : (
            <p className="ai-note">
              {s.overloadDays
                ? '未来七天有 ' + s.overloadDays + ' 处超负荷，先核对对应日期。'
                : '未来七天没有超负荷安排。'}
              {load[0].availableMinutes
                ? load[0].person + ' 可用人天最多，尚有 ' + daysLabel(load[0].availableMinutes) + '。'
                : '未来七天没有可用人天。'}
              {s.unscheduled > 0 && ' 另有 ' + s.unscheduled + ' 个项目尚未排期。'}
            </p>
          )}
          {overload.length > 0 && (
            <details open>
              <summary>超负荷 · 全部日期 {overload.length} 处</summary>
              {[
                ...overload.filter((d) => d.date >= s.today),
                ...overload.filter((d) => d.date < s.today)
              ].map((d, i) => (
                <div key={i} className="check-row">
                  <span>
                    {d.person} · {d.date}
                  </span>
                  <strong>
                    {d.capacityMinutes ? '超出' : '非工作日排入'} {daysLabel(d.overMinutes)}
                  </strong>
                </div>
              ))}
            </details>
          )}
          <details open>
            <summary>可用人天 · {load.length} 人</summary>
            {load.map((v, i) => (
              <div className="check-row" key={i}>
                <span>
                  {i + 1}. {v.person}
                </span>
                <small>已排 {daysLabel(v.scheduledMinutes)}</small>
                <b>余 {daysLabel(v.availableMinutes)}</b>
              </div>
            ))}
          </details>
          <details open={!!due.length}>
            <summary>到期与逾期 · {due.length} 个项目</summary>
            {due.map((p, i) =>
              issue(p, i + 1 + '. ' + p.deadline + (p.gapMinutes ? ' · 缺 ' + daysLabel(p.gapMinutes) : ''))
            )}
          </details>
          <details>
            <summary>等待送审反馈 · {todo.length} 个项目</summary>
            {todo.map((p) => issue(p, p.pendingReviews + ' 轮待反馈'))}
          </details>
        </div>
      )}
      {admin && page === 'AI 问答' && (
        <div className="sp-stack">
          {!cfg.model ? (
            <div className="sp-box">
              <h3>连接你的模型</h3>
              <p>支持本机模型或兼容 Chat Completions 的服务。排期体检可独立使用。</p>
              <button className="btn" onClick={() => tab('模型设置')}>
                配置模型
              </button>
            </div>
          ) : (
            <>
              <b>{cfg.model}</b>
              <small>{cfg.endpoint}</small>
              <div className="team-row sp-flow">
                {['列出交期风险', '建议如何平衡工时', '起草排期周报'].map((q) => (
                  <button className="btn btn-sm" key={q} onClick={() => edit(q)}>
                    {q}
                  </button>
                ))}
              </div>
              <textarea
                aria-label="排期问题"
                className="textarea"
                rows={3}
                maxLength={1500}
                value={question}
                onChange={(e) => edit(e.target.value)}
              />
              <small>
                点击发送会提交问题原文、汇总数字、按体检顺序编号的前 40 人工时与前 30
                个到期项目的日期和缺口，不附带姓名、项目名、图片或备注。请勿在问题中输入敏感信息。
              </small>
              <button
                disabled={busy || !question.trim()}
                className="btn btn-primary"
                onClick={() => {
                  answer('')
                  void run({ action: 'ask', model: cfg.model, endpoint: cfg.endpoint, question })
                }}
              >
                <Send size={15} />
                {busy ? '等待回复…' : '发送给模型'}
              </button>
              {reply && (
                <div className="sp-box sp-wrap" role="status">
                  {reply}
                  <small>模型建议仅供参考，未修改排期。</small>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {admin && page === '模型设置' && (
        <div className="sp-stack">
          <small>
            使用兼容 Chat Completions 的完整接口。远程服务需 HTTPS，本机允许
            HTTP。设置及密钥由系统加密保存在这台电脑。
          </small>
          <label>
            接口地址
            <input
              className="input"
              type="url"
              placeholder="http://127.0.0.1:1234/v1/chat/completions"
              value={endpoint}
              onChange={(e) => {
                url(e.target.value)
                secret('')
              }}
            />
          </label>
          <label>
            模型名称
            <input
              className="input"
              placeholder="填写服务提供的模型 ID"
              value={model}
              onChange={(e) => name(e.target.value)}
            />
          </label>
          <label>
            API 密钥 {cfg.hasKey ? '· 已保存，重新保存时请再次填写' : ''}
            <input
              className="input"
              type="password"
              autoComplete="off"
              placeholder="无需密钥可留空，保存时会覆盖旧值"
              value={key}
              onChange={(e) => secret(e.target.value)}
            />
          </label>
          <div className="team-row">
            <button
              className="btn btn-primary"
              disabled={busy || !endpoint || !model}
              onClick={() => run({ action: 'save', endpoint, model, key })}
            >
              保存模型
            </button>
            <button className="btn" disabled={busy} onClick={() => run({ action: 'clear' })}>
              清除配置
            </button>
          </div>
        </div>
      )}
      {admin && page === 'Agent 接入' && (
        <div className="sp-stack">
          <div className="sp-box">
            <b>本机 MCP · {cfg.agentUrl ? '已开启' : '未开启'}</b>
            <p>
              允许持有令牌的本机客户端读取项目名称、编号、进度、成员姓名、工时与截止日期。不会提供备注、图片、密钥或写入操作。
            </p>
            <small>
              仅在本次运行有效。关闭接入、加入其他工作区或退出程序会撤销令牌。请确认接入的 Agent
              及其模型可以处理这些数据。
            </small>
          </div>
          <div>提供排期总览、项目搜索、七天产能、超负荷查询。</div>
          {cfg.agentUrl ? (
            <>
              <code>{cfg.agentUrl}</code>
              <div className="team-row sp-flow">
                <button disabled={busy} className="btn" onClick={() => run({ action: 'toml' })}>
                  <Copy size={14} />
                  复制 Codex 配置
                </button>
                <button disabled={busy} className="btn" onClick={() => run({ action: 'config' })}>
                  <Copy size={14} />
                  复制 MCP JSON
                </button>
                <button disabled={busy} className="btn btn-danger" onClick={() => run({ action: 'disable' })}>
                  关闭接入
                </button>
              </div>
              <small>
                将 TOML 片段放进 Codex 的 config.toml，或把 JSON 合并到客户端 MCP
                配置。每次重新开启后需要更新令牌。
              </small>
            </>
          ) : (
            <button className="btn btn-primary" disabled={busy} onClick={() => run({ action: 'enable' })}>
              开启本机只读接入
            </button>
          )}
        </div>
      )}
      {notice && <div role="status">{notice}</div>}
      {err && (
        <div role="alert" className="sp-error">
          {err}
        </div>
      )}
    </CompanionDialog>
  )
}
