import { useSettings } from '../../services/settings.js'
import { Tooltip } from '../base/Tooltip.js'

/** 今天只显示时刻，今年显示月日，跨年显示完整日期 */
const format = (timestamp: number, locale: string): string => {
  const date = new Date(timestamp)
  const now = new Date()
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === now.toDateString()) {
    return time
  }
  const day = date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  if (date.getFullYear() === now.getFullYear()) {
    return `${day} ${time}`
  }
  const full = date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
  return `${full} ${time}`
}

/** 消息时间：用户消息在操作按钮左侧，模型消息在右侧；悬停显示完整日期时间 */
export const MessageTime = ({ createdAt, className }: { createdAt: number; className?: string }) => {
  const locale = useSettings((state) => state.locale)
  const full = new Date(createdAt).toLocaleString(locale)
  return (
    <Tooltip content={full} placement="bottom">
      <time className={className} dateTime={new Date(createdAt).toISOString()}>
        {format(createdAt, locale)}
      </time>
    </Tooltip>
  )
}
