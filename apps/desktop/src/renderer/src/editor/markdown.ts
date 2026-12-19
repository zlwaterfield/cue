import MarkdownIt from 'markdown-it'
import { fenceStart } from '@shared/markdown'

// Only these inline rules can generate markup. Never accept HTML or load remote images.
const md = new MarkdownIt('zero').enable(['emphasis', 'strikethrough', 'backticks', 'link', 'escape'])
md.validateLink = href => /^https?:\/\//i.test(href)

export function preview(text: string) {
  if (!/[*_~`\[#>\-]/.test(text)) return null
  const lines = text.split('\n')
  const fence = fenceStart.exec(lines[0])
  if (fence && lines.length >= 2 && lines.at(-1)?.trim() === '```') {
    const language = fence[1].toLowerCase()
    const code = lines.slice(1, -1).join('\n')
    return { kind: 'code', language, code, offset: lines[0].length + 1 } as const
  }
  if (lines.length > 1) return null
  if (/^---+$/.test(text)) return { kind: 'rule', html: '<hr>', offset: 0 } as const
  const prefix = /^(#{1,3}|>)\s+/.exec(text)
  if (!prefix && !/[*_~`\[]/.test(text)) return null
  const offset = prefix?.[0].length ?? 0
  const body = text.slice(offset)
  const html = md.renderInline(body)
  if (!prefix && !html.includes('<')) return null
  const kind = !prefix ? 'inline' : prefix[1] === '>' ? 'quote' : 'h' + prefix[1].length
  return { kind, html, offset }
}
