/**
 * The trailer, shot by shot.
 *
 * The film is cut to a 100 BPM score (score.js), so every cut and every title
 * lands on a beat: a beat is 0.6 s and a bar 2.4 s. `SHOTS` says what is on
 * screen when; each shot's draw(t) sets up the sky, the world, the app and the
 * light for global time t. `CUES` are the titles. FILM.seek(t) draws one frame.
 */
import { Sky } from './sky.js'
import * as W from './world.js'
import { macMarkup, drawMac, drawNotes, webMarkup, phoneMarkup, drawPhone } from './ui.js'

export const FPS = 30
export const BPM = 100
export const BEAT = 60 / BPM
export const DURATION = 50.4

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
const ease = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t) }
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3)
const easeIn = (x) => Math.pow(clamp01(x), 3)
const easeInOut = (x) => { const t = clamp01(x); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }
const mix = (a, b, k) => a + (b - a) * k
const seg = (t, a, b) => clamp01((t - a) / (b - a))
const mixv = (a, b, k) => a.map((v, i) => mix(v, b[i], k))

/* ------------------------------------------------------------------ Light */

const DAWN = {
  uZen: [0.05, 0.06, 0.2], uHor: [1.0, 0.38, 0.22], uHaze: [1.15, 0.6, 0.38], uSunC: [2.0, 0.95, 0.45],
  uCloudL: [0.9, 0.35, 0.3], uCloudD: [0.16, 0.08, 0.2], uDeep: [0.01, 0.02, 0.05], uCover: 0.5, uExpo: 0.62
}
const SUNSET = {
  uZen: [0.07, 0.03, 0.18], uHor: [1.2, 0.3, 0.13], uHaze: [1.4, 0.52, 0.22], uSunC: [2.2, 0.72, 0.24],
  uCloudL: [1.0, 0.27, 0.26], uCloudD: [0.2, 0.05, 0.18], uDeep: [0.015, 0.012, 0.04], uCover: 0.5, uExpo: 0.68
}
const DUSK = {
  uZen: [0.025, 0.02, 0.09], uHor: [0.75, 0.2, 0.22], uHaze: [0.9, 0.32, 0.26], uSunC: [1.3, 0.38, 0.2],
  uCloudL: [0.65, 0.2, 0.3], uCloudD: [0.1, 0.04, 0.12], uDeep: [0.01, 0.01, 0.03], uCover: 0.48, uExpo: 0.85
}
const NIGHT = { uTop: [0.004, 0.004, 0.016], uGlow: [0.3, 0.05, 0.16] }

function ocean(look, { t, yaw = 0, pitch = 0.04, height = 6, fov = 0.42, sun = [0.1, 0.03], sunSize = 0.024, coast = 1, lights = 0, chop = 1 }) {
  return { ...look, uT: t, uCam: [yaw, pitch, height, fov], uSun: sun, uSunSize: sunSize, uGrade: 1, uCoast: coast, uLights: lights, uChop: chop }
}

/** Where a direction in the sky lands on screen, for the camera the ocean shader uses. */
function project(cam, az, el) {
  const [yaw, pitch, , tanHalf] = cam
  const d = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  const fw = [sy * cp, sp, cy * cp]
  const rl = Math.hypot(cy, sy)
  const rt = [cy / rl, 0, -sy / rl]
  const up = [fw[1] * rt[2] - fw[2] * rt[1], fw[2] * rt[0] - fw[0] * rt[2], fw[0] * rt[1] - fw[1] * rt[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const z = dot(d, fw)
  const u = dot(d, rt) / z / (2 * tanHalf), v = dot(d, up) / z / (2 * tanHalf)
  return { x: 960 + u * 1080, y: 540 - v * 1080, visible: z > 0 }
}

/* ------------------------------------------------------------------ The day */

const DAY = {
  date: 'Saturday, July 11',
  next: 'Sunday, July 12',
  today: [],
  tomorrow: [
    { id: 'n1', kind: 'todo', text: 'Wash the car' },
    { id: 'n2', kind: 'text', text: 'Dinner with Sam at 8' }
  ],
  script: [
    { at: 5.45, do: 'type', row: 'r0', kind: 'text', text: 'Beach day. Sunscreen, snacks, the long way round.', cps: 34 },
    { at: 7.12, do: 'type', row: 'r1', kind: 'todo', text: 'Gas up the boat', cps: 26 },
    { at: 7.84, do: 'type', row: 'r2', kind: 'todo', text: 'Pick up ice', cps: 26 },
    { at: 8.42, do: 'type', row: 'r3', kind: 'todo', text: 'Return the jet ski', cps: 26 },
    { at: 9.3, do: 'type', row: 'r4', kind: 'todo', text: 'Call Mom back', cps: 26 },
    { at: 10.0, do: 'type', row: 'r5', kind: 'bullet', text: 'Groceries', cps: 26 },
    { at: 10.55, do: 'type', row: 'r6', kind: 'bullet', depth: 1, text: 'limes', cps: 22 },
    { at: 10.95, do: 'type', row: 'r7', kind: 'bullet', depth: 1, text: 'tortillas', cps: 24 },
    { at: 11.45, do: 'type', row: 'r8', kind: 'bullet', depth: 1, text: 'more limes', cps: 24 },
    { at: 12.6, do: 'check', id: 'r2' },
    { at: 14.9, do: 'select', id: 'r3' },
    { at: 15.6, do: 'tomorrow', id: 'r3', dur: 0.85 },
    { at: 19.22, do: 'caret', id: 'r4' },
    { at: 19.42, do: 'palette' },
    {
      at: 19.66, do: 'query', text: 'move to fri', cps: 11, resultsAfter: 9,
      results: [
        { icon: 'cal', label: 'Move to Fri, Jul 17', hint: 'in 6 days' },
        { icon: 'cal', label: 'Go to Fri, Jul 17', hint: 'in 6 days' },
        { icon: 'search', label: 'Search for “move to fri”' }
      ]
    },
    { at: 21.5, do: 'pick' },
    { at: 21.68, do: 'close' },
    { at: 21.7, do: 'move', id: 'r4', toast: 'Moved to Fri, Jul 17' }
  ]
}

/** Scratch, opened with ⌘E: a text to Sam pasted in, finished, then cleared. */
const SCRATCH = {
  at: 23.05,
  script: [
    { at: 23.35, do: 'paste', lines: ['Hey Sam, out on the water till 6.', 'Dinner tomorrow at 8 still works. Bringing limes.'] },
    { at: 23.8, do: 'type', text: 'Gate code is 4471.', cps: 22 },
    { at: 25.5, do: 'clear' }
  ]
}

/** What the browser shows: a day of its own, since the web app doesn't sync yet. */
const WEB_DAY = {
  date: 'Monday, July 13',
  next: 'Tuesday, July 14',
  title: 'Today',
  today: [
    { id: 'w0', kind: 'text', text: 'Back to it. Inbox first, then the long run.' },
    { id: 'w1', kind: 'todo', text: 'Book the ferry for August', done: true },
    { id: 'w2', kind: 'todo', text: 'Send Sam the beach photos' },
    { id: 'w3', kind: 'todo', text: 'Renew the boat registration' },
    { id: 'w4', kind: 'bullet', text: 'Next weekend' },
    { id: 'w5', kind: 'bullet', depth: 1, text: 'kayaks' },
    { id: 'w6', kind: 'bullet', depth: 1, text: 'the sandbar at low tide' }
  ],
  tomorrow: [
    { id: 'w7', kind: 'todo', text: 'Dentist at 9:30' },
    { id: 'w8', kind: 'text', text: 'Pay the slip fee' }
  ],
  script: []
}
const WEB_ADDRESS = 'usecue.today'

/* ------------------------------------------------------------------ Titles */

const CUES = [
  { at: 0.55, until: 2.3, text: 'Every day', size: 200, style: 'rise' },
  { at: 2.45, until: 4.62, text: 'is a page.', size: 200, style: 'rise' },
  { at: 7.2, until: 7.76, text: 'No projects.', size: 150, top: 104 },
  { at: 7.8, until: 8.36, text: 'No tags.', size: 150, top: 104 },
  { at: 8.4, until: 9.52, text: 'No priorities.', size: 150, top: 104 },
  { at: 9.6, until: 11.86, text: 'Just the day.', size: 150, top: 104 },
  { at: 12.6, until: 14.32, text: 'Check it off.', size: 150, top: 800, keys: ['⌘', '↩'], keysTop: 680, scrim: 'bottom' },
  { at: 14.6, until: 15.52, text: 'Not today?', size: 150, top: 150, left: true },
  { at: 15.6, until: 19.0, text: 'Tomorrow.', size: 150, top: 150, left: true, keys: ['⌘', 'D'], keysTop: 320 },
  { at: 19.42, until: 20.72, text: 'One palette.', size: 140, top: 850, keys: ['⌘', 'K'], keysTop: 732, scrim: 'bottom' },
  { at: 20.8, until: 22.7, text: 'It knows dates.', size: 140, top: 850, scrim: 'bottom' },
  { at: 22.95, until: 24.55, text: 'Scratch, for everything else.', size: 130, top: 860, keys: ['⌘', 'E'], keysTop: 744, scrim: 'bottom' },
  { at: 24.6, until: 26.3, text: 'Paste it. Fix it. Clear it.', size: 130, top: 860, scrim: 'bottom' },
  { at: 26.52, until: 28.12, text: '240 ms', size: 330, kicker: 'Launch to typing' },
  { at: 28.2, until: 29.4, text: '1.5 ms', size: 330, kicker: 'Keystroke to screen' },
  { at: 29.4, until: 31.1, text: 'Fast, or it isn’t done.', size: 150 },
  { at: 31.4, until: 34.02, text: 'On your iPhone', size: 136, top: 400, left: true, under: 'Swipe it to tomorrow' },
  { at: 34.2, until: 35.9, text: 'Synced in a second', size: 136, top: 400, left: true, under: 'Sync is optional, and free' },
  { at: 36.02, until: 36.58, text: 'Mac.', size: 140, top: 64 },
  { at: 36.6, until: 37.18, text: 'Mac. Web.', size: 140, top: 64 },
  { at: 37.2, until: 38.3, text: 'Mac. Web. iPhone.', size: 140, top: 64 },
  { at: 38.4, until: 38.96, text: 'Find anything.', size: 120, top: 910, style: 'cut' },
  { at: 39.0, until: 39.56, text: 'Every shortcut.', size: 120, top: 910, style: 'cut' },
  { at: 39.6, until: 40.16, text: 'Move to any date.', size: 120, top: 910, style: 'cut' },
  { at: 40.2, until: 40.78, text: 'Light or dark.', size: 120, top: 910, style: 'cut' },
  { at: 41.1, until: 42.75, text: 'Free. Offline. No account.', size: 130 }
]

/* ------------------------------------------------------------------ Shots */

const $ = (s) => document.querySelector(s)
let sky, paint, fx, glow
let palms, city, signs, traffic, shows, fw
let lockupReady = false

function clear(ctx) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, 3840, 2160)
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = 'none'
}

function setSky(name, values, scale = 1, blur = 0) {
  const c = $('#gl')
  c.classList.remove('hidden')
  sky.draw(name, values, scale)
  c.style.filter = blur > 0 ? `blur(${blur}px)` : 'none'
}

/** Places the Mac window: its center at (cx, cy), turned and pushed in 3D. */
function placeMac({ cx = 960, cy = 540, z = 0, rx = 0, ry = 0, rz = 0, s = 1, zoom = 1.6, theme = 'light', opacity = 1 }) {
  const rig = $('#mac-rig')
  rig.classList.remove('hidden')
  const w = 1000 * zoom, h = 700 * zoom
  rig.style.transformOrigin = `${w / 2}px ${h / 2}px`
  rig.style.transform = `translate3d(${cx - w / 2}px, ${cy - h / 2}px, ${z}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${s})`
  rig.style.opacity = opacity
  return { zoom, theme }
}

function sheen(k, pos, warm = 0) {
  const el = $('#mac .sheen')
  const a = 0.22 * k
  el.style.background = [
    `linear-gradient(112deg, rgba(255,255,255,0) ${pos - 18}%, rgba(255,248,235,${a}) ${pos}%, rgba(255,255,255,0) ${pos + 18}%)`,
    warm > 0 ? `linear-gradient(90deg, rgba(255,140,60,${0.22 * warm}) 0%, rgba(255,120,80,0) 45%)` : 'none'
  ].join(',')
}

/** Places the browser window the web app runs in, like placeMac. */
function placeWeb({ cx = 960, cy = 540, z = 0, rx = 0, ry = 0, rz = 0, s = 1, zoom = 1, opacity = 1 }) {
  const rig = $('#web-rig')
  rig.classList.remove('hidden')
  const w = 1000 * zoom, h = 744 * zoom
  rig.style.transformOrigin = `${w / 2}px ${h / 2}px`
  rig.style.transform = `translate3d(${cx - w / 2}px, ${cy - h / 2}px, ${z}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${s})`
  rig.style.opacity = opacity
  return { zoom }
}

function placePhone({ cx, cy, rx = 0, ry = 0, rz = 0, s = 1, width = 520, swipe = 0, close = 0, opacity = 1 }) {
  const rig = $('#phone-rig')
  rig.classList.remove('hidden')
  rig.style.opacity = opacity
  drawPhone($('#phone'), { swipe, close, width })
  const w = width + 36, h = (2868 / 1320) * width + 36
  rig.style.transformOrigin = `${w / 2}px ${h / 2}px`
  rig.style.transform = `translate3d(${cx - w / 2}px, ${cy - h / 2}px, 0) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${s})`
}

function bars(k) {
  const h = (1080 - 1920 / 2.39) / 2 * clamp01(k)
  $('.bar.top').style.height = `${h}px`
  $('.bar.bottom').style.height = `${h}px`
}

/** A white flash that falls off over dur seconds from `at`. */
function flash(t, list) {
  let k = 0
  for (const [at, dur, peak] of list) if (t >= at && t < at + dur) k = Math.max(k, peak * (1 - (t - at) / dur))
  $('#flash').style.opacity = k
}

function black(k) { $('#black').style.opacity = clamp01(k) }

/** Sparks off a checkbox the moment it is checked. */
function sparks(ctx, t, at, x, y) {
  const a = t - at
  if (a < 0 || a > 0.7) return
  const r = W.rng(41)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const ring = easeOut(a / 0.45)
  ctx.strokeStyle = `rgba(255,236,210,${0.8 * (1 - ring)})`
  ctx.lineWidth = 6 * (1 - ring) + 1
  ctx.beginPath()
  ctx.arc(x, y, 20 + ring * 190, 0, Math.PI * 2)
  ctx.stroke()
  const g = ctx.createRadialGradient(x, y, 0, x, y, 260)
  g.addColorStop(0, `rgba(255,230,190,${0.6 * Math.max(0, 1 - a / 0.3)})`)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(x - 260, y - 260, 520, 520)
  for (let i = 0; i < 26; i++) {
    const ang = r() * Math.PI * 2, sp = 180 + r() * 380
    const d = easeOut(a / 0.6) * sp
    const px = x + Math.cos(ang) * d, py = y + Math.sin(ang) * d + 120 * a * a
    const fade = 1 - a / 0.7
    ctx.fillStyle = `rgba(255,${200 + r() * 55},${150 + r() * 80},${fade})`
    ctx.beginPath()
    ctx.arc(px, py, 3.2 * fade + 0.8, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Where an element's center is on the stage, through every transform. */
function centerOf(sel) {
  const el = document.querySelector(sel)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

const SHOTS = [
  {
    // A sunrise over the water, letterboxed: the brand line, word by word.
    name: 'dawn', start: 0, end: 4.8,
    draw(t) {
      const u = t / 4.8
      const cam = [0.05 - 0.035 * u, 0.034 + 0.01 * u, 5 + 2.2 * u, 0.42 - 0.035 * easeInOut(u)]
      const sun = [0.1, 0.006 + 0.03 * u]
      setSky('ocean', ocean(DAWN, { t: t + 20, yaw: cam[0], pitch: cam[1], height: cam[2], fov: cam[3], sun, sunSize: 0.024 }))
      const s = project(cam, sun[0], sun[1])
      W.birds(paint, t, { count: 6, seed: 5, from: [-120, 330], to: [2050, 210], dur: 7.5, size: 13, color: '#24121f' })
      W.palm(paint, palms[0], { x: 150 - 60 * u, y: 1180, h: 1120, lean: 0.34, t: t + 3, color: '#0b0710' })
      W.palm(paint, palms[1], { x: 1830 + 40 * u, y: 1200, h: 940, lean: -0.3, t: t + 1, color: '#0b0710' })
      W.palm(paint, palms[2], { x: 1590 + 25 * u, y: 1140, h: 560, lean: -0.08, t, color: '#140b16' })
      W.flare(fx, s.x, s.y, 0.95, { streak: 1, ghosts: 1 })
      bars(1)
      black(1 - seg(t, 0, 0.6))
    }
  },
  {
    // Cut on the drop: Cue's window rises over the sea, and the day gets typed.
    name: 'write', start: 4.8, end: 12.0,
    draw(t) {
      const a = t - 4.8
      const u = a / 7.2
      setSky('ocean', ocean(DAWN, { t: t + 20, yaw: 0.1 - 0.05 * u, pitch: 0.1, height: 7, fov: 0.4, sun: [0.32, 0.06] }), 0.25, 5)
      W.bokeh(paint, t, { seed: 9, count: 18, colors: [[255, 150, 90], [255, 110, 140], [255, 200, 140]], alpha: 0.2, size: [30, 110], drift: 18 })
      W.soft(paint, 12, (c) => W.palm(c, palms[1], { x: 1840, y: 1240, h: 1300, lean: -0.32, t: t + 1, color: '#120a14' }))
      const rise = easeOut(a / 0.9)
      const settle = easeInOut(seg(a, 0.6, 7.2))
      const view = placeMac({
        cx: 1010 - 30 * settle, cy: 1620 - 520 * rise - 20 * settle,
        z: -240 + 240 * rise + 110 * settle,
        rx: 24 - 17 * rise - 2 * settle, ry: -14 + 7 * rise + 3 * settle, rz: 1.2 - 1.2 * rise,
        s: 1, zoom: 2.0
      })
      drawMac($('#mac'), DAY, t, view)
      sheen(1, mix(-30, 130, seg(a, 0.5, 2.2)))
      W.flare(fx, 240, -40, 0.55, { streak: 0.6, ghosts: 0.5 })
      bars(1 - easeOut(a / 0.45))
    }
  },
  {
    // In close on the to-do, as it is checked off.
    name: 'check', start: 12.0, end: 14.4,
    draw(t) {
      const a = t - 12.0
      const u = a / 2.4
      setSky('ocean', ocean(DAWN, { t: t + 20, yaw: 0.2, pitch: 0.12, height: 7, fov: 0.4, sun: [0.32, 0.07] }), 0.2, 6)
      const view = placeMac({
        cx: 1290 - 120 * u, cy: 520 + 30 * u, z: 0,
        rx: 12 - 4 * u, ry: -24 + 6 * u, rz: -1,
        s: 1, zoom: 3.6
      })
      drawMac($('#mac'), DAY, t, view)
      sheen(0.6, mix(10, 70, u))
      const c = centerOf('#mac .today .row:nth-child(3) .checkbox')
      if (c) sparks(fx, t, 12.6, c.x, c.y)
      W.flare(fx, 1800, 60, 0.45, { streak: 0.8, ghosts: 0.3 })
    }
  },
  {
    // Sunset through the palms: what didn't get done goes to tomorrow.
    name: 'tomorrow', start: 14.4, end: 19.2,
    draw(t) {
      const a = t - 14.4
      const u = a / 4.8
      const cam = [-0.16 + 0.05 * u, 0.06, 8, 0.4]
      const sun = [-0.52, 0.05 - 0.02 * u]
      setSky('ocean', ocean(SUNSET, { t: t + 40, yaw: cam[0], pitch: cam[1], height: cam[2], fov: cam[3], sun, sunSize: 0.03, lights: 0.3 }))
      const s = project(cam, sun[0], sun[1])
      W.birds(paint, t, { count: 4, seed: 8, from: [700, 260], to: [-200, 120], dur: 8, size: 12, color: '#1c0b18' })
      W.palm(paint, palms[3], { x: 40 - 40 * u, y: 1200, h: 1180, lean: 0.22, t: t + 7, color: '#0a050c' })
      W.palm(paint, palms[0], { x: 760 - 30 * u, y: 1170, h: 640, lean: -0.1, t: t + 2, color: '#0d070f' })
      W.flare(paint, s.x, s.y, 0.9, { streak: 0.5, ghosts: 0 })
      const view = placeMac({
        cx: 1500 - 30 * u, cy: 660, z: 50 * u,
        rx: 5, ry: 15 - 4 * u, rz: 0,
        s: 1, zoom: 1.55
      })
      drawMac($('#mac'), DAY, t, view)
      sheen(0.7, mix(-20, 40, u), 1)
      W.flare(fx, s.x, s.y, 0.35, { streak: 0, ghosts: 0.8 })
    }
  },
  {
    // ⌘K at night, the bay behind it: "move to fri".
    name: 'palette', start: 19.2, end: 22.8,
    draw(t) {
      const a = t - 19.2
      const u = a / 3.6
      setSky('bay', { ...NIGHT, uT: t, uCam: [0, 0, 1, 0.4], uExpo: 1.0, uGrade: 1, uHorizon: 0.3, uPan: 0.75 + 0.12 * u, uWater: 1, uMoon: 0 }, 0.35, 4)
      cityExtras(t, 0.75 + 0.12 * u, 0.3, true)
      const view = placeMac({
        cx: 960, cy: 760 + 20 * u, z: 110 * u,
        rx: 9 - 3 * u, ry: 7 - 6 * u, rz: 0,
        s: 1, zoom: 1.9, theme: 'dark'
      })
      drawMac($('#mac'), DAY, t, view)
      sheen(0.25, mix(0, 60, u))
    }
  },
  {
    // ⌘E: scratch, over the night traffic. Paste, finish the line, clear.
    name: 'scratch', start: 22.8, end: 26.4,
    draw(t) {
      const a = t - 22.8
      const u = a / 3.6
      setSky('bay', { ...NIGHT, uT: t, uCam: [0, 0, 1, 0.4], uExpo: 1.1, uGrade: 1, uHorizon: 0.5, uPan: 0.1 + 0.02 * a, uWater: 1, uMoon: 0 }, 0.3, 6)
      W.soft(paint, 18, (c) => W.highway(c, a + 9, traffic, { horizon: 540, speed: 22, exposure: 0.7, palms }), 0.3)
      const view = placeMac({
        cx: 960 - 30 * u, cy: 785 + 15 * u, z: 90 * u,
        rx: 8 - 3 * u, ry: -8 + 6 * u, rz: 0,
        s: 1, zoom: 1.9, theme: 'dark'
      })
      if (t < SCRATCH.at) drawMac($('#mac'), DAY, t, view)
      else drawNotes($('#mac'), SCRATCH, t, view)
      sheen(0.25, mix(10, 70, u))
    }
  },
  {
    // The causeway at night, lights streaking: how fast it is.
    name: 'speed', start: 26.4, end: 31.2,
    draw(t) {
      const a = t - 26.4
      setSky('bay', { ...NIGHT, uT: t, uCam: [0, 0, 1, 0.4], uExpo: 1.1, uGrade: 1, uHorizon: 0.5, uPan: 0.3 + a * 0.02, uWater: 1, uMoon: 0.5 }, 0.6)
      W.highway(paint, a + 3, traffic, { horizon: 540, speed: 34, shake: 1.2, exposure: 1.0, palms })
      W.flare(fx, 960, 545, 0.25, { streak: 1.2, ghosts: 0 })
    }
  },
  {
    // The iPhone at dusk: a swipe to tomorrow.
    name: 'phone', start: 31.2, end: 36.0,
    draw(t) {
      const a = t - 31.2
      const u = a / 4.8
      setSky('ocean', ocean(DUSK, { t: t + 60, yaw: -0.1, pitch: 0.12, height: 8, fov: 0.4, sun: [0.25, -0.012] }), 0.25, 5)
      W.bokeh(paint, t, { seed: 21, count: 20, colors: [[255, 120, 150], [255, 160, 100], [160, 120, 255]], alpha: 0.28, size: [30, 110] })
      const swipe = easeInOut(seg(a, 0.85, 1.35))
      const close = easeInOut(seg(a, 1.75, 2.1))
      placePhone({ cx: 1420 - 30 * u, cy: 545 + 10 * u, rx: 6 - 3 * u, ry: -16 + 8 * u, rz: 2 - 2 * u, s: 1, width: 420, swipe, close })
      W.flare(fx, 1750, 40, 0.4, { streak: 0.7, ghosts: 0.3, warm: [255, 140, 170] })
    }
  },
  {
    // Mac, web, iPhone: one on each beat, as the words land.
    name: 'platforms', start: 36.0, end: 38.4,
    draw(t) {
      const a = t - 36.0
      const u = a / 2.4
      setSky('ocean', ocean(DUSK, { t: t + 64, yaw: 0.04, pitch: 0.1, height: 8, fov: 0.4, sun: [0.08, -0.01] }), 0.25, 6)
      W.bokeh(paint, t, { seed: 33, count: 22, colors: [[255, 120, 150], [255, 170, 110], [150, 120, 255]], alpha: 0.26, size: [30, 120] })
      const arrive = (at) => easeOut(seg(a, at, at + 0.4))
      const kMac = arrive(0), kWeb = arrive(0.6), kPhone = arrive(1.2)
      const mac = placeMac({ cx: 520 - 15 * u, cy: 610 + 340 * (1 - kMac), z: -60 + 50 * u, rx: 5, ry: 14 - 3 * u, s: 1, zoom: 0.84, opacity: kMac })
      drawMac($('#mac'), DAY, t, mac)
      sheen(0.6, mix(-10, 60, u))
      const web = placeWeb({ cx: 1425 + 15 * u, cy: 600 + 340 * (1 - kWeb), z: -60 + 50 * u, rx: 5, ry: -14 + 3 * u, zoom: 0.84, opacity: kWeb })
      drawMac($('#web'), WEB_DAY, t, { ...web, theme: 'dark' })
      placePhone({ cx: 965, cy: 720 + 420 * (1 - kPhone), rx: 4, ry: -2 + 2 * u, rz: 0, s: 1, width: 270, opacity: kPhone })
      W.flare(fx, 1700, 30, 0.35, { streak: 0.6, ghosts: 0.2, warm: [255, 140, 170] })
    }
  },
  {
    // Four quick cuts, one a beat: the rest of the app.
    name: 'montage', start: 38.4, end: 40.8,
    draw(t) {
      const a = t - 38.4
      const i = Math.min(3, Math.floor(a / 0.6))
      const b = a - i * 0.6
      const bgs = [
        'radial-gradient(120% 90% at 30% 20%, #ff7a45 0%, #c2265e 45%, #2a0b2e 100%)',
        'radial-gradient(120% 90% at 70% 20%, #2bd1ff 0%, #4a2bd6 50%, #0d0824 100%)',
        'radial-gradient(120% 90% at 50% 10%, #ffcf6b 0%, #ff5f6d 50%, #3a0f2c 100%)',
        'radial-gradient(120% 90% at 50% 20%, #ff2e93 0%, #3b1060 55%, #07040f 100%)'
      ]
      const m = $('#montage')
      m.classList.remove('hidden')
      m.style.background = bgs[i]
      shows.forEach((c, k) => {
        c.classList.toggle('hidden', k !== i)
        if (k === i) {
          const s = 1.06 - 0.06 * easeOut(b / 0.6)
          c.style.transform = `translate(-50%, -60%) scale(${s}) rotate(${[-1.2, 1, -0.8, 1.2][k]}deg)`
        }
      })
    }
  },
  {
    // The sun on the horizon, letterboxed again: free, offline, no account.
    name: 'golden', start: 40.8, end: 43.2,
    draw(t) {
      const a = t - 40.8
      const u = a / 2.4
      const cam = [0.0, 0.03, 4 + 0.8 * u, 0.36 - 0.03 * u]
      const sun = [0.02, 0.012 - 0.008 * u]
      setSky('ocean', ocean(SUNSET, { t: t + 80, yaw: cam[0], pitch: cam[1], height: cam[2], fov: cam[3], sun, sunSize: 0.032, lights: 0.4 }))
      const s = project(cam, sun[0], sun[1])
      W.palm(paint, palms[1], { x: 260, y: 1200, h: 1050, lean: 0.28, t: t + 5, color: '#090509' })
      W.palm(paint, palms[3], { x: 1700, y: 1220, h: 860, lean: -0.22, t: t + 9, color: '#090509' })
      W.birds(paint, t, { count: 5, seed: 13, from: [1900, 300], to: [300, 230], dur: 7, size: 11, color: '#190a14' })
      W.flare(fx, s.x, s.y, 1, { streak: 1.2, ghosts: 1 })
      bars(easeOut(a / 0.5))
      black(seg(t, 42.75, 42.9))
    }
  },
  {
    // The end card on Night: the lockup, then out now.
    name: 'logo', start: 43.2, end: DURATION,
    draw(t) {
      const a = t - 43.2
      const L = $('#logo')
      L.classList.remove('hidden')
      const g = L.querySelector('.glow').getContext('2d')
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, 3840, 2160)
      g.setTransform(2, 0, 0, 2, 0, 0)
      // Warm light low behind the card, settling after the hit.
      const warm = 0.55 * (0.35 + 0.65 * Math.exp(-a * 1.4))
      const rg = g.createRadialGradient(960, 1250, 0, 960, 1250, 1100)
      rg.addColorStop(0, `rgba(255,120,70,${0.32 * warm})`)
      rg.addColorStop(0.4, `rgba(190,40,110,${0.16 * warm})`)
      rg.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = rg
      g.fillRect(0, 0, 1920, 1080)
      // The streak of light the lockup arrives on, behind it.
      const st = Math.exp(-a * 2.2)
      g.save()
      g.globalCompositeOperation = 'lighter'
      g.translate(960 + (1 - easeOut(a / 1.2)) * -300, 470)
      g.scale(1, 0.01)
      const sg = g.createRadialGradient(0, 0, 0, 0, 0, 1400)
      sg.addColorStop(0, `rgba(255,236,220,${0.9 * st})`)
      sg.addColorStop(0.3, `rgba(255,140,110,${0.3 * st})`)
      sg.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = sg
      g.fillRect(-1400, -1400, 2800, 2800)
      g.restore()

      const lock = L.querySelector('.lockup')
      const k = easeOut(a / 0.9)
      lock.style.opacity = clamp01(a / 0.25)
      lock.style.transform = `translateX(-50%) scale(${1.12 - 0.12 * k})`
      lock.style.filter = `blur(${(1 - easeOut(a / 0.35)) * 12}px)`
      const o = L.querySelector('.out')
      const b = a - 2.4
      o.style.opacity = b < 0 ? 0 : clamp01(b / 0.12)
      o.style.transform = `scale(${b < 0 ? 1.2 : 1.2 - 0.2 * easeOut(b / 0.2)})`
      o.style.letterSpacing = `${0.06 + 0.04 * easeOut(b / 3)}em`
      const m = a - 3.0
      L.querySelector('.meta').style.opacity = clamp01(m / 0.4)
      L.querySelector('.url').style.opacity = clamp01((m - 0.25) / 0.4)
      black(seg(t, DURATION - 0.8, DURATION - 0.05))
    }
  }
]

/** Neon signs on the rooftops, fireworks over the bay, all reflected. */
function cityExtras(t, pan, horizon, blurred = false) {
  const draw = (ctx) => {
    const H = 1080
    const water = H * (1 - horizon)
    const toX = (cell) => ((cell + 0.5 - pan * 6) / 44 / (1920 / 1080) + 0.5) * 1920
    W.fireworks(ctx, t, fw, { mirror: water, alpha: 1 })
    for (const sgn of signs) {
      const x = toX(sgn.cell)
      const roofY = water - sgn.h * H
      const y = roofY - 14
      const flick = sgn.flicker && Math.sin(t * 37) > 0.94 ? 0.3 : 1
      // The frame it hangs on: a rail under the letters and legs down to the roof, lit from above.
      const half = sgn.width * 0.5 * (1920 / 44 / (1920 / 1080)) - 6
      const [r, g, b] = sgn.color
      const lit = ctx.createLinearGradient(0, y - 4, 0, roofY)
      lit.addColorStop(0, `rgba(${r * 0.35 | 0},${g * 0.35 | 0},${b * 0.35 | 0},1)`)
      lit.addColorStop(1, 'rgb(6,5,12)')
      ctx.fillStyle = lit
      ctx.fillRect(x - half, y + 2, half * 2, 3)
      for (let i = 0; i <= 4; i++) ctx.fillRect(x - half + (i / 4) * (half * 2 - 2), y + 2, 2, roofY - y - 2)
      W.neon(ctx, sgn.text, x, y, { size: sgn.size, color: sgn.color, on: flick, font: sgn.font })
      ctx.save()
      ctx.globalAlpha = 0.4
      W.neon(ctx, sgn.text, x, water + (water - y) * 0.92, { size: sgn.size, color: sgn.color, on: flick * 0.6, font: sgn.font, flipY: true })
      ctx.restore()
    }
  }
  if (blurred) W.soft(paint, 10, draw, 0.35)
  else draw(paint)
}

/* ------------------------------------------------------------------ Film */

function buildTitles() {
  const root = $('#titles')
  for (const c of CUES) {
    const el = document.createElement('div')
    el.className = `title${c.left ? ' left' : ''}`
    el.style.fontSize = `${c.size}px`
    el.innerHTML = `${c.kicker ? `<span class="kicker">${c.kicker}</span>` : ''}${c.text}${c.under ? `<span class="under">${c.under}</span>` : ''}`
    const top = c.top ?? 540 - c.size * 0.5 - (c.kicker ? 46 : 0)
    el.style.top = `${top}px`
    root.appendChild(el)
    c.el = el
    if (c.keys) {
      const k = document.createElement('div')
      k.className = `keys${c.left ? ' left' : ''}`
      k.style.top = `${c.keysTop}px`
      k.innerHTML = c.keys.map((x) => `<kbd>${x}</kbd>`).join('')
      root.appendChild(k)
      c.keysEl = k
    }
  }
}

function drawTitles(t) {
  let scrim = 0
  for (const c of CUES) {
    if (c.scrim && t >= c.at - 0.1 && t <= c.until + 0.3) scrim = Math.max(scrim, clamp01((t - c.at + 0.1) / 0.2) * (1 - clamp01((t - c.until) / 0.3)))
  }
  $('#scrim').style.opacity = scrim
  for (const c of CUES) {
    const el = c.el
    if (t < c.at - 0.01 || t > c.until + 0.2) {
      el.style.opacity = 0
      if (c.keysEl) c.keysEl.style.opacity = 0
      continue
    }
    const a = t - c.at
    const out = clamp01((t - c.until) / 0.16)
    let op, tr, blur
    if (c.style === 'rise') {
      // Slow, wide: the letters drift apart as the line fades up.
      op = ease(a / 0.5) * (1 - out)
      tr = `translateY(${(1 - easeOut(a / 0.8)) * 18}px) scale(${1 + a * 0.02})`
      el.style.letterSpacing = `${0.005 + a * 0.012}em`
      blur = (1 - easeOut(a / 0.5)) * 10
    } else {
      // A slam: in big and blurred, settling in a tenth of a second.
      const k = easeOut(a / 0.14)
      op = clamp01(a / 0.05) * (1 - out)
      tr = `scale(${1.22 - 0.22 * k + 0.015 * clamp01(a / 2)})`
      blur = (1 - k) * 14
    }
    el.style.opacity = op
    el.style.transform = tr
    el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none'
    if (c.keysEl) {
      const ka = a - 0.08
      const kk = easeOut(ka / 0.18)
      c.keysEl.style.opacity = clamp01(ka / 0.06) * (1 - out)
      c.keysEl.style.transform = `translateY(${(1 - kk) * 24}px)`
      // Each key goes down as it is pressed.
      ;[...c.keysEl.children].forEach((kbd, i) => {
        const p = ka - 0.12 - i * 0.07
        const press = p > 0 && p < 0.16 ? Math.sin((p / 0.16) * Math.PI) : 0
        kbd.style.transform = `translateY(${press * 6}px) scale(${1 - press * 0.04})`
      })
    }
  }
}

function makeCity() {
  const r = W.rng(7)
  const cells = 128
  const front = [], back = []
  for (let i = 0; i < cells; i++) {
    const j = i % 64
    const cluster = Math.exp(-Math.pow((j - 30) / 7, 2)) + 0.6 * Math.exp(-Math.pow((j - 48) / 5, 2)) + 0.4 * Math.exp(-Math.pow((j - 12) / 4, 2))
    const h = 0.035 + r() * 0.06 + cluster * (0.08 + Math.pow(r(), 1.4) * 0.25)
    front.push({ h, gap: 0.06 + r() * 0.22, neon: h > 0.16 && r() < 0.32 ? (r() < 0.55 ? 0.25 : 0.75) : 0, seed: r() })
    back.push({ h: 0.06 + r() * 0.12 + cluster * 0.18 * r(), gap: 0.05 + r() * 0.2, neon: 0, seed: r() })
  }
  return [front, back]
}

export const FILM = {
  fps: FPS,
  duration: DURATION,
  frames: Math.round(DURATION * FPS),
  shots: SHOTS.map(({ name, start, end }) => ({ name, start, end })),

  async init() {
    sky = new Sky($('#gl'))
    paint = $('#paint').getContext('2d')
    fx = $('#fx').getContext('2d')
    palms = [W.makePalm(11), W.makePalm(23), W.makePalm(37, 13), W.makePalm(51, 16)]
    city = makeCity()
    // Each sign gets a wide building to stand on: a tower on the left, a low hotel on the right.
    const building = (c0, n, h) => {
      for (let i = 0; i < n; i++) Object.assign(city[0][(c0 + i + 128) % 128], { h, gap: 0, neon: 0, seed: 0.01 + i * 0.002 })
      const left = city[0][(c0 - 1 + 128) % 128]
      left.gap = Math.max(left.gap, 0.2)
      left.h = Math.min(left.h, h * 0.8)
      return { cell: c0 + n / 2 - 0.5, h, width: n }
    }
    signs = [
      { ...building(-16, 4, 0.23), text: '⌘K', size: 64, color: [60, 230, 255], font: '600 {s}px "Inter Display", Inter, sans-serif' },
      { ...building(6, 8, 0.11), text: 'tomorrow', size: 52, color: [255, 60, 170], font: 'italic 500 {s}px Newsreader, Georgia, serif', flicker: true }
    ]
    sky.setCity(city)
    // Shells break on the beat: launch is a rise (0.9 s) before.
    fw = W.makeFireworks(5, [
      { at: 18.3, x: 640, y: 250, ground: 720, r: 200, color: [255, 70, 170] },
      { at: 18.9, x: 1250, y: 210, ground: 720, r: 240, color: [80, 220, 255] },
      { at: 19.5, x: 930, y: 300, ground: 720, r: 160, color: [255, 200, 110] },
      { at: 20.1, x: 420, y: 230, ground: 750, r: 210, color: [255, 120, 60] },
      { at: 20.7, x: 1500, y: 260, ground: 750, r: 200, color: [255, 70, 170] },
      { at: 21.3, x: 760, y: 200, ground: 750, r: 240, color: [120, 255, 200] },
      { at: 21.9, x: 1320, y: 230, ground: 750, r: 190, color: [255, 210, 120] },
      { at: 22.5, x: 520, y: 260, ground: 750, r: 220, color: [80, 200, 255] },
      { at: 23.1, x: 1640, y: 210, ground: 750, r: 200, color: [255, 90, 140] }
    ])
    traffic = W.makeTraffic(17)

    $('#mac').innerHTML = macMarkup() + '<div class="sheen"></div>'
    $('#web').innerHTML = webMarkup(WEB_ADDRESS) + '<div class="mac-edge"></div>'
    $('#phone').innerHTML = phoneMarkup('')
    const imgs = [
      ['/docs/images/search.png', 2192, 1592],
      ['/docs/images/shortcuts.png', 2192, 2112],
      ['/docs/images/move-to-date.png', 2192, 1592],
      ['/docs/images/week-dark.png', 2192, 1592]
    ]
    shows = imgs.map(([src, w, h]) => {
      // The window sits 96 px in from every edge of these 2× screenshots.
      const k = 0.54
      const el = document.createElement('div')
      el.className = 'card hidden'
      el.style.width = `${2000 * k}px`
      el.style.height = `${Math.min(1400, h - 192) * k}px`
      el.style.backgroundImage = `url(${src})`
      el.style.backgroundSize = `${w * k}px ${h * k}px`
      el.style.backgroundPosition = `${-96 * k}px ${-96 * k}px`
      $('#montage').appendChild(el)
      return el
    })
    const svg = await (await fetch('/brand/logo/cue-lockup-on-dark.svg')).text()
    $('#logo .lockup').innerHTML = svg.replace(/fill="#[0-9A-Fa-f]{6}"/g, 'fill="currentColor"').replace(/width="[\d.]+" height="[\d.]+"/, '')
    lockupReady = true
    buildTitles()
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
    // Every background image, decoded before the first frame.
    const urls = ['/brand/app-store/screens/01-today.png', '/brand/app-store/screens/02-swipe.png', ...imgs.map((i) => i[0])]
    await Promise.all(urls.map((u) => new Promise((ok) => { const im = new Image(); im.onload = ok; im.onerror = ok; im.src = u })))
    await document.fonts.load('100px Anton')
    await document.fonts.load('italic 500 54px Newsreader')
    await document.fonts.ready
  },

  shotAt(t) {
    return SHOTS.find((s) => t >= s.start && t < s.end) ?? SHOTS[SHOTS.length - 1]
  },

  seek(t) {
    clear(paint)
    clear(fx)
    for (const id of ['#mac-rig', '#web-rig', '#phone-rig', '#montage', '#logo']) $(id).classList.add('hidden')
    $('#gl').classList.add('hidden')
    bars(0)
    black(0)
    const shot = this.shotAt(t)
    shot.draw(t)
    drawTitles(t)
    flash(t, [[4.8, 0.2, 0.85], [12.0, 0.1, 0.5], [19.2, 0.12, 0.5], [22.8, 0.1, 0.35], [26.4, 0.16, 0.8], [31.2, 0.12, 0.5], [36.0, 0.12, 0.6], [38.4, 0.1, 0.7], [39.0, 0.08, 0.5], [39.6, 0.08, 0.5], [40.2, 0.08, 0.5], [40.8, 0.12, 0.6], [43.2, 0.22, 0.9]])
    if (sky) sky.gl.finish()
    return shot.name
  }
}
