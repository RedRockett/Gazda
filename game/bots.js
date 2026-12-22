// Computer players. botStep() makes at most one move for one bot and returns true if it did something.
// It also plays, cautiously, for people who have been offline for a while (game.isAway).
// Used by the server (online rooms with bots) and by the in-browser demo.
import { TILES, GROUPS, GROUP_TILES } from '../shared/board.js';
import { LAWS } from '../shared/laws.js';

// Difficulty levels (match option "Computer players")
const LEVELS = {
  easy: { buy: 0.55, keep: 250, bid: [0.3, 0.7], setBid: 1.0, blockBid: 0, skipBid: 0.7, reserve: 600, build: 0.3, trade: 0.8, smartMove: false, voteNoise: 0.4, propose: 0.06, bail: 700 },
  normal: { buy: 1, keep: 120, bid: [0.6, 1.1], setBid: 1.6, blockBid: 0, skipBid: 0.4, reserve: 300, build: 1, trade: 1.15, smartMove: true, voteNoise: 0.15, propose: 0.18, bail: 350 },
  hard: { buy: 1, keep: 30, bid: [0.95, 1.4], setBid: 2.5, blockBid: 1.7, skipBid: 0.1, reserve: 90, build: 1, trade: 1.35, smartMove: true, voteNoise: 0.05, propose: 0.3, bail: 200 },
  // standing in for a person who is offline: keep their game safe, make no big decisions for them
  away: { buy: 1, keep: 300, bid: [0, 0], setBid: 0, blockBid: 0, skipBid: 1, reserve: 500, build: 0, trade: 1, smartMove: true, voteNoise: 0, propose: 0, bail: 350 },
};
const played = (game, p) => !!p && (!!p.bot || game.isAway(p)); // moved by the computer right now
const lvl = (game, p = game.current()) => (p && game.isAway(p) ? LEVELS.away : null) || LEVELS[p?.botLevel || game.settings?.botLevel] || LEVELS.normal;
// would this street complete a colour set for some other player?
const completesForOther = (game, me, i) => TILES[i].type === 'property' &&
  game.active().some((q) => q.id !== me && GROUP_TILES[TILES[i].group].every((x) => x === i || game.owners[x] === q.id));

const owned = (game, id) => game.owners.map((o, i) => (o === id ? i : -1)).filter((i) => i >= 0);
const completesSet = (game, id, i) => TILES[i].type === 'property' &&
  GROUP_TILES[TILES[i].group].every((x) => x === i || game.owners[x] === id);
const tradeValue = (game, side, receiver) =>
  side.money + side.props.reduce((s, i) => s + TILES[i].price * (completesSet(game, receiver, i) ? 2.5 : 1), 0);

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

// Nomicopoly: would this law change help this bot? (a rough, self-interested guess)
function likes(game, p, key, from, to) {
  const active = game.active();
  const mine = owned(game, p.id).length;
  const avgProps = active.reduce((n, q) => n + owned(game, q.id).length, 0) / Math.max(1, active.length);
  const avgMoney = active.reduce((n, q) => n + q.money, 0) / Math.max(1, active.length);
  const up = typeof to === 'number' ? to > from : to === true;
  const hasSet = Object.keys(GROUP_TILES).some((g) => game.ownsGroup(p.id, g));
  switch (key) {
    case 'rentPct': return up === mine >= avgProps;          // landlords like high rents
    case 'goSalary': return up;
    case 'taxPct': case 'bail': case 'jailTurns': return !up;  // costs: lower is better
    case 'buildPct': return hasSet ? !up : Math.random() < 0.5;
    case 'tripleJail': return !up;
    case 'freeParking': return up === p.money <= avgMoney;   // poorer players like a jackpot
    case 'auctions': return up === p.money >= avgMoney;      // the rich win auctions
    case 'doubleGo': return up;
    case 'lawBonus': return Math.random() < 0.5;
    case 'votesNeeded': return to === 'majority';
    case 'basicIncome': return up === p.money <= avgMoney || (up && Math.random() < 0.5);
    case 'wealthTax': case 'robinHood': return up === p.money < avgMoney;   // the poor vote to share
    case 'cardPct': return Math.random() < 0.5;
    case 'propertyPct': return up === mine > avgProps;   // owners like high prices, buyers like cheap ones
    case 'landlordJail': return up === mine >= avgProps;
    case 'doublesAgain': return Math.random() < 0.6 ? up : !up;
    case 'doublesBonus': return up;
    case 'jailOpen': return !up;                         // nobody wants to go to jail
    case 'visitFee': return !up;
    case 'tourism': return up;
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
    case 'liquidity': return p.money <= avgMoney || Math.random() < 0.6;
    case 'amnesty': return p.inJail || Math.random() < 0.5;
    case 'debtRelief': return p.money < 0 || Math.random() < 0.35;
    case 'eminentDomain': {
      const myMortgages = owned(game, p.id).filter((i) => game.mortgaged[i]).length;
      return myMortgages === 0 && game.mortgaged.some((m, i) => m && game.owners[i] && game.owners[i] !== p.id);
    }
    default: return Math.random() < 0.5;
  }
}

export function botStep(game) {
  if (game.status !== 'playing') return false;
  const bots = game.players.filter((p) => played(game, p) && !p.bankrupt);
  if (!bots.length) return false;
  const act = (id, a) => game.handle(id, a);

  // Nomicopoly: bots vote on an open proposal (mostly in their own interest, sometimes not)
  if (game.vote) {
    const v = game.vote;
    const voter = bots.find((p) => !(p.id in v.votes));
    if (voter) {
      let yes = likes(game, voter, v.law, v.from, v.to);
      if (Math.random() < lvl(game, voter).voteNoise) yes = !yes;
      act(voter.id, { type: 'vote', yes });
      return true;
    }
  }

  // any bot in debt fixes that first
  for (const p of bots) if (p.money < 0 && game.current() !== p) { raiseMoney(game, p); return true; }

  // auctions: bid up to a personal limit
  if (game.auction) {
    const a = game.auction, t = TILES[a.tile];
    for (const p of [...bots].sort(() => Math.random() - 0.5)) {
      const L = lvl(game, p);
      if (a.bidderId === p.id || Math.random() < L.skipBid) continue;
      const factor = completesSet(game, p.id, a.tile) ? L.setBid
        : L.blockBid && completesForOther(game, p.id, a.tile) ? L.blockBid
        : L.bid[0] + Math.random() * (L.bid[1] - L.bid[0]);
      const limit = Math.min(p.money - (L.keep / 2), Math.round(t.price * factor));
      const bid = a.bid + (a.bid < 100 ? 10 : 20);
      if (bid <= limit) { act(p.id, { type: 'bid', amount: bid }); return true; }
    }
    return false;
  }

  // a trade offer sent to a bot: accept only if it's a good deal for the bot
  if (game.trade && played(game, game.player(game.trade.to))) {
    const tr = game.trade;
    if (game.isAway(game.player(tr.to))) { act(tr.to, { type: 'respondTrade', accept: false }); return true; }
    const gets = tradeValue(game, tr.give, tr.to), gives = tradeValue(game, tr.get, tr.from) * lvl(game, game.player(tr.to)).trade;
    act(tr.to, { type: 'respondTrade', accept: gets >= gives });
    return true;
  }

  const p = game.current();
  if (!played(game, p)) return false;
  if (p.money < 0) { raiseMoney(game, p); return true; }
  const t = game.turn;
  // Nomicopoly: now and then a bot proposes a law that would help it
  if (game.settings.nomic && !game.vote && !game.auction && !t.proposed && t.phase === 'roll' && Math.random() < lvl(game).propose) {
    const options = [];
    for (const law of LAWS) for (const v of law.choices) if ((law.act || v !== game.laws[law.key]) && likes(game, p, law.key, game.laws[law.key], v)) options.push([law.key, v]);
    if (options.length) {
      const [law, value] = options[Math.floor(Math.random() * options.length)];
      if (act(p.id, { type: 'propose', law, value }) === null) return true;
    }
  }
  if (t.phase === 'move') {
    // pick the landing spot that looks best for this bot
    const score = (o) => {
      const to = (p.pos + o.dir * o.steps + 40) % 40, tile = TILES[to], owner = game.owners[to];
      let s = Math.random() * 0.3;
      if (o.dir > 0 && p.pos + o.steps >= 40) s += 2; // salary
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
    // hard bots try to buy the last street they need for a colour set (at most one offer per turn,
    // and not the same offer to the same player again for a while)
    if (lvl(game) === LEVELS.hard && !t.tradeTried && !game.trade) {
      t.tradeTried = true;
      game.botOffers ||= {};
      for (const [g, tiles] of Object.entries(GROUP_TILES)) {
        const mine = tiles.filter((i) => game.owners[i] === p.id);
        const missing = tiles.filter((i) => game.owners[i] !== p.id);
        if (mine.length < tiles.length - 1 || missing.length !== 1) continue;
        const i = missing[0], ownerId = game.owners[i];
        if (!ownerId || game.mortgaged[i] || game.tileHasBuildingsInGroup(i)) continue;
        const key = `${p.id}:${ownerId}:${i}`;
        if (game.turnSerial - (game.botOffers[key] ?? -99) < 12) continue;
        const offer = Math.round(TILES[i].price * 2);
        if (p.money - offer < 150) continue;
        game.botOffers[key] = game.turnSerial;
        if (act(p.id, { type: 'proposeTrade', trade: { to: ownerId, give: { money: offer, props: [] }, get: { money: 0, props: [i] } } }) === null) return true;
      }
    }
    const order = owned(game, p.id);
    if (lvl(game) === LEVELS.hard) order.sort((a, b2) => (TILES[a].price || 0) - (TILES[b2].price || 0)); // cheap sets pay back fastest
    for (const i of order) {
      const tile = TILES[i];
      const L = lvl(game);
      if (tile.type !== 'property' || (!game.laws?.buildWithoutSet && !GROUP_TILES[tile.group].every((x) => game.owners[x] === p.id))) continue;
      if (!(t.buildOk ??= Math.random() < L.build)) break; // decided once per turn
      if (p.money > game.houseCost(tile.group) + L.reserve && act(p.id, { type: 'build', tile: i }) === null) return true;
    }
    if (!game.isAway(p)) for (const i of owned(game, p.id)) {
      if (game.mortgaged[i] && p.money > TILES[i].price + 400 && act(p.id, { type: 'unmortgage', tile: i }) === null) return true;
    }
    act(p.id, { type: 'endTurn' });
  } else return false;
  return true;
}
