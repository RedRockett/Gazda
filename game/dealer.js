// How computer players value property, judge trade offers and come up with their own.
// Every deal is measured the same way: what each side's holdings and cash are worth before and after.
import { TILES, GROUPS, GROUP_TILES, STATIONS, UTILITIES, unmortgageCost } from '../shared/board.js';

// How much a complete colour set is worth, as a multiple of its list price (how often people land there,
// and how fast houses pay back).
const SET = { brick: 2.1, olive: 2.4, teal: 2.8, plum: 3, mustard: 2.8, steel: 2.6, cherry: 2.5, graphite: 2.7 };
const PART = [0, 1, 1.3, 1.3];            // one street of a set, two streets of three
const STATION = [0, 1, 1.25, 1.6];        // per station, when you own 1…3 of them
const UTILITY = [0, 0.9, 1.15, 1.45];

const sum = (a) => a.reduce((s, x) => s + x, 0);
const priceOf = (tiles) => sum(tiles.map((i) => TILES[i].price));
const isStreet = (i) => TILES[i].type === 'property';

// What a player's property and cash are worth to them. owner(i) says who owns a space (so "after the trade" is easy).
function worth(game, pid, owner, cash) {
  let v = 0;
  for (const [g, tiles] of Object.entries(GROUP_TILES)) {
    const mine = tiles.filter((i) => owner(i) === pid);
    if (!mine.length) continue;
    if (mine.length === tiles.length) {
      // a set without money to build on it is worth less
      const funds = Math.min(1, Math.max(0, cash) / (GROUPS[g].house * tiles.length * 2));
      v += priceOf(tiles) * (1.4 + (SET[g] - 1.4) * (0.45 + 0.55 * funds));
    } else v += priceOf(mine) * PART[mine.length];
  }
  const st = STATIONS.filter((i) => owner(i) === pid), ut = UTILITIES.filter((i) => owner(i) === pid);
  v += priceOf(st) * (game.laws?.stationFlat ? 0.8 : STATION[st.length]) + priceOf(ut) * UTILITY[ut.length];
  game.mortgaged.forEach((m, i) => { if (m && owner(i) === pid) v -= unmortgageCost(i); });
  // cash counts at face value, but having almost none is dangerous
  return v + cash - Math.max(0, 150 - cash) * 0.6;
}

// Gain for both sides of a trade { from, to, give, get } (give: from → to)
export function gains(game, tr) {
  const gave = new Set(tr.give.props), got = new Set(tr.get.props);
  const before = (i) => game.owners[i];
  const after = (i) => (gave.has(i) ? tr.to : got.has(i) ? tr.from : game.owners[i]);
  const a = game.player(tr.from), b = game.player(tr.to), cash = tr.get.money - tr.give.money;
  return {
    from: worth(game, a.id, after, a.money + cash) - worth(game, a.id, before, a.money),
    to: worth(game, b.id, after, b.money - cash) - worth(game, b.id, before, b.money),
  };
}

export const ownsSetOf = (game, pid, i) => isStreet(i) && GROUP_TILES[TILES[i].group].every((x) => game.owners[x] === pid);
const makesSet = (pid, tiles, owner) => Object.values(GROUP_TILES).some((g) => g.some((i) => tiles.includes(i)) && g.every((i) => owner(i) === pid));
// helping a rival costs: with few players left, their gain is your loss
const rivalry = (game, L) => Math.min(0.95, L.grudge * (4 / Math.max(2, game.active().length)));

// Should this computer player say yes?
export function acceptable(game, tr, L) {
  const me = tr.to, g = gains(game, tr);
  const given = priceOf(tr.get.props) + tr.get.money;
  const breaksSet = tr.get.props.some((i) => ownsSetOf(game, me, i));
  if (breaksSet) {
    // never let go of a complete colour set unless another set, or a small fortune, comes back
    const after = (i) => (tr.give.props.includes(i) ? me : tr.get.props.includes(i) ? tr.from : game.owners[i]);
    if (!makesSet(me, tr.give.props, after) && tr.give.money < given * 3) return false;
    if (g.to < given * 0.25) return false;
  }
  if (game.player(me).money + tr.give.money - tr.get.money < 0) return false;
  return g.to - rivalry(game, L) * Math.max(0, g.from) >= L.margin * given;
}

// ---------- making offers ----------
const free = (game, pid) => game.owners.map((o, i) => (o === pid && !game.tileHasBuildingsInGroup(i) ? i : -1)).filter((i) => i >= 0);

// Bundles of `holder`'s property that `wanter` would like: what completes a set, or a second street, or a station
function wishes(game, wanter, holder) {
  const has = free(game, holder).filter((i) => !ownsSetOf(game, holder, i)); // full sets are not for sale
  const out = [];
  for (const tiles of Object.values(GROUP_TILES)) {
    const mine = tiles.filter((i) => game.owners[i] === wanter).length, theirs = tiles.filter((i) => has.includes(i));
    if (!mine || !theirs.length) continue;
    if (theirs.length === tiles.length - mine) out.push(theirs);
    if (theirs.length > 1 || theirs.length !== tiles.length - mine) out.push([theirs[0]]);
  }
  if (STATIONS.some((i) => game.owners[i] === wanter)) for (const i of has) if (TILES[i].type === 'station') { out.push([i]); break; }
  return out;
}

const askKey = (tr) => `${tr.from}>${tr.to}:${[...tr.get.props].sort((a, b) => a - b).join(',')}`;
const offerKey = (tr) => `${askKey(tr)}|${tr.get.money}|${tr.give.money}|${[...tr.give.props].sort((a, b) => a - b).join(',')}`;
const book = (game) => (game.offerBook ||= { asks: new Map(), people: new Map(), refused: new Set() });
const roundTurns = (game) => Math.max(2, game.active().length);

// People are asked rarely: at most once every 3 rounds by all computer players together,
// and every "no" in a row adds 2 more rounds (up to 11).
export const mayAsk = (game, pid) => game.turnSerial >= (book(game).people.get(pid)?.next ?? 0);

// Called when an offer is made: the pause starts now, even if the offer later vanishes without an answer
export function offerMade(game, tr) {
  if (game.player(tr.to).bot) return;
  const P = book(game).people, no = P.get(tr.to)?.no || 0;
  P.set(tr.to, { no, next: game.turnSerial + roundTurns(game) * Math.min(11, 3 + 2 * no) });
}

// Called when an offer from a computer player has been answered (or withdrawn)
export function offerAnswered(game, tr, accepted) {
  const B = book(game), to = game.player(tr.to);
  if (!accepted) { B.asks.set(askKey(tr), { at: game.turnSerial, gain: gains(game, tr).to }); B.refused.add(offerKey(tr)); }
  if (!to || to.bot) return;
  const no = accepted ? 0 : (B.people.get(tr.to)?.no || 0) + 1;
  B.people.set(tr.to, { no, next: game.turnSerial + roundTurns(game) * Math.min(11, 3 + 2 * no) });
}

// The best offer this computer player can think of, or null
export function findDeal(game, p, L) {
  let best = null;
  const n = roundTurns(game), spare = p.money - L.keep, B = book(game);
  for (const q of game.active()) {
    if (q === p || q.money < 0 || game.isAway(q)) continue;
    const person = !q.bot;
    if (person && (!q.connected || !mayAsk(game, q.id))) continue;
    const wants = wishes(game, p.id, q.id);
    if (!wants.length) continue;
    const gifts = [[], ...wishes(game, q.id, p.id)];
    for (const get of wants) for (const give of gifts) {
      if (give.some((i) => get.some((j) => TILES[i].group && TILES[i].group === TILES[j].group))) continue; // both halves of one set
      const tr = { from: p.id, to: q.id, give: { money: 0, props: give }, get: { money: 0, props: get } };
      const g0 = gains(game, tr);
      const surplus = g0.from + g0.to;
      if (surplus <= 0) continue;
      // money evens it out: the other side gets a fair part of what the deal creates
      const target = Math.max(surplus * (person ? 0.5 : L.share), priceOf(get) * 0.12);
      let cash = Math.ceil((target - g0.to) / 10) * 10;
      if (cash > 0) { if (cash > spare) continue; tr.give.money = cash; }
      else if (cash < 0) { cash = Math.min(-cash, Math.floor(Math.max(0, q.money - 200) / 10) * 10); tr.get.money = cash; }
      const g = gains(game, tr);
      const score = g.from - rivalry(game, L) * Math.max(0, g.to);
      if (score < Math.max(20, L.margin * (priceOf(give) + tr.give.money)) || g.to < 0) continue;
      if (B.refused.has(offerKey(tr))) continue; // never the same offer twice
      const old = B.asks.get(askKey(tr));
      // an offer that was turned down comes back only much later, and only if it is clearly better
      if (old && (game.turnSerial - old.at < n * (person ? 8 : 4) || g.to < old.gain * 1.25 + 20)) continue;
      if (!best || score > best.score) best = { score, trade: { to: q.id, give: tr.give, get: tr.get } };
    }
  }
  return best?.trade || null;
}
