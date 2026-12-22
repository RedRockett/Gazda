// Life after bankruptcy: backing a winner, the people's vote for every threshold, and quick reactions
// with their limits. Rules first, then a real server with socket.io clients. Run with: node test/afterlife.js
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { Game } from '../game/engine.js';
import { botStep } from '../game/bots.js';
import { tally, settled, reactError, REACTIONS } from '../game/afterlife.js';
import { REACTION_LIST } from '../public/afterlife.js';
import { votesRequired } from '../shared/laws.js';
import { loadTranslator, root } from './i18n-node.js';

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(30); } return false; }
const logged = (g, text) => g.log.some((l) => l.includes(text));
const NAMES = ['Ana', 'Boban', 'Ceca', 'Dule', 'Ema', 'Fica'];

// `out` = how many of the players (from the end) are bankrupt already
function game(n, out = 0, { rule = 'majority', peopleMs = 60, voteMs = 5000, bots = [] } = {}) {
  const g = new Game('T', () => {}, { peopleMs, voteMs });
  const ps = NAMES.slice(0, n).map((x) => g.addPlayer(x).player);
  g.handle(ps[0].id, { type: 'settings', settings: { nomic: true } });
  for (const p of ps) { p.ready = true; p.connected = true; }
  const e = g.handle(ps[0].id, { type: 'start' }); if (e) throw new Error(e);
  g.laws.votesNeeded = rule; g.laws.lawBonus = 0;
  for (const i of bots) ps[i].bot = true;
  for (const p of ps.slice(n - out)) g.handle(p.id, { type: 'bankrupt' });
  return { g, ps, propose: () => g.handle(ps[0].id, { type: 'propose', law: 'goSalary', value: 300 }) };
}
const vote = (g, p, yes) => g.handle(p.id, { type: 'vote', yes });

// ---------- the arithmetic, for every threshold ----------
const RULES3 = ['majority', 'twothirds', 'unanimous'];
const group = (n) => Array.from({ length: n }, (_, i) => ({ id: `a${i}` }));
const votes = (yes, n, tag = 'a') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${tag}${i}`, i < yes]));
let same = true, neverHurts = true, neverHelps = true, extra = true;
for (const rule of RULES3) for (let n = 1; n <= 6; n++) for (let y = 0; y <= n; y++) {
  const plain = y >= votesRequired(rule, n);
  const t = (py, pn) => tally(rule, group(n), votes(y, n), votes(py, py + pn, 'p'));
  if (t(0, 0).passed !== plain || t(1, 1).passed !== plain || t(2, 2).passed !== plain || t(1, 1).voters !== n) same = false;
  for (const [py, pn] of [[1, 0], [2, 1], [3, 0]]) { const r = t(py, pn); if (plain && !r.passed) neverHurts = false; if (r.voters !== n + 1 || r.yes !== y + 1 || r.needed !== votesRequired(rule, n + 1) || r.yes + r.no !== r.voters) extra = false; }
  for (const [py, pn] of [[0, 1], [1, 2], [0, 3]]) { const r = t(py, pn); if (!plain && r.passed) neverHelps = false; if (r.voters !== n + 1 || r.yes !== y) extra = false; }
}
ok(same, 'no votes or a tie among the people: exactly the old result (every rule, 1–6 players)');
ok(extra, 'a decided people\'s vote is exactly one extra voter, however many of them voted');
ok(neverHurts && neverHelps, 'their Yes never sinks a law and their No never saves one');
const passes = (rule, n, y, people) => tally(rule, group(n), votes(y, n), { p: people }).passed;
ok(tally('majority', group(2), votes(1, 2)).passed === false && passes('majority', 2, 1, true) && !passes('majority', 3, 2, false), 'more than half: a Yes breaks a 1–1 tie; a No turns 2–1 into 2–2');
ok(passes('twothirds', 2, 1, true) && !passes('twothirds', 3, 2, false) && passes('twothirds', 5, 4, false), 'two thirds: 1 of 2 + Yes passes; 2 of 3 + No fails; 4 of 5 + No still passes');
ok(!passes('unanimous', 3, 3, false) && passes('unanimous', 3, 3, true) && !passes('unanimous', 3, 2, true), 'everyone: a No from the people blocks, a Yes never replaces a missing vote');
ok(!settled('majority', group(2), votes(1, 2), {}, 1) && settled('majority', group(2), votes(1, 2), {}, 0) && settled('majority', group(3), votes(3, 3), {}, 2), 'a vote stays open only while the people could change it');

// ---------- in a game ----------
{
  const { g, ps, propose } = game(3, 0);
  propose(); vote(g, ps[1], false);
  ok(!!g.vote, 'nobody bankrupt: 1–1 with one vote missing stays open');
  vote(g, ps[2], true);
  ok(!g.vote && g.laws.goSalary === 300 && logged(g, 'Law passed (2–1)') && !logged(g, 'people'), 'nobody bankrupt: counted as before');
  g.dispose();
}
{
  const { g, ps, propose } = game(4, 2);
  propose();
  ok(g.publicState().vote.voters === 2 && g.publicState().vote.needed === 2, 'the count starts with the active players only');
  vote(g, ps[1], false);
  ok(!!g.vote, 'a tie among the active players waits for the people');
  vote(g, ps[2], true);
  ok(vote(g, ps[2], false) === 'You have already voted.', 'a bankrupt player votes once');
  const v = g.publicState().vote;
  ok(v && v.people.choice === 'yes' && v.voters === 3 && v.yes === 2 && !(ps[2].id in v.votes), 'their vote is shown apart from the others');
  vote(g, ps[3], true);
  ok(!g.vote && g.laws.goSalary === 300 && logged(g, 'Law passed (2–1)') && logged(g, 'The people are for it (2–0)'), 'two bankrupt votes count as one');
  g.dispose();
}
{
  const { g, ps, propose } = game(4, 2);
  propose(); vote(g, ps[2], true); vote(g, ps[3], false); vote(g, ps[1], false);
  ok(!g.vote && g.laws.goSalary !== 300 && logged(g, 'is a tie') && logged(g, '(1–1, needed 2)'), 'a tie among the people changes nothing');
  g.dispose();
}
{
  const { g, ps, propose } = game(4, 2, { peopleMs: 80 });
  propose(); const t0 = Date.now(); vote(g, ps[1], false);
  ok(g.publicState().vote.remainingMs <= 80, 'when only the people are left, the clock gets short');
  ok(await until(() => !g.vote, 1500) && Date.now() - t0 < 1000 && g.laws.goSalary !== 300, 'a bankrupt player who watches in silence doesn\'t hold up the game');
  g.dispose();
}
for (const [what, set] of [['computer', (p) => { p.bot = true; }], ['offline', (p) => { p.connected = false; }]]) {
  const { g, ps, propose } = game(4, 2);
  set(ps[2]); set(ps[3]); propose(); vote(g, ps[1], false);
  ok(!g.vote, `bankrupt ${what} players are not waited for at all`);
  g.dispose();
}
{
  const { g, ps, propose } = game(4, 1, { bots: [1, 2] });
  propose();
  for (let i = 0; i < 5 && g.vote && !g.vote.lastCall; i++) botStep(g);
  ok(await until(() => !g.vote, 1500), 'computer players vote and the round closes with a silent bankrupt player');
  g.dispose();
}
{
  const { g, ps, propose } = game(4, 1, { rule: 'unanimous' });
  propose(); vote(g, ps[1], true);
  g.handle(ps[2].id, { type: 'bankrupt' }); vote(g, ps[3], false);
  ok(g.vote && Object.keys(g.vote.people).length === 1 && vote(g, ps[2], true) === null && !g.vote && g.laws.goSalary === 300, 'going bankrupt during a vote moves you to the people, with a fresh vote');
  g.dispose();
}
{
  const { g, ps, propose } = game(5, 1);
  g.laws.sunlight = 50; propose(); vote(g, ps[4], true); vote(g, ps[1], true); vote(g, ps[2], true);
  ok(!g.vote && !logged(g, `sponsor ${ps[4].name}`) && logged(g, `sponsor ${ps[1].name}`), 'a bankrupt voter is never a paying sponsor');
  g.dispose();
}
{
  const { g, ps, propose } = game(4, 1);
  ok(vote(g, ps[3], true) === 'There is nothing to vote on.', 'no vote without a proposal');
  propose();
  g.handle(ps[3].id, { type: 'vote', yes: { evil: 1 } });
  ok(g.vote.people[ps[3].id] === false, 'rubbish instead of yes/no counts as No');
  g.dispose();
}

// ---------- backing a winner ----------
{
  const { g, ps } = game(4, 2);
  const [a, b, c, d] = ps, money = g.players.map((p) => p.money);
  const back = (p, target) => g.handle(p.id, { type: 'back', target });
  ok(back(a, b.id) === 'Only players who are out can back a winner.', 'only bankrupt players can back somebody');
  ok([c.id, d.id, 'nobody', '__proto__', null, undefined, 7, {}, [a.id]].every((t) => back(c, t) === 'Pick a player who is still in the game.'), 'the pick must be a player who is still in');
  ok(back(c, b.id) === null && c.backed === b.id && logged(g, 'Ceca is backing Boban to win.') && g.publicState().players[2].backed === b.id, 'backing is saved and shown in the log');
  ok(back(c, a.id) === 'You have already backed a player.', 'only once');
  back(d, a.id);
  ok(g.players.every((p, i) => p.money === money[i]), 'no money moves');
  g.handle(a.id, { type: 'bankrupt' });
  ok(g.status === 'ended' && g.winnerId === b.id && g.log.at(-1) === '🎖️ Called it! Backed the winner: Ceca.', 'the end of the game reveals who called it');
  ok(back(a, b.id) === 'The game is not running.', 'no backing after the end');
  g.handle(g.hostId, { type: 'restart' });
  ok(g.players.every((p) => !p.backed), 'a restart clears it');
  g.dispose();
}
{
  const { g, ps } = game(3, 1);
  g.handle(ps[2].id, { type: 'back', target: ps[0].id }); g.handle(ps[0].id, { type: 'bankrupt' });
  ok(logged(g, 'Nobody backed the winner'), 'the reveal also works when nobody was right');
  g.dispose();
}

// ---------- reactions ----------
{
  const p = {};
  ok(reactError(p, 'bravo', 0) === null && reactError(p, 'bravo', 999) && reactError(p, 'haha', 1000) === null, 'one reaction a second');
  let sent = 0; const q = {};
  for (let t = 0; t < 10000; t += 100) if (!reactError(q, 'kafa', t)) sent++;
  ok(sent === 5, 'at most five in ten seconds');
  ok(reactError(q, 'kafa', 10001) === null && q.reactions.length <= 5, 'and the list of times doesn\'t grow');
  ok(['', 'x', null, undefined, 3, {}, ['bravo'], 'constructor', '<b>'].every((r) => reactError({}, r) === 'Unknown reaction.'), 'only the fixed set');
  const { g, ps } = game(3, 1); const out = []; let flushed = 0;
  g.onReact = (r) => out.push(r); g.onFlush = () => flushed++;
  g.handle(ps[0].id, { type: 'react', r: 'vatra', pid: ps[1].id }); g.handle(ps[2].id, { type: 'react', r: 'jao' }); g.handle(ps[0].id, { type: 'react', r: 'vatra' });
  ok(JSON.stringify(out) === JSON.stringify([{ pid: ps[0].id, r: 'vatra' }, { pid: ps[2].id, r: 'jao' }]) && flushed === 0, 'everybody can react, always under their own name, without resending the game');
  const lobby = new Game('L'); const l = lobby.addPlayer('Ana').player;
  ok(!!lobby.handle(l.id, { type: 'react', r: 'bravo' }) && !!lobby.handle('ghost', { type: 'react', r: 'bravo' }), 'not in the lobby, and not from strangers');
  g.dispose(); lobby.dispose();
}
ok(JSON.stringify(REACTION_LIST.map((r) => r[0])) === JSON.stringify(REACTIONS), 'the page and the server know the same reactions');

// ---------- Serbian ----------
{
  const { tr } = await loadTranslator('sr');
  const src = fs.readFileSync(path.join(root, 'public/afterlife.js'), 'utf8');
  const phrases = ["You're out, but the show goes on!", "You're backing", 'Back a winner', 'Who will be the GAZDA?', 'You can back one player, once. No money, just bragging rights.', 'Not now', "The people's vote", 'one extra Yes', 'one extra No', 'a tie, no extra vote', 'nobody has voted yet', 'Everyone who is out decides together, as one extra vote.', 'Called it! Backed the winner:', 'Nobody backed the winner. What a surprise!', 'Send a reaction'];
  const missing = [...phrases.filter((s) => !src.replace(/\\'/g, "'").includes(s)), ...[...phrases, ...REACTION_LIST.map((r) => r[2]).filter((s) => !/^(Bravo|Haha)!$/.test(s)),
    'Reactions', '2 for, 1 against', '🎖️ Ceca is backing Boban to win.', '🎖️ Called it! Backed the winner: Ceca, Dule.', '🗣️ The people are for it (2–0).', '🗣️ The people are against it (0–2).', "🗣️ The people's vote is a tie, so it doesn't count.",
    'Unknown reaction.', 'Slow down a little.', 'Only players who are out can back a winner.', 'You have already backed a player.', 'Pick a player who is still in the game.'].filter((s) => tr(s) === s)];
  ok(!missing.length, `all new text is in Serbian${missing.length ? `: ${missing.join(' | ')}` : ''}`);
}

// ---------- a real server ----------
if (typeof WebSocket === 'undefined') console.log('SKIP  socket test needs Node 22 or newer');
else {
  const require = createRequire(import.meta.url);
  const { io } = require(path.join(path.dirname(require.resolve('socket.io/package.json')), 'client-dist/socket.io.js'));
  const PORT = process.env.TEST_PORT_2 || '3441';
  const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.once('data', r));
  const client = () => { const s = io(`http://127.0.0.1:${PORT}`, { transports: ['websocket'], forceNew: true, reconnection: false }); s.seen = []; s.on('state', (m) => { s.st = m.state; }); s.on('react', (r) => s.seen.push(r)); return s; };
  const ask = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
  try {
    const [a, b, c, stranger] = [client(), client(), client(), client()];
    const ra = await ask(a, 'create', { name: 'Ana' });
    const rb = await ask(b, 'join', { code: ra.code, name: 'Boban' }), rc = await ask(c, 'join', { code: ra.code, name: 'Ceca' });
    await ask(b, 'action', { type: 'ready', ready: true }); await ask(c, 'action', { type: 'ready', ready: true });
    ok(!(await ask(a, 'action', { type: 'start' })).error, 'server: three clients start a game');
    await ask(c, 'action', { type: 'bankrupt' });
    ok(!(await ask(c, 'action', { type: 'back', target: rb.you })).error && await until(() => a.st.players[2].backed === rb.you), 'server: a bankrupt player backs somebody and everyone sees it');
    ok(!(await ask(c, 'action', { type: 'react', r: 'opa' })).error && await until(() => [a, b, c].every((s) => s.seen.length === 1 && s.seen[0].pid === rc.you)) && !stranger.seen.length, 'server: a reaction reaches everyone in the room and nobody else');
    ok((await ask(c, 'action', { type: 'react', r: 'opa' })).error === 'Slow down a little.', 'server: too fast is refused');
    ok((await ask(b, 'action', { type: 'react', r: { toString: 'x' } })).error === 'Unknown reaction.' && !!(await ask(b, 'action', { type: 'back' })).error, 'server: rubbish is refused and the server is still there');
    for (const s of [a, b, c, stranger]) s.disconnect();
  } finally { srv.kill(); }
}

console.log(failures ? `\n${failures} FAILED` : '\nall after-losing checks passed');
process.exit(failures ? 1 : 0);
