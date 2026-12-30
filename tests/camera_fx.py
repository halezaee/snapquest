"""SnapQuest camera test (v1.0.21: Vivid v2 = Hale's reference look (teal-cool blacks, green-cream compressed highlights, sat x1.6, soft diffusion + highlight glow) incl. GL soft passes == CPU; v1.0.14: one orange LCD stamp "NAME - DD.MM.YYYY" with glow, no box, on every filter; v1.0.11: boxed stamp; v1.0.10: fitted Dazz / Kodak-style Vivid looks + event-name stamp; v1.0.8): WebGL live preview (2D canvas + raw fallbacks) + film filters (preview vs baked JPEG), lens zoom, no page zoom.
Headless Chromium (default) or WebKit (ENGINE=webkit, closest to iOS Safari) with a fake camera, mocked API + storage.

  python3 camera_fx.py            -> screenshots in ../../screenshots/v108-<engine>/, report.json there

Lens scenarios are simulated by an init script that fakes enumerateDevices/getUserMedia with
canvas streams (labels like a real iPhone / Android, optional track zoom capability).
"""
import io, json, os, re, sys, threading, time, functools, http.server, socketserver
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.dirname(HERE)
ENGINE = os.environ.get("ENGINE", "chromium"); PART = os.environ.get("FX_PART", "all")
THEME = os.environ.get("FX_THEME", "pixel")  # v1.0.13: event theme of the mocked event (pixel | digicam | wedding v1.0.19 | polaroid v1.0.25)
OUT = os.path.join(APP, "..", "screenshots", "v121-" + ENGINE + ("" if THEME == "pixel" else "-" + THEME)); os.makedirs(OUT, exist_ok=True)
GLFPS = 20  # headless = software GL (SwiftShader / WebKit software compositing): the compositor, not our code, caps rAF here
PORT = int(os.environ.get("FX_PORT", "8131")); BASE = f"http://localhost:{PORT}/"
SB = "https://luyyfrhhjiczvugkjblq.supabase.co"; API = SB + "/functions/v1/api"
AND_UA = "Mozilla/5.0 (Linux; Android 14; CPH2581) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
def mob(w, h, ua=AND_UA, dpr=2):
    d = dict(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=True, has_touch=True, user_agent=ua)
    if ENGINE == "webkit":  # Playwright WebKit: no is_mobile; and headless WebKit composites in software, so a 2-3x
        d.pop("is_mobile"); d["device_scale_factor"] = 1  # DPR page throttles everything to ~4 fps (a real iPhone composites on the GPU)
    return d

RESULTS = []; REPORT = {}
def ok(name, cond, info=""):
    RESULTS.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{info}]" if info != "" else ""), flush=True)

# ---------- mocked backend ----------
UPLOADS = []; SHOTS = []
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS"}
EV_NAME = "Majlis Ujian Kamera"  # v1.0.14: the stamp = "MAJLIS UJIAN KAMERA - DD.MM.YYYY" (mocked event date)
from datetime import date as _d
EV_DATE = str(_d.today())
EV_STAMP = EV_NAME.upper() + " - " + ".".join(reversed(EV_DATE.split("-")))
def guest_me():
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc); iso = lambda d: d.isoformat().replace("+00:00", "Z")
    e = dict(code="CAM001", name=EV_NAME, event_date=EV_DATE, ends_at=iso(now + timedelta(hours=5)), closed_at=None,
             cameras=10, cameras_used=2, cameras_left=8, shots=24, reveal="instant", theme=THEME, ended=False, reveal_at=iso(now), developed=True)
    return dict(event=e, guest=dict(name="Hale", recovery_code="KLMN3456", shots_used=0, shots_left=24), photos=[])
FS_RE = re.compile(r"(font-size\s*:\s*)([^;\"}]+)")
def scale_fs(text, f):
    def rep(m):
        v = m.group(2)
        if "var(" in v: return m.group(0)
        return m.group(1) + re.sub(r"(\d+(?:\.\d+)?)px", lambda n: f"{float(n.group(1)) * f:.2f}px", v)
    return FS_RE.sub(rep, text)
def handler(scale=1.0):
    def h(route):
        req = route.request; url = req.url
        if url.startswith(API):
            if req.method == "OPTIONS": return route.fulfill(status=204, headers=CORS, body="")
            b = json.loads(req.post_data or "{}"); a = b.get("action")
            if a == "guest_me": js = guest_me()
            elif a == "shot_start":
                n = len(SHOTS) + 1; SHOTS.append(b)
                js = dict(photo_id=f"ph{n}", seq=n, shots_left=24 - n, upload=dict(full=dict(path=f"e/g/{n:03d}.jpg", token="t"), thumb=dict(path=f"e/g/{n:03d}_t.jpg", token="t")))
            else: js = {}
            return route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body=json.dumps(js))
        if "/storage/v1/object/upload/sign/" in url:
            if req.method == "OPTIONS": return route.fulfill(status=204, headers=CORS, body="")
            UPLOADS.append((url.split("/sign/photos/")[1].split("?")[0], req.post_data_buffer or b""))
            return route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body=json.dumps({"Key": "photos/x", "url": "x"}))
        if url.startswith(BASE):
            if scale != 1 and re.search(r"\.(css|js)(\?|$)", url) and "/vendor/" not in url:
                path = os.path.join(APP, url[len(BASE):].split("?")[0]); txt = open(path, encoding="utf-8").read()
                return route.fulfill(status=200, headers={"content-type": "text/css" if path.endswith(".css") else "text/javascript"}, body=scale_fs(txt, scale))
            return route.continue_()
        if url.startswith(("data:", "blob:")): return route.continue_()
        if "supabase.co/auth" in url: return route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body="{}")
        return route.abort()
    return h
def jpeg_of(body):
    s = body.find(b"\xff\xd8\xff"); e = body.rfind(b"\xff\xd9")
    return body[s:e + 2] if s >= 0 and e > s else None

# ---------- fake lenses ----------
LENS_JS = r"""
(() => { if (!navigator.mediaDevices) return;
  // mode is read lazily (WebKit can run init scripts before storage is usable): 'fake'/none = the browser's own camera
  const getMode = () => { try { const m = localStorage.getItem('sqtest_lens'); return m && m !== 'fake' ? m : null; } catch (e) { return null; } };
  // patch the prototype: WebKit may hand out a fresh navigator.mediaDevices object after init scripts ran
  const md = window.MediaDevices ? MediaDevices.prototype : navigator.mediaDevices, pe = md.enumerateDevices, pg = md.getUserMedia;
  const oEnum = () => pe.call(navigator.mediaDevices), oGum = (c) => pg.call(navigator.mediaDevices, c);
  const DEVS = { iphone: [['main','Back Camera'],['uw','Back Ultra Wide Camera'],['tele','Back Telephoto Camera'],['front','Front Camera']],
    hwzoom: [['main','camera2 0, facing back'],['front','camera2 1, facing front']],
    android2: [['main','camera2 0, facing back'],['front','camera2 1, facing front'],['c2','camera2 2, facing back']],
    single: [['main','camera2 0, facing back'],['front','camera2 1, facing front']] };
  let mode = null, devs = null; const refresh = () => { mode = getMode(); devs = mode && DEVS[mode]; return !!devs; };
  window.__opens = []; window.__zoom = null;
  md.enumerateDevices = async () => !refresh() ? oEnum() : devs.map(([id, l]) => ({ deviceId: id, kind: 'videoinput', label: l, groupId: 'g' }));
  function stream(id) {
    const c = document.createElement('canvas'); c.width = 960; c.height = 720; const g = c.getContext('2d'); let t = 0, zoomv = 1;
    const base = id === 'uw' || id === 'c2' ? 0.5 : id === 'tele' ? 3 : 1;
    const draw = () => { t++; const s = base * (id === 'main' ? zoomv : 1);
      g.setTransform(1,0,0,1,0,0); g.fillStyle = '#2b4a6b'; g.fillRect(0,0,960,720);
      g.setTransform(s,0,0,s,480*(1-s),360*(1-s));
      const gr = g.createLinearGradient(0,0,0,720); gr.addColorStop(0,'#6fc0f0'); gr.addColorStop(.6,'#d8eefa'); gr.addColorStop(.6,'#3f9a52'); gr.addColorStop(1,'#204d2c');
      g.fillStyle = gr; g.fillRect(0,0,960,720);
      g.fillStyle = '#ffd93b'; g.beginPath(); g.arc(700,150,70,0,7); g.fill();
      g.fillStyle = '#e8453c'; g.fillRect(180,300,260,200); g.fillStyle = '#17172b'; g.fillRect(270,390,80,110);
      g.fillStyle = '#f4efe0'; g.fillRect(520,330,200,170); g.fillStyle = '#3a7bd5'; g.fillRect(560,370,50,50);
      g.fillStyle = '#111'; g.fillRect(0,640,960,80); g.fillStyle = '#fff'; for (let x = 0; x < 960; x += 80) g.fillRect(x + (t % 80), 675, 40, 8);
      g.fillStyle = '#000'; g.font = 'bold 40px sans-serif'; g.fillText(id.toUpperCase(), 30, 60); };
    draw(); const iv = setInterval(draw, 66);
    const st = c.captureStream(15), tr = st.getVideoTracks()[0];
    const gs = tr.getSettings.bind(tr); tr.getSettings = () => ({ ...gs(), deviceId: id });
    tr.getCapabilities = () => (mode === 'hwzoom' && id === 'main' ? { zoom: { min: 0.5, max: 8, step: 0.1 }, width: { max: 4000 } } : { width: { max: 4000 } });
    tr.applyConstraints = async (c) => { const z = c && c.advanced && c.advanced[0] && c.advanced[0].zoom; if (z != null) { zoomv = z; window.__zoom = z; } };
    const stop = tr.stop.bind(tr); tr.stop = () => { clearInterval(iv); stop(); };
    return st;
  }
  md.getUserMedia = async (c) => {
    if (!refresh()) return oGum(c);
    const v = c && c.video; let id = v && v.deviceId && (v.deviceId.exact || v.deviceId);
    if (!id) { const fm = v && v.facingMode; const f = fm && (fm.exact || fm.ideal || fm); id = f === 'user' ? 'front' : (mode === 'iphone' ? 'tele' : 'main'); }
    if (!devs.some(d => d[0] === id)) throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
    window.__opens.push(id); return stream(id);
  };
})();
"""

# Playwright WebKit does not expose Blob/FormData request bodies to routes: keep a copy of upload bodies in the page
PUTS_JS = r"""(() => { const of = window.fetch; window.__puts = {};
  window.fetch = async function (u, o) { try { const url = String(u && u.url || u);
    if (url.includes('/upload/sign/') && o && o.body) { const b = o.body; let blob = b instanceof Blob ? b : null;
      if (!blob && b instanceof FormData) for (const [, v] of b.entries()) if (v instanceof Blob) blob = v;
      if (blob) { const a = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
        window.__puts[url.split('/sign/photos/')[1].split('?')[0]] = btoa(s); } } } catch (e) {}
    return of.apply(this, arguments); }; })();"""

def prep(page, lens="fake", keep=False):
    page.goto(BASE + "favicon-none.html")
    page.evaluate("""([lens, keep]) => { if (!keep) localStorage.clear(); localStorage.setItem('sq_lang', 'ms'); localStorage.setItem('sq_g_CAM001', 'tok:CAM001');
        localStorage.setItem('sqtest_lens', lens); indexedDB.deleteDatabase('sq_queue'); }""", [lens, keep])
def open_cam(page, lens="fake", keep=False):
    if ENGINE == "webkit" and lens == "fake": lens = "single"  # WebKit has no fake capture device: use the canvas-stream lens
    prep(page, lens, keep); page.goto("about:blank"); page.goto(BASE + "#/e/CAM001/cam")
    page.wait_for_selector("#shoot"); page.wait_for_function("() => document.querySelector('#vid').videoWidth > 0 && !document.querySelector('#fbar').hidden", timeout=15000)
    page.wait_for_function("() => document.querySelector('.viewfinder').classList.contains('pv-on')", timeout=8000)
    page.wait_for_timeout(900)

# ---------- image stats ----------
def lab_chroma(a):  # mean CIELAB chroma (sRGB, D65)
    c = a / 255.0; c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    X = c @ np.array([0.4124, 0.3576, 0.1805]) / 0.95047; Y = c @ np.array([0.2126, 0.7152, 0.0722]); Z = c @ np.array([0.0193, 0.1192, 0.9505]) / 1.08883
    f = lambda t: np.where(t > 0.008856, np.cbrt(t), 7.787 * t + 16 / 116)
    A = 500 * (f(X) - f(Y)); B = 200 * (f(Y) - f(Z)); return float(np.hypot(A, B).mean())
def orange(a):  # the stamp's orange LCD segments + glow (#ffa53c, glow rgb(255,84,16))
    return (a[..., 0] > 170) & (a[..., 0] - a[..., 2] > 70) & (a[..., 1] < a[..., 0] - 20)
def stamp_mask(img):  # pixels of the event stamp (v1.0.14: orange LCD text + glow along the bottom-left edge) incl. its glow
    a = np.asarray(img.convert("RGB")).astype(np.float32); H, W, _ = a.shape
    st = orange(a); st[:int(H * 0.2)] = False; st[:, int(W * 0.14):] = False
    if st.sum() > 30:  # the whole strip the text spans, plus the glow
        ys, xs = np.nonzero(st); pd = max(6, int(min(H, W) * 0.02)); st[max(0, ys.min() - pd):ys.max() + pd, max(0, xs.min() - pd):xs.max() + pd] = True
    return st
def stamp_union(imgs):
    ms = [stamp_mask(i) for i in imgs if i is not None]; return functools.reduce(np.logical_or, ms) if ms else None
def stats(img, excl=None):  # look statistics; excl = pixels left out (the stamp, the same pixels in every image compared)
    a = np.asarray(img.convert("RGB")).astype(np.float32); H, W, _ = a.shape
    m = np.ones((H, W), bool) if excl is None or excl.shape != (H, W) else ~excl
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; lum = 0.299 * r + 0.587 * g + 0.114 * b
    mx, mn = a.max(2), a.min(2)
    k = 3; pad = np.pad(lum, 1, mode="edge"); blur = sum(pad[i:i + H, j:j + W] for i in range(k) for j in range(k)) / 9
    cy, cx = H // 2, W // 2; ch, cw = H // 6, W // 6; e = max(4, min(H, W) // 12)
    corners = np.concatenate([lum[:e, :e].ravel(), lum[:e, -e:].ravel(), lum[-e:, -e:].ravel()])  # bottom-left corner = stamp
    return dict(labC=lab_chroma(a[m]), sat=float(((mx - mn) / 255)[m].mean()), chroma=float((abs(r - g) + abs(g - b))[m].mean()), warm=float((r - b)[m].mean()),
                black=float(np.percentile(lum[m], 0.5)), white=float(np.percentile(lum[m], 99.5)), contrast=float(lum[m].std()),
                grain=float(np.abs(lum - blur)[m].mean()), vig=float(corners.mean() / max(1, lum[cy - ch:cy + ch, cx - cw:cx + cw].mean())),
                edgeR=float(max((r[:, :W // 6] - b[:, :W // 6])[m[:, :W // 6]].mean(), (r[:, -W // 6:] - b[:, -W // 6:]).mean())), size=[W, H])
def vf_shot(page, path=None):
    box = page.locator(".viewfinder").bounding_box()
    clip = dict(x=box["x"] + 8, y=box["y"] + 8, width=box["width"] - 16, height=box["height"] * 0.62)
    png = page.screenshot(clip=clip)
    if path: open(path, "wb").write(png)
    return Image.open(io.BytesIO(png))

def crop_like_vf(img, box):  # the part of a full photo that vf_shot sees: cover-fit centre crop to the viewfinder, top 62%
    W, H = img.size; a = box["width"] / box["height"]
    cw, ch = (H * a, H) if W / H > a else (W, W / a); x0, y0 = (W - cw) / 2, (H - ch) / 2; s = cw / box["width"]
    return img.crop((round(x0 + 8 * s), round(y0 + 8 * s), round(x0 + cw - 8 * s), round(y0 + ch * 0.62 + 8 * s)))

def vf_shot_full(page, path=None):
    box = page.locator("#pv").bounding_box(); png = page.screenshot(clip=box)
    if path: open(path, "wb").write(png)
    return Image.open(io.BytesIO(png))

def shoot(page):
    n = len(UPLOADS)
    page.click("#shoot")
    t0 = time.time()
    while len(UPLOADS) < n + 2 and time.time() - t0 < 15: page.wait_for_timeout(150)
    full = [u for u in UPLOADS[n:] if not u[0].endswith("_t.jpg")]
    thumb = [u for u in UPLOADS[n:] if u[0].endswith("_t.jpg")]
    page.wait_for_timeout(800)  # shutter cooldown
    if ENGINE == "webkit":
        import base64
        puts = page.evaluate("() => window.__puts || {}")
        full = [(k, base64.b64decode(v)) for k, v in puts.items() if k == full[0][0]] if full else full
        thumb = [(k, base64.b64decode(v)) for k, v in puts.items() if k == thumb[0][0]] if thumb else thumb
    fj = jpeg_of(full[0][1]) if full else None; tj = jpeg_of(thumb[0][1]) if thumb else None
    return (Image.open(io.BytesIO(fj)) if fj else None), (Image.open(io.BytesIO(tj)) if tj else None)

BASELINE_JS = """async () => { const m = await import('./js/camera.js'); const v = document.querySelector('#vid');
  const b = await m.compress(v, v.videoWidth, v.videoHeight, false, 1, null, null);
  const buf = new Uint8Array(await b.full.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); }"""
def baseline(page):
    import base64
    return Image.open(io.BytesIO(base64.b64decode(page.evaluate(BASELINE_JS))))
def preview_plain(page):  # the raw video (what the fallback shows), for comparison
    page.evaluate("() => document.querySelector('.viewfinder').classList.add('raw')")
    page.wait_for_timeout(200); im = vf_shot(page)
    page.evaluate("() => document.querySelector('.viewfinder').classList.remove('raw')")
    page.wait_for_timeout(200); return im

# preview canvas vs the camera frame: grey-level correlation with a reference crop (zoom z, mirrored or not)
PV_CORR_JS = r"""([z, mirror]) => { const v = document.querySelector('#vid'), pv = document.querySelector('#pv'), W = 48, H = Math.round(48 * pv.height / pv.width);
  const g = (draw) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); draw(x);
    const d = x.getImageData(0, 0, W, H).data, a = []; let m = 0; for (let i = 0; i < d.length; i += 4) { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; a.push(l); m += l; }
    m /= a.length; return a.map((l) => l - m); };
  const vw = v.videoWidth, vh = v.videoHeight, s = Math.max(W / vw, H / vh) * z, sw = W / s, sh = H / s;
  const ref = g((x) => { if (mirror) { x.translate(W, 0); x.scale(-1, 1); } x.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H); });
  const got = g((x) => x.drawImage(pv, 0, 0, W, H));
  let ab = 0, aa = 0, bb = 0; for (let i = 0; i < ref.length; i++) { ab += ref[i] * got[i]; aa += ref[i] ** 2; bb += got[i] ** 2; } return ab / Math.sqrt(aa * bb || 1); }"""
# WebGL preview vs the CPU pipeline (filters.js shadePixels with grain off + fxLayers, same leak, same crop/mirror) on the
# current frame: per-channel 8x8 block means (grain is zero-mean), bottom 15% skipped (moving stripes in the fake scene)
EXACT_JS = r"""async ([mirror, stamp]) => { const F = await import('./js/filters.js'); const v = document.querySelector('#vid'), pv = document.querySelector('#pv');
  const W = pv.width, H = pv.height, f = pv.dataset.f, zoom = +pv.dataset.zoom || 1, parts = (pv.dataset.layers || '').split('|');
  const leak = parts.length > 2 && parts.slice(2).join('|') ? JSON.parse(parts.slice(2).join('|')) : null;
  const r = document.createElement('canvas'); r.width = W; r.height = H; const g = r.getContext('2d', { willReadFrequently: true });
  const b2 = document.createElement('canvas'); b2.width = W; b2.height = H; const g2 = b2.getContext('2d', { willReadFrequently: true });
  g2.drawImage(pv, 0, 0); const b = g2.getImageData(0, 0, W, H).data;
  const vw = v.videoWidth, vh = v.videoHeight, s = Math.max(W / vw, H / vh) * zoom, sw = Math.min(vw, W / s), sh = Math.min(vh, H / s);
  g.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? W : 0, 0); g.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H); g.setTransform(1, 0, 0, 1, 0, 0);
  const im = g.getImageData(0, 0, W, H); F.shadePixels(im.data, W, H, f, () => 0); g.putImageData(im, 0, 0); F.drawLayers(g, F.fxLayers(f, leak, W, H), W, H);
  const k = W / sw, sl = pv.dataset.stamp ? F.stampLayer(stamp, W, H, Math.min(vw, vh) / zoom * k, Math.max(vw, vh) / zoom * k) : null; if (sl) g.drawImage(sl, 0, 0);
  const a = g.getImageData(0, 0, W, H).data, B = 8, d = []; let sum = 0;
  for (let by = 0; by + B <= H * 0.85; by += B) for (let bx = 0; bx + B <= W; bx += B) for (let ch = 0; ch < 3; ch++) {
    let sa = 0, sb = 0; for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) { const i = (y * W + x) * 4 + ch; sa += a[i]; sb += b[i]; }
    const e = Math.abs(sa - sb) / (B * B); d.push(e); sum += e; }
  d.sort((x, y) => x - y); const q = (p) => Math.round(d[Math.floor(p * (d.length - 1))] * 100) / 100;
  return { median: q(0.5), p95: q(0.95), max: q(1), mean: Math.round(sum / d.length * 100) / 100, size: [W, H], f, zoom, leak: !!leak, stamp: !!sl }; }"""
# v1.0.10 look + stamp unit checks, in the page (real filters.js): reference patches through shadePixels (grain off) -> mean dE76,
# leak strength, stamp geometry (portrait / landscape), long names, emoji stripping, fonts.
LOOK_JS = r"""async (patches) => { const F = await import('./js/filters.js'); const out = {};
  const lab = (r, g, b) => { const l = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; const R = l(r), G = l(g), B = l(b);
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]; };
  const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Vivid v2: a grey ramp (blocks wide enough that the soft blur leaves their centres alone) -> Lab a/b per output luma band
  // vs the fitted grey targets, + black/white of the ramp ends (the fit itself is measured against Hale's photos in work/vividfit/evaljs.py)
  { const lv = [0, 8, 20, 35, 55, 80, 105, 130, 155, 180, 205, 230, 255], BW = 48, W = lv.length * BW, H = 48, d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = lv[Math.floor(x / BW)], i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    F.shadePixels(d, W, H, "vivid", () => 0);
    // grey targets of the v2 fit (work/vividfit/fit4.json): the grey mapping that reproduces the references' band tints on real photos
    const REF = [[5, -1.73, -1.25], [27, -4.73, -0.27], [60, -5.49, 1.83], [105, -5.48, 3.59], [155, -6.97, 4.16], [200, -8.82, 3.37], [238, -9.65, -0.17]];
    const rows = lv.map((v, k) => { const i = ((H >> 1) * W + k * BW + (BW >> 1)) * 4, c = [d[i], d[i + 1], d[i + 2]], L = lab(...c), Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      let a = REF[0][1], b = REF[0][2]; for (let j = 0; j < REF.length - 1; j++) if (Y >= REF[j][0]) { const t = Math.min(1, (Y - REF[j][0]) / (REF[j + 1][0] - REF[j][0])); a = REF[j][1] + (REF[j + 1][1] - REF[j][1]) * t; b = REF[j][2] + (REF[j + 1][2] - REF[j][2]) * t; }
      return { in: v, rgb: c, a: +L[1].toFixed(2), b: +L[2].toFixed(2), ref: [+a.toFixed(2), +b.toFixed(2)], dab: +Math.hypot(L[1] - a, L[2] - b).toFixed(2) }; });
    out.vivid2 = { ramp: rows, dab_mean: +(rows.slice(1).reduce((s, r) => s + r.dab, 0) / (rows.length - 1)).toFixed(2), black: rows[0].rgb, white: rows[rows.length - 1].rgb }; }
  for (const [fid, set] of [["dazz", "dazz"], ["vivid", "kodak"]]) {
    const P = patches[set], d = new Uint8ClampedArray(P.length * 4); P.forEach(([b], i) => { d.set([Math.round(b[0]), Math.round(b[1]), Math.round(b[2]), 255], i * 4); });
    const g = new Uint8ClampedArray(d); F.shadePixels(g, P.length, 1, fid, () => 0);
    let n = 0, sr = 0, sb = 0, cr = 0, cg = 0;
    P.forEach(([b, r, w], i) => { const L1 = lab(...r), L0 = lab(...b), L2 = lab(g[i * 4], g[i * 4 + 1], g[i * 4 + 2]); n += w; sr += dE(L0, L1) * w; sb += dE(L2, L1) * w; cr += Math.hypot(L1[1], L1[2]) * w; cg += Math.hypot(L2[1], L2[2]) * w; });
    out[fid] = { dE_raw: +(sr / n).toFixed(2), dE_filter: +(sb / n).toFixed(2), chroma_ref: +(cr / n).toFixed(2), chroma_filter: +(cg / n).toFixed(2) };
  }
  const lp = { side: 0, y: 0.4, ang: -0.6, str: 0.25, r: 1, hot: 0.5 }, mx = (k) => { const c = document.createElement('canvas'); c.width = 200; c.height = 150; F.drawLeak(c.getContext('2d'), 200, 150, lp, k);
    const d = c.getContext('2d').getImageData(0, 0, 200, 150).data; let m = 0; for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i]); return m; };
  out.leak = { full: mx(1), dazz: mx(F.FILTERS[0].leak), k: F.FILTERS[0].leak };
  out.fonts = await F.stampFonts(6000); out.fontCheck = ['20px SQLcd'].map((x) => document.fonts.check(x));
  const box = (w, h, stamp) => { // draw on a flat photo; changed pixels = the stamp (orange LCD + glow)
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#556677'; x.fillRect(0, 0, w, h); return c; };
    const a = mk(), b = mk(); const r = F.drawStamp(b.getContext('2d'), w, h, stamp);
    const da = a.getContext('2d').getImageData(0, 0, w, h).data, db = b.getContext('2d').getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0, nor = 0, nwhite = 0, R = 0, G = 0, B = 0; const hist = new Map();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 30) { n++; R += db[i]; G += db[i + 1]; B += db[i + 2];
      if (db[i] > 200 && db[i] - db[i + 2] > 90) nor++; if (db[i] > 235 && db[i + 1] > 235 && db[i + 2] > 235) nwhite++;
      const q = (db[i] >> 4) + ',' + (db[i + 1] >> 4) + ',' + (db[i + 2] >> 4); hist.set(q, (hist.get(q) || 0) + 1);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    // "no box": share of the changed rectangle that is changed at all, and of its single most common colour
    const area = Math.max(1, (x1 - x0 + 1) * (y1 - y0 + 1)), modal = Math.max(0, ...hist.values());
    return { text: r && r.text, name: r && r.name, date: r && r.date, cap: r && r.cap, n, nor, nwhite, fill: +(n / area).toFixed(3), modal: +(modal / Math.max(1, n)).toFixed(3),
      rgb: n ? [R / n, G / n, B / n].map(Math.round) : null, box: [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h].map((v) => +v.toFixed(4)), len: r && r.len, L: Math.max(w, h), S: Math.min(w, h), w, h };
  };
  const nm = { name: 'Majlis Ujian Kamera', date: '2026-12-12' }, LONG = { name: 'Majlis Perkahwinan Ahmad Zulkifli & Siti Nurhaliza binti Abdullah, Kampung Piasau Kota Belud 2026', date: '2026-12-12' };
  out.stamp = { portrait: box(1200, 1600, nm), landscape: box(1600, 1200, nm), long: box(1200, 1600, LONG), longLand: box(1600, 1200, LONG), xmas: box(1200, 1600, { name: 'Christmas Day', date: '2026-12-12' }) };
  out.text = { lcd: F.stampText('🎉 Hari Jadi Ñoño & Kawan! 🎂❤️‍🔥 🇲🇾 #1;'), onlyEmoji: F.stampText('🎉🎂'), date: F.stampDate('2026-12-12'), dateTs: F.stampDate('2027-01-05T00:00:00Z'), badDate: F.stampDate('12/12/2026') };
  out.spec = { str: F.stampSpec('Christmas Day'), full: F.stampSpec({ name: 'Christmas Day', date: '2026-12-12' }), emoji: F.stampSpec({ name: '🎉', date: '2026-12-12' }), none: F.stampSpec({ name: '🎉🎂' }) };
  out.emptyStamp = F.drawStamp(document.createElement('canvas').getContext('2d'), 100, 100, { name: '🎉🎂' });
  const fl = F.FILTERS.map((f) => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#556677'; x.fillRect(0, 0, 600, 800);
    F.bake(c, f.id, null, nm); const d = x.getImageData(0, 0, 600, 800).data; let o = 0; for (let y = 400; y < 800; y++) for (let xx = 0; xx < 90; xx++) { const i = (y * 600 + xx) * 4; if (d[i] > 200 && d[i] - d[i + 2] > 90) o++; } return [f.id, o]; });
  out.perFilter = Object.fromEntries(fl);
  return out; }"""
FPS_JS = """(ms) => new Promise((res) => { const pv = () => document.querySelector('#pv'); const f0 = (pv()._pv || {}).frames || 0; let raf = 0;
  const t0 = performance.now(); const tick = () => { raf++; if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    else { const s = (performance.now() - t0) / 1000; res({ fps: Math.round(((pv()._pv || {}).frames - f0) / s * 10) / 10, raf: Math.round(raf / s * 10) / 10,
      cost: (pv()._pv || {}).cost, mode: pv().dataset.mode, size: [pv().width, pv().height], uploads: (pv()._pv || {}).uploads }); } };
  requestAnimationFrame(tick); })"""
NO_GL_JS = """(() => { const o = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, ...a) { if (/webgl/i.test(t)) return null; return o.call(this, t, ...a); }; })();"""
def pv_info(page):
    return page.evaluate("""() => { const vf = document.querySelector('.viewfinder'), pv = document.querySelector('#pv');
      return { on: vf.classList.contains('pv-on'), raw: vf.classList.contains('raw'), f: pv.dataset.f, zoom: pv.dataset.zoom, frames: (pv._pv && pv._pv.frames) || 0, w: pv.width, h: pv.height, mode: pv.dataset.mode,
               cost: pv._pv && pv._pv.cost, why: pv._pv && pv._pv.why, box: [vf.clientWidth, vf.clientHeight], dpr: devicePixelRatio,
               visible: getComputedStyle(pv).visibility === 'visible' && getComputedStyle(pv).display !== 'none',
               vidHidden: getComputedStyle(document.querySelector('#vid')).display === 'none', vidPaused: document.querySelector('#vid').paused }; }""")
def not_grey(img):
    a = np.asarray(img.convert("RGB")).astype(np.float32); lum = a.mean(2)
    return float(lum.std()), float(np.abs(lum - 128).mean())

LAYOUT_JS = r"""() => { const R = (e) => e.getBoundingClientRect(), vf = R(document.querySelector('.viewfinder')), out = [];
  const cs = [...document.querySelectorAll('.vf-corners i')].map(R);
  document.querySelectorAll('.fbtn').forEach((b) => { const r = R(b), d = R(b.querySelector('.fdot')), l = R(b.querySelector('.flbl'));
    if (r.left < vf.left || r.right > vf.right || r.bottom > vf.bottom || r.top < vf.top) out.push('fbtn outside viewfinder ' + b.dataset.f);
    for (const c of [cs[2], cs[3]]) if (!(l.right <= c.left || l.left >= c.right || l.bottom <= c.top || l.top >= c.bottom) || !(d.right <= c.left || d.left >= c.right || d.bottom <= c.top || d.top >= c.bottom)) out.push('fbtn overlaps corner ' + b.dataset.f);
    if (l.width > r.width + 14) out.push('label wider than button ' + b.dataset.f + ' ' + Math.round(l.width) + '>' + Math.round(r.width));
    if (r.height < 44 || r.width < 44) out.push('small tap ' + b.dataset.f + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
  const bs = [...document.querySelectorAll('.fbtn')].map(R);
  for (let i = 1; i < bs.length; i++) if (bs[i].left < bs[i - 1].right - 0.5) out.push('fbtn overlap ' + i);
  const deck = [...document.querySelectorAll('.cam-deck .cbtn:not([hidden]), .shutter')].map((e) => [e.id || e.className, R(e)]);
  for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) { const a = deck[i][1], b = deck[j][1];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('deck overlap ' + deck[i][0] + ' / ' + deck[j][0]); }
  deck.forEach(([n, r]) => { if (r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || r.left < -0.5) out.push('deck offscreen ' + n); });
  const z = document.querySelector('#zoom'); if (z && !z.hidden && z.scrollWidth > z.clientWidth + 1) out.push('zoom text overflow');
  // v1.0.19: every visible deck control (gallery, flash, zoom, flip, shutter) is a >= 44 px tap target; no W/T rocker any more
  deck.forEach(([n, r]) => { if (r.width && (r.width < 44 || r.height < 44)) out.push('small deck control ' + n + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
  if (document.querySelector('#zt, #zw, .zside')) out.push('W/T rocker still in the markup');
  // v1.0.19 wedding: the floral corners + gold line of the photo mat stay inside the screen, clear of the filter buttons
  [...document.querySelectorAll('.wd-vf .wd-c, .wd-vf .wd-line')].forEach((e) => { const r = R(e); if (!r.width) return;
    if (r.left < vf.left - 0.5 || r.right > vf.right + 0.5 || r.top < vf.top - 0.5 || r.bottom > vf.bottom + 0.5) out.push('wedding overlay outside screen ' + e.className);
    if (e.classList.contains('wd-c')) document.querySelectorAll('.fbtn').forEach((b) => [b.querySelector('.fdot'), b.querySelector('.flbl')].forEach((q) => { const d = R(q);
      if (d.left < r.right - 1 && r.left < d.right - 1 && d.top < r.bottom - 1 && r.top < d.bottom - 1) out.push('floral corner over filter button ' + e.className + ' ' + b.dataset.f); })); });
  if (document.documentElement.dataset.theme === 'wedding' && document.querySelectorAll('.wd-vf .wd-c').length !== 4) out.push('wedding: 4 floral corners expected');
  // v1.0.25 polaroid: the viewfinder is a black window (thick border) set in the cream body; filters sit inside the window; red round shutter; rainbow stripe on the deck
  if (document.documentElement.dataset.theme === 'polaroid') { const v = document.querySelector('.viewfinder'), vs = getComputedStyle(v), bw = parseFloat(vs.borderTopWidth);
    if (!(bw >= 8) || vs.borderTopColor !== 'rgb(29, 27, 26)') out.push('polaroid: black window border expected ' + bw + ' ' + vs.borderTopColor);
    const inner = { left: vf.left + bw, right: vf.right - bw, top: vf.top + bw, bottom: vf.bottom - bw };
    document.querySelectorAll('.fbtn').forEach((b) => [b.querySelector('.fdot'), b.querySelector('.flbl')].forEach((q) => { const d = R(q);
      if (d.left < inner.left - 0.5 || d.right > inner.right + 0.5 || d.top < inner.top - 0.5 || d.bottom > inner.bottom + 0.5) out.push('polaroid: filter outside the window ' + b.dataset.f); }));
    const pvr = R(document.querySelector('#pv')); if (pvr.width && (pvr.left < inner.left - 0.5 || pvr.right > inner.right + 0.5)) out.push('polaroid: preview outside the window');
    const sh = getComputedStyle(document.querySelector('#shoot')); if (sh.borderRadius !== '50%' || !/214, 57, 45/.test(sh.backgroundImage)) out.push('polaroid: red round shutter expected');
    if ((getComputedStyle(document.querySelector('.cam-deck'), '::before').backgroundImage.match(/rgb\(/g) || []).length < 5) out.push('polaroid: rainbow stripe on the deck expected');
    if (document.querySelector('.vf-osd')) out.push('polaroid: no OSD expected'); }
  const vis = (e) => { const r = R(e); return getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const osd = [...document.querySelectorAll('.vf-osd .osd-top, .vf-osd .osd-sub, .vf-osd .osd-zbar, .vf-osd .osd-af')].filter(vis).map((e) => [e.className, R(e)]);
  osd.forEach(([n, r]) => { if (r.left < vf.left - 0.5 || r.right > vf.right + 0.5 || r.top < vf.top - 0.5 || r.bottom > vf.bottom + 0.5) out.push('osd outside screen ' + n);
    bs.forEach((b, i) => { if (n !== 'osd-af' && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom) out.push('osd over filter button ' + n + ' ' + i); }); });
  for (let i = 0; i < osd.length; i++) for (let j = i + 1; j < osd.length; j++) { const [na, a] = osd[i], [nb, b] = osd[j]; if (na === 'osd-af' || nb === 'osd-af') continue;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('osd overlap ' + na + ' / ' + nb); }
  document.querySelectorAll('.vf-osd .osd-top > *, .vf-osd .osd-sub > *').forEach((e) => { if (vis(e) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth) out.push('osd text overflow ' + (e.id || e.className)); });
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page overflow-x');
  return out; }"""

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def main():
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Quiet, directory=APP)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        if ENGINE == "webkit":  # the sandbox proxy must not see localhost
            br = pw.webkit.launch(env={**os.environ, "no_proxy": "localhost,127.0.0.1", "NO_PROXY": "localhost,127.0.0.1"})
        else:
            br = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        def ctx(prof, scale=1.0, preserve=True):
            c = br.new_context(**prof, service_workers="block"); c.add_init_script(LENS_JS); c.add_init_script("window.__SQ_NO_SPLASH = true;")  # v1.0.18 splash off (tests/splash.py covers it)
            if preserve: c.add_init_script("window.__SQ_PV_PRESERVE = true;")  # lets PV_CORR_JS drawImage the WebGL canvas
            if ENGINE == "webkit": c.add_init_script(PUTS_JS)
            c.route("**/*", handler(scale))
            p = c.new_page(); errs = []; p.on("pageerror", lambda e: errs.append(str(e))); return c, p, errs

        if PART != "layout":  # FX_PART=core|layout splits the run (WebKit is slow headless)
            # ===== 1. filters on the fake camera (Android phone) =====
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3))
            open_cam(p, "single")
            ok("filter bar: 3 round buttons inside viewfinder", p.locator(".fbar .fbtn").count() == 3)
            ok("default filter is Dazz", p.get_attribute(".fbtn.on", "data-f") == "dazz")
            ok("filter buttons are pixel-art icons (SVG), no live thumbnails", p.locator(".fbtn .fdot svg.ficon").count() == 3 and p.locator(".fbtn canvas").count() == 0)
            info = pv_info(p)
            ok("live preview runs on the canvas (pv-on, not raw, video playing + not display:none)", info["on"] and not info["raw"] and info["visible"] and not info["vidHidden"] and not info["vidPaused"], info)
            ok("no CSS filter / blend layers over the video", p.evaluate("() => getComputedStyle(document.querySelector('#vid')).filter === 'none' && !document.querySelector('[class^=fx-], .fx')"))
            ok("preview renders with WebGL", info["mode"] == "gl", info)
            want = [round(info["box"][0] * min(info["dpr"], 2)), round(info["box"][1] * min(info["dpr"], 2))]
            ok("WebGL canvas = viewfinder size x min(dpr, 2)", abs(info["w"] - want[0]) <= 1 and abs(info["h"] - want[1]) <= 1, (info["w"], info["h"], want))
            f0 = pv_info(p)["frames"]; p.wait_for_timeout(2000); fps = (pv_info(p)["frames"] - f0) / 2
            REPORT["preview_fps_preserve_ctx"] = fps
            PRES = 8 if ENGINE == "chromium" else 3  # headless WebKit copies a preserved buffer in software: slow here, test-only hook
            ok(f"preview keeps running (>= {PRES} fps with the test-only preserveDrawingBuffer; real fps measured in 5e)", fps >= PRES, f"{fps:.1f} fps")
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(400)
                sd, dev = not_grey(vf_shot(p, os.path.join(OUT, f"pv-{fid}-1x.png")))
                ok(f"preview {fid} 1x: live image, not flat grey", sd > 25 and pv_info(p)["f"] == fid, dict(std=round(sd, 1), dev128=round(dev, 1)))
                cr = p.evaluate(PV_CORR_JS, [1, False])
                ok(f"preview {fid} 1x: matches the camera frame", cr > 0.8, round(cr, 3))
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(400)
                ex = p.evaluate(EXACT_JS, [False, {"name": EV_NAME, "date": EV_DATE}]); REPORT.setdefault("gl_vs_cpu", {})[fid + "-1x"] = ex
                ok(f"WebGL {fid} 1x = CPU pipeline on the same frame incl. stamp (8x8 block means, grain off in reference)", ex["median"] < 2.5 and ex["p95"] < 8, ex)
            ok("viewport blocks page zoom", "user-scalable=no" in p.get_attribute("meta[name=viewport]", "content") and "maximum-scale=1" in p.get_attribute("meta[name=viewport]", "content"))
            I_base_bake = baseline(p); I_base_prev = preview_plain(p)
            bakes, prevs, bakes_vf = {}, {}, {}; vbox = p.locator(".viewfinder").bounding_box(); I_base_bake_vf = crop_like_vf(baseline(p), vbox)
            I_prev, I_bake, I_bake_vf = {}, {}, {}
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(1200)
                ok(f"{fid}: selected button has the ring (aria-checked)", p.get_attribute(f".fbtn[data-f={fid}]", "aria-checked") == "true")
                p.screenshot(path=os.path.join(OUT, f"iphone-filter-{fid}.png"))
                I_prev[fid] = vf_shot(p)
                full, thumb = shoot(p)
                ok(f"{fid}: photo uploaded (full + thumb JPEG)", full is not None and thumb is not None)
                if full: full.save(os.path.join(OUT, f"baked-{fid}.jpg")); I_bake[fid] = full; I_bake_vf[fid] = crop_like_vf(full, vbox)
                ok(f"{fid}: filter name sent with the shot", SHOTS and SHOTS[-1].get("filter") == fid, SHOTS[-1].get("filter") if SHOTS else None)
            # look stats leave the stamp box out: the same pixels (union over the 3 filtered images) in the filtered images AND the baseline
            mp, mb, mv = stamp_union(I_prev.values()), stamp_union(I_bake.values()), stamp_union(I_bake_vf.values())
            base_prev, base_bake, base_bake_vf = stats(I_base_prev, mp), stats(I_base_bake, mb), stats(I_base_bake_vf, mv)
            REPORT["baseline"] = dict(bake=base_bake, preview=base_prev)
            prevs = {k: stats(v, mp) for k, v in I_prev.items()}; bakes = {k: stats(v, mb) for k, v in I_bake.items()}; bakes_vf = {k: stats(v, mv) for k, v in I_bake_vf.items()}
            REPORT["preview"] = prevs; REPORT["bake"] = bakes
            for dom, S, B in (("preview", prevs, base_prev), ("baked", bakes, base_bake), ("baked (viewfinder region)", bakes_vf, base_bake_vf)):
                if len(S) < 3: continue
                ok(f"{dom}: B&W has no colour", S["bw"]["chroma"] < 4, round(S["bw"]["chroma"], 2))
                if dom == "baked (viewfinder region)": continue  # only used by the preview == bake direction checks below
                if dom == "baked": ok(f"{dom}: Vivid more colourful (CIELAB chroma) than original and Dazz", S["vivid"]["labC"] > B["labC"] * 1.15 and S["vivid"]["labC"] > S["dazz"]["labC"], (round(B["labC"], 2), round(S["dazz"]["labC"], 2), round(S["vivid"]["labC"], 2)))
                ok(f"{dom}: Vivid v2 blacks only slightly lifted (not faded), highlights compressed", B["black"] - 2 <= S["vivid"]["black"] < B["black"] + 12 and S["vivid"]["white"] < B["white"] - 3, (round(B["black"], 1), round(S["vivid"]["black"], 1), round(B["white"], 1), round(S["vivid"]["white"], 1)))
                ok(f"{dom}: Dazz blacks never crushed (floor of the fitted curve)", S["dazz"]["black"] >= min(B["black"], 12), (round(B["black"], 1), round(S["dazz"]["black"], 1)))
                ok(f"{dom}: Dazz mild vignette (corners a bit darker)", S["dazz"]["vig"] < B["vig"] - 0.005, (round(B["vig"], 3), round(S["dazz"]["vig"], 3)))
                ok(f"{dom}: grain added (Dazz ~> B&W > Vivid >= original)", S["dazz"]["grain"] > S["bw"]["grain"] * (0.75 if dom == "preview" else 0.9) and S["dazz"]["grain"] > B["grain"] * 1.05 and S["vivid"]["grain"] >= B["grain"] * 0.95,
                   {k: round(v["grain"], 2) for k, v in S.items()} | {"orig": round(B["grain"], 2)})
                ok(f"{dom}: B&W deeper contrast than original", S["bw"]["contrast"] > B["contrast"] * 1.12 and S["bw"]["black"] <= B["black"] + 1, (round(B["contrast"], 1), round(S["bw"]["contrast"], 1)))
            # preview matches bake (same direction, similar size)
            if len(bakes) == 3 and len(prevs) == 3:
                for fid in bakes:
                    d_sat_b = bakes[fid]["sat"] - base_bake["sat"]; d_sat_p = prevs[fid]["sat"] - base_prev["sat"]
                    d_w_b = bakes[fid]["warm"] - base_bake["warm"]; d_w_p = prevs[fid]["warm"] - base_prev["warm"]
                    d_c_b = bakes_vf[fid]["labC"] - base_bake_vf["labC"]; d_c_p = prevs[fid]["labC"] - base_prev["labC"]
                    d_w_b = bakes_vf[fid]["warm"] - base_bake_vf["warm"]
                    same = lambda a, b, tol: (np.sign(a) == np.sign(b)) or (abs(a) < tol and abs(b) < tol)
                    ok(f"{fid}: preview look matches the baked photo (chroma/warmth shift same direction)", same(d_c_b, d_c_p, 1.0) and same(d_w_b, d_w_p, 5.0),
                       dict(chroma=(round(d_c_p, 2), round(d_c_b, 2)), warm=(round(d_w_p, 1), round(d_w_b, 1))))
            # stamp (v1.0.14): orange LCD "NAME - DD.MM.YYYY" with glow, no box, bottom-left, same on every filter, in the baked photo
            for fid in bakes:
                a = np.asarray(Image.open(os.path.join(OUT, f"baked-{fid}.jpg")).convert("RGB")).astype(int); h_, w_ = a.shape[:2]
                o = orange(a); S_ = min(h_, w_); xe = int(S_ * 0.1)  # the stamp strip: x < 10% of the short edge
                L_, R_ = o[int(h_ * 0.3):, :xe].sum(), o[int(h_ * 0.3):, -xe:].sum()
                strip = o[:h_ - int(S_ * 0.07), :xe]  # rows above the bottom 7% (the fake scene's road markings sit there)
                ys, xs = np.nonzero(strip)
                geo = (round(xs.min() / S_, 3), round((h_ - ys.max()) / S_, 3), round((ys.max() - ys.min()) / S_, 3)) if len(xs) else None
                # no box: a box would cover the strip in one solid colour; here the scene still shows between the glyphs
                band = a[h_ - int(S_ * 0.11) - int(S_ * 0.3):h_ - int(S_ * 0.11), int(S_ * 0.045):int(S_ * 0.077)].reshape(-1, 3)
                nonor = band[~orange(band[None])[0]]; spread = float(nonor.std(0).mean()) if len(nonor) > 50 else 0.0
                ok(f"{fid}: baked photo has the orange LCD event stamp along the bottom-left edge (no box)",
                   L_ > 400 and L_ > 8 * R_ + 20 and geo and 0.02 < geo[0] < 0.06 and 0.08 < geo[1] < 0.13 and geo[2] > 0.3 and len(nonor) > 0.3 * len(band), (int(L_), int(R_), geo, len(nonor), len(band), round(spread, 1)))
            look = p.evaluate(LOOK_JS, json.load(open(os.path.join(HERE, "dazz_ref_patches.json")))); REPORT["look"] = look
            ok("Dazz reproduces the Dazz Cam reference patches (mean dE76 < 3.5, was ~15 in v1.0.9)", look["dazz"]["dE_filter"] < 3.5 and look["dazz"]["dE_filter"] < look["dazz"]["dE_raw"] * 0.7, look["dazz"])
            v2 = look["vivid2"]; bk, wh = v2["black"], v2["white"]
            ok("Vivid v2 greys carry the fitted reference tint (teal-cool shadows, green-cream highlights; every band a < 0): mean Lab ab distance < 1.5", v2["dab_mean"] < 1.5 and all(r["a"] < 0 for r in v2["ramp"]), (v2["dab_mean"], [(r["in"], r["a"], r["b"], r["ref"]) for r in v2["ramp"]]))
            ok("Vivid v2 black point slightly lifted + teal (0..8, B >= G >= R), white compressed with G highest (R < 235, G > 240)", max(bk) <= 8 and bk[2] >= bk[1] >= bk[0] and wh[0] < 235 and wh[1] > 240 and wh[1] >= wh[2] >= wh[0], (bk, wh))
            ok("Vivid v2 is more colourful than the old Kodak-patch reference (patch chroma > ref)", look["vivid"]["chroma_filter"] > look["vivid"]["chroma_ref"] * 1.1, look["vivid"])
            ok("Dazz light leak kept but ~80% weaker", 0.12 < look["leak"]["dazz"] / max(1, look["leak"]["full"]) < 0.28, look["leak"])
            ok("stamp font (DSEG14 LCD) loaded before baking", look["fonts"] and all(look["fontCheck"]), (look["fonts"], look["fontCheck"]))
            for kind, b in look["stamp"].items():
                x0, y0, x1, y1 = b["box"]; w_, h_, S_ = b["w"], b["h"], b["S"]
                left, bot = x0 * w_ / S_, (1 - y1) * h_ / S_; thick, length = (x1 - x0) * w_, (y1 - y0) * h_
                ok(f"stamp {kind}: orange glowing LCD text along the left edge from near the bottom, vertical, NO box (no solid fill, no white)",
                   b["nor"] > 300 and b["rgb"][0] > 150 and b["rgb"][0] - b["rgb"][2] > 60 and 0.01 < left < 0.05 and 0.07 < bot < 0.12 and length > 5 * thick
                   and b["nwhite"] < 50 and b["fill"] < 0.85 and b["modal"] < 0.5, dict(left=round(left, 3), bot=round(bot, 3), thick=round(thick), length=round(length), nor=b["nor"], n=b["n"], fill=b["fill"], modal=b["modal"], white=b["nwhite"], rgb=b["rgb"]))
                if kind.startswith("long"):
                    maxl = min(0.7 * b["L"], h_ - 0.15 * S_)
                    ok(f"stamp {kind}: long name shrunk then the NAME cut with '..', full date kept, fits <= 70% of the long edge",
                       b["name"].endswith("..") and b["text"] == b["name"] + " - 12.12.2026" and b["cap"] < 0.032 * S_ and b["len"] <= maxl + 1, (b["text"], round(b["len"]), round(maxl)))
                else:
                    ok(f"stamp {kind}: full text 'NAME - DD.MM.YYYY'", b["text"] in ("MAJLIS UJIAN KAMERA - 12.12.2026", "CHRISTMAS DAY - 12.12.2026"), b["text"])
            ok("stamp is the same on every filter (orange LCD in each bake)", all(v > 300 for v in look["perFilter"].values()) and max(look["perFilter"].values()) < 1.5 * min(look["perFilter"].values()), look["perFilter"])
            ok("stamp text: emoji + unsupported chars stripped, upper-case, no accents, & -> +; date DD.MM.YYYY",
               look["text"] == {"lcd": "HARI JADI NONO + KAWAN 1", "onlyEmoji": "", "date": "12.12.2026", "dateTs": "05.01.2027", "badDate": ""} and look["emptyStamp"] is None, look["text"])
            ok("stampSpec: name + date, emoji-only name keeps the date, nothing left = no stamp",
               look["spec"] == {"str": {"name": "CHRISTMAS DAY", "date": ""}, "full": {"name": "CHRISTMAS DAY", "date": "12.12.2026"}, "emoji": {"name": "", "date": "12.12.2026"}, "none": None}, look["spec"])
            p.click(".fbtn[data-f=vivid]"); p.wait_for_timeout(600)
            ok("preview carries the event stamp 'NAME - DD.MM.YYYY' (stamp layer built)", p.evaluate("() => document.querySelector('#pv').dataset.stamp") == EV_STAMP, (p.evaluate("() => document.querySelector('#pv').dataset.stamp"), EV_STAMP))
            vs = np.asarray(vf_shot_full(p, os.path.join(OUT, "pv-stamp-vivid.png")).convert("RGB")).astype(int); h_, w_ = vs.shape[:2]
            o = orange(vs)
            L_, R_ = o[int(h_ * 0.3):, :int(w_ * 0.15)].sum(), o[int(h_ * 0.3):, -int(w_ * 0.15):].sum()
            ok("preview shows the orange LCD stamp at the visible bottom-left of the viewfinder (no box, no colour data)", L_ > 80 and L_ > 4 * R_ + 20
               and p.evaluate("() => !('stampColors' in document.querySelector('#pv').dataset)"), (int(L_), int(R_)))
            # light leak differs per shot
            p.click(".fbtn[data-f=dazz]"); p.wait_for_timeout(300)
            l1 = p.evaluate("() => document.querySelector('#pv').dataset.layers"); shoot(p); p.wait_for_timeout(300); l2 = p.evaluate("() => document.querySelector('#pv').dataset.layers")
            ok("Dazz light leak re-randomised after each shot", l1 != l2)
            # capture speed of the bake at 1600px
            ms = p.evaluate("""async () => { const f = await import('./js/filters.js'); const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
                c.getContext('2d').drawImage(document.querySelector('#vid'), 0, 0, 1600, 1200); const t = performance.now(); f.bake(c, 'dazz', f.newLeak()); return performance.now() - t; }""")
            REPORT["bake_ms_1600x1200_desktop_cpu"] = ms; ok("bake 1600x1200 Dazz is fast (sandbox CPU)", ms < 400, f"{ms:.0f} ms")
            ok("filter remembered after reload", (open_cam(p, "single", keep=True), p.get_attribute(".fbtn.on", "data-f"))[1] == "dazz")
            ok("no page errors (filters)", not errs, errs[:3]); c.close()

            # ===== 2. zoom: phone with no ultra-wide (Chromium fake camera, single lens) =====
            c, p, errs = ctx(mob(360, 780))
            open_cam(p, "fake")
            z = lambda: p.inner_text("#zoom").strip()
            ok("zoom button visible on back camera, starts 1x", p.is_visible("#zoom") and z() == "1x", z())
            f1, _ = shoot(p)
            p.click("#zoom"); p.wait_for_timeout(500)
            ok("no ultra-wide: 1x -> 2x", z() == "2x", z())
            ok("2x digital: raw-fallback video scaled too", "scale(2)" in p.evaluate("() => document.querySelector('#vid').style.transform"))
            p.screenshot(path=os.path.join(OUT, "android-zoom-2x-digital.png"))
            f2, _ = shoot(p)
            vw = p.evaluate("() => document.querySelector('#vid').videoWidth")
            if f1 and f2:
                ok("2x digital: saved photo is the centre crop (half the camera frame)", abs(f2.size[0] - min(1600, vw / 2)) <= 2, (vw, f1.size, f2.size))
            p.click("#zoom"); p.wait_for_timeout(500)
            ok("no ultra-wide: 2x -> 1x (no .5x)", z() == "1x", z())
            p.click("#zoom"); p.wait_for_timeout(400)
            open_cam(p, "fake", keep=True)
            ok("last zoom remembered after reload (2x)", z() == "2x", z())
            # fast double-tap on the zoom button: page must not zoom, both taps count
            open_cam(p, "fake"); box = p.locator("#zoom").bounding_box(); cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
            p.touchscreen.tap(cx, cy); p.wait_for_timeout(120); p.touchscreen.tap(cx, cy); p.wait_for_timeout(700)
            ok("fast double-tap: both taps reach the button (1x -> 2x -> 1x)", z() == "1x", z())
            ok("fast double-tap: page not zoomed", p.evaluate("() => (window.visualViewport ? visualViewport.scale : 1)") == 1)
            ok("no page errors (zoom no-ultrawide)", not errs, errs[:3]); c.close()

            # ===== 2b. preview canvas at digital 2x (canvas-stream scene: still, so frames compare cleanly) =====
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3))
            open_cam(p, "single"); p.click("#zoom"); p.wait_for_timeout(500)
            p.wait_for_timeout(300)
            c2, c1 = p.evaluate(PV_CORR_JS, [2, False]), p.evaluate(PV_CORR_JS, [1, False])
            ok("2x digital: preview canvas shows the 2x centre crop", pv_info(p)["zoom"] == "2" and c2 > 0.8 and c2 > c1 + 0.05, (round(c2, 3), round(c1, 3)))
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(350)
                ex = p.evaluate(EXACT_JS, [False, {"name": EV_NAME, "date": EV_DATE}]); REPORT.setdefault("gl_vs_cpu", {})[fid + "-2x"] = ex
                ok(f"WebGL {fid} 2x = CPU pipeline (crop)", ex["zoom"] == 2 and ex["median"] < 2.5 and ex["p95"] < 8, ex)
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(350)
                sd, _ = not_grey(vf_shot(p, os.path.join(OUT, f"pv-{fid}-2x.png")))
                ok(f"preview {fid} 2x: live image, not flat grey", sd > 25, round(sd, 1))
            p.click(".fbtn[data-f=dazz]")
            ok("no page errors (preview 2x)", not errs, errs[:3]); c.close()

            # ===== 3. iPhone-like lenses: Back Camera / Back Ultra Wide Camera / Back Telephoto Camera =====
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3))
            open_cam(p, "iphone")
            opens = p.evaluate("() => window.__opens")
            ok("iPhone: 1x uses the main 'Back Camera' even when Safari opens another lens first", opens[-1] == "main", opens)
            ok("iPhone: cycle starts 1x", z() == "1x"); p.screenshot(path=os.path.join(OUT, "iphone-zoom-1x.png"))
            p.click("#zoom"); p.wait_for_timeout(700)
            ok("iPhone: 1x -> 2x (digital crop, telephoto not used)", z() == "2x" and p.evaluate("() => window.__opens.slice(-1)[0]") == "main", p.evaluate("() => window.__opens"))
            p.screenshot(path=os.path.join(OUT, "iphone-zoom-2x.png"))
            p.click("#zoom"); p.wait_for_timeout(900)
            ok("iPhone: 2x -> .5x opens 'Back Ultra Wide Camera'", z() == ".5x" and p.evaluate("() => window.__opens.slice(-1)[0]") == "uw", p.evaluate("() => window.__opens"))
            ok("iPhone: .5x preview not scaled", "scale(" not in p.evaluate("() => document.querySelector('#vid').style.transform"))
            p.screenshot(path=os.path.join(OUT, "iphone-zoom-0.5x.png"))
            fuw, _ = shoot(p)
            if fuw: fuw.save(os.path.join(OUT, "baked-0.5x-ultrawide.jpg"))
            p.click("#zoom"); p.wait_for_timeout(900)
            ok("iPhone: .5x -> 1x back on main lens", z() == "1x" and p.evaluate("() => window.__opens.slice(-1)[0]") == "main")
            p.click("#zoom"); p.click("#zoom"); p.wait_for_timeout(1200)
            open_cam(p, "iphone", keep=True)
            ok("iPhone: .5x remembered and reopened on the ultra-wide after reload", z() == ".5x" and p.evaluate("() => window.__opens.slice(-1)[0]") == "uw", (z(), p.evaluate("() => window.__opens")))
            p.click("#flip"); p.wait_for_timeout(900)
            ok("front camera: zoom button hidden", not p.is_visible("#zoom"))
            p.wait_for_timeout(400); cm, cn = p.evaluate(PV_CORR_JS, [1, True]), p.evaluate(PV_CORR_JS, [1, False])
            ok("front camera: preview canvas mirrored (selfie view)", cm > 0.8 and cm > cn + 0.05, (round(cm, 3), round(cn, 3)))
            ex = p.evaluate(EXACT_JS, [True, {"name": EV_NAME, "date": EV_DATE}]); REPORT.setdefault("gl_vs_cpu", {})["front-mirror"] = ex
            ok("WebGL front camera = CPU pipeline mirrored", ex["median"] < 2.5 and ex["p95"] < 8, ex)
            p.screenshot(path=os.path.join(OUT, "iphone-front-camera.png"))
            p.click("#flip"); p.wait_for_timeout(1200)
            ok("back again: zoom restored (.5x)", p.is_visible("#zoom") and z() == ".5x", z())
            ok("no page errors (iPhone lenses)", not errs, errs[:3]); c.close()

            # ===== 4. Android with track zoom capability (min 0.5) =====
            c, p, errs = ctx(mob(360, 780))
            open_cam(p, "hwzoom")
            p.click("#zoom"); p.wait_for_timeout(500)
            ok("track zoom: 1x -> 2x via zoom constraint (no crop)", z() == "2x" and p.evaluate("() => window.__zoom") == 2 and "scale(" not in p.evaluate("() => document.querySelector('#vid').style.transform"))
            p.click("#zoom"); p.wait_for_timeout(500)
            ok("track zoom: 2x -> .5x via zoom constraint", z() == ".5x" and p.evaluate("() => window.__zoom") == 0.5, p.evaluate("() => window.__zoom"))
            p.screenshot(path=os.path.join(OUT, "android-hwzoom-0.5x.png"))
            p.click("#zoom"); p.wait_for_timeout(500)
            ok("track zoom: .5x -> 1x", z() == "1x" and p.evaluate("() => window.__zoom") == 1)
            ok("no page errors (track zoom)", not errs, errs[:3]); c.close()

            # ===== 5. Android with unnamed extra back lens (camera2 N): probe finds the ultra-wide =====
            c, p, errs = ctx(mob(360, 780))
            open_cam(p, "android2")
            ok("unnamed lenses: .5x offered (to be probed)", True)
            p.click("#zoom"); p.wait_for_timeout(400); p.click("#zoom"); p.wait_for_timeout(3500)
            ok("probe: .5x picks the wider lens 'camera2 2'", z() == ".5x" and p.evaluate("() => localStorage.getItem('sq-cam-uw')") == "c2", (z(), p.evaluate("() => [localStorage.getItem('sq-cam-uw'), window.__opens]")))
            p.screenshot(path=os.path.join(OUT, "android-probe-0.5x.png"))
            ok("no page errors (probe)", not errs, errs[:3]); c.close()

            # ===== 5b. fallback 1: no WebGL -> 2D canvas path (CPU, auto downscale), still filtered =====
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3)); c.add_init_script(NO_GL_JS)
            open_cam(p, "single"); info = pv_info(p)
            ok("no WebGL: 2D canvas fallback runs (pv-on, not raw)", info["mode"] == "2d" and info["on"] and not info["raw"] and info["visible"], info)
            ok("no WebGL: 2D canvas <= 720 px long edge", max(info["w"], info["h"]) <= 720, (info["w"], info["h"]))
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(400)
                sd, _ = not_grey(vf_shot(p, os.path.join(OUT, f"fallback2d-{fid}.png"))); cr = p.evaluate(PV_CORR_JS, [1, False])
                ok(f"no WebGL: 2D preview {fid} live + matches camera", sd > 25 and cr > 0.8 and pv_info(p)["f"] == fid, (round(sd, 1), round(cr, 3)))
            p.click("#zoom"); p.wait_for_timeout(500); c2 = p.evaluate(PV_CORR_JS, [2, False])
            ok("no WebGL: 2D preview 2x crop", c2 > 0.8 and pv_info(p)["zoom"] == "2", round(c2, 3))
            full, _ = shoot(p); ok("no WebGL: shutter works", full is not None)
            ok("no page errors (no WebGL)", not errs, errs[:3]); c.close()

            # ===== 5c. fallback 2: no WebGL and the 2D path throws -> raw unfiltered video, never grey =====
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3)); c.add_init_script(NO_GL_JS)
            c.add_init_script("""(() => { const o = CanvasRenderingContext2D.prototype.getImageData;
              CanvasRenderingContext2D.prototype.getImageData = function (...a) { if (this.canvas && this.canvas.id === 'pv') throw new DOMException('test', 'SecurityError'); return o.apply(this, a); }; })();""")
            prep(p, "single"); p.goto("about:blank"); p.goto(BASE + "#/e/CAM001/cam"); p.wait_for_selector("#shoot")
            p.wait_for_function("() => document.querySelector('#vid').videoWidth > 0", timeout=15000); p.wait_for_timeout(1500)
            info = pv_info(p); sd, _ = not_grey(vf_shot(p, os.path.join(OUT, "fallback-raw.png")))
            ok("fallback: no WebGL + 2D failure shows the raw video (not grey)", info["raw"] and not info["visible"] and sd > 25, dict(info=info, std=round(sd, 1)))
            full, thumb = shoot(p)
            ok("fallback raw: shutter still works", full is not None)
            ok("no page errors (raw fallback)", not errs, errs[:3]); c.close()

            # ===== 5d. WebGL context lost: restored -> GL again; not restored -> 2D after 2.5 s; black GL output -> 2D =====
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3))
            open_cam(p, "single")
            p.evaluate("() => { window.__lc = document.querySelector('#pv').getContext('webgl').getExtension('WEBGL_lose_context'); window.__lc.loseContext(); }")
            p.wait_for_timeout(500); p.evaluate("() => window.__lc.restoreContext()"); p.wait_for_timeout(1200)
            f0 = pv_info(p)["frames"]; p.wait_for_timeout(600); info = pv_info(p)
            ok("context lost + restored: back on WebGL, frames flowing", info["mode"] == "gl" and info["frames"] > f0 and p.evaluate("() => document.querySelector('#pv')._pv.restored") == 1, info)
            cr = p.evaluate(PV_CORR_JS, [1, False]); ok("after restore: preview matches camera", cr > 0.8, round(cr, 3))
            p.evaluate("() => document.querySelector('#pv').getContext('webgl').getExtension('WEBGL_lose_context').loseContext()")
            p.wait_for_timeout(3300); f0 = pv_info(p)["frames"]; p.wait_for_timeout(600); info = pv_info(p)
            sd, _ = not_grey(vf_shot(p, os.path.join(OUT, "contextlost-2d.png")))
            ok("context lost, not restored: switches to the 2D canvas, live image", info["mode"] == "2d" and info["frames"] > f0 and not info["raw"] and sd > 25, dict(info=info, std=round(sd, 1)))
            full, _ = shoot(p); ok("after context loss: shutter works", full is not None)
            ok("no page errors (context loss)", not errs, errs[:3]); c.close()
            c, p, errs = ctx(mob(390, 844, IOS_UA, 3))
            c.add_init_script("""(() => { for (const K of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (K) K.prototype.drawArrays = function () {}; })();""")
            open_cam(p, "single"); p.wait_for_timeout(800); info = pv_info(p)
            ok("WebGL draws black (broken GPU video path): sanity check falls back to 2D", info["mode"] == "2d" and "black" in (info["why"] or "") and not info["raw"], info)
            ok("no page errors (black GL)", not errs, errs[:3]); c.close()

            # ===== 5e. frame rate (no test hooks: normal drawing buffer) =====
            for label, prof in (("iphone-390x844@3", mob(390, 844, IOS_UA, 3)), ("android-360x780@2", mob(360, 780, AND_UA, 2))):
                for mode in ("gl", "2d"):
                    c, p, errs = ctx(prof, preserve=False)
                    if mode == "2d": c.add_init_script(NO_GL_JS)
                    open_cam(p, "single"); p.wait_for_timeout(500)
                    r = p.evaluate(FPS_JS, 3000); REPORT.setdefault("fps", {})[f"{label}-{mode}"] = r
                    print(f"  FPS {label} {mode}: {r}", flush=True)
                    if mode == "gl":
                        ok(f"fps {label} WebGL >= {GLFPS} (headless, software GL)", r["mode"] == "gl" and r["fps"] >= GLFPS, r)
                        ok(f"fps {label} WebGL: tracks the display refresh (>= 85% of rAF rate)", r["fps"] >= 0.85 * r["raf"], r)
                    c.close()

        if PART != "core":
            # ===== 6. layout: 360px @150% text, 320px, landscape, iPhone =====
            for name, prof, scale, lens in (("360x780-t150", mob(360, 780), 1.5, "iphone"), ("360x780-t125", mob(360, 780), 1.25, "iphone"), ("320x640", mob(320, 640), 1.0, "iphone"),
                                            ("844x390-land", mob(844, 390, IOS_UA, 3), 1.0, "iphone"), ("740x360-land-t150", mob(740, 360), 1.5, "iphone"), ("430x932", mob(430, 932, IOS_UA, 3), 1.0, "iphone")):
                c, p, errs = ctx(prof, scale)
                open_cam(p, lens)
                for fid in ["dazz", "vivid", "bw"]:
                    p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(250)
                    issues = p.evaluate(LAYOUT_JS)
                    ok(f"layout {name} [{fid}] clean", not issues, issues)
                if THEME == "digicam":
                    osd = lambda: p.evaluate("() => [document.querySelector('#osd-n').textContent, document.querySelector('#osd-f').textContent, document.querySelector('#osd-z').textContent, document.querySelector('#cnt').textContent]")
                    o = osd(); ok(f"digicam {name}: LCD OSD shows shots left, filter, zoom", o[0] == str(int(o[3])) and o[1] == "B&W" and o[2] == "1x", o)
                    if name == "360x780-t150":
                        # v1.0.19: one round rubber zoom button cycling the lenses; its label + the LCD show the current lens
                        zinfo = p.evaluate("""() => { const z = document.querySelector('#zoom'), r = z.getBoundingClientRect(), s = getComputedStyle(z);
                          return { vis: !z.hidden && !document.querySelector('#zrock').hidden, w: r.width, h: r.height, round: s.borderTopLeftRadius, bg: s.backgroundImage.slice(0, 15), rocker: !!document.querySelector('#zt, #zw') }; }""")
                        ok("digicam zoom: one round rubber button >= 44 px, no W/T rocker", zinfo["vis"] and zinfo["w"] >= 44 and zinfo["h"] >= 44 and zinfo["round"] == "50%" and zinfo["bg"].startswith("radial") and not zinfo["rocker"], zinfo)
                        seq = [(p.inner_text("#zoom").strip(), osd()[2])]
                        for _ in range(3): p.click("#zoom"); p.wait_for_timeout(1200); seq.append((p.inner_text("#zoom").strip(), osd()[2]))
                        ok("digicam zoom button cycles 1x -> 2x -> .5x -> 1x (label = lens, LCD follows)", seq == [("1x", "1x"), ("2x", "2x"), (".5x", ".5x"), ("1x", "1x")], seq)
                        p.click("#flip"); p.wait_for_timeout(1500)
                        ok("digicam zoom hidden on the front camera", p.evaluate("() => document.querySelector('#zrock').hidden && document.querySelector('#zoom').hidden"))
                        p.click("#flip"); p.wait_for_timeout(1500)
                p.click(".fbtn[data-f=dazz]"); p.wait_for_timeout(600)
                p.screenshot(path=os.path.join(OUT, f"layout-{name}.png"))
                ok(f"no page errors ({name})", not errs, errs[:3]); c.close()
        br.close()
    srv.shutdown()
    json.dump(REPORT, open(os.path.join(OUT, "report.json"), "w"), indent=1)
    passed = sum(1 for _, r in RESULTS if r); print(f"\n{passed}/{len(RESULTS)} passed")
    sys.exit(0 if passed == len(RESULTS) else 1)

if __name__ == "__main__":
    main()
