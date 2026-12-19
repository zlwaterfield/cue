import { expect, it } from 'vitest'
import { parseMarkdownLines, linesToMarkdown } from '@shared/markdown'
import { preview } from '../../src/renderer/src/editor/markdown'
import { codeEdit, wrap } from '../../src/renderer/src/editor/formatting'
import { memoryRepo, newItem } from './helpers'

it('preserves fenced code through paste, SQLite, and Markdown export', () => {
  const text = '```ts\n  const n = 1  \n\n- [ ] literal\n```'
  const lines = parseMarkdownLines(text, true)
  expect(lines).toHaveLength(1)
  expect(linesToMarkdown(lines, { document: true })).toBe(text)
  const repo = memoryRepo()
  const item = newItem({ text })
  repo.saveItems([item])
  expect(repo.loadDates([item.date])[0].text).toBe(text)
})

it('keeps untrusted HTML and images inert and allows web links only', () => {
  const html = preview('**x** <script> ![pic](https://example.com) [bad](javascript:alert) [ok](https://example.com)')!.html
  expect(html).not.toMatch(/<script|<img|href="javascript/)
  expect(html).toContain('href="https://example.com"')
  expect(preview('```unknown\n<img>\n```')?.code).toBe('<img>')
})

it('toggles emphasis and indents code selections', () => {
  expect(wrap('abc', 0, 3, '**')).toEqual({ text: '**abc**', start: 2, end: 5 })
  expect(wrap('**abc**', 2, 5, '**').text).toBe('abc')
  const text = '```\na\nb\n```'
  const edit = codeEdit(text, 4, 7, 'Tab', false)!
  expect(edit.text).toBe('```\n  a\n  b\n```')
  expect(codeEdit(edit.text, edit.start, edit.end, 'Tab', true)?.text).toBe(text)
})
