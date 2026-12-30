import { SUPABASE_URL, SUPABASE_ANON_KEY, API_URL, USERNAME_DOMAIN } from "./config.js";

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce", storageKey: "sq_auth" },
});

export class ApiError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

export async function call(action, body = {}, { host = false } = {}) {
  const headers = { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY };
  if (host) {
    const { data } = await sb.auth.getSession();
    const tok = data?.session?.access_token;
    if (!tok) throw new ApiError("login_required", 401);
    headers.Authorization = "Bearer " + tok;
  } else headers.Authorization = "Bearer " + SUPABASE_ANON_KEY;
  let res;
  try {
    res = await fetch(API_URL, { method: "POST", headers, body: JSON.stringify({ action, ...body }) });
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
export async function currentUser() { const { data } = await sb.auth.getSession(); return data?.session?.user ?? null; }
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
  const { error } = await sb.storage.from("photos").uploadToSignedUrl(u.path, u.token, blob, { contentType: "image/jpeg", upsert: true });
  if (error) throw new ApiError("upload_failed", 0);
}
