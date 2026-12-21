/**
 * Renders the trailer.
 *
 *   node brand/trailer/render.mjs                 the whole film, 4K master and the cut for X
 *   node brand/trailer/render.mjs --still 1.2,7.5 stills at those times, into .trailer/stills
 *   node brand/trailer/render.mjs --from 12 --to 15 --draft
 *                                                 a part of it (in seconds), at 1080p, to check quickly
 *   node brand/trailer/render.mjs --encode        only score and encode again, from the last render's frames
 *   node brand/trailer/render.mjs --score         only the music, into .trailer/score.wav
 *
 * Serves the repository on localhost, opens stage.html in headless Chromium
 * (WebGL through SwiftShader, so no GPU is needed), asks it for one frame at a
 * time and screenshots it at 3840 × 2160. Several browsers share the frames;
 * each pipes its run into ffmpeg, and the runs are joined, graded and given
 * the score (score.js, rendered in the same browser) at the end.
 *
 * Needs ffmpeg on PATH and Playwright's Chromium. Working files land in
 * .trailer/ at the repository root, which is not committed; so does the 4K
 * master, which is too big for the repository. The cut for X and the poster
 * are written next to this file.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { extname, join, resolve } from 'node:path'

const HERE = import.meta.dirname
const REPO = resolve(HERE, '../..')
const WORK = join(REPO, '.trailer')
const OUT = HERE

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}

async function loadChromium() {
  // Playwright installed where Node finds it, or the desktop app's copy.
  for (const [from, name] of [[import.meta.url, 'playwright'], [join(REPO, 'apps/desktop/package.json'), '@playwright/test']]) {
    try {
      return createRequire(from)(name).chromium
    } catch {}
  }
  console.error('Playwright is not installed. Run `pnpm -C apps/desktop install`.')
  process.exit(1)
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' }

/** The repository, read-only, on a free port: the stage loads its modules, fonts and screenshots from here. */
function serve() {
  return new Promise((ok) => {
    const server = createServer((req, res) => {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      const file = resolve(REPO, `.${path}`)
      if (!file.startsWith(REPO) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404)
        return res.end()
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      createReadStream(file).pipe(res)
    })
    server.listen(0, '127.0.0.1', () => ok(server))
  })
}

const BROWSER_ARGS = [
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-lcd-text', '--force-color-profile=srgb', '--font-render-hinting=none', '--no-sandbox'
]

async function openStage(chromium, url, scale) {
  const browser = await chromium.launch({ args: BROWSER_ARGS })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale })
  page.on('pageerror', (e) => console.error(`  stage error: ${e.message}`))
  await page.goto(url)
  await page.waitForFunction(() => window.FILM_READY !== undefined)
  await page.evaluate(() => window.FILM_READY)
  return { browser, page }
}

function run(cmd, argv, opts = {}) {
  return new Promise((ok, fail) => {
    const child = spawn(cmd, argv, { stdio: ['ignore', 'inherit', 'inherit'], ...opts })
    child.on('close', (code) => (code === 0 ? ok() : fail(new Error(`${cmd} exited ${code}`))))
  })
}

/** One browser rendering frames [from, to) into one ffmpeg. */
async function worker({ chromium, url, scale, from, to, fps, file, progress }) {
  const { browser, page } = await openStage(chromium, url, scale)
  const enc = spawn('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv444p', '-r', String(fps), file
  ], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((ok, fail) => enc.on('close', (c) => (c === 0 ? ok() : fail(new Error(`ffmpeg exited ${c}`)))))
  for (let f = from; f < to; f++) {
    await page.evaluate((t) => window.FILM.seek(t), f / fps)
    const shot = await page.screenshot({ type: 'png' })
    if (!enc.stdin.write(shot)) await new Promise((r) => enc.stdin.once('drain', r))
    progress()
  }
  enc.stdin.end()
  await done
  await browser.close()
}

/** The score, rendered offline in a page and written as 48 kHz stereo WAV. */
async function renderScore(chromium, url, file) {
  const browser = await chromium.launch({ args: BROWSER_ARGS })
  const page = await browser.newPage()
  await page.goto(url.replace('stage.html', 'score.html'))
  const data = await page.evaluate(async () => {
    const { renderScore } = await import('./score.js')
    const buf = await renderScore()
    const L = buf.getChannelData(0), R = buf.getChannelData(1)
    const pcm = new Int16Array(L.length * 2)
    for (let i = 0; i < L.length; i++) {
      pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767
      pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767
    }
    // Base64 in chunks: the page hands back a string.
    const bytes = new Uint8Array(pcm.buffer)
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { rate: buf.sampleRate, b64: btoa(s) }
  })
  await browser.close()
  const pcm = Buffer.from(data.b64, 'base64')
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + pcm.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(data.rate, 24)
  head.writeUInt32LE(data.rate * 4, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(pcm.length, 40)
  writeFileSync(file, Buffer.concat([head, pcm]))
}

const chromium = await loadChromium()
const server = await serve()
const url = `http://127.0.0.1:${server.address().port}/brand/trailer/stage.html`
mkdirSync(WORK, { recursive: true })

try {
  if (flag('still')) {
    const times = value('still').split(',').map(Number)
    const dir = join(WORK, 'stills')
    mkdirSync(dir, { recursive: true })
    const { browser, page } = await openStage(chromium, url, flag('draft') ? 1 : 2)
    for (const t of times) {
      const t0 = Date.now()
      const shot = await page.evaluate((x) => window.FILM.seek(x), t)
      const file = join(dir, `still-${t.toFixed(2)}.png`)
      await page.screenshot({ path: file })
      console.log(`${file}  ${shot}  ${Date.now() - t0} ms`)
    }
    await browser.close()
  } else if (flag('score')) {
    await renderScore(chromium, url, join(WORK, 'score.wav'))
    console.log(join(WORK, 'score.wav'))
  } else {
    const { page, browser } = await openStage(chromium, url, 1)
    const film = await page.evaluate(() => ({ fps: window.FILM.fps, duration: window.FILM.duration, frames: window.FILM.frames }))
    await browser.close()
    const draft = flag('draft')
    const scale = draft ? 1 : 2
    const from = Math.round(Number(value('from', 0)) * film.fps)
    const to = Math.min(film.frames, Math.round(Number(value('to', film.duration)) * film.fps))
    const n = Number(value('workers', Math.max(1, Math.min(4, cpus().length - 1))))
    const runs = join(WORK, 'runs')
    const list = join(runs, 'list.txt')
    const reuse = flag('encode')
    if (reuse && !existsSync(list)) throw new Error('Nothing to encode: render the film first.')
    let count = 0
    const total = to - from
    const started = Date.now()
    if (!reuse) {
      rmSync(runs, { recursive: true, force: true })
      mkdirSync(runs, { recursive: true })

      console.log(`Rendering frames ${from}–${to - 1} of ${film.frames} at ${1920 * scale}×${1080 * scale} with ${n} browsers`)
      const progress = () => {
        count++
        if (count % 10 === 0 || count === total) {
          const left = ((Date.now() - started) / count) * (total - count)
          process.stdout.write(`\r  ${count}/${total} frames, ~${Math.round(left / 60000)} min left   `)
        }
      }
      const per = Math.ceil(total / n)
      const parts = []
      for (let i = 0; i < n; i++) {
        const a = from + i * per, b = Math.min(to, a + per)
        if (a >= b) continue
        parts.push({ from: a, to: b, file: join(runs, `run-${String(i).padStart(2, '0')}.mp4`) })
      }
      await Promise.all(parts.map((p) => worker({ chromium, url, scale, fps: film.fps, progress, ...p })))
      process.stdout.write('\n')
      writeFileSync(list, parts.map((p) => `file '${p.file}'`).join('\n'))
    }

    const wav = join(WORK, 'score.wav')
    console.log('Scoring')
    await renderScore(chromium, url, wav)

    const whole = from === 0 && to === film.frames
    const name = whole ? 'cue-trailer' : `cue-trailer-${from}-${to}`
    const offset = (from / film.fps).toFixed(3)
    const audio = ['-ss', offset, '-t', (total / film.fps).toFixed(3), '-i', wav]
    // The grade the browser can't do: a vignette and a fine, moving grain.
    const look = (grain) => `vignette=angle=0.42:mode=forward,noise=c0s=${grain}:c0f=t+u`
    const outputs = draft
      ? [{ file: join(WORK, `${name}-draft.mp4`), vf: look(4), crf: 20, size: '1920:1080' }]
      : [
          { file: join(WORK, `${name}-4k.mp4`), vf: look(5), crf: 19, level: '5.1' },
          // X encodes every upload again: lighter grain and a capped rate survive that better.
          { file: join(whole ? OUT : WORK, `${name}-x.mp4`), vf: `scale=1920:1080:flags=lanczos,${look(2)}`, crf: 18, level: '4.2', max: '8M' }
        ]
    for (const o of outputs) {
      console.log(`Encoding ${o.file}`)
      await run('ffmpeg', [
        '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...audio,
        '-vf', o.size ? `scale=${o.size}:flags=lanczos,${o.vf}` : o.vf,
        '-c:v', 'libx264', '-preset', 'slow', '-crf', String(o.crf), '-profile:v', 'high', '-level', o.level ?? '4.2',
        ...(o.max ? ['-maxrate', o.max, '-bufsize', `${parseInt(o.max) * 2}M`] : []),
        '-pix_fmt', 'yuv420p', '-r', String(film.fps), '-movflags', '+faststart',
        '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-shortest', o.file
      ])
    }
    if (whole) {
      // The poster: the end card.
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '42.5', '-i', outputs[1].file, '-frames:v', '1', join(OUT, 'cue-trailer-poster.png')])
    }
    console.log(`Done in ${Math.round((Date.now() - started) / 60000)} min`)
  }
} finally {
  server.close()
}
