// Disconnected players: a computer takes over after the grace period, hosting passes on, coming back
// returns control. Rules-engine checks first, then a real server with two socket.io clients.
// Run with: node test/away.js
import { spawn } from 'child_process';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { Game } from '../game/engine.js';
import { botStep } from '../game/bots.js';
import { TILES } from '../shared/board.js';

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(40); } return false; }
const logged = (g, text) => g.log.some((l) => l.includes(text));

function newGame({ start = true, settings = {} } = {}) {
  const g = new Game('TEST', () => {}, { awayMs: 40 });
  const ps = ['Ana', 'Boban', 'Ceca'].map((n) => g.addPlayer(n).player);
  g.handle(ps[0].id, { type: 'settings', settings: { turnTimer: 30, ...settings } });
  for (const p of ps) p.ready = true;
  if (start && g.handle(ps[0].id, { type: 'start' })) throw new Error('start failed');
  return { g, ps };
}

// 1. Grace period, takeover, return
{
  const { g, ps: [a, b] } = newGame();
  g.turn.idx = 1;
  g.setConnected(b, false);
  ok(!g.isAway(b) && !botStep(g), 'during the grace period nobody plays for them');
  await sleep(25); g.setConnected(b, true); g.setConnected(b, false); await sleep(25);
  ok(!g.isAway(b), 'a new disconnect restarts the grace period');
  await sleep(40);
  ok(g.isAway(b) && !b.bot && b.secret, 'after it a computer plays, but they stay a person with their own seat');
  ok(logged(g, '🤖 Boban is offline') && g.publicState().players[1].away === true, 'announced in the log and the player list');
  ok(g.turnDeadline === null, 'no turn timer while the computer plays');
  ok(botStep(g) && g.lastDiceAt > 0, 'the computer rolls for them');
  g.setConnected(b, true);
  ok(!g.isAway(b) && logged(g, 'Boban is back'), 'coming back returns control');
  ok(g.current() !== b || !botStep(g), 'the computer stops at once');
  ok(g.hostId === a.id, 'the host did not change');
  g.dispose();
}

// 2. Everything a missing player could block
{
  const { g, ps: [a, b, c] } = newGame();
  g.setConnected(b, false); await sleep(60);
  const street = TILES.findIndex((t) => t.type === 'property');
  g.turn.idx = 1; g.turn.phase = 'buy'; g.turn.pending = street;
  botStep(g);
  ok(g.owners[street] === b.id, 'buys a street they can easily afford');
  g.turn.phase = 'buy'; g.turn.pending = 39; b.money = 500;
  botStep(g);
  ok(g.owners[39] === null, 'passes on one that would leave them short');
  if (g.auction) { botStep(g); ok(g.auction.bidderId === null, 'does not bid for them'); g.finishAuction(); g.flush(); }
  ok(g.turn.phase === 'done' || g.turn.phase === 'roll', 'turn carries on after the auction');
  g.turn.phase = 'done'; g.turn.again = false; botStep(g);
  ok(g.current() !== b, 'ends the turn');
  g.turn.idx = 0; g.turn.phase = 'roll'; g.turn.proposed = false;
  ok(g.handle(a.id, { type: 'proposeTrade', trade: { to: b.id, give: { money: 1000, props: [] }, get: { money: 0, props: [street] } } }) === null, 'a trade is offered');
  botStep(g);
  ok(!g.trade && g.owners[street] === b.id, 'declines trades, however good');
  ok(g.handle(a.id, { type: 'propose', law: 'goSalary', value: 300 }) === null, 'a law is proposed');
  const vote = g.vote;
  ok(!botStep(g) && !(b.id in vote.votes), 'the stand-in lets the people who are here vote first');
  g.vote.endsAt = Date.now() + 3000; botStep(g);
  ok(b.id in vote.votes, 'votes on laws');
  if (g.vote) g.handle(c.id, { type: 'vote', yes: false });
  g.turn.idx = 1; g.turn.phase = 'move';
  g.turn.moveOptions = null; g.turn.phase = 'roll'; g.laws.moveBackward = true; g.laws.doublesAgain = false;
  botStep(g);
  if (g.turn.phase === 'move') { botStep(g); ok(g.turn.phase !== 'move', 'chooses a move'); }
  // debt that can be paid off
  for (const p of [a, b, c]) p.inJail = false;
  g.auction = null; g.vote = null; b.money = -10;
  for (let k = 0; k < 10 && b.money < 0 && !b.bankrupt; k++) botStep(g);
  ok(b.money >= 0 && !b.bankrupt, 'mortgages to get out of debt');
  b.money = -5000;
  for (let k = 0; k < 60 && !b.bankrupt; k++) botStep(g);
  ok(b.bankrupt && !g.isAway(b), 'goes bankrupt when nothing is left to sell');
  g.dispose();
}

// 3. Hosting
{
  const { g, ps: [a, b, c] } = newGame({ start: false });
  g.handle(a.id, { type: 'addBot' });
  g.setConnected(b, false); g.setConnected(a, false); await sleep(60);
  ok(g.hostId === c.id && logged(g, '👑 Ceca is now the host.'), 'lobby: hosting passes to a connected person');
  ok(!g.isAway(a) && !g.publicState().players[0].away, 'lobby: nobody plays for missing players');
  g.setConnected(c, false); await sleep(60);
  ok(g.hostId === c.id, 'nobody here: the host stays');
  g.setConnected(b, true);
  ok(g.hostId === b.id, 'the first person back becomes host');
  g.dispose();
}
{
  const { g, ps: [a, b, c] } = newGame();
  const idle = () => g.lastActivity;
  for (const p of [a, b, c]) g.setConnected(p, false);
  const before = idle(); await sleep(60);
  ok(idle() === before && !logged(g, '🤖'), 'empty room: quiet, and its clean-up clock keeps running');
  g.setConnected(c, true);
  ok(g.hostId === c.id && logged(g, '🤖 Ana') && logged(g, '🤖 Boban'), 'one person back: they host, the others are played by the computer');
  g.dispose();
}

// 4. Whole games with someone away: never stuck
{
  let bad = 0;
  for (let n = 0; n < 40; n++) {
    const { g, ps: [a, b, c] } = newGame();
    b.bot = c.bot = true; a.connected = false; a.gone = true;
    let idle = 0;
    for (let s = 0; s < 6000 && g.status === 'playing'; s++) {
      const before = `${g.turnSerial}${g.turn.phase}${g.lastDice}`;
      if (!botStep(g)) { if (g.auction) g.finishAuction(); else if (g.vote) g.resolveVote(); }
      idle = `${g.turnSerial}${g.turn.phase}${g.lastDice}` === before ? idle + 1 : 0;
      if (idle > 300) { bad++; break; }
    }
    g.dispose();
  }
  ok(!bad, `40 long games with a player away: ${bad} got stuck`);
}

// 5. Real server, two real clients (socket.io ships its browser client; Node 22+ has WebSocket)
if (typeof WebSocket === 'undefined') console.log('SKIP  socket test needs Node 22 or newer');
else {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const require = createRequire(import.meta.url);
  const { io } = require(path.join(path.dirname(require.resolve('socket.io/package.json')), 'client-dist/socket.io.js'));
  const PORT = process.env.TEST_PORT || '3321';
  const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT, AWAY_MS: '700' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.once('data', r));
  const client = () => { const s = io(`http://127.0.0.1:${PORT}`, { transports: ['websocket'], forceNew: true, reconnection: false }); s.on('state', (m) => { s.st = m.state; }); return s; };
  const ask = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
  try {
    let a = client(); const b = client();
    const ra = await ask(a, 'create', { name: 'Ana' });
    const rb = await ask(b, 'join', { code: ra.code, name: 'Boban' });
    await ask(b, 'action', { type: 'ready', ready: true });
    ok(!(await ask(a, 'action', { type: 'start' })).error, 'server: two clients start a game');
    a.disconnect();
    ok(await until(() => b.st?.players[0].away), 'server: the host drops out and a computer takes over');
    ok(b.st.hostId === rb.you, 'server: the other player is host now');
    ok(await until(() => b.st.turn.playerId === rb.you, 40000), "server: the missing player's turn gets played");
    a = client();
    const back = await ask(a, 'join', { code: ra.code, secret: ra.secret });
    ok(back.you === ra.you && await until(() => a.st && !a.st.players[0].away && a.st.players[0].connected), 'server: reconnecting gives the same seat and control back');
    ok(await until(() => b.st.log.some((l) => l === 'Ana is back and playing again.')), 'server: the return is announced');
    a.disconnect(); b.disconnect();
  } finally { srv.kill(); }
}

console.log(failures ? `\n${failures} FAILED` : '\nall away checks passed');
process.exit(failures ? 1 : 0);
