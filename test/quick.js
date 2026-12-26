// Timed games ("Game length") and the end-of-game report: clock, last round, net worth, ties, awards, restart.
// Run with: node test/quick.js
import { Game } from '../game/engine.js';
import { netWorth, ranking, MatchStats } from '../game/report.js';
import { botStep } from '../game/bots.js';
import { TILES, GROUPS, RULES, mortgageValue } from '../shared/board.js';

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logged = (g, text) => g.log.some((l) => l.includes(text));

// minuteMs 10: a 30-minute game lasts 300 ms and warns after 250 ms
function newGame({ length = 30, minuteMs = 10, settings = {}, opts = {}, names = ['Ana', 'Boban', 'Ceca'] } = {}) {
  const events = [], states = [];
  const g = new Game('TEST', (s, e) => { states.push(s); events.push(...e); }, { minuteMs, awayMs: 40, ...opts });
  const ps = names.map((n) => g.addPlayer(n).player);
  g.handle(ps[0].id, { type: 'settings', settings: { gameLength: length, ...settings } });
  for (const p of ps) p.ready = true;
  const err = g.handle(ps[0].id, { type: 'start' });
  if (err) throw new Error(err);
  return { g, ps, events, states };
}
const expire = (g) => { g.clock.left = 0; g.clock.since = Date.now(); g.clock.tick(); };
const done = (g) => { g.turn.phase = 'done'; g.turn.again = false; return g.handle(g.current().id, { type: 'endTurn' }); };
const own = (g, p, ...tiles) => tiles.forEach((i) => { g.owners[i] = p.id; });

// 1. The option
{
  const g = new Game('TEST'), a = g.addPlayer('Ana').player, b = g.addPlayer('Boban').player;
  ok(g.settings.gameLength === 60, '60 minutes by default');
  ok(g.handle(a.id, { type: 'settings', settings: { gameLength: 45 } }) && g.settings.gameLength === 60, 'only the listed lengths are accepted');
  ok(g.handle(b.id, { type: 'settings', settings: { gameLength: 30 } }), 'only the host can set it');
  ok(g.handle(a.id, { type: 'settings', settings: { gameLength: 0 } }) === null, 'No limit can be chosen');
  b.ready = true; g.handle(a.id, { type: 'start' });
  ok(g.clock === null && g.publicState().clock === null, 'no clock without a limit');
  ok(g.handle(a.id, { type: 'settings', settings: { gameLength: 30 } }), 'it cannot change during a game');
  g.dispose();
}
// 2. Net worth
{
  const { g, ps: [a] } = newGame();
  own(g, a, 1, 3, 4); g.houses[1] = 5; g.houses[3] = 2; g.mortgaged[4] = true; a.money = -40;
  const want = -40 + TILES[1].price + TILES[3].price + (TILES[4].price - mortgageValue(4)) + 7 * GROUPS[TILES[1].group].house;
  ok(netWorth(a, g) === want, `cash, prices, half when mortgaged, buildings (${want})`);
  g.laws.propertyPct = 200; ok(netWorth(a, g) === want, 'price laws do not change it');
  const before = netWorth(a, g); a.money += mortgageValue(4); g.mortgaged[4] = false; // the same thing backwards
  ok(netWorth(a, g) === before + 2 * mortgageValue(4), 'an unmortgaged street counts in full');
  g.dispose();
}
// 3. Warning, last round, and the real timer
{
  const { g, ps: [a, b, c], events, states } = newGame();
  const s0 = states.at(-1);
  ok(s0.clock.running && s0.clock.remainingMs > 200 && !s0.clock.last, 'the clock runs from the start');
  ok(!('report' in s0), 'normal states carry no report');
  await sleep(275);
  ok(events.filter((e) => e.type === 'clock' && e.mark === 'warning').length === 1 && logged(g, '5 minutes left'), 'one warning when 5 minutes are left');
  await sleep(70);
  ok(events.filter((e) => e.mark === 'last').length === 1 && g.publicState().clock.last && logged(g, 'Last round!'), 'then "Last round!" once');
  ok(g.status === 'playing' && g.current() === a, 'the game goes on until the round is over');
  b.money = 9000; a.money = 2000;
  done(g); ok(g.status === 'playing' && g.current() === b, 'second player still gets a turn');
  g.handle(b.id, { type: 'proposeTrade', trade: { to: c.id, give: { props: [], money: 10, cards: 0 }, get: { props: [], money: 0, cards: 0 } } });
  if (!g.trade) g.trade = { from: b.id, to: c.id };
  done(g); ok(g.status === 'playing' && g.current() === c, 'so does the third');
  done(g);
  ok(g.status === 'ended' && g.winnerId === b.id, 'after the last turn the richest player wins');
  ok(g.trade === null, 'a pending trade is dropped');
  const r = states.at(-1).report;
  ok(r.reason === 'time' && r.ranking.map((x) => x.id).join() === [b.id, a.id, c.id].join(), 'the ranking follows net worth');
  ok(r.rounds === 1 && r.points.length === 2 && r.points[1][2] === r.ranking[0].worth, 'the chart ends at the final values');
  ok(g.handle(a.id, { type: 'roll' }) !== null, 'nothing can be played after the end');
}
// 4. Time runs out during an auction, a vote and a debt
{
  const { g, ps: [a, b, c] } = newGame({ settings: { auctions: true }, opts: { auctionMs: 60, auctionExtendMs: 30 } });
  done(g); done(g); // Ceca, the last of the round
  g.turn.phase = 'buy'; g.turn.pending = 35; c.pos = 35;
  g.handle(c.id, { type: 'decline' });
  expire(g);
  ok(g.auction && g.status === 'playing' && g.clock.last, 'auction: it carries on when time runs out');
  g.handle(b.id, { type: 'bid', amount: 10 });
  await sleep(110);
  ok(g.owners[35] === b.id && g.status === 'playing', 'the winner of the auction still gets the street');
  done(g);
  ok(g.status === 'ended' && g.winnerId === b.id, 'and it counts in the result');
  ok(g.report.awards.some((w) => w.key === 'bargain' && w.id === b.id && w.tile === 35 && w.n === 10), 'award: best auction bargain');
}
{
  const { g, ps: [a, b, c] } = newGame({ settings: { nomic: true } });
  done(g); done(g);
  g.handle(c.id, { type: 'propose', law: 'goSalary', value: 300 });
  ok(!!g.vote, 'a vote is open'); expire(g);
  ok(g.vote && done(g) !== null && g.status === 'playing', 'vote: the round cannot end before it is decided');
  g.handle(a.id, { type: 'vote', yes: true }); g.handle(b.id, { type: 'vote', yes: true }); if (g.vote) g.handle(c.id, { type: 'vote', yes: true });
  done(g);
  ok(g.status === 'ended' && g.vote === null, 'then the game ends');
  ok(g.report.awards.some((w) => w.key === 'lawmaker' && w.id === c.id && w.n === 1), 'award: lawmaker');
}
{
  const { g, ps: [a, b, c] } = newGame();
  done(g); done(g); c.money = -50; expire(g);
  ok(done(g) !== null && g.status === 'playing', 'debt: the player must settle it first');
  own(g, a, 4); a.money = -5;
  g.handle(c.id, { type: 'bankrupt' });
  ok(g.status === 'ended' && g.winnerId === b.id, 'going bankrupt as the last of the round also ends the game');
  ok(g.report.ranking.at(-1).id === c.id && g.report.ranking.at(-1).bankrupt, 'the bankrupt player is last');
  ok(g.report.ranking[1].worth === -5 + TILES[4].price, "another player's debt counts against them");
}
// 5. Ties
{
  const { g, ps: [a, b, c] } = newGame();
  a.money = 1500; own(g, b, 1); b.money = 1500 - TILES[1].price; c.money = 1500;
  ok(ranking(g).map((x) => x.id).join() === [a.id, c.id, b.id].join(), 'tie: more cash first, then turn order');
  own(g, c, 3); c.money = 1450;
  ok(netWorth(c, g) === 1450 + TILES[3].price && ranking(g)[0].id === c.id, 'higher net worth beats more cash');
  g.dispose();
}
{ // same worth and cash, different number of properties
  const { g, ps: [a, b] } = newGame({ names: ['Ana', 'Boban'] });
  const two = [];
  for (let i = 0; i < TILES.length && !two.length; i++) for (let j = i + 1; j < TILES.length && !two.length; j++) for (let k = 0; k < TILES.length; k++) {
    if (k !== i && k !== j && TILES[i].price && TILES[j].price && TILES[i].price + TILES[j].price === TILES[k].price) { two.push(i, j, k); break; }
  }
  own(g, b, two[0], two[1]); own(g, a, two[2]);
  ok(netWorth(a, g) === netWorth(b, g) && ranking(g)[0].id === b.id, 'same worth and cash: more properties wins');
  g.dispose();
}
// 6. The clock pauses while nobody is connected
{
  const { g, ps: [a, b, c] } = newGame({ minuteMs: 20 });
  await sleep(60);
  g.setConnected(a, false); g.setConnected(b, false);
  ok(g.clock.running, 'it runs while one person is here');
  g.setConnected(c, false);
  const left = g.clock.remaining();
  await sleep(90);
  ok(!g.clock.running && g.clock.remaining() === left && g.publicState().clock.running === false, 'nobody here: the clock stands still');
  g.reconnect(b); g.flush();
  await sleep(30);
  ok(g.clock.running && g.clock.remaining() < left, 'it goes on when someone returns');
  expire(g);
  ok(g.isAway(a) && g.current() === a, 'an away player is still in the round');
  const end = Date.now() + 5000;
  while (g.status === 'playing' && Date.now() < end) { if (g.current() === b) done(g); else if (!botStep(g)) await sleep(10); }
  ok(g.status === 'ended', 'the computer plays their last turn and the game ends');
}
// 7. Only one player left, before the clock runs out
{
  const { g, ps: [a, b, c], states } = newGame();
  const lose = (p) => { p.money = -10; p.creditor = null; g.handle(p.id, { type: 'bankrupt' }); };
  lose(b); ok(g.status === 'playing', 'two left: the game goes on');
  lose(c); ok(g.status === 'ended' && g.winnerId === a.id, 'one left: the game is over');
  const r = states.at(-1).report;
  ok(r.reason === 'last' && r.ranking.map((x) => x.id).join() === [a.id, c.id, b.id].join(), 'who went out last ranks higher');
  ok(!g.clock.running, 'the clock stops');
  await sleep(330); ok(!g.clock.last && !logged(g, 'Last round!'), 'and never rings afterwards');
  // 8. Play again
  ok(g.handle(b.id, { type: 'restart' }) !== null, 'only the host can play again');
  ok(g.handle(a.id, { type: 'restart' }) === null && g.status === 'playing', 'Play again starts a new game');
  const s = states.at(-1);
  ok(s.clock.running && s.clock.remainingMs > 250 && !s.clock.last && !('report' in s), 'with a full clock and no old report');
  ok(g.stats.points.length === 1 && g.stats.outOrder.length === 0 && s.players.every((p) => !p.bankrupt && p.money === RULES.startMoney), 'and fresh statistics');
  ok(s.settings.gameLength === 30 && s.players.length === 3, 'same players and settings');
  g.dispose();
}
{ // restarting in the last round
  const { g, ps: [a] } = newGame(); expire(g); g.handle(a.id, { type: 'restart' });
  ok(!g.clock.last && g.clock.running, 'restart in the last round resets the clock');
  for (let i = 0; i < 3; i++) done(g);
  ok(g.status === 'playing', 'and the first round does not end the game'); g.dispose();
}
// 9. Statistics stay small, and awards come from events
{
  const { g, ps: [a, b, c] } = newGame({ length: 0 });
  for (let i = 0; i < 1000; i++) g.stats.endRound();
  const r = g.stats.report('time', true);
  ok(r.points.length <= 81 && r.points[0][0] === 0 && r.points.at(-1)[0] === 1000, `1000 rounds fit in ${r.points.length} points`);
  ok(JSON.stringify(r).length < 6000, `the report stays small (${JSON.stringify(r).length} bytes)`);
  ok(r.points.every((p, i) => !i || p[0] > r.points[i - 1][0]), 'in order');
  g.stats = new MatchStats(g);
  g.cash(b.id, a.id, 120, 'rent', 1); g.emit({ type: 'dice', pid: b.id, dice: [3, 3] }); g.emit({ type: 'dice', pid: c.id, dice: [3, 4] });
  g.emit({ type: 'law', passed: false, pid: c.id }); c.inJail = true; g.stats.turnStarted(c);
  g.cash(b.id, 'bank', 100, 'tax', 4);
  const w = Object.fromEntries(g.stats.awards([a.id, b.id, c.id]).map((x) => [x.key, x]));
  ok(w.landlord?.id === a.id && w.landlord.n === 120 && w.lucky?.id === b.id && w.jail?.id === c.id && w.taxpayer?.id === b.id, 'landlord, luckiest roller, jail and taxpayer');
  ok(!w.lawmaker && !w.bargain, 'nothing is awarded for what did not happen');
  g.dispose();
}
// 10. Every person is out: the computers don't play on by themselves
const mixed = (settings = {}) => { // Ana, Boban + two computer players
  const states = [], g = new Game('MIX', (s) => states.push(s), { awayMs: 30, auctionMs: 60000 });
  const a = g.addPlayer('Ana').player, b = g.addPlayer('Boban').player;
  if (Object.keys(settings).length) g.handle(a.id, { type: 'settings', settings });
  g.handle(a.id, { type: 'addBot' }); g.handle(a.id, { type: 'addBot' }); b.ready = true;
  if (g.handle(a.id, { type: 'start' })) throw new Error('start failed');
  return { g, a, b, c: g.players[2], d: g.players[3], states };
};
{
  const { g, a, b, c, d, states } = mixed();
  a.money = -20; g.handle(a.id, { type: 'bankrupt' });
  ok(g.status === 'playing', 'one person out, one still in: the game goes on');
  d.money = 1600; own(g, c, 35);
  g.setConnected(b, false); await sleep(60);
  ok(g.isAway(b) && g.status === 'playing', 'an away person still counts as a person');
  g.handle(a.id, { type: 'kick', target: b.id });
  const s = states.at(-1);
  ok(s.status === 'ended' && s.report.reason === 'bots', 'removing the last person ends the game at once');
  ok(s.winnerId === c.id && s.report.ranking.map((x) => x.id).join() === [c.id, d.id, b.id, a.id].join(), 'the richest computer player wins by net worth');
  ok(s.report.awards && s.report.points.length >= 2 && !botStep(g), 'with the full report, and nobody plays on');
  ok(g.handle(g.hostId, { type: 'restart' }) === null && g.status === 'playing', 'Play again works from there');
  g.dispose();
}
{ // the last person goes out in the middle of the round and with an open auction
  const { g, a, b } = mixed();
  b.money = -5; g.handle(b.id, { type: 'bankrupt' });
  g.turn.phase = 'buy'; g.turn.pending = 35; g.handle(a.id, { type: 'decline' });
  ok(!!g.auction, 'an auction is open'); a.money = -5; g.handle(a.id, { type: 'bankrupt' });
  ok(g.status === 'ended' && g.auction === null, 'going out during an auction ends the game too');
}
// 11. The host ends the game
{
  const { g, a, b, c, states } = mixed();
  ok(g.handle(b.id, { type: 'endGame' }) && g.status === 'playing', 'only the host can end the game');
  c.money = 5000; g.turn.phase = 'buy'; g.turn.pending = 35; g.handle(a.id, { type: 'decline' });
  ok(g.auction && g.handle(a.id, { type: 'endGame' }) === null, 'the host ends it during an auction');
  const s = states.at(-1);
  ok(s.status === 'ended' && !s.auction && s.winnerId === c.id && s.report.reason === 'host', 'the richest player wins');
  ok(g.handle(a.id, { type: 'endGame' }) !== null, 'it cannot be ended twice');
}
{
  const { g, a, b } = mixed();
  g.handle(a.id, { type: 'propose', law: 'goSalary', value: 300 }); const open = !!g.vote;
  g.handle(a.id, { type: 'endGame' });
  ok(open && g.status === 'ended' && !g.vote, 'during a vote');
}
{
  const { g, a, b } = mixed();
  a.money = -300; g.handle(a.id, { type: 'endGame' });
  ok(g.status === 'ended' && g.report.ranking.at(-1).id === a.id && g.report.ranking.at(-1).worth === -300, 'in debt');
}
{
  const { g, a, b } = mixed();
  a.money = -300; g.handle(a.id, { type: 'bankrupt' });
  ok(g.status === 'playing' && g.hostId === a.id && g.handle(a.id, { type: 'endGame' }) === null && g.status === 'ended', 'and after going bankrupt');
  const L = new Game('L'), p = L.addPlayer('Ana').player;
  ok(L.handle(p.id, { type: 'endGame' }) !== null && L.status === 'lobby', 'but not in the lobby');
}
// 12. The single-player demo runs the same rules through its stand-in server
{
  globalThis.window = globalThis; globalThis.document = { getElementById: () => null };
  await import('../demo/fake-io.js');
  const play = async (finish) => {
    const sock = globalThis.io(); let last = null;
    sock.on('state', ({ state }) => { last = state; });
    const ask = (ev, p) => new Promise((r) => sock.emit(ev, p, r));
    await ask('create', { name: 'Ana' });
    await ask('action', { type: 'start' });
    ok(last.settings.gameLength === 60 && last.clock.running, 'demo: a 60-minute clock runs');
    await finish(ask, globalThis.__demoGame()); await sleep(5);
    const g = globalThis.__demoGame(), serial = g.turnSerial;
    await sleep(1000);
    ok(last.status === 'ended' && last.report.ranking.length === 3 && g.turnSerial === serial, `demo: the game ends and stays ended (${last.report?.reason})`);
    return last;
  };
  const s = await play(async (ask, g) => { g.players[0].money = -1; await ask('action', { type: 'bankrupt' }); });
  ok(s.report.reason === 'bots' && s.players.find((p) => p.id === s.winnerId).bot, 'demo: you go bankrupt, the richest computer player wins');
  ok((await play((ask) => ask('action', { type: 'endGame' }))).report.reason === 'host', 'demo: End game now');
}
// 13. Whole games with computer players: every one ends on a round boundary with a full report
{
  let bad = 0, awards = [];
  for (let n = 0; n < 12; n++) {
    const g = new Game('BOTS', () => {}, { minuteMs: 1e6, auctionMs: 0, auctionExtendMs: 0, voteMs: 0 });
    const a = g.addPlayer('Ana').player;
    g.handle(a.id, { type: 'settings', settings: { gameLength: 60 } });
    for (let i = 0; i < 3; i++) g.handle(a.id, { type: 'addBot' });
    a.bot = true; g.handle(a.id, { type: 'start' }); 
    for (let i = 0; i < 20000 && g.status === 'playing'; i++) {
      if (g.stats.round === 15 && !g.clock.last) { g.clock.last = true; }
      if (!botStep(g)) await sleep(1);
    }
    const r = g.report;
    if (g.status !== 'ended' || !r || r.ranking.length !== 4 || r.ranking[0].id !== g.winnerId || r.rounds > 16 || r.awards.length < 4) { bad++; console.log(g.status, r && [r.rounds, r.awards.length]); }
    else awards.push(r.awards.length);
    g.dispose();
  }
  ok(!bad, `12 timed games with computer players end properly (${Math.min(...awards)}–${Math.max(...awards)} awards each)`);
}
console.log(failures ? `\n${failures} FAILED` : '\nall quick-game checks passed');
process.exit(failures ? 1 : 0);
