"""SnapQuest responsive audit (headless Chromium).
Serves the app locally, mocks the API with fixtures (incl. very long names) so no real
event data is touched, then visits every screen at many viewports, runs layout checks
and saves screenshots.

  python3 responsive.py <label> [viewport-filter] [screen-filter]
  -> screenshots in ../../screenshots/responsive/<label>/<viewport>/<screen>.png
  -> report in ../../screenshots/responsive/<label>/report.json

Text scaling (Android "large font") is simulated by scaling every CSS font-size in the
served CSS/JS by the factor (layout boxes in px stay the same, like Chrome's text scaling).
Host screens need a real session for supabase-js; it is read from /tmp/rsp/session.json
(demo account) or a fake one is made. API calls never leave the sandbox.
"""
import io, json, os, re, sys, threading, time, functools, http.server, socketserver
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
LABEL = sys.argv[1] if len(sys.argv) > 1 else "run"
VPF = sys.argv[2] if len(sys.argv) > 2 else ""
SCF = sys.argv[3] if len(sys.argv) > 3 else ""
OUT = os.path.join(APP, "..", "screenshots", "responsive", LABEL)
os.makedirs(OUT, exist_ok=True)
PORT = int(os.environ.get("RSP_PORT", "8093"))
BASE = f"http://localhost:{PORT}/"
API = "https://luyyfrhhjiczvugkjblq.supabase.co/functions/v1/api"
THEME = os.environ.get("RSP_THEME", "pixel")  # v1.0.13: event theme of every mocked event (pixel | digicam | wedding v1.0.19 | polaroid v1.0.25)
PICK = os.environ.get("RSP_PICK", THEME if THEME in ("wedding", "polaroid") else "digicam")  # theme clicked in screen 28

AND_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
def mob(w, h, ua=AND_UA, dpr=2): return dict(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=True, has_touch=True, user_agent=ua)
VIEWPORTS = [
    ("320x640", mob(320, 640), 1.0),
    ("360x780", mob(360, 780), 1.0),
    ("360x780-t125", mob(360, 780), 1.25),
    ("360x780-t150", mob(360, 780), 1.5),
    ("288x624-zoom125", mob(288, 624), 1.0),   # 360px phone with 125% page zoom (Chrome a11y zoom)
    ("390x844-iphone", mob(390, 844, IOS_UA, 3), 1.0),
    ("430x932", mob(430, 932, IOS_UA, 3), 1.0),
    ("844x390-land", mob(844, 390, IOS_UA, 3), 1.0),
    ("820x1180-ipad", mob(820, 1180, IPAD_UA, 2), 1.0),
    ("1280x900", dict(viewport={"width": 1280, "height": 900}), 1.0),
    ("1920x1080", dict(viewport={"width": 1920, "height": 1080}), 1.0),
]

# ---------------- fixtures ----------------
NOW = datetime.now(timezone.utc)
iso = lambda d: d.isoformat().replace("+00:00", "Z")
today = (NOW + timedelta(hours=8)).date()
LONG = "Majlis Perkahwinan Muhammad Hafiz bin Abdullah & Nurul Syafiqah binti Ismail 2026"
WORD = "MajlisHariJadiKe40DatoSeriPanglimaAbdulRahmanSuperpanjang"
GLONG = "Christopher Alexander Montgomery-Wellington III"

def ev(code, name, ended=False, reveal="after", developed=None, date=today, cams=50, used=12, shots=24, photos=40, purged=False):
    ends = NOW - timedelta(hours=80 if purged else 2) if ended or purged else NOW + timedelta(hours=6)
    ended = ended or purged
    dev = ended or reveal == "instant" if developed is None else developed
    return dict(code=code, name=name, event_date=str(date), ends_at=iso(ends), closed_at=iso(ends) if ended else None,
                cameras=cams, cameras_used=used, cameras_left=max(0, cams - used), shots=shots, reveal=reveal, theme=THEME,
                ended=ended, reveal_at=iso(ends), developed=dev, photos=0 if purged else photos, created_at=iso(NOW - timedelta(days=3)),
                purge_at=iso(ends + timedelta(hours=72)), purged=purged, purged_at=iso(ends + timedelta(hours=72, minutes=7)) if purged else None, shared_album=True)

EVENTS = [
    ev("LIVE01", LONG, photos=128),
    ev("LIVE02", "Majlis Instant", reveal="instant", cams=5, used=3, shots=2, photos=2),
    ev("UPC001", "Hari Keluarga Gereja SIB Piasau Kota Belud", date=today + timedelta(days=9), used=0, photos=0),
    ev("END001", WORD, ended=True, photos=5),
    ev("END002", "Majlis Ujian SnapQuest", ended=True, cams=2, used=2, shots=3, photos=5),
    ev("PURG01", "Majlis Lama (gambar dipadam) Kampung Piasau", purged=True, photos=31),  # v1.0.20
]
def img(i): return f"https://img.test/p{i % 6}.jpg"
def guests():
    names = [GLONG, "Aina", "Ben", "Nurul Syafiqah binti Ismail", "Mak Cik Rosnah (Kampung Piasau, Kota Belud)", "X", "Dr. Ahmad Faizal bin Haji Mohd Yusof", "Lee"]
    out = []; k = 0
    for gi, n in enumerate(names):
        ph = []
        for s in range([18, 5, 3, 9, 1, 0, 12, 24][gi]):
            k += 1; ph.append(dict(id=f"p{k}", seq=s + 1, taken_at=iso(NOW), url=img(k), thumb=img(k)))
        out.append(dict(id=f"g{gi}", name=n, shots_used=len(ph), photos=ph, share_mode="event" if gi in (0, 1, 3, 7) else "host"))  # v1.0.21+ Dikongsi badge
    return out
GUESTS = guests()
HOST_EVENT = dict(event={k: v for k, v in EVENTS[0].items() if k != "photos"}, stats=dict(shots_taken=72, photos=72, bytes=9e6), guests=GUESTS)
HOST_ENDED = dict(event={k: v for k, v in EVENTS[3].items() if k != "photos"}, stats=dict(shots_taken=72, photos=72, bytes=9e6), guests=GUESTS)
HOST_PURGED = dict(event={k: v for k, v in EVENTS[5].items() if k != "photos"}, stats=dict(shots_taken=31, photos=0, bytes=0), guests=[dict(g, photos=[]) for g in GUESTS])
HOST_EMPTY = dict(event={k: v for k, v in EVENTS[2].items() if k != "photos"}, stats=dict(shots_taken=0, photos=0, bytes=0), guests=[])

def guest_me(code):
    if code == "GDEV01":   # after-mode, still running, photos developing
        e = ev(code, LONG, reveal="after", developed=False, shots=24)
        ph = [dict(id=f"d{i}", seq=i + 1, status="done", taken_at=iso(NOW), url=None, thumb=None) for i in range(9)]
        g = dict(name=GLONG, recovery_code="ABCD2345", shots_used=9, shots_left=15)
    elif code == "GDONE1":  # developed
        e = ev(code, WORD, ended=True, shots=24)
        ph = [dict(id=f"q{i}", seq=i + 1, status="done", taken_at=iso(NOW), url=img(i), thumb=img(i), bytes=300000) for i in range(14)]
        g = dict(name="Nurul Syafiqah binti Ismail", recovery_code="WXYZ6789", shots_used=14, shots_left=10, share_mode="event", share_chosen=True)
    elif code == "GSHR01":  # v1.0.21+: joined, has not picked photo sharing yet
        e = ev(code, LONG, reveal="after", developed=False, shots=24)
        ph = []; g = dict(name=GLONG, recovery_code="SHRE2345", shots_used=0, shots_left=24, share_mode="host", share_chosen=False)
    elif code == "GPURG1":  # v1.0.20: photos auto-deleted
        e = ev(code, WORD, purged=True, shots=24)
        ph = []; g = dict(name="Aina", recovery_code="PQRS2345", shots_used=14, shots_left=10)
    else:                   # live camera
        e = ev(code, LONG, reveal="after", developed=False, shots=24)
        ph = []; g = dict(name=GLONG, recovery_code="KLMN3456", shots_used=3, shots_left=21)
    e.pop("photos", None)
    return dict(event=e, guest=g, photos=ph)

def guest_album(code):  # v1.0.21+ shared album fixtures
    e = guest_me(code)["event"]
    base = dict(enabled=True, developed=e["developed"], reveal_at=e["reveal_at"], purged=e["purged"], share_mode="event", photographers=[], total=0)
    if not e["developed"]: return base
    names = [(GLONG, False, 7), ("Nurul Syafiqah binti Ismail", True, 4), ("Aina", False, 2), ("Mak Cik Rosnah (Kampung Piasau, Kota Belud)", False, 11)]
    k = 0
    for gi, (n, mine, cnt) in enumerate(names):
        ph = []
        for s_ in range(cnt):
            k += 1; ph.append(dict(id=f"a{k}", seq=cnt - s_, taken_at=iso(NOW), bytes=420000, url=img(k), thumb=img(k)))
        base["photographers"].append(dict(key=f"p{gi + 1}", name=n, mine=mine, photos=ph))
    base["total"] = k
    return base

def api_response(body):
    a = body.get("action"); code = str(body.get("code") or "").upper()
    if a == "my_events": return 200, dict(events=EVENTS)
    if a == "host_event": return 200, {"UPC001": HOST_EMPTY, "END001": HOST_ENDED, "PURG01": HOST_PURGED}.get(code, HOST_EVENT)
    if a == "event_public":
        e = ev(code, LONG if code != "FULL01" else "Majlis Penuh", used=12 if code != "FULL01" else 50, purged=code.startswith("PURG")); e.pop("photos")
        return 200, dict(event=e)
    if a == "delete_photos": ids = body.get("photo_ids") or []; return 200, dict(deleted=len(ids), ids=ids, refunded=len(ids), refund=True)
    if a == "guest_me": return 200, guest_me(str(body.get("code") or "") or "LIVE01")
    if a == "guest_share": return 200, dict(share_mode=body.get("mode"), share_chosen=True)
    if a == "guest_album": return 200, guest_album(str(body.get("code") or ""))
    return 200, {}

# guest_me body has only gt; map token -> code
def token_code(gt): return gt.split(":", 1)[1] if gt and ":" in gt else "CAM001"

_imgs = {}
def jpeg(i):
    if i not in _imgs:
        from PIL import Image, ImageDraw
        w, h = [(800, 600), (600, 800), (800, 800), (1200, 500), (500, 1000), (900, 600)][i]
        im = Image.new("RGB", (w, h), [(90, 150, 220), (230, 120, 80), (80, 180, 120), (200, 180, 60), (150, 90, 200), (60, 60, 80)][i])
        d = ImageDraw.Draw(im); d.rectangle([w // 4, h // 4, 3 * w // 4, 3 * h // 4], outline=(255, 255, 255), width=12)
        b = io.BytesIO(); im.save(b, "JPEG", quality=70); _imgs[i] = b.getvalue()
    return _imgs[i]

CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS"}
FS_RE = re.compile(r"(font-size\s*:\s*)([^;\"}]+)")
def scale_fs(text, f):
    def num(m): return f"{float(m.group(1)) * f:.2f}px"
    def rep(m):
        v = m.group(2)
        if "var(" in v: return m.group(0)
        return m.group(1) + re.sub(r"(\d+(?:\.\d+)?)px", num, v)
    return FS_RE.sub(rep, text)

def make_handler(scale):
    def h(route):
        req = route.request; url = req.url
        if url.startswith(API):
            if req.method == "OPTIONS": return route.fulfill(status=204, headers=CORS, body="")
            body = json.loads(req.post_data or "{}")
            if body.get("action") in ("guest_me", "guest_album", "guest_share"): body["code"] = token_code(body.get("gt"))
            st, js = api_response(body)
            return route.fulfill(status=st, headers={**CORS, "content-type": "application/json"}, body=json.dumps(js))
        if url.startswith("https://img.test/"):
            i = int(re.search(r"p(\d)", url).group(1))
            return route.fulfill(status=200, headers={**CORS, "content-type": "image/jpeg"}, body=jpeg(i))
        if url.startswith(BASE):
            if scale != 1 and re.search(r"\.(css|js)(\?|$)", url) and "/vendor/" not in url:
                path = os.path.join(APP, url[len(BASE):].split("?")[0])
                txt = open(path, encoding="utf-8").read()
                ct = "text/css" if path.endswith(".css") else "text/javascript"
                return route.fulfill(status=200, headers={"content-type": ct}, body=scale_fs(txt, scale))
            return route.continue_()
        if url.startswith(("data:", "blob:")): return route.continue_()
        if "supabase.co/auth" in url:  # session refresh / settings: answer offline
            return route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body=json.dumps({"external": {"google": False}}))
        return route.abort()
    return h

# ---------------- checks (run in page) ----------------
CHECK_JS = r"""
() => {
  const W = innerWidth, H = innerHeight, out = {overflowX: 0, offscreen: [], squeezed: [], textOverflow: [], smallInputs: [], smallTaps: [], overlap: []};
  out.overflowX = Math.max(0, document.documentElement.scrollWidth - W);
  const vis = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const desc = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; if (el.className && typeof el.className === 'string') s += '.' + el.className.trim().split(/\s+/).join('.'); const tx = (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 40); return s + (tx ? ` "${tx}"` : ''); };
  const roots = document.querySelectorAll('.page, .cam, .modal, .dialog, .topbar, .logo-wrap');
  const all = []; roots.forEach(r => r.querySelectorAll('*').forEach(e => all.push(e)));
  const skip = (el) => el.closest('svg, canvas, .sr, .hero .scene, [hidden]') && !(el.tagName === 'svg' && !el.parentElement.closest('svg'));
  for (const el of all) {
    if (el.closest('svg') && el.tagName !== 'svg') continue;
    if (el.closest('.sr,[hidden]') || !vis(el)) continue;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    // offscreen horizontally (ignore fixed-position full-bleed and hero art)
    if ((r.right > W + 1 || r.left < -1) && !el.closest('.hero-art')) out.offscreen.push(desc(el) + ` [${Math.round(r.left)}..${Math.round(r.right)}]`);
    // own text
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    const fs = parseFloat(s.fontSize);
    if (own.length >= 4) {
      const tops = new Set(); for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(n); for (const q of rg.getClientRects()) if (q.width > 0) tops.add(Math.round(q.top)); }
      const lines = tops.size;
      if ((r.width < fs * 2.6 && lines >= 3) || (lines >= 4 && own.length / lines < 3.5)) out.squeezed.push(desc(el) + ` w=${Math.round(r.width)} lines=${lines}`);
    }
    // content wider than box, not intentionally clipped
    if (el.scrollWidth > el.clientWidth + 2 && s.overflowX === 'visible' && !/^(input|select|textarea|img|video|canvas|svg)$/i.test(el.tagName) && el.clientWidth > 0 && s.display !== 'inline') {
      out.textOverflow.push(desc(el) + ` scroll=${el.scrollWidth} client=${el.clientWidth}`);
    }
    if (/^(input|select|textarea)$/i.test(el.tagName) && !['checkbox','radio','hidden','file'].includes(el.type) && fs < 16) out.smallInputs.push(desc(el) + ` fs=${fs}`);
    const tappable = el.matches('a[href], button, select, input:not([type=hidden]):not([type=file]), .seg span, label:has(> input[type=checkbox])');
    if (tappable && !el.matches('.seg input, label:has(> input[type=checkbox]) > input')) {
      if (r.height < 43.5 || r.width < 43.5) out.smallTaps.push(desc(el) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  // flex/grid siblings overlapping each other
  document.querySelectorAll('.row, .btngrid, .guest-h, .mbar, .cam-top, .cam-deck, .tabs, .stats, .seg, .stepper, .topbar, .selbar, .sel-btns, .galbar, .theme-pick, .zrock, .osd-top, .osd-sub, .fbar').forEach(c => {
    if (!vis(c)) return;
    const k = [...c.children].filter(vis).map(e => [e, e.getBoundingClientRect()]);
    for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
      const a = k[i][1], b = k[j][1];
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2 && !k[i][0].matches('.deck-label') && !k[j][0].matches('.deck-label')) out.overlap.push(desc(k[i][0]) + ' X ' + desc(k[j][0]));
    }
  });
  // camera: viewfinder size
  const vf = document.querySelector('.viewfinder'); if (vf) { const r = vf.getBoundingClientRect(); out.viewfinder = [Math.round(r.width), Math.round(r.height)]; const d = document.querySelector('.cam-deck').getBoundingClientRect(); out.deckBottom = Math.round(d.bottom); out.vh = H; }
  for (const k in out) if (Array.isArray(out[k])) out[k] = [...new Set(out[k])];
  return out;
}
"""

# ---------------- screens ----------------
SESSION = None
def session_json():
    global SESSION
    if SESSION: return SESSION
    p = "/tmp/rsp/session.json"
    s = json.load(open(p)) if os.path.exists(p) else {"access_token": "x", "refresh_token": "y", "token_type": "bearer", "user": {"id": "u1", "email": "sqtest8597778@users.snapquest.app", "user_metadata": {"display_name": "Hale (test)"}}}
    s["expires_in"] = 3600 * 24 * 365; s["expires_at"] = int(time.time()) + 3600 * 24 * 365
    SESSION = json.dumps(s); return SESSION

def prep(page, auth=True, lang="ms", deny=False, install=None):
    page.goto("about:blank"); page.goto(BASE + "favicon-none.html")
    page.evaluate("""([s, auth, lang, deny, theme, install]) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('sq_lang', lang);
        // v1.0.16: the guest install step is skipped on every screen except the install screens (install = forced platform)
        if (install) localStorage.setItem('sqtest_platform', install); else localStorage.setItem('sq_install_skip', '1');
        if (auth) localStorage.setItem('sq_auth', s);
        for (const c of ['CAM001','GDEV01','GDONE1','GPURG1','GSHR01']) localStorage.setItem('sq_g_' + c, 'tok:' + c);
        if (deny) localStorage.setItem('sqtest_deny', '1');
        // guests who already opened an event's page remember its theme (recovery page for that code)
        localStorage.setItem('sq_theme_ABC123', theme); }""", [session_json(), auth, lang, deny, THEME, install])

def go(page, hash, sel, auth=True, lang="ms", deny=False, wait=500, install=None):
    prep(page, auth, lang, deny, install)
    page.goto("about:blank"); page.goto(BASE + hash)
    page.wait_for_selector(sel, timeout=15000); page.wait_for_timeout(wait)

def s_viewer(page):
    go(page, "#/ev/LIVE01?tab=gallery", ".thumb img"); page.click(".thumb >> nth=0"); page.wait_for_selector(".modal img"); page.wait_for_timeout(500)
def s_dialog(page):
    go(page, "#/ev/LIVE01?tab=settings", "#del"); page.click("#del"); page.wait_for_selector(".dialog"); page.wait_for_timeout(200)
def s_select(page, lang="ms"):  # v1.0.12 select mode: 3 photos + one guest's "select all"
    go(page, "#/ev/LIVE01?tab=gallery", ".thumb img", lang=lang, wait=900); page.click("#selon"); page.wait_for_selector(".selbar")
    for i in (0, 1, 5): page.click(f".guest-sec >> nth=0 >> .thumb >> nth={i}")
    page.click("[data-selg=g2]"); page.wait_for_timeout(200)
def s_selconfirm(page):
    s_select(page); page.click("#seldel"); page.wait_for_selector(".dialog .dlg-note"); page.wait_for_timeout(200)
def s_viewerdel(page):
    s_viewer(page); page.click("#vdel"); page.wait_for_selector(".dialog"); page.wait_for_timeout(200)
def s_themepick(page):  # v1.0.13: theme picker in the new event form, Digicam (or RSP_PICK) picked
    go(page, "#/new", "#tp-new"); page.click(f"#tp-new [data-tid={PICK}]"); page.locator("#tp-new").scroll_into_view_if_needed(); page.wait_for_timeout(200)
def s_camflash(page):  # camera with the flash toggle on (OSD flash icon in digicam)
    go(page, "#/e/CAM001/cam", "#shoot", auth=False, wait=1500)
    page.evaluate("() => { const f = document.querySelector('#flash'); f.hidden = false; f.click(); }"); page.wait_for_timeout(200)
def s_albumviewer(page):
    go(page, "#/e/GDONE1/roll?tab=album", ".album-sec img", auth=False, wait=900); page.click("[data-apid] >> nth=0"); page.wait_for_selector(".modal img"); page.wait_for_timeout(500)
def s_newkbd(page):  # name input focused (keyboard): field must stay visible
    go(page, "#/new", "#f-new"); page.fill("#n", LONG); page.focus("#shots")

def s_install(page, plat, lang="ms", prompt=False):  # v1.0.16 guest install step (platform forced by the test hook)
    go(page, "#/e/JOIN01", "#inst-cont", auth=False, lang=lang, install=plat)
    if prompt:  # Chrome's beforeinstallprompt, simulated
        page.evaluate("""() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => {}; e.userChoice = Promise.resolve({outcome: 'accepted'}); window.dispatchEvent(e); }""")
        page.wait_for_selector("#inst-go:not([hidden])")
    page.wait_for_timeout(300)

SCREENS = [
    ("01-landing", lambda p: go(p, "", "#f-code", auth=False)),
    ("02-landing-en", lambda p: go(p, "", "#f-code", auth=False, lang="en")),
    ("03-guest-join", lambda p: go(p, "#/e/JOIN01", "#f-join", auth=False)),
    ("04-guest-full", lambda p: go(p, "#/e/FULL01", ".err-box", auth=False)),
    ("05-guest-camera", lambda p: go(p, "#/e/CAM001/cam", "#shoot", auth=False, wait=1500)),
    ("06-camera-fallback", lambda p: go(p, "#/e/CAM001/cam", "#vmsg:not([hidden])", auth=False, deny=True, wait=600)),
    ("07-roll-developing", lambda p: go(p, "#/e/GDEV01/roll", ".recov", auth=False)),
    ("08-roll-developed", lambda p: go(p, "#/e/GDONE1/roll", ".recov", auth=False, wait=900)),
    ("09-recover", lambda p: go(p, "#/recover/ABC123", "#f-rc", auth=False)),
    ("10-login", lambda p: go(p, "#/login", "#f-auth", auth=False)),
    ("11-signup", lambda p: go(p, "#/login?m=signup", "#dn", auth=False)),
    ("12-my-events", lambda p: go(p, "#/events", ".evitem")),
    ("13-new-event", lambda p: go(p, "#/new", "#f-new")),
    ("14-dash-qr", lambda p: go(p, "#/ev/LIVE01?tab=qr", "#qr", wait=700)),
    ("15-dash-gallery", lambda p: go(p, "#/ev/LIVE01?tab=gallery", ".thumb img", wait=1200)),
    ("16-viewer", s_viewer),
    ("17-dash-settings", lambda p: go(p, "#/ev/LIVE01?tab=settings", "#del")),
    ("18-delete-dialog", s_dialog),
    ("19-dash-empty", lambda p: go(p, "#/ev/UPC001?tab=gallery", ".empty")),
    ("20-my-events-en", lambda p: go(p, "#/events", ".evitem", lang="en")),
    ("21-dash-settings-en", lambda p: go(p, "#/ev/LIVE01?tab=settings", "#del", lang="en")),
    ("22-new-event-en", lambda p: go(p, "#/new", "#f-new", lang="en")),
    ("24-select-mode", s_select),
    ("25-select-confirm", s_selconfirm),
    ("26-viewer-delete", s_viewerdel),
    ("27-select-mode-en", lambda p: s_select(p, "en")),
    ("28-theme-picker", s_themepick),
    ("29-camera-flash-on", s_camflash),
    ("30-install-android", lambda p: s_install(p, "android", prompt=True)),
    ("31-install-android-noprompt", lambda p: s_install(p, "android")),
    ("32-install-ios-safari", lambda p: s_install(p, "ios-safari")),
    ("33-install-ios-inapp", lambda p: s_install(p, "ios-inapp")),
    ("34-install-ios-chrome-en", lambda p: s_install(p, "ios-chrome", lang="en")),
    ("35-install-ios-safari-en", lambda p: s_install(p, "ios-safari", lang="en")),
    # v1.0.20 auto-delete
    ("36-dash-ended-banner", lambda p: go(p, "#/ev/END001?tab=gallery", "#purgebox .purge-left", wait=1200)),
    ("37-dash-ended-banner-en", lambda p: go(p, "#/ev/END001?tab=gallery", "#purgebox .purge-left", lang="en", wait=1200)),
    ("38-dash-purged", lambda p: go(p, "#/ev/PURG01?tab=gallery", "#purgebox.gone")),
    ("39-dash-ended-settings", lambda p: go(p, "#/ev/END001?tab=settings", "#del")),
    ("40-roll-save-all", lambda p: go(p, "#/e/GDONE1/roll", "#saveall", auth=False, wait=900)),
    ("41-roll-save-all-en", lambda p: go(p, "#/e/GDONE1/roll", "#saveall", auth=False, lang="en", wait=900)),
    ("42-guest-purged-join", lambda p: go(p, "#/e/PURG02", ".purged-card", auth=False)),
    ("43-guest-purged-roll", lambda p: go(p, "#/e/GPURG1/roll", ".purged-card", auth=False)),
    ("44-guest-purged-en", lambda p: go(p, "#/e/GPURG1/cam", ".purged-card", auth=False, lang="en")),
    # v1.0.21+ shared album
    ("45-share-choice", lambda p: go(p, "#/e/GSHR01/share", "#f-share", auth=False)),
    ("46-share-choice-en", lambda p: go(p, "#/e/GSHR01/share", "#f-share", auth=False, lang="en")),
    ("47-roll-sharing", lambda p: go(p, "#/e/GDONE1/roll", ".share-set", auth=False, wait=900)),
    ("48-album", lambda p: go(p, "#/e/GDONE1/roll?tab=album", ".album-sec img", auth=False, wait=1200)),
    ("49-album-en", lambda p: go(p, "#/e/GDONE1/roll?tab=album", ".album-sec img", auth=False, lang="en", wait=1200)),
    ("50-album-developing", lambda p: go(p, "#/e/GDEV01/roll?tab=album", ".album .ok-box", auth=False)),
    ("51-album-viewer", s_albumviewer),
    ("52-cam-redirects-to-share", lambda p: go(p, "#/e/GSHR01/cam", "#f-share", auth=False, wait=800)),
]

DENY_JS = """try { const pl = localStorage.getItem('sqtest_platform'); if (pl) window.__SQ_INSTALL_PLATFORM = pl; } catch (e) {}
try { if (localStorage.getItem('sqtest_deny') === '1' && navigator.mediaDevices) {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), {name: 'NotAllowedError'})); } } catch (e) {}"""

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def main():
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Quiet, directory=APP))
    srv.daemon_threads = True; socketserver.TCPServer.allow_reuse_address = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for vname, prof, scale in VIEWPORTS:
            if VPF and (vname != VPF[1:] if VPF.startswith("=") else VPF not in vname): continue
            c = b.new_context(**prof, accept_downloads=True)
            c.add_init_script(DENY_JS)
            c.add_init_script("window.__SQ_NO_SPLASH = true;")  # v1.0.18 splash off (tests/splash.py covers it)
            c.route("**/*", make_handler(scale))
            page = c.new_page()
            page.on("pageerror", lambda e: print("  [pageerror]", e, flush=True))
            os.makedirs(os.path.join(OUT, vname), exist_ok=True)
            rp = os.path.join(OUT, vname, "report.json")
            report = json.load(open(rp)) if os.path.exists(rp) else {}
            for sname, fn in SCREENS:
                if SCF and not re.search(SCF, sname): continue  # substring or regex
                try:
                    fn(page)
                    res = page.evaluate(CHECK_JS)
                    page.screenshot(path=os.path.join(OUT, vname, sname + ".png"), full_page=not sname.startswith(("05", "06", "16", "18", "25", "26", "28", "29", "51")))
                except Exception as e:
                    res = {"error": str(e).split("\n")[0]}
                report[sname] = res
                issues = {k: v for k, v in res.items() if k not in ("viewfinder", "deckBottom", "vh") and v}
                print(vname, sname, json.dumps(issues)[:600] if issues else "ok", res.get("viewfinder", ""), flush=True)
            # poster (desktop + phone only)
            if vname in ("1280x900",) and not SCF:
                go(page, "#/ev/LIVE01?tab=qr", "#png", wait=600)
                with page.expect_download() as d: page.click("#png")
                d.value.save_as(os.path.join(OUT, vname, "23-qr-poster.png"))
            json.dump(report, open(rp, "w"), indent=1)
            c.close()
        b.close()
    srv.shutdown()

if __name__ == "__main__":
    main()
