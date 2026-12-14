import React, { useState } from 'react'

// Mount only for unsaved edits in the live development build.
export function DevDraftFlag({ quiet = false }: { quiet?: boolean }) {
  const [waiting, setWaiting] = useState(false)
  React.useLayoutEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const hold = () => setWaiting(true)
    hot.on('studio:deferred', hold)
    hot.send('studio:draft', true)
    return () => {
      hot.off('studio:deferred', hold)
      hot.send('studio:draft', false)
    }
  }, [])
  if (quiet && !waiting) return null
  return (
    <small
      className="unsaved-flag"
      role="status"
      title={waiting ? '已暂缓更新。保存或放弃修改后，开发版将自动重载。' : undefined}
    >
      {waiting ? '开发版待更新 · 请先保存' : '草稿未保存'}
    </small>
  )
}
