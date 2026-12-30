// THEME ART: wedding (v1.0.19) — elegant ivory paper, champagne-gold foil lines, delicate watercolour florals
// (blush + white roses, eucalyptus). Deliberately NOT a Malay / songket look: no songket, no traditional motifs.
// Smooth vector SVG, no external images. Exports the same function names as js/themes/pixel.js (see js/theme.js),
// plus cssVars(): data-URI images the stylesheet uses (floral corners, paper grain, gold divider).

let uid = 0;
const nid = (p) => `wd${p}${++uid}`;
export const C = {
  ivory: "#fbf6ec", paper: "#fffcf6", cream: "#f3eadb", gold: "#c5a467", goldL: "#e3cf9f", goldD: "#8c6a33",
  ink: "#3a2f25", soft: "#685a4b", blush: "#efcfc8", blushD: "#d69d94", rose: "#c98277", white: "#fffaf4",
  sage: "#a9bba9", sageL: "#c7d3c3", sageD: "#7e977f", leaf: "#6c8a70",
};

// ---------- watercolour florals ----------
// one rose: a soft watercolour disc (pigment pools at the edge) + spiral petal strokes
function rose(id, cx, cy, r, kind = "blush") {
  const P = kind === "white"
    ? { c0: "#fffdf9", c1: "#f7eee4", edge: "#e6d6c4", line: "#cdb79f", core: "#e9d9c6" }
    : { c0: "#fbe9e4", c1: "#f2cfc7", edge: "#dba49b", line: "#c27f75", core: "#d8968c" };
  const g = `${id}g`;
  const arcs = [0.78, 0.6, 0.43, 0.27].map((k, i) => {
    const a = r * k, s = (i * 47) % 360;
    return `<path d="M${cx - a} ${cy} a${a} ${a * 0.92} 0 1 1 ${a * 1.55} ${a * 0.62}" fill="none" stroke="${P.line}" stroke-width="${Math.max(0.7, r * 0.05)}" stroke-linecap="round" opacity="${0.32 + i * 0.09}" transform="rotate(${s} ${cx} ${cy})"/>`;
  }).join("");
  return `<radialGradient id="${g}" cx=".45" cy=".42" r=".6"><stop offset="0" stop-color="${P.c0}"/><stop offset=".62" stop-color="${P.c1}"/><stop offset=".92" stop-color="${P.edge}"/><stop offset="1" stop-color="${P.edge}" stop-opacity="0"/></radialGradient>
  <circle cx="${cx}" cy="${cy}" r="${r * 1.04}" fill="url(#${g})" opacity=".96"/>
  <path d="M${cx - r * 0.9} ${cy + r * 0.15} q${r * 0.2} ${r * 0.8} ${r * 0.95} ${r * 0.8} q${r * 0.7} 0 ${r * 0.9} -${r * 0.65}" fill="none" stroke="${P.edge}" stroke-width="${r * 0.08}" opacity=".7" stroke-linecap="round"/>
  <path d="M${cx - r * 0.55} ${cy - r * 0.45} q${r * 0.55} -${r * 0.45} ${r * 1.1} 0 q-${r * 0.55} -${r * 0.15} -${r * 1.1} 0z" fill="${P.c0}" opacity=".7"/>
  ${arcs}<circle cx="${cx + r * 0.05}" cy="${cy - r * 0.02}" r="${r * 0.14}" fill="${P.core}" opacity=".8"/>`;
}
// eucalyptus spray: a curved stem with round silver-sage leaves
function eucalyptus(x0, y0, x1, y1, bend, n, size, col = C.sage) {
  const mx = (x0 + x1) / 2 + bend[0], my = (y0 + y1) / 2 + bend[1];
  let s = `<path d="M${x0} ${y0} Q${mx} ${my} ${x1} ${y1}" fill="none" stroke="${C.sageD}" stroke-width="1.1" opacity=".8"/>`;
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 0.6), u = 1 - t;
    const x = u * u * x0 + 2 * u * t * mx + t * t * x1, y = u * u * y0 + 2 * u * t * my + t * t * y1;
    const side = i % 2 ? 1 : -1, sz = size * (1 - t * 0.45);
    const dx = 2 * u * (mx - x0) + 2 * t * (x1 - mx), dy = 2 * u * (my - y0) + 2 * t * (y1 - my), L = Math.hypot(dx, dy) || 1;
    const lx = x + (-dy / L) * sz * 0.9 * side, ly = y + (dx / L) * sz * 0.9 * side;
    s += `<ellipse cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" rx="${sz.toFixed(1)}" ry="${(sz * 0.86).toFixed(1)}" fill="${i % 3 ? col : C.sageL}" opacity="${i % 2 ? 0.82 : 0.7}" stroke="${C.sageD}" stroke-width=".5" stroke-opacity=".45"/>`;
  }
  return s;
}
// slender greenery leaf
const leaf = (x, y, len, ang, col = C.leaf, op = 0.75) =>
  `<path d="M${x} ${y} q${len * 0.35} -${len * 0.2} ${len} 0 q-${len * 0.65} ${len * 0.22} -${len} 0z" fill="${col}" opacity="${op}" transform="rotate(${ang} ${x} ${y})"/>`;
const bud = (x, y, r, col = C.blushD) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity=".75"/><path d="M${x - r} ${y + r * 0.4} q${r} ${r * 1.4} ${r * 2} 0" fill="${C.leaf}" opacity=".7"/>`;
const dot = (x, y, r = 1.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${C.gold}" opacity=".9"/>`;

// floral cluster for a top-left corner, in a 200x200 box (mirrored / rotated by CSS or the caller)
function cornerBody(p) {
  return eucalyptus(38, 30, 190, 22, [10, -18], 9, 9) + eucalyptus(30, 40, 22, 192, [-16, 10], 9, 9)
    + eucalyptus(48, 48, 150, 110, [10, -10], 6, 7, C.sageL)
    + leaf(60, 30, 46, -10) + leaf(30, 62, 44, 98) + leaf(78, 52, 36, 24, C.sageD, 0.6) + leaf(52, 80, 34, 66, C.sageD, 0.6)
    + leaf(112, 18, 30, -28, C.leaf, 0.55) + leaf(18, 118, 30, 112, C.leaf, 0.55)
    + rose(p + "a", 40, 40, 30, "blush") + rose(p + "b", 84, 26, 20, "white") + rose(p + "c", 24, 86, 19, "white")
    + rose(p + "d", 74, 70, 13, "blush") + bud(122, 34, 5) + bud(34, 124, 5) + bud(104, 58, 4, C.blush)
    + dot(138, 46) + dot(146, 40, 1.2) + dot(48, 140) + dot(42, 148, 1.2) + dot(96, 92, 1.3);
}
function floralCorner(cls = "", size = 200) {
  const p = nid("f");
  return `<svg class="${cls}" viewBox="0 0 200 200" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${cornerBody(p)}</svg>`;
}
// small sprig (viewfinder corners, thumbs): one rose + eucalyptus, 80x80
function sprigBody(p) {
  return eucalyptus(16, 14, 78, 10, [6, -8], 5, 5.5) + eucalyptus(14, 16, 10, 78, [-8, 6], 5, 5.5)
    + leaf(26, 14, 22, -8) + leaf(14, 28, 22, 96)
    + rose(p + "a", 18, 18, 14, "blush") + rose(p + "b", 38, 12, 8, "white") + rose(p + "c", 11, 38, 7.5, "white") + dot(52, 22, 1.2) + dot(22, 52, 1.2);
}
function sprig(cls = "") {
  const p = nid("s");
  return `<svg class="${cls}" viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${sprigBody(p)}</svg>`;
}

const uri = (svg) => `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
// images the stylesheet uses (set as custom properties on <html> by theme.js while this theme is on)
let vars = null;
export function cssVars() {
  if (vars) return vars;
  const paper = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .55  0 0 0 0 .45  0 0 0 0 .32  0 0 0 .09 0"/></filter><rect width="220" height="220" filter="url(#n)"/></svg>`;
  const divider = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 16" width="240" height="16"><path d="M8 8H100M140 8H232" stroke="${C.gold}" stroke-width="1"/><path d="M120 2l6 6-6 6-6-6z" fill="none" stroke="${C.gold}" stroke-width="1.1"/><circle cx="120" cy="8" r="1.6" fill="${C.gold}"/>${leaf(104, 8, 10, -20, C.gold, 0.9)}${leaf(136, 8, 10, 200, C.gold, 0.9)}<circle cx="6" cy="8" r="1.4" fill="${C.gold}"/><circle cx="234" cy="8" r="1.4" fill="${C.gold}"/></svg>`;
  vars = {
    "--w-corner": uri(floralCorner("", 200)),
    "--w-sprig": uri(sprig("").replace("<svg ", '<svg width="80" height="80" ')),
    "--w-paper": uri(paper),
    "--w-divider": uri(divider),
  };
  return vars;
}

// ---------- the vintage camera with a floral sprig (hero, empty states, poster, splash) ----------
export function cameraArt(cls = "") {
  const b = nid("b"), tp = nid("t"), gl = nid("g"), rg = nid("r"), lt = nid("l"), p = nid("cf");
  return `<svg class="${cls} wd-cam" viewBox="0 0 240 156" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${b}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf1"/><stop offset=".55" stop-color="#f3e8d6"/><stop offset="1" stop-color="#e5d5bd"/></linearGradient>
    <linearGradient id="${tp}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e2b8"/><stop offset=".45" stop-color="#d4b57a"/><stop offset="1" stop-color="#a98546"/></linearGradient>
    <radialGradient id="${rg}" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#fbefcf"/><stop offset=".5" stop-color="#d1b073"/><stop offset="1" stop-color="#9b7a3e"/></radialGradient>
    <radialGradient id="${gl}" cx=".42" cy=".38" r=".7"><stop offset="0" stop-color="#6b5a62"/><stop offset=".4" stop-color="#3a2f37"/><stop offset="1" stop-color="#17121a"/></radialGradient>
    <pattern id="${lt}" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".9" fill="#b9a280" opacity=".35"/></pattern>
  </defs>
  <ellipse cx="120" cy="149" rx="98" ry="5.5" fill="#6b5233" opacity=".16"/>
  <!-- top plate: rewind knob, viewfinder hump, shutter button -->
  <rect x="34" y="12" width="30" height="14" rx="4" fill="url(#${tp})" stroke="#8c6a33" stroke-width="1"/>
  <rect x="38" y="8" width="22" height="6" rx="2" fill="url(#${tp})" stroke="#8c6a33" stroke-width=".8"/>
  <path d="M92 26 L100 10 H150 L158 26z" fill="url(#${tp})" stroke="#8c6a33" stroke-width="1"/>
  <rect x="114" y="14" width="22" height="7" rx="1.5" fill="#3a2f37" opacity=".85"/>
  <rect x="174" y="14" width="22" height="12" rx="3" fill="url(#${tp})" stroke="#8c6a33" stroke-width="1"/>
  <circle cx="185" cy="12" r="5" fill="url(#${rg})" stroke="#8c6a33" stroke-width=".8"/>
  <!-- body: ivory leatherette with gold top and bottom trim -->
  <rect x="14" y="24" width="212" height="118" rx="16" fill="url(#${b})" stroke="#8c6a33" stroke-width="1.4"/>
  <rect x="14" y="48" width="212" height="70" fill="url(#${lt})"/>
  <path d="M14 48 H226 M14 118 H226" stroke="#c5a467" stroke-width="2"/>
  <path d="M14 51 H226 M14 115 H226" stroke="#e3cf9f" stroke-width=".8"/>
  <rect x="26" y="30" width="32" height="13" rx="3" fill="#2e262d" stroke="#a98546" stroke-width="1.2"/>
  <rect x="29" y="32.5" width="12" height="5" rx="1.5" fill="#8c7f9a" opacity=".55"/>
  <rect x="182" y="30" width="30" height="13" rx="3" fill="#f8f2e6" stroke="#a98546" stroke-width="1.2"/>
  ${[0, 1, 2, 3, 4].map((i) => `<rect x="${186 + i * 5}" y="32" width="1.6" height="9" fill="#d9c7a4"/>`).join("")}
  <!-- lens with gold rings -->
  <circle cx="120" cy="84" r="44" fill="#9b7a3e"/>
  <circle cx="120" cy="84" r="42" fill="url(#${rg})"/>
  <circle cx="120" cy="84" r="33" fill="#2e262d" stroke="#e3cf9f" stroke-width="1.2"/>
  <circle cx="120" cy="84" r="27" fill="url(#${gl})"/>
  <circle cx="120" cy="84" r="17" fill="none" stroke="#c5a467" stroke-width=".9" opacity=".7"/>
  <ellipse cx="110" cy="74" rx="8" ry="5" fill="#fff" opacity=".7" transform="rotate(-30 110 74)"/>
  <circle cx="132" cy="96" r="2.6" fill="#fff" opacity=".45"/>
  <text x="120" y="56.5" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="5.6" fill="#8c6a33" letter-spacing="1.4">SNAPQUEST · 35mm</text>
  <!-- strap lugs + a satin ribbon -->
  <rect x="9" y="58" width="7" height="14" rx="2.5" fill="url(#${tp})" stroke="#8c6a33" stroke-width=".8"/>
  <rect x="224" y="58" width="7" height="14" rx="2.5" fill="url(#${tp})" stroke="#8c6a33" stroke-width=".8"/>
  <path d="M231 66 q8 4 6 18 q-2 12 2 22" fill="none" stroke="#efcfc8" stroke-width="4" stroke-linecap="round" opacity=".9"/>
  <!-- floral sprig tucked on the top-left corner -->
  <g transform="translate(2 4) scale(.62)">${cornerBody(p)}</g>
</svg>`;
}

// ---------- small UI icons: fine gold line icons (currentColor) ----------
export function icon(name) {
  const S = (d) => `<svg class="pxicon wdicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  if (name === "flash") return S(`<path d="M13.5 2.5 5.5 13.5h5.5l-1.5 8 8-11h-5.5z"/>`);
  if (name === "flip") return S(`<path d="M4 9a8 8 0 0 1 14.5-3.5M20 15a8 8 0 0 1-14.5 3.5"/><path d="M19 2.5v4h-4M5 21.5v-4h4"/>`);
  // gallery: a photo with a little mountain + sun, a second photo behind it
  if (name === "roll") return S(`<path d="M7 5.5V4.8A1.8 1.8 0 0 1 8.8 3h10.4A1.8 1.8 0 0 1 21 4.8v10.4a1.8 1.8 0 0 1-1.8 1.8h-.7"/><rect x="3" y="7" width="14" height="14" rx="1.8"/><path d="M3.5 18.5l4.2-4.6 3 3 1.8-1.8 4 3.9"/><circle cx="12.6" cy="11.3" r="1.5"/>`);
  if (name === "back") return S(`<path d="M15 5l-7 7 7 7"/>`);
  if (name === "dl") return S(`<path d="M12 3.5v11M7 10l5 5 5-5M4 19.5h16"/>`);
  if (name === "trash") return S(`<path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5M10 10.5v6M14 10.5v6"/>`);
  if (name === "close") return S(`<path d="M6 6l12 12M18 6 6 18"/>`);
  return S("");
}

// filter buttons = little gold medallions (fine gold line art on ivory)
export function filterIcon(id) {
  const G = C.goldD;
  const S = (d) => `<svg class="ficon wdficon" viewBox="0 0 32 32" fill="none" stroke="${G}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  if (id === "vivid") return S(`${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="16" cy="10.2" rx="3.6" ry="5.2" transform="rotate(${a} 16 16)" fill="${C.blush}" fill-opacity=".85"/>`).join("")}<circle cx="16" cy="16" r="2.6" fill="${C.gold}" stroke="${G}"/>`);
  if (id === "bw") return S(`<circle cx="16" cy="16" r="9"/><path d="M16 7a9 9 0 0 1 0 18z" fill="${G}" stroke="none"/>`);
  return S(`<rect x="6" y="9" width="20" height="14" rx="1.8"/><path d="M9.5 9v14M22.5 9v14" stroke-dasharray="1.6 2" stroke-width="1.3"/><path d="M16 12.2v7.6M12.2 16h7.6" stroke-width="1.3"/><path d="M13.6 13.6l4.8 4.8M18.4 13.6l-4.8 4.8" stroke-width="1"/>`);
}

export function googleIcon() {
  return `<svg class="g-logo" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"/>
  <path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/>
  <path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"/>
  <path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"/></svg>`;
}

// developing photo (guest roll before reveal): a gold hourglass in a fine oval frame
export function developingArt() {
  return `<svg class="dev-art" viewBox="0 0 32 32" fill="none" stroke="${C.goldD}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <ellipse cx="16" cy="16" rx="12.5" ry="14" stroke="${C.gold}" stroke-width="1"/>
  <path d="M11 7.5h10M11 24.5h10M12 7.5c0 5 8 5.5 8 8.5s-8 3.5-8 8.5M20 7.5c0 5-8 5.5-8 8.5s8 3.5 8 8.5"/>
  <path d="M13.5 23h5l-2.5-2.2z" fill="${C.gold}" stroke="none"/><circle cx="16" cy="16.6" r=".9" fill="${C.goldD}" stroke="none"/></svg>`;
}

// header: ivory-to-blush wash, soft gold bokeh, floral garlands from both top corners.
// (a <div class="scene"> of SVGs: the corners keep their size whatever the screen width)
export function heroScene() {
  const sky = nid("k"), gw = nid("w");
  const dots = [[18, 30, 6], [46, 16, 3.5], [70, 40, 5], [104, 22, 4], [132, 44, 6.5], [150, 18, 3], [88, 64, 3.5], [30, 70, 4], [124, 72, 3]];
  return `<div class="scene wd-scene" aria-hidden="true">
  <svg class="wd-bg" viewBox="0 0 160 100" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="${sky}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf3ea"/><stop offset=".6" stop-color="#f8e9e1"/><stop offset="1" stop-color="#f4e4d6"/></linearGradient>
    <radialGradient id="${gw}"><stop offset="0" stop-color="#e9d3a2" stop-opacity=".55"/><stop offset="1" stop-color="#e9d3a2" stop-opacity="0"/></radialGradient></defs>
    <rect width="160" height="100" fill="url(#${sky})"/>
    ${dots.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r * 1.6}" fill="url(#${gw})"/>`).join("")}
  </svg>
  ${floralCorner("wd-fl wd-fl-l")}${floralCorner("wd-fl wd-fl-r")}
</div>`;
}

// label printed on the camera deck (camera screen)
export function cameraDeckLabel(shots) {
  return `<div class="deck-label"><span class="dk-brand">SnapQuest</span><i aria-hidden="true"></i><span>${shots} EXP</span></div>`;
}

export function logo(a = "Snap", b = "Quest") {
  return `<a class="logo" href="#/"><span class="a">${a}</span><span class="b">${b}</span></a>`;
}

// viewfinder overlay: the ivory mat's inner gold line + a small floral sprig in each corner
export function osd() {
  return `<div class="vf-osd wd-vf" aria-hidden="true"><span class="wd-line"></span><i class="wd-c tl"></i><i class="wd-c tr"></i><i class="wd-c bl"></i><i class="wd-c br"></i></div>`;
}

// ---------- mini preview for the host's theme picker (self-contained colours) ----------
export function themeThumb() {
  const bg = nid("k"), p1 = nid("t"), p2 = nid("u"), bt = nid("b");
  return `<svg class="tp-svg" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf3ea"/><stop offset="1" stop-color="#f4e4d6"/></linearGradient>
  <linearGradient id="${bt}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a07c3c"/><stop offset="1" stop-color="#7a5a24"/></linearGradient></defs>
  <rect width="120" height="80" fill="url(#${bg})"/>
  <rect x="20" y="14" width="80" height="60" rx="5" fill="#fffcf6" stroke="#c5a467" stroke-width="1"/>
  <rect x="23" y="17" width="74" height="54" rx="3" fill="none" stroke="#e3cf9f" stroke-width=".6"/>
  <path d="M38 33c3-6 7-6 6 0s-4 7-1 4 5-7 8-4 0 6 3 3 5-6 8-2 2 5 6 1 5-4 7-1" fill="none" stroke="#5a4426" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M44 41H76" stroke="#c5a467" stroke-width=".8"/><circle cx="60" cy="41" r="1.2" fill="#c5a467"/>
  <rect x="36" y="46" width="48" height="2.4" rx="1.2" fill="#a8998a"/><rect x="42" y="51" width="36" height="2.4" rx="1.2" fill="#c3b6a8"/>
  <rect x="36" y="58" width="48" height="9" rx="4.5" fill="url(#${bt})"/><rect x="48" y="61.5" width="24" height="2" rx="1" fill="#fffaf0"/>
  <g transform="translate(-6 -6) scale(.3)">${cornerBody(p1)}</g>
  <g transform="translate(126 86) rotate(180) scale(.3)">${cornerBody(p2)}</g>
</svg>`;
}

// ---------- printable QR poster (canvas): ivory card, gold double frame, florals, script names ----------
function svgImage(svg, w, h) {
  const img = new Image(w, h);
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.replace(/ (width|height)="[^"]*"/g, "").replace("<svg ", `<svg width="${w}" height="${h}" `));
  return img.decode().then(() => img, () => null);
}
async function drawPoster(x, o) {
  const { W, H, name, code, link, qr, scan, date, wrap, roundRect } = o;
  // paper
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#fdf8f0"); g.addColorStop(1, "#f6ebdc");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // gold double frame
  x.strokeStyle = "#c5a467"; x.lineWidth = 4; x.strokeRect(44, 44, W - 88, H - 88);
  x.strokeStyle = "#e3cf9f"; x.lineWidth = 2; x.strokeRect(60, 60, W - 120, H - 120);
  // florals in two corners
  const fl = await svgImage(floralCorner("", 200), 420, 420);
  if (fl) {
    x.drawImage(fl, 0, 0, 420, 420);
    x.save(); x.translate(W, H); x.rotate(Math.PI); x.drawImage(fl, 0, 0, 420, 420); x.restore();
  }
  x.textAlign = "center"; x.textBaseline = "alphabetic";
  x.fillStyle = "#8c6a33"; x.font = `600 30px SQSerif, Georgia, serif`;
  x.fillText("S N A P Q U E S T", W / 2, 140);
  // event name in script: as big as fits in two lines (90 px down to 54 px)
  x.fillStyle = "#4a3a26";
  let fs = 90; const maxW = W - 240;
  const lines = (f) => { x.font = `${f}px SQScript, "Great Vibes", cursive`; const out = []; let line = "";
    for (const w of String(name).split(/\s+/)) { const t = line ? line + " " + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line); return out; };
  let L = lines(fs); while ((L.length > 2 || L.some((l) => x.measureText(l).width > maxW)) && fs > 54) L = lines(fs -= 4);
  L = L.slice(0, 2); if (lines(fs).length > 2) L[1] = L[1].replace(/\s*\S*$/, "") + " …";
  const lh = fs * 1.08, y0 = L.length > 1 ? 262 : 300;
  L.forEach((l, i) => x.fillText(l, W / 2, y0 + i * lh));
  x.fillStyle = "#685a4b"; x.font = `italic 600 36px SQSerif, Georgia, serif`;
  if (date) x.fillText(date, W / 2, 412);
  // ornament
  const oy = 452;
  x.strokeStyle = "#c5a467"; x.lineWidth = 2;
  x.beginPath(); x.moveTo(W / 2 - 170, oy); x.lineTo(W / 2 - 22, oy); x.moveTo(W / 2 + 22, oy); x.lineTo(W / 2 + 170, oy); x.stroke();
  x.beginPath(); x.moveTo(W / 2, oy - 12); x.lineTo(W / 2 + 12, oy); x.lineTo(W / 2, oy + 12); x.lineTo(W / 2 - 12, oy); x.closePath(); x.stroke();
  // QR on an ivory mat with a gold edge
  const s = 580, qx = (W - s) / 2, qy = 520;
  x.fillStyle = "rgba(107,82,51,.12)"; roundRect(x, qx - 30, qy - 26, s + 60, s + 60, 18); x.fill();
  x.fillStyle = "#fffdf8"; roundRect(x, qx - 34, qy - 34, s + 68, s + 68, 18); x.fill();
  x.strokeStyle = "#c5a467"; x.lineWidth = 3; x.stroke();
  x.strokeStyle = "#e3cf9f"; x.lineWidth = 1.5; roundRect(x, qx - 20, qy - 20, s + 40, s + 40, 10); x.stroke();
  x.drawImage(qr, qx, qy, s, s);
  // scan me, code (lining figures: a system serif), link
  x.fillStyle = "#4a3a26"; x.font = `80px SQScript, "Great Vibes", cursive`;
  x.fillText(scan, W / 2, qy + s + 150);
  x.fillStyle = "#3a2f25"; x.font = `700 46px "Times New Roman", Times, serif`;
  x.fillText(code.split("").join(" "), W / 2, qy + s + 230);
  x.fillStyle = "#685a4b"; x.font = `600 30px SQSerif, Georgia, serif`;
  x.fillText(link.replace(/^https?:\/\//, ""), W / 2, qy + s + 285);
}
// colours used when drawing the printable QR poster (canvas, so no CSS vars); draw() replaces the default layout
export const poster = {
  bg: "#fbf6ec", band: "#f3eadb", card: "#fffcf6", ink: "#3a2f25", accent: "#c5a467", title: "#4a3a26", font: "SQSerif", body: "SQSerif", script: "SQScript", smooth: true,
  draw: drawPoster,
};

// v1.0.16 "install to home screen" step art, on an ivory panel with a gold frame.
// kind = android (install prompt) | safari (open in Safari) | share | addhome | confirm (older iOS steps, unused since v1.0.17)
export function installArt(kind) {
  const p = nid("ia"), bg = nid("ib");
  const G = C.goldD, GL = C.gold;
  const tile = (x, y, s) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.24}" fill="#fffcf6" stroke="${G}" stroke-width="1.2"/><rect x="${x + s * 0.18}" y="${y + s * 0.34}" width="${s * 0.64}" height="${s * 0.4}" rx="${s * 0.08}" fill="${C.cream}" stroke="${G}" stroke-width=".9"/><circle cx="${x + s * 0.5}" cy="${y + s * 0.54}" r="${s * 0.13}" fill="#3a2f37" stroke="${GL}" stroke-width="1"/>`;
  let body = "";
  if (kind === "android") {
    body = `<rect x="56" y="6" width="48" height="92" rx="9" fill="#fffcf6" stroke="${G}" stroke-width="1.6"/><rect x="60" y="14" width="40" height="78" rx="4" fill="${C.cream}"/>
      ${[[64, 20, C.blush], [82, 20, C.sageL], [64, 40, C.goldL]].map(([x, y, col]) => `<rect x="${x}" y="${y}" width="14" height="14" rx="4" fill="${col}"/>`).join("")}
      ${tile(82, 40, 14)}<rect x="79" y="37" width="20" height="20" rx="6" fill="none" stroke="${G}" stroke-width="1.6"/>
      <path d="M128 22v20M121 35l7 7 7-7M119 50h18" fill="none" stroke="${G}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <g transform="translate(-4 -4) scale(.3)">${cornerBody(p)}</g>`;
  } else if (kind === "safari") {
    body = `<circle cx="80" cy="52" r="34" fill="#fffcf6" stroke="${G}" stroke-width="1.6"/><circle cx="80" cy="52" r="28" fill="none" stroke="${GL}" stroke-width="1"/>
      ${Array.from({ length: 24 }, (_, i) => `<path d="M80 ${i % 2 ? 26 : 25}v3.5" stroke="${G}" stroke-width="1" transform="rotate(${i * 15} 80 52)"/>`).join("")}
      <path d="M80 52l14-18-5 23z" fill="${C.rose}"/><path d="M80 52l-14 18 5-23z" fill="${C.goldL}" stroke="${G}" stroke-width=".6"/><circle cx="80" cy="52" r="2.4" fill="${G}"/>
      <g transform="translate(-4 -4) scale(.3)">${cornerBody(p)}</g>`;
  } else {
    body = `<rect x="40" y="20" width="80" height="62" rx="8" fill="#fffcf6" stroke="${G}" stroke-width="1.4"/>
      <g fill="none" stroke="${G}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M80 34v22M73 41l7-7 7 7"/><path d="M73 46h-5v18h24V46h-5"/></g>
      <g transform="translate(-4 -4) scale(.3)">${cornerBody(p)}</g>`;
  }
  return `<svg class="inst-art wd-inst" viewBox="0 0 160 100" overflow="hidden" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdf6ee"/><stop offset="1" stop-color="#f5e8dc"/></linearGradient>
  <clipPath id="${bg}c"><rect width="160" height="100" rx="10"/></clipPath></defs>
  <g clip-path="url(#${bg}c)"><rect width="160" height="100" fill="url(#${bg})"/><rect x="4" y="4" width="152" height="92" rx="7" fill="none" stroke="${C.goldL}" stroke-width="1"/>${body}</g></svg>`;
}
export { floralCorner };
