/**
 * What the trailer paints on a 2D canvas over the sky: palms, birds, lens
 * flares, neon, fireworks, the highway and out-of-focus lights.
 *
 * Every painter takes the time it should draw and nothing else changes it, so a
 * frame can be drawn in any order. Coordinates are the stage's 1920 × 1080.
 */

/** A small seeded random, so the same seed gives the same world every run. */
export function rng(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

const TAU = Math.PI * 2
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)

/* ------------------------------------------------------------------ Palms */

/** One palm's shape, fixed by its seed: frond angles, lengths and droop. */
export function makePalm(seed, fronds = 15) {
  const r = rng(seed)
  const list = []
  for (let i = 0; i < fronds; i++) {
    const side = i % 2 === 0 ? -1 : 1
    const spread = (i / (fronds - 1)) * 2 - 1
    list.push({
      angle: -Math.PI / 2 + spread * 2.55 + (r() - 0.5) * 0.25,
      length: 0.36 + r() * 0.14,
      droop: 0.55 + r() * 0.55,
      phase: r() * TAU,
      side
    })
  }
  return { fronds: list, bend: (r() - 0.5) * 0.5, rings: 18 + Math.floor(r() * 8) }
}

/**
 * A palm in silhouette. (x, y) is where the trunk meets the ground, h its
 * height, lean the trunk's curve (negative leans left), sway the wind.
 */
export function palm(ctx, shape, { x, y, h, lean = 0.25, t = 0, wind = 1, color = '#0a0710', alpha = 1 }) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.strokeStyle = color
  const sway = Math.sin(t * 0.9 + shape.bend * 4) * 0.018 * wind
  const top = { x: x + lean * h * 0.55 + sway * h, y: y - h }
  const ctrl = { x: x + lean * h * 0.05, y: y - h * 0.55 }
  const at = (u) => {
    const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u
    return { x: a * x + b * ctrl.x + c * top.x, y: a * y + b * ctrl.y + c * top.y }
  }
  // Trunk: a tapered band with the rings of old fronds along its edge.
  const left = [], right = []
  const N = 60
  for (let i = 0; i <= N; i++) {
    const u = i / N
    const p = at(u)
    const q = at(Math.min(1, u + 0.01))
    const dx = q.x - p.x, dy = q.y - p.y
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len, ny = dx / len
    const ring = 1 + 0.12 * Math.pow(Math.abs(Math.sin(u * shape.rings * Math.PI)), 6)
    const w = h * (0.034 - 0.016 * u) * ring * (u < 0.06 ? 1 + (0.06 - u) * 6 : 1)
    left.push([p.x + nx * w, p.y + ny * w])
    right.push([p.x - nx * w, p.y - ny * w])
  }
  ctx.beginPath()
  ctx.moveTo(left[0][0], left[0][1])
  for (const p of left) ctx.lineTo(p[0], p[1])
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1])
  ctx.closePath()
  ctx.fill()

  // Fronds: a drooping spine with leaflets either side, each moving in the wind.
  ctx.lineCap = 'round'
  for (const f of shape.fronds) {
    const a = f.angle + Math.sin(t * 1.3 + f.phase) * 0.06 * wind + sway * 2
    const L = f.length * h
    const ex = top.x + Math.cos(a) * L
    const ey = top.y + Math.sin(a) * L * 0.55 + L * 0.45 * f.droop
    const cx = top.x + Math.cos(a) * L * 0.55
    const cy = top.y + Math.sin(a) * L * 0.55 - L * 0.12
    const pt = (u) => {
      const A = (1 - u) * (1 - u), B = 2 * (1 - u) * u, C = u * u
      return [A * top.x + B * cx + C * ex, A * top.y + B * cy + C * ey]
    }
    ctx.lineWidth = Math.max(1, h * 0.006)
    ctx.beginPath()
    ctx.moveTo(top.x, top.y)
    ctx.quadraticCurveTo(cx, cy, ex, ey)
    ctx.stroke()
    const leaves = 34
    for (let k = 2; k < leaves; k++) {
      const u = k / leaves
      const [px, py] = pt(u)
      const [qx, qy] = pt(Math.min(1, u + 0.02))
      const dir = Math.atan2(qy - py, qx - px)
      const ll = L * 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - u * 0.35)
      const flutter = Math.sin(t * 6 + k * 0.7 + f.phase) * 0.06 * wind
      ctx.lineWidth = Math.max(0.8, h * 0.0042 * (1 - u * 0.5))
      for (const s of [-1, 1]) {
        const la = dir + s * (0.55 + 0.25 * u) + 0.5 + flutter
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.quadraticCurveTo(
          px + Math.cos(la - s * 0.2) * ll * 0.5,
          py + Math.sin(la - s * 0.2) * ll * 0.5,
          px + Math.cos(la) * ll,
          py + Math.sin(la) * ll + ll * 0.35
        )
        ctx.stroke()
      }
    }
  }
  // Coconuts.
  for (let i = 0; i < 4; i++) {
    ctx.beginPath()
    ctx.arc(top.x + (i - 1.5) * h * 0.014, top.y + h * 0.018 + (i % 2) * h * 0.008, h * 0.011, 0, TAU)
    ctx.fill()
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ Birds */

export function birds(ctx, t, { count = 5, seed = 3, from = [-80, 300], to = [2000, 180], dur = 9, size = 14, color = '#1a1018', alpha = 0.85 }) {
  const r = rng(seed)
  ctx.save()
  ctx.strokeStyle = color
  ctx.globalAlpha = alpha
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (let i = 0; i < count; i++) {
    const off = { x: (r() - 0.5) * 220, y: (r() - 0.5) * 90 }
    const lag = r() * 1.6
    const s = size * (0.6 + r() * 0.6)
    const u = (t - lag) / dur
    if (u < 0 || u > 1) continue
    const x = from[0] + (to[0] - from[0]) * u + off.x
    const y = from[1] + (to[1] - from[1]) * u + off.y + Math.sin(u * 7 + i) * 8
    const flap = Math.sin((t + i * 0.37) * 9)
    ctx.lineWidth = Math.max(1, s * 0.14)
    ctx.beginPath()
    ctx.moveTo(x - s, y - flap * s * 0.45)
    ctx.quadraticCurveTo(x - s * 0.45, y - s * 0.25 - flap * s * 0.2, x, y)
    ctx.quadraticCurveTo(x + s * 0.45, y - s * 0.25 - flap * s * 0.2, x + s, y - flap * s * 0.45)
    ctx.stroke()
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ Light */

/** Glow, ghosts and an anamorphic streak from a bright source at (sx, sy). */
export function flare(ctx, sx, sy, k = 1, { streak = 1, ghosts = 1, warm = [255, 170, 90] } = {}) {
  if (k <= 0) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const [wr, wg, wb] = warm
  // Bloom.
  let g = ctx.createRadialGradient(sx, sy, 0, sx, sy, 520)
  g.addColorStop(0, `rgba(255,236,200,${0.55 * k})`)
  g.addColorStop(0.12, `rgba(${wr},${wg},${wb},${0.28 * k})`)
  g.addColorStop(0.45, `rgba(${wr},${wg * 0.7},${wb * 0.6},${0.07 * k})`)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(sx - 520, sy - 520, 1040, 1040)
  // The streak: a thin, wide line of light through the source.
  if (streak > 0) {
    ctx.save()
    ctx.translate(sx, sy)
    ctx.scale(1, 0.012)
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1500)
    g.addColorStop(0, `rgba(255,230,210,${0.7 * k * streak})`)
    g.addColorStop(0.25, `rgba(255,150,120,${0.22 * k * streak})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(-1500, -1500, 3000, 3000)
    ctx.restore()
  }
  // Ghosts along the line through the frame's center.
  if (ghosts > 0) {
    const cx = 960, cy = 540
    const list = [
      [0.42, 26, [255, 160, 90], 0.10],
      [0.7, 60, [120, 200, 255], 0.05],
      [1.25, 18, [255, 120, 160], 0.12],
      [1.55, 110, [255, 190, 120], 0.035],
      [1.9, 40, [160, 255, 200], 0.06]
    ]
    for (const [f, rad, c, a] of list) {
      const x = sx + (cx - sx) * f * 2, y = sy + (cy - sy) * f * 2
      g = ctx.createRadialGradient(x, y, rad * 0.55, x, y, rad)
      g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a * k * ghosts * 0.6})`)
      g.addColorStop(0.85, `rgba(${c[0]},${c[1]},${c[2]},${a * k * ghosts})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, rad, 0, TAU)
      ctx.fill()
    }
  }
  ctx.restore()
}

/** Out-of-focus lights drifting slowly: the background of a close-up. */
export function bokeh(ctx, t, { seed = 11, count = 26, colors = [[255, 150, 90]], alpha = 0.5, size = [40, 160], area = [0, 0, 1920, 1080], drift = 12 }) {
  const r = rng(seed)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < count; i++) {
    const x = area[0] + r() * area[2] + Math.sin(t * 0.3 + i) * drift
    const y = area[1] + r() * area[3] + Math.cos(t * 0.23 + i * 1.7) * drift * 0.6
    const rad = size[0] + r() * (size[1] - size[0])
    const c = colors[Math.floor(r() * colors.length)]
    const a = alpha * (0.35 + r() * 0.65) * (0.85 + 0.15 * Math.sin(t * 1.1 + i * 2.3))
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a * 0.55})`)
    g.addColorStop(0.82, `rgba(${c[0]},${c[1]},${c[2]},${a * 0.7})`)
    g.addColorStop(0.93, `rgba(${c[0]},${c[1]},${c[2]},${a})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, rad, 0, TAU)
    ctx.fill()
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ Neon */

/**
 * A neon sign: the text drawn as glass tube, a hot core and two halos. `on`
 * is 0..1 for a sign warming up or flickering.
 */
export function neon(ctx, text, x, y, { size = 80, color = [255, 60, 170], font = '700 {s}px "Inter Display", Inter, sans-serif', on = 1, align = 'center', tube = 0.07, flipY = false } = {}) {
  if (on <= 0) return
  ctx.save()
  ctx.font = font.replace('{s}', size)
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (flipY) {
    ctx.translate(0, y * 2)
    ctx.scale(1, -1)
  }
  const [r, g, b] = color
  ctx.globalCompositeOperation = 'lighter'
  const lw = size * tube
  const passes = [
    [size * 0.9, 0.35, lw * 2.4],
    [size * 0.35, 0.55, lw * 1.6],
    [size * 0.12, 0.9, lw]
  ]
  for (const [blur, a, w] of passes) {
    ctx.shadowColor = `rgba(${r},${g},${b},${a * on})`
    ctx.shadowBlur = blur
    ctx.strokeStyle = `rgba(${r},${g},${b},${0.5 * a * on})`
    ctx.lineWidth = w
    ctx.strokeText(text, x, y)
  }
  ctx.shadowBlur = 0
  ctx.strokeStyle = `rgba(${Math.min(255, r + 140)},${Math.min(255, g + 140)},${Math.min(255, b + 140)},${0.95 * on})`
  ctx.lineWidth = lw * 0.45
  ctx.strokeText(text, x, y)
  ctx.restore()
}

/* ------------------------------------------------------------------ Fireworks */

export function makeFireworks(seed, bursts) {
  const r = rng(seed)
  return bursts.map((b) => {
    const n = b.count ?? 150
    const parts = []
    for (let i = 0; i < n; i++) {
      const a = r() * TAU
      const sp = (0.75 + r() * 0.35) * (b.ring ? 1 : Math.sqrt(r()))
      parts.push({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, tw: r() * TAU, life: 0.75 + r() * 0.4 })
    }
    return { ...b, parts }
  })
}

/**
 * Bursts over a skyline. Each has a launch time, a peak (x, y), a radius and a
 * color; the shell climbs for `rise` seconds, then breaks into trails that fall.
 */
export function fireworks(ctx, t, list, { mirror = null, alpha = 1 } = {}) {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (const b of list) {
    const rise = b.rise ?? 0.9
    const age = t - b.at
    if (age < 0 || age > rise + 2.6) continue
    const [cr, cg, cb] = b.color
    const draw = (sy) => {
      if (age < rise) {
        // The shell going up, a short spark trail behind it.
        const u = age / rise
        const e = 1 - Math.pow(1 - u, 2.2)
        const x = b.x + Math.sin(u * 3) * 6
        const y = b.ground + (b.y - b.ground) * e
        const y0 = b.ground + (b.y - b.ground) * Math.max(0, e - 0.08)
        const g = ctx.createLinearGradient(x, sy(y0), x, sy(y))
        g.addColorStop(0, 'rgba(255,200,140,0)')
        g.addColorStop(1, `rgba(255,220,180,${0.9 * alpha})`)
        ctx.strokeStyle = g
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.moveTo(x, sy(y0))
        ctx.lineTo(x, sy(y))
        ctx.stroke()
        return
      }
      const a = age - rise
      // The flash of the break.
      if (a < 0.25) {
        const fl = (1 - a / 0.25) * alpha
        const g = ctx.createRadialGradient(b.x, sy(b.y), 0, b.x, sy(b.y), b.r * 0.9)
        g.addColorStop(0, `rgba(255,240,220,${0.55 * fl})`)
        g.addColorStop(0.3, `rgba(${cr},${cg},${cb},${0.25 * fl})`)
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(b.x - b.r, sy(b.y) - b.r, b.r * 2, b.r * 2)
      }
      for (const p of b.parts) {
        const life = a / (2.2 * p.life)
        if (life > 1) continue
        const travel = (1 - Math.exp(-a * 2.6)) / 2.6 * 2.6
        const fall = 0.5 * 60 * a * a
        const x = b.x + p.vx * b.r * travel
        const y = b.y + p.vy * b.r * travel + fall
        const a0 = Math.max(0, a - 0.12)
        const t0 = (1 - Math.exp(-a0 * 2.6))
        const x0 = b.x + p.vx * b.r * t0
        const y0 = b.y + p.vy * b.r * t0 + 0.5 * 60 * a0 * a0
        const fade = Math.pow(1 - life, 1.6) * alpha
        const tw = life > 0.55 ? 0.5 + 0.5 * Math.sin(a * 40 + p.tw) : 1
        const hot = Math.max(0, 1 - a * 2.5)
        ctx.strokeStyle = `rgba(${Math.min(255, cr + hot * 120)},${Math.min(255, cg + hot * 120)},${Math.min(255, cb + hot * 120)},${fade * tw})`
        ctx.lineWidth = 2.4 * (1 - life * 0.5)
        ctx.beginPath()
        ctx.moveTo(x0, sy(y0))
        ctx.lineTo(x, sy(y))
        ctx.stroke()
      }
    }
    draw((y) => y)
    if (mirror !== null) {
      ctx.save()
      ctx.globalAlpha = 0.35
      draw((y) => mirror + (mirror - y) * 0.9)
      ctx.restore()
    }
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ Highway */

/**
 * A night drive along a causeway over the bay, as long exposure. We drive in
 * the right lane; tail lights stream away ahead, headlights come down the left,
 * sodium lamps and palms go past. Units are meters; z is distance ahead.
 */
export function makeTraffic(seed) {
  const r = rng(seed)
  const cars = []
  for (let i = 0; i < 90; i++) {
    const away = r() < 0.5
    cars.push({
      away,
      lane: away ? (r() < 0.5 ? 0 : 3.6) : (r() < 0.5 ? -4.6 : -8.2),
      z0: 12 + r() * 700,
      speed: away ? 26 + r() * 16 : 24 + r() * 14,
      w: 1.5 + r() * 0.2
    })
  }
  return { cars }
}

const LOOP = 720
const wrap = (z) => ((z % LOOP) + LOOP) % LOOP

export function highway(ctx, t, traffic, { horizon = 560, vx = 960, speed = 30, f = 1150, camH = 1.3, shake = 0, exposure = 0.6, palms = null }) {
  const proj = (X, Y, Z) => ({ x: vx + (X / Z) * f, y: horizon + ((camH - Y) / Z) * f, s: f / Z })
  const camZ = t * speed
  const R = 5.6, M = -2.4, L = -10.2 // right edge, median, left edge
  ctx.save()
  ctx.translate(Math.sin(t * 13) * shake, Math.cos(t * 17) * shake * 0.6)

  // The deck, wet asphalt, a touch of the city's glow in it.
  const near = 1.0, far = 1400
  const deck = [proj(L - 0.6, 0, near), proj(R + 0.6, 0, near), proj(R + 0.6, 0, far), proj(L - 0.6, 0, far)]
  const g = ctx.createLinearGradient(0, horizon, 0, 1080)
  g.addColorStop(0, 'rgb(44,18,40)')
  g.addColorStop(0.08, 'rgb(20,11,22)')
  g.addColorStop(1, 'rgb(7,6,10)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(deck[0].x, deck[0].y)
  for (const p of deck.slice(1)) ctx.lineTo(p.x, p.y)
  ctx.closePath()
  ctx.fill()

  // Painted lines: solid edges, dashed lanes.
  const line = (X, from, to, w, col) => {
    const a = proj(X, 0, from), b = proj(X, 0, to)
    ctx.strokeStyle = col
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'lighter'
  for (const X of [R - 0.3, M + 0.4, M - 0.4, L + 0.3]) line(X, 1.2, far, 2, 'rgba(255,230,200,0.22)')
  for (const X of [1.8, -6.4]) {
    for (let k = 0; k < 70; k++) {
      const z = wrap(k * 12 - camZ) + 1.5
      if (z < 3) continue
      const a = proj(X, 0, z), b = proj(X, 0, z + 3.5)
      ctx.strokeStyle = 'rgba(255,230,200,0.3)'
      ctx.lineWidth = Math.max(0.6, a.s * 0.13)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
  }

  // Sodium lamps over both edges, with the pools of light they leave on the road.
  for (let k = 0; k < 26; k++) {
    const z = wrap(k * 28 - camZ) + 2
    for (const side of [R + 0.7, L - 0.7]) {
      const inward = side > 0 ? -1 : 1
      const base = proj(side, 0, z), top = proj(side, 10, z), arm = proj(side + inward * 2.6, 9.8, z)
      ctx.globalCompositeOperation = 'source-over'
      ctx.strokeStyle = `rgba(24,16,26,${Math.min(1, 60 / z)})`
      ctx.lineWidth = Math.max(0.6, base.s * 0.2)
      ctx.beginPath()
      ctx.moveTo(base.x, base.y)
      ctx.lineTo(top.x, top.y)
      ctx.lineTo(arm.x, arm.y)
      ctx.stroke()
      ctx.globalCompositeOperation = 'lighter'
      const a = Math.min(1, 200 / z) * clamp01((z - 4) / 14)
      if (a <= 0) continue
      const rad = Math.min(36, Math.max(2, arm.s * 2.8))
      let lg = ctx.createRadialGradient(arm.x, arm.y, 0, arm.x, arm.y, rad * 4)
      lg.addColorStop(0, `rgba(255,226,180,${a})`)
      lg.addColorStop(0.1, `rgba(255,160,70,${0.55 * a})`)
      lg.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = lg
      ctx.fillRect(arm.x - rad * 4, arm.y - rad * 4, rad * 8, rad * 8)
      // The pool on the wet road below.
      const pool = proj(side + inward * 3.2, 0, z)
      ctx.save()
      ctx.translate(pool.x, pool.y)
      ctx.scale(1, 0.28)
      const pr = Math.max(4, pool.s * 7)
      lg = ctx.createRadialGradient(0, 0, 0, 0, 0, pr)
      lg.addColorStop(0, `rgba(255,140,60,${0.16 * a})`)
      lg.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = lg
      ctx.fillRect(-pr, -pr, pr * 2, pr * 2)
      ctx.restore()
      // Its reflection: a long smear down the wet road.
      const r0 = proj(side + inward * 2.6, 0, z), r1 = proj(side + inward * 2.6, -9.8, z)
      const sg = ctx.createLinearGradient(0, r0.y, 0, r1.y)
      sg.addColorStop(0, `rgba(255,170,80,${0.0})`)
      sg.addColorStop(0.15, `rgba(255,170,80,${0.22 * a})`)
      sg.addColorStop(1, 'rgba(255,120,40,0)')
      ctx.fillStyle = sg
      const sw = Math.min(10, Math.max(1, r0.s * 0.35))
      ctx.fillRect(r0.x - sw / 2, r0.y, sw, r1.y - r0.y)
    }
  }

  // Reflectors along the barriers.
  for (let k = 0; k < 90; k++) {
    const z = wrap(k * 8 - camZ) + 1.5
    for (const [X, col] of [[R + 0.5, '255,170,60'], [M, '255,255,255'], [L - 0.5, '255,170,60']]) {
      const p = proj(X, 0.6, z)
      const a = Math.min(1, 80 / z) * clamp01((z - 3) / 6)
      if (a <= 0) continue
      ctx.fillStyle = `rgba(${col},${0.8 * a})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, Math.min(5, Math.max(0.7, p.s * 0.07)), 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Light trails: where each car's lamps have been over the exposure, in the road's frame.
  // Drawn three times: sharp, as a soft glow, and smeared in the wet road below.
  const NEAR = 5
  const trails = (c, { wMul = 1, aMul = 1, mirror = false, cap = 12 } = {}) => {
    c.globalCompositeOperation = 'lighter'
    const quad = (X, Y, z0, z1, w, rgb, alpha) => {
      if (Math.max(z0, z1) < NEAR) return
      z0 = Math.max(NEAR, z0)
      z1 = Math.max(NEAR, z1)
      const yy = mirror ? -Y * 1.6 : Y
      const a = proj(X, yy, z0), b = proj(X, yy, z1)
      const wa = Math.min(cap, Math.max(0.6, a.s * w * wMul)), wb = Math.min(cap, Math.max(0.4, b.s * w * wMul))
      const gr = c.createLinearGradient(a.x, a.y, b.x, b.y)
      gr.addColorStop(0, `rgba(${rgb},${alpha * aMul})`)
      gr.addColorStop(1, `rgba(${rgb},${alpha * aMul * 0.08})`)
      c.fillStyle = gr
      c.beginPath()
      c.moveTo(a.x, a.y - wa)
      c.lineTo(b.x, b.y - wb)
      c.lineTo(b.x, b.y + wb)
      c.lineTo(a.x, a.y + wa)
      c.closePath()
      c.fill()
    }
    for (const car of traffic.cars) {
      let zNow, zOld
      if (car.away) {
        zNow = wrap(car.z0 + (car.speed - speed) * t)
        zOld = zNow - car.speed * exposure
      } else {
        zNow = wrap(car.z0 - (car.speed + speed) * t)
        zOld = zNow + car.speed * exposure
      }
      const rgb = car.away ? '255,40,48' : '255,238,214'
      const core = car.away ? '255,150,140' : '255,255,250'
      const fade = Math.min(1, 260 / Math.max(zNow, 1)) * clamp01((Math.max(zNow, zOld) - NEAR) / 10)
      for (const sx of [-0.5, 0.5]) {
        const X = car.lane + sx * car.w * 0.5
        const y = car.away ? 0.75 : 0.7
        quad(X, y, zNow, zOld, car.away ? 0.2 : 0.24, rgb, 0.3 * fade)
        quad(X, y, zNow, zOld, car.away ? 0.05 : 0.06, core, 0.95 * fade)
      }
    }
  }
  trails(ctx)
  soft(ctx, 10, (c) => trails(c, { wMul: 3, aMul: 0.9, cap: 30 }))
  soft(ctx, 14, (c) => trails(c, { wMul: 2.5, aMul: 0.45, mirror: true, cap: 26 }))

  // Palms beyond the barriers, rushing past.
  if (palms) {
    ctx.globalCompositeOperation = 'source-over'
    const list = []
    for (let k = 0; k < 18; k++) list.push({ k, z: wrap(k * 40 - camZ) + 3 })
    list.sort((a, b) => b.z - a.z)
    for (const { k, z } of list) {
      const X = k % 2 ? R + 4 + (k % 3) : L - 4 - (k % 3)
      const base = proj(X, 0, z)
      const h = (12 / z) * f
      if (h < 5 || z > 260) continue
      palm(ctx, palms[k % palms.length], { x: base.x, y: base.y, h, lean: X > 0 ? 0.1 : -0.1, t, wind: 0.6, color: '#06040a', alpha: clamp01((260 - z) / 140) })
    }
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ Focus */

let scratchA, scratchB

/**
 * Draws something out of focus. A canvas filter on every stroke of a palm
 * would blur a 4K canvas a thousand times; this draws once, small, blurs the
 * small copy, and lays it over the frame.
 */
export function soft(ctx, blur, draw, scale = 0.25) {
  const w = Math.round(1920 * scale), h = Math.round(1080 * scale)
  if (!scratchA || scratchA.width !== w) {
    scratchA = new OffscreenCanvas(w, h)
    scratchB = new OffscreenCanvas(w, h)
  }
  const a = scratchA.getContext('2d'), b = scratchB.getContext('2d')
  a.setTransform(1, 0, 0, 1, 0, 0)
  a.clearRect(0, 0, w, h)
  a.setTransform(scale, 0, 0, scale, 0, 0)
  draw(a)
  b.setTransform(1, 0, 0, 1, 0, 0)
  b.clearRect(0, 0, w, h)
  b.filter = `blur(${(blur * scale).toFixed(2)}px)`
  b.drawImage(scratchA, 0, 0)
  b.filter = 'none'
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(scratchB, 0, 0, 1920, 1080)
  ctx.restore()
}
