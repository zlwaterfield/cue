import { expect, type Page } from '@playwright/test'
import { syncServer } from '../../desktop/tests/syncServer'

/** For `test.skip`: with a sync server Cue opens on the sign-in page, which `sync.spec.ts` covers. */
export const withoutServer: [boolean, string] = [!!syncServer, 'Needs a build without a sync server']

/** Cue is up, with the caret on today's blank line. */
export const ready = (page: Page) => page.waitForFunction(() => document.activeElement?.getAttribute('data-editable-id')?.startsWith('ghost:'))

export async function open(page: Page): Promise<void> {
  await page.goto('/')
  await ready(page)
}

export const today = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...document.querySelectorAll('.day.is-today .row:not(.is-ghost) .text')].map((el) => el.textContent ?? ''))

/** How many stored lines have "line" in them. */
export const saved = (page: Page) => expect.poll(() => page.evaluate(() => window.cue!.search('line', 500).then((r) => r.length)))
