/**
 * The trailer's skies, sea and skyline: two fragment shaders and the little
 * WebGL needed to run them.
 *
 * Everything is a function of the uniforms the film passes in, time included,
 * so a frame drawn twice is the same frame. Nothing here animates on its own.
 *
 *   ocean  a sea at sunrise, sunset or dusk: sky, sun, clouds, a hazy coast and
 *          the glitter path under the sun
 *   bay    a skyline across the water at night, lit windows and neon roofs,
 *          and its reflection
 */

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`

/* Shared by both shaders: hashing, noise, the camera and the tone curve. */
const COMMON = `#version 300 es
precision highp float;
uniform vec2 uR;
uniform float uT;
uniform vec4 uCam;   // yaw, pitch, height, tan(fov / 2)
uniform float uExpo;
uniform float uGrade; // 0 = neutral, 1 = warm trailer grade
out vec4 o;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash12(i), b = hash12(i + vec2(1, 0)), c = hash12(i + vec2(0, 1)), d = hash12(i + vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p, int n) {
  float a = 0.0, w = 0.5;
  for (int i = 0; i < 8; i++) { if (i >= n) break; a += w * noise(p); p = ROT * p; w *= 0.5; }
  return a;
}

/* Ray through this pixel from a camera at the origin, raised by uCam.z. */
vec3 cameraRay(vec2 frag, out vec3 ro) {
  vec2 uv = (frag - 0.5 * uR) / uR.y;
  float cy = cos(uCam.x), sy = sin(uCam.x), cp = cos(uCam.y), sp = sin(uCam.y);
  vec3 fw = vec3(sy * cp, sp, cy * cp);
  vec3 rt = normalize(vec3(cy, 0.0, -sy));
  vec3 up = cross(fw, rt);
  ro = vec3(0.0, uCam.z, 0.0);
  return normalize(fw + 2.0 * uCam.w * (uv.x * rt + uv.y * up));
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 finish(vec3 c, vec2 frag) {
  c *= uExpo;
  c = aces(c);
  c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.0 + 0.3 * uGrade), 0.0);
  // The trailer grade: lift the shadows toward plum, warm the highlights.
  vec3 g = c;
  g = mix(g, g * vec3(1.06, 0.98, 0.92), smoothstep(0.35, 1.0, dot(g, vec3(0.333))));
  g += vec3(0.005, 0.0015, 0.009) * (1.0 - smoothstep(0.0, 0.3, dot(g, vec3(0.333))));
  c = mix(c, g, uGrade);
  c = pow(c, vec3(1.0 / 2.2));
  // Dither away the banding that 8 bits would leave in a sky this smooth.
  c += (hash12(frag + fract(uT) * 97.0) - 0.5) / 255.0;
  return c;
}
`

const OCEAN = `${COMMON}
uniform vec2 uSun;        // azimuth, elevation (radians)
uniform float uSunSize;   // angular radius of the disc
uniform vec3 uZen, uHor, uHaze, uSunC, uCloudL, uCloudD, uDeep;
uniform float uCover;     // cloud cover, 0..1
uniform float uCoast;     // how much distant coast and skyline shows
uniform float uLights;    // windows lit along that coast (dusk)
uniform float uChop;      // wave height

vec3 SD;

vec3 skyColor(vec3 rd, bool disc) {
  float y = max(rd.y, 0.0);
  vec3 col = mix(uHor, uZen, smoothstep(0.0, 0.5, pow(y, 0.62)));
  col = mix(col, uHaze, exp(-y * 55.0) * 0.75);
  float mu = dot(rd, SD);
  float m = max(mu, 0.0);
  col += uSunC * (0.05 * pow(m, 3.0) + 0.32 * pow(m, 24.0) + 1.4 * pow(m, 320.0));
  // The band of light along the horizon on the sun's side.
  vec2 a = normalize(rd.xz), b = normalize(SD.xz);
  col += uSunC * 0.22 * pow(max(dot(a, b), 0.0), 3.0) * exp(-y * 14.0);
  if (disc) {
    float d = acos(clamp(mu, -1.0, 1.0));
    float limb = smoothstep(uSunSize, uSunSize * 0.92, d);
    col = mix(col, uSunC * 7.0 + vec3(2.2, 1.7, 1.2), limb);
  }
  return col;
}

vec4 cloudLayer(vec3 ro, vec3 rd) {
  if (rd.y <= 0.0015) return vec4(0.0);
  float t = (1600.0 - ro.y) / rd.y;
  vec2 p = (ro.xz + rd.xz * t) * 0.00028;
  p += vec2(uT * 0.0045, uT * 0.0012);
  vec2 q = p * vec2(1.0, 2.1);
  float d = fbm(q, 7);
  float c = smoothstep(1.0 - uCover, 1.0 - uCover + 0.2, d);
  float d2 = fbm(q + normalize(SD.xz) * vec2(0.05, 0.12), 6);
  float lit = clamp(0.5 + (d - d2) * 5.0, 0.0, 1.0);
  float rim = 1.0 - smoothstep(0.0, 0.7, c);
  float mu = max(dot(rd, SD), 0.0);
  vec3 col = uCloudD * (0.65 + 0.55 * lit) + uCloudL * lit * 0.55;
  col += uSunC * (0.9 * pow(mu, 6.0) + 3.0 * pow(mu, 60.0)) * (0.3 + 1.6 * rim);
  float fade = smoothstep(0.0, 0.05, rd.y);
  col = mix(mix(uHaze, uCloudD, 0.4), col, smoothstep(0.0, 0.12, rd.y));
  return vec4(col, c * fade);
}

/* Height of the sea and its slope, from swells plus noise that fades with distance. */
vec3 sea(vec2 p, float dist) {
  float h = 0.0;
  vec2 g = vec2(0.0);
  const int N = 7;
  for (int i = 0; i < N; i++) {
    float fi = float(i);
    float ang = 0.35 + fi * 1.73;
    vec2 dir = vec2(cos(ang), sin(ang));
    float freq = 0.045 * pow(1.62, fi);
    float amp = 0.9 * pow(0.58, fi) * uChop;
    float speed = sqrt(9.8 / freq) * 0.18;
    // Each swell gives way once it is finer than a pixel can show.
    amp *= exp(-dist * freq * 0.0045);
    float ph = dot(dir, p) * freq + uT * speed * freq * 6.0 + fi * 1.9;
    h += amp * sin(ph);
    g += amp * freq * cos(ph) * dir;
  }
  // Capillary detail, by finite differences.
  float det = exp(-dist * 0.012) * uChop;
  if (det > 0.01) {
    vec2 q = p * 0.55 + vec2(uT * 0.35, -uT * 0.22);
    float e = 0.12;
    float n0 = fbm(q, 4);
    float nx = fbm(q + vec2(e, 0.0), 4);
    float ny = fbm(q + vec2(0.0, e), 4);
    g += det * 0.55 * vec2(nx - n0, ny - n0) / e * 0.55;
  }
  return vec3(h, g);
}

/* A low, hazy coast with a skyline on it, to the left of the sun. */
float coast(vec3 rd, out float lights) {
  lights = 0.0;
  float a = atan(rd.x, rd.z);
  float env = smoothstep(-1.1, -0.7, a) * (1.0 - smoothstep(-0.12, 0.12, a));
  env += 0.6 * smoothstep(0.55, 0.8, a) * (1.0 - smoothstep(1.2, 1.5, a));
  float land = 0.0032 * env + 0.0018 * fbm(vec2(a * 26.0, 0.0), 3) * env;
  float cf = a * 200.0;
  float cell = floor(cf), f = fract(cf);
  float hb = hash11(cell + 17.0);
  float wl = hash11(cell + 3.1) * 0.45, wr = 1.0 - hash11(cell + 7.7) * 0.45;
  float downtown = exp(-pow((a + 0.5) / 0.13, 2.0)) + 0.4 * exp(-pow((a + 0.85) / 0.07, 2.0)) + 0.15 * env;
  float tower = (f > wl && f < wr) ? pow(hb, 2.4) * 0.024 * downtown : 0.0;
  float top = land + tower;
  float inside = step(rd.y, top) * step(-0.0004, rd.y);
  if (inside > 0.0 && tower > 0.0 && rd.y > land) {
    vec2 w = vec2(fract(a * 200.0 * 5.0), fract(rd.y * 1800.0));
    float on = step(0.62, hash12(floor(vec2(a * 1000.0, rd.y * 1800.0))));
    lights = on * step(0.3, w.x) * step(0.4, w.y);
  }
  return inside;
}

void main() {
  vec3 ro;
  vec3 rd = cameraRay(gl_FragCoord.xy, ro);
  SD = normalize(vec3(sin(uSun.x) * cos(uSun.y), sin(uSun.y), cos(uSun.x) * cos(uSun.y)));

  vec3 col;
  if (rd.y > 0.0) {
    col = skyColor(rd, true);
    vec4 cl = cloudLayer(ro, rd);
    col = mix(col, cl.rgb, cl.a);
  } else {
    float t = -ro.y / rd.y;
    vec3 p = ro + rd * t;
    vec3 s = sea(p.xz, t);
    vec3 n = normalize(vec3(-s.y, 1.0, -s.z));
    vec3 rf = reflect(rd, n);
    rf.y = abs(rf.y);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    vec3 refl = skyColor(rf, false) * 0.78;
    vec4 cl = cloudLayer(ro, rf);
    refl = mix(refl, cl.rgb * 0.8, cl.a * 0.85);
    vec3 water = uDeep * (0.6 + 0.4 * max(dot(n, SD), 0.0));
    col = mix(water, refl, fres);
    // The glitter path: the sun in every facet that faces it.
    float mu = max(dot(rf, SD), 0.0);
    float sparkle = pow(mu, 900.0) * 60.0 + pow(mu, 120.0) * 3.0 + pow(mu, 20.0) * 0.35;
    col += uSunC * sparkle * (0.5 + 0.5 * fres) * smoothstep(-0.05, 0.03, SD.y + 0.04);
    // Into the haze at the horizon.
    float fog = 1.0 - exp(-t * 0.00055);
    col = mix(col, skyColor(normalize(vec3(rd.x, 0.0015, rd.z)), false), fog);
  }

  if (uCoast > 0.0) {
    float lit;
    float c = coast(rd, lit);
    vec3 land = mix(uHaze * 0.55, uCloudD * 0.6, 0.35);
    vec3 cc = mix(col, land, 0.85) + vec3(1.0, 0.72, 0.45) * lit * uLights * 0.9;
    col = mix(col, cc, c * uCoast);
  }

  o = vec4(finish(col, gl_FragCoord.xy), 1.0);
}
`

const BAY = `${COMMON}
uniform sampler2D uCity;   // per building: x = height, y = gap, z = neon hue (0 none), w = window seed
uniform float uCells;      // buildings across the texture
uniform float uHorizon;    // screen y (0..1 from the bottom) of the waterline
uniform float uPan;        // camera slide along the skyline
uniform vec3 uTop, uGlow;  // sky at the top, and the city's glow along the horizon
uniform float uWater;      // 1 = water below the skyline, 0 = none (a road covers it)
uniform float uMoon;

/* The skyline at screen point p (x across, y up from the waterline), as color and coverage. */
vec4 skyline(vec2 p, float layer) {
  bool near = layer == 0.0;
  float depth = near ? 1.0 : 0.55;
  float x = p.x * (near ? 44.0 : 64.0) + uPan * depth * 6.0 + layer * 37.0;
  float cell = floor(x);
  float fx = fract(x);
  vec4 b = texelFetch(uCity, ivec2(int(mod(cell, uCells)), int(layer)), 0);
  float h = b.x * (near ? 1.0 : 0.7);
  float gap = b.y;
  // Setbacks: the top of a tall tower steps in.
  float inset = h > 0.16 && gap > 0.0 ? smoothstep(h - 0.035, h - 0.03, p.y) * 0.18 : 0.0;
  if (fx < gap + inset || fx > 1.0 - gap * 0.6 - inset || p.y > h || p.y < 0.0) return vec4(0.0);
  // Windows on a fixed grid, so every building has the same size of window.
  float ws = near ? 1.0 : 0.68;
  vec2 w = vec2(p.x / (0.0021 * ws) + uPan * depth * 6.0 / (44.0 * 0.0021 * ws), p.y / (0.0042 * ws));
  vec2 wi = floor(w), wf = fract(w);
  float floorLit = hash12(vec2(wi.y, cell * 3.1 + b.w * 50.0));
  float r = hash12(wi + vec2(cell * 13.0, b.w * 91.0));
  float on = step(0.72 - 0.5 * step(0.88, floorLit), r);
  float lit = on * step(0.18, wf.x) * step(wf.x, 0.82) * step(0.22, wf.y) * step(wf.y, 0.72);
  vec3 warm = vec3(1.0, 0.62, 0.3), cool = vec3(0.55, 0.75, 1.0), white = vec3(1.0, 0.9, 0.75);
  float pick = hash12(wi.yx + cell);
  vec3 win = pick > 0.9 ? cool : (pick > 0.6 ? white : warm);
  win *= 0.35 + 1.1 * hash12(wi * 1.7 + 3.0);
  vec3 body = near ? vec3(0.010, 0.010, 0.022) : vec3(0.03, 0.018, 0.05);
  body += uGlow * 0.18 * exp(-p.y * 18.0);
  vec3 col = body + win * lit * (near ? 1.0 : 0.45);
  // Neon: a line along the roof, and on some a strip up one edge.
  if (b.z > 0.0) {
    vec3 neon = b.z < 0.5 ? vec3(1.0, 0.16, 0.62) : vec3(0.18, 0.85, 1.0);
    float edge = smoothstep(0.0035, 0.0, abs(p.y - h + 0.0025));
    float strip = step(0.5, fract(b.w * 7.0)) * smoothstep(0.03, 0.0, abs(fx - (gap + inset) - 0.02)) * step(h * 0.35, p.y);
    col += neon * (edge + strip * 0.8) * 3.0;
  }
  // A red light on the tallest roofs, blinking.
  if (near && h > 0.24) {
    float d = length(vec2((fx - 0.5) / 44.0, p.y - h - 0.004));
    float blink = step(0.5, fract(uT * 0.7 + b.w * 3.0));
    col += vec3(1.0, 0.1, 0.05) * smoothstep(0.003, 0.0, d) * 4.0 * blink;
  }
  return vec4(col, 1.0);
}

/* Glow the neon roofs throw into the air above them. */
vec3 neonHalo(vec2 p) {
  vec3 acc = vec3(0.0);
  float x = p.x * 44.0 + uPan * 6.0;
  float cell = floor(x);
  for (int k = -2; k <= 2; k++) {
    float c = cell + float(k);
    vec4 b = texelFetch(uCity, ivec2(int(mod(c, uCells)), 0), 0);
    if (b.z <= 0.0) continue;
    vec3 neon = b.z < 0.5 ? vec3(1.0, 0.16, 0.62) : vec3(0.18, 0.85, 1.0);
    float cx = (c + 0.5 - uPan * 6.0) / 44.0;
    float d = length(vec2((p.x - cx) * 1.6, (p.y - b.x) * 2.4));
    acc += neon * exp(-d * 34.0) * 0.35;
  }
  return acc;
}

vec3 scene(vec2 p, vec2 frag) {
  float y = p.y;
  vec3 col = uTop + uGlow * exp(-max(y, 0.0) * 8.0) + vec3(0.5, 0.16, 0.06) * exp(-max(y, 0.0) * 40.0) * 0.5;
  vec2 sp = frag / uR.y * 900.0;
  float st = hash12(floor(sp));
  col += vec3(0.8, 0.85, 1.0) * step(0.9982, st) * smoothstep(0.3, 0.7, y) * (0.4 + 0.6 * hash12(floor(sp) + 7.0));
  if (uMoon > 0.0) {
    float d = length(vec2(p.x - 0.55, y - 0.47));
    col += vec3(1.0, 0.92, 0.85) * (smoothstep(0.0135, 0.0125, d) * 2.0 + exp(-d * 22.0) * 0.08) * uMoon;
  }
  col += neonHalo(p);
  vec4 back = skyline(p, 1.0);
  col = mix(col, mix(back.rgb, uGlow * 0.6, 0.3), back.a);
  vec4 front = skyline(p, 0.0);
  col = mix(col, front.rgb, front.a);
  return col;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uR;
  float aspect = uR.x / uR.y;
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - uHorizon);
  vec3 col;
  if (p.y >= 0.0 || uWater < 0.5) {
    col = scene(p, frag);
  } else {
    // The reflection: the scene mirrored, broken up by ripples and pulled into streaks.
    float d = -p.y;
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int i = 0; i < 8; i++) {
      float fi = float(i);
      float yy = d * (1.0 + fi * 0.05) + fi * 0.0022;
      float band = floor(d * 520.0 + fi * 0.37);
      float slow = noise(vec2(p.x * 3.0 + uT * 0.05, d * 40.0 - uT * 0.9)) - 0.5;
      float fast = hash12(vec2(band, floor(uT * 12.0) + fi)) - 0.5;
      float rip = (slow * 0.6 + fast * 0.8) * 0.012 * (0.2 + d * 5.0);
      float w = 1.0 / (1.0 + fi * 0.6);
      acc += scene(vec2(p.x + rip, yy), frag) * w;
      wsum += w;
    }
    col = acc / wsum;
    float lum = dot(col, vec3(0.333));
    col *= 0.28 + 0.9 * smoothstep(0.08, 0.6, lum);
    col *= 1.0 - 0.5 * smoothstep(0.0, 0.5, d);
  }
  o = vec4(finish(col, frag), 1.0);
}
`

export class Sky {
  constructor(canvas) {
    this.canvas = canvas
    this.full = { w: canvas.width, h: canvas.height }
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false })
    if (!gl) throw new Error('WebGL2 is not available')
    this.gl = gl
    this.programs = { ocean: this.program(OCEAN), bay: this.program(BAY) }
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.cityTexture = null
  }

  program(fragment) {
    const gl = this.gl
    const compile = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
      return s
    }
    const p = gl.createProgram()
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragment))
    gl.bindAttribLocation(p, 0, 'p')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
    const uniforms = {}
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)
      uniforms[info.name] = { loc: gl.getUniformLocation(p, info.name), type: info.type }
    }
    return { p, uniforms }
  }

  /** The skyline, two rows of buildings, as a float texture the bay shader reads. */
  setCity(rows) {
    const gl = this.gl
    const cells = rows[0].length
    const data = new Float32Array(cells * 2 * 4)
    rows.forEach((row, r) => row.forEach((b, i) => data.set([b.h, b.gap, b.neon, b.seed], (r * cells + i) * 4)))
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cells, 2, 0, gl.RGBA, gl.FLOAT, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    this.cityTexture = tex
    this.cells = cells
  }

  /**
   * Draws one scene. `scale` is the share of full resolution to render at: a
   * background that will sit out of focus needs far fewer pixels, and the
   * browser's upscale softens it the way a lens would.
   */
  draw(name, values, scale = 1) {
    const gl = this.gl
    const { p, uniforms } = this.programs[name]
    const w = Math.max(2, Math.round(this.full.w * scale))
    const h = Math.max(2, Math.round(this.full.h * scale))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.useProgram(p)
    const all = { uR: [w, h], uCells: this.cells ?? 1, ...values }
    for (const [key, u] of Object.entries(uniforms)) {
      const v = all[key]
      if (u.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, this.cityTexture)
        gl.uniform1i(u.loc, 0)
        continue
      }
      if (v === undefined) continue
      if (typeof v === 'number') gl.uniform1f(u.loc, v)
      else if (v.length === 2) gl.uniform2fv(u.loc, v)
      else if (v.length === 3) gl.uniform3fv(u.loc, v)
      else if (v.length === 4) gl.uniform4fv(u.loc, v)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return { w, h }
  }
}
