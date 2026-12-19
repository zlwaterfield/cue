import { parsePreview } from '@shared/markdownPreview'
import { expect, it } from 'vitest'
import { parseMarkdownLines, linesToMarkdown } from '@shared/markdown'
import { preview } from '../../src/renderer/src/editor/markdown'
import { indentCode, wrap } from '@shared/editor/formatting'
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
  const edit = indentCode(text, 4, 7, false)!
  expect(edit.text).toBe('```\n  a\n  b\n```')
  expect(indentCode(edit.text, edit.start, edit.end, true)?.text).toBe(text)
})

it('provides native Markdown runs and safe links without sending markup to the phone', () => {
  const view = parsePreview('## **Bold *nested*** ~~done~~ `x` [web](https://example.org)')
  expect(view?.kind).toBe('h2')
  expect(view?.tokens?.map(t => t.type)).toEqual(expect.arrayContaining([
    'strong_open', 'em_open', 's_open', 'code_inline', 'link_open'
  ]))
  expect(view?.tokens?.find(t => t.type === 'link_open')?.attrGet('href')).toBe('https://example.org')
  expect(parsePreview('[bad](javascript:alert)')).toBeNull()
  expect(parsePreview('> quote')?.kind).toBe('quote')
  expect(parsePreview('---')?.kind).toBe('rule')
  expect(parsePreview('```TS\n  const x = 2\n\n```')).toMatchObject({ language: 'ts', code: '  const x = 2\n' })
  expect(parsePreview('```ts\nunclosed')).toBeNull()
})
