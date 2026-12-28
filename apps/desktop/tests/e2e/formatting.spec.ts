import { expect, test } from '@playwright/test'
import { caret, focusedText, launch, outline, paste, type Cue } from './app'

let cue: Cue
test.beforeEach(async () => void (cue = await launch()))
test.afterEach(async () => void (await cue.app.close()))

const formatted = (n = 0) => cue.page.locator('.day.is-today .formatted').nth(n)

test('a line shows formatted until it is edited, and stays Markdown underneath', async () => {
  const { page } = cue
  await page.keyboard.type('## Plan **bold** and `code`')
  await expect(page.locator('.formatted')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(formatted()).toHaveText('Plan bold and code')
  await expect(formatted().locator('.f-bold')).toHaveText('bold')
  expect(await outline(page)).toContain('## Plan **bold** and `code`')

  // Clicking puts the caret at the character clicked, in the line as written.
  const box = (await formatted().locator('.f-bold').boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  expect(await focusedText(page)).toBe('## Plan **bold** and `code`')
  expect('## Plan **bold** and `code`'.slice(await caret(page))).toMatch(/^(\*\*)?bold/)
  await expect(page.locator('.formatted')).toHaveCount(0)
})

test('a heading does not move the page when it is edited', async () => {
  const { page } = cue
  await paste(page, '# Title\nplain **b**\nlast')
  const rowTop = () => page.locator('.day.is-today .row').nth(2).evaluate((el) => el.getBoundingClientRect().top)
  const before = await rowTop()
  await formatted().click()
  expect(await focusedText(page)).toBe('# Title')
  expect(await rowTop()).toBe(before)
})

test('arrow keys keep their column through formatted lines', async () => {
  const { page } = cue
  await paste(page, 'abcdefghijkl\nsome **bold** words here\nabcdefghijkl')
  await page.keyboard.press('ArrowUp')
  expect(await focusedText(page)).toBe('some **bold** words here')
  const at = await caret(page)
  expect(at).toBeGreaterThan(5)
  expect(at).toBeLessThan(18)
})

test('dragging across a formatted line selects its text', async () => {
  const { page } = cue
  await paste(page, 'one **two** three four five\nlast')
  const box = (await formatted().locator('span').last().boundingBox())!
  await page.mouse.move(box.x + 6, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
  expect((await page.evaluate(() => getSelection()!.toString())).length).toBeGreaterThan(3)
})

test('a starred note renders pasted Markdown, and its title drops the marks', async () => {
  const { page } = cue
  await page.keyboard.press('Meta+Shift+N')
  await page.waitForSelector('.day.is-starred')
  await paste(page, '# Main Document Title\n## Section\nSome **bold**, ~~old~~ and [a link](https://example.com/x).\n---\n> quoted\n```sh\n# a comment\n```\nend')
  await expect(page.locator('.note-strip .is-active')).toHaveText('Main Document Title')
  await expect(page.locator('.day.is-starred .formatted')).toHaveText(['Main Document Title', 'Section', 'Some bold, old and a link.', '', 'quoted'])
  await expect(page.locator('.formatted a')).toHaveAttribute('href', 'https://example.com/x')
  await expect(page.locator('.formatted hr')).toHaveCount(1)
})

test('bold and italic from the keyboard, and undo', async () => {
  const { page } = cue
  await page.keyboard.press('Meta+b')
  await page.keyboard.type('abc')
  expect(await focusedText(page)).toBe('**abc**')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Meta+i')
  expect(await focusedText(page)).toBe('**ab*c***')
  await page.keyboard.press('Meta+z')
  expect(await focusedText(page)).toBe('**abc**')
})

test('bold straight after selecting uses the new selection', async () => {
  const { page } = cue
  await page.keyboard.type('one two')
  // In one go, before the page has been told that the selection changed.
  await page.evaluate(() => {
    const text = document.activeElement!.firstChild!
    getSelection()!.setBaseAndExtent(text, 0, text, 3)
    const mac = navigator.platform.includes('Mac')
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true }))
  })
  expect(await focusedText(page)).toBe('**one** two')
})

test('bold ends with a second press, and Return keeps it whole', async () => {
  const { page } = cue
  await page.keyboard.press('Meta+b')
  await page.keyboard.type('abc')
  await page.keyboard.press('Meta+b')
  await page.keyboard.type(' plain')
  expect(await focusedText(page)).toBe('**abc** plain')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Meta+b')
  await page.keyboard.type('def')
  await page.keyboard.press('Enter')
  await page.keyboard.type('next')
  expect(await outline(page)).toBe('**abc** plain\n**def**\nnext')
})
