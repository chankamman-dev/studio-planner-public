import type { SaveProjectPayload } from '@shared/types'

export function getPoolReviewBadge(
  project: Pick<SaveProjectPayload, 'milestones' | 'deadlineDate' | 'redWaxDate' | 'launchMonth'>,
  today?: string
): { text: string; highlight: boolean } | null {
  const norm = (d: string) => d.replace(/\//g, '-')
  const isUpcoming = (d: string) => !today || norm(d) >= today

  const candidates: Array<{ label: string; date: string; priority: number }> = []
  for (const m of project.milestones ?? []) {
    if (m.date) {
      candidates.push({
        label: m.label,
        date: m.date,
        priority: m.label.includes('送审') || m.label.includes('审') ? 0 : 1
      })
    }
  }
  if (project.deadlineDate) {
    candidates.push({ label: '截止', date: project.deadlineDate, priority: 0 })
  }
  if (project.redWaxDate) {
    candidates.push({ label: '红蜡下放', date: project.redWaxDate, priority: 1 })
  }

  if (candidates.length > 0) {
    const upcoming = candidates
      .filter((c) => isUpcoming(c.date))
      .sort((a, b) => norm(a.date).localeCompare(norm(b.date)) || a.priority - b.priority)
    if (upcoming.length > 0) {
      return { text: `${upcoming[0].label} ${upcoming[0].date}`, highlight: true }
    }
    const latestPast = [...candidates].sort((a, b) => norm(b.date).localeCompare(norm(a.date)))[0]
    return { text: `${latestPast.label} ${latestPast.date} (已过)`, highlight: false }
  }
  if (project.launchMonth) {
    return { text: `上市 ${project.launchMonth}`, highlight: false }
  }
  return null
}
