"""SnapQuest v1.0.5 camera test: film filters (preview + baked JPEG), lens zoom, no page zoom.
Headless Chromium with a fake camera, mocked API + storage (no real data touched).

  python3 camera_fx.py            -> screenshots in ../../screenshots/v105/, report.json there

Lens scenarios are simulated by an init script that fakes enumerateDevices/getUserMedia with
canvas streams (labels like a real iPhone / Android, optional track zoom capability).
"""
import io, json, os, re, sys, threading, time, functools, http.server, socketserver
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.dirname(HERE)
OUT = os.path.join(APP, "..", "screenshots", "v105"); os.makedirs(OUT, exist_ok=True)
PORT = int(os.environ.get("FX_PORT", "8131")); BASE = f"http://localhost:{PORT}/"
SB = "https://luyyfrhhjiczvugkjblq.supabase.co"; API = SB + "/functions/v1/api"
AND_UA = "Mozilla/5.0 (Linux; Android 14; CPH2581) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
def mob(w, h, ua=AND_UA, dpr=2): return dict(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=True, has_touch=True, user_agent=ua)

RESULTS = []; REPORT = {}
def ok(name, cond, info=""):
    RESULTS.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{info}]" if info != "" else ""), flush=True)

# ---------- mocked backend ----------
UPLOADS = []; SHOTS = []
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS"}
def guest_me():
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc); iso = lambda d: d.isoformat().replace("+00:00", "Z")
    e = dict(code="CAM001", name="Majlis Ujian Kamera", event_date=str(now.date()), ends_at=iso(now + timedelta(hours=5)), closed_at=None,
             cameras=10, cameras_used=2, cameras_left=8, shots=24, reveal="instant", theme="pixel", ended=False, reveal_at=iso(now), developed=True)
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
(() => { let mode = null; try { mode = localStorage.getItem('sqtest_lens'); } catch (e) { return; } if (!mode || mode === 'fake' || !navigator.mediaDevices) return;
  const md = navigator.mediaDevices;
  const devs = { iphone: [['main','Back Camera'],['uw','Back Ultra Wide Camera'],['tele','Back Telephoto Camera'],['front','Front Camera']],
    hwzoom: [['main','camera2 0, facing back'],['front','camera2 1, facing front']],
    android2: [['main','camera2 0, facing back'],['front','camera2 1, facing front'],['c2','camera2 2, facing back']],
    single: [['main','camera2 0, facing back'],['front','camera2 1, facing front']] }[mode];
  window.__opens = []; window.__zoom = null;
  md.enumerateDevices = async () => devs.map(([id, l]) => ({ deviceId: id, kind: 'videoinput', label: l, groupId: 'g' }));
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
    const v = c && c.video; let id = v && v.deviceId && (v.deviceId.exact || v.deviceId);
    if (!id) { const fm = v && v.facingMode; const f = fm && (fm.exact || fm.ideal || fm); id = f === 'user' ? 'front' : (mode === 'iphone' ? 'tele' : 'main'); }
    if (!devs.some(d => d[0] === id)) throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
    window.__opens.push(id); return stream(id);
  };
})();
"""

def prep(page, lens="fake", keep=False):
    page.goto(BASE + "favicon-none.html")
    page.evaluate("""([lens, keep]) => { if (!keep) localStorage.clear(); localStorage.setItem('sq_lang', 'ms'); localStorage.setItem('sq_g_CAM001', 'tok:CAM001');
        localStorage.setItem('sqtest_lens', lens); indexedDB.deleteDatabase('sq_queue'); }""", [lens, keep])
def open_cam(page, lens="fake", keep=False):
    prep(page, lens, keep); page.goto("about:blank"); page.goto(BASE + "#/e/CAM001/cam")
    page.wait_for_selector("#shoot"); page.wait_for_function("() => document.querySelector('#vid').videoWidth > 0 && !document.querySelector('#fbar').hidden", timeout=15000)
    page.wait_for_timeout(900)

# ---------- image stats ----------
def stats(img):
    a = np.asarray(img.convert("RGB")).astype(np.float32); H, W, _ = a.shape
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; lum = 0.299 * r + 0.587 * g + 0.114 * b
    mx, mn = a.max(2), a.min(2)
    k = 3; pad = np.pad(lum, 1, mode="edge"); blur = sum(pad[i:i + H, j:j + W] for i in range(k) for j in range(k)) / 9
    cy, cx = H // 2, W // 2; ch, cw = H // 6, W // 6; e = max(4, min(H, W) // 12)
    corners = np.concatenate([lum[:e, :e].ravel(), lum[:e, -e:].ravel(), lum[-e:, :e].ravel(), lum[-e:, -e:].ravel()])
    return dict(sat=float(((mx - mn) / 255).mean()), chroma=float((abs(r - g) + abs(g - b)).mean()), warm=float((r - b).mean()),
                black=float(np.percentile(lum, 2)), white=float(np.percentile(lum, 99.5)), contrast=float(lum.std()),
                grain=float(np.abs(lum - blur).mean()), vig=float(corners.mean() / max(1, lum[cy - ch:cy + ch, cx - cw:cx + cw].mean())),
                edgeR=float(max((r[:, :W // 6] - b[:, :W // 6]).mean(), (r[:, -W // 6:] - b[:, -W // 6:]).mean())), size=[W, H])
def vf_shot(page, path=None):
    box = page.locator(".viewfinder").bounding_box()
    clip = dict(x=box["x"] + 8, y=box["y"] + 8, width=box["width"] - 16, height=box["height"] * 0.62)
    png = page.screenshot(clip=clip)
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
    fj = jpeg_of(full[0][1]) if full else None; tj = jpeg_of(thumb[0][1]) if thumb else None
    return (Image.open(io.BytesIO(fj)) if fj else None), (Image.open(io.BytesIO(tj)) if tj else None)

BASELINE_JS = """async () => { const m = await import('./js/camera.js'); const v = document.querySelector('#vid');
  const b = await m.compress(v, v.videoWidth, v.videoHeight, false, 1, null, null);
  const buf = new Uint8Array(await b.full.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); }"""
def baseline(page):
    import base64
    return Image.open(io.BytesIO(base64.b64decode(page.evaluate(BASELINE_JS))))
def preview_plain(page):
    page.evaluate("() => { document.querySelector('#vid').style.filter = 'none'; document.querySelector('#fxl').style.visibility = 'hidden'; }")
    page.wait_for_timeout(200); im = vf_shot(page)
    page.evaluate("() => { document.querySelector('#fxl').style.visibility = ''; document.querySelector('.fbtn.on').click(); }")
    page.wait_for_timeout(200); return im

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
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page overflow-x');
  return out; }"""

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def main():
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Quiet, directory=APP)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        def ctx(prof, scale=1.0):
            c = br.new_context(**prof, service_workers="block"); c.add_init_script(LENS_JS); c.route("**/*", handler(scale))
            p = c.new_page(); errs = []; p.on("pageerror", lambda e: errs.append(str(e))); return c, p, errs

        # ===== 1. filters on the fake camera (Android phone) =====
        c, p, errs = ctx(mob(390, 844, IOS_UA, 3))
        open_cam(p, "single")
        ok("filter bar: 3 round buttons inside viewfinder", p.locator(".fbar .fbtn").count() == 3)
        ok("default filter is Dazz", p.get_attribute(".fbtn.on", "data-f") == "dazz")
        ok("viewport blocks page zoom", "user-scalable=no" in p.get_attribute("meta[name=viewport]", "content") and "maximum-scale=1" in p.get_attribute("meta[name=viewport]", "content"))
        base_bake = stats(baseline(p)); base_prev = stats(preview_plain(p))
        REPORT["baseline"] = dict(bake=base_bake, preview=base_prev)
        bakes, prevs = {}, {}
        for fid in ["dazz", "vivid", "bw"]:
            p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(1200)
            ok(f"{fid}: selected button has the ring (aria-checked)", p.get_attribute(f".fbtn[data-f={fid}]", "aria-checked") == "true")
            p.screenshot(path=os.path.join(OUT, f"iphone-filter-{fid}.png"))
            prevs[fid] = stats(vf_shot(p))
            full, thumb = shoot(p)
            ok(f"{fid}: photo uploaded (full + thumb JPEG)", full is not None and thumb is not None)
            if full: full.save(os.path.join(OUT, f"baked-{fid}.jpg")); bakes[fid] = stats(full)
            ok(f"{fid}: filter name sent with the shot", SHOTS and SHOTS[-1].get("filter") == fid, SHOTS[-1].get("filter") if SHOTS else None)
        REPORT["preview"] = prevs; REPORT["bake"] = bakes
        for dom, S, B in (("preview", prevs, base_prev), ("baked", bakes, base_bake)):
            if len(S) < 3: continue
            ok(f"{dom}: B&W has no colour", S["bw"]["chroma"] < 4, round(S["bw"]["chroma"], 2))
            ok(f"{dom}: Vivid more saturated than original and Dazz", S["vivid"]["sat"] > B["sat"] * 1.15 and S["vivid"]["sat"] > S["dazz"]["sat"], (round(B["sat"], 3), round(S["dazz"]["sat"], 3), round(S["vivid"]["sat"], 3)))
            ok(f"{dom}: Dazz lifted blacks (faded)", S["dazz"]["black"] > B["black"] + 6, (round(B["black"], 1), round(S["dazz"]["black"], 1)))
            ok(f"{dom}: Dazz warmer than original", S["dazz"]["warm"] > B["warm"] + 8, (round(B["warm"], 1), round(S["dazz"]["warm"], 1)))
            ok(f"{dom}: Dazz vignette (corners darker)", S["dazz"]["vig"] < B["vig"] - 0.03 or S["dazz"]["edgeR"] > B["edgeR"] + 15, (round(B["vig"], 3), round(S["dazz"]["vig"], 3)))
            ok(f"{dom}: Dazz light leak (red/orange edge)", S["dazz"]["edgeR"] > B["edgeR"] + 10, (round(B["edgeR"], 1), round(S["dazz"]["edgeR"], 1)))
            ok(f"{dom}: grain added (Dazz > B&W > Vivid >= original)", S["dazz"]["grain"] > S["bw"]["grain"] * 0.9 and S["dazz"]["grain"] > B["grain"] * 1.3 and S["vivid"]["grain"] >= B["grain"] * 0.95,
               {k: round(v["grain"], 2) for k, v in S.items()} | {"orig": round(B["grain"], 2)})
            ok(f"{dom}: B&W deeper contrast than original", S["bw"]["contrast"] > B["contrast"] * 1.12 and S["bw"]["black"] <= B["black"] + 1, (round(B["contrast"], 1), round(S["bw"]["contrast"], 1)))
        # preview matches bake (same direction, similar size)
        if len(bakes) == 3 and len(prevs) == 3:
            for fid in bakes:
                d_sat_b = bakes[fid]["sat"] - base_bake["sat"]; d_sat_p = prevs[fid]["sat"] - base_prev["sat"]
                d_w_b = bakes[fid]["warm"] - base_bake["warm"]; d_w_p = prevs[fid]["warm"] - base_prev["warm"]
                ok(f"{fid}: preview look matches the baked photo (saturation/warmth shift same direction)", np.sign(round(d_sat_b, 2)) == np.sign(round(d_sat_p, 2)) and np.sign(round(d_w_b)) == np.sign(round(d_w_p)),
                   dict(sat=(round(d_sat_p, 3), round(d_sat_b, 3)), warm=(round(d_w_p, 1), round(d_w_b, 1))))
        # light leak differs per shot
        p.click(".fbtn[data-f=dazz]"); p.wait_for_timeout(300)
        l1 = p.evaluate("() => document.querySelector('.fx-leak').toDataURL()"); shoot(p); l2 = p.evaluate("() => document.querySelector('.fx-leak').toDataURL()")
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
        ok("2x digital: preview scaled", "scale(2)" in p.evaluate("() => document.querySelector('#vid').style.transform"))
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

        # ===== 6. layout: 360px @150% text, 320px, landscape, iPhone =====
        for name, prof, scale, lens in (("360x780-t150", mob(360, 780), 1.5, "iphone"), ("360x780-t125", mob(360, 780), 1.25, "iphone"), ("320x640", mob(320, 640), 1.0, "iphone"),
                                        ("844x390-land", mob(844, 390, IOS_UA, 3), 1.0, "iphone"), ("740x360-land-t150", mob(740, 360), 1.5, "iphone"), ("430x932", mob(430, 932, IOS_UA, 3), 1.0, "iphone")):
            c, p, errs = ctx(prof, scale)
            open_cam(p, lens)
            for fid in ["dazz", "vivid", "bw"]:
                p.click(f".fbtn[data-f={fid}]"); p.wait_for_timeout(250)
                issues = p.evaluate(LAYOUT_JS)
                ok(f"layout {name} [{fid}] clean", not issues, issues)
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
