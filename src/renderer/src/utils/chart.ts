import type { WorkspaceSnapshot } from '@shared/types'
import { addDays, isValidDateStr, isWorkday } from '@shared/dateUtils'
import { buildPersonTimelineLayout, diffDays } from '@shared/timeline'

export function download(bytes: Uint8Array, name: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
export async function renderSchedule(
  data: WorkspaceSnapshot,
  from: string,
  to: string,
  format: 'png' | 'pdf'
) {
  if (!isValidDateStr(from) || !isValidDateStr(to)) throw Error('请选择有效的起止时间')
  const days = diffDays(from, to) + 1
  if (days < 1 || days > 120) throw Error('请选择 1 至 120 天')
  const rows = buildPersonTimelineLayout(data).flatMap((row) => {
    const bars = row.bars.filter((b) => b.endDate >= from && b.startDate <= to)
    return Array.from({ length: Math.max(1, ...bars.map((b) => b.laneIndex + 1)) }, (_, i) => ({
      name: row.person.name,
      bars: bars.filter((b) => b.laneIndex === i)
    }))
  })
  if (!rows.length) throw Error('请先添加成员')
  const pdf = format === 'pdf' ? await (await import('pdf-lib')).PDFDocument.create() : null
  const n = pdf ? 18 : rows.length,
    d = pdf ? 31 : days
  for (let start = 0; start < days; start += d)
    for (let offset = 0; offset < rows.length; offset += n) {
      const page = rows.slice(offset, offset + n),
        cols = Math.min(d, days - start),
        first = addDays(from, start)
      const cell = pdf ? 40 : 48,
        w = 176 + cols * cell,
        h = 145 + page.length * 46
      if (w * h > 24000000 || h > 15000) throw Error('长图过大，请改用分页 PDF')
      const canvas = document.createElement('canvas')
      canvas.width = w * 2
      canvas.height = h * 2
      const c = canvas.getContext('2d')!
      c.scale(2, 2)
      c.fillStyle = 'white'
      c.fillRect(0, 0, w, h)
      function text(value: string, x: number, y: number, limit: number, size = 13, color = '#1e3658') {
        c.font = '600 ' + size + 'px "Microsoft YaHei"'
        c.fillStyle = color
        let s = value
        while (s.length > 1 && c.measureText(s).width > limit - 2) s = s.slice(0, -1)
        c.fillText(s === value ? s : s.slice(0, -1) + '…', x, y, limit)
      }
      text('Studio Planner   /   人员排期', 22, 34, w - 30, 20)
      text(first + '  —  ' + addDays(first, cols - 1), 22, 60, w - 25)
      c.fillStyle = '#eff4fa'
      c.fillRect(12, 75, w - 24, 36)
      text('成员', 24, 99, 110)
      for (let i = 0; i < cols; i++) {
        const date = addDays(first, i),
          x = 160 + i * cell
        text(date.slice(5).replace('-', '/'), x + 2, 99, cell - 2, 11)
        if (!isWorkday(date, data.settings.workdays)) {
          c.fillStyle = '#f2f4f8'
          c.fillRect(x, 111, cell, page.length * 46)
        }
        c.fillStyle = '#e7edf3'
        c.fillRect(x, 111, 1, page.length * 46)
      }
      page.forEach((r, i) => {
        const y = 112 + i * 46
        text(r.name, 24, y + 27, 127)
        c.fillStyle = '#e7edf3'
        c.fillRect(12, y + 45, w - 24, 1)
        for (const bar of r.bars) {
          const a = Math.max(0, diffDays(first, bar.startDate)),
            b = Math.min(cols, diffDays(first, bar.endDate) + 1)
          if (b <= a) continue
          const left = 160 + cell * a + 2,
            width = (b - a) * cell - 4
          c.fillStyle = bar.tentative ? '#e2e8f0' : bar.project.color + '2b'
          c.beginPath()
          c.roundRect(left, y + 6, width, 33, 6)
          c.fill()
          c.fillStyle = bar.tentative ? '#8994a3' : bar.project.color
          c.fillRect(left, y + 10, 3, 25)
          text(
            (bar.tentative ? '预估 ' : '') + bar.project.name + (bar.note ? ' · ' + bar.note : ''),
            left + 6,
            y + 27,
            width - 9,
            12
          )
        }
      })
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw Error('生成图片失败')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (!pdf) return bytes
      const image = await pdf.embedPng(bytes)
      const sheet = pdf.addPage([w, h])
      sheet.drawImage(image, { width: w, height: h, x: 0, y: 0 })
    }
  return new Uint8Array(await pdf!.save())
}
