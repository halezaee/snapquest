"""v1.0.16 guest "install to home screen" step: functional checks (mocked API from responsive.py) + curated screenshots.
Usage: python3 install_step.py [checks|shots|all]   (RSP_PORT to change the local port)
Screens -> screenshots/install-step/<theme>-<device>-<variant>.png"""
import os, sys, json, threading, functools, socketserver
sys.argv = [sys.argv[0], "install-step"] + sys.argv[1:]
MODE = sys.argv[2] if len(sys.argv) > 2 else "all"
os.environ.setdefault("RSP_PORT", "8431")
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import responsive as R
from playwright.sync_api import sync_playwright

SHOTS = os.environ.get("INSTALL_SHOTS") or os.path.join(R.APP, "..", "screenshots", "install-step"); os.makedirs(SHOTS, exist_ok=True)
CHROME_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1"
INSTA_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22C152 Instagram 360.0.0.30.109 (iPhone13,3; iOS 18_2; en_US; en; scale=3.00; 1170x2532)"
WA_ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 WhatsApp/2.24"
results = []
def ok(name, cond, info=""):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {info}"), flush=True)

PROMPT_JS = """(outcome) => { window.__prompted = 0; const e = new Event('beforeinstallprompt');
  e.prompt = async () => { window.__prompted++; }; e.userChoice = Promise.resolve({outcome}); window.dispatchEvent(e); }"""

def handler(scale=1.0):
    base = R.make_handler(scale)
    def h(route):
        req = route.request
        if req.url.startswith(R.API) and req.method == "POST":
            b = json.loads(req.post_data or "{}")
            if b.get("action") == "join":
                c = str(b.get("code")).upper()
                return route.fulfill(status=200, headers={**R.CORS, "content-type": "application/json"}, body=json.dumps({"gt": "tok:" + c, "recovery_code": "ABCD2345"}))
        return base(route)
    return h

STANDALONE_JS = """(() => { const mm = window.matchMedia.bind(window);
  window.matchMedia = (q) => /display-mode:\\s*standalone/.test(q) ? ({matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}})
    : mm(q); })();"""

def context(b, prof, init="", standalone=False, scale=1.0):
    c = b.new_context(**prof, permissions=["clipboard-read", "clipboard-write"] if prof.get("user_agent", "").find("Android") < 0 else [])
    c.add_init_script(R.DENY_JS)
    c.add_init_script("window.__SQ_NO_SPLASH = true;")  # v1.0.18 splash off (tests/splash.py covers it)
    if init: c.add_init_script(init)
    c.route("**/*", handler(scale))
    p = c.new_page(); p.on("pageerror", lambda e: print("  [pageerror]", e, flush=True))
    if standalone:  # display-mode: standalone (CDP media emulation does not cover display-mode in this Chromium -> patch matchMedia)
        c.add_init_script(STANDALONE_JS)
    return c, p

def fresh(p, lang="ms", theme_skip=False, extra=""):
    p.goto("about:blank"); p.goto(R.BASE + "favicon-none.html")
    p.evaluate(f"() => {{ localStorage.clear(); sessionStorage.clear(); localStorage.setItem('sq_lang', '{lang}'); {extra} }}")

def open_join(p, url="?e=JOIN01", sel="#inst-cont, #f-join"):
    p.goto("about:blank"); p.goto(R.BASE + url); p.wait_for_selector(sel, timeout=15000); p.wait_for_timeout(300)

def variant(p): return p.evaluate("document.querySelector('.inst')?.dataset.inst || null")

def checks(b):
    AND = R.mob(390, 844, R.AND_UA, 2); IOS = R.mob(390, 844, R.IOS_UA, 3)
    # --- Android: no prompt yet -> manual hint; prompt arrives -> button; accept -> installed; Teruskan -> name -> camera
    c, p = context(b, AND); fresh(p); open_join(p)
    ok("android: install step shown after scanning the QR (before the name form)", variant(p) == "android" and p.locator("#f-join").count() == 0, variant(p))
    ok("android: manifest link present (start_url install)", p.evaluate("!!document.querySelector('link[rel=manifest]')"))
    ok("android: no beforeinstallprompt yet -> menu hint shown, install button hidden", p.is_hidden("#inst-go") and p.is_visible("#inst-manual"))
    ok("android: Teruskan visible without a prompt", p.is_visible("#inst-cont"))
    p.evaluate(PROMPT_JS, "accepted"); p.wait_for_selector("#inst-go:not([hidden])", timeout=3000)
    ok("android: beforeinstallprompt -> big 'Pasang aplikasi' button, hint hidden", p.is_visible("#inst-go") and p.is_hidden("#inst-manual") and "Pasang aplikasi" in p.inner_text("#inst-go"))
    bb = p.locator("#inst-go").bounding_box(); ok("android: install button >= 44px tall", bb and bb["height"] >= 44, bb)
    p.screenshot(path=os.path.join(SHOTS, "check-android-prompt.png"))
    p.click("#inst-go"); p.wait_for_selector("#inst-status:not([hidden])", timeout=3000)
    ok("android: prompt() called once, accepted -> 'Dah dipasang' + Teruskan still there", p.evaluate("window.__prompted") == 1 and "dipasang" in p.inner_text("#inst-status") and p.is_hidden("#inst-go") and p.is_visible("#inst-cont"), p.inner_text("#inst-status"))
    p.click("#inst-cont"); p.wait_for_selector("#f-join", timeout=5000)
    ok("android: Teruskan -> name form (same event)", p.locator("#f-join").count() == 1 and p.url.endswith("#/e/JOIN01"), p.url)
    p.fill("#gn", "Aina"); p.click("#j-go"); p.wait_for_selector("#shoot, #f-share", timeout=15000)
    if p.locator("#f-share").count():  # v1.0.23: photo-sharing choice after the name (event has the shared album on)
        ok("android: name -> photo-sharing choice (shared album on)", "#/e/JOIN01/share" in p.url, p.url)
        p.click("#s-go"); p.wait_for_selector("#shoot", timeout=15000)
    ok("android: name -> camera; ?e= removed from the address", "#/e/JOIN01/cam" in p.url and "?e=" not in p.url, p.url)
    ok("android: last event remembered for the installed app", p.evaluate("localStorage.getItem('sq_last_ev')") == "#/e/JOIN01")
    c.close()
    # dismissed
    c, p = context(b, AND); fresh(p); open_join(p); p.evaluate(PROMPT_JS, "dismissed"); p.wait_for_selector("#inst-go:not([hidden])"); p.click("#inst-go")
    p.wait_for_selector("#inst-status:not([hidden])")
    ok("android: prompt dismissed -> 'Tak apa' + Teruskan", "Tak apa" in p.inner_text("#inst-status") and p.is_visible("#inst-cont"), p.inner_text("#inst-status"))
    p.evaluate("window.dispatchEvent(new Event('appinstalled'))"); p.wait_for_timeout(200)
    ok("android: appinstalled event -> installed message", "dipasang" in p.inner_text("#inst-status"))
    c.close()
    # Android in-app webview (WhatsApp)
    c, p = context(b, R.mob(390, 844, WA_ANDROID, 2)); fresh(p); open_join(p)
    ok("android in-app (WhatsApp webview): 'open in Chrome' hint + copy link", variant(p) == "android" and "Chrome" in p.inner_text("#inst-manual") and p.is_visible("#inst-cp"), p.inner_text(".inst"))
    c.close()
    # already installed (getInstalledRelatedApps)
    c, p = context(b, AND, init="navigator.getInstalledRelatedApps = async () => [{platform: 'webapp', url: location.origin + '/manifest.webmanifest'}];"); fresh(p); open_join(p)
    ok("android: already installed (getInstalledRelatedApps) -> step skipped", p.locator("#f-join").count() == 1 and variant(p) is None, variant(p))
    c.close()
    # --- standalone (installed app) -> skip; Android launch opens the last event
    c, p = context(b, AND, standalone=True); fresh(p)
    ok("standalone emulation active (display-mode: standalone)", p.evaluate("matchMedia('(display-mode: standalone)').matches"))
    open_join(p, "#/e/JOIN01")
    ok("standalone: install step never shown, name form directly", p.locator("#f-join").count() == 1 and variant(p) is None, variant(p))
    p.goto("about:blank"); p.goto(R.BASE); p.wait_for_selector("#f-join, #f-code", timeout=15000)
    ok("android launch (start_url ./) opens the last joined event", "#/e/JOIN01" in p.url and p.locator("#f-join").count() == 1, p.url)
    p.evaluate("localStorage.setItem('sq_g_JOIN01', 'tok:JOIN01')"); p.goto("about:blank"); p.goto(R.BASE); p.wait_for_selector("#shoot", timeout=15000)
    ok("android launch after joining -> straight into the camera", "#/e/JOIN01/cam" in p.url, p.url)
    fresh(p, extra=f"localStorage.setItem('sq_auth', {json.dumps(R.session_json())});")
    p.goto(R.BASE + "#/ev/LIVE01?tab=gallery"); p.wait_for_selector("#tabbody", timeout=15000)
    p.goto("about:blank"); p.goto(R.BASE); p.wait_for_selector("#tabbody, #f-code", timeout=15000)
    ok("android launch: last viewed host dashboard reopens", "#/ev/LIVE01" in p.url, p.url)
    fresh(p); p.goto("about:blank"); p.goto(R.BASE); p.wait_for_selector("#f-code", timeout=15000)
    ok("android launch with no remembered event -> landing", p.locator("#f-code").count() == 1)
    c.close()
    c, p = context(b, AND); fresh(p, extra="localStorage.setItem('sq_last_ev', '#/e/JOIN01');"); p.goto(R.BASE); p.wait_for_selector("#f-code", timeout=15000)
    ok("browser (not installed) opening the bare site -> landing, no redirect", p.locator("#f-code").count() == 1, p.url)
    c.close()
    # --- iOS Safari
    c, p = context(b, IOS); fresh(p); open_join(p)
    p.wait_for_function("[...document.querySelectorAll('.inst-shot')].every(i => i.complete)", timeout=10000)
    ok("iOS Safari: 4-step tutorial with 3 real screenshots (v1.0.17)", variant(p) == "ios-safari" and p.locator(".inst-step").count() == 4
       and p.evaluate("[...document.querySelectorAll('.inst-step .inst-shot')].filter(i => i.naturalWidth === 640 && i.alt).length") == 3
       and p.locator(".inst-step svg, .inst-step canvas").count() == 0, variant(p))
    ok("iOS: no manifest link (Add to Home Screen saves the current page)", p.evaluate("!document.querySelector('link[rel=manifest]')"))
    ok("iOS: address while on the step = join link with the event code (?e=JOIN01)", p.evaluate("location.search") == "?e=JOIN01" and p.evaluate("location.hash") == "#/e/JOIN01", p.url)
    txt = p.inner_text(".inst"); ok("iOS: steps name ••• / Kongsi / Lihat Lagi / Tambah ke Skrin Utama / Tambah + one short home-screen line, no extra notes", all(s in txt for s in ("•••", "Kongsi", "Lihat Lagi", "Tambah ke Skrin Utama", "Tambah", "Kemudian buka SnapQuest dari skrin utama")) and "iOS lama" not in txt and p.locator(".inst-note").count() == 1, txt[:300])
    p.click("#inst-cont"); p.wait_for_selector("#f-join")
    ok("iOS: Teruskan -> name form", p.locator("#f-join").count() == 1)
    p.goto("about:blank"); p.goto(R.BASE + "?e=JOIN01"); p.wait_for_selector("#inst-cont, #f-join"); p.wait_for_timeout(300)
    ok("same tab after Teruskan: not shown again on reload", p.locator("#f-join").count() == 1 and variant(p) is None, variant(p))
    p2 = c.new_page(); p2.goto(R.BASE + "?e=JOIN01"); p2.wait_for_selector("#inst-cont, #f-join"); p2.wait_for_timeout(300)
    ok("opening the link again (new tab) without 'Jangan tunjuk lagi' -> shown again", variant(p2) == "ios-safari", variant(p2))
    p2.check("#inst-never"); p2.click("#inst-cont"); p2.wait_for_selector("#f-join")
    p3 = c.new_page(); p3.goto(R.BASE + "?e=JOIN01"); p3.wait_for_selector("#inst-cont, #f-join"); p3.wait_for_timeout(300)
    ok("'Jangan tunjuk lagi' ticked -> never shown again on this device", p3.locator("#f-join").count() == 1 and variant(p3) is None, variant(p3))
    c.close()
    # iOS Home Screen app (navigator.standalone)
    c, p = context(b, IOS, init="Object.defineProperty(Navigator.prototype, 'standalone', {get: () => true});"); fresh(p); open_join(p)
    ok("iOS Home Screen app (navigator.standalone) opened at ?e=JOIN01 -> name form of that event", p.locator("#f-join").count() == 1 and variant(p) is None and "JOIN01" in p.url, p.url)
    c.close()
    # iOS Chrome + in-app
    c, p = context(b, R.mob(390, 844, CHROME_IOS, 3)); fresh(p); open_join(p)
    ok("iOS Chrome: 'open in Safari' + short copy-link hint + copy link", variant(p) == "ios-chrome" and "Salin pautan" in p.inner_text(".inst") and p.is_visible("#inst-cp"), variant(p))
    c.close()
    c, p = context(b, R.mob(390, 844, INSTA_IOS, 3)); fresh(p); open_join(p)
    ok("iOS Instagram in-app browser: 'Buka dalam Safari' + copy link", variant(p) == "ios-inapp" and "Buka dalam Safari" in p.inner_text(".inst"), variant(p))
    p.click("#inst-cp"); p.wait_for_timeout(300)
    clip = p.evaluate("navigator.clipboard.readText().catch(() => '')")
    ok("copy link copies the join link with the code", clip.endswith("?e=JOIN01"), clip)
    p.click("#inst-cont"); p.wait_for_selector("#f-join"); ok("iOS in-app: Teruskan still allowed", True)
    c.close()
    # desktop
    c, p = context(b, dict(viewport={"width": 1280, "height": 900})); fresh(p); open_join(p)
    ok("desktop: no install step", p.locator("#f-join").count() == 1 and variant(p) is None)
    c.close()
    # guests who already have a camera / blocked events / hosts
    c, p = context(b, AND); fresh(p, extra="localStorage.setItem('sq_g_CAM001', 'tok:CAM001');"); open_join(p, "?e=CAM001", "#shoot, #inst-cont")
    ok("guest who already has a camera -> straight to the camera", p.locator("#shoot").count() == 1)
    fresh(p); open_join(p, "#/e/FULL01", ".err-box, #inst-cont")
    ok("event with no cameras left -> no install step (error shown)", p.locator(".err-box").count() == 1 and variant(p) is None)
    fresh(p, extra=f"localStorage.setItem('sq_auth', {json.dumps(R.session_json())});"); p.goto(R.BASE + "#/ev/LIVE01?tab=qr"); p.wait_for_selector("#qr", timeout=15000)
    ok("host dashboard unaffected (no install step)", variant(p) is None)
    c.close()

def shots(b):
    devs = [("android-360-t150", R.mob(360, 780, R.AND_UA, 2), 1.5), ("iphone12", R.mob(390, 844, R.IOS_UA, 3), 1.0), ("land-844x390", R.mob(844, 390, R.IOS_UA, 3), 1.0)]
    variants = [("1-android", "android", True), ("2-android-noprompt", "android", False), ("3-ios-safari", "ios-safari", False), ("4-ios-inapp", "ios-inapp", False), ("5-ios-chrome", "ios-chrome", False)]
    for theme in [t for t in os.environ.get("INST_THEMES", "pixel,digicam,wedding,polaroid").split(",") if t]:  # v1.0.19 + wedding, v1.0.25 + polaroid
        R.THEME = theme
        for dname, prof, scale in devs:
            c, p = context(b, prof, scale=scale)
            for vname, plat, prompt in variants:
                if dname.startswith("land") and vname not in ("1-android", "3-ios-safari"): continue
                for lang in (("ms", "en") if dname == "iphone12" and vname == "3-ios-safari" else ("ms",)):
                    R.s_install(p, plat, lang=lang, prompt=prompt)
                    p.wait_for_function("[...document.querySelectorAll('img')].every(i => i.complete)", timeout=10000)
                    res = p.evaluate(R.CHECK_JS); issues = {k: v for k, v in res.items() if v and k not in ("viewfinder", "deckBottom", "vh")}
                    ok(f"layout {theme} {dname} {vname} {lang}: no overflow / overlaps / small taps", not issues, json.dumps(issues)[:300])
                    p.screenshot(path=os.path.join(SHOTS, f"{theme}-{dname}-{vname}{'-en' if lang == 'en' else ''}.png"), full_page=True)
            c.close()

def main():
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", R.PORT), functools.partial(R.Quiet, directory=R.APP)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        if MODE in ("checks", "all"): checks(b)
        if MODE in ("shots", "all"): shots(b)
        b.close()
    srv.shutdown()
    n = sum(1 for _, v in results if v); print(f"\n{n}/{len(results)} passed"); sys.exit(0 if n == len(results) else 1)

main()
