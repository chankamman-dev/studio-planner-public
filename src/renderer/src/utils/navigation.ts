import { useEffect, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from 'react'
import type { ViewId } from '../components/CommandPalette'

const order: ViewId[] = ['timeline', 'gantt', 'kanban', 'projects']
const scrollers = [
  '.timeline-card',
  '.table-card',
  '.kanban-board',
  '.kanban-col-body',
  '.pool-dock-list',
  '.bottom-deck-cards',
  '.node-timeline-list'
]

export interface ViewMemory {
  start?: string
  scroll: Map<string, [number, number]>
}

export function useWorkspaceNavigation(scope: string | undefined) {
  const [activeTab, select] = useState<ViewId>('timeline')
  const [focused, setFocused] = useState(false)
  const [direction, setDirection] = useState(1)
  const [recent, mark] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  // In-memory only. A new session starts at today, switching teams never reuses another workspace's view.
  const pages = useMemo(() => {
    const page = (): ViewMemory => ({ scroll: new Map() })
    return { timeline: page(), gantt: page(), kanban: page(), projects: page() }
  }, [scope])
  const memory = pages[activeTab]
  function change(next: ViewId) {
    if (next === activeTab) return
    setDirection(order.indexOf(next) > order.indexOf(activeTab) ? 1 : -1)
    select(next)
  }
  useEffect(() => {
    mark('')
    setFocused(false)
  }, [scope])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !scope ||
        e.repeat ||
        e.isComposing ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.documentElement.dataset.scheduling ||
        document.querySelector('.overlay,.project-context,.collab-popover,:popover-open') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true]'))
      )
        return
      if (e.key === 'F8') {
        e.preventDefault()
        setFocused((v) => !v)
      }
      if (e.key === 'Escape' && focused) setFocused(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [scope, focused])
  const remember = (event: UIEvent) => {
    const node = event.target
    if (!(node instanceof HTMLElement) || !stage.current) return
    const selector = scrollers.find((s) => node.matches(s))
    if (!selector) return
    const index = Array.from(stage.current.querySelectorAll(selector)).indexOf(node)
    memory.scroll.set(selector + '|' + index, [node.scrollLeft, node.scrollTop])
  }
  useLayoutEffect(() => {
    if (!stage.current) return
    memory.scroll.forEach(([left, top], id) => {
      const [selector, index] = id.split('|')
      const target = stage.current?.querySelectorAll<HTMLElement>(selector)[Number(index)]
      if (target) target.scrollTo({ left, top, behavior: 'instant' })
    })
  }, [memory])
  useLayoutEffect(() => {
    if (!recent || !stage.current) return
    const nodes = Array.from(stage.current.querySelectorAll<HTMLElement>('[data-project]')).filter(
      (el) => el.dataset.project === recent
    )
    nodes.forEach((el) => (el.dataset.recent = 'true'))
    return () => nodes.forEach((el) => delete el.dataset.recent)
  }, [memory, recent])
  return {
    activeTab,
    change,
    focused,
    focus: () => setFocused((v) => !v),
    memory,
    stage,
    remember,
    mark,
    direction
  }
}
