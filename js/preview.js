// Live viewfinder (v1.0.8). The camera <video> stays in the DOM, playing and laid out under canvas#pv (iOS needs that
// to keep decoding frames); nothing is blended over the <video> with CSS (iOS Safari rendered that as flat grey).
//
//  1. WebGL (default): each animation frame the current video frame is uploaded as a texture and drawn through a
//     fragment shader that does the SAME look as the baked photo: filters.js colour matrix -> tone LUT (the exact
//     per-filter table, as a 256x1 texture) -> overlay grain (hash noise, new seed every frame) -> vignette (multiply)
//     -> Dazz light leak (screen; the fxLayers canvases of the leak the next photo gets, uploaded as textures)
//     -> event stamp (v1.0.14: orange LCD "NAME - DD.MM.YYYY", glow, no box; filters.js stampLayer canvas drawn in PHOTO coordinates, mapped onto the part of the
//     photo the viewfinder shows, so it sits exactly where the saved photo will have it). Vivid's RGB fringing = 3 taps.
//     Vivid v2 "soft" (diffusion + highlight glow): the frame is box-sampled into a tiny framebuffer (filters.js softSize,
//     160 px long edge; 4x4 taps per texel), blurred with the same 9-tap gaussian in two passes (H then V), and the main
//     shader mixes / screens it exactly like shadePixels does.
//     Cover-fit, 2x digital crop and the front-camera mirror are texture coordinates. Canvas = viewfinder CSS size x
//     min(devicePixelRatio, 2). No per-frame readback (one tiny sanity readback at frame 12: a black GL image while
//     the camera is not black means the GPU path is broken on this device -> 2D).
//  2. 2D canvas fallback (no WebGL, shader error, black GL output, context lost and not restored): the v1.0.6 CPU path
//     (shadePixels + fxLayers per frame, <=30 fps, <=720 px, adaptive downscale) on a fresh canvas element.
//  3. If that throws too: .viewfinder.raw = the raw, unfiltered video.
// Stats for tests/debug live in canvas._pv (a JS object, not DOM attributes, so nothing restyles per frame).
import { shadePixels, fxLayers, drawLayers, glParams, stampLayer, stampFontsReady, stampSpec, softSize, SOFT_W } from "./filters.js";

const MAX_EDGE = 720, MIN_DT = 1000 / 30;   // 2D fallback: <=720 px long edge, <=30 fps
const GL_MAX_EDGE = 2048;                     // GL: viewfinder size x dpr(<=2), capped for big tablets
const NOISE = 1 << 16, noise = new Float32Array(NOISE);
for (let i = 0; i < NOISE; i++) noise[i] = Math.random() - 0.5;

const VS = `attribute vec2 p; varying vec2 v;
void main() { v = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
// v: 0..1 with (0,0) = top-left of the viewfinder; textures are uploaded unflipped (row 0 = top), so v samples them directly
const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
uniform sampler2D uVid, uLut, uVig, uLeak, uStamp, uSoft;
uniform float uHasSoft, uSMix, uSThr, uSGlow; uniform vec3 uSTint;   // filters.js soft (Vivid v2)
uniform vec4 uStXf;           // photo uv = uStXf.xy + view uv * uStXf.zw (stamp layer)
uniform float uCa, uHasStamp;
uniform vec4 uSrc;            // video uv = uSrc.xy + view uv * uSrc.zw (cover fit + digital zoom)
uniform float uMirror, uAmp, uClump, uHasVig, uHasLeak;
uniform vec3 uM0, uM1, uM2, uOff; // filters.js 3x4 matrix rows + offsets (0..1 units)
uniform vec2 uSeed;
float hash(vec2 q) { vec3 p3 = fract(vec3(q.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z) - 0.5; }
float lut(float x) { return (floor(clamp(x, 0.0, 1.0) * 255.0) + 0.5) / 256.0; }
void main() {
  vec2 u = vec2(uMirror > 0.5 ? 1.0 - v.x : v.x, v.y);
  vec3 c = texture2D(uVid, uSrc.xy + u * uSrc.zw).rgb;
  if (uCa > 0.0) {                                                                   // radial RGB fringing, like filters.js fringe()
    c.r = texture2D(uVid, uSrc.xy + (0.5 + (u - 0.5) * (1.0 + uCa)) * uSrc.zw).r;
    c.b = texture2D(uVid, uSrc.xy + (0.5 + (u - 0.5) * (1.0 - uCa)) * uSrc.zw).b;
  }
  vec3 sb = vec3(0.0); float gw = 0.0;
  if (uHasSoft > 0.5) {                                   // small blurred frame (framebuffer rows run bottom-up: flip v)
    sb = texture2D(uSoft, vec2(v.x, 1.0 - v.y)).rgb; c = mix(c, sb, uSMix);
    gw = max(dot(sb, vec3(0.2126, 0.7152, 0.0722)) - uSThr, 0.0) * uSGlow;
  }
  vec3 m = vec3(dot(uM0, c), dot(uM1, c), dot(uM2, c)) + uOff;
  c = vec3(texture2D(uLut, vec2(lut(m.r), 0.5)).r, texture2D(uLut, vec2(lut(m.g), 0.5)).g, texture2D(uLut, vec2(lut(m.b), 0.5)).b);
  if (gw > 0.0) c = 1.0 - (1.0 - c) * (1.0 - gw * sb * uSTint);                       // highlight glow (screen)
  vec2 px = floor(gl_FragCoord.xy);
  float n = hash(px + uSeed);
  if (uClump > 0.5) n = hash(floor(px * 0.5) + uSeed.yx + 517.0) * 0.7 + n * 0.3;  // 2x2 clumps, like shadePixels
  c = clamp(c + n * uAmp * min(c, 1.0 - c), 0.0, 1.0);                               // overlay grain
  if (uHasVig > 0.5) c *= texture2D(uVig, v).rgb;                                     // multiply
  if (uHasLeak > 0.5) c = 1.0 - (1.0 - c) * (1.0 - texture2D(uLeak, v).rgb);          // screen
  if (uHasStamp > 0.5) {                                                              // stamp: source-over
    vec2 sp = uStXf.xy + v * uStXf.zw;
    if (sp.x >= 0.0 && sp.y >= 0.0 && sp.x <= 1.0 && sp.y <= 1.0) { vec4 s = texture2D(uStamp, sp); c = mix(c, s.rgb, s.a); }
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// soft pass 1: box-sample the (cropped / zoomed / mirrored) video into the small framebuffer: 4x4 taps per texel
const FS_DOWN = `precision mediump float;
varying vec2 v;
uniform sampler2D uVid; uniform vec4 uSrc; uniform float uMirror; uniform vec2 uTx;
void main() {
  vec3 a = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 q = v + (vec2(float(i), float(j)) * 0.25 - 0.375) * uTx;
    q = vec2(uMirror > 0.5 ? 1.0 - q.x : q.x, q.y);
    a += texture2D(uVid, uSrc.xy + clamp(q, 0.0, 1.0) * uSrc.zw).rgb;
  }
  gl_FragColor = vec4(a / 16.0, 1.0);
}`;
// soft passes 2+3: 9-tap gaussian (filters.js SOFT_W) along uDir, texel centres exact (CLAMP_TO_EDGE = the CPU's clamped edges)
const VS_TC = `attribute vec2 p; varying vec2 t; void main() { t = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS_BLUR = `precision mediump float;
varying vec2 t; uniform sampler2D uTex; uniform vec2 uDir; uniform float uW[5];
void main() {
  vec3 a = texture2D(uTex, t).rgb * uW[0];
  for (int k = 1; k < 5; k++) a += (texture2D(uTex, t + uDir * float(k)).rgb + texture2D(uTex, t - uDir * float(k)).rgb) * uW[k];
  gl_FragColor = vec4(a, 1.0);
}`;

export class Preview {
  // state() -> { filterId, leak, zoom (digital crop factor), mirror }
  constructor(video, canvas, box, state) {
    this.video = video; this.canvas = canvas; this.box = box; this.state = state;
    this.mode = null; this.on = false; this.failed = false; this.raf = 0; this.last = 0;
    this.ctx = null; this.q = 1; this.cost = 0; this.frames = 0; this.shown = false;
    this.layers = null; this.layerKey = ""; this.ds = {};
    this.gl = null; this.lost = false; this.lostT = 0; this.newFrame = true; this.lastUp = 0; this.vfcOn = false;
    this.bw = 0; this.bh = 0;
    this.stats = { frames: 0, cost: 0, mode: "", why: "" };
    this.loop = this.loop.bind(this);
    this.onVfc = this.onVfc.bind(this);
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver((es) => { const r = es[es.length - 1].contentRect; this.bw = r.width; this.bh = r.height; });
      this.ro.observe(box);
    }
  }
  start() {
    if (this.on || this.failed) return;
    this.on = true; this.raf = requestAnimationFrame(this.loop);
    if (this.video.requestVideoFrameCallback && !this.vfcOn) { this.vfcOn = true; this.video.requestVideoFrameCallback(this.onVfc); }
  }
  stop() { this.on = false; cancelAnimationFrame(this.raf); }
  destroy() {
    this.stop(); this.ro?.disconnect(); clearTimeout(this.lostT);
    try { this.gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch {}
    this.gl = null;
  }
  onVfc() { this.newFrame = true; if (this.on) this.video.requestVideoFrameCallback(this.onVfc); else this.vfcOn = false; }
  setData(k, v) { if (this.ds[k] !== v) { this.ds[k] = v; this.canvas.dataset[k] = v; } }
  fail(e) {
    this.failed = true; this.stop(); this.box.classList.add("raw"); this.stats.why += " | raw: " + (e?.message || e);
    try { console.warn("preview fallback to raw video", e); } catch {}
  }
  // a canvas that once had a WebGL context can never give a 2D one: swap in a clean copy of the element
  freshCanvas() {
    const n = this.canvas.cloneNode(false); this.canvas.replaceWith(n); this.canvas = n;
    n._pv = this.stats; this.ds = {}; for (const k of Object.keys(n.dataset)) delete n.dataset[k];
  }
  to2D(why) {
    if (this.mode === "2d") return this.fail(why);
    try { console.warn("preview: WebGL off, 2D canvas fallback", why); } catch {}
    clearTimeout(this.lostT); this.lost = false;
    const gl = this.gl; this.gl = null;
    try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch {}
    this.mode = "2d"; this.stats.mode = "2d"; this.stats.why = String(why?.message || why || "");
    this.freshCanvas(); this.ctx = null; this.layerKey = ""; this.q = 1; this.cost = 0;
    this.setData("mode", "2d");
  }
  loop(ts) {
    if (!this.on) return;
    this.raf = requestAnimationFrame(this.loop);
    if (document.visibilityState === "hidden" || this.lost) return;
    const v = this.video;
    if (!v.videoWidth || v.readyState < 2) return;
    if (this.mode === null) this.pickMode();
    if (this.mode === "2d" && ts - this.last < MIN_DT) return;
    this.last = ts;
    try { this.mode === "gl" ? this.renderGL() : this.render2D(); }
    catch (e) { this.mode === "gl" ? this.to2D(e) : this.fail(e); }
  }
  pickMode() {
    let ok = false;
    try { ok = !window.__SQ_PV_NO_GL && this.initGL(); } catch (e) { this.stats.why = String(e?.message || e); ok = false; }
    if (ok) { this.mode = "gl"; this.stats.mode = "gl"; this.canvas._pv = this.stats; this.setData("mode", "gl"); }
    else { this.mode = "gl"; this.to2D(this.stats.why || "no webgl"); }
  }
  size(cap) {
    let bw = this.bw, bh = this.bh;
    if (!bw || !bh) { bw = this.box.clientWidth; bh = this.box.clientHeight; } // before the first ResizeObserver callback
    if (!bw || !bh) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = bw * dpr, H = bh * dpr; const k = Math.min(1, cap / Math.max(W, H));
    return [Math.max(2, Math.round(W * k)), Math.max(2, Math.round(H * k))];
  }
  // cover-fit crop of the video, then the digital zoom (centre crop) -- identical maths in both paths
  srcRect(W, H, zoom) {
    const v = this.video, vw = v.videoWidth, vh = v.videoHeight, s = Math.max(W / vw, H / vh) * (zoom || 1);
    const sw = Math.min(vw, W / s), sh = Math.min(vh, H / s);
    return [(vw - sw) / 2, (vh - sh) / 2, sw, sh, vw, vh];
  }
  firstFrame() {
    if (this.shown) return; this.shown = true; this.box.classList.add("pv-on");
  }
  tick(t0, W, H, st) {
    const dt = performance.now() - t0; this.cost = this.cost ? this.cost * 0.85 + dt * 0.15 : dt; this.frames++;
    this.stats.frames++; this.stats.cost = Math.round(this.cost * 10) / 10; this.stats.w = W; this.stats.h = H;
    this.setData("f", st.filterId); this.setData("zoom", String(st.zoom || 1));
  }

  // The stamp has the photo's size (the photo = the video frame, centre-cropped by the digital zoom; camera.js drawTo)
  // but the viewfinder shows a cover-fit crop of it, which can cut the photo's left edge off. So the preview draws it
  // at the left / bottom edge of what is visible: guests always see it; when the viewfinder shows the whole photo
  // width it sits exactly where the saved photo has it. xf maps view uv -> stamp-canvas uv (identity here).
  stampMap(W, H, st, sx, sy, sw, sh, vw, vh) {
    const z = st.zoom || 1, k = W / sw; // viewfinder px per video px
    const S = Math.min(vw, vh) / z * k, L = Math.max(vw, vh) / z * k;
    const sp = stampSpec(st.stamp); // { name, date } (v1.0.14: one LCD style on every filter)
    const key = `${sp ? sp.name + "|" + sp.date : ""}|${W}x${H}|${Math.round(S)}x${Math.round(L)}|${stampFontsReady()}`;
    if (key !== this.stampCanvasKey) {
      this.stampCanvas = sp ? stampLayer(sp, W, H, S, L) : null;
      this.stampCanvasKey = key; this.setData("stamp", this.stampCanvas ? (sp.name && sp.date ? sp.name + " - " + sp.date : sp.name || sp.date) : "");
    }
    return { key, canvas: this.stampCanvas, xf: [0, 0, 1, 1] };
  }

  // ---------------- WebGL ----------------
  initGL() {
    const c = this.canvas;
    const opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
      preserveDrawingBuffer: !!window.__SQ_PV_PRESERVE, powerPreference: "default" }; // preserve: test hook only (lets tests drawImage the canvas)
    const gl = c.getContext("webgl", opts) || c.getContext("experimental-webgl", opts);
    if (!gl) { this.stats.why = "no webgl context"; return false; }
    this.gl = gl;
    if (!this.glListen) {
      this.glListen = true;
      c.addEventListener("webglcontextlost", (e) => {
        if (this.mode !== "gl" || this.canvas !== c) return;
        e.preventDefault(); this.lost = true;   // allow restore; if it does not come back soon, use the 2D path
        clearTimeout(this.lostT); this.lostT = setTimeout(() => { if (this.lost && this.mode === "gl") this.to2D("context lost"); }, 2500);
      });
      c.addEventListener("webglcontextrestored", () => {
        if (this.mode !== "gl" || this.canvas !== c) return;
        clearTimeout(this.lostT);
        try { if (!this.setupGL()) throw new Error("restore setup"); this.lost = false; this.stats.restored = (this.stats.restored || 0) + 1; }
        catch (e) { this.to2D(e); }
      });
    }
    return this.setupGL();
  }
  setupGL() {
    const gl = this.gl; if (!gl || gl.isContextLost()) return false;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s)); return s; };
    const prog = (vs, fs) => { const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(pr, 0, "p"); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(pr)); return pr; };
    const pDown = prog(VS, FS_DOWN), pBlur = prog(VS_TC, FS_BLUR), pr = prog(VS, FS);
    this.P = { main: pr, down: pDown, blur: pBlur };
    this.UD = { uVid: gl.getUniformLocation(pDown, "uVid"), uSrc: gl.getUniformLocation(pDown, "uSrc"), uMirror: gl.getUniformLocation(pDown, "uMirror"), uTx: gl.getUniformLocation(pDown, "uTx") };
    this.UB = { uTex: gl.getUniformLocation(pBlur, "uTex"), uDir: gl.getUniformLocation(pBlur, "uDir") };
    gl.useProgram(pDown); gl.uniform1i(this.UD.uVid, 0);
    gl.useProgram(pBlur); gl.uniform1i(this.UB.uTex, 6); gl.uniform1fv(gl.getUniformLocation(pBlur, "uW"), new Float32Array(SOFT_W));
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const n of ["uVid", "uLut", "uVig", "uLeak", "uSrc", "uMirror", "uAmp", "uClump", "uHasVig", "uHasLeak", "uM0", "uM1", "uM2", "uOff", "uSeed", "uStamp", "uStXf", "uCa", "uHasStamp", "uSoft", "uHasSoft", "uSMix", "uSThr", "uSGlow", "uSTint"]) U[n] = gl.getUniformLocation(pr, n);
    const tex = (unit, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); return t; };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.T = { vid: tex(0, gl.LINEAR), lut: tex(1, gl.NEAREST), vig: tex(2, gl.LINEAR), leak: tex(3, gl.LINEAR), stamp: tex(4, gl.LINEAR), softA: tex(5, gl.LINEAR), softB: tex(6, gl.LINEAR) };
    gl.uniform1i(U.uVid, 0); gl.uniform1i(U.uLut, 1); gl.uniform1i(U.uVig, 2); gl.uniform1i(U.uLeak, 3); gl.uniform1i(U.uStamp, 4); gl.uniform1i(U.uSoft, 5);
    this.FB = { a: gl.createFramebuffer(), b: gl.createFramebuffer() }; this.softWH = ""; this.soft = null;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    this.U = U; this.glFilter = ""; this.layerKey = ""; this.stampKey = ""; this.vidUp = false; this.newFrame = true; this.checked = false;
    const e = gl.getError(); if (e && e !== gl.CONTEXT_LOST_WEBGL) throw new Error("gl error " + e);
    return true;
  }
  renderGL() {
    const gl = this.gl, st = this.state(), c = this.canvas, U = this.U;
    if (!gl || gl.isContextLost()) { this.lost = true; return; }
    const sz = this.size(GL_MAX_EDGE); if (!sz) return; const [W, H] = sz;
    const t0 = performance.now();
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    gl.viewport(0, 0, W, H);
    if (this.glFilter !== st.filterId) {   // filter: matrix, LUT texture, grain
      const P = glParams(st.filterId), M = P.M;
      gl.uniform3f(U.uM0, M[0], M[1], M[2]); gl.uniform3f(U.uM1, M[4], M[5], M[6]); gl.uniform3f(U.uM2, M[8], M[9], M[10]); gl.uniform3f(U.uOff, M[3], M[7], M[11]);
      gl.uniform1f(U.uAmp, P.amp); gl.uniform1f(U.uClump, P.clump ? 1 : 0); gl.uniform1f(U.uCa, P.ca);
      const so = P.soft; this.soft = so; gl.uniform1f(U.uHasSoft, so ? 1 : 0);
      if (so) { gl.uniform1f(U.uSMix, so.mix); gl.uniform1f(U.uSThr, so.thr / 255); gl.uniform1f(U.uSGlow, so.glow / (1 - so.thr / 255)); gl.uniform3f(U.uSTint, so.tint[0], so.tint[1], so.tint[2]); }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.T.lut);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, P.lut);
      this.glFilter = st.filterId;
    }
    const key = `${st.filterId}|${W}x${H}|${st.leak ? JSON.stringify(st.leak) : ""}`;
    if (key !== this.layerKey) {           // vignette + leak: the very same canvases the 2D path / bake composite
      const L = fxLayers(st.filterId, st.leak, W, H); let vig = 0, leak = 0;
      for (const [lc, op] of L) {
        const t = op === "multiply" ? this.T.vig : this.T.leak; op === "multiply" ? (vig = 1) : (leak = 1);
        gl.activeTexture(op === "multiply" ? gl.TEXTURE2 : gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lc);
      }
      gl.uniform1f(U.uHasVig, vig); gl.uniform1f(U.uHasLeak, leak);
      this.layerKey = key; this.setData("layers", key);
    }
    // video frame -> texture (only when a new frame arrived, if requestVideoFrameCallback tells us; else every frame)
    if (!this.vfcOn || this.newFrame || !this.vidUp || t0 - this.lastUp > 120) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.T.vid);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
      this.newFrame = false; this.vidUp = true; this.lastUp = t0; this.stats.uploads = (this.stats.uploads || 0) + 1;
    }
    const [sx, sy, sw, sh, vw, vh] = this.srcRect(W, H, st.zoom);
    if (this.soft) this.softPasses(W, H, [sx / vw, sy / vh, sw / vw, sh / vh], st.mirror);
    gl.uniform4f(U.uSrc, sx / vw, sy / vh, sw / vw, sh / vh);
    const sm = this.stampMap(W, H, st, sx, sy, sw, sh, vw, vh);
    if (sm.key !== this.stampKey) {
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.T.stamp);
      if (sm.canvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sm.canvas);
      gl.uniform1f(U.uHasStamp, sm.canvas ? 1 : 0); this.stampKey = sm.key;
    }
    gl.uniform4f(U.uStXf, sm.xf[0], sm.xf[1], sm.xf[2], sm.xf[3]);
    gl.uniform1f(U.uMirror, st.mirror ? 1 : 0);
    gl.uniform2f(U.uSeed, Math.random() * 997, Math.random() * 991);   // animated grain
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.tick(t0, W, H, st);
    if (this.frames === 1) { const e = gl.getError(); if (e && e !== gl.CONTEXT_LOST_WEBGL) throw new Error("gl error " + e); }
    if (this.frames === 12 && !this.checked) { this.checked = true; this.sanity(W, H); }
    this.firstFrame();
  }
  // Vivid v2 soft: video -> small framebuffer A (box sampled) -> B (horizontal blur) -> A (vertical blur); main samples A (unit 5)
  softPasses(W, H, src, mirror) {
    const gl = this.gl, [w, h] = softSize(W, H), T = this.T, FB = this.FB;
    if (this.softWH !== w + "x" + h) {
      for (const [t, fb, unit] of [[T.softA, FB.a, 5], [T.softB, FB.b, 6]]) {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); throw new Error("soft framebuffer incomplete"); }
      }
      this.softWH = w + "x" + h;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.P.down); gl.bindFramebuffer(gl.FRAMEBUFFER, FB.a);
    gl.uniform4f(this.UD.uSrc, src[0], src[1], src[2], src[3]); gl.uniform1f(this.UD.uMirror, mirror ? 1 : 0); gl.uniform2f(this.UD.uTx, 1 / w, 1 / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.useProgram(this.P.blur);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, T.softA); gl.bindFramebuffer(gl.FRAMEBUFFER, FB.b);
    gl.uniform2f(this.UB.uDir, 1 / w, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindTexture(gl.TEXTURE_2D, T.softB); gl.bindFramebuffer(gl.FRAMEBUFFER, FB.a);
    gl.uniform2f(this.UB.uDir, 0, 1 / h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindTexture(gl.TEXTURE_2D, T.softB);   // unit 6 keeps B (never sampled by main); A stays on unit 5
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(this.P.main); gl.viewport(0, 0, W, H);
  }
  // once: GL output black while the camera frame is not -> the GPU video path is broken here (seen on some old iOS builds)
  sanity(W, H) {
    const gl = this.gl, px = new Uint8Array(16 * 16 * 4);
    gl.readPixels(Math.max(0, (W >> 1) - 8), Math.max(0, (H >> 1) - 8), 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let g = 0; for (let i = 0; i < px.length; i += 4) g += px[i] + px[i + 1] + px[i + 2]; g /= 768;
    let v = 255;
    try {
      const t = document.createElement("canvas"); t.width = 8; t.height = 8; const x = t.getContext("2d", { willReadFrequently: true });
      const vv = this.video; x.drawImage(vv, vv.videoWidth * 0.4, vv.videoHeight * 0.4, vv.videoWidth * 0.2, vv.videoHeight * 0.2, 0, 0, 8, 8);
      const d = x.getImageData(0, 0, 8, 8).data; v = 0; for (let i = 0; i < d.length; i += 4) v += d[i] + d[i + 1] + d[i + 2]; v /= 192;
    } catch {}
    this.stats.check = { gl: Math.round(g), video: Math.round(v) };
    if (g < 3 && v > 20) throw new Error("webgl output black");
  }

  // ---------------- 2D canvas fallback (v1.0.6 path) ----------------
  render2D() {
    const st = this.state(), c = this.canvas;
    const sz = this.size(MAX_EDGE * this.q); if (!sz) return; const [W, H] = sz;
    if (!this.ctx) this.ctx = c.getContext("2d", { willReadFrequently: true, alpha: false });
    if (!this.ctx) throw new Error("no 2d context");
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const t0 = performance.now(), g = this.ctx;
    const [sx, sy, sw, sh] = this.srcRect(W, H, st.zoom);
    g.setTransform(st.mirror ? -1 : 1, 0, 0, 1, st.mirror ? W : 0, 0);
    g.drawImage(this.video, sx, sy, sw, sh, 0, 0, W, H);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const im = g.getImageData(0, 0, W, H);
    let ni = (Math.random() * NOISE) | 0; // animated grain: random start in a fixed noise table
    shadePixels(im.data, W, H, st.filterId, () => noise[(ni = (ni + 1) & (NOISE - 1))]);
    g.putImageData(im, 0, 0);
    const key = `${st.filterId}|${W}x${H}|${st.leak ? JSON.stringify(st.leak) : ""}`;
    if (key !== this.layerKey) { this.layers = fxLayers(st.filterId, st.leak, W, H); this.layerKey = key; this.setData("layers", key); }
    drawLayers(g, this.layers, W, H);
    const sm = this.stampMap(W, H, st, sx, sy, sw, sh, this.video.videoWidth, this.video.videoHeight);
    if (sm.canvas) { // photo uv [0,1] -> view px
      const [xo, yo, xs, ys] = sm.xf;
      g.drawImage(sm.canvas, (-xo / xs) * W, (-yo / ys) * H, W / xs, H / ys);
    }
    this.tick(t0, W, H, st);
    // keep >= ~20 fps: if a frame costs too much, lower the preview resolution (never below ~40%)
    if (this.frames > 8 && this.frames % 15 === 0) {
      if (this.cost > 38 && this.q > 0.4) { this.q = Math.max(0.4, this.q * 0.8); this.layerKey = ""; }
      else if (this.cost < 14 && this.q < 1) { this.q = Math.min(1, this.q * 1.15); this.layerKey = ""; }
    }
    this.firstFrame();
  }
}
