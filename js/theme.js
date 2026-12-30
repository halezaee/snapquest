// Theme registry. A theme = css/themes/<id>.css (custom properties + touches under
// :root[data-theme="<id>"]) + js/themes/<id>.js exporting the same art functions:
//   heroScene(), cameraArt(cls), cameraDeckLabel(shots), developingArt(), icon(name), filterIcon(id), googleIcon(), logo(a,b),
//   osd() (camera viewfinder overlay, may be ""), osdIcon(name), themeThumb() (mini preview for the host's theme picker), poster{...}
// App code only ever calls art("name", ...) and never touches theme colours directly.
// v1.0.13: the theme is chosen by the host PER EVENT (events.theme). Every theme's CSS is loaded up front
// (index.html, scoped by data-theme) so switching is instant, with no flash of an unstyled page.
import * as pixel from "./themes/pixel.js";
import * as digicam from "./themes/digicam.js";

const THEMES = { pixel, digicam };
export const DEFAULT_THEME = "pixel";
export const THEME_IDS = Object.keys(THEMES);
let current = DEFAULT_THEME;

export function applyTheme(id) {
  if (!THEMES[id]) id = DEFAULT_THEME;
  if (id === current && document.documentElement.getAttribute("data-theme") === id) return;
  current = id;
  document.documentElement.setAttribute("data-theme", id);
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
export const themeList = () => THEME_IDS;

// remember each event's theme on this device so its pages open in the right look before the API answers
export function cachedTheme(code) { try { return localStorage.getItem("sq_theme_" + String(code || "").toUpperCase()) || DEFAULT_THEME; } catch { return DEFAULT_THEME; } }
export function rememberTheme(code, id) { try { if (code && THEMES[id]) localStorage.setItem("sq_theme_" + String(code).toUpperCase(), id); } catch {} }
