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
    return { bg: '#f1f5f9', color: '#64748b', border: '#e2e8f0' }
  }
  if (status.includes('建模中')) {
    return { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' }
  }
  if (status.includes('修改') || status.includes('送审')) {
    return { bg: '#fffbeb', color: '#b45309', border: '#fde68a' }
  }
  if (status.includes('已完成') || status.includes('已发红蜡')) {
    return { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' }
  }
  if (status.includes('等待启动')) {
    return { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' }
  }
  if (status.includes('插画')) {
    return { bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' }
  }
  if (status.includes('暂停')) {
    return { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' }
  }
  if (status.includes('签约')) {
    return { bg: '#fdf2f8', color: '#be185d', border: '#fbcfe8' }
  }
  return { bg: '#f1f5f9', color: '#475569', border: '#e2e8f0' }
}

export function getGradeTone(grade: string): BadgeTone {
  switch (grade.toUpperCase()) {
    case 'SS':
      return { bg: '#fef3c7', color: '#92400e', border: '#f59e0b' }
    case 'S':
      return { bg: '#f3e8ff', color: '#6b21a8', border: '#c084fc' }
    case 'A':
      return { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' }
    case 'B':
      return { bg: '#ccfbf1', color: '#115e59', border: '#5eead4' }
    case 'C':
      return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }
    default:
      return { bg: '#f1f5f9', color: '#64748b', border: '#e2e8f0' }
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
