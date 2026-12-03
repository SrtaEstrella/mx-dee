import { inflateSync } from 'node:zlib'

/**
 * 极简 PDF 文本层提取：解码 FlateDecode 内容流，抓 Tj / TJ / ' / " 里的字符串。
 *
 * 目标只是"判断有没有可直接读取的文本层"并取回它：字体编码复杂的 PDF（常见于中文
 * CID 字体）会解出乱码，此时由调用方退回 OCR。不追求版面与顺序的完整性。
 */

/** 判断解出的文本是否可信：可打印字符与常用标点占比够高才算成功 */
const meaningful = (text) => {
  if (!text) return false
  let good = 0
  for (const char of text) {
    const code = char.codePointAt(0)
    if (code === 9 || code === 10 || code === 13) good += 1
    else if (code >= 0x20 && code <= 0x7e) good += 1
    else if (code >= 0x4e00 && code <= 0x9fff) good += 1
    else if (code >= 0x3000 && code <= 0x303f) good += 1
    else if (code >= 0xff00 && code <= 0xffef) good += 1
  }
  return good / [...text].length >= 0.85
}

/** 处理 PDF 字符串里的转义 */
const unescape = (raw) => {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i]
    if (char !== '\\') {
      out += char
      continue
    }
    const next = raw[i + 1]
    i += 1
    if (next === 'n') out += '\n'
    else if (next === 'r') out += '\r'
    else if (next === 't') out += '\t'
    else if (next === 'b') out += '\b'
    else if (next === 'f') out += '\f'
    else if (next === '(' || next === ')' || next === '\\') out += next
    else if (next >= '0' && next <= '7') {
      let octal = next
      while (octal.length < 3 && raw[i + 1] >= '0' && raw[i + 1] <= '7') {
        octal += raw[i + 1]
        i += 1
      }
      out += String.fromCharCode(parseInt(octal, 8))
    } else if (next === '\n') {
      // 续行
    } else {
      out += next ?? ''
    }
  }
  return out
}

/** 从一段已解码的内容流里取出文本 */
const textOfContent = (content) => {
  let out = ''
  // (…)Tj 与 [(…)(…)]TJ：按出现顺序把括号字符串拼起来，遇到换行类操作符补空格
  const tokens = content.match(/\((?:[^()\\]|\\.)*\)|<[0-9A-Fa-f\s]+>/g) || []
  for (const token of tokens) {
    if (token.startsWith('<')) {
      const hex = token.slice(1, -1).replace(/\s+/g, '')
      if (hex.length % 4 === 0) {
        // UTF-16BE
        let text = ''
        for (let i = 0; i < hex.length; i += 4) {
          text += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16))
        }
        if (meaningful(text)) out += text
      } else if (hex.length % 2 === 0) {
        let text = ''
        for (let i = 0; i < hex.length; i += 2) {
          text += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16))
        }
        if (meaningful(text)) out += text
      }
    } else {
      out += unescape(token.slice(1, -1))
    }
  }
  return out
}

/** 解出 PDF 的文本层；解不出或不可信时返回空串 */
export const extractPdfText = (data) => {
  const buffer = Buffer.from(data)
  const chunks = []
  let offset = 0
  while (offset < buffer.length) {
    const start = buffer.indexOf('stream', offset)
    if (start < 0) break
    let dataStart = start + 'stream'.length
    if (buffer[dataStart] === 0x0d) dataStart += 1
    if (buffer[dataStart] === 0x0a) dataStart += 1
    const end = buffer.indexOf('endstream', dataStart)
    if (end < 0) break
    const slice = buffer.subarray(dataStart, end)
    let content = null
    try {
      content = inflateSync(slice).toString('latin1')
    } catch {
      const plain = slice.toString('latin1')
      // 只保留看起来像内容流的部分，避免把二进制图片当成文本
      if (/\bTJ\b|\bTj\b/.test(plain)) content = plain
    }
    if (content) chunks.push(textOfContent(content))
    offset = end + 'endstream'.length
  }
  const text = chunks.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  return meaningful(text) ? text : ''
}
