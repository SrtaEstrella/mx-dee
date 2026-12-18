import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { IconCloseOutline16 } from './icons.js'
import styles from './ImageLightbox.module.css'

/**
 * 应用内图片预览：遮罩 + 居中大图，点遮罩、关闭按钮或按 Esc 退出。
 * 挂在 body 上，避免被消息列表的层叠上下文裁掉。
 */
export const ImageLightbox = ({
  url,
  name,
  onClose,
}: {
  url: string
  name: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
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
      <img className={styles.image} src={url} alt={name} draggable={false} />
      <div className={styles.caption}>{name}</div>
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
