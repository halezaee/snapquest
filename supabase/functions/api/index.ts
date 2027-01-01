// SnapQuest API (Supabase Edge Function "api", verify_jwt = false; auth is checked here).
// Host actions: require a Supabase Auth access token (Authorization: Bearer <jwt>) and
//               ownership of the event (events.owner_id = user.id).
// Guest actions: require a guest session token (body.gt), stored hashed in the DB.
import postgres from "npm:postgres@3.4.5";
import { createClient } from "npm:@supabase/supabase-js@2";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const BUCKET = "photos";
const URL_TTL = 3600; // signed view URLs live 1 hour
const MAX_BYTES = 4 * 1024 * 1024;
const CODE_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
class HttpErr extends Error { constructor(public status: number, public code: string) { super(code); } }
const fail = (status: number, code: string) => { throw new HttpErr(status, code); };
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

function randCode(n: number) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => CODE_ALPHA[x % 32]).join("");
}
function randToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]!));
}
async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}
const GUEST_NAME_MAX = 20; // v1.0.24 (Hale): guest names max 20 characters
const EVENT_NAME_MAX = 60; // v1.0.24 (Hale): event names max 60 characters (older longer names are kept)
const uLen = (s: string) => Array.from(s).length; // Unicode characters, not bytes / UTF-16 units
const clean = (s: unknown, max: number) =>
  String(s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
// event-name stamp colours (v1.0.11): "#rrggbb" only, stored lower-case; null in the DB = the defaults below
const STAMP_BG = "#ffffff", STAMP_FG = "#111111";
function stampColor(v: unknown) {
  if (v === undefined || v === null || v === "") return undefined;
  const s = String(v).trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(s)) fail(400, "bad_color");
  return s;
}
// event theme (v1.0.13; "wedding" v1.0.19): chosen by the host per event; guests of that event see it
const THEMES = ["pixel", "digicam", "wedding", "polaroid"], DEFAULT_THEME = "pixel"; // "polaroid" v1.0.25
function themeVal(v: unknown) {
  if (v === undefined || v === null || v === "") return undefined;
  const s = String(v).trim().toLowerCase();
  if (!THEMES.includes(s)) fail(400, "bad_theme");
  return s;
}
const PURGE_MS = 72 * 3600e3, PURGE_BATCH = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const normCode = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function rateLimit(key: string, max: number, windowSec: number) {
  const [{ n }] = await sql`select count(*)::int n from eventcam.attempts where key = ${key} and at > now() - make_interval(secs => ${windowSec})`;
  if (n >= max) fail(429, "rate_limited");
  await sql`insert into eventcam.attempts(key) values (${key})`;
  if (Math.random() < 0.02) await sql`delete from eventcam.attempts where at < now() - interval '1 day'`;
}

function eventState(e: any) {
  const now = Date.now();
  const end = new Date(e.ends_at).getTime();
  const closed = e.closed_at ? new Date(e.closed_at).getTime() : null;
  const ended = closed !== null || now >= end;
  const revealAt = closed !== null ? Math.min(closed, end) : end;
  // v1.0.20: photos auto-delete PURGE_MS after the event ends (= revealAt, the earlier of end time and host close)
  return { ended, revealAt: new Date(revealAt).toISOString(), developed: e.reveal === "instant" || now >= revealAt,
    purgeAt: new Date(revealAt + PURGE_MS).toISOString(), purged: !!e.photos_purged_at };
}
function publicEvent(e: any, used: number) {
  const s = eventState(e);
  return {
    code: e.code, name: e.name,
    event_date: e.event_date instanceof Date ? e.event_date.toISOString().slice(0, 10) : String(e.event_date).slice(0, 10), ends_at: e.ends_at, closed_at: e.closed_at,
    cameras: e.cameras, cameras_used: used, cameras_left: Math.max(0, e.cameras - used),
    shots: e.shots, reveal: e.reveal, theme: THEMES.includes(e.theme) ? e.theme : DEFAULT_THEME, stamp_bg: e.stamp_bg ?? STAMP_BG, stamp_fg: e.stamp_fg ?? STAMP_FG, ended: s.ended, reveal_at: s.revealAt, developed: s.developed,
    purge_at: s.purgeAt, purged: s.purged, purged_at: e.photos_purged_at ?? null,
    shared_album: e.shared_album !== false, // v1.0.21+: host master switch for "Album bersama" (default on)
  };
}

const ALBUM_URL_TTL = 1800; // shared-album URLs: 30 min (a guest who stops sharing drops out of the list at once; issued links expire soon after)
async function signMany(paths: string[], ttl = URL_TTL) {
  const out: Record<string, string> = {};
  for (let i = 0; i < paths.length; i += 500) {
    const chunk = paths.slice(i, i + 500);
    if (!chunk.length) continue;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(chunk, ttl);
    if (error) throw error;
    for (const d of data ?? []) if (d.signedUrl && d.path) out[d.path] = d.signedUrl;
  }
  return out;
}

// ---------- auth helpers ----------
async function hostUser(req: Request) {
  const h = req.headers.get("authorization") ?? "";
  const jwt = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!jwt) fail(401, "login_required");
  const { data, error } = await sb.auth.getUser(jwt);
  if (error || !data?.user) fail(401, "login_required");
  return data.user!;
}
async function ownedEvent(userId: string, code: unknown) {
  const c = normCode(code);
  const [e] = await sql`select * from eventcam.events where code = ${c}`;
  // Same answer for "missing" and "not yours", so codes can't be probed.
  if (!e || e.owner_id !== userId) fail(404, "event_not_found");
  return e;
}
async function guestFromToken(gt: unknown) {
  const t = String(gt ?? "");
  if (t.length < 20 || t.length > 100) fail(401, "guest_session_invalid");
  const [g] = await sql`
    select g.*, e.code, e.name as event_name, e.event_date, e.ends_at, e.closed_at, e.cameras, e.shots, e.reveal, e.theme, e.stamp_bg, e.stamp_fg, e.photos_purged_at, e.shared_album, e.id as eid
    from eventcam.guest_sessions s join eventcam.guests g on g.id = s.guest_id join eventcam.events e on e.id = g.event_id
    where s.token_hash = ${await sha(t)}`;
  if (!g) fail(401, "guest_session_invalid");
  return g;
}

async function newGuestSession(guestId: string) {
  const token = randToken();
  await sql`insert into eventcam.guest_sessions(token_hash, guest_id) values (${await sha(token)}, ${guestId})`;
  return token;
}

async function guestView(g: any) {
  const e = { code: g.code, name: g.event_name, event_date: g.event_date, ends_at: g.ends_at, closed_at: g.closed_at,
    cameras: g.cameras, shots: g.shots, reveal: g.reveal, theme: g.theme, stamp_bg: g.stamp_bg, stamp_fg: g.stamp_fg, photos_purged_at: g.photos_purged_at, shared_album: g.shared_album };
  const [{ used }] = await sql`select count(*)::int used from eventcam.guests where event_id = ${g.eid}`;
  const ev = publicEvent(e, used);
  const photos = await sql`select id, seq, status, path, thumb_path, taken_at, filter, bytes from eventcam.photos where guest_id = ${g.id} order by seq`;
  let urls: Record<string, string> = {};
  if (ev.developed) urls = await signMany(photos.filter((p: any) => p.status === "done").flatMap((p: any) => [p.path, p.thumb_path]));
  return {
    event: ev,
    guest: { name: g.name, recovery_code: g.recovery_code, shots_used: g.shots_used, shots_left: Math.max(0, g.shots - g.shots_used),
      share_mode: g.share_mode === "event" ? "event" : "host", share_chosen: !!g.share_chosen_at },
    photos: photos.map((p: any) => ({
      id: p.id, seq: p.seq, status: p.status, taken_at: p.taken_at, filter: p.filter, bytes: p.bytes ?? null,
      url: ev.developed && p.status === "done" ? urls[p.path] ?? null : null,
      thumb: ev.developed && p.status === "done" ? (urls[p.thumb_path] ?? urls[p.path] ?? null) : null,
    })),
  };
}

async function uploadUrls(path: string, thumb: string) {
  const a = await sb.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
  const b = await sb.storage.from(BUCKET).createSignedUploadUrl(thumb, { upsert: true });
  if (a.error || b.error) throw a.error ?? b.error;
  return { full: { path, token: a.data.token }, thumb: { path: thumb, token: b.data.token } };
}

// ---------- actions ----------
const actions: Record<string, (b: any, req: Request, ip: string) => Promise<unknown>> = {
  // ---- public ----
  async event_public(b) {
    const [e] = await sql`select * from eventcam.events where code = ${normCode(b.code)}`;
    if (!e) fail(404, "event_not_found");
    const [{ used }] = await sql`select count(*)::int used from eventcam.guests where event_id = ${e.id}`;
    return { event: publicEvent(e, used) };
  },

  async join(b, _req, ip) {
    await rateLimit(`join:${ip}`, 40, 600);
    const name = clean(b.name, 200);
    if (!name) fail(400, "name_required");
    if (uLen(name) > GUEST_NAME_MAX) fail(400, "name_too_long"); // v1.0.24: Unicode characters, not bytes; older names stay
    const code = normCode(b.code);
    return await sql.begin(async (tx: any) => {
      const [e] = await tx`select * from eventcam.events where code = ${code} for update`;
      if (!e) fail(404, "event_not_found");
      if (eventState(e).ended) fail(409, "event_ended");
      const [{ used }] = await tx`select count(*)::int used from eventcam.guests where event_id = ${e.id}`;
      if (used >= e.cameras) fail(409, "no_cameras_left");
      let g: any;
      for (let i = 0; i < 5 && !g; i++) {
        const rc = randCode(8);
        [g] = await tx`insert into eventcam.guests(event_id, name, recovery_code) values (${e.id}, ${name}, ${rc})
                       on conflict (event_id, recovery_code) do nothing returning id, recovery_code`;
      }
      const token = randToken();
      await tx`insert into eventcam.guest_sessions(token_hash, guest_id) values (${await sha(token)}, ${g.id})`;
      return { gt: token, recovery_code: g.recovery_code };
    });
  },

  async recover(b, _req, ip) {
    const code = normCode(b.code), rc = normCode(b.recovery_code);
    await rateLimit(`recover:${ip}`, 10, 900);
    await rateLimit(`recover-ev:${code}`, 30, 900);
    const [g] = await sql`select g.id from eventcam.guests g join eventcam.events e on e.id = g.event_id
                          where e.code = ${code} and g.recovery_code = ${rc}`;
    if (!g) fail(404, "recovery_not_found");
    return { gt: await newGuestSession(g.id) };
  },

  // ---- guest (token) ----
  async guest_me(b) { return await guestView(await guestFromToken(b.gt)); },

  async shot_start(b) {
    const g = await guestFromToken(b.gt);
    await rateLimit(`shot:${g.id}`, 40, 60);
    const e = { ends_at: g.ends_at, closed_at: g.closed_at, reveal: g.reveal };
    if (eventState(e).ended) fail(409, "event_ended");
    let taken = b.taken_at ? new Date(b.taken_at) : new Date();
    if (isNaN(taken.getTime()) || Math.abs(taken.getTime() - Date.now()) > 864e5) taken = new Date();
    const filter = ["dazz", "vivid", "bw"].includes(b.filter) ? b.filter : null;
    const id = crypto.randomUUID();
    // v1.0.12: a host delete can refund a shot (shots_used goes down), so seq is no longer shots_used:
    // it is the guest's highest seq + 1 (the guest row stays locked by the update until commit).
    const r = await sql.begin(async (tx: any) => {
      const [u] = await tx`update eventcam.guests set shots_used = shots_used + 1
                           where id = ${g.id} and shots_used < ${g.shots} returning shots_used`;
      if (!u) fail(409, "no_shots_left");
      const [{ seq }] = await tx`select coalesce(max(seq), 0)::int + 1 seq from eventcam.photos where guest_id = ${g.id}`;
      const base = `${g.eid}/${g.id}/${String(seq).padStart(3, "0")}-${id}`;
      await tx`insert into eventcam.photos(id, event_id, guest_id, seq, path, thumb_path, taken_at, filter)
               values (${id}, ${g.eid}, ${g.id}, ${seq}, ${base + ".jpg"}, ${base + "_t.jpg"}, ${taken}, ${filter})`;
      return { used: u.shots_used, seq, base };
    });
    return { photo_id: id, seq: r.seq, shots_left: g.shots - r.used, upload: await uploadUrls(r.base + ".jpg", r.base + "_t.jpg") };
  },

  async shot_urls(b) { // re-issue upload URLs for a reserved (pending) shot
    const g = await guestFromToken(b.gt);
    const [p] = await sql`select * from eventcam.photos where id = ${String(b.photo_id)} and guest_id = ${g.id} and status = 'pending'`;
    if (!p) fail(404, "photo_not_found");
    return { photo_id: p.id, upload: await uploadUrls(p.path, p.thumb_path) };
  },

  async shot_done(b) {
    const g = await guestFromToken(b.gt);
    const [p] = await sql`select * from eventcam.photos where id = ${String(b.photo_id)} and guest_id = ${g.id}`;
    if (!p) fail(404, "photo_not_found");
    if (p.status === "done") return { ok: true };
    const [o] = await sql`select (metadata->>'size')::int size, metadata->>'mimetype' mime from storage.objects
                          where bucket_id = ${BUCKET} and name = ${p.path}`;
    if (!o) fail(409, "upload_missing");
    if (o.size > MAX_BYTES || o.mime !== "image/jpeg") {
      await sb.storage.from(BUCKET).remove([p.path, p.thumb_path]);
      fail(400, "bad_file");
    }
    await sql`update eventcam.photos set status = 'done', bytes = ${o.size}, uploaded_at = now() where id = ${p.id}`;
    return { ok: true };
  },

  // ---- v1.0.21+: shared album ----
  // The guest picks who sees their photos: "host" (default) or "event" (fellow guests). Takes effect at once:
  // guest_album reads share_mode live on every call.
  async guest_share(b) {
    const g = await guestFromToken(b.gt);
    await rateLimit(`share:${g.id}`, 30, 600);
    const mode = b.mode === "event" ? "event" : b.mode === "host" ? "host" : fail(400, "bad_mode");
    if (mode === "event" && g.shared_album === false) fail(409, "album_off");
    await sql`update eventcam.guests set share_mode = ${mode}, share_chosen_at = now() where id = ${g.id}`;
    return { share_mode: mode, share_chosen: true };
  },

  // Photos of every guest of THIS event who chose "event", grouped by photographer, newest first.
  // Only for a valid guest token of the event; nothing while the host has the album off, before the event's
  // reveal (same rule as the guest's own roll) or after the auto-delete. No guest ids, recovery codes or paths leave here.
  async guest_album(b) {
    const g = await guestFromToken(b.gt);
    await rateLimit(`album:${g.id}`, 60, 60);
    const s = eventState({ ends_at: g.ends_at, closed_at: g.closed_at, reveal: g.reveal, photos_purged_at: g.photos_purged_at });
    const base = { enabled: g.shared_album !== false, developed: s.developed, reveal_at: s.revealAt, purged: s.purged,
      share_mode: g.share_mode === "event" ? "event" : "host", photographers: [] as unknown[], total: 0 };
    if (!base.enabled || !s.developed || s.purged) return base;
    const rows = await sql`
      select p.id, p.seq, p.taken_at, p.bytes, p.path, p.thumb_path, p.guest_id, gu.name
      from eventcam.photos p join eventcam.guests gu on gu.id = p.guest_id
      where p.event_id = ${g.eid} and p.status = 'done' and gu.event_id = ${g.eid} and gu.share_mode = 'event'
      order by p.taken_at desc nulls last, p.seq desc limit 3000`;
    const urls = await signMany(rows.flatMap((p: any) => [p.path, p.thumb_path]), ALBUM_URL_TTL);
    const groups = new Map<string, any>();
    for (const p of rows) {
      let gr = groups.get(p.guest_id);
      if (!gr) { gr = { key: "p" + (groups.size + 1), name: p.name, mine: p.guest_id === g.id, photos: [] }; groups.set(p.guest_id, gr); }
      gr.photos.push({ id: p.id, seq: p.seq, taken_at: p.taken_at, bytes: p.bytes ?? null,
        url: urls[p.path] ?? null, thumb: urls[p.thumb_path] ?? urls[p.path] ?? null });
    }
    base.photographers = [...groups.values()]; base.total = rows.length;
    return base;
  },

  // ---- host (Supabase Auth JWT) ----
  async my_events(_b, req) {
    const u = await hostUser(req);
    const rows = await sql`
      select e.*, (select count(*)::int from eventcam.guests g where g.event_id = e.id) used,
             (select count(*)::int from eventcam.photos p where p.event_id = e.id and p.status = 'done') photos
      from eventcam.events e where e.owner_id = ${u.id} order by e.ends_at desc limit 500`;
    // v1.0.29 (Darkroom My events): up to 4 small thumbs per event for the film-negative cards, only for the 20 newest events
    // that still have photos (keeps signing + egress small). Older / purged / empty events get none (placeholder frames).
    const withPh = rows.filter((e: any) => e.photos > 0 && !e.photos_purged_at).slice(0, 20).map((e: any) => e.id);
    const th = withPh.length ? await sql`
      select event_id, thumb_path from (
        select event_id, thumb_path, row_number() over (partition by event_id order by taken_at desc) rn
        from eventcam.photos where status = 'done' and event_id = any(${withPh})) x
      where rn <= 4` : [];
    const turls = th.length ? await signMany(th.map((p: any) => p.thumb_path)) : {};
    const thumbs: Record<string, string[]> = {};
    for (const p of th as any[]) if (turls[p.thumb_path]) (thumbs[p.event_id] ||= []).push(turls[p.thumb_path]);
    return { events: rows.map((e: any) => ({ ...publicEvent(e, e.used), photos: e.photos, created_at: e.created_at, thumbs: thumbs[e.id] ?? [] })) };
  },

  async create_event(b, req) {
    const u = await hostUser(req);
    await rateLimit(`create:${u.id}`, 30, 3600);
    const name = clean(b.name, 400);
    if (!name) fail(400, "name_required");
    if (uLen(name) > EVENT_NAME_MAX) fail(400, "name_too_long");
    const date = String(b.event_date ?? "");
    const end = String(b.end_time ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(end)) fail(400, "bad_date");
    // Times are Malaysia time (UTC+8, no DST). If the end time is not after a start
    // of the day we keep it on the event date; end_next_day moves it past midnight.
    const endsAt = new Date(`${date}T${end}:00+08:00`);
    if (b.end_next_day) endsAt.setUTCDate(endsAt.getUTCDate() + 1);
    if (isNaN(endsAt.getTime())) fail(400, "bad_date");
    if (endsAt.getTime() < Date.now() + 5 * 60e3) fail(400, "end_in_past");
    const cameras = Math.trunc(Number(b.cameras));
    const shots = Math.trunc(Number(b.shots ?? 24));
    if (!(cameras >= 1 && cameras <= 200)) fail(400, "bad_cameras");
    if (!(shots >= 1 && shots <= 100)) fail(400, "bad_shots");
    const reveal = b.reveal === "instant" ? "instant" : "after";
    const theme = themeVal(b.theme) ?? DEFAULT_THEME;
    const stampBg = stampColor(b.stamp_bg) ?? null, stampFg = stampColor(b.stamp_fg) ?? null;
    const sharedAlbum = b.shared_album === undefined ? true : !!b.shared_album;
    for (let i = 0; i < 6; i++) {
      const code = randCode(6);
      const [e] = await sql`insert into eventcam.events(code, owner_id, name, event_date, ends_at, cameras, shots, reveal, theme, stamp_bg, stamp_fg, shared_album)
        values (${code}, ${u.id}, ${name}, ${date}, ${endsAt.toISOString()}, ${cameras}, ${shots}, ${reveal}, ${theme}, ${stampBg}, ${stampFg}, ${sharedAlbum})
        on conflict (code) do nothing returning *`;
      if (e) return { event: publicEvent(e, 0) };
    }
    fail(500, "code_collision");
  },

  async host_event(b, req) {
    const u = await hostUser(req);
    const e = await ownedEvent(u.id, b.code);
    const guests = await sql`select id, name, shots_used, share_mode, created_at from eventcam.guests where event_id = ${e.id} order by created_at`;
    const photos = await sql`select id, guest_id, seq, path, thumb_path, taken_at, bytes, filter from eventcam.photos
                             where event_id = ${e.id} and status = 'done' order by guest_id, seq`;
    const urls = await signMany(photos.flatMap((p: any) => [p.path, p.thumb_path]));
    const total = photos.reduce((s: number, p: any) => s + (p.bytes ?? 0), 0);
    return {
      event: publicEvent(e, guests.length),
      stats: { shots_taken: guests.reduce((s: number, g: any) => s + g.shots_used, 0), photos: photos.length, bytes: total },
      guests: guests.map((g: any) => ({
        id: g.id, name: g.name, shots_used: g.shots_used, share_mode: g.share_mode === "event" ? "event" : "host",
        photos: photos.filter((p: any) => p.guest_id === g.id).map((p: any) => ({
          id: p.id, seq: p.seq, taken_at: p.taken_at, filter: p.filter, url: urls[p.path] ?? null, thumb: urls[p.thumb_path] ?? urls[p.path] ?? null,
        })),
      })),
    };
  },

  async update_event(b, req) {
    const u = await hostUser(req);
    const e = await ownedEvent(u.id, b.code);
    // stamp colours: validated before anything changes; apply to new shots only (guests read them when the camera opens)
    const sBg = stampColor(b.stamp_bg), sFg = stampColor(b.stamp_fg), th = themeVal(b.theme);
    const newName = b.name ? clean(b.name, 400) : ""; // v1.0.24: checked before anything changes
    if (newName && uLen(newName) > EVENT_NAME_MAX) fail(400, "name_too_long");
    // v1.0.20: once the photos are auto-deleted the event cannot run again
    if (e.photos_purged_at && (b.reopen || b.extend_minutes || b.add_cameras)) fail(409, "event_purged");
    if (b.close) {
      await sql`update eventcam.events set closed_at = now() where id = ${e.id} and closed_at is null`;
    }
    if (b.reopen) await sql`update eventcam.events set closed_at = null where id = ${e.id}`;
    if (b.add_cameras) {
      const n = Math.trunc(Number(b.add_cameras));
      if (!(n >= 1 && n <= 200) || e.cameras + n > 500) fail(400, "bad_cameras");
      await sql`update eventcam.events set cameras = cameras + ${n} where id = ${e.id}`;
    }
    if (b.extend_minutes) {
      const m = Math.trunc(Number(b.extend_minutes));
      if (!(m >= 1 && m <= 60 * 24 * 7)) fail(400, "bad_date");
      await sql`update eventcam.events set ends_at = greatest(ends_at, now()) + make_interval(mins => ${m}), closed_at = null where id = ${e.id}`;
    }
    if (sBg) await sql`update eventcam.events set stamp_bg = ${sBg} where id = ${e.id}`;
    if (sFg) await sql`update eventcam.events set stamp_fg = ${sFg} where id = ${e.id}`;
    if (th) await sql`update eventcam.events set theme = ${th} where id = ${e.id}`;
    if (typeof b.shared_album === "boolean") await sql`update eventcam.events set shared_album = ${b.shared_album} where id = ${e.id}`;
    if (newName) await sql`update eventcam.events set name = ${newName} where id = ${e.id}`;
    const [e2] = await sql`select * from eventcam.events where id = ${e.id}`;
    const [{ used }] = await sql`select count(*)::int used from eventcam.guests where event_id = ${e.id}`;
    return { event: publicEvent(e2, used) };
  },

  // v1.0.12: host deletes photos (full + thumb objects). While the event is open the guest's shot is refunded
  // (shots_used - 1 per deleted photo, never below 0), in the same transaction; after it has ended, no refund.
  async delete_photos(b, req) {
    const u = await hostUser(req);
    const e = await ownedEvent(u.id, b.code);
    const ids = Array.isArray(b.photo_ids) ? [...new Set(b.photo_ids.map((x: unknown) => String(x).toLowerCase()))] as string[] : [];
    if (!ids.length || ids.length > 200 || ids.some((x) => !UUID_RE.test(x))) fail(400, "bad_photos");
    const r = await sql.begin(async (tx: any) => {
      const [ev] = await tx`select * from eventcam.events where id = ${e.id} for update`;
      const live = !eventState(ev).ended;
      const rows = await tx`delete from eventcam.photos where event_id = ${e.id} and status = 'done' and id in ${tx(ids)}
                            returning id, guest_id, path, thumb_path`;
      let refunded = 0;
      if (live && rows.length) {
        const per: Record<string, number> = {};
        for (const p of rows) per[p.guest_id] = (per[p.guest_id] ?? 0) + 1;
        for (const [gid, n] of Object.entries(per)) {
          const [old] = await tx`select shots_used from eventcam.guests where id = ${gid} and event_id = ${e.id} for update`;
          if (!old) continue;
          const back = Math.min(n, old.shots_used);
          if (back > 0) await tx`update eventcam.guests set shots_used = shots_used - ${back} where id = ${gid}`;
          refunded += back;
        }
      }
      return { rows, live, refunded };
    });
    const paths = r.rows.flatMap((p: any) => [p.path, p.thumb_path]);
    for (let i = 0; i < paths.length; i += 500) {
      const { error } = await sb.storage.from(BUCKET).remove(paths.slice(i, i + 500));
      if (error) console.error("delete_photos storage", error);
    }
    return { deleted: r.rows.length, ids: r.rows.map((p: any) => p.id), refunded: r.refunded, refund: r.live };
  },

  async delete_event(b, req) {
    const u = await hostUser(req);
    const e = await ownedEvent(u.id, b.code);
    if (normCode(b.confirm) !== e.code) fail(400, "confirm_mismatch");
    const objs = await sql`select name from storage.objects where bucket_id = ${BUCKET} and name like ${e.id + "/%"}`;
    for (let i = 0; i < objs.length; i += 500) {
      await sb.storage.from(BUCKET).remove(objs.slice(i, i + 500).map((o: any) => o.name));
    }
    await sql`delete from eventcam.events where id = ${e.id}`;
    return { ok: true };
  },
};

// ---------- v1.0.20: auto-delete photos 72 h after the event ends ----------
// Called hourly by pg_cron (eventcam.trigger_purge -> pg_net) with header x-purge-secret = Vault 'snapquest_purge_secret'.
// Never callable by the public: no/wrong secret -> 403. Idempotent and batched (<= PURGE_BATCH storage objects per run).
function sameStr(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function purge(req: Request, ip: string) {
  const given = req.headers.get("x-purge-secret") ?? "";
  const [row] = await sql`select decrypted_secret s from vault.decrypted_secrets where name = 'snapquest_purge_secret'`;
  if (!row?.s || given.length < 32 || !sameStr(given, row.s)) {
    await rateLimit(`purge-bad:${ip}`, 20, 3600); // slows down guessing (429 after 20 bad tries/hour)
    fail(403, "forbidden");
  }
  const due = await sql`select id, code, due_at from eventcam.purge_due(50)`;
  let budget = PURGE_BATCH, removed = 0, rows = 0;
  const purged: string[] = [], partial: string[] = [], errors: string[] = [];
  for (const e of due) {
    if (budget <= 0) { partial.push(e.code); continue; }
    const objs = await sql`select name from storage.objects where bucket_id = ${BUCKET} and name like ${e.id + "/%"} order by name limit ${budget}`;
    if (objs.length) {
      const names = objs.map((o: any) => o.name);
      const { data, error } = await sb.storage.from(BUCKET).remove(names);
      if (error) { errors.push(`${e.code}: ${error.message}`); console.error("purge storage", e.code, error); continue; }
      removed += data?.length ?? 0; budget -= names.length;
    }
    const [{ n }] = await sql`select eventcam.finish_purge(${e.id}::uuid) n`;
    if (n >= 0) { rows += n; purged.push(e.code); } else partial.push(e.code);
  }
  const note = [purged.length ? "purged " + purged.join(",") : "", partial.length ? "pending " + partial.join(",") : "", errors.join("; ")].filter(Boolean).join(" | ") || null;
  if (due.length || removed) {
    await sql`insert into eventcam.purge_log(events_due, events_purged, objects_removed, rows_deleted, note)
              values (${due.length}, ${purged.length}, ${removed}, ${rows}, ${note})`;
  }
  await sql`delete from eventcam.purge_log where run_at < now() - interval '90 days'`;
  console.log("purge", JSON.stringify({ due: due.length, purged, partial, removed, rows, errors }));
  return { due: due.length, purged, partial, objects_removed: removed, rows_deleted: rows, errors };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 20000) return json({ error: "too_large" }, 413);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action === "purge") return json(await purge(req, ip));
    const fn = actions[String(body?.action)];
    if (!fn) return json({ error: "unknown_action" }, 400);
    return json(await fn(body, req, ip));
  } catch (err) {
    if (err instanceof HttpErr) return json({ error: err.code }, err.status);
    console.error(err);
    return json({ error: "server_error" }, 500);
  }
});
