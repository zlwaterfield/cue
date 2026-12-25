import { createClient, type Session } from '@supabase/supabase-js'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { signInCode, syncServer, testEmail } from '../../desktop/tests/syncServer'
import { ready, saved, today } from './page'

/**
 * Accounts and sync in a browser, against a real Supabase (docs/SYNC.md). `pnpm test:sync`
 * builds with the server in CUE_SUPABASE_URL and CUE_SUPABASE_KEY; without one these are
 * skipped.
 */
test.skip(!syncServer, 'Set CUE_SUPABASE_URL and CUE_SUPABASE_KEY (docs/SYNC.md)')

const settings = async (page: Page, category = 'Sync'): Promise<void> => {
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('tab', { name: category }).click()
}

const state = (page: Page) => page.evaluate(() => window.cue!.sync.getState())
const synced = (page: Page) =>
  expect.poll(() => state(page).then(({ email, status, pending, lastSyncedAt }) => ({ on: !!email, status, pending, done: !!lastSyncedAt })))
    .toEqual({ on: true, status: 'idle', pending: 0, done: true })

const signInPage = (page: Page) => page.getByRole('button', { name: 'Continue with Email' })

/** Through the sign-in page, up to the point where the code has been sent off. */
async function enterCode(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email').fill(email)
  // The server sends an address one code a second.
  await expect(async () => {
    await signInPage(page).click({ timeout: 500 })
    await expect(page.getByLabel('Sign-in code')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.getByLabel('Sign-in code').fill(await signInCode(email))
  await page.getByRole('button', { name: 'Sign In' }).click()
}

async function signIn(page: Page, email: string): Promise<void> {
  await enterCode(page, email)
  await ready(page)
  await synced(page)
}

/** Another device: a browser profile of its own. */
async function device(browser: Browser, email?: string): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await expect(signInPage(page)).toBeVisible()
  if (email) await signIn(page, email)
  return { page, context }
}

const withoutAccount = (page: Page) => page.getByRole('button', { name: 'Use Without an Account' })
const notice = (page: Page) => page.getByRole('note').filter({ hasText: 'Your notes might not be saved.' })

/** Another browser, past the warning and into the editor without an account. */
async function accountless(browser: Browser): Promise<{ page: Page; context: BrowserContext }> {
  const { page, context } = await device(browser)
  await withoutAccount(page).click()
  await withoutAccount(page).click()
  await ready(page)
  return { page, context }
}

/** Settings' own sign-in form, once it's open. */
async function signInFromSettings(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email').fill(email)
  await expect(async () => {
    await page.getByRole('button', { name: 'Send Code' }).click({ timeout: 500 })
    await expect(page.getByLabel('Sign-in code')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.getByLabel('Sign-in code').fill(await signInCode(email))
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
}

/** A line in this browser from before it had an account. */
const leaveLine = (page: Page, text: string) =>
  page.evaluate(async (text) => {
    const day = new Date()
    const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
    const at = Date.now()
    await window.cue!.saveItems([
      { id: crypto.randomUUID(), date, parentId: null, position: 'a0', type: 'text', text, done: false, createdAt: at, updatedAt: at, deleted: false, version: '' }
    ])
  }, text)

/** The same account somewhere else, straight to the server. */
async function elsewhere(email: string) {
  const client = createClient(syncServer!.url, syncServer!.key, { auth: { persistSession: false } })
  await expect.poll(() => client.auth.signInWithOtp({ email }).then(({ error }) => error)).toBeNull()
  const { data, error } = await client.auth.verifyOtp({ email, token: await signInCode(email), type: 'email' })
  if (error) throw error
  return { client, session: data.session as Session }
}

test('asks for an account before anything else, and contacts nothing until then', async ({ page, context }) => {
  const requests: string[] = []
  context.on('request', (request) => requests.push(request.url()))
  await page.goto('/')
  await expect(signInPage(page)).toBeVisible()
  await expect(page.getByLabel('Email')).toBeFocused()
  await expect(page.locator('.app')).toHaveCount(0)
  // The editor's shortcuts aren't listening, and nothing typed becomes a line.
  await page.getByText('Every day is a page.').click()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('line typed nowhere')
  await saved(page).toBe(0)
  await expect(page.locator('.palette')).toHaveCount(0)
  expect(requests.filter((url) => !url.startsWith('http://localhost:4180/'))).toEqual([])

  await page.getByLabel('Email').fill('not an email')
  await signInPage(page).click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(requests.filter((url) => !url.startsWith('http://localhost:4180/'))).toEqual([])
  // From here it does, which also shows the checks above would have seen it.
  await page.getByLabel('Email').fill(testEmail('first'))
  await signInPage(page).click()
  await expect(page.getByLabel('Sign-in code')).toBeVisible()
  expect(requests.some((url) => url.startsWith(syncServer!.url))).toBe(true)
})

test('without an account it warns first, keeps saying so, and contacts nothing', async ({ browser }) => {
  const { page, context } = await device(browser)
  const requests: string[] = []
  context.on('request', (request) => requests.push(request.url()))
  await withoutAccount(page).click()
  await expect(page.getByRole('heading', { name: 'Your notes might not be saved' })).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(3)
  await expect(page.locator('.app')).toHaveCount(0)
  // Enter takes the safe way out, and nothing has been chosen yet.
  await page.keyboard.press('Enter')
  await expect(signInPage(page)).toBeVisible()
  await withoutAccount(page).click()
  await page.reload()
  await expect(signInPage(page)).toBeVisible()

  await withoutAccount(page).click()
  await withoutAccount(page).click()
  await ready(page)
  await expect(notice(page)).toBeVisible()
  await page.keyboard.type('line one')
  await saved(page).toBe(1)

  // The next visit goes straight in, and still says so.
  await page.reload()
  await ready(page)
  expect(await today(page)).toEqual(['line one'])
  await expect(notice(page)).toBeVisible()
  expect(requests.filter((url) => !url.startsWith('http://localhost:4180/'))).toEqual([])
  await context.close()
})

test('a browser that can’t be asked to keep the notes still opens without an account', async ({ browser }) => {
  const context = await browser.newContext()
  await context.addInitScript(() => Reflect.deleteProperty(StorageManager.prototype, 'persist'))
  const page = await context.newPage()
  await page.goto('/')
  await withoutAccount(page).click()
  await withoutAccount(page).click()
  await ready(page)
  // The next visit asks again, and mustn't stop there either.
  await page.reload()
  await ready(page)
  await context.close()
})

test('signing in later keeps what was written, and signing out asks for an account again', async ({ browser }) => {
  const email = testEmail('later')
  const other = await device(browser, email)
  await other.page.keyboard.type('line on the account')
  await synced(other.page)

  const { page, context } = await accountless(browser)
  await page.keyboard.type('line written before')
  await saved(page).toBe(1)
  await notice(page).getByRole('button').click()
  await expect(page.getByText('You’re not signed in')).toBeVisible()
  await page.getByRole('button', { name: 'Sign In…' }).click()
  // Cancelling leaves everything as it was.
  await signInFromSettings(page, email)
  await page.getByRole('dialog', { name: 'Add this browser’s notes to your account?' }).getByRole('button', { name: 'Cancel' }).click()
  await expect(notice(page)).toBeVisible()
  expect(await state(page)).toMatchObject({ email: null })
  await page.getByRole('button', { name: 'Sign In…' }).click()
  await signInFromSettings(page, email)
  await page.getByRole('button', { name: 'Add Notes' }).click()
  await synced(page)
  await expect(notice(page)).toHaveCount(0)
  const both = ['line on the account', 'line written before']
  await expect.poll(() => today(page).then((l) => l.sort())).toEqual(both)
  await expect.poll(() => today(other.page).then((l) => l.sort())).toEqual(both)

  await page.getByRole('button', { name: 'Sign Out' }).click()
  await expect(signInPage(page)).toBeVisible()
  await page.reload()
  await expect(signInPage(page)).toBeVisible()
  expect(await stored(page)).not.toContain('line')
  for (const c of [other.context, context]) await c.close()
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

test('opens signed in without the network', async ({ browser }) => {
  const { page, context } = await device(browser, testEmail('nonet'))
  await page.keyboard.type('line one')
  await synced(page)
  // The site answers, the sync server doesn't.
  await context.route(`${syncServer!.url}/**`, (route) => route.abort())
  await page.reload()
  await ready(page)
  expect(await today(page)).toEqual(['line one'])
  await context.close()
})

test('asks about lines already here, and each answer does what it says', async ({ browser }) => {
  const email = testEmail('join')
  const first = await device(browser, email)
  await first.page.keyboard.type('line on the account')
  await expect.poll(() => state(first.page).then((s) => s.pending)).toBe(0)
  await synced(first.page)

  const { page, context } = await device(browser)
  await leaveLine(page, 'line tried out')
  await page.reload()
  const downloading = page.waitForEvent('download')
  await expect(page.getByText('There’s 1 line in this browser.')).toBeVisible()
  await page.getByRole('button', { name: 'download a copy' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.zip$/)
  const dialog = page.getByRole('dialog', { name: 'Add this browser’s notes to your account?' })

  // Escape cancels the sign-in.
  await enterCode(page, email)
  await expect(dialog).toContainText(`There is 1 line in this browser already. Add it to the notes in ${email}`)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(signInPage(page)).toBeVisible()
  expect(await state(page)).toMatchObject({ email: null, status: 'off' })

  // Delete: they go from here, and never reach the account.
  await enterCode(page, email)
  await dialog.getByRole('button', { name: 'Delete Notes' }).click()
  await ready(page)
  await synced(page)
  await expect.poll(() => today(page)).toEqual(['line on the account'])
  expect(await today(first.page)).toEqual(['line on the account'])

  // Add: they're on both.
  const third = await device(browser)
  await leaveLine(third.page, 'line to keep')
  await enterCode(third.page, email)
  await third.page.getByRole('button', { name: 'Add Notes' }).click()
  await ready(third.page)
  await synced(third.page)
  await expect.poll(() => today(first.page).then((l) => l.sort())).toEqual(['line on the account', 'line to keep'])
  await expect.poll(() => today(third.page).then((l) => l.sort())).toEqual(['line on the account', 'line to keep'])
  for (const c of [first.context, context, third.context]) await c.close()
})

test('an imported backup reaches the account', async ({ browser }) => {
  const old = await device(browser, testEmail('export'))
  await old.page.keyboard.type('line from a backup')
  await saved(old.page).toBe(1)
  await settings(old.page, 'Your data')
  const downloading = old.page.waitForEvent('download')
  await old.page.getByRole('button', { name: 'JSON Backup…', exact: true }).click()
  const backup = await (await downloading).path()

  const email = testEmail('import')
  const a = await device(browser, email)
  const b = await device(browser, email)
  await settings(a.page, 'Your data')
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

/** Everything Cue has stored in this browser, as text. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const read = async (folder: FileSystemDirectoryHandle): Promise<string> => {
      let out = ''
      for await (const entry of folder.values()) {
        out += entry.kind === 'file' ? await (await (entry as FileSystemFileHandle).getFile()).text() : await read(entry as FileSystemDirectoryHandle)
      }
      return out
    }
    return JSON.stringify(localStorage) + (await read(await navigator.storage.getDirectory()))
  })

test('signing out takes the notes off this browser, and signing in brings them back', async ({ browser }) => {
  const email = testEmail('out')
  const { page, context } = await device(browser, email)
  await page.keyboard.type('line one')
  await synced(page)
  expect(await stored(page)).toContain('line one')
  await settings(page)
  await page.getByRole('button', { name: 'Sign Out' }).click()
  await expect(signInPage(page)).toBeVisible()
  await expect(page.getByLabel('Email')).toHaveValue('')
  const left = await stored(page)
  expect(left).not.toContain('line one')
  expect(left).not.toContain(email)
  expect(left).not.toContain('refresh_token')

  await signIn(page, email)
  await expect.poll(() => today(page)).toEqual(['line one'])

  // With something the server hasn't got, it asks.
  await context.setOffline(true)
  await page.keyboard.type('line two')
  await expect.poll(() => state(page).then((s) => s.pending)).toBe(1)
  await settings(page)
  await page.getByRole('button', { name: 'Sign Out' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign out before everything has synced?' })
  await expect(dialog).toContainText('1 change hasn’t reached the sync server')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.keyboard.press('Escape')
  expect(await today(page)).toEqual(['line one', 'line two'])
  await context.setOffline(false)
  await synced(page)
  await context.close()
})

test('what’s typed while signing out isn’t left behind', async ({ browser }) => {
  const { page, context } = await device(browser, testEmail('leaving'))
  await page.keyboard.type('line one')
  await synced(page)
  // The notes go from here first, then the server is told, which can take a while.
  let answer!: () => void
  const told = new Promise<void>((resolve) => {
    void context.route('**/auth/v1/logout**', async (route) => {
      resolve()
      await new Promise<void>((done) => (answer = done))
      await route.continue()
    })
  })
  await settings(page)
  await page.getByRole('button', { name: 'Sign Out' }).click()
  await told
  expect(await stored(page)).not.toContain('line one')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('line two')
  await expect.poll(() => today(page)).toContain('line two')
  // Longer than a save takes to be sent.
  await page.waitForTimeout(300)
  answer()
  await expect(signInPage(page)).toBeVisible()
  await expect(page.getByText('in this browser')).toHaveCount(0)
  const left = await stored(page)
  expect(left).not.toContain('line one')
  expect(left).not.toContain('line two')
  await context.close()
})

test('a session the server ended leaves the page open, and asks on the next visit', async ({ browser }) => {
  const email = testEmail('ended')
  const { page, context } = await device(browser, email)
  await page.keyboard.type('line one')
  await synced(page)
  const { client } = await elsewhere(email)
  await client.auth.signOut({ scope: 'global' })

  // It finds out on the next visit, while you can already be writing.
  await page.reload()
  await ready(page)
  await expect(page.getByRole('button', { name: 'Sign in to sync' })).toBeVisible()
  await page.keyboard.type('line two')
  await saved(page).toBe(2)
  await page.reload()
  await expect(page.getByText('Your sync session ended. Sign in again to keep syncing.')).toBeVisible()
  await expect(page.getByLabel('Email')).toHaveValue(email)
  // These notes are the account's, so getting to them takes signing in to it.
  await expect(withoutAccount(page)).toHaveCount(0)
  await signIn(page, email)
  expect(await today(page)).toEqual(['line one', 'line two'])
  await context.close()
})

test('an account deleted elsewhere leaves a copy to download', async ({ browser }) => {
  const email = testEmail('gone')
  const { page, context } = await device(browser, email)
  await page.keyboard.type('line one')
  await synced(page)
  const { client } = await elsewhere(email)
  expect((await client.rpc('sync_delete_account')).error).toBeNull()
  await page.reload()
  await ready(page)
  await expect(page.getByRole('button', { name: 'Sign in to sync' })).toBeVisible()
  // Signing out now would remove the only copy, so it asks even with nothing waiting.
  await settings(page)
  await page.getByRole('button', { name: 'Sign Out' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove your notes from this browser?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.reload()
  await expect(page.getByText('Your account was deleted on another device.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'download a copy' })).toBeVisible()

  // Or carry on here with them.
  await withoutAccount(page).click()
  await withoutAccount(page).click()
  await ready(page)
  expect(await today(page)).toEqual(['line one'])
  await expect(notice(page)).toBeVisible()
  expect(await state(page)).toMatchObject({ email: null, needsSignIn: false })
  await context.close()
})

test('deleting the account asks first, and takes the notes off this browser', async ({ browser }) => {
  const email = testEmail('delete')
  const { page, context } = await device(browser, email)
  await page.keyboard.type('line one')
  await synced(page)
  await settings(page)
  const dialog = page.getByRole('dialog', { name: 'Delete your sync account?' })
  await page.getByRole('button', { name: 'Delete Account…' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(await state(page)).toMatchObject({ email })

  // If the server can't, everything stays, with what was typed while it tried.
  let fail!: () => void
  await context.route('**/rpc/sync_delete_account', async (route) => {
    await new Promise<void>((done) => (fail = done))
    await route.abort()
  })
  await page.getByRole('button', { name: 'Delete Account…' }).click()
  await dialog.getByRole('button', { name: 'Delete Account' }).click()
  await expect.poll(() => !!fail).toBe(true)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('line two')
  fail()
  await expect.poll(() => page.evaluate(() => window.cue!.search('line two').then((found) => found.length))).toBe(1)
  expect(await state(page)).toMatchObject({ email })
  await context.unroute('**/rpc/sync_delete_account')
  await settings(page)
  await page.getByRole('button', { name: 'Delete Account…' }).click()
  await dialog.getByRole('button', { name: 'Delete Account' }).click()
  await expect(signInPage(page)).toBeVisible()
  expect(await stored(page)).not.toContain('line one')

  // The account is gone: the same address starts an empty one.
  await signIn(page, email)
  expect(await today(page)).toEqual([])
  await context.close()
})

test.describe('Sign in with Apple', () => {
  /**
   * The local server has no Apple secret, so this stands in for it and for Apple's page:
   * first asked whether it would redirect, then gone to, coming back with `answer`.
   */
  const apple = (context: BrowserContext, answer: string) =>
    context.route('**/auth/v1/authorize**', async (route) => {
      if (!route.request().isNavigationRequest()) {
        return route.fulfill({ status: 302, headers: { location: 'https://appleid.apple.com/auth/authorize', 'access-control-allow-origin': '*' } })
      }
      const query = new URL(route.request().url()).searchParams
      expect(query.get('provider')).toBe('apple')
      expect(query.get('code_challenge')).toBeTruthy()
      await route.fulfill({ status: 302, headers: { location: `${query.get('redirect_to')}?${answer}` } })
    })
  const button = (page: Page) => page.getByRole('button', { name: 'Continue with Apple' })

  test('leaves for Apple’s page and comes back signed in', async ({ browser }) => {
    const { page, context } = await device(browser)
    const { session } = await elsewhere(testEmail('apple'))
    await apple(context, 'code=one-time')
    let exchanged: { auth_code?: string; code_verifier?: string } = {}
    await context.route('**/auth/v1/token?grant_type=pkce', async (route) => {
      exchanged = route.request().postDataJSON()
      await route.fulfill({ json: session, headers: { 'access-control-allow-origin': '*' } })
    })
    await button(page).click()
    await ready(page)
    expect(exchanged.auth_code).toBe('one-time')
    // The secret half stayed in this browser, across the trip to Apple's page and back.
    expect(exchanged.code_verifier?.length).toBeGreaterThan(40)
    expect(new URL(page.url()).search).toBe('')
    await synced(page)
    await page.keyboard.type('line one')
    await synced(page)
    await context.close()
  })

  test('cancelling there says nothing, and a failure says so', async ({ browser }) => {
    const { page, context } = await device(browser)
    await apple(context, 'error=access_denied&error_code=user_cancelled_authorize')
    await button(page).click()
    await page.waitForURL('/')
    await expect(signInPage(page)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)

    await context.unroute('**/auth/v1/authorize**')
    await apple(context, 'code=made-up')
    await button(page).click()
    await expect(page.getByRole('alert')).toHaveText('Couldn’t sign in. Try again in a moment.')
    await expect(page.getByLabel('Email')).toBeVisible()
    expect(new URL(page.url()).search).toBe('')
    await context.close()
  })

  test('from Settings, cancelling goes back to the editor and a failure explains', async ({ browser }) => {
    const { page, context } = await accountless(browser)
    await page.keyboard.type('line one')
    await saved(page).toBe(1)
    const start = async (): Promise<void> => {
      await notice(page).getByRole('button').click()
      await page.getByRole('button', { name: 'Sign In…' }).click()
      await button(page).click()
    }
    await apple(context, 'error=access_denied&error_code=user_cancelled_authorize')
    await start()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await ready(page)
    expect(await today(page)).toEqual(['line one'])
    expect(new URL(page.url()).search).toBe('')

    await context.unroute('**/auth/v1/authorize**')
    await apple(context, 'code=made-up')
    await start()
    await expect(page.getByRole('alert')).toHaveText('Couldn’t sign in. Try again in a moment.')
    // They've had the warning, so this goes straight back.
    await withoutAccount(page).click()
    await ready(page)
    expect(await today(page)).toEqual(['line one'])

    // And when it works, the notes come along.
    const { session } = await elsewhere(testEmail('apple-later'))
    await context.unroute('**/auth/v1/authorize**')
    await apple(context, 'code=one-time')
    await context.route('**/auth/v1/token?grant_type=pkce', (route) => route.fulfill({ json: session, headers: { 'access-control-allow-origin': '*' } }))
    await start()
    await page.getByRole('button', { name: 'Add Notes' }).click()
    await ready(page)
    await synced(page)
    expect(await today(page)).toEqual(['line one'])
    await expect(notice(page)).toHaveCount(0)
    await context.close()
  })

  test('a server without it says to use email', async ({ browser }) => {
    const { page, context } = await device(browser)
    await button(page).click()
    await expect(page.getByRole('alert')).toHaveText('This sync server doesn’t offer Sign in with Apple. Use your email instead.')
    await context.close()
  })
})

test.describe('link previews', () => {
  const PAGE = 'https://example.com/post'
  const line = (page: Page) => page.locator(`[data-link="${PAGE}"]`)

  /** The server's function that reads pages, answering for one page. Returns what it was asked. */
  async function pages(context: BrowserContext): Promise<string[]> {
    const asked: string[] = []
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type' }
    await context.route('**/functions/v1/preview', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      const { url } = route.request().postDataJSON() as { url: string }
      asked.push(url)
      const icon = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
      const preview = { url, title: 'What the page says', byline: 'Example', description: null, icon }
      return route.fulfill({ headers, json: { preview, search: 'what the page says somewhere further down' } })
    })
    return asked
  }

  test('a line that is only a link shows its page, and is kept', async ({ browser }) => {
    const { page, context } = await device(browser)
    const asked = await pages(context)
    await signIn(page, testEmail('preview'))
    await page.keyboard.type(PAGE)
    await page.keyboard.press('Enter')
    await expect(line(page)).toHaveText('What the page says Example')
    await expect(line(page).locator('img')).toBeVisible()
    await synced(page)

    await page.reload()
    await expect(line(page)).toHaveText('What the page says Example')
    // The Links list finds it by its page.
    await page.keyboard.press('ControlOrMeta+l')
    await page.keyboard.type('further down')
    await expect(page.getByRole('dialog').getByText('What the page says')).toBeVisible()
    expect(asked).toEqual([PAGE])
    await context.close()
  })

  test('without an account no link leaves the browser, until signing in', async ({ browser }) => {
    const { page, context } = await accountless(browser)
    const asked = await pages(context)
    await page.keyboard.type(PAGE)
    await page.keyboard.press('Enter')
    await expect(line(page)).toHaveText('example.com/post')
    await page.keyboard.press('ControlOrMeta+l')
    await expect(page.getByRole('dialog').getByText('example.com/post')).toBeVisible()
    await page.keyboard.press('Escape')
    expect(asked).toEqual([])

    await notice(page).getByRole('button').click()
    await page.getByRole('button', { name: 'Sign In…' }).click()
    await signInFromSettings(page, testEmail('preview-later'))
    await page.getByRole('button', { name: 'Add Notes' }).click()
    await expect(line(page)).toHaveText('What the page says Example')
    expect(asked).toEqual([PAGE])
    await context.close()
  })

  test('links in notes deleted on signing in are never sent', async ({ browser }) => {
    const { page, context } = await accountless(browser)
    const asked = await pages(context)
    await page.keyboard.type(PAGE)
    await page.keyboard.press('Enter')
    await expect(line(page)).toHaveText('example.com/post')

    await notice(page).getByRole('button').click()
    await page.getByRole('button', { name: 'Sign In…' }).click()
    await signInFromSettings(page, testEmail('preview-delete'))
    // The page reloads without them.
    const reloaded = page.waitForEvent('load')
    await page.getByRole('button', { name: 'Delete Notes' }).click()
    await reloaded
    await ready(page)
    await expect(line(page)).toHaveCount(0)
    await synced(page)
    expect(asked).toEqual([])
    await context.close()
  })
})
