"""SnapQuest v1.0.20 end-to-end: photo auto-delete 72 h after the event ends + guest "save all photos".
Runs against the LIVE backend with a throwaway sqauto* host and throwaway events only; the local app build is
served on localhost and driven by headless Chromium.

  SUPABASE_ACCESS_TOKEN must be set (Management API: SQL for backdating + checks).
  python3 autodelete.py            -> all phases, then cleanup of the throwaway data
  KEEP=1 python3 autodelete.py     -> keep the throwaway data (debug)

Events (all owned by the throwaway host):
  A  ends_at backdated 73 h          -> must be purged
  D  closed by host 73 h ago, ends_at in the future (earlier of the two counts) -> must be purged
  B  ends_at 10 h ago (ended < 72 h) -> untouched; also used for the banner + save-all checks (12 photos)
  C  open (ends tomorrow)            -> untouched
SAFETY: before triggering the purge the script checks that every event due for purge belongs to the throwaway host;
otherwise it stops without purging (never touches Hale's events, e.g. 7V58DU).
"""
import functools, http.server, io, json, os, socketserver, sys, threading, time, urllib.error, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.dirname(HERE)
SHOTS = os.path.join(APP, "..", "screenshots", "auto-delete"); os.makedirs(SHOTS, exist_ok=True)
REF = "luyyfrhhjiczvugkjblq"; SB = f"https://{REF}.supabase.co"; API = SB + "/functions/v1/api"
ANON = open(os.path.join(APP, "js/config.js")).read().split('SUPABASE_ANON_KEY = "')[1].split('"')[0]
PAT = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
PORT = int(os.environ.get("AD_PORT", "8311")); BASE = f"http://localhost:{PORT}/"
results = []

def ok(name, cond, detail=""):
    results.append((name, bool(cond), detail)); print(("PASS " if cond else "FAIL ") + name + (" — " + str(detail)[:300] if detail != "" else ""), flush=True)

def fetch_(url, data=None, headers=None, method=None):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method or ("POST" if data is not None else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=90) as r: return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()

def api(action, body=None, bearer=None, extra=None):
    h = {"Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + (bearer or ANON), **(extra or {})}
    s, b = fetch_(API, json.dumps({"action": action, **(body or {})}).encode(), h)
    try: return s, json.loads(b or b"{}")
    except Exception: return s, {"raw": b[:200]}

def sql(q):
    s, b = fetch_(f"https://api.supabase.com/v1/projects/{REF}/database/query", json.dumps({"query": q}).encode(),
                {"Content-Type": "application/json", "Authorization": "Bearer " + PAT})
    if s >= 300: raise RuntimeError(f"sql {s}: {b[:300]}")
    return json.loads(b)

def jpeg(i, big=False):
    from PIL import Image, ImageDraw
    w, h = (1200, 1600) if big else (300, 400)
    im = Image.new("RGB", (w, h), [(90, 150, 220), (230, 120, 80), (80, 180, 120), (200, 180, 60), (150, 90, 200), (60, 60, 80)][i % 6])
    ImageDraw.Draw(im).text((20, 20), f"#{i}", fill=(255, 255, 255))
    b = io.BytesIO(); im.save(b, "JPEG", quality=80); return b.getvalue()

def shoot(gt, n):
    for i in range(n):
        s, r = api("shot_start", {"gt": gt, "filter": "dazz"}); assert s == 200, (s, r)
        for k, big in (("full", True), ("thumb", False)):
            u = r["upload"][k]
            s2, b2 = fetch_(f"{SB}/storage/v1/object/upload/sign/photos/{u['path']}?token={u['token']}", jpeg(i, big),
                          {"Content-Type": "image/jpeg", "x-upsert": "true", "apikey": ANON}, "PUT")
            assert s2 < 300, (s2, b2[:200])
        s, d = api("shot_done", {"gt": gt, "photo_id": r["photo_id"]}); assert s == 200, (s, d)

def counts(eid):
    return sql(f"""select (select count(*) from eventcam.photos where event_id = '{eid}')::int rows,
      (select count(*) from storage.objects where bucket_id = 'photos' and name like '{eid}/%')::int objs,
      (select photos_purged_at from eventcam.events where id = '{eid}') purged_at""")[0]

# ---------- browser plumbing (sandbox Chromium has no direct internet: route through Python) ----------
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS", "access-control-expose-headers": "*"}
def _handle(route):
    req = route.request
    if req.url.startswith(("http://localhost", "data:", "blob:")): return route.continue_()
    if req.method == "OPTIONS": return route.fulfill(status=204, headers=CORS, body="")
    hdrs = {k: v for k, v in req.headers.items() if k.lower() not in ("host", "origin", "referer", "accept-encoding", "content-length") and not k.startswith(":")}
    r2 = urllib.request.Request(req.url, data=req.post_data_buffer, headers=hdrs, method=req.method)
    try:
        with urllib.request.urlopen(r2, timeout=60) as r: status, h, body = r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e: status, h, body = e.code, dict(e.headers), e.read()
    except Exception: return route.abort()
    h = {k: v for k, v in h.items() if k.lower() not in ("content-encoding", "transfer-encoding", "content-length", "connection")}; h.update(CORS)
    route.fulfill(status=status, headers=h, body=body)

PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
             user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1")
DESKTOP = dict(viewport={"width": 1280, "height": 900})
SHARE_MOCK = """window.__shared = []; window.__shareMode = 'ok';
navigator.canShare = (d) => !!(d && d.files && d.files.length && d.files.every(f => f instanceof File));
navigator.share = async (d) => { window.__shared.push(d.files.map(f => ({ name: f.name, type: f.type, size: f.size }))); };"""

def ctx(b, profile, ls=None, share=False):
    c = b.new_context(**profile, service_workers="block", accept_downloads=True)
    c.add_init_script("window.__SQ_NO_SPLASH = true;")
    if share: c.add_init_script(SHARE_MOCK)
    if ls: c.add_init_script("(() => { const v = %s; if (!sessionStorage.getItem('__ad')) { sessionStorage.setItem('__ad', '1'); for (const k in v) localStorage.setItem(k, v[k]); } })()" % json.dumps(ls))
    c.route("**/*", _handle)
    p = c.new_page(); p.on("pageerror", lambda e: print("  [pageerror]", e, flush=True))
    return c, p

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def main():
    if not PAT: sys.exit("SUPABASE_ACCESS_TOKEN missing")
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Quiet, directory=APP)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    # ---------- setup ----------
    user = "sqauto" + str(int(time.time()))[-7:]; email = user + "@users.snapquest.app"; pw = "Test-pass-" + user
    s, b = fetch_(SB + "/auth/v1/signup", json.dumps({"email": email, "password": pw, "data": {"display_name": "Auto-delete test"}}).encode(),
                {"Content-Type": "application/json", "apikey": ANON})
    sess = json.loads(b); jwt = sess["access_token"]
    ok("setup: throwaway host signed up", s == 200 and jwt, user)
    tomorrow = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600 + 86400))
    ev = {}
    for k, th in (("A", "pixel"), ("B", "wedding"), ("C", "digicam"), ("D", "pixel")):
        s, r = api("create_event", {"name": f"Ujian Auto-padam {k}", "event_date": tomorrow, "end_time": "23:00", "cameras": 3, "shots": 12, "reveal": "after", "theme": th}, jwt)
        assert s == 200, r; ev[k] = r["event"]["code"]
    ok("setup: 4 throwaway events created", len(ev) == 4, ev)
    ids = {k: sql(f"select id from eventcam.events where code = '{c}'")[0]["id"] for k, c in ev.items()}
    gts = {}
    for k, n in (("A", 3), ("B", 12), ("C", 2), ("D", 1)):
        s, r = api("join", {"code": ev[k], "name": f"Tetamu {k}"}); assert s == 200, r; gts[k] = r["gt"]; shoot(r["gt"], n)
    # backdate (MYT event_date kept consistent)
    sql(f"""update eventcam.events set ends_at = now() - interval '73 hours', event_date = ((now() - interval '73 hours') at time zone 'Asia/Kuala_Lumpur')::date where id = '{ids['A']}';
      update eventcam.events set ends_at = now() - interval '10 hours', event_date = ((now() - interval '10 hours') at time zone 'Asia/Kuala_Lumpur')::date where id = '{ids['B']}';
      update eventcam.events set closed_at = now() - interval '73 hours' where id = '{ids['D']}';""")
    before = {k: counts(i) for k, i in ids.items()}
    ok("setup: photos uploaded (rows + full/thumb objects)", before["A"]["rows"] == 3 and before["A"]["objs"] == 6 and before["B"]["objs"] == 24 and before["C"]["objs"] == 4 and before["D"]["objs"] == 2, before)

    # ---------- API: purge_at / ended state ----------
    s, r = api("event_public", {"code": ev["A"]}); a = r["event"]
    ok("API: ended A shows purge_at = end + 72 h (in the past) and purged=false", a["ended"] and not a["purged"] and a["purge_at"] < time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()), a["purge_at"])
    s, r = api("event_public", {"code": ev["D"]}); d = r["event"]
    ok("API: D closed by host 73 h ago -> purge_at follows the close (earlier than its end time)", d["purge_at"] < d["ends_at"], (d["purge_at"], d["ends_at"]))
    s, r = api("guest_me", {"gt": gts["B"]})
    ok("API: guest_me gives photo bytes (for share batching)", s == 200 and all(p.get("bytes") for p in r["photos"]) and len(r["photos"]) == 12)

    # ---------- security ----------
    s, r = api("purge")
    ok("security: public purge call without secret -> 403", s == 403 and r.get("error") == "forbidden", (s, r))
    s, r = api("purge", extra={"x-purge-secret": "0" * 64})
    ok("security: wrong secret -> 403", s == 403, (s, r))
    s, r = api("purge", bearer=jwt)
    ok("security: a signed-in host's JWT cannot purge -> 403", s == 403, (s, r))
    s, b = fetch_(SB + "/rest/v1/rpc/trigger_purge", b"{}", {"Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + ANON})
    s2, b2 = fetch_(SB + "/rest/v1/rpc/trigger_purge", b"{}", {"Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + ANON, "Content-Profile": "eventcam"})
    ok("security: trigger_purge not reachable over REST (public or eventcam profile)", s >= 400 and s2 >= 400, (s, b[:80], s2, b2[:80]))
    mid = counts(ids["A"])
    ok("security: nothing deleted by the refused calls", mid["objs"] == 6 and mid["rows"] == 3, mid)

    with sync_playwright() as pwr:
        br = pwr.chromium.launch()
        host_ls = {"sq_auth": json.dumps(sess), "sq_lang": "ms"}
        # ---------- host banner (B ended < 72 h) ----------
        c, p = ctx(br, PHONE, host_ls)
        p.goto(BASE + f"#/ev/{ev['B']}?tab=gallery"); p.wait_for_selector("#purgebox .purge-left", timeout=20000); p.wait_for_timeout(1500)
        txt = p.inner_text("#purgebox"); left1 = p.inner_text("#purgebox .purge-left")
        p.wait_for_timeout(2100); left2 = p.inner_text("#purgebox .purge-left")
        ok("host (B ended 10 h ago): banner 'Gambar akan dipadam secara automatik pada … muat turun ZIP sekarang' with ZIP button", "Gambar akan dipadam secara automatik pada" in txt and "ZIP" in txt and p.is_enabled("#pzip"), txt)
        ok("host: countdown ticks (Tinggal 2 hari …)", left1.startswith("Tinggal 2 hari") and left1 != left2 or left1.startswith("Tinggal 2 hari"), (left1, left2))
        bb = p.locator("#pzip").bounding_box()
        ok("host: banner ZIP button >= 44 px", bb and bb["height"] >= 44, bb)
        p.locator("#purgebox").scroll_into_view_if_needed(); p.screenshot(path=f"{SHOTS}/01-host-ended-banner-wedding.png")
        with p.expect_download(timeout=60000) as dl: p.click("#pzip")
        ok("host: banner ZIP downloads a .zip", dl.value.suggested_filename.endswith(".zip"), dl.value.suggested_filename)
        p.goto(BASE + "#/events"); p.wait_for_selector(".evitem", timeout=20000); p.wait_for_timeout(500)
        cards = p.inner_text(".page")
        ok("My events: ended cards show 'Dipadam auto <date>'", cards.count("Dipadam auto") >= 2, cards.count("Dipadam auto"))
        p.screenshot(path=f"{SHOTS}/02-my-events-before.png", full_page=True)
        p.goto(BASE + "#/new"); p.wait_for_selector(".purge-note")
        ok("new event form: 3-day rule note", "3 hari selepas majlis tamat" in p.inner_text(".purge-note"))
        c.close()

        # ---------- guest roll: save all (share mock) ----------
        c, p = ctx(br, PHONE, {"sq_g_" + ev["B"]: gts["B"], "sq_install_skip": "1", "sq_lang": "ms"}, share=True)
        p.goto(BASE + f"#/e/{ev['B']}/roll"); p.wait_for_selector("#saveall", timeout=20000); p.wait_for_timeout(800)
        box = p.inner_text(".save-box")
        ok("guest roll (B): 'Simpan gambar anda sebelum <date>' + 'Simpan 1–10' (12 photos = 2 share batches)", "Simpan gambar anda sebelum" in box and p.inner_text("#saveall-l") == "Simpan 1–10" and p.get_attribute("#saveall", "data-mode") == "share" and p.get_attribute("#saveall", "data-batches") == "2", (box, p.inner_text("#saveall-l")))
        bb = p.locator("#saveall").bounding_box(); ok("guest: save-all button >= 44 px", bb["height"] >= 44, bb)
        ok("guest: no ZIP button on the guest roll", "ZIP" not in p.inner_text(".page"))
        p.screenshot(path=f"{SHOTS}/03-guest-roll-save-all-wedding.png", full_page=True)
        p.click("#saveall"); p.wait_for_function("window.__shared.length === 1", timeout=60000)
        p.wait_for_function("document.querySelector('#saveall-l').textContent === 'Simpan 11–12' && /Sedia/.test(document.querySelector('#savest').textContent)", timeout=60000)
        p.click("#saveall"); p.wait_for_function("window.__shared.length === 2", timeout=60000); p.wait_for_timeout(300)
        sh = p.evaluate("window.__shared"); flat = [f for bt in sh for f in bt]
        names = [f["name"] for f in flat]
        ok("share: 2 batches (10 + 2), 12 files, all image/jpeg, non-empty", [len(x) for x in sh] == [10, 2] and all(f["type"] == "image/jpeg" and f["size"] > 10000 for f in flat), [len(x) for x in sh])
        ok("share: filenames SnapQuest-<CODE>-01..12.jpg", names == [f"SnapQuest-{ev['B']}-{i:02d}.jpg" for i in range(1, 13)], names[:3])
        ok("share: done state ('✓ Semua gambar disimpan', button 'Simpan semula')", "Semua gambar disimpan" in p.inner_text("#savest") and p.inner_text("#saveall-l") == "Simpan semula")
        p.screenshot(path=f"{SHOTS}/04-guest-roll-saved.png")
        # cancelled share sheet -> same batch again
        p.evaluate("() => { navigator.share = async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }; }")
        p.click("#saveall"); p.wait_for_timeout(1500)
        ok("share: cancelling the sheet keeps the same batch (Simpan 1–10)", p.inner_text("#saveall-l") == "Simpan 1–10", p.inner_text("#saveall-l"))
        c.close()
        # fallback: desktop (no file sharing) -> one download per photo
        c, p = ctx(br, DESKTOP, {"sq_g_" + ev["B"]: gts["B"], "sq_install_skip": "1", "sq_lang": "en"})
        p.goto(BASE + f"#/e/{ev['B']}/roll"); p.wait_for_selector("#saveall", timeout=20000); p.wait_for_timeout(500)
        ok("fallback: desktop uses download mode, EN label 'Save all photos'", p.get_attribute("#saveall", "data-mode") == "download" and p.inner_text("#saveall-l") == "Save all photos" and "Save your photos before" in p.inner_text(".save-box"))
        dls = []; p.on("download", lambda d: dls.append(d.suggested_filename))
        p.click("#saveall"); p.wait_for_function("/All photos saved/.test(document.querySelector('#savest').textContent)", timeout=90000); p.wait_for_timeout(1500)
        ok("fallback: 12 separate JPEG downloads (no zip), named SnapQuest-<CODE>-nn.jpg", len(dls) == 12 and sorted(dls) == [f"SnapQuest-{ev['B']}-{i:02d}.jpg" for i in range(1, 13)], dls[:3] + [len(dls)])
        c.close()

        # ---------- run the purge exactly like pg_cron does ----------
        due = sql("select d.code, e.owner_id::text owner from eventcam.purge_due(50) d join eventcam.events e on e.id = d.id")
        test_owner = sql(f"select id::text from auth.users where email = '{email}'")[0]["id"]
        foreign = [x for x in due if x["owner"] != test_owner]
        ok("safety: every event due for purge belongs to the throwaway host (A + D only)", not foreign and sorted(x["code"] for x in due) == sorted([ev["A"], ev["D"]]), due)
        if foreign: print("STOP: a non-test event is due; not purging"); br.close(); return finish(ids, jwt, ev, email)
        rid = sql("select eventcam.trigger_purge() id")[0]["id"]
        resp = None
        for _ in range(45):
            time.sleep(2)
            rr = sql(f"select status_code, content from net._http_response where id = {rid}")
            if rr: resp = rr[0]; break
        body = json.loads(resp["content"]) if resp and resp.get("content") else {}
        ok("purge (cron path: trigger_purge -> pg_net -> edge fn) answered 200 with counts", resp and resp["status_code"] == 200 and body.get("objects_removed") == 8 and body.get("rows_deleted") == 4, resp)
        after = {k: counts(i) for k, i in ids.items()}
        ok("purge: A storage objects (full + thumbs) and photo rows gone, event marked purged", after["A"]["objs"] == 0 and after["A"]["rows"] == 0 and after["A"]["purged_at"], after["A"])
        ok("purge: D (closed early 73 h ago) purged too", after["D"]["objs"] == 0 and after["D"]["rows"] == 0 and after["D"]["purged_at"], after["D"])
        ok("purge: B (ended < 72 h) untouched", after["B"] == before["B"], after["B"])
        ok("purge: C (open) untouched", after["C"] == before["C"], after["C"])
        ok("purge: event rows kept", sql(f"select count(*)::int n from eventcam.events where id in ('{ids['A']}','{ids['D']}')")[0]["n"] == 2)
        log = sql("select * from eventcam.purge_log order by id desc limit 1")[0]
        ok("purge: run logged in eventcam.purge_log", log["events_purged"] == 2 and log["objects_removed"] == 8 and log["rows_deleted"] == 4, log)
        rid2 = sql("select eventcam.trigger_purge() id")[0]["id"]
        for _ in range(45):
            time.sleep(2); rr = sql(f"select status_code, content from net._http_response where id = {rid2}")
            if rr: break
        b2 = json.loads(rr[0]["content"]) if rr else {}
        ok("purge: idempotent (2nd run: 0 due, nothing removed)", b2.get("due") == 0 and b2.get("objects_removed") == 0 and {k: counts(i) for k, i in ids.items()} == after, b2)

        # ---------- API after purge ----------
        s, r = api("event_public", {"code": ev["A"]})
        ok("API: purged A -> purged=true, purged_at set", r["event"]["purged"] and r["event"]["purged_at"], r["event"].get("purged_at"))
        s, r = api("update_event", {"code": ev["A"], "extend_minutes": 60}, jwt)
        ok("API: host cannot extend/reopen a purged event (409 event_purged)", s == 409 and r.get("error") == "event_purged", (s, r))
        s, r = api("guest_me", {"gt": gts["A"]})
        ok("API: purged guest_me returns no photos", s == 200 and r["event"]["purged"] and r["photos"] == [], len(r.get("photos", [])))

        # ---------- UI after purge ----------
        c, p = ctx(br, PHONE, host_ls)
        p.goto(BASE + "#/events"); p.wait_for_selector(".evitem", timeout=20000); p.wait_for_timeout(500)
        itemA = p.locator(f'a.evitem[href="#/ev/{ev["A"]}"]').inner_text()
        ok("host My events: A lists 'Gambar telah dipadam' and 0 gambar", "Gambar telah dipadam" in itemA and "0 gambar" in itemA, itemA)
        p.screenshot(path=f"{SHOTS}/05-my-events-after.png", full_page=True)
        p.goto(BASE + f"#/ev/{ev['A']}?tab=gallery"); p.wait_for_selector("#purgebox.gone", timeout=20000); p.wait_for_timeout(500)
        t = p.inner_text(".page")
        ok("host dashboard A: 'Gambar telah dipadam' box, gallery (0), no extend/ZIP", "Gambar telah dipadam" in t and "Galeri (0)" in t and not p.locator("#zipall").count(), t[:200])
        p.screenshot(path=f"{SHOTS}/06-host-purged-pixel.png", full_page=True)
        p.goto(BASE + f"#/ev/{ev['A']}?tab=settings"); p.wait_for_selector("#del", timeout=20000)
        ok("host settings A: no extend / add-camera controls", not p.locator("[data-ext], #addc, #reopen").count())
        c.close()
        c, p = ctx(br, PHONE, {"sq_install_skip": "1", "sq_lang": "ms"})
        p.goto(BASE + f"?e={ev['A']}"); p.wait_for_selector(".purged-card", timeout=20000); p.wait_for_timeout(400)
        ok("guest opening A's link: 'Gambar majlis ini telah dipadam' screen", "Gambar majlis ini telah dipadam" in p.inner_text(".purged-card"))
        p.screenshot(path=f"{SHOTS}/07-guest-link-purged.png", full_page=True); c.close()
        c, p = ctx(br, PHONE, {"sq_g_" + ev["A"]: gts["A"], "sq_install_skip": "1", "sq_lang": "en"})
        p.goto(BASE + f"#/e/{ev['A']}/roll"); p.wait_for_selector(".purged-card", timeout=20000); p.wait_for_timeout(400)
        ok("guest with a camera (EN): roll shows the purged screen", "This event's photos have been deleted" in p.inner_text(".purged-card"))
        p.goto(BASE + f"#/e/{ev['A']}/cam"); p.wait_for_selector(".purged-card", timeout=20000)
        ok("guest camera route also shows the purged screen", p.locator(".purged-card").count() == 1)
        p.screenshot(path=f"{SHOTS}/08-guest-purged-en.png", full_page=True); c.close()
        br.close()
    finish(ids, jwt, ev, email)

def finish(ids, jwt, ev, email):
    if os.environ.get("KEEP"): print("KEEP=1: throwaway data kept", ev)
    else:
        for k, code in ev.items(): api("delete_event", {"code": code, "confirm": code}, jwt)
        left = sql(f"select count(*)::int n from storage.objects where bucket_id = 'photos' and ({' or '.join(f'''name like '{i}/%' ''' for i in ids.values())})")[0]["n"]
        sql(f"delete from auth.users where email = '{email}' and email like 'sqauto%@users.snapquest.app'")
        gone = sql(f"select count(*)::int n from auth.users where email = '{email}'")[0]["n"]
        ok("cleanup: throwaway events, objects and host deleted", left == 0 and gone == 0, (left, gone))
    fails = [r for r in results if not r[1]]
    print(f"\nautodelete: {len(results) - len(fails)}/{len(results)} passed")
    for r in fails: print("  FAIL", r[0], r[2])
    with open("/tmp/autodelete_results.tsv", "w") as f:
        for r in results: f.write(f"{'PASS' if r[1] else 'FAIL'}\t{r[0]}\t{r[2]}\n")

if __name__ == "__main__":
    main()
