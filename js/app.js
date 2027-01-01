import { t, getLang, setLang, fmtDateTime, fmtTime, fmtDate } from "./i18n.js";
import { applyTheme, useTheme, loadAllThemes, art, artOf, THEME_IDS, DEFAULT_THEME, SHELL_THEME, cachedTheme, rememberTheme } from "./theme.js";
import { getSb, loadScript, call, currentUser, displayName, toEmail, guestToken, setGuestToken, clearGuestToken } from "./api.js";
// v1.0.18: the camera modules (camera.js, filters.js, preview.js) load when the camera opens (prefetched while idle on guest pages)
import { enqueue, pending, flush } from "./queue.js";
import { PUBLIC_BASE, SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import * as inst from "./install.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const app = document.getElementById("app");
const baseUrl = () => location.origin + location.pathname;
const guestLink = (code) => (location.hostname.endsWith("github.io") ? PUBLIC_BASE : baseUrl()) + "?e=" + code;
const todayMYT = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
let cleanup = null;
const isTouch = () => matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent); // same as camera.js
const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 1200));
const camModules = () => Promise.all([import("./camera.js"), import("./filters.js"), import("./preview.js")]);

// ---------- no page zoom (double-tap / pinch), esp. on the camera ----------
// iOS Safari ignores user-scalable=no, so block its gesture events and fast double-taps too.
(() => {
  const typing = (el) => el && el.closest && el.closest("input, textarea, select, [contenteditable]");
  ["gesturestart", "gesturechange", "gestureend"].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener("dblclick", (e) => { if (!typing(e.target)) e.preventDefault(); }, { passive: false });
  document.addEventListener("touchmove", (e) => { if (e.touches.length > 1 || (typeof e.scale === "number" && e.scale !== 1)) e.preventDefault(); }, { passive: false });
  let last = 0, sx = 0, sy = 0, moved = false;
  document.addEventListener("touchstart", (e) => { const t0 = e.touches[0]; sx = t0.clientX; sy = t0.clientY; moved = e.touches.length > 1; }, { passive: true });
  document.addEventListener("touchmove", (e) => { const t0 = e.touches[0]; if (t0 && Math.hypot(t0.clientX - sx, t0.clientY - sy) > 10) moved = true; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const now = Date.now(), quick = now - last < 320; last = now;
    if (!quick || moved || e.touches.length || typing(e.target)) return;
    // 2nd tap of a fast double-tap: stop the zoom, but still deliver the tap to buttons/links
    e.preventDefault();
    const el = e.target.closest && e.target.closest("button, a[href], label, [role=button], [role=radio], summary, input[type=checkbox], input[type=radio]");
    if (el && !el.disabled) el.click();
  }, { passive: false });
})();

// ---------- UI helpers ----------
function toast(msg, err = false, ms = 2600) {
  $(".toast")?.remove();
  const d = document.createElement("div"); d.className = "toast" + (err ? " err" : ""); d.textContent = msg; d.setAttribute("role", "status");
  document.body.appendChild(d); setTimeout(() => d.remove(), ms);
}
const GUEST_NAME_MAX = 20, EVENT_NAME_MAX = 60; // v1.0.24 (Hale): same limits as the edge function
// v1.0.24: name input with a live "n/max" counter; tidyName() trims and collapses spaces before sending
const nameField = (id, max, ph, val = "") => `<div class="name-wrap"><input class="input" id="${id}" required maxlength="${max}" autocomplete="${id === "gn" ? "name" : "off"}" placeholder="${esc(ph)}" value="${esc(val)}" aria-describedby="${id}-cnt">
  <span class="name-cnt" id="${id}-cnt" aria-live="polite">0/${max}</span></div>`;
function bindCounter(id, max) {
  const i = $("#" + id), c = $("#" + id + "-cnt"); if (!i || !c) return () => {};
  const f = () => { c.textContent = `${i.value.length}/${max}`; }; i.addEventListener("input", f); f(); return f;
}
const tidyName = (v) => String(v || "").replace(/\s+/g, " ").trim();
function errMsg(e) {
  const c = e?.code || e?.message || e;
  const map = {
    rate_limited: "err_rate", login_required: "err_login", no_cameras_left: "no_cams", event_ended: "ev_over",
    event_not_found: "ev_not_found", recovery_not_found: "recover_bad", end_in_past: "err_end_past", bad_date: "err_bad_date", bad_color: "err_bad_color",
    name_too_long: "err_name_long", not_fresh: "not_fresh", no_shots_left: "film_done", bad_theme: "err_bad_theme", event_purged: "err_event_purged", album_off: "err_album_off",
  };
  return t(map[c] || "err_generic");
}
function shell({ hero = "big", body = "", back = null, page = "" }) {
  const lang = getLang();
  return `
  <header class="hero ${hero === "small" ? "small" : ""}${page ? " hp-" + page : ""}">
    ${art("heroScene")}
    <div class="topbar">
      <div>${back ? `<a class="chip" href="${back}">← ${t("back")}</a>` : ""}</div>
      <div class="row">
        ${inst.hasPrompt() && hero !== "small" ? `<button class="chip" id="install">${t("install")}</button>` : ""}
        <button class="chip lang" id="lang" aria-label="Language">${lang === "ms" ? "BM" : "EN"} ⇄ ${lang === "ms" ? "EN" : "BM"}</button>
      </div>
    </div>
    <div class="logo-wrap">${art("logo", "Snap", "Quest")}</div>
    <div class="hero-art">${art("cameraArt", "hero-cam")}</div>
    ${page ? art("pageArt", page) || "" : ""}
  </header>
  <main class="page ${page}">${body}</main>`;
}
function render(html) {
  app.innerHTML = html;
  const hero = $(".hero");
  if (hero) hero.style.backgroundImage = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(art("heroScene").replace("<svg ", '<svg width="720" height="450" '))}"), linear-gradient(var(--sky-top), var(--sky-bottom))`;
  $("#lang")?.addEventListener("click", () => { setLang(getLang() === "ms" ? "en" : "ms"); route(); });
  $("#install")?.addEventListener("click", async () => { $("#install").remove(); await inst.runPrompt(); });
  window.scrollTo(0, 0);
}
const spinner = () => `<div class="card"><div class="spinner"></div></div>`;
function pill(ev) {
  const st = evStatus(ev);
  return `<span class="pill ${st}">${t(st)}</span>`;
}
function evStatus(ev) {
  if (ev.ended) return "ended";
  return ev.event_date > todayMYT() ? "upcoming" : "live";
}
// v1.0.20: photos auto-delete 3 days after the event ends (server: purge_at / purged)
function fmtLeft(ms) {
  ms = Math.max(0, ms); const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), sec = Math.floor(ms % 6e4 / 1e3);
  if (d) return `${d} ${t("u_day")} ${h} ${t("u_hr")}`;
  if (h) return `${h} ${t("u_hr")} ${m} ${t("u_min")}`;
  return `${m} ${t("u_min")} ${sec} ${t("u_sec")}`;
}
function startCountdowns(root = document) { // every [data-left=iso] shows the time left; returns a stop function
  const tick = () => $$("[data-left]", root).forEach((el) => { el.textContent = t("purge_left", { t: fmtLeft(new Date(el.dataset.left).getTime() - Date.now()) }); });
  tick(); const iv = setInterval(tick, 1000); return () => clearInterval(iv);
}
function purgedScreen(ev, back = "#/") { // guests: the event's photos are gone
  render(shell({ hero: "small", back, body: `
    <section class="card purged-card center">
      <div class="purged-ic">${art("cameraArt")}</div>
      <h1 class="ev-name" style="overflow-wrap:anywhere">${esc(ev.name)}</h1>
      <h2>${t("purged_guest_t")}</h2>
      <p class="muted">${t("purged_guest_s")}</p>
    </section>` }));
}
function confirmDialog(msg, { input = null, danger = false, note = "", okText = "", icon = "" } = {}) {
  return new Promise((res) => {
    const d = document.createElement("div"); d.className = "dialog"; d.setAttribute("role", "alertdialog"); d.setAttribute("aria-modal", "true");
    d.innerHTML = `<div class="card">${icon ? `<div class="dlg-ic">${icon}</div>` : ""}<p class="dlg-msg">${esc(msg)}</p>${note ? `<p class="dlg-note">${esc(note)}</p>` : ""}${input !== null ? `<input class="input code" id="dlg-in" autocomplete="off">` : ""}
      <div class="btngrid" style="margin-top:14px"><button class="btn ghost" data-v="0">${t("cancel")}</button><button class="btn ${danger ? "danger" : ""}" data-v="1">${esc(okText || t("ok"))}</button></div></div>`;
    document.body.appendChild(d);
    const stop = fitVisualViewport(d);
    d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-v]"); if (!b) return;
      const v = b.dataset.v === "1" ? (input !== null ? $("#dlg-in", d).value : true) : false; stop(); d.remove(); res(v);
    });
    $("#dlg-in", d)?.focus();
  });
}

// Keep a fixed overlay inside the visible area when the on-screen keyboard opens (iOS keeps
// the layout viewport full height, so a centred dialog would sit under the keyboard).
function fitVisualViewport(el) {
  const vv = window.visualViewport; if (!vv) return () => {};
  const fit = () => { el.style.top = vv.offsetTop + "px"; el.style.height = vv.height + "px"; el.style.bottom = "auto"; };
  vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); fit();
  return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
}

// ---------- router ----------
async function route() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  $(".modal")?.remove();
  const hash = location.hash.replace(/^#\/?/, "");
  const [path, qs] = hash.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(qs || "");
  // v1.0.29: app shell (no event code) = the Darkroom look (SHELL_THEME, not an event theme). v1.0.13: an event's pages (guest join/camera/roll/recovery, host dashboard) use that event's theme.
  // The theme last seen for the code is applied at once; the API answer then confirms it.
  const evCode = ["e", "ev", "recover"].includes(parts[0]) && parts[1] ? parts[1] : null;
  if (parts[0] === "new" || parts[0] === "ev") await loadAllThemes(); // theme picker + the event's own theme (host pages)
  await useTheme(evCode ? cachedTheme(evCode) : SHELL_THEME);
  // v1.0.16: the installed Android app (start_url ./) reopens the last event this device joined/viewed
  if ((parts[0] === "e" || parts[0] === "ev") && /^[A-Za-z0-9]{3,12}$/.test(parts[1] || "")) inst.rememberLast(`#/${parts[0]}/${parts[1].toUpperCase()}`);
  // ?e=CODE stays in the address only on the join page (iOS "Add to Home Screen" saves the current URL)
  if (location.search && !(parts[0] === "e" && parts.length === 2)) history.replaceState(null, "", location.pathname + location.hash);
  try {
    if (!parts.length) return viewLanding();
    switch (parts[0]) {
      case "login": return viewLogin(q.get("m") === "signup");
      case "events": return viewEvents();
      case "new": return viewCreate();
      case "ev": return viewHost(parts[1], q.get("tab") || (q.has("new") ? "qr" : "gallery"));
      case "e":
        if (parts[2] === "cam") return viewCamera(parts[1]);
        if (parts[2] === "roll") return viewRoll(parts[1], q.get("tab") === "album" ? "album" : "mine");
        if (parts[2] === "share") return viewShareChoice(parts[1]);
        return viewGuestEvent(parts[1]);
      case "recover": return viewRecover(parts[1] || "");
      default: return viewLanding();
    }
  } catch (e) { console.error(e); render(shell({ hero: "small", body: `<div class="card"><div class="err-box">${errMsg(e)}</div><a class="btn" href="#/">OK</a></div>` })); }
}

// ---------- landing ----------
async function viewLanding() {
  const u = await currentUser();
  render(shell({ page: "landing", body: `
    <section class="card">
      <h1>${t("guest_title")}</h1>
      <p class="muted">${t("guest_sub")}</p>
      <form id="f-code">
        <label class="lbl" for="code">${t("event_code")}</label>
        <input class="input code" id="code" maxlength="8" autocomplete="off" autocapitalize="characters" placeholder="ABC123" required>
        <div style="height:14px"></div>
        <button class="btn">${t("go")}</button>
      </form>
      <p class="center small" style="margin:10px 0 0"><a class="linkbtn small" href="#/recover">${t("continue_cam")}</a></p>
    </section>
    <section class="card">
      <h2>${t("host_title")}</h2>
      <p class="muted">${t("host_sub")}</p>
      <a class="btn ${u ? "" : "ghost"}" href="${u ? "#/events" : "#/login"}">${u ? t("my_events_btn") : t("host_btn")}</a>
    </section>
    <p class="small center tagline">${esc(t("tagline"))}</p>` }));
  $("#f-code").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = $("#code").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c) location.hash = "#/e/" + c;
  });
}

// ---------- host auth ----------
async function viewLogin(signup) {
  if (await currentUser()) { location.hash = "#/events"; return; }
  idle(() => getSb().catch(() => {})); // ready before the user taps Google / Log masuk
  render(shell({ hero: "small", back: "#/", page: "auth", body: `
    <section class="card">
      <h1>${signup ? t("signup") : t("login")}</h1>
      <button class="btn ghost" id="g-btn">${art("googleIcon")}<span>${t("google")}</span></button>
      <div class="row" style="margin:16px 0 4px"><hr class="hr grow" style="margin:0"><span class="muted small">${t("or")}</span><hr class="hr grow" style="margin:0"></div>
      <form id="f-auth">
        ${signup ? `<label class="lbl" for="dn">${t("display_name")}</label><input class="input" id="dn" maxlength="40" placeholder="${t("display_name_ph")}" autocomplete="name">` : ""}
        <label class="lbl" for="em">${t("email_or_user")}</label>
        <input class="input" id="em" required autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="${t("email_or_user_ph")}">
        <label class="lbl" for="pw">${t("password")}</label>
        <input class="input" id="pw" type="password" required minlength="8" autocomplete="${signup ? "new-password" : "current-password"}" placeholder="${t("password_ph")}">
        <div id="a-err"></div>
        <div style="height:16px"></div>
        <button class="btn" id="a-go">${signup ? t("signup") : t("login")}</button>
      </form>
      <p class="center" style="margin:12px 0 0"><a class="linkbtn" href="#/login${signup ? "" : "?m=signup"}">${signup ? t("have_account") : t("no_account")}</a></p>
      <hr class="hr"><p class="muted small center" style="margin:0">${t("login_note")}</p>
    </section>` }));
  const showErr = (k) => ($("#a-err").innerHTML = `<div class="err-box">${t(k)}</div>`);
  if (sessionStorage.getItem("sq_oauth_err")) { sessionStorage.removeItem("sq_oauth_err"); showErr("err_google_fail"); }
  $("#g-btn").addEventListener("click", async () => {
    try {
      const s = await fetch(SUPABASE_URL + "/auth/v1/settings", { headers: { apikey: SUPABASE_ANON_KEY } }).then((r) => r.json());
      if (!s?.external?.google) return showErr("err_google_off");
    } catch {}
    const { error } = await (await getSb()).auth.signInWithOAuth({ provider: "google", options: { redirectTo: baseUrl() } });
    if (error) showErr("err_google_off");
  });
  $("#f-auth").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = toEmail($("#em").value); const pw = $("#pw").value;
    if (id.error) return showErr(id.error);
    if (pw.length < 8) return showErr("err_pw");
    $("#a-go").disabled = true;
    try {
      if (signup) {
        const dn = ($("#dn")?.value || "").trim() || id.username || id.email.split("@")[0];
        const sb = await getSb();
        const { data, error } = await sb.auth.signUp({ email: id.email, password: pw, options: { data: { display_name: dn, username: id.username || null } } });
        if (error) return showErr(/already|registered|exists/i.test(error.message) ? "err_exists" : /password/i.test(error.message) ? "err_pw" : "err_generic");
        if (!data.session) { const r = await sb.auth.signInWithPassword({ email: id.email, password: pw }); if (r.error) return showErr("err_generic"); }
      } else {
        const { error } = await (await getSb()).auth.signInWithPassword({ email: id.email, password: pw });
        if (error) return showErr(/rate|many/i.test(error.message) ? "err_rate" : "err_cred");
      }
      location.hash = "#/events";
    } finally { const b = $("#a-go"); if (b) b.disabled = false; }
  });
}
async function needHost() {
  const u = await currentUser();
  if (!u) { location.hash = "#/login"; return null; }
  return u;
}

// ---------- my events ----------
async function viewEvents() {
  const u = await needHost(); if (!u) return;
  render(shell({ hero: "small", back: "#/", page: "events", body: spinner() }));
  let evs = [];
  try { evs = (await call("my_events", {}, { host: true })).events; }
  catch (e) { if (e.code === "login_required") { await (await getSb()).auth.signOut(); location.hash = "#/login"; return; } throw e; }
  const groups = { live: [], upcoming: [], ended: [] };
  for (const e of evs) groups[evStatus(e)].push(e);
  groups.upcoming.sort((a, b) => a.ends_at.localeCompare(b.ends_at));
  // v1.0.29: a shell theme may draw each event as its own strip (Darkroom: a film negative with the event's thumbs,
  // e.thumbs from my_events, else empty frames); themes without eventStrip keep the camera icon
  const item = (e) => {
    const strip = art("eventStrip", e.purged ? [] : (e.thumbs || []), e.code);
    return `
    <a class="evitem${strip ? " has-strip" : ""}" href="#/ev/${e.code}">
      ${strip || `<div class="ev-ic">${art("cameraArt")}</div>`}
      <div class="grow">
        <div class="ev-t">${esc(e.name)}</div>
        <div class="ev-s ev-date">${fmtDate(e.event_date)}</div>
        <div class="ev-s ev-nums"><span>${e.purged ? 0 : e.photos} ${t("photos")}</span> · <span>${e.cameras_used}/${e.cameras} ${t("cams_used")}</span></div>
        ${e.purged ? `<div class="ev-purge gone">${t("purged_t")}</div>` : e.ended ? `<div class="ev-purge">${t("purge_card", { time: fmtDateTime(e.purge_at) })}</div>` : ""}
        <div class="ev-p">${pill(e)}</div>
      </div>
    </a>`;
  };
  const sect = (k) => (groups[k].length ? `<div class="sect-t">${t(k).toUpperCase()}</div><div class="evlist">${groups[k].map(item).join("")}</div>` : "");
  render(shell({ hero: "small", back: "#/", page: "events", body: `
    <section class="card">
      <h1 style="margin:0">${t("my_events")}</h1>
      <p class="muted small" style="margin:6px 0 14px">${esc(displayName(u))}</p>
      <a class="btn" href="#/new">${t("new_event")}</a>
      ${evs.length ? sect("live") + sect("upcoming") + sect("ended") : `<div class="empty">${art("cameraArt")}<p>${t("no_events")}</p></div>`}
      <hr class="hr"><button class="linkbtn" id="logout">${t("logout")}</button>
    </section>` }));
  $("#logout").addEventListener("click", async () => { await (await getSb()).auth.signOut(); location.hash = "#/"; });
}

// ---------- event theme picker (v1.0.13; host: new event form + Settings tab) ----------
// One card per theme (v1.0.25: four) with a mini preview drawn by each theme itself, whatever theme the page currently shows.
function themePickerHTML(id, cur) {
  cur = THEME_IDS.includes(cur) ? cur : DEFAULT_THEME;
  return `<div class="tp-wrap"><div class="theme-pick" id="${id}" role="radiogroup" aria-labelledby="${id}-l">
    ${THEME_IDS.map((k) => `<button type="button" class="tp-card" role="radio" data-tid="${k}" aria-checked="${k === cur}" tabindex="${k === cur ? 0 : -1}">
      <span class="tp-prev" aria-hidden="true">${artOf(k, "themeThumb")}</span>
      <span class="tp-txt"><b>${t("theme_" + k)}</b></span>
      <span class="tp-ck" aria-hidden="true"></span></button>`).join("")}
  </div></div>`;
}
function themePicker(root, cur, onChange) {
  cur = THEME_IDS.includes(cur) ? cur : DEFAULT_THEME;
  const cards = $$(".tp-card", root);
  const set = (k, focus) => {
    cur = k;
    cards.forEach((b) => { const on = b.dataset.tid === k; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    onChange?.(k);
  };
  cards.forEach((b, i) => {
    b.addEventListener("click", () => set(b.dataset.tid));
    b.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      e.preventDefault(); set(cards[(i + d + cards.length) % cards.length].dataset.tid, true);
    });
  });
  return { get: () => cur };
}

// ---------- create event ----------
async function viewCreate() {
  const u = await needHost(); if (!u) return;
  render(shell({ hero: "small", back: "#/events", page: "newev", body: `
    <section class="card">
      <h1>${t("create_title")}</h1>
      <form id="f-new">
        <label class="lbl" for="n">${t("ev_name")}</label>
        ${nameField("n", EVENT_NAME_MAX, t("ev_name_ph"))}
        <div class="grid2">
          <div><label class="lbl" for="d">${t("ev_date")}</label><input class="input" id="d" type="date" required value="${todayMYT()}" min="${todayMYT()}"></div>
          <div><label class="lbl" for="et">${t("ev_end")}</label><input class="input" id="et" type="time" required value="23:00"></div>
        </div>
        <p class="hint">${t("ev_end_hint")}</p>
        <label class="check small"><input type="checkbox" id="nd"> <span>${t("next_day")}</span></label>
        <label class="lbl" for="cams">${t("ev_cams")}</label>
        <div class="stepper"><button type="button" class="btn ghost sm" data-step="-5" data-for="cams">−</button>
          <input class="input" id="cams" type="number" inputmode="numeric" min="1" max="200" value="50" required>
          <button type="button" class="btn ghost sm" data-step="5" data-for="cams">+</button></div>
        <label class="lbl" for="shots">${t("ev_shots")}</label>
        <div class="stepper"><button type="button" class="btn ghost sm" data-step="-1" data-for="shots">−</button>
          <input class="input" id="shots" type="number" inputmode="numeric" min="1" max="100" value="24" required>
          <button type="button" class="btn ghost sm" data-step="1" data-for="shots">+</button></div>
        <label class="lbl">${t("reveal")}</label>
        <div class="seg">
          <label><input type="radio" name="rv" value="after" checked><span>${t("reveal_after")}</span></label>
          <label><input type="radio" name="rv" value="instant"><span>${t("reveal_instant")}</span></label>
        </div>
        <label class="lbl" id="tp-new-l">${t("theme_title")}</label>
        ${themePickerHTML("tp-new", DEFAULT_THEME)}
        <label class="check album-check"><input type="checkbox" id="sa" checked> <span><b>${t("shared_album_lbl")}</b></span></label>
        <p class="purge-note">${t("purge_rule")}</p>
        <div id="c-err"></div>
        <div style="height:18px"></div>
        <button class="btn" id="c-go">${t("create_btn")}</button>
      </form>
    </section>` }));
  $$("[data-step]").forEach((b) => b.addEventListener("click", () => {
    const i = $("#" + b.dataset.for); const v = Math.min(+i.max, Math.max(+i.min, (+i.value || 0) + +b.dataset.step)); i.value = v;
  }));
  const tpick = themePicker($("#tp-new"), DEFAULT_THEME);
  const countN = bindCounter("n", EVENT_NAME_MAX);
  $("#f-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const go = $("#c-go"); go.disabled = true; go.textContent = t("creating");
    try {
      const r = await call("create_event", {
        name: (($("#n").value = tidyName($("#n").value)), countN(), $("#n").value), event_date: $("#d").value, end_time: $("#et").value, end_next_day: $("#nd").checked,
        cameras: +$("#cams").value, shots: +$("#shots").value, reveal: $("input[name=rv]:checked").value, theme: tpick.get(),
        shared_album: $("#sa").checked,
      }, { host: true });
      rememberTheme(r.event.code, r.event.theme);
      location.hash = `#/ev/${r.event.code}?new`;
    } catch (err) {
      $("#c-err").innerHTML = `<div class="err-box">${errMsg(err)}</div>`; go.disabled = false; go.textContent = t("create_btn");
    }
  });
}

// ---------- host dashboard ----------
async function viewHost(code, tab) {
  const u = await needHost(); if (!u) return;
  render(shell({ hero: "small", back: "#/events", body: spinner() }));
  let stopCd = null;
  let data, sel = null; // sel: Set of selected photo ids while the gallery is in select mode
  const load = async () => { data = await call("host_event", { code }, { host: true }); };
  try { await load(); } catch (e) {
    if (e.code === "login_required") { location.hash = "#/login"; return; }
    render(shell({ hero: "small", back: "#/events", body: `<div class="card"><div class="err-box">${errMsg(e)}</div></div>` })); return;
  }
  const draw = () => {
    const ev = data.event;
    applyTheme(ev.theme); rememberTheme(code, ev.theme); // the dashboard + gallery show the event's own theme (v1.0.13)
    const nPhotos = data.stats.photos;
    render(shell({ hero: "small", back: "#/events", page: "dash", body: `
      <div class="dash-side">
      <section class="card">
        <div class="headrow"><h1 class="ev-name">${esc(ev.name)}</h1>${pill(ev)}</div>
        <p class="muted small" style="margin:0 0 14px">${fmtDate(ev.event_date)} · ${ev.ended ? t("ended_at") + " " + fmtDateTime(ev.closed_at || ev.ends_at) : t("ends") + " " + fmtDateTime(ev.ends_at)} · <span class="pixel" style="font-size:11px">${ev.code}</span></p>
        <div class="stats">
          <div class="stat"><b>${ev.cameras_used}/${ev.cameras}</b><span>${t("cams_used")}</span></div>
          <div class="stat"><b>${data.stats.shots_taken}</b><span>${t("shots_taken")}</span></div>
          <div class="stat"><b>${ev.cameras_left}</b><span>${t("cams_left")}</span></div>
        </div>
        ${ev.purged ? `<div class="purge-box gone" id="purgebox"><b>${t("purged_t")}</b><p>${t("purged_host", { time: fmtDateTime(ev.purged_at || ev.purge_at) })}</p></div>`
          : ev.ended ? `<div class="purge-box" id="purgebox" role="status"><p>${t("purge_banner", { time: fmtDateTime(ev.purge_at) })}</p>
            <div class="purge-row"><span class="purge-left" data-left="${esc(ev.purge_at)}"></span>
            <button class="btn sm" id="pzip" ${nPhotos ? "" : "disabled"}>${art("icon", "dl")} ${t("purge_zip")}</button></div>
            <div id="pzipbar" hidden><div class="bar"><i></i></div><p class="small muted center" id="pziptxt"></p></div></div>` : ""}
      </section>
      <div class="tabs noprint" role="tablist">
        ${["qr", "gallery", "settings"].map((k) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t("tab_" + k)}${k === "gallery" ? ` (${nPhotos})` : ""}</button>`).join("")}
      </div>
      </div>
      <section class="card dash-main tab-${tab}" id="tabbody"></section>` }));
    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; sel = null; history.replaceState(null, "", `#/ev/${code}?tab=${tab}`); draw(); }));
    ({ qr: drawQR, gallery: drawGallery, settings: drawSettings })[tab]?.($("#tabbody"));
    stopCd?.(); stopCd = $("[data-left]") ? startCountdowns() : null;
    const pz = $("#pzip");
    if (pz) pz.onclick = () => { const flat = []; data.guests.forEach((g) => g.photos.forEach((p) => flat.push({ ...p, guest: g.name }))); zipPhotos(flat, data.event.name, "pzipbar", "pziptxt"); };
  };

  function drawQR(el) {
    const ev = data.event; const link = guestLink(ev.code);
    el.innerHTML = `
      <h2 class="center">${t("scan_me")}</h2>
      <div class="qrbox"><canvas id="qr"></canvas></div>
      <div class="codebig">${ev.code}</div>
      <p class="center muted small">${t("event_code")}</p>
      <div class="linkline" id="lnk">${esc(link)}</div>
      <div class="btngrid noprint">
        <button class="btn ghost sm" id="cp">${t("copy_link")}</button>
        <a class="btn ok sm" id="wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(t("wa_text", { name: ev.name }) + "\n" + link)}">${t("share_wa")}</a>
        <button class="btn sm" id="png">${t("dl_qr")}</button>
        <button class="btn ghost sm" id="pr">${t("print")}</button>
      </div>`;
    drawQrCanvas($("#qr"), link, 10).catch(() => {});
    $("#cp").onclick = async () => { try { await navigator.clipboard.writeText(link); toast(t("copied")); } catch { selectText($("#lnk")); } };
    $("#png").onclick = () => posterPNG(ev, link);
    $("#pr").onclick = () => window.print();
  }

  // gallery (v1.0.12: host can delete photos: trash in the viewer, "Pilih" select mode for bulk / per-guest delete)
  function eventLive() { const ev = data.event; return !ev.ended && Date.now() < new Date(ev.ends_at).getTime(); }
  async function deletePhotos(ids) {
    if (!ids.length) return false;
    const ok = await confirmDialog(t("del_confirm", { n: ids.length }), { danger: true, okText: t("del_ok"), icon: art("icon", "trash"), note: eventLive() ? t("del_refund") : "" });
    if (!ok) return false;
    let gone = [], refund = false;
    try {
      for (let i = 0; i < ids.length; i += 200) {
        const r = await call("delete_photos", { code, photo_ids: ids.slice(i, i + 200) }, { host: true });
        gone = gone.concat(r.ids || []); refund = refund || !!r.refund;
      }
    } catch (e) { toast(errMsg(e), true); if (!gone.length) return false; }
    // update the gallery in place (no reload): photos, counts, refunded shots
    const set = new Set(gone);
    data.guests.forEach((g) => {
      const n = g.photos.filter((p) => set.has(p.id)).length;
      g.photos = g.photos.filter((p) => !set.has(p.id));
      if (refund && n) g.shots_used = Math.max(0, g.shots_used - n);
    });
    data.stats.photos = data.guests.reduce((a, g) => a + g.photos.length, 0);
    data.stats.shots_taken = data.guests.reduce((a, g) => a + g.shots_used, 0);
    sel?.forEach((id) => { if (set.has(id)) sel.delete(id); });
    if (sel && !data.stats.photos) sel = null;
    refreshDash();
    toast(t("del_done", { n: gone.length }));
    return true;
  }
  function refreshDash() { // redraw the gallery + counters without re-rendering the page (keeps scroll)
    const y = window.scrollY;
    const tb = $('[data-tab="gallery"]'); if (tb) tb.textContent = `${t("tab_gallery")} (${data.stats.photos})`;
    const sv = $$(".stats .stat b"); if (sv[1]) sv[1].textContent = data.stats.shots_taken;
    if (tab === "gallery") drawGallery($("#tabbody"));
    window.scrollTo(0, y);
  }

  function drawGallery(el) {
    const withPhotos = data.guests.filter((g) => g.photos.length);
    const flat = []; data.guests.forEach((g) => g.photos.forEach((p) => flat.push({ ...p, guest: g.name })));
    const selecting = !!sel;
    el.classList.toggle("selecting", selecting);
    const top = selecting ? `
      <div class="selbar noprint" role="toolbar">
        <span class="sel-n" id="seln" aria-live="polite">${sel.size ? t("sel_n", { n: sel.size }) : t("sel_hint")}</span>
        <div class="sel-btns"><button class="btn danger sm grow" id="seldel" ${sel.size ? "" : "disabled"}>${art("icon", "trash")} ${t("del_n", { n: sel.size })}</button>
        <button class="btn ghost sm" id="selx">${t("sel_cancel")}</button></div>
      </div>` : `
      <div class="row noprint galbar" style="margin-bottom:14px">
        <button class="btn sm grow" id="zipall" ${flat.length ? "" : "disabled"}>${art("icon", "dl")} ${t("dl_all")}</button>
        <button class="btn ghost sm" id="selon" ${flat.length ? "" : "disabled"}>${t("sel_mode")}</button>
        <button class="btn ghost sm icon-sm" id="rf" aria-label="refresh">↻</button>
      </div>
      <div id="zipbar" hidden><div class="bar"><i></i></div><p class="small muted center" id="ziptxt"></p></div>`;
    const allSel = (g) => g.photos.every((p) => sel.has(p.id));
    el.innerHTML = `${data.event.purged && !flat.length ? "" : top}
      ${withPhotos.length ? withPhotos.map((g) => `
        <div class="guest-sec">
          <div class="guest-h"><b>${esc(g.name)}${data.event.shared_album && g.share_mode === "event" ? ` <span class="shared-badge">${t("shared_badge")}</span>` : ""}</b><span class="gh-r"><span class="muted small">${t("guest_n", { n: g.photos.length })}</span>
            ${selecting ? `<button class="btn ghost sm" data-selg="${g.id}" aria-pressed="${allSel(g)}">${allSel(g) ? t("sel_none") : t("sel_all")}</button>`
              : `<button class="btn ghost sm" data-zip="${g.id}">${t("dl_guest")}</button>`}</span></div>
          <div class="thumbs">${g.photos.map((p) => `<button class="thumb${selecting && sel.has(p.id) ? " on" : ""}" data-pid="${p.id}"${selecting ? ` aria-pressed="${sel.has(p.id)}"` : ""}><img loading="lazy" src="${esc(p.thumb)}" alt=""><span class="n">${p.seq}</span>${selecting ? `<span class="ck" aria-hidden="true"></span>` : ""}</button>`).join("")}</div>
        </div>`).join("") : `<div class="empty">${art("cameraArt")}<p>${data.event.purged ? t("purged_host", { time: fmtDateTime(data.event.purged_at || data.event.purge_at) }) : t("no_photos")}</p></div>`}
      ${data.guests.filter((g) => !g.photos.length).length ? `<p class="muted small">${t("guests")}: ${data.guests.filter((g) => !g.photos.length).map((g) => esc(g.name)).join(", ")} (0)</p>` : ""}`;
    if (selecting) {
      const upd = () => {
        $$("[data-pid]", el).forEach((b) => { const on = sel.has(b.dataset.pid); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
        $$("[data-selg]", el).forEach((b) => { const g = data.guests.find((x) => x.id === b.dataset.selg); const a = allSel(g); b.textContent = a ? t("sel_none") : t("sel_all"); b.setAttribute("aria-pressed", String(a)); });
        $("#seln").textContent = sel.size ? t("sel_n", { n: sel.size }) : t("sel_hint");
        const d = $("#seldel"); d.disabled = !sel.size; d.innerHTML = `${art("icon", "trash")} ${t("del_n", { n: sel.size })}`;
      };
      $$("[data-pid]", el).forEach((b) => b.onclick = () => { const id = b.dataset.pid; sel.has(id) ? sel.delete(id) : sel.add(id); upd(); });
      $$("[data-selg]", el).forEach((b) => b.onclick = () => { const g = data.guests.find((x) => x.id === b.dataset.selg); const a = allSel(g); g.photos.forEach((p) => a ? sel.delete(p.id) : sel.add(p.id)); upd(); });
      $("#selx").onclick = () => { sel = null; drawGallery(el); };
      $("#seldel").onclick = () => deletePhotos([...sel]);
      return;
    }
    $$("[data-pid]", el).forEach((b) => b.onclick = () => viewer(flat, flat.findIndex((p) => p.id === b.dataset.pid), data.event.name,
      { onDelete: async (p) => deletePhotos([p.id]) }));
    if (!$("#selon", el)) return; // v1.0.20: purged event, no toolbar
    $("#selon").onclick = () => { sel = new Set(); drawGallery(el); };
    $("#rf").onclick = async () => { await load(); draw(); };
    $("#zipall").onclick = () => zipPhotos(flat, data.event.name);
    $$("[data-zip]", el).forEach((b) => b.onclick = () => { const g = data.guests.find((x) => x.id === b.dataset.zip); zipPhotos(g.photos.map((p) => ({ ...p, guest: g.name })), data.event.name + " - " + g.name); });
  }

  function drawSettings(el) {
    const ev = data.event;
    const endPast = new Date(ev.ends_at).getTime() <= Date.now();
    el.innerHTML = `
      <h3>${t("status")}: ${t(evStatus(ev))}</h3>
      <p class="muted small">${t("ends")}: ${fmtDateTime(ev.ends_at)} · ${t("reveal")}: ${ev.reveal === "after" ? t("reveal_after") : t("reveal_instant")} · ${t("shots_each", { n: ev.shots })}</p>
      <p class="purge-note">${ev.purged ? t("purged_host", { time: fmtDateTime(ev.purged_at || ev.purge_at) }) : ev.ended ? t("purge_set", { time: fmtDateTime(ev.purge_at) }) : t("purge_rule")}</p>
      ${!ev.ended ? `<button class="btn dark" id="close">${t("close_early")}</button>` : ""}
      ${ev.purged ? "" : `${ev.closed_at && !endPast ? `<button class="btn ghost" id="reopen">${t("reopen")}</button>` : ""}
      <label class="lbl">${t("extend")}</label>
      <div class="row wrap">${[[30, "30 " + t("min")], [60, "1 " + t("hour")], [180, "3 " + t("hour")]].map(([m, l]) => `<button class="btn ghost sm grow" data-ext="${m}">+${l}</button>`).join("")}</div>
      <label class="lbl" for="addn">${t("add_cams")}</label>
      <div class="row addrow"><input class="input grow" id="addn" type="number" inputmode="numeric" min="1" max="200" value="10"><button class="btn sm" id="addc">${t("add")}</button></div>`}
      <hr class="hr">
      <label class="lbl" for="rn">${t("ev_name")}</label>
      <div class="row addrow"><div class="grow">${nameField("rn", EVENT_NAME_MAX, t("ev_name_ph"), ev.name)}</div><button class="btn sm" id="rn-save" disabled>${t("shared_album_save")}</button></div>
      <hr class="hr">
      <h3 id="tp-set-l">${t("theme_title")}</h3>
      ${themePickerHTML("tp-set", ev.theme)}
      <button class="btn sm" id="tp-save" disabled>${t("theme_save")}</button>
      <hr class="hr">
      <label class="check album-check"><input type="checkbox" id="sa-set" ${ev.shared_album ? "checked" : ""}> <span><b>${t("shared_album_lbl")}</b></span></label>
      <hr class="hr">
      <button class="btn danger" id="del">${t("delete_ev")}</button>`;
    const upd = async (body) => {
      try { const r = await call("update_event", { code, ...body }, { host: true }); data.event = r.event; await load(); draw(); toast("✓"); }
      catch (e) { toast(errMsg(e), true); }
    };
    $("#close")?.addEventListener("click", async () => { if (await confirmDialog(t("close_confirm"))) upd({ close: true }); });
    $("#reopen")?.addEventListener("click", () => upd({ reopen: true }));
    $$("[data-ext]", el).forEach((b) => b.onclick = () => upd({ extend_minutes: +b.dataset.ext }));
    if ($("#addc")) $("#addc").onclick = () => upd({ add_cameras: +$("#addn").value });
    const savedTheme = THEME_IDS.includes(ev.theme) ? ev.theme : DEFAULT_THEME;
    const tpick = themePicker($("#tp-set"), savedTheme, (k) => { $("#tp-save").disabled = k === savedTheme; });
    $("#tp-save").onclick = () => upd({ theme: tpick.get() });
    const countR = bindCounter("rn", EVENT_NAME_MAX); // v1.0.24: rename, max 60
    $("#rn").oninput = () => { countR(); const v = tidyName($("#rn").value); $("#rn-save").disabled = !v || v === ev.name; };
    $("#rn-save").onclick = () => { const v = tidyName($("#rn").value); if (v) upd({ name: v }); };
    $("#sa-set").onchange = (e) => upd({ shared_album: e.target.checked }); // v1.0.21+: master switch, applies at once
    $("#del").onclick = async () => {
      const v = await confirmDialog(t("delete_confirm", { code: ev.code }), { input: "", danger: true });
      if (!v) return;
      try { await call("delete_event", { code, confirm: v }, { host: true }); toast(t("deleted")); location.hash = "#/events"; }
      catch (e) { toast(errMsg(e), true); }
    };
  }

  draw();
  idle(() => loadScript("vendor/qrcode.js").catch(() => {}));
  const timer = setInterval(async () => { if (tab === "gallery" && !sel && !$(".modal") && !$(".dialog") && document.visibilityState === "visible") { try { await load(); draw(); } catch {} } }, 45000);
  cleanup = () => { clearInterval(timer); stopCd?.(); };
}

function selectText(el) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }

async function drawQrCanvas(canvas, text, scale) {
  await loadScript("vendor/qrcode.js"); // v1.0.18: loaded when a QR is first drawn
  const qr = window.qrcode(0, "M"); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), m = 2, size = (n + m * 2) * scale;
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size); ctx.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + m) * scale, (r + m) * scale, scale, scale);
  return canvas;
}

async function posterPNG(ev, link) {
  const P = art("poster");
  try { await document.fonts.load(`32px ${P.font}`); await document.fonts.load(`900 32px ${P.body}`); if (P.script) await document.fonts.load(`32px ${P.script}`); } catch {}
  const W = 1080, H = 1600, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  if (P.draw) { // v1.0.19: a theme can lay out its own poster (wedding)
    const qr = await drawQrCanvas(document.createElement("canvas"), link, 16);
    await P.draw(x, { W, H, name: ev.name, code: ev.code, link, qr, scan: t("scan_me"), date: fmtDate(ev.event_date), wrap, roundRect });
    c.toBlob((b) => saveBlob(b, `SnapQuest-${ev.code}.png`), "image/png");
    return;
  }
  x.fillStyle = P.bg; x.fillRect(0, 0, W, H); x.fillStyle = P.band; x.fillRect(0, H * 0.55, W, H * 0.45);
  // camera art
  const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(art("cameraArt"));
  await img.decode().catch(() => {});
  x.imageSmoothingEnabled = !!P.smooth; try { x.drawImage(img, W / 2 - 150, 40, 300, 194); } catch {}
  x.textAlign = "center"; x.fillStyle = P.title || P.ink;
  x.font = `900 64px ${P.body}, sans-serif`;
  wrap(x, ev.name, W / 2, 310, W - 120, 72);
  // card
  const cw = 680, cx = (W - cw) / 2, cy = 390, ch = cw + 170;
  x.fillStyle = P.ink; roundRect(x, cx, cy + 12, cw, ch, 36); x.fill();
  x.fillStyle = P.card; roundRect(x, cx, cy, cw, ch, 36); x.fill(); x.lineWidth = 8; x.strokeStyle = P.ink; x.stroke();
  const q = await drawQrCanvas(document.createElement("canvas"), link, 16);
  x.drawImage(q, cx + 40, cy + 40, cw - 80, cw - 80);
  x.fillStyle = P.ink; x.font = `48px ${P.font}, monospace`; x.fillText(ev.code, W / 2, cy + cw + 30);
  x.font = `800 30px ${P.body}, sans-serif`; x.fillText(link.replace(/^https?:\/\//, ""), W / 2, cy + cw + 100);
  x.fillStyle = P.accent; roundRect(x, 120, H - 230, W - 240, 120, 24); x.fill(); x.strokeStyle = P.ink; x.stroke();
  x.fillStyle = P.ink; x.font = `900 50px ${P.body}, sans-serif`; x.fillText(t("scan_me"), W / 2, H - 152);
  c.toBlob((b) => saveBlob(b, `SnapQuest-${ev.code}.png`), "image/png");
}
function roundRect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function wrap(x, text, cx, y, maxW, lh) {
  const words = String(text).split(" "); let line = ""; const lines = [];
  for (const w of words) { const tst = line ? line + " " + w : w; if (x.measureText(tst).width > maxW && line) { lines.push(line); line = w; } else line = tst; }
  lines.push(line); lines.slice(0, 2).forEach((l, i) => x.fillText(l, cx, y + i * lh - (lines.length > 1 ? lh / 2 : 0)));
}
async function saveBlob(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (isTouch() && navigator.canShare?.({ files: [file] }) && blob.size < 30e6) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60) || "photo";

function viewer(list, idx, title, { onDelete = null, fname = null } = {}) {
  if (idx < 0) return;
  const m = document.createElement("div"); m.className = "modal"; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); document.body.appendChild(m);
  const key = (e) => {
    if (!m.isConnected) return document.removeEventListener("keydown", key);
    if ($(".dialog")) return;
    if (e.key === "Escape") { m.remove(); document.removeEventListener("keydown", key); }
    else if (e.key === "ArrowLeft" && idx) { idx--; show(); }
    else if (e.key === "ArrowRight" && idx < list.length - 1) { idx++; show(); }
  };
  document.addEventListener("keydown", key);
  const show = () => {
    const p = list[idx];
    m.innerHTML = `
      <div class="mbar"><div class="t">${esc(p.guest || title)} · #${p.seq}</div>
        <div class="row">${onDelete ? `<button class="btn danger sm icon-sm" id="vdel" aria-label="${t("del_one")}" title="${t("del_one")}">${art("icon", "trash")}</button>` : ""}<button class="btn sm icon-sm" id="vdl" aria-label="${t("download")}">${art("icon", "dl")}</button><button class="btn ghost sm icon-sm" id="vx" aria-label="close">✕</button></div></div>
      <div class="mimg"><img src="${esc(p.url)}" alt=""></div>
      <div class="mnav"><button class="btn ghost" id="vp" ${idx ? "" : "disabled"}>${t("prev")}</button><button class="btn ghost" id="vn" ${idx < list.length - 1 ? "" : "disabled"}>${t("next")}</button></div>`;
    $("#vx", m).onclick = () => { m.remove(); document.removeEventListener("keydown", key); };
    if (onDelete) $("#vdel", m).onclick = async () => {
      if (!(await onDelete(p))) return;
      list.splice(idx, 1);
      if (!list.length) { m.remove(); document.removeEventListener("keydown", key); return; }
      if (idx >= list.length) idx = list.length - 1;
      show();
    };
    $("#vp", m).onclick = () => { idx--; show(); };
    $("#vn", m).onclick = () => { idx++; show(); };
    $("#vdl", m).onclick = async () => { const b = await fetch(p.url).then((r) => r.blob()); saveBlob(b, fname ? fname(p) : `${safeName(p.guest || title)}-${String(p.seq).padStart(2, "0")}.jpg`); };
    let sx = null; const im = $(".mimg", m);
    im.addEventListener("touchstart", (e) => (sx = e.touches[0].clientX), { passive: true });
    im.addEventListener("touchend", (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; if (dx > 60 && idx) { idx--; show(); } else if (dx < -60 && idx < list.length - 1) { idx++; show(); } sx = null; });
  };
  show();
}

async function zipPhotos(list, name, barId = "zipbar", txtId = "ziptxt") {
  if (!list.length) return;
  await loadScript("vendor/jszip.min.js");
  const bar = $("#" + barId), txt = $("#" + txtId); if (bar) bar.hidden = false;
  const zip = new window.JSZip(); let done = 0;
  const upd = () => { if (bar) { $("i", bar).style.width = (100 * done / list.length) + "%"; txt.textContent = t("zipping", { n: done, t: list.length }); } };
  upd();
  const q = [...list];
  const worker = async () => { while (q.length) { const p = q.shift(); try { const b = await fetch(p.url).then((r) => r.blob()); zip.file(`${safeName(p.guest)}/${String(p.seq).padStart(2, "0")}.jpg`, b); } catch {} done++; upd(); } };
  await Promise.all([1, 2, 3, 4].map(worker));
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  if (bar) bar.hidden = true;
  saveBlob(blob, safeName(name) + ".zip");
}

// ---------- guest: event page / join ----------
async function viewGuestEvent(code) {
  code = String(code || "").toUpperCase();
  if (guestToken(code)) { location.hash = `#/e/${code}/cam`; return; }
  render(shell({ body: spinner() }));
  let ev;
  try { ev = (await call("event_public", { code })).event; }
  catch (e) {
    if (e.code === "event_not_found") inst.forgetLast(code);
    render(shell({ back: "#/", body: `<div class="card"><div class="err-box">${errMsg(e)}</div><a class="btn ghost" href="#/">OK</a></div>` })); return;
  }
  await useTheme(ev.theme); rememberTheme(code, ev.theme);
  if (ev.purged) return purgedScreen(ev);
  idle(() => camModules().catch(() => {})); // the camera opens next
  const blocked = ev.ended ? t("ev_over") : ev.cameras_left <= 0 ? t("no_cams") : "";
  // v1.0.16: install step BEFORE the name (iOS Home Screen apps do not share Safari's storage)
  if (!blocked && await inst.shouldShowInstall(code)) {
    if (!location.hash.startsWith(`#/e/${code}`)) return; // navigated away meanwhile
    await viewInstall(code, ev);
  }
  if (!location.hash.replace(/^#\/?/, "").match(new RegExp(`^e/${code}$`, "i"))) return;
  render(shell({ body: `
    <section class="card">
      <p class="muted" style="margin:0 0 4px">${t("welcome")}</p>
      <h1 style="overflow-wrap:anywhere">${esc(ev.name)}</h1>
      <p class="muted small">${fmtDate(ev.event_date)} · ${t("ends")} ${fmtTime(ev.ends_at)}</p>
      <div class="row wrap" style="margin-bottom:6px"><span class="pill">${t("cams_avail", { n: ev.cameras_left })}</span><span class="pill">${t("shots_each", { n: ev.shots })}</span></div>
      <p class="small">${ev.reveal === "after" ? t("reveal_note_after", { time: fmtDateTime(ev.reveal_at) }) : t("reveal_note_instant")}</p>
      ${blocked ? `<div class="err-box">${blocked}</div>` : `
      <form id="f-join">
        <label class="lbl" for="gn">${t("your_name")}</label>
        ${nameField("gn", GUEST_NAME_MAX, t("your_name_ph"))}
        <div id="j-err"></div><div style="height:16px"></div>
        <button class="btn" id="j-go">${t("get_camera")}</button>
      </form>`}
      <p class="center" style="margin:12px 0 0"><a class="linkbtn small" href="#/recover/${code}">${t("have_recovery")}</a></p>
    </section>` }));
  const gn = $("#gn"), count = bindCounter("gn", GUEST_NAME_MAX); // v1.0.24: live counter
  $("#f-join")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const b = $("#j-go");
    const nm = tidyName(gn.value); gn.value = nm; count();
    if (!nm) { gn.focus(); return; }
    b.disabled = true;
    try {
      const r = await call("join", { code, name: nm });
      setGuestToken(code, r.gt); localStorage.setItem("sq_rc_" + code, r.recovery_code);
      location.hash = ev.shared_album ? `#/e/${code}/share` : `#/e/${code}/cam`; // v1.0.21+: pick photo sharing once, after the name
    } catch (err) { $("#j-err").innerHTML = `<div class="err-box">${errMsg(err)}</div>`; b.disabled = false; }
  });
}

// ---------- guest: install to home screen (v1.0.16) ----------
function viewInstall(code, ev) {
  return new Promise((done) => {
    const p = inst.platform();
    const link = guestLink(code);
    if (p.startsWith("ios")) history.replaceState(null, "", location.pathname + "?e=" + code + "#/e/" + code); // the URL iOS saves
    const linkRow = `<div class="linkline inst-lnk" id="inst-lnk">${esc(link)}</div>
      <button class="btn ghost sm inst-cp" id="inst-cp" type="button">${t("copy_link")}</button>`;
    let mid = "";
    if (p === "android") {
      const inapp = inst.androidInApp();
      mid = `<div class="inst-hero">${art("installArt", "android")}</div>
        <button class="btn" id="inst-go" type="button" hidden>${art("icon", "dl")}<span>${t("install")}</span></button>
        <div class="inst-status" id="inst-status" role="status" hidden></div>
        <p class="inst-hint" id="inst-manual">${inapp ? t("inst_android_inapp") : t("inst_manual")}</p>
        ${inapp ? linkRow : ""}`;
    } else if (p === "ios-safari") {
      // v1.0.17: Hale's real iOS 26 Safari screenshots (dark mode), target row highlighted in the image. Step 4 is text only.
      const shots = [["ios-1-share", 346], ["ios-2-more", 269], ["ios-3-home", 177]];
      mid = `<ol class="inst-steps" aria-label="${esc(t("inst_steps_label"))}">
        ${[1, 2, 3, 4].map((n) => { const s = shots[n - 1];
          return `<li class="inst-step inst-step-shot"><div class="inst-txt"><span class="inst-n" aria-hidden="true">${n}</span><p>${t("inst_ios_s" + n)}</p></div>
          ${s ? `<img class="inst-shot" src="img/install/${s[0]}.webp" width="640" height="${s[1]}" alt="${esc(t("inst_ios_alt" + n))}" decoding="async">` : ""}</li>`; }).join("")}
        </ol>
        <p class="inst-note">${t("inst_ios_after")}</p>`;
    } else {
      mid = `<div class="inst-hero">${art("installArt", "safari")}</div>
        <h2 class="inst-h2">${t("inst_ios_open")}</h2>
        <p class="inst-hint">${t(p === "ios-chrome" ? "inst_ios_chrome" : "inst_ios_inapp")}</p>
        ${linkRow}`;
    }
    render(shell({ hero: "small", body: `
      <section class="card inst" data-inst="${p}">
        <p class="muted inst-ev">${t("welcome")} <b>${esc(ev.name)}</b></p>
        <h1 class="inst-title">${t("inst_title")}</h1>
        ${mid}
        <button class="btn ghost inst-cont" id="inst-cont" type="button">${t("inst_continue")}</button>
        <label class="check inst-never"><input type="checkbox" id="inst-never"> <span>${t("inst_never")}</span></label>
      </section>` }));
    const go = $("#inst-go"), status = $("#inst-status"), manual = $("#inst-manual");
    const say = (k) => { if (!status) return; status.hidden = false; status.textContent = t(k); status.className = "inst-status " + (k === "inst_installed" ? "ok" : ""); };
    const sync = (what) => {
      if (!go) return;
      if (what === "installed" || inst.wasInstalled()) { go.hidden = true; if (manual) manual.hidden = true; say("inst_installed"); return; }
      const can = inst.hasPrompt(); go.hidden = !can; if (manual) manual.hidden = can;
    };
    sync();
    const off = inst.onInstallChange(sync);
    go?.addEventListener("click", async () => {
      go.disabled = true;
      const r = await inst.runPrompt();
      go.hidden = true; go.disabled = false;
      if (r === "accepted") say("inst_installed"); else { say("inst_dismissed"); if (manual) manual.hidden = true; }
    });
    $("#inst-cp")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(link); toast(t("copied")); } catch { selectText($("#inst-lnk")); } });
    const finish = () => { off(); cleanup = null; done(); };
    cleanup = () => off();
    $("#inst-cont").addEventListener("click", () => { inst.rememberChoice(code, $("#inst-never").checked); finish(); });
  });
}

async function viewRecover(code) {
  render(shell({ hero: "small", back: code ? `#/e/${code}` : "#/", body: `
    <section class="card">
      <h1>${t("recover_title")}</h1>
      <p class="muted small">${t("recovery_note")}</p>
      <form id="f-rc">
        <label class="lbl" for="rcode">${t("event_code")}</label>
        <input class="input code" id="rcode" required maxlength="8" value="${esc(code)}" autocapitalize="characters" autocomplete="off">
        <label class="lbl" for="rrc">${t("recovery_code")}</label>
        <input class="input code" id="rrc" required maxlength="12" placeholder="XXXX-XXXX" autocapitalize="characters" autocomplete="off">
        <div id="r-err"></div><div style="height:16px"></div>
        <button class="btn" id="r-go">${t("recover_btn")}</button>
      </form>
    </section>` }));
  $("#f-rc").addEventListener("submit", async (e) => {
    e.preventDefault(); const b = $("#r-go"); b.disabled = true;
    const c = $("#rcode").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    try {
      const r = await call("recover", { code: c, recovery_code: $("#rrc").value });
      setGuestToken(c, r.gt); location.hash = `#/e/${c}/cam`;
    } catch (err) { $("#r-err").innerHTML = `<div class="err-box">${errMsg(err)}</div>`; b.disabled = false; }
  });
}

async function guestState(code) {
  const gt = guestToken(code);
  if (!gt) { location.hash = `#/e/${code}`; return null; }
  try { const r = await call("guest_me", { gt }); saveGuest(code, gt, r); return r; }
  catch (e) {
    if (e.code === "guest_session_invalid") { clearGuestToken(code); forgetGuest(code); location.hash = `#/e/${code}`; return null; }
    throw e;
  }
}
// v1.0.18: last known camera state per event (event + guest, no photos) so a returning guest's camera draws at once;
// the shutter stays off until the server confirms it (see viewCamera)
const gmKey = (code) => "sq_gm_" + code;
function saveGuest(code, gt, r) { try { if (r?.event && r?.guest) localStorage.setItem(gmKey(code), JSON.stringify({ gt, event: r.event, guest: r.guest })); } catch {} }
function forgetGuest(code) { try { localStorage.removeItem(gmKey(code)); } catch {} }
function cachedGuest(code) {
  try { const v = JSON.parse(localStorage.getItem(gmKey(code)) || "null"); return v && v.event && v.guest && v.gt === guestToken(code) ? { event: v.event, guest: v.guest, photos: [] } : null; }
  catch { return null; }
}
const fmtRc = (rc) => String(rc || "").replace(/^(.{4})(.{4})$/, "$1-$2");

// ---------- guest: photo sharing choice (v1.0.21+) ----------
// share_mode "host" (default) = only the host sees the guest's photos; "event" = fellow guests of this event see them in "Album bersama".
const needsShareChoice = (st) => !!st?.event?.shared_album && !st.event.ended && !st.event.purged && st.guest?.share_chosen === false;
function shareSegHTML(name, cur) {
  return `<div class="seg col share-seg" role="radiogroup" aria-label="${t("share_q")}">
    <label><input type="radio" name="${name}" value="host" ${cur !== "event" ? "checked" : ""}><span>${t("share_host")}</span></label>
    <label><input type="radio" name="${name}" value="event" ${cur === "event" ? "checked" : ""}><span>${t("share_event")}</span></label>
  </div>`;
}
async function setShareMode(code, mode, st) {
  const r = await call("guest_share", { gt: guestToken(code), mode });
  if (st) { st.guest.share_mode = r.share_mode; st.guest.share_chosen = true; saveGuest(code, guestToken(code), st); }
  return r.share_mode;
}
async function viewShareChoice(code) {
  code = String(code || "").toUpperCase();
  render(shell({ body: spinner() }));
  const st = await guestState(code); if (!st) return;
  await useTheme(st.event.theme); rememberTheme(code, st.event.theme);
  if (st.event.purged) return purgedScreen(st.event);
  const next = st.event.ended ? `#/e/${code}/roll` : `#/e/${code}/cam`;
  if (!st.event.shared_album) { location.hash = next; return; }
  render(shell({ body: `
    <section class="card share-card">
      <p class="muted small names" style="margin:0 0 4px">${esc(st.event.name)} · ${esc(st.guest.name)}</p>
      <h1>${t("share_q")}</h1>
      <form id="f-share">
        ${shareSegHTML("sm", st.guest.share_mode)}
        <p class="hint">${t("share_note")}</p>
        <div id="s-err"></div>
        <div style="height:12px"></div>
        <button class="btn" id="s-go">${t("share_go")}</button>
      </form>
    </section>` }));
  $("#f-share").addEventListener("submit", async (e) => {
    e.preventDefault(); const b = $("#s-go"); b.disabled = true;
    try { await setShareMode(code, $("input[name=sm]:checked").value, st); location.hash = next; }
    catch (err) { $("#s-err").innerHTML = `<div class="err-box">${errMsg(err)}</div>`; b.disabled = false; }
  });
}

// ---------- guest: camera ----------
async function viewCamera(code) {
  code = String(code || "").toUpperCase();
  app.innerHTML = `<div class="cam"><div class="spinner"></div></div>`;
  const mods = camModules();
  // v1.0.18: draw from the cached state while guest_me is on its way (it was started by index.html); reconcile below
  let st = cachedGuest(code), fresh = null;
  if (st) fresh = guestState(code).then((r) => r, (err) => ({ err }));
  else { st = await guestState(code); if (!st) return; }
  const [{ Camera, fromFile, click }, { FILTERS, DEFAULT_FILTER, newLeak, loadStampFonts }, { Preview }] = await mods;
  if (!location.hash.toUpperCase().startsWith(`#/E/${code}/CAM`)) return; // navigated away meanwhile
  await useTheme(st.event.theme); rememberTheme(code, st.event.theme);
  if (st.event.purged) return purgedScreen(st.event);
  if (needsShareChoice(st)) { location.hash = `#/e/${code}/share`; return; } // v1.0.21+: not picked yet (=== false: old caches wait for the server)
  let confirmed = !fresh; // shutter off until the server state is in
  let serverLeft = st.guest.shots_left;
  const unreserved = async () => (await pending(code)).filter((i) => !i.photo_id).length;
  let left = serverLeft - (await unreserved());
  const touch = isTouch();
  app.innerHTML = `
    <div class="cam">
      <div class="cam-top">
        <div class="ev"><b>${esc(st.event.name)}</b><span>${esc(st.guest.name)}</span></div>
        <div class="counter" aria-live="polite"><b id="cnt">${String(Math.max(0, left)).padStart(2, "0")}</b><span>${t("shots_left")}</span></div>
      </div>
      <div class="viewfinder">
        <video id="vid" playsinline webkit-playsinline muted autoplay></video>
        <canvas class="pv" id="pv" aria-hidden="true"></canvas>
        <div class="vf-corners"><i></i><i></i><i></i><i></i></div>
        ${art("osd")}
        <div class="fbar" id="fbar" role="radiogroup" aria-label="${t("filter")}">
          ${FILTERS.map((f) => `<button type="button" class="fbtn" role="radio" aria-checked="false" data-f="${f.id}"><span class="fdot">${art("filterIcon", f.id)}</span><span class="flbl">${esc(f.label)}</span></button>`).join("")}
        </div>
        <div class="flashfx" id="fx"></div>
        <div class="cam-q" id="qstat" hidden></div>
        <div class="msg" id="vmsg" hidden></div>
      </div>
      <input type="file" id="native" accept="image/*" capture="environment" hidden>
      <div class="cam-deck">
        ${art("cameraDeckLabel", st.event.shots)}
        <div class="side">
          <a class="cbtn" href="#/e/${code}/roll" aria-label="${t("roll")}">${art("icon", "roll")}</a>
          <button class="cbtn" id="flash" aria-label="${t("flash")}" hidden>${art("icon", "flash")}</button>
        </div>
        <button class="shutter" id="shoot" aria-label="Shutter"></button>
        <div class="side r"><div class="zrock" id="zrock" hidden><button class="cbtn zbtn" id="zoom" aria-label="${t("zoom")}" hidden><span>1x</span></button></div><button class="cbtn" id="flip" aria-label="${t("flip")}" hidden>${art("icon", "flip")}</button></div>
      </div>
    </div>`;
  const cam = new Camera($("#vid"));
  const shoot = $("#shoot"), vmsg = $("#vmsg");
  let mode = "live", busy = false, alive = true;
  const setCount = () => { $("#cnt").textContent = String(Math.max(0, left)).padStart(2, "0"); osdSet("#osd-n", String(Math.max(0, left))); shoot.disabled = left <= 0 || st.event.ended || !confirmed; };
  const showMsg = (html) => { vmsg.hidden = false; vmsg.innerHTML = html; $("#fbar").hidden = true; };
  // on-screen display drawn by some themes (digicam LCD: battery, shots left, filter, zoom); absent in others
  const osd = $(".vf-osd");
  const osdSet = (id, v) => { const e = osd && osd.querySelector(id); if (e) e.textContent = v; };
  if (osd && navigator.getBattery) navigator.getBattery().then((b) => {
    const upd = () => { osd.dataset.batt = String(Math.max(1, Math.ceil(b.level * 4))); osd.classList.toggle("chg", !!b.charging); };
    upd(); b.addEventListener("levelchange", upd); b.addEventListener("chargingchange", upd);
  }).catch(() => {});

  // ---- film filters: live WebGL preview (same look as the baked photo; 2D canvas / raw video fallbacks) + icon buttons ----
  let filterId = localStorage.getItem("sq-cam-filter"); if (!FILTERS.some((f) => f.id === filterId)) filterId = DEFAULT_FILTER;
  let leak = newLeak();
  const stamp = { name: st.event.name, date: st.event.event_date }; // v1.0.14: "NAME - DD.MM.YYYY" orange LCD stamp, every filter
  const preview = new Preview($("#vid"), $("#pv"), $(".viewfinder"), () => ({ filterId, leak, zoom: cam.digital || 1, mirror: cam.facing === "user", stamp }));
  loadStampFonts().catch(() => {}); // the LCD stamp font (cached by the service worker)
  const setFilter = (id) => {
    filterId = id;
    try { localStorage.setItem("sq-cam-filter", id); } catch {}
    $$(".fbtn").forEach((b) => { const on = b.dataset.f === id; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
    osdSet("#osd-f", (FILTERS.find((f) => f.id === id) || FILTERS[0]).label);
  };
  const nextLeak = () => { leak = newLeak(); };
  $$(".fbtn").forEach((b) => { b.onclick = () => setFilter(b.dataset.f); });

  // ---- zoom (.5x ultra-wide / 1x main / 2x) ----
  const zb = $("#zoom"), zr = $("#zrock"); let zbusy = false;
  const fmtZ = (z) => (z === 0.5 ? ".5" : String(z)) + "x";
  const updZoom = () => {
    const z = cam.zooms(); zb.hidden = zr.hidden = !z.length || mode !== "live";
    zb.querySelector("span").textContent = fmtZ(cam.zoom); zb.classList.toggle("on", cam.zoom !== 1); zb.dataset.z = cam.zoom;
    // v1.0.19: every theme has the one cycling lens button (.5x -> 1x -> 2x); the digicam LCD shows the same value
    osdSet("#osd-z", fmtZ(cam.zoom));
  };
  const zoomTo = async (target) => {
    if (zbusy || busy || target === cam.zoom) return; zbusy = true; zb.classList.add("busy"); zr.classList.add("busy");
    try { await cam.setZoom(target); } catch { try { await cam.start("environment"); } catch {} }
    finally { zbusy = false; zb.classList.remove("busy"); zr.classList.remove("busy"); updZoom(); $("#flash").hidden = !cam.hasTorch; }
  };
  zb.onclick = () => zoomTo(cam.nextZoom());
  const updQ = async (extra) => {
    const n = (await pending(code)).length; const q = $("#qstat"); if (!q) return;
    if (n) { q.hidden = false; q.textContent = navigator.onLine ? t("uploading", { n }) : t("offline_q", { n }); }
    else { q.hidden = !extra; q.textContent = extra || ""; }
  };
  const doFlush = () => flush(code, (ev) => {
    if (ev.type === "reserved") serverLeft = ev.shots_left;
    if (ev.type === "dropped") toast(errMsg(ev.code), true);
    updQ();
  }).then(() => updQ());

  if (fresh) fresh.then(async (r) => {
    if (!alive) return;
    if (!r) return; // session gone: guestState went back to the join page
    if (r.err) {
      if (r.err.code === "network") { confirmed = true; setCount(); return; } // offline: keep the cached camera (shots queue offline)
      forgetGuest(code); return route(); // any other answer: open again without the cache (shows the usual error page)
    }
    const a = st.event, b = r.event;
    if (b.theme !== a.theme || b.name !== a.name || b.event_date !== a.event_date || !!b.ended !== !!a.ended || !!b.purged !== !!a.purged || r.guest.name !== st.guest.name || needsShareChoice(r)) return route();
    serverLeft = r.guest.shots_left; const was = left; left = serverLeft - (await unreserved()); confirmed = true;
    if (!alive) return;
    if (left <= 0 && was > 0 && !a.ended) showMsg(`<p>${t("film_done")}</p><a class="btn" href="#/e/${code}/roll">${t("my_roll")}</a>`);
    else if (was <= 0 && left > 0 && mode === "live" && !a.ended) { vmsg.hidden = true; $("#fbar").hidden = false; }
    setCount();
  });
  if (st.event.ended) { showMsg(`<p>${t("ev_closed_cam")}</p><a class="btn" href="#/e/${code}/roll">${t("my_roll")}</a>`); setCount(); return; }
  if (left <= 0) { showMsg(`<p>${t("film_done")}</p><a class="btn" href="#/e/${code}/roll">${t("my_roll")}</a>`); }
  setCount();

  async function startLive(facing) {
    vmsg.hidden = true;
    try {
      if (!Camera.supported()) throw new Error("unsupported");
      await cam.start(facing);
      if (!alive) { cam.stop(); return; }
      mode = "live"; $("#fbar").hidden = false;
      $("#flash").hidden = !cam.hasTorch;
      $("#flip").hidden = !(await cam.hasMultiple());
      updZoom(); preview.start();
      if (left <= 0) showMsg(`<p>${t("film_done")}</p><a class="btn" href="#/e/${code}/roll">${t("my_roll")}</a>`);
    } catch (e) {
      mode = touch ? "native" : "none"; updZoom();
      showMsg(`<p><b>${t("cam_denied")}</b></p><p class="small">${touch ? t("cam_allow") : t("cam_desktop")}</p>
        ${touch ? `<button class="btn" id="nat">${t("cam_native")}</button>` : ""}
        ${Camera.supported() ? `<button class="btn ghost" id="retry">${t("cam_retry")}</button>` : ""}`);
      $("#retry")?.addEventListener("click", () => startLive(cam.facing));
      $("#nat")?.addEventListener("click", () => $("#native").click());
    }
  }
  let flashOn = false;
  $("#flash").onclick = () => { flashOn = !flashOn; $("#flash").classList.toggle("on", flashOn); osd?.classList.toggle("flash-on", flashOn); };
  $("#flip").onclick = () => { if (!zbusy) startLive(cam.facing === "environment" ? "user" : "environment"); };

  async function took(blobs) {
    left -= 1; setCount();
    await enqueue(code, blobs.full, blobs.thumb, filterId);
    updQ(); doFlush();
    if (left <= 0) setTimeout(() => showMsg(`<p>${t("film_done")}</p><a class="btn" href="#/e/${code}/roll">${t("my_roll")}</a>`), 600);
  }
  shoot.onclick = async () => {
    if (busy || left <= 0 || !confirmed) return;
    if (mode === "native") { $("#native").click(); return; }
    if (mode !== "live" || zbusy) return;
    busy = true; shoot.disabled = true;
    if (osd) { osd.classList.add("af-lock"); setTimeout(() => osd.classList.remove("af-lock"), 900); } // focus brackets lock green
    try {
      if (flashOn && cam.hasTorch) { await cam.setTorch(true); await new Promise((r) => setTimeout(r, 350)); }
      preview.stop(); // free the main thread + GPU for the bake (the viewfinder holds the last frame, like a shutter)
      let blobs; try { blobs = await cam.capture(filterId, leak, stamp); } finally { preview.start(); }
      if (flashOn) cam.setTorch(false);
      nextLeak();
      click(); const fx = $("#fx"); fx.classList.remove("go"); void fx.offsetWidth; fx.classList.add("go");
      await took(blobs);
    } catch (e) { toast(t("err_generic"), true); }
    finally { setTimeout(() => { busy = false; setCount(); }, 700); }
  };
  $("#native").addEventListener("change", async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f || left <= 0 || !confirmed) return;
    try { click(); await took(await fromFile(f, filterId, leak, stamp)); nextLeak(); } catch (err) { toast(errMsg(err.message), true, 4000); }
  });

  const online = () => doFlush();
  window.addEventListener("online", online);
  const vis = () => { if (document.visibilityState === "visible" && mode === "live" && !cam.stream?.active) startLive(cam.facing); };
  document.addEventListener("visibilitychange", vis);
  const tick = setInterval(doFlush, 15000);
  // v1.0.12: the host can delete a photo and refund the shot while the event is open -> re-read shots left now and then
  const resync = async () => {
    if (!alive || busy || document.visibilityState !== "visible") return;
    try {
      const r = await call("guest_me", { gt: guestToken(code) });
      if (!alive || busy) return;
      serverLeft = r.guest.shots_left;
      const was = left; left = serverLeft - (await unreserved());
      if (r.event.ended && !st.event.ended) { st.event.ended = true; showMsg(`<p>${t("ev_closed_cam")}</p><a class="btn" href="#/e/${code}/roll">${t("my_roll")}</a>`); }
      else if (was <= 0 && left > 0 && mode === "live") { vmsg.hidden = true; $("#fbar").hidden = false; }
      setCount();
    } catch {}
  };
  const poll = setInterval(resync, 30000);
  const visSync = () => { if (document.visibilityState === "visible") resync(); };
  document.addEventListener("visibilitychange", visSync);
  window.__sqResync = resync; // test hook
  cleanup = () => { alive = false; cam.stop(); window.removeEventListener("online", online); document.removeEventListener("visibilitychange", vis); document.removeEventListener("visibilitychange", visSync); clearInterval(tick); clearInterval(poll); preview.destroy(); };
  setFilter(filterId);
  startLive("environment");
  doFlush(); updQ();
}

// ---------- guest: my roll ----------
// ---------- guest: save ALL photos as normal images (v1.0.20) ----------
// Phones: Web Share with files (iPhone "Save N Images" -> Photos, Android -> Gallery/Files), in batches of <= 10 files / <= 40 MB
// (one tap per batch: each share needs its own user gesture). Elsewhere: one plain download per photo, one after another. Never a ZIP.
const SAVE_MAX_FILES = 10, SAVE_MAX_BYTES = 40e6, SAVE_DL_GAP = 450;
const saveName = (code, p) => `SnapQuest-${code}-${String(p.seq).padStart(2, "0")}.jpg`;
function saveBatches(list) { // greedy: <= 10 files and <= 40 MB (sizes from the server; unknown = 1.5 MB)
  const out = []; let cur = [], bytes = 0;
  for (const p of list) {
    const b = p.bytes || 1.5e6;
    if (cur.length && (cur.length >= SAVE_MAX_FILES || bytes + b > SAVE_MAX_BYTES)) { out.push(cur); cur = []; bytes = 0; }
    cur.push(p); bytes += b;
  }
  if (cur.length) out.push(cur);
  return out;
}
function canShareFiles() {
  try { return isTouch() && !!navigator.share && !!navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array([255, 216, 255])], "t.jpg", { type: "image/jpeg" })] }); }
  catch { return false; }
}
// v1.0.21+: shared-album files carry the photographer: SnapQuest-<CODE>-<name>-<nn>.jpg
const fileSafe = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "tetamu";
const albumName = (code, p) => `SnapQuest-${code}-${fileSafe(p.guest)}-${String(p.seq).padStart(2, "0")}.jpg`;
async function photoFile(name, p) {
  const r = await fetch(p.url); if (!r.ok) throw new Error("fetch " + r.status);
  return new File([await r.blob()], name, { type: "image/jpeg" });
}
function saveAllButton(btn, lbl, stEl, list, code, { fname = null, allLabel = null } = {}) {
  const nameOf = fname || ((p) => saveName(code, p));
  const share = canShareFiles();
  const batches = share ? saveBatches(list) : [list];
  const files = new Map(); // photo id -> File (kept, so "save again" does not download twice)
  let bi = 0, busy = false;
  const total = list.length;
  const range = (i) => { const a = batches.slice(0, i).reduce((n, b) => n + b.length, 0) + 1; return { a, b: a + batches[i].length - 1 }; };
  const label = () => {
    if (bi >= batches.length) { lbl.textContent = t("save_again"); return; }
    lbl.textContent = share && batches.length > 1 ? t("save_range", range(bi)) : (allLabel || t("save_all"));
  };
  const load = async (batch) => {
    let n = 0; const todo = batch.filter((p) => !files.has(p.id));
    stEl.textContent = t("save_loading", { n: batch.length - todo.length, t: batch.length });
    const q = [...todo];
    const worker = async () => { while (q.length) { const p = q.shift(); files.set(p.id, await photoFile(nameOf(p), p)); n++; stEl.textContent = t("save_loading", { n: batch.length - todo.length + n, t: batch.length }); } };
    await Promise.all([1, 2, 3].map(worker));
    return batch.map((p) => files.get(p.id));
  };
  const downloadAll = async () => {
    for (let i = 0; i < list.length; i++) {
      stEl.textContent = t("save_dl", { n: i + 1, t: total });
      const f = files.get(list[i].id) || await photoFile(nameOf(list[i]), list[i]); files.set(list[i].id, f);
      const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      if (i < list.length - 1) await new Promise((r) => setTimeout(r, SAVE_DL_GAP));
    }
  };
  let ready = null; // files of the current batch, loaded but not shared yet (the tap that loaded them lost its gesture)
  btn.addEventListener("click", async () => {
    if (busy) return;
    if (bi >= batches.length) { bi = 0; ready = null; }
    busy = true; btn.disabled = true;
    try {
      if (!share) { await downloadAll(); bi = batches.length; stEl.textContent = t("save_done"); return; }
      const fl = ready || await load(batches[bi]);
      ready = fl;
      if (navigator.canShare && !navigator.canShare({ files: fl })) throw Object.assign(new Error("cannot share"), { name: "TypeError" });
      try { await navigator.share({ files: fl }); }
      catch (e) {
        if (e.name === "AbortError") { stEl.textContent = t("save_tip"); return; }          // closed the sheet: same batch again
        if (e.name === "NotAllowedError") { stEl.textContent = t("save_ready", range(bi)); return; } // gesture expired while loading: tap again
        throw e;
      }
      ready = null; bi++;
      if (bi >= batches.length) stEl.textContent = t("save_done");
      else { stEl.textContent = t("save_tip"); load(batches[bi]).then((f) => { ready = f; stEl.textContent = t("save_ready", range(bi)); }).catch(() => {}); }
    } catch (e) {
      console.error(e);
      if (share && e.name === "TypeError") { try { await downloadAll(); bi = batches.length; stEl.textContent = t("save_done"); } catch { stEl.textContent = t("save_fail"); } }
      else stEl.textContent = t("save_fail");
    } finally { busy = false; btn.disabled = false; label(); }
  });
  label();
  btn.dataset.mode = share ? "share" : "download"; btn.dataset.batches = String(batches.length);
}

async function viewRoll(code, tab = "mine") {
  code = String(code || "").toUpperCase();
  render(shell({ hero: "small", body: spinner() }));
  const st = await guestState(code); if (!st) return;
  await useTheme(st.event.theme); rememberTheme(code, st.event.theme);
  if (st.event.purged) return purgedScreen(st.event);
  const ev = st.event;
  const album = !!ev.shared_album; // v1.0.21+: host master switch
  if (!album) tab = "mine";
  const tabs = album ? `<div class="tabs roll-tabs" role="tablist">
      ${[["mine", t("my_roll")], ["album", t("album_tab")]].map(([k, l]) => `<button role="tab" data-rtab="${k}" aria-selected="${tab === k}">${l}</button>`).join("")}
    </div>` : "";
  const recov = `<section class="card">
      <h3>${t("recovery_title")}</h3>
      <div class="recov" id="rc">${fmtRc(st.guest.recovery_code)}</div>
      <p class="muted small" style="margin:0">${t("recovery_note")} ${t("event_code")}: <b class="pixel" style="font-size:12px">${ev.code}</b></p>
    </section>`;
  const bindTabs = () => $$("[data-rtab]").forEach((b) => b.onclick = () => {
    const k = b.dataset.rtab; if (k === tab) return;
    history.replaceState(null, "", `#/e/${code}/roll${k === "album" ? "?tab=album" : ""}`); route();
  });
  if (tab === "album") return viewAlbum(code, st, tabs, recov, bindTabs);
  const q = await pending(code);
  const done = st.photos.filter((p) => p.status === "done");
  const list = done.filter((p) => p.url).map((p) => ({ ...p, guest: st.guest.name }));
  let grid;
  if (!done.length && !q.length) grid = `<div class="empty">${art("cameraArt")}<p>${t("empty_roll")}</p></div>`;
  else if (ev.developed) grid = `<div class="thumbs">${list.map((p) => `<button class="thumb" data-pid="${p.id}"><img loading="lazy" src="${esc(p.thumb)}" alt=""><span class="n">${p.seq}</span></button>`).join("")}
      ${q.map(() => `<div class="thumb pending">${t("uploading", { n: "" })}</div>`).join("")}</div>`;
  else grid = `<div class="ok-box center"><b>${t("developing")}</b><p class="small" style="margin:6px 0 0">${t("develop_at", { time: fmtDateTime(ev.reveal_at) })}</p></div>
      <div class="thumbs">${done.map((p) => `<div class="thumb dev">${art("developingArt")}<span class="n">${p.seq}</span></div>`).join("")}
      ${q.map(() => `<div class="thumb pending">${t("uploading", { n: "" })}</div>`).join("")}</div>`;
  const sharing = album && st.guest.share_mode === "event";
  render(shell({ hero: "small", body: `
    <section class="card">
      ${tabs}
      <div class="headrow"><h1>${t("my_roll")}</h1><span class="pill">${st.guest.shots_used}/${ev.shots} ${t("taken")}</span></div>
      <p class="muted small names" style="margin:6px 0 14px">${esc(ev.name)} · ${esc(st.guest.name)}</p>
      ${ev.developed && list.length ? `<div class="purge-box save-box" role="status">
        <p><b>${t("save_before", { time: fmtDateTime(ev.purge_at) })}</b></p>
        ${ev.ended ? `<p class="purge-left" data-left="${esc(ev.purge_at)}"></p>` : ""}
        <button class="btn save-all" id="saveall" type="button">${art("icon", "dl")} <span id="saveall-l">${t("save_all")}</span></button>
        <p class="small save-st" id="savest" aria-live="polite">${t("save_tip")}</p>
      </div>` : ""}
      ${grid}
      <p class="muted small" id="who-sees" style="margin-top:12px">${sharing ? t("only_shared") : t("only_yours")}</p>
      ${!ev.ended && st.guest.shots_left > 0 ? `<a class="btn" href="#/e/${code}/cam">${t("back_cam")}</a>` : ""}
    </section>
    ${album ? `<section class="card share-set">
      <h3>${t("share_title")}</h3>
      ${shareSegHTML("rsm", st.guest.share_mode)}
      <p class="hint" id="share-st" aria-live="polite"></p>
    </section>` : ""}
    ${recov}` }));
  bindTabs();
  $$("input[name=rsm]").forEach((r) => r.onchange = async () => {
    const want = r.value, prev = st.guest.share_mode;
    $$("input[name=rsm]").forEach((x) => (x.disabled = true));
    try {
      const m = await setShareMode(code, want, st);
      $("#share-st").textContent = m === "event" ? t("share_now_event") : t("share_now_host");
      $("#who-sees").textContent = m === "event" ? t("only_shared") : t("only_yours");
    } catch (e) {
      toast(errMsg(e), true); $$("input[name=rsm]").forEach((x) => (x.checked = x.value === prev));
    } finally { $$("input[name=rsm]").forEach((x) => (x.disabled = false)); }
  });
  $$("[data-pid]").forEach((b) => b.onclick = () => viewer(list, list.findIndex((p) => p.id === b.dataset.pid), ev.name));
  if ($("#saveall")) {
    const stop = $("[data-left]") ? startCountdowns() : null;
    if (stop) cleanup = stop;
    saveAllButton($("#saveall"), $("#saveall-l"), $("#savest"), list, code);
  }
  if (!ev.developed) {
    const ms = new Date(ev.reveal_at).getTime() - Date.now();
    if (ms > 0 && ms < 864e5) { const tm = setTimeout(() => route(), ms + 1500); cleanup = () => clearTimeout(tm); }
  }
}

// ---------- guest: shared album (v1.0.21+) ----------
// Photos of the event's guests who chose "Kongsi dengan tetamu lain", grouped by photographer (newest first).
// The edge function decides everything (token, reveal rule, host switch, purge); thumbnails in the grid, full size in the viewer / saves.
async function viewAlbum(code, st, tabs, recov, bindTabs) {
  const ev = st.event;
  const frame = (inner) => render(shell({ hero: "small", body: `
    <section class="card album">
      ${tabs}
      <div class="headrow"><h1>${t("album_tab")}</h1></div>
      <p class="muted small names" style="margin:6px 0 14px">${esc(ev.name)} · ${t("album_sub")}</p>
      ${inner}
    </section>
    ${recov}` }));
  frame(spinner().replace('class="card"', 'class="album-load"'));
  bindTabs();
  let a;
  try { a = await call("guest_album", { gt: guestToken(code) }); }
  catch (e) {
    if (e.code === "guest_session_invalid") { clearGuestToken(code); forgetGuest(code); location.hash = `#/e/${code}`; return; }
    frame(`<div class="err-box">${errMsg(e)}</div>`); bindTabs(); return;
  }
  if (!location.hash.includes(`/${code}/roll`)) return; // navigated away meanwhile
  if (a.purged) return purgedScreen(ev);
  if (!a.enabled) { history.replaceState(null, "", `#/e/${code}/roll`); return route(); }
  const mineOff = a.share_mode !== "event" ? `<p class="muted small album-mine">${t("album_mine_off")}</p>` : "";
  if (!a.developed) {
    frame(`<div class="ok-box center"><b>${t("developing")}</b><p class="small" style="margin:6px 0 0">${t("album_dev", { time: fmtDateTime(a.reveal_at) })}</p></div>${mineOff}`);
    bindTabs();
    const ms = new Date(a.reveal_at).getTime() - Date.now();
    if (ms > 0 && ms < 864e5) { const tm = setTimeout(() => route(), ms + 1500); cleanup = () => clearTimeout(tm); }
    return;
  }
  const groups = a.photographers.map((g) => ({ ...g, label: g.mine ? `${g.name} (${t("album_you")})` : g.name,
    photos: g.photos.filter((p) => p.url).map((p) => ({ ...p, guest: g.name })) })).filter((g) => g.photos.length);
  const flat = groups.flatMap((g) => g.photos);
  if (!flat.length) { frame(`<div class="empty">${art("cameraArt")}<p>${t("album_empty")}</p></div>${mineOff}`); bindTabs(); return; }
  frame(`
    <div class="purge-box save-box" role="status">
      <p><b>${t("save_before", { time: fmtDateTime(ev.purge_at) })}</b></p>
      <button class="btn save-all" id="saveall" type="button">${art("icon", "dl")} <span id="saveall-l"></span></button>
      <p class="small save-st" id="savest" aria-live="polite">${t("save_tip")}</p>
    </div>
    ${mineOff}
    ${groups.map((g) => `
      <div class="guest-sec album-sec" data-gk="${esc(g.key)}">
        <div class="guest-h"><b>${esc(g.label)}</b><span class="gh-r"><span class="muted small">${t("guest_n", { n: g.photos.length })}</span></span></div>
        <div class="thumbs">${g.photos.map((p) => `<button class="thumb" data-apid="${p.id}"><img loading="lazy" decoding="async" src="${esc(p.thumb)}" alt=""><span class="n">${p.seq}</span></button>`).join("")}</div>
        ${groups.length > 1 ? `<button class="btn ghost sm save-from" type="button" data-sg="${esc(g.key)}">${art("icon", "dl")} <span class="sf-l"></span></button>
        <p class="small save-st sf-st" aria-live="polite"></p>` : ""}
      </div>`).join("")}`);
  bindTabs();
  const fname = (p) => albumName(code, p);
  $$("[data-apid]").forEach((b) => b.onclick = () => viewer(flat, flat.findIndex((p) => p.id === b.dataset.apid), ev.name, { fname }));
  saveAllButton($("#saveall"), $("#saveall-l"), $("#savest"), flat, code, { fname, allLabel: t("album_save_all", { n: flat.length }) });
  $$("[data-sg]").forEach((b) => {
    const g = groups.find((x) => x.key === b.dataset.sg); const sec = b.closest(".album-sec");
    saveAllButton(b, $(".sf-l", b), $(".sf-st", sec), g.photos, code, { fname, allLabel: t("album_save_from", { name: g.name }) });
  });
}

// ---------- boot ----------
async function boot() {
  const u = new URL(location.href);
  const e = u.searchParams.get("e");
  if (u.searchParams.has("code") || u.searchParams.has("error")) {
    // returning from Google OAuth (PKCE): supabase-js exchanges ?code= itself during init
    let ok = false;
    if (!u.searchParams.has("error")) { try { const { data } = await (await getSb()).auth.getSession(); ok = !!data?.session; } catch {} }
    if (!ok) sessionStorage.setItem("sq_oauth_err", "1");
    history.replaceState(null, "", u.pathname + (ok ? "#/events" : "#/login"));
  } else if (e) {
    // keep ?e=CODE while on the join page: iOS "Add to Home Screen" saves the current URL, so the Home Screen app opens this event
    const c = e.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const h = location.hash.replace(/^#\/?/, "");
    const keep = h.toUpperCase().startsWith("E/" + c) || h.startsWith("recover/");
    history.replaceState(null, "", u.pathname + "?e=" + c + (keep ? location.hash : "#/e/" + c));
  } else if (inst.isStandalone() && (!location.hash || location.hash === "#/" || location.hash === "#")) {
    // launched from the home screen (Android start_url ./): reopen the last event this device joined/viewed
    const last = inst.lastEventHash();
    if (last) history.replaceState(null, "", u.pathname + last);
  }
  window.addEventListener("hashchange", route);
  inst.onInstallChange((w) => { if (w === "prompt" && (!location.hash || location.hash === "#/")) route(); }); // landing shows the Install chip
  // v1.0.18: stylesheets load without blocking the first paint (index.html); draw the first screen once they are in (splash covers)
  if (window.__sqCss) await window.__sqCss;
  route();
  // v1.0.18: register (and let it precache) only after the first screen, so it does not compete with start-up downloads
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    const reg = () => setTimeout(() => navigator.serviceWorker.register("sw.js").catch(() => {}), 2500);
    if (document.readyState === "complete") reg(); else window.addEventListener("load", reg, { once: true });
  }
}
boot();
