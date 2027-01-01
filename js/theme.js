// Theme registry. A theme = css/themes/<id>.css (custom properties + touches under
// :root[data-theme="<id>"]) + js/themes/<id>.js exporting the same art functions:
//   heroScene(), cameraArt(cls), cameraDeckLabel(shots), developingArt(), icon(name), filterIcon(id), googleIcon(), logo(a,b),
//   osd() (camera viewfinder overlay, may be ""), osdIcon(name), themeThumb() (mini preview for the host's theme picker), poster{...}
//   (poster.draw(ctx, opts) = the theme's own poster layout), cssVars() (optional: images for the stylesheet, v1.0.19)
// App code only ever calls art("name", ...) and never touches theme colours directly.
// v1.0.13: the theme is chosen by the host PER EVENT (events.theme), CSS scoped by :root[data-theme].
// v1.0.18: only the default theme loads at start-up. Another theme's CSS + art module load on demand: loadTheme(id)
// (awaited before a page in that theme is drawn; host pages that show the theme picker load them all).
// index.html already starts the remembered theme of the event in the URL.
// v1.0.29 (Hale): the app shell (landing, login, sign-up, My events, New event, account pages) has its own look,
// "darkroom", which is NOT an event theme (never offered in the picker, never stored on an event). Events keep
// pixel | digicam | wedding | polaroid; an event without a theme stays pixel (DEFAULT_THEME).
import * as pixel from "./themes/pixel.js";
import * as darkroom from "./themes/darkroom.js";

const THEMES = { pixel, darkroom };
const LOAD = { digicam: () => import("./themes/digicam.js"), wedding: () => import("./themes/wedding.js"), polaroid: () => import("./themes/polaroid.js") };
export const DEFAULT_THEME = "pixel";
export const THEME_IDS = ["pixel", "digicam", "wedding", "polaroid"]; // v1.0.25 + polaroid — EVENT themes only (picker, stored per event)
export const SHELL_THEME = "darkroom"; // v1.0.29: look of every page that is not an event's page
const ALL_IDS = [...THEME_IDS, SHELL_THEME];
let current = DEFAULT_THEME;
const pending = {};

function loadCss(href) {
  if (window.__sqLoadCss) return window.__sqLoadCss(href);
  return new Promise((res) => { // fallback (index.html always defines __sqLoadCss)
    if (document.querySelector(`link[href="${href}"]`)) return res();
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.onload = l.onerror = () => res();
    document.head.insertBefore(l, document.getElementById("sq-base-css"));
  });
}
// load a theme's CSS + art; resolves (never rejects) once it can be drawn
export function loadTheme(id) {
  if (!ALL_IDS.includes(id)) id = DEFAULT_THEME;
  if (THEMES[id] && (id === DEFAULT_THEME || id === SHELL_THEME)) return Promise.resolve(id); // CSS started by index.html
  return (pending[id] ||= Promise.all([
    THEMES[id] ? null : LOAD[id]().then((m) => { THEMES[id] = m; }),
    loadCss(`css/themes/${id}.css`),
  ]).then(() => id, () => { delete pending[id]; return DEFAULT_THEME; }));
}
export const loadAllThemes = () => Promise.all(THEME_IDS.map(loadTheme));
export async function useTheme(id) { applyTheme(await loadTheme(id)); }

export function applyTheme(id) {
  if (!THEMES[id]) id = DEFAULT_THEME;
  if (id === current && document.documentElement.getAttribute("data-theme") === id) return;
  // v1.0.19: a theme may hand the stylesheet images drawn in JS (cssVars(): custom property -> url(...)), set on <html> while it is on
  const root = document.documentElement;
  const prev = THEMES[current]?.cssVars?.(); if (prev) for (const k in prev) root.style.removeProperty(k);
  current = id;
  const vars = THEMES[id].cssVars?.(); if (vars) for (const k in vars) root.style.setProperty(k, vars[k]);
  root.setAttribute("data-theme", id);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue("--sky-top").trim() || meta.content;
}
export const themeId = () => current;
function pick(t, name, args) {
  const v = t[name] ?? THEMES[DEFAULT_THEME][name];
  return typeof v === "function" ? v(...args) : v;
}
export function art(name, ...args) { return pick(THEMES[current] || THEMES[DEFAULT_THEME], name, args); }
// art from a specific theme, whatever the page shows now (theme picker previews)
export function artOf(id, name, ...args) { return pick(THEMES[id] || THEMES[DEFAULT_THEME], name, args); }
export const themeList = () => THEME_IDS; // event themes (the shell look is not one)

// remember each event's theme on this device so its pages open in the right look before the API answers
export function cachedTheme(code) { try { return localStorage.getItem("sq_theme_" + String(code || "").toUpperCase()) || DEFAULT_THEME; } catch { return DEFAULT_THEME; } }
export function rememberTheme(code, id) { try { if (code && THEME_IDS.includes(id)) localStorage.setItem("sq_theme_" + String(code).toUpperCase(), id); } catch {} }
