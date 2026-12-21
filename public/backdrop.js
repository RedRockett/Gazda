// The illustrated backdrop behind the home page and the lobby: Belgrade at golden hour,
// with dice, coins, houses and banknotes drifting past. Drawn as SVG + CSS, no image files.

const rnd = (() => { let s = 20261221; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const rr = (a, b) => a + rnd() * (b - a);

function skyline() {
  const W = 1600, H = 900, base = 760;
  const parts = [];
  // generic city blocks with lit windows
  const block = (x, w, h, color, lit = 0.25) => {
    parts.push(`<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${color}"/>`);
    for (let wy = base - h + 10; wy < base - 12; wy += 14) for (let wx = x + 6; wx < x + w - 8; wx += 11) {
      if (rnd() < lit) parts.push(`<rect class="win${rnd() < 0.3 ? ' tw' : ''}" style="animation-delay:${rr(0, 6).toFixed(1)}s" x="${wx}" y="${wy}" width="5" height="7" fill="#ffd98a"/>`);
    }
  };
  // background rows of buildings
  for (let x = -20; x < W; x += rr(34, 70)) block(x, rr(30, 60), rr(70, 170), '#4a3a63', 0.12);
  for (let x = -10; x < W; x += rr(44, 90)) block(x, rr(36, 70), rr(40, 120), '#3a2c52', 0.22);

  // Genex tower: two towers joined by a bridge, round restaurant on top
  parts.push(`<g fill="#2d2242"><rect x="250" y="${base - 330}" width="44" height="330"/><rect x="318" y="${base - 285}" width="40" height="285"/>
    <rect x="290" y="${base - 300}" width="32" height="26"/><rect x="262" y="${base - 360}" width="20" height="32"/><circle cx="272" cy="${base - 370}" r="22"/></g>`);
  // Ušće tower
  parts.push(`<g fill="#2d2242"><rect x="560" y="${base - 300}" width="56" height="300"/><rect x="566" y="${base - 318}" width="44" height="20"/><rect x="586" y="${base - 345}" width="4" height="28"/></g>`);
  // Kula Belgrade: a twisting stack of floors with LED rings
  const kx = 820;
  for (let i = 0; i < 26; i++) {
    const t = i / 26, w = 70 - t * 26, off = Math.sin(t * Math.PI * 1.3) * 10;
    parts.push(`<rect x="${(kx - w / 2 + off).toFixed(1)}" y="${base - 12 - i * 15}" width="${w.toFixed(1)}" height="14" fill="#2a2040"/>`);
    const led = i >= 17 ? '#ff3b4a' : i >= 9 ? '#4f86ff' : '#ffffff';
    parts.push(`<rect class="led" style="animation-delay:${(i * 0.08).toFixed(2)}s" x="${(kx - w / 2 + off).toFixed(1)}" y="${base - 12 - i * 15}" width="${w.toFixed(1)}" height="2" fill="${led}"/>`);
  }
  // Hram Svetog Save: body, big dome, small domes, cross
  parts.push(`<g fill="#2d2242"><rect x="1010" y="${base - 120}" width="150" height="120"/><rect x="990" y="${base - 80}" width="190" height="80"/>
    <ellipse cx="1085" cy="${base - 140}" rx="60" ry="50"/><rect x="1045" y="${base - 150}" width="80" height="34"/>
    <ellipse cx="1010" cy="${base - 100}" rx="16" ry="14"/><ellipse cx="1160" cy="${base - 100}" rx="16" ry="14"/>
    <rect x="1082" y="${base - 222}" width="6" height="38"/><rect x="1072" y="${base - 210}" width="26" height="5"/></g>`);
  // Avala tower on its hill, far right
  parts.push(`<path d="M1260 ${base} Q1390 ${base - 120} 1520 ${base} Z" fill="#3b2c52"/>
    <g fill="#2a2040"><rect x="1384" y="${base - 300}" width="12" height="200"/><rect x="1376" y="${base - 318}" width="28" height="22"/><rect x="1388" y="${base - 372}" width="4" height="56"/></g>
    <circle class="beacon" cx="1390" cy="${base - 374}" r="4" fill="#ff4d3d"/>`);
  // Kalemegdan fortress walls, far left
  let wall = `M0 ${base}`;
  for (let x = 0; x <= 200; x += 20) wall += ` L${x} ${base - 60} L${x} ${base - 72} L${x + 10} ${base - 72} L${x + 10} ${base - 60}`;
  wall += ` L210 ${base} Z`;
  parts.push(`<path d="${wall}" fill="#2a2040"/>`);

  // the river with sunset reflections, and a bridge
  const reflections = Array.from({ length: 16 }, (_, i) => `<rect class="ref" style="animation-delay:${(i * 0.3).toFixed(1)}s" x="${1060 + rr(-60, 60)}" y="${base + 14 + i * 8}" width="${rr(60, 180)}" height="3" rx="1.5" fill="#ffd38a" opacity="${(0.65 - i * 0.03).toFixed(2)}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bd-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#27407e"/><stop offset="0.38" stop-color="#7d5f9e"/><stop offset="0.62" stop-color="#e9906a"/><stop offset="0.82" stop-color="#ffd193"/>
      </linearGradient>
      <linearGradient id="bd-river" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a6fa8"/><stop offset="1" stop-color="#23305e"/></linearGradient>
      <radialGradient id="bd-sun"><stop offset="0" stop-color="#fff3c9"/><stop offset="0.35" stop-color="#ffd27a" stop-opacity="0.9"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bd-sky)"/>
    <circle cx="1100" cy="${base - 60}" r="260" fill="url(#bd-sun)"/>
    <circle cx="1100" cy="${base - 40}" r="62" fill="#fff0c2"/>
    <g class="clouds">
      <ellipse cx="300" cy="160" rx="170" ry="26" fill="#ffffff" opacity="0.28"/><ellipse cx="420" cy="140" rx="110" ry="22" fill="#ffffff" opacity="0.22"/>
      <ellipse cx="1250" cy="210" rx="190" ry="24" fill="#ffd9c9" opacity="0.3"/><ellipse cx="900" cy="110" rx="140" ry="18" fill="#ffffff" opacity="0.2"/>
    </g>
    ${parts.join('')}
    <rect y="${base}" width="${W}" height="${H - base}" fill="url(#bd-river)"/>
    ${reflections}
    <path d="M380 ${base + 6} Q700 ${base - 70} 1020 ${base + 6}" stroke="#1d1630" stroke-width="10" fill="none"/>
    <rect x="370" y="${base - 2}" width="660" height="9" fill="#1d1630"/>
    ${[460, 540, 620, 700, 780, 860, 940].map((x) => `<rect x="${x}" y="${base}" width="8" height="30" fill="#1d1630"/>`).join('')}
  </svg>`;
}

// floating game pieces
function floaters() {
  const kinds = ['die', 'coin', 'house', 'hotel', 'note', 'die', 'coin', 'note', 'house', 'coin', 'die', 'hotel'];
  return kinds.map((k, i) => {
    const left = (i / kinds.length) * 100 + rr(-3, 3), dur = rr(26, 44), delay = -rr(0, dur), size = rr(0.8, 1.35);
    const pips = k === 'die' ? `<i></i>`.repeat([1, 2, 3, 4, 5, 6][Math.floor(rr(0, 6))]) : '';
    const face = k === 'note' ? `<span>${['100', '500', '50', '1000'][i % 4]}</span>` : '';
    return `<div class="fl fl-${k}" style="left:${left.toFixed(1)}%;animation-duration:${dur.toFixed(1)}s;animation-delay:${delay.toFixed(1)}s;--s:${size.toFixed(2)};--r:${rr(-40, 40).toFixed(0)}deg">${pips}${face}</div>`;
  }).join('');
}

export function mountBackdrop(el) {
  if (!el || el.dataset.ready) return;
  el.dataset.ready = '1';
  el.innerHTML = skyline() + `<div class="floaters">${floaters()}</div>`;
}
