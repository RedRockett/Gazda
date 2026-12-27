// Auction outcomes in the rules engine: won at auction, nobody bids, auctions turned off, and the real timer.
// Run with: node test/auction.js
import { Game } from '../game/engine.js';
import { botTick } from '../game/bots.js';
import { TILES } from '../shared/board.js';

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

function newGame(settings = {}, opts = {}) {
  const events = [];
  const g = new Game('TEST', (state, ev) => events.push(...ev), opts);
  const names = ['Ana', 'Boban', 'Ceca'];
  const ps = names.map((n) => g.addPlayer(n).player);
  if (Object.keys(settings).length) g.handle(ps[0].id, { type: 'settings', settings });
  for (const p of ps) p.ready = true; // after the settings: changing an option asks everyone to be ready again
  const err = g.handle(ps[0].id, { type: 'start' });
  if (err) throw new Error('start failed: ' + err);
  g.flush(); events.length = 0;
  return { g, ps, events };
}
// put the current player in the "buy" phase on an unowned street
function forceBuyPhase(g) {
  const tile = TILES.findIndex((t, i) => t.type === 'property' && !g.owners[i]);
  g.turn.phase = 'buy'; g.turn.pending = tile;
  return tile;
}

// 1. Won at auction
{
  const { g, events } = newGame();
  const cur = g.current(), tile = forceBuyPhase(g);
  ok(g.handle(cur.id, { type: 'decline' }) === null, 'decline starts an auction');
  ok(!!g.auction && g.turn.phase === 'auction', 'auction is running, phase = auction');
  const [b1, b2] = g.players.filter((p) => p !== cur);
  ok(g.handle(b1.id, { type: 'bid', amount: 50 }) === null, `${b1.name} bids 50`);
  ok(g.handle(b2.id, { type: 'bid', amount: 80 }) === null, `${b2.name} bids 80`);
  ok(g.handle(b1.id, { type: 'bid', amount: 80 }) !== null, 'an equal bid is refused');
  const before = b2.money;
  g.finishAuction(); g.flush();
  ok(g.owners[tile] === b2.id, 'winner owns the street');
  ok(b2.money === before - 80, `winner paid 80 (${before} → ${b2.money})`);
  const buy = events.find((e) => e.type === 'buy');
  ok(buy && buy.auction === true && buy.amount === 80 && buy.pid === b2.id && buy.tile === tile, `event buy {auction:true, amount:80}: ${JSON.stringify(buy)}`);
  ok(!events.some((e) => e.type === 'unsold'), 'no unsold event');
  ok(g.auction === null, 'auction cleared');
  ok(['done', 'roll'].includes(g.turn.phase), `turn continues (phase ${g.turn.phase})`);
  ok(g.handle(cur.id, { type: g.turn.phase === 'done' ? 'endTurn' : 'roll' }) === null, 'current player can carry on');
  clearTimeout(g.auctionTimer);
}

// 2. Nobody bids
{
  const { g, events } = newGame();
  const cur = g.current(), tile = forceBuyPhase(g);
  g.handle(cur.id, { type: 'decline' });
  const money = g.players.map((p) => p.money);
  g.finishAuction(); g.flush();
  ok(g.owners[tile] === null, 'unsold street has no owner');
  const un = events.find((e) => e.type === 'unsold');
  ok(un && un.tile === tile, `event unsold: ${JSON.stringify(un)}`);
  ok(!events.some((e) => e.type === 'buy'), 'no buy event');
  ok(g.players.every((p, i) => p.money === money[i]), 'nobody paid anything');
  ok(['done', 'roll'].includes(g.turn.phase), `turn continues (phase ${g.turn.phase})`);
  ok(g.log.some((l) => /No bids/.test(l)), 'log says No bids');
}

// 3. Auctions turned off
{
  const { g, events } = newGame({ auctions: false });
  const cur = g.current(), tile = forceBuyPhase(g);
  ok(g.handle(cur.id, { type: 'decline' }) === null, 'pass with auctions off');
  g.flush();
  ok(!g.auction, 'no auction started');
  ok(g.owners[tile] === null, 'street stays with the bank');
  ok(!events.some((e) => e.type === 'unsold' || e.type === 'buy'), `no buy/unsold event (${events.map((e) => e.type).join(',') || 'none'})`);
  ok(['done', 'roll'].includes(g.turn.phase), `turn continues (phase ${g.turn.phase})`);
}

// 4. The real timer ends the auction and flushes (short auction)
await new Promise((resolve) => {
  const { g, events } = newGame({}, { auctionMs: 150, auctionExtendMs: 150 });
  const cur = g.current(), tile = forceBuyPhase(g);
  g.handle(cur.id, { type: 'decline' });
  const bidder = g.players.find((p) => p !== cur);
  g.handle(bidder.id, { type: 'bid', amount: 33 });
  setTimeout(() => {
    ok(g.auction === null, 'timer finished the auction');
    ok(g.owners[tile] === bidder.id, 'timer: bidder owns the street');
    const buy = events.find((e) => e.type === 'buy' && e.auction);
    ok(buy && buy.amount === 33, `timer: flushed buy event with amount 33: ${JSON.stringify(buy)}`);
    resolve();
  }, 600);
});
// 5. Timer with no bids flushes an unsold event
await new Promise((resolve) => {
  const { g, events } = newGame({}, { auctionMs: 120 });
  const cur = g.current(), tile = forceBuyPhase(g);
  g.handle(cur.id, { type: 'decline' });
  setTimeout(() => {
    ok(events.some((e) => e.type === 'unsold' && e.tile === tile), 'timer: flushed unsold event');
    ok(g.owners[tile] === null && g.auction === null, 'timer: no owner, auction cleared');
    resolve();
  }, 500);
});

// Raising with a button, and computer players that leave people time to press it
{
  const { g } = newGame(); forceBuyPhase(g); const cur = g.current(); g.handle(cur.id, { type: 'decline' });
  const [b1, b2] = g.players.filter((p) => p !== cur);
  g.handle(b1.id, { type: 'bid', amount: 60 });
  ok(g.handle(b2.id, { type: 'bid', add: 10 }) === null && g.auction.bid === 70 && g.auction.bidderId === b2.id, '+10 goes on top of the bid that stands when it arrives');
  ok([7, -5, 'x', null].every((add) => g.handle(b1.id, { type: 'bid', add }) !== null) && g.auction.bid === 70, 'other raises are refused');
  b1.money = 75; ok(g.handle(b1.id, { type: 'bid', add: 10 }) !== null && g.auction.bid === 70, 'and nobody can raise beyond their money');
  g.dispose();
}
{
  const g = new Game('T', () => {}, { auctionMs: 1e6, auctionExtendMs: 1e6 }); const a = g.addPlayer('Ana').player; a.connected = true;
  for (let k = 0; k < 3; k++) g.handle(a.id, { type: 'addBot' });
  a.ready = true; g.handle(a.id, { type: 'start' }); g.turn.idx = 0; forceBuyPhase(g); g.handle(a.id, { type: 'decline' });
  let now = Date.now() + 1e5, acts = []; g.animUntil = 0; g.botAt = 0; const from = now;
  for (; now < from + 9000 && g.auction; now += 50) { const was = g.auction.bid; botTick(g, now); if (g.auction && g.auction.bid !== was) acts.push(now); }
  const gaps = acts.map((x, i) => x - (i ? acts[i - 1] : from));
  ok(acts.length > 1 && Math.min(...gaps) >= 1300, `computer players leave at least ${Math.min(...gaps)} ms between bids while a person can bid`);
  g.handle(a.id, { type: 'passBid' }); acts = []; const f2 = now; for (; now < f2 + 5000 && g.auction; now += 50) { const was = JSON.stringify([g.auction.bid, g.auction.out]); botTick(g, now); if (g.auction && JSON.stringify([g.auction.bid, g.auction.out]) !== was) acts.push(now); }
  ok(acts.length < 2 || acts[1] - acts[0] < 1000, 'and hurry up once everybody else is out');
  g.dispose();
}

console.log(failures ? `\n${failures} FAILED` : '\nall auction checks passed');
process.exit(failures ? 1 : 0);
