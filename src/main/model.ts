import { modelContext } from '../shared/insights'
import type { WorkspaceSnapshot } from '../shared/types'
export interface Provider {
  endpoint: string
  model: string
  key: string
}

export function validateProvider(p: Provider) {
  let url: URL
  try {
    url = new URL(p.endpoint)
  } catch {
    throw Error('请填写完整的模型接口地址')
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['https:', 'http:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw Error('仅允许 HTTPS 或本机 HTTP，不能在地址中填写密钥或参数')
  if (!p.model.trim() || p.model.length > 200 || p.key.length > 4096 || /[\r\n]/.test(p.key))
    throw Error('请检查模型名和密钥')
  return { endpoint: url.href, model: p.model.trim(), key: p.key.trim() }
}

export async function askModel(p: Provider, question: string, s: WorkspaceSnapshot) {
  if (!question.trim() || question.length > 1500) throw Error('问题长度应在 1 到 1500 字之间')
  const result = await fetch(p.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', ...(p.key ? { Authorization: 'Bearer ' + p.key } : {}) },
    body: JSON.stringify({
      model: p.model,
      stream: false,
      messages: [
        {
          role: 'system',
          content:
            '你是手办设计工作室排期助手小拍。用中文简短回答，只给排期建议，不能修改数据。以下统计单位是分钟，回答换算为小时。capacity 是按未来七天剩余工时降序的前40人，deadlines 为截至第七天仍在制作的最早30个到期项目，均按界面顺序匿名编号。统计包含暂排。缺少信息请说明，不推测姓名或项目名称。' +
            JSON.stringify(modelContext(s))
        },
        { role: 'user', content: question.trim() }
      ]
    })
  }).catch(() => {
    throw Error('无法连接模型或请求超时，请检查地址及服务状态')
  })
  if (!result.ok || !result.body) {
    await result.body?.cancel()
    throw Error('模型请求失败（HTTP ' + result.status + '），请检查模型、地址和密钥')
  }
  const reader = result.body.getReader()
  const parts: Uint8Array[] = []
  let bytes = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.length
    if (bytes > 512 * 1024) {
      await reader.cancel()
      throw Error('模型回复过长')
    }
    parts.push(value)
  }
  let answer: unknown
  try {
    answer = JSON.parse(Buffer.concat(parts).toString('utf8')).choices?.[0]?.message?.content
  } catch {}
  if (typeof answer !== 'string' || !answer.trim())
    throw Error('未收到有效回复，请确认接口兼容 Chat Completions')
  return answer.slice(0, 16000)
}
