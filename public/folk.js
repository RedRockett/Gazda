// Serbian kolo and trubači (brass) for the music player. The tunes are written for GAZDA in the style of
// the tradition; none of them is an existing kolo or čoček.
//
// Kolo: fast 2/4 in eight-bar phrases that are played twice, a busy sixteenth-note melody full of
// graces and trills, bass on the beat and chords off the beat (accordion, frula, tamburica).
// Trubači: flugelhorns in thirds, tenor horns "pecking" off the beat, helicon and goč. Western Serbia
// plays bright major kolo; the south plays čoček in the hijaz scale and uneven 9/8 and 7/8 bars.
//
// A melody bar is written in sixteenths as scale steps: 1 = keynote, 8 = an octave up, 0 and below = under
// the keynote, # = raised, . = hold the note, - = silence.

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pcOf = (k) => (PC[k[0]] + (k[1] === '#' ? 1 : k[1] === 'b' ? 11 : 0)) % 12;
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], hijaz: [0, 1, 4, 5, 7, 8, 10] };
const CHORD = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10] };
const near = (pc, lo) => lo + ((pc - lo) % 12 + 12) % 12;
function chord(sym) { const m = /^([A-G][#b]?)(.*)$/.exec(sym); return { root: pcOf(m[1]), iv: CHORD[m[2]] }; }
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

export function parseBar(text) {
  const out = [];
  text.trim().split(/\s+/).forEach((tok, k) => {
    if (tok === '.') { if (out.length) out[out.length - 1].len++; return; }
    if (tok === '-') { out.push({ at: k, len: 1, rest: true }); return; }
    const sharp = tok[0] === '#';
    out.push({ at: k, len: 1, step: Number(sharp ? tok.slice(1) : tok), sharp });
  });
  return out.filter((n) => !n.rest);
}

// How each bar is accompanied, in quarter notes: helicon/bass hits [time, 0 root | 1 fifth], chord hits,
// goč (d = skin, t = stick on the rim side) and snare.
const FEEL = {
  kolo: { beats: 2, bass: [[0, 0], [1, 1]], chords: [0.5, 1.5], d: [0, 1], t: [0.5, 0.75, 1.5], s: [0, 0.5, 0.75, 1, 1.5, 1.75] },
  cocek: { beats: 4, bass: [[0, 0], [1.5, 1], [3, 0]], chords: [0.5, 1, 2, 2.5, 3.5], d: [0, 1.5, 3], t: [0.75, 1, 2, 2.5, 3.5, 3.75], s: [0, 0.5, 1, 1.5, 1.75, 2, 2.5, 3, 3.5] },
  devetka: { beats: 4.5, bass: [[0, 0], [1, 1], [2, 0], [3, 1]], chords: [0.5, 1.5, 2.5, 3.5, 4], d: [0, 2, 3], t: [0.5, 1, 1.5, 2.5, 3.5, 4], s: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.25] },
  sedmica: { beats: 3.5, bass: [[0, 0], [1.5, 1], [2.5, 0]], chords: [0.5, 1, 2, 3], d: [0, 1.5, 2.5], t: [0.5, 1, 2, 3, 3.25], s: [0, 1, 1.5, 2, 2.5, 3] },
};

function folk({ id, name, sub, kind, bpm, key, scale, lo, feel, parts, lead, second, low, chordInst, bass, drum, gain, form = 'AABB' }) {
  const F = FEEL[feel], sc = SCALE[scale], base = near(pcOf(key), lo);
  const pitch = (step, sharp = false) => { const i = step - 1; return base + 12 * Math.floor(i / 7) + sc[((i % 7) + 7) % 7] + (sharp ? 1 : 0); };
  const song = [...form].flatMap((p, k) => parts[p].bars.map((text, b) => ({ part: p, again: k > 0 && form[k - 1] === p, notes: parseBar(text), sym: parts[p].chords[b], last: b === parts[p].bars.length - 1 })));
  const length = song.length * F.beats;
  return {
    id, name, style: sub, kind, bpm, bars: song.length, length, cutoff: 9500, crackle: false, reverb: 0.16, gain,
    gen(loop, seed) {
      const r = rng(seed * 5039 + loop * 92821 + 29), ev = [];
      // the tune stays the same, as it does at a dance; who plays it changes from round to round
      const round = loop % 4, solo = round === 2, tutti = round === 3;
      song.forEach(({ part, again, notes, sym, last }, b) => {
        const t0 = b * F.beats, c = chord(sym), root = near(c.root, bass === 'helikon' ? 34 : 36);
        // ---- melody
        const mel = solo && part === 'A' ? low : lead, down = mel === low ? -12 : 0;
        for (const n of notes) {
          const at = t0 + n.at / 4, d = n.len / 4, p = pitch(n.step, n.sharp) + down, up = pitch(n.step + 1) + down;
          const v = (n.at % 4 === 0 ? 0.95 : n.at % 2 === 0 ? 0.82 : 0.7) * (0.93 + r() * 0.1);
          if (n.len >= 2 && n.at % 4 === 0 && r() < 0.42) { // trill: main, upper, main
            const g = Math.min(0.11, d / 4);
            ev.push({ t: at, d: g * 0.95, i: mel, n: p, v }, { t: at + g, d: g * 0.95, i: mel, n: up, v: v * 0.85 }, { t: at + 2 * g, d: d - 2 * g - 0.04, i: mel, n: p, v });
          } else if (n.len >= 2 && at > 0.1 && r() < 0.35) { // grace note from above
            ev.push({ t: at - 0.07, d: 0.07, i: mel, n: up, v: v * 0.6 }, { t: at, d: d * 0.88, i: mel, n: p, v });
          } else ev.push({ t: at, d: d * (n.len === 1 ? 0.86 : 0.9), i: mel, n: p, v });
          // second voice a third below, on the repeat or when everybody plays
          if (second && (again || tutti) && !(solo && part === 'A')) ev.push({ t: at, d: d * 0.86, i: second, n: pitch(n.step - 2), v: v * 0.6 });
        }
        // ---- accompaniment
        const push = (list, i, v0) => list.forEach((t) => ev.push({ t: t0 + t, d: 0.2, i, v: v0 * (0.85 + r() * 0.25) }));
        for (const [t, f] of F.bass) ev.push({ t: t0 + t, d: 0.42, i: bass, n: f && !last ? near(c.root + 7, root - 5) : root, v: 0.9 });
        const tones = c.iv.map((i) => near(c.root + i, chordInst === 'peck' ? 54 : 55));
        for (const t of F.chords) for (const n of tones) ev.push({ t: t0 + t, d: 0.17, i: chordInst, n, v: 0.62 + r() * 0.1 });
        push(F.d, drum === 'goc' ? 'goc' : 'softgoc', 0.9); push(F.t, 'prut', drum === 'goc' ? 0.7 : 0.4);
        if (drum === 'goc') push(F.s, 'dobos', tutti ? 0.75 : 0.5);
        if (drum === 'goc' && last) for (let k = 0; k < 4; k++) ev.push({ t: t0 + F.beats - 0.5 + k * 0.125, d: 0.1, i: 'dobos', v: 0.5 + k * 0.14 });
      });
      return ev;
    },
  };
}

const KOLO = { kind: 'Kolo', feel: 'kolo', drum: 'soft', bass: 'berda' };
const TRUBA = { kind: 'Trubači', drum: 'goc', bass: 'helikon', chordInst: 'peck', lead: 'krilnica', second: 'krilnica2', low: 'tenor' };

export const FOLK_TRACKS = [
  folk({ ...KOLO, id: 'sumadija', name: 'Šumadija Wedding', sub: 'Kolo · accordion', bpm: 142, key: 'G', scale: 'major', lo: 67, lead: 'harmonika', second: 'harmonika2', low: 'harmonika', chordInst: 'basovi', gain: 1.22, form: 'AABB',
    parts: {
      A: { chords: ['G', 'G', 'D7', 'D7', 'G', 'C', 'D7', 'G'], bars: ['1 2 3 4 5 3 5 .', '6 5 4 3 5 3 1 .', '2 3 4 5 6 4 6 .', '5 4 3 2 4 2 0 .', '1 2 3 4 5 3 5 .', '8 7 6 5 6 5 4 6', '4 6 5 4 3 5 4 2', '1 . 3 . 1 . - .'] },
      B: { chords: ['C', 'G', 'D7', 'G', 'C', 'G', 'D7', 'G'], bars: ['8 . 8 9 8 7 6 .', '5 6 5 4 3 . 5 .', '4 . 4 5 4 3 2 .', '3 4 3 2 1 . 3 .', '8 9 10 9 8 7 6 8', '7 6 5 6 5 4 3 5', '4 5 6 5 4 3 2 0', '1 . 1 3 5 . 1 .'] },
    } }),
  folk({ ...KOLO, id: 'terasa', name: 'Kolo on the Terrace', sub: 'Kolo · accordion and frula', bpm: 148, key: 'D', scale: 'major', lo: 62, lead: 'harmonika', second: 'frula', low: 'frula', chordInst: 'basovi', gain: 1.18,
    parts: {
      A: { chords: ['D', 'D', 'A7', 'A7', 'G', 'D', 'A7', 'D'], bars: ['3 4 5 . 5 6 5 4', '3 . 5 . 8 . 5 .', '4 5 6 . 6 7 6 5', '4 . 5 . 9 . 7 .', '8 7 8 9 8 7 6 8', '5 4 5 6 5 4 3 5', '2 3 4 5 6 5 4 2', '3 . 1 . 1 . - .'] },
      B: { chords: ['Bm', 'F#m', 'G', 'A7', 'Bm', 'G', 'A7', 'D'], bars: ['8 . 6 . 3 4 5 6', '5 . 3 . 0 1 2 3', '4 . 4 5 6 5 4 3', '2 . 2 3 4 3 2 0', '6 7 8 7 6 5 6 8', '6 5 4 5 6 8 6 4', '5 4 3 4 2 3 4 2', '1 . 5 . 1 . - .'] },
    } }),
  folk({ ...KOLO, id: 'frula', name: 'Shepherd of Avala', sub: 'Kolo · frula', bpm: 128, key: 'A', scale: 'minor', lo: 69, lead: 'frula', second: null, low: 'harmonika', chordInst: 'zica', gain: 1.09,
    parts: {
      A: { chords: ['Am', 'Am', 'G', 'G', 'Am', 'Am', 'E7', 'Am'], bars: ['5 . 5 6 5 4 3 4', '5 . 8 . 5 . - .', '4 . 4 5 4 3 2 3', '4 . 7 . 4 . - .', '3 4 5 4 3 2 1 2', '3 2 1 #0 1 . 3 .', '2 3 4 3 2 1 #0 2', '1 . 1 . 1 . - .'] },
      B: { chords: ['C', 'C', 'G', 'G', 'Dm', 'Am', 'E7', 'Am'], bars: ['10 . 9 8 7 . 5 .', '5 7 10 9 8 7 5 .', '9 . 8 7 4 . 4 .', '7 6 5 4 2 4 7 .', '8 . 6 . 4 5 6 8', '5 . 3 . 1 2 3 5', '4 3 2 1 #0 1 2 #0', '1 . 5 3 1 . - .'] },
    } }),
  folk({ ...KOLO, id: 'salas', name: 'Vojvodina Farmstead', sub: 'Kolo · tamburica', bpm: 134, key: 'F', scale: 'major', lo: 65, lead: 'prim', second: 'prim2', low: 'prim', chordInst: 'zica', gain: 1.02,
    parts: {
      A: { chords: ['F', 'F', 'C7', 'F', 'Bb', 'F', 'C7', 'F'], bars: ['5 5 6 5 3 . 1 .', '3 3 4 3 1 . -2 .', '2 2 3 4 5 . 4 .', '3 4 3 2 1 . 3 .', '6 6 8 6 4 . 6 .', '5 5 6 5 3 . 1 .', '2 3 4 2 0 2 -2 0', '1 . 3 . 1 . - .'] },
      B: { chords: ['F', 'F', 'C7', 'C7', 'Dm', 'Bb', 'C7', 'F'], bars: ['8 . 10 . 9 8 7 8', '5 . 5 . 5 6 5 3', '9 . 11 . 10 9 8 9', '7 . 5 . 5 . - .', '8 9 10 8 6 8 10 8', '4 5 6 8 10 8 6 4', '5 7 9 7 4 5 2 0', '1 3 5 3 1 . - .'] },
    } }),

  folk({ ...TRUBA, feel: 'kolo', id: 'zora', name: 'Brass at Dawn', sub: 'Trubači · western kolo', bpm: 146, key: 'Bb', scale: 'major', lo: 62, gain: 1.22,
    parts: {
      A: { chords: ['Bb', 'Bb', 'F7', 'F7', 'F7', 'F7', 'Bb', 'Bb'], bars: ['5 . 5 5 5 6 5 3', '1 . 3 . 5 . - .', '4 . 4 4 4 5 4 2', '0 . 2 . 4 . - .', '7 6 5 4 5 4 3 2', '4 3 2 0 2 . 4 .', '3 5 8 5 3 5 3 1', '1 . 1 1 1 . - .'] },
      B: { chords: ['Eb', 'Bb', 'F7', 'Bb', 'Eb', 'Bb', 'F7', 'Bb'], bars: ['8 . . 6 8 . 10 .', '8 7 6 5 3 . . .', '7 . . 5 7 . 9 .', '8 7 8 9 8 . 5 .', '10 9 8 6 8 6 4 6', '5 6 5 3 5 3 1 3', '2 3 4 5 6 7 9 7', '8 . 8 8 8 . - .'] },
    } }),
  folk({ ...TRUBA, feel: 'cocek', id: 'satra', name: 'Čoček Under the Tent', sub: 'Trubači · southern čoček', bpm: 112, key: 'D', scale: 'hijaz', lo: 62, gain: 1.34, form: 'AABBAB',
    parts: {
      A: { chords: ['D', 'D', 'Cm', 'D'], bars: ['1 . 2 3 . 3 4 3 2 . 3 2 1 . . .', '3 . 4 5 . 5 6 5 4 . 5 4 3 . . .', '4 . 5 6 . 5 4 3 4 3 2 . 0 . 2 .', '1 . . 3 2 1 2 . 1 . . . - . . .'] },
      B: { chords: ['D', 'Gm', 'Cm', 'D'], bars: ['8 . . 8 9 8 7 6 5 . . 6 7 6 5 .', '4 . 4 5 6 . 8 . 6 5 4 . 4 . . .', '7 . 6 5 4 . 5 4 2 . 3 4 2 . 0 .', '1 3 2 1 5 4 3 2 1 . . . - . . .'] },
    } }),
  folk({ ...TRUBA, feel: 'devetka', id: 'devetka', name: 'Nine and a Half Steps', sub: 'Trubači · 9/8 from the south', bpm: 124, key: 'A', scale: 'hijaz', lo: 57, gain: 1.34, form: 'AABBAB',
    parts: {
      A: { chords: ['A', 'A', 'Gm', 'A'], bars: ['5 . 4 . 3 . 4 . 5 . 3 . 2 . 1 . . .', '3 . 4 . 5 . 6 . 5 . 4 . 3 . 5 . . .', '4 . 5 . 6 . 7 . 6 . 4 . 2 . 4 . 2 .', '3 4 3 2 1 . 2 . 3 . 2 . 1 . . . - .'] },
      B: { chords: ['Dm', 'A', 'Gm', 'A'], bars: ['8 . 8 . 6 . 8 . 4 . 6 . 8 . 6 . 4 .', '5 6 5 4 3 . 5 . 3 . 1 . 3 . 5 . 3 .', '7 . 6 . 4 . 2 . 4 . 2 . 0 . 2 . 4 .', '3 . 2 . 1 . 2 . 1 . 0 . 1 . . . - .'] },
    } }),
  folk({ ...TRUBA, feel: 'sedmica', id: 'svatovi', name: 'The Guests Are Coming', sub: 'Trubači · slow wedding 7/8', bpm: 100, key: 'G', scale: 'minor', lo: 62, gain: 1.28, form: 'AABBAB',
    parts: {
      A: { chords: ['Gm', 'Gm', 'Cm', 'Gm'], bars: ['5 . . 4 3 . 4 . 5 . 6 . 5 .', '8 . . . 7 . 5 . . . 4 . 5 .', '6 . . 5 4 . 5 . 6 . 4 . . .', '5 4 3 . 1 . 3 . . . - . . .'] },
      B: { chords: ['F', 'Eb', 'D7', 'Gm'], bars: ['9 . . 8 7 . 8 . 9 . 11 . 9 .', '8 . . 7 6 . 8 . 10 . 8 . . .', '5 . . #7 9 . #7 . 5 . 4 . 2 .', '3 . . 2 1 . 2 . 1 . . . - .'] },
    } }),
];

// ---------- instruments ----------
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const o = (ctx, type, f, cents = 0) => { const x = ctx.createOscillator(); x.type = type; x.frequency.value = f; x.detune.value = cents; return x; };
const filt = (ctx, type, f, q = 0.7) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
const gainOf = (ctx, v) => { const x = ctx.createGain(); x.gain.value = v; return x; };
function shape(ctx, t, d, peak, a, rel) { const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + Math.max(a, d)); g.gain.setTargetAtTime(0, t + Math.max(a, d), rel); return g; }
const noises = new WeakMap();
function noise(ctx, t, end) {
  let b = noises.get(ctx);
  if (!b) { b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noises.set(ctx, b); }
  const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(t, Math.random() * 0.9); s.stop(end); return s;
}
const run = (list, t, end) => list.forEach((x) => { x.start(t); x.stop(end); });

// a brass voice: the sound opens up as the note is blown, with a small scoop up into the pitch
function brass(ctx, out, send, t, n, d, v, { level, open, cents, vib = 0 }) {
  const f = hz(n), end = t + d + 0.18, lp = filt(ctx, 'lowpass', f * 1.5, 1.1), g = shape(ctx, t, d, level * v, 0.018, 0.035);
  lp.frequency.setValueAtTime(f * 1.4, t); lp.frequency.linearRampToValueAtTime(Math.min(9000, f * open * (0.6 + v * 0.5)), t + 0.045); lp.frequency.setTargetAtTime(Math.min(7000, f * open * 0.6), t + 0.06, 0.12);
  const osc = cents.map((c) => { const x = o(ctx, 'sawtooth', f, c); x.detune.setValueAtTime(c - 45, t); x.detune.linearRampToValueAtTime(c, t + 0.04); x.connect(lp); return x; });
  if (vib && d > 0.28) { const l = o(ctx, 'sine', 6.2), lg = ctx.createGain(); lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(vib, t + 0.3); l.connect(lg); osc.forEach((x) => lg.connect(x.detune)); osc.push(l); }
  lp.connect(g); g.connect(out); g.connect(send); run(osc, t, end);
}

export const FOLK_INST = {
  // accordion: three reeds, two of them slightly out of tune with the first
  harmonika(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 0.12, lp = filt(ctx, 'lowpass', 5200, 0.5), g = shape(ctx, t, d, 0.06 * v, 0.012, 0.022);
    const reeds = [o(ctx, 'square', f, 0), o(ctx, 'sawtooth', f, 13), o(ctx, 'sawtooth', f, -12)];
    reeds.forEach((x) => x.connect(lp)); lp.connect(g); g.connect(out); g.connect(send); run(reeds, t, end);
  },
  // second players use fewer reeds and horns: they sit behind the first, and phones have less to do
  harmonika2(ctx, out, send, t, n, d, v) {
    const lp = filt(ctx, 'lowpass', 3600), g = shape(ctx, t, d, 0.08 * v, 0.012, 0.022), a = o(ctx, 'sawtooth', hz(n), 7);
    a.connect(lp).connect(g); g.connect(out); g.connect(send); run([a], t, t + d + 0.12);
  },
  prim2(ctx, out, send, t, n, d, v) { FOLK_INST.zica(ctx, out, send, t, n, d, v * 1.6); },
  krilnica2(ctx, out, send, t, n, d, v) { brass(ctx, out, send, t, n, d, v, { level: 0.11, open: 6, cents: [4] }); },
  basovi(ctx, out, send, t, n, d, v) { // the left hand's short chords
    const f = hz(n), end = t + d + 0.15, lp = filt(ctx, 'lowpass', 2400), g = shape(ctx, t, d * 0.7, 0.036 * v, 0.008, 0.02), a = [o(ctx, 'sawtooth', f, -6)];
    a.forEach((x) => x.connect(lp)); lp.connect(g).connect(out); run(a, t, end);
  },
  frula(ctx, out, send, t, n, d, v) { // a small wooden flute: breathy, chirps into the note
    const f = hz(n + 12), end = t + d + 0.15, g = shape(ctx, t, d, 0.12 * v, 0.016, 0.03);
    const a = o(ctx, 'sine', f), b = o(ctx, 'triangle', f * 2), bg = gainOf(ctx, 0.16);
    a.frequency.setValueAtTime(f * 1.03, t); a.frequency.linearRampToValueAtTime(f, t + 0.03);
    const ns = noise(ctx, t, end), bp = filt(ctx, 'bandpass', f * 1.5, 2), ng = gainOf(ctx, 0.3);
    a.connect(g); b.connect(bg).connect(g); ns.connect(bp).connect(ng).connect(g); g.connect(out); g.connect(send); run([a, b], t, end);
  },
  prim(ctx, out, send, t, n, d, v) { // tamburica: double strings, long notes are played tremolo
    const f = hz(n), hits = d > 0.2 ? Math.max(2, Math.round(d / 0.075)) : 1, step = d / hits;
    for (let k = 0; k < hits; k++) {
      const at = t + k * step, end = at + 0.4, a = [o(ctx, 'sawtooth', f, -4), o(ctx, 'triangle', f, 5)], lp = filt(ctx, 'lowpass', f * 7), g = ctx.createGain();
      lp.frequency.setValueAtTime(Math.min(11000, f * 9), at); lp.frequency.setTargetAtTime(f * 2, at, 0.05);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.2 * v * (k ? 0.72 : 1), at + 0.002); g.gain.setTargetAtTime(0, at + 0.003, hits > 1 && k < hits - 1 ? 0.05 : 0.09);
      a.forEach((x) => x.connect(lp)); lp.connect(g); g.connect(out); g.connect(send); run(a, at, end);
    }
  },
  zica(ctx, out, send, t, n, d, v) { // strummed off-beat chord
    const f = hz(n), a = o(ctx, 'sawtooth', f), lp = filt(ctx, 'lowpass', f * 5), g = ctx.createGain(), at = t + (n % 5) * 0.003;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.075 * v, at + 0.002); g.gain.setTargetAtTime(0, at + 0.004, 0.04);
    a.connect(lp).connect(g).connect(out); run([a], at, at + 0.3);
  },
  berda(ctx, out, send, t, n, d, v) { // plucked double bass
    const f = hz(n), a = o(ctx, 'triangle', f), b = o(ctx, 'sine', f), lp = filt(ctx, 'lowpass', 520), g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.17 * v, t + 0.006); g.gain.setTargetAtTime(0, t + 0.02, 0.11);
    a.connect(lp); b.connect(lp); lp.connect(g).connect(out); run([a, b], t, t + 0.7);
  },
  krilnica(ctx, out, send, t, n, d, v) { brass(ctx, out, send, t, n, d, v, { level: 0.078, open: 6.5, cents: [-7, 6], vib: 22 }); }, // flugelhorns
  tenor(ctx, out, send, t, n, d, v) { brass(ctx, out, send, t, n, d, v, { level: 0.11, open: 6, cents: [-5, 5], vib: 14 }); },
  peck(ctx, out, send, t, n, d, v) { brass(ctx, out, send, t, n, d * 0.55, v, { level: 0.03, open: 4.5, cents: [0] }); },
  helikon(ctx, out, send, t, n, d, v) { brass(ctx, out, send, t, n, d * 0.8, v, { level: 0.13, open: 5, cents: [-3, 3] }); },
  goc(ctx, out, send, t, n, d, v) { // big two-headed drum, the heavy side
    const a = o(ctx, 'sine', 105), g = ctx.createGain(), ns = noise(ctx, t, t + 0.12), lp = filt(ctx, 'lowpass', 900), ng = ctx.createGain();
    a.frequency.setValueAtTime(105, t); a.frequency.exponentialRampToValueAtTime(52, t + 0.09);
    g.gain.setValueAtTime(0.27 * v, t); g.gain.setTargetAtTime(0, t + 0.02, 0.1); ng.gain.setValueAtTime(0.12 * v, t); ng.gain.setTargetAtTime(0, t, 0.015);
    a.connect(g); ns.connect(lp).connect(ng).connect(g); g.connect(out); g.connect(send); ng.connect(out); run([a], t, t + 0.6);
  },
  softgoc(ctx, out, send, t, n, d, v) { FOLK_INST.goc(ctx, out, send, t, n, d, v * 0.38); },
  prut(ctx, out, send, t, n, d, v) { // the thin stick on the other side
    const ns = noise(ctx, t, t + 0.12), bp = filt(ctx, 'bandpass', 3400, 1.2), g = ctx.createGain(); g.gain.setValueAtTime(0.1 * v, t); g.gain.setTargetAtTime(0, t + 0.002, 0.014);
    ns.connect(bp).connect(g).connect(out);
  },
  dobos(ctx, out, send, t, n, d, v) {
    const ns = noise(ctx, t, t + 0.2), hp = filt(ctx, 'highpass', 1500), g = ctx.createGain(); g.gain.setValueAtTime(0.075 * v, t); g.gain.setTargetAtTime(0, t + 0.004, 0.03);
    ns.connect(hp).connect(g); g.connect(out); g.connect(send);
  },
};
