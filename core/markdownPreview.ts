import MarkdownIt from 'markdown-it'
import { fenceStart } from './markdown'

// Only these inline rules can generate markup. Never accept HTML or load remote images.
const md = new MarkdownIt('zero').enable(['emphasis', 'strikethrough', 'backticks', 'link', 'escape'])
md.validateLink = href => /^https?:\/\//i.test(href)

export function parsePreview(text: string) {
  if (!/[*_~`\[#>\-]/.test(text)) return null
  const lines = text.split('\n')
  const fence = fenceStart.exec(lines[0])
  if (fence && lines.length >= 2 && lines.at(-1)?.trim() === '```') {
    const language = fence[1].toLowerCase()
    const code = lines.slice(1, -1).join('\n')
    return { kind: 'code', language, code, offset: lines[0].length + 1 } as const
  }
  if (lines.length > 1) return null
  if (/^---+$/.test(text)) return { kind: 'rule', offset: 0 } as const
  const prefix = /^(#{1,3}|>)\s+/.exec(text)
  if (!prefix && !/[*_~`\[]/.test(text)) return null
  const offset = prefix?.[0].length ?? 0
  const body = text.slice(offset)
  const tokens = md.parseInline(body, {})[0].children ?? []
  if (!prefix && tokens.every(token => token.type === 'text')) return null
  const kind = !prefix ? 'inline' : prefix[1] === '>' ? 'quote' : 'h' + prefix[1].length
  return { kind, tokens, offset }
}

export type Preview = NonNullable<ReturnType<typeof parsePreview>>

export function renderInline(tokens: ReturnType<typeof md.parseInline>): string {
  return md.renderer.renderInline(tokens, md.options, {})
}

/** Return after typing into paired markers should leave the closing marks intact. */
export function afterClosingMarks(text: string, caret: number): number {
  const suffix = text.slice(caret)
  if (!/^[*_~`]+$/.test(suffix)) return caret
  const tokens = parsePreview(text)?.tokens
  if (!tokens) return caret
  let closing = ''
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i]
    if (token.type === 'text' && !token.content) continue
    if (token.nesting !== -1 && token.type !== 'code_inline') break
    closing = token.markup + closing
    if (closing === suffix) return text.length
    if (token.type === 'code_inline' || closing.length >= suffix.length) break
  }
  return caret
}
