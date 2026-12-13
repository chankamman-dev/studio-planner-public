import { nativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { ProjectImage } from '../shared/types'

const SAFE_FILENAME_RE = /^[a-f0-9-]+\.(png|jpg|jpeg|webp|gif)$/i
const MAX_IMAGE_BYTES = 20 * 1024 * 1024 // 20MB
const THUMB_MAX_SIDE = 360

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif'
}

export class AttachmentStore {
  public readonly dir: string
  public readonly thumbsDir: string

  constructor(dir: string) {
    this.dir = dir
    this.thumbsDir = join(dir, 'thumbs')
    mkdirSync(dir, { recursive: true })
    mkdirSync(this.thumbsDir, { recursive: true })
  }

  public isSafeFilename(filename: string): boolean {
    return typeof filename === 'string' && SAFE_FILENAME_RE.test(filename)
  }

  public resolveSafePath(filename: string): string | null {
    if (!this.isSafeFilename(filename)) return null
    const full = join(this.dir, filename)
    return existsSync(full) ? full : null
  }

  /**
   * Returns a cached thumbnail (max 360px on the longer side),
   * generating it lazily via Electron's native C++ image pipeline if not yet cached.
   */
  public resolveOrCreateThumbPath(filename: string): string | null {
    const full = this.resolveSafePath(filename)
    if (!full) return null

    // PNG, WebP and GIF references may contain transparent cutouts. Keep alpha
    // and leave existing originals and older JPEG thumbnails untouched.
    const preserveAlpha = !/\.jpe?g$/i.test(filename)
    const thumbName = filename + (preserveAlpha ? '.thumb.png' : '.thumb.jpg')
    const thumbPath = join(this.thumbsDir, thumbName)
    if (existsSync(thumbPath)) {
      return thumbPath
    }

    try {
      mkdirSync(this.thumbsDir, { recursive: true })
      const img = nativeImage.createFromPath(full)
      if (img.isEmpty()) return full
      const size = img.getSize()
      const side = size.width >= size.height ? 'width' : 'height'
      const resized = size[side] > THUMB_MAX_SIDE
        ? img.resize({[side]: THUMB_MAX_SIDE, quality: 'good'})
        : img
      const thumb = preserveAlpha ? resized.toPNG() : resized.toJPEG(82)
      if (thumb.length > 0) {
        writeFileSync(thumbPath, thumb)
        return thumbPath
      }
      return full
    } catch {
      return full
    }
  }

  public importFromFilePath(sourcePath: string): ProjectImage {
    const ext = extname(sourcePath).toLowerCase()
    if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
      throw new Error(`不支持的图片格式：${ext || '未知'}`)
    }
    const id = randomUUID()
    const filename = `${id}${ext}`
    mkdirSync(this.dir, { recursive: true })
    copyFileSync(sourcePath, join(this.dir, filename))
    // Pre-generate thumbnail immediately so UI renders instantly
    this.resolveOrCreateThumbPath(filename)
    return {
      id,
      filename,
      originalName: basename(sourcePath),
      caption: '',
      createdAt: new Date().toISOString()
    }
  }

  public saveFromDataUrl(dataUrl: string, originalName = '粘贴图片.png'): ProjectImage {
    if (typeof dataUrl !== 'string') {
      throw new Error('图片数据格式无效')
    }
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!match) {
      throw new Error('仅支持 PNG / JPG / WEBP / GIF 图片')
    }
    const mime = match[1].toLowerCase()
    const ext = MIME_TO_EXT[mime] ?? '.png'
    const buf = Buffer.from(match[2], 'base64')
    if (buf.length === 0) {
      throw new Error('图片内容为空')
    }
    if (buf.length > MAX_IMAGE_BYTES) {
      throw new Error('单张图片大小不能超过 20MB')
    }

    const id = randomUUID()
    const filename = `${id}${ext}`
    mkdirSync(this.dir, { recursive: true })
    writeFileSync(join(this.dir, filename), buf)
    this.resolveOrCreateThumbPath(filename)
    return {
      id,
      filename,
      originalName: originalName.slice(0, 80) || `image${ext}`,
      caption: '',
      createdAt: new Date().toISOString()
    }
  }

  public removeFile(filename: string): void {
    const full = this.resolveSafePath(filename)
    if (full) {
      try {
        unlinkSync(full)
      } catch {
        // Ignore deletion race errors
      }
    }
    if (this.isSafeFilename(filename)) {
      for (const suffix of ['.thumb.jpg', '.thumb.png']) {
        const thumbPath = join(this.thumbsDir, filename + suffix)
        if (existsSync(thumbPath)) {
          try {
            unlinkSync(thumbPath)
          } catch {
            // Ignore deletion races.
          }
        }
      }
    }
  }
}
