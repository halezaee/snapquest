// SHELL look "darkroom" (v1.0.29, Hale 1 Jan 2027). NOT an event theme: it is never offered in the event theme picker
// and never stored on an event. It dresses the app shell only: landing, login, sign-up, My events, New event, account pages.
// Near-black charcoal, a soft red safelight glow, faint film grain, paper-white type (Inter) + small uppercase mono
// (JetBrains Mono) for dates / codes / counts. Anything not defined here falls back to the Pixel art (theme.js pick()).

const RED = "#E0483B", PAPER = "#F4F1EC";
let uid = 0;
const nid = (p) => `dr${p}${++uid}`;

// header background: the safelight glow + grain are CSS (css/themes/darkroom.css); this only marks the layer
// v1.0.31 texture: + warm string lights along the top (two CSS layers: wire/bulbs + glows that twinkle, opacity only)
export function heroScene() {
  return `<div class="scene dr-scene" aria-hidden="true"><i class="dr-lights"></i><i class="dr-glows"></i></div>`;
}

// wordmark: clean white sans + a small aperture mark with the red safelight dot
export function mark(cls = "dr-mark") {
  return `<svg class="${cls}" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="16" cy="16" r="13.5" fill="none" stroke="${PAPER}" stroke-width="2.2"/>
    <g fill="none" stroke="${PAPER}" stroke-width="1.6" stroke-linecap="round" opacity=".9">
      <path d="M16 2.5 L22.5 13.2"/><path d="M27.7 9.3 L21.6 20"/><path d="M27.7 22.7 L15.3 22.7"/>
      <path d="M16 29.5 L9.5 18.8"/><path d="M4.3 22.7 L10.4 12"/><path d="M4.3 9.3 L16.7 9.3"/>
    </g>
    <circle cx="16" cy="16" r="4.2" fill="${RED}"/>
  </svg>`;
}
export function logo(a = "Snap", b = "Quest") {
  return `<a class="logo dr-logo" href="#/" aria-label="${a}${b}">${mark()}<span class="a">${a}</span><span class="b">${b}</span></a>`;
}

// v1.0.31 texture: landing hero = two tilted instant prints (the party picture from the app icon + a birthday cake)
// taped over a strip of negatives with edge codes. The photos "develop" once (a milky fog fades away), the sparkler twinkles.
function heroPrints(cls) {
  const a = nid("a"), b = nid("b"), p = nid("p"), gl = nid("l"), ng = nid("n");
  const holes = (y) => Array.from({ length: 30 }, (_, k) => `<rect x="${5 + k * 16}" y="${y}" width="9" height="6" rx="1.4"/>`).join("");
  const negs = Array.from({ length: 7 }, (_, k) => `<rect x="${10 + k * 66}" y="24" width="58" height="42" rx="2" fill="url(#${ng})" opacity="${k % 2 ? .75 : 1}"/>`).join("");
  const bulbs = [[14, 30], [36, 38], [60, 42], [86, 40], [110, 33], [132, 24]];
  const tape = (x, y, r, w = 58) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M0 1l3 -1 3 1 3 -1 3 1h${w - 24}l3 -1 3 1 3 -1 3 1v16l-3 1 -3 -1 -3 1 -3 -1h-${w - 24}l-3 1 -3 -1 -3 1 -3 -1z" fill="#EFE5CF" fill-opacity=".62"/>`;
  return `<svg class="${cls} dr-prints" viewBox="0 0 400 250" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="${p}" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#F6EFE2"/><stop offset="1" stop-color="#E3D7C2"/></linearGradient>
      <linearGradient id="${a}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8A2415"/><stop offset=".6" stop-color="#4A0E08"/><stop offset="1" stop-color="#220604"/></linearGradient>
      <linearGradient id="${b}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9A3A24"/><stop offset="1" stop-color="#2A0C08"/></linearGradient>
      <radialGradient id="${gl}"><stop offset="0" stop-color="#FFD9A0" stop-opacity=".95"/><stop offset=".4" stop-color="#FFB060" stop-opacity=".35"/><stop offset="1" stop-color="#FF8A3D" stop-opacity="0"/></radialGradient>
      <linearGradient id="${ng}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7C3324"/><stop offset="1" stop-color="#3B130D"/></linearGradient>
    </defs>
    <g transform="translate(-30 164) rotate(-6)">
      <rect width="480" height="82" rx="3" fill="#242424"/>
      <g fill="#0B0B0B">${holes(4)}${holes(72)}</g>
      <text x="14" y="19" class="dr-edge-t">SNAPQUEST 400   ▸ 22   22A     ▸ 23   23A     SNAPQUEST 400   ▸ 24   24A</text>
      ${negs}
    </g>
    <g transform="translate(20 46) rotate(-9)">
      <rect x="4" y="7" width="118" height="142" rx="3" fill="#000" opacity=".42"/>
      <rect width="118" height="142" rx="2.5" fill="url(#${p})"/>
      <g transform="translate(8 8)">
        <rect width="102" height="102" fill="url(#${b})"/>
        <circle cx="18" cy="20" r="9" fill="#E8835F" opacity=".35"/><circle cx="84" cy="14" r="6" fill="#FFC98F" opacity=".35"/><circle cx="90" cy="44" r="10" fill="#E07055" opacity=".28"/>
        <rect x="28" y="66" width="46" height="26" rx="3" fill="#3A100A"/><ellipse cx="51" cy="66" rx="23" ry="6" fill="#F1D9C0"/>
        <path d="M28 74q6 5 11 0t12 0 12 0 11 0" fill="none" stroke="#F1D9C0" stroke-width="3"/>
        <g fill="#F3DDC0"><rect x="39" y="50" width="3" height="13"/><rect x="50" y="47" width="3" height="15"/><rect x="61" y="50" width="3" height="13"/></g>
        <g fill="url(#${gl})"><circle cx="40.5" cy="46" r="9"/><circle cx="51.5" cy="43" r="9"/><circle cx="62.5" cy="46" r="9"/></g>
        <g fill="#FFE8C2"><ellipse cx="40.5" cy="46.5" rx="1.6" ry="2.6"/><ellipse cx="51.5" cy="43.5" rx="1.6" ry="2.6"/><ellipse cx="62.5" cy="46.5" rx="1.6" ry="2.6"/></g>
        <rect class="dr-fog dr-fog1" width="102" height="102" fill="#D8CAB4"/>
      </g>
      <text x="59" y="130" text-anchor="middle" class="dr-cap">24A</text>
      ${tape(-14, -4, -30, 50)}
    </g>
    <g transform="translate(196 8) rotate(6)">
      <rect x="5" y="9" width="164" height="194" rx="3" fill="#000" opacity=".45"/>
      <rect width="164" height="194" rx="2.5" fill="url(#${p})"/>
      <g transform="translate(11 11)">
        <rect width="142" height="142" fill="url(#${a})"/>
        <path d="M0 26 C30 44 60 46 88 38 S126 20 142 22" fill="none" stroke="#0d0202" stroke-width="1.2"/>
        <g fill="url(#${gl})">${bulbs.map(([x, y]) => `<circle cx="${x}" cy="${y + 4}" r="11"/>`).join("")}</g>
        <g fill="#FFE6BF">${bulbs.map(([x, y]) => `<circle cx="${x}" cy="${y + 4}" r="3"/>`).join("")}</g>
        <circle cx="20" cy="78" r="11" fill="#E07055" opacity=".55"/><circle cx="16" cy="108" r="7" fill="#E07055" opacity=".45"/><circle cx="118" cy="62" r="13" fill="#E07055" opacity=".5"/>
        <g fill="#190403"><circle cx="50" cy="84" r="16"/><path d="M14 142 Q16 104 50 102 Q82 104 86 142Z"/><circle cx="92" cy="76" r="15"/><path d="M62 142 Q66 98 94 96 Q124 100 128 142Z"/>
          <path d="M104 100 L112 66 L117 67 L112 102Z"/></g>
        <circle cx="47" cy="87" r="3" fill="#B8382A"/><circle cx="88" cy="78" r="3" fill="#B8382A"/>
        <g class="dr-spark"><g stroke="#FFF1DC" stroke-width="2.4" stroke-linecap="round"><path d="M115 48v-9"/><path d="M115 72v9"/><path d="M103 60h-9"/><path d="M127 60h9"/><path d="M106 51l-6-6"/><path d="M124 51l6-6"/><path d="M106 69l-6 6"/><path d="M124 69l6 6"/></g>
          <circle cx="115" cy="60" r="12" fill="url(#${gl})"/><circle cx="115" cy="60" r="4" fill="#fff"/></g>
        <rect class="dr-fog dr-fog2" width="142" height="142" fill="#D8CAB4"/>
      </g>
      <text x="82" y="178" text-anchor="middle" class="dr-cap">31.12 · 2027</text>
      ${tape(54, -10, -3, 56)}
    </g>
  </svg>`;
}

// v1.0.31 "go bold" (Hale 1 Jan 2027): each shell screen gets its own hero moment under the logo (shell() adds it for
// page = auth | events | newev; other themes have no pageArt, so nothing is drawn). Decorative only (aria-hidden):
//   auth   = a tilted, taped instant print + a SNAPQUEST 400 film canister, the card below overlaps them like a print on the table
//   events = a contact sheet: a strip of negatives with frame numbers, one frame circled in red grease pencil, a taped print
//   newev  = loading a new roll: a film canister "SNAPQUEST 400 · 24 EXP" with its leader pulled out as blank frames
const tapeP = (x, y, r, w = 56) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M0 1l3 -1 3 1 3 -1 3 1h${w - 24}l3 -1 3 1 3 -1 3 1v16l-3 1 -3 -1 -3 1 -3 -1h-${w - 24}l-3 1 -3 -1 -3 1 -3 -1z" fill="#EFE5CF" fill-opacity=".66"/>`;
const holesP = (n, x0, step, y, w = 9, h = 6) => Array.from({ length: n }, (_, k) => `<rect x="${x0 + k * step}" y="${y}" width="${w}" height="${h}" rx="1.4"/>`).join("");
// a small party photo (string lights + two friends + a sparkler), drawn into a s x s square
function partyPic(s, a, gl, fog) {
  const k = s / 142, bulbs = [[14, 30], [36, 38], [60, 42], [86, 40], [110, 33], [132, 24]];
  return `<g transform="scale(${k})">
    <rect width="142" height="142" fill="url(#${a})"/>
    <path d="M0 26 C30 44 60 46 88 38 S126 20 142 22" fill="none" stroke="#0d0202" stroke-width="1.2"/>
    <g fill="url(#${gl})">${bulbs.map(([x, y]) => `<circle cx="${x}" cy="${y + 4}" r="11"/>`).join("")}</g>
    <g fill="#FFE6BF">${bulbs.map(([x, y]) => `<circle cx="${x}" cy="${y + 4}" r="3"/>`).join("")}</g>
    <circle cx="20" cy="80" r="11" fill="#E07055" opacity=".5"/><circle cx="120" cy="64" r="13" fill="#E07055" opacity=".45"/>
    <g fill="#190403"><circle cx="50" cy="84" r="16"/><path d="M14 142 Q16 104 50 102 Q82 104 86 142Z"/><circle cx="92" cy="76" r="15"/><path d="M62 142 Q66 98 94 96 Q124 100 128 142Z"/><path d="M104 100 L112 66 L117 67 L112 102Z"/></g>
    <g class="dr-spark"><g stroke="#FFF1DC" stroke-width="2.4" stroke-linecap="round"><path d="M115 48v-9"/><path d="M115 72v9"/><path d="M103 60h-9"/><path d="M127 60h9"/><path d="M106 51l-6-6"/><path d="M124 51l6-6"/><path d="M106 69l-6 6"/><path d="M124 69l6 6"/></g>
      <circle cx="115" cy="60" r="12" fill="url(#${gl})"/><circle cx="115" cy="60" r="4" fill="#fff"/></g>
    ${fog ? `<rect class="dr-fog ${fog}" width="142" height="142" fill="#D8CAB4"/>` : ""}
  </g>`;
}
// a 35 mm canister: body w x h (vertical), red label with codes, top knob
function canister(w, h, lab) {
  const mt = nid("m");
  return `<defs><linearGradient id="${mt}" x1="0" x2="1"><stop offset="0" stop-color="#1A1A1A"/><stop offset=".28" stop-color="#5A5A5A"/><stop offset=".5" stop-color="#2A2A2A"/><stop offset="1" stop-color="#0E0E0E"/></linearGradient></defs>
    <rect x="${w * .32}" y="-10" width="${w * .36}" height="12" rx="2" fill="url(#${mt})"/>
    <rect x="-3" y="0" width="${w + 6}" height="10" rx="3" fill="url(#${mt})"/>
    <rect x="-3" y="${h - 10}" width="${w + 6}" height="10" rx="3" fill="url(#${mt})"/>
    <rect y="8" width="${w}" height="${h - 16}" fill="#C8362B"/>
    <rect y="8" width="${w}" height="${h - 16}" fill="url(#${mt})" opacity=".55"/>
    <rect x="${w * .08}" y="${h * .24}" width="${w * .84}" height="${h * .52}" rx="2" fill="#F4ECDD" opacity=".94"/>
    <g class="dr-can-t">${lab}</g>`;
}
function authHero() {
  const p = nid("p"), a = nid("a"), gl = nid("l");
  return `<svg class="dr-prints dr-ph dr-ph-auth" viewBox="0 0 400 170" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="${p}" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#F6EFE2"/><stop offset="1" stop-color="#E3D7C2"/></linearGradient>
      <linearGradient id="${a}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8A2415"/><stop offset=".6" stop-color="#4A0E08"/><stop offset="1" stop-color="#220604"/></linearGradient>
      <radialGradient id="${gl}"><stop offset="0" stop-color="#FFD9A0" stop-opacity=".95"/><stop offset=".4" stop-color="#FFB060" stop-opacity=".35"/><stop offset="1" stop-color="#FF8A3D" stop-opacity="0"/></radialGradient>
    </defs>
    <g transform="translate(268 34) rotate(11)">
      <rect x="5" y="9" width="104" height="92" rx="14" fill="#000" opacity=".45"/>
      <rect width="104" height="92" rx="14" fill="#2B2B2B"/>
      <rect width="104" height="34" rx="14" fill="#EDE4D3"/><rect y="20" width="104" height="14" fill="#EDE4D3"/>
      <rect y="34" width="104" height="7" fill="#E0483B"/>
      <rect x="10" y="8" width="26" height="16" rx="3" fill="#1C1815"/><rect x="13" y="11" width="20" height="10" rx="2" fill="#FFF3DC" opacity=".85"/>
      <rect x="72" y="9" width="18" height="13" rx="3" fill="#1C1815"/><circle cx="81" cy="15.5" r="3.5" fill="#4A4A4A"/>
      <circle cx="52" cy="60" r="24" fill="#151515" stroke="#5A5A5A" stroke-width="3"/>
      <circle cx="52" cy="60" r="15" fill="#0A0A0A" stroke="#333" stroke-width="2"/>
      <circle cx="52" cy="60" r="7" fill="#3B0F0A"/><circle cx="48" cy="56" r="3" fill="#FF8A70" opacity=".8"/>
      <circle cx="90" cy="52" r="5.5" fill="#E0483B" stroke="#8C2117" stroke-width="1.5"/>
      <rect x="28" y="88" width="48" height="6" rx="1" fill="#111"/>
    </g>
    <g transform="translate(92 14) rotate(-8)">
      <rect x="5" y="8" width="150" height="176" rx="3" fill="#000" opacity=".45"/>
      <rect width="150" height="176" rx="2.5" fill="url(#${p})"/>
      <g transform="translate(10 10)">${partyPic(130, a, gl, "dr-fog1")}</g>
      ${tapeP(46, -11, 4, 60)}
    </g>
  </svg>`;
}
function eventsHero() {
  const p = nid("p"), a = nid("a"), gl = nid("l"), ng = nid("n");
  const fr = [["#7C3324", "#3B130D"], ["#8A3A26", "#2E0F0A"], ["#6E2A1E", "#341109"], ["#93402A", "#3B130D"], ["#7C3324", "#2A0C08"], ["#6E2A1E", "#3B130D"]];
  const scene = (k, x) => {
    const y = 26, c = ["M8 40 Q20 22 32 40Z", "M4 40 L18 20 L30 40Z", "M10 40 Q26 14 42 40Z"][k % 3];
    return `<g transform="translate(${x} ${y})"><rect width="58" height="42" rx="2" fill="url(#${ng}${k % 2})"/>
      <circle cx="${12 + (k * 13) % 34}" cy="${10 + (k * 7) % 10}" r="5" fill="#FFC98F" opacity=".35"/>
      <path transform="translate(${(k * 9) % 14} 0)" d="${c}" fill="#1B0705" opacity=".85"/></g>`;
  };
  return `<svg class="dr-prints dr-ph dr-ph-events" viewBox="0 0 400 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="${p}" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#F6EFE2"/><stop offset="1" stop-color="#E3D7C2"/></linearGradient>
      <linearGradient id="${a}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8A2415"/><stop offset=".6" stop-color="#4A0E08"/><stop offset="1" stop-color="#220604"/></linearGradient>
      <radialGradient id="${gl}"><stop offset="0" stop-color="#FFD9A0" stop-opacity=".95"/><stop offset=".4" stop-color="#FFB060" stop-opacity=".35"/><stop offset="1" stop-color="#FF8A3D" stop-opacity="0"/></radialGradient>
      <linearGradient id="${ng}0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${fr[0][0]}"/><stop offset="1" stop-color="${fr[0][1]}"/></linearGradient>
      <linearGradient id="${ng}1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${fr[3][0]}"/><stop offset="1" stop-color="${fr[3][1]}"/></linearGradient>
    </defs>
    <g transform="translate(-24 40) rotate(-4)">
      <rect width="470" height="96" rx="3" fill="#232323"/>
      <g fill="#0B0B0B">${holesP(29, 5, 16, 5)}${holesP(29, 5, 16, 85)}</g>
      ${Array.from({ length: 7 }, (_, k) => scene(k, 14 + k * 66)).join("")}
      <text x="18" y="79" class="dr-edge-t">▸ 31   31A          ▸ 32   32A          ▸ 33   33A          ▸ 34   34A          ▸ 35</text>
      <path d="M152 20 C128 22 124 64 150 74 C178 82 222 76 222 46 C222 20 186 14 160 18" fill="none" stroke="#E0483B" stroke-width="3.2" stroke-linecap="round" opacity=".92"/>
    </g>
    <g transform="translate(276 6) rotate(7)">
      <rect x="4" y="7" width="100" height="120" rx="3" fill="#000" opacity=".45"/>
      <rect width="100" height="120" rx="2.5" fill="url(#${p})"/>
      <g transform="translate(8 8)">${partyPic(84, a, gl, "")}</g>
      <text x="50" y="108" text-anchor="middle" class="dr-cap">36</text>
      ${tapeP(24, -10, -6, 52)}
    </g>
  </svg>`;
}
function newevHero() {
  const ld = nid("d");
  const frames = Array.from({ length: 5 }, (_, k) => `<rect x="${22 + k * 70}" y="20" width="60" height="42" rx="2" fill="url(#${ld})" opacity="${k ? .9 : .6}"/>`).join("");
  return `<svg class="dr-prints dr-ph dr-ph-newev" viewBox="0 0 400 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs><linearGradient id="${ld}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9A5A2A"/><stop offset="1" stop-color="#4E2612"/></linearGradient></defs>
    <g transform="translate(92 66) rotate(-5)">
      <path d="M0 0 H380 V82 H0 Z" fill="#4A2413" opacity=".9"/>
      <path d="M0 0 H380 V82 H0 Z" fill="#E8A33D" opacity=".1"/>
      <g fill="#160804">${holesP(24, 6, 16, 5)}${holesP(24, 6, 16, 71)}</g>
      ${frames}
      <text x="24" y="15.5" class="dr-edge-t">SNAPQUEST 400   ▸ 00   ▸ 01   ▸ 02   ▸ 03   ▸ 04</text>
    </g>
    <g transform="translate(28 22) rotate(-9)">
      <rect x="6" y="10" width="86" height="132" rx="6" fill="#000" opacity=".4"/>
      ${canister(84, 128, `<text x="42" y="58" text-anchor="middle" class="dr-can-b" textLength="60" lengthAdjust="spacingAndGlyphs">SNAPQUEST</text><text x="42" y="82" text-anchor="middle" class="dr-can-n" textLength="50" lengthAdjust="spacingAndGlyphs">400</text><text x="42" y="95" text-anchor="middle" class="dr-can-s" textLength="44" lengthAdjust="spacingAndGlyphs">24 EXP</text>`)}
    </g>
  </svg>`;
}
export function pageArt(page) {
  const f = { auth: authHero, events: eventsHero, newev: newevHero }[page];
  return f ? `<div class="dr-pagehero" aria-hidden="true">${f()}</div>` : "";
}

// line camera (empty states) / negative strip (landing hero)
export function cameraArt(cls = "") {
  if (cls === "hero-cam") return heroPrints(cls);
  return `<svg class="${cls} dr-cam" viewBox="0 0 64 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <g fill="none" stroke="${PAPER}" stroke-width="2.4" stroke-linejoin="round">
      <rect x="4" y="12" width="56" height="32" rx="6"/><path d="M20 12 L24 5 H40 L44 12"/>
      <circle cx="32" cy="28" r="10"/><circle cx="32" cy="28" r="5" opacity=".6"/>
    </g>
    <circle cx="51" cy="19" r="2.6" fill="${RED}"/>
  </svg>`;
}

export function googleIcon() {
  return `<svg class="g-logo" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"/>
  <path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/>
  <path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"/>
  <path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"/>
</svg>`;
}

// My events: each event is a strip of film negatives (sprocket holes top + bottom). Up to 4 frames: the event's own
// thumbs (warm safelight tone via CSS), the rest empty negative frames. Decorative: the card's text carries the info.
export function eventStrip(thumbs = [], code = "") {
  const list = (Array.isArray(thumbs) ? thumbs : []).filter((u) => /^https:\/\//.test(String(u))).slice(0, 4);
  const frames = Array.from({ length: 4 }, (_, i) => list[i]
    ? `<span class="dr-fr"><img src="${String(list[i]).replace(/"/g, "&quot;")}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`
    : `<span class="dr-fr empty"><i></i></span>`).join("");
  // v1.0.31: edge codes like real film (frame numbers from the event code, so each event keeps its own)
  const n = 1 + [...String(code)].reduce((s, c) => s + c.charCodeAt(0), 0) % 30;
  const edge = `SNAPQUEST 400 ▸ ${n} ${n}A · ▸ ${n + 1} ${n + 1}A · ▸ ${n + 2} ${n + 2}A · ▸ ${n + 3} ${n + 3}A`;
  return `<div class="dr-strip${list.length ? "" : " blank"}" aria-hidden="true"><div class="dr-frames">${frames}</div><span class="dr-edge">${edge}</span></div>`;
}

// v1.0.31: shutter flash on primary buttons (Darkroom shell only; event themes never get the class)
if (typeof document !== "undefined" && !window.__drFlash) {
  window.__drFlash = true;
  document.addEventListener("pointerdown", (e) => {
    if (document.documentElement.dataset.theme !== "darkroom") return;
    const b = e.target.closest?.(".btn"); if (!b || b.disabled || b.classList.contains("ghost") || b.classList.contains("sm")) return;
    b.classList.remove("dr-flash"); void b.offsetWidth; b.classList.add("dr-flash");
    setTimeout(() => b.classList.remove("dr-flash"), 450);
  }, { passive: true });
}
