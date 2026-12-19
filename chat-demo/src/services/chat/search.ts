import { loadSession, loadSessionSummaries, scanSessions } from './db.js'
import type { AssistantMessage, Message } from './types.js'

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
 * 在全部会话里搜索关键词（大小写不敏感的子串匹配），标题与消息正文都会参与。
 * 输入合法的 YYYYMMDD 时还会额外按消息创建日期匹配：日期命中与关键词命中合并，
 * 同一个会话标题 / 同一条消息不重复返回。会话内搜索则同时匹配当前会话的日期与正文。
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
  const dateRange = parseDateQuery(keyword)

  // 指定会话：每条命中的消息都返回，日期与关键词可以同时命中同一条消息
  if (options.sessionId) {
    const session = await loadSession(options.sessionId)
    if (!session || options.signal?.aborted) {
      return []
    }
    const hits: SessionSearchHit[] = []
    for (const message of session.messages) {
      const text = messageText(message)
      if (!text) {
        continue
      }
      const dateMatch =
        !!dateRange && message.createdAt >= dateRange.start && message.createdAt < dateRange.end
      const index = text.toLowerCase().indexOf(keyword)
      const keywordMatch = index >= 0
      if (!dateMatch && !keywordMatch) {
        continue
      }
      hits.push({
        sessionId: session.id,
        sessionTitle: session.title,
        updatedAt: message.createdAt,
        titleHit: false,
        messageId: message.id,
        role: message.role,
        ...buildSnippet(
          text,
          keywordMatch ? index : 0,
          keywordMatch ? keyword.length : 0
        ),
      })
    }
    return hits.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit)
  }

  // 全局关键词：标题命中，以及每个会话至多一条正文命中
  const summaries = await loadSessionSummaries()
  if (options.signal?.aborted) {
    return []
  }
  const keywordHits: SessionSearchHit[] = []
  const titleMatched = new Set<string>()
  for (const summary of summaries) {
    const index = summary.title.toLowerCase().indexOf(keyword)
    if (index < 0) {
      continue
    }
    titleMatched.add(summary.id)
    keywordHits.push({
      sessionId: summary.id,
      sessionTitle: summary.title,
      updatedAt: summary.updatedAt,
      titleHit: true,
      snippet: summary.title,
      matchStart: index,
      matchEnd: index + keyword.length,
    })
  }

  // 日期命中与关键词正文命中共用一次游标扫描
  const dateHits: SessionSearchHit[] = []
  await scanSessions((session) => {
    if (options.signal?.aborted) {
      return false
    }
    if (dateRange) {
      for (const message of session.messages) {
        if (message.createdAt < dateRange.start || message.createdAt >= dateRange.end) {
          continue
        }
        const text = messageText(message)
        if (!text.trim()) {
          continue
        }
        // 日期命中的消息里如果也包含关键词，顺带高亮它
        const index = text.toLowerCase().indexOf(keyword)
        const keywordMatch = index >= 0
        dateHits.push({
          sessionId: session.id,
          sessionTitle: session.title,
          updatedAt: message.createdAt,
          titleHit: false,
          messageId: message.id,
          role: message.role,
          ...buildSnippet(
            text,
            keywordMatch ? index : 0,
            keywordMatch ? keyword.length : 0
          ),
        })
      }
    }

    if (!titleMatched.has(session.id)) {
      for (const message of session.messages) {
        const text = messageText(message)
        if (!text) {
          continue
        }
        const index = text.toLowerCase().indexOf(keyword)
        if (index < 0) {
          continue
        }
        keywordHits.push({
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
    }
    return true
  })

  // 合并：同一标题或同一条消息只保留一次。日期命中优先保留消息自己的时间，
  // 且在生成时已高亮其中出现的关键词。
  const merged = new Map<string, SessionSearchHit>()
  for (const hit of dateHits) {
    merged.set(`${hit.sessionId}:${hit.messageId}`, hit)
  }
  for (const hit of keywordHits) {
    const key = hit.titleHit ? `title:${hit.sessionId}` : `${hit.sessionId}:${hit.messageId}`
    if (!merged.has(key)) {
      merged.set(key, hit)
    }
  }
  return [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit)
}
