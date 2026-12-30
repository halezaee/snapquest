"""v1.0.24 name limits (Hale): guest name max 20, event name max 60 Unicode characters.
Live backend, throwaway sqname* host + its events only (deleted at the end); local build served on localhost for the UI part.
  SUPABASE_ACCESS_TOKEN must be set.  python3 name_limits.py
"""
import json, os, sys, time, functools, socketserver, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import autodelete as ad
from autodelete import ok, api, sql, fetch_, ctx, PHONE, SB, ANON
from playwright.sync_api import sync_playwright

PORT = int(os.environ.get("NL_PORT", "8341")); BASE = f"http://localhost:{PORT}/"
SHOTS = os.path.join(ad.APP, "..", "screenshots", "simplify"); os.makedirs(SHOTS, exist_ok=True)

def main():
    if not ad.PAT: sys.exit("SUPABASE_ACCESS_TOKEN missing")
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(ad.Quiet, directory=ad.APP)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    user = "sqname" + str(int(time.time()))[-7:]; email = user + "@users.snapquest.app"; pw = "Test-pass-" + user
    s, b = fetch_(SB + "/auth/v1/signup", json.dumps({"email": email, "password": pw, "data": {"display_name": "Name limit test"}}).encode(),
                  {"Content-Type": "application/json", "apikey": ANON})
    sess = json.loads(b); jwt = sess["access_token"]
    ok("setup: throwaway host", s == 200 and jwt, user)
    tomorrow = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600 + 86400))
    codes = []
    try:
        base = {"event_date": tomorrow, "end_time": "23:00", "cameras": 10, "shots": 3, "reveal": "instant", "theme": "pixel"}
        n60 = "Majlis Kahwin Siti " + "é" * 20 + "🎉" * 21          # 19 + 20 + 21 = 60 chars (emoji = 2 UTF-16 units, 4 bytes)
        assert len(n60) == 60
        s, r = api("create_event", {**base, "name": n60 + "X"}, jwt)
        ok("API create_event: 61 chars -> 400 name_too_long", s == 400 and r.get("error") == "name_too_long", (s, r))
        s, r = api("create_event", {**base, "name": "  " + n60 + "   "}, jwt)
        ok("API create_event: exactly 60 Unicode chars (accents + emoji, padded) accepted + trimmed", s == 200 and r["event"]["name"] == n60, (s, r.get("event", {}).get("name")))
        code = r["event"]["code"]; codes.append(code)
        s, r = api("update_event", {"code": code, "name": "B" * 61, "theme": "digicam"}, jwt)
        e = sql(f"select name, theme from eventcam.events where code = '{code}'")[0]
        ok("API update_event: rename to 61 chars -> 400 name_too_long, nothing changed (theme kept)", s == 400 and r.get("error") == "name_too_long" and e["name"] == n60 and e["theme"] == "pixel", (s, r, e))
        s, r = api("update_event", {"code": code, "name": "Majlis Baharu"}, jwt)
        ok("API update_event: rename to a short name works", s == 200 and r["event"]["name"] == "Majlis Baharu", (s, r.get("event", {}).get("name")))
        # existing longer event name (from before v1.0.24) stays, other updates still work
        long_old = "Majlis Lama " + "x" * 63
        sql(f"update eventcam.events set name = '{long_old}' where code = '{code}'")
        s, r = api("update_event", {"code": code, "theme": "wedding"}, jwt)
        ok("API: an older 75-char event name stays as-is when other settings change", s == 200 and r["event"]["name"] == long_old and r["event"]["theme"] == "wedding", (s, r.get("event", {}).get("name")))
        sql(f"update eventcam.events set name = 'Majlis Baharu', theme = 'pixel' where code = '{code}'")
        # guests
        g20 = "Nur Aisyah " + "ü" * 5 + "😀" * 4  # 11 + 5 + 4 = 20 chars
        assert len(g20) == 20
        s, r = api("join", {"code": code, "name": g20 + "a"})
        ok("API join: 21 chars -> 400 name_too_long", s == 400 and r.get("error") == "name_too_long", (s, r))
        s, r = api("join", {"code": code, "name": "   " + g20 + "  "})
        gname = sql(f"select g.name from eventcam.guests g join eventcam.events e on e.id = g.event_id where e.code = '{code}'")
        ok("API join: exactly 20 Unicode chars (emoji count as 1) accepted + trimmed", s == 200 and [x["name"] for x in gname] == [g20], (s, gname))
        s, r = api("join", {"code": code, "name": "Ali    bin   Abu"})
        gname = sql(f"select g.name from eventcam.guests g join eventcam.events e on e.id = g.event_id where e.code = '{code}' order by g.created_at")
        ok("API join: inner spaces collapsed", gname[-1]["name"] == "Ali bin Abu", gname)
        s, r = api("join", {"code": code, "name": "     "})
        ok("API join: blank name -> 400 name_required", s == 400 and r.get("error") == "name_required", (s, r))

        with sync_playwright() as pw_:
            br = pw_.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
            # guest join UI
            c, p = ctx(br, PHONE, {"sq_install_skip": "1", "sq_lang": "ms"})
            p.goto(BASE + f"?e={code}"); p.wait_for_selector("#f-join", timeout=20000)
            ok("UI join: name input maxlength=20 + counter 0/20", p.get_attribute("#gn", "maxlength") == "20" and p.inner_text("#gn-cnt") == "0/20", p.inner_text("#gn-cnt"))
            p.click("#gn"); p.keyboard.type("Ahmad Zulkifli bin Hassan")  # 25 chars typed
            ok("UI join: typing 25 chars stops at 20, counter 20/20", len(p.input_value("#gn")) == 20 and p.inner_text("#gn-cnt") == "20/20", (p.input_value("#gn"), p.inner_text("#gn-cnt")))
            p.fill("#gn", "  Mira  "); p.wait_for_timeout(100)
            ok("UI join: counter follows input (8/20)", p.inner_text("#gn-cnt") == "8/20", p.inner_text("#gn-cnt"))
            p.screenshot(path=f"{SHOTS}/join-name-counter.png")
            p.click("#j-go"); p.wait_for_url("**/share", timeout=20000)
            gname = sql(f"select g.name from eventcam.guests g join eventcam.events e on e.id = g.event_id where e.code = '{code}' order by g.created_at")
            ok("UI join: name sent trimmed ('Mira')", gname[-1]["name"] == "Mira", gname); c.close()
            # host new event + settings rename
            host_ls = {"sq_auth": json.dumps(sess), "sq_lang": "ms"}
            c, p = ctx(br, PHONE, host_ls)
            p.goto(BASE + "#/new"); p.wait_for_selector("#f-new", timeout=20000)
            ok("UI new event: name maxlength=60 + counter 0/60", p.get_attribute("#n", "maxlength") == "60" and p.inner_text("#n-cnt") == "0/60", p.inner_text("#n-cnt"))
            p.click("#n"); p.keyboard.type("A" * 70)
            ok("UI new event: typing 70 chars stops at 60, counter 60/60", len(p.input_value("#n")) == 60 and p.inner_text("#n-cnt") == "60/60", p.inner_text("#n-cnt"))
            p.locator("#n").scroll_into_view_if_needed(); p.screenshot(path=f"{SHOTS}/new-event-name-counter.png")
            p.goto(BASE + f"#/ev/{code}?tab=settings"); p.wait_for_selector("#rn", timeout=20000)
            ok("UI settings: rename field (maxlength 60, prefilled, counter 13/60, save off until changed)",
               p.get_attribute("#rn", "maxlength") == "60" and p.input_value("#rn") == "Majlis Baharu" and p.inner_text("#rn-cnt") == "13/60" and p.is_disabled("#rn-save"), p.inner_text("#rn-cnt"))
            p.fill("#rn", "  Majlis   Ujian Nama  "); p.click("#rn-save"); p.wait_for_timeout(2500)
            e = sql(f"select name from eventcam.events where code = '{code}'")[0]
            ok("UI settings: rename saved trimmed", e["name"] == "Majlis Ujian Nama", e)
            p.wait_for_selector("#rn"); p.locator("#rn").scroll_into_view_if_needed(); p.screenshot(path=f"{SHOTS}/settings-rename.png"); c.close()
            br.close()
    finally:
        for c_ in codes: api("delete_event", {"code": c_, "confirm": c_}, jwt)
        sql(f"delete from auth.users where email = '{email}' and email like 'sqname%@users.snapquest.app'")
        left = sql(f"select count(*)::int n from auth.users where email = '{email}'")[0]["n"]
        lev = sql(f"select count(*)::int n from eventcam.events where code in ({','.join(repr(c) for c in codes) or 'null'})")[0]["n"]
        ok("cleanup: throwaway host + events deleted", left == 0 and lev == 0, (left, lev))
        fails = [r for r in ad.results if not r[1]]
        print(f"\nname limits: {len(ad.results) - len(fails)}/{len(ad.results)} passed", flush=True)

if __name__ == "__main__":
    main()
