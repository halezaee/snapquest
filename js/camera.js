// Live camera (getUserMedia) + lens zoom + film filter bake + JPEG compression.
// Fallback: native camera via <input type=file capture=environment> (still camera-only: stale files rejected).
import { bake, stampFonts } from "./filters.js";
const FULL_EDGE = 1600, THUMB_EDGE = 480;
const SIZE = { width: { ideal: 1920 }, height: { ideal: 1440 } };
const K_MAIN = "sq-cam-main", K_UW = "sq-cam-uw", K_UWL = "sq-cam-uwlist", K_ZOOM = "sq-cam-zoom";
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

// ---- lens detection ----
// iPhone: "Back Camera" (main), "Back Ultra Wide Camera", "Back Telephoto Camera", "Back Dual/Triple ..." (localised).
// Android: usually "camera2 N, facing back" with no lens names; some phones name the ultra-wide.
const isBack = (d) => /back|rear|environment|belakang/i.test(d.label) && !/front|user|depan|hadapan/i.test(d.label);
const lensNo = (d) => +((d.label.match(/\b(\d+)\b/) || [0, 99])[1]);
const NOT_MAIN = /ultra|wide|lebar|tele|depth|dual|dwi|triple|tiga|macro|makro|infrared|\bir\b/i;
async function videoInputs() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.label); } catch { return []; }
}
function pickMain(cams) {
  const back = cams.filter(isBack), plain = back.filter((d) => !NOT_MAIN.test(d.label));
  const exact = plain.find((d) => /^back camera$/i.test(d.label.trim()));
  return (exact || plain.sort((a, b) => lensNo(a) - lensNo(b))[0] || null)?.deviceId || null;
}
const namedUltra = (cams) => cams.find((d) => /ultra/i.test(d.label) && !/front|user|depan|dual|dwi|triple|tiga/i.test(d.label))?.deviceId || null;
// unnamed extra back lenses (Android) that might be the ultra-wide: tested once, on the first .5x tap
const uwOthers = (cams, mainId) => cams.filter((d) => d.deviceId !== mainId && isBack(d) && !/tele|macro|makro|depth|infrared|\bir\b|dual|dwi|triple|tiga/i.test(d.label)).sort((a, b) => lensNo(a) - lensNo(b));

// small zero-mean grey thumbnail of the middle part (fx) of a frame, for comparing lenses
function gray(src, fx = 1, W = 32, H = 24) {
  const vw = src.videoWidth || src.width, vh = src.videoHeight || src.height; if (!vw || !vh) return null;
  const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d", { willReadFrequently: true });
  const sw = vw * fx, sh = vh * fx; g.drawImage(src, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, a = new Float32Array(W * H); let m = 0;
  for (let i = 0; i < a.length; i++) { a[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; m += a[i]; }
  m /= a.length; let v = 0; for (let i = 0; i < a.length; i++) { a[i] -= m; v += a[i] * a[i]; }
  return v / a.length < 20 ? null : a;
}
const corr = (a, b) => { if (!a || !b) return -1; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; } return ab / Math.sqrt(aa * bb || 1); };
function grabFrame(stream) {
  return new Promise((res) => {
    const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.srcObject = stream;
    const done = () => { const full = gray(v), mids = [0.45, 0.5, 0.55, 0.6, 0.65, 0.7].map((f) => gray(v, f)); v.srcObject = null; res({ full, mids }); };
    v.play().then(() => setTimeout(done, 700)).catch(() => res({ full: null, mids: [] }));
  });
}
// the ultra-wide is the lens whose middle part looks like the whole main-lens picture
async function probeUltraWide(mainPic) {
  const found = []; let best = null, bestScore = 0;
  for (const d of uwOthers(await videoInputs(), ls.get(K_MAIN))) {
    let s = null;
    try {
      s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } }, audio: false });
      const w = s.getVideoTracks()[0]?.getCapabilities?.().width?.max || 0;
      if (w && w < 1500) continue; // macro / depth lens
      found.push(d.deviceId);
      if (mainPic) {
        const f = await grabFrame(s);
        const same = corr(mainPic, f.full), wide = Math.max(...f.mids.map((m) => corr(mainPic, m)));
        const score = wide - Math.max(same, 0);
        if (wide > 0.35 && score > 0.08 && score > bestScore) { bestScore = score; best = d.deviceId; }
      }
    } catch {} finally { s?.getTracks().forEach((t) => t.stop()); }
  }
  if (!best && found.length) best = found[0]; // picture too plain to tell: first big lens
  ls.set(K_UW, best || "none"); ls.set(K_UWL, JSON.stringify(found));
  return best;
}

export class Camera {
  constructor(video) {
    this.video = video; this.stream = null; this.facing = "environment"; this.torchOn = false;
    this.zoom = 1; this.digital = 1; this.uwId = null; this.onUw = false; this.switchedAt = 0;
    const z = +ls.get(K_ZOOM); this.backZoom = [0.5, 1, 2].includes(z) ? z : 1;
  }
  static supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  async open(constraints) {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
    this.switchedAt = Date.now();
  }
  // start the camera (facing), then apply the remembered zoom on the back camera
  async start(facing = this.facing) {
    this.stop();
    this.facing = facing; this.onUw = false; this.digital = 1;
    const mainId = facing === "environment" ? ls.get(K_MAIN) : null;
    const tries = [
      mainId && { deviceId: { exact: mainId }, ...SIZE },
      { facingMode: { ideal: facing }, ...SIZE },
      { facingMode: facing },
      true,
    ].filter(Boolean);
    let lastErr;
    for (const c of tries) {
      try { await this.open(c); break; } catch (e) { lastErr = e; if (e.name === "NotAllowedError") break; if (c === tries[0] && mainId) ls.set(K_MAIN, ""); }
    }
    if (!this.stream) throw lastErr || new Error("no_camera");
    if (facing === "environment") {
      // make sure 1x is the main back lens (not ultra-wide / telephoto / multi-lens)
      const cams = await videoInputs();
      const main = pickMain(cams), cur = this.track?.getSettings?.().deviceId;
      if (main) { ls.set(K_MAIN, main); if (main !== cur) { try { await this.open({ deviceId: { exact: main }, ...SIZE }); } catch { await this.open({ facingMode: { ideal: facing }, ...SIZE }); } } }
      const cached = ls.get(K_UW);
      this.uwId = namedUltra(cams) || (cached && cached !== "none" && cams.some((d) => d.deviceId === cached) ? cached : null);
      this.uwProbe = !this.uwId && cached !== "none" && uwOthers(cams, main).length > 0;
    } else { this.uwId = null; this.uwProbe = false; }
    await this.attach();
    this.zoom = 1;
    if (facing === "environment" && this.backZoom !== 1 && this.zooms().includes(this.backZoom)) await this.setZoom(this.backZoom).catch(() => {});
    else this.applyView();
    this.torchOn = false;
  }
  async attach() {
    const v = this.video;
    v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.muted = true; v.autoplay = true;
    v.srcObject = this.stream;
    await v.play().catch(() => {});
    if (!v.videoWidth) await new Promise((r) => { v.onloadedmetadata = r; setTimeout(r, 2500); });
  }
  get track() { return this.stream?.getVideoTracks()[0] || null; }
  zoomCaps() { try { const z = this.track?.getCapabilities?.().zoom; return z && z.max > z.min ? z : null; } catch { return null; } }
  // zoom steps this camera offers: .5x only with an ultra-wide (lens or track zoom below 0.6); none on the front camera
  zooms() {
    if (this.facing !== "environment") return [];
    const c = this.onUw ? null : this.zoomCaps();
    return this.uwId || this.uwProbe || this.onUw || (c && c.min <= 0.6) ? [0.5, 1, 2] : [1, 2];
  }
  nextZoom() { const z = this.zooms(); return z.length ? z[(z.indexOf(this.zoom) + 1) % z.length] : 1; }
  applyView() {
    const m = this.facing === "user" ? " scaleX(-1)" : "";
    this.video.style.transform = (this.digital !== 1 ? `scale(${this.digital})` : "") + m || "";
  }
  async hwZoom(z) {
    const c = this.zoomCaps(); if (!c || z < c.min - 0.01 || z > c.max + 0.01) return false;
    try { await this.track.applyConstraints({ advanced: [{ zoom: Math.min(c.max, Math.max(c.min, z)) }] }); return true; } catch { return false; }
  }
  async setZoom(z) {
    if (this.facing !== "environment") return this.zoom;
    if (z === 0.5) {
      if (!this.uwId && this.uwProbe) {
        const mainPic = gray(this.video);
        this.stop(); // many Android phones open only one lens at a time
        this.uwId = await probeUltraWide(mainPic); this.uwProbe = false;
        if (!this.uwId) { await this.reopenMain(); z = 1; }
      }
      if (this.uwId) {
        try { await this.open({ deviceId: { exact: this.uwId }, ...SIZE }); this.onUw = true; await this.attach(); this.digital = 1; this.zoom = 0.5; this.applyView(); return this.remember(); }
        catch { this.uwId = null; ls.set(K_UW, "none"); await this.reopenMain(); }
      }
      const c = this.zoomCaps();
      if (z === 0.5 && c && c.min <= 0.6 && await this.hwZoom(Math.max(c.min, 0.5))) { this.digital = 1; this.zoom = 0.5; this.applyView(); return this.remember(); }
      z = 1;
    }
    if (this.onUw) await this.reopenMain();
    if (z === 2) {
      if (await this.hwZoom(2)) this.digital = 1; else { await this.hwZoom(1); this.digital = 2; }
    } else { await this.hwZoom(1); this.digital = 1; }
    this.zoom = z; this.applyView();
    return this.remember();
  }
  remember() { this.backZoom = this.zoom; ls.set(K_ZOOM, String(this.zoom)); return this.zoom; }
  async reopenMain() {
    const id = ls.get(K_MAIN);
    try { await this.open(id ? { deviceId: { exact: id }, ...SIZE } : { facingMode: { ideal: "environment" }, ...SIZE }); }
    catch { await this.open({ facingMode: { ideal: "environment" }, ...SIZE }); }
    this.onUw = false; await this.attach();
  }
  get hasTorch() { try { return !!this.track?.getCapabilities?.().torch; } catch { return false; } }
  async setTorch(on) {
    if (!this.hasTorch) return false;
    try { await this.track.applyConstraints({ advanced: [{ torch: !!on }] }); this.torchOn = !!on; return true; } catch { return false; }
  }
  async hasMultiple() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput").length > 1; } catch { return false; }
  }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; }
  async capture(filterId, leak, stamp) {
    const v = this.video;
    if (!v.videoWidth) throw new Error("not_ready");
    // a lens that was just opened can send black frames for a moment (some Android ultra-wides)
    for (let i = 0; i < 4 && Date.now() - this.switchedAt < 2500 && isBlack(v); i++) await new Promise((r) => setTimeout(r, 300));
    return await compress(v, v.videoWidth, v.videoHeight, this.facing === "user", this.digital, filterId, leak, stamp);
  }
}
function isBlack(v) {
  try {
    const c = document.createElement("canvas"); c.width = 8; c.height = 8; const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(v, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / 192 < 4;
  } catch { return false; }
}

// draw the (digitally zoomed = centre-cropped) source into a canvas no bigger than edge
function drawTo(src, sw, sh, edge, mirror, zoom = 1) {
  const cw = sw / zoom, ch = sh / zoom, sx = (sw - cw) / 2, sy = (sh - ch) / 2;
  const s = Math.min(1, edge / Math.max(cw, ch));
  const w = Math.round(cw * s), h = Math.round(ch * s);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, sx, sy, cw, ch, 0, 0, w, h);
  return c;
}
const toBlob = (c, q) => new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error("encode"))), "image/jpeg", q));

export async function compress(src, sw, sh, mirror = false, zoom = 1, filterId = null, leak = null, stamp = null) {
  if (filterId && stamp) await stampFonts(); // never bake the event-name stamp in a fallback font if the real one can load
  const big = drawTo(src, sw, sh, FULL_EDGE, mirror, zoom);
  if (filterId) bake(big, filterId, leak, stamp);
  const full = await toBlob(big, 0.86);
  const thumb = await toBlob(drawTo(big, big.width, big.height, THUMB_EDGE, false), 0.72);
  return { full, thumb };
}

// Native camera fallback. Returns compressed blobs, or throws "not_fresh" for old (gallery) files.
export async function fromFile(file, filterId = null, leak = null, stamp = null) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("bad_file");
  const age = Date.now() - (file.lastModified || 0);
  if (!(age >= -60e3 && age < 3 * 60e3)) throw new Error("not_fresh");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.decoding = "async"; img.src = url;
    await img.decode();
    return await compress(img, img.naturalWidth, img.naturalHeight, false, 1, filterId, leak, stamp);
  } finally { URL.revokeObjectURL(url); }
}

export const isTouch = () => matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// short shutter click via WebAudio (no audio file needed)
let actx;
export function click() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const n = actx.createBufferSource(); const b = actx.createBuffer(1, 2200, actx.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    n.buffer = b; const g = actx.createGain(); g.gain.value = 0.35; n.connect(g).connect(actx.destination); n.start();
  } catch {}
  try { navigator.vibrate?.(30); } catch {}
}
