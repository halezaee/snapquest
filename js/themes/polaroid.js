// THEME ART: polaroid (v1.0.25) — a classic instant camera. Warm cream body, the thin five-colour rainbow stripe,
// black viewfinder window, red round shutter; photos shown as instant prints (thick white bottom-heavy frames).
// General use: no wedding / party / holiday motifs. Smooth vector SVG, no external images.
// Exports the same function names as js/themes/pixel.js (see js/theme.js).

let uid = 0;
const nid = (p) => `pl${p}${++uid}`;
export const C = {
  body: "#f7f2e7", bodyL: "#fffcf5", bodyD: "#e6dece", edge: "#b9ae9a", ink: "#2b2724", soft: "#5c554d", win: "#1d1b1a",
  red: "#d6392d", redL: "#f0675a", redD: "#9e281f", linen: "#ebe6de", linenD: "#ddd6cb", print: "#ffffff",
  r1: "#e5483b", r2: "#f28c28", r3: "#f6c234", r4: "#4aa557", r5: "#2f7fc1",
};
export const RAINBOW = [C.r1, C.r2, C.r3, C.r4, C.r5];
// horizontal rainbow stripe of 5 bars inside (x, y, w, h)
const stripeH = (x, y, w, h) => RAINBOW.map((c, i) => `<rect x="${x}" y="${(y + (i * h) / 5).toFixed(2)}" width="${w}" height="${(h / 5 + 0.05).toFixed(2)}" fill="${c}"/>`).join("");
// vertical rainbow stripe of 5 bars inside (x, y, w, h)
const stripeV = (x, y, w, h) => RAINBOW.map((c, i) => `<rect x="${(x + (i * w) / 5).toFixed(2)}" y="${y}" width="${(w / 5 + 0.05).toFixed(2)}" height="${h}" fill="${c}"/>`).join("");

// a small photo inside an instant print: soft sky, sun, two hills (general, no motif)
function snap(id, x, y, w, h) {
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc6e8"/><stop offset=".62" stop-color="#f6d9a8"/><stop offset="1" stop-color="#f2b880"/></linearGradient></defs>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id})"/>
  <circle cx="${x + w * 0.7}" cy="${y + h * 0.36}" r="${w * 0.1}" fill="#fff3cf"/>
  <path d="M${x} ${y + h * 0.78} Q${x + w * 0.3} ${y + h * 0.5} ${x + w * 0.58} ${y + h * 0.8} T${x + w} ${y + h * 0.7} V${y + h} H${x}z" fill="#6f9e6a"/>
  <path d="M${x} ${y + h * 0.9} Q${x + w * 0.45} ${y + h * 0.7} ${x + w} ${y + h * 0.92} V${y + h} H${x}z" fill="#4f7d55"/>`;
}
// an instant print (white frame, thick bottom) with a photo; (x, y) top-left, w wide
function print(x, y, w, opts = {}) {
  const h = w * 1.2, m = w * 0.07, pid = nid("p");
  const ph = w - 2 * m;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${w * 0.02}" fill="${C.print}" stroke="${opts.edge || "#d9d2c5"}" stroke-width="${opts.sw || 0.8}"/>
  ${opts.blank ? `<rect x="${x + m}" y="${y + m}" width="${ph}" height="${ph}" fill="${opts.blank}"/>` : snap(pid, x + m, y + m, ph, ph)}`;
}

// ---------- the instant camera with a print ejecting (hero, empty states, splash) ----------
// viewBox 240 x 212: body 22..218 x 12..132, slot at y=122; the print slides out below it (class pl-print, clipped)
export function cameraArt(cls = "") {
  const b = nid("b"), bt = nid("t"), gl = nid("g"), fl = nid("f"), cp = nid("c"), rd = nid("r");
  return `<svg class="${cls} pl-cam" viewBox="0 0 240 212" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${b}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf7"/><stop offset=".6" stop-color="#f6f0e3"/><stop offset="1" stop-color="#e9e0cf"/></linearGradient>
    <linearGradient id="${bt}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3532"/><stop offset="1" stop-color="#1d1b1a"/></linearGradient>
    <radialGradient id="${gl}" cx=".4" cy=".36" r=".72"><stop offset="0" stop-color="#5d6a78"/><stop offset=".45" stop-color="#26303b"/><stop offset="1" stop-color="#0c0f13"/></radialGradient>
    <linearGradient id="${fl}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset="1" stop-color="#bfc6cd"/></linearGradient>
    <radialGradient id="${rd}" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="${C.redL}"/><stop offset=".55" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redD}"/></radialGradient>
    <clipPath id="${cp}"><rect x="0" y="122.5" width="240" height="90"/></clipPath>
    <clipPath id="${cp}b"><rect x="22" y="12" width="196" height="120" rx="26"/></clipPath>
  </defs>
  <ellipse cx="120" cy="206" rx="92" ry="4.5" fill="#5a4d3c" opacity=".14"/>
  <!-- print sliding out of the slot (drawn first; the body covers its top) -->
  <g clip-path="url(#${cp})"><g class="pl-print">
    <g transform="translate(0 2)"><rect x="66" y="80" width="108" height="122" rx="2" fill="#000" opacity=".08"/></g>
    ${print(66, 78, 108, { edge: "#cfc7b8" })}
  </g></g>
  <!-- body -->
  <rect x="22" y="12" width="196" height="120" rx="26" fill="url(#${b})" stroke="${C.edge}" stroke-width="1.6"/>
  <!-- top band: flash + viewfinder -->
  <path d="M22 38 V36 a24 24 0 0 1 24 -24 H194 a24 24 0 0 1 24 24 V38 Z" fill="url(#${bt})"/>
  <rect x="36" y="18" width="50" height="15" rx="4" fill="url(#${fl})" stroke="#7d858d" stroke-width=".8"/>
  ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${40 + i * 6.4}" y="20.5" width="2.2" height="10" rx="1" fill="#9aa2aa" opacity=".55"/>`).join("")}
  <rect x="172" y="17" width="28" height="17" rx="5" fill="#0c0d0f" stroke="#55504b" stroke-width="1.2"/>
  <rect x="176" y="20" width="9" height="5" rx="2" fill="#8794a3" opacity=".55"/>
  <!-- the rainbow stripe across the front (clipped to the body) -->
  <g clip-path="url(#${cp}b)">${stripeH(22, 104, 196, 11)}</g>
  <!-- lens -->
  <circle cx="120" cy="69" r="33" fill="#2b2724"/>
  <circle cx="120" cy="69" r="30" fill="#3c3733" stroke="#55504b" stroke-width="1.2"/>
  <circle cx="120" cy="69" r="23.5" fill="url(#${gl})"/>
  <circle cx="120" cy="69" r="14.5" fill="none" stroke="#6d7c8c" stroke-width="1" opacity=".55"/>
  <ellipse cx="111" cy="60" rx="7.5" ry="4.6" fill="#fff" opacity=".55" transform="rotate(-32 111 60)"/>
  <circle cx="130" cy="79" r="2.2" fill="#fff" opacity=".35"/>
  <!-- red shutter button + small light sensor -->
  <circle cx="52" cy="72" r="13" fill="#e6dccb"/>
  <circle cx="52" cy="72" r="10.5" fill="url(#${rd})" stroke="${C.redD}" stroke-width="1"/>
  <ellipse cx="48.5" cy="68" rx="3.4" ry="2.1" fill="#fff" opacity=".5"/>
  <circle cx="186" cy="62" r="6" fill="#1d1b1a"/><circle cx="186" cy="62" r="3.5" fill="#4a3f6a" opacity=".8"/>
  <!-- print slot -->
  <rect x="60" y="119.5" width="120" height="5" rx="2.5" fill="#1d1b1a"/>
</svg>`;
}

// ---------- small UI icons: rounded line icons (currentColor) ----------
export function icon(name) {
  const S = (d) => `<svg class="pxicon plicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  if (name === "flash") return S(`<path d="M13.5 2.5 5.5 13.5h5.5l-1.5 8 8-11h-5.5z"/>`);
  if (name === "flip") return S(`<path d="M4 9a8 8 0 0 1 14.5-3.5M20 15a8 8 0 0 1-14.5 3.5"/><path d="M19 2.5v4h-4M5 21.5v-4h4"/>`);
  // gallery: a little stack of instant prints
  if (name === "roll") return S(`<path d="M8 4.2 17.6 3a1.4 1.4 0 0 1 1.6 1.2l1.6 12.4"/><rect x="3.5" y="6.5" width="12.5" height="15" rx="1.4"/><rect x="5.6" y="8.6" width="8.3" height="8" rx=".6"/>`);
  if (name === "back") return S(`<path d="M15 5l-7 7 7 7"/>`);
  if (name === "dl") return S(`<path d="M12 3.5v11M7 10l5 5 5-5M4 19.5h16"/>`);
  if (name === "trash") return S(`<path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5M10 10.5v6M14 10.5v6"/>`);
  if (name === "close") return S(`<path d="M6 6l12 12M18 6 6 18"/>`);
  return S("");
}

// filter buttons: charcoal line icons on a cream round button
export function filterIcon(id) {
  const K = C.ink;
  const S = (d) => `<svg class="ficon plficon" viewBox="0 0 32 32" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${d}</svg>`;
  // vivid: a sun with a rainbow arc
  if (id === "vivid") return S(`${RAINBOW.map((c, i) => `<path d="M${5 + i * 1.6} 22a${11 - i * 1.6} ${11 - i * 1.6} 0 0 1 ${22 - i * 3.2} 0" stroke="${c}" stroke-width="1.7"/>`).join("")}<circle cx="16" cy="22" r="2.6" fill="${C.r3}" stroke="${K}" stroke-width="1.4"/><path d="M4 25.5h24" stroke-width="1.6"/>`);
  if (id === "bw") return S(`<circle cx="16" cy="16" r="9"/><path d="M16 7a9 9 0 0 1 0 18z" fill="${K}" stroke="none"/>`);
  // dazz: a tiny instant print
  return S(`<rect x="8.5" y="5.5" width="15" height="19" rx="1.4"/><rect x="11" y="8" width="10" height="9.5" rx=".6" fill="${C.r3}" fill-opacity=".55"/><path d="M11 15.5l3-3 2.5 2.5 1.5-1.5 3 3" stroke-width="1.5"/>`);
}

export function googleIcon() {
  return `<svg class="g-logo" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"/>
  <path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/>
  <path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"/>
  <path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"/></svg>`;
}

// developing photo (guest roll before reveal): the dark, still-developing image area of an instant print
export function developingArt() {
  const g = nid("d");
  return `<svg class="dev-art pl-dev" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><radialGradient id="${g}" cx=".42" cy=".4" r=".8"><stop offset="0" stop-color="#7c8a86"/><stop offset=".55" stop-color="#4e5a5c"/><stop offset="1" stop-color="#2f3538"/></radialGradient></defs>
  <rect width="32" height="32" fill="url(#${g})"/>
  <path d="M12.5 10h7M12.5 22h7M13.3 10c0 3.4 5.4 3.8 5.4 6s-5.4 2.6-5.4 6M18.7 10c0 3.4-5.4 3.8-5.4 6s5.4 2.6 5.4 6" fill="none" stroke="#f3ede2" stroke-width="1.2" stroke-linecap="round" opacity=".8"/>
  <path d="M14.4 21h3.2l-1.6-1.5z" fill="#f3ede2" opacity=".8"/></svg>`;
}

// header: soft linen with a fine weave and two blank prints resting in the corners
// (a <div class="scene"> of SVGs: the prints keep their size whatever the screen width)
export function heroScene() {
  const wv = nid("w"), sh = nid("s");
  const cornerPrint = (cls, rot) => `<svg class="pl-hp ${cls}" viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg">
    <defs><filter id="${sh}${cls}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#5a4d3c" flood-opacity=".22"/></filter></defs>
    <g transform="rotate(${rot} 60 70)" filter="url(#${sh}${cls})">${print(14, 8, 92, { edge: "#ddd5c8" })}</g></svg>`;
  return `<div class="scene pl-scene" aria-hidden="true">
  <svg class="pl-bg" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <defs><pattern id="${wv}" width="3" height="3" patternUnits="userSpaceOnUse"><path d="M0 1.5H3M1.5 0V3" stroke="#d2cabd" stroke-width=".5" opacity=".35"/></pattern></defs>
    <rect width="100%" height="100%" fill="${C.linen}"/><rect width="100%" height="100%" fill="url(#${wv})"/>
  </svg>
  ${cornerPrint("pl-hp-l", -14)}${cornerPrint("pl-hp-r", 11)}
</div>`;
}

// label printed on the camera deck (camera screen)
export function cameraDeckLabel(shots) {
  return `<div class="deck-label"><span class="dk-brand">SnapQuest</span><span class="dk-exp">${shots} EXP</span></div>`;
}

export function logo(a = "Snap", b = "Quest") {
  return `<a class="logo" href="#/"><span class="a">${a}</span><span class="b">${b}</span></a>`;
}

// no on-screen display: the black viewfinder window is the frame
export const osd = () => "";

// ---------- mini preview for the host's theme picker (self-contained colours) ----------
export function themeThumb() {
  const b = nid("tb"), gl = nid("tg");
  return `<svg class="tp-svg" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><linearGradient id="${b}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf7"/><stop offset="1" stop-color="#ebe2d1"/></linearGradient>
  <radialGradient id="${gl}" cx=".4" cy=".36" r=".7"><stop offset="0" stop-color="#5d6a78"/><stop offset="1" stop-color="#0c0f13"/></radialGradient></defs>
  <rect width="120" height="80" fill="${C.linen}"/>
  <!-- a print on the right, slightly tilted -->
  <g transform="rotate(8 92 46)"><rect x="73" y="22" width="38" height="46" rx="1" fill="#000" opacity=".1" transform="translate(1 2)"/>${print(73, 22, 38, { edge: "#d4ccbe", sw: 0.6 })}</g>
  <!-- the camera -->
  <rect x="10" y="16" width="64" height="44" rx="10" fill="url(#${b})" stroke="${C.edge}" stroke-width="1"/>
  <path d="M10 27 V26 a10 10 0 0 1 10 -10 H64 a10 10 0 0 1 10 10 V27Z" fill="#26221f"/>
  <rect x="15" y="19" width="16" height="5" rx="1.5" fill="#d7dce1"/><rect x="60" y="18.5" width="9" height="6" rx="2" fill="#0c0d0f" stroke="#55504b" stroke-width=".6"/>
  <clipPath id="${b}c"><rect x="10" y="16" width="64" height="44" rx="10"/></clipPath>
  <g clip-path="url(#${b}c)">${stripeH(10, 48, 64, 5.5)}</g>
  <circle cx="42" cy="37" r="11" fill="#2b2724"/><circle cx="42" cy="37" r="7.6" fill="url(#${gl})"/><ellipse cx="39.2" cy="34" rx="2.4" ry="1.5" fill="#fff" opacity=".55" transform="rotate(-30 39.2 34)"/>
  <circle cx="21" cy="38" r="4" fill="${C.red}" stroke="${C.redD}" stroke-width=".6"/>
  <rect x="24" y="55" width="36" height="2" rx="1" fill="#1d1b1a"/>
</svg>`;
}

// ---------- printable QR poster (canvas): cream card, rainbow stripe, QR on a big instant print ----------
async function drawPoster(x, o) {
  const { W, H, name, code, link, qr, scan, date, roundRect } = o;
  x.fillStyle = "#f7f2e7"; x.fillRect(0, 0, W, H);
  // rainbow stripe across the top + a thin one at the bottom
  RAINBOW.forEach((c, i) => { x.fillStyle = c; x.fillRect(0, 70 + i * 9, W, 9.5); x.fillRect(0, H - 60 + i * 5, W, 5.5); });
  x.textAlign = "center"; x.textBaseline = "alphabetic";
  // logo: "Snap" in Nunito + "Quest" in the red marker, centred together
  x.font = `900 46px SQBody, Nunito, sans-serif`; const wa = x.measureText("Snap").width;
  x.font = `700 58px SQMarker, Caveat, cursive`; const wb = x.measureText("Quest").width;
  const lx = W / 2 - (wa + 8 + wb) / 2; x.textAlign = "left";
  x.fillStyle = "#2b2724"; x.font = `900 46px SQBody, Nunito, sans-serif`; x.fillText("Snap", lx, 192);
  x.save(); x.translate(lx + wa + 8, 196); x.rotate(-0.07); x.fillStyle = C.red; x.font = `700 58px SQMarker, Caveat, cursive`; x.fillText("Quest", 0, 0); x.restore();
  x.textAlign = "center";
  // event name: Nunito 900, as big as fits in two lines (72 -> 46 px)
  x.fillStyle = "#2b2724";
  let fs = 72; const maxW = W - 180;
  const lines = (f) => { x.font = `900 ${f}px SQBody, Nunito, sans-serif`; const out = []; let line = "";
    for (const w of String(name).split(/\s+/)) { const t = line ? line + " " + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line); return out; };
  let L = lines(fs); while ((L.length > 2 || L.some((l) => x.measureText(l).width > maxW)) && fs > 46) L = lines(fs -= 4);
  L = L.slice(0, 2); if (lines(fs).length > 2) L[1] = L[1].replace(/\s*\S*$/, "") + " …";
  const lh = fs * 1.12, y0 = L.length > 1 ? 290 : 320;
  L.forEach((l, i) => x.fillText(l, W / 2, y0 + i * lh));
  x.fillStyle = "#5c554d"; x.font = `800 34px SQBody, Nunito, sans-serif`;
  if (date) x.fillText(date, W / 2, 432);
  // the QR on a big instant print, tilted a little
  const pw = 700, ph = 840, m = 50, s = pw - 2 * m;
  x.save(); x.translate(W / 2, 480 + ph / 2); x.rotate(-0.025);
  x.fillStyle = "rgba(60, 45, 30, .16)"; roundRect(x, -pw / 2 + 6, -ph / 2 + 14, pw, ph, 10); x.fill();
  x.fillStyle = "#ffffff"; roundRect(x, -pw / 2, -ph / 2, pw, ph, 10); x.fill();
  x.strokeStyle = "#ddd5c8"; x.lineWidth = 2; x.stroke();
  x.drawImage(qr, -pw / 2 + m, -ph / 2 + m, s, s);
  x.fillStyle = "#2b2724"; x.font = `700 74px SQMarker, Caveat, cursive`;
  x.fillText(scan, 0, ph / 2 - 62);
  x.restore();
  x.fillStyle = "#2b2724"; x.font = `900 48px SQBody, Nunito, sans-serif`;
  x.fillText(code.split("").join(" "), W / 2, 1420);
  x.fillStyle = "#5c554d"; x.font = `800 30px SQBody, Nunito, sans-serif`;
  x.fillText(link.replace(/^https?:\/\//, ""), W / 2, 1476);
}
export const poster = {
  bg: "#f7f2e7", band: "#ebe6de", card: "#ffffff", ink: "#2b2724", accent: C.red, title: "#2b2724", font: "SQBody", body: "SQBody", script: "SQMarker", smooth: true,
  draw: drawPoster,
};

// v1.0.16 "install to home screen" step art on a linen panel.
// kind = android (install prompt) | safari (open in Safari) | share | addhome | confirm (older iOS steps, unused since v1.0.17)
export function installArt(kind) {
  const bg = nid("ib");
  const K = C.ink;
  const tile = (x, y, s) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.24}" fill="${C.bodyL}" stroke="${K}" stroke-width="1.2"/>${stripeV(x + s * 0.44, y + s * 0.12, s * 0.12, s * 0.76)}<circle cx="${x + s * 0.5}" cy="${y + s * 0.5}" r="${s * 0.2}" fill="#2b2724"/><circle cx="${x + s * 0.24}" cy="${y + s * 0.72}" r="${s * 0.07}" fill="${C.red}"/>`;
  let body = "";
  if (kind === "android") {
    body = `<rect x="56" y="6" width="48" height="92" rx="9" fill="${C.bodyL}" stroke="${K}" stroke-width="1.6"/><rect x="60" y="14" width="40" height="78" rx="4" fill="#efe9de"/>
      ${[[64, 20, C.r1], [82, 20, C.r4], [64, 40, C.r5]].map(([x, y, col]) => `<rect x="${x}" y="${y}" width="14" height="14" rx="4" fill="${col}" opacity=".85"/>`).join("")}
      ${tile(82, 40, 14)}<rect x="79" y="37" width="20" height="20" rx="6" fill="none" stroke="${K}" stroke-width="1.6"/>
      <path d="M128 22v20M121 35l7 7 7-7M119 50h18" fill="none" stroke="${K}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <g transform="rotate(-12 26 62)">${print(12, 40, 30, { edge: "#d4ccbe", sw: 0.6 })}</g>`;
  } else if (kind === "safari") {
    body = `<circle cx="80" cy="52" r="34" fill="${C.bodyL}" stroke="${K}" stroke-width="1.6"/><circle cx="80" cy="52" r="28" fill="none" stroke="#cfc6b6" stroke-width="1"/>
      ${Array.from({ length: 24 }, (_, i) => `<path d="M80 ${i % 2 ? 26 : 25}v3.5" stroke="${K}" stroke-width="1" transform="rotate(${i * 15} 80 52)"/>`).join("")}
      <path d="M80 52l14-18-5 23z" fill="${C.red}"/><path d="M80 52l-14 18 5-23z" fill="#cfc6b6" stroke="${K}" stroke-width=".6"/><circle cx="80" cy="52" r="2.4" fill="${K}"/>
      <g transform="rotate(10 134 60)">${print(120, 40, 28, { edge: "#d4ccbe", sw: 0.6 })}</g>`;
  } else {
    body = `<rect x="40" y="20" width="80" height="62" rx="8" fill="${C.bodyL}" stroke="${K}" stroke-width="1.4"/>
      <g fill="none" stroke="${K}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M80 34v22M73 41l7-7 7 7"/><path d="M73 46h-5v18h24V46h-5"/></g>`;
  }
  return `<svg class="inst-art pl-inst" viewBox="0 0 160 100" overflow="hidden" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><clipPath id="${bg}c"><rect width="160" height="100" rx="10"/></clipPath></defs>
  <g clip-path="url(#${bg}c)"><rect width="160" height="100" fill="${C.linen}"/>${stripeH(0, 92, 160, 8)}${body}</g></svg>`;
}
export { print as instantPrint };
