// SHELL look "darkroom" (v1.0.29, Hale 1 Jan 2027). NOT an event theme: it is never offered in the event theme picker
// and never stored on an event. It dresses the app shell only: landing, login, sign-up, My events, New event, account pages.
// Near-black charcoal, a soft red safelight glow, faint film grain, paper-white type (Inter) + small uppercase mono
// (JetBrains Mono) for dates / codes / counts. Anything not defined here falls back to the Pixel art (theme.js pick()).

const RED = "#E0483B", PAPER = "#F4F1EC";
let uid = 0;
const nid = (p) => `dr${p}${++uid}`;

// header background: the safelight glow + grain are CSS (css/themes/darkroom.css); this only marks the layer
export function heroScene() {
  return `<div class="scene dr-scene" aria-hidden="true"></div>`;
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

// a small strip of negatives (landing hero) — warm safelight tones, frames "developing" one after another
function heroStrip(cls) {
  const g = nid("g"), s = nid("s");
  const frame = (x, i) => `
    <g transform="translate(${x} 22)">
      <rect width="112" height="84" rx="3" fill="#2a1512"/>
      <g class="dr-dev dr-dev${i}">
        <rect width="112" height="84" rx="3" fill="url(#${g})"/>
        ${[
          `<circle cx="80" cy="24" r="10" fill="#ffcf9e" opacity=".9"/><path d="M0 62 Q28 44 52 58 T112 50 V84 H0Z" fill="#5a1d14"/><path d="M0 72 Q40 58 70 70 T112 66 V84 H0Z" fill="#3a110c"/>`,
          `<circle cx="40" cy="36" r="11" fill="#4a1710"/><path d="M22 84 Q24 52 40 50 Q56 52 58 84Z" fill="#4a1710"/><circle cx="74" cy="32" r="10" fill="#5c1d14"/><path d="M58 84 Q60 48 74 46 Q90 48 92 84Z" fill="#5c1d14"/><circle cx="18" cy="16" r="3" fill="#ffd9b0"/><circle cx="96" cy="14" r="2.4" fill="#ffd9b0"/><circle cx="58" cy="10" r="2" fill="#ffd9b0"/>`,
          `<path d="M56 10 L64 30 L58 30 L70 50 L62 50 L76 72 L36 72 L50 50 L42 50 L54 30 L48 30Z" fill="#5a1d14"/><rect x="53" y="72" width="6" height="10" fill="#3a110c"/><g fill="#ffd9b0"><circle cx="56" cy="26" r="2"/><circle cx="50" cy="44" r="2"/><circle cx="64" cy="46" r="2"/><circle cx="46" cy="64" r="2"/><circle cx="68" cy="66" r="2"/></g><circle cx="56" cy="8" r="4" fill="#ffe2b8"/>`,
        ][i]}
      </g>
    </g>`;
  const holes = (y) => Array.from({ length: 21 }, (_, k) => `<rect x="${6 + k * 18}" y="${y}" width="9" height="7" rx="1.6" fill="#0c0c0c"/>`).join("");
  return `<svg class="${cls} dr-strip-hero" viewBox="0 0 384 128" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b8483a"/><stop offset=".55" stop-color="#8e3024"/><stop offset="1" stop-color="#5a1d14"/></linearGradient>
      <linearGradient id="${s}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2b2b"/><stop offset="1" stop-color="#1f1f1f"/></linearGradient></defs>
    <rect width="384" height="128" rx="6" fill="url(#${s})"/>
    ${holes(6)}${holes(115)}
    ${frame(8, 0)}${frame(136, 1)}${frame(264, 2)}
  </svg>`;
}

// line camera (empty states) / negative strip (landing hero)
export function cameraArt(cls = "") {
  if (cls === "hero-cam") return heroStrip(cls);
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
  return `<div class="dr-strip${list.length ? "" : " blank"}" aria-hidden="true"><div class="dr-frames">${frames}</div></div>`;
}
