/**
 * The storage numbers that could sink a web version, against the Mac app's budgets: opening
 * with years of notes, typing, moving between days, search and saving. Run it with `pnpm bench`.
 * It's shorter than the Mac's `pnpm bench`, and measures keys the same way.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const YEARS = Number(process.argv[2] ?? 5)
const RUNS = 7
const URL = 'http://localhost:4181/'

const server = spawn('node_modules/.bin/vite', ['preview', '--port', '4181', '--strictPort', '--bypass-lock'], { stdio: 'ignore' })
// A profile on disk. Playwright's `newContext` is a private window, where OPFS is in memory
// behind a call to another process, and opening and saving are about ten times slower.
const profile = mkdtempSync(join(tmpdir(), 'cue-web-bench-'))
const context = await chromium.launchPersistentContext(profile, { executablePath: process.env.CUE_CHROMIUM || undefined })

const pct = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)]
const row = (what, xs, budget) =>
  console.log(`| ${what} | ${pct(xs, 50).toFixed(1)} ms · p95 ${pct(xs, 95).toFixed(1)} ms | ${budget ? `${pct(xs, 95) <= budget ? '✓' : '✗'} ≤ ${budget.toFixed(0)} ms` : ''} |`)

async function open() {
  const page = await context.newPage()
  for (let i = 0; ; i++) {
    try {
      await page.goto(URL)
      break
    } catch (error) {
      if (i > 40) throw error
      await page.waitForTimeout(100)
    }
  }
  await page.waitForFunction(() => performance.getEntriesByName('cue:interactive').length > 0)
  return page
}

let page = await open()
const items = await page.evaluate(async (years) => {
  const words = 'call email review draft plan book ship fix write read prep sync design budget invoice gym groceries notes idea meeting launch retro roadmap dentist flight hotel dinner'.split(' ')
  const pick = (list) => list[Math.floor(Math.random() * list.length)]
  let total = 0
  let batch = []
  for (let day = -365 * years; day <= 0; day++) {
    const date = new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10)
    const count = 8 + Math.floor(Math.random() * 25)
    for (let i = 0; i < count; i++) {
      const type = pick(['text', 'bullet', 'todo', 'todo'])
      const text = Array.from({ length: 2 + Math.floor(Math.random() * 7) }, () => pick(words)).join(' ')
      batch.push({ id: crypto.randomUUID(), date, parentId: null, position: `a${String.fromCharCode(65 + i)}`, type, text, done: type === 'todo' && Math.random() < 0.6, createdAt: Date.now(), updatedAt: 0, deleted: false, version: '' })
    }
    if (batch.length > 900 || day === 0) {
      total += batch.length
      await window.cue.saveItems(batch)
      batch = []
    }
  }
  return total
}, YEARS)

const starts = []
for (let i = 0; i < RUNS; i++) {
  await page.close()
  page = await open()
  starts.push(await page.evaluate(() => performance.getEntriesByName('cue:interactive')[0].startTime))
}

// As on the Mac: a frame can't land before the next refresh, so its budget starts there.
const refresh = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const times = []
      const tick = (now) => (times.push(now) < 61 ? requestAnimationFrame(tick) : resolve((now - times[0]) / 60))
      requestAnimationFrame(tick)
    })
)

await page.evaluate(() => {
  const bench = (window.__bench = { label: '', samples: [] })
  addEventListener(
    'keydown',
    () => {
      const { label } = bench
      const t0 = performance.now()
      const from = document.querySelector('.day')?.dataset.day
      const frame = () =>
        label === 'navigate' && document.querySelector('.day')?.dataset.day === from
          ? requestAnimationFrame(frame)
          : setTimeout(() => bench.samples.push([label, performance.now() - t0]))
      requestAnimationFrame(frame)
    },
    true
  )
})
const label = (l) => page.evaluate((l) => (window.__bench.label = l), l)
const press = async (key, times) => {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(30)
  }
}
await label('type')
await page.keyboard.type('The quick brown fox jumps over the lazy dog. '.repeat(3), { delay: 30 })
await label('enter')
await press('Enter', 1)
for (let i = 0; i < 30; i++) {
  await page.keyboard.type('x')
  await press('Enter', 1)
}
await label('navigate')
await press('ControlOrMeta+[', 40)
await page.waitForTimeout(200)
const samples = await page.evaluate(() => window.__bench.samples)
const of = (l) => samples.filter(([label]) => label === l).map(([, ms]) => ms)

const storage = await page.evaluate(async () => {
  const time = async (n, fn) => {
    const out = []
    for (let i = 0; i < n; i++) {
      const t = performance.now()
      await fn(i)
      out.push(performance.now() - t)
    }
    return out
  }
  const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
  const queries = ['budget', 'launch review', 'dentist', 'flight hotel', 'groceries', 'qzxv nothing']
  const [line] = await window.cue.loadDates([day(30)])
  return {
    search: await time(36, (i) => window.cue.search(queries[i % queries.length], 60)),
    week: await time(40, (i) => window.cue.loadDates(Array.from({ length: 7 }, (_, j) => day(i * 9 + j)))),
    save: await time(200, (i) => window.cue.saveItems([{ ...line, text: `edit ${i}` }]))
  }
})

console.log(`${items.toLocaleString('en')} items over ${YEARS} years, ${context.browser()?.version() ?? 'Chromium'}, ${Math.round(1000 / refresh)} Hz\n\n| | Result | The Mac's budget |\n| --- | --- | --- |`)
row('Page load → ready to type', starts, 400)
row('Keystroke → frame', of('type'), refresh + 4)
row('Enter → new line', of('enter'), refresh + 8)
row('Previous day', of('navigate'), 50)
row('Search', storage.search, 50)
row('Load a week', storage.week, 10)
row('Save one edit, on disk', storage.save)

await context.close()
server.kill()
rmSync(profile, { recursive: true, force: true })
