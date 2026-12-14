import React, { useId, useLayoutEffect, useRef } from 'react'

interface ConfirmDialogProps {
  title: string
  description: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  busy = false,
  confirmDisabled = false,
  onConfirm,
  onCancel
}) => {
  const dialog = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const node = dialog.current!
    const previous = document.activeElement
    if (!node.contains(previous)) node.querySelector<HTMLButtonElement>('.panel-footer button')?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && !node.contains(previous))
        previous.focus({ preventScroll: true })
    }
  }, [])
  const key = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (!busy) onCancel()
    }
    if (e.key === 'Tab') {
      const controls = Array.from(
        dialog.current!.querySelectorAll<HTMLElement>(
          'button:enabled,input:enabled,textarea:enabled,select:enabled'
        )
      )
      const start = controls[0],
        end = controls.at(-1)
      if (document.activeElement === (e.shiftKey ? start : end)) {
        e.preventDefault()
        e.stopPropagation()
        ;(e.shiftKey ? end : start)?.focus()
      }
    }
  }
  return (
    <div
      className="overlay overlay-center"
      style={{ zIndex: 150 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel()
      }}
    >
      <div
        className="modal modal-sm"
        ref={dialog}
        onKeyDown={key}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="panel-header">
          <h3 id={titleId} className="panel-title">
            {title}
          </h3>
        </div>
        <div className="panel-body">{description}</div>
        <div className="panel-footer">
          <div />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={onCancel}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
              disabled={busy || confirmDisabled}
              onClick={onConfirm}
            >
              {busy ? '处理中...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
