/**
 * Cue's window and its iPhone, rebuilt in the stage at film size.
 *
 * The Mac window follows the app's own styles (apps/desktop/src/renderer/src/
 * styles/app.css): the same tokens, title bar, day head, rows, checkboxes and
 * palette, so a frame of the trailer reads as a frame of the app. The iPhone is
 * the App Store screenshots, cut so a row can be swiped.
 *
 * A "day" is a list of rows, and a script of timed edits plays over it:
 * typing, checking, moving a row to tomorrow, opening the palette. `dayAt(t)`
 * replays the script to time t, so any frame can be asked for in any order.
 * Scratch, the page beside the days, gets the same treatment in `drawNotes`.
 * The web app is the same window inside a browser's frame (`webMarkup`).
 */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
const ease = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t) }
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3)

const CHECK = '<svg viewBox="0 0 16 16" fill="none"><path d="M4.2 8.4 6.8 11 11.8 5.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const CAL = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/></svg>'
const SEARCH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="7" cy="7" r="4.6"/><path d="m10.4 10.4 3.4 3.4" stroke-linecap="round"/></svg>'
const CHEV_L = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 5.5 8l4.5 4.5"/></svg>'
const CHEV_R = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>'
const LOCK = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 7V5.2a3 3 0 0 1 6 0V7h.4c.6 0 1.1.5 1.1 1.1v4.8c0 .6-.5 1.1-1.1 1.1H4.6c-.6 0-1.1-.5-1.1-1.1V8.1C3.5 7.5 4 7 4.6 7H5Zm1.4 0h3.2V5.2a1.6 1.6 0 0 0-3.2 0V7Z"/></svg>'
const RELOAD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12.8 8a4.8 4.8 0 1 1-1.4-3.4M12.8 2.8v2.6h-2.6"/></svg>'

/** The window's frame: title bar, page and palette. Rows are filled in per frame. */
export function macMarkup() {
  return `
  <div class="mac-body">
    <div class="tb">
      <div class="lights"><i></i><i></i><i></i></div>
      <div class="nav"><span>${CHEV_L}</span><span>${CHEV_R}</span></div>
      <div class="view-title">Today</div>
      <div class="tb-right">
        <div class="seg"><b class="on">Today</b><b>Week</b><b>Notes</b></div>
        <span class="icon">${SEARCH}</span>
        <span class="kbd">⌘K</span>
      </div>
    </div>
    <div class="page"><div class="column days">
      <section class="day today"><div class="day-head"><h1>Today</h1><span class="sub"></span></div><div class="rows"></div></section>
      <section class="day tomorrow"><div class="day-head"><h2>Tomorrow</h2><span class="sub"></span></div><div class="rows"></div></section>
    </div><div class="column notes">
      <div class="ntabs"><b class="on">Scratch</b><b>Books to read</b><b>Gift ideas</b><i>+</i></div>
      <div class="note-head"><h1>Scratch</h1><span class="note-actions"><span class="copy">Copy</span><span class="clear">Clear</span></span></div>
      <div class="rows note-rows"></div>
    </div></div>
    <div class="scrim"></div>
    <div class="palette">
      <div class="pal-input"><span class="pal-chev">${CHEV_R}</span><span class="pal-text"></span></div>
      <div class="pal-list"></div>
    </div>
    <div class="toast"></div>
  </div>
  <div class="mac-edge"></div>`
}

/* ------------------------------------------------------------------ The day */

/**
 * Replays a day's script to time t. Rows start as given; each step changes
 * them from its time on. Returns the rows to draw, plus where the caret is and
 * what the palette shows.
 */
export function dayAt(day, t) {
  const rows = day.today.map((r) => ({ ...r, shown: r.text.length }))
  const tomorrow = day.tomorrow.map((r) => ({ ...r, shown: r.text.length }))
  let caret = null
  let lastMove = -1e9
  let palette = null
  let toast = null
  let flight = null
  let selected = null
  for (const step of day.script) {
    if (t < step.at) break
    const row = step.id ? rows.find((r) => r.id === step.id) : null
    if (step.do === 'type') {
      // A new row typed out a character at a time; the caret rides at its end.
      const cps = step.cps ?? 24
      const n = Math.min(step.text.length, Math.floor((t - step.at) * cps))
      let r = rows.find((x) => x.id === step.row)
      if (!r) {
        r = { id: step.row, kind: step.kind ?? 'text', depth: step.depth ?? 0, text: step.text, shown: 0, born: step.at }
        const after = step.after ? rows.findIndex((x) => x.id === step.after) : rows.length - 1
        rows.splice(after + 1, 0, r)
      }
      r.shown = n
      caret = { id: r.id }
      lastMove = step.at + n / cps
    } else if (step.do === 'caret') {
      caret = { id: step.id }
      lastMove = step.at
    } else if (step.do === 'check' && row) {
      row.done = true
      row.checkedAt = step.at
    } else if (step.do === 'select' && row) {
      selected = { id: row.id, at: step.at }
      caret = null
    } else if (step.do === 'tomorrow' && row) {
      // The row lifts out of today and lands at the top of tomorrow.
      const dur = step.dur ?? 0.75
      const u = (t - step.at) / dur
      if (u < 1) {
        flight = { id: row.id, u, row: { ...row } }
      } else {
        rows.splice(rows.indexOf(row), 1)
        tomorrow.unshift({ ...row, landed: step.at + dur })
        if (selected?.id === row.id) selected = null
      }
      toast = { text: 'Moved to tomorrow', at: step.at + 0.1 }
    } else if (step.do === 'palette') {
      palette = { at: step.at, query: '', results: [], hi: 0 }
      caret = null
    } else if (step.do === 'query' && palette) {
      const cps = step.cps ?? 12
      const n = Math.min(step.text.length, Math.floor((t - step.at) * cps))
      palette.query = step.text.slice(0, n)
      palette.typedAt = step.at + n / cps
      palette.results = n >= (step.resultsAfter ?? step.text.length) ? step.results : step.partial ?? []
    } else if (step.do === 'pick' && palette) {
      palette.pickedAt = step.at
    } else if (step.do === 'close' && palette) {
      palette.closedAt = step.at
    } else if (step.do === 'move' && row) {
      // Moved to another day by the palette: the row folds away.
      const u = (t - step.at) / 0.4
      if (u >= 1) rows.splice(rows.indexOf(row), 1)
      else row.folding = u
      toast = { text: step.toast, at: step.at }
    } else if (step.do === 'toast') {
      toast = { text: step.text, at: step.at }
    }
  }
  return { rows, tomorrow, caret, lastMove, palette, toast, flight, selected }
}

function rowHtml(r, t, opts) {
  const text = esc(r.text.slice(0, r.shown))
  const isTodo = r.kind === 'todo'
  const isBullet = r.kind === 'bullet'
  let cls = `row k-${r.kind}`
  if (r.done) cls += ' done'
  let marker = ''
  if (isTodo) {
    const pop = r.checkedAt != null ? clamp01((t - r.checkedAt) / 0.18) : 1
    const s = r.done ? 0.82 + 0.18 * easeOut(pop) + 0.1 * Math.sin(Math.PI * pop) : 1
    marker = `<span class="marker"><span class="checkbox" style="transform:scale(${s.toFixed(3)})">${r.done ? CHECK : ''}</span></span>`
  } else if (isBullet) {
    marker = '<span class="marker"><span class="dot"></span></span>'
  } else {
    marker = '<span class="marker"></span>'
  }
  // The strike draws across a done row from left to right.
  let strike = ''
  if (r.done) {
    const u = r.checkedAt != null ? easeOut((t - r.checkedAt - 0.05) / 0.32) : 1
    strike = `<span class="strike" style="width:${(u * 100).toFixed(2)}%"></span>`
  }
  const caretHtml = opts.caret ? `<span class="caret" style="opacity:${opts.caret}"></span>` : ''
  const style = [`--depth:${r.depth ?? 0}`]
  if (opts.lift != null) style.push(`transform:translate(${opts.lift.x}px,${opts.lift.y}px) scale(${opts.lift.s})`, 'position:relative', 'z-index:3')
  if (opts.opacity != null) style.push(`opacity:${opts.opacity}`)
  if (opts.height != null) style.push(`height:${opts.height}px`, 'overflow:hidden')
  return `<div class="${cls}${opts.selected ? ' selected' : ''}${opts.lift ? ' lifted' : ''}" style="${style.join(';')}">${marker}<span class="text"><span class="ink">${text}${strike}</span>${caretHtml}</span></div>`
}

const ROW_H = 30
/** From the bottom of today's rows to the top of tomorrow's: padding, rule, padding, head. */
const DAY_GAP = 6 + 14 + 1 + 22 + 26 + 10

/** Which page the window shows, in its title and the Today / Week / Notes switch. */
function showView(el, view) {
  el.dataset.view = view
  el.querySelectorAll('.seg b').forEach((b, i) => b.classList.toggle('on', i === (view === 'notes' ? 2 : 0)))
}

/** Draws a day into a window at time t. */
export function drawMac(el, day, t, { theme = 'light', zoom = 1 } = {}) {
  const s = dayAt(day, t)
  el.dataset.theme = theme
  el.style.zoom = zoom
  showView(el, 'days')
  el.querySelector('.today .sub').textContent = day.date
  el.querySelector('.tomorrow .sub').textContent = day.next
  el.querySelector('.view-title').textContent = day.title ?? 'Today'

  // The caret holds still while typing and blinks once the typing stops.
  const idle = t - s.lastMove
  const blink = idle < 0.5 ? 1 : (Math.floor((idle - 0.5) / 0.55) % 2 === 0 ? 0 : 1)

  const today = []
  const n = s.rows.length
  let spacer = 0
  for (const [i, r] of s.rows.entries()) {
    const o = {}
    if (s.caret?.id === r.id) o.caret = blink
    if (s.selected?.id === r.id) o.selected = true
    if (r.folding != null) { o.height = ROW_H * (1 - ease(r.folding)); o.opacity = 1 - ease(r.folding * 1.6) }
    if (s.flight?.id === r.id) {
      // Lifts, then flies down to the top of tomorrow while the slot it leaves
      // closes and tomorrow opens a slot for it.
      const u = s.flight.u
      const lift = easeOut(u / 0.3)
      const fly = ease((u - 0.15) / 0.85)
      const closed = ease((u - 0.2) / 0.6)
      spacer = ease((u - 0.3) / 0.7)
      const dy = (n - i) * ROW_H + DAY_GAP - ROW_H * closed
      o.selected = true
      o.lift = { x: 8 * lift * (1 - fly), y: -5 * lift * (1 - fly) + fly * dy, s: 1 + 0.05 * lift * (1 - fly) }
      o.height = ROW_H * (1 - closed)
    }
    today.push(rowHtml(r, t, o))
  }
  el.querySelector('.today .rows').innerHTML = today.join('')
  const tom = s.tomorrow.map((r) => {
    const o = {}
    if (r.landed != null && t - r.landed < 0.6) o.selected = true
    return rowHtml(r, t, o)
  })
  if (s.flight) tom.unshift(`<div style="height:${(ROW_H * spacer).toFixed(2)}px"></div>`)
  el.querySelector('.tomorrow .rows').innerHTML = tom.join('')

  // The palette.
  const pal = el.querySelector('.palette')
  const scrim = el.querySelector('.scrim')
  if (s.palette) {
    const open = easeOut((t - s.palette.at) / 0.16)
    const close = s.palette.closedAt != null ? clamp01((t - s.palette.closedAt) / 0.14) : 0
    const k = open * (1 - close)
    pal.style.opacity = k
    pal.style.transform = `translateX(-50%) scale(${0.97 + 0.03 * k})`
    scrim.style.opacity = k
    const pblink = t - (s.palette.typedAt ?? s.palette.at) < 0.5 ? 1 : (Math.floor((t - (s.palette.typedAt ?? s.palette.at) - 0.5) / 0.55) % 2 === 0 ? 0 : 1)
    pal.querySelector('.pal-text').innerHTML = `${esc(s.palette.query)}<span class="caret" style="opacity:${pblink}"></span>`
    const picked = s.palette.pickedAt != null && t >= s.palette.pickedAt
    pal.querySelector('.pal-list').innerHTML = s.palette.results.map((r, i) => `
      <div class="pal-item${i === 0 ? ' hi' : ''}${picked && i === 0 ? ' picked' : ''}">
        <span class="pal-icon">${r.icon === 'search' ? SEARCH : CAL}</span>
        <span class="pal-label">${r.label}</span>
        <span class="pal-hint">${r.hint ?? ''}</span>
      </div>`).join('')
    pal.classList.toggle('has-results', s.palette.results.length > 0)
  } else {
    pal.style.opacity = 0
    scrim.style.opacity = 0
  }

  // The toast, bottom center, for a moment.
  const toast = el.querySelector('.toast')
  if (s.toast) {
    const a = t - s.toast.at
    const k = easeOut(a / 0.2) * (1 - ease((a - 1.6) / 0.3))
    toast.textContent = s.toast.text
    toast.style.opacity = Math.max(0, k)
    toast.style.transform = `translateX(-50%) translateY(${(1 - easeOut(a / 0.2)) * 10}px)`
  } else {
    toast.style.opacity = 0
  }
  return s
}

/* ------------------------------------------------------------------ Scratch */

/**
 * Scratch at time t: lines pasted in, a line typed, then Clear. The script is
 * `{ at, do: 'paste', lines }`, `{ at, do: 'type', text, cps }`, `{ at, do: 'clear' }`.
 */
export function drawNotes(el, note, t, { theme = 'light', zoom = 1 } = {}) {
  el.dataset.theme = theme
  el.style.zoom = zoom
  showView(el, 'notes')
  el.querySelector('.view-title').textContent = 'Notes'
  let rows = []
  let caret = 'end'
  let lastMove = note.at
  let clearing = null
  let pressed = null
  for (const step of note.script) {
    if (t < step.at) break
    if (step.do === 'paste') {
      rows.push(...step.lines.map((text, i) => ({ id: `p${rows.length + i}`, kind: 'text', text, shown: text.length, pastedAt: step.at })))
      lastMove = step.at
    } else if (step.do === 'type') {
      const cps = step.cps ?? 24
      const n = Math.min(step.text.length, Math.floor((t - step.at) * cps))
      rows.push({ id: `t${rows.length}`, kind: 'text', text: step.text, shown: n })
      lastMove = step.at + n / cps
    } else if (step.do === 'clear') {
      pressed = step.at
      const u = (t - step.at) / 0.3
      if (u >= 1) { rows = []; lastMove = step.at + 0.3 } else clearing = u
    }
  }
  const idle = t - lastMove
  const blink = idle < 0.5 ? 1 : (Math.floor((idle - 0.5) / 0.55) % 2 === 0 ? 0 : 1)
  const html = rows.map((r, i) => {
    const o = {}
    // A paste lands selected for a moment, the way the app shows it.
    if (r.pastedAt != null && t - r.pastedAt < 0.4) o.selected = true
    if (clearing != null) o.opacity = 1 - ease(clearing)
    if (caret === 'end' && i === rows.length - 1 && clearing == null) o.caret = blink
    return rowHtml(r, t, o)
  })
  if (!rows.length) html.push(rowHtml({ id: 'empty', kind: 'text', text: '', shown: 0 }, t, { caret: blink }))
  el.querySelector('.note-rows').innerHTML = html.join('')
  el.querySelector('.note-actions .clear').classList.toggle('pressed', pressed != null && t - pressed < 0.25)
  for (const sel of ['.palette', '.scrim', '.toast']) el.querySelector(sel).style.opacity = 0
}

/* ------------------------------------------------------------------ The web */

/** The same window in a browser: a toolbar with the address, then the app. */
export function webMarkup(address) {
  return `
  <div class="web-chrome">
    <div class="lights"><i></i><i></i><i></i></div>
    <div class="nav"><span>${CHEV_L}</span><span>${CHEV_R}</span></div>
    <div class="addr"><span class="lock">${LOCK}</span>${esc(address)}<span class="reload">${RELOAD}</span></div>
    <div class="web-pad"></div>
  </div>
  <div class="web-app">${macMarkup()}</div>`
}

/* ------------------------------------------------------------------ iPhone */

/**
 * The iPhone, from the App Store screenshots (1320 × 2868). The swipe moves one
 * row of 01-today left over the black "to tomorrow" action that 02-swipe shows,
 * then closes the gap where it was.
 */
export const PHONE_SHOT = { w: 1320, h: 2868, row: { top: 1690, bottom: 1786 }, action: 229 }

export function phoneMarkup(base) {
  const src = `${base}/brand/app-store/screens/01-today.png`
  const act = `${base}/brand/app-store/screens/02-swipe.png`
  return `
  <div class="ph-screen">
    <div class="ph-full" style="background-image:url(${src})"></div>
    <div class="ph-below" style="background-image:url(${src})"></div>
    <div class="ph-action" style="background-image:url(${act})"></div>
    <div class="ph-row" style="background-image:url(${src})"></div>
    <div class="ph-island"></div>
  </div>`
}

/** Positions the swipe at progress u (0 rest, 1 swiped) and the close at c (0..1). */
export function drawPhone(el, { swipe = 0, close = 0, width = 380 }) {
  const k = width / PHONE_SHOT.w
  const H = PHONE_SHOT.h * k
  const top = PHONE_SHOT.row.top * k
  const bottom = PHONE_SHOT.row.bottom * k
  const rowH = bottom - top
  el.style.setProperty('--pw', `${width}px`)
  el.style.setProperty('--ph', `${H}px`)
  const full = el.querySelector('.ph-full')
  const below = el.querySelector('.ph-below')
  const action = el.querySelector('.ph-action')
  const row = el.querySelector('.ph-row')
  const bg = `${width}px ${H}px`
  for (const n of [full, below, action, row]) n.style.backgroundSize = bg
  // Above the row: the screenshot as is.
  full.style.cssText += `;top:0;height:${top}px;background-position:0 0`
  // The row, sliding left.
  const dx = -PHONE_SHOT.action * k * swipe
  row.style.cssText += `;top:${top}px;height:${rowH * (1 - close)}px;background-position:${dx}px ${-top}px;opacity:${1 - close}`
  // The action under it, revealed from the right.
  action.style.cssText += `;top:${top}px;height:${rowH * (1 - close)}px;background-position:0 ${-top}px;clip-path:inset(0 0 0 ${width + dx}px);opacity:${1 - close}`
  // Everything below, closing the gap once the row has gone.
  below.style.cssText += `;top:${top + rowH * (1 - close)}px;height:${H - bottom}px;background-position:0 ${-bottom}px`
}
