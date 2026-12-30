// v1.0.16: "install to home screen" step for guests, shown after they open an event link (QR) and BEFORE they
// enter their name. Reason for the order: on iOS a Home Screen web app has its own storage, separate from Safari,
// so a camera claimed in Safari would not exist in the installed app. Android shares storage with Chrome.
//   Android: beforeinstallprompt -> "Pasang aplikasi" button (prompt()); manual menu hint when the event never fires.
//   iOS Safari: 3-step Share -> Add to Home Screen -> Add tutorial. iOS other browsers / in-app webviews: open in Safari.
//   Desktop, standalone (installed app), already-installed (getInstalledRelatedApps): no step.
// "Teruskan" always continues in the browser. "Jangan tunjuk lagi" hides the step on this device for good.

let deferred = null;          // the captured BeforeInstallPromptEvent
const subs = new Set();
let installed = false;

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; subs.forEach((f) => f("prompt")); });
  window.addEventListener("appinstalled", () => { installed = true; deferred = null; subs.forEach((f) => f("installed")); });
}
export const onInstallChange = (f) => { subs.add(f); return () => subs.delete(f); };
export const hasPrompt = () => !!deferred;
export const wasInstalled = () => installed;

export async function runPrompt() {
  const e = deferred; if (!e) return "unavailable";
  deferred = null; // a prompt event can only be used once
  try { await e.prompt(); const c = await e.userChoice; return c?.outcome === "accepted" ? "accepted" : "dismissed"; }
  catch { return "dismissed"; }
}

export function isStandalone() {
  try {
    if (navigator.standalone === true) return true;
    if (["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some((m) => matchMedia(`(display-mode: ${m})`).matches)) return true;
    if (document.referrer.startsWith("android-app://")) return true; // TWA
  } catch {}
  return false;
}

// platform: "android" | "ios-safari" | "ios-chrome" (Chrome/Edge/Firefox on iOS: Share menu works on iOS 16.4+) | "ios-inapp" | "desktop"
export function platform(ua = navigator.userAgent) {
  if (window.__SQ_INSTALL_PLATFORM) return window.__SQ_INSTALL_PLATFORM; // test hook
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) {
    if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|WhatsApp|GSA\/|Twitter|LinkedInApp/i.test(ua)) return "ios-inapp";
    if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo/i.test(ua)) return "ios-chrome";
    return /Safari\//.test(ua) && /Version\//.test(ua) ? "ios-safari" : "ios-inapp"; // WKWebView in-app browsers carry no Safari/ token
  }
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}
// Android in-app browsers (WhatsApp/Instagram/Facebook webviews) never offer an install
export const androidInApp = (ua = navigator.userAgent) => /; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|MicroMessenger|Snapchat|TikTok/i.test(ua);

async function installedRelated() {
  try {
    if (!navigator.getInstalledRelatedApps) return false;
    const apps = await Promise.race([navigator.getInstalledRelatedApps(), new Promise((r) => setTimeout(() => r([]), 600))]);
    return Array.isArray(apps) && apps.length > 0;
  } catch { return false; }
}

const SKIP_KEY = "sq_install_skip";
const doneKey = (code) => "sq_install_done_" + String(code || "").toUpperCase();
export function rememberChoice(code, never) {
  try { sessionStorage.setItem(doneKey(code), "1"); } catch {}
  if (never) try { localStorage.setItem(SKIP_KEY, "1"); } catch {}
}

// Should the step show for this event right now? (async: Android may ask getInstalledRelatedApps)
export async function shouldShowInstall(code) {
  if (isStandalone()) return false;
  const p = platform();
  if (p === "desktop") return false;
  try { if (localStorage.getItem(SKIP_KEY) === "1") return false; } catch {}
  try { if (sessionStorage.getItem(doneKey(code)) === "1") return false; } catch {} // already pressed Teruskan in this tab
  if (p === "android" && (installed || await installedRelated())) return false;
  return true;
}

// ---- last event opened on this device: the installed Android app (manifest start_url "./") reopens it ----
const LAST_KEY = "sq_last_ev";
export function rememberLast(hash) { try { localStorage.setItem(LAST_KEY, hash); } catch {} }
export function forgetLast(code) { try { const v = localStorage.getItem(LAST_KEY) || ""; if (v.split("/")[2] === String(code).toUpperCase()) localStorage.removeItem(LAST_KEY); } catch {} }
export function lastEventHash() {
  try { const v = localStorage.getItem(LAST_KEY) || ""; return /^#\/(e|ev)\/[A-Z0-9]{3,12}$/.test(v) ? v : ""; } catch { return ""; }
}
