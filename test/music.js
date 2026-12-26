// The kolo and trubači tunes: every bar adds up, strong beats fit the chord, the arrangement is playable,
// and both styles stay off until somebody switches them on. Run with: node test/music.js
import fs from 'fs';
let store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
const { TRACKS, KINDS, MusicPlayer } = await import('../public/music.js');
const { FOLK_TRACKS, FOLK_INST, parseBar } = await import('../public/folk.js');
let bad = 0; const INSTS = new Set(Object.keys(FOLK_INST));
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) bad++; };
const src = fs.readFileSync(new URL('../public/folk.js', import.meta.url), 'utf8');
const per = { kolo: 8, cocek: 16, devetka: 18, sedmica: 14 };
let bars = 0;
for (const block of src.split(/\n  folk\(\{ /).slice(1)) {
  const id = /id: '(\w+)'/.exec(block)[1], feel = /feel: '(\w+)'/.exec(block)?.[1] || 'kolo';
  for (const m of block.matchAll(/chords: \[([^\]]+)\], bars: \[([^\]]+)\]/g)) {
    const ch = m[1].split(',').length, bs = m[2].split(/',\s*'/).map((x) => x.replace(/'/g, '').trim());
    if (ch !== bs.length) ok(false, `${id}: ${ch} chords for ${bs.length} bars`);
    bs.forEach((b, k) => { bars++; const n = b.split(/\s+/).length; if (n !== per[feel] || !parseBar(b).length) ok(false, `${id} bar ${k + 1}: ${n} sixteenths, needs ${per[feel]}`); });
  }
}
ok(bars > 90, `${bars} written bars add up`);
for (const t of FOLK_TRACKS) {
  const ev = t.gen(1, 7), mel = ev.filter((e) => ['harmonika', 'frula', 'prim', 'krilnica'].includes(e.i));
  const chords = ev.filter((e) => ['basovi', 'zica', 'peck'].includes(e.i));
  ok(ev.every((e) => INSTS.has(e.i) && e.t >= 0 && e.t < t.length && e.v > 0 && (e.n === undefined || (e.n >= 28 && e.n <= 100)) && (e.d ?? 0.1) > 0), `${t.name}: ${ev.length} notes, all playable and inside the loop`);
  // on each bass note, does the melody sound a note of the chord being played?
  let hit = 0, all = 0;
  for (const m of mel.filter((e) => Number.isInteger(e.t * 2) && e.d > 0.05)) {
    const c = chords.filter((x) => x.t > m.t - 0.01 && x.t < m.t + 1.01); if (!c.length) continue;
    all++; if (c.some((x) => (x.n - m.n) % 12 === 0)) hit++;
  }
  ok(hit / all > 0.6, `${t.name}: ${Math.round((100 * hit) / all)}% of the notes on the beat belong to the chord`);
}
// ---------- the switches
const player = () => { const p = new MusicPlayer(); p.play = (i = p.prefs.track) => { p.prefs.track = i; p.session = {}; p.save(); }; return p; };
const kindOf = (p) => TRACKS[p.prefs.track].kind;
let p = player();
ok(KINDS.join() === 'Lo-fi,Ambient,Kolo,Trubači' && !p.prefs.kinds.Kolo && !p.prefs.kinds['Trubači'], 'kolo and trubači are off by default');
const seen = new Set(); for (let k = 0; k < 400; k++) { p.next(); seen.add(kindOf(p)); }
ok([...seen].sort().join() === 'Ambient,Lo-fi', 'and never come up by themselves');
p.setKind('Kolo', true); ok(kindOf(p) === 'Kolo', 'switching kolo on starts one');
p.setKind('Trubači', true); p.setKind('Lo-fi', false); p.setKind('Ambient', false);
const only = new Set(); for (let k = 0; k < 400; k++) { p.next(); only.add(kindOf(p)); }
ok([...only].sort().join() === 'Kolo,Trubači', 'only kolo and trubači, if you like');
ok(player().prefs.kinds.Kolo === true, 'the choice is remembered');
p.setKind('Kolo', false); ok(kindOf(p) === 'Trubači' && p.setKind('Trubači', false) === false && p.pool().length === 4, 'one style always stays on');
store = { 'gazda.music3': JSON.stringify({ on: true, volume: 0.3, track: 5, shuffle: false }) };
p = player(); ok(p.prefs.track === 5 && p.prefs.volume === 0.3 && !p.prefs.kinds.Kolo, 'saved settings from the last version still work');
p.prefs.track = 15; p.next(); ok(p.prefs.track === 0, 'without shuffle it goes round the styles that are on');
console.log(bad ? `${bad} FAILED` : 'music: all good'); process.exit(bad ? 1 : 0);
