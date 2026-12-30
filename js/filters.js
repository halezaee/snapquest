// Film looks. One definition drives both the live preview and the baked photo:
//  - colour: a chain of CSS filter functions. The preview puts it on the <video> as a CSS filter;
//    the bake applies the same maths per pixel (iOS Safari has no ctx.filter).
//  - tone: per-channel "multiply" (warm highlights) then "screen" (lifted, tinted blacks). Preview: blend layers.
//  - grain: overlay-blended noise (strongest in midtones, like film). Preview: animated noise canvas.
//  - vignette + light leak: drawn by the same functions onto a canvas, multiplied / screened on top.
export const FILTERS = [
  { id: "dazz", label: "DAZZ",
    css: [["contrast", 1.06], ["saturate", 1.04], ["sepia", 0.22], ["brightness", 1.03]],
    mult: [255, 240, 210], screen: [18, 32, 30], grain: 0.15, clump: true, vignette: 0.42, leak: true },
  { id: "vivid", label: "VIVID",
    css: [["contrast", 1.12], ["saturate", 1.5], ["brightness", 1.05]],
    mult: null, screen: null, grain: 0.05, clump: false, vignette: 0, leak: false },
  { id: "bw", label: "B&W",
    css: [["grayscale", 1], ["contrast", 1.45], ["brightness", 0.96]],
    mult: null, screen: null, grain: 0.09, clump: false, vignette: 0.18, leak: false },
];
export const DEFAULT_FILTER = "dazz";
export const getFilter = (id) => FILTERS.find((f) => f.id === id) || FILTERS[0];
export const cssFilter = (f) => f.css.map(([n, v]) => `${n}(${v})`).join(" ");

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
const matrixFor = (f) => f.css.reduce((M, [n, a]) => mul(opMatrix(n, a), M), I());
// per-channel tone LUT: multiply, then screen (same order as the preview layers)
function toneLut(f) {
  const L = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  for (let ch = 0; ch < 3; ch++) for (let v = 0; v < 256; v++) {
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
export function drawLeak(ctx, w, h, p) {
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
// noise tile for the preview grain layer (overlay blend: grey 128 = no change)
export function drawNoise(ctx, w, h, amp, clump) {
  const im = ctx.createImageData(w, h), d = im.data; let s = (Math.random() * 4294967295) >>> 0;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = 128 + (rnd() - 0.5) * 2 * amp * 255; const i = (y * w + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  if (clump) { ctx.imageSmoothingEnabled = false; ctx.drawImage(ctx.canvas, 0, 0, w / 2, h / 2, 0, 0, w, h); }
}

// ---- bake: the whole look into a canvas, in place ----
export function bake(canvas, filterId, leak) {
  const f = getFilter(filterId), w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  const M = matrixFor(f).map((v, i) => (i % 4 === 3 ? v * 255 : v));
  const [Lr, Lg, Lb] = toneLut(f);
  const amp = f.grain * 4; // overlay blend: delta = 2*min(b,1-b)*(noise-0.5), noise-0.5 in ±grain
  let s = (Math.random() * 4294967295) >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 - 0.5; };
  const cw = (w + 1) >> 1, row = new Float32Array(cw);
  for (let y = 0; y < h; y++) {
    if (f.clump && !(y & 1)) for (let i = 0; i < cw; i++) row[i] = rnd();
    let p = y * w * 4;
    for (let x = 0; x < w; x++, p += 4) {
      const r = d[p], g = d[p + 1], b = d[p + 2];
      let R = M[0] * r + M[1] * g + M[2] * b + M[3], G = M[4] * r + M[5] * g + M[6] * b + M[7], B = M[8] * r + M[9] * g + M[10] * b + M[11];
      R = Lr[R < 0 ? 0 : R > 255 ? 255 : R | 0]; G = Lg[G < 0 ? 0 : G > 255 ? 255 : G | 0]; B = Lb[B < 0 ? 0 : B > 255 ? 255 : B | 0];
      const n = (f.clump ? row[x >> 1] * 0.7 + rnd() * 0.3 : rnd()) * amp;
      d[p] = R + n * (R < 128 ? R : 255 - R); d[p + 1] = G + n * (G < 128 ? G : 255 - G); d[p + 2] = B + n * (B < 128 ? B : 255 - B);
    }
  }
  ctx.putImageData(im, 0, 0);
  const layer = (draw, op) => {
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w / 4)); c.height = Math.max(1, Math.round(h / 4));
    draw(c.getContext("2d"), c.width, c.height);
    ctx.save(); ctx.globalCompositeOperation = op; ctx.imageSmoothingEnabled = true; ctx.drawImage(c, 0, 0, w, h); ctx.restore();
  };
  if (f.vignette) layer((c, W, H) => drawVignette(c, W, H, f.vignette), "multiply");
  if (f.leak && leak) layer((c, W, H) => drawLeak(c, W, H, leak), "screen");
  return canvas;
}

// little sample scene (shown in the filter buttons before the camera is live)
export function sampleScene(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#6fc0f0"); g.addColorStop(0.62, "#c4e9fc"); g.addColorStop(0.62, "#3f9a52"); g.addColorStop(1, "#2a6b3a");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#ffd93b"; ctx.fillRect(w * 0.62, h * 0.14, w * 0.2, h * 0.2);
  ctx.fillStyle = "#ff6b5b"; ctx.fillRect(w * 0.16, h * 0.38, w * 0.26, h * 0.3);
  ctx.fillStyle = "#17172b"; ctx.fillRect(w * 0.24, h * 0.5, w * 0.1, h * 0.18);
  ctx.fillStyle = "#fff"; ctx.fillRect(w * 0.1, h * 0.12, w * 0.22, h * 0.07);
}
