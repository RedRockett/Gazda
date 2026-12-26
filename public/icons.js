// Vector icons and drawing helpers shared by the board and the card decks.
export const NAME_FONT = '"Oswald", "Arial Narrow", Arial, sans-serif';

// ---------- drawing helpers ----------
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export function wrapText(ctx, text, maxW) {
  const words = text.split(' '), lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
// The largest font size (from `max` down to `min`) at which the text fits the box. Sets ctx.font.
export function fitText(ctx, text, w, h, { max, min, leading = 1.28, font = 'Inter, Arial, sans-serif', weight = 500 }) {
  for (let size = max; ; size--) {
    ctx.font = `${weight} ${size}px ${font}`;
    const lines = wrapText(ctx, text, w), lh = size * leading;
    const fits = lines.length * lh <= h && lines.every((l) => ctx.measureText(l).width <= w);
    if (fits || size <= min) return { lines, size, lh, fits };
  }
}
// Where the text goes on a 320×480 card face
export const CARD_TEXT = { top: 230, w: 268, h: 226, max: 27, min: 18 };
export function poly(ctx, pts, s) {
  ctx.beginPath();
  pts.forEach(([x, y], k) => (k ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
  ctx.closePath();
}

// Vector icons drawn around (0,0), roughly s pixels tall.
export const ICONS = {
  train(ctx, s) {
    ctx.fillStyle = '#2c3e50';
    roundRect(ctx, -0.32 * s, -0.42 * s, 0.64 * s, 0.66 * s, 0.13 * s); ctx.fill();
    ctx.fillStyle = '#c6363c'; ctx.fillRect(-0.32 * s, -0.02 * s, 0.64 * s, 0.07 * s);
    ctx.fillStyle = '#d6ecf7';
    roundRect(ctx, -0.24 * s, -0.34 * s, 0.48 * s, 0.22 * s, 0.05 * s); ctx.fill();
    ctx.fillStyle = '#ffd65a';
    for (const x of [-0.18, 0.18]) { ctx.beginPath(); ctx.arc(x * s, 0.14 * s, 0.055 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#2c3e50'; ctx.lineWidth = 0.045 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-0.2 * s, 0.26 * s); ctx.lineTo(-0.34 * s, 0.44 * s); ctx.moveTo(0.2 * s, 0.26 * s); ctx.lineTo(0.34 * s, 0.44 * s);
    ctx.moveTo(-0.46 * s, 0.44 * s); ctx.lineTo(0.46 * s, 0.44 * s); ctx.stroke();
  },
  plane(ctx, s) {
    ctx.fillStyle = '#2b5d9c';
    ctx.beginPath(); ctx.ellipse(0, 0, 0.085 * s, 0.45 * s, 0, 0, Math.PI * 2); ctx.fill();
    poly(ctx, [[-0.48, 0.06], [0, -0.14], [0.48, 0.06], [0.48, 0.14], [0, 0.04], [-0.48, 0.14]], s); ctx.fill();
    poly(ctx, [[-0.2, 0.4], [0, 0.3], [0.2, 0.4], [0.2, 0.46], [0, 0.42], [-0.2, 0.46]], s); ctx.fill();
  },
  bolt(ctx, s) {
    const g = ctx.createRadialGradient(0, 0, 0.05 * s, 0, 0, 0.45 * s);
    g.addColorStop(0, '#fff3b0'); g.addColorStop(1, 'rgba(255,215,64,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 0.45 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2b705'; ctx.strokeStyle = '#8a6200'; ctx.lineWidth = 0.025 * s;
    poly(ctx, [[0.08, -0.42], [-0.22, 0.05], [-0.02, 0.05], [-0.1, 0.42], [0.22, -0.08], [0.02, -0.08]], s); ctx.fill(); ctx.stroke();
  },
  drop(ctx, s) {
    const g = ctx.createLinearGradient(0, -0.4 * s, 0, 0.4 * s);
    g.addColorStop(0, '#7fd3f7'); g.addColorStop(1, '#1f7fc4');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -0.42 * s);
    ctx.bezierCurveTo(0.12 * s, -0.2 * s, 0.3 * s, 0.0, 0.3 * s, 0.14 * s);
    ctx.arc(0, 0.14 * s, 0.3 * s, 0, Math.PI);
    ctx.bezierCurveTo(-0.3 * s, 0, -0.12 * s, -0.2 * s, 0, -0.42 * s);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(-0.12 * s, 0.12 * s, 0.05 * s, 0.11 * s, 0.4, 0, Math.PI * 2); ctx.fill();
  },
  // Promaja: a gust of wind with two curls
  wind(ctx, s) {
    const gust = (w, col) => {
      ctx.strokeStyle = col; ctx.lineWidth = w * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-0.44 * s, -0.12 * s); ctx.lineTo(0.12 * s, -0.12 * s); ctx.arc(0.12 * s, -0.26 * s, 0.14 * s, Math.PI / 2, -Math.PI * 0.9, true); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.34 * s, 0.05 * s); ctx.lineTo(0.27 * s, 0.05 * s); ctx.arc(0.27 * s, 0.2 * s, 0.15 * s, -Math.PI / 2, Math.PI * 0.85); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.4 * s, 0.22 * s); ctx.lineTo(-0.04 * s, 0.22 * s); ctx.arc(-0.04 * s, 0.32 * s, 0.1 * s, -Math.PI / 2, Math.PI * 0.8); ctx.stroke();
    };
    gust(0.13, '#1f6476'); gust(0.075, '#7fd3e2');
  },
  // Komšiluk: a small block of flats with lights on
  flats(ctx, s) {
    ctx.fillStyle = '#8a4420'; ctx.fillRect(-0.4 * s, -0.12 * s, 0.34 * s, 0.54 * s);
    ctx.fillStyle = '#c4713a'; ctx.fillRect(-0.1 * s, -0.38 * s, 0.48 * s, 0.8 * s);
    ctx.fillStyle = '#6b3216'; ctx.fillRect(-0.14 * s, -0.43 * s, 0.56 * s, 0.07 * s); ctx.fillRect(-0.44 * s, -0.17 * s, 0.34 * s, 0.06 * s);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { ctx.fillStyle = (r * 2 + c) % 3 ? '#ffe08a' : '#5b3a2a'; ctx.fillRect((-0.04 + c * 0.14) * s, (-0.29 + r * 0.155) * s, 0.09 * s, 0.09 * s); }
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) { ctx.fillStyle = (r + c) % 2 ? '#ffe08a' : '#5b2c16'; ctx.fillRect((-0.35 + c * 0.13) * s, (-0.04 + r * 0.15) * s, 0.08 * s, 0.08 * s); }
    ctx.fillStyle = '#4a2412'; ctx.fillRect(0.08 * s, 0.31 * s, 0.12 * s, 0.11 * s);
  },
  bus(ctx, s) {
    ctx.fillStyle = '#c4315a'; roundRect(ctx, -0.46 * s, -0.27 * s, 0.92 * s, 0.5 * s, 0.09 * s); ctx.fill();
    ctx.fillStyle = '#fff3c4'; for (let k = 0; k < 4; k++) { roundRect(ctx, (-0.39 + k * 0.2) * s, -0.19 * s, 0.16 * s, 0.18 * s, 0.03 * s); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.fillRect(-0.46 * s, 0.06 * s, 0.92 * s, 0.04 * s);
    for (const x of [-0.25, 0.25]) { ctx.fillStyle = '#20262e'; ctx.beginPath(); ctx.arc(x * s, 0.24 * s, 0.1 * s, 0, 7); ctx.fill(); ctx.fillStyle = '#c9ced6'; ctx.beginPath(); ctx.arc(x * s, 0.24 * s, 0.04 * s, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#f3d36b'; ctx.beginPath(); ctx.arc(0.32 * s, -0.4 * s, 0.1 * s, 0, 7); ctx.fill(); // the moon
    ctx.fillStyle = '#fbf4e4'; ctx.beginPath(); ctx.arc(0.27 * s, -0.43 * s, 0.09 * s, 0, 7); ctx.fill();
  },
  signal(ctx, s) {
    ctx.strokeStyle = '#6a4bb0'; ctx.lineWidth = 0.085 * s; ctx.lineCap = 'round';
    for (const r of [0.2, 0.36, 0.52]) { ctx.beginPath(); ctx.arc(0, 0.28 * s, r * s, -Math.PI * 0.77, -Math.PI * 0.23); ctx.stroke(); }
    ctx.fillStyle = '#6a4bb0'; ctx.beginPath(); ctx.arc(0, 0.28 * s, 0.075 * s, 0, 7); ctx.fill();
  },
  heating(ctx, s) {
    ctx.fillStyle = '#dfe4e9'; ctx.strokeStyle = '#5d6b7a'; ctx.lineWidth = 0.03 * s;
    for (let k = 0; k < 5; k++) { roundRect(ctx, (-0.42 + k * 0.17) * s, -0.12 * s, 0.14 * s, 0.5 * s, 0.05 * s); ctx.fill(); ctx.stroke(); }
    ctx.strokeStyle = '#d5482c'; ctx.lineWidth = 0.05 * s; ctx.lineCap = 'round';
    for (const x of [-0.24, 0, 0.24]) { ctx.beginPath(); ctx.moveTo(x * s, -0.2 * s); ctx.bezierCurveTo((x + 0.1) * s, -0.28 * s, (x - 0.1) * s, -0.36 * s, x * s, -0.44 * s); ctx.stroke(); }
  },
  car(ctx, s) {
    ctx.fillStyle = '#e0a526'; poly(ctx, [[-0.3, -0.08], [-0.18, -0.28], [0.16, -0.28], [0.29, -0.08], [0.46, -0.03], [0.46, 0.16], [-0.46, 0.16], [-0.46, -0.05]], s); ctx.fill();
    ctx.fillStyle = '#d8edf6'; poly(ctx, [[-0.21, -0.08], [-0.13, -0.22], [-0.02, -0.22], [-0.02, -0.08]], s); ctx.fill(); poly(ctx, [[0.03, -0.08], [0.03, -0.22], [0.13, -0.22], [0.21, -0.08]], s); ctx.fill();
    for (const x of [-0.26, 0.26]) { ctx.fillStyle = '#20262e'; ctx.beginPath(); ctx.arc(x * s, 0.17 * s, 0.11 * s, 0, 7); ctx.fill(); ctx.fillStyle = '#c9ced6'; ctx.beginPath(); ctx.arc(x * s, 0.17 * s, 0.045 * s, 0, 7); ctx.fill(); }
    ctx.strokeStyle = '#2f8f5b'; ctx.lineWidth = 0.07 * s; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-0.12 * s, 0.38 * s); ctx.lineTo(-0.02 * s, 0.46 * s); ctx.lineTo(0.17 * s, 0.32 * s); ctx.stroke();
  },
  // Kafana: a cup of coffee on a white plate
  coffee(ctx, s) {
    ctx.fillStyle = 'rgba(60,20,10,.25)'; ctx.beginPath(); ctx.arc(0.02 * s, 0.04 * s, 0.47 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#fffdf7'; ctx.beginPath(); ctx.arc(0, 0, 0.46 * s, 0, 7); ctx.fill();
    ctx.strokeStyle = '#2c6b8f'; ctx.lineWidth = 0.025 * s; ctx.beginPath(); ctx.arc(0, 0, 0.4 * s, 0, 7); ctx.stroke();
    ctx.lineWidth = 0.07 * s; ctx.strokeStyle = '#e9e2d2'; ctx.beginPath(); ctx.arc(0.27 * s, 0, 0.1 * s, 0, 7); ctx.stroke();
    ctx.fillStyle = '#efe8d8'; ctx.beginPath(); ctx.arc(0, 0, 0.25 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#4a2a17'; ctx.beginPath(); ctx.arc(0, 0, 0.2 * s, 0, 7); ctx.fill();
    ctx.strokeStyle = '#a9764a'; ctx.lineWidth = 0.025 * s; ctx.beginPath(); ctx.arc(-0.02 * s, 0.01 * s, 0.13 * s, 0.3, 4.6); ctx.stroke();
  },
  // Racija: a flashing police light
  beacon(ctx, s) {
    ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 0.06 * s; ctx.lineCap = 'round';
    for (let k = 0; k < 7; k++) { const a = -Math.PI + (k * Math.PI) / 6; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 0.34 * s, 0.1 * s + Math.sin(a) * 0.34 * s); ctx.lineTo(Math.cos(a) * 0.49 * s, 0.1 * s + Math.sin(a) * 0.49 * s); ctx.stroke(); }
    ctx.fillStyle = '#2f7de0'; ctx.beginPath(); ctx.arc(0, 0.1 * s, 0.25 * s, Math.PI, 0); ctx.lineTo(0.25 * s, 0.2 * s); ctx.lineTo(-0.25 * s, 0.2 * s); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.beginPath(); ctx.ellipse(-0.1 * s, 0.02 * s, 0.045 * s, 0.1 * s, 0.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#e9edf2'; roundRect(ctx, -0.34 * s, 0.2 * s, 0.68 * s, 0.12 * s, 0.04 * s); ctx.fill();
  },
};
