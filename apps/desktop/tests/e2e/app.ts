import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface Cue {
  app: ElectronApplication
  page: Page
  dataDir: string
}

export function freshDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'cue-e2e-'))
}

export async function launch(dataDir = freshDataDir(), env: Record<string, string> = {}): Promise<Cue> {
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, CUE_USER_DATA: dataDir, CUE_E2E: '1', ...env }
  })
  const page = await app.firstWindow()
  page.on('pageerror', (error) => {
    throw error
  })
  if (process.platform !== 'darwin') await actLikeAMac(page)
  await page.waitForSelector('.day')
  await expect.poll(() => focusedId(page)).toMatch(/^ghost:/)
  return { app, page, dataDir }
}

/** What macOS itself does with these keys in a text field, when the page leaves them alone. */
const MAC_TEXT_KEYS: Record<string, 'selectAll' | 'left' | 'right'> = {
  'meta+a': 'selectAll',
  'meta+arrowleft': 'left',
  'meta+arrowright': 'right'
}

/**
 * The Mac app is tested on Linux too (CI). The page there takes ⌘ for Ctrl, and nothing
 * answers the text keys macOS handles itself, so stand in for both.
 */
async function actLikeAMac(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
    window.addEventListener('keydown', (event) => Object.assign(window, { lastKeyDown: event }), true)
  })
  await page.reload()
  const press = page.keyboard.press.bind(page.keyboard)
  page.keyboard.press = async (key, options) => {
    await press(key, options)
    const action = MAC_TEXT_KEYS[key.toLowerCase()]
    if (!action) return
    await page.evaluate((action) => {
      if ((window as unknown as { lastKeyDown: KeyboardEvent }).lastKeyDown.defaultPrevented) return
      if (action === 'selectAll') document.execCommand('selectAll')
      else getSelection()!.modify('move', action, 'lineboundary')
    }, action)
  }
}

/** ⌘, opens Settings on General; every other category is a click down the rail. */
export async function openSettings(page: Page, category = 'General'): Promise<void> {
  await page.keyboard.press('Meta+,')
  await expect(page.getByRole('tab', { name: 'General' })).toBeVisible()
  if (category !== 'General') await page.getByRole('tab', { name: category }).click()
}

export function focusedId(page: Page): Promise<string | null> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.editableId ?? null)
}

export function focusedText(page: Page): Promise<string> {
  return page.evaluate(() => document.activeElement?.textContent ?? '')
}

export function caret(page: Page): Promise<number> {
  return page.evaluate(() => {
    const sel = getSelection()!
    const el = document.activeElement as HTMLElement
    const range = document.createRange()
    range.selectNodeContents(el)
    range.setEnd(sel.focusNode!, sel.focusOffset)
    return range.toString().length
  })
}

/** Render a day as an indented outline: "[ ] ", "[x] ", "- " markers, two spaces per level. */
export function outline(page: Page, date?: string): Promise<string> {
  return page.evaluate((date) => {
    const day = (date ? document.querySelector(`.day[data-day="${date}"]`) : document.querySelector('.day')) as HTMLElement | null
    if (!day) return '<missing>'
    return [...day.querySelectorAll('.row:not(.is-ghost)')]
      .map((row) => {
        const r = row as HTMLElement
        const depth = Number(getComputedStyle(r).getPropertyValue('--depth'))
        const marker = r.classList.contains('is-todo') ? (r.classList.contains('is-done') ? '[x] ' : '[ ] ') : r.classList.contains('is-bullet') ? '- ' : ''
        return '  '.repeat(depth) + marker + (r.querySelector('.text')?.textContent ?? '')
      })
      .join('\n')
  }, date)
}

export function lines(...rows: string[]): string {
  return rows.join('\n')
}

export async function typeLines(page: Page, ...rows: string[]): Promise<void> {
  for (let i = 0; i < rows.length; i++) {
    await page.keyboard.type(rows[i])
    if (i < rows.length - 1) await page.keyboard.press('Enter')
  }
}

export async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
}

export async function today(page: Page): Promise<string> {
  return page.evaluate(() => (document.querySelector('.day.is-today') as HTMLElement).dataset.day!)
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
