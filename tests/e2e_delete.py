"""SnapQuest v1.0.12 e2e: host deletes photos (single from the viewer + bulk select mode), refund rules, security.
Runs against the LIVE API with throwaway sqtestdel*/sqotherdel* users only; the app itself is served locally (or BASE).
Phases (run in order, state in /tmp/sqdel_state.json):
  setup    - throwaway host + other host, live event L (2 guests, real uploads), ended event E (1 guest)
  live     - host deletes 1 in the viewer (refund note, shot refunded, storage gone, guest camera counter + roll),
             guest re-shoots the refunded shot, bulk delete via select mode + per-guest "select all"
  ended    - deletion after the event ended: no refund note, no refund; shots_used never below 0
  security - other host 404, guest token / anon 401, foreign / bad photo ids, my_events count
  cleanup  - delete the throwaway events (storage) + auth users
python3 e2e_delete.py <phase> [base_url]
"""
import io, json, os, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright

PHASE = sys.argv[1]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8080/"
SHOTS = "/workspace/projects/82f40e21-1daf-40b7-b2c3-afec0bd07420/screenshots/host-delete"
REF = "luyyfrhhjiczvugkjblq"
SB = f"https://{REF}.supabase.co"
API = SB + "/functions/v1/api"
ANON = open(os.path.join(os.path.dirname(__file__), "../js/config.js")).read().split('SUPABASE_ANON_KEY = "')[1].split('"')[0]
STATE = "/tmp/sqdel_state.json"
st = json.load(open(STATE)) if os.path.exists(STATE) and PHASE != "setup" else {}
os.makedirs(SHOTS, exist_ok=True)
results = []

def ok(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (" — " + str(detail) if detail else ""), flush=True)

def api(action, body=None, bearer=None):
    data = json.dumps({"action": action, **(body or {})}).encode()
    req = urllib.request.Request(API, data=data, headers={"Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + (bearer or ANON)})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def mgmt_sql(q):
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}/database/query", data=json.dumps({"query": q}).encode(),
                                 headers={"Authorization": "Bearer " + os.environ["SUPABASE_ACCESS_TOKEN"], "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r: return json.loads(r.read())

def signup(email, pw):
    req = urllib.request.Request(SB + "/auth/v1/signup", data=json.dumps({"email": email, "password": pw}).encode(),
                                 headers={"apikey": ANON, "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r: return json.loads(r.read())

def login(email, pw):
    req = urllib.request.Request(SB + "/auth/v1/token?grant_type=password", data=json.dumps({"email": email, "password": pw}).encode(),
                                 headers={"apikey": ANON, "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r: return json.loads(r.read())

def jpeg(seed):
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (640, 480), ((seed * 53) % 255, (seed * 97) % 255, (seed * 31) % 255))
    ImageDraw.Draw(im).text((20, 20), f"sqtestdel {seed}", fill=(255, 255, 255))
    b = io.BytesIO(); im.save(b, "JPEG", quality=70); return b.getvalue()

def put_signed(u, data):
    req = urllib.request.Request(f"{SB}/storage/v1/object/upload/sign/photos/{u['path']}?token={u['token']}", data=data,
                                 headers={"Content-Type": "image/jpeg", "x-upsert": "true", "apikey": ANON}, method="PUT")
    with urllib.request.urlopen(req, timeout=60) as r: return r.status

def guest_upload(gt, seed):
    s, r = api("shot_start", {"gt": gt, "filter": "dazz"}); assert s == 200, (s, r)
    put_signed(r["upload"]["full"], jpeg(seed)); put_signed(r["upload"]["thumb"], jpeg(seed + 100))
    s2, r2 = api("shot_done", {"gt": gt, "photo_id": r["photo_id"]}); assert s2 == 200, (s2, r2)
    return r["photo_id"]

def objects_for(ids):
    if not ids: return []
    q = "select o.name from storage.objects o where o.bucket_id='photos' and o.name in (%s)" % ",".join("'" + p.replace("'", "") + "'" for p in ids)
    return [x["name"] for x in mgmt_sql(q)]

def photo_paths(ids):
    q = "select id::text, path, thumb_path from eventcam.photos where id in (%s)" % ",".join("'" + i + "'" for i in ids)
    return {r["id"]: [r["path"], r["thumb_path"]] for r in mgmt_sql(q)}

def shots_used(gid):
    return mgmt_sql(f"select shots_used from eventcam.guests where id = '{gid}'")[0]["shots_used"]

def save(): json.dump(st, open(STATE, "w"), indent=1)

# ---- browser plumbing (sandbox Chromium has no direct internet: route through Python) ----
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*"}
def _handle(route):
    req = route.request
    if req.url.startswith(("http://localhost", "http://127.0.0.1", "data:", "blob:")): return route.continue_()
    if req.method == "OPTIONS": return route.fulfill(status=204, headers=CORS, body="")
    hdrs = {k: v for k, v in req.headers.items() if k.lower() not in ("host", "origin", "referer", "accept-encoding", "content-length") and not k.startswith(":")}
    r2 = urllib.request.Request(req.url, data=req.post_data_buffer, headers=hdrs, method=req.method)
    try:
        with urllib.request.urlopen(r2, timeout=60) as r: status, h, body = r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e: status, h, body = e.code, dict(e.headers), e.read()
    except Exception: return route.abort()
    h = {k: v for k, v in h.items() if k.lower() not in ("content-encoding", "transfer-encoding", "content-length", "connection")}
    h.update(CORS); route.fulfill(status=status, headers=h, body=body)

PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
             user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
DESKTOP = dict(viewport={"width": 1280, "height": 900})

def ctx(b, profile=PHONE, local=None):
    c = b.new_context(**profile, service_workers="block")
    c.route("**/*", _handle)
    pg = c.new_page()
    pg.on("pageerror", lambda e: print("  [pageerror]", e, flush=True))
    if local:
        pg.goto(BASE + "favicon-none.html")
        pg.evaluate("(kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }", local)
    return c, pg

def host_ctx(b, profile=PHONE):
    sess = login(st["host_email"], st["host_pw"])
    return ctx(b, profile, {"sq_auth": json.dumps(sess), "sq_lang": "ms"})

def shot(pg, name): pg.screenshot(path=f"{SHOTS}/{name}.png")

ARGS = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]
tomorrow = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600 + 86400))

with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)

    if PHASE == "setup":
        ts = str(int(time.time()))[-7:]
        st["host_email"], st["host_pw"] = f"sqtestdel{ts}@users.snapquest.app", "Del-pass-" + ts
        st["other_email"], st["other_pw"] = f"sqotherdel{ts}@users.snapquest.app", "Oth-pass-" + ts
        signup(st["host_email"], st["host_pw"]); signup(st["other_email"], st["other_pw"])
        jwt = login(st["host_email"], st["host_pw"])["access_token"]
        s, r = api("create_event", {"name": "Ujian Padam Gambar", "event_date": tomorrow, "end_time": "23:00", "cameras": 3, "shots": 4}, jwt)
        st["L"] = r["event"]["code"]
        s2, r2 = api("create_event", {"name": "Ujian Padam Tamat", "event_date": tomorrow, "end_time": "23:00", "cameras": 2, "shots": 3, "reveal": "instant"}, jwt)
        st["E"] = r2["event"]["code"]
        ok("setup: throwaway host + 2 events", s == 200 and s2 == 200, (st["L"], st["E"]))
        st["gtA"] = api("join", {"code": st["L"], "name": "Aina"})[1]["gt"]
        st["gtB"] = api("join", {"code": st["L"], "name": "Ben"})[1]["gt"]
        st["gtC"] = api("join", {"code": st["E"], "name": "Cara"})[1]["gt"]
        st["A"] = [guest_upload(st["gtA"], i) for i in range(4)]
        st["B"] = [guest_upload(st["gtB"], 10 + i) for i in range(2)]
        st["C"] = [guest_upload(st["gtC"], 20 + i) for i in range(2)]
        s, r = api("host_event", {"code": st["L"]}, jwt)
        ok("setup: live event has 6 uploaded photos (A 4 = film used up, B 2)", r["stats"]["photos"] == 6 and api("guest_me", {"gt": st["gtA"]})[1]["guest"]["shots_left"] == 0, r["stats"])
        st["gidA"] = next(g["id"] for g in r["guests"] if g["name"] == "Aina"); st["gidB"] = next(g["id"] for g in r["guests"] if g["name"] == "Ben")
        st["gidC"] = api("host_event", {"code": st["E"]}, jwt)[1]["guests"][0]["id"]
        save()

    elif PHASE == "live":
        L = st["L"]
        # guest A's camera, film used up
        gc, gpg = ctx(b, PHONE, {"sq_g_" + L: st["gtA"], "sq_lang": "ms"})
        gpg.goto(BASE + f"#/e/{L}/cam"); gpg.wait_for_selector("#cnt"); gpg.wait_for_timeout(1500)
        ok("guest A camera before: 00 shots left, shutter disabled", gpg.inner_text("#cnt") == "00" and gpg.is_disabled("#shoot"), gpg.inner_text("#cnt"))
        # host: single delete from the full-size viewer
        hc, pg = host_ctx(b)
        pg.goto(BASE + f"#/ev/{L}?tab=gallery"); pg.wait_for_selector(".thumb img", timeout=20000)
        pg.evaluate("window.__noReload = 1")
        ok("host gallery shows 6 photos, tab says (6)", pg.locator(".thumb").count() == 6 and "(6)" in pg.inner_text('[data-tab="gallery"]'))
        first = st["A"][0]; paths1 = photo_paths([first])[first]
        ok("storage has full + thumb of A#1 before delete", len(objects_for(paths1)) == 2, paths1)
        pg.click(f'.thumb[data-pid="{first}"]'); pg.wait_for_selector(".modal #vdel")
        ok("viewer has a delete button (>= 44px)", pg.evaluate("(() => { const r = document.querySelector('#vdel').getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })()"))
        pg.click("#vdel"); pg.wait_for_selector(".dialog .dlg-msg")
        ok("confirm dialog (live event): 'Padam 1 gambar? Tidak boleh dibatalkan.' + refund note",
           pg.inner_text(".dialog .dlg-msg") == "Padam 1 gambar? Tidak boleh dibatalkan." and pg.inner_text(".dialog .dlg-note") == "Shot dikembalikan kepada tetamu.", pg.inner_text(".dialog"))
        pg.wait_for_timeout(300); shot(pg, "03-viewer-confirm-live")
        pg.click(".dialog [data-v='1']")
        pg.wait_for_function("document.querySelectorAll('.thumb').length === 5", timeout=20000)
        ok("deleted photo leaves the grid without a reload; viewer moves on; counts updated",
           pg.evaluate("window.__noReload === 1") and pg.locator(".modal").count() == 1 and "(5)" in pg.inner_text('[data-tab="gallery"]')
           and pg.locator(f'.thumb[data-pid="{first}"]').count() == 0 and pg.locator(".stats .stat b").nth(1).inner_text() == "5",
           (pg.inner_text('[data-tab="gallery"]'), pg.locator(".stats .stat b").nth(1).inner_text()))
        pg.click("#vx")
        s, r = api("host_event", {"code": L}, login(st["host_email"], st["host_pw"])["access_token"])
        ok("server: photo row gone (5 left), A's shot refunded (shots_used 4 -> 3)", r["stats"]["photos"] == 5 and shots_used(st["gidA"]) == 3, (r["stats"], shots_used(st["gidA"])))
        ok("storage: full + thumb objects of the deleted photo are gone", objects_for(paths1) == [], objects_for(paths1))
        s, me = api("guest_me", {"gt": st["gtA"]})
        ok("guest A's roll (API) no longer has it; shots_left 1", first not in [x["id"] for x in me["photos"]] and len(me["photos"]) == 3 and me["guest"]["shots_left"] == 1)
        # guest camera picks up the refund on its next sync, and the refunded shot can be taken (seq = max + 1, no clash)
        gpg.evaluate("window.__sqResync()"); gpg.wait_for_function("document.querySelector('#cnt').textContent === '01'", timeout=15000)
        ok("guest camera counter shows the refunded shot (01) and the shutter is enabled again", not gpg.is_disabled("#shoot"))
        gpg.wait_for_function("document.querySelector('#vid') && document.querySelector('#vid').videoWidth > 0", timeout=15000)
        gpg.click("#shoot"); gpg.wait_for_function("document.querySelector('#cnt').textContent === '00'", timeout=20000)
        t0 = time.time()
        while time.time() - t0 < 40:
            s, me = api("guest_me", {"gt": st["gtA"]})
            if len([x for x in me["photos"] if x["status"] == "done"]) == 4: break
            gpg.wait_for_timeout(1500)  # (not time.sleep: the sync API only serves the page's routed requests while it waits)
        seqs = sorted(x["seq"] for x in me["photos"])
        ok("guest re-shoots the refunded shot: uploaded with a new seq (2,3,4,5), film used up again", seqs == [2, 3, 4, 5] and me["guest"]["shots_left"] == 0, (seqs, me["guest"]))
        st["A_new"] = next(x["id"] for x in me["photos"] if x["seq"] == 5)
        # guest roll UI: only own remaining photos (after-mode -> developing tiles)
        gpg.goto(BASE + f"#/e/{L}/roll"); gpg.wait_for_selector(".recov")
        ok("guest A roll page shows 4 tiles (deleted one gone)", gpg.locator(".thumb.dev").count() == 4, gpg.locator(".thumb.dev").count())
        # bulk: select mode, Ben's "select all" + one of Aina's
        pg.click("#rf"); pg.wait_for_function("document.querySelectorAll('.thumb').length === 6", timeout=20000)
        pg.click("#selon"); pg.wait_for_selector(".selbar")
        ok("select mode: bar with hint, Delete disabled, checkboxes on thumbs, ZIP hidden", pg.is_disabled("#seldel") and pg.locator(".thumb .ck").count() == 6 and pg.locator("#zipall").count() == 0)
        pg.click(f'[data-selg="{st["gidB"]}"]')
        a_del = st["A"][1]
        pg.click(f'.thumb[data-pid="{a_del}"]')
        ok("per-guest select all + single tap: 3 selected, 'Padam (3)', guest button says Nyahpilih",
           pg.inner_text("#seln") == "3 dipilih" and "Padam (3)" in pg.inner_text("#seldel") and pg.inner_text(f'[data-selg="{st["gidB"]}"]') == "Nyahpilih" and pg.locator(".thumb.on").count() == 3)
        pg.click(f'.thumb[data-pid="{a_del}"]'); pg.click(f'.thumb[data-pid="{a_del}"]')
        ok("tapping a selected photo deselects it (toggle)", pg.locator(".thumb.on").count() == 3)
        shot(pg, "01-select-mode-phone")
        bulk = st["B"] + [a_del]; pathsB = sum(photo_paths(bulk).values(), [])
        pg.click("#seldel"); pg.wait_for_selector(".dialog .dlg-msg")
        ok("bulk confirm: 'Padam 3 gambar? Tidak boleh dibatalkan.' + refund note", pg.inner_text(".dialog .dlg-msg") == "Padam 3 gambar? Tidak boleh dibatalkan." and pg.locator(".dialog .dlg-note").count() == 1)
        pg.wait_for_timeout(300); shot(pg, "02-bulk-confirm-live")
        pg.click(".dialog [data-v='1']")
        pg.wait_for_function("document.querySelectorAll('.thumb').length === 3", timeout=20000)
        ok("bulk delete: grid shows 3 left without reload, Ben's section gone, tab (3), selection cleared",
           pg.evaluate("window.__noReload === 1") and "(3)" in pg.inner_text('[data-tab="gallery"]') and pg.locator(".guest-h b", has_text="Ben").count() == 0 and pg.inner_text("#seln") == "Ketik gambar untuk pilih.")
        ok("bulk: storage objects (6 = 3 photos x full + thumb) gone", objects_for(pathsB) == [] and len(pathsB) == 6, objects_for(pathsB))
        ok("bulk: refunds while live (Ben 2 -> 0, Aina 4 -> 3)", shots_used(st["gidB"]) == 0 and shots_used(st["gidA"]) == 3, (shots_used(st["gidB"]), shots_used(st["gidA"])))
        s, me = api("guest_me", {"gt": st["gtB"]})
        ok("guest B's roll is empty and B has all 4 shots back", me["photos"] == [] and me["guest"]["shots_left"] == 4)
        pg.click("#selx"); pg.wait_for_selector("#zipall")
        with pg.expect_download(timeout=60000) as dl: pg.click("#zipall")
        zp = "/tmp/sqdel.zip"; dl.value.save_as(zp)
        import zipfile
        names = [n for n in zipfile.ZipFile(zp).namelist() if not n.endswith("/")]
        ok("ZIP after delete has only the 3 remaining photos", len(names) == 3 and all(n.startswith("Aina/") for n in names), names)
        hc.close()
        # desktop select mode screenshot
        dc, dpg = host_ctx(b, DESKTOP)
        dpg.goto(BASE + f"#/ev/{L}?tab=gallery"); dpg.wait_for_selector(".thumb img", timeout=20000)
        dpg.wait_for_function("[...document.querySelectorAll('.thumb img')].every(i => i.complete && i.naturalWidth > 0)", timeout=20000)
        dpg.click("#selon"); dpg.click(".thumb >> nth=0"); dpg.wait_for_timeout(200); shot(dpg, "04-select-mode-desktop")
        dc.close(); gc.close(); save()

    elif PHASE == "ended":
        E = st["E"]; jwt = login(st["host_email"], st["host_pw"])["access_token"]
        s, r = api("update_event", {"code": E, "close": True}, jwt)
        ok("event E closed (ended)", s == 200 and r["event"]["ended"])
        hc, pg = host_ctx(b)
        pg.goto(BASE + f"#/ev/{E}?tab=gallery"); pg.wait_for_selector(".thumb img", timeout=20000)
        pg.click(".thumb >> nth=0"); pg.wait_for_selector("#vdel"); pg.click("#vdel"); pg.wait_for_selector(".dialog .dlg-msg")
        ok("confirm dialog after the event ended: no refund note", pg.locator(".dialog .dlg-note").count() == 0, pg.inner_text(".dialog"))
        pg.wait_for_timeout(300); shot(pg, "05-confirm-ended-no-refund")
        # cancel keeps the photo
        pg.click(".dialog [data-v='0']"); pg.wait_for_timeout(400)
        ok("Batal keeps the photo", pg.locator(".modal").count() == 1 and api("host_event", {"code": E}, jwt)[1]["stats"]["photos"] == 2)
        pg.click("#vdel"); pg.click(".dialog [data-v='1']")
        pg.wait_for_function("document.querySelectorAll('.thumb').length === 1", timeout=20000)
        ok("ended event: photo deleted, guest's shots_used unchanged (2, no refund)", shots_used(st["gidC"]) == 2, shots_used(st["gidC"]))
        s, me = api("guest_me", {"gt": st["gtC"]})
        ok("ended event: guest C's roll shows 1 photo", len(me["photos"]) == 1)
        hc.close()
        # API response flags + never below 0 (live event L: force Aina's shots_used to 0, delete one of her photos)
        mgmt_sql(f"update eventcam.guests set shots_used = 0 where id = '{st['gidA']}'")
        s, r = api("delete_photos", {"code": st["L"], "photo_ids": [st["A_new"]]}, jwt)
        ok("refund never takes shots_used below 0", s == 200 and r["deleted"] == 1 and r["refund"] is True and r["refunded"] == 0 and shots_used(st["gidA"]) == 0, (r, shots_used(st["gidA"])))
        s, r = api("delete_photos", {"code": E, "photo_ids": [me["photos"][0]["id"]]}, jwt)
        ok("API after end: refund false, refunded 0", s == 200 and r["deleted"] == 1 and r["refund"] is False and r["refunded"] == 0 and shots_used(st["gidC"]) == 2, r)
        save()

    elif PHASE == "security":
        L, E = st["L"], st["E"]; jwt = login(st["host_email"], st["host_pw"])["access_token"]; jwt2 = login(st["other_email"], st["other_pw"])["access_token"]
        s, r = api("host_event", {"code": L}, jwt); target = r["guests"][0]["photos"][0]["id"] if r["guests"][0]["photos"] else None
        target = target or next(p["id"] for g in r["guests"] for p in g["photos"])
        before = r["stats"]["photos"]
        s1, r1 = api("delete_photos", {"code": L, "photo_ids": [target]}, jwt2)
        s2, r2 = api("delete_photos", {"code": L, "photo_ids": [target]}, st["gtA"])
        s2b, r2b = api("delete_photos", {"code": L, "photo_ids": [target], "gt": st["gtA"]})
        s3, r3 = api("delete_photos", {"code": L, "photo_ids": [target]})
        after = api("host_event", {"code": L}, jwt)[1]["stats"]["photos"]
        ok("other host 404, guest token 401 (as bearer or gt), anon 401; photo still there", (s1, s2, s2b, s3) == (404, 401, 401, 401) and after == before, (s1, s2, s2b, s3, r1, before, after))
        # other host's own event cannot be used to reach this photo
        s, r = api("create_event", {"name": "Lain", "event_date": tomorrow, "end_time": "23:00", "cameras": 1}, jwt2)
        st["X"] = r["event"]["code"]; save()
        s4, r4 = api("delete_photos", {"code": st["X"], "photo_ids": [target]}, jwt2)
        ok("other host via their own event: deleted 0, photo kept", s4 == 200 and r4["deleted"] == 0 and api("host_event", {"code": L}, jwt)[1]["stats"]["photos"] == before, r4)
        # host's own photo id sent with the host's OTHER event code: not deleted
        s5, r5 = api("delete_photos", {"code": E, "photo_ids": [target]}, jwt)
        ok("photo id from another event of the same host: deleted 0", s5 == 200 and r5["deleted"] == 0, r5)
        bad = [api("delete_photos", {"code": L, "photo_ids": v}, jwt)[0] for v in ([], ["x"], "abc", ["'; drop table x;--"], [target] * 1 + ["0" * 36], None)]
        big = api("delete_photos", {"code": L, "photo_ids": ["00000000-0000-4000-8000-%012d" % i for i in range(201)]}, jwt)[0]
        ok("bad photo id lists rejected 400 (empty, non-uuid, string, >200)", all(x == 400 for x in bad) and big == 400, (bad, big))
        s, r = api("my_events", {}, jwt)
        counts = {e["code"]: e["photos"] for e in r["events"]}
        hostcount = api("host_event", {"code": L}, jwt)[1]["stats"]["photos"]
        ok("My events photo counts follow deletes (L matches gallery, E = 0)", counts.get(L) == hostcount and counts.get(E) == 0, counts)
        hc, pg = host_ctx(b)
        pg.goto(BASE + "#/events"); pg.wait_for_selector(".evitem")
        txt = pg.inner_text(f'.evitem:has-text("Ujian Padam Tamat")')
        ok("My events UI shows 0 photos for the ended event", "0 gambar" in txt, txt)
        hc.close()

    elif PHASE == "cleanup":
        jwt = login(st["host_email"], st["host_pw"])["access_token"] if st.get("host_email") else None
        for c in (st.get("L"), st.get("E")):
            if c: print(" delete", c, api("delete_event", {"code": c, "confirm": c}, jwt))
        if st.get("X"):
            jwt2 = login(st["other_email"], st["other_pw"])["access_token"]
            print(" delete", st["X"], api("delete_event", {"code": st["X"], "confirm": st["X"]}, jwt2))
        # sweep leftovers of interrupted runs (password is derived from the email's timestamp)
        for u in mgmt_sql("select email from auth.users where email like 'sqtestdel%@users.snapquest.app' or email like 'sqotherdel%@users.snapquest.app'"):
            em = u["email"]; ts = em.split("@")[0].replace("sqtestdel", "").replace("sqotherdel", "")
            try: tok = login(em, ("Del-pass-" if em.startswith("sqtestdel") else "Oth-pass-") + ts)["access_token"]
            except Exception as e: print(" sweep login failed", em, e); continue
            for ev in api("my_events", {}, tok)[1].get("events", []):
                print(" sweep delete", ev["code"], api("delete_event", {"code": ev["code"], "confirm": ev["code"]}, tok))
            st.setdefault("sweep", []).append(em)
        emails = [st["host_email"], st["other_email"]] + st.get("sweep", [])
        emails = [e for e in emails if e]
        assert all(e.startswith(("sqtestdel", "sqotherdel")) for e in emails)
        if emails: mgmt_sql("delete from auth.users where email in (%s)" % ",".join("'" + e + "'" for e in emails))
        left = mgmt_sql("select e.code, (select count(*) from storage.objects o where o.name like e.id||'/%') objs, (select count(*) from eventcam.photos p where p.event_id=e.id) n from eventcam.events e")
        users = mgmt_sql("select email from auth.users order by created_at")
        ok("cleanup: only Hale's UE3PU6 left (5 photos, 10 objects); throwaway users gone",
           left == [{"code": "UE3PU6", "objs": 10, "n": 5}] and not any(u["email"].startswith(("sqtest", "sqother")) for u in users), (left, [u["email"] for u in users]))

    b.close()

fails = [r for r in results if not r[1]]
print(f"\n{PHASE}: {len(results) - len(fails)}/{len(results)} passed")
with open("/tmp/sqdel_results.tsv", "a") as f:
    for r in results: f.write(f"{PHASE}\t{'PASS' if r[1] else 'FAIL'}\t{r[0]}\t{r[2]}\n")
