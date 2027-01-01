"""SnapQuest end-to-end test (headless Chromium, fake camera).
Run phases in order:  python3 e2e.py <phase> [base_url]
State is kept in /tmp/sq_state.json and per-actor storage states in /tmp/sq_*.json.
"""
import json, os, sys, time, urllib.request, urllib.error, urllib.parse
from playwright.sync_api import sync_playwright, expect

PHASE = sys.argv[1]
TH = os.environ.get("E2E_THEME", "polaroid")  # theme the host picks for the test event (v1.0.25 polaroid | wedding v1.0.19 | digicam)
THN = {"wedding": "Wedding", "digicam": "Digicam", "polaroid": "Polaroid"}[TH]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8080/"
SHOTS = os.environ.get("SQ_SHOTS", "/workspace/projects/82f40e21-1daf-40b7-b2c3-afec0bd07420/screenshots")
API = "https://luyyfrhhjiczvugkjblq.supabase.co/functions/v1/api"
SB = "https://luyyfrhhjiczvugkjblq.supabase.co"
ANON = open(os.path.join(os.path.dirname(__file__), "../js/config.js")).read().split('SUPABASE_ANON_KEY = "')[1].split('"')[0]
STATE = "/tmp/sq_state.json"
st = json.load(open(STATE)) if os.path.exists(STATE) and PHASE != "host" else {}
os.makedirs(SHOTS, exist_ok=True)
results = []

def pass_share(pg):  # v1.0.23: events with the shared album on ask "Siapa boleh lihat gambar anda?" after the name -> keep the default (Host sahaja)
    try:
        pg.wait_for_selector("#f-share, .cam, .err-box", timeout=15000)
        if pg.locator("#f-share").count(): pg.click("#s-go"); pg.wait_for_selector(".cam", timeout=15000)
    except Exception as e: print("  pass_share:", e)

def ok(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (" — " + str(detail) if detail else ""), flush=True)

def api(action, body=None, bearer=None):
    data = json.dumps({"action": action, **(body or {})}).encode()
    req = urllib.request.Request(API, data=data, headers={"Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + (bearer or ANON)})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def raw(url, headers=None, method="GET", data=None):
    req = urllib.request.Request(url, headers=headers or {}, method=method, data=data)
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()


# The sandbox's headless Chromium has no direct internet; route external requests
# through Python (which uses the sandbox proxy). Real browsers talk to Supabase directly.
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*"}
def _handle(route):
    req = route.request
    if req.url.startswith(("http://localhost", "http://127.0.0.1")) or req.url.startswith("data:") or req.url.startswith("blob:"):
        return route.continue_()
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers=CORS, body="")
    hdrs = {k: v for k, v in req.headers.items() if k.lower() not in ("host", "origin", "referer", "accept-encoding", "content-length") and not k.startswith(":")}
    r2 = urllib.request.Request(req.url, data=req.post_data_buffer, headers=hdrs, method=req.method)
    try:
        with urllib.request.urlopen(r2, timeout=60) as r: status, h, body = r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e: status, h, body = e.code, dict(e.headers), e.read()
    except Exception as e: return route.abort()
    h = {k: v for k, v in h.items() if k.lower() not in ("content-encoding", "transfer-encoding", "content-length", "connection")}
    h.update(CORS)
    route.fulfill(status=status, headers=h, body=body)

PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
             user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
IPHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True,
              user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1")
DESKTOP = dict(viewport={"width": 1280, "height": 900})

def ctx(b, name, profile=PHONE, fresh=False, perms=True):
    path = f"/tmp/sq_{name}.json"
    kw = dict(profile)
    kw["service_workers"] = "block"  # a SW fetch would bypass the Python network routing below (no direct internet here)
    if os.path.exists(path) and not fresh: kw["storage_state"] = path
    c = b.new_context(**kw)
    c.route("**/*", _handle)
    page = c.new_page()
    page.on("pageerror", lambda e: print("  [pageerror]", name, e, flush=True))
    return c, page, path

def pass_install(page, expect=None):
    """v1.0.16: phones see the 'install to home screen' step before the name form; press Teruskan. Returns the variant (or None)."""
    page.wait_for_selector("#inst-cont, #f-join, .err-box", timeout=15000)
    v = page.evaluate("document.querySelector('.inst')?.dataset.inst || null")
    if v:
        if expect: ok(f"v1.0.16: install step shown first ({expect})", v == expect, v)
        page.click("#inst-cont"); page.wait_for_selector("#f-join, .err-box", timeout=15000)
    return v

def shot(page, name):
    page.screenshot(path=f"{SHOTS}/{name}.png")

def ls(page, key):
    return page.evaluate(f"localStorage.getItem({json.dumps(key)})")

def host_jwt(page):
    return json.loads(ls(page, "sq_auth"))["access_token"]

def take_photos(page, n):
    for i in range(n):
        page.wait_for_selector("#shoot:not([disabled])", timeout=15000)
        before = page.inner_text("#cnt")
        page.click("#shoot")
        # wait until the shot is really taken (counter drops), not a fixed delay: capture time varies with CPU load
        page.wait_for_function("(b) => document.querySelector('#cnt').textContent !== b", arg=before, timeout=20000)
        page.wait_for_timeout(900)

def wait_uploaded(page, code, timeout=40):
    t0 = time.time()
    while time.time() - t0 < timeout:
        n = page.evaluate("""() => new Promise(r => { const q = indexedDB.open('sq_queue', 1);
            q.onupgradeneeded = () => q.result.createObjectStore('shots', {keyPath:'lid'});
            q.onsuccess = () => { const t = q.result.transaction('shots').objectStore('shots').getAll(); t.onsuccess = () => r(t.result.length); }; })""")
        if n == 0: return True
        page.wait_for_timeout(1000)
    return False

GOOGLE_CLIENT_ID = "67040836234-9u557tjfb8hgr954ck6t71neof3l1g07.apps.googleusercontent.com"
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None

def google_redirect(page, come_back=False):
    """Click the Google button; check where Supabase's /authorize sends the browser (without following it).
    come_back=True then simulates Google returning to the app with ?code= and mocks the code swap."""
    out = {}
    def authorize(route):
        url = route.request.url
        q0 = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(url).query)); out["redirect_to"] = q0.get("redirect_to", "")
        try: r = urllib.request.build_opener(_NoRedirect).open(url, timeout=30); loc = r.headers.get("Location")
        except urllib.error.HTTPError as e: loc = e.headers.get("Location")
        u = urllib.parse.urlparse(loc or ""); q = dict(urllib.parse.parse_qsl(u.query))
        out.update(host=u.hostname, client_id=q.get("client_id"), redirect_uri=q.get("redirect_uri"))
        # (a script hop instead of a 302, so the return navigation also goes through the routing)
        if come_back: route.fulfill(status=200, content_type="text/html", body="<script>location.replace(%s)</script>" % json.dumps(out["redirect_to"] + "?code=fake-google-code"))
        else: route.abort()
    def token(route):
        out["token_body"] = json.loads(route.request.post_data or "{}")
        now = int(time.time())
        user = {"id": "00000000-0000-4000-8000-00000000g00g".replace("g", "a"), "aud": "authenticated", "role": "authenticated", "email": "hale.test@gmail.com",
                "app_metadata": {"provider": "google", "providers": ["google"]},
                "user_metadata": {"full_name": "Hale Irwin", "name": "Hale Irwin", "email": "hale.test@gmail.com", "avatar_url": "https://lh3.googleusercontent.com/a/x", "iss": "https://accounts.google.com"}}
        route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body=json.dumps(
            {"access_token": "fake.jwt.token", "token_type": "bearer", "expires_in": 3600, "expires_at": now + 3600, "refresh_token": "fakerefresh", "user": user}))
    def api_mock(route):  # the fake token is not a real JWT, so answer My events locally
        if route.request.method == "OPTIONS": return route.fulfill(status=204, headers=CORS, body="")
        route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body=json.dumps({"events": []}))
    page.route("**/auth/v1/authorize*", authorize)
    if come_back:
        page.route("**/auth/v1/token?grant_type=pkce*", token)
        page.route(API, api_mock)
        page.goto(BASE + "#/login"); page.wait_for_selector("#g-btn")
    page.click("#g-btn")
    t0 = time.time()
    while "host" not in out and time.time() - t0 < 20: page.wait_for_timeout(250)
    return out

def theme(page):
    return page.evaluate("document.documentElement.getAttribute('data-theme')")

def save():
    json.dump(st, open(STATE, "w"), indent=1)

ARGS = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]
with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)

    if PHASE == "host":
        c, pg, path = ctx(b, "host", fresh=True)
        pg.goto(BASE); pg.wait_for_timeout(800)
        shot(pg, "01-landing")
        user = "sqtest" + str(int(time.time()))[-7:]
        st["host_user"], st["host_pw"] = user, "Test-pass-" + user
        pg.goto(BASE + "#/login?m=signup"); pg.wait_for_selector("#f-auth")
        pg.fill("#dn", "Hale (test)"); pg.fill("#em", user); pg.fill("#pw", st["host_pw"])
        shot(pg, "02-host-signup")
        pg.click("#a-go"); pg.wait_for_selector("text=Majlis saya", timeout=20000)
        ok("host signs up with username + password and lands on My events", True, user)
        pg.click("text=+ Majlis baru"); pg.wait_for_selector("#f-new")
        pg.fill("#n", "Majlis Ujian SnapQuest")
        pg.fill("#cams", "2"); pg.fill("#shots", "3")
        # end time: later today in MYT is unreliable near midnight -> use tomorrow 23:00
        tomorrow = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600 + 86400))
        pg.fill("#d", tomorrow); pg.fill("#et", "23:00")
        # event theme (v1.0.13; v1.0.19 three cards; v1.0.25 four): mini previews, Pixel by default; host picks TH (Polaroid)
        ok("new event form: theme picker has Pixel + Digicam + Wedding + Polaroid cards with previews, Pixel selected",
           pg.locator("#tp-new .tp-card").count() == 4 and pg.locator("#tp-new .tp-prev svg").count() == 4
           and [pg.get_attribute(f"#tp-new [data-tid={k}]", "aria-checked") for k in ("pixel", "digicam", "wedding", "polaroid")] == ["true", "false", "false", "false"])
        tpl = pg.evaluate("""() => { const r = [...document.querySelectorAll('#tp-new .tp-card')].map(e => e.getBoundingClientRect());
          return { cols: new Set(r.map(x => Math.round(x.left))).size, rows: new Set(r.map(x => Math.round(x.top))).size, minh: Math.min(...r.map(x => x.height)), minw: Math.min(...r.map(x => x.width)) }; }""")
        ok("theme picker is a tidy 2x2 grid on a phone, every card >= 44 px", tpl["cols"] == 2 and tpl["rows"] == 2 and tpl["minh"] >= 44 and tpl["minw"] >= 44, tpl)
        pg.click(f"#tp-new [data-tid={TH}]"); pg.wait_for_timeout(150)
        ok(f"host picks {THN} (host form page itself stays in the Darkroom shell look)", pg.get_attribute(f"#tp-new [data-tid={TH}]", "aria-checked") == "true"
           and pg.get_attribute("#tp-new [data-tid=pixel]", "aria-checked") == "false" and theme(pg) == "darkroom", theme(pg))
        ok("v1.0.29: Darkroom is not offered as an event theme", pg.locator("#tp-new [data-tid=darkroom]").count() == 0)
        pg.locator("#tp-new").scroll_into_view_if_needed(); pg.wait_for_timeout(150); shot(pg, "03a-host-theme-picker")
        shot(pg, "03-host-create")
        ok("v1.0.14: New event form has no stamp-colour section", pg.evaluate("!document.querySelector('#sp-new, #sp-set, #sp-save, .stamp-prev, .swatches, .warn-box') && !/Cop nama majlis|Warna kotak|Warna tulisan/.test(document.body.innerText)"))
        pg.click("#c-go"); pg.wait_for_selector("#qr", timeout=20000)
        pg.wait_for_timeout(500)
        code = pg.inner_text(".codebig").strip()
        st["code"] = code
        ok("event created; QR + code shown", len(code) == 6, code)
        ok(f"event dashboard uses the event's theme ({TH})", theme(pg) == TH, theme(pg))
        shot(pg, "04-host-qr")
        st["jwt"] = host_jwt(pg)
        # second event, instant reveal, via API with the same host account
        s, r = api("create_event", {"name": "Majlis Instant", "event_date": tomorrow, "end_time": "23:00", "cameras": 5, "shots": 2, "reveal": "instant"}, st["jwt"])
        ok("host creates a 2nd event (instant reveal)", s == 200, r.get("event", {}).get("code"))
        ok("event created without a theme gets Pixel", r["event"].get("theme") == "pixel", r["event"].get("theme"))
        st["code_instant"] = r["event"]["code"]
        s, r = api("host_event", {"code": code}, st["jwt"])
        ok(f"theme chosen in the form is stored on the event ({TH})", r["event"].get("theme") == TH, r["event"].get("theme"))
        # Settings: theme picker shows the saved theme; switch to Pixel, save, then back to Digicam
        pg.goto(BASE + f"#/ev/{code}?tab=settings"); pg.wait_for_selector("#tp-set"); pg.wait_for_timeout(300)
        ok("v1.0.14: Settings has no stamp-colour section (theme picker still there)", pg.is_visible("#tp-set") and pg.evaluate("!document.querySelector('#sp-new, #sp-set, #sp-save, .stamp-prev, .swatches, .warn-box') && !/Cop nama majlis|Warna kotak|Warna tulisan/.test(document.body.innerText)"))
        ok(f"settings: theme picker shows {THN}, Save disabled until changed; page in {TH}",
           pg.locator("#tp-set .tp-card").count() == 4 and pg.get_attribute(f"#tp-set [data-tid={TH}]", "aria-checked") == "true" and pg.is_disabled("#tp-save") and theme(pg) == TH, theme(pg))
        pg.locator("#tp-set").scroll_into_view_if_needed(); shot(pg, "11c-host-settings-theme")
        pg.click("#tp-set [data-tid=pixel]"); pg.wait_for_timeout(150)
        ok("settings: picking another theme enables Save", not pg.is_disabled("#tp-save"))
        pg.click("#tp-save"); pg.wait_for_function("document.documentElement.getAttribute('data-theme') === 'pixel' && document.querySelector('#tp-save') && document.querySelector('#tp-save').disabled", timeout=15000)
        s, r = api("host_event", {"code": code}, st["jwt"])
        ok("host saves Pixel from Settings (stored, dashboard switches to pixel)", r["event"].get("theme") == "pixel" and theme(pg) == "pixel", (r["event"].get("theme"), theme(pg)))
        pg.click(f"#tp-set [data-tid={TH}]"); pg.click("#tp-save")
        pg.wait_for_function(f"document.documentElement.getAttribute('data-theme') === '{TH}' && document.querySelector('#tp-save') && document.querySelector('#tp-save').disabled", timeout=15000)
        s, r = api("host_event", {"code": code}, st["jwt"])
        ok(f"host switches back to {THN} (stored, dashboard in {TH})", r["event"].get("theme") == TH and theme(pg) == TH, (r["event"].get("theme"), theme(pg)))
        if TH == "wedding":
            wl = pg.evaluate("""() => ({ css: !!document.querySelector('link[rel=stylesheet][href="css/themes/wedding.css"]'), vars: !!getComputedStyle(document.documentElement).getPropertyValue('--w-sprig'),
              h1: getComputedStyle(document.querySelector('.ev-name')).fontFamily, body: getComputedStyle(document.body).fontFamily })""")
            ok("wedding dashboard: wedding CSS + floral images loaded, event name in script, body in serif", wl["css"] and wl["vars"] and "SQScript" in wl["h1"] and "SQSerif" in wl["body"], wl)
        if TH == "polaroid":
            pl = pg.evaluate("""async () => { await document.fonts.ready; return { css: !!document.querySelector('link[rel=stylesheet][href="css/themes/polaroid.css"]'), body: getComputedStyle(document.body).fontFamily,
              card: getComputedStyle(document.querySelector('.card')).backgroundImage, marker: document.fonts.check('700 20px SQMarker') }; }""")
            ok("polaroid dashboard: polaroid CSS loaded, Nunito body, rainbow stripe on the cards, marker font available", pl["css"] and "SQBody" in pl["body"] and "linear-gradient" in pl["card"] and pl["marker"], pl)
        pg.goto(BASE + "#/events"); pg.wait_for_selector(".evitem", timeout=15000)
        ok("My events (host shell) is Darkroom; events are film negatives", theme(pg) == "darkroom" and pg.locator(".evitem.has-strip .dr-strip").count() >= 2, theme(pg))
        pg.goto(BASE + f"#/ev/{code}?tab=gallery"); pg.wait_for_selector("#tabbody", timeout=15000); pg.wait_for_timeout(400)
        ok("opening the event's dashboard again switches to its theme", theme(pg) == TH, theme(pg))
        shot(pg, "11d-host-dashboard-empty")
        c.storage_state(path=path); save()

    elif PHASE == "guests":
        code = st["code"]
        # Guest A (Android-like)
        c, pg, path = ctx(b, "guestA", fresh=True)
        pg.goto(BASE + "?e=" + code); pass_install(pg, "android"); pg.wait_for_selector("#f-join", timeout=15000)
        ok(f"guest join page (QR link) shows the event's theme ({TH})", theme(pg) == TH and pg.evaluate("getComputedStyle(document.querySelector('.card > h1')).fontFamily").find({"digicam": "SQMono", "wedding": "SQScript", "polaroid": "SQBody"}[TH]) >= 0, theme(pg))
        pg.wait_for_timeout(300); shot(pg, "05-guest-join")
        pg.fill("#gn", "Aina"); pg.click("#j-go"); pass_share(pg)
        pg.wait_for_selector("#vid", timeout=15000); pg.wait_for_function("document.querySelector('#vid').videoWidth > 0", timeout=15000)
        ok("guest A joins and live camera starts (getUserMedia)", True)
        pg.wait_for_function("document.querySelector('#pv') && document.querySelector('#pv').dataset.stamp", timeout=15000)
        s_, ev_ = api("event_public", {"code": code}); want = "MAJLIS UJIAN SNAPQUEST - " + ".".join(reversed(ev_["event"]["event_date"].split("-")))
        ok("v1.0.14: guest viewfinder stamp = 'NAME - DD.MM.YYYY' (orange LCD, no colour settings)", pg.evaluate("document.querySelector('#pv').dataset.stamp") == want
           and not pg.evaluate("'stampColors' in document.querySelector('#pv').dataset"), (pg.evaluate("document.querySelector('#pv').dataset.stamp"), want))
        pg.wait_for_timeout(600); shot(pg, "06-guest-camera")
        if TH == "digicam":
            ok("guest camera in digicam: LCD OSD shows shots left + filter, one zoom button (no W/T rocker)", theme(pg) == "digicam" and pg.is_visible(".vf-osd") and pg.inner_text("#osd-n").strip() == str(int(pg.inner_text("#cnt")))
               and pg.inner_text("#osd-f").strip().upper() in ("DAZZ", "VIVID", "B&W") and pg.locator("#zrock").count() == 1 and pg.locator("#zt, #zw").count() == 0, (theme(pg), pg.inner_text("#osd-n")))
        elif TH == "polaroid":
            cm = pg.evaluate("""() => { const vf = getComputedStyle(document.querySelector('.viewfinder')), sh = getComputedStyle(document.querySelector('#shoot')), dk = getComputedStyle(document.querySelector('.cam-deck'), '::before');
              const r = (s) => { const e = document.querySelector(s); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; };
              return { vfBorder: vf.borderTopColor, vfW: parseFloat(vf.borderTopWidth), shutter: sh.backgroundImage, shR: sh.borderRadius, stripe: dk.backgroundImage, roll: r('.cam-deck a.cbtn'), zoom: r('#zoom'), shoot: r('#shoot'),
                       filters: document.querySelectorAll('.fbtn').length, osd: !!document.querySelector('.vf-osd'), rocker: document.querySelectorAll('#zt, #zw').length }; }""")
            ok("guest camera in polaroid: black viewfinder window, red round shutter, rainbow stripe, 3 filters, round controls >= 44 px",
               theme(pg) == "polaroid" and cm["vfBorder"] in ("rgb(29, 27, 26)",) and cm["vfW"] >= 8 and "radial-gradient" in cm["shutter"] and "214, 57, 45" in cm["shutter"] and cm["shR"] == "50%"
               and cm["stripe"].count("rgb(") >= 5 and cm["filters"] == 3 and not cm["osd"] and cm["rocker"] == 0 and min(cm["roll"] + cm["shoot"]) >= 44 and (cm["zoom"] is None or min(cm["zoom"]) >= 44), cm)
        else:
            ok("guest camera in wedding: gold photo-mat overlay with 4 floral corners, pearl shutter, one zoom button", theme(pg) == "wedding" and pg.is_visible(".wd-vf") and pg.locator(".wd-vf .wd-c").count() == 4
               and pg.evaluate("getComputedStyle(document.querySelector('#shoot')).backgroundImage").startswith("radial") and pg.locator("#zt, #zw").count() == 0, theme(pg))
        take_photos(pg, 3)
        ok("guest A uploads 3 shots", wait_uploaded(pg, code))
        pg.wait_for_timeout(800)
        ok("shutter disabled after film used up", pg.is_disabled("#shoot"), pg.inner_text("#cnt"))
        st["gtA"] = ls(pg, "sq_g_" + code)
        pg.goto(BASE + f"#/e/{code}/roll"); pg.wait_for_selector(".recov")
        st["rcA"] = pg.inner_text(".recov").strip()
        ok("roll shows 'developing' before end (after-event mode)", pg.locator(".thumb.dev").count() == 3 and pg.locator(".thumb img").count() == 0)
        ok(f"guest roll in the event's theme ({TH})", theme(pg) == TH, theme(pg))
        if TH == "polaroid":
            pr = pg.evaluate("""() => [...document.querySelectorAll('.thumb.dev')].map(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(), a = e.querySelector('svg').getBoundingClientRect();
              return { bg: s.backgroundColor, tf: s.transform, ratio: +(e.offsetHeight / e.offsetWidth).toFixed(2), top: Math.round(a.top - r.top), bottom: Math.round(r.bottom - a.bottom), w: Math.round(r.width) }; })""")
            ok("roll in polaroid: photos are instant prints (white, bottom-heavy frame, slight tilt, >= 44 px)", len(pr) == 3 and all(x["bg"] == "rgb(255, 255, 255)" and 1.15 <= x["ratio"] <= 1.3 and x["bottom"] > 2 * x["top"] and x["w"] >= 44 for x in pr)
               and len({x["tf"] for x in pr}) >= 2, pr)
        shot(pg, "07-guest-roll-developing")
        pg.goto(BASE + f"#/recover/{code}"); pg.wait_for_selector("#f-rc")
        ok(f"recovery page for the event in its theme ({TH})", theme(pg) == TH, theme(pg)); shot(pg, "07b-guest-recover")
        pg.goto(BASE + "#/"); pg.wait_for_selector("#f-code")
        ok("app landing without an event is the Darkroom shell", theme(pg) == "darkroom", theme(pg))
        c.storage_state(path=path); c.close()
        # Guest B (iPhone UA)
        c, pg, path = ctx(b, "guestB", profile=IPHONE, fresh=True)
        pg.goto(BASE + "?e=" + code); pg.wait_for_selector("#inst-cont", timeout=15000)
        ok("v1.0.16: iPhone install tutorial, address keeps ?e=CODE (saved by Add to Home Screen)", pg.evaluate("document.querySelector('.inst').dataset.inst") == "ios-safari" and f"?e={code}" in pg.url, pg.url)
        pass_install(pg); pg.wait_for_selector("#f-join")
        pg.fill("#gn", "Ben"); pg.click("#j-go"); pass_share(pg)
        pg.wait_for_function("document.querySelector('#vid') && document.querySelector('#vid').videoWidth > 0", timeout=15000)
        ok(f"guest B (iPhone) camera in {TH}", theme(pg) == TH, theme(pg))
        take_photos(pg, 2)
        ok("guest B uploads 2 shots", wait_uploaded(pg, code))
        st["gtB"] = ls(pg, "sq_g_" + code)
        c.storage_state(path=path); c.close()
        # Guest C: all cameras taken
        c, pg, path = ctx(b, "guestC", fresh=True)
        pg.goto(BASE + "#/e/" + code); pg.wait_for_selector(".card h1")
        pg.wait_for_timeout(500)
        txt = pg.inner_text("main")
        ok("3rd guest refused nicely: all cameras taken (UI)", "Semua kamera sudah diambil" in txt)
        shot(pg, "08-guest-no-cameras")
        s, r = api("join", {"code": code, "name": "Cara"})
        ok("3rd guest refused by API (camera limit server-side)", s == 409 and r.get("error") == "no_cameras_left", (s, r))
        c.close(); save()

    elif PHASE == "security":
        code, gtA, gtB, jwt = st["code"], st["gtA"], st["gtB"], st["jwt"]
        s, a = api("guest_me", {"gt": gtA}); s2, bb = api("guest_me", {"gt": gtB})
        ok("guest_me A returns only A's 3 photos, no URLs before reveal", s == 200 and len(a["photos"]) == 3 and all(p["url"] is None for p in a["photos"]))
        idsA = {p["id"] for p in a["photos"]}; idsB = {p["id"] for p in bb["photos"]}
        ok("A's and B's photo sets are disjoint", not (idsA & idsB) and len(idsB) == 2)
        s, r = api("shot_done", {"gt": gtA, "photo_id": next(iter(idsB))})
        ok("guest A cannot touch B's photo (shot_done)", s == 404, (s, r))
        s, r = api("shot_urls", {"gt": gtA, "photo_id": next(iter(idsB))})
        ok("guest A cannot get upload URLs for B's photo", s == 404, (s, r))
        s, r = api("host_event", {"code": code}, gtA)
        ok("guest token cannot open host gallery", s == 401, (s, r))
        s, r = api("host_event", {"code": code})
        ok("anon cannot open host gallery", s == 401, (s, r))
        s, r = api("shot_start", {"gt": gtA})
        ok("shot limit enforced server-side (4th shot refused)", s == 409 and r["error"] == "no_shots_left", (s, r))
        # second host account must not see the event
        e2 = f"sqother{int(time.time())}@users.snapquest.app"
        s, body = raw(SB + "/auth/v1/signup", {"apikey": ANON, "Content-Type": "application/json"}, "POST", json.dumps({"email": e2, "password": "Other-pass-123"}).encode())
        jwt2 = json.loads(body).get("access_token")
        s, r = api("host_event", {"code": code}, jwt2)
        ok("another host account cannot see this event's gallery", s == 404, (s, r))
        s, r = api("my_events", {}, jwt2)
        ok("another host's My events does not list it", s == 200 and all(e["code"] != code for e in r["events"]))
        s, r = api("update_event", {"code": code, "close": True}, jwt2)
        ok("another host cannot close the event", s == 404)
        # event theme (v1.0.13): host-only, validated, sent to guests
        s, r = api("update_event", {"code": code, "theme": "pixel"}, jwt2)
        s2, r2 = api("update_event", {"code": code, "theme": "pixel"}, gtA)
        s3, r3 = api("update_event", {"code": code, "theme": "pixel"})
        s4, r4 = api("host_event", {"code": code}, jwt)
        ok("only the host can change the theme (other host 404, guest / anon 401, theme unchanged)", s == 404 and s2 == 401 and s3 == 401 and r4["event"]["theme"] == TH, (s, s2, s3, r4["event"]["theme"]))
        badt = [api("update_event", {"code": code, "theme": v}, jwt) for v in ("neon", "pixel;drop", "<script>", 123, "digicam2", "weddings", "wedding;drop", "wed ding", "polaroids", "polar oid", "polaroid;drop", "polaroid-600", "instax")]
        s5, r5 = api("create_event", {"name": "X", "event_date": "2030-01-01", "end_time": "23:00", "cameras": 1, "theme": "retro"}, jwt)
        s5b, r5b = api("create_event", {"name": "X", "event_date": "2030-01-01", "end_time": "23:00", "cameras": 1, "theme": "wedding-gold"}, jwt)
        s6, r6 = api("host_event", {"code": code}, jwt)
        ok("invalid themes rejected (400 bad_theme, create + update), nothing changed", all(x[0] == 400 and x[1].get("error") == "bad_theme" for x in badt) and s5 == 400 and r5.get("error") == "bad_theme" and s5b == 400 and r5b.get("error") == "bad_theme" and r6["event"]["theme"] == TH, ([x[0] for x in badt], s5, r5, s5b))
        s7, r7 = api("event_public", {"code": code}); s8, r8 = api("guest_me", {"gt": gtA})
        ok("guests receive the theme (event_public + guest_me)", r7["event"].get("theme") == TH and r8["event"].get("theme") == TH, (r7["event"].get("theme"), r8["event"].get("theme")))
        # storage is private: no public URL, REST can't read the private schema
        s, r = api("host_event", {"code": code}, jwt)
        path0 = r["guests"][0]["photos"][0]["url"].split("/object/sign/photos/")[1].split("?")[0]
        s, _ = raw(f"{SB}/storage/v1/object/public/photos/{path0}")
        ok("bucket is private (public URL refused)", s in (400, 404), s)
        s, _ = raw(f"{SB}/storage/v1/object/photos/{path0}", {"apikey": ANON, "Authorization": "Bearer " + ANON})
        ok("anon key cannot download objects directly", s in (400, 403, 404), s)
        s, _ = raw(f"{SB}/storage/v1/object/list/photos", {"apikey": ANON, "Authorization": "Bearer " + ANON, "Content-Type": "application/json"}, "POST", b'{"prefix":""}')
        s2, lst = raw(f"{SB}/storage/v1/object/list/photos", {"apikey": ANON, "Authorization": "Bearer " + jwt2, "Content-Type": "application/json"}, "POST", b'{"prefix":""}')
        ok("anon / other users cannot list the bucket", s2 != 200 or json.loads(lst) == [], (s, s2, lst[:80]))
        s, body = raw(f"{SB}/rest/v1/photos?select=*", {"apikey": ANON, "Accept-Profile": "eventcam"})
        ok("REST API cannot read eventcam tables", s in (400, 401, 403, 404, 406), (s, body[:100]))
        s, body = raw(SB + "/functions/v1/api", {"Content-Type": "application/json"}, "POST", b"x" * 30000)
        ok("oversized request body rejected", s in (400, 413), s)
        # oversized / wrong-type upload rejected by bucket
        s, r = api("event_public", {"code": st["code_instant"]})
        st["jwt2"] = jwt2; save()

    elif PHASE == "hostgallery":
        code = st["code"]
        c, pg, path = ctx(b, "host")
        pg.goto(BASE + f"#/ev/{code}?tab=gallery"); pg.wait_for_selector(".thumbs", timeout=20000)
        pg.wait_for_function("[...document.querySelectorAll('.thumb img')].every(i => i.complete && i.naturalWidth > 0)", timeout=20000)
        names = pg.locator(".guest-h b").all_inner_texts()
        ok("host sees all 5 photos grouped by guest", pg.locator(".thumb img").count() == 5 and set(names) == {"Aina", "Ben"}, names)
        shot(pg, "09-host-gallery")
        pg.click(".thumb >> nth=0"); pg.wait_for_selector(".modal img")
        pg.wait_for_function("document.querySelector('.modal img').naturalWidth > 0")
        w = pg.evaluate("document.querySelector('.modal img').naturalWidth"); h = pg.evaluate("document.querySelector('.modal img').naturalHeight")
        ok("full-size viewer loads compressed JPEG (long edge <= 1600)", max(w, h) <= 1600 and max(w, h) >= 300, (w, h))
        shot(pg, "10-host-viewer")
        with pg.expect_download(timeout=20000) as dl:
            pg.click("#vdl")
        ok("single photo download", dl.value.suggested_filename.endswith(".jpg"), dl.value.suggested_filename)
        pg.click("#vx")
        with pg.expect_download(timeout=60000) as dl:
            pg.click("#zipall")
        zp = "/tmp/sq_all.zip"; dl.value.save_as(zp)
        import zipfile
        names = [n for n in zipfile.ZipFile(zp).namelist() if not n.endswith("/")]
        ok("download all as ZIP (5 files, folders per guest)", len(names) == 5 and any(n.startswith("Aina/") for n in names), names)
        # close early -> reveal
        pg.goto(BASE + f"#/ev/{code}?tab=settings"); pg.wait_for_selector("#close")
        shot(pg, "11-host-settings")
        pg.click("#close"); pg.click(".dialog [data-v='1']"); pg.wait_for_selector("text=Buka semula majlis", timeout=15000)
        ok("host closes event early", True)
        c.storage_state(path=path); c.close()
        # guest A: photos now developed; camera locked
        c, pg, path = ctx(b, "guestA")
        pg.goto(BASE + f"#/e/{code}/roll"); pg.wait_for_selector(".recov")
        pg.wait_for_function("document.querySelectorAll('.thumb img').length === 3 && [...document.querySelectorAll('.thumb img')].every(i => i.complete && i.naturalWidth > 0)", timeout=20000)
        ok("after close, guest A's roll is developed (3 of own photos only)", pg.locator(".thumb img").count() == 3)
        shot(pg, "12-guest-roll-developed")
        s, r = api("guest_me", {"gt": st["gtA"]})
        ok("API: guest A now gets signed URLs for own photos only", all(p["url"] for p in r["photos"]) and len(r["photos"]) == 3)
        s, r = api("shot_start", {"gt": st["gtB"]})
        ok("closed event refuses new shots server-side", s == 409 and r["error"] == "event_ended", (s, r))
        s, r = api("join", {"code": code, "name": "Late"})
        ok("closed event refuses new guests", s == 409, r)
        c.close()

    elif PHASE == "crossdevice":
        code = st["code"]
        # guest A continues on a "new device" (fresh browser, desktop) with recovery code
        c, pg, path = ctx(b, "guestA2", profile=IPHONE, fresh=True)
        pg.goto(BASE + f"#/recover/{code}"); pg.wait_for_selector("#f-rc")
        pg.fill("#rrc", st["rcA"]); shot(pg, "13-guest-recover")
        pg.click("#r-go"); pg.wait_for_timeout(2500)
        pg.goto(BASE + f"#/e/{code}/roll"); pg.wait_for_selector(".recov")
        pg.wait_for_function("document.querySelectorAll('.thumb img').length === 3", timeout=20000)
        ok("guest A recovers same camera on another device (same 3 photos, same code)", pg.inner_text(".recov").strip() == st["rcA"])
        s, r = api("recover", {"code": code, "recovery_code": "WRONG-CODE"})
        ok("wrong recovery code refused", s == 404, r)
        c.close()
        # host logs in on a different device (desktop) with password
        c, pg, path = ctx(b, "host2", profile=DESKTOP, fresh=True)
        pg.goto(BASE + "#/login"); pg.wait_for_selector("#f-auth")
        pg.fill("#em", st["host_user"]); pg.fill("#pw", st["host_pw"]); pg.click("#a-go")
        pg.wait_for_selector(".evitem", timeout=20000)
        n = pg.locator(".evitem").count()
        ok("host logs in on another device and sees My events (2 events)", n == 2, n)
        shot(pg, "14-host-my-events-desktop")
        pg.click(f"a[href='#/ev/{code}']"); pg.wait_for_selector(".thumbs")
        ok("host reopens ended event gallery on the other device", pg.locator(".thumb img").count() == 5)
        shot(pg, "15-host-gallery-desktop")
        c.close()
        # wrong password
        c, pg, path = ctx(b, "host3", fresh=True)
        pg.goto(BASE + "#/login"); pg.wait_for_selector("#f-auth")
        pg.fill("#em", st["host_user"]); pg.fill("#pw", "wrong-password-1"); pg.click("#a-go")
        pg.wait_for_selector(".err-box"); ok("wrong host password refused", "salah" in pg.inner_text(".err-box"))
        g = google_redirect(pg)
        ok("Google button sends the host to Google sign-in (accounts.google.com, our client id, back to the app)",
           g.get("host") == "accounts.google.com" and g.get("client_id") == GOOGLE_CLIENT_ID and g.get("redirect_to", "").startswith(BASE.rstrip("/")), g)
        c.close()

    elif PHASE == "google":
        # Google login round trip without a real Google account: the authorize step is checked for real
        # (Supabase answers with a redirect to accounts.google.com), then Google's return is simulated:
        # the app gets ?code=..., supabase-js swaps it at /auth/v1/token (mocked with a Google-shaped user).
        c, pg, path = ctx(b, "hostG", fresh=True)
        g = google_redirect(pg, come_back=True)
        ok("Google sign-in redirect points to accounts.google.com with our client id", g.get("host") == "accounts.google.com" and g.get("client_id") == GOOGLE_CLIENT_ID, g)
        pg.wait_for_selector(".card h1", timeout=20000); pg.wait_for_timeout(800)
        ok("after Google returns, host lands on My events", pg.url.endswith("#/events") and pg.locator("text=Majlis saya").count() >= 1, pg.url)
        ok("Google name shown as display name", "Hale Irwin" in pg.inner_text(".page"), pg.inner_text(".page p.muted")[:60])
        ok("swap used PKCE with the code Google returned", g.get("token_body", {}).get("auth_code") == "fake-google-code", g.get("token_body"))
        shot(pg, "19-host-google-return")
        # a cancelled Google sign-in comes back with ?error= -> login page with a message
        pg.evaluate("localStorage.clear()")
        pg.goto(BASE + "?error=access_denied&error_description=cancelled"); pg.wait_for_selector("#f-auth")
        ok("cancelled Google sign-in returns to login with a message", pg.locator(".err-box").count() == 1, pg.inner_text("#a-err"))
        c.close()

    elif PHASE == "instant":
        code = st["code_instant"]
        # Guest on a phone whose browser can't open the camera -> native camera fallback
        c, pg, path = ctx(b, "guestI", fresh=True)
        pg.add_init_script("navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), {name:'NotAllowedError'}));")
        pg.goto(BASE + "#/e/" + code); pass_install(pg); pg.wait_for_selector("#f-join")
        pg.fill("#gn", "Dina"); pg.click("#j-go"); pass_share(pg)
        pg.wait_for_selector("#nat", timeout=15000)
        ok("camera fallback: 'Open phone camera' button when getUserMedia fails", True)
        shot(pg, "16-guest-camera-fallback")
        # stale file (like a gallery pick) is refused
        from PIL import Image
        Image.new("RGB", (2400, 1800), (200, 80, 60)).save("/tmp/old.jpg", quality=90)
        os.utime("/tmp/old.jpg", (time.time() - 86400, time.time() - 86400))
        pg.set_input_files("#native", "/tmp/old.jpg"); pg.wait_for_timeout(800)
        ok("old (gallery) photo refused", pg.locator(".toast.err").count() == 1 and pg.inner_text("#cnt") == "02", pg.inner_text("#cnt"))
        Image.new("RGB", (3000, 4000), (60, 140, 220)).save("/tmp/new.jpg", quality=92)
        pg.wait_for_timeout(2700)
        pg.set_input_files("#native", "/tmp/new.jpg"); pg.wait_for_timeout(1500)
        print("  toast:", pg.locator(".toast").all_inner_texts(), "cnt", pg.inner_text("#cnt"), pg.evaluate("document.querySelector('#native').files.length"))
        ok("fresh native-camera photo accepted and uploaded", wait_uploaded(pg, code))
        pg.goto(BASE + f"#/e/{code}/roll")
        try: pg.wait_for_function("document.querySelectorAll('.thumb img').length === 1", timeout=20000)
        except Exception:
            shot(pg, "debug-instant-roll"); print(pg.inner_text("main")); raise
        ok("instant mode: guest sees photo immediately", True)
        s, r = api("guest_me", {"gt": ls(pg, "sq_g_" + code)})
        ok("instant mode API returns URL before end", r["photos"][0]["url"] is not None and r["event"]["developed"])
        st_, body = raw(r["photos"][0]["url"])
        from io import BytesIO
        im = Image.open(BytesIO(body)); ok("uploaded JPEG compressed to 1600px long edge", max(im.size) == 1600, im.size)
        rc = pg.inner_text(".recov").strip(); gtI = ls(pg, "sq_g_" + code)
        c.close()
        # same guest continues mid-event on another device: same camera + remaining shots
        c, pg, path = ctx(b, "guestI2", profile=IPHONE, fresh=True)
        pg.goto(BASE + f"#/recover/{code}"); pg.wait_for_selector("#f-rc"); pg.fill("#rrc", rc); pg.click("#r-go")
        pg.wait_for_function("document.querySelector('#vid') && document.querySelector('#vid').videoWidth > 0", timeout=15000)
        pg.wait_for_timeout(500)
        ok("recovered camera on 2nd device keeps remaining shots (1 left of 2)", pg.inner_text("#cnt") == "01", pg.inner_text("#cnt"))
        take_photos(pg, 1); ok("2nd device upload works", wait_uploaded(pg, code))
        s, r = api("guest_me", {"gt": gtI})
        ok("old device's session sees both photos (same camera)", len(r["photos"]) == 2 and r["guest"]["shots_left"] == 0, len(r["photos"]))
        c.close()
        # bucket rejects oversized / non-JPEG uploads even with a valid signed URL
        s, r = api("join", {"code": code, "name": "Hacker"}); gtH = r["gt"]
        s, r = api("shot_start", {"gt": gtH}); up = r["upload"]["full"]
        s1, b1 = raw(f"{SB}/storage/v1/object/upload/sign/photos/{up['path']}?token={up['token']}", {"Content-Type": "image/jpeg", "x-upsert": "true"}, "PUT", b"\xff\xd8" + os.urandom(5 * 1024 * 1024))
        ok("bucket refuses >4 MB upload", s1 in (400, 413), (s1, b1[:80]))
        s2, b2 = raw(f"{SB}/storage/v1/object/upload/sign/photos/{up['path']}?token={up['token']}", {"Content-Type": "text/html", "x-upsert": "true"}, "PUT", b"<script>alert(1)</script>")
        ok("bucket refuses non-JPEG upload", s2 in (400, 415), (s2, b2[:80]))
        s, r = api("shot_done", {"gt": gtH, "photo_id": r["photo_id"]})
        ok("shot_done refuses a shot with no valid upload", s == 409, r)
        # desktop with no camera: no file-picker fallback
        c, pg, path = ctx(b, "guestD", profile=DESKTOP, fresh=True)
        pg.add_init_script("navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('none'), {name:'NotFoundError'}));")
        pg.goto(BASE + "#/e/" + code); pass_install(pg); pg.wait_for_selector("#f-join")
        pg.fill("#gn", "Desk"); pg.click("#j-go"); pass_share(pg); pg.wait_for_selector("#vmsg:not([hidden])", timeout=15000)
        ok("desktop without camera: no gallery/file fallback offered", pg.locator("#nat").count() == 0)
        c.close()
        # language toggle
        c, pg, path = ctx(b, "lang", fresh=True)
        pg.goto(BASE); pg.wait_for_selector("#lang"); pg.click("#lang"); pg.wait_for_timeout(300)
        ok("BM/EN toggle switches to English", "I'm a guest" in pg.inner_text("main"))
        shot(pg, "17-landing-english")
        c.close()

    b.close()

fails = [r for r in results if not r[1]]
print(f"\n{PHASE}: {len(results) - len(fails)}/{len(results)} passed")
with open("/tmp/sq_results.txt", "a") as f:
    for r in results: f.write(f"{PHASE}\t{'PASS' if r[1] else 'FAIL'}\t{r[0]}\t{r[2]}\n")
