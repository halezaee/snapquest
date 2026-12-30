// Film looks. One definition drives both the live preview and the baked photo. The photo is baked here on the CPU
// (shadePixels + fxLayers); the live preview (js/preview.js) runs the same maths in a WebGL shader fed by
// glParams() and the same fxLayers canvases (2D fallback: shadePixels per frame, as before):
//  - colour: a 3x4 colour matrix -- either fitted ("matrix", v1.0.10) or built from a chain of CSS filter functions
//    ("css", applied as their Filter Effects matrices per pixel; never CSS filter on <video> or ctx.filter: iOS breaks / lacks them).
//  - tone: a per-channel tone curve as a 256-entry LUT -- fitted knots ("curves": 18 values per channel at 0,15,..,255,
//    linearly interpolated) or the old multiply/screen pair ("mult"/"screen").
//  - ca: radial RGB fringing (R sampled slightly outside, B slightly inside the pixel), before the matrix.
//  - grain: overlay-blended noise (strongest in midtones, like film).
//  - vignette + light leak: canvas layers composited with multiply / screen (canvas blend modes, not CSS mix-blend-mode).
//  - stamp (v1.0.14): "EVENT NAME - DD.MM.YYYY" in an orange 7-segment LCD font (DSEG14) with a soft glow, no box, the same on
//    every filter, along the photo's left edge reading bottom-to-top; drawn after the look, so grade / grain never touch it.
//  - soft (VIVID v2): a blurred copy of the frame (box-downsampled to SOFT_EDGE px on the long edge, 9-tap gaussian, bilinear
//    back up) mixed in before the matrix ("mix": diffusion, softer local contrast) and its highlights screened on after the
//    curve ("glow" above luma "thr", coloured by the blurred frame x "tint": halation around lights). The shader builds the
//    same small image in two tiny framebuffers (js/preview.js).
// v1.0.10: DAZZ fitted by least squares to Dazz Cam reference shots (work/dazzfit/). VIVID v2 (v1.0.21): no before/after pairs,
// so it is fitted by statistics to Hale's 4 reference photos (neutral-surface tint per luma band, black/white points, chroma
// percentiles; work/vividfit/): teal-cool blacks (~4-6), green-cream compressed highlights (white ~ 215/244/235), sat x1.6,
// soft diffusion + highlight glow, fine (unclumped) grain, slight vignette. (v1.0.10-1.0.20 Vivid = Kodak Grain fit, faded 36..218.)
export const FILTERS = [
  { id: "dazz", label: "DAZZ",
    matrix: [[0.9856,0.0533,-0.0288,-0.0048],[-0.0829,1.0513,0.0177,0.0076],[-0.0773,0.1125,0.9777,-0.0048]],
    curves: [[15.7,16.8,26.3,39.2,51.4,65.8,82.1,97.4,111.5,130.0,148.4,164.5,175.2,195.9,215.6,234.9,247.4,255.0],[15.8,15.8,23.0,35.0,47.5,63.4,80.5,98.3,114.9,135.3,157.7,171.5,191.1,210.6,227.0,242.3,252.3,255.0],[7.8,9.7,18.9,29.0,41.0,57.0,73.4,92.4,112.4,139.5,160.8,176.4,202.0,217.3,232.0,244.2,253.6,255.0]],
    grain: 0.045, clump: true, vignette: 0.15, leak: 0.2 },
  { id: "vivid", label: "VIVID",   // v2 (v1.0.21): fitted to Hale's reference look by statistics (work/vividfit/)
    matrix: [[1.4724,-0.4291,-0.0433,0],[-0.1276,1.1709,-0.0433,0],[-0.1276,-0.4291,1.5567,0]],   // saturation x1.6 (Rec.709 luma kept)
    curves: [[0.0,11.2,24.4,38.3,54.2,69.4,84.7,98.9,112.1,125.3,138.5,151.3,162.9,175.3,186.8,197.9,209.7,224.2],[4.5,20.8,34.0,48.2,64.4,79.5,94.5,108.6,122.8,137.1,151.4,165.7,179.1,193.5,206.8,220.2,234.5,250.7],[6.0,19.9,31.8,44.5,59.0,72.9,86.9,99.9,113.5,127.0,140.6,154.6,167.9,182.2,195.8,211.0,227.4,245.0]],
    soft: { mix: 0.15, thr: 190, glow: 0.3, tint: [1, 0.95, 0.8] }, grain: 0.06, clump: false, vignette: 0.1, leak: 0 },
  { id: "bw", label: "B&W",
    css: [["grayscale", 1], ["contrast", 1.45], ["brightness", 0.96]],
    mult: null, screen: null, grain: 0.027, clump: false, vignette: 0.18, leak: 0 },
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
  return { M: matrixFor(f), lut, amp: f.grain * 4, clump: !!f.clump, ca: f.ca || 0, soft: f.soft || null };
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
// ---- soft (VIVID v2): the blurred small copy of the frame, shared maths with the shader ----
export const SOFT_EDGE = 160, SOFT_W = [0.2504, 0.20598, 0.11464, 0.04318, 0.011]; // gaussian sigma 1.6 small px, taps 0..4 (sum 1)
export const softSize = (w, h) => { const k = SOFT_EDGE / Math.max(w, h); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
// box-downsample RGBA d (w x h) to sw x sh, then separable 9-tap gaussian (edges clamped) -> Float32Array RGB
export function softMap(d, w, h) {
  const [sw, sh] = softSize(w, h), S = new Float32Array(sw * sh * 3), T = new Float32Array(sw * sh * 3);
  for (let j = 0; j < sh; j++) {
    const y0 = Math.floor(j * h / sh), y1 = Math.max(y0 + 1, Math.floor((j + 1) * h / sh));
    for (let i = 0; i < sw; i++) {
      const x0 = Math.floor(i * w / sw), x1 = Math.max(x0 + 1, Math.floor((i + 1) * w / sw)); let r = 0, g = 0, b = 0;
      for (let y = y0; y < y1; y++) { let p = (y * w + x0) * 4; for (let x = x0; x < x1; x++, p += 4) { r += d[p]; g += d[p + 1]; b += d[p + 2]; } }
      const n = (x1 - x0) * (y1 - y0), q = (j * sw + i) * 3; S[q] = r / n; S[q + 1] = g / n; S[q + 2] = b / n;
    }
  }
  const pass = (src, dst, dx, dy) => {
    for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) for (let c = 0; c < 3; c++) {
      let v = src[(j * sw + i) * 3 + c] * SOFT_W[0];
      for (let t = 1; t < 5; t++) {
        const ia = Math.min(sw - 1, i + t * dx), ja = Math.min(sh - 1, j + t * dy), ib = Math.max(0, i - t * dx), jb = Math.max(0, j - t * dy);
        v += (src[(ja * sw + ia) * 3 + c] + src[(jb * sw + ib) * 3 + c]) * SOFT_W[t];
      }
      dst[(j * sw + i) * 3 + c] = v;
    }
  };
  pass(S, T, 1, 0); pass(T, S, 0, 1);
  return { m: S, sw, sh };
}
// (fringe ->) [soft mix ->] colour matrix -> tone LUT -> [glow ->] overlay grain, in place on RGBA pixels. rnd() returns -0.5..0.5.
export function shadePixels(d, w, h, filterId, rnd) {
  const f = getFilter(filterId), { M, L: [Lr, Lg, Lb], amp } = prep(f); // overlay: delta = 2*min(b,1-b)*(noise-0.5)
  if (f.ca) fringe(d, w, h, f.ca);
  const cw = (w + 1) >> 1, row = new Float32Array(cw), clump = f.clump;
  // soft: bilinear lookup of the small blurred copy at pixel centres (texel centres at (i + 0.5) / sw, like GL LINEAR + CLAMP)
  const so = f.soft, sm = so ? softMap(d, w, h) : null, sb = new Float32Array(3);
  let XI = null, XF = null, sw = 0, sh = 0;
  if (so) {
    sw = sm.sw; sh = sm.sh; XI = new Int32Array(w * 2); XF = new Float32Array(w);
    for (let x = 0; x < w; x++) { let u = (x + 0.5) * sw / w - 0.5; u = u < 0 ? 0 : u > sw - 1 ? sw - 1 : u; const i0 = u | 0; XI[x * 2] = i0; XI[x * 2 + 1] = Math.min(sw - 1, i0 + 1); XF[x] = u - i0; }
  }
  const sMix = so ? so.mix : 0, sThr = so ? so.thr : 0, sGl = so ? so.glow / (255 - so.thr) / 255 : 0, tR = so ? so.tint[0] : 0, tG = so ? so.tint[1] : 0, tB = so ? so.tint[2] : 0;
  const m0 = M[0], m1 = M[1], m2 = M[2], m3 = M[3], m4 = M[4], m5 = M[5], m6 = M[6], m7 = M[7], m8 = M[8], m9 = M[9], m10 = M[10], m11 = M[11];
  for (let y = 0; y < h; y++) {
    if (clump && !(y & 1)) for (let i = 0; i < cw; i++) row[i] = rnd();
    let p = y * w * 4, r0 = 0, r1 = 0, fy = 0;
    if (so) { let v = (y + 0.5) * sh / h - 0.5; v = v < 0 ? 0 : v > sh - 1 ? sh - 1 : v; const j0 = v | 0; r0 = j0 * sw; r1 = Math.min(sh - 1, j0 + 1) * sw; fy = v - j0; }
    for (let x = 0; x < w; x++, p += 4) {
      let r = d[p], g = d[p + 1], b = d[p + 2], gl = 0;
      if (so) {
        const a0 = (r0 + XI[x * 2]) * 3, a1 = (r0 + XI[x * 2 + 1]) * 3, b0 = (r1 + XI[x * 2]) * 3, b1 = (r1 + XI[x * 2 + 1]) * 3, fx = XF[x], M_ = sm.m;
        for (let c = 0; c < 3; c++) { const t = M_[a0 + c] + (M_[a1 + c] - M_[a0 + c]) * fx, u = M_[b0 + c] + (M_[b1 + c] - M_[b0 + c]) * fx; sb[c] = t + (u - t) * fy; }
        r += (sb[0] - r) * sMix; g += (sb[1] - g) * sMix; b += (sb[2] - b) * sMix;
        const ly = 0.2126 * sb[0] + 0.7152 * sb[1] + 0.0722 * sb[2]; gl = ly > sThr ? (ly - sThr) * sGl : 0;
      }
      let R = m0 * r + m1 * g + m2 * b + m3, G = m4 * r + m5 * g + m6 * b + m7, B = m8 * r + m9 * g + m10 * b + m11;
      R = Lr[R < 0 ? 0 : R > 255 ? 255 : R | 0]; G = Lg[G < 0 ? 0 : G > 255 ? 255 : G | 0]; B = Lb[B < 0 ? 0 : B > 255 ? 255 : B | 0];
      if (gl > 0) { R = 255 - (255 - R) * (1 - gl * sb[0] * tR); G = 255 - (255 - G) * (1 - gl * sb[1] * tG); B = 255 - (255 - B) * (1 - gl * sb[2] * tB); }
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
  if (stamp) drawStamp(ctx, w, h, stamp);
  return canvas;
}

// ---- stamp (v1.0.14): event name + event date, like a film camera's date imprint ----
// One style on every filter: orange DSEG14 Classic Bold (fonts/dseg14.woff2, OFL) 14-segment LCD, soft orange glow, no box.
// Rotated 90 degrees, reading bottom-to-top along the left edge of the photo as saved, starting near the bottom-left corner.
// Text = NAME + " - " + DD.MM.YYYY (events.event_date = the event's day in Asia/Kuala_Lumpur). Long names: shrink (to 60%),
// then the NAME part is cut with ".." -- the date is always kept whole. Upper-cased, accents stripped, "&" -> "+",
// emoji and every character the LCD font has no glyph for are removed.
// (v1.0.10-1.0.13 had per-filter fonts / a coloured box; the host colour settings are gone.)
let fontP = null, fontOK = false;
export const stampFontsReady = () => fontOK;
export function loadStampFonts() {
  if (fontP) return fontP;
  if (typeof FontFace === "undefined" || !document.fonts) return Promise.reject(new Error("no FontFace"));
  fontP = new FontFace("SQLcd", `url(${new URL("../fonts/dseg14.woff2", import.meta.url).href})`, { weight: "400" }).load()
    .then((ff) => { document.fonts.add(ff); fontOK = true; }, (e) => { fontP = null; throw e; });
  return fontP;
}
// resolves true once the LCD font is usable (false after the timeout / on error: the stamp then uses a fallback font)
export function stampFonts(timeout = 4000) {
  if (fontOK) return Promise.resolve(true);
  return Promise.race([loadStampFonts().then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), timeout))]);
}
// characters DSEG14 draws (its cmap, upper-cased; "!" is its full-width blank, so a typed "!" is dropped)
const LCD_OK = /[A-Z0-9 "$%'()*+,\-./:<=>?@\\^_`|~]/;
export function stampText(name) {
  const s = String(name || "").normalize("NFC")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}\u200D\uFE0E\uFE0F\u20E3]/gu, "")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, " ").toUpperCase()
    .normalize("NFD").replace(/\p{M}/gu, "").replace(/ß/g, "SS").replace(/&/g, "+");
  return Array.from(s).filter((c) => LCD_OK.test(c)).join("").replace(/\s+/g, " ").trim();
}
// "2026-12-12" (or a Date / ISO timestamp) -> "12.12.2026"; "" when it is not a date
export function stampDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}
// stamp = { name, date } (date "YYYY-MM-DD") or a plain name string -> { name, date } cleaned, or null when nothing is left
export function stampSpec(stamp) {
  if (!stamp) return null;
  const o = typeof stamp === "object" ? stamp : { name: stamp };
  const name = stampText(o.name), date = stampDate(o.date);
  return name || date ? { name, date } : null;
}
const join = (name, date) => (name && date ? name + " - " + date : name || date);
// DSEG: a space is narrow, its full-width blank is "!"; "." has no width (the decimal point of the glyph before it),
// so ".." would stack on one glyph -> ".!." shows two dots
const lcdGlyphs = (t) => t.replace(/\.\./g, ".!.").replace(/ /g, "!");
const ORANGE = "#ffa53c", CORE = "rgba(255,214,150,0.55)", GLOW = "rgba(255,84,16,0.9)";
const FONT = "SQLcd, 'Courier New', monospace";
let capR = 0;
function capRatio(ctx) { // height of "8" / font size, measured once the font is in
  if (capR && fontOK) return capR;
  ctx.save(); ctx.font = `100px ${FONT}`; const m = ctx.measureText("8"); ctx.restore();
  const r = (m.actualBoundingBoxAscent || 72) / 100; return (capR = r > 0.3 && r < 1.2 ? r : 0.72);
}
const fontAt = (ctx, cap) => `${cap / capRatio(ctx)}px ${FONT}`;
function measure(ctx, t, cap) { ctx.font = fontAt(ctx, cap); return ctx.measureText(lcdGlyphs(t)).width; }
function drawLcd(ctx, t, cap) {
  ctx.font = fontAt(ctx, cap); ctx.textBaseline = "alphabetic"; t = lcdGlyphs(t);
  ctx.lineJoin = "round"; ctx.lineWidth = cap * 0.07; ctx.strokeStyle = ORANGE;          // segments a bit bolder
  ctx.shadowColor = GLOW; ctx.shadowBlur = cap * 0.55; ctx.fillStyle = ORANGE; ctx.fillText(t, 0, 0); ctx.strokeText(t, 0, 0);
  ctx.shadowBlur = 0; ctx.globalAlpha = 0.6; ctx.fillStyle = CORE; ctx.fillText(t, 0, 0); ctx.globalAlpha = 1;
}
// geometry relative to the photo, so any resolution gives the same picture; returns what it drew (debug/tests).
// ref = { S, L }: the photo's short / long edge in this canvas's pixels, when the canvas is only a window of the photo
// (the live viewfinder shows a crop: its stamp keeps the photo's size but sits at the left / bottom edge of what is visible)
export function stampFit(ctx, w, h, stamp, ref) {
  const sp = stampSpec(stamp); if (!sp) return null;
  const S = ref ? ref.S : Math.min(w, h), L = ref ? ref.L : Math.max(w, h);
  const cap0 = S * 0.0224, left = S * 0.045, bottom = S * 0.11;
  const maxLen = Math.max(cap0 * 6, Math.min(L * 0.7, h - bottom - S * 0.04));
  let name = sp.name, t = join(name, sp.date), cap = cap0, len = measure(ctx, t, cap);
  if (len > maxLen) { cap = Math.max(cap0 * 0.6, cap0 * maxLen / len); len = measure(ctx, t, cap); }
  if (len > maxLen && name) {          // cut the NAME, keep " - DD.MM.YYYY"
    const cs = Array.from(name);
    while (cs.length > 1 && measure(ctx, join(cs.join("").trimEnd() + "..", sp.date), cap) > maxLen) cs.pop();
    name = cs.join("").trimEnd() + ".."; t = join(name, sp.date); len = measure(ctx, t, cap);
  }
  return { text: t, name, date: sp.date, cap, len, left, bottom, x: left, y: h - bottom - len, w: cap, h: len };
}
export function drawStamp(ctx, w, h, stamp, ref) {
  ctx.save();
  const r = stampFit(ctx, w, h, stamp, ref);
  if (r) {
    ctx.globalCompositeOperation = "source-over";
    ctx.translate(r.left + r.cap, h - r.bottom); ctx.rotate(-Math.PI / 2);   // local +x = up the left edge, glyph tops face left
    drawLcd(ctx, r.text, r.cap);
  }
  ctx.restore();
  return r;
}
// the stamp alone on a transparent w x h canvas (the viewfinder), for a photo whose short / long edges are S / L in
// viewfinder pixels: the live preview composites it over the frame (WebGL texture / 2D drawImage)
export function stampLayer(stamp, w, h, S, L) {
  if (!stampSpec(stamp)) return null;
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return drawStamp(c.getContext("2d"), c.width, c.height, stamp, { S: S || Math.min(c.width, c.height), L: L || Math.max(c.width, c.height) }) ? c : null;
}
