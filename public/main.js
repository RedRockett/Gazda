// GAZDA browser client: lobby, HUD and talking to the server.
import { BoardScene, tokenPreview } from './scene.js';
import { DiceOverlay } from './dice.js';
import { initFriends } from './friends.js';
import { createCloseup } from './closeup.js';
import { createAfterlife } from './afterlife.js';
import { mountBackdrop } from './backdrop.js';
import { ic, mountIcons } from './ui-icons.js';
import { startPageTranslation, setLang, getLang, LANGS, isSerbian } from './i18n.js';
import { setSfxVolume, sfx } from './sfx.js';
import { setClock, clockHtml, endScreenHtml, endFootHtml, drawWealthChart } from './endgame.js';
import { MusicPlayer, TRACKS, KINDS } from './music.js';
import { LAWS, LAW_GROUPS, LAW_BY_KEY, lawText, startingLaws } from '/shared/laws.js';
import { setSpeed, tempo } from '/shared/tempo.js';
import { TILES, GROUPS, GROUP_TILES, RULES, OWNABLE, BOARD_SIZE, PLAYER_COLORS, PLAYER_TOKENS, PIECE_NAMES, mortgageValue, unmortgageCost } from '/shared/board.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const din = (n) => `${n} ${RULES.currency}`;
// A colour as text on the current panels: nudged darker (or lighter, on the dark scene themes) until it reads well
const luma = (c) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const themeSurface = () => (getComputedStyle(document.body).getPropertyValue('--surface').trim().match(/^#[0-9a-f]{6}$/i) || ['#ffffff'])[0];
function ink(hex = '#888888') {
  const bg = luma(rgbOf(themeSurface())), to = bg > 0.18 ? 0 : 255;
  let c = rgbOf(hex);
  for (let i = 0; i < 20; i++) {
    const l = luma(c);
    if ((Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05) >= 6) break;
    c = c.map((v) => Math.round(v + (to - v) * 0.1));
  }
  return `rgb(${c.join(',')})`;
}
// The player's exact colour as a dot with an outline, so black and white ones show on every panel
const pdot = (p) => `<i class="pdot" style="background:${p?.color || '#888888'}"></i>`;
// The panels dress for the scene during a game; the lobby and home page keep their own look
function applyTheme() {
  const playing = state && state.status !== 'lobby' && !$('game').hidden;
  if (playing) document.body.dataset.theme = state.settings?.scene || 'terrace'; else delete document.body.dataset.theme;
}
const pieceImg = (p, cls = 'mini') => `<img class="${cls}" src="${tokenPreview(p.token, p.color)}" alt="${PIECE_NAMES[p.token]}" title="${PIECE_NAMES[p.token]}">`;

// Wait (briefly) for the board fonts so the board is printed with them.
await Promise.race([
  Promise.all(['500 30px Oswald', '600 30px Oswald', '700 30px Oswald', '400 16px Inter', '500 16px Inter', '700 16px Inter']
    .map((f) => document.fonts.load(f, 'ŠČĆŽĐšđ abc'))),
  new Promise((r) => setTimeout(r, 2500)),
]).catch(() => {});

const diceOverlay = new DiceOverlay();

// ---------- settings (kept in this browser) ----------
const SETTINGS_KEY = 'gazda.settings';
const settings = { sound: true, dice: 'full', quality: 'high', life: true, follow: true, autoCam: true, autoEnd: true, reactions: true, sfxVolume: 0.7,
  cinema: !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, daylight: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}); } catch { /* defaults */ }
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    localStorage.setItem('gazda.sound', settings.sound ? 'on' : 'off'); // read by the dice sound
  } catch { /* storage blocked: settings last for this visit */ }
  applySettings();
}
function applySettings() {
  setSfxVolume(settings.sfxVolume);
  if (scene) { scene.setQuality(settings.quality); scene.city.setLife(settings.life); scene.lifeOn = settings.life; scene.autoReturn = settings.autoCam; scene.followEnabled = settings.follow;
    scene.cinema.enabled = settings.cinema; scene.daylight.enabled = settings.daylight; }
  afterlife?.place();
  const b = document.getElementById('btn-sound');
  if (b) b.innerHTML = ic(settings.sound ? 'sound' : 'mute');
}
const socket = io();
let state = null;
let me = null; // my player id
let scene = null;
let afterlife = null; // what players who are out can do, and the quick reactions
let auctionDeadline = 0;
let pendingRender = false;
let turnDeadline = 0; // turn timer (match option), in local performance.now() time
let winnerShown = false;

// Your seat in a room. It's kept for this tab and, for 12 hours, for this browser too: phones often
// close a tab in the background when you switch apps, and the copy lets you walk straight back in.
// (To play two players on one device, use a private window for the second one.)
const SESSION_KEY = 'gazda.session', LAST_KEY = 'gazda.lastGame', LAST_MAX_AGE = 12 * 3600e3;
// Browser storage can be missing or blocked (private mode, embedded pages), so never let it crash the game.
const store = (kind) => ({
  get(k) { try { return window[kind].getItem(k); } catch { return null; } },
  set(k, v) { try { window[kind].setItem(k, v); } catch { /* ignore */ } },
  del(k) { try { window[kind].removeItem(k); } catch { /* ignore */ } },
});
const local = store('localStorage'), session = store('sessionStorage');
const DEMO = !!window.GAZDA_DEMO; // single-player demo build (no server)
const parse = (v) => { try { return JSON.parse(v); } catch { return null; } };
function loadSession() {
  const s = parse(session.get(SESSION_KEY));
  if (s?.code && s?.secret) return s;
  const last = parse(local.get(LAST_KEY));
  if (last?.code && last?.secret && Date.now() - (last.at || 0) < LAST_MAX_AGE) return last;
  return null;
}
function saveSession(s) {
  session.set(SESSION_KEY, JSON.stringify(s));
  local.set(LAST_KEY, JSON.stringify({ ...s, at: Date.now() }));
}
function clearSession() { session.del(SESSION_KEY); local.del(LAST_KEY); }
// The last room you were in (kept even if you left it), for the "Return to room" button
const ROOM_KEY = 'gazda.lastRoom';
const lastRoom = () => { const r = parse(local.get(ROOM_KEY)); return r?.code && Date.now() - (r.at || 0) < LAST_MAX_AGE ? r : null; };
const rememberRoom = (code) => local.set(ROOM_KEY, JSON.stringify({ code, at: Date.now() }));
const forgetRoom = () => local.del(ROOM_KEY);
const setUrl = (u) => { if (DEMO) return; try { history.replaceState(null, '', u); } catch { /* ignore */ } };

// ---------- utilities ----------
function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 4500 : 3000);
}

function send(type, extra = {}) {
  return new Promise((resolve) => {
    socket.emit('action', { type, ...extra }, (res) => {
      if (res?.error) toast(res.error, 'error');
      resolve(res || {});
    });
  });
}

const player = (id) => state?.players.find((p) => p.id === id);
const mePlayer = () => player(me);
const myTurn = () => state?.status === 'playing' && state.turn?.playerId === me;

function openModal(html) {
  closeDeck();
  $('modal-body').innerHTML = html;
  $('modal').hidden = false;
}
function askConfirm(text, yes = 'Yes') {
  return new Promise((resolve) => {
    openModal(`<h2>Are you sure?</h2><p>${esc(text)}</p>
      <div class="modal-actions"><button id="cf-no">Cancel</button><button class="danger" id="cf-yes">${esc(yes)}</button></div>`);
    $('cf-no').onclick = () => { closeModal(); resolve(false); };
    $('cf-yes').onclick = () => { closeModal(); resolve(true); };
  });
}
function closeModal() { closeDeck(); $('modal').hidden = true; $('modal-body').innerHTML = ''; }
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

// ---------- lobby ----------
const params = new URLSearchParams(location.search);
$('code').value = (params.get('room') || '').toUpperCase();
$('name').value = local.get('gazda.name') || '';

mountIcons();
mountBackdrop($('lobby-bg'));

// ---------- language ----------
startPageTranslation();
const langButtons = () => LANGS.map((l) => `<button data-lang="${l.id}" class="${getLang() === l.id ? 'on' : ''}" title="${l.label}">${l.label}</button>`).join('');
function renderLangPickers() {
  document.querySelectorAll('.lang-pick').forEach((el) => { el.innerHTML = langButtons(); });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-lang]');
  if (b) setLang(b.dataset.lang);
});
window.addEventListener('langchange', () => {
  renderLangPickers();
  scene?.redrawBoard(); // street names in Cyrillic or Latin
  if (!state) return;
  if (state.status === 'lobby') renderLobby();
  else { renderPlayers(); renderSide(); renderActions(); renderVote(); renderAuction(); }
  // reopen an open settings / help window in the new language
  if (!$('modal').hidden && $('modal-body').querySelector('#set-done')) openSettings();
  else if (!$('modal').hidden && $('modal-body').querySelector('#help-done')) openHelp();
});
renderLangPickers();
renderRejoin();

function getName(required = true) {
  const n = $('name').value.trim();
  if (!n && required) { toast('Type your name first.', 'error'); $('name').focus(); return null; }
  if (n) local.set('gazda.name', n);
  return n;
}

function joined(res) {
  if (res.error) {
    if (/does not exist|already started/.test(res.error)) { forgetRoom(); renderRejoin(); }
    toast(res.error, 'error'); return;
  }
  me = res.you;
  saveSession({ code: res.code, secret: res.secret });
  rememberRoom(res.code);
  setUrl(`/?room=${res.code}`);
}

function joinRoom(code) {
  const name = getName(); if (!name) return;
  if (state && state.status !== 'lobby' && mePlayer() && !mePlayer().bankrupt) { toast('Finish or leave your current game first.', 'error'); return; }
  const mine = loadSession();
  const go = () => socket.emit('join', { code, name, secret: mine?.code === code ? mine.secret : undefined }, joined);
  if (state && state.code !== code) {
    send('leave').then(() => { clearSession(); me = null; state = null; go(); });
  } else go();
}

$('btn-create').onclick = () => {
  const name = getName(); if (!name) return;
  socket.emit('create', { name }, joined);
};
$('btn-join').onclick = () => {
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 5) { toast('Room codes have 5 characters.', 'error'); return; }
  joinRoom(code);
};
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') ($('code').value ? $('btn-join') : $('btn-create')).click(); });
$('name').addEventListener('change', () => { getName(false); friends?.rename(); });
$('btn-start').onclick = () => send('start');
$('btn-ready').onclick = () => send('ready', { ready: !mePlayer()?.ready });
$('btn-add-bot').onclick = () => send('addBot');
$('btn-leave').onclick = async () => {
  await send('leave');
  clearSession(); me = null; state = null;
  setUrl('/');
  showLobbyJoin();
};

function showLobbyJoin() {
  $('lobby').hidden = false; $('game').hidden = true; applyTheme();
  $('lobby-join').hidden = false; $('lobby-room').hidden = true;
  $('lobby').classList.remove('in-room');
  renderRejoin();
}

// ---------- "Return to room" ----------
function renderRejoin() {
  const el = $('rejoin'); if (!el) return;
  const seat = loadSession(), room = seat || lastRoom();
  el.hidden = DEMO || !room || (state && state.code === room.code);
  if (el.hidden) return;
  el.innerHTML = `<button id="btn-rejoin" class="rejoin-btn">${ic('back')} Return to room ${esc(room.code)}</button>
    <button id="btn-rejoin-x" class="rejoin-x" title="Forget this room" aria-label="Forget this room">✕</button>`;
  $('btn-rejoin').onclick = rejoin;
  $('btn-rejoin-x').onclick = () => { forgetRoom(); clearSession(); renderRejoin(); };
}
function rejoinWith(s) {
  socket.emit('join', { code: s.code, secret: s.secret }, (res) => {
    if (res.error) { clearSession(); forgetRoom(); setUrl('/'); showLobbyJoin(); toast(res.error, 'error'); return; }
    me = res.you;
    saveSession({ code: res.code, secret: res.secret }); // refresh the 12-hour copy
    rememberRoom(res.code);
    setUrl(`/?room=${res.code}`);
  });
}
function rejoin() {
  const seat = loadSession();
  if (!socket.connected) {
    // the server may be waking up (free hosting sleeps when idle): connecting rejoins your seat by itself
    toast('Connecting… this can take up to a minute if the server was asleep.');
    socket.connect();
    if (!seat) { const r = lastRoom(); if (r) socket.once('connect', () => joinRoom(r.code)); }
    return;
  }
  if (seat) return rejoinWith(seat);
  const r = lastRoom();
  if (r) joinRoom(r.code);
}

// Friends (online version only: the demo has no server to relay requests)
const friends = DEMO ? null : initFriends(socket, {
  toast, openModal, closeModal, esc, getName, joinRoom,
  currentRoom: () => (state?.status === 'lobby' ? state.code : null),
  inLobby: () => state?.status === 'lobby',
});
if (friends) {
  $('my-code').textContent = friends.code();
  $('btn-friends').onclick = () => friends.open();
  $('btn-friends-2').onclick = () => friends.open();
  friends.onChange(() => { if (state?.status === 'lobby') renderInviteFriends(); });
}

function renderLobby() {
  $('lobby').hidden = false; $('game').hidden = true; applyTheme();
  $('lobby-join').hidden = true; $('lobby-room').hidden = false;
  $('lobby').classList.add('in-room');
  $('room-code').textContent = state.code;
  const host = state.hostId === me;
  const meP = mePlayer();
  const max = state.settings.maxPlayers;
  $('seat-count').textContent = `${state.players.length} / ${max}`;
  $('lobby-players').innerHTML = state.players.map((p) => {
    const badge = p.bot ? `<span class="tag-pill bot">${ic('bot')} Computer</span>`
      : p.id === state.hostId ? `<span class="tag-pill host">${ic('crown')} Host</span>`
      : p.ready ? `<span class="tag-pill ok">${ic('check')} Ready</span>` : `<span class="tag-pill wait">${ic('wait')} Not ready</span>`;
    return `<li style="--pc:${p.color}">${pieceImg(p)}
      <span class="grow">${esc(p.name)} ${p.id === me ? '<small>(you)</small>' : ''}
      ${p.connected ? '' : '<small class="hint">offline</small>'}</span>
      ${badge}
      ${host && p.id !== me ? `<button data-kick="${p.id}" title="Remove from room">✕</button>` : ''}
    </li>`;
  }).join('') + Array.from({ length: Math.max(0, max - state.players.length) }, () => '<li class="empty-seat">Empty seat</li>').join('');
  $('btn-add-bot').hidden = !host || state.players.length >= max;
  // ready / start
  const waiting = state.players.filter((q) => !q.bot && q.id !== state.hostId && !q.ready);
  $('btn-ready').hidden = host || !meP;
  if (meP && !host) {
    $('btn-ready').innerHTML = meP.ready ? `${ic('check')} Ready (tap to undo)` : "I'm ready";
    $('btn-ready').classList.toggle('primary', !meP.ready);
  }
  $('btn-start').hidden = !host;
  const enough = state.players.length >= RULES.minPlayers;
  $('btn-start').disabled = !enough || waiting.length > 0;
  $('btn-start').textContent = !enough ? 'Add a player or a computer player to start'
    : waiting.length ? `Waiting for ${waiting.map((q) => q.name).join(', ')}…` : `Start game (${state.players.length} players)`;
  $('wait-host').textContent = host ? '' : (meP?.ready ? `Waiting for ${player(state.hostId)?.name || 'the host'} to start the game…` : 'Choose your piece and colour, then press Ready.');
  renderPicker();
  renderMatchOptions();
  renderInvite();
  renderChat();
}

// Choose your piece and colour before the game starts.
function renderPicker() {
  const meP = mePlayer();
  if (!meP) { $('picker').innerHTML = ''; return; }
  const holder = (key, v) => state.players.find((p) => p[key] === v && p.id !== me);
  const pieces = PLAYER_TOKENS.map((k) => {
    const t = holder('token', k);
    return `<button class="piece ${meP.token === k ? 'on' : ''} ${t ? 'taken' : ''}" data-token="${k}" ${t ? 'disabled' : ''} title="${t ? `Taken by ${esc(t.name)}` : PIECE_NAMES[k]}">
      <img src="${tokenPreview(k, meP.color)}" alt=""><span>${PIECE_NAMES[k]}</span>${t ? `<small>taken · ${esc(t.name)}</small>` : ''}</button>`;
  }).join('');
  const colors = PLAYER_COLORS.filter((c) => !holder('color', c)).map((c) => {
    return `<button class="swatch ${meP.color === c ? 'on' : ''}" data-color="${c}" style="--c:${c}"
      title="Choose this colour" aria-label="Colour ${c}"></button>`;
  }).join('');
  $('picker').innerHTML = `<div class="pick-title">Choose your piece</div><div class="pieces">${pieces}</div>
    <div class="pick-title">Choose your colour</div><div class="colors">${colors}</div>`;
}
$('picker').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.token) send('choose', { token: b.dataset.token });
  if (b.dataset.color) send('choose', { color: b.dataset.color });
});
$('lobby-players').addEventListener('click', (e) => {
  const id = e.target.closest('[data-kick]')?.dataset.kick;
  if (id) send('kick', { target: id });
});

// ---------- match options ----------
const MATCH_OPTIONS = [
  ['startMoney', 'Starting money', [[1200, '1200'], [1600, '1600'], [2000, '2000'], [2500, '2500']], 'din each player starts with'],
  ['maxPlayers', 'Players', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], 'seats in this room'],
  ['auctions', 'Auctions', [[true, 'On'], [false, 'Off (skip)']], 'Off: a street you don\'t buy stays with the bank'],
  ['freeParking', 'Kafana jackpot', [[true, 'On'], [false, 'Off']], 'taxes and fines pile up; land on Kafana to win them'],
  ['doubleGo', 'Land on START', [[true, String(RULES.goSalary * 2)], [false, String(RULES.goSalary)]], 'landing exactly on START pays double'],
  ['scene', 'Table &amp; scene', [['terrace', '🌿 Terrace'], ['kafana', '🏮 Kafana night'], ['winter', '❄️ Winter'], ['beach', '🌅 Sunset beach'], ['casino', '🎰 Casino'], ['splav', '🛶 River splav'], ['selo', '🏡 Village'], ['rooftop', '🌃 Rooftop']], 'where the game is played (everyone sees the same scene)'],
  ['botLevel', 'Computer players', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], 'how well the computer players play'],
  ['nomic', `Skupština <span class="tag-pill ok">${ic('star')} Recommended</span>`, [[true, 'On'], [false, 'Off']], 'players change the rules mid-game by voting on new laws'],
  ['gameLength', 'Game length', [[0, 'No limit'], [30, '30'], [60, '60 ⭐'], [90, '90']], 'in minutes; when time is up, the richest player wins'],
  ['speed', 'Game speed', [['normal', 'Normal'], ['fast', 'Fast']], 'Fast: quicker dice, walking, computer players, auctions and votes'],
  ['turnTimer', 'Turn timer', [[0, 'Off'], [30, '30s'], [60, '60s'], [90, '90s']], 'out of time: the game moves for you'],
];
const OPTION_GROUPS = [
  ['dice', 'Game', ['startMoney', 'maxPlayers', 'gameLength', 'speed', 'turnTimer']],
  ['house', 'House rules', ['auctions', 'freeParking', 'doubleGo']],
  ['scales', 'Skupština', ['nomic']],
  ['bot', 'Computer players', ['botLevel']],
  ['city', 'Table & scene', ['scene']],
];
// little pictures for the scene tiles: [background, table, rim]
const SCENE_ART = {
  terrace: ['linear-gradient(#8cc2ee 0 46%, #b99a76 46%)', 'radial-gradient(circle, #b8743f 0 60%, #8a5129 61%)'],
  kafana: ['radial-gradient(circle at 20% 18%, #fff4d8 0 3px, transparent 4px), linear-gradient(#0e1330 0 46%, #5a4836 46%)', 'repeating-linear-gradient(0deg, rgba(198,40,40,.6) 0 5px, transparent 5px 10px), repeating-linear-gradient(90deg, rgba(198,40,40,.6) 0 5px, #fbf7f0 5px 10px)'],
  winter: ['linear-gradient(#cdd9e3 0 46%, #eef2f5 46%)', 'radial-gradient(circle, #6a4026 0 60%, #3d2414 61%)'],
  beach: ['linear-gradient(#c46a8d, #f59f6a 28%, #ffd89c 42%, #4aa0c4 46%, #e6cfa3 62%)', 'radial-gradient(circle, #d8c6a8 0 60%, #a8957a 61%)'],
  casino: ['radial-gradient(circle at 15% 30%, #ffcf86 0 3px, transparent 5px), radial-gradient(circle at 85% 30%, #ffcf86 0 3px, transparent 5px), linear-gradient(#2a120f 0 46%, #6e1420 46%)', 'radial-gradient(circle, #1f6b45 0 60%, #4a1f14 61%)'],
  splav: ['radial-gradient(circle at 20% 40%, #ffe0a0 0 2px, transparent 3px), radial-gradient(circle at 70% 38%, #ffe0a0 0 2px, transparent 3px), linear-gradient(#3a3060, #f0906a 36%, #ffc890 44%, #2b4a66 46%)', 'radial-gradient(circle, #b8743f 0 60%, #8a6a48 61%)'],
  selo: ['linear-gradient(#9ccbf0 0 40%, #6f9a42 40% 46%, #7d9b62 46%)', 'radial-gradient(circle, #fbf8f1 0 40%, #b8282e 41% 45%, #fbf8f1 46% 60%, #e9e2d4 61%)'],
  rooftop: ['radial-gradient(circle at 20% 15%, #fff 0 1px, transparent 2px), radial-gradient(circle at 75% 25%, #fff 0 1px, transparent 2px), linear-gradient(#0b1028 0 30%, #26305a 30% 46%, #8d9096 46%)', 'radial-gradient(circle, #34373d 0 60%, #1f2125 61%)'],
};
const BOT_ART = { easy: ['faceEasy', 'Relaxed, makes mistakes'], normal: ['faceNormal', 'Sensible and fair'], hard: ['faceHard', 'Ruthless deal-maker'] };

function renderMatchOptions() {
  const host = state.hostId === me;
  $('opt-note').textContent = host ? '' : '(set by the host)';
  const byKey = Object.fromEntries(MATCH_OPTIONS.map((o) => [o[0], o]));
  const btn = (key, v, inner, cls = '') => {
    const tooFew = key === 'maxPlayers' && v < state.players.length;
    return `<button data-opt="${key}" data-val='${JSON.stringify(v)}' class="${cls} ${state.settings[key] === v ? 'on' : ''}" ${!host || tooFew ? 'disabled' : ''}>${inner}</button>`;
  };
  const row = (key) => {
    const [, label, opts, hint] = byKey[key];
    if (key === 'scene') {
      return `<div class="tiles scenes">${opts.map(([v, t]) => btn(key, v, `<span class="art" style="--bg:${SCENE_ART[v][0]};--tb:${SCENE_ART[v][1]}"><i></i></span><span class="tname">${t}</span>`, 'tile')).join('')}</div>`;
    }
    if (key === 'botLevel') {
      return `<div class="tiles bots">${opts.map(([v]) => btn(key, v, `<span class="face">${ic(BOT_ART[v][0])}</span><b>${v[0].toUpperCase() + v.slice(1)}</b><small>${BOT_ART[v][1]}</small>`, 'tile')).join('')}</div>`;
    }
    return `<div class="set-row"><div><div class="set-label">${label}</div><div class="hint" style="text-align:left">${hint}</div></div>
      <div class="seg">${opts.map(([v, t]) => btn(key, v, t)).join('')}</div></div>`;
  };
  $('match-options').innerHTML = OPTION_GROUPS.map(([icon, title, keys]) => `
    <div class="opt-group"><div class="opt-title"><span>${ic(icon)}</span>${title}</div>${keys.filter((k) => byKey[k]).map(row).join('')}</div>`).join('') +
    (host ? '<p class="hint" style="text-align:left">Changing an option asks everyone to press Ready again.</p>' : '');
}
$('match-options').addEventListener('click', (e) => {
  const b = e.target.closest('[data-opt]');
  if (!b || b.disabled) return;
  send('settings', { settings: { [b.dataset.opt]: JSON.parse(b.dataset.val) } });
});

// ---------- invite friends ----------
let qrFor = null;
function inviteLink() { return `${location.origin}/?room=${state.code}`; }
function renderInvite() {
  if (DEMO) { $('invite-section').hidden = true; return; }
  if ($('invite').dataset.room === state.code) { renderInviteFriends(); return; }
  $('invite').dataset.room = state.code;
  const link = inviteLink();
  const msg = `Play GAZDA with me! Room ${state.code}: ${link}`;
  const enc = encodeURIComponent(msg);
  $('invite').innerHTML = `
    <div class="invite-grid">
      <div class="qr" id="qr" aria-label="QR code for the invite link"></div>
      <div class="invite-main">
        <div class="row"><input id="invite-link" readonly value="${esc(link)}" aria-label="Invite link" /><button id="copy-link">Copy link</button></div>
        <div class="share">
          ${navigator.share ? '<button id="share-native">📤 Share…</button>' : ''}
          <a class="share-btn wa" href="https://wa.me/?text=${enc}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="share-btn vb" href="viber://forward?text=${enc}">Viber</a>
          <a class="share-btn tg" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(`Play GAZDA with me! Room ${state.code}`)}" target="_blank" rel="noopener">Telegram</a>
          <a class="share-btn" href="mailto:?subject=${encodeURIComponent('Come play GAZDA')}&body=${enc}">Email</a>
          <a class="share-btn" href="sms:?&body=${enc}">SMS</a>
        </div>
        <p class="hint" style="text-align:left">Or tell them the room code <b>${state.code}</b>.</p>
      </div>
    </div>
    <div id="invite-friends"></div>`;
  $('copy-link').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Invite link copied!'); } catch { $('invite-link').select(); toast('Select the link and copy it.'); }
  };
  if ($('share-native')) $('share-native').onclick = () => navigator.share({ title: 'GAZDA', text: `Play GAZDA with me! Room ${state.code}`, url: link }).catch(() => {});
  if (qrFor !== state.code) {
    qrFor = state.code;
    import('qrcode').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
      if ($('qr')) $('qr').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
    }).catch(() => { if ($('qr')) $('qr').hidden = true; });
  }
  renderInviteFriends();
}
function renderInviteFriends() {
  const box = $('invite-friends');
  if (!box || !friends) return;
  const online = friends.onlineFriends().filter((f) => !state.players.some((p) => p.name === f.name && f.room === state.code));
  box.innerHTML = `<div class="pick-title">Friends online</div>` + (online.length
    ? `<ul class="friend-list">${online.map((f) => `<li class="friend"><span class="presence ${f.status}"></span>
        <span class="grow"><b>${esc(f.name)}</b> <small>${f.status === 'game' ? 'playing a game' : f.status === 'lobby' ? 'in a lobby' : 'online'}</small></span>
        <button data-invite="${f.pub}">Invite</button></li>`).join('')}</ul>`
    : `<p class="hint" style="text-align:left">${friends.count() ? 'None of your friends are online right now.' : 'Add friends with the Friends button to invite them here in one tap.'}</p>`);
}
$('invite').addEventListener('click', (e) => {
  const pub = e.target.closest('[data-invite]')?.dataset.invite;
  if (pub) friends?.invite(pub);
});

// ---------- chat (lobby and in-game) ----------
let chatSeen = 0;
function chatHtml() {
  return (state.chat || []).map((c) => `<p translate="no"><b style="color:${ink(c.color)}">${esc(c.name)}</b> ${esc(c.text)}</p>`).join('') || '<p class="hint">No messages yet. Say hello!</p>';
}
function renderChat() {
  for (const id of ['chat-log', 'chat-log-2']) {
    const box = $(id);
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 20;
    box.innerHTML = chatHtml();
    if (atBottom) box.scrollTop = box.scrollHeight;
  }
  const last = state.chat?.at(-1)?.n || 0;
  const chatOpen = !$('tab-chat').hidden || state.status === 'lobby';
  if (chatOpen) chatSeen = last;
  const unread = (state.chat || []).filter((c) => c.n > chatSeen && c.pid !== me).length;
  $('chat-badge').textContent = unread || ''; $('chat-badge').hidden = !unread;
}
for (const [form, input] of [['chat-form', 'chat-in'], ['chat-form-2', 'chat-in-2']]) {
  $(form).addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $(input).value.trim();
    if (!text) return;
    send('chat', { text });
    $(input).value = '';
  });
}

// ---------- socket ----------
socket.on('connect', () => {
  const s = loadSession();
  if (s) rejoinWith(s);
});
socket.on('disconnect', () => { if (!document.hidden) toast('Connection lost — reconnecting…', 'error'); });

// Phones freeze a page that's in the background, and the connection can look alive while it's dead.
// Coming back to the page after a few seconds: reconnect for a fresh copy of the game.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (DEMO) return;
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!socket.connected) socket.connect();
  else if (hiddenAt && Date.now() - hiddenAt > 4000) { socket.disconnect(); socket.connect(); }
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => { if (e.persisted && !DEMO && !socket.connected) socket.connect(); });

// Balances shown in the player list follow the flying banknotes instead of jumping ahead of them.
const shownMoney = new Map();
let moneyHeld = false;
function bumpMoney(pid, delta) {
  if (!moneyHeld || !shownMoney.has(pid)) return;
  const from = shownMoney.get(pid), to = from + delta;
  shownMoney.set(pid, to);
  const el = document.querySelector(`#players .money[data-pid="${pid}"]`);
  if (!el) return;
  const row = el.closest('.pl');
  row.classList.remove('gain', 'loss'); void row.offsetWidth;
  row.classList.add(delta > 0 ? 'gain' : 'loss');
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 650);
    const v = Math.round(from + (to - from) * (1 - (1 - t) ** 3));
    el.textContent = din(v);
    el.classList.toggle('neg', v < 0);
    if (t < 1 && shownMoney.get(pid) === to) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

socket.on('state', ({ state: s, events }) => {
  const old = state;
  if (old && old.status === 'playing' && events.some((e) => e.type === 'money')) {
    if (!moneyHeld) for (const p of old.players) shownMoney.set(p.id, p.money);
    moneyHeld = true;
  }
  state = s;
  setSpeed(s.settings?.speed); // everyone in the room sees the same pace
  if (s.auction) auctionDeadline = performance.now() + s.auction.remainingMs;
  if (s.status === 'lobby') { renderLobby(); return; }

  $('lobby').hidden = true; $('game').hidden = false;
  applyTheme();
  if (!scene) {
    scene = new BoardScene($('view'), { scene: s.settings?.scene });
    scene.onTileClick = (i) => showDeed(i);
    scene.onLand = (e) => closeup.land(e.to, { dir: e.mode === 'back' ? -1 : 1, locked: e.mode === 'jump' && TILES[e.to].type === 'jail' });
    closeup.watch(scene);
    scene.onMoney = bumpMoney;
    scene.onCard = (c) => { if (!scene.following) showCard(c); }; // with the follow camera, the 3D card is framed instead
    scene.onDice = (e) => {
      if (settings.dice === 'off') toast(`${player(e.pid)?.name} rolled ${e.dice[0]} + ${e.dice[1]} = ${e.dice[0] + e.dice[1]}`);
      return diceOverlay.play(e.dice, player(e.pid), '', settings.dice);
    };
    // the camera only wanders off while somebody else is on turn and nothing here needs an answer
    scene.cinema.attention = () => !$('modal').hidden || !!(state.vote || state.auction || state.trade);
    scene.cinema.waiting = () => !scene.freeView && state.status === 'playing' && !pendingRender && state.turn?.playerId !== me &&
      !(player(me)?.money < 0) && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    applySettings();
    if (old?.status === 'lobby') scene.cinema.intro(); // a fresh start, not coming back to a running game
    window.__scene = scene; // handy for debugging in the browser console
  }
  for (const e of events) {
    if (e.type === 'buy' && e.pid !== me) { /* shown in log */ }
    if (e.type === 'trade') toast(e.from === me || e.to === me || !e.from ? 'Trade completed.' : `🤝 ${player(e.from)?.name} and ${player(e.to)?.name} made a trade.`);
    if (e.type === 'restart') { winnerShown = false; afterlife.reset(); closeModal(); setFree(false); scene.cinema.intro(); toast('New game started!'); }
    if (e.type === 'bankrupt') toast(`${player(e.pid)?.name} went bankrupt!`);
    if (e.type === 'clock') { sfx.gavel(e.mark === 'last' ? 3 : 1); toast(e.mark === 'last' ? 'Last round! The richest wins.' : '5 minutes left!'); }
    if (e.type === 'jackpot') toast(`☕ ${player(e.pid)?.name} won the Kafana jackpot: ${din(e.amount)}!`);
  }
  // Render parts that never wait for animations right away…
  turnDeadline = s.turnRemainingMs == null ? 0 : performance.now() + s.turnRemainingMs;
  setClock(s.status === 'playing' ? s.clock : null);
  renderPlayers(); renderSide(); renderChat(); renderAuction(); renderVote(); renderTradeBanner(); maybeShowIncomingTrade();
  // …and the action bar + card popups once dice and tokens have finished moving.
  $('actions').style.visibility = 'hidden';
  pendingRender = true;
  scene.update(s, events).then(() => {
    pendingRender = false;
    if (!scene.animating) moneyHeld = false;
    renderPlayers(); renderActions(); closeup.refresh();
    $('actions').style.visibility = 'visible';
    if (state.status === 'ended') showWinner();
    if (!myTurn()) freeArmed = true;
    else if (freeArmed && scene.freeView && !scene.animating) setFree(false, settings.autoCam); // your turn: the camera works as usual again
  });
});

socket.on('react', (r) => afterlife.show(r));
afterlife = createAfterlife({ getState: () => state, getMe: () => me, isOn: () => settings.reactions, send, esc, ink, pieceImg, redraw: () => renderActions() });
afterlife.place();

// ---------- HUD rendering ----------
function renderPlayers() {
  const host = state.hostId === me;
  const jackpot = state.settings?.freeParking ? `<div class="pot">${ic('coins')} Kafana jackpot: <b>${din(state.pot)}</b></div>` : '';
  const mini = $('game').classList.contains('pl-mini');
  // short window: two columns above the board instead of one beside it, so the board's corner stays in view
  $('game').classList.toggle('pl-compact', !phoneLandscape() && window.innerHeight <= 860 && state.players.length >= (window.innerHeight <= 800 ? 3 : 5));
  const toggle = `<button class="pl-toggle" data-pltoggle title="${mini ? 'Show names' : 'Make smaller'}" aria-label="${mini ? 'Show names' : 'Make smaller'}">${mini ? '»' : '«'}</button>`;
  $('players').innerHTML = toggle + clockHtml() + jackpot + state.players.map((p) => {
    const turn = state.turn?.playerId === p.id && state.status === 'playing';
    if (!moneyHeld || !shownMoney.has(p.id)) shownMoney.set(p.id, p.money);
    const shown = shownMoney.get(p.id);
    const badges = [p.inJail ? `<span>${ic('lock')} custody</span>` : '', p.jailCards ? `<span title="Release pass">${ic('card')}×${p.jailCards}</span>` : '', p.connected || p.away ? '' : `<span title="offline">${ic('offline')}</span>`].filter(Boolean).join(' ');
    // a small mark on the piece says what the hidden name and badges would (shrunken panel, phones)
    const mark = p.bankrupt ? '' : p.away ? ['bot', 'A computer plays for them until they come back'] : !p.connected ? ['offline', 'offline'] : p.inJail ? ['lock', 'custody'] : '';
    return `<div class="pl ${turn ? 'turn' : ''} ${p.bankrupt ? 'out' : ''}">
      <span class="pic" style="--pc:${p.color}">${pieceImg(p)}${mark ? `<span class="mark mark-${mark[0]}" role="img" title="${mark[1]}" aria-label="${mark[1]}">${ic(mark[0])}</span>` : ''}</span>
      <span class="name">${esc(p.name)} ${p.id === me ? '<span class="you">(you)</span>' : ''}${p.away ? `<small class="hint pl-away" title="A computer plays for them until they come back">${ic('bot')} playing for them</small>` : ''}</span>
      <span class="badges">${badges}</span>
      ${host && !p.connected && !p.bankrupt && p.id !== me ? `<button data-kick="${p.id}" title="Remove this offline player" aria-label="Remove this offline player">${ic('close')}</button>` : ''}
      <span class="money ${shown < 0 ? 'neg' : ''}" data-pid="${p.id}">${p.bankrupt ? '—' : din(shown)}</span>
    </div>`;
  }).join('');
  // the camera frames the board around this panel, so refit when its size changes
  const size = `${$('players').offsetWidth}x${$('players').offsetHeight}`;
  if (size !== renderPlayers.size) { renderPlayers.size = size; scene?.resize(); }
}
// Folding HUD panels: the money panel can shrink to pieces + money, and on wide screens the
// properties / log panel can fold away so the board gets the whole screen.
const HUD_KEY = 'gazda.hud';
const hud = (() => { try { return JSON.parse(localStorage.getItem(HUD_KEY)) || {}; } catch { return {}; } })();
const phoneLandscape = () => window.innerHeight <= 520 && window.innerWidth > window.innerHeight;
function applyHud() {
  const g = $('game');
  const miniPref = phoneLandscape() ? hud.miniLand : hud.mini;
  g.classList.toggle('pl-mini', miniPref ?? phoneLandscape()); // phones in landscape start small
  g.classList.toggle('side-collapsed', !!hud.sideCollapsed);
  $('btn-side').classList.toggle('on', window.innerWidth > 860 && !phoneLandscape() ? !hud.sideCollapsed : $('side').classList.contains('open'));
  if (state?.players) renderPlayers();
  scene?.resize();
}
function saveHud() { try { localStorage.setItem(HUD_KEY, JSON.stringify(hud)); } catch {} }
window.addEventListener('resize', () => { clearTimeout(applyHud.t); applyHud.t = setTimeout(applyHud, 80); });
applyHud();

$('players').addEventListener('click', async (e) => {
  if (e.target.closest('[data-pltoggle]')) {
    const mini = !$('game').classList.contains('pl-mini');
    if (phoneLandscape()) hud.miniLand = mini; else hud.mini = mini;
    saveHud(); applyHud(); return;
  }
  const id = e.target.closest('[data-kick]')?.dataset.kick;
  if (id && await askConfirm(`Remove ${player(id)?.name}? Their properties go back to the bank.`, 'Remove')) send('kick', { target: id });
});

function timerText() {
  if (!turnDeadline) return '';
  const s = Math.max(0, Math.ceil((turnDeadline - performance.now()) / 1000));
  return `<span class="timer-pill ${s <= 10 ? 'low' : ''}" id="turn-timer">${ic('clock')} <span>${s}s</span></span>`;
}
setInterval(() => {
  const el = document.getElementById('turn-timer');
  if (!el || !turnDeadline) return;
  const s = Math.max(0, Math.ceil((turnDeadline - performance.now()) / 1000));
  el.lastElementChild.textContent = `${s}s`;
  el.classList.toggle('low', s <= 10);
}, 250);

// The action panel is a pop-up: a small status pill while you wait, popping up with buttons when
// there is something to do. It floats over the table, so the board keeps the whole screen.
new MutationObserver(() => {
  const el = $('actions');
  const idle = !el.querySelector('button');
  if (el.classList.contains('idle') !== idle) {
    el.classList.toggle('idle', idle);
    if (!idle) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }
}).observe($('actions'), { childList: true, subtree: true });

function renderActions() {
  const el = $('actions');
  const p = mePlayer();
  if (!p) { el.innerHTML = ''; return; }
  if (state.status === 'ended') { el.innerHTML = `<div class="status">Game over.</div><button class="primary" data-act="results">${ic('sliders')} Results</button>`; return; }
  if (p.bankrupt) { el.innerHTML = afterlife.panelHtml(p); return; }
  const cur = player(state.turn.playerId);
  const t = state.turn;
  let html = '';
  const debt = p.money < 0 ? `<div class="warn">You owe ${din(-p.money)}. Sell buildings or mortgage property (right panel), or declare bankruptcy.</div>` : '';

  if (!myTurn()) {
    html = `<div class="status">Waiting for <b>${esc(cur.name)}</b>… ${timerText()}</div>${debt}`;
    if (p.money < 0) html += '<button class="danger" data-act="bankrupt">Declare bankruptcy</button>';
    el.innerHTML = html; return;
  }
  if (state.auction) { el.innerHTML = '<div class="status">Auction in progress…</div>'; return; }

  if (t.phase === 'move' && t.moveOptions) {
    // Movement laws: choose how to use the roll. Forward and backward moves are shown in two columns,
    // each destination as a little title card in its own colour.
    const [d1, d2] = t.rolled;
    const card = (o, k) => {
      const to = (p.pos + o.dir * o.steps + BOARD_SIZE) % BOARD_SIZE;
      const look = spaceLook(to);
      const what = landingNote(to, o.steps, o.dir);
      // moving forward past START pays the salary on the way
      if (o.dir > 0 && p.pos + o.steps > BOARD_SIZE) what.text += `${what.text ? ' · ' : ''}+${din(law('goSalary'))} at START`;
      const fwd = o.dir > 0;
      return `<button class="mv ${fwd ? 'fwd' : 'back'}" data-act="move" data-opt="${k}" data-to="${to}" title="${fwd ? 'Forward' : 'Backwards'} ${o.steps} to ${esc(TILES[to].name)}">
        <span class="mv-dir">${fwd ? '➜' : '➜'}</span>
        <span class="mv-steps"><b>${o.steps}</b><small>${o.single ? 'one die' : 'both dice'}</small></span>
        <span class="mv-dest" style="--band:${look.band}"><span class="mv-band">${look.icon}</span>
          <span class="mv-name" style="color:${look.ink}">${esc(TILES[to].name)}</span>
          <span class="mv-what ${what.cls}">${what.text}</span></span>
      </button>`;
    };
    const fwd = t.moveOptions.map((o, k) => [o, k]).filter(([o]) => o.dir > 0);
    const back = t.moveOptions.map((o, k) => [o, k]).filter(([o]) => o.dir < 0);
    html = `<div class="status">You rolled <span class="die-chip">${d1}</span> + <span class="die-chip">${d2}</span> — choose your move: ${timerText()}</div>
      <div class="move-cols ${back.length ? '' : 'single'}">
        <div class="move-col fwd"><div class="move-head"><span class="hd-arr">➜</span> Forward</div>${fwd.map(([o, k]) => card(o, k)).join('')}</div>
        ${back.length ? `<div class="move-col back"><div class="move-head"><span class="hd-arr">➜</span> Backwards</div>${back.map(([o, k]) => card(o, k)).join('')}</div>` : ''}
      </div>` +
      (law('shortMoveRent') && t.moveOptions.some((o) => o.single) ? `<div class="hint">${ic('scales')} Short-move rent: one-die moves still pay rent on where the full roll would have landed.</div>` : '');
    el.innerHTML = html; return;
  }
  if (t.phase === 'roll') {
    if (p.inJail) {
      html = `<div class="status">You're in custody (try ${p.jailTurns + 1} of ${law('jailTurns')}). Roll doubles to get out, or pay.</div>${debt}
        <button class="primary" data-act="roll" ${p.money < 0 ? 'disabled' : ''}>${ic('dice')} Roll for doubles</button>
        <button data-act="payBail" ${p.money < law('bail') ? 'disabled' : ''}>Pay ${din(law('bail'))}</button>
        ${p.jailCards ? `<button data-act="useCard">${ic('card')} Use card</button>` : ''}`;
    } else {
      html = `<div class="status">${t.again ? 'Doubles! <b>Roll again.</b>' : '<b>Your turn.</b> Roll the dice.'} ${timerText()}</div>${debt}
        <button class="primary big" style="width:auto" data-act="roll" ${p.money < 0 ? 'disabled' : ''}>${ic('dice')} Roll dice</button>
        ${canPropose() ? `<button data-act="laws">${ic('scales')} Propose a law</button>` : ''}`;
    }
  } else if (t.phase === 'buy') {
    const tile = TILES[t.pending];
    const price = priceOf(t.pending);
    html = `<div class="status"><b>${esc(tile.name)}</b> is for sale — ${din(price)} ${timerText()}</div>
      <button class="primary" data-act="buy" ${p.money < price ? 'disabled' : ''}>Buy for ${din(price)}</button>
      <button data-act="decline">${state.settings?.auctions === false ? 'Pass' : 'Send to auction'}</button>
      <button data-deed="${t.pending}">Details</button>
      ${p.money < price ? `<div class="warn">You need ${din(price - p.money)} more. Mortgage something first, or auction it.</div>` : ''}`;
  } else if (t.phase === 'done') {
    const auto = autoEndArmed();
    html = `<div class="status">${auto ? `<span id="auto-end-text">Ending your turn in ${autoEndSeconds()}…</span>` : 'Build, trade, or end your turn.'} ${timerText()}</div>${debt}
      <button class="primary" data-act="endTurn" ${p.money < 0 ? 'disabled' : ''}>End turn ${ic('next')}</button>
      ${auto ? `<button data-act="autoEndWait">${ic('wait')} Wait</button>` : ''}
      ${canPropose() ? `<button data-act="laws">${ic('scales')} Propose a law</button>` : ''}`;
  } else {
    html = '<div class="status">…</div>';
  }
  if (p.money < 0) html += '<button class="danger" data-act="bankrupt">Declare bankruptcy</button>';
  if (state.vote && state.turn?.playerId === me) html = `<div class="status">${ic('scales')} Waiting for everyone to vote on the new law…</div>`;
  el.innerHTML = html;
}

// ---------- auto end turn ----------
// When your move is done (and you owe nothing), the turn passes by itself after 3 seconds.
// It waits while a window is open or something is still animating; "Wait" keeps the turn for this time.
const AUTO_END_MS = 3000;
const autoEnd = { armed: false, at: 0, cancelled: false };
function myDonePhase() {
  const t = state?.turn, p = mePlayer();
  return !!(state?.status === 'playing' && t && t.playerId === me && t.phase === 'done' && p && p.money >= 0 && !p.bankrupt && !state.vote && !state.auction);
}
function autoEndArmed() {
  if (!settings.autoEnd || !myDonePhase()) { autoEnd.armed = false; autoEnd.cancelled = false; return false; }
  if (!autoEnd.armed) { autoEnd.armed = true; autoEnd.at = performance.now() + AUTO_END_MS; }
  return !autoEnd.cancelled;
}
const autoEndSeconds = () => Math.max(1, Math.ceil((autoEnd.at - performance.now()) / 1000));
setInterval(() => {
  // not your finished turn any more: forget this turn's countdown and any "Wait"
  if (!myDonePhase()) { autoEnd.armed = false; autoEnd.cancelled = false; return; }
  if (!autoEnd.armed || autoEnd.cancelled || !settings.autoEnd) return;
  const now = performance.now();
  // something else is going on: give the player time
  if (!$('modal').hidden || scene?.animating || $('side').classList.contains('open')) { autoEnd.at = Math.max(autoEnd.at, now + 1500); }
  const txt = $('auto-end-text');
  if (txt) txt.textContent = `Ending your turn in ${autoEndSeconds()}…`;
  if (now >= autoEnd.at) { autoEnd.armed = false; send('endTurn'); }
}, 250);

$('actions').addEventListener('mouseover', (e) => {
  const b = e.target.closest('.mv');
  if (b && b.dataset.to !== $('actions').dataset.hover) { $('actions').dataset.hover = b.dataset.to; scene?.flashTile(Number(b.dataset.to)); }
});
$('actions').addEventListener('mouseleave', () => { delete $('actions').dataset.hover; });
$('actions').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.deed) return showDeed(Number(b.dataset.deed));
  const act = b.dataset.act;
  if (act === 'autoEndWait') { autoEnd.cancelled = true; renderActions(); return; }
  if (!act) return;
  if (act === 'laws') return openLaws();
  if (act === 'results') return openEndScreen();
  if (act === 'move') return send('move', { option: Number(b.dataset.opt) });
  if (act === 'bankrupt' && !(await askConfirm('Declare bankruptcy? You will be out of the game.', 'Declare bankruptcy'))) return;
  b.disabled = true;
  await send(act);
  if (!pendingRender) renderActions();
});

function buildingsLabel(n) {
  if (!n) return '';
  return n === 5 ? `<span class="bld hotel">${ic('hotel')} hotel</span>` : `<span class="bld" role="img" aria-label="${n} ${n > 1 ? 'houses' : 'house'}">${ic('home').repeat(n)}</span>`;
}

function renderSide() {
  // Log
  const log = $('tab-log');
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
  log.innerHTML = state.log.map((l) => `<p>${esc(l)}</p>`).join('');
  if (atBottom) log.scrollTop = log.scrollHeight;

  // My properties
  const mine = state.owners.map((o, i) => (o === me ? i : -1)).filter((i) => i >= 0);
  const p = mePlayer();
  if (!mine.length) {
    $('tab-mine').innerHTML = `<p class="empty">You don't own anything yet.<br>Click any space on the board to see its details.</p>
      <p class="empty">Bank: ${state.housesLeft} houses · ${state.hotelsLeft} hotels left</p>`;
    return;
  }
  const canManage = state.status === 'playing' && p && !p.bankrupt;
  $('tab-mine').innerHTML = mine.map((i) => {
    const t = TILES[i];
    const color = t.type === 'property' ? GROUPS[t.group].color : '#555';
    const h = state.houses[i], m = state.mortgaged[i];
    const isProp = t.type === 'property';
    const full = isProp && GROUP_TILES[t.group].every((x) => state.owners[x] === me);
    const kind = isProp ? (full ? `full set ${ic('check')}` : `${GROUP_TILES[t.group].filter((x) => state.owners[x] === me).length}/${GROUP_TILES[t.group].length} of set`) : t.type;
    return `<div class="prop">
      <div class="top" data-deed="${i}">
        <span class="chip" style="background:${color}"></span>
        <span class="pname">${esc(t.name)}</span>
        ${m ? '<span class="mort">MORTGAGED</span>' : `<span>${buildingsLabel(h)}</span>`}
      </div>
      <div class="meta">${kind}</div>
      ${canManage ? `<div class="btns">
        ${isProp && (full || law('buildWithoutSet')) && !m && h < 5 ? `<button data-own="build" data-i="${i}">+ ${h === 4 ? 'Hotel' : 'House'} (${houseCost(t.group)})</button>` : ''}
        ${h ? `<button data-own="sell" data-i="${i}">Sell building (+${Math.round(houseCost(t.group) / 2)})</button>` : ''}
        ${!m && !h ? `<button data-own="mortgage" data-i="${i}">Mortgage (+${mortgageValue(i)})</button>` : ''}
        ${m ? `<button data-own="unmortgage" data-i="${i}">Unmortgage (−${unmortgageCost(i)})</button>` : ''}
      </div>` : ''}
    </div>`;
  }).join('') + `<p class="empty">Bank: ${state.housesLeft} houses · ${state.hotelsLeft} hotels left</p>`;
}

$('tab-mine').addEventListener('click', (e) => {
  const b = e.target.closest('[data-own]');
  if (b) { send(b.dataset.own, { tile: Number(b.dataset.i) }); return; }
  const d = e.target.closest('[data-deed]');
  if (d) showDeed(Number(d.dataset.deed));
});

document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    for (const t of ['mine', 'log', 'chat']) $(`tab-${t}`).hidden = b.dataset.tab !== t;
    if (b.dataset.tab === 'log') $('tab-log').scrollTop = $('tab-log').scrollHeight;
    if (b.dataset.tab === 'chat') { renderChat(); $('chat-log-2').scrollTop = $('chat-log-2').scrollHeight; }
  };
});
$('btn-side').onclick = () => {
  if (window.innerWidth > 860 && !phoneLandscape()) { hud.sideCollapsed = !hud.sideCollapsed; saveHud(); }
  else $('side').classList.toggle('open');
  applyHud();
};
// Free view: look around in peace until your next turn; a second tap goes back to the board view.
let freeArmed = false; // it ends when a turn of yours *begins*, so it can also be switched on during one
function setFree(on, home = true) {
  if (!scene) return;
  if (on) freeArmed = !myTurn();
  scene.setFreeView(on, home);
  const b = $('btn-view');
  b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  b.title = on ? 'Back to the board view' : 'Free view';
}
$('btn-view').onclick = () => {
  if (!scene) return;
  setFree(!scene.freeView);
  if (scene.freeView) toast(myTurn() ? 'Free view: the camera stays put until your next turn.' : 'Free view: the camera stays put until your turn.');
};
$('btn-sound').onclick = () => { settings.sound = !settings.sound; saveSettings(); };
applySettings();

// ---------- deed (tile details) ----------
function showDeed(i) {
  const t = TILES[i];
  scene?.flashTile(i);
  if (!OWNABLE.has(t.type)) {
    const info = {
      go: `Collect ${din(law('goSalary'))} every time you pass here.`,
      jail: 'If you are only passing by, nothing happens. In custody: roll doubles, pay bail, or use a card.',
      parking: 'Sit down, have a coffee. Nothing happens here.',
      gotojail: 'The police raid the party. Straight into custody, with no stop at START.',
      chance: 'Draw a Promaja card.',
      chest: 'Draw a Komšiluk card.',
      tax: `Pay ${din(Math.round((t.amount * law('taxPct')) / 100))} to the bank.`,
    }[t.type];
    openModal(`<h2>${esc(t.name)}</h2><p>${info}</p><div class="modal-actions"><button onclick="document.getElementById('modal').hidden=true">Close</button></div>`);
    return;
  }
  openModal(`${deedHtml(i)}
    <div class="modal-actions"><button id="deed-close">Close</button></div>`);
  $('deed-close').onclick = closeModal;
}
// The property card itself: also used by the trade windows
function deedHtml(i) {
  const t = TILES[i];
  const owner = player(state.owners[i]);
  let rows = '';
  if (t.type === 'property') {
    rows = `<tr><td>Rent</td><td>${din(rentNow(t.rent[0]))}</td></tr>
      <tr><td>Rent with full colour set</td><td>${din(rentNow(t.rent[0] * 2))}</td></tr>
      ${[1, 2, 3, 4].map((h) => `<tr><td>With ${h} house${h > 1 ? 's' : ''}</td><td>${din(rentNow(t.rent[h]))}</td></tr>`).join('')}
      <tr><td>With hotel</td><td>${din(rentNow(t.rent[5]))}</td></tr>
      <tr class="sep"><td>House / hotel cost</td><td>${din(houseCost(t.group))}</td></tr>`;
  } else if (t.type === 'station') {
    rows = law('stationFlat') ? `<tr><td>Rent (Affordable Transportation Act)</td><td>${din(rentNow(RULES.stationFlat))}</td></tr>`
      : RULES.stationRent.map((r, k) => `<tr><td>Owner has ${k + 1} station${k ? 's' : ''}</td><td>${din(rentNow(r))}</td></tr>`).join('');
  } else {
    rows = RULES.utilityDice.map((m, k) => `<tr><td>Owner has ${k + 1} ${k ? 'utilities' : 'utility'}</td><td>${m} × dice</td></tr>`).join('');
  }
  const band = t.type === 'property' ? GROUPS[t.group].color : '#2f4a63';
  return `<div class="deed">
      <div class="band" style="background:${band};color:${luma(rgbOf(band)) > 0.3 ? '#1d2b3a' : '#fff'}"><small>${t.type === 'property' ? 'OWNERSHIP PAPERS' : t.type.toUpperCase()}</small><b>${esc(t.name)}</b></div>
      <table>
        <tr><td>Price</td><td>${din(priceOf(i))}${priceOf(i) !== t.price ? ` <small class="hint">${ic('scales')} by law</small>` : ''}</td></tr>
        ${rows}
        ${law('rentPct') !== 100 ? `<tr><td colspan="2" class="hint">${ic('scales')} Rents are at ${law('rentPct')}% by law.</td></tr>` : ''}
        <tr class="sep"><td>Mortgage value</td><td>${din(mortgageValue(i))}</td></tr>
        <tr><td>Pay off mortgage</td><td>${din(unmortgageCost(i))}</td></tr>
      </table>
      <div class="owner">${owner ? `Owner: ${pdot(owner)} ${esc(owner.name)}${state.mortgaged[i] ? ' <span>(mortgaged)</span>' : ''}${state.houses[i] ? ` · ${buildingsLabel(state.houses[i])}` : ''}` : 'For sale at the bank'}</div>
    </div>`;
}

// ---------- Skupština: laws and votes ----------
const law = (k) => state?.laws?.[k] ?? startingLaws(state?.settings)[k];
const priceOf = (i) => Math.round((TILES[i].price * law('propertyPct')) / 100);
const houseCost = (group) => Math.round((GROUPS[group].house * law('buildPct')) / 100);
const rentNow = (n) => Math.round((n * law('rentPct')) / 100);
let voteDeadline = 0;

// How a space looks on a move button: colour band, icon, and readable name colour
function spaceLook(i) {
  const t = TILES[i];
  if (t.type === 'property') { const c = GROUPS[t.group].color; return { band: c, icon: '', ink: ink(c) }; }
  const map = {
    station: ['#2f4a63', t.icon || '🚆'], utility: ['#546e7a', t.icon || '⚡'], chance: ['#2c7f93', '🌀'], chest: ['#b5622a', '🏘️'],
    tax: ['#6d4c41', t.icon === 'heating' ? '♨️' : '🔧'], go: ['#c62828', '🏁'], jail: ['#e0a422', '🔒'], parking: ['#b8322f', '☕'], gotojail: ['#283593', '🚓'],
  };
  const [band, icon] = map[t.type] || ['#888', '•'];
  return { band, icon, ink: 'inherit' };
}
// Rent someone would pay on a space, following the current laws (same rules as the game engine)
function rentEstimate(i, dice) {
  const t = TILES[i], owner = state.owners[i];
  let r = 0;
  if (t.type === 'property') { const h = state.houses[i]; r = h > 0 ? t.rent[h] : t.rent[0] * (GROUP_TILES[t.group].every((x) => state.owners[x] === owner) ? 2 : 1); }
  else if (t.type === 'station') r = law('stationFlat') ? RULES.stationFlat : RULES.stationRent[TILES.filter((x, j) => x.type === 'station' && state.owners[j] === owner).length - 1];
  else if (t.type === 'utility') r = RULES.utilityDice[TILES.filter((x, j) => x.type === 'utility' && state.owners[j] === owner).length - 1] * dice;
  r = Math.round((r * law('rentPct')) / 100);
  return law('rentCap') ? Math.min(r, law('rentCap')) : r;
}
// What happens if you stop on a space
function landingNote(i, dice, dir = 1) {
  const t = TILES[i], ownerId = state.owners[i], owner = player(ownerId);
  if (OWNABLE.has(t.type)) {
    if (!ownerId) return { text: `for sale · ${din(priceOf(i))}`, cls: 'good' };
    if (ownerId === me) return { text: 'your property', cls: 'mine' };
    if (state.mortgaged[i]) return { text: `${esc(owner?.name || '')}'s · mortgaged, no rent`, cls: '' };
    return { text: `rent ${din(rentEstimate(i, dice))} to ${esc(owner?.name || '')}`, cls: 'bad' };
  }
  if (t.type === 'tax') return { text: `pay ${din(Math.round((t.amount * law('taxPct')) / 100))}`, cls: 'bad' };
  if (t.type === 'gotojail') return { text: law('jailOpen') ? 'taken into custody!' : 'nothing (custody abolished)', cls: law('jailOpen') ? 'bad' : '' };
  if (t.type === 'chance' || t.type === 'chest') return { text: 'draw a card', cls: '' };
  if (t.type === 'go') return dir > 0 ? { text: `collect ${din(law('goSalary') * (law('doubleGo') ? 2 : 1))}`, cls: 'good' } : { text: 'no salary going backwards', cls: '' };
  if (t.type === 'parking') return { text: law('freeParking') && state.pot ? `jackpot ${din(state.pot)}` : 'coffee break', cls: law('freeParking') && state.pot ? 'good' : '' };
  if (t.type === 'jail') return { text: law('visitFee') ? `passing-by fee ${din(law('visitFee'))}` : 'only passing by', cls: law('visitFee') ? 'bad' : '' };
  return { text: '', cls: '' };
}

// The small close-up card (landing on a space, or the mouse over it)
const closeup = createCloseup({
  parent: $('game'), panel: $('players'),
  html(i, landed) {
    const t = TILES[i], owner = player(state.owners[i]);
    let rows;
    if (owner) {
      const rent = t.type === 'utility' ? `${rentEstimate(i, 1)} × dice` : din(rentEstimate(i, 0));
      rows = `<div><span>Rent</span><b>${state.mortgaged[i] ? '—' : rent}</b></div>
        <div class="cu-owner"><i style="background:${owner.color}"></i><span translate="no">${esc(owner.name)}</span></div>
        ${state.mortgaged[i] ? '<div class="cu-mort">MORTGAGED</div>' : state.houses[i] ? `<div>${buildingsLabel(state.houses[i])}</div>` : ''}`;
    } else if (OWNABLE.has(t.type)) {
      rows = `<div><span>Price</span><b>${din(priceOf(i))}</b></div><div class="cu-sale">For sale</div>`;
    } else {
      const note = landed?.locked ? { text: 'taken into custody!', cls: 'bad' } : landingNote(i, 0, landed?.dir ?? 1);
      rows = `<div class="mv-note ${note.cls}">${note.text}</div>`;
    }
    return `<div class="cu-band" style="background:${spaceLook(i).band}"></div><div class="cu-body"><strong>${esc(t.name)}</strong>${rows}</div>`;
  },
});

function renderLawsButton() {
  const on = !!state?.settings?.nomic && state.status !== 'lobby';
  $('btn-laws').hidden = !on;
  $('btn-laws').querySelector('.req-badge').hidden = !(on && state.vote);
}

function canPropose() {
  const t = state.turn;
  return state.settings?.nomic && state.status === 'playing' && t?.playerId === me && !state.vote && !state.auction &&
    !t.proposed && (mePlayer()?.money ?? 0) >= 0 && !pendingRender;
}

function openLaws() {
  const start = startingLaws(state.settings);
  const can = canPropose();
  const t = state.turn;
  const why = !can && state.settings?.nomic ? (state.vote ? 'A vote is under way.' : t?.playerId !== me ? 'You can propose a law on your own turn.' : t?.proposed ? 'You already proposed a law this turn.' : state.auction ? 'Wait for the auction to finish.' : 'Get out of debt first.') : '';
  openModal(`<div class="laws"><h2>${ic('scales')} The laws of GAZDA</h2>
    <p class="hint" style="text-align:left"><span>Skupština: on your turn you may propose one change. Everyone votes; it passes with ${esc(lawText('votesNeeded', law('votesNeeded')).toLowerCase())} saying yes${law('lawBonus') ? `, and the proposer earns ${din(law('lawBonus'))}` : ''}.</span> ${can ? '<b>Pick a new value below to propose it.</b>' : `<span>${esc(why)}</span>`}</p>
    <div class="settings">${LAWS.map((l, k) => {
      const cur = l.act ? undefined : law(l.key), changed = !l.act && cur !== start[l.key];
      const head = k === 0 || LAWS[k - 1].group !== l.group ? `<h3 class="law-group">${esc(l.group)}</h3>` : '';
      return `${head}<div class="set-row ${changed ? 'changed' : ''}"><div><div class="set-label">${esc(l.name)}${changed ? ' <span class="tag-pill host">amended</span>' : ''}</div><div class="hint" style="text-align:left">${esc(l.desc)}</div></div>
        <div class="seg">${l.choices.map((v) => `<button data-law="${l.key}" data-val='${JSON.stringify(v)}' class="${cur === v ? 'on' : ''} ${l.act ? 'act' : ''}" ${can && cur !== v ? '' : 'disabled'}>${l.act ? `${ic('scroll')} ` : ''}${esc(lawText(l.key, v))}</button>`).join('')}</div>
      </div>`;
    }).join('')}</div>
    <h3 class="set-section">Law book</h3>
    ${state.lawLog?.length ? `<ol class="law-log">${state.lawLog.map((e) => `<li><b>${esc(LAW_BY_KEY[e.law].name)}</b>: ${e.act ? esc(lawText(e.law, e.to)) : `${esc(lawText(e.law, e.from))} → ${esc(lawText(e.law, e.to))}`} <small>proposed by ${esc(e.name || '?')}, passed ${e.yes}–${e.no}</small></li>`).join('')}</ol>` : '<p class="hint" style="text-align:left">No laws changed yet. The game still runs on the original rules.</p>'}
    <div class="modal-actions"><button class="primary" id="laws-close">Close</button></div></div>`);
  $('laws-close').onclick = closeModal;
  $('modal-body').querySelectorAll('[data-law]').forEach((b) => {
    b.onclick = async () => {
      if (b.disabled) return;
      const key = b.dataset.law, value = JSON.parse(b.dataset.val), l = LAW_BY_KEY[key];
      const q = l.act ? `Propose ${l.name}: ${lawText(key, value)}? It happens once if the vote passes.` : `Propose a new law — ${l.name}: ${lawText(key, law(key))} → ${lawText(key, value)}? Everyone will vote on it.`;
      if (!(await askConfirm(q, 'Propose'))) { openLaws(); return; }
      closeModal();
      send('propose', { law: key, value });
    };
  });
}
$('btn-laws').onclick = openLaws;

function renderVote() {
  const v = state?.vote, el = $('vote');
  renderLawsButton();
  if (!v) { el.hidden = true; voteDeadline = 0; return; }
  voteDeadline = performance.now() + v.remainingMs;
  const l = LAW_BY_KEY[v.law], author = player(v.pid), meP = mePlayer();
  const { yes, no } = v; // includes the people's vote
  const mine = meP?.bankrupt ? v.people.votes[me] : v.votes[me];
  const canVote = meP && mine === undefined;
  if (el.hidden && canVote) makeRoom();
  el.hidden = false;
  el.innerHTML = `<div class="hint">${ic('scales')} ${v.act ? 'ONE-TIME ACT PROPOSED' : 'NEW LAW PROPOSED'}</div>
    <div class="vote-who">${pdot(author)} ${esc(author?.name || '')} proposes:</div>
    <h3>${esc(l.name)}</h3>
    <div class="vote-change">${v.act ? `<b>${esc(lawText(v.law, v.to))}</b>` : `<span class="old">${esc(lawText(v.law, v.from))}</span> → <b>${esc(lawText(v.law, v.to))}</b>`}</div>
    <div class="hint">${esc(l.desc)}</div>
    <div class="vote-tally"><span class="yes">Yes ${yes}</span> · <span class="no">No ${no}</span> · needs ${v.needed} of ${v.voters}</div>
    ${afterlife.voteHtml(v)}
    <div class="timer"><div id="vote-bar"></div></div>
    ${canVote ? `<div class="row"><button class="primary" data-vote="yes">${ic('yes')} Vote yes</button><button data-vote="no">${ic('no')} Vote no</button></div>${state.players.some((q) => q.bot && !q.bankrupt && !(q.id in v.votes)) ? '<div class="hint">Computer players vote after you.</div>' : ''}`
      : `<div class="hint">${mine === undefined ? 'Waiting for votes…' : `You voted ${mine ? 'yes' : 'no'}. Waiting for the others…`}</div>`}`;
}
$('vote').addEventListener('click', (e) => {
  const b = e.target.closest('[data-vote]');
  if (b) send('vote', { yes: b.dataset.vote === 'yes' });
});
setInterval(() => {
  const bar = document.getElementById('vote-bar');
  if (bar && voteDeadline) bar.style.width = `${Math.max(0, ((voteDeadline - performance.now()) / (state?.vote?.totalMs || 30000)) * 100)}%`;
}, 200);

// ---------- cards ----------
let cardTimer = null;
function showCard(c) {
  const el = $('cardpop');
  el.className = c.deck;
  el.innerHTML = `<h3>${esc(c.title)}</h3><div class="who">${esc(player(c.pid)?.name || '')} drew:</div><p>${esc(c.text)}</p>`;
  el.hidden = false;
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => { el.hidden = true; }, 5000);
}
$('cardpop').onclick = () => { $('cardpop').hidden = true; };

// ---------- auction ----------
// what the auction looked like last time, to hear new bids and notice being outbid
let lastAuction = null, lastCall = 0;
function renderAuction() {
  const a = state.auction;
  const el = $('auction');
  if (!a) { el.hidden = true; el.innerHTML = ''; el.dataset.key = ''; lastAuction = null; lastCall = 0; return; } // cleared, so an old "Last call!" can never flash
  if (!lastAuction && mePlayer() && !mePlayer().bankrupt) makeRoom();
  if (lastAuction && lastAuction.tile === a.tile && a.bid > lastAuction.bid) {
    sfx.bid();
    lastCall = 0; // a new bid restarts "going once…"
    if (lastAuction.bidderId === me && a.bidderId !== me) { sfx.outbid(); toast(`You were outbid: ${din(a.bid)}`, 'error'); }
  }
  lastAuction = { tile: a.tile, bid: a.bid, bidderId: a.bidderId };
  const p = mePlayer();
  const t = TILES[a.tile];
  const leader = player(a.bidderId);
  const canBid = !!p && !p.bankrupt, mine = !!leader && leader.id === me, out = !!a.out?.includes(me);
  // The panel is built once per auction and then only its numbers change: rebuilding it on every bid
  // would swallow a press in progress and wipe an amount being typed.
  const key = `${a.tile}|${canBid}`;
  if (el.hidden || el.dataset.key !== key) {
    el.dataset.key = key;
    el.innerHTML = `
    <div class="hint">AUCTION</div>
    <h3 data-deed="${a.tile}" style="cursor:pointer">${esc(t.name)} <small class="hint">(list price ${din(priceOf(a.tile))})</small></h3>
    <div class="bid" id="au-bid"></div>
    <div id="au-leader"></div>
    <div class="timer"><div id="auction-bar"></div></div>
    <div id="auction-call" class="auction-call" aria-live="polite"></div>
    ${canBid ? `<div class="row au-quick">${RAISES.map((d) => `<button data-add="${d}"><b>+${d}</b><small></small></button>`).join('')}</div>
    <div class="row"><input id="bid-in" type="number" inputmode="numeric" placeholder="Your bid" aria-label="Your bid" style="width:120px" />
      <button class="primary" id="bid-go">Bid</button><button id="bid-pass" title="Finish sooner: the auction doesn't wait for you">I'm out</button></div>
    <div class="hint" id="au-hint"></div>` : ''}`;
  }
  el.hidden = false;
  const put = (id, html) => { const x = $(id); if (x && x._html !== html) { x._html = html; x.innerHTML = html; } };
  put('au-bid', din(a.bid));
  put('au-leader', leader ? `Highest bid: ${pdot(leader)} ${esc(leader.name)}${mine ? ' (you)' : ''}` : 'No bids yet');
  if (!canBid) return;
  for (const b of el.querySelectorAll('[data-add]')) {
    const v = a.bid + Number(b.dataset.add);
    b.disabled = mine || v > p.money;
    b.lastElementChild.textContent = String(v);
  }
  $('bid-in').min = a.bid + 1; $('bid-in').max = p.money;
  $('bid-pass').hidden = mine || out;
  put('au-hint', mine ? 'You have the highest bid.' : a.bid + 1 > p.money ? `You have ${din(p.money)}, not enough to go higher.`
    : out ? 'You are out. You can still bid if you change your mind.' : `You have ${din(p.money)}. The auction ends a few seconds after the last bid.`);
}
const RAISES = [1, 10, 50, 100];
// Auctions and votes run on a clock: a window left open (laws, a card, the menu) must not hide them
function makeRoom() { if (!$('modal').hidden && state.status === 'playing') closeModal(); }
$('auction').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (e.target.closest('[data-deed]')) return showDeed(Number(e.target.closest('[data-deed]').dataset.deed));
  if (!b) return;
  if (b.dataset.add) send('bid', { add: Number(b.dataset.add) });
  if (b.id === 'bid-pass') send('passBid');
  if (b.id === 'bid-go') {
    const v = Math.floor(Number($('bid-in').value));
    if (v > 0) { send('bid', { amount: v }); $('bid-in').value = ''; } else toast('Type your bid first.', 'error');
  }
});
$('auction').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'bid-in') $('bid-go').click(); });
setInterval(() => {
  const bar = $('auction-bar');
  if (!bar || !state?.auction) return;
  const left = Math.max(0, auctionDeadline - performance.now());
  bar.style.width = `${Math.min(100, (left / (state.auction.totalMs || 15000)) * 100)}%`;
  // the last three seconds: "going once… going twice… last call!" with a tick each second
  const secs = Math.ceil(left / 1000), call = $('auction-call');
  if (state.auction.bidderId && secs >= 1 && secs <= 3 && secs !== lastCall) {
    lastCall = secs;
    sfx.tick();
    if (call) { call.textContent = secs === 3 ? 'Going once…' : secs === 2 ? 'Going twice…' : 'Last call!'; call.classList.remove('pulse'); void call.offsetWidth; call.classList.add('pulse'); }
  } else if (secs > 3 && call && call.textContent) { call.textContent = ''; lastCall = 0; }
}, 200);

// ---------- trading ----------
function tradable(pid) {
  return state.owners.map((o, i) => (o === pid ? i : -1)).filter((i) => {
    if (i < 0) return false;
    const t = TILES[i];
    return !(t.type === 'property' && GROUP_TILES[t.group].some((x) => state.houses[x] > 0));
  });
}
const propLabel = (i) => `${esc(TILES[i].name)}${state.mortgaged[i] ? ' <span class="mort">(M)</span>' : ''}`;

$('btn-trade').onclick = () => {
  const p = mePlayer();
  if (!p || p.bankrupt || state.status !== 'playing') return toast('You cannot trade right now.', 'error');
  if (state.trade) return toast('A trade is already waiting for an answer.', 'error');
  const others = state.players.filter((q) => q.id !== me && !q.bankrupt);
  if (!others.length) return;
  openModal(`<h2>${ic('trade')} Propose a trade</h2>
    <label>Trade with <select id="tr-who">${others.map((q) => `<option value="${q.id}">${esc(q.name)}</option>`).join('')}</select></label>
    <div class="trade-grid" id="tr-grid"></div>
    <p class="hint">Properties with buildings in their colour set can't be traded until the buildings are sold.</p>
    <div class="modal-actions"><button id="tr-cancel">Cancel</button><button class="primary" id="tr-send">Send offer</button></div>`);
  const fill = () => {
    const other = player($('tr-who').value);
    const col = (pid, side, max) => `<div><h4>${side === 'give' ? 'You give' : `${esc(other.name)} gives`}</h4>
      ${tradable(pid).map((i) => `<div class="trade-pick"><label><input type="checkbox" data-side="${side}" value="${i}"> <span class="chip" style="background:${TILES[i].type === 'property' ? GROUPS[TILES[i].group].color : '#555'}"></span> <span>${propLabel(i)}</span></label>
        <button type="button" data-card="${i}" title="See the card" aria-label="See the card">${ic('deed')}</button></div>`).join('') || '<p class="hint">No tradable properties</p>'}
      <label class="moneyin">Money <input type="number" min="0" max="${Math.max(0, max)}" value="0" id="tr-${side}-money"></label></div>`;
    $('tr-grid').innerHTML = col(me, 'give', p.money) + col(other.id, 'get', other.money);
  };
  fill();
  $('tr-who').onchange = fill;
  $('tr-grid').onclick = (e) => {
    const b = e.target.closest('[data-card]');
    if (b) openDeck([{ items: [{ i: Number(b.dataset.card) }] }], undefined, 'Back to the trade');
  };
  $('tr-cancel').onclick = closeModal;
  $('tr-send').onclick = async () => {
    const pick = (side) => [...document.querySelectorAll(`[data-side="${side}"]:checked`)].map((c) => Number(c.value));
    const m = (side) => Math.max(0, Math.floor(Number($(`tr-${side}-money`).value) || 0));
    const res = await send('proposeTrade', { trade: {
      to: $('tr-who').value,
      give: { money: m('give'), props: pick('give') },
      get: { money: m('get'), props: pick('get') },
    } });
    if (!res.error) { closeModal(); toast('Offer sent.'); }
  };
};

// ---- property cards on top of a trade window (the window underneath keeps everything you chose)
let deckBack = null; // what had the focus before the cards opened
function closeDeck() {
  if ($('deck').hidden) return;
  $('deck').hidden = true; $('deck-body').innerHTML = '';
  if (deckBack?.isConnected) deckBack.focus({ preventScroll: true });
  deckBack = null;
}
// groups: [{ title, items: [{ i, note }] }]; `at` is the card that was tapped
function openDeck(groups, at, back) {
  deckBack = document.activeElement;
  const many = groups.reduce((n, g) => n + g.items.length, 0) > 1;
  $('deck-body').innerHTML = `<h2>${ic('deed')} ${many ? 'Property cards' : 'Property card'}</h2>
    <div class="deck-row ${many ? '' : 'one'}">${groups.filter((g) => g.items.length).map((g) => `<section>${g.title ? `<h4>${g.title}</h4>` : ''}
      <div class="deck-cards">${g.items.map(({ i, note }) => `<div class="deck-item" data-card-at="${i}">${deedHtml(i)}${note || ''}</div>`).join('')}</div></section>`).join('')}</div>
    <div class="modal-actions"><button class="primary" id="deck-back">${back}</button></div>`;
  $('deck').hidden = false;
  $('deck-back').onclick = closeDeck;
  $('deck-body').focus({ preventScroll: true });
  const el = many && at !== undefined && $('deck-body').querySelector(`[data-card-at="${at}"]`);
  if (el) { el.classList.add('picked'); el.scrollIntoView({ block: 'nearest', inline: 'center' }); }
}
$('deck').addEventListener('click', (e) => { if (e.target.id === 'deck') closeDeck(); });

// What a trade does to sets, seen by the player reading the offer
function tradeNote(tr, i, mine) {
  const t = TILES[i], taker = mine ? tr.to : tr.from;
  const after = (x) => (tr.give.props.includes(x) ? tr.to : tr.get.props.includes(x) ? tr.from : state.owners[x]);
  const same = t.type === 'property' ? GROUP_TILES[t.group] : TILES.map((x, j) => (x.type === t.type ? j : -1)).filter((j) => j >= 0);
  const n = same.filter((x) => after(x) === taker).length;
  const breaks = !mine && t.type === 'property' && same.every((x) => state.owners[x] === me);
  const [text, cls] = n === same.length ? (mine ? ['completes your set', 'good'] : ['completes their set', 'bad'])
    : breaks ? ['breaks your full set', 'bad']
      : [mine ? `you'd have ${n} of ${same.length}` : `they'd have ${n} of ${same.length}`, ''];
  return `<small class="offer-note ${cls}">${text}</small>`;
}
function describeSide(tr, side, mine) {
  const parts = side.props.map((i) => {
    const t = TILES[i];
    return `<li><button class="offer-prop" data-card="${i}">
      <span class="chip" style="background:${t.type === 'property' ? GROUPS[t.group].color : '#555'}"></span>
      <span class="offer-text"><b>${esc(t.name)}</b>${state.mortgaged[i] ? '<small class="offer-note bad">mortgaged</small>' : ''}${tradeNote(tr, i, mine)}</span>${ic('deed')}</button></li>`;
  });
  if (side.money) parts.unshift(`<li class="offer-money">${ic('coins')} <b>${din(side.money)}</b></li>`);
  return parts.length ? `<ul class="offer-list">${parts.join('')}</ul>` : '<p class="hint">nothing</p>';
}

function renderTradeBanner() {
  const tr = state.trade;
  const el = $('trade-banner');
  // an offer to you stays one tap away after you close its window to look at the board
  if (tr && tr.to === me) {
    el.hidden = false;
    el.innerHTML = `${ic('trade')} <span>${`Trade offer from ${esc(player(tr.from)?.name)}`}</span> <button class="primary" id="tr-view">View offer</button>`;
    $('tr-view').onclick = () => { shownTradeKey = null; maybeShowIncomingTrade(); };
    return;
  }
  if (!tr || tr.from !== me) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `Waiting for ${esc(player(tr.to)?.name)} to answer your trade… <button id="tr-withdraw">Withdraw</button>`;
  $('tr-withdraw').onclick = () => send('cancelTrade');
}

let shownTradeKey = null;
function maybeShowIncomingTrade() {
  const tr = state.trade;
  const key = tr ? JSON.stringify(tr) : null;
  if (!tr || tr.to !== me) {
    if (shownTradeKey && $('modal-body').querySelector('#tr-accept')) closeModal();
    shownTradeKey = null;
    return;
  }
  if (shownTradeKey === key) return;
  shownTradeKey = key;
  const from = player(tr.from);
  const anyProps = tr.give.props.length + tr.get.props.length > 0;
  openModal(`<h2>${ic('trade')} Trade offer from ${esc(from.name)}</h2>
    <div class="trade-grid offer">
      <div><h4>You get</h4>${describeSide(tr, tr.give, true)}</div>
      <div><h4>You give</h4>${describeSide(tr, tr.get, false)}</div>
    </div>
    ${anyProps ? '<p class="hint">Tap a property to see its card.</p>' : ''}
    <div class="modal-actions offer-actions"><button id="tr-board">See the board</button>${anyProps ? `<button id="tr-cards">${ic('deed')} View cards</button>` : ''}
      <button class="danger" id="tr-decline">Decline</button><button class="primary" id="tr-accept">Accept</button></div>`);
  const cards = (at) => openDeck([
    { title: 'You get', items: tr.give.props.map((i) => ({ i, note: tradeNote(tr, i, true) })) },
    { title: 'You give', items: tr.get.props.map((i) => ({ i, note: tradeNote(tr, i, false) })) },
  ], at, 'Back to the offer');
  $('modal-body').querySelectorAll('[data-card]').forEach((b) => { b.onclick = () => cards(Number(b.dataset.card)); });
  if (anyProps) $('tr-cards').onclick = () => cards();
  $('tr-board').onclick = closeModal;
  $('tr-accept').onclick = async () => { await send('respondTrade', { accept: true }); closeModal(); };
  $('tr-decline').onclick = async () => { await send('respondTrade', { accept: false }); closeModal(); };
}

// ---------- end of game ----------
const endHelpers = () => ({
  din, esc, ink, pieceImg, pieceUrl: (p) => tokenPreview(p.token, p.color), me,
  canRestart: state.hostId === me, hostName: player(state.hostId)?.name || '',
});
function showWinner() {
  if (winnerShown) { // already seen: only the buttons can change (hosting may have passed on)
    const foot = $('eg-foot'), html = endFootHtml(endHelpers());
    if (foot && foot.dataset.host !== String(state.hostId)) { foot.dataset.host = state.hostId; foot.innerHTML = html; }
    return;
  }
  winnerShown = true;
  $('cardpop').hidden = true;
  const w = player(state.winnerId);
  if (w) scene?.celebrateWinner(w.color);
  openEndScreen();
}
function openEndScreen() {
  openModal(endScreenHtml(state, endHelpers(), afterlife.winnerHtml()));
  $('eg-foot').dataset.host = state.hostId;
  $('modal-body').scrollTop = 0;
  drawWealthChart($('eg-chart'), state, endHelpers());
  $('eg-foot').onclick = (e) => {
    const act = e.target.closest('[data-eg]')?.dataset.eg;
    if (act === 'board') closeModal();
    if (act === 'again') send('restart'); // same players, pieces and options
    if (act === 'home') { clearSession(); if (DEMO) location.reload(); else location.href = '/'; }
  };
}

// ---------- menu ----------
function openMenu() {
  if (!state || state.status === 'lobby') return;
  const host = state.hostId === me;
  const hostName = player(state.hostId)?.name || 'the host';
  const tile = (id, icon, title, sub, extra = '') => `<button id="${id}" class="mtile ${extra}"><span class="mi">${ic(icon)}</span><b>${title}</b><small>${sub}</small></button>`;
  openModal(`<div class="menu-head"><span class="logo small">GAZDA</span><div class="tricolor"></div>
      <div class="menu-sub">Room <b>${esc(state.code)}</b> · ${state.players.filter((q) => !q.bankrupt).length} players${state.settings?.nomic ? ' · Skupština' : ''}</div></div>
    <button class="primary big menu-resume" id="m-resume">${ic('play')} Resume game</button>
    <div class="menu-grid">
      ${state.settings?.nomic ? tile('m-laws', 'scales', 'Laws', 'Propose and vote') : ''}
      ${tile('m-music', 'music', 'Music', music.playing ? `Playing: ${esc(music.track.name)}` : 'Lo-fi, ambient, kolo, trubači')}
      ${tile('m-settings', 'sliders', 'Settings', 'Sound, camera, graphics')}
      ${tile('m-help', 'book', 'How to play', 'All the rules')}
      ${tile('m-restart', 'restart', 'Restart', host ? 'Start a fresh game' : `Only ${esc(hostName)} can`, host ? '' : 'off')}
      ${host && state.status === 'playing' ? tile('m-end', 'skip', 'End game now', 'The richest player wins') : ''}
      ${tile('m-leave', 'door', 'Leave game', 'Back to the home page', 'danger')}
    </div>`);
  if (!host) $('m-restart').disabled = true;
  $('m-resume').onclick = closeModal;
  $('m-settings').onclick = openSettings;
  $('m-music').onclick = () => openMusic(true);
  if ($('m-laws')) $('m-laws').onclick = openLaws;
  $('m-help').onclick = openHelp;
  $('m-restart').onclick = async () => {
    if (await askConfirm(`Restart the game? Everyone goes back to START with ${state.settings.startMoney} din and all properties return to the bank.`, 'Restart')) send('restart');
  };
  if ($('m-end')) $('m-end').onclick = async () => {
    if (await askConfirm('End the game now for everyone? The richest player wins and you see the final results.', 'End game')) send('endGame');
  };
  $('m-leave').onclick = async () => {
    const p = mePlayer();
    const playing = state.status === 'playing' && p && !p.bankrupt;
    const msg = DEMO ? 'Leave this game and go back to the start screen?'
      : playing ? 'Leave the game? You will be declared bankrupt and your properties go back to the bank.' : 'Leave this game?';
    if (!(await askConfirm(msg, 'Leave'))) return;
    if (playing && !DEMO) await send('bankrupt');
    clearSession();
    if (DEMO) location.reload(); else location.href = '/';
  };
}

const SETTING_ROWS = [
  ['sound', 'Sound effects', [[true, 'On'], [false, 'Off']], 'Dice, money, stamps and other game sounds'],
  ['dice', 'Dice animation', [['full', 'Full'], ['quick', 'Quick'], ['off', 'Off']], 'Off shows the roll as a message'],
  ['quality', 'Graphics', [['high', 'High'], ['balanced', 'Balanced'], ['low', 'Low']], 'Lower it if the game feels slow'],
  ['follow', 'Follow camera', [[true, 'On'], [false, 'Off']], 'Zoom in on a moving piece, then return to your view'],
  ['autoCam', 'Camera auto-return', [[true, 'On'], [false, 'Off']], 'After you move the camera, it glides back to the board view 5 seconds later'],
  ['cinema', 'Cinematic camera', [[true, 'On'], [false, 'Off']], 'A sweep around the table at the start, and quiet shots of the scenery while others play'],
  ['daylight', 'Day to night', [[true, 'On'], [false, 'Off']], 'In daytime scenes the sun slowly sets as the game goes on'],
  ['life', 'City life', [[true, 'On'], [false, 'Off']], 'Cars, birds, boats, plus a blimp, planes and fireworks now and then'],
  ['reactions', 'Reactions', [[true, 'On'], [false, 'Off']], 'Emoji from the other players that float over the board'],
  ['autoEnd', 'Auto end turn', [[true, 'On'], [false, 'Off']], 'When your move is done, the turn passes after 3 seconds (tap Wait to build or trade first)'],
];
// Game rules the host can still change during a match
function matchRulesHtml() {
  if (state.settings?.nomic) {
    return `<h3 class="set-section">Match rules</h3><p class="hint" style="text-align:left">This game is played with the Skupština: rules change only by a vote. Open <b>${ic('scales')} Laws</b> on your turn to propose a change.</p>`;
  }
  const host = state.hostId === me;
  const on = state.settings?.auctions !== false;
  return `<h3 class="set-section">Match rules ${host ? '' : '<small>(set by the host)</small>'}</h3>
    <div class="settings">
      <div class="set-row"><div><div class="set-label">Auctions</div>
        <div class="hint" style="text-align:left">${on ? 'A street nobody buys goes up for auction.' : 'Skip auctions: a street you don\'t buy stays with the bank.'}</div></div>
        <div class="seg">${[[true, 'On'], [false, 'Off (skip)']].map(([v, t]) => `<button data-rule="auctions" data-val="${v}" class="${on === v ? 'on' : ''}" ${host ? '' : 'disabled'}>${t}</button>`).join('')}</div>
      </div>
    </div>`;
}
function openSettings() {
  openModal(`<h2>Settings</h2>
    <div class="settings">
      <div class="set-row"><div><div class="set-label">Language</div><div class="hint" style="text-align:left">English · Srpski · Српски</div></div>
        <div class="seg lang-pick" translate="no">${langButtons()}</div></div>
      ${fsSupported() ? `<div class="set-row"><div><div class="set-label">Full screen</div><div class="hint" style="text-align:left">Hide the browser bars. Shortcut: F</div></div>
        <div class="seg"><button data-fs="on" class="${fsActive() ? 'on' : ''}">On</button><button data-fs="off" class="${fsActive() ? '' : 'on'}">Off</button></div></div>` : ''}
      <div class="set-row"><div><div class="set-label">Sound effects volume</div><div class="hint" style="text-align:left">Dice, money, stamps, sirens…</div></div>
        <label class="vol">${ic('soundLow')} <input type="range" id="set-sfx" min="0" max="1" step="0.01" value="${settings.sfxVolume}" aria-label="Sound effects volume"> ${ic('sound')}</label></div>
      <div class="set-row"><div><div class="set-label">Music volume</div><div class="hint" style="text-align:left">Also in the music player</div></div>
        <label class="vol">${ic('soundLow')} <input type="range" id="set-music" min="0" max="1" step="0.01" value="${music.prefs.volume}" aria-label="Music volume"> ${ic('sound')}</label></div>
    ${SETTING_ROWS.map(([key, label, opts, hint]) => `
      <div class="set-row"><div><div class="set-label">${label}</div><div class="hint" style="text-align:left">${hint}</div></div>
        <div class="seg">${opts.map(([v, t]) => `<button data-key="${key}" data-val='${JSON.stringify(v)}' class="${settings[key] === v ? 'on' : ''}">${t}</button>`).join('')}</div>
      </div>`).join('')}
    </div>
    ${state && state.status === 'playing' ? matchRulesHtml() : ''}
    <div class="modal-actions"><button id="set-back">← Back</button><button class="primary" id="set-done">Done</button></div>`);
  $('modal-body').querySelectorAll('[data-rule]').forEach((b) => {
    b.onclick = async () => {
      if (b.disabled) return;
      const res = await send('settings', { settings: { [b.dataset.rule]: JSON.parse(b.dataset.val) } });
      if (!res?.error && !$('modal').hidden) openSettings();
    };
  });
  $('modal-body').querySelectorAll('[data-fs]').forEach((b) => {
    b.onclick = () => { if ((b.dataset.fs === 'on') !== fsActive()) toggleFullscreen(); };
  });
  $('modal-body').querySelectorAll('.seg button[data-key]').forEach((b) => {
    b.onclick = () => { settings[b.dataset.key] = JSON.parse(b.dataset.val); saveSettings(); openSettings(); };
  });
  $('set-sfx').oninput = (e) => { settings.sfxVolume = Number(e.target.value); saveSettings(); };
  $('set-sfx').onchange = () => sfx.cash(3); // a sample at the new level
  $('set-music').oninput = (e) => { music.setVolume(Number(e.target.value)); if (!music.playing && Number(e.target.value) > 0) music.play(); };
  $('set-back').onclick = openMenu;
  $('set-done').onclick = closeModal;
}

function openHelp() {
  if (isSerbian()) return openHelpSr();
  const nomic = !!state?.settings?.nomic;
  const on = (k) => law(k);
  const sec = (title, body, open = false) => `<details class="help-sec" ${open ? 'open' : ''}><summary>${title}</summary><div>${body}</div></details>`;
  openModal(`<div class="help-wrap"><h2>How to play</h2>
    <p class="hint" style="text-align:left">Become the <b>GAZDA</b> — the last player who isn't bankrupt${state?.settings?.gameLength ? ', or the richest one when time runs out' : ''}. Tap a section to open it.${nomic ? ' Numbers below follow the current laws of this game.' : ''}</p>
    ${sec(`${ic('goal')} The goal and a turn`, `<ol>
      <li>Everyone starts with <b>${din(state?.settings?.startMoney ?? RULES.startMoney)}</b>. Players take turns in the order shown top left.</li>
      <li>On your turn press <b>${ic('dice')} Roll dice</b>. Your piece walks clockwise from START by the total of both dice${on('moveBackward') || on('singleDie') ? ' — or, under the current laws, you choose how to move (see Skupština)' : ''}.</li>
      <li>Whatever space you land on takes effect: buy it, pay rent, draw a card, pay a tax…</li>
      <li>When everything is settled, press <b>End turn ${ic('next')}</b>. Before that you can build, mortgage or trade.</li>
      <li><b>Doubles</b> (both dice the same)${on('doublesAgain') ? ' let you roll again after your move' : ' give no extra roll under the current law'}${on('tripleJail') ? '. Three doubles in a row put you straight in custody' : ''}.</li>
      <li>Every time you pass START you collect <b>${din(on('goSalary'))}</b>${on('doubleGo') ? ', and landing exactly on START pays double' : ''}.</li></ol>`, true)}
    ${sec(`${ic('home')} Buying property`, `<ul>
      <li>Land on a street, station or utility nobody owns and you may <b>buy</b> it at the price on the board${on('propertyPct') !== 100 ? ` (prices are at ${on('propertyPct')}% by law)` : ''}.</li>
      <li>${on('auctions') ? 'If you don\'t buy it, it goes to <b>auction</b>: everyone (you too) can bid, and the auction ends a few seconds after the last bid. The highest bidder pays and gets it.' : 'If you don\'t buy it, you <b>Pass</b> and it stays with the bank (auctions are off).'}</li>
      <li>Owning every street of one colour is a <b>full set</b>: rent on those streets doubles, and you can start building.</li></ul>`)}
    ${sec(`${ic('coins')} Rent`, `<ul>
      <li>Land on someone else's property and you pay them rent. Mortgaged property charges no rent.</li>
      <li><b>Streets:</b> the base rent, doubled with a full set, and much higher with houses or a hotel. Tap any space on the board to see its property card with every rent.</li>
      <li><b>Stations:</b> ${on('stationFlat') ? `a flat ${RULES.stationFlat} din (Affordable Transportation Act)` : `${RULES.stationRent.slice(0, -1).join(', ')} or ${RULES.stationRent.at(-1)} din depending on how many stations the owner has`}.</li>
      <li><b>Utilities:</b> ${RULES.utilityDice.slice(0, -1).join(' ×, ')} × or ${RULES.utilityDice.at(-1)} × the dice total, with 1, 2 or 3 utilities.</li>
      ${on('rentPct') !== 100 ? `<li>${ic('scales')} All rents are at <b>${on('rentPct')}%</b> by law.</li>` : ''}${on('rentCap') ? `<li>${ic('scales')} Rent control: no rent above <b>${din(on('rentCap'))}</b>.</li>` : ''}${on('robinHood') ? `<li>${ic('scales')} Robin Hood rent: ${on('robinHood')}% of each rent goes to the poorest other player.</li>` : ''}</ul>`)}
    ${sec(`${ic('crane')} Houses, hotels and mortgages`, `<ul>
      <li>Open <b>${ic('deed')} → My properties</b> to build. ${on('buildWithoutSet') ? 'Under the Small Business Act you can build without a full set.' : 'You need the full colour set.'}</li>
      <li>Build <b>evenly</b>: a street can't get a second house before the others in the set have one. After 4 houses the 5th building is a <b>hotel</b>.</li>
      <li>The bank has only 32 houses and 12 hotels — when they run out, nobody can build.</li>
      <li>Selling a building gives back half its price.</li>
      <li><b>Mortgage</b> a property (with no buildings in its set) to borrow half its price from the bank. It charges no rent until you pay the mortgage off, plus 10%.</li></ul>`)}
    ${sec(`${ic('card')} Cards, taxes and corners`, `<ul>
      <li><b>Promaja</b> and <b>Komšiluk</b>: draw a card — money, a move, repairs, or a release pass you can keep.${on('cardPct') !== 100 ? ` Card money is at ${on('cardPct')}% by law.` : ''}</li>
      <li><b>Taxes</b>: pay the amount on the space${on('taxPct') !== 100 ? ` (taxes are at ${on('taxPct')}% by law)` : ''}.</li>
      <li><b>Kafana</b>: ${on('freeParking') ? 'the Kafana jackpot is on — taxes, fines and bail collect in a pot, and whoever lands here wins it' : 'nothing happens — just relax'}${on('tourism') ? `, plus a tourism grant of ${din(on('tourism'))}` : ''}.</li>
      <li><b>Racija</b> (a police raid) sends you straight into custody without passing START.</li></ul>`)}
    ${sec(`${ic('lock')} Pritvor (custody)`, on('jailOpen') ? `<ul>
      <li>In custody you can still collect rent${on('landlordJail') ? '' : ' — except that by current law, owners in custody collect nothing'}, build and trade.</li>
      <li>To get out: roll doubles, pay <b>${din(on('bail'))}</b> bail before rolling, or use a release pass.</li>
      <li>After <b>${on('jailTurns')}</b> failed tr${on('jailTurns') === 1 ? 'y' : 'ies'} you pay the bail and move.</li>
      <li>Landing on Pritvor while only passing by is harmless${on('visitFee') ? ` — except for a ${din(on('visitFee'))} passing-by fee by law` : ''}.</li></ul>` : `<p>${ic('scales')} Custody is abolished by law: nobody can be put in custody.</p>`)}
    ${sec(`${ic('trade')} Trading`, `<ul>
      <li>Press <b>${ic('trade')} Trade</b>, pick a player, and choose properties and money on both sides. They can accept or decline.</li>
      <li>When someone makes you an offer, tap a property or <b>View cards</b> to see its rents before you answer.</li>
      <li>Properties with buildings in their colour set can't be traded until the buildings are sold.</li></ul>`)}
    ${sec(`${ic('debt')} Debt and bankruptcy`, `<ul>
      <li>Payments always go through, so your money can go below zero. While you're in debt you can't roll: sell buildings or mortgage property to get back above zero.</li>
      <li>If you can't, <b>declare bankruptcy</b>. If you owed a player, they get everything you own; if you owed the bank, your properties go back to the bank.</li>
      <li>The last player left is the <b>GAZDA</b>.</li></ul>`)}
    ${sec(`${ic('clock')} Game length`, `<ul>
      <li>${state?.settings?.gameLength ? `This game lasts <b>${state.settings.gameLength} minutes</b>.` : 'This game has no time limit. In the lobby the host can set <b>Game length</b> to 30, 60 or 90 minutes.'} The time left is shown above the players' money, with a warning at 5 minutes. The clock stops while nobody is connected.</li>
      <li>When time is up you'll see <b>Last round!</b> The round is played to its end, so everyone has had the same number of turns. Then the <b>richest player wins</b>.</li>
      <li><b>Net worth</b> = your cash (a debt counts against you) + the printed price of your properties (half if mortgaged) + what your houses and hotels cost to build (a hotel counts as 5 houses).</li>
      <li>If two players are worth the same, the one with more cash wins, then the one with more properties, then the one earlier in turn order.</li>
      <li>The host can also stop at any moment: <b>Menu → End game now</b>. The richest player wins. If only computer players are left, the game ends by itself the same way.</li>
      <li>Every game ends with the final ranking, a chart of everyone's wealth and awards. The host can press <b>Play again</b> to restart with the same players and options.</li></ul>`)}
    ${sec(`${ic('medal')} Out, but not gone`, `<ul>
      <li>If you go bankrupt you can stay and watch, and <b>back one player</b> as the winner. You choose once, everybody sees it in the log, and there's no money in it: only bragging rights when the game ends.</li>
      <li>With the Skupština on, everyone who is out votes together. They are <b>the people</b>, and they count as one extra vote: whatever most of them chose. A tie, or no votes, adds nothing. When every other player has voted, the people have up to ${tempo(state?.settings?.speed).people / 1000} seconds left.</li>
      <li>Anyone can send a <b>quick reaction</b> with the 😀 button. It floats over the board for everybody. You can hide reactions in Settings.</li></ul>`)}
    ${sec(`${ic('scales')} Skupština`, `<ul>
      <li>${nomic ? 'This game is played with the <b>Skupština</b>.' : 'Turn on the <b>Skupština</b> (the assembly) in the lobby\'s Match options to play with it.'} On your turn you may propose one change to the laws (<b>${ic('scales')} Propose a law</b>), or a one-time act like the Liquidity Act.</li>
      <li>Everyone still playing votes Yes or No within ${tempo(state?.settings?.speed).vote / 1000} seconds; not voting counts as No. Computer players vote after the people. It passes with ${esc(lawText('votesNeeded', on('votesNeeded')).toLowerCase())} voting yes, and the proposer earns ${din(on('lawBonus'))}.</li>
      <li>Laws cover money (START salary, basic income, wealth tax…), property (prices, rent, Robin Hood rent, rent control…), movement (move backwards, move one die, casus belli, THE MILITARY…), custody and dice, and even how many votes a law needs.</li>
      <li>See every law, its current value and the law book in <b>${ic('scales')} Laws</b>.</li></ul>`)}
    ${sec(`${ic('camera')} Controls`, `<ul>
      <li><b>Drag</b> to turn the board, <b>scroll or pinch</b> to zoom, right-drag to pan. ${settings.autoCam ? 'After 5 seconds the camera glides back to the board view.' : ''} Tap <b>Free view</b> to look around undisturbed until your turn; tap it again for the board view.</li>
      <li><b>Tap any space</b> to see its property card. <b>Esc</b> opens the menu.</li>
      <li>${ic('sound')} sound effects, ${ic('music')} music, and everything else in <b>${ic('menu')} Menu → Settings</b>.</li></ul>`)}
    <div class="modal-actions"><button id="help-back">← Back</button><button class="primary" id="help-done">Got it</button></div></div>`);
  $('help-back').onclick = openMenu;
  $('help-done').onclick = closeModal;
}

// How to play, written in Serbian (Latin). The page translation only turns it into Cyrillic when needed.
function openHelpSr() {
  const nomic = !!state?.settings?.nomic;
  const on = (k) => law(k);
  const votes = { majority: 'više od polovine igrača', twothirds: 'dve trećine igrača', unanimous: 'svi igrači' }[on('votesNeeded')] || 'većina';
  const sec = (title, body, open = false) => `<details class="help-sec" ${open ? 'open' : ''}><summary>${title}</summary><div>${body}</div></details>`;
  openModal(`<div class="help-wrap" data-sr><h2>Kako se igra</h2>
    <p class="hint" style="text-align:left">Postani <b>GAZDA</b> — poslednji igrač koji nije bankrotirao${state?.settings?.gameLength ? ' ili najbogatiji kad istekne vreme' : ''}. Dodirni deo da ga otvoriš.${nomic ? ' Brojevi ispod prate trenutne zakone ove igre.' : ''}</p>
    ${sec(`${ic('goal')} Cilj i potez`, `<ol>
      <li>Svi počinju sa <b>${din(state?.settings?.startMoney ?? RULES.startMoney)}</b>. Igrači igraju redom kojim su prikazani gore levo.</li>
      <li>Na svom potezu pritisni <b>${ic('dice')} Baci kocke</b>. Tvoja figura ide u smeru kazaljke na satu od STARTA za zbir obe kocke${on('moveBackward') || on('singleDie') ? ' — ili, po trenutnim zakonima, sam biraš kako se krećeš (vidi Skupština)' : ''}.</li>
      <li>Polje na koje staneš deluje odmah: kupi ga, plati kiriju, izvuci kartu, plati porez…</li>
      <li>Kad je sve rešeno, pritisni <b>Završi potez ${ic('next')}</b>. Pre toga možeš da gradiš, staviš imanje pod hipoteku ili trguješ.</li>
      <li><b>Duple</b> (iste obe kocke)${on('doublesAgain') ? ' ti daju još jedno bacanje posle poteza' : ' po trenutnom zakonu ne daju dodatno bacanje'}${on('tripleJail') ? '. Tri duple zaredom te šalju pravo u pritvor' : ''}.</li>
      <li>Svaki put kad prođeš START dobijaš <b>${din(on('goSalary'))}</b>${on('doubleGo') ? ', a kad staneš tačno na START, dobijaš duplo' : ''}.</li></ol>`, true)}
    ${sec(`${ic('home')} Kupovina imanja`, `<ul>
      <li>Kad staneš na ulicu, stanicu ili preduzeće bez vlasnika, možeš da ga <b>kupiš</b> po ceni sa table${on('propertyPct') !== 100 ? ` (cene su na ${on('propertyPct')}% po zakonu)` : ''}.</li>
      <li>${on('auctions') ? 'Ako ga ne kupiš, ide na <b>aukciju</b>: svi (i ti) mogu da licitiraju, a aukcija se završava nekoliko sekundi posle poslednje ponude. Ko ponudi najviše, plaća i dobija imanje.' : 'Ako ga ne kupiš, pritisni <b>Preskoči</b> i ono ostaje banci (aukcije su isključene).'}</li>
      <li>Kad imaš sve ulice jedne boje, imaš <b>ceo komplet</b>: kirija na tim ulicama je duplo veća i možeš da gradiš.</li></ul>`)}
    ${sec(`${ic('coins')} Kirija`, `<ul>
      <li>Kad staneš na tuđe imanje, plaćaš vlasniku kiriju. Imanje pod hipotekom ne naplaćuje kiriju.</li>
      <li><b>Ulice:</b> osnovna kirija, duplo sa celim kompletom i mnogo više sa kućama ili hotelom. Dodirni bilo koje polje na tabli da vidiš vlasnički list sa svim kirijama.</li>
      <li><b>Stanice:</b> ${on('stationFlat') ? `fiksnih ${RULES.stationFlat} din (Zakon o pristupačnom prevozu)` : `${RULES.stationRent.slice(0, -1).join(', ')} ili ${RULES.stationRent.at(-1)} din, zavisno od toga koliko stanica vlasnik ima`}.</li>
      <li><b>Preduzeća:</b> ${RULES.utilityDice.slice(0, -1).join(' ×, ')} × ili ${RULES.utilityDice.at(-1)} × zbir kocki, sa 1, 2 ili 3 preduzeća.</li>
      ${on('rentPct') !== 100 ? `<li>${ic('scales')} Sve kirije su na <b>${on('rentPct')}%</b> po zakonu.</li>` : ''}${on('rentCap') ? `<li>${ic('scales')} Kontrola kirija: nijedna kirija nije veća od <b>${din(on('rentCap'))}</b>.</li>` : ''}${on('robinHood') ? `<li>${ic('scales')} Robin Hud kirija: ${on('robinHood')}% svake kirije ide najsiromašnijem drugom igraču.</li>` : ''}</ul>`)}
    ${sec(`${ic('crane')} Kuće, hoteli i hipoteke`, `<ul>
      <li>Otvori <b>${ic('deed')} → Moja imanja</b> da gradiš. ${on('buildWithoutSet') ? 'Po Zakonu o podsticaju malog biznisa možeš da gradiš i bez celog kompleta.' : 'Potreban ti je ceo komplet boje.'}</li>
      <li>Gradi <b>ravnomerno</b>: ulica ne može da dobije drugu kuću pre nego što je ostale u kompletu imaju. Posle 4 kuće, peta zgrada je <b>hotel</b>.</li>
      <li>Banka ima samo 32 kuće i 12 hotela — kad ih nestane, niko ne može da gradi.</li>
      <li>Prodaja zgrade vraća pola njene cene.</li>
      <li>Stavi imanje (bez zgrada u kompletu) <b>pod hipoteku</b> da od banke pozajmiš pola njegove cene. Ne naplaćuje kiriju dok ne otplatiš hipoteku, uz 10% kamate.</li></ul>`)}
    ${sec(`${ic('card')} Karte, porezi i ugaona polja`, `<ul>
      <li><b>Promaja</b> i <b>Komšiluk</b>: izvuci kartu — novac, pomeranje, popravke ili propusnicu za izlazak iz pritvora koju možeš da čuvaš.${on('cardPct') !== 100 ? ` Novac sa karata je ${on('cardPct')}% po zakonu.` : ''}</li>
      <li><b>Porezi</b>: plati iznos sa polja${on('taxPct') !== 100 ? ` (porezi su ${on('taxPct')}% po zakonu)` : ''}.</li>
      <li><b>Kafana</b>: ${on('freeParking') ? 'kafanski džekpot je uključen — porezi, kazne i kaucije se skupljaju u kasu, a ko stane ovde, osvaja je' : 'ništa se ne dešava — samo se opusti'}${on('tourism') ? `, uz turističku subvenciju od ${din(on('tourism'))}` : ''}.</li>
      <li><b>Racija</b> te šalje pravo u pritvor, bez prolaska kroz START.</li></ul>`)}
    ${sec(`${ic('lock')} Pritvor`, on('jailOpen') ? `<ul>
      <li>U pritvoru i dalje možeš da naplaćuješ kiriju${on('landlordJail') ? '' : ' — osim što po trenutnom zakonu vlasnici u pritvoru ne naplaćuju ništa'}, da gradiš i trguješ.</li>
      <li>Da izađeš: baci duple, plati kauciju od <b>${din(on('bail'))}</b> pre bacanja ili iskoristi propusnicu.</li>
      <li>Posle <b>${on('jailTurns')}</b> ${on('jailTurns') === 1 ? 'neuspešnog pokušaja' : 'neuspešna pokušaja'} plaćaš kauciju i ideš dalje.</li>
      <li>Pritvor je u prolazu bezopasno${on('visitFee') ? ` — osim takse za prolaz od ${din(on('visitFee'))} po zakonu` : ''}.</li></ul>` : `<p>${ic('scales')} Pritvor je ukinut zakonom: niko ne može da bude poslat u pritvor.</p>`)}
    ${sec(`${ic('trade')} Trgovina`, `<ul>
      <li>Pritisni <b>${ic('trade')} Razmena</b>, izaberi igrača i odaberi imanja i novac sa obe strane. Igrač može da prihvati ili odbije.</li>
      <li>Kad dobiješ ponudu, dodirni imanje ili <b>Vidi karte</b> da proveriš kirije pre odgovora.</li>
      <li>Imanja sa zgradama u kompletu ne mogu se menjati dok se zgrade ne prodaju.</li></ul>`)}
    ${sec(`${ic('debt')} Dug i bankrot`, `<ul>
      <li>Plaćanja uvek prolaze, pa novac može da ode ispod nule. Dok si u dugu, ne možeš da bacaš: prodaj zgrade ili stavi imanje pod hipoteku da se vratiš iznad nule.</li>
      <li>Ako ne možeš, <b>proglasi bankrot</b>. Ako si dugovao igraču, on dobija sve što imaš; ako si dugovao banci, imanja se vraćaju banci.</li>
      <li>Poslednji preostali igrač je <b>GAZDA</b>.</li></ul>`)}
    ${sec(`${ic('clock')} Trajanje partije`, `<ul>
      <li>${state?.settings?.gameLength ? `Ova partija traje <b>${state.settings.gameLength} minuta</b>.` : 'Ova partija nema vremensko ograničenje. Domaćin pre početka može da podesi <b>Trajanje partije</b> na 30, 60 ili 90 minuta.'} Preostalo vreme piše iznad novca igrača, a upozorenje stiže 5 minuta pre kraja. Sat stoji dok niko nije povezan.</li>
      <li>Kad vreme istekne, piše <b>Poslednja runda!</b> Runda se odigra do kraja, pa svi imaju isti broj poteza. Onda <b>pobeđuje najbogatiji igrač</b>.</li>
      <li><b>Ukupna vrednost</b> = tvoj novac (dug se oduzima) + cena tvojih imanja sa table (pola ako su pod hipotekom) + koliko je koštala gradnja kuća i hotela (hotel se računa kao 5 kuća).</li>
      <li>Ako dva igrača vrede isto, pobeđuje onaj sa više novca, zatim onaj sa više imanja, pa onaj koji ranije igra.</li>
      <li>Domaćin može i da prekine u svakom trenutku: <b>Meni → Završi igru</b>. Pobeđuje najbogatiji igrač. Ako ostanu samo kompjuteri, igra se sama završava na isti način.</li>
      <li>Svaka partija se završava konačnim poretkom, grafikonom bogatstva i nagradama. Domaćin može da pritisne <b>Igraj ponovo</b> za novu partiju sa istim igračima i podešavanjima.</li></ul>`)}
    ${sec(`${ic('medal')} Ispao si, ali nisi otišao`, `<ul>
      <li>Posle bankrota možeš da ostaneš i gledaš, i da <b>navijaš za jednog igrača</b>. Biraš samo jednom, svi to vide u dnevniku, a para nema: samo pravo da se hvališ na kraju igre.</li>
      <li>Kad je Skupština uključena, svi koji su ispali glasaju zajedno. Oni su <b>narod</b> i vrede kao jedan dodatni glas: onako kako je odlučila većina. Ako je nerešeno ili niko ne glasa, ne dodaje se ništa. Kad svi ostali glasaju, narod ima još najviše ${tempo(state?.settings?.speed).people / 1000} sekundi.</li>
      <li>Svako može da pošalje <b>brzu reakciju</b> dugmetom 😀. Ona prolebdi iznad table i svi je vide. Reakcije možeš da sakriješ u Podešavanjima.</li></ul>`)}
    ${sec(`${ic('scales')} Skupština`, `<ul>
      <li>${nomic ? 'U ovoj igri radi <b>Skupština</b>.' : 'Uključi <b>Skupštinu</b> u podešavanjima partije pre početka igre.'} Na svom potezu možeš predložiti jednu promenu zakona (<b>${ic('scales')} Predloži zakon</b>) ili jednokratni akt, kao što je Zakon o likvidnosti.</li>
      <li>Svi glasaju Za ili Protiv u roku od ${tempo(state?.settings?.speed).vote / 1000} sekundi; ko ne glasa, glasao je protiv. Kompjuterski igrači glasaju posle ljudi. Predlog prolazi kad za glasa ${votes}, a predlagač dobija ${din(on('lawBonus'))}.</li>
      <li>Zakoni pokrivaju novac (plata na STARTU, osnovni prihod, porez na bogatstvo…), imanja (cene, kirije, Robin Hud kirija, kontrola kirija…), kretanje (unazad, jednom kockom, casus belli, VOJSKA…), pritvor i kocke, pa čak i koliko glasova zakon treba.</li>
      <li>Sve zakone, njihove trenutne vrednosti i knjigu zakona vidiš u <b>${ic('scales')} Zakoni</b>.</li></ul>`)}
    ${sec(`${ic('camera')} Kontrole`, `<ul>
      <li><b>Prevuci</b> da okreneš tablu, <b>skroluj ili raširi prste</b> da zumiraš, desnim klikom prevuci da pomeriš pogled. ${settings.autoCam ? 'Posle 5 sekundi kamera se sama vrati na pogled na tablu.' : ''} Dodirni <b>Slobodan pogled</b> da razgledaš na miru dok ne dođeš na potez; dodirni ponovo za pogled na tablu.</li>
      <li><b>Dodirni bilo koje polje</b> da vidiš njegov vlasnički list. <b>Esc</b> otvara meni.</li>
      <li>${ic('sound')} zvučni efekti, ${ic('music')} muzika, jezik i sve ostalo su u <b>${ic('menu')} Meni → Podešavanja</b>.</li></ul>`)}
    <div class="modal-actions"><button id="help-back">← Nazad</button><button class="primary" id="help-done">Razumem</button></div></div>`);
  $('help-back').onclick = openMenu;
  $('help-done').onclick = closeModal;
}

$('btn-menu').onclick = openMenu;

// ---------- background music ----------
const music = new MusicPlayer();
window.__music = music; // handy for debugging
music.armAutoplay(); // starts after the first click or tap, as browsers require
let musicPanel = null; // { fromMenu, timer }
let lastTrack = music.prefs.track;
function musicButtons() {
  for (const id of ['btn-music', 'btn-music-lobby']) {
    const b = $(id); if (!b) continue;
    b.classList.toggle('playing', music.playing);
    b.title = music.playing ? `Music: ${music.track.name}` : 'Music (off)';
  }
}
music.onChange(() => {
  musicButtons();
  if (music.playing && music.prefs.track !== lastTrack && !musicPanel) toast(`🎵 ${music.track.name}`);
  lastTrack = music.prefs.track;
  if (musicPanel && !$('modal').hidden && $('music-panel')) renderMusic();
});
function openMusic(fromMenu = false) {
  musicPanel = { fromMenu };
  renderMusic();
  clearInterval(musicPanel.timer);
  musicPanel.timer = setInterval(() => {
    if ($('modal').hidden || !$('music-panel')) { clearInterval(musicPanel?.timer); musicPanel = null; return; }
    const bar = $('mu-progress'); if (bar) bar.style.width = `${(music.progress() * 100).toFixed(1)}%`;
  }, 250);
}
const MUSIC_ABOUT = { 'Lo-fi': 'calm beats', Ambient: 'quiet sounds', Kolo: 'Serbian dances', 'Trubači': 'brass bands' };
function renderMusic() {
  const cur = music.prefs.track, on = music.playing;
  openModal(`<div id="music-panel"><h2>${ic('music')} Music</h2>
    <div class="now-playing">
      <div class="np-art ${on ? 'on' : ''}"><span class="eq big"><i></i><i></i><i></i><i></i></span></div>
      <div class="np-text"><div class="np-name">${esc(music.track.name)}</div><div class="hint" style="text-align:left">${esc(music.track.style)} · ${on ? 'playing' : 'paused'}</div>
        <div class="np-bar"><div id="mu-progress" style="width:${(music.progress() * 100).toFixed(1)}%"></div></div></div>
    </div>
    <div class="mu-controls">
      <button id="mu-prev" title="Previous">${ic('prev')}</button>
      <button id="mu-play" class="primary" title="${on ? 'Pause' : 'Play'}">${on ? `${ic('pause')} Pause` : `${ic('play')} Play`}</button>
      <button id="mu-next" title="Next">${ic('skip')}</button>
      <button id="mu-shuffle" class="${music.prefs.shuffle ? 'on' : ''}" title="Shuffle">${ic('shuffle')} Shuffle</button>
    </div>
    <label class="mu-volume">${ic('soundLow')} <input type="range" id="mu-vol" min="0" max="1" step="0.01" value="${music.prefs.volume}" aria-label="Music volume"> ${ic('sound')}</label>
    <div class="mu-styles" role="group" aria-label="Styles">${KINDS.map((kind) => `<button data-kind="${esc(kind)}" class="${music.prefs.kinds[kind] ? 'on' : ''}" aria-pressed="${!!music.prefs.kinds[kind]}">${music.prefs.kinds[kind] ? ic('check') : ''}<b>${esc(kind)}</b><small>${MUSIC_ABOUT[kind]}</small></button>`).join('')}</div>
    <ol class="mu-list">${KINDS.map((kind) => { const kon = music.prefs.kinds[kind]; return `
      ${kon ? `<li class="mu-head">${esc(kind)}</li>` : ''}
      ${kon ? TRACKS.map((t, i) => (t.kind !== kind ? '' : `<li><button data-track="${i}" class="${i === cur ? 'cur' : ''}">
        <span class="mu-n">${i === cur && on ? '<span class="eq"><i></i><i></i><i></i></span>' : i + 1}</span>
        <span class="mu-t"><b>${esc(t.name)}</b><small>${esc(t.style)}</small></span>
        <span class="mu-d">${music.durationText(t)}</span></button></li>`)).join('') : ''}`; }).join('')}
    </ol>
    <p class="hint">Original music, played live by your browser. Only the styles you switch on are played.</p>
    <div class="modal-actions">${musicPanel?.fromMenu ? '<button id="mu-back">← Back</button>' : ''}<button class="primary" id="mu-close">Close</button></div></div>`);
  $('mu-play').onclick = () => music.toggle();
  $('mu-prev').onclick = () => music.prev();
  $('mu-next').onclick = () => music.next();
  $('mu-shuffle').onclick = () => music.setShuffle(!music.prefs.shuffle);
  $('mu-vol').oninput = (e) => music.setVolume(Number(e.target.value));
  $('modal-body').querySelectorAll('[data-track]').forEach((b) => { b.onclick = () => music.play(Number(b.dataset.track)); });
  $('modal-body').querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => {
    const { kind } = b.dataset;
    if (!music.setKind(kind, !music.prefs.kinds[kind])) toast('One style has to stay on. To stop the music, press Pause.');
    $('modal-body').querySelector(`[data-kind="${kind}"]`)?.focus({ preventScroll: true });
  }; });
  const list = $('modal-body').querySelector('.mu-list');
  if (musicPanel) { list.scrollTop = musicPanel.scroll || 0; list.onscroll = () => { if (musicPanel) musicPanel.scroll = list.scrollTop; }; }
  $('mu-close').onclick = closeModal;
  if ($('mu-back')) $('mu-back').onclick = openMenu;
}
$('btn-music').onclick = () => openMusic();

// ---------- full screen ----------
const fsSupported = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const fsActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
async function toggleFullscreen() {
  const root = document.documentElement;
  try {
    if (fsActive()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else await (root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' });
  } catch { toast('Full screen is not available here.', 'error'); }
}
function fsButtons() {
  const on = fsActive();
  for (const id of ['btn-fs', 'btn-fs-lobby']) {
    const b = $(id); if (!b) continue;
    b.hidden = !fsSupported();
    b.innerHTML = ic(on ? 'fullscreenExit' : 'fullscreen');
    b.title = on ? 'Exit full screen' : 'Full screen';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('on', on);
  }
  const row = $('modal-body')?.querySelector('[data-fs]')?.parentElement;
  if (row) row.querySelectorAll('[data-fs]').forEach((x) => x.classList.toggle('on', (x.dataset.fs === 'on') === on));
}
$('btn-fs').onclick = toggleFullscreen;
$('btn-fs-lobby').onclick = toggleFullscreen;
document.addEventListener('fullscreenchange', fsButtons);
document.addEventListener('webkitfullscreenchange', fsButtons);
// F toggles full screen (not while typing)
document.addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, textarea, select, [contenteditable]')) toggleFullscreen();
});
fsButtons();
$('btn-music-lobby').onclick = () => openMusic();
musicButtons();
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('game').hidden) return;
  if (!$('deck').hidden) closeDeck();
  else if ($('modal').hidden) openMenu(); else closeModal();
});
