import type { FigureSku, Person, ProjectImage, ReviewRound } from './types'
import { isValidDateStr } from './dateUtils'
import { diffDays } from './timeline'

export const phases = [
  '等待启动',
  '插画确认',
  '建模中',
  '模型送审',
  '品牌反馈',
  '修改中',
  '模型完成',
  '红蜡下放',
  '色板送审',
  '大货到仓'
]
export function waiting(r: ReviewRound, today: string) {
  return r.sent && isValidDateStr(r.sent) ? Math.max(0, diffDays(r.sent, r.feedback || today)) : 0
}
export function validateSkus(input: FigureSku[], people: Person[], images: ProjectImage[]) {
  const clean = (v: string, max = 120) => {
    if (typeof v !== 'string' || v.length > max) throw Error('款式或送审文字无效或过长')
    return v.trim()
  }
  const hours = (v: number) => {
    if (!Number.isFinite(v) || v < 0 || v > 100000) throw Error('款式工时无效')
    return v
  }
  const refs = (v: string[]) => {
    if (!Array.isArray(v) || v.some((id) => !images.some((i) => i.id === id)))
      throw Error('请选择项目内已有的图片')
    return [...new Set(v)]
  }
  const used = new Set<string>()
  function key(id: string) {
    const k = clean(id)
    if (!k || used.has(k)) throw Error('款式或送审记录 ID 重复')
    used.add(k)
    return k
  }
  if (!Array.isArray(input) || input.length > 200) throw Error('每个项目最多 200 款')
  return input.map((s) => {
    const name = clean(s.name)
    if (!name) throw Error('请填写每款的名称')
    if (s.ownerId !== '' && !people.some((p) => p.id === s.ownerId))
      throw Error('款式负责人不存在，请重新选择')
    if (!Array.isArray(s.rounds) || s.rounds.length > 100) throw Error('每款最多记录 100 轮送审')
    return {
      id: key(s.id),
      name,
      ownerId: s.ownerId,
      hours: hours(s.hours),
      status: clean(s.status),
      images: refs(s.images),
      rounds: s.rounds.map((r: ReviewRound) => {
        if (
          typeof r.sent !== 'string' ||
          typeof r.feedback !== 'string' ||
          !isValidDateStr(r.sent) ||
          (r.feedback && (!isValidDateStr(r.feedback) || r.feedback < r.sent))
        )
          throw Error('请检查送审日期，反馈不能早于送审')
        return {
          id: key(r.id),
          stage: clean(r.stage),
          sent: r.sent,
          feedback: r.feedback,
          notes: clean(r.notes, 5000),
          hours: hours(r.hours),
          images: refs(r.images)
        }
      })
    }
  })
}
