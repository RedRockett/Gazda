// The match clock shown during a timed game, and the screen shown when a game ends:
// final ranking, a chart of everyone's wealth round by round, awards, and "Play again".
import { TILES } from '/shared/board.js';
import { ic } from './ui-icons.js';

// ======================= the clock =======================
// It sits in the free strip at the top of the money panel, so it never covers the board or a button.
let clock = null; // { left, at, running, last }
export function setClock(c) { clock = c ? { left: c.remainingMs, at: performance.now(), running: c.running, last: c.last } : null; }
function clockLook() {
  const ms = Math.max(0, clock.left - (clock.running ? performance.now() - clock.at : 0));
  const s = Math.ceil(ms / 1000);
  return { text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, low: s <= 300 };
}
export function clockHtml() {
  if (!clock) return '';
  if (clock.last) return '<span class="game-clock last" title="When this round ends, the richest player wins"><span class="gc-full">Last round!</span><span class="gc-mini">Last!</span></span>';
  const { text, low } = clockLook();
  return `<span class="game-clock ${low ? 'low' : ''}" id="game-clock" role="timer" title="Time left in this game">${ic('wait')}<b translate="no">${text}</b></span>`;
}
setInterval(() => {
  const el = document.getElementById('game-clock');
  if (!el || !clock || clock.last) return;
  const { text, low } = clockLook(), b = el.querySelector('b');
  if (b.textContent !== text) b.textContent = text;
  el.classList.toggle('low', low);
}, 250);

// ======================= the end screen =======================
const AWARDS = {
  landlord: ['house', 'Biggest landlord', (a, h) => `Rent collected: ${h.din(a.n)}`],
  bargain: ['deed', 'Best auction bargain', (a, h) => `<span class="aw-tile">${h.esc(TILES[a.tile].name)}</span> <span>for ${h.din(a.n)} instead of ${h.din(TILES[a.tile].price)}</span>`],
  lawmaker: ['scales', 'Lawmaker', (a) => `Laws passed: ${a.n}`],
  jail: ['door', 'Regular guest of the police', (a) => `Turns started in custody: ${a.n}`],
  lucky: ['dice', 'Luckiest roller', (a) => `Doubles rolled: ${a.n}`],
  builder: ['city', 'Master builder', (a) => `Buildings built: ${a.n}`],
  taxpayer: ['card', 'Model taxpayer', (a, h) => `Tax paid: ${h.din(a.n)}`],
  traveller: ['next', 'Great traveller', (a) => `Spaces walked: ${a.n}`],
};

// h: { din, esc, ink, pieceImg, pieceUrl, me, canRestart, hostName }
const WHY = {
  time: 'Time ran out: the richest player wins.',
  last: 'Everyone else went bankrupt.',
  bots: 'Only computer players were left: the richest one wins.',
  host: 'The host ended the game: the richest player wins.',
};
// extra: more HTML for under the title (who backed the right winner)
export function endScreenHtml(state, h, extra = '') {
  const r = state.report, by = Object.fromEntries(state.players.map((p) => [p.id, p]));
  const w = by[state.winnerId];
  const rows = (r?.ranking || []).filter((x) => by[x.id]).map((x, i) => {
    const p = by[x.id];
    return `<li class="${x.id === state.winnerId ? 'first' : ''} ${x.bankrupt ? 'out' : ''} ${x.id === h.me ? 'me' : ''}">
      <span class="rk" translate="no">${i + 1}</span>${h.pieceImg(p)}
      <span class="nm"><b translate="no">${h.esc(p.name)}</b>${x.bankrupt ? '<small>Bankrupt</small>' : `<small><span>Cash: ${h.din(x.cash)}</span> <span>Properties: ${x.props}</span></small>`}</span>
      <span class="wt" translate="no">${x.bankrupt ? '—' : h.din(x.worth)}</span></li>`;
  }).join('');
  const awards = (r?.awards || []).filter((a) => AWARDS[a.key] && by[a.id]).map((a) => {
    const [icon, title, text] = AWARDS[a.key];
    return `<li><span class="aw-ic">${ic(icon)}</span><span class="aw-t"><b>${title}</b><span class="aw-who">${h.pieceImg(by[a.id])}<span translate="no">${h.esc(by[a.id].name)}</span></span><small>${text(a, h)}</small></span></li>`;
  }).join('');
  return `<div class="endgame">
    <header><span class="eg-cup" aria-hidden="true">🏆</span><div>
      <h2>${w ? `${h.esc(w.name)} is the GAZDA!` : 'Game over'}</h2>
      <p class="hint">${w?.id === h.me ? 'Congratulations — you own the town.' : 'Better luck next time.'}</p>
      ${r ? `<p class="hint eg-why"><span>${WHY[r.reason] || ''}</span> <span>Rounds played: ${r.rounds}</span></p>` : ''}
    </div></header>${extra}
    ${r ? `<div class="eg-cols"><section><h3>Final ranking</h3><ol class="eg-rank">${rows}</ol>
        <p class="hint eg-note">Net worth = cash + properties (half if mortgaged) + buildings</p></section>
      <section><h3>Net worth by round</h3><div class="eg-chart" id="eg-chart"></div></section></div>
      ${awards ? `<section><h3>Awards</h3><ul class="eg-awards">${awards}</ul></section>` : ''}` : ''}
    <div class="modal-actions eg-foot" id="eg-foot">${endFootHtml(h)}</div></div>`;
}
export function endFootHtml(h) {
  return `<button data-eg="board">See the board</button><button data-eg="home">Home page</button>
    ${h.canRestart ? `<button class="primary" data-eg="again">${ic('restart')} Play again</button>`
    : `<span class="hint eg-wait">${`Waiting for ${h.esc(h.hostName)} to start a new game…`}</span>`}`;
}

// ----- wealth chart -----
function niceStep(span, n) {
  const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
}
export function drawWealthChart(box, state, h) {
  const r = state.report;
  if (!box || !r) return;
  const by = Object.fromEntries(state.players.map((p) => [p.id, p]));
  const outAt = {}; // a bankrupt player's line stops where it reaches zero for good
  const series = r.players.map((id, k) => {
    let pts = r.points.map((row) => [row[0], row[k + 1]]);
    if (r.ranking.find((x) => x.id === id)?.bankrupt) {
      let e = pts.length - 1;
      while (e > 0 && pts[e - 1][1] === 0) e--;
      pts = pts.slice(0, e + 1); outAt[id] = true;
    }
    return { id, p: by[id], pts };
  }).filter((s) => s.p);

  const draw = () => {
    const W = Math.max(240, box.clientWidth), H = Math.max(150, Math.min(250, Math.round(W * 0.56)));
    const L = 40, R = 34, T = 10, B = 24;
    const all = series.flatMap((s) => s.pts.map((q) => q[1]));
    const step = niceStep(Math.max(100, Math.max(...all) - Math.min(0, ...all)), 5);
    const y0 = Math.floor(Math.min(0, ...all) / step) * step, y1 = Math.ceil(Math.max(100, ...all) / step) * step;
    const xMax = Math.max(1, r.points.at(-1)[0]);
    const X = (v) => L + (v / xMax) * (W - L - R), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    let g = '';
    for (let v = y0; v <= y1 + 1e-6; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'base' : 'grid'}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`;
    const xs = Math.max(1, niceStep(xMax, Math.min(6, xMax)) | 0 || 1);
    for (let v = 0; v <= xMax; v += xs) g += `<text x="${X(v)}" y="${H - 6}" text-anchor="middle">${v}</text>`;
    let lines = '';
    for (const s of series) {
      const d = s.pts.map(([a, b], i) => `${i ? 'L' : 'M'}${X(a).toFixed(1)} ${Y(b).toFixed(1)}`).join('');
      lines += `<path d="${d}" class="casing"/><path d="${d}" style="stroke:${h.ink(s.p.color)}"/>`;
      if (outAt[s.id]) { const [a, b] = s.pts.at(-1); lines += `<path class="cross" d="M${X(a) - 4} ${Y(b) - 4}l8 8m0-8l-8 8"/>`; }
    }
    // each line ends in its owner's piece; pieces that would overlap are spread apart
    const ends = series.filter((s) => !outAt[s.id]).map((s) => ({ s, y: Y(s.pts.at(-1)[1]) })).sort((a, b) => a.y - b.y);
    const gap = 21, lo = T + 8, hi = H - B;
    ends.forEach((e, i) => { e.at = Math.max(lo, e.y, i ? ends[i - 1].at + gap : 0); });
    for (let i = ends.length - 1, m = hi; i >= 0; i--) { ends[i].at = Math.min(ends[i].at, m); m = ends[i].at - gap; }
    for (const e of ends) lines += `<path class="lead" d="M${W - R} ${e.y}L${W - R + 9} ${e.at}"/><image href="${h.pieceUrl(e.s.p)}" x="${W - R + 10}" y="${e.at - 11}" width="22" height="22"/>`;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Net worth by round" translate="no">${g}${lines}<line class="hair" y1="${T}" y2="${H - B}" hidden/></svg>
      <div class="eg-legend" translate="no">${series.map((s) => `<span><i style="background:${h.ink(s.p.color)}"></i>${h.esc(s.p.name)}</span>`).join('')}</div>
      <div class="eg-tip" hidden></div>`;
    const svg = box.querySelector('svg'), hair = box.querySelector('.hair'), tip = box.querySelector('.eg-tip');
    const show = (ev) => {
      const at = ((ev.clientX - svg.getBoundingClientRect().left - L) / (W - L - R)) * xMax;
      const row = r.points.reduce((a, b) => (Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a));
      hair.setAttribute('x1', X(row[0])); hair.setAttribute('x2', X(row[0])); hair.removeAttribute('hidden');
      const vals = series.map((s) => [s.p, s.pts.find((q) => q[0] === row[0])?.[1]]).filter((v) => v[1] !== undefined).sort((a, b) => b[1] - a[1]);
      tip.innerHTML = `<b>Round ${row[0]}</b>${vals.map(([p, v]) => `<span translate="no"><i style="background:${h.ink(p.color)}"></i>${h.esc(p.name)}<em>${h.din(v)}</em></span>`).join('')}`;
      tip.hidden = false;
      const x = X(row[0]), tw = tip.offsetWidth;
      tip.style.left = `${Math.max(0, x + 10 + tw > W ? x - tw - 10 : x + 10)}px`;
    };
    const hide = () => { tip.hidden = true; hair.setAttribute('hidden', ''); };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hide(); });
  };
  draw();
  let width = box.clientWidth;
  const ro = new ResizeObserver(() => {
    if (!box.isConnected) return ro.disconnect();
    if (Math.abs(box.clientWidth - width) > 4) { width = box.clientWidth; draw(); }
  });
  ro.observe(box);
}
