// The match report: what everyone is worth, how that changed round by round, and the awards.
// The engine keeps one MatchStats per game, feeds it every event, and asks it for the report at the end.
import { TILES, GROUPS, OWNABLE, mortgageValue } from '../shared/board.js';

// ===== NET WORTH (the only place it is worked out) =====
// cash (a debt counts against you)
// + the printed price of every property you own (half of it while it is mortgaged)
// + what your houses and hotels cost to build (a hotel = 5 buildings).
// Printed prices are used on purpose: a price law passed in the last round can't decide the game.
export function netWorth(p, { owners, houses, mortgaged }) {
  if (p.bankrupt) return 0;
  let w = p.money;
  owners.forEach((o, i) => {
    if (o !== p.id) return;
    const t = TILES[i];
    w += mortgaged[i] ? t.price - mortgageValue(i) : t.price;
    if (houses[i]) w += houses[i] * GROUPS[t.group].house;
  });
  return w;
}

// ===== FINAL ORDER =====
// Players still in the game: net worth, then (ties) more cash, then more properties, then who sits earlier.
// Bankrupt players come after them; whoever lasted longer is higher.
export function ranking(game, outOrder = []) {
  const props = (p) => game.owners.filter((o) => o === p.id).length;
  const rows = game.players.map((p, seat) => ({
    id: p.id, worth: netWorth(p, game), cash: p.bankrupt ? 0 : p.money, props: props(p), bankrupt: !!p.bankrupt,
    seat, out: outOrder.indexOf(p.id),
  }));
  rows.sort((a, b) => a.bankrupt - b.bankrupt
    || (a.bankrupt ? b.out - a.out : b.worth - a.worth || b.cash - a.cash || b.props - a.props)
    || a.seat - b.seat);
  return rows.map(({ seat, out, ...r }) => r);
}

const MAX_POINTS = 80; // the wealth chart never holds more points than this

const blank = () => ({ rent: 0, jail: 0, laws: 0, doubles: 0, built: 0, tax: 0, starts: 0, steps: 0 });

export class MatchStats {
  constructor(game) {
    this.game = game;
    this.by = Object.fromEntries(game.players.map((p) => [p.id, blank()]));
    this.bargain = null; // { id, tile, paid, saved }
    this.outOrder = [];
    this.round = 0;
    this.every = 1; // record every n-th round; doubles when the list is full
    this.points = [];
    this.record();
  }

  // one row of the chart: [round, worth of player 1, worth of player 2, …]
  row(round) { return [round, ...this.game.players.map((p) => netWorth(p, this.game))]; }
  record() {
    if (this.round % this.every) return;
    this.points.push(this.row(this.round));
    if (this.points.length >= MAX_POINTS) {
      this.every *= 2;
      this.points = this.points.filter(([r]) => r % this.every === 0);
    }
  }
  endRound() { this.round++; this.record(); }

  turnStarted(p) { if (p.inJail && this.by[p.id]) this.by[p.id].jail++; }

  event(ev) {
    const s = this.by[ev.pid];
    switch (ev.type) {
      case 'dice': if (s && ev.dice.length === 2 && ev.dice[0] === ev.dice[1]) s.doubles++; break;
      case 'move': if (s && ev.mode !== 'jump') s.steps += ev.mode === 'back' ? (ev.from - ev.to + TILES.length) % TILES.length : (ev.to - ev.from + TILES.length) % TILES.length; break;
      case 'build': if (s) s.built++; break;
      case 'law': if (s && ev.passed) s.laws++; break;
      case 'bankrupt': if (!this.outOrder.includes(ev.pid)) this.outOrder.push(ev.pid); break;
      case 'buy': {
        const saved = ev.auction && OWNABLE.has(TILES[ev.tile].type) ? TILES[ev.tile].price - ev.amount : 0;
        if (saved > (this.bargain?.saved || 0)) this.bargain = { id: ev.pid, tile: ev.tile, paid: ev.amount, saved };
        break;
      }
      case 'money': {
        if (ev.reason === 'rent' && this.by[ev.to]) this.by[ev.to].rent += ev.amount;
        if (ev.reason === 'start' && this.by[ev.to]) this.by[ev.to].starts++;
        if ((ev.reason === 'tax' || ev.reason === 'wealth') && this.by[ev.from]) this.by[ev.from].tax += ev.amount;
        break;
      }
      default: break;
    }
  }

  // Up to six awards, each for something that really happened. Ties go to a player without an award yet,
  // then to the one who finished higher.
  awards(order) {
    const out = [], count = {};
    const give = (key, id, extra) => { out.push({ key, id, ...extra }); count[id] = (count[id] || 0) + 1; };
    const most = (key, stat) => {
      const top = Math.max(...order.map((id) => this.by[id]?.[stat] || 0));
      if (top <= 0) return;
      const tied = order.filter((id) => this.by[id]?.[stat] === top);
      give(key, tied.find((id) => !count[id]) || tied[0], { n: top });
    };
    most('landlord', 'rent');
    if (this.bargain) give('bargain', this.bargain.id, { tile: this.bargain.tile, n: this.bargain.paid });
    most('lawmaker', 'laws');
    most('jail', 'jail');
    most('lucky', 'doubles');
    most('builder', 'built');
    // quieter games: fill up to four
    for (const [key, stat] of [['taxpayer', 'tax'], ['traveller', 'steps']]) if (out.length < 4) most(key, stat);
    return out.slice(0, 6);
  }

  // Sent to the browsers once the game has ended (never with the normal state updates).
  report(reason, atRoundEnd) {
    const rank = ranking(this.game, this.outOrder);
    const points = [...this.points];
    const lastRound = atRoundEnd ? this.round : this.round + 1;
    if (points.at(-1)?.[0] !== lastRound) points.push(this.row(lastRound));
    return { reason, rounds: lastRound, ranking: rank, players: this.game.players.map((p) => p.id), points, awards: this.awards(rank.map((r) => r.id)) };
  }
}
