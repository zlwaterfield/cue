/**
 * The trailer's score: an original synthwave cue at 100 BPM, synthesized in an
 * OfflineAudioContext so every hit lands on its frame. No samples, nothing licensed.
 *
 * A minor, Am F C G, one chord a bar (2.4 s). The cuts and captions in film.js sit
 * on the same grid, so the arrangement below reads like the edit.
 */

const RATE = 48000
const BEAT = 0.6
const BAR = 2.4
const DURATION = 46.4

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12)

const CHORDS = {
  Am: { root: 45, pad: [57, 60, 64, 69], arp: [69, 72, 76, 81, 76, 72] },
  F: { root: 41, pad: [57, 60, 65, 69], arp: [69, 72, 77, 81, 77, 72] },
  C: { root: 48, pad: [55, 60, 64, 67], arp: [67, 72, 76, 79, 76, 72] },
  G: { root: 43, pad: [55, 59, 62, 67], arp: [67, 71, 74, 79, 74, 71] }
}
const PROG = ['Am', 'F', 'C', 'G']
// The end card resolves up instead of going round again.
const chordAt = (bar) => (bar >= 16 ? ['Am', 'F', 'C', 'C'][Math.min(3, bar - 16)] : PROG[bar % 4])

// The hook, in beats from the bar: [start, length, midi].
const HOOK = [
  [[0, 1, 76], [1, 0.5, 74], [1.5, 0.5, 76], [2, 1, 79], [3, 1, 76]],
  [[0, 1.5, 77], [1.5, 0.5, 76], [2, 2, 72]],
  [[0, 1, 76], [1, 0.5, 74], [1.5, 0.5, 76], [2, 1, 79], [3, 1, 84]],
  [[0, 1.5, 83], [1.5, 0.5, 81], [2, 2, 79]]
]

function rng(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 100000) / 100000
  }
}

export async function renderScore() {
  const ctx = new OfflineAudioContext(2, Math.round(DURATION * RATE), RATE)
  const rnd = rng(9)

  /* ---------------------------------------------------------------- Buses */

  const gain = (v, dest) => {
    const g = ctx.createGain()
    g.gain.value = v
    if (dest) g.connect(dest)
    return g
  }
  const filter = (type, f, q, dest) => {
    const b = ctx.createBiquadFilter()
    b.type = type
    b.frequency.value = f
    b.Q.value = q
    if (dest) b.connect(dest)
    return b
  }
  const panner = (p, dest) => {
    const n = ctx.createStereoPanner()
    n.pan.value = p
    if (dest) n.connect(dest)
    return n
  }

  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.knee.value = 10
  comp.ratio.value = 3
  comp.attack.value = 0.005
  comp.release.value = 0.2
  comp.connect(ctx.destination)
  // Voiced for phone speakers: less sub, more of the middle and the top.
  const eq = [
    filter('highpass', 30, 0.7),
    filter('lowshelf', 110, 0, null),
    filter('peaking', 2600, 0.8, null),
    filter('highshelf', 5500, 0, null)
  ]
  eq[1].gain.value = -4
  eq[2].gain.value = 3
  eq[3].gain.value = 5
  eq.reduce((a, b) => (a.connect(b), b)).connect(comp)
  const master = gain(1, eq[0])

  const drums = gain(0.9, master)
  const music = gain(1, master) // ducked under the kick
  const fxBus = gain(1, master)

  // A big, dark plate, made of decaying noise.
  const verb = ctx.createConvolver()
  {
    const n = Math.round(3.4 * RATE)
    const pre = Math.round(0.025 * RATE)
    const buf = ctx.createBuffer(2, n, RATE)
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c)
      for (let i = pre; i < n; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - (i - pre) / (n - pre), 3.2)
    }
    verb.buffer = buf
  }
  const verbIn = gain(1)
  verbIn.connect(filter('highpass', 180, 0.7, verb))
  verb.connect(filter('lowpass', 4800, 0.5, gain(0.42, master)))

  // Dotted-eighth ping-pong, the sound of the decade.
  const delayIn = gain(1)
  {
    const tone = filter('lowpass', 3200, 0.5)
    delayIn.connect(tone)
    const l = ctx.createDelay(2), r = ctx.createDelay(2)
    l.delayTime.value = 0.45
    r.delayTime.value = 0.45
    tone.connect(l)
    l.connect(panner(-0.75, music))
    l.connect(gain(0.4, r))
    r.connect(panner(0.75, music))
    r.connect(gain(0.4, l))
  }

  // The pad and the arp each run through a filter that opens and closes with the film.
  const padBus = gain(1)
  const padLP = filter('lowpass', 800, 0.6, music)
  padBus.connect(padLP)
  const arpBus = gain(1)
  const arpLP = filter('lowpass', 700, 1.2, music)
  arpBus.connect(arpLP)
  const sweep = (param, points) => {
    param.setValueAtTime(points[0][1], points[0][0])
    for (const [t, v, kind] of points.slice(1)) {
      if (kind === 'set') param.setValueAtTime(v, t)
      else param.exponentialRampToValueAtTime(v, t)
    }
  }
  sweep(padLP.frequency, [[0, 500], [4.7, 2200], [12, 2600], [28.8, 1400, 'set'], [33.5, 2400], [36, 2400, 'set'], [38.1, 6000], [38.4, 900, 'set'], [40.7, 1500], [40.8, 3200, 'set'], [46.4, 1400]])
  sweep(arpLP.frequency, [[0, 500], [4.7, 3600], [24, 3600, 'set'], [28.7, 5200], [28.8, 1600, 'set'], [33.5, 2600], [33.6, 5000, 'set'], [38.1, 7000], [38.4, 1200, 'set'], [40.8, 2600, 'set'], [46.4, 1500]])

  const sends = (node, { verb: rv = 0, delay: dl = 0 } = {}) => {
    if (rv) node.connect(gain(rv, verbIn))
    if (dl) node.connect(gain(dl, delayIn))
  }

  /* -------------------------------------------------------------- Sources */

  const noiseBuf = ctx.createBuffer(1, 4 * RATE, RATE)
  {
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1
  }
  const noise = (t, dur, { type = 'bandpass', f = 1000, q = 0.7, decay = dur / 4, amp = 1, attack = 0.001, pan = 0, verb: rv = 0, dest = fxBus } = {}) => {
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const flt = filter(type, f, q)
    const g = gain(0)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(amp, t + attack)
    g.gain.setTargetAtTime(0, t + attack, decay)
    src.connect(flt)
    flt.connect(g)
    const out = panner(pan, dest)
    g.connect(out)
    sends(g, { verb: rv })
    src.start(t, rnd() * 3, dur + attack)
    return { flt, g }
  }
  const tone = (t, dur, { type = 'sine', f = 440, f1 = null, glide = 0.1, amp = 1, attack = 0.002, decay = dur / 4, pan = 0, verb: rv = 0, delay: dl = 0, dest = fxBus } = {}) => {
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f, t)
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + glide)
    const g = gain(0)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(amp, t + attack)
    g.gain.setTargetAtTime(0, t + attack, decay)
    o.connect(g)
    g.connect(panner(pan, dest))
    sends(g, { verb: rv, delay: dl })
    o.start(t)
    o.stop(t + dur)
    return o
  }

  /* --------------------------------------------------------------- Drums */

  const kicks = []
  const kick = (t, amp = 1) => {
    kicks.push(t)
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(165, t)
    o.frequency.exponentialRampToValueAtTime(52, t + 0.09)
    o.frequency.exponentialRampToValueAtTime(40, t + 0.45)
    const g = gain(0, drums)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(amp, t + 0.002)
    g.gain.setTargetAtTime(0, t + 0.03, 0.13)
    o.connect(g)
    o.start(t)
    o.stop(t + 0.9)
    noise(t, 0.02, { type: 'highpass', f: 2500, decay: 0.006, amp: 0.3 * amp, dest: drums })
  }
  const snare = (t, amp = 1) => {
    noise(t, 0.5, { f: 1900, q: 0.6, decay: 0.075, amp: 0.95 * amp, verb: 0.5, dest: drums })
    tone(t, 0.2, { type: 'triangle', f: 200, f1: 160, glide: 0.08, decay: 0.05, amp: 0.45 * amp, dest: drums })
    for (const dt of [-0.014, -0.007, 0]) noise(t + dt, 0.12, { f: 1250, q: 1.1, decay: 0.018, amp: 0.35 * amp, dest: drums })
  }
  const hat = (t, open = false, amp = 1) =>
    noise(t, open ? 0.45 : 0.08, { type: 'highpass', f: 7600, decay: open ? 0.11 : 0.022, amp: (open ? 0.17 : 0.21) * amp, pan: 0.25, dest: drums })
  const tom = (t, f = 120, amp = 1) => tone(t, 0.5, { f, f1: f * 0.6, glide: 0.25, decay: 0.12, amp: 0.55 * amp, verb: 0.3, dest: drums })
  const crash = (t, amp = 1) => {
    noise(t, 2.4, { type: 'highpass', f: 5200, decay: 0.6, amp: 0.18 * amp, pan: -0.2, verb: 0.4 })
    noise(t, 2.0, { type: 'bandpass', f: 9500, q: 0.5, decay: 0.45, amp: 0.12 * amp, pan: 0.25 })
  }
  // A cymbal played backwards, swelling into a cut.
  const swell = (t, len = 1.2, amp = 1) => {
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const flt = filter('highpass', 3800, 0.6)
    const g = gain(0)
    g.gain.setValueAtTime(0.0001, t - len)
    g.gain.exponentialRampToValueAtTime(0.22 * amp, t - 0.01)
    g.gain.linearRampToValueAtTime(0, t)
    src.connect(flt)
    flt.connect(g)
    g.connect(fxBus)
    sends(g, { verb: 0.3 })
    src.start(t - len, rnd(), len)
  }
  const roll = (t0, t1, amp = 1) => {
    let t = t0
    while (t < t1 - 0.02) {
      const u = (t - t0) / (t1 - t0)
      snare(t, (0.25 + 0.6 * u) * amp)
      t += u < 0.5 ? 0.15 : u < 0.8 ? 0.075 : 0.0375
    }
  }

  /* ---------------------------------------------------------- Instruments */

  const bass = (t, dur, midi, amp = 1) => {
    const g = gain(0, music)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.2 * amp, t + 0.004)
    g.gain.setTargetAtTime(0.13 * amp, t + 0.01, 0.08)
    g.gain.setTargetAtTime(0, t + dur - 0.03, 0.015)
    const lp = filter('lowpass', 2400, 5, g)
    lp.frequency.setValueAtTime(2400, t)
    lp.frequency.setTargetAtTime(320, t, 0.06)
    for (const cents of [-7, 7]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = mtof(midi)
      o.detune.value = cents
      o.connect(lp)
      o.start(t)
      o.stop(t + dur + 0.1)
    }
    const sub = ctx.createOscillator()
    sub.frequency.value = mtof(midi - 12)
    const sg = gain(0, music)
    sg.gain.setValueAtTime(0, t)
    sg.gain.linearRampToValueAtTime(0.2 * amp, t + 0.005)
    sg.gain.setTargetAtTime(0, t + dur - 0.03, 0.015)
    sub.connect(sg)
    sub.start(t)
    sub.stop(t + dur + 0.1)
  }

  const pad = (t0, t1, notes, amp = 1) => {
    notes.forEach((m, i) => {
      const g = gain(0, panner((i / (notes.length - 1) - 0.5) * 0.9, padBus))
      g.gain.setValueAtTime(0, t0)
      g.gain.linearRampToValueAtTime(0.042 * amp, t0 + 0.35)
      g.gain.setValueAtTime(0.042 * amp, t1)
      g.gain.setTargetAtTime(0, t1, 0.35)
      sends(g, { verb: 0.5 })
      for (const cents of [-9, 0, 9]) {
        const o = ctx.createOscillator()
        o.type = 'sawtooth'
        o.frequency.value = mtof(m)
        o.detune.value = cents + (rnd() - 0.5) * 3
        o.connect(g)
        o.start(t0)
        o.stop(t1 + 2)
      }
    })
  }

  const pluck = (t, midi, amp = 1, pan = 0) => {
    const g = gain(0, panner(pan, arpBus))
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.095 * amp, t + 0.003)
    g.gain.setTargetAtTime(0, t + 0.004, 0.07)
    const lp = filter('lowpass', 5000, 2, g)
    lp.frequency.setValueAtTime(5000, t)
    lp.frequency.setTargetAtTime(900, t, 0.05)
    const o = ctx.createOscillator()
    o.type = 'square'
    o.frequency.value = mtof(midi)
    o.connect(lp)
    const o2 = ctx.createOscillator()
    o2.type = 'sawtooth'
    o2.frequency.value = mtof(midi)
    o2.detune.value = 8
    o2.connect(lp)
    sends(g, { verb: 0.25, delay: 0.4 })
    o.start(t)
    o2.start(t)
    o.stop(t + 0.5)
    o2.stop(t + 0.5)
  }

  const lead = (t, dur, midi, amp = 1) => {
    const g = gain(0, panner(0.05, music))
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.11 * amp, t + 0.02)
    g.gain.setTargetAtTime(0.08 * amp, t + 0.03, 0.2)
    g.gain.setTargetAtTime(0, t + dur - 0.04, 0.04)
    const lp = filter('lowpass', 3200, 1.5, g)
    sends(g, { verb: 0.3, delay: 0.3 })
    const vib = ctx.createOscillator()
    vib.frequency.value = 5.5
    const vg = gain(0)
    vg.gain.setValueAtTime(0, t)
    vg.gain.linearRampToValueAtTime(14, t + Math.min(0.4, dur))
    vib.connect(vg)
    for (const [type, cents] of [['sawtooth', -6], ['square', 6]]) {
      const o = ctx.createOscillator()
      o.type = type
      o.frequency.value = mtof(midi)
      o.detune.value = cents
      vg.connect(o.detune)
      o.connect(lp)
      o.start(t)
      o.stop(t + dur + 0.3)
    }
    vib.start(t)
    vib.stop(t + dur + 0.3)
  }

  // A low brass-like chord, driven hard: the trailer hit.
  const shaper = ctx.createWaveShaper()
  {
    const n = 2048, k = 3, c = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1
      c[i] = Math.tanh(k * x) / Math.tanh(k)
    }
    shaper.curve = c
    shaper.oversample = '2x'
  }
  const braamBus = gain(1)
  braamBus.connect(shaper)
  shaper.connect(gain(0.5, fxBus))
  shaper.connect(gain(0.35, verbIn))
  const braam = (t, chord, len = 1.6, amp = 1) => {
    const root = CHORDS[chord].root
    const lp = filter('lowpass', 150, 3)
    lp.frequency.setValueAtTime(150, t)
    lp.frequency.exponentialRampToValueAtTime(2000, t + 0.12)
    lp.frequency.exponentialRampToValueAtTime(380, t + len)
    const g = gain(0, braamBus)
    lp.connect(g)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.32 * amp, t + 0.03)
    g.gain.setTargetAtTime(0, t + 0.05, len / 3)
    for (const [m, cents] of [[root - 12, 0], [root, -8], [root, 8], [root + 7, 0], [root + 12, -5], [root + 12, 5]]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = mtof(m)
      o.detune.value = cents
      o.connect(lp)
      o.start(t)
      o.stop(t + len * 2)
    }
  }

  const boom = (t, amp = 1) => {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(70, t)
    o.frequency.exponentialRampToValueAtTime(30, t + 1.6)
    const g = gain(0, fxBus)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.75 * amp, t + 0.006)
    g.gain.setTargetAtTime(0, t + 0.05, 0.55)
    o.connect(g)
    o.start(t)
    o.stop(t + 3)
    noise(t, 1.5, { type: 'lowpass', f: 650, q: 0.5, decay: 0.45, amp: 0.6 * amp, verb: 0.6 })
    noise(t, 0.15, { type: 'highpass', f: 1800, decay: 0.04, amp: 0.35 * amp, verb: 0.3 })
  }

  const riser = (t0, t1, amp = 1) => {
    const len = t1 - t0
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const bp = filter('bandpass', 250, 2.2)
    bp.frequency.setValueAtTime(250, t0)
    bp.frequency.exponentialRampToValueAtTime(9000, t1)
    const g = gain(0)
    g.gain.setValueAtTime(0.001, t0)
    g.gain.exponentialRampToValueAtTime(0.5 * amp, t1)
    src.connect(bp)
    bp.connect(g)
    g.connect(fxBus)
    sends(g, { verb: 0.3 })
    src.start(t0, 0, len)
    src.stop(t1)
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(110, t0)
    o.frequency.exponentialRampToValueAtTime(880, t1)
    const lp = filter('lowpass', 400, 4)
    lp.frequency.setValueAtTime(400, t0)
    lp.frequency.exponentialRampToValueAtTime(6000, t1)
    const og = gain(0)
    og.gain.setValueAtTime(0.001, t0)
    og.gain.exponentialRampToValueAtTime(0.09 * amp, t1)
    o.connect(lp)
    lp.connect(og)
    og.connect(fxBus)
    sends(og, { verb: 0.3 })
    o.start(t0)
    o.stop(t1)
  }

  const whoosh = (t, len, p0, p1, amp = 1, f = 2600) => {
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const bp = filter('bandpass', 300, 1.3)
    bp.frequency.setValueAtTime(300, t)
    bp.frequency.exponentialRampToValueAtTime(f, t + len * 0.55)
    bp.frequency.exponentialRampToValueAtTime(500, t + len)
    const g = gain(0)
    g.gain.setValueAtTime(0.001, t)
    g.gain.exponentialRampToValueAtTime(0.45 * amp, t + len * 0.55)
    g.gain.exponentialRampToValueAtTime(0.001, t + len)
    const pn = panner(p0, fxBus)
    pn.pan.setValueAtTime(p0, t)
    pn.pan.linearRampToValueAtTime(p1, t + len)
    src.connect(bp)
    bp.connect(g)
    g.connect(pn)
    sends(g, { verb: 0.25 })
    src.start(t, rnd() * 2, len)
  }

  const tick = (t, amp = 1) => {
    tone(t, 0.06, { f: 2600, decay: 0.009, amp: 0.22 * amp, verb: 0.15 })
    tone(t, 0.1, { type: 'triangle', f: 1300, decay: 0.02, amp: 0.18 * amp, verb: 0.15 })
  }
  const pop = (t, amp = 1) => {
    tone(t, 0.16, { f: 520, f1: 1180, glide: 0.06, decay: 0.04, amp: 0.3 * amp, verb: 0.25, delay: 0.15 })
    tick(t + 0.01, 0.6 * amp)
  }
  const firework = (t, pan, amp = 1) => {
    noise(t, 1.0, { type: 'lowpass', f: 900, decay: 0.22, amp: 0.45 * amp, pan, verb: 0.5 })
    for (let i = 0; i < 26; i++) {
      const dt = 0.12 + Math.pow(rnd(), 0.7) * 1.0
      noise(t + dt, 0.02, { type: 'highpass', f: 3500, decay: 0.004, amp: 0.22 * amp * (1 - dt / 1.3), pan: Math.max(-1, Math.min(1, pan + (rnd() - 0.5) * 0.5)), verb: 0.3 })
    }
  }
  const sparkle = (t, notes, amp = 1) => notes.forEach((m, i) => tone(t + i * 0.075, 0.5, { type: 'triangle', f: mtof(m), decay: 0.12, amp: 0.1 * amp, pan: (i % 2 ? 0.5 : -0.5), verb: 0.4, delay: 0.4 }))

  /* --------------------------------------------------------- Arrangement */

  const groove = (T, { hats16 = false, half = false, hatAmp = 1, kickAmp = 1 } = {}) => {
    if (half) {
      kick(T, kickAmp)
      kick(T + 2.5 * BEAT, 0.8 * kickAmp)
      snare(T + 2 * BEAT, 0.9)
      for (let i = 0; i < 8; i++) hat(T + i * 0.3, false, (i % 2 ? 0.9 : 0.5) * hatAmp)
      return
    }
    for (let i = 0; i < 4; i++) kick(T + i * BEAT, kickAmp)
    snare(T + BEAT)
    snare(T + 3 * BEAT)
    const step = hats16 ? 0.15 : 0.3
    for (let t = 0; t < BAR - 0.01; t += step) {
      const off = Math.abs((t / 0.3) % 2 - 1) < 0.01
      if (Math.abs(t - 3.5 * BEAT) < 0.01) hat(T + t, true, hatAmp)
      else hat(T + t, false, (off ? 1 : hats16 ? 0.45 : 0.6) * hatAmp)
    }
  }
  const bassline = (T, chord, { sixteenths = false, long = false, amp = 1 } = {}) => {
    const r = CHORDS[chord].root
    if (long) {
      bass(T, BAR - 0.05, r, amp * 0.9)
      return
    }
    const step = sixteenths ? 0.15 : 0.3
    const n = Math.round(BAR / step)
    for (let i = 0; i < n; i++) {
      const up = sixteenths ? i % 4 === 2 : i % 4 === 3
      bass(T + i * step, step * 0.85, r + (up ? 12 : 0), amp)
    }
  }
  const arp = (T, chord, { amp = 1, rate = 0.15 } = {}) => {
    const notes = CHORDS[chord].arp
    const n = Math.round(BAR / rate)
    for (let i = 0; i < n; i++) pluck(T + i * rate, notes[i % notes.length], amp * (i % 4 === 0 ? 1 : 0.75), Math.sin(i * 1.3) * 0.3)
  }
  const hook = (T, bar, amp = 1, octave = 0) => {
    for (const [b, len, m] of HOOK[bar % 4]) lead(T + b * BEAT, len * BEAT - 0.03, m + octave, amp)
  }

  for (let b = 0; b < 16; b++) {
    const T = b * BAR
    const ch = chordAt(b)
    pad(T, T + BAR, CHORDS[ch].pad, b < 2 ? 0.8 : 1)
    if (b < 2) {
      // Dawn: a boom on each bar, the arp waking up under it.
      arp(T, ch, { amp: 0.7 })
      bass(T, BAR - 0.05, CHORDS[ch].root, 0.5)
    } else if (b < 10) {
      groove(T, { hatAmp: b < 4 ? 0.8 : 1 })
      bassline(T, ch)
      arp(T, ch)
    } else if (b < 12) {
      groove(T, { hats16: true })
      bassline(T, ch, { sixteenths: true })
      arp(T, ch, { amp: 0.8 })
      hook(T, b - 10)
    } else if (b < 14) {
      groove(T, { half: true, hatAmp: 0.7, kickAmp: 0.8 })
      bassline(T, ch, { long: true })
      arp(T, ch, { amp: 0.85, rate: 0.3 })
    } else if (b === 14) {
      groove(T, { hats16: true })
      bassline(T, ch, { sixteenths: true })
      arp(T, ch, { amp: 0.8 })
      hook(T, 2)
    } else {
      // The run-up to the logo.
      for (let i = 0; i < 3; i++) kick(T + i * BEAT)
      bassline(T, ch, { sixteenths: true, amp: 0.8 })
      arp(T, ch, { amp: 0.9, rate: 0.075 })
    }
  }

  // The intro: a boom on the first frame, so the feed stops scrolling.
  boom(0, 1)
  crash(0, 0.6)
  boom(2.4, 0.8)
  swell(4.8, 2.0)
  roll(4.2, 4.8, 0.6)
  boom(4.8, 0.9)
  crash(4.8)
  braam(4.8, 'C', 1.8, 0.8)

  // No projects. No tags. No priorities. Just the day.
  for (const [t, f] of [[7.2, 140], [7.8, 120], [8.4, 100]]) tom(t, f, 0.9)
  braam(9.6, 'G', 1.4, 0.7)
  crash(9.6, 0.7)

  // Check it off.
  crash(12.0, 0.6)
  tick(12.6, 1.2)
  pop(12.62, 0.9)

  // Not today? Tomorrow.
  crash(14.4, 0.5)
  whoosh(15.45, 0.75, -0.6, 0.6, 1.1)
  tick(15.6, 0.8)

  // The bay at night, fireworks breaking on the beat.
  swell(19.2, 1.4)
  roll(18.6, 19.2, 0.7)
  boom(19.2, 0.8)
  crash(19.2)
  const shells = [640, 1250, 930, 420, 1500, 760, 1320, 520, 1640]
  shells.forEach((x, i) => firework(19.2 + i * BEAT, (x / 1920 - 0.5) * 1.6, i === 0 ? 1 : 0.7))

  // One palette.
  pop(20.4, 1)
  tick(22.5)
  whoosh(22.62, 0.5, 0.2, -0.2, 0.5, 1800)

  // Speed: the biggest hit before the logo, cars tearing past.
  swell(24.0, 1.6)
  roll(23.4, 24.0, 0.9)
  boom(24.0, 1)
  crash(24.0)
  braam(24.0, 'Am', 2.0, 1)
  braam(25.8, 'Am', 0.8, 0.6)
  braam(27.0, 'F', 1.2, 0.7)
  for (const [t, p] of [[24.35, -0.8], [25.05, 0.8], [25.95, -0.7], [26.7, 0.7], [27.55, -0.8], [28.2, 0.8]]) whoosh(t, 0.55, p, -p, 0.6, 3200)

  // The phone at dusk.
  crash(28.8, 0.5)
  whoosh(29.6, 0.6, 0.5, -0.5, 0.6, 2200)
  tick(30.9, 0.8)
  sparkle(31.8, [84, 88, 91, 96, 91, 96])

  // The montage: a hit on every cut.
  swell(33.6, 1.2)
  boom(33.6, 0.7)
  crash(33.6)
  for (const [t, c] of [[33.6, 'C'], [34.2, 'C'], [34.8, 'G'], [35.4, 'G']]) braam(t, c, 0.55, 0.75)

  // Free. Offline. No account. Then the run-up, and a breath of silence.
  crash(36.0, 0.7)
  riser(36.0, 38.1, 1)
  roll(37.2, 38.1, 1)

  // The logo.
  boom(38.4, 1.15)
  crash(38.4, 1)
  braam(38.4, 'Am', 3.2, 1)
  pad(38.4, 40.8, CHORDS.Am.pad, 1.1)
  bass(38.4, 2.3, 45, 0.7)
  // OUT NOW.
  boom(40.8, 0.9)
  crash(40.8, 0.8)
  braam(40.8, 'F', 2.4, 0.8)
  pad(40.8, 43.2, CHORDS.F.pad, 1.1)
  bass(40.8, 2.3, 41, 0.6)
  for (let b = 17; b < 20; b++) arp(b * BAR, chordAt(b), { amp: 0.6, rate: 0.3 })
  pad(43.2, 46.4, CHORDS.C.pad, 1)
  bass(43.2, 3, 48, 0.5)
  sparkle(43.2, [84, 88, 91, 96])

  // The kick pumps everything else.
  kicks.sort((a, b) => a - b)
  music.gain.setValueAtTime(1, 0)
  for (const k of kicks) {
    music.gain.setValueAtTime(1, k)
    music.gain.linearRampToValueAtTime(0.42, k + 0.008)
    music.gain.linearRampToValueAtTime(1, k + 0.26)
  }

  // The breath before the logo, and the fade at the end.
  master.gain.setValueAtTime(1, 0)
  master.gain.setValueAtTime(1, 38.08)
  master.gain.linearRampToValueAtTime(0, 38.11)
  master.gain.setValueAtTime(0, 38.37)
  master.gain.linearRampToValueAtTime(1, 38.39)
  master.gain.setValueAtTime(1, 44.0)
  master.gain.linearRampToValueAtTime(0, DURATION - 0.05)

  const buf = await ctx.startRendering()

  // Peak at -1 dBFS.
  let peak = 0
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
  }
  const k = peak > 0 ? 0.89 / peak : 1
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < d.length; i++) d[i] *= k
  }
  return buf
}
