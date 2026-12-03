import type { Node as MdAstNode, Nodes, Parent, RootContent, Root, Text } from 'mdast'
import { findAndReplace } from 'mdast-util-find-and-replace'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { mathFromMarkdown } from 'mdast-util-math'
import { gfm } from 'micromark-extension-gfm'
import { math } from 'micromark-extension-llm-math'
import type { Source } from '../chat/view.js'

/** 正文里的 [citation:N]，已换成对应来源 */
export interface CitationNode extends MdAstNode {
  type: 'citation'
  source: Source
}

declare module 'mdast' {
  interface RootContentMap {
    citation: CitationNode
  }

  interface PhrasingContentMap {
    citation: CitationNode
  }
}

const text = (value: string): Text => ({ type: 'text', value })

/**
 * 把模型常用的 $…$ 行内公式改写成 TeX 定界符 \(…\)。
 *
 * 单美元解析默认关闭（避免「$5 与 $10」这类价格被当成公式），而模型几乎只用 $…$。
 * 只改写"像公式"的片段：无空白，且要么含反斜杠命令或 ^ _ { }，要么是 x / r / X_c
 * 这类含字母的单个记号；纯数字与货币写法（如 $100-$200）保持原样。
 * 代码块与行内代码整体跳过，不参与改写。
 */
const texifyInlineMath = (input: string): string => {
  const codes: string[] = []
  const masked = input
    // 围栏代码块与行内代码先换成占位符，避免被当作公式
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, (block) => `\u0000${codes.push(block) - 1}\u0000`)
    .replace(/`[^`\n]*`/g, (code) => `\u0000${codes.push(code) - 1}\u0000`)

  const converted = masked.replace(/\$([^$\n]{1,400}?)\$/g, (whole, body: string) => {
    if (!body.trim()) {
      return whole
    }
    // 带 LaTeX 命令或上下标的，即使中间有空格也是公式；单个记号则要求不含空白
    const latexLike = /[\\^_{}]/.test(body)
    const singleSymbol = !/\s/.test(body) && /[A-Za-z]/.test(body) && body.length <= 40
    return latexLike || singleSymbol ? `\\(${body}\\)` : whole
  })

  return converted.replace(/\u0000(\d+)\u0000/g, (_, index: string) => codes[Number(index)] ?? '')
}

/**
 * 解析正文，并把渲染器不单独处理的节点提前换掉，渲染时无需再读原文：
 * - 传入 sources 时，[citation:N] 换成角标节点，找不到来源的直接去掉
 * - disableLink 时链接只保留文字
 * - 删除线保留原样的 ~ 定界符，脚注、引用式链接与定义显示原文
 */
export function toMdAst(
  input: string,
  { sources, disableLink }: { sources: Source[] | undefined; disableLink: boolean }
): Root {
  // 改写后的文本与 AST 的 offset 必须来自同一份内容
  const source = texifyInlineMath(input)
  const ast = fromMarkdown(source, {
    extensions: [
      // codeIndented 语法导致有前导空格的列表无法正常渲染
      { ...gfm(), disable: { null: ['codeIndented'] } },
      // 单美元公式仍交给上面的改写处理，这里保持关闭，避免价格被误判
      math({ singleDollarTextMath: false }),
    ],
    mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
  })
  if (sources) {
    const sourcesByIndex = new Map(sources.map((source) => [source.index, source]))
    findAndReplace(
      ast,
      [
        /\[citation:(\d+)\]/g,
        (_: string, index: string): CitationNode | '' => {
          const source = sourcesByIndex.get(Number(index))
          return source ? { type: 'citation', source } : ''
        },
      ],
      { ignore: ['linkReference'] }
    )
  }
  const raw = (node: Nodes) => source.slice(node.position?.start.offset, node.position?.end.offset)
  // 先处理子节点，再按需把当前节点换成若干节点
  const simplify = (node: Nodes): Nodes[] => {
    if ('children' in node) {
      ;(node as Parent).children = node.children.flatMap(simplify) as RootContent[]
    }
    switch (node.type) {
      case 'link':
        return disableLink ? node.children : [node]
      case 'delete': {
        // 解析器保证首尾定界符等长
        const delimiter = raw(node).match(/^~+/)?.[0] ?? ''
        return [text(delimiter), ...node.children, text(delimiter)]
      }
      case 'footnoteReference':
      case 'imageReference':
      case 'linkReference':
        return [text(raw(node))]
      case 'footnoteDefinition':
      case 'definition':
        return [{ type: 'paragraph', children: [text(raw(node))] }]
      default:
        return [node]
    }
  }
  simplify(ast)
  return ast
}
