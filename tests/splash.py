"""SnapQuest v1.0.18 splash + start-up checks (v1.0.29: ONE Darkroom loading screen for every route; page theme = darkroom shell
without an event code, else the event's remembered theme) (headless, mocked API, no real data).

  python3 splash.py [chromium|webkit] [shots]

Checks: no render-blocking request in index.html, splash on the first paint (before any CSS/JS arrives), theme from the
remembered event theme (Pixel default), fade only after the first real screen (min 400 ms, max 6 s cap, spinner keeps it),
prefers-reduced-motion, lazy loading (no supabase.js / qrcode.js / camera modules / digicam.css on the landing page),
first guest API call started by index.html and reused (one request), cached camera state with the shutter held until
the server answers, manifest / theme-color colours. "shots" also saves splash frames to ../../screenshots/splash/.
"""
import asyncio, json, os, re, sys, time, threading, functools, http.server, socketserver
HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import responsive as R
from playwright.async_api import async_playwright

ENGINE = sys.argv[1] if len(sys.argv) > 1 else "chromium"
SHOTS = "shots" in sys.argv[2:]
OUT = os.path.join(APP, "..", "screenshots", "splash"); os.makedirs(OUT, exist_ok=True)
PORT = int(os.environ.get("SPL_PORT", "8097")); BASE = f"http://127.0.0.1:{PORT}/"
results = []
def check(name, ok, info=""):
    results.append((name, bool(ok), info)); print(("PASS " if ok else "FAIL ") + name + (f"  [{info}]" if info else ""), flush=True)

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-store"); super().end_headers()
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Q, directory=APP)); srv.daemon_threads = True
srv.handle_error = lambda *a: None  # aborted requests (tests block app.js) -> broken pipes, not failures
threading.Thread(target=srv.serve_forever, daemon=True).start()

API_DELAY = {"v": 0.0}
CALLS = []
async def api(route):
    req = route.request; url = req.url
    if url.startswith(R.API):
        if req.method == "OPTIONS": return await route.fulfill(status=204, headers=R.CORS, body="")
        body = json.loads(req.post_data or "{}"); CALLS.append(body.get("action"))
        if API_DELAY["v"]: await asyncio.sleep(API_DELAY["v"])
        if body.get("action") == "guest_me": body["code"] = R.token_code(body.get("gt"))
        st, js = R.api_response(body)
        return await route.fulfill(status=st, headers={**R.CORS, "content-type": "application/json"}, body=json.dumps(js))
    return await route.fulfill(status=200, headers={**R.CORS, "content-type": "application/json"}, body="{}")

def slow_static(ms):
    async def h(route):
        u = route.request.url
        if re.search(r"\.(css|js|woff2)(\?|$)", u): await asyncio.sleep(ms / 1000)
        await route.continue_()
    return h

AND = R.mob(360, 780); IOS = R.mob(390, 844, R.IOS_UA, 3 if ENGINE == "chromium" else 2)

async def ctx(b, prof, seed=None, init="", **kw):
    c = await b.new_context(**prof, service_workers="block", **kw)
    await c.route("**/*.supabase.co/**", api)
    s = json.dumps(seed or {})
    await c.add_init_script(f"(() => {{ const s = {s}; for (const k in s) localStorage.setItem(k, s[k]); }})(); {init}")
    return c

async def splash_state(p):
    return await p.evaluate("""() => { const el = document.getElementById('sq-splash'); const S = window.__sqSplash || {};
      const vis = (q) => { const e = el && el.querySelector(q); return !!e && getComputedStyle(e).display !== 'none'; };
      return { present: !!el, out: !!el && el.classList.contains('out'), theme: document.documentElement.dataset.theme, dark: vis('.sp-print') && vis('.sp-wm') && vis('.sp-bar'), sets: el ? el.querySelectorAll('.sp-set, .sp-fl').length : -1,
               bg: el ? getComputedStyle(el).backgroundImage + '|' + getComputedStyle(el).backgroundColor : '', S, app: !!document.querySelector('#app > *') }; }""")

async def main():
    html = open(os.path.join(APP, "index.html"), encoding="utf-8").read()
    head = html.split("</head>")[0]
    # ---- static: nothing in <head> blocks the first paint, splash is self-contained ----
    check("head: no parser-inserted stylesheet", not re.search(r'<link[^>]+rel="stylesheet"', head))
    check("head: no classic external script", not re.search(r'<script[^>]+src=', head))
    body_scripts = re.findall(r'<script([^>]*)src="([^"]+)"', html.split("</head>")[1])
    check("body: only the module script is external", [s for a, s in body_scripts] == ["js/app.js"] and 'type="module"' in body_scripts[0][0], str(body_scripts))
    sp = re.search(r'<div id="sq-splash".*?</div></div>', html, re.S).group(0)
    check("splash markup: no external URL", not re.search(r'(href|src)="(?!#)|url\((?!#)', sp))
    check("splash markup: one Darkroom set (print + wordmark + bar), no old theme sets", sp.count("<svg") == 3 and "sp-print" in sp and "sp-wm" in sp and "sp-set" not in sp)
    check("vendor/supabase.js + qrcode.js not in index.html", "supabase.js" not in html and "qrcode.js" not in html)
    man = json.load(open(os.path.join(APP, "manifest.webmanifest")))
    check("manifest colours = splash (#141414)", man["background_color"].lower() == "#141414" and man["theme_color"].lower() == "#141414")
    check("iOS startup images linked", html.count('rel="apple-touch-startup-image"') >= 16)
    missing = [h for h in re.findall(r'apple-touch-startup-image"[^>]+href="([^"]+)"', html) if not os.path.exists(os.path.join(APP, h))]
    check("iOS startup images are the Darkroom ones and exist", not missing and all("/darkroom-" in h for h in re.findall(r'apple-touch-startup-image"[^>]+href="([^"]+)"', html)), str(missing[:3]))

    async with async_playwright() as pw:
        b = await getattr(pw, ENGINE).launch(env={**os.environ, "no_proxy": "localhost,127.0.0.1", "NO_PROXY": "localhost,127.0.0.1"},
                                             args=(["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] if ENGINE == "chromium" else []))
        # ---- first paint before CSS/JS: every css/js/font held back 1.5 s ----
        for theme, seed, url in [("darkroom", {}, "#/"), ("pixel", {}, "?e=LIVE01"), ("digicam", {"sq_theme_LIVE01": "digicam"}, "?e=LIVE01"), ("wedding", {"sq_theme_LIVE01": "wedding"}, "?e=LIVE01"), ("polaroid", {"sq_theme_LIVE01": "polaroid"}, "?e=LIVE01")]:
            c = await ctx(b, AND, seed); await c.route(re.compile(r".*\.(css|js|woff2)(\?.*)?$"), slow_static(1500))
            p = await c.new_page(); t0 = time.time()
            await p.goto(BASE + url, wait_until="commit"); await p.wait_for_timeout(450)
            st = await splash_state(p)
            sheets = await p.evaluate("[...document.styleSheets].filter(s => s.href).length")
            check(f"{theme}: splash painted while CSS/JS still loading", st["present"] and sheets == 0 and st["dark"] and not st["app"], f"sheets={sheets} theme={st['theme']} dark={st['dark']} app={st['app']}")
            check(f"{theme}: html data-theme = {theme}", st["theme"] == theme)
            shown = st["S"].get("shown")
            check(f"{theme}: splash's first frame (rAF) long before the CSS/JS arrive", shown is not None and shown < 1000, f"shown={shown and round(shown)}")
            if ENGINE == "chromium":
                fcp = await p.evaluate("(performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || null")
                check(f"{theme}: first contentful paint before the CSS arrives (<1.5 s)", fcp is not None and fcp < 1400, f"fcp={fcp and round(fcp)}")
            png = await p.screenshot()
            if SHOTS: open(os.path.join(OUT, f"{ENGINE}-{theme}-first-paint.png"), "wb").write(png)
            await p.wait_for_function("() => !document.getElementById('sq-splash')", timeout=15000)
            S = (await splash_state(p))["S"]
            check(f"{theme}: splash removed after the first screen (why=ready)", S.get("why") == "ready" and S.get("ready") is not None, json.dumps({k: round(v) if isinstance(v, (int, float)) else v for k, v in S.items()}))
            check(f"{theme}: app screen shown after the splash", await p.evaluate("!!document.querySelector('#app .card')"))
            await c.close()

        # ---- theme selection rules ----
        cases = [("landing (no code) = darkroom", {}, "#/", "darkroom"), ("My events = darkroom", {"sq_theme_ABC123": "digicam"}, "#/events", "darkroom"),
                 ("new event = darkroom", {}, "#/new", "darkroom"), ("recover without code = darkroom", {}, "#/recover", "darkroom"),
                 ("stored 'darkroom' is never an event theme (-> pixel)", {"sq_theme_ABC123": "darkroom"}, "#/e/ABC123", "pixel"), ("event without remembered theme = pixel", {}, "?e=NEW001", "pixel"),
                 ("remembered digicam via #/e/CODE", {"sq_theme_ABC123": "digicam"}, "#/e/ABC123", "digicam"),
                 ("remembered digicam via ?e=code (lower case)", {"sq_theme_ABC123": "digicam"}, "?e=abc123", "digicam"),
                 ("host dashboard #/ev/CODE uses remembered theme", {"sq_theme_ABC123": "digicam"}, "#/ev/ABC123", "digicam"),
                 ("host login = darkroom even with remembered themes", {"sq_theme_ABC123": "digicam"}, "#/login", "darkroom"),
                 ("bad stored value = pixel", {"sq_theme_ABC123": "<x>"}, "#/e/ABC123", "pixel"),
                 ("remembered wedding via #/e/CODE", {"sq_theme_ABC123": "wedding"}, "#/e/ABC123", "wedding"),
                 ("remembered wedding via ?e=code", {"sq_theme_ABC123": "wedding"}, "?e=abc123", "wedding"),
                 ("host login = darkroom even with a remembered wedding theme", {"sq_theme_ABC123": "wedding"}, "#/login", "darkroom"),
                 ("remembered polaroid via #/e/CODE", {"sq_theme_ABC123": "polaroid"}, "#/e/ABC123", "polaroid"),
                 ("remembered polaroid via ?e=code", {"sq_theme_ABC123": "polaroid"}, "?e=abc123", "polaroid"),
                 ("host dashboard #/ev/CODE uses remembered polaroid", {"sq_theme_ABC123": "polaroid"}, "#/ev/ABC123", "polaroid"),
                 ("host login = darkroom even with a remembered polaroid theme", {"sq_theme_ABC123": "polaroid"}, "#/login", "darkroom")]
        for name, seed, url, want in cases:
            # the inline script alone decides (app.js blocked, so the API answer cannot change the theme afterwards)
            c = await ctx(b, AND, seed, "window.__SQ_SPLASH_HOLD = true;"); await c.route("**/js/app.js", lambda r: r.abort()); p = await c.new_page()
            await p.goto(BASE + url, wait_until="domcontentloaded"); st = await splash_state(p)
            vis_ok = st["dark"] and st["sets"] == 0  # v1.0.29: the loading screen is always Darkroom
            meta = await p.evaluate("document.querySelector('meta[name=theme-color]').content")
            imgs = await p.evaluate("[...document.querySelectorAll('link[rel=apple-touch-startup-image]')].map(l => l.getAttribute('href')).filter(h => !h.includes('/darkroom-')).length")
            check(f"theme: {name}", st["theme"] == want and vis_ok and imgs == 0 and meta == "#141414", f"{st['theme']} meta={meta} dark={st['dark']} wrongimgs={imgs}")
            await c.close()

        # ---- min 400 ms on screen, spinner keeps it, max cap ----
        c = await ctx(b, AND); p = await c.new_page(); await p.goto(BASE + "#/")
        await p.wait_for_function("() => window.__sqSplash && window.__sqSplash.removed", timeout=10000)
        S = await p.evaluate("window.__sqSplash")
        fade_start = S["removed"] - 380
        check("min 400 ms on screen before the fade", fade_start - S["shown"] >= 395, f"fade at +{round(fade_start - S['shown'])} ms")
        check("splash gone within 2 s on a fast load", S["removed"] < 2000, f"{round(S['removed'])} ms")
        await c.close()

        API_DELAY["v"] = 2.0
        c = await ctx(b, AND, {"sq_install_skip": "1"}); p = await c.new_page(); await p.goto(BASE + "?e=LIVE01")
        await p.wait_for_timeout(1200); st = await splash_state(p)
        check("spinner screen keeps the splash (API still loading)", st["present"] and not st["out"] and st["S"].get("ready") is None)
        await p.wait_for_function("() => !document.getElementById('sq-splash')", timeout=10000)
        check("splash fades once the join card is in", await p.evaluate("!!document.querySelector('#f-join')"))
        API_DELAY["v"] = 0.0
        await c.close()

        c = await ctx(b, AND); await c.route("**/js/app.js", lambda r: r.abort()); p = await c.new_page()
        await p.goto(BASE + "#/"); await p.wait_for_timeout(3000)
        check("max cap: still up at 3 s when the app never renders", (await splash_state(p))["present"])
        await p.wait_for_function("() => !document.getElementById('sq-splash')", timeout=9000)
        S = await p.evaluate("window.__sqSplash")
        check("max cap: removed at ~6 s (why=max)", S["why"] == "max" and 5900 < S["hidden"] < 7500, f"{round(S['hidden'])} ms")
        await c.close()

        # ---- reduced motion ----
        c = await ctx(b, AND, None, "window.__SQ_SPLASH_HOLD = true;", reduced_motion="reduce"); p = await c.new_page(); await p.goto(BASE + "#/")
        an = await p.evaluate("[...document.querySelectorAll('#sq-splash .sp-fill, #sq-splash .sp-blank')].map(e => getComputedStyle(e).animationName)")
        check("prefers-reduced-motion: no splash animation", an and all(a == "none" for a in an), str(an))
        await c.close()
        c = await ctx(b, AND, None, "window.__SQ_SPLASH_HOLD = true;"); p = await c.new_page(); await p.goto(BASE + "#/")
        an = await p.evaluate("[...document.querySelectorAll('#sq-splash .sp-fill, #sq-splash .sp-blank')].map(e => getComputedStyle(e).animationName)")
        check("normal motion: print develops + loading line animate", sorted(an) == ["sp-dev", "sp-fill"], str(an))
        await c.close()

        # ---- lazy loading + prefetch reuse ----
        for name, seed, url, banned, want_api in [
            ("landing", {}, "#/", ["vendor/supabase.js", "vendor/qrcode.js", "js/camera.js", "js/preview.js", "js/filters.js", "css/themes/digicam.css", "js/themes/digicam.js", "css/themes/wedding.css", "js/themes/wedding.js", "fonts/cormorant", "fonts/greatvibes", "css/themes/polaroid.css", "js/themes/polaroid.js", "fonts/caveat", "vendor/jszip"], []),
            ("join", {"sq_install_skip": "1"}, "?e=LIVE01", ["vendor/supabase.js", "vendor/qrcode.js", "css/themes/digicam.css", "css/themes/wedding.css", "fonts/greatvibes", "css/themes/polaroid.css", "fonts/caveat"], ["event_public"]),
            ("camera", {"sq_g_CAM001": "gt:CAM001"}, "#/e/CAM001/cam", ["vendor/supabase.js", "vendor/qrcode.js"], ["guest_me"]),
        ]:
            CALLS.clear()
            c = await ctx(b, AND, seed, permissions=(["camera"] if ENGINE == "chromium" else [])); p = await c.new_page(); reqs = []
            p.on("request", lambda r: reqs.append(r.url))
            await p.goto(BASE + url); await p.wait_for_timeout(1800)
            got = [x for x in banned if any(x in r for r in reqs)]
            check(f"lazy: {name} loads none of {len(banned)} deferred files", not got, str(got))
            check(f"prefetch: {name} makes exactly {want_api or 'no'} API call(s)", CALLS == want_api, str(CALLS))
            await c.close()
        # camera modules are prefetched while idle on the join page
        c = await ctx(b, AND, {"sq_install_skip": "1"}); p = await c.new_page(); reqs = []
        p.on("request", lambda r: reqs.append(r.url)); await p.goto(BASE + "?e=LIVE01"); await p.wait_for_timeout(4500)
        check("join page prefetches camera modules while idle", all(any(m in r for r in reqs) for m in ["js/camera.js", "js/filters.js", "js/preview.js"]))
        await c.close()
        # login page loads supabase-js while idle (ready for Google / password)
        c = await ctx(b, AND); p = await c.new_page(); reqs = []; p.on("request", lambda r: reqs.append(r.url))
        await p.goto(BASE + "#/login"); await p.wait_for_timeout(4500)
        check("login page loads supabase-js while idle", any("vendor/supabase.js" in r for r in reqs))
        await c.close()

        # ---- cached camera state: draws at once, shutter held until guest_me answers ----
        seed = {"sq_g_CAM001": "gt:CAM001"}
        c = await ctx(b, AND, seed, permissions=(["camera"] if ENGINE == "chromium" else [])); p = await c.new_page()
        await p.goto(BASE + "#/e/CAM001/cam"); await p.wait_for_selector("#shoot"); await p.wait_for_timeout(800)
        cached = await p.evaluate("localStorage.getItem('sq_gm_CAM001')")
        check("camera state cached after guest_me", bool(cached) and json.loads(cached)["guest"]["shots_left"] == 21)
        API_DELAY["v"] = 2.0
        p2 = await c.new_page(); t0 = time.time()
        await p2.goto(BASE + "#/e/CAM001/cam"); await p2.wait_for_selector(".cam .cam-top", timeout=10000)
        drawn = time.time() - t0
        dis = await p2.evaluate("document.getElementById('shoot').disabled")
        check("cached camera drawn before the slow guest_me answers", drawn < 1.9, f"{drawn:.2f}s")
        check("shutter disabled until the server confirms", dis is True)
        await p2.wait_for_function("() => !document.getElementById('shoot').disabled", timeout=8000)
        check("shutter enabled after guest_me", True)
        API_DELAY["v"] = 0.0
        await c.close()
        # cached state differs (event ended on the server) -> page re-opens with the server state
        c = await ctx(b, AND, {"sq_g_GDONE1": "gt:GDONE1", "sq_gm_GDONE1": json.dumps({"gt": "gt:GDONE1", "event": {**R.ev("GDONE1", R.WORD), "ended": False}, "guest": {"name": "Nurul Syafiqah binti Ismail", "shots_left": 10, "shots_used": 14, "recovery_code": "WXYZ6789"}})},
                      permissions=(["camera"] if ENGINE == "chromium" else []))
        p = await c.new_page(); await p.goto(BASE + "#/e/GDONE1/cam"); await p.wait_for_timeout(2500)
        txt = await p.evaluate("document.getElementById('vmsg') && !document.getElementById('vmsg').hidden ? document.getElementById('vmsg').innerText : ''")
        check("stale cache (event ended) -> camera shows the closed message", "#/e/GDONE1/roll" in (await p.content()) and bool(txt), txt[:60])
        await c.close()

        # ---- frames for the record ----
        if SHOTS:
            for theme, seed, url in [("darkroom", {}, "#/"), ("pixel", {"sq_install_skip": "1"}, "?e=LIVE01"), ("digicam", {"sq_theme_LIVE01": "digicam", "sq_install_skip": "1"}, "?e=LIVE01"), ("wedding", {"sq_theme_LIVE01": "wedding", "sq_install_skip": "1"}, "?e=LIVE01"), ("polaroid", {"sq_theme_LIVE01": "polaroid", "sq_install_skip": "1"}, "?e=LIVE01")]:
                R.THEME = theme  # the mocked event answers with this theme
                for name, prof in [("android-360", R.mob(360, 780)), ("iphone12", IOS)]:
                    c = await ctx(b, prof, seed, record_video_dir=os.path.join(OUT, "video") if name == "android-360" and ENGINE == "chromium" else None,
                                  record_video_size={"width": 360, "height": 780} if name == "android-360" and ENGINE == "chromium" else None)
                    await c.route(re.compile(r".*\.(css|js|woff2)(\?.*)?$"), slow_static(900))
                    p = await c.new_page(); await p.goto(BASE + url, wait_until="commit")
                    frames = []
                    for i in range(14):
                        await p.wait_for_timeout(180)
                        png = await p.screenshot(); fn = os.path.join(OUT, f"{ENGINE}-{theme}-{name}-f{i:02d}.png"); open(fn, "wb").write(png); frames.append(fn)
                    await c.close()
                    from PIL import Image
                    ims = [Image.open(f) for f in frames]; w, h = ims[0].size; sc = 0.3
                    sheet = Image.new("RGB", (int(w * sc) * 7 + 60, int(h * sc) * 2 + 10), "white")
                    for i, im in enumerate(ims): sheet.paste(im.resize((int(w * sc), int(h * sc))), ((i % 7) * (int(w * sc) + 10), (i // 7) * (int(h * sc) + 10)))
                    sheet.save(os.path.join(OUT, f"{ENGINE}-{theme}-{name}-frames.png"))
                    for f in frames[1:-1]:
                        if not f.endswith(("f02.png", "f05.png", "f09.png")): os.remove(f)
        await b.close()
    n = sum(1 for r in results if r[1]); print(f"\n{ENGINE}: {n}/{len(results)} passed")
    json.dump(results, open(os.path.join(OUT, f"report-{ENGINE}.json"), "w"), indent=1)

asyncio.run(main())
