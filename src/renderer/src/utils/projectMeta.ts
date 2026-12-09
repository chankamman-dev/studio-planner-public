export function getAttachmentUrl(filename: string): string {
  return `sp-media://local/${encodeURIComponent(filename)}`
}

export function getThumbnailUrl(filename: string): string {
  return `sp-media://local/thumb/${encodeURIComponent(filename)}`
}

export interface BadgeTone {
  bg: string
  color: string
  border: string
}

export function getStatusTone(status: string): BadgeTone {
  if (!status) {
    return { bg: '#ebebeb', color: '#525252', border: 'transparent' }
  }
  if (status.includes('建模中')) {
    return { bg: '#dbeafe', color: '#1447e6', border: 'transparent' }
  }
  if (status.includes('修改') || status.includes('送审')) {
    return { bg: '#fff085', color: '#874b00', border: 'transparent' }
  }
  if (status.includes('已完成') || status.includes('已发红蜡')) {
    return { bg: '#d8f999', color: '#3d6300', border: 'transparent' }
  }
  if (status.includes('等待启动')) {
    return { bg: '#ebebeb', color: '#404040', border: 'transparent' }
  }
  if (status.includes('插画')) {
    return { bg: '#f3e8ff', color: '#7e22ce', border: 'transparent' }
  }
  if (status.includes('暂停')) {
    return { bg: '#ffccd3', color: '#a30037', border: 'transparent' }
  }
  if (status.includes('签约')) {
    return { bg: '#fce7f3', color: '#c4005c', border: 'transparent' }
  }
  return { bg: '#ebebeb', color: '#404040', border: 'transparent' }
}

export function getGradeTone(grade: string): BadgeTone {
  switch (grade.toUpperCase()) {
    case 'SS':
      return { bg: '#ffd7a8', color: '#9f2d00', border: 'transparent' }
    case 'S':
      return { bg: '#f3e8ff', color: '#7e22ce', border: 'transparent' }
    case 'A':
      return { bg: '#dbeafe', color: '#1447e6', border: 'transparent' }
    case 'B':
      return { bg: '#a2f4fd', color: '#005f78', border: 'transparent' }
    case 'C':
      return { bg: '#ebebeb', color: '#525252', border: 'transparent' }
    default:
      return { bg: '#ebebeb', color: '#525252', border: 'transparent' }
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function shortModelGroupLabel(group: string): string {
  const clean = (group ?? '').trim()
  if (!clean) return ''
  if (clean.includes('三组')) return '三组'
  if (clean.includes('二组')) return '二组'
  if (clean.includes('一组')) return '一组'
  return clean.replace(/^原型/, '').split(/[-—]/)[0]
}

export function collectModelGroups(projects: ReadonlyArray<{ modelGroup?: string }>): string[] {
  const set = new Set<string>()
  for (const p of projects) {
    const g = (p.modelGroup ?? '').trim()
    if (g) set.add(g)
  }
  return Array.from(set).sort((a, b) => {
    const rank = (s: string) =>
      s.includes('三组') ? 0 : s.includes('二组') ? 1 : s.includes('一组') ? 2 : s === '待定' ? 3 : 4
    const ra = rank(a)
    const rb = rank(b)
    if (ra !== rb) return ra - rb
    return a.localeCompare(b, 'zh-CN')
  })
}
