import { loadSession, loadSessionSummaries, scanSessions } from './db.js'
import type { AssistantMessage, Message, Session } from './types.js'

/** 一条会话搜索命中：定位到会话，并带一段可高亮的上下文 */
export type SessionSearchHit = {
  sessionId: string
  sessionTitle: string
  /** 会话最后更新时间，用于排序与展示 */
  updatedAt: number
  /** 命中标题（true）还是消息正文（false） */
  titleHit: boolean
  /** 命中的消息 id；标题命中时为 undefined，用于点击后滚动定位 */
  messageId?: string
  /** 命中消息的角色；标题命中时为 undefined */
  role?: Message['role']
  /** 截取的上下文片段，已把换行压成空格以免撑开行高 */
  snippet: string
  /** snippet 内命中区间，供界面高亮 */
  matchStart: number
  matchEnd: number
}

/** 命中前后各保留多少字符 */
const CONTEXT_BEFORE = 28
const CONTEXT_AFTER = 56

/** 助手回复的可搜索文本；工具块与引用不参与搜索 */
const assistantText = (message: AssistantMessage): string =>
  message.blocks
    .map((block) => {
      if (block.type === 'text') {
        return block.isTemplate ? '' : block.text
      }
      if (block.type === 'thinking') {
        return block.thinking
      }
      return ''
    })
    .filter(Boolean)
    .join('\n')

const messageText = (message: Message): string =>
  message.role === 'user' ? message.content : assistantText(message)

/**
 * 截取命中位置附近的上下文。
 * 换行逐个替换为空格，长度不变，匹配区间在片段内保持有效。
 */
const buildSnippet = (text: string, index: number, length: number) => {
  const start = Math.max(0, index - CONTEXT_BEFORE)
  const end = Math.min(text.length, index + length + CONTEXT_AFTER)
  const head = start > 0 ? '…' : ''
  const tail = end < text.length ? '…' : ''
  const raw = text.slice(start, end).replace(/\s/g, ' ')
  return {
    snippet: head + raw + tail,
    matchStart: head.length + (index - start),
    matchEnd: head.length + (index - start) + length,
  }
}

/**
 * 输入 YYYYMMDD 时解析成浏览器本地时区当天的时间范围（左闭右开）。
 * 格式或日期无效（例如 20250230）返回 null，按普通关键词处理。
 */
export const parseDateQuery = (query: string): { start: number; end: number } | null => {
  if (!/^\d{8}$/.test(query)) {
    return null
  }
  const year = Number(query.slice(0, 4))
  const month = Number(query.slice(4, 6))
  const day = Number(query.slice(6, 8))
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const start = new Date(year, month - 1, day)
  if (
    start.getFullYear() !== year ||
    start.getMonth() !== month - 1 ||
    start.getDate() !== day
  ) {
    return null
  }
  const end = new Date(year, month - 1, day + 1)
  return { start: start.getTime(), end: end.getTime() }
}

/**
 * 在全部会话里搜索关键词（大小写不敏感的子串匹配）。
 * 输入合法的 YYYYMMDD 时改为按消息创建日期查找，全局与单会话都适用。
 *
 * 标题取自摘要表，正文由游标逐条扫描。
 * 每个会话最多产出一条关键词命中；日期检索则返回当天各条消息。
 * signal 用于在输入变化时中断旧查询。
 */
export const searchSessions = async (
  query: string,
  options: { limit?: number; signal?: AbortSignal; sessionId?: string } = {}
): Promise<SessionSearchHit[]> => {
  const keyword = query.trim().toLowerCase()
  if (!keyword) {
    return []
  }
  const limit = options.limit ?? 50
  const hits: SessionSearchHit[] = []
  const seen = new Set<string>()
  const dateRange = parseDateQuery(keyword)

  /** 按消息创建日期命中的结果；月度或年份切换由 Date 自己进位 */
  const dateHit = (session: Session, message: Message) => {
    const text = messageText(message)
    if (!text.trim()) {
      return null
    }
    return {
      sessionId: session.id,
      sessionTitle: session.title,
      updatedAt: message.createdAt,
      titleHit: false,
      messageId: message.id,
      role: message.role,
      ...buildSnippet(text, 0, 0),
    } satisfies SessionSearchHit
  }

  if (dateRange) {
    const start = dateRange.start
    const end = dateRange.end
    if (options.sessionId) {
      const session = await loadSession(options.sessionId)
      if (!session || options.signal?.aborted) {
        return []
      }
      for (const message of session.messages) {
        if (message.createdAt < start || message.createdAt >= end) {
          continue
        }
        const hit = dateHit(session, message)
        if (hit) hits.push(hit)
      }
      return hits.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit)
    }

    await scanSessions((session) => {
      if (options.signal?.aborted) {
        return false
      }
      for (const message of session.messages) {
        if (message.createdAt < start || message.createdAt >= end) {
          continue
        }
        const hit = dateHit(session, message)
        if (hit) hits.push(hit)
      }
      return true
    })
    return hits.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit)
  }

  // 指定会话时只搜这一条，并且每条消息都可能命中（对话内搜索）
  if (options.sessionId) {
    const session = await loadSession(options.sessionId)
    if (!session || options.signal?.aborted) {
      return []
    }
    for (const message of session.messages) {
      if (hits.length >= limit) {
        break
      }
      const text = messageText(message)
      if (!text) continue
      const index = text.toLowerCase().indexOf(keyword)
      if (index < 0) continue
      hits.push({
        sessionId: session.id,
        sessionTitle: session.title,
        updatedAt: message.createdAt,
        titleHit: false,
        messageId: message.id,
        role: message.role,
        ...buildSnippet(text, index, keyword.length),
      })
    }
    return hits.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  const summaries = await loadSessionSummaries()
  if (options.signal?.aborted) {
    return []
  }

  // 标题命中优先展示
  for (const summary of summaries) {
    if (hits.length >= limit) break
    const index = summary.title.toLowerCase().indexOf(keyword)
    if (index < 0) continue
    seen.add(summary.id)
    hits.push({
      sessionId: summary.id,
      sessionTitle: summary.title,
      updatedAt: summary.updatedAt,
      titleHit: true,
      snippet: summary.title,
      matchStart: index,
      matchEnd: index + keyword.length,
    })
  }

  // 正文命中：游标逐条扫描，命中即止（每会话一条）
  if (hits.length < limit) {
    await scanSessions((session) => {
      if (options.signal?.aborted || hits.length >= limit) {
        return false
      }
      if (seen.has(session.id)) {
        return true
      }
      for (const message of session.messages) {
        const text = messageText(message)
        if (!text) continue
        const index = text.toLowerCase().indexOf(keyword)
        if (index < 0) continue
        seen.add(session.id)
        hits.push({
          sessionId: session.id,
          sessionTitle: session.title,
          updatedAt: session.updatedAt,
          titleHit: false,
          messageId: message.id,
          role: message.role,
          ...buildSnippet(text, index, keyword.length),
        })
        break
      }
      return true
    })
  }

  return hits.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit)
}
