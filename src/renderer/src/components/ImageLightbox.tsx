import React, { useEffect } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { ProjectImage } from '@shared/types'
import { getAttachmentUrl } from '../utils/projectMeta'

interface ImageLightboxProps {
  images: ProjectImage[]
  index: number
  onIndexChange: (nextIndex: number) => void
  onClose: () => void
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  images,
  index,
  onIndexChange,
  onClose
}) => {
  const current = images[index]

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && index > 0) onIndexChange(index - 1)
      if (e.key === 'ArrowRight' && index < images.length - 1) onIndexChange(index + 1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [index, images.length, onIndexChange, onClose])

  if (!current) return null

  return (
    <div
      className="lightbox-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="lightbox-topbar">
        <span className="lightbox-title">
          {current.caption || current.originalName} ({index + 1} / {images.length})
        </span>
        <button type="button" className="lightbox-close" onClick={onClose} title="关闭 (Esc)">
          <X size={20} />
        </button>
      </div>

      <div className="lightbox-stage">
        {index > 0 && (
          <button
            type="button"
            className="lightbox-nav prev"
            onClick={() => onIndexChange(index - 1)}
            title="上一张"
          >
            <ChevronLeft size={24} />
          </button>
        )}

        <img
          src={getAttachmentUrl(current.filename)}
          alt={current.caption || current.originalName}
          className="lightbox-img"
        />

        {index < images.length - 1 && (
          <button
            type="button"
            className="lightbox-nav next"
            onClick={() => onIndexChange(index + 1)}
            title="下一张"
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>
    </div>
  )
}
