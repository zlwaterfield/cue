import { expect, test } from '@playwright/test'
import { launch, paste, focusedText, type Cue } from './app'

let cue: Cue
test.beforeEach(async () => { cue = await launch() })
test.afterEach(async () => { await cue.app.close() })

test('daily Markdown switches between formatted and editable source', async () => {
  const { page } = cue
  const source = '## **Review** *notes* ~~old~~ `code`'
  await page.keyboard.type(source)
  await page.keyboard.press('Enter')
  const title = page.locator('.md-h2')
  await expect(title.locator('strong')).toHaveText('Review')
  await expect(title.locator('em')).toHaveText('notes')
  await expect(title.locator('s')).toHaveText('old')
  await expect(title.locator('code')).toHaveText('code')
  await title.locator('strong').click()
  expect(await focusedText(page)).toBe(source)
  await expect(title).toHaveCount(0)
})

test('fenced code is one item with literal paste, highlighting and persistence', async () => {
  const { page, dataDir } = cue
  const code = 'const n = 42\n\n  // keep spaces\n  - literal'
  await page.keyboard.type('```ts')
  await page.keyboard.press('Enter')
  await paste(page, code)
  expect(await focusedText(page)).toBe('```ts\n' + code + '\n```')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('.md-code .hljs-keyword')).toHaveText('const')
  await cue.app.close()
  cue = await launch(dataDir)
  expect(await cue.page.locator('.md-code').textContent()).toBe(code)
})

test('pasted fences preserve blank lines and list markers', async () => {
  const { page } = cue
  await paste(page, '## Example\n```python\ndef example():\n\n    return 1\n```\nAfter')
  await expect(page.locator('.md-code .hljs-keyword')).toHaveText(['def', 'return'])
  expect(await page.locator('.md-code').textContent()).toBe('def example():\n\n    return 1')
  expect(await focusedText(page)).toBe('After')
})

test('format shortcuts work from a blank day and undo restores the source', async () => {
  const { page } = cue
  await page.keyboard.press('Meta+b')
  await page.keyboard.type('abc')
  expect(await focusedText(page)).toBe('**abc**')
  await page.keyboard.press('Meta+z')
  expect(await focusedText(page)).toBe('****')
  await page.keyboard.press('Meta+Shift+z')
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('.md-body strong')).toHaveText('abc')
})

test('typing the closing fence and pressing Return leaves the block', async () => {
  const { page } = cue
  await page.keyboard.type('```unknown')
  await page.keyboard.press('Enter')
  await page.keyboard.type('<img>')
  await page.keyboard.press('Enter')
  await page.keyboard.type('```')
  await page.keyboard.press('Enter')
  await expect(page.locator('.md-code')).toHaveText('<img>')
  await expect(page.locator('.md-code img')).toHaveCount(0)
  expect(await focusedText(page)).toBe('')
})

test('note and code fonts apply independently and persist after restart', async () => {
  const { page, dataDir } = cue
  await paste(page, 'Text with `code`\n```js\nconst n = 42\n```\nAfter')
  await page.keyboard.press('Meta+,')
  const noteFonts = page.getByRole('combobox', { name: 'Note font' })
  const codeFonts = page.getByRole('combobox', { name: 'Code font' })
  await expect(noteFonts.locator('option')).toContainText(['Helvetica'])
  await expect(codeFonts.locator('option')).toContainText(['Helvetica'])
  await noteFonts.selectOption('Helvetica')
  await expect(page.locator('.md-inline')).toHaveCSS('font-family', /Helvetica,/)
  await expect(page.locator('.md-inline code')).not.toHaveCSS('font-family', /Helvetica,/)
  await page.getByRole('combobox', { name: 'Code font' }).selectOption('Monaco')
  await expect(page.locator('.md-inline code')).toHaveCSS('font-family', /Monaco/)
  await expect(page.locator('.md-code')).toHaveCSS('font-family', /Monaco/)
  await page.keyboard.press('Escape')
  await page.locator('.md-code').click()
  await expect(page.locator('.has-code .text')).toHaveCSS('font-family', /Monaco/)
  await cue.app.close()
  cue = await launch(dataDir)
  await expect(cue.page.locator('.md-inline')).toHaveCSS('font-family', /Helvetica,/)
  await expect(cue.page.locator('.md-code')).toHaveCSS('font-family', /Monaco/)
})
