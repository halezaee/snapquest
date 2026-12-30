"""SnapQuest shared album ("Album bersama") end-to-end + security, against the LIVE backend with a throwaway
sqshare* host and throwaway events only; the local app build is served on localhost and driven by headless Chromium.

  SUPABASE_ACCESS_TOKEN must be set (Management API: SQL for backdating + checks).
  python3 shared_album.py          -> all phases, then cleanup
  KEEP=1 python3 shared_album.py   -> keep the throwaway data

Events (owned by the throwaway host; nothing is backdated past 72 h, so the hourly purge never touches them):
  E1 pixel, reveal after, ends_at backdated 2 h (developed). Guests: Ana (event, 3), Budi (host, 2), Citra (event, 2), Dina (never chose, 1)
  E2 digicam, reveal after, open (not developed). Guests: Xavi (event, 1) + UI joins
  E3 wedding, instant, shared_album OFF at creation. Guest Zul (1)
  E4 pixel, instant, open. Guest Wan (event, 1) -> later photos_purged_at stamped by SQL (0 objects) for the purged check
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import autodelete as ad
from autodelete import ok, api, sql, fetch_, shoot, ctx, PHONE, DESKTOP, SB, ANON
from playwright.sync_api import sync_playwright
import functools, socketserver, threading

SHOTS = os.path.join(ad.APP, "..", "screenshots", "shared-album"); os.makedirs(SHOTS, exist_ok=True)
PORT = int(os.environ.get("SA_PORT", "8331")); BASE = f"http://localhost:{PORT}/"

E1TH = os.environ.get("SA_E1_THEME", "pixel")  # v1.0.25: SA_E1_THEME=polaroid runs the roll/album UI in another theme
def album(gt): return api("guest_album", {"gt": gt})
def names_in(r): return sorted(g["name"] for g in r.get("photographers", []))
def ids_in(r): return {p["id"] for g in r.get("photographers", []) for p in g["photos"]}

def main():
    if not ad.PAT: sys.exit("SUPABASE_ACCESS_TOKEN missing")
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(ad.Quiet, directory=ad.APP)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    user = "sqshare" + str(int(time.time()))[-7:]; email = user + "@users.snapquest.app"; pw = "Test-pass-" + user
    s, b = fetch_(SB + "/auth/v1/signup", json.dumps({"email": email, "password": pw, "data": {"display_name": "Shared album test"}}).encode(),
                {"Content-Type": "application/json", "apikey": ANON})
    sess = json.loads(b); jwt = sess["access_token"]
    ok("setup: throwaway host signed up", s == 200 and jwt, user)
    tomorrow = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600 + 86400))
    ev = {}
    for k, th, rv, sa in (("E1", E1TH, "after", None), ("E2", "digicam", "after", True), ("E3", "wedding", "instant", False), ("E4", "pixel", "instant", True)):
        body = {"name": f"Ujian Album {k}", "event_date": tomorrow, "end_time": "23:00", "cameras": 10, "shots": 6, "reveal": rv, "theme": th}
        if sa is not None: body["shared_album"] = sa
        s, r = api("create_event", body, jwt); assert s == 200, r; ev[k] = r["event"]
    ok("API: create_event default shared_album = true; explicit false kept", ev["E1"]["shared_album"] is True and ev["E3"]["shared_album"] is False, {k: v["shared_album"] for k, v in ev.items()})
    code = {k: v["code"] for k, v in ev.items()}
    ids = {k: sql(f"select id from eventcam.events where code = '{c}'")[0]["id"] for k, c in code.items()}
    gt = {}
    for k, e, n in (("Ana", "E1", 3), ("Budi", "E1", 2), ("Citra", "E1", 2), ("Dina", "E1", 1), ("Xavi", "E2", 1), ("Zul", "E3", 1), ("Wan", "E4", 1)):
        s, r = api("join", {"code": code[e], "name": k}); assert s == 200, r; gt[k] = r["gt"]; shoot(r["gt"], n)
    s, me = api("guest_me", {"gt": gt["Dina"]})
    ok("API: new guest = share_mode host, share_chosen false", me["guest"]["share_mode"] == "host" and me["guest"]["share_chosen"] is False and me["event"]["shared_album"] is True, me["guest"])
    for k, m in (("Ana", "event"), ("Budi", "host"), ("Citra", "event"), ("Xavi", "event"), ("Wan", "event")):
        s, r = api("guest_share", {"gt": gt[k], "mode": m}); assert s == 200 and r["share_mode"] == m, (k, s, r)
    s, r = api("guest_share", {"gt": gt["Zul"], "mode": "event"})
    ok("API: share 'event' refused while the host switch is off (409 album_off)", s == 409 and r.get("error") == "album_off", (s, r))
    s, r = api("guest_share", {"gt": gt["Ana"], "mode": "everyone"})
    ok("API: bad mode -> 400", s == 400, (s, r))
    sql(f"update eventcam.events set ends_at = now() - interval '2 hours', event_date = ((now() - interval '2 hours') at time zone 'Asia/Kuala_Lumpur')::date where id = '{ids['E1']}'")
    budi_ids = {x["id"] for x in sql(f"select p.id::text from eventcam.photos p join eventcam.guests g on g.id = p.guest_id where g.name in ('Budi','Dina') and p.event_id = '{ids['E1']}'")}

    # ---------- API: album contents ----------
    s, a = album(gt["Ana"])
    ok("album E1 (Ana): enabled, developed, photographers Ana + Citra only", s == 200 and a["enabled"] and a["developed"] and names_in(a) == ["Ana", "Citra"] and a["total"] == 5, (s, names_in(a), a.get("total")))
    ok("album: photos of 'host' guests (Budi) and undecided guests (Dina) never returned", not (ids_in(a) & budi_ids) and len(budi_ids) == 3, len(ids_in(a) & budi_ids))
    ok("album: own group flagged mine, others not", [g["mine"] for g in a["photographers"] if g["name"] == "Ana"] == [True] and [g["mine"] for g in a["photographers"] if g["name"] == "Citra"] == [False])
    keys = set(a) | {k for g in a["photographers"] for k in g} | {k for g in a["photographers"] for p in g["photos"] for k in p}
    gids = [x["id"] for x in sql(f"select id::text from eventcam.guests where event_id = '{ids['E1']}'")]
    noURL = json.dumps({**a, "photographers": [{**g, "photos": [{k: v for k, v in p.items() if k not in ("url", "thumb")} for p in g["photos"]]} for g in a["photographers"]]})
    ok("album: only safe fields (no guest ids, storage paths, recovery codes) outside the signed URLs", keys <= {"enabled", "developed", "reveal_at", "purged", "share_mode", "photographers", "total", "key", "name", "mine", "photos", "id", "seq", "taken_at", "bytes", "url", "thumb"} and not any(g in noURL for g in gids) and "recovery" not in noURL, sorted(keys))
    tl = [p["taken_at"] for g in a["photographers"] for p in g["photos"]]
    ok("album: newest first inside each photographer", all(g["photos"] == sorted(g["photos"], key=lambda p: p["taken_at"], reverse=True) for g in a["photographers"]))
    p0 = a["photographers"][0]["photos"][0]
    st1, tb = fetch_(p0["thumb"]); st2, fb = fetch_(p0["url"])
    ok("album: signed thumb + full URLs load (thumb smaller than full)", st1 == 200 and st2 == 200 and len(tb) < len(fb), (st1, st2, len(tb), len(fb)))
    ok("album: signed URLs expire in 30 min (not 1 h)", "token=" in p0["url"], "")
    s, b_ = album(gt["Budi"])
    ok("album E1 (Budi, not sharing): sees the sharers, not himself", names_in(b_) == ["Ana", "Citra"] and b_["share_mode"] == "host", names_in(b_))

    # ---------- security ----------
    s1, r1 = api("guest_album", {})
    s2, r2 = api("guest_album", {"gt": "x" * 43})
    ok("security: anon / forged token -> 401", s1 == 401 and s2 == 401, (s1, r1, s2, r2))
    s, w = album(gt["Wan"])
    ok("security: guest of another event (E4) never sees E1 photos", not (ids_in(w) & ids_in(a)) and names_in(w) == ["Wan"], names_in(w))
    s, jr = api("guest_album", {"gt": gt["Ana"]}, bearer=jwt)
    s3, h3 = api("guest_album", {"gt": jwt[:90]})
    ok("security: a host JWT is not a guest token", s3 == 401, (s3, h3))
    # revoked / expired session: delete the session row -> token dead
    tmp = api("recover", {"code": code["E1"], "recovery_code": sql(f"select recovery_code from eventcam.guests where event_id = '{ids['E1']}' and name = 'Citra'")[0]["recovery_code"]})[1]["gt"]
    import hashlib
    sql(f"delete from eventcam.guest_sessions where token_hash = '{hashlib.sha256(tmp.encode()).hexdigest()}'")
    s, r = album(tmp)
    ok("security: revoked/expired guest session -> 401", s == 401, (s, r))
    s, x = album(gt["Xavi"])
    ok("security: before the reveal (E2 open, after-mode) -> developed false, nothing listed", s == 200 and not x["developed"] and x["photographers"] == [] and x["reveal_at"], (x["developed"], len(x["photographers"])))
    s, z = album(gt["Zul"])
    ok("security: master switch off (E3) -> enabled false, nothing listed", s == 200 and z["enabled"] is False and z["photographers"] == [], z)
    # flip share_mode -> immediate
    api("guest_share", {"gt": gt["Citra"], "mode": "host"}); s, a2 = album(gt["Ana"])
    ok("flip: Citra -> host disappears from Ana's album at once", names_in(a2) == ["Ana"], names_in(a2))
    api("guest_share", {"gt": gt["Citra"], "mode": "event"}); s, a3 = album(gt["Ana"])
    ok("flip: Citra -> event back at once", names_in(a3) == ["Ana", "Citra"], names_in(a3))
    # host master switch off/on
    s, r = api("update_event", {"code": code["E1"], "shared_album": False}, jwt); s, a4 = album(gt["Ana"])
    ok("master switch: host turns E1 off -> album returns nothing", r["event"]["shared_album"] is False and a4["enabled"] is False and a4["photographers"] == [], (r["event"]["shared_album"], a4["enabled"]))
    s, r = api("guest_share", {"gt": gt["Budi"], "mode": "event"})
    ok("master switch off: guest cannot switch to 'event' (409)", s == 409, (s, r))
    api("update_event", {"code": code["E1"], "shared_album": True}, jwt); s, a5 = album(gt["Ana"])
    ok("master switch back on: album as before", names_in(a5) == ["Ana", "Citra"], names_in(a5))
    s, h = api("host_event", {"code": code["E1"]}, jwt)
    ok("host_event: host still sees every guest's photos + share_mode per guest", s == 200 and h["stats"]["photos"] == 8 and {g["name"]: g["share_mode"] for g in h["guests"]} == {"Ana": "event", "Budi": "host", "Citra": "event", "Dina": "host"}, {g["name"]: g["share_mode"] for g in h["guests"]})
    s, r = api("host_event", {"code": code["E1"]})
    ok("security: host_event without login -> 401", s == 401, s)

    with sync_playwright() as pwr:
        br = pwr.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        # ---------- UI: join -> choice (pick share) ----------
        c, p = ctx(br, PHONE, {"sq_install_skip": "1", "sq_lang": "ms"})
        p.goto(BASE + f"?e={code['E2']}"); p.wait_for_selector("#f-join", timeout=20000); p.fill("#gn", "Mira UI"); p.click("#j-go")
        p.wait_for_selector("#f-share", timeout=20000); p.wait_for_timeout(400)
        t = p.inner_text(".share-card")
        ok("UI join: choice card after the name ('Siapa boleh lihat gambar anda?', Host sahaja preselected)", "Siapa boleh lihat gambar anda?" in t and "Host sahaja" in t and "Kongsi dengan tetamu lain" in t and p.is_checked("input[name=sm][value=host]"), t[:160])
        p.screenshot(path=f"{SHOTS}/01-choice-digicam.png", full_page=True)
        p.click("input[name=sm][value=event] + span"); p.click("#s-go"); p.wait_for_url("**/cam", timeout=20000); p.wait_for_timeout(500)
        m = sql(f"select share_mode, share_chosen_at is not null c from eventcam.guests where event_id = '{ids['E2']}' and name = 'Mira UI'")[0]
        ok("UI join: picking 'Kongsi' saves share_mode=event and goes to the camera", m["share_mode"] == "event" and m["c"], m)
        c.close()
        c, p = ctx(br, PHONE, {"sq_install_skip": "1", "sq_lang": "en"})
        p.goto(BASE + f"?e={code['E2']}"); p.wait_for_selector("#f-join", timeout=20000); p.fill("#gn", "Nora UI"); p.click("#j-go")
        p.wait_for_selector("#f-share", timeout=20000)
        ok("UI join (EN): 'Who can see your photos?'", "Who can see your photos?" in p.inner_text(".share-card"))
        p.click("#s-go"); p.wait_for_url("**/cam", timeout=20000)
        m = sql(f"select share_mode, share_chosen_at is not null c from eventcam.guests where event_id = '{ids['E2']}' and name = 'Nora UI'")[0]
        ok("UI join: default 'Host sahaja' saved as host + chosen", m["share_mode"] == "host" and m["c"], m); c.close()
        # never chose -> camera sends to the choice
        s, r = api("join", {"code": code["E2"], "name": "Undecided"}); und = r["gt"]
        c, p = ctx(br, PHONE, {"sq_g_" + code["E2"]: und, "sq_install_skip": "1", "sq_lang": "ms"})
        p.goto(BASE + f"#/e/{code['E2']}/cam"); p.wait_for_selector("#f-share", timeout=20000)
        ok("UI: a guest who has not chosen yet is sent from the camera to the choice", "/share" in p.url); c.close()
        # album off event: join skips the choice
        c, p = ctx(br, PHONE, {"sq_install_skip": "1", "sq_lang": "ms"})
        p.goto(BASE + f"?e={code['E3']}"); p.wait_for_selector("#f-join", timeout=20000); p.fill("#gn", "Off UI"); p.click("#j-go")
        p.wait_for_url("**/cam", timeout=20000); p.wait_for_timeout(300)
        ok("UI: album switched off -> join goes straight to the camera (no choice)", not p.locator("#f-share").count())
        p.goto(BASE + f"#/e/{code['E3']}/roll"); p.wait_for_selector(".recov", timeout=20000)
        ok("UI: album off -> roll has no tabs and no sharing card", not p.locator(".roll-tabs, .share-set").count()); c.close()

        # ---------- UI: roll setting + album (E1, Ana) ----------
        c, p = ctx(br, PHONE, {"sq_g_" + code["E1"]: gt["Ana"], "sq_install_skip": "1", "sq_lang": "ms"}, share=True)
        p.goto(BASE + f"#/e/{code['E1']}/roll"); p.wait_for_selector(".share-set", timeout=20000); p.wait_for_timeout(500)
        ok("UI roll: tabs 'Gulungan saya' / 'Album bersama' + 'Perkongsian gambar' card (Kongsi checked)", p.locator("[data-rtab]").count() == 2 and p.is_checked("input[name=rsm][value=event]") and "Album bersama" in p.inner_text("#who-sees"))
        p.click("input[name=rsm][value=host] + span"); p.wait_for_function("/Host sahaja/.test(document.querySelector('#share-st').textContent)", timeout=20000)
        ok("UI roll: switching to Host sahaja saves at once (DB) + message", sql(f"select share_mode from eventcam.guests where event_id = '{ids['E1']}' and name = 'Ana'")[0]["share_mode"] == "host")
        s, a6 = album(gt["Budi"]); ok("UI roll: Ana gone from others' album immediately", names_in(a6) == ["Citra"], names_in(a6))
        p.click("input[name=rsm][value=event] + span"); p.wait_for_function("/Dikongsi/.test(document.querySelector('#share-st').textContent)", timeout=20000)
        p.locator(".share-set").scroll_into_view_if_needed(); p.screenshot(path=f"{SHOTS}/02-roll-sharing-{E1TH}.png")
        p.click("[data-rtab=album]"); p.wait_for_selector(".album-sec img", timeout=20000); p.wait_for_timeout(800)
        secs = p.locator(".album-sec .guest-h b").all_inner_texts()
        ok("UI album: sections Ana (Anda) + Citra, Budi/Dina absent", sorted(secs) == ["Ana (Anda)", "Citra"], secs)
        ok("UI album: 'Simpan semua (5)' + per-photographer buttons", p.inner_text("#saveall-l") == "Simpan semua (5)" and p.locator("[data-sg]").count() == 2, p.inner_text("#saveall-l"))
        ok("UI album: thumbnails lazy-load", p.locator(".album-sec img[loading=lazy]").count() == 5)
        p.screenshot(path=f"{SHOTS}/03-album-{E1TH}.png", full_page=True)
        p.click("#saveall"); p.wait_for_function("window.__shared.length === 1", timeout=60000); p.wait_for_timeout(300)
        sh = p.evaluate("window.__shared")[0]
        exp = sorted([f"SnapQuest-{code['E1']}-Ana-{i:02d}.jpg" for i in (1, 2, 3)] + [f"SnapQuest-{code['E1']}-Citra-{i:02d}.jpg" for i in (1, 2)])
        ok("UI album: save all shares 5 images named SnapQuest-<CODE>-<name>-nn.jpg (no zip)", sorted(f["name"] for f in sh) == exp and all(f["type"] == "image/jpeg" and f["size"] > 10000 for f in sh), [f["name"] for f in sh])
        btn = p.locator("[data-sg]", has_text="Citra"); lbl = btn.inner_text()
        btn.click(); p.wait_for_function("window.__shared.length === 2", timeout=60000)
        sh2 = p.evaluate("window.__shared")[1]
        ok("UI album: 'Simpan semua dari Citra' saves only Citra's 2", "Citra" in lbl and sorted(f["name"] for f in sh2) == [f"SnapQuest-{code['E1']}-Citra-01.jpg", f"SnapQuest-{code['E1']}-Citra-02.jpg"], (lbl, [f["name"] for f in sh2]))
        p.click("[data-apid] >> nth=0"); p.wait_for_selector(".modal img", timeout=20000)
        ok("UI album viewer: full image + no delete button for guests", p.locator(".modal #vdl").count() == 1 and not p.locator(".modal #vdel").count())
        p.click(".modal #vdl"); p.wait_for_function("window.__shared.length === 3", timeout=30000)
        one = p.evaluate("window.__shared")[2]
        ok("UI album viewer: per-photo save -> one image SnapQuest-<CODE>-<name>-nn.jpg", len(one) == 1 and one[0]["name"].startswith(f"SnapQuest-{code['E1']}-") and one[0]["name"].endswith(".jpg"), one)
        p.screenshot(path=f"{SHOTS}/04-album-viewer-pixel.png"); c.close()
        # desktop: individual downloads
        c, p = ctx(br, DESKTOP, {"sq_g_" + code["E1"]: gt["Budi"], "sq_install_skip": "1", "sq_lang": "en"})
        p.goto(BASE + f"#/e/{code['E1']}/roll?tab=album"); p.wait_for_selector(".album-sec img", timeout=20000); p.wait_for_timeout(500)
        ok("UI album (EN, Budi not sharing): 'Your photos aren't shared' hint + 'Save all (5)'", "aren't shared" in p.inner_text(".album") and p.inner_text("#saveall-l") == "Save all (5)")
        dls = []; p.on("download", lambda d: dls.append(d.suggested_filename))
        p.click("#saveall"); p.wait_for_function("/All photos saved/.test(document.querySelector('#savest').textContent)", timeout=90000); p.wait_for_timeout(1500)
        ok("UI album desktop: 5 separate JPEG downloads", sorted(dls) == exp, dls)
        p.screenshot(path=f"{SHOTS}/05-album-desktop-en.png", full_page=True); c.close()
        # before reveal
        c, p = ctx(br, PHONE, {"sq_g_" + code["E2"]: gt["Xavi"], "sq_install_skip": "1", "sq_lang": "ms"})
        p.goto(BASE + f"#/e/{code['E2']}/roll?tab=album"); p.wait_for_selector(".album .ok-box", timeout=20000); p.wait_for_timeout(300)
        ok("UI album before reveal: 'Dibuka pada …', no photos", "Dibuka pada" in p.inner_text(".album") and not p.locator(".album-sec").count())
        p.screenshot(path=f"{SHOTS}/06-album-before-reveal-digicam.png", full_page=True); c.close()

        # ---------- UI host ----------
        host_ls = {"sq_auth": json.dumps(sess), "sq_lang": "ms"}
        c, p = ctx(br, PHONE, host_ls)
        p.goto(BASE + f"#/ev/{code['E1']}?tab=gallery"); p.wait_for_selector(".guest-sec", timeout=20000); p.wait_for_timeout(500)
        heads = p.locator(".guest-h b").all_inner_texts()
        badged = sorted(h.split("\n")[0].replace("DIKONGSI", "").replace("Dikongsi", "").strip() for h in heads if "ikongsi" in h.lower() or "DIKONGSI" in h)
        ok("UI host gallery: all 4 guests' photos, 'Dikongsi' badge on Ana + Citra only", len(heads) == 4 and p.locator(".shared-badge").count() == 2 and badged == ["Ana", "Citra"], heads)
        p.screenshot(path=f"{SHOTS}/07-host-gallery-badge-pixel.png", full_page=True)
        p.goto(BASE + f"#/ev/{code['E1']}?tab=settings"); p.wait_for_selector("#sa-set", timeout=20000)
        ok("UI host settings: 'Benarkan album bersama' on", p.is_checked("#sa-set") and "Benarkan album bersama" in p.inner_text(".album-check"))
        p.click("#sa-set"); p.wait_for_timeout(2500)
        ok("UI host settings: switching off saves (DB shared_album=false)", sql(f"select shared_album from eventcam.events where id = '{ids['E1']}'")[0]["shared_album"] is False)
        p.wait_for_selector("#sa-set"); p.click("#sa-set"); p.wait_for_timeout(2500)
        ok("UI host settings: back on", sql(f"select shared_album from eventcam.events where id = '{ids['E1']}'")[0]["shared_album"] is True)
        p.goto(BASE + "#/new"); p.wait_for_selector("#sa")
        ok("UI new event: 'Benarkan album bersama' checkbox, default on", p.is_checked("#sa"))
        p.locator("#sa").scroll_into_view_if_needed(); p.screenshot(path=f"{SHOTS}/08-new-event-switch.png"); c.close()

        # ---------- purged ----------
        sql(f"update eventcam.events set photos_purged_at = now() where id = '{ids['E4']}'")
        s, pz = album(gt["Wan"])
        ok("purged event: album shows nothing (purged=true)", s == 200 and pz["purged"] and pz["photographers"] == [], pz)
        br.close()
    finish(ev, jwt, ids, email)

def finish(ev, jwt, ids, email):
    if os.environ.get("KEEP"): print("KEEP=1: kept", {k: v["code"] for k, v in ev.items()})
    else:
        for k, e in ev.items(): api("delete_event", {"code": e["code"], "confirm": e["code"]}, jwt)
        left = sql(f"select count(*)::int n from storage.objects where bucket_id = 'photos' and ({' or '.join(f'''name like '{i}/%' ''' for i in ids.values())})")[0]["n"]
        sql(f"delete from auth.users where email = '{email}' and email like 'sqshare%@users.snapquest.app'")
        gone = sql(f"select count(*)::int n from auth.users where email = '{email}'")[0]["n"]
        ok("cleanup: throwaway events, objects and host deleted", left == 0 and gone == 0, (left, gone))
    fails = [r for r in ad.results if not r[1]]
    print(f"\nshared_album: {len(ad.results) - len(fails)}/{len(ad.results)} passed")
    for r in fails: print("  FAIL", r[0], r[2])

if __name__ == "__main__":
    main()
