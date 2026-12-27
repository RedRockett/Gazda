// Computer players. botStep() makes at most one move for one bot and returns true if it did something.
// It also plays, cautiously, for people who have been offline for a while (game.isAway).
// Used by the server (online rooms with bots) and by the in-browser demo.
import { TILES, GROUPS, GROUP_TILES, BOARD_SIZE } from '../shared/board.js';
import { LAWS, LAW_BY_KEY } from '../shared/laws.js';
import { tempo } from '../shared/tempo.js';
import { acceptable, findDeal, offerMade, ownsSetOf } from './dealer.js';

// Difficulty levels (match option "Computer players")
// deals: chance of looking for a trade each turn   margin/grudge/share: how they judge one (dealer.js)
const LEVELS = {
  easy: { buy: 0.55, keep: 250, bid: [0.3, 0.7], setBid: 1.0, blockBid: 0, skipBid: 0.4, reserve: 450, build: 0.35, deals: 0.15, margin: -0.1, grudge: 0, share: 0.6, smartMove: false, voteNoise: 0.4, propose: 0.04, bail: 700 },
  normal: { buy: 1, keep: 100, bid: [0.6, 1.1], setBid: 1.8, blockBid: 1.1, skipBid: 0.2, reserve: 200, build: 1, deals: 0.6, margin: 0.05, grudge: 0.15, share: 0.45, smartMove: true, voteNoise: 0.15, propose: 0.1, bail: 350 },
  hard: { buy: 1, keep: 30, bid: [0.9, 1.3], setBid: 2.5, blockBid: 1.7, skipBid: 0.1, reserve: 120, build: 1, deals: 0.7, margin: 0.08, grudge: 0.25, share: 0.45, smartMove: true, voteNoise: 0.05, propose: 0.14, bail: 200 },
  // standing in for a person who is offline: keep their game safe, make no big decisions for them
  away: { buy: 1, keep: 300, bid: [0, 0], setBid: 0, blockBid: 0, skipBid: 0, reserve: 500, build: 0, deals: 0, margin: 1e9, grudge: 0, share: 0, smartMove: true, voteNoise: 0, propose: 0, bail: 350 },
};
const played = (game, p) => !!p && (!!p.bot || game.isAway(p)); // moved by the computer right now
const lvl = (game, p = game.current()) => (p && game.isAway(p) ? LEVELS.away : null) || LEVELS[p?.botLevel || game.settings?.botLevel] || LEVELS.normal;
// long games: from round 20 on (fully by round 45) computer players build, deal and vote for a finish
const late = (game) => Math.min(1, Math.max(0, ((game.round || 1) - 20) / 25));
// would this street complete a colour set for some other player?
const completesForOther = (game, me, i) => TILES[i].type === 'property' &&
  game.active().some((q) => q.id !== me && GROUP_TILES[TILES[i].group].every((x) => x === i || game.owners[x] === q.id));

const owned = (game, id) => game.owners.map((o, i) => (o === id ? i : -1)).filter((i) => i >= 0);
const completesSet = (game, id, i) => TILES[i].type === 'property' &&
  GROUP_TILES[TILES[i].group].every((x) => x === i || game.owners[x] === id);

function raiseMoney(game, p) {
  const mine = owned(game, p.id);
  if ([LEVELS.hard, LEVELS.away].includes(lvl(game, p))) {
    // keep the buildings (they earn rent): mortgage empty property first, cheapest first
    const empty = mine.filter((i) => !game.mortgaged[i] && !game.tileHasBuildingsInGroup(i)).sort((a, b2) => TILES[a].price - TILES[b2].price);
    for (const i of empty) if (game.handle(p.id, { type: 'mortgage', tile: i }) === null) return;
  }
  const built = mine.filter((i) => game.houses[i] > 0).sort((a, b) => game.houses[b] - game.houses[a]);
  if (built.length && game.handle(p.id, { type: 'sell', tile: built[0] }) === null) return;
  const cheap = mine.filter((i) => !game.mortgaged[i] && !game.houses[i]).sort((a, b) => TILES[a].price - TILES[b].price);
  for (const i of cheap) if (game.handle(p.id, { type: 'mortgage', tile: i }) === null) return;
  game.handle(p.id, { type: 'bankrupt' });
}

// Skupština: would this law change help this bot? (a rough, self-interested guess)
function likes(game, p, key, from, to) {
  const act = !!LAW_BY_KEY[key]?.act;
  const active = game.active();
  const mine = owned(game, p.id).length;
  const avgProps = active.reduce((n, q) => n + owned(game, q.id).length, 0) / Math.max(1, active.length);
  const avgMoney = active.reduce((n, q) => n + q.money, 0) / Math.max(1, active.length);
  const up = typeof to === 'number' ? to > from : to === true;
  // free money for everybody only keeps weaker rivals alive: the longer the game, the fewer computer players want it
  const handouts = p.money <= avgMoney * 0.8 && Math.random() < Math.max(0.1, 1 - (game.round || 1) / 25);
  const hasSet = Object.keys(GROUP_TILES).some((g) => game.ownsGroup(p.id, g));
  // in a long game: laws that move it towards an ending, not laws that keep everybody afloat
  if (Math.random() < late(game)) switch (key) {
    case 'rentPct': case 'wealthTax': case 'taxPct': case 'propertyTax': case 'military': return up;
    case 'goSalary': case 'basicIncome': case 'doublesBonus': case 'tourism': case 'liquidity': case 'debtRelief': case 'buildPct': case 'robinHood': case 'stationFlat': return !act && !up;
    case 'rentCap': return to === 0 || (from !== 0 && to > from);
    default: break;
  }
  switch (key) {
    case 'rentPct': return up === mine >= avgProps;          // landlords like high rents
    case 'goSalary': return up === handouts;
    case 'taxPct': case 'bail': case 'jailTurns': return !up;  // costs: lower is better
    case 'buildPct': return hasSet ? !up : Math.random() < 0.5;
    case 'tripleJail': return !up;
    case 'freeParking': return up === p.money <= avgMoney;   // poorer players like a jackpot
    case 'auctions': return up === p.money >= avgMoney;      // the rich win auctions
    case 'doubleGo': return up === handouts;
    case 'lawBonus': return Math.random() < 0.5;
    case 'votesNeeded': return to === 'majority';
    case 'basicIncome': return up === handouts;
    case 'wealthTax': case 'robinHood': return up === p.money < avgMoney;   // the poor vote to share
    case 'cardPct': return Math.random() < 0.5;
    case 'propertyPct': return up === mine > avgProps;   // owners like high prices, buyers like cheap ones
    case 'landlordJail': return up === mine >= avgProps;
    case 'doublesAgain': return Math.random() < 0.6 ? up : !up;
    case 'doublesBonus': return up === handouts;
    case 'jailOpen': return !up;                         // nobody wants to be locked up
    case 'visitFee': return !up;
    case 'tourism': return up === handouts;
    case 'stationFlat': return up === (game.owners.filter((o, i) => o === p.id && TILES[i].type === 'station').length < 2);
    case 'buildWithoutSet': return up === (!hasSet && mine > 0);
    case 'rentCap': return (to === 0 || (from !== 0 && to > from)) === mine >= avgProps; // landlords dislike rent control
    case 'propertyTax': return up === mine < avgProps;
    case 'moveBackward': case 'singleDie': return up ? Math.random() < 0.7 : Math.random() < 0.3;
    case 'shortMoveRent': return up === mine >= avgProps;
    case 'casusBelli': return Math.random() < 0.5;
    case 'military': return up === mine < avgProps;
    case 'sunlight': return !up;
    // one-time acts
    case 'liquidity': return handouts;
    case 'amnesty': return p.inJail || Math.random() < 0.5;
    case 'debtRelief': return p.money < 0 || Math.random() < 0.15;
    case 'eminentDomain': {
      const myMortgages = owned(game, p.id).filter((i) => game.mortgaged[i]).length;
      return myMortgages === 0 && game.mortgaged.some((m, i) => m && game.owners[i] && game.owners[i] !== p.id);
    }
    default: return Math.random() < 0.5;
  }
}

// People vote first: computer players hold their votes until everyone who is really here has voted,
// or until the clock is nearly out (so a law never fails just because somebody walked off).
export const BOTS_VOTE_LAST_MS = 4000;
export function peopleStillVoting(game, now = Date.now()) {
  const v = game.vote;
  return !!v && v.endsAt - now > BOTS_VOTE_LAST_MS
    && game.players.some((p) => !p.bot && !p.bankrupt && p.connected && !game.isAway(p) && !(p.id in v.votes));
}

export function botStep(game) {
  if (game.status !== 'playing') return false;
  const bots = game.players.filter((p) => played(game, p) && !p.bankrupt);
  if (!bots.length) return false;
  const act = (id, a) => game.handle(id, a);

  // Skupština: bots vote on an open proposal (mostly in their own interest, sometimes not)
  if (game.vote) {
    if (peopleStillVoting(game)) return false;
    const v = game.vote;
    const voter = bots.find((p) => !(p.id in v.votes));
    if (voter) {
      let yes = likes(game, voter, v.law, v.from, v.to);
      if (Math.random() < lvl(game, voter).voteNoise) yes = !yes;
      act(voter.id, { type: 'vote', yes });
      return true;
    }
    return false; // everything else waits for the result
  }

  // any bot in debt fixes that first
  for (const p of bots) if (p.money < 0 && game.current() !== p) { raiseMoney(game, p); return true; }

  // auctions: each has a personal limit, and says so when it is out (so nobody waits for the clock)
  if (game.auction) {
    const a = game.auction, t = TILES[a.tile];
    a.limits ||= {};
    let did = false;
    for (const p of [...bots].sort(() => Math.random() - 0.5)) {
      const L = lvl(game, p);
      if (a.bidderId === p.id || a.out[p.id]) continue;
      const mine = completesSet(game, p.id, a.tile);
      const factor = mine ? L.setBid
        : L.blockBid && completesForOther(game, p.id, a.tile) ? L.blockBid
        : L.bid[0] + Math.random() * (L.bid[1] - L.bid[0]);
      const limit = a.limits[p.id] ??= Math.min(p.money - (mine ? 0 : L.keep / 2), Math.round(t.price * factor));
      const step = Math.max(10, Math.round(t.price / 100) * 10); // about a tenth of the price at a time
      const bid = [step, 10, 1].map((d) => a.bid + d).find((x) => x <= limit);
      if (!bid) { act(p.id, { type: 'passBid' }); did = true; if (!game.auction) break; continue; }
      if (Math.random() < L.skipBid) continue; // hesitates
      act(p.id, { type: 'bid', amount: bid });
      return true;
    }
    return did;
  }

  // a trade offer sent to a bot: accept only if it's a good deal for the bot
  if (game.trade && played(game, game.player(game.trade.to))) {
    const tr = game.trade;
    if (game.isAway(game.player(tr.to))) { act(tr.to, { type: 'respondTrade', accept: false }); return true; }
    act(tr.to, { type: 'respondTrade', accept: acceptable(game, tr, lvl(game, game.player(tr.to))) });
    return true;
  }

  const p = game.current();
  if (!played(game, p)) return false;
  if (p.money < 0) { raiseMoney(game, p); return true; }
  const t = game.turn;
  // an offer nobody answered for a whole round is withdrawn politely
  if (p.bot && game.trade?.from === p.id && game.tradeSerial !== game.turnSerial) { act(p.id, { type: 'cancelTrade' }); return true; }
  // Skupština: now and then a bot proposes a law that would help it
  if (game.settings.nomic && !game.vote && !game.auction && !t.proposed && t.phase === 'roll' && Math.random() < lvl(game).propose) {
    const options = [];
    const recent = (k, v) => game.turnSerial - (game.botLaws?.get(`${k}:${v}`) ?? -999) > 40; // not the same idea over and over
    for (const law of LAWS) for (const v of law.choices) if ((law.act || v !== game.laws[law.key]) && recent(law.key, v) && likes(game, p, law.key, game.laws[law.key], v)) options.push([law.key, v]);
    if (options.length) {
      const [law, value] = options[Math.floor(Math.random() * options.length)];
      (game.botLaws ||= new Map()).set(`${law}:${value}`, game.turnSerial);
      if (act(p.id, { type: 'propose', law, value }) === null) return true;
    }
  }
  if (t.phase === 'move') {
    // pick the landing spot that looks best for this bot
    const score = (o) => {
      const to = (p.pos + o.dir * o.steps + BOARD_SIZE) % BOARD_SIZE, tile = TILES[to], owner = game.owners[to];
      let s = Math.random() * 0.3;
      if (o.dir > 0 && p.pos + o.steps >= BOARD_SIZE) s += 2; // salary
      if (['property', 'station', 'utility'].includes(tile.type)) {
        if (!owner) s += p.money - game.price(to) > 150 ? 2 + (completesSet(game, p.id, to) ? 3 : 0) : 0;
        else if (owner === p.id) s += 0.5;
        else if (!game.mortgaged[to]) s -= game.rentFor(to, o.steps) / 40;
      } else if (tile.type === 'tax') s -= 2;
      else if (tile.type === 'gotojail') s -= 4;
      else if (tile.type === 'parking') s += game.pot / 100;
      else if (tile.type === 'chance' || tile.type === 'chest') s += 0.3;
      if (o.single && game.laws.shortMoveRent) s -= 0.5;
      return s;
    };
    const best = lvl(game).smartMove
      ? t.moveOptions.map((o, i) => [score(o), i]).sort((a, b2) => b2[0] - a[0])[0][1]
      : Math.floor(Math.random() * t.moveOptions.length);
    act(p.id, { type: 'move', option: best });
    return true;
  }
  if (t.phase === 'roll') {
    if (p.inJail && p.jailCards.length) act(p.id, { type: 'useCard' });
    else if (p.inJail && p.money > lvl(game).bail) {
      // hard bots sit tight in jail late in the game, when the board is full of other players' houses
      const danger = game.houses.reduce((n, h, i) => n + (game.owners[i] && game.owners[i] !== p.id ? h : 0), 0);
      if (!(lvl(game) === LEVELS.hard && danger >= 6)) act(p.id, { type: 'payBail' });
    }
    act(p.id, { type: 'roll' });
  } else if (t.phase === 'buy') {
    const L = lvl(game);
    const key = completesSet(game, p.id, t.pending) || (L.blockBid && completesForOther(game, p.id, t.pending));
    const keep = key ? 0 : L.keep;
    const want = key || Math.random() < L.buy;
    act(p.id, { type: want && p.money - game.price(t.pending) >= keep ? 'buy' : 'decline' });
  } else if (t.phase === 'done') {
    // look for a deal, at most once a turn (dealer.js decides with whom, and keeps offers to people rare)
    if (!t.tradeTried && !game.trade) {
      t.tradeTried = true;
      const L = lvl(game);
      const trade = Math.random() < L.deals + (1 - L.deals) * late(game) * (L.deals ? 1 : 0) && findDeal(game, p, L);
      if (trade && act(p.id, { type: 'proposeTrade', trade }) === null) { offerMade(game, game.trade); return true; }
    }
    const order = owned(game, p.id);
    if (lvl(game) === LEVELS.hard) order.sort((a, b2) => (TILES[a].price || 0) - (TILES[b2].price || 0)); // cheap sets pay back fastest
    for (const i of order) {
      const tile = TILES[i];
      const L = lvl(game);
      if (tile.type !== 'property' || (!game.laws?.buildWithoutSet && !GROUP_TILES[tile.group].every((x) => game.owners[x] === p.id))) continue;
      if (!(t.buildOk ??= Math.random() < L.build + (L.build ? (1 - L.build) * late(game) : 0))) break; // decided once per turn
      if (p.money > game.houseCost(tile.group) + L.reserve * (1 - 0.7 * late(game)) && act(p.id, { type: 'build', tile: i }) === null) return true;
    }
    if (!game.isAway(p)) for (const i of owned(game, p.id)) {
      if (game.mortgaged[i] && p.money > TILES[i].price + (ownsSetOf(game, p.id, i) ? 150 : 400) && act(p.id, { type: 'unmortgage', tile: i }) === null) return true;
    }
    act(p.id, { type: 'endTurn' });
  } else return false;
  return true;
}

// When the computer players may move: once everything on screen has finished playing (game.animUntil),
// and after a short pause to think. Call this often; it returns true if somebody moved.
export function botTick(game, now = Date.now()) {
  if (game.status !== 'playing') return false;
  const think = tempo(game.settings.speed).think;
  if (game.botSerial !== game.turnSerial) { game.botSerial = game.turnSerial; game.botAt = Math.max(game.botAt || 0, now + think); }
  if (now < Math.max(game.botAt, (game.animUntil || 0) + think)) return false;
  // in an auction people need time to read the bid and press a button
  const a = game.auction, people = a && game.players.some((p) => !p.bot && !p.bankrupt && p.connected && !game.isAway(p) && !a.out[p.id] && p.money > a.bid);
  if (people && game.bidFor !== a) { game.bidFor = a; game.botAt = now + tempo(game.settings.speed).bidGap; return false; }
  const turn = game.turnSerial, vote = !!game.vote, did = botStep(game);
  // passing the dice on, and votes, need less thought
  game.botAt = now + (people && game.auction === a ? tempo(game.settings.speed).bidGap : game.turnSerial !== turn || vote ? think / 2 : think);
  game.botSerial = game.turnSerial;
  return did;
}
