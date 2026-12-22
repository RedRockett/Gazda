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
  chest(ctx, s) {
    ctx.fillStyle = '#8a4b22'; ctx.strokeStyle = '#4a2610'; ctx.lineWidth = 0.03 * s;
    roundRect(ctx, -0.4 * s, -0.08 * s, 0.8 * s, 0.42 * s, 0.04 * s); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.4 * s, -0.08 * s); ctx.quadraticCurveTo(0, -0.42 * s, 0.4 * s, -0.08 * s); ctx.closePath();
    ctx.fillStyle = '#a65d2c'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e2b23c';
    for (const x of [-0.27, 0.27]) ctx.fillRect((x - 0.04) * s, -0.22 * s, 0.08 * s, 0.56 * s);
    roundRect(ctx, -0.08 * s, -0.12 * s, 0.16 * s, 0.18 * s, 0.03 * s); ctx.fill();
    ctx.fillStyle = '#4a2610'; ctx.beginPath(); ctx.arc(0, -0.03 * s, 0.025 * s, 0, Math.PI * 2); ctx.fill();
  },
  bag(ctx, s) {
    ctx.fillStyle = '#5a8f3c'; ctx.strokeStyle = '#2f5420'; ctx.lineWidth = 0.03 * s;
    ctx.beginPath(); ctx.arc(0, 0.12 * s, 0.32 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    poly(ctx, [[-0.12, -0.16], [-0.2, -0.38], [0.2, -0.38], [0.12, -0.16]], s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e2b23c'; ctx.fillRect(-0.15 * s, -0.2 * s, 0.3 * s, 0.07 * s);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${0.24 * s}px ${NAME_FONT}`; ctx.fillText('din', 0, 0.14 * s);
  },
  ring(ctx, s) {
    ctx.strokeStyle = '#d4a73a'; ctx.lineWidth = 0.07 * s;
    ctx.beginPath(); ctx.arc(0, 0.18 * s, 0.24 * s, 0, Math.PI * 2); ctx.stroke();
    const g = ctx.createLinearGradient(-0.2 * s, -0.4 * s, 0.2 * s, -0.05 * s);
    g.addColorStop(0, '#e8fbff'); g.addColorStop(1, '#7cc7e8');
    ctx.fillStyle = g; ctx.strokeStyle = '#3d7fa1'; ctx.lineWidth = 0.02 * s;
    poly(ctx, [[-0.2, -0.3], [-0.1, -0.42], [0.1, -0.42], [0.2, -0.3], [0, -0.06]], s); ctx.fill(); ctx.stroke();
  },
  question(ctx, s) {
    ctx.font = `700 ${s}px ${NAME_FONT}`;
    ctx.fillStyle = '#a3520c'; ctx.fillText('?', 0.03 * s, 0.08 * s);
    ctx.fillStyle = '#f08a24'; ctx.fillText('?', 0, 0.05 * s);
  },
  cap(ctx, s) {
    ctx.fillStyle = '#1f3a64';
    poly(ctx, [[-0.44, -0.05], [-0.36, -0.34], [0.36, -0.34], [0.44, -0.05]], s); ctx.fill();
    ctx.fillStyle = '#16294a'; ctx.fillRect(-0.4 * s, -0.08 * s, 0.8 * s, 0.12 * s);
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.moveTo(-0.4 * s, 0.04 * s); ctx.quadraticCurveTo(0, 0.3 * s, 0.4 * s, 0.04 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e2b23c'; ctx.beginPath(); ctx.arc(0, -0.2 * s, 0.08 * s, 0, Math.PI * 2); ctx.fill();
  },
  parking(ctx, s) {
    ctx.fillStyle = '#1C4FA0';
    roundRect(ctx, -0.32 * s, -0.32 * s, 0.64 * s, 0.64 * s, 0.1 * s); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 ${0.55 * s}px ${NAME_FONT}`; ctx.fillText('P', 0, 0.02 * s);
  },
};

