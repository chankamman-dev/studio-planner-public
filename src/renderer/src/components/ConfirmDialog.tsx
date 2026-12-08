import React from 'react'

interface ConfirmDialogProps {
  title: string
  description: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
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
  onConfirm,
  onCancel
}) => {
  return (
    <div
      className="overlay overlay-center"
      style={{ zIndex: 150 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel()
      }}
    >
      <div className="modal modal-sm" role="dialog" aria-modal="true">
        <div className="panel-header">
          <h3 className="panel-title">{title}</h3>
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
              disabled={busy}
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
