// THEME ART: pixel. Every function returns an SVG/HTML string.
// A new theme exports the same function names (see js/theme.js for the list).

const K = "#17172b";
let uid = 0;

// --- tiny pixel-art helpers: draw on a unit grid with crisp rects ---
function canvas(w, h, cls = "") {
  const parts = [];
  const api = {
    r(x, y, ww, hh, c) { parts.push(`<rect x="${x}" y="${y}" width="${ww}" height="${hh}" fill="${c}"/>`); return api; },
    circle(cx, cy, rad, c, xmin = -1e9, xmax = 1e9) { // rasterised filled circle (optionally only columns xmin..xmax-1)
      for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
        let run = null;
        for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad) + 1; x++) {
          const inside = x >= xmin && x < xmax && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad;
          if (inside && run === null) run = x;
          if (!inside && run !== null) { api.r(run, y, x - run, 1, c); run = null; }
        }
      }
      return api;
    },
    raw(s) { parts.push(s); return api; },
    svg(extra = "") {
      return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" ${extra} shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join("")}</svg>`;
    },
  };
  return api;
}

// --- the disposable camera (hero, icons, empty states) ---
export function cameraArt(cls = "") {
  const c = canvas(48, 31, cls);
  // shadow
  c.r(4, 29, 42, 2, "rgba(0,0,0,.25)");
  // top parts: film wheel, counter window, shutter
  c.r(5, 3, 10, 4, K).r(6, 4, 8, 3, "#5a5a72");
  for (let i = 0; i < 4; i++) c.r(7 + i * 2, 4, 1, 3, "#3a3a50");
  c.r(18, 4, 7, 3, K).r(19, 5, 5, 2, "#0d0d18").r(20, 5, 1, 1, "#ff6b5b").r(22, 5, 1, 1, "#ff6b5b");
  c.r(33, 3, 9, 4, K).r(34, 4, 7, 3, "#e8453c").r(34, 4, 7, 1, "#ff8a7a");
  // body outline + colour bands
  c.r(2, 6, 44, 23, K);
  c.r(3, 7, 42, 9, "#ffd93b").r(3, 7, 42, 1, "#fff2a8").r(3, 15, 42, 1, "#e0b21f");
  c.r(3, 16, 42, 12, "#2a2a40").r(3, 27, 42, 1, "#1d1d2e");
  c.r(3, 22, 42, 2, "#e8453c").r(3, 22, 42, 1, "#ff8a7a");
  // viewfinder
  c.r(6, 9, 9, 6, K).r(7, 10, 7, 4, "#8fc1ff").r(7, 10, 2, 1, "#fff").r(7, 11, 1, 1, "#fff").r(11, 12, 3, 2, "#5b8fd9");
  // flash panel
  c.r(31, 8, 12, 7, K).r(32, 9, 10, 5, "#f4f4f8");
  for (let i = 0; i < 5; i++) c.r(32 + i * 2, 9, 1, 5, "#c9c9d6");
  c.r(32, 9, 10, 1, "#fff");
  // lens
  c.circle(24, 18.5, 9, K).circle(24, 18.5, 7.6, "#9b9bb0").circle(24, 18.5, 6, "#3a3a50")
   .circle(24, 18.5, 4.5, "#1f4e9c").circle(24, 18.5, 2.8, "#3a7bd5").r(21, 15, 2, 2, "#fff").r(23, 15, 1, 1, "#cfe3ff");
  // label dots ("SNAP")
  for (const x of [36, 38, 40, 42]) c.r(x, 25, 1, 1, "#ffd93b");
  c.r(5, 25, 7, 1, "#9b9bb0");
  return c.svg();
}

// small icon versions used in UI
export function icon(name) {
  const c = canvas(16, 16, "pxicon");
  const W = "currentColor";
  if (name === "flash") c.r(8, 1, 3, 2, W).r(7, 3, 3, 2, W).r(5, 5, 7, 2, W).r(7, 7, 3, 2, W).r(6, 9, 3, 2, W).r(5, 11, 3, 2, W).r(5, 13, 2, 2, W);
  else if (name === "flip") c.r(3, 3, 9, 2, W).r(10, 1, 2, 6, W).r(12, 2, 1, 4, W).r(4, 11, 9, 2, W).r(4, 9, 2, 6, W).r(3, 10, 1, 4, W).r(1, 5, 2, 4, W).r(13, 7, 2, 4, W);
  else if (name === "roll") { // v1.0.19 gallery: a photo (frame, mountain, sun) with a second photo stacked behind
    c.r(4, 1, 11, 1, W).r(14, 1, 1, 10, W).r(4, 2, 1, 2, W).r(13, 10, 1, 1, W); // back photo: top + right edge peeking out
    c.r(1, 4, 12, 1, W).r(1, 14, 12, 1, W).r(1, 4, 1, 11, W).r(12, 4, 1, 11, W); // front frame
    c.r(8, 6, 2, 2, W); // sun
    c.r(5, 9, 1, 1, W).r(4, 10, 3, 1, W).r(9, 10, 1, 1, W).r(3, 11, 5, 1, W).r(8, 11, 3, 1, W).r(2, 12, 10, 2, W); // two mountains
  }
  else if (name === "back") c.r(2, 7, 12, 2, W).r(4, 5, 2, 2, W).r(6, 3, 2, 2, W).r(4, 9, 2, 2, W).r(6, 11, 2, 2, W);
  else if (name === "dl") c.r(7, 1, 2, 9, W).r(4, 7, 2, 2, W).r(10, 7, 2, 2, W).r(5, 8, 6, 2, W).r(6, 10, 4, 1, W).r(2, 13, 12, 2, W);
  else if (name === "trash") c.r(6, 1, 4, 2, W).r(2, 3, 12, 2, W).r(3, 6, 10, 2, W).r(3, 6, 2, 9, W).r(11, 6, 2, 9, W).r(3, 13, 10, 2, W).r(7, 8, 2, 5, W);
  else if (name === "close") for (let i = 0; i < 12; i++) { c.r(2 + i, 2 + i, 2, 2, W); c.r(12 - i, 2 + i, 2, 2, W); }
  return c.svg();
}

// film look icons for the camera's filter buttons (drawn full-bleed; the round button crops them)
export function filterIcon(id) {
  const c = canvas(16, 16, "ficon");
  if (id === "vivid") {
    // rainbow + sun on a bright sky
    c.r(0, 0, 16, 16, "#3cc8ff").r(0, 0, 16, 4, "#1fa8ff");
    c.circle(12, 4, 2.6, "#ffe14a").r(11, 3, 1, 1, "#fff8c0");
    [["#ff2d55", 12.5], ["#ff8a00", 11], ["#ffe600", 9.5], ["#22d34a", 8], ["#1e6bff", 6.5], ["#a43cff", 5], ["#3cc8ff", 3.5]]
      .forEach(([col, r]) => c.circle(7, 17, r, col));
    c.r(0, 14, 16, 2, "#22d34a").r(0, 15, 16, 1, "#12a83a");
  } else if (id === "bw") {
    // half white / half black with a mono lens in the middle
    c.r(0, 0, 8, 16, "#f4f4f4").r(8, 0, 8, 16, K);
    c.circle(8, 8, 5.5, "#8a8a8a");
    c.circle(8, 8, 4.2, K, -1e9, 8).circle(8, 8, 4.2, "#f4f4f4", 8, 1e9);
    c.circle(8, 8, 2.2, "#4a4a4a").r(6, 6, 1, 1, "#fff").r(9, 9, 1, 1, "#bdbdbd");
  } else {
    // dazz: warm disposable film, light-leak streak + sparkle, film strip
    const bands = ["#ffc46b", "#ffad55", "#ff9142", "#f8733a", "#e85434", "#c93a2e", "#9e2a26", "#74201f"];
    bands.forEach((b, i) => c.r(0, i * 2, 16, 2, b));
    for (let i = 0; i < 13; i++) c.r(i - 1, 13 - i, 3, 1, i < 4 ? "rgba(255,240,190,.55)" : "rgba(255,236,170,.8)").r(i, 13 - i, 1, 1, "rgba(255,255,235,.9)");
    c.r(4, 3, 1, 5, "#fff6d6").r(2, 5, 5, 1, "#fff6d6").r(4, 5, 1, 1, "#fff"); // sparkle
    c.r(12, 7, 1, 1, "#fff2c0").r(13, 3, 1, 1, "#fff2c0");
    c.r(0, 12, 16, 4, K);
    for (let x = 1; x < 16; x += 3) c.r(x, 13, 2, 1, "#ffb347").r(x, 15, 2, 1, "#ffb347");
  }
  return c.svg('preserveAspectRatio="xMidYMid slice"');
}

export function googleIcon() {
  const c = canvas(12, 12, "g-logo");
  const B = "#4285F4", R = "#EA4335", Y = "#FBBC05", G = "#34A853";
  c.r(4, 1, 4, 1, R).r(2, 2, 2, 1, R).r(8, 2, 2, 1, R).r(1, 3, 2, 2, R).r(9, 3, 1, 1, R)
   .r(1, 5, 1, 2, Y).r(2, 5, 1, 2, Y).r(1, 7, 2, 2, G).r(2, 9, 2, 1, G).r(4, 10, 4, 1, G).r(8, 9, 2, 1, G)
   .r(6, 5, 5, 2, B).r(9, 7, 2, 2, B);
  return c.svg();
}

// developing film (shown on guest roll before reveal)
export function developingArt() {
  const c = canvas(24, 24, "dev-art");
  c.r(3, 2, 18, 20, "#2a2a40").r(4, 3, 16, 18, "#6b4a2b").r(5, 4, 14, 16, "#8a5a32").r(7, 6, 10, 8, "#b06a3a")
   .r(9, 8, 6, 4, "#d88b4c").r(5, 16, 3, 2, "#ffd93b").r(9, 16, 3, 2, "#ffd93b").r(13, 16, 3, 2, "#ffd93b");
  return c.svg();
}

// header scene: sky, sun, clouds, Mount Kinabalu, palms, bushes
export function heroScene() {
  const W = 160, H = 100;
  const c = canvas(W, H, "scene");
  const id = "sq" + (++uid);
  // sky bands
  const bands = ["#6fc0f0", "#7cc7f2", "#8ccef4", "#9bd6f7", "#acdef9", "#bfe6fb"];
  bands.forEach((b, i) => c.r(0, i * 11, W, 12, b));
  // sun
  c.circle(18, 14, 8, "#ffb84a").circle(18, 14, 7, "#ffd93b").r(14, 9, 3, 2, "#fff2a8");
  // clouds
  const cloud = (x, y, s) => { c.r(x + 2 * s, y, 6 * s, 2 * s, "#fff").r(x, y + 2 * s, 12 * s, 3 * s, "#fff").r(x, y + 5 * s, 12 * s, 1 * s, "#d6ecfa"); };
  cloud(118, 8, 2); cloud(8, 34, 1.5); cloud(132, 40, 1.5); cloud(70, 20, 1);
  // Mount Kinabalu (jagged granite summit)
  const peak = [];
  for (let x = 0; x < W; x++) {
    let h = 30 + 10 * Math.sin(x / 17) + 4 * Math.sin(x / 5);
    const d = Math.abs(x - 98);
    if (d < 46) h = Math.max(h, 74 - d * 1.05 + (x % 7 < 3 ? 4 : 0) + (x % 11 === 0 ? 5 : 0) - (x > 104 && x < 110 ? 6 : 0));
    peak.push(Math.round(h));
  }
  peak.forEach((h, x) => {
    c.r(x, H - h, 1, h, "#6c7fa8");
    c.r(x, H - h, 1, 2, "#a3b2d6");
    if (h > 60) c.r(x, H - h + 2, 1, 3, "#8fa0c6");
  });
  // far hills
  for (let x = 0; x < W; x++) {
    const h = Math.round(22 + 6 * Math.sin(x / 9 + 1) + 3 * Math.sin(x / 3.3));
    c.r(x, H - h, 1, h, "#3f9a52");
    c.r(x, H - h, 1, 1, "#6cc46a");
  }
  // palm trees
  const palm = (x, y, flip) => {
    const s = flip ? -1 : 1;
    for (let i = 0; i < 26; i++) c.r(x + Math.round(s * i * 0.18), y + i, 3, 1, i % 4 === 0 ? "#6b3e1f" : "#8b5a2b");
    const leaf = (dx, dy, len) => { for (let i = 0; i < len; i++) c.r(x + 1 + dx * i, y - 1 + Math.round(dy * i + i * i * 0.05), 3, 2, i % 3 ? "#2e8b3e" : "#46b04f"); };
    leaf(1, -0.4, 11); leaf(-1, -0.4, 11); leaf(1.2, 0.3, 10); leaf(-1.2, 0.3, 10); leaf(0.4, -0.9, 6);
  };
  palm(10, 52, false); palm(148, 56, true);
  // bushes row
  for (let x = -4; x < W; x += 9) { c.circle(x + 4, H - 14, 6, "#2e8b3e"); c.circle(x + 3, H - 15, 4, "#46b04f"); c.r(x + 2, H - 18, 2, 1, "#8be07f"); }
  c.r(0, H - 12, W, 12, "#2e8b3e");
  // fence / rail
  c.r(0, H - 9, W, 2, "#c9ccd8").r(0, H - 7, W, 1, K);
  for (let x = 4; x < W; x += 18) c.r(x, H - 12, 2, 6, "#c9ccd8").r(x, H - 12, 2, 1, "#fff");
  c.r(0, H - 6, W, 6, "#6b6f86");
  return c.svg(`preserveAspectRatio="xMidYMax slice" id="${id}"`);
}

// label printed on the camera body (camera screen)
export function cameraDeckLabel(shots) {
  return `<div class="deck-label"><span>SNAPQUEST</span><b>${shots} EXP</b><span>ISO 400</span></div>`;
}

export function logo(a = "Snap", b = "Quest") {
  return `<a class="logo" href="#/"><span class="a">${a}</span><span class="b">${b}</span></a>`;
}

// colours used when drawing the printable QR poster (canvas, so no CSS vars)
export const poster = {
  bg: "#6fc0f0", band: "#bfe6fb", card: "#fdfbf4", ink: K, accent: "#ffd93b", font: "SQPixel", body: "SQBody",
};

// camera viewfinder on-screen display: none in the pixel theme (counter lives on the camera top)
export const osd = () => "";

// mini preview for the host's theme picker (self-contained colours: shown whatever theme the page has)
export function themeThumb() {
  const c = canvas(60, 40, "tp-svg");
  ["#6fc0f0", "#8ccef4", "#acdef9"].forEach((b, i) => c.r(0, i * 6, 60, 6, b));
  c.circle(8, 6, 3.5, "#ffd93b");
  c.r(42, 4, 10, 2, "#fff").r(40, 6, 14, 2, "#fff");
  for (let x = 0; x < 60; x++) { const h = Math.round(5 + 2 * Math.sin(x / 4) + (Math.abs(x - 36) < 10 ? 8 - Math.abs(x - 36) * 0.8 : 0)); c.r(x, 18 - h + 4, 1, h, x % 9 < 5 ? "#6c7fa8" : "#3f9a52"); }
  c.r(0, 18, 60, 22, "#6b6f86");
  for (let x = 0; x < 60; x += 8) c.r(x, 18, 1, 22, "#5d6178");
  // cream card with thick outline, heading bar + yellow chunky button
  c.r(9, 15, 42, 23, K).r(10, 16, 40, 21, "#fdfbf4");
  c.r(13, 19, 22, 3, K).r(13, 24, 30, 2, "#8b8da0");
  c.r(13, 29, 34, 6, K).r(14, 30, 32, 4, "#ffd93b").r(14, 33, 32, 1, "#e0b21f");
  // tiny pixel camera on the card corner
  c.r(39, 9, 14, 9, K).r(40, 10, 12, 3, "#ffd93b").r(40, 13, 12, 4, "#2a2a40").circle(46, 13.5, 2.6, K).circle(46, 13.5, 1.6, "#3a7bd5");
  return c.svg('preserveAspectRatio="xMidYMid slice"');
}

// v1.0.16: "install to home screen" step for guests. kind = share | addhome | confirm (iOS Safari steps),
// android (install prompt), safari (open the link in Safari). Small pixel scenes on a 48x30 grid.
export function installArt(kind) {
  const c = canvas(48, 30, "inst-art");
  const Y = "#ffd93b", R = "#e8453c", Rl = "#ff8a7a", C = "#fdfbf4", C2 = "#f4efe0", G = "#8b8da0", B = "#3a7bd5", S = "#c4e9fc";
  const box = (x, y, w, h, fill, edge = K) => c.r(x, y, w, h, edge).r(x + 1, y + 1, w - 2, h - 2, fill);
  const downArrow = (x, y) => { // red pointer, tip at (x+2, y+7)
    c.r(x + 1, y, 3, 5, K).r(x - 1, y + 4, 7, 2, K).r(x, y + 6, 5, 1, K).r(x + 1, y + 7, 3, 1, K).r(x + 2, y + 8, 1, 1, K);
    c.r(x + 2, y + 1, 1, 4, R).r(x, y + 5, 5, 1, R).r(x + 1, y + 6, 3, 1, R).r(x + 2, y + 7, 1, 1, R);
  };
  const shareIcon = (x, y, col) => { // 7 wide x 9 tall
    c.r(x + 3, y, 1, 6, col).r(x + 2, y + 1, 1, 1, col).r(x + 4, y + 1, 1, 1, col).r(x + 1, y + 2, 1, 1, col).r(x + 5, y + 2, 1, 1, col);
    c.r(x, y + 4, 2, 1, col).r(x + 5, y + 4, 2, 1, col).r(x, y + 4, 1, 5, col).r(x + 6, y + 4, 1, 5, col).r(x, y + 8, 7, 1, col);
  };
  const appTile = (x, y) => { // 10x10 SnapQuest icon: yellow camera on a sky tile
    box(x, y, 10, 10, S); c.r(x + 2, y + 3, 6, 5, K).r(x + 3, y + 4, 4, 1, Y).r(x + 3, y + 5, 4, 2, "#2a2a40").r(x + 4, y + 5, 2, 2, B).r(x + 6, y + 2, 2, 1, R);
  };
  if (kind === "share") {
    c.r(0, 0, 48, 30, S).r(0, 0, 48, 2, "#6fc0f0");
    box(4, 9, 40, 6, "#ffffff"); c.r(14, 11, 20, 2, G);
    c.r(0, 16, 48, 14, K).r(0, 17, 48, 13, C);
    c.r(4, 21, 1, 3, B).r(3, 22, 1, 1, B).r(5, 20, 1, 1, B).r(5, 24, 1, 1, B); // back
    c.r(11, 21, 1, 3, G).r(12, 22, 1, 1, G).r(10, 20, 1, 1, G).r(10, 24, 1, 1, G); // forward
    c.r(18, 16, 13, 13, K).r(19, 17, 11, 11, Y);
    shareIcon(21, 18, K);
    c.r(35, 20, 3, 6, B).r(38, 20, 3, 6, B).r(38, 21, 1, 4, C); // book
    box(42, 20, 5, 5, C, B); c.r(43, 19, 4, 1, B); // tabs
    downArrow(22, 1);
  } else if (kind === "addhome") {
    c.r(0, 0, 48, 30, S);
    c.r(2, 1, 44, 29, K).r(3, 2, 42, 28, C2);
    box(5, 4, 38, 7, C); c.r(8, 6, 16, 2, G); c.r(37, 6, 3, 3, G);
    box(5, 12, 38, 8, Y); c.r(8, 15, 20, 2, K);
    box(34, 13, 7, 6, Y); c.r(37, 14, 1, 3, K).r(36, 15, 3, 1, K); // plus-in-square
    box(5, 21, 38, 7, C); c.r(8, 23, 12, 2, G); c.r(37, 23, 3, 3, G);
  } else if (kind === "confirm") {
    c.r(0, 0, 48, 30, C2);
    c.r(0, 0, 48, 9, K).r(0, 0, 48, 8, C);
    c.r(3, 3, 8, 2, B); c.r(17, 3, 12, 2, K);
    c.r(33, 0, 15, 10, K).r(34, 1, 13, 8, Y).r(36, 3, 9, 2, K);
    appTile(5, 13);
    box(17, 15, 27, 7, "#ffffff"); c.r(19, 17, 16, 2, K);
    c.r(17, 24, 22, 1, G);
  } else if (kind === "android") {
    c.r(0, 0, 48, 30, S);
    c.r(14, 0, 20, 30, K).r(15, 1, 18, 29, "#6fc0f0").r(15, 1, 18, 2, "#2a2a40");
    const tiles = [["#ff6b5b", 17, 5], ["#2fae5b", 25, 5], ["#3a7bd5", 17, 13]];
    tiles.forEach(([col, x, y]) => box(x, y, 6, 6, col));
    c.r(24, 12, 8, 8, K).r(25, 13, 6, 6, Y).r(26, 15, 4, 3, K).r(27, 16, 2, 1, B); // SnapQuest icon (new)
    c.r(15, 23, 18, 1, "#ffffff");
    // download arrow + sparkles on the right
    c.r(39, 4, 3, 9, K).r(36, 10, 9, 2, K).r(37, 12, 7, 1, K).r(38, 13, 5, 1, K).r(39, 14, 3, 1, K).r(40, 15, 1, 1, K);
    c.r(40, 5, 1, 7, Y).r(37, 10, 7, 1, Y).r(38, 11, 5, 1, Y).r(39, 12, 3, 1, Y).r(40, 13, 1, 2, Y);
    c.r(36, 20, 9, 2, K).r(37, 20, 7, 1, Y);
    c.r(6, 6, 1, 3, Y).r(5, 7, 3, 1, Y).r(8, 18, 1, 1, "#ffffff").r(43, 25, 1, 1, "#ffffff");
  } else if (kind === "safari") {
    c.r(0, 0, 48, 30, S);
    c.circle(24, 15, 13, K).circle(24, 15, 12, "#ffffff").circle(24, 15, 10.5, B).circle(24, 15, 9, "#6fc0f0");
    for (let i = 0; i < 6; i++) { c.r(25 + i, 13 - i, 2, 2, R); c.r(22 - i, 16 + i, 2, 2, "#ffffff"); }
    c.r(29, 7, 2, 2, Rl).r(17, 21, 2, 2, C).r(23, 14, 2, 2, K);
  }
  return c.svg('preserveAspectRatio="xMidYMid meet"');
}
