import { memo, useId, useState } from 'react'
import mark from '../paipai.svg?raw'

type Mood = 'idle' | 'happy' | 'quiet' | 'looking' | 'loading'

// Only the bundled SVG is inlined. Scope its paint servers to this instance so
// removing an overlay can never invalidate a gradient used by another mark.
export const Pai = memo(function Pai({ size, mood = 'idle' }: { size: number; mood?: Mood }) {
  const id = 'p' + useId().replace(/[^a-z0-9]/gi, '')
  const svg = mark.replaceAll('id="pai-', 'id="' + id + '-').replaceAll('url(#pai-', 'url(#' + id + '-')
  return (
    <span
      className={'pai pai-' + mood}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
})

export function CalendarBrand({ today }: { today: string }) {
  const [turn, flip] = useState(0)
  const date = new Date(today + 'T12:00:00').toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long'
  })
  return (
    <div className="brand">
      <button
        type="button"
        className="brand-pai"
        title="给小拍翻一页"
        aria-label="给小拍翻一页"
        onClick={() => flip((n) => n + 1)}
      >
        <Pai key={today + '-' + turn} size={38} />
      </button>
      <div>
        <div className="brand-title">Studio <span>Planner</span></div>
        <div className="brand-sub tabular">{date}</div>
      </div>
    </div>
  )
}

export function CalendarWelcome() {
  return (
    <div className="pai-scene" aria-hidden="true">
      <i className="pai-sheet" />
      <i className="pai-sheet" />
      <Pai size={102} mood="happy" />
    </div>
  )
}
