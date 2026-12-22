import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { signInCode, syncServer, testEmail } from '../../desktop/tests/syncServer'
import { open, ready, saved, today } from './page'

/**
 * Sync in a browser, against a real Supabase (docs/SYNC.md). `pnpm test:sync` builds with
 * the server in CUE_SUPABASE_URL and CUE_SUPABASE_KEY; without one these are skipped.
 */
test.skip(!syncServer, 'Set CUE_SUPABASE_URL and CUE_SUPABASE_KEY (docs/SYNC.md)')

const settings = async (page: Page): Promise<void> => {
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('tab', { name: 'Sync' }).click()
}

const state = (page: Page) => page.evaluate(() => window.cue!.sync.getState())
const synced = (page: Page) =>
  expect.poll(() => state(page).then(({ email, status, pending, lastSyncedAt }) => ({ on: !!email, status, pending, done: !!lastSyncedAt })))
    .toEqual({ on: true, status: 'idle', pending: 0, done: true })

/** Sign in through Settings, up to the point where the code has been sent off. */
async function enterCode(page: Page, email: string): Promise<void> {
  await settings(page)
  await page.getByRole('button', { name: 'Turn On Sync…' }).click()
  await page.getByLabel('Email').fill(email)
  // The server sends an address one code a second.
  await expect(async () => {
    await page.getByRole('button', { name: 'Send Code' }).click({ timeout: 500 })
    await expect(page.getByLabel('Sign-in code')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.getByLabel('Sign-in code').fill(await signInCode(email))
  await page.getByRole('button', { name: 'Turn On Sync' }).click()
}

async function signIn(page: Page, email: string): Promise<void> {
  await enterCode(page, email)
  await expect(page.getByText(`On as ${email}`)).toBeVisible()
  await page.keyboard.press('Escape')
  await synced(page)
}

/** Another device: a browser profile of its own. */
async function device(browser: Browser, email?: string): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await open(page)
  if (email) await signIn(page, email)
  return { page, context }
}

test('contacts nothing until you sign in', async ({ page, context }) => {
  const requests: string[] = []
  context.on('request', (request) => requests.push(request.url()))
  await open(page)
  await page.keyboard.type('line one')
  await saved(page).toBe(1)
  await settings(page)
  await expect(page.getByText('Your notes are stored only in this browser.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Turn On Sync…' }).click()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with Apple' })).toHaveCount(0)
  expect(requests.filter((url) => !url.startsWith('http://localhost:4180/'))).toEqual([])
  expect(requests.filter((url) => url.includes('supabase'))).toEqual([])
})

test('two browsers on one account show each other’s edits', async ({ browser }) => {
  const email = testEmail('web')
  const a = await device(browser, email)
  await a.page.keyboard.type('line from a')
  const b = await device(browser, email)
  await expect.poll(() => today(b.page)).toEqual(['line from a'])

  // Live, both ways, without either being touched.
  await b.page.keyboard.type('line from b')
  await expect.poll(() => today(a.page)).toEqual(['line from a', 'line from b'])
  await a.page.keyboard.type(', edited')
  await expect.poll(() => today(b.page)).toEqual(['line from a, edited', 'line from b'])

  // Signed in still, after a reload.
  await b.page.reload()
  await ready(b.page)
  await synced(b.page)
  expect(await today(b.page)).toEqual(['line from a, edited', 'line from b'])
  await a.context.close()
  await b.context.close()
})

test('asks about lines already here, and each answer does what it says', async ({ browser }) => {
  const email = testEmail('join')
  const first = await device(browser, email)
  await first.page.keyboard.type('line on the account')
  await expect.poll(() => state(first.page).then((s) => s.pending)).toBe(0)
  await synced(first.page)

  const { page, context } = await device(browser)
  await page.keyboard.type('line tried out')
  await saved(page).toBe(1)
  const dialog = page.getByRole('dialog', { name: 'Add this browser’s notes to your account?' })

  // Escape cancels the sign-in and nothing else: Settings stays, sync stays off.
  await enterCode(page, email)
  await expect(dialog).toContainText(`There is 1 line in this browser already. Add it to the notes in ${email}`)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  expect(await state(page)).toMatchObject({ email: null, status: 'off' })
  await expect(page.getByRole('button', { name: 'Turn On Sync…' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await today(page)).toEqual(['line tried out'])

  // Delete: they go from here, and never reach the account.
  await enterCode(page, email)
  await dialog.getByRole('button', { name: 'Delete Notes' }).click()
  await ready(page)
  await synced(page)
  await expect.poll(() => today(page)).toEqual(['line on the account'])
  expect(await today(first.page)).toEqual(['line on the account'])

  // Add: they're on both.
  const third = await device(browser)
  await third.page.keyboard.type('line to keep')
  await saved(third.page).toBe(1)
  await enterCode(third.page, email)
  await third.page.getByRole('button', { name: 'Add Notes' }).click()
  await synced(third.page)
  await expect.poll(() => today(first.page).then((l) => l.sort())).toEqual(['line on the account', 'line to keep'])
  await expect.poll(() => today(third.page).then((l) => l.sort())).toEqual(['line on the account', 'line to keep'])
  for (const c of [first.context, context, third.context]) await c.close()
})

test('an imported backup reaches the account', async ({ browser }) => {
  const email = testEmail('import')
  const old = await device(browser)
  await old.page.keyboard.type('line from a backup')
  await saved(old.page).toBe(1)
  await settings(old.page)
  await old.page.getByRole('tab', { name: 'Your data' }).click()
  const downloading = old.page.waitForEvent('download')
  await old.page.getByRole('button', { name: 'JSON Backup…', exact: true }).click()
  const backup = await (await downloading).path()

  const a = await device(browser, email)
  const b = await device(browser, email)
  await settings(a.page)
  await a.page.getByRole('tab', { name: 'Your data' }).click()
  const choosing = a.page.waitForEvent('filechooser')
  await a.page.getByRole('button', { name: 'Import JSON Backup…' }).click()
  await (await choosing).setFiles(backup)
  await expect.poll(() => today(b.page)).toEqual(['line from a backup'])
  for (const c of [old.context, a.context, b.context]) await c.close()
})

test('works offline, and catches up on coming back', async ({ browser }) => {
  const email = testEmail('offline')
  const a = await device(browser, email)
  const b = await device(browser, email)
  await b.context.setOffline(true)
  await b.page.keyboard.type('line written offline')
  await expect.poll(() => state(b.page).then((s) => s.status)).toBe('offline')
  await expect(b.page.getByRole('button', { name: 'Offline' })).toBeVisible()
  await a.page.keyboard.type('line meanwhile')
  await b.context.setOffline(false)
  const both = ['line meanwhile', 'line written offline']
  await expect.poll(() => today(a.page).then((l) => l.sort()), { timeout: 15_000 }).toEqual(both)
  await expect.poll(() => today(b.page).then((l) => l.sort()), { timeout: 15_000 }).toEqual(both)
  await a.context.close()
  await b.context.close()
})

test('turning sync off keeps the notes here and forgets the session', async ({ browser }) => {
  const email = testEmail('off')
  const { page, context } = await device(browser, email)
  await page.keyboard.type('line one')
  await saved(page).toBe(1)
  await synced(page)
  await settings(page)
  await page.getByRole('button', { name: 'Turn Off Sync' }).click()
  await expect(page.getByRole('button', { name: 'Turn On Sync…' })).toBeVisible()
  await page.reload()
  await ready(page)
  expect(await state(page)).toMatchObject({ email: null, status: 'off' })
  expect(await today(page)).toEqual(['line one'])
  await context.close()
})

test('deleting the account asks first, and leaves the notes here', async ({ browser }) => {
  const email = testEmail('delete')
  const { page, context } = await device(browser, email)
  await page.keyboard.type('line one')
  await saved(page).toBe(1)
  await synced(page)
  await settings(page)
  const dialog = page.getByRole('dialog', { name: 'Delete your sync account?' })
  await page.getByRole('button', { name: 'Delete Account…' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(await state(page)).toMatchObject({ email })
  await page.getByRole('button', { name: 'Delete Account…' }).click()
  await dialog.getByRole('button', { name: 'Delete Account' }).click()
  await expect(page.getByRole('button', { name: 'Turn On Sync…' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await today(page)).toEqual(['line one'])
  await context.close()

  // The account is gone: the same address starts an empty one.
  const again = await device(browser, email)
  expect(await today(again.page)).toEqual([])
  await again.context.close()
})
