// THEME ART: digicam — a Y2K silver compact digital camera (early-2000s IXUS / Cyber-shot feel):
// brushed aluminium, small dark rubber buttons, blue-backlit LCD. Smooth vector SVG (not pixel art).
// Exports the same function names as js/themes/pixel.js (see js/theme.js).

let uid = 0;
const nid = (p) => `dc${p}${++uid}`;
const LCD = "#bff3ff", LCD_DIM = "#7fd3f0";

// ---------- the silver compact camera (hero, My events icon, empty states, poster) ----------
export function cameraArt(cls = "") {
  const g = nid("b"), hl = nid("h"), ring = nid("r"), glass = nid("g"), fl = nid("f"), br = nid("s"), top = nid("t");
  return `<svg class="${cls} dc-cam" viewBox="0 0 240 156" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fbfcfd"/><stop offset=".18" stop-color="#e4e8ec"/><stop offset=".5" stop-color="#c3c9d0"/>
      <stop offset=".78" stop-color="#aab1ba"/><stop offset="1" stop-color="#d9dde2"/></linearGradient>
    <linearGradient id="${top}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset="1" stop-color="#9ea6b0"/></linearGradient>
    <linearGradient id="${hl}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="${ring}" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#cdd3da"/><stop offset=".8" stop-color="#8e96a1"/><stop offset="1" stop-color="#c9ced5"/></radialGradient>
    <radialGradient id="${glass}" cx=".42" cy=".38" r=".7"><stop offset="0" stop-color="#3b5bb0"/><stop offset=".35" stop-color="#1c2b5e"/><stop offset=".75" stop-color="#0b1026"/><stop offset="1" stop-color="#05070f"/></radialGradient>
    <linearGradient id="${fl}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9d4de"/></linearGradient>
    <pattern id="${br}" width="240" height="2" patternUnits="userSpaceOnUse"><rect width="240" height="1" fill="#fff" opacity=".18"/></pattern>
  </defs>
  <ellipse cx="120" cy="148" rx="104" ry="6" fill="#000" opacity=".28"/>
  <!-- top plate: power + shutter -->
  <rect x="150" y="10" width="44" height="16" rx="6" fill="url(#${top})" stroke="#6f7782" stroke-width="1.2"/>
  <rect x="156" y="6" width="32" height="9" rx="4.5" fill="url(#${ring})" stroke="#6f7782" stroke-width="1"/>
  <rect x="118" y="15" width="18" height="8" rx="3" fill="#3a4049"/>
  <circle cx="127" cy="19" r="1.6" fill="#5fe08a"/>
  <!-- body -->
  <rect x="8" y="20" width="224" height="124" rx="24" fill="url(#${g})" stroke="#737b86" stroke-width="1.6"/>
  <rect x="8" y="20" width="224" height="124" rx="24" fill="url(#${br})"/>
  <path d="M32 24 H208 a22 22 0 0 1 20 14" fill="none" stroke="url(#${hl})" stroke-width="3" stroke-linecap="round"/>
  <rect x="14" y="126" width="212" height="12" rx="6" fill="#000" opacity=".06"/>
  <!-- flash window -->
  <rect x="24" y="36" width="54" height="22" rx="5" fill="#59616c"/>
  <rect x="26" y="38" width="50" height="18" rx="4" fill="url(#${fl})"/>
  ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${29 + i * 6}" y="39" width="2" height="16" fill="#aebdcb" opacity=".8"/>`).join("")}
  <rect x="26" y="38" width="50" height="5" rx="3" fill="#fff" opacity=".8"/>
  <!-- optical viewfinder + AF lamp -->
  <rect x="88" y="38" width="20" height="15" rx="3.5" fill="#222831" stroke="#59616c" stroke-width="1.2"/>
  <rect x="91" y="40.5" width="8" height="5" rx="1.5" fill="#5f7fb8" opacity=".75"/>
  <circle cx="200" cy="44" r="5" fill="#e7a23a" stroke="#7a4a12" stroke-width="1"/><circle cx="198.5" cy="42.5" r="1.6" fill="#ffe2a8"/>
  <!-- lens -->
  <circle cx="134" cy="88" r="47" fill="#7d8590"/>
  <circle cx="134" cy="88" r="45" fill="url(#${ring})"/>
  <circle cx="134" cy="88" r="36" fill="#2b3038" stroke="#9aa2ad" stroke-width="1.2"/>
  <circle cx="134" cy="88" r="30" fill="#14181f"/>
  <circle cx="134" cy="88" r="25" fill="url(#${glass})"/>
  <path d="M116 80 a20 20 0 0 1 22 -15" fill="none" stroke="#b58cff" stroke-width="2.4" opacity=".55" stroke-linecap="round"/>
  <path d="M152 96 a20 20 0 0 1 -12 12" fill="none" stroke="#6ff0c8" stroke-width="2" opacity=".45" stroke-linecap="round"/>
  <ellipse cx="124" cy="78" rx="7" ry="4.5" fill="#fff" opacity=".75" transform="rotate(-30 124 78)"/>
  <circle cx="145" cy="99" r="2.4" fill="#fff" opacity=".45"/>
  <text x="134" y="58.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="5.4" font-weight="700" fill="#5b636e" letter-spacing=".6">ZOOM LENS 3x 5.8-17.4mm</text>
  <!-- branding -->
  <text x="24" y="122" font-family="'SQDBody', 'Exo 2', Arial, sans-serif" font-style="italic" font-weight="800" font-size="15" fill="#4a525d">SnapQuest</text>
  <text x="25" y="133" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="6.2" fill="#6b737e" letter-spacing="1.6">DIGITAL</text>
  <rect x="188" y="116" width="32" height="13" rx="3" fill="#1d5fc4"/>
  <text x="204" y="125.4" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="6.6" fill="#fff">5.0 MP</text>
  <!-- strap lug -->
  <rect x="229" y="64" width="7" height="22" rx="3" fill="#8b939d" stroke="#5f6772" stroke-width="1"/>
</svg>`;
}

// ---------- small UI icons: smooth LCD-style line icons (currentColor) ----------
export function icon(name) {
  const S = (d) => `<svg class="pxicon dcicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  if (name === "flash") return S(`<path d="M13.5 2.5 5.5 13.5h5.5l-1.5 8 8-11h-5.5z" fill="currentColor"/>`);
  if (name === "flip") return S(`<path d="M4 9a8 8 0 0 1 14.5-3.5M20 15a8 8 0 0 1-14.5 3.5"/><path d="M19 2.5v4h-4M5 21.5v-4h4"/>`);
  if (name === "roll") return S(`<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M10 9v6l5-3z" fill="currentColor"/>`);
  if (name === "back") return S(`<path d="M15 5l-7 7 7 7"/>`);
  if (name === "dl") return S(`<path d="M12 3.5v11M7 10l5 5 5-5M4 19.5h16"/>`);
  if (name === "trash") return S(`<path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5M10 10.5v6M14 10.5v6"/>`);
  if (name === "close") return S(`<path d="M6 6l12 12M18 6 6 18"/>`);
  return S("");
}

// filter buttons = little LCD menu icons (monochrome backlit cyan on the navy tile)
export function filterIcon(id) {
  const S = (d) => `<svg class="ficon dcficon" viewBox="0 0 32 32" fill="none" stroke="${LCD}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  if (id === "vivid") return S(`<circle cx="16" cy="16" r="5.5" fill="${LCD}" fill-opacity=".35"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M16 5.5v3.5" transform="rotate(${a} 16 16)"/>`).join("")}`);
  if (id === "bw") return S(`<circle cx="16" cy="16" r="9.5"/><path d="M16 6.5a9.5 9.5 0 0 1 0 19z" fill="${LCD}" stroke="none"/>`);
  // dazz: film frame with sprockets + sparkle
  return S(`<rect x="5" y="8" width="22" height="16" rx="2"/><path d="M8 8v16M24 8v16" stroke-dasharray="2 2.2" stroke-width="1.6"/><path d="M16 11.5v9M11.5 16h9M13 13l6 6M19 13l-6 6" stroke-width="1.4"/>`);
}

export function googleIcon() {
  return `<svg class="g-logo" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"/>
  <path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/>
  <path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"/>
  <path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"/></svg>`;
}

// developing photo (guest roll before reveal): LCD "processing" hourglass + progress dots
export function developingArt() {
  return `<svg class="dev-art" viewBox="0 0 32 32" fill="none" stroke="${LCD}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M10 5h12M10 23h12M11 5c0 5 10 6 10 9s-10 4-10 9M21 5c0 5-10 6-10 9s10 4 10 9"/>
  <path d="M13 21h6l-3-2.5z" fill="${LCD}" stroke="none"/>
  ${[0, 1, 2, 3].map((i) => `<rect x="${8 + i * 4.5}" y="27" width="3" height="2" fill="${LCD}" stroke="none" opacity="${i < 2 ? 1 : 0.35}"/>`).join("")}</svg>`;
}

// header: night-event bokeh on deep LCD blue, faint scanlines + a horizon glow
export function heroScene() {
  const sky = nid("k"), glow = nid("w"), bk = nid("o"), sc = nid("l");
  const dots = [[14, 22, 9, "#6fd6ff", .28], [40, 12, 5, "#ffffff", .22], [62, 30, 12, "#3d8bff", .22], [92, 16, 7, "#b58cff", .22], [118, 34, 10, "#6fd6ff", .2],
    [142, 14, 8, "#ffffff", .18], [152, 44, 6, "#ffcf6f", .22], [28, 50, 7, "#ffcf6f", .18], [76, 54, 5, "#ffffff", .2], [104, 60, 9, "#3d8bff", .2], [132, 66, 6, "#6fd6ff", .2], [8, 70, 5, "#b58cff", .2]];
  return `<svg class="scene" viewBox="0 0 160 100" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${sky}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1430"/><stop offset=".55" stop-color="#13306b"/><stop offset="1" stop-color="#1d4c9c"/></linearGradient>
    <radialGradient id="${glow}" cx=".5" cy="1" r=".7"><stop offset="0" stop-color="#7fe3ff" stop-opacity=".55"/><stop offset="1" stop-color="#7fe3ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="${bk}"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".6" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <pattern id="${sc}" width="4" height="2" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="#000" opacity=".22"/></pattern>
  </defs>
  <rect width="160" height="100" fill="url(#${sky})"/>
  <rect y="40" width="160" height="60" fill="url(#${glow})"/>
  ${dots.map(([x, y, r, c, o]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${o}"/><circle cx="${x}" cy="${y}" r="${r * 0.6}" fill="url(#${bk})" opacity="${o}"/>`).join("")}
  <path d="M0 88 Q40 80 80 86 T160 84 V100 H0z" fill="#0b1a3d" opacity=".85"/>
  <path d="M0 92 Q50 86 100 91 T160 90 V100 H0z" fill="#081230"/>
  <rect width="160" height="100" fill="url(#${sc})"/>
</svg>`;
}

// label printed on the camera body (camera screen)
export function cameraDeckLabel(shots) {
  return `<div class="deck-label"><span class="dk-brand">SnapQuest</span><b>DIGITAL</b><span>${shots} SHOTS</span></div>`;
}

export function logo(a = "Snap", b = "Quest") {
  return `<a class="logo" href="#/"><span class="a">${a}</span><span class="b">${b}</span></a>`;
}

// ---------- LCD on-screen display over the viewfinder (app.js fills #osd-n / #osd-f / #osd-z / #osd-zk) ----------
export function osdIcon(name) {
  const S = (vb, d) => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  if (name === "battery") return S("0 0 26 14", `<rect x="1" y="1.5" width="21" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="22.6" y="4.5" width="2.4" height="5" rx="1" fill="currentColor"/>${[0, 1, 2, 3].map((i) => `<rect class="bb${i + 1}" x="${3.2 + i * 4.7}" y="3.7" width="3.7" height="6.6" fill="currentColor"/>`).join("")}`);
  if (name === "sd") return S("0 0 14 18", `<path d="M1 1.5h8.5l3.5 3.5v11.5h-12z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M4 2v3.5M6.5 2v3.5M9 2v3.5" stroke="currentColor" stroke-width="1.2"/>`);
  if (name === "flash") return S("0 0 14 18", `<path d="M8.5 1 2 10h4.5L5 17l7-9.5H7.5z" fill="currentColor"/>`);
  if (name === "mode") return S("0 0 18 18", `<circle cx="9" cy="9" r="7.6" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="9" y="12.6" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="10" fill="currentColor">P</text>`);
  return "";
}
export function osd() {
  return `<div class="vf-osd" aria-hidden="true" data-batt="4">
    <div class="osd-top">
      <span class="osd-i osd-batt">${osdIcon("battery")}</span><span class="osd-i osd-sd">${osdIcon("sd")}</span><span class="osd-i osd-mode">${osdIcon("mode")}</span><span class="osd-i osd-fl">${osdIcon("flash")}</span>
      <span class="osd-sp"></span><span class="osd-cnt">[<b id="osd-n">24</b>]</span>
    </div>
    <div class="osd-sub"><span id="osd-f">DAZZ</span><span class="osd-sp"></span><span id="osd-z">1.0x</span></div>
    <div class="osd-zbar"><i>W</i><span><em id="osd-zk"></em></span><i>T</i></div>
    <div class="osd-af"><i></i><i></i><i></i><i></i></div>
  </div>`;
}

// ---------- mini preview for the host's theme picker (self-contained colours) ----------
export function themeThumb() {
  const m = nid("m"), lcd = nid("c"), sky = nid("k");
  return `<svg class="tp-svg" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${sky}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1430"/><stop offset="1" stop-color="#1d4c9c"/></linearGradient>
    <linearGradient id="${m}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfcfd"/><stop offset=".5" stop-color="#c8ced5"/><stop offset="1" stop-color="#e3e6ea"/></linearGradient>
    <linearGradient id="${lcd}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16346e"/><stop offset="1" stop-color="#0b1a3d"/></linearGradient>
  </defs>
  <rect width="120" height="80" fill="url(#${sky})"/>
  <circle cx="20" cy="14" r="7" fill="#6fd6ff" opacity=".3"/><circle cx="96" cy="10" r="5" fill="#fff" opacity=".2"/><circle cx="70" cy="22" r="8" fill="#3d8bff" opacity=".25"/>
  <rect x="16" y="26" width="88" height="50" rx="8" fill="url(#${m})" stroke="#737b86" stroke-width="1"/>
  <rect x="22" y="31" width="76" height="16" rx="3" fill="url(#${lcd})" stroke="#0a0f1c" stroke-width="1.2"/>
  <rect x="26" y="36" width="34" height="3" rx="1" fill="${LCD}"/><rect x="26" y="41" width="20" height="2" rx="1" fill="${LCD_DIM}"/>
  <rect x="80" y="35" width="12" height="6" rx="1" fill="none" stroke="${LCD}" stroke-width="1"/><rect x="81.5" y="36.5" width="7" height="3" fill="${LCD}"/>
  <rect x="22" y="52" width="76" height="4" rx="2" fill="#8f97a2"/>
  <rect x="22" y="61" width="76" height="10" rx="4" fill="#1d5fc4"/><rect x="44" y="64.5" width="32" height="3" rx="1.5" fill="#fff"/>
  <circle cx="99" cy="22" r="10" fill="#d5dae0" stroke="#6f7782" stroke-width="1"/><circle cx="99" cy="22" r="6.5" fill="#1c2b5e"/><circle cx="97" cy="20" r="2" fill="#fff" opacity=".7"/>
</svg>`;
}

// colours used when drawing the printable QR poster (canvas, so no CSS vars)
export const poster = {
  bg: "#0f2350", band: "#1d4c9c", card: "#e9ecef", ink: "#161b23", accent: "#bff3ff", title: "#ffffff", font: "SQMono", body: "SQDBody", smooth: true,
};

// v1.0.16: "install to home screen" step for guests — smooth vector scenes on a camera-LCD panel.
// kind = share | addhome | confirm (iOS Safari steps), android (install prompt), safari (open in Safari).
export function installArt(kind) {
  const bg = nid("ib"), gl = nid("ig");
  const HL = "#7fe3ff", NAVY = "#0b1c44", SIL = "#e3e7eb", DIM = "#5b6370", BLUE = "#1d5fc4";
  const ring = (x, y, w, h, r = 6) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${HL}" stroke-width="2.5" filter="url(#${gl})"/>`;
  const shareIcon = (cx, cy, col) => `<g fill="none" stroke="${col}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M${cx} ${cy - 10}v14M${cx - 5} ${cy - 5}l5-5 5 5"/><path d="M${cx - 4} ${cy - 2}h-4v12h16V${cy - 2}h-4"/></g>`;
  const tile = (x, y, s) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.24}" fill="${NAVY}" stroke="#737b86"/><rect x="${x + s * 0.2}" y="${y + s * 0.32}" width="${s * 0.6}" height="${s * 0.42}" rx="${s * 0.08}" fill="${SIL}"/><circle cx="${x + s * 0.5}" cy="${y + s * 0.53}" r="${s * 0.14}" fill="${BLUE}" stroke="${NAVY}" stroke-width="1.2"/><rect x="${x + s * 0.58}" y="${y + s * 0.24}" width="${s * 0.16}" height="${s * 0.08}" rx="1" fill="${SIL}"/>`;
  const pointer = (cx, tipY) => `<path d="M${cx} ${tipY}l-7-9h4.5v-10h5v10H${cx + 7}z" fill="${HL}" stroke="${NAVY}" stroke-width="1.5" stroke-linejoin="round" filter="url(#${gl})"/>`;
  let body = "";
  if (kind === "share") {
    body = `<rect x="14" y="22" width="132" height="18" rx="9" fill="#f7f8fa"/><rect x="50" y="29" width="60" height="4" rx="2" fill="#9aa3ae"/>
      <rect x="0" y="50" width="160" height="50" fill="${SIL}"/><rect x="0" y="50" width="160" height="1.5" fill="#9aa3ae"/>
      <path d="M18 68l-6 7 6 7" fill="none" stroke="${BLUE}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M42 68l6 7-6 7" fill="none" stroke="#9aa3ae" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="64" y="57" width="32" height="34" rx="9" fill="#fff" opacity=".7"/>${ring(64, 57, 32, 34, 9)}${shareIcon(80, 75, BLUE)}
      <path d="M108 67c4-2 9-2 12 0v15c-3-2-8-2-12 0zM120 67c3-2 8-2 12 0v15c-4-2-9-2-12 0z" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>
      <rect x="140" y="67" width="12" height="12" rx="2.5" fill="none" stroke="${BLUE}" stroke-width="2"/><path d="M143 64h12v12" fill="none" stroke="${BLUE}" stroke-width="2"/>
      ${pointer(80, 54)}`;
  } else if (kind === "addhome") {
    const row = (y, hl, w) => `<rect x="12" y="${y}" width="136" height="24" rx="7" fill="${hl ? "#ffffff" : "#f1f3f5"}"/><rect x="22" y="${y + 10}" width="${w}" height="4.5" rx="2.2" fill="${hl ? "#161b23" : "#9aa3ae"}"/>`;
    body = `<rect x="4" y="4" width="152" height="96" rx="12" fill="${SIL}"/>
      ${row(10, false, 50)}${row(38, true, 78)}${row(66, false, 40)}
      <rect x="122" y="44" width="14" height="14" rx="3.5" fill="none" stroke="#161b23" stroke-width="2"/><path d="M129 47.5v7M125.5 51h7" stroke="#161b23" stroke-width="2" stroke-linecap="round"/>
      <rect x="126" y="17" width="8" height="10" rx="1.5" fill="none" stroke="#9aa3ae" stroke-width="2"/><circle cx="130" cy="78" r="4.5" fill="none" stroke="#9aa3ae" stroke-width="2"/>
      ${ring(12, 38, 136, 24, 7)}`;
  } else if (kind === "confirm") {
    body = `<rect x="0" y="0" width="160" height="100" fill="${SIL}"/><rect x="0" y="0" width="160" height="30" fill="#f7f8fa"/><rect x="0" y="30" width="160" height="1.5" fill="#9aa3ae"/>
      <rect x="12" y="13" width="26" height="5" rx="2.5" fill="${BLUE}" opacity=".75"/><rect x="62" y="13" width="36" height="5" rx="2.5" fill="#161b23"/>
      <rect x="114" y="6" width="38" height="19" rx="7" fill="#fff"/><rect x="122" y="13" width="22" height="5" rx="2.5" fill="${BLUE}"/>${ring(114, 6, 38, 19, 7)}
      ${tile(14, 44, 36)}<rect x="60" y="50" width="86" height="22" rx="6" fill="#fff" stroke="#c9ced5"/><rect x="68" y="59" width="46" height="4.5" rx="2.2" fill="#161b23"/>
      <rect x="60" y="80" width="64" height="3.5" rx="1.7" fill="#9aa3ae"/>`;
  } else if (kind === "android") {
    body = `<rect x="52" y="2" width="56" height="104" rx="10" fill="#2c3139" stroke="#8a929c" stroke-width="2"/><rect x="56" y="10" width="48" height="96" rx="4" fill="${NAVY}"/>
      ${[[61, 18, "#c4302a"], [83, 18, "#1d7a42"], [61, 40, "#f0a63a"]].map(([x, y, col]) => `<rect x="${x}" y="${y}" width="16" height="16" rx="4" fill="${col}" opacity=".85"/>`).join("")}
      ${tile(83, 40, 16)}${ring(80, 37, 22, 22, 6)}
      <path d="M130 18v22M122 33l8 8 8-8M120 50h20" fill="none" stroke="${HL}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" filter="url(#${gl})"/>
      <circle cx="28" cy="30" r="2" fill="${HL}" opacity=".7"/><circle cx="20" cy="70" r="3" fill="${HL}" opacity=".35"/><circle cx="140" cy="80" r="2.5" fill="${HL}" opacity=".5"/>`;
  } else if (kind === "safari") {
    body = `<circle cx="80" cy="50" r="38" fill="#f7f8fa" stroke="#8a929c" stroke-width="2"/><circle cx="80" cy="50" r="32" fill="${BLUE}"/>
      ${Array.from({ length: 24 }, (_, i) => `<path d="M80 ${i % 2 ? 21 : 19}v4" stroke="#fff" stroke-width="1.4" opacity=".8" transform="rotate(${i * 15} 80 50)"/>`).join("")}
      <path d="M80 50l16-20-6 26z" fill="#c4302a"/><path d="M80 50l-16 20 6-26z" fill="#fff"/><circle cx="80" cy="50" r="3" fill="${NAVY}"/>`;
  }
  return `<svg class="inst-art dc-inst" viewBox="0 0 160 100" overflow="hidden" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#18397e"/><stop offset="1" stop-color="#0b1c44"/></linearGradient>
  <filter id="${gl}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <clipPath id="${bg}c"><rect width="160" height="100" rx="10"/></clipPath></defs>
  <g clip-path="url(#${bg}c)"><rect width="160" height="100" fill="url(#${bg})"/>${body}</g></svg>`;
}
