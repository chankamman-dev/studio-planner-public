import ExcelJS from 'exceljs'
import type { WorkspaceSnapshot, SaveProjectPayload } from './types'
import { isValidDateStr } from './dateUtils'
import { waiting } from './figures'

const headers = [
  '项目名称',
  '负责人',
  '编码',
  'IP',
  '进度',
  '等级',
  '模型组',
  '计划小时',
  '开始日期',
  '结束日期',
  '截止日',
  '备注',
  '项目ID',
  '版本'
]
const days = ['项目ID', '项目名称', '成员', '日期', '工时', '阶段', '预估']
const clipColumn = '排期段ID'
export async function workbook(data: WorkspaceSnapshot) {
  const book = new ExcelJS.Workbook()
  function sheet(title: string, cols: string[]) {
    const tab = book.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] })
    tab.columns = cols.map((header, i) => ({
      header,
      width: i === 0 || header.includes('ID') ? 38 : header === '备注' || header === '反馈说明' ? 45 : 20
    }))
    tab.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }
    const top = tab.getRow(1)
    top.height = 26
    top.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    top.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF25416D' } }
    return tab
  }
  const projects = sheet('项目', headers),
    schedule = sheet('排期', [...days, clipColumn])
  schedule.getColumn(days.length + 1).hidden = true
  const items = sheet('款式', [
    '项目',
    '款式名称',
    '负责人',
    '进度',
    '计划小时',
    '送审轮次',
    '修改工时',
    '项目ID'
  ])
  const reviews = sheet('送审', [
    '项目',
    '款式名称',
    '轮次',
    '类型',
    '送审日期',
    '反馈日期',
    '等待天数',
    '修改工时',
    '反馈说明',
    '项目ID'
  ])
  const people = new Map(data.people.map((p) => [p.id, p.name]))
  const names = new Map(data.projects.map((p) => [p.id, p.name]))
  for (const p of data.projects) {
    projects.addRow([
      p.name,
      people.get(p.ownerId),
      p.code,
      p.ip,
      p.status,
      p.grade,
      p.modelGroup,
      p.plannedMinutes / 60,
      p.startDate,
      p.endDate,
      p.deadlineDate,
      p.notes,
      p.id,
      p.updatedAt
    ])
    for (const s of p.items ?? []) {
      items.addRow([
        p.name,
        s.name,
        people.get(s.ownerId) || '待分配',
        s.status,
        s.hours,
        s.rounds.length,
        s.rounds.reduce((n, r) => n + r.hours, 0),
        p.id
      ])
      s.rounds.forEach((r, i) =>
        reviews.addRow([
          p.name,
          s.name,
          i + 1,
          r.stage,
          r.sent,
          r.feedback,
          waiting(r, data.meta.today),
          r.hours,
          r.notes,
          p.id
        ])
      )
    }
  }
  for (const a of data.allocations)
    schedule.addRow([
      a.projectId,
      names.get(a.projectId),
      people.get(a.personId),
      a.date,
      a.minutes / 60,
      a.note,
      a.tentative ? '是' : '否',
      a.segmentId || ''
    ])
  return new Uint8Array(await book.xlsx.writeBuffer())
}

export async function parseWorkbook(bytes: ArrayBuffer, data: WorkspaceSnapshot) {
  if (bytes.byteLength > 12 * 1024 * 1024) throw Error('工作簿不能超过 12 MB')
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(bytes as Parameters<typeof book.xlsx.load>[0])
  const read = (name: string, columns: string[]) => {
    const tab = book.getWorksheet(name)
    if (!tab || columns.some((k, i) => tab.getCell(1, i + 1).text !== k))
      throw Error('请保留导出模板中的「' + name + '」表头')
    const rows: string[][] = []
    tab.eachRow((row, index) => {
      if (index === 1) return
      const values = columns.map((_, i) => {
        const cell = row.getCell(i + 1)
        if (cell.formula) throw Error(name + '第 ' + index + ' 行含公式，请粘贴为值')
        return cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text
      })
      if (values.some((v) => v.trim())) rows.push(values)
    })
    return rows
  }
  const people = (name: string) => {
    const matches = data.people.filter((p) => p.name === name.trim())
    if (matches.length !== 1) throw Error('成员「' + name + '」不存在或有重名，请先检查人员管理')
    return matches[0].id
  }
  const minutes = (s: string) => {
    const n = Number(s) * 60
    if (!Number.isSafeInteger(n) || n < 0 || n % 30 !== 0) throw Error('工时应为非负数，步长 0.5 小时')
    return n
  }
  const drafts = read('项目', headers).map<SaveProjectPayload>(
    ([
      name,
      owner,
      code,
      ip,
      status,
      grade,
      modelGroup,
      hours,
      startDate,
      endDate,
      deadlineDate,
      notes,
      id,
      version
    ]) => {
      const p = data.projects.find((p) => p.id === id)
      if (id && (!p || version !== p.updatedAt))
        throw Error('「' + name + '」已更新或不在当前工作区，请重新导出')
      if (!name.trim() || [startDate, endDate, deadlineDate].some((d) => d && !isValidDateStr(d)))
        throw Error('请检查名称或日期格式 YYYY-MM-DD')
      return {
        id: id || undefined,
        expectedUpdatedAt: version || undefined,
        name,
        ownerId: people(owner),
        code,
        ip,
        status,
        grade,
        modelGroup,
        plannedMinutes: minutes(hours),
        startDate,
        endDate,
        deadlineDate,
        notes,
        color: p?.color || '#2563eb',
        allocations: []
      }
    }
  )
  const clips = book.getWorksheet('排期')?.getCell(1, days.length + 1).text === clipColumn
  if (!clips && data.allocations.some((a) => a.segmentId && drafts.some((p) => p.id === a.projectId)))
    throw Error('排期已切分，请使用新导出的工作簿并保留隐藏的排期段ID列')
  for (const [id, name, member, date, hours, note, tentative, segmentId] of read(
    '排期',
    clips ? [...days, clipColumn] : days
  )) {
    if (segmentId && !/^[a-zA-Z0-9_-]{1,64}$/.test(segmentId))
      throw Error('排期段编号无效，请检查隐藏的排期段ID列')
    const match = drafts.filter((p) => (id ? p.id === id : !p.id && p.name === name))
    if (match.length !== 1) throw Error('排期无法匹配唯一项目「' + name + '」')
    if (!isValidDateStr(date) || !['是', '否', ''].includes(tentative) || !minutes(hours))
      throw Error('请检查「' + name + '」的排期日期、工时和预估列')
    match[0].allocations.push({
      personId: people(member),
      date,
      minutes: minutes(hours),
      note,
      tentative: tentative === '是',
      segmentId: segmentId || undefined
    })
  }
  if (!drafts.length || drafts.length > 500) throw Error('请选择 1 至 500 个项目')
  return drafts
}
