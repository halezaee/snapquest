// Film looks. One definition drives both the live preview and the baked photo. The photo is baked here on the CPU
// (shadePixels + fxLayers + drawStamp); the live preview (js/preview.js) runs the same maths in a WebGL shader fed by
// glParams(), the same fxLayers canvases and the same stamp canvas (2D fallback: shadePixels per frame, as before):
//  - colour: a 3x4 colour matrix -- either fitted ("matrix", v1.0.10) or built from a chain of CSS filter functions
//    ("css", applied as their Filter Effects matrices per pixel; never CSS filter on <video> or ctx.filter: iOS breaks / lacks them).
//  - tone: a per-channel tone curve as a 256-entry LUT -- fitted knots ("curves": 18 values per channel at 0,15,..,255,
//    linearly interpolated) or the old multiply/screen pair ("mult"/"screen").
//  - ca: radial RGB fringing (R sampled slightly outside, B slightly inside the pixel), before the matrix.
//  - grain: overlay-blended noise (strongest in midtones, like film).
//  - vignette + light leak: canvas layers composited with multiply / screen (canvas blend modes, not CSS mix-blend-mode).
//  - stamp: the event name in a solid rounded box (host's colours, default white box / black text) along the photo's left
//    edge reading bottom-to-top (dots | lcd | hand lettering); drawn after the look, so grade / grain never touch it.
// v1.0.10: DAZZ and VIVID fitted by least squares to Dazz Cam reference shots (DAZZ = "Dazz" look; VIVID = "Kodak Grain"
// fit with saturation x1.6 before the curve). Fits: work/dazzfit/ (fitted_params.json).
export const FILTERS = [
  { id: "dazz", label: "DAZZ",
    matrix: [[0.9856,0.0533,-0.0288,-0.0048],[-0.0829,1.0513,0.0177,0.0076],[-0.0773,0.1125,0.9777,-0.0048]],
    curves: [[15.7,16.8,26.3,39.2,51.4,65.8,82.1,97.4,111.5,130.0,148.4,164.5,175.2,195.9,215.6,234.9,247.4,255.0],[15.8,15.8,23.0,35.0,47.5,63.4,80.5,98.3,114.9,135.3,157.7,171.5,191.1,210.6,227.0,242.3,252.3,255.0],[7.8,9.7,18.9,29.0,41.0,57.0,73.4,92.4,112.4,139.5,160.8,176.4,202.0,217.3,232.0,244.2,253.6,255.0]],
    grain: 0.045, clump: true, vignette: 0.15, leak: 0.2, stamp: "dots" },
  { id: "vivid", label: "VIVID",
    matrix: [[1.5011,-0.4768,-0.0447,0.0041],[-0.1585,1.161,0.0211,-0.0069],[-0.1657,-0.4344,1.5608,0.0095]],
    curves: [[36.3,39.7,47.8,60.1,72.1,85.6,101.8,117.6,133.0,147.6,159.0,167.7,175.8,185.4,197.1,206.2,212.4,218.5],[33.9,40.4,48.2,59.4,73.8,89.5,105.1,119.6,133.0,145.2,154.6,162.0,170.2,179.5,188.9,198.2,207.9,217.9],[21.7,27.2,35.0,48.0,64.3,81.4,99.8,117.4,132.9,145.9,154.8,162.6,171.2,180.4,190.2,200.0,209.1,218.0]],
    ca: 0.003, grain: 0.03, clump: true, vignette: 0.1, leak: 0, stamp: "lcd" },
  { id: "bw", label: "B&W",
    css: [["grayscale", 1], ["contrast", 1.45], ["brightness", 0.96]],
    mult: null, screen: null, grain: 0.027, clump: false, vignette: 0.18, leak: 0, stamp: "hand" },
];
export const DEFAULT_FILTER = "dazz";
export const getFilter = (id) => FILTERS.find((f) => f.id === id) || FILTERS[0];

// ---- colour maths (CSS Filter Effects spec, sRGB) ----
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]; // 3x4 affine, rows: r g b, last col = offset (0..1)
function opMatrix(n, a) {
  if (n === "saturate") return [0.213 + 0.787 * a, 0.715 - 0.715 * a, 0.072 - 0.072 * a, 0,
    0.213 - 0.213 * a, 0.715 + 0.285 * a, 0.072 - 0.072 * a, 0, 0.213 - 0.213 * a, 0.715 - 0.715 * a, 0.072 + 0.928 * a, 0];
  if (n === "sepia" || n === "grayscale") {
    const S = n === "sepia" ? [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131] : [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
    const m = []; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) m.push((r === c ? 1 - a : 0) + a * S[r * 3 + c]); m.push(0); } return m;
  }
  if (n === "contrast") return [a, 0, 0, 0.5 - 0.5 * a, 0, a, 0, 0.5 - 0.5 * a, 0, 0, a, 0.5 - 0.5 * a];
  if (n === "brightness") return [a, 0, 0, 0, 0, a, 0, 0, 0, 0, a, 0];
  return I();
}
function mul(B, A) { // B after A
  const o = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    let v = 0; for (let k = 0; k < 3; k++) v += B[r * 4 + k] * A[k * 4 + c];
    if (c === 3) v += B[r * 4 + 3];
    o.push(v);
  }
  return o;
}
const matrixFor = (f) => (f.matrix ? f.matrix.flat() : f.css.reduce((M, [n, a]) => mul(opMatrix(n, a), M), I()));
// per-channel tone LUT: fitted curve knots, or multiply then screen
function toneLut(f) {
  const L = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  for (let ch = 0; ch < 3; ch++) for (let v = 0; v < 256; v++) {
    if (f.curves) { const k = f.curves[ch], i = Math.min(16, Math.floor(v / 15)), t = (v - i * 15) / 15; L[ch][v] = Math.round(k[i] + (k[i + 1] - k[i]) * t); continue; }
    let x = v / 255;
    if (f.mult) x *= f.mult[ch] / 255;
    if (f.screen) x = 1 - (1 - x) * (1 - f.screen[ch] / 255);
    L[ch][v] = Math.round(x * 255);
  }
  return L;
}

// ---- light leak: random per shot; the preview shows the leak the next photo will get ----
export function newLeak() {
  const side = Math.random() < 0.5 ? 0 : 1; // left / right edge
  return { side, y: 0.1 + Math.random() * 0.55, ang: (side ? 1 : -1) * (0.45 + Math.random() * 0.5), str: 0.55 + Math.random() * 0.3, r: 0.75 + Math.random() * 0.4, hot: Math.random() };
}
export function drawLeak(ctx, w, h, p, k = 1) { // k: filter leak strength (Dazz 0.2 since v1.0.10 = 80% weaker)
  p = { ...p, str: p.str * k };
  ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  const m = Math.max(w, h), x = p.side ? w * 1.02 : -w * 0.02, y = h * p.y;
  // broad warm glow from the edge
  let g = ctx.createRadialGradient(x, y, 0, x, y, m * 0.7 * p.r);
  g.addColorStop(0, `rgba(255,${110 + Math.round(p.hot * 40)},40,${p.str})`);
  g.addColorStop(0.45, `rgba(240,70,30,${p.str * 0.45})`);
  g.addColorStop(1, "rgba(200,30,20,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // soft diagonal streak
  ctx.translate(x, y); ctx.rotate(p.ang); ctx.scale(1, 0.22);
  g = ctx.createRadialGradient(0, 0, 0, 0, 0, m * 0.95 * p.r);
  g.addColorStop(0, `rgba(255,170,90,${p.str * 0.85})`);
  g.addColorStop(0.5, `rgba(255,90,40,${p.str * 0.35})`);
  g.addColorStop(1, "rgba(255,60,30,0)");
  ctx.fillStyle = g; ctx.fillRect(-m * 2, -m * 6, m * 4, m * 12);
  ctx.restore();
}
export function drawVignette(ctx, w, h, k) {
  ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2); ctx.scale(1, h / w);
  const R = (w / 2) * Math.SQRT2, d = Math.round(255 * (1 - k));
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  g.addColorStop(0, "#fff"); g.addColorStop(0.5, "#fff"); g.addColorStop(0.78, `rgb(${Math.round((255 + d) / 2)},${Math.round((255 + d) / 2)},${Math.round((255 + d) / 2)})`); g.addColorStop(1, `rgb(${d},${d},${d})`);
  ctx.fillStyle = g; ctx.fillRect(-w, -w * 2, w * 2, w * 4);
  ctx.restore();
}
// ---- the pixel pipeline, shared by the live preview (js/preview.js) and the baked photo ----
const prepCache = {};
function prep(f) {
  return prepCache[f.id] || (prepCache[f.id] = { M: matrixFor(f).map((v, i) => (i % 4 === 3 ? v * 255 : v)), L: toneLut(f), amp: f.grain * 4 });
}
// the same look as GPU parameters for the WebGL viewfinder (js/preview.js): 3x4 colour matrix (offsets in 0..1 units),
// the tone LUT as a 256x1 RGBA texture (R/G/B = per-channel table, exactly the table shadePixels uses), grain amplitude.
export function glParams(filterId) {
  const f = getFilter(filterId), L = toneLut(f), lut = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) { lut[i * 4] = L[0][i]; lut[i * 4 + 1] = L[1][i]; lut[i * 4 + 2] = L[2][i]; lut[i * 4 + 3] = 255; }
  return { M: matrixFor(f), lut, amp: f.grain * 4, clump: !!f.clump, ca: f.ca || 0 };
}
// radial RGB fringing: R sampled at centre + (p - centre) * (1 + ca), B at (1 - ca), bilinear, G untouched
// (the shader does the same on the viewfinder uv, which is centred on the same point of the frame)
function fringe(d, w, h, ca) {
  const s = new Uint8ClampedArray(d), cx = w / 2, cy = h / 2;
  const samp = (x, y, o) => {
    x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
    const x0 = x | 0, y0 = y | 0, x1 = x0 < w - 1 ? x0 + 1 : x0, y1 = y0 < h - 1 ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
    const a = s[(y0 * w + x0) * 4 + o], b = s[(y0 * w + x1) * 4 + o], c = s[(y1 * w + x0) * 4 + o], e = s[(y1 * w + x1) * 4 + o];
    return (a + (b - a) * fx) * (1 - fy) + (c + (e - c) * fx) * fy;
  };
  for (let y = 0; y < h; y++) {
    const dy = y + 0.5 - cy; let p = y * w * 4;
    for (let x = 0; x < w; x++, p += 4) {
      const dx = x + 0.5 - cx;
      d[p] = samp(cx + dx * (1 + ca) - 0.5, cy + dy * (1 + ca) - 0.5, 0);
      d[p + 2] = samp(cx + dx * (1 - ca) - 0.5, cy + dy * (1 - ca) - 0.5, 2);
    }
  }
}
// (fringe ->) colour matrix -> tone LUT -> overlay grain, in place on RGBA pixels. rnd() returns -0.5..0.5.
export function shadePixels(d, w, h, filterId, rnd) {
  const f = getFilter(filterId), { M, L: [Lr, Lg, Lb], amp } = prep(f); // overlay: delta = 2*min(b,1-b)*(noise-0.5)
  if (f.ca) fringe(d, w, h, f.ca);
  const cw = (w + 1) >> 1, row = new Float32Array(cw), clump = f.clump;
  const m0 = M[0], m1 = M[1], m2 = M[2], m3 = M[3], m4 = M[4], m5 = M[5], m6 = M[6], m7 = M[7], m8 = M[8], m9 = M[9], m10 = M[10], m11 = M[11];
  for (let y = 0; y < h; y++) {
    if (clump && !(y & 1)) for (let i = 0; i < cw; i++) row[i] = rnd();
    let p = y * w * 4;
    for (let x = 0; x < w; x++, p += 4) {
      const r = d[p], g = d[p + 1], b = d[p + 2];
      let R = m0 * r + m1 * g + m2 * b + m3, G = m4 * r + m5 * g + m6 * b + m7, B = m8 * r + m9 * g + m10 * b + m11;
      R = Lr[R < 0 ? 0 : R > 255 ? 255 : R | 0]; G = Lg[G < 0 ? 0 : G > 255 ? 255 : G | 0]; B = Lb[B < 0 ? 0 : B > 255 ? 255 : B | 0];
      const n = (clump ? row[x >> 1] * 0.7 + rnd() * 0.3 : rnd()) * amp;
      d[p] = R + n * (R < 128 ? R : 255 - R); d[p + 1] = G + n * (G < 128 ? G : 255 - G); d[p + 2] = B + n * (B < 128 ? B : 255 - B);
    }
  }
}
// vignette (multiply) + light leak (screen) layers at quarter size, to be stretched over a w x h image
export function fxLayers(filterId, leak, w, h) {
  const f = getFilter(filterId), out = [];
  const layer = (draw, op) => {
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w / 4)); c.height = Math.max(1, Math.round(h / 4));
    draw(c.getContext("2d"), c.width, c.height); out.push([c, op]);
  };
  if (f.vignette) layer((c, W, H) => drawVignette(c, W, H, f.vignette), "multiply");
  if (f.leak && leak) layer((c, W, H) => drawLeak(c, W, H, leak, f.leak), "screen");
  return out;
}
export function drawLayers(ctx, layers, w, h) {
  for (const [c, op] of layers) { ctx.save(); ctx.globalCompositeOperation = op; ctx.imageSmoothingEnabled = true; ctx.drawImage(c, 0, 0, w, h); ctx.restore(); }
}
export function xorshift() {
  let s = (Math.random() * 4294967295) >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 - 0.5; };
}

// ---- bake: the whole look into a canvas, in place ----
export function bake(canvas, filterId, leak, stamp) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const im = ctx.getImageData(0, 0, w, h);
  shadePixels(im.data, w, h, filterId, xorshift());
  ctx.putImageData(im, 0, 0);
  drawLayers(ctx, fxLayers(filterId, leak, w, h), w, h);
  if (stamp) drawStamp(ctx, w, h, filterId, stamp);
  return canvas;
}

// ---- stamp: the event name, like a film camera's date imprint ----
// (v1.0.11: inside a solid box in the event's colours, no glow; v1.0.10 was orange + glow.) Rotated 90 degrees reading bottom-to-top along the left edge of the photo as saved, near the
// bottom-left corner. DAZZ = LED dot-matrix (the name rasterised small with Nunito 900, each pixel drawn as a dot),
// VIVID = 14-segment LCD (DSEG14 Classic, OFL), B&W = marker hand lettering (Permanent Marker, Apache 2.0).
// Long names shrink (down to 70%) then get cut with "..". Emoji / pictographs / control chars are stripped.
const FONT_FILES = [["SQLcd", "dseg14.woff2", "400"], ["SQHand", "marker.woff2", "400"], ["SQDot", "nunito-900.woff2", "900"]];
let fontsP = null, fontsOK = false;
export const stampFontsReady = () => fontsOK;
export function loadStampFonts() {
  if (fontsP) return fontsP;
  if (typeof FontFace === "undefined" || !document.fonts) return Promise.reject(new Error("no FontFace"));
  fontsP = Promise.all(FONT_FILES.map(([fam, file, wt]) =>
    new FontFace(fam, `url(${new URL("../fonts/" + file, import.meta.url).href})`, { weight: wt }).load().then((ff) => { document.fonts.add(ff); })))
    .then(() => { fontsOK = true; }, (e) => { fontsP = null; throw e; });
  return fontsP;
}
// resolves true once the stamp fonts are usable (false after the timeout / on error: the stamp then uses fallback fonts)
export function stampFonts(timeout = 4000) {
  if (fontsOK) return Promise.resolve(true);
  return Promise.race([loadStampFonts().then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), timeout))]);
}
export function stampText(name, style = "lcd") {
  let s = String(name || "").normalize("NFC")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}\u200D\uFE0E\uFE0F\u20E3]/gu, "")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "").replace(/\s+/g, " ").trim();
  if (style !== "hand") s = s.toUpperCase();
  if (style === "lcd") s = s.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC"); // segment font has no accents
  return s;
}
const lcdGlyphs = (t) => t.replace(/ /g, "!"); // DSEG's full-width blank is "!" (its space is narrow)
// v1.0.11: the stamp sits in a solid rounded box; the host picks the box / text colours per event (events.stamp_bg / stamp_fg)
export const STAMP_BG = "#ffffff", STAMP_FG = "#111111";
const HEX = /^#[0-9a-f]{6}$/i;
export const hexOK = (c) => HEX.test(String(c || ""));
// stamp = the event name (string) or { name, bg, fg }; colours fall back to white box / near-black text
export function stampSpec(stamp) {
  if (!stamp) return null;
  const o = typeof stamp === "object" ? stamp : { name: stamp };
  return { name: String(o.name || ""), bg: hexOK(o.bg) ? o.bg.toLowerCase() : STAMP_BG, fg: hexOK(o.fg) ? o.fg.toLowerCase() : STAMP_FG };
}
// WCAG relative luminance contrast ratio (1..21); the host UI warns below 3
export function contrast(a, b) {
  const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  if (!hexOK(a) || !hexOK(b)) return 21;
  const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const ascent = {};
function capRatio(ctx, font, ch) { // glyph height / font size, measured once per font
  const k = font + ch; if (ascent[k] && fontsOK) return ascent[k];
  ctx.save(); ctx.font = `100px ${font}`; const m = ctx.measureText(ch); ctx.restore();
  const r = (m.actualBoundingBoxAscent || 72) / 100; return (ascent[k] = r > 0.3 && r < 1.2 ? r : 0.72);
}
const STYLES = {
  lcd: {
    font: "SQLcd, 'Courier New', monospace",
    size(ctx, cap) { return cap / capRatio(ctx, this.font, "8"); },
    measure(ctx, t, cap) { ctx.font = `${this.size(ctx, cap)}px ${this.font}`; return ctx.measureText(lcdGlyphs(t)).width; },
    ext(ctx, t, cap) { return [cap * 1.04, cap * 0.04]; },                                   // caps / digits only, no descenders
    draw(ctx, t, cap, fg) {
      ctx.font = `${this.size(ctx, cap)}px ${this.font}`; ctx.textBaseline = "alphabetic"; t = lcdGlyphs(t);
      ctx.lineJoin = "round"; ctx.lineWidth = cap * 0.07; ctx.strokeStyle = fg; ctx.fillStyle = fg; // segments a bit bolder
      ctx.fillText(t, 0, 0); ctx.strokeText(t, 0, 0);
    },
  },
  hand: {
    font: "SQHand, 'Marker Felt', 'Comic Sans MS', cursive",
    size(ctx, cap) { return (cap * 1.25) / capRatio(ctx, this.font, "H"); },
    measure(ctx, t, cap) { ctx.font = `${this.size(ctx, cap)}px ${this.font}`; return ctx.measureText(t).width; },
    ext(ctx, t, cap) { // fixed ascender / descender of the font (same box height for every name)
      ctx.font = `${this.size(ctx, cap)}px ${this.font}`; const m = ctx.measureText("Hgjy");
      const a = m.actualBoundingBoxAscent, d = m.actualBoundingBoxDescent;
      return [a > cap * 0.8 && a < cap * 2.2 ? a : cap * 1.3, d >= 0 && d < cap * 1.2 ? d : cap * 0.35];
    },
    draw(ctx, t, cap, fg) {
      ctx.font = `${this.size(ctx, cap)}px ${this.font}`; ctx.textBaseline = "alphabetic"; ctx.fillStyle = fg; ctx.fillText(t, 0, 0);
    },
  },
  dots: {
    font: "900 ROWSpx SQDot, 'Arial Black', Arial, sans-serif", rows: 9, // cap height in dots
    grid(t) { // rasterise the text small; each opaque pixel becomes one LED dot
      const key = t + "|" + fontsOK; if (this.cache && this.cache.key === key) return this.cache;
      const R = Math.round(this.rows / 0.71), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
      const font = this.font.replace("ROWS", R); g.font = font;
      const tw = Math.ceil(g.measureText(t).width) + 2, th = Math.ceil(R * 1.45);
      c.width = Math.max(1, Math.min(tw, 4096)); c.height = th; g.font = font; g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
      const base = Math.round(R * 1.12); g.fillText(t, 1, base);
      const d = g.getImageData(0, 0, c.width, th).data, on = [];
      for (let y = 0; y < th; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 118) on.push(x, y - base);
      return (this.cache = { key, on, cols: c.width });
    },
    measure(ctx, t, cap) { return this.grid(t).cols * (cap / this.rows); },
    ext(ctx, t, cap) { // rows of lit dots above / below the baseline (at least the cap height; accents / Q tails make it taller)
      const { on } = this.grid(t), p = cap / this.rows; let lo = 0, hi = -1;
      for (let i = 1; i < on.length; i += 2) { if (on[i] < lo) lo = on[i]; if (on[i] > hi) hi = on[i]; }
      return [Math.max(cap, -lo * p), Math.max(0, (hi + 1) * p)];
    },
    draw(ctx, t, cap, fg) {
      const { on } = this.grid(t), p = cap / this.rows, r = p * 0.43;
      ctx.beginPath(); for (let i = 0; i < on.length; i += 2) { const x = (on[i] + 0.5) * p, y = (on[i + 1] + 0.5) * p; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
      ctx.fillStyle = fg; ctx.fill();
    },
  },
};
// geometry relative to the photo, so any resolution gives the same picture; returns what it drew (debug/tests).
// ref = { S, L }: the photo's short / long edge in this canvas's pixels, when the canvas is only a window of the photo
// (the live viewfinder shows a crop: its stamp keeps the photo's size but sits at the left edge of what is visible)
// v1.0.11 layout: a solid rounded box (event colour) whose outer edge is `margin` from the left edge and `bottom` from the
// bottom edge; the name inside reads bottom-to-top, glyph tops facing left; padding scales with the glyph height.
function roundedRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fitText(ctx, st, t, cap0, maxLen) {
  let cap = cap0, len = st.measure(ctx, t, cap);
  if (len > maxLen) { cap = Math.max(cap0 * 0.7, cap0 * maxLen / len); len = st.measure(ctx, t, cap); }
  if (len > maxLen) {
    const cs = Array.from(t); const dots = "..";
    while (cs.length > 1 && st.measure(ctx, cs.join("").trimEnd() + dots, cap) > maxLen) cs.pop();
    t = cs.join("").trimEnd() + dots; len = st.measure(ctx, t, cap);
  }
  return { t, cap, len };
}
// box + text in the stamp's local frame: +x along the name, baseline at y = 0, glyph tops toward -y. Returns the box (local).
function drawBoxed(ctx, st, t, cap, len, c) {
  const [up, down] = st.ext(ctx, t, cap), padT = cap * 0.42, padL = cap * 0.6;
  const bx = -padL, by = -up - padT, bw = len + 2 * padL, bh = up + down + 2 * padT;
  ctx.fillStyle = c.bg; roundedRect(ctx, bx, by, bw, bh, cap * 0.32); ctx.fill();
  st.draw(ctx, t, cap, c.fg);
  return { bx, by, bw, bh, up, down, padT, padL };
}
export function drawStamp(ctx, w, h, filterId, stamp, ref) {
  const f = getFilter(filterId), st = STYLES[f.stamp]; if (!st) return null;
  const sp = stampSpec(stamp); if (!sp) return null;
  let t = stampText(sp.name, f.stamp); if (!t) return null;
  const S = ref ? ref.S : Math.min(w, h), L = ref ? ref.L : Math.max(w, h);
  const cap0 = S * 0.032, margin = S * 0.025, bottom = S * 0.07;
  const maxBox = Math.max(cap0 * 5, Math.min(L * 0.45, h - bottom - S * 0.05));
  ctx.save();
  const fit = fitText(ctx, st, t, cap0, maxBox - 2 * cap0 * 0.6); // padding uses the unshrunk cap: a safe upper bound
  t = fit.t; const { cap, len } = fit;
  const [up] = st.ext(ctx, t, cap), padT = cap * 0.42, padL = cap * 0.6;
  ctx.globalCompositeOperation = "source-over"; ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  // local origin = text baseline start: up the left edge, so screen x of the glyph tops = margin + padT
  ctx.translate(margin + padT + up, h - bottom - padL); ctx.rotate(-Math.PI / 2);   // local +x = up the left edge, glyph tops face left
  const b = drawBoxed(ctx, st, t, cap, len, sp);
  ctx.restore();
  const box = { x: margin, y: h - bottom - b.bw, w: b.bh, h: b.bw };
  return { text: t, cap, len, x: margin + padT, y: h - bottom - padL - len, w: b.up + b.down, h: len, box, bg: sp.bg, fg: sp.fg };
}
// horizontal chip of the stamp (host settings mini-preview): draws into canvas, sized to fit, glyph height cap (CSS px x dpr)
export function stampChip(canvas, filterId, stamp, cap, dpr = 1) {
  const f = getFilter(filterId), st = STYLES[f.stamp], sp = stampSpec(stamp); if (!st || !sp) return null;
  const ctx = canvas.getContext("2d"); cap *= dpr;
  // same cut as a portrait photo (box <= 45% of the long edge = 18.75 glyph heights), so long names preview as they print
  const fit = fitText(ctx, st, stampText(sp.name, f.stamp) || "SNAPQUEST", cap, cap * (0.45 * 4 / 3 / 0.032 - 1.2));
  const t = fit.t, len = fit.len; cap = fit.cap;
  const [up, down] = st.ext(ctx, t, cap), padT = cap * 0.42, padL = cap * 0.6;
  canvas.width = Math.ceil(len + 2 * padL) + 2; canvas.height = Math.ceil(up + down + 2 * padT) + 2;
  canvas.style.width = canvas.width / dpr + "px"; canvas.style.height = canvas.height / dpr + "px";
  ctx.save(); ctx.translate(1 + padL, 1 + padT + up); drawBoxed(ctx, st, t, cap, len, sp); ctx.restore();
  return canvas;
}
// the stamp alone on a transparent w x h canvas (the viewfinder), for a photo whose short / long edges are S / L in
// viewfinder pixels: the live preview composites it over the frame (WebGL texture / 2D drawImage)
export function stampLayer(filterId, stamp, w, h, S, L) {
  const sp = stampSpec(stamp);
  if (!getFilter(filterId).stamp || !sp || !stampText(sp.name)) return null;
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return drawStamp(c.getContext("2d"), c.width, c.height, filterId, sp, { S: S || Math.min(c.width, c.height), L: L || Math.max(c.width, c.height) }) ? c : null;
}
