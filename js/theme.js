// Theme registry. A theme = css/themes/<id>.css (custom properties under
// :root[data-theme="<id>"]) + js/themes/<id>.js exporting the same art functions:
//   heroScene(), cameraArt(cls), cameraDeckLabel(shots), developingArt(), icon(name), filterIcon(id), googleIcon(), logo(a,b), poster{...}
// App code only ever calls art("name", ...) and never touches theme colours directly.
import * as pixel from "./themes/pixel.js";

const THEMES = { pixel };
export const DEFAULT_THEME = "pixel";
let current = DEFAULT_THEME;

export function applyTheme(id) {
  if (!THEMES[id]) id = DEFAULT_THEME;
  current = id;
  document.documentElement.setAttribute("data-theme", id);
  let link = document.getElementById("theme-css");
  const href = `css/themes/${id}.css`;
  if (link && !link.href.endsWith(href)) link.href = href;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue("--sky-top").trim() || meta.content;
}
export const themeId = () => current;
export function art(name, ...args) {
  const t = THEMES[current] || THEMES[DEFAULT_THEME];
  const v = t[name] ?? THEMES[DEFAULT_THEME][name];
  return typeof v === "function" ? v(...args) : v;
}
export const themeList = () => Object.keys(THEMES);
