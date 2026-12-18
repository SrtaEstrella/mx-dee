import clsx from 'clsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { loadProviders, providerLabel, type ProviderInfo } from '../../services/providers.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { IconUsageOutline16 } from '../base/icons.js'
import styles from './UsagePanel.module.css'

/** 千位分隔；用量里的数字都是整数 */
const count = (value: number) => value.toLocaleString('en-US')

/** 占比很小时保留两位，避免总是显示 0.0% */
const formatPercent = (value: number) => (value < 0.1 && value > 0 ? value.toFixed(2) : value.toFixed(1))

/** 上下文窗口：deepseek 系列均为 1M，未知模型按 1M 估算 */
const CONTEXT_WINDOW = 1_000_000

/**
 * 本轮用量明细：只统计 token，不计金额。
 * 数据来自回复自身的 usage，随消息一起持久化，因此历史轮次也能查看。
 */
export const UsagePanel = ({ message }: { message: AssistantMessage }) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null)
  /** 面板挂在 body 上，位置按操作区与按钮的实际位置计算，避免被消息容器裁掉 */
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const buttonRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const usage = message.usage

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const button = buttonRef.current
    const panel = panelRef.current
    const row = button?.parentElement
    if (!button || !panel || !row) {
      return
    }
    const rowRect = row.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    const width = panel.offsetWidth
    const height = panel.offsetHeight
    // 左端与按钮组对齐
    const left = Math.min(Math.max(12, rowRect.left), window.innerWidth - width - 12)
    // 上方放不下时改放下方，并限制在视口内
    const above = buttonRect.top - 8 - height
    const top =
      above >= 8 ? above : Math.min(buttonRect.bottom + 8, window.innerHeight - height - 8)
    setPosition({ left, top })
  }, [open, providers])

  useEffect(() => {
    if (!open || providers) {
      return
    }
    void loadProviders().then(setProviders).catch(() => setProviders([]))
  }, [open, providers])

  // 点击面板外、按 Esc 或滚动时收起
  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    const onScroll = () => setOpen(false)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  if (!usage) {
    return null
  }

  const input = usage.input_tokens ?? 0
  const cached = usage.cache_read_input_tokens ?? 0
  const output = usage.output_tokens ?? 0
  const total = input + cached + output
  // 没有输入侧计数时（旧记录或通道未上报）不算比例，显示占位符
  const hasInput = input + cached > 0
  const hitRate = hasInput ? (cached / (input + cached)) * 100 : 0
  // 上下文占用：本轮的输入（含缓存命中）+ 输出已覆盖此前全部对话
  const contextPercent = (total / CONTEXT_WINDOW) * 100
  const provider = providerLabel(message.providerId, providers) || '-'
  const model = message.model || '-'
  const unit = t('usageTokenUnit')

  const rows: { key: string; label: string; value: string }[] = [
    { key: 'provider', label: t('usageProvider'), value: provider },
    { key: 'model', label: t('usageModel'), value: model },
    { key: 'hit', label: t('usageCacheHit'), value: hasInput ? `${formatPercent(hitRate)}%` : '—' },
    { key: 'input', label: t('usageUncachedInput'), value: hasInput ? `${count(input)} ${unit}` : '—' },
    { key: 'cached', label: t('usageCacheRead'), value: hasInput ? `${count(cached)} ${unit}` : '—' },
    { key: 'output', label: t('usageOutput'), value: `${count(output)} ${unit}` },
  ]

  return (
    <span ref={buttonRef} className={styles.wrapper}>
      <IconButton
        icon={<IconUsageOutline16 />}
        tooltip={t('usageTitle')}
        tooltipPlacement="bottom"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      />
      {open
        ? createPortal(
            <div
              ref={panelRef}
              className={styles.panel}
              role="dialog"
              aria-label={t('usageTitle')}
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                visibility: position ? 'visible' : 'hidden',
              }}
            >
              <div className={styles.header}>
                <span className={styles.headerIcon}>
                  <IconUsageOutline16 />
                </span>
                <span className={styles.headerTitle}>{t('usageTitle')}</span>
                <span className={styles.headerTotal}>
                  {count(total)} {unit}
                </span>
              </div>
              <dl className={styles.rows}>
                {rows.map((row) => (
                  <div
                    key={row.key}
                    className={clsx(
                      styles.row,
                      (row.key === 'provider' || row.key === 'model') && styles.source
                    )}
                  >
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <div className={styles.context}>
                <span
                  className={styles.contextTrack}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(contextPercent)}
                >
                  <span style={{ width: `${Math.min(100, contextPercent)}%` }} />
                </span>
                <span className={styles.contextText}>
                  {t('usageContext', { percent: formatPercent(contextPercent) })}
                </span>
              </div>
            </div>,
            document.body
          )
        : null}
    </span>
  )
}
