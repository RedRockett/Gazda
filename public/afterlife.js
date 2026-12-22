// What a player who is out can still do (back a winner, join the people's vote), and the quick reactions
// that float over the board for everybody. The server checks everything; this file only draws it.
// Same order as REACTIONS in game/afterlife.js (test/afterlife.js checks that they match).
import { ic } from './ui-icons.js';
export const REACTION_LIST = [
  ['bravo', '👏', 'Bravo!'], ['haha', '😂', 'Haha!'], ['opa', '😮', 'Whoa!'], ['jao', '😭', 'Oh no!'],
  ['srce', '❤️', 'Love it!'], ['vatra', '🔥', 'On fire!'], ['kafa', '☕', 'Coffee break!'], ['ajde', '⏰', 'Come on, roll!'],
];
const FACE = Object.fromEntries(REACTION_LIST.map(([k, face]) => [k, face]));
const MAX_ON_SCREEN = 12;
const LANES = [50, 27, 73, 38, 62]; // one after another, so reactions sent together don't cover each other

export function createAfterlife({ getState, getMe, isOn, send, esc, ink, pieceImg, redraw }) {
  const $ = (id) => document.getElementById(id);
  const game = $('game'), actions = $('actions');
  const player = (id) => getState()?.players.find((p) => p.id === id);
  let picking = false, lane = 0;

  // ---------- the panel of a bankrupt player ----------
  function panelHtml(p) {
    const head = '<div class="status">You\'re out, but the show goes on!</div>';
    const pick = player(p.backed);
    if (pick) return `${head}<div class="backing">${ic('medal')} <span>You're backing</span> <b style="color:${ink(pick.color)}" translate="no">${esc(pick.name)}</b></div>`;
    if (!picking) return `${head}<button data-back-open>${ic('medal')} <span>Back a winner</span></button>`;
    return `<div class="status">Who will be the GAZDA?</div>
      <div class="hint">You can back one player, once. No money, just bragging rights.</div>
      <div class="back-row">${getState().players.filter((q) => !q.bankrupt).map((q) => `<button data-back="${esc(q.id)}">${pieceImg(q)}<span translate="no">${esc(q.name)}</span></button>`).join('')}</div>
      <button class="ghost" data-back-close>Not now</button>`;
  }
  actions.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if ('backOpen' in b.dataset) { picking = true; redraw(); }
    else if ('backClose' in b.dataset) { picking = false; redraw(); }
    else if (b.dataset.back) { picking = false; send('back', { target: b.dataset.back }); }
  });

  // ---------- the people's vote ----------
  function voteHtml(v) {
    const s = getState();
    if (!s.players.some((p) => p.bankrupt)) return '';
    const { yes, no, choice } = v.people;
    const mood = choice === 'yes' ? 'one extra Yes' : choice === 'no' ? 'one extra No' : yes ? 'a tie, no extra vote' : 'nobody has voted yet';
    return `<div class="people-vote"><b>${ic('people')} <span>The people's vote</span></b> ${yes + no ? `<span>${yes} for, ${no} against</span> · ` : ''}<span>${mood}</span>
      ${player(getMe())?.bankrupt ? '<div class="hint">Everyone who is out decides together, as one extra vote.</div>' : ''}</div>`;
  }

  // ---------- end of the game ----------
  function winnerHtml() {
    const s = getState(), backers = s.players.filter((p) => p.backed);
    if (!backers.length || !s.winnerId) return '';
    const right = backers.filter((p) => p.backed === s.winnerId);
    return `<p class="backing">${ic('medal')} ${right.length ? `<span>Called it! Backed the winner:</span> <b translate="no">${right.map((p) => esc(p.name)).join(', ')}</b>` : '<span>Nobody backed the winner. What a surprise!</span>'}</p>`;
  }

  // ---------- reactions ----------
  const layer = Object.assign(document.createElement('div'), { id: 'react-layer' });
  layer.setAttribute('aria-hidden', 'true');
  const bar = Object.assign(document.createElement('div'), { id: 'react-bar' });
  bar.innerHTML = `<div class="react-tray panel" hidden>${REACTION_LIST.map(([k, face, label]) => `<button data-react="${k}" title="${label}" aria-label="${label}">${face}</button>`).join('')}</div>
    <button class="react-open" title="Send a reaction" aria-label="Send a reaction" aria-expanded="false">😀</button>`;
  game.append(layer, bar);
  const tray = bar.querySelector('.react-tray'), opener = bar.querySelector('.react-open');
  const openTray = (on) => { tray.hidden = !on; opener.setAttribute('aria-expanded', String(on)); };
  opener.onclick = () => openTray(tray.hidden);
  document.addEventListener('pointerdown', (e) => { if (!tray.hidden && !bar.contains(e.target)) openTray(false); });
  tray.addEventListener('click', (e) => {
    const b = e.target.closest('[data-react]'); if (!b) return;
    openTray(false);
    opener.disabled = true; setTimeout(() => { opener.disabled = false; }, 1100); // the server's limit, so taps aren't wasted
    send('react', { r: b.dataset.react });
  });

  function show({ pid, r }) {
    const p = player(pid);
    if (!isOn() || !p || !Object.hasOwn(FACE, r) || game.hidden || document.hidden) return;
    while (layer.children.length >= MAX_ON_SCREEN) layer.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'react-float';
    el.style.left = `${LANES[lane++ % LANES.length] + Math.random() * 4 - 2}%`;
    el.style.setProperty('--sway', `${Math.round(Math.random() * 40 - 20)}px`);
    const face = Object.assign(document.createElement('span'), { className: 'face', textContent: FACE[r] });
    const name = Object.assign(document.createElement('span'), { className: 'from notr', textContent: p.name });
    name.style.setProperty('--pc', p.color);
    el.append(face, name);
    layer.append(el);
    setTimeout(() => el.remove(), 3000);
  }

  // The button never covers the action panel or the list of players: it sits above one and beside the other.
  function place() {
    bar.hidden = !isOn(); layer.hidden = !isOn();
    if (game.hidden) return;
    const a = actions.getBoundingClientRect(), pl = $('players').getBoundingClientRect(), h = window.innerHeight;
    const overActions = a.width && a.left < 70; // phones held upright: the panel is as wide as the screen
    bar.style.bottom = overActions ? `${Math.round(Math.min(h * 0.6, h - a.top + 8))}px` : '';
    bar.style.left = !overActions && pl.bottom > h - 62 ? `${Math.round(pl.right + 8)}px` : '';
  }
  const watch = new ResizeObserver(place);
  watch.observe(actions); watch.observe($('players')); watch.observe(game);
  window.addEventListener('resize', place);

  return { panelHtml, voteHtml, winnerHtml, show, place, reset() { picking = false; } };
}
