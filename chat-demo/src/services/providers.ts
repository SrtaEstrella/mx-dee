import { API_ORIGIN } from './api/client.js'

/** 上游平台标识由服务端适配器注册表提供，客户端不枚举具体渠道 */
export type ProviderPlatform = string

export type ProviderPlatformInfo = {
  key: ProviderPlatform
  label: string
  apiKeyPlaceholder: string
  baseURLPlaceholder: string
}

/** 网关返回的 provider 视图，不含密钥 */
export type ProviderInfo = {
  id: string
  name: string
  platform: ProviderPlatform
  models: string[]
  defaultModel: string
  /** 是否为官方服务端工具通道（搜索、附件、语音都走它） */
  toolsChannel: boolean
  hasKey: boolean
  /** 明确声明支持图片输入的模型；null 表示上游未提供模态标记 */
  visionModels?: string[] | null
  /** 适配器归一后的通道能力 */
  nativeServerTools?: boolean
  acceptsFileIds?: boolean
  preferredForAuto?: boolean
}

const BASE = `${API_ORIGIN}/providers`

const readJson = async <T>(response: Response): Promise<T> => {
  const text = await response.text()
  let body: unknown
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(text || '网关返回了无法解析的响应')
  }
  if (!response.ok) {
    const message =
      typeof body === 'object' && body !== null && 'error' in body
        ? (body as { error?: { message?: string } }).error?.message
        : undefined
    throw new Error(message || `请求失败（${response.status}）`)
  }
  return body as T
}

export const fetchProviders = async (): Promise<ProviderInfo[]> => {
  const body = await readJson<{ providers: ProviderInfo[] }>(await fetch(BASE))
  return body.providers ?? []
}

export const fetchProviderPlatforms = async (): Promise<ProviderPlatformInfo[]> => {
  const body = await readJson<{ platforms: ProviderPlatformInfo[] }>(
    await fetch(`${API_ORIGIN}/provider-platforms`)
  )
  return body.platforms ?? []
}

/** 列表缓存：聊天页偶尔需要显示服务商名称，不必每次都请求网关 */
let providerCache: ProviderInfo[] | null = null
let providerRequest: Promise<ProviderInfo[]> | null = null

export const loadProviders = async (): Promise<ProviderInfo[]> => {
  if (providerCache) {
    return providerCache
  }
  providerRequest ??= fetchProviders()
    .then((list) => {
      providerCache = list
      return list
    })
    .catch((error: unknown) => {
      providerRequest = null
      throw error
    })
  return providerRequest
}

/** 服务商名称；尚未加载时退回 id，不影响用量明细的其他内容 */
export const providerLabel = (id: string | undefined, list: ProviderInfo[] | null): string => {
  if (!id) {
    return ''
  }
  return list?.find((provider) => provider.id === id)?.name ?? id
}

/**
 * 该通道是否接受 Files API 的 file_id 引用（由服务端适配器提供的能力标记）。
 * 不接受的通道要把附件正文内联进消息。
 */
export const providerAcceptsFileIds = (providerId: string | undefined) => {
  if (!providerId) {
    return false
  }
  return providerCache?.find((provider) => provider.id === providerId)?.acceptsFileIds === true
}

/**
 * 该服务商的模型是否明确声明了图片输入。
 * 只认配置里记录的能力：没有该字段或模型不在列表里，一律按纯文本处理（走 OCR 转文字）。
 */
export const modelSupportsImages = (providerId: string | undefined, model: string | undefined) => {
  if (!providerId || !model) {
    return false
  }
  const provider = providerCache?.find((item) => item.id === providerId)
  return Array.isArray(provider?.visionModels) && provider.visionModels.includes(model)
}

export const createProvider = async (input: {
  name: string
  platform: ProviderPlatform
  apiKey: string
  baseURL?: string
  toolsChannel?: boolean
}): Promise<ProviderInfo> => {
  const body = await readJson<{ provider: ProviderInfo }>(
    await fetch(BASE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
  )
  return body.provider
}

export const deleteProvider = async (id: string): Promise<void> => {
  await readJson(await fetch(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' }))
}

/** 指定工具通道：服务端会把其他 provider 的该标记清掉 */
export const setToolsChannel = async (id: string): Promise<ProviderInfo> => {
  const body = await readJson<{ provider: ProviderInfo }>(
    await fetch(`${BASE}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ toolsChannel: true }),
    })
  )
  return body.provider
}

export const refreshProviderModels = async (id: string): Promise<ProviderInfo> => {
  const body = await readJson<{ provider: ProviderInfo }>(
    await fetch(`${BASE}/${encodeURIComponent(id)}/refresh`, { method: 'POST' })
  )
  return body.provider
}
