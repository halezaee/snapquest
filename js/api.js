import { SUPABASE_URL, SUPABASE_ANON_KEY, API_URL, USERNAME_DOMAIN } from "./config.js";

// v1.0.18: supabase-js (220 KB) is no longer loaded at start-up. Guest pages never need it (the edge function is
// called with fetch); host pages, the Google return and photo uploads load it on first use via getSb().
export function loadScript(src) {
  if ([...document.scripts].some((s) => s.src.endsWith(src))) return (loadScript.p[src] ||= Promise.resolve());
  return (loadScript.p[src] ||= new Promise((r, j) => { const s = document.createElement("script"); s.src = src; s.onload = r; s.onerror = () => { delete loadScript.p[src]; s.remove(); j(new Error("load " + src)); }; document.head.appendChild(s); }));
}
loadScript.p = {};
let sbP = null;
export function getSb() {
  return (sbP ||= loadScript("vendor/supabase.js").then(() => window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce", storageKey: "sq_auth" },
  })).catch((e) => { sbP = null; throw e; }));
}
// a saved host session exists on this device (supabase-js keeps it in localStorage "sq_auth")
export function hasSavedSession() { try { return !!localStorage.getItem("sq_auth"); } catch { return true; } }

// the first call of a guest route may already be in flight (started by the inline script in index.html)
function takePrefetch(payload) {
  const p = window.__sqPre;
  if (!p || p.key !== payload) return null;
  window.__sqPre = null;
  return Date.now() - p.at < 20000 ? p.p : null;
}

export class ApiError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

export async function call(action, body = {}, { host = false } = {}) {
  const headers = { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY };
  if (host) {
    if (!hasSavedSession()) throw new ApiError("login_required", 401);
    const { data } = await (await getSb()).auth.getSession();
    const tok = data?.session?.access_token;
    if (!tok) throw new ApiError("login_required", 401);
    headers.Authorization = "Bearer " + tok;
  } else headers.Authorization = "Bearer " + SUPABASE_ANON_KEY;
  const payload = JSON.stringify({ action, ...body });
  const pre = host ? null : takePrefetch(payload);
  if (pre) {
    const r = await pre.catch(() => null);
    if (r) { if (!r.ok) throw new ApiError(r.j.error || "server_error", r.status); return r.j; }
    // prefetch failed on the network: try once more below, as before
  }
  let res;
  try {
    res = await fetch(API_URL, { method: "POST", headers, body: payload });
  } catch { throw new ApiError("network", 0); }
  let j = {};
  try { j = await res.json(); } catch {}
  if (!res.ok) throw new ApiError(j.error || "server_error", res.status);
  return j;
}

// ---- host auth ----
export function toEmail(idf) {
  const s = String(idf || "").trim().toLowerCase();
  if (s.includes("@")) return { email: s };
  if (!/^[a-z0-9_.]{3,30}$/.test(s)) return { error: "err_user" };
  return { email: `${s}@${USERNAME_DOMAIN}`, username: s };
}
export async function currentUser() {
  if (!hasSavedSession()) return null;
  const { data } = await (await getSb()).auth.getSession(); return data?.session?.user ?? null;
}
export function displayName(u) {
  if (!u) return "";
  const m = u.user_metadata || {};
  return m.display_name || m.full_name || m.name || (u.email || "").replace("@" + USERNAME_DOMAIN, "");
}

// ---- guest sessions (one per event, kept on this device) ----
export const guestToken = (code) => localStorage.getItem("sq_g_" + code);
export const setGuestToken = (code, tok) => localStorage.setItem("sq_g_" + code, tok);
export const clearGuestToken = (code) => localStorage.removeItem("sq_g_" + code);

export async function uploadSigned(u, blob) {
  const sb = await getSb().catch(() => { throw new ApiError("upload_failed", 0); });
  const { error } = await sb.storage.from("photos").uploadToSignedUrl(u.path, u.token, blob, { contentType: "image/jpeg", upsert: true });
  if (error) throw new ApiError("upload_failed", 0);
}
