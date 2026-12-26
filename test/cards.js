// Promaja and Komšiluk: what every card does, the balance of the decks, and texts that exist in
// Serbian and fit on the card. Run with: node test/cards.js
import { Game } from '../game/engine.js';
import { CHANCE, CHEST, TILES, STATIONS, UTILITIES, JAIL_INDEX, BOARD_SIZE, RULES } from '../shared/board.js';
import { SR } from '../public/i18n-sr.js';
import { fitText, CARD_TEXT } from '../public/icons.js';
import { loadTranslator } from './i18n-node.js';

let failures = 0;
const ok = (cond, msg) => { if (!cond) failures++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); };
const quiet = (cond, msg) => { if (!cond) ok(false, msg); return cond; };
const DECKS = { chance: CHANCE, chest: CHEST };

// ---------- what each card does ----------
function game(laws = {}) {
  const g = new Game('T', () => {}, {});
  const ps = ['Ana', 'Boban', 'Ceca'].map((n) => g.addPlayer(n).player);
  for (const p of ps) p.ready = true;
  if (g.handle(ps[0].id, { type: 'start' })) throw new Error('start failed');
  Object.assign(g.laws, laws);
  return { g, p: ps[0], others: ps.slice(1) };
}
function draw(deck, idx, { laws, pos = 7, setup } = {}) {
  const c = game(laws);
  c.p.pos = pos; setup?.(c);
  c.g.decks[deck].splice(c.g.decks[deck].indexOf(idx), 1); c.g.decks[deck].unshift(idx);
  c.before = { money: c.g.players.map((q) => q.money) };
  c.g.drawCard(c.p, deck);
  c.gain = c.p.money - c.before.money[0];
  c.moves = c.g.events.filter((e) => e.type === 'move');
  c.g.dispose();
  return c;
}
const STREETS = [1, 3, 6];
const own = ({ g, p }) => { for (const i of STREETS) g.owners[i] = p.id; g.houses[1] = 3; g.houses[3] = 5; };
let played = 0;
for (const [name, list] of Object.entries(DECKS)) list.forEach((card, i) => {
  const say = `${name} ${i} (${card.kind})`;
  let r, good;
  switch (card.kind) {
    case 'advance': r = draw(name, i, { pos: BOARD_SIZE - 2 }); good = r.moves[0].to === card.to && r.gain >= (card.to < BOARD_SIZE - 2 ? RULES.goSalary : 0) && r.g.log.some((l) => l.includes(card.text)); break;
    case 'nearest': {
      const all = card.target === 'station' ? STATIONS : UTILITIES;
      good = [7, 20, BOARD_SIZE - 2].every((pos) => {
        const want = all.find((x) => x > pos) ?? all[0];
        const q = draw(name, i, { pos, setup: ({ g, others }) => { g.owners[want] = others[0].id; } });
        const paid = q.others[0].money - RULES.startMoney;
        return q.p.pos === want && (card.target === 'station' ? paid === 2 * RULES.stationRent[0] : paid >= 20 && paid % 10 === 0);
      });
      break;
    }
    case 'money': {
      const half = draw(name, i, { laws: { cardPct: 50 } });
      good = draw(name, i).gain === card.amount && Math.abs(half.gain - card.amount / 2) <= 0.5; break;
    }
    case 'jailfree': r = draw(name, i); good = r.p.jailCards.length === 1 && !r.g.decks[name].includes(i); break;
    // the space it moves to may have its own effect, so only the first move is checked
    case 'back': good = draw(name, i, { pos: 22 }).moves[0].to === 22 - card.n && draw(name, i, { pos: 1 }).moves[0].to === (BOARD_SIZE + 1 - card.n) % BOARD_SIZE; break;
    case 'forward': r = draw(name, i, { pos: BOARD_SIZE + 1 - card.n }); good = r.moves[0].to === 1 && r.gain === RULES.goSalary && draw(name, i, { pos: 22 }).moves[0].to === 22 + card.n; break;
    case 'jail': r = draw(name, i, { pos: 30 }); good = r.p.inJail && r.p.pos === JAIL_INDEX && r.gain === 0; break;
    case 'repairs': good = draw(name, i, { setup: own }).gain === -(3 * card.house + card.hotel) && draw(name, i).gain === 0; break;
    case 'payeach': r = draw(name, i); good = r.gain === -2 * card.amount && r.others.every((q) => q.money === RULES.startMoney + card.amount); break;
    case 'collecteach': r = draw(name, i); good = r.gain === 2 * card.amount && r.others.every((q) => q.money === RULES.startMoney - card.amount); break;
    case 'perproperty': good = draw(name, i, { setup: own }).gain === 3 * card.amount && draw(name, i).gain === 0
      && draw(name, i, { setup: own, laws: { cardPct: 200 } }).gain === 6 * card.amount && draw(name, i, { setup: own, laws: { cardPct: 0 } }).gain === 0; break;
    default: good = false;
  }
  if (quiet(good, `${say} does what it says`)) played++;
  // the numbers in the text are the numbers in the rules, in both languages
  const nums = { money: [Math.abs(card.amount)], payeach: [card.amount], collecteach: [card.amount], perproperty: [Math.abs(card.amount)], repairs: [card.house, card.hotel], back: [card.n], forward: [card.n] }[card.kind] || [];
  for (const t of [card.text, SR[card.text] || '']) quiet(nums.every((n) => new RegExp(`\\b${n}\\b`).test(t)), `${say}: number missing in “${t}”`);
  if (card.kind === 'advance' && card.to) quiet(card.text.includes(TILES[card.to].name), `${say}: names ${TILES[card.to].name}`);
});
ok(played === CHANCE.length + CHEST.length, `all ${played} cards do what they say, at 0%, 50%, 100% and 200% card money where it applies`);

// ---------- balance against the first version of the decks ----------
const OLD = { // 16 cards each
  chance: { advance: 5, nearest: 3, money: 3, jailfree: 1, back: 1, jail: 1, repairs: 1, payeach: 1, net: 185, big: 150 },
  chest: { advance: 1, money: 11, jailfree: 1, jail: 1, repairs: 1, collecteach: 1, net: 405, big: 200 },
};
for (const [name, list] of Object.entries(DECKS)) {
  const old = OLD[name], n = (k) => list.filter((c) => c.kind === k).length;
  ok(list.length === 22, `${name}: 22 cards (16 rewritten + 6 new)`);
  ok(Object.keys(old).filter((k) => !['net', 'big'].includes(k)).every((k) => n(k) >= old[k]) && n('jailfree') === 1 && n('jail') === 1, `${name}: every kind of card from the first deck is still there, with one jail and one jail pass`);
  const net = list.reduce((s, c) => s + (c.kind === 'money' ? c.amount : 0), 0);
  ok(Math.abs(net / list.length - old.net / 16) < 1, `${name}: average money per card ${(net / list.length).toFixed(1)} din (was ${(old.net / 16).toFixed(1)})`);
  ok(list.every((c) => !c.amount || Math.abs(c.amount) <= old.big), `${name}: no amount bigger than before`);
  const { g } = game(); const seen = [...g.decks[name]].sort((a, b) => a - b); g.dispose();
  ok(seen.length === 22 && seen.every((x, i) => x === i), `${name}: the shuffled deck has each card once`);
}

// ---------- texts ----------
const all = [...CHANCE, ...CHEST];
ok(new Set(all.map((c) => c.text)).size === all.length && new Set(all.map((c) => SR[c.text])).size === all.length, 'no two cards share a text');
ok(all.every((c) => typeof SR[c.text] === 'string'), 'every card has a Serbian text');
const OLD_PHRASES = [/advance to/i, /dividend/i, /bank error/i, /get out of jail free/i, /do not pass/i, /matures/i, /beauty|second prize/i, /elected/i, /general repairs/i, /tax refund/i, /school fees/i, /hospital/i, /life insurance/i, /collect 200 din if|if you pass/i];
ok(all.every((c) => !OLD_PHRASES.some((re) => re.test(c.text))), 'no wording from the classic cards');
ok(!Object.keys(SR).some((k) => /^Advance to|^Bank error|^Get out of jail free/.test(k)), 'the old card texts are gone from the dictionary');

// Does it fit? Inter 500 is about 0.55 em wide per letter in Latin and 0.60 in Cyrillic; a little is added for safety.
const [lat, cyr] = [await loadTranslator('sr'), await loadTranslator('sr-cyr')];
const measure = (em) => ({ font: '', measureText(t) { return { width: t.length * em * Number(this.font.match(/(\d+)px/)[1]) }; } });
let smallest = 99;
for (const c of all) {
  const texts = { English: c.text, Srpski: lat.tr(c.text), 'Српски': cyr.tr(c.text) };
  quiet(/[а-ш]/i.test(texts['Српски']) && !/[čćžšđ]/i.test(texts['Српски']), `Cyrillic: ${texts['Српски']}`);
  for (const [l, t] of Object.entries(texts)) {
    const f = fitText(measure(l === 'Српски' ? 0.62 : 0.57), t, CARD_TEXT.w, CARD_TEXT.h, CARD_TEXT);
    smallest = Math.min(smallest, f.size);
    quiet(f.fits && t.length <= 130, `${l}: fits on the card (${t.length} letters, ${f.size}px): ${t}`);
  }
  // the log line and the pop-up go through the same translator
  const line = lat.tr(`Ana drew Promaja: “${c.text}”`);
  quiet(line.includes(SR[c.text]) && line.startsWith('Ana izvlači'), `log line in Serbian: ${line}`);
}
ok(smallest >= 19, `every text fits the 3D card in English, Latin and Cyrillic (smallest letters ${smallest}px of ${CARD_TEXT.max})`);
for (const s of ['Ana collects 30 din for 3 properties.', 'Ana collects 10 din for 1 property.', 'Ana pays 15 din for 3 properties.', 'Ana pays 5 din for 1 property.', 'Ana used a release pass.', 'You have no release pass.']) quiet(lat.tr(s) !== s, `not translated: ${s}`);
ok(RULES.currency === 'din', 'amounts are in din');

console.log(failures ? `\n${failures} FAILED` : '\nall card checks passed');
process.exit(failures ? 1 : 0);
