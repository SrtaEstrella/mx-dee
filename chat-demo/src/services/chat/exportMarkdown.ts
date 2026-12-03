import { getVisibleMessages } from './branches.js'
import type { AssistantMessage, Message, Session, UserMessage } from './types.js'

/** 文件名里的非法字符替换掉，避免下载失败 */
const safeName = (title: string) =>
  (title || '未命名对话')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)

const pad = (value: number) => String(value).padStart(2, '0')

const formatTime = (timestamp: number) => {
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

const formatSize = (bytes: number) => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${bytes} B`
}

/** 正文里的图片块等非文本内容不导出，只保留可读文本 */
const replyText = (reply: AssistantMessage) =>
  reply.blocks
    .flatMap((block) => (block.type === 'text' && !block.isTemplate ? [block.text] : []))
    .join('\n\n')
    .trim()

const userSection = (message: UserMessage): string => {
  const parts: string[] = []
  if (message.content.trim()) {
    parts.push(message.content.trim())
  }
  if (message.files.length > 0) {
    const files = message.files
      .map((file) => `- ${file.name}（${formatSize(file.size)}）`)
      .join('\n')
    parts.push(`**附件**\n\n${files}`)
  }
  return parts.join('\n\n')
}

/**
 * 会话导出为 Markdown：只导出当前激活的分支路径，思考过程与工具块不写入，
 * 版式按「提问 → 回答」分节，便于直接阅读或贴进笔记。
 */
export const sessionToMarkdown = (session: Session): string => {
  const messages: Message[] = getVisibleMessages(session)
  const lines: string[] = [`# ${session.title || '未命名对话'}`]
  const meta = [
    `- 创建：${formatTime(session.createdAt)}`,
    `- 更新：${formatTime(session.updatedAt)}`,
    `- 消息：${messages.filter((message) => message.role === 'user').length} 轮`,
  ]
  lines.push(meta.join('\n'))

  let turn = 0
  for (const message of messages) {
    if (message.role === 'user') {
      turn += 1
      const body = userSection(message)
      lines.push(`## ${turn}. 提问 · ${formatTime(message.createdAt)}`)
      if (body) {
        lines.push(body)
      }
      continue
    }
    const text = replyText(message)
    if (!text) {
      continue
    }
    const model = message.model ? ` · ${message.model}` : ''
    lines.push(`## 回答 · ${formatTime(message.createdAt)}${model}`)
    lines.push(text)
  }

  return lines.join('\n\n') + '\n'
}

/** 触发浏览器下载 */
export const downloadMarkdown = (session: Session) => {
  const markdown = sessionToMarkdown(session)
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${safeName(session.title)}.md`
  // 部分浏览器要求元素在文档里才会真正触发下载
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  // 立即撤销会让下载拿不到内容，稍后释放
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
