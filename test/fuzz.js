// Plays many random games straight against the rules engine and checks that nothing breaks.
// Run with: npm test
import { Game } from '../game/engine.js';
import { TILES, GROUP_TILES, RULES, CHANCE, CHEST } from '../shared/board.js';
import { LAWS } from '../shared/laws.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
let games = 0, finished = 0, turnsTotal = 0, actions = 0, errorsSeen = new Map();

function check(g, where) {
  const fail = (m) => { throw new Error(`[${where}] ${m}`); };
  let built = 0, hotels = 0;
  // Small Business Encouragement Act: buildings without a full set, built evenly per owner
  const freeBuild = g.laws?.buildWithoutSet || g.lawLog?.some((e) => e.law === 'buildWithoutSet' && e.to);
  g.houses.forEach((h, i) => {
    if (h < 0 || h > 5) fail(`bad house count ${h} at ${i}`);
    if (h > 0) {
      if (TILES[i].type !== 'property') fail('building on non-property');
      if (!g.owners[i]) fail('building on unowned tile');
      if (g.mortgaged[i]) fail('building on mortgaged tile');
      if (!freeBuild && !g.ownsGroup(g.owners[i], TILES[i].group)) fail('building without full group');
    }
    if (h === 5) hotels++; else built += h;
  });
  if (built + g.housesLeft !== RULES.houseSupply) fail(`house supply off: ${built}+${g.housesLeft}`);
  if (hotels + g.hotelsLeft !== RULES.hotelSupply) fail('hotel supply off');
  for (const grp of Object.values(GROUP_TILES)) {
    if (!freeBuild) for (const owner of new Set(grp.map((i) => g.owners[i]).filter(Boolean))) {
      const hs = grp.filter((i) => g.owners[i] === owner).map((i) => g.houses[i]);
      if (Math.max(...hs) - Math.min(...hs) > 1) fail(`uneven building ${hs}`);
    }
  }
  g.owners.forEach((o, i) => {
    if (o && g.player(o).bankrupt) fail('bankrupt player owns property');
    if (g.mortgaged[i] && !o) fail('unowned tile mortgaged');
  });
  if (g.status === 'playing') {
    const cur = g.current();
    if (cur.bankrupt) fail('current player bankrupt');
    if (!['roll', 'buy', 'auction', 'done', 'move'].includes(g.turn.phase)) fail(`stuck in phase ${g.turn.phase}`);
    if ((g.turn.phase === 'auction') !== !!g.auction) fail('auction phase mismatch');
  }
  // Total cards: every card is in a deck or a hand.
  const held = g.players.flatMap((p) => p.jailCards);
  for (const d of ['chance', 'chest']) {
    const n = g.decks[d].length + held.filter((c) => c.deck === d).length;
    if (n !== (d === 'chance' ? CHANCE : CHEST).length) fail(`${d} deck has ${n} cards`);
  }
}

function act(g, p, a) {
  actions++;
  const err = g.handle(p.id, a);
  if (err) errorsSeen.set(err, (errorsSeen.get(err) || 0) + 1);
  return err;
}

function randomSideAction(g) {
  // players who are out vote with the people, back somebody, react, and send rubbish
  const out = g.players.filter((q) => q.bankrupt);
  if (out.length && Math.random() < 0.3) {
    const q = pick(out);
    act(g, q, pick([{ type: 'vote', yes: Math.random() < 0.5 }, { type: 'back', target: pick([...g.players.map((x) => x.id), null, {}, '__proto__']) }, { type: 'react', r: pick(['bravo', 'nope', 7]) }, { type: 'roll' }]));
  }
  const p = pick(g.active());
  const mine = g.owners.map((o, i) => (o === p.id ? i : -1)).filter((i) => i >= 0);
  const r = Math.random();
  if (r < 0.35 && mine.length) act(g, p, { type: 'build', tile: pick(mine) });
  else if (r < 0.45 && mine.length) act(g, p, { type: 'sell', tile: pick(mine) });
  else if (r < 0.55 && mine.length) act(g, p, { type: 'mortgage', tile: pick(mine) });
  else if (r < 0.7 && mine.length) act(g, p, { type: 'unmortgage', tile: pick(mine) });
  else if (r < 0.8) {
    const other = pick(g.active().filter((q) => q !== p));
    if (!other) return;
    const theirs = g.owners.map((o, i) => (o === other.id ? i : -1)).filter((i) => i >= 0);
    act(g, p, { type: 'proposeTrade', trade: {
      to: other.id,
      give: { money: Math.floor(Math.random() * 100), props: mine.filter(() => Math.random() < 0.2) },
      get: { money: 0, props: theirs.filter(() => Math.random() < 0.2) },
    } });
    if (g.trade) act(g, other, { type: 'respondTrade', accept: Math.random() < 0.5 });
  }
}

function playGame() {
  const g = new Game('TEST', () => {}, { auctionMs: 1e9 });
  const n = 2 + Math.floor(Math.random() * 5);
  for (let i = 0; i < n; i++) g.addPlayer(`P${i}`).player.ready = true;
  if (Math.random() < 0.5) g.handle(g.players[0].id, { type: 'settings', settings: { freeParking: Math.random() < 0.5, doubleGo: Math.random() < 0.5, auctions: Math.random() < 0.7, startMoney: [1000, 1500, 2000, 2500][Math.floor(Math.random() * 4)], nomic: Math.random() < 0.5 } });
  for (const p of g.players) p.ready = true;
  act(g, g.players[0], { type: 'start' });
  games++;
  let steps = 0;
  while (g.status === 'playing' && steps++ < 4000) {
    const p = g.current();
    check(g, `step ${steps}`);
    if (Math.random() < 0.3) randomSideAction(g);
    if (g.status !== 'playing') break;
    // Nomicopoly: random proposals and votes
    if (g.settings.nomic && !g.vote && Math.random() < 0.08) {
      const law = LAWS[Math.floor(Math.random() * LAWS.length)];
      act(g, p, { type: 'propose', law: law.key, value: law.choices[Math.floor(Math.random() * law.choices.length)] });
    }
    if (g.vote) {
      for (const q of g.active()) if (Math.random() < 0.8) act(g, q, { type: 'vote', yes: Math.random() < 0.6 });
      if (g.vote) g.resolveVote();
      for (const l of LAWS) if (!l.act && !l.choices.includes(g.laws[l.key])) throw new Error(`bad law value ${l.key}=${g.laws[l.key]}`);
    }
    if (g.status !== 'playing') break;
    const ph = g.turn.phase;
    if (ph === 'auction') {
      for (const q of g.active()) if (Math.random() < 0.5) act(g, q, { type: 'bid', amount: g.auction.bid + 1 + Math.floor(Math.random() * 50) });
      g.finishAuction();
      continue;
    }
    if (p.money < 0) {
      // try to raise money, else go bankrupt
      const mine = g.owners.map((o, i) => (o === p.id ? i : -1)).filter((i) => i >= 0);
      for (const i of mine) act(g, p, { type: 'sell', tile: i });
      for (const i of mine) if (p.money < 0) act(g, p, { type: 'mortgage', tile: i });
      if (p.money < 0) { act(g, p, { type: 'bankrupt' }); continue; }
    }
    if (ph === 'roll') {
      if (p.inJail && Math.random() < 0.3) act(g, p, { type: p.jailCards.length ? 'useCard' : 'payBail' });
      act(g, p, { type: 'roll' });
    } else if (ph === 'buy') {
      act(g, p, { type: Math.random() < 0.75 ? 'buy' : 'decline' });
      if (g.turn.phase === 'buy') act(g, p, { type: 'decline' });
    } else if (ph === 'move') {
      act(g, p, { type: 'move', option: Math.floor(Math.random() * g.turn.moveOptions.length) });
    } else if (ph === 'done') {
      act(g, p, { type: 'endTurn' });
      turnsTotal++;
    }
    // other players occasionally go bankrupt voluntarily when deep in debt
    for (const q of g.active()) if (q.money < -500 && q !== g.current()) act(g, q, { type: 'bankrupt' });
  }
  check(g, 'end');
  if (g.status === 'ended') finished++;
  g.dispose();
}

const N = Number(process.argv[2] || 400);
const t0 = Date.now();
for (let i = 0; i < N; i++) playGame();
console.log(`${games} games, ${finished} played to a winner, ${turnsTotal} turns, ${actions} actions in ${Date.now() - t0} ms — all invariants held.`);
console.log('Most common refused actions (expected, random bot):');
[...errorsSeen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([e, n]) => console.log(`  ${n}× ${e}`));
