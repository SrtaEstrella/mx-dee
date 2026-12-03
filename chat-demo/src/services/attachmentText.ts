import { API_ORIGIN } from './api/client.js'

/** 附件正文缓存：附件 id → 已解析的文本。发请求时若消息里没有文本，用它兜底 */
const texts = new Map<string, string>()

export const getAttachmentText = (id: string): string | undefined => texts.get(id)

export const setAttachmentText = (id: string, text: string) => {
  if (text) {
    texts.set(id, text)
  }
}

/**
 * 让网关把文档取成文本（先 PDF 文本层，再官方 OCR）。
 * 不抛错：解析失败返回 null，调用方按无文本处理。
 */
export const extractAttachmentText = async (
  blob: Blob,
  name: string,
  mimeType: string
): Promise<string | null> => {
  try {
    const form = new FormData()
    form.append('file', blob, name)
    form.append('mime', mimeType || blob.type || 'application/octet-stream')
    const response = await fetch(`${API_ORIGIN}/attachments/text`, { method: 'POST', body: form })
    if (!response.ok) {
      return null
    }
    const body = (await response.json()) as { text?: string }
    return body.text?.trim() ? body.text : null
  } catch {
    return null
  }
}
