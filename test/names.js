// GAZDA's own names and board: nothing borrowed from other board games may creep back in,
// and everything on the board and in the rulebook has a Serbian text. Run with: node test/names.js
import fs from 'fs';
import { TILES, GROUPS, GROUP_TILES, BOARD_SIZE, JAIL_INDEX, PARKING_INDEX, RULES, PIECE_NAMES } from '../shared/board.js';
import { LAWS, LAW_GROUPS } from '../shared/laws.js';
import { SR, SR_PATTERNS } from '../public/i18n-sr.js';

let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures++; };
const root = new URL('../', import.meta.url);
const files = ['README.md', 'package.json', 'scripts/build-demo.mjs', ...['public', 'game', 'shared', 'demo'].flatMap((d) => fs.readdirSync(new URL(d, root)).filter((f) => /\.(js|html|css|webmanifest)$/.test(f)).map((f) => `${d}/${f}`))];
const BANNED = [/monopol/i, /nomicopoly/i, /\w+opoly\b/i, /hasbro/i, /parker bro/i, /community chest/i, /free parking/i, /go to jail/i, /just visiting/i, /title deed/i, /get out of jail/i, /luxury tax/i, /income tax/i,
  /Šansa/, /Opštinsk/i, /Elektroprivreda/i, /Beogradski vodovod/i, /Aerodrom Nikola/i, /Beograd na vodi/i, /\bYugo\b/i, /\bJugo\b/i];
const hits = files.flatMap((f) => fs.readFileSync(new URL(f, root), 'utf8').split('\n').flatMap((l, n) => BANNED.filter((re) => re.test(l)).map((re) => `${f}:${n + 1} ${re}`)));
ok(hits.length === 0, `no borrowed or company names in ${files.length} files ${hits.slice(0, 12).join(', ')}`);

ok(BOARD_SIZE === 36 && TILES.length % 4 === 0, 'the board has 36 spaces');
ok([0, 9, 18, 27].every((i) => ['go', 'parking', 'jail', 'gotojail'].includes(TILES[i].type)) && PARKING_INDEX === 9 && JAIL_INDEX === 18, 'corners: START, Kafana, Pritvor, Racija');
ok(TILES.filter((t) => t.type === 'station').length === RULES.stationRent.length && TILES.filter((t) => t.type === 'utility').length === RULES.utilityDice.length, 'a rent for every number of stations and utilities');
for (const t of TILES.filter((x) => x.rent)) if (!(t.rent.length === 6 && t.rent.every((r, k) => !k || r > t.rent[k - 1]) && t.price % 2 === 0)) ok(false, `${t.name}: rents rise and the price halves evenly`);
for (const [g, tiles] of Object.entries(GROUP_TILES)) if (tiles.length < 2 || tiles.length > 3 || GROUPS[g].house % 10) ok(false, `${g}: two or three streets`);
ok(new Set(TILES.filter((t) => t.price).map((t) => t.name)).size === TILES.filter((t) => t.price).length, 'every property has its own name');

const has = (k) => Object.hasOwn(SR, k) || SR_PATTERNS.some(([p]) => new RegExp(`^${p.split('{}').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?')}$`).test(k));
const missing = [...LAW_GROUPS, ...LAWS.flatMap((l) => [l.name, l.desc]), ...Object.values(GROUPS).map((g) => g.label), ...Object.values(PIECE_NAMES)].filter((k) => !has(k) && !/^[A-ZŠĐČĆŽ]?[a-zšđčćž]+$/.test(k));
ok(missing.length === 0, `Serbian text for every law ${missing.join(' | ')}`);
console.log(failures ? `${failures} FAILED` : 'names: all good');
process.exit(failures ? 1 : 0);
