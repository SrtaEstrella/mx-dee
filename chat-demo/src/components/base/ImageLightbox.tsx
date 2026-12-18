import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { useFileView } from '../files/useFileView.js'
import { IconChevronRightOutline14, IconCloseOutline16 } from './icons.js'
import styles from './ImageLightbox.module.css'

export type ImagePreviewItem = {
  key: string
  name: string
  /** 草稿是 File，已发送的消息是 IndexedDB 里的原件 id */
  source: File | string
}

/**
 * 应用内图片预览：遮罩 + 居中大图，点遮罩、关闭按钮或按 Esc 退出。
 * 多张图时显示左右按钮，并支持方向键切换（循环）。
 * 挂在 body 上，避免被消息列表的层叠上下文裁掉。
 */
export const ImageLightbox = ({
  images,
  initialIndex = 0,
  onClose,
}: {
  images: ImagePreviewItem[]
  initialIndex?: number
  onClose: () => void
}) => {
  const t = useTranslate()
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const countRef = useRef(images.length)
  countRef.current = images.length
  const [index, setIndex] = useState(() => Math.min(Math.max(initialIndex, 0), images.length - 1))
  const current = images[index]
  const { url } = useFileView(current.source, current.name)
  const multiple = images.length > 1

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (countRef.current > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault()
        event.stopPropagation()
        const step = event.key === 'ArrowRight' ? 1 : -1
        setIndex((value) => (value + step + countRef.current) % countRef.current)
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus?.()
    }
  }, [])

  return createPortal(
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t('imagePreview')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      {url ? (
        <img key={current.key} className={styles.image} src={url} alt={current.name} draggable={false} />
      ) : (
        <span className={styles.loading} aria-hidden />
      )}
      {multiple ? (
        <>
          <button
            type="button"
            className={clsx(styles.nav, styles.prev)}
            aria-label={t('previousImage')}
            onClick={() => setIndex((value) => (value - 1 + images.length) % images.length)}
          >
            <IconChevronRightOutline14 />
          </button>
          <button
            type="button"
            className={clsx(styles.nav, styles.next)}
            aria-label={t('nextImage')}
            onClick={() => setIndex((value) => (value + 1) % images.length)}
          >
            <IconChevronRightOutline14 />
          </button>
        </>
      ) : null}
      <div className={styles.caption}>
        {current.name}
        {multiple ? ` · ${index + 1}/${images.length}` : null}
      </div>
      <button
        ref={closeRef}
        type="button"
        className={styles.close}
        aria-label={t('close')}
        onClick={onClose}
      >
        <IconCloseOutline16 />
      </button>
    </div>,
    document.body
  )
}
