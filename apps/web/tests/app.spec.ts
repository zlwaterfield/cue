import { readFileSync } from 'node:fs'
import { expect, test, type FileChooser, type Page } from '@playwright/test'
import { open, ready, saved, today, withoutServer } from './page'

/** Where the web app differs from the Mac app it's made from: keys, files, light and dark, new versions. */

test.skip(...withoutServer)

const settings = async (page: Page, category = 'General'): Promise<void> => {
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('tab', { name: category }).click()
}
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.querySelector('.titlebar')!).backgroundColor)
const LIGHT = 'rgb(255, 255, 255)'
const DARK = 'rgb(24, 24, 26)'

/** Everything on the page that shows or describes a key. */
const shownKeys = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('kbd, .kbd-btn, [title]')].map((el) => `${el.getAttribute('title') ?? ''} ${el.textContent}`).join('\n'))

for (const mac of [false, true]) {
  test.describe(mac ? 'on a Mac' : 'on Windows and Linux', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((platform) => Object.defineProperty(navigator, 'platform', { get: () => platform }), mac ? 'MacIntel' : 'Win32')
      await open(page)
    })
    const mod = mac ? 'Meta' : 'Control'

    test('shows the keys that are on the keyboard', async ({ page }) => {
      await page.keyboard.type('line one')
      await expect(page.getByTitle(mac ? 'Search  ⌘F' : 'Search  Ctrl+F')).toBeVisible()
      await page.keyboard.press(`${mod}+/`)
      const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
      const row = (title: string) => sheet.locator('.shortcut-row', { hasText: title }).locator('kbd')
      await expect(row('Copy page')).toHaveText(mac ? ['⇧', '⌘', 'C'] : ['Ctrl', 'Shift', 'C'])
      await expect(row('Move item up')).toHaveText(mac ? ['⌥', '↑'] : ['Alt', '↑'])
      await expect(row('Open link')).toHaveText(mac ? ['⌘', 'click'] : ['Ctrl', 'click'])
      // The browser opens a window for these, so they're not offered.
      await expect(row('New note')).toHaveCount(0)
      await expect(row('Create item')).toHaveCount(0)
      const keys = await shownKeys(page)
      if (mac) expect(keys).not.toContain('Ctrl')
      else expect(keys).not.toMatch(/[⌘⇧⌥⌃⌫↩⇥]/)
    })

    test('the same key opens a link', async ({ page }) => {
      await page.evaluate(() => {
        window.open = (url) => {
          document.title = String(url)
          return null
        }
      })
      await page.keyboard.type('line with https://example.com/page in it')
      const text = page.locator('.day.is-today .row .text').first()
      const box = (await text.boundingBox())!
      await page.keyboard.down(mod)
      await page.mouse.click(box.x + 120, box.y + box.height / 2)
      await page.keyboard.up(mod)
      await expect(page).toHaveTitle('https://example.com/page')
    })
  })
}

test('Ctrl+Y redoes', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }))
  await open(page)
  await page.keyboard.type('line one')
  await page.keyboard.press('Control+z')
  await expect.poll(() => today(page)).not.toEqual(['line one'])
  await page.keyboard.press('Control+y')
  await expect.poll(() => today(page)).toEqual(['line one'])
})

test('offers nothing that needs a Mac', async ({ page }) => {
  await open(page)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('export')
  await expect(page.locator('.palette')).toContainText('Export as Markdown…')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('data folder')
  await expect(page.locator('.palette')).not.toContainText('Export as Markdown…')
  await expect(page.locator('.palette')).not.toContainText('Finder')
  await page.keyboard.press('Escape')
  for (const category of ['General', 'Your data', 'About']) {
    await settings(page, category)
    const pane = page.getByRole('tabpanel', { name: category })
    await expect(pane).toBeVisible()
    await expect(pane).not.toContainText(/Mac\b|Finder/)
    await page.keyboard.press('Escape')
  }
})

for (const system of ['light', 'dark'] as const) {
  test(`light and dark can be chosen over a ${system} system, and last`, async ({ page }) => {
    const other = system === 'light' ? 'Dark' : 'Light'
    const [own, chosen] = system === 'light' ? [LIGHT, DARK] : [DARK, LIGHT]
    await page.emulateMedia({ colorScheme: system })
    await open(page)
    expect(await background(page)).toBe(own)
    await settings(page)
    await page.getByRole('radio', { name: other }).click()
    await expect.poll(() => background(page)).toBe(chosen)
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(other.toLowerCase())

    // From the first moment of the next page, not once the database has opened.
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.body) return
        observer.disconnect()
        ;(window as unknown as { first: string }).first = document.documentElement.dataset.theme ?? ''
      }).observe(document, { childList: true, subtree: true })
    })
    await page.reload()
    expect(await page.evaluate(() => (window as unknown as { first: string }).first)).toBe(other.toLowerCase())
    await ready(page)
    expect(await background(page)).toBe(chosen)

    await settings(page)
    await page.getByRole('radio', { name: 'System' }).click()
    await expect.poll(() => background(page)).toBe(own)
  })
}

test('a backup made in one browser can be merged into another', async ({ page, browser }) => {
  await open(page)
  await page.keyboard.type('line one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('line two')
  await saved(page).toBe(2)
  await settings(page, 'Your data')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'JSON Backup…', exact: true }).click()
  const backup = await downloading
  expect(backup.suggestedFilename()).toMatch(/^Cue Backup \d{4}-\d\d-\d\d\.json$/)
  await expect(page.getByRole('status')).toContainText('Backup saved')

  const context = await browser.newContext()
  const other = await context.newPage()
  await open(other)
  await other.keyboard.type('line three')
  await saved(other).toBe(1)
  const importFile = async (file: Parameters<FileChooser['setFiles']>[0]) => {
    await settings(other, 'Your data')
    const choosing = other.waitForEvent('filechooser')
    await other.getByRole('button', { name: 'Import JSON Backup…' }).click()
    await (await choosing).setFiles(file)
  }
  await importFile(await backup.path())
  await expect(other.getByRole('status')).toContainText('Imported 2 items')
  await expect.poll(async () => (await today(other)).sort()).toEqual(['line one', 'line three', 'line two'])
  await importFile(await backup.path())
  await expect(other.getByRole('status')).toContainText('Nothing new to import')
  await importFile({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello": 1}') })
  await expect(other.getByRole('status')).toContainText('That file is not a Cue backup.')

  // They're stored, not only shown.
  await other.reload()
  await ready(other)
  expect((await today(other)).sort()).toEqual(['line one', 'line three', 'line two'])
  await context.close()
})

test('Markdown comes as a zip with a file for each day', async ({ page }) => {
  await open(page)
  const exportMarkdown = async () => {
    await settings(page, 'Your data')
    await page.getByRole('button', { name: 'Markdown…' }).click()
  }
  await exportMarkdown()
  await expect(page.getByRole('status')).toContainText('Nothing to export yet')
  await page.keyboard.type('- line one ✓')
  await saved(page).toBe(1)
  const downloading = page.waitForEvent('download')
  await exportMarkdown()
  const zip = await downloading
  expect(zip.suggestedFilename()).toMatch(/^Cue Export \d{4}-\d\d-\d\d\.zip$/)
  await expect(page.getByRole('status')).toContainText('Exported 1 day as Markdown')
  // Stored, not compressed, so the names and the text can be read as they are.
  const contents = readFileSync(await zip.path(), 'utf8')
  expect(contents).toMatch(/\d{4}\/\d{4}-\d\d-\d\d\.md/)
  expect(contents).toContain('- line one ✓')
})

test('Settings fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.keyboard.press('ControlOrMeta+,')
  for (const name of ['General', 'Your data', 'About']) {
    await page.getByRole('tab', { name }).click()
    const pane = (await page.getByRole('tabpanel', { name }).boundingBox())!
    expect(pane.width).toBeGreaterThan(300)
    for (const button of await page.getByRole('tabpanel', { name }).getByRole('button').all()) {
      const { x, width } = (await button.boundingBox())!
      expect(x).toBeGreaterThanOrEqual(pane.x)
      expect(x + width).toBeLessThanOrEqual(pane.x + pane.width)
    }
  }
})

test('says when the site has a newer version, and reloads into it', async ({ page }) => {
  await page.clock.install()
  await open(page)
  await page.keyboard.type('line one')
  await saved(page).toBe(1)
  const toast = page.getByRole('status')
  const check = async () => {
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('check for updates')
    await page.keyboard.press('Enter')
  }
  await check()
  await expect(toast).toContainText('is the latest version')

  // Nobody asked: it looks when the page is come back to, if it has been a while.
  await page.route('**/version.json', (route) => route.fulfill({ json: { version: '9.9.9 (abcdef0)' } }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.clock.runFor(1000)
  await expect(page.getByText('A new version of Cue is ready.')).toHaveCount(0)
  await page.clock.fastForward(11 * 60_000)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(toast).toContainText('A new version of Cue is ready.')
  const reloaded = page.waitForEvent('load')
  await toast.getByRole('button', { name: 'Reload' }).click()
  await reloaded
  await ready(page)
  expect(await today(page)).toEqual(['line one'])
})

test('a page older than its database asks to be reloaded', async ({ page }) => {
  // As if a newer Cue had upgraded it since this page was served.
  await page.route('**/assets/worker-*.js', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace('PRAGMA foreign_keys = ON;', 'PRAGMA foreign_keys = ON; PRAGMA user_version = 99;')
    await route.fulfill({ response, body })
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('There’s a newer version of Cue')
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
})
