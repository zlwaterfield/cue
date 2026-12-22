import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test, type Page } from '@playwright/test'
import { open, ready, saved, today, withoutServer } from './page'

/** Whether what you write survives the ways a browser takes a page away. */

test.skip(...withoutServer)

const unsavedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cue:unsaved:')).length)

test('keeps notes across a reload', async ({ page }) => {
  await open(page)
  await page.keyboard.type('- line one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('line two')
  await saved(page).toBe(2)
  await page.reload()
  await ready(page)
  expect(await today(page)).toEqual(['line one', 'line two'])
})

test('keeps what was typed right before a reload', async ({ page }) => {
  await open(page)
  for (let i = 0; i < 10; i++) {
    await page.keyboard.type(`line ${i}`)
    await page.keyboard.press('Enter')
    // No pause: the last edits are still in the 40 ms write-behind queue.
    await page.evaluate(() => location.reload()).catch(() => {})
    await page.waitForLoadState()
    await ready(page)
    expect((await today(page)).filter(Boolean)).toEqual(Array.from({ length: i + 1 }, (_, n) => `line ${n}`))
  }
  expect(await unsavedKeys(page)).toBe(0)
})

test('recovers edits the worker never got', async ({ page }) => {
  await open(page)
  await page.keyboard.type('line that arrives')
  await saved(page).toBe(1)
  // From here the worker hears nothing, as if it were stopped along with the page.
  await page.evaluate(() => (Worker.prototype.postMessage = () => {}))
  await page.keyboard.press('Enter')
  await page.keyboard.type('line that doesn’t')
  await page.reload()
  await ready(page)
  expect(await today(page)).toEqual(['line that arrives', 'line that doesn’t'])
  await expect.poll(() => unsavedKeys(page)).toBe(0)
})

test('a leftover older than the stored line doesn’t replace it', async ({ page }) => {
  await open(page)
  await page.keyboard.type('line new')
  await expect.poll(() => page.evaluate(() => window.cue!.search('line new').then((found) => found.length))).toBe(1)
  await page.evaluate(async () => {
    const [{ id, date }] = await window.cue!.search('line')
    const item = (await window.cue!.loadDates([date])).find((i) => i.id === id)!
    localStorage.setItem('cue:unsaved:old', JSON.stringify({ at: item.updatedAt - 1000, items: [{ ...item, text: 'line old' }] }))
  })
  await page.reload()
  await ready(page)
  expect(await today(page)).toEqual(['line new'])
  expect(await unsavedKeys(page)).toBe(0)
})

test('a leftover replaces what the same page had sent before it, however late that was stored', async ({ page }) => {
  await open(page)
  await page.keyboard.type('line ha')
  // All of it, not just the first save: one still on its way would be newer than the leftover.
  await expect.poll(() => page.evaluate(() => window.cue!.search('line ha').then((found) => found.length))).toBe(1)
  await page.evaluate(async () => {
    const [{ id, date }] = await window.cue!.search('line')
    const item = (await window.cue!.loadDates([date])).find((i) => i.id === id)!
    localStorage.setItem('cue:unsaved:new', JSON.stringify({ at: item.updatedAt - 5, items: [{ ...item, text: 'line half typed' }], sent: [item] }))
  })
  await page.reload()
  await ready(page)
  expect(await today(page)).toEqual(['line half typed'])
})

test('a second tab waits, and opens with everything once the first closes', async ({ page, context }) => {
  await open(page)
  await page.keyboard.type('line from the first tab')
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.getByRole('status')).toHaveText(/open in another tab/)
  await page.close({ runBeforeUnload: true })
  await ready(second)
  await expect(second.getByText('open in another tab')).toHaveCount(0)
  expect(await today(second)).toEqual(['line from the first tab'])
})

test('says so when the browser has no storage to offer', async ({ page }) => {
  await page.route(/sqlite3.*\.wasm/, (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText(/couldn’t open its storage/)
})

test('survives the browser being killed', async ({ baseURL }) => {
  test.setTimeout(120_000)
  const profile = mkdtempSync(join(tmpdir(), 'cue-web-'))
  const launch = async () => {
    const port = await freePort()
    const child = spawn(
      process.env.CUE_CHROMIUM || chromium.executablePath(),
      [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless', '--no-sandbox', '--no-first-run', 'about:blank'],
      { detached: true, stdio: 'ignore' }
    )
    const endpoint = `http://127.0.0.1:${port}`
    await expect.poll(() => fetch(endpoint + '/json/version').then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true)
    const browser = await chromium.connectOverCDP(endpoint)
    const page = await browser.contexts()[0].newPage()
    await page.goto(baseURL!)
    await ready(page)
    return {
      page,
      kill: async () => {
        const gone = new Promise((resolve) => child.once('exit', resolve))
        process.kill(-child.pid!, 'SIGKILL')
        await gone
        await browser.close().catch(() => {})
      }
    }
  }

  let written = 0
  for (let round = 0; round < 5; round++) {
    const { page, kill } = await launch()
    const before = (await today(page)).filter(Boolean)
    expect(before).toEqual(Array.from({ length: written }, (_, n) => `line ${n}`))
    for (let i = 0; i < 8; i++) {
      await page.keyboard.type(`line ${written++}`)
      await page.keyboard.press('Enter')
    }
    // The queue is 40 ms, as on the Mac; what's older than that has to be on disk.
    await page.waitForTimeout(100)
    await kill()
  }
  const { page, kill } = await launch()
  expect((await today(page)).filter(Boolean)).toHaveLength(written)
  await kill()
})

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}
