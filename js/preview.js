// Live viewfinder: each frame, the camera <video> is drawn into a canvas and run through the SAME pixel
// pipeline as the baked photo (filters.js shadePixels + fxLayers). Nothing is blended over the <video> with CSS:
// iOS Safari composites <video> in its own layer, so mix-blend-mode layers / CSS filter on it rendered as flat grey.
// The <video> stays in the DOM, playing and laid out under the canvas (iOS needs that to keep decoding frames).
// If the canvas path ever throws, the viewfinder falls back to the raw, unfiltered video (class "raw").
import { shadePixels, fxLayers, drawLayers } from "./filters.js";

const MAX_EDGE = 720, MIN_DT = 1000 / 30; // cap work: <=720 px long edge, <=30 fps
const NOISE = 1 << 16, noise = new Float32Array(NOISE);
for (let i = 0; i < NOISE; i++) noise[i] = Math.random() - 0.5;

export class Preview {
  // state() -> { filterId, leak, zoom (digital crop factor), mirror }
  constructor(video, canvas, box, state) {
    this.video = video; this.canvas = canvas; this.box = box; this.state = state;
    this.ctx = null; this.on = false; this.raf = 0; this.last = 0; this.q = 1; this.cost = 0; this.frames = 0;
    this.layers = null; this.layerKey = ""; this.failed = false;
    this.loop = this.loop.bind(this);
  }
  start() { if (this.on || this.failed) return; this.on = true; this.raf = requestAnimationFrame(this.loop); }
  stop() { this.on = false; cancelAnimationFrame(this.raf); }
  fail(e) {
    this.failed = true; this.stop(); this.box.classList.add("raw");
    try { console.warn("preview fallback to raw video", e); } catch {}
  }
  loop(ts) {
    if (!this.on) return;
    this.raf = requestAnimationFrame(this.loop);
    if (document.visibilityState === "hidden" || ts - this.last < MIN_DT) return;
    const v = this.video;
    if (!v.videoWidth || v.readyState < 2) return;
    this.last = ts;
    try { this.render(); } catch (e) { this.fail(e); }
  }
  render() {
    const v = this.video, c = this.canvas, st = this.state();
    const bw = this.box.clientWidth, bh = this.box.clientHeight; if (!bw || !bh) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = bw * dpr, H = bh * dpr; const k = Math.min(1, (MAX_EDGE * this.q) / Math.max(W, H));
    W = Math.max(2, Math.round(W * k)); H = Math.max(2, Math.round(H * k));
    if (!this.ctx) this.ctx = c.getContext("2d", { willReadFrequently: true, alpha: false });
    if (!this.ctx) throw new Error("no 2d context");
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const t0 = performance.now(), g = this.ctx;
    // object-fit: cover crop of the video, then the digital zoom (centre crop), then mirror (front camera)
    const vw = v.videoWidth, vh = v.videoHeight, s = Math.max(W / vw, H / vh) * (st.zoom || 1);
    const sw = Math.min(vw, W / s), sh = Math.min(vh, H / s), sx = (vw - sw) / 2, sy = (vh - sh) / 2;
    g.setTransform(st.mirror ? -1 : 1, 0, 0, 1, st.mirror ? W : 0, 0);
    g.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const im = g.getImageData(0, 0, W, H);
    let ni = (Math.random() * NOISE) | 0; // animated grain: random start in a fixed noise table
    shadePixels(im.data, W, H, st.filterId, () => noise[(ni = (ni + 1) & (NOISE - 1))]);
    g.putImageData(im, 0, 0);
    const key = `${st.filterId}|${W}x${H}|${st.leak ? JSON.stringify(st.leak) : ""}`;
    if (key !== this.layerKey) { this.layers = fxLayers(st.filterId, st.leak, W, H); this.layerKey = key; c.dataset.layers = key; }
    drawLayers(g, this.layers, W, H);
    c.dataset.f = st.filterId; c.dataset.zoom = String(st.zoom || 1); c.dataset.frames = String(this.frames + 1); c.dataset.cost = String(Math.round(this.cost || 0));
    // keep >= ~20 fps: if a frame costs too much, lower the preview resolution (never below ~40%)
    const dt = performance.now() - t0; this.cost = this.cost ? this.cost * 0.85 + dt * 0.15 : dt; this.frames++;
    if (this.frames > 8 && this.frames % 15 === 0) {
      if (this.cost > 38 && this.q > 0.4) { this.q = Math.max(0.4, this.q * 0.8); this.layerKey = ""; }
      else if (this.cost < 14 && this.q < 1) { this.q = Math.min(1, this.q * 1.15); this.layerKey = ""; }
    }
    if (this.frames === 1) this.box.classList.add("pv-on");
  }
}
