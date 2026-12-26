// Computer players must trade legally and sensibly, leave people in peace, keep the clock moving and
// finish their games. Run with: npm test
import { Game } from '../game/engine.js';
import { botStep, botTick } from '../game/bots.js';
import { acceptable, gains } from '../game/dealer.js';
import { TILES, GROUP_TILES, RULES } from '../shared/board.js';
import { TEMPO, eventMs } from '../shared/tempo.js';
import { loadTranslator } from './i18n-node.js';

let checks = 0;
const ok = (v, m) => { if (!v) throw new Error(`FAILED: ${m}`); checks++; };
const sets = (g, pid) => Object.values(GROUP_TILES).filter((t) => t.every((i) => g.owners[i] === pid)).length;
const N = Number(process.argv[2] || 300);

// ---------- whole games, with one person at the table who answers offers in their own way ----------
let offers = 0, deals = 0, toPeople = 0, endless = 0, turns = [];
for (let k = 0; k < N; k++) {
  const g = new Game('T', () => {}, { voteMs: 1e9, auctionMs: 1e9, peopleMs: 1e9 });
  const n = 2 + (k % 5), level = ['easy', 'normal', 'hard'][k % 3], person = k % 2 === 0;
  const h = g.addPlayer('Host').player;
  ok(g.handle(h.id, { type: 'settings', settings: { nomic: k % 4 < 2, botLevel: level, speed: k % 3 ? 'normal' : 'fast' } }) === null, 'options');
  for (let i = 1; i < n; i++) g.handle(h.id, { type: 'addBot' });
  g.handle(h.id, { type: 'start' });
  const asked = [], refused = new Map(), thisTurn = new Set();
  let failed = 0;
  const real = g.handle.bind(g);
  g.handle = (pid, a) => {
    const p = g.player(pid), tr = g.trade;
    let had, won;
    if (a.type === 'respondTrade' && a.accept && tr) {
      had = sets(g, pid); won = gains(g, tr);
      const cashIn = tr.give.money;
      if (p.bot) ok(won.to > -0.12 * (tr.get.money + tr.get.props.reduce((s, i) => s + TILES[i].price, 0)), 'a computer player never takes a clearly bad deal');
      const err = real(pid, a);
      if (p.bot) ok(err === null, `an accepted trade goes through: ${err}`);
      if (p.bot && sets(g, pid) < had) ok(cashIn >= tr.get.props.reduce((s, i) => s + TILES[i].price, 0) * 3, 'a full set is only sold for a small fortune');
      deals++;
      return null;
    }
    if (tr && g.player(tr.from).bot && (a.type === 'cancelTrade' || (a.type === 'respondTrade' && !a.accept))) refused.set(JSON.stringify([tr.from, { to: tr.to, give: tr.give, get: tr.get }]), 1);
    const mine = a.type === 'proposeTrade' && p.bot ? sets(g, pid) : 0;
    const err = real(pid, a);
    if (a.type === 'proposeTrade' && p.bot) {
      offers++;
      if (err) failed++;
      ok(!thisTurn.has(`${g.turnSerial}`), 'at most one offer a turn'); thisTurn.add(`${g.turnSerial}`);
      ok(!a.trade.give.props.some((i) => TILES[i].group && GROUP_TILES[TILES[i].group].every((x) => g.owners[x] === pid)), `never offers a street of its own full set (${mine})`);
      if (!g.player(a.trade.to).bot) {
        toPeople++;
        const key = JSON.stringify([pid, a.trade]);
        ok(!refused.has(key), 'never repeats an offer that was turned down');
        const last = asked.at(-1), gap = Math.max(2, g.active().length) * 3;
        ok(last === undefined || g.turnSerial - last >= gap, `offers to a person are rare (${g.turnSerial - last} turns apart)`);
        asked.push(g.turnSerial);
        ok(gains(g, g.trade).to >= 0, 'offers to people are fair');
      }
    }
    return err;
  };
  if (!person) { h.bot = true; h.botLevel = level; }
  let steps = 0;
  while (g.status === 'playing' && steps++ < 150000 && g.turnSerial < 4000) {
    // the person: answers half of the offers, ignores the rest, and otherwise plays like a computer
    if (person && !h.bankrupt) {
      if (g.trade?.to === h.id && Math.random() < 0.3) { g.handle(h.id, { type: 'respondTrade', accept: Math.random() < 0.3 }); }
      const turn = g.vote ? !(h.id in g.vote.votes) : g.auction ? g.auction.bidderId !== h.id && !g.auction.out[h.id] : g.current() === h || h.money < 0;
      if (turn && g.trade?.to !== h.id) { h.bot = true; const tried = g.turn.tradeTried; g.turn.tradeTried = true; botStep(g); g.turn.tradeTried = tried; h.bot = false; continue; }
      if (turn) { h.bot = true; const t = g.trade; g.trade = null; g.turn.tradeTried = true; botStep(g); g.trade ||= t && !g.player(t.from).bankrupt && !h.bankrupt && t.get.props.every((i) => g.owners[i] === h.id) && t.give.props.every((i) => g.owners[i] === t.from) ? t : null; h.bot = false; continue; }
    }
    if (!botStep(g)) { if (g.auction) g.finishAuction(); else if (g.vote) g.resolveVote(); else throw new Error(`game ${k} hangs in ${g.turn.phase}`); }
  }
  // a person who keeps refusing every deal can block all the colour sets, so there a rare endless game is allowed
  if (person && g.status !== 'ended' && g.turnSerial >= 4000) endless++;
  else ok(g.status === 'ended', `game ${k} (${n} players, ${level}) finishes (turn ${g.turnSerial})`);
  ok(failed === 0, 'every offer is legal');
  if (level !== 'easy') turns.push(g.turnSerial);
  g.dispose();
}
ok(endless <= Math.ceil(N / 100), `${endless} games never ended`);
ok(deals > N / 4 && toPeople > 5, 'computer players do trade');
turns.sort((a, b) => a - b);

// ---------- judging an offer ----------
function table(level = 'normal') {
  const g = new Game('T', () => {}, { auctionMs: 5000, auctionExtendMs: 5000 });
  const a = g.addPlayer('Ana').player; g.handle(a.id, { type: 'settings', settings: { nomic: false, botLevel: level } });
  g.handle(a.id, { type: 'addBot' }); g.handle(a.id, { type: 'addBot' }); g.handle(a.id, { type: 'start' });
  return { g, a, b: g.players[1], c: g.players[2] };
}
{
  const { g, a, b } = table();
  const [x, y, z] = GROUP_TILES.mustard;
  g.owners[x] = g.owners[y] = g.owners[z] = b.id; g.owners[GROUP_TILES.brick[0]] = a.id;
  const offer = (give, get) => { g.trade = null; g.handle(a.id, { type: 'proposeTrade', trade: { to: b.id, give, get } }); botStep(g); };
  offer({ money: 200, props: [GROUP_TILES.brick[0]] }, { money: 0, props: [x] });
  ok(g.owners[x] === b.id, 'keeps its full set');
  offer({ money: 0, props: [] }, { money: 100, props: [] });
  ok(b.money === RULES.startMoney, 'gives nothing away');
  offer({ money: 100, props: [] }, { money: 0, props: [] });
  ok(b.money === RULES.startMoney + 100, 'takes a present');
  g.dispose();
}
{ // an offer left unanswered is withdrawn on the computer's next turn, and people are then left alone for longer
  const { g, a, b } = table('hard');
  const [x, y, z] = GROUP_TILES.plum;
  g.owners[x] = g.owners[y] = b.id; g.owners[z] = a.id;
  g.turn = { idx: 1, phase: 'done', doubles: 0, again: false, pending: null };
  for (let k = 0; k < 40 && !g.trade; k++) { g.turn.tradeTried = false; g.turn.idx = 1; g.turn.phase = 'done'; botStep(g); }
  ok(g.trade?.to === a.id && g.trade.get.props.includes(z), 'asks for the street it needs');
  const at = g.turnSerial;
  g.turnSerial += 3; g.turn = { idx: 1, phase: 'roll', doubles: 0, again: false, pending: null };
  botStep(g);
  ok(!g.trade && g.offerBook.people.get(a.id).next >= at + 15, 'withdraws it and waits');
  ok(!acceptable(g, { from: a.id, to: b.id, give: { money: 0, props: [] }, get: { money: 5000, props: [] } }, { margin: 0, grudge: 0 }), 'never promises money it lacks');
  g.dispose();
}

// ---------- clocks ----------
{
  const { g, a, b, c } = table();
  g.turn.phase = 'buy'; g.turn.pending = 1;
  ok(g.handle(a.id, { type: 'passBid' }) !== null, 'nothing to pass on without an auction');
  g.handle(a.id, { type: 'decline' });
  ok(g.auction.endsAt - Date.now() > 4000, 'a full clock at first');
  g.handle(b.id, { type: 'bid', amount: 10 });
  ok(g.handle(b.id, { type: 'passBid' }) !== null, 'the leader cannot pass');
  g.handle(c.id, { type: 'passBid' });
  ok(g.auction.endsAt - Date.now() > 4000, 'still waiting for Ana');
  ok(g.handle(a.id, { type: 'passBid' }) === null && g.auction.endsAt - Date.now() <= 3000, 'everyone is out: last call');
  ok(g.publicState().auction.out.length === 2, 'the browser knows who is out');
  g.handle(a.id, { type: 'bid', amount: 20 });
  ok(!g.auction.out[a.id] && g.auction.endsAt - Date.now() > 4000, 'changing your mind restarts the clock');
  g.dispose();
}
{ // computer players wait for the pictures, and the speed changes how long that takes
  for (const speed of ['normal', 'fast']) {
    const g = new Game('T', () => {});
    const a = g.addPlayer('Ana').player; g.handle(a.id, { type: 'settings', settings: { speed, nomic: false } });
    g.handle(a.id, { type: 'addBot' }); g.handle(a.id, { type: 'start' });
    ok(g.publicState().settings.speed === speed && g.clockMs('auction') === TEMPO[speed].auction, 'speed option');
    g.turn = { idx: 1, phase: 'roll', doubles: 0, again: false, pending: null }; g.turnSerial++;
    g.animUntil = 0;
    const t = Date.now();
    ok(!botTick(g, t), 'thinks first');
    ok(botTick(g, t + TEMPO[speed].think + 1) && g.lastDiceAt, 'then rolls');
    const wait = g.animUntil - Date.now();
    ok(wait > eventMs({ type: 'dice' }, speed) - 50 && !botTick(g, g.animUntil - 5), 'and waits for the dice and the walk');
    g.dispose();
  }
  ok(eventMs({ type: 'dice' }, 'fast') < eventMs({ type: 'dice' }, 'normal'), 'fast is faster');
  const g = new Game('T', () => {}); const a = g.addPlayer('Ana').player;
  ok(g.handle(a.id, { type: 'settings', settings: { speed: 'warp' } }) !== null, 'no other speeds');
}
{
  const { tr } = await loadTranslator('sr-cyr');
  for (const s of ['Game speed', 'Fast', 'Computer players vote after you.', "I'm out", 'Fast: quicker dice, walking, computer players, auctions and votes', '🤝 Luka and Ana made a trade.', '🤝 Luka gets Niš, 120 din · Ana gets Zemun']) ok(tr(s) !== s, `Serbian text for “${s}”`);
  ok(/Ниш, 120 дин/.test(tr('🤝 Luka gets Niš, 120 din · Ana gets Zemun')), 'streets in Cyrillic');
}
// People vote before the computer players
{
  const g = new Game('T', () => {}, { voteMs: 30000, peopleMs: 1e9 });
  const a = g.addPlayer('Ana').player, b = g.addPlayer('Marko').player;
  for (let k = 0; k < 3; k++) g.handle(a.id, { type: 'addBot' });
  g.handle(a.id, { type: 'settings', settings: { nomic: true } });
  g.players.forEach((p) => { p.ready = true; if (!p.bot) p.connected = true; });
  g.handle(a.id, { type: 'start' });
  const bots = g.players.filter((p) => p.bot), open = () => { g.vote = null; g.laws.goSalary = 200; g.turn.idx = g.players.indexOf(bots[0]); g.turn.phase = 'roll'; g.turn.proposed = false; return g.propose(bots[0], 'goSalary', 300); };
  const count = () => Object.keys(g.vote?.votes || {}).length;
  ok(g.status === 'playing' && open() == null && count() === 1, 'a computer player proposes');
  ok(!botStep(g) && count() === 1, 'the others wait for the people');
  g.handle(a.id, { type: 'vote', yes: true });
  ok(!botStep(g) && count() === 2, 'and for every one of them');
  g.handle(b.id, { type: 'vote', yes: false });
  ok(botStep(g) && (!g.vote || count() === 4), 'then they vote');
  open(); g.vote.endsAt = Date.now() + 3900;
  ok(botStep(g) && count() === 2, 'nobody answers: they vote just before time is up');
  open(); g.handle(a.id, { type: 'vote', yes: true }); b.connected = false;
  ok(botStep(g), 'someone offline is not waited for');
  g.dispose();
}
console.log(`pace: ${N - endless} of ${N} games finished (median ${turns[turns.length >> 1]} turns), ${offers} offers by computer players, ${deals} accepted, ${toPeople} to people — ${checks} checks passed`);
process.exit(0);
