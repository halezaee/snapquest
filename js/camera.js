// Live camera (getUserMedia) + JPEG compression. Fallback: native camera via
// <input type=file capture=environment> (still camera-only: stale files rejected).
const FULL_EDGE = 1600, THUMB_EDGE = 480;

export class Camera {
  constructor(video) { this.video = video; this.stream = null; this.facing = "environment"; this.torchOn = false; }
  static supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  async start(facing = this.facing) {
    this.stop();
    this.facing = facing;
    const tries = [
      { video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false },
      { video: { facingMode: facing }, audio: false },
      { video: true, audio: false },
    ];
    let lastErr;
    for (const c of tries) {
      try { this.stream = await navigator.mediaDevices.getUserMedia(c); break; } catch (e) { lastErr = e; if (e.name === "NotAllowedError") break; }
    }
    if (!this.stream) throw lastErr || new Error("no_camera");
    const v = this.video;
    v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.muted = true; v.autoplay = true;
    v.srcObject = this.stream;
    await v.play().catch(() => {});
    if (!v.videoWidth) await new Promise((r) => { v.onloadedmetadata = r; setTimeout(r, 2500); });
    v.style.transform = facing === "user" ? "scaleX(-1)" : "";
    this.torchOn = false;
  }
  get track() { return this.stream?.getVideoTracks()[0] || null; }
  get hasTorch() { try { return !!this.track?.getCapabilities?.().torch; } catch { return false; } }
  async setTorch(on) {
    if (!this.hasTorch) return false;
    try { await this.track.applyConstraints({ advanced: [{ torch: !!on }] }); this.torchOn = !!on; return true; } catch { return false; }
  }
  async hasMultiple() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput").length > 1; } catch { return false; }
  }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; }
  async capture() {
    const v = this.video;
    if (!v.videoWidth) throw new Error("not_ready");
    return await compress(v, v.videoWidth, v.videoHeight, this.facing === "user");
  }
}

function drawTo(src, sw, sh, edge, mirror) {
  const s = Math.min(1, edge / Math.max(sw, sh));
  const w = Math.round(sw * s), h = Math.round(sh * s);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}
const toBlob = (c, q) => new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error("encode"))), "image/jpeg", q));

export async function compress(src, sw, sh, mirror = false) {
  const full = await toBlob(drawTo(src, sw, sh, FULL_EDGE, mirror), 0.85);
  const thumb = await toBlob(drawTo(src, sw, sh, THUMB_EDGE, mirror), 0.7);
  return { full, thumb };
}

// Native camera fallback. Returns compressed blobs, or throws "not_fresh" for old (gallery) files.
export async function fromFile(file) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("bad_file");
  const age = Date.now() - (file.lastModified || 0);
  if (!(age >= -60e3 && age < 3 * 60e3)) throw new Error("not_fresh");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.decoding = "async"; img.src = url;
    await img.decode();
    return await compress(img, img.naturalWidth, img.naturalHeight, false);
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
