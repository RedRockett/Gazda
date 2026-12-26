// GAZDA background music: lo-fi, ambient, kolo and trubači (folk.js), generated live with the Web Audio API.
// Every track has a fixed character (key, tempo, chords, instruments), but each time it loops the
// details are composed anew (melodies, drum fills, voicings, which parts play), so the music keeps
// changing over a long game. No audio files: nothing to download or license.

import { FOLK_TRACKS, FOLK_INST } from './folk.js'; // kolo and trubači

// ---------- music theory ----------
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function midi(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const QUALITY = {
  '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], m11: [0, 3, 7, 10, 14, 17],
  9: [0, 4, 7, 10, 14], maj9: [0, 4, 7, 11, 14], 13: [0, 4, 10, 14, 21], add9: [0, 4, 7, 14], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], sus2: [0, 2, 7],
};
function parseChord(sym) {
  const [main, slash] = sym.split('/');
  const m = /^([A-G])(#|b)?(.*)$/.exec(main);
  const pc = (l, acc) => (PC[l] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + 12) % 12;
  const root = pc(m[1], m[2]);
  const iv = QUALITY[m[3]];
  if (!iv) throw new Error(`bad chord ${sym}`);
  let bass = root;
  if (slash) { const b = /^([A-G])(#|b)?$/.exec(slash); bass = pc(b[1], b[2]); }
  return { root, iv, bass };
}
const place = (pc, lo) => lo + ((pc - lo) % 12 + 12) % 12;
function voice(sym, lo, rootless = false) {
  const { root, iv } = parseChord(sym);
  const ivs = rootless && iv.length >= 4 ? iv.slice(1) : iv;
  return [...new Set(ivs.map((i) => place((root + i) % 12, lo)))].sort((a, b) => a - b);
}
const chordPCs = (sym) => { const { root, iv } = parseChord(sym); return iv.map((i) => (root + i) % 12); };
const bassNote = (sym, lo) => place(parseChord(sym).bass, lo);

// small seeded random generator, so a loop can be re-created exactly
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];

// ---------- lo-fi ----------
const KEYS_RHYTHMS = [[[0, 3.5]], [[0, 2.4], [2.5, 1.4]], [[0, 1.4], [1.5, 1], [3, 0.9]], [[0, 0.9], [1.5, 2.4]], [[-0.25, 2.2], [2.5, 1.4]]];
const KICKS = [[0, 2.5], [0, 1.75, 2.5], [0, 0.75, 2.5], [0, 2, 2.75], [0, 2.5, 3.25]];
const MOTIFS = [ // rhythm templates for two-bar phrases (start beat, length)
  [[0, 1], [1, 0.5], [1.5, 1.5], [4, 2]], [[0.5, 0.5], [1, 0.5], [1.5, 1], [3, 1], [4.5, 2.5]], [[0, 1.5], [2, 0.5], [2.5, 0.5], [3, 1], [5, 2]],
  [[1, 0.5], [1.5, 0.5], [2, 2], [5, 0.5], [5.5, 1.5]], [[0, 0.75], [0.75, 0.75], [1.5, 2.5], [6, 1.5]], [[0, 3], [4, 0.5], [4.5, 0.5], [5, 2]],
];
function pentatonic(rootPc, minor) { const iv = minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]; return iv.map((i) => (rootPc + i) % 12); }
function scaleNotes(pcs, lo, hi) { const out = []; for (let n = lo; n <= hi; n++) if (pcs.includes(n % 12)) out.push(n); return out; }

function lofi({ id, name, sub, bpm, prog, key, minor = false, lead = 'vibes', cutoff = 3400, rain = false, keys = 'rhodes', swing = 0.1 }) {
  const bars = prog.length * (prog.length <= 4 ? 2 : 1); // 8 bars per loop
  const chords = Array.from({ length: bars }, (_, b) => prog[b % prog.length]);
  const scale = scaleNotes(pentatonic(PC[key[0]] + (key[1] === 'b' ? -1 : key[1] === '#' ? 1 : 0), minor), 64, 84);
  const swingT = (t) => { const f = t % 1; return f > 0.45 && f < 0.55 ? t + swing : (f > 0.2 && f < 0.3) || (f > 0.7 && f < 0.8) ? t + swing / 2 : t; };
  return {
    id, name, style: sub, kind: 'Lo-fi', bpm, bars, length: bars * 4, cutoff, crackle: true, rain, reverb: 0.25, gain: 0.82,
    gen(loop, seed) {
      const r = rng(seed * 7919 + loop * 104729 + 17);
      const ev = [];
      // arrangement: an intro on the first loop, a breakdown every fourth loop, sometimes no melody
      const section = loop === 0 ? 'intro' : loop % 4 === 3 ? 'break' : 'full';
      const drums = section !== 'intro', kicks = section === 'full', melody = section !== 'intro' && r() < 0.75;
      ev.push({ t: 0, d: bars * 4, i: 'vinyl', v: 1 });
      if (rain) ev.push({ t: 0, d: bars * 4, i: 'rain', v: 1 });
      const kickPat = pick(r, KICKS);
      chords.forEach((sym, b) => {
        const t0 = b * 4;
        // keys: a held, slightly strummed chord, rhythm varies per bar
        const vc = voice(sym, pick(r, [52, 53, 55]), true);
        for (const [t, d] of pick(r, KEYS_RHYTHMS)) {
          vc.forEach((n, k) => ev.push({ t: Math.max(0, t0 + t + k * 0.03), d, i: keys, n, v: 0.5 + r() * 0.2 }));
        }
        // bass
        const root = bassNote(sym, 36), next = bassNote(chords[(b + 1) % bars], 36);
        ev.push({ t: t0, d: 1.6, i: 'lbass', n: root, v: 0.9 });
        if (r() < 0.5) ev.push({ t: swingT(t0 + 2.5), d: 1, i: 'lbass', n: place((parseChord(sym).root + 7) % 12, 36), v: 0.6 });
        else ev.push({ t: t0 + 2, d: 1.2, i: 'lbass', n: root, v: 0.7 }, { t: swingT(t0 + 3.5), d: 0.45, i: 'lbass', n: next - 1 >= 36 ? next - 1 : next + 11, v: 0.5 });
        // drums
        if (drums) {
          if (kicks) for (const k of kickPat) ev.push({ t: swingT(t0 + k), i: 'lkick', v: k === 0 ? 0.9 : 0.7 });
          ev.push({ t: t0 + 1, i: 'lsnare', v: 0.8 }, { t: t0 + 3, i: 'lsnare', v: 0.8 });
          if (r() < 0.3) ev.push({ t: swingT(t0 + 3.75), i: 'lsnare', v: 0.25 });
          const sixteen = r() < 0.25;
          for (let k = 0; k < (sixteen ? 16 : 8); k++) {
            const t = sixteen ? k / 4 : k / 2;
            if (r() < 0.08) continue;
            ev.push({ t: swingT(t0 + t), i: 'lhat', v: (t % 1 === 0 ? 0.7 : 0.45) * (0.8 + r() * 0.4) });
          }
          if (b % 4 === 3 && r() < 0.5) ev.push({ t: swingT(t0 + 3.5), i: 'lhat', v: 0.9, open: true });
        }
      });
      // melody: two-bar phrases answered by a variation (call and response)
      if (melody) {
        let idx = Math.floor(scale.length / 2);
        for (let ph = 0; ph < bars / 4; ph++) {
          const motif = pick(r, MOTIFS);
          const notes = motif.map(([t, d], k) => {
            const sym = chords[ph * 4 + Math.floor(t / 4)];
            const tones = chordPCs(sym);
            idx = Math.max(0, Math.min(scale.length - 1, idx + pick(r, [-2, -1, -1, 0, 1, 1, 2])));
            let n = scale[idx];
            if (t % 2 === 0) { const close = scale.filter((x) => tones.includes(x % 12)).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0]; if (close) n = close; }
            return { t, d, n, k };
          });
          for (const rep of [0, 1]) {
            const base = ph * 16 + rep * 8;
            notes.forEach(({ t, d, n, k }) => {
              let note = n;
              if (rep === 1 && k === notes.length - 1) { const sym = chords[(ph * 4 + 3) % bars]; note = scale.filter((x) => chordPCs(sym).includes(x % 12)).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0] ?? n; }
              if (rep === 1 && r() < 0.2) return; // leave some space in the answer
              ev.push({ t: swingT(base + t), d, i: lead, n: note, v: 0.7 + r() * 0.2 });
            });
          }
        }
      }
      return ev;
    },
  };
}

// ---------- ambient ----------
function ambient({ id, name, sub, prog, key, minor = false, layer = null, pulse = false, sparkle = 0.6, bpm = 60 }) {
  const bars = prog.length * 2;
  const scale = scaleNotes(pentatonic(PC[key[0]] + (key[1] === 'b' ? -1 : key[1] === '#' ? 1 : 0), minor), 72, 91);
  return {
    id, name, style: sub, kind: 'Ambient', bpm, bars, length: bars * 4, cutoff: 9000, crackle: false, reverb: 0.7, gain: 1.6,
    gen(loop, seed) {
      const r = rng(seed * 6007 + loop * 86243 + 5);
      const ev = [];
      if (layer) ev.push({ t: 0, d: bars * 4, i: layer, v: 1 });
      const dense = sparkle * (0.6 + r() * 0.8);
      prog.forEach((sym, c) => {
        const t0 = c * 8;
        // wide, slowly swelling pad, re-voiced every loop
        for (const n of voice(sym, pick(r, [48, 50, 52, 53]))) ev.push({ t: t0, d: 8.6, i: 'apad', n, v: 0.8 });
        if (r() < 0.7) for (const n of voice(sym, 60).slice(0, 2)) ev.push({ t: t0 + 0.5, d: 8, i: 'air', n: n + 12, v: 0.6 });
        ev.push({ t: t0, d: 8.4, i: 'drone', n: bassNote(sym, 33), v: 0.8 });
        if (pulse) for (let k = 0; k < 8; k++) ev.push({ t: t0 + k, d: 0.9, i: 'apulse', n: bassNote(sym, 45), v: k % 4 === 0 ? 0.8 : 0.45 });
        // sparkles: a few bell notes drifting over the chord
        const tones = chordPCs(sym);
        for (let b = 0; b < 8; b += 0.5) {
          if (r() > dense * 0.22) continue;
          const pool = scale.filter((x) => r() < 0.6 || tones.includes(x % 12));
          ev.push({ t: t0 + b, d: 2, i: pick(r, ['abell', 'abell', 'kalimba']), n: pick(r, pool.length ? pool : scale), v: 0.4 + r() * 0.4 });
        }
      });
      return ev;
    },
  };
}

export const TRACKS = [
  lofi({ id: 'kafana3am', name: 'Kafana at 3 AM', sub: 'Lo-fi · Rhodes and vibraphone', bpm: 72, key: 'C', prog: ['Dm9', 'G13', 'Cmaj9', 'Am9'], lead: 'vibes', cutoff: 3000 }),
  lofi({ id: 'dorcolrain', name: 'Rainy Dorćol', sub: 'Lo-fi · rain on the window', bpm: 78, key: 'A', minor: true, prog: ['Am9', 'Fmaj7', 'Dm9', 'Em7'], lead: 'kalimba', rain: true, cutoff: 2800 }),
  lofi({ id: 'skadarlija', name: 'Skadarlija Stroll', sub: 'Lo-fi · nylon guitar', bpm: 84, key: 'C', prog: ['Fmaj7', 'Em7', 'Dm7', 'Cmaj7'], lead: 'guitar', cutoff: 3600 }),
  lofi({ id: 'tram2', name: 'Tram No. 2', sub: 'Lo-fi · flute and keys', bpm: 80, key: 'Eb', prog: ['Ebmaj7', 'Cm9', 'Fm9', 'Bb13'], lead: 'flute', cutoff: 3200 }),
  lofi({ id: 'adasunday', name: 'Ada Sunday', sub: 'Lo-fi · kalimba', bpm: 86, key: 'G', prog: ['Gmaj9', 'Em9', 'Cmaj9', 'D9'], lead: 'kalimba', cutoff: 3800 }),
  lofi({ id: 'zemun', name: 'Zemun Quay', sub: 'Lo-fi · late-evening vibes', bpm: 74, key: 'F', prog: ['Bbmaj7', 'Am7', 'Gm9', 'C9'], lead: 'vibes', cutoff: 3000 }),
  lofi({ id: 'kalemegdan', name: 'Coffee at Kalemegdan', sub: 'Lo-fi · soft piano', bpm: 88, key: 'C', prog: ['Cmaj9', 'Am9', 'Fmaj9', 'G13'], lead: 'piano', keys: 'piano', cutoff: 4200 }),
  lofi({ id: 'bus26', name: 'Late Bus 26', sub: 'Lo-fi · night flute', bpm: 70, key: 'F', minor: true, prog: ['Fm9', 'Dbmaj7', 'Bbm9', 'C7'], lead: 'flute', cutoff: 2600 }),
  lofi({ id: 'nightbank', name: 'Night Shift at the Bank', sub: 'Lo-fi · jazzy guitar', bpm: 76, key: 'D', prog: ['Em9', 'A13', 'Dmaj9', 'Bm9'], lead: 'guitar', cutoff: 3300 }),
  ambient({ id: 'danube', name: 'Danube Drift', sub: 'Ambient · slow water', key: 'D', prog: ['Dmaj9', 'Bm9', 'Gmaj9', 'Aadd9'], layer: 'water' }),
  ambient({ id: 'avalafog', name: 'Avala Fog', sub: 'Ambient · dark and misty', key: 'C', minor: true, prog: ['Cm9', 'Abmaj7', 'Ebmaj7', 'Bbadd9'], layer: 'wind', sparkle: 0.4 }),
  ambient({ id: 'fruska', name: 'Fruška Gora Morning', sub: 'Ambient · bright meadow', key: 'F', prog: ['Fmaj9', 'Cadd9', 'Dm9', 'Bbmaj7'], sparkle: 0.9 }),
  ambient({ id: 'savanight', name: 'Sava Night', sub: 'Ambient · city at night', key: 'A', minor: true, prog: ['Am9', 'Fmaj7', 'Cmaj7', 'Gadd9'], pulse: true }),
  ambient({ id: 'usce', name: 'Ušće Lights', sub: 'Ambient · gentle pulse', key: 'E', prog: ['Emaj9', 'C#m9', 'Amaj9', 'Badd9'], pulse: true, sparkle: 0.7 }),
  ambient({ id: 'snow', name: 'Snow on Knez Mihailova', sub: 'Ambient · music box', key: 'G', prog: ['Gmaj7', 'Em9', 'Cmaj7', 'Dadd9'], sparkle: 1.2 }),
  ambient({ id: 'kosancic', name: 'Kosančićev Venac Rain', sub: 'Ambient · rain and pads', key: 'Bb', prog: ['Bbmaj7', 'Gm9', 'Ebmaj7', 'Fadd9'], layer: 'rain' }),
  ...FOLK_TRACKS,
];
// The styles in the player. Each can be switched on or off; kolo and trubači wait until somebody asks for them.
export const KINDS = [...new Set(TRACKS.map((t) => t.kind))];
const DEFAULT_KINDS = { 'Lo-fi': true, Ambient: true, Kolo: false, 'Trubači': false };

// ---------- instruments ----------
const buffers = new WeakMap(); // per AudioContext: noise, vinyl crackle
function bufs(ctx) {
  let b = buffers.get(ctx);
  if (!b) {
    const sr = ctx.sampleRate;
    const noise = ctx.createBuffer(1, sr * 2, sr);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    // vinyl: soft hiss plus random clicks and pops
    const vinyl = ctx.createBuffer(1, sr * 4, sr);
    const vd = vinyl.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < vd.length; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.08; vd[i] = lp * 0.12; }
    for (let k = 0; k < 40; k++) {
      const at = Math.floor(Math.random() * (vd.length - 400)), amp = 0.15 + Math.random() * 0.6;
      for (let j = 0; j < 300; j++) vd[at + j] += (Math.random() * 2 - 1) * amp * Math.exp(-j / 25);
    }
    b = { noise, vinyl };
    buffers.set(ctx, b);
  }
  return b;
}
function osc(ctx, type, f, detune = 0) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; return o; }
function env(ctx, t, dur, peak, a, sus, decay, rel) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  if (sus < 1) g.gain.setTargetAtTime(peak * sus, t + a, decay);
  g.gain.setTargetAtTime(0, t + Math.max(a, dur), rel);
  return g;
}
const wob = () => (Math.random() - 0.5) * 14; // tape: every note a few cents off

const INST = {
  rhodes(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 1.5, dt = wob();
    const c = osc(ctx, 'sine', f, dt), m = osc(ctx, 'sine', f, dt), mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 1.1 * v, t); mg.gain.setTargetAtTime(f * 0.12, t, 0.3);
    m.connect(mg).connect(c.frequency);
    const trem = osc(ctx, 'sine', 4.2), tg = ctx.createGain(), mix = ctx.createGain();
    tg.gain.value = 0.12; mix.gain.value = 0.88; trem.connect(tg).connect(mix.gain);
    const g = env(ctx, t, d, 0.11 * v, 0.008, 0.4, 0.6, 0.35);
    c.connect(g).connect(mix); mix.connect(out); mix.connect(send);
    for (const o of [c, m, trem]) { o.start(t); o.stop(end); }
  },
  piano(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 1.6, dt = wob();
    const c = osc(ctx, 'sine', f, dt), m = osc(ctx, 'sine', f, dt), mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.9, t); mg.gain.setTargetAtTime(f * 0.2, t, 0.1);
    m.connect(mg).connect(c.frequency);
    const h = osc(ctx, 'triangle', f * 2, dt), hg = ctx.createGain(); hg.gain.value = 0.12;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.1 * v, t + 0.004);
    g.gain.setTargetAtTime(0.035 * v, t + 0.004, 0.35); g.gain.setTargetAtTime(0, t + d, 0.15);
    c.connect(g); h.connect(hg).connect(g); g.connect(out); g.connect(send);
    for (const o of [c, m, h]) { o.start(t); o.stop(end); }
  },
  vibes(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 2.5;
    const c = osc(ctx, 'sine', f), m = osc(ctx, 'sine', f * 4), mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.7, t); mg.gain.setTargetAtTime(0, t, 0.1);
    m.connect(mg).connect(c.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13 * v, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, Math.max(0.4, d * 0.6));
    c.connect(g); g.connect(out); g.connect(send);
    for (const o of [c, m]) { o.start(t); o.stop(end); }
  },
  kalimba(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + 1.6;
    const c = osc(ctx, 'sine', f), m = osc(ctx, 'sine', f * 5.4), mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.5, t); mg.gain.setTargetAtTime(0, t, 0.03);
    m.connect(mg).connect(c.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.14 * v, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, 0.35);
    c.connect(g); g.connect(out); g.connect(send);
    for (const o of [c, m]) { o.start(t); o.stop(end); }
  },
  flute(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 0.8;
    const a = osc(ctx, 'sine', f, wob()), lfo = osc(ctx, 'sine', 4.8), lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.006, t + 0.4);
    lfo.connect(lg).connect(a.frequency);
    const breath = ctx.createBufferSource(); breath.buffer = bufs(ctx).noise; breath.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 3;
    const bg = ctx.createGain(); bg.gain.value = 0.25;
    const g = env(ctx, t, d, 0.1 * v, 0.09, 0.85, 0.3, 0.15);
    a.connect(g); breath.connect(bp).connect(bg).connect(g); g.connect(out); g.connect(send);
    for (const o of [a, lfo]) { o.start(t); o.stop(end); }
    breath.start(t, Math.random()); breath.stop(end);
  },
  guitar(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + 2;
    const a = osc(ctx, 'triangle', f, wob()), b = osc(ctx, 'sawtooth', f, wob());
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(f * 6, t); lp.frequency.setTargetAtTime(f * 1.5, t, 0.15);
    const bg = ctx.createGain(); bg.gain.value = 0.25;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13 * v, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, Math.min(0.6, d * 0.5 + 0.2));
    a.connect(lp); b.connect(bg).connect(lp); lp.connect(g); g.connect(out); g.connect(send);
    for (const o of [a, b]) { o.start(t); o.stop(end); }
  },
  lbass(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 0.4;
    const a = osc(ctx, 'sine', f), b = osc(ctx, 'triangle', f), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 420;
    const bg = ctx.createGain(); bg.gain.value = 0.35;
    const g = env(ctx, t, d * 0.9, 0.34 * v, 0.012, 0.6, 0.3, 0.08);
    a.connect(lp); b.connect(bg).connect(lp); lp.connect(g).connect(out);
    for (const o of [a, b]) { o.start(t); o.stop(end); }
  },
  lkick(ctx, out, send, t, n, d, v) {
    const o = osc(ctx, 'sine', 110);
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.42 * v, t); g.gain.setTargetAtTime(0, t + 0.02, 0.11);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.6);
  },
  lsnare(ctx, out, send, t, n, d, v) {
    const s = ctx.createBufferSource(); s.buffer = bufs(ctx).noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.13 * v, t); g.gain.setTargetAtTime(0, t + 0.01, 0.07);
    s.connect(bp).connect(lp).connect(g); g.connect(out); g.connect(send);
    s.start(t, Math.random()); s.stop(t + 0.5);
    const o = osc(ctx, 'triangle', 185), og = ctx.createGain();
    og.gain.setValueAtTime(0.07 * v, t); og.gain.setTargetAtTime(0, t, 0.04);
    o.connect(og).connect(out); o.start(t); o.stop(t + 0.25);
  },
  lhat(ctx, out, send, t, n, d, v, e) {
    const s = ctx.createBufferSource(); s.buffer = bufs(ctx).noise;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.03 * v, t); g.gain.setTargetAtTime(0, t + 0.002, e?.open ? 0.09 : 0.018);
    s.connect(hp).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + 0.4);
  },
  // long layers: vinyl crackle, rain, wind, water
  vinyl(ctx, out, send, t, n, d, v) {
    const s = ctx.createBufferSource(); s.buffer = bufs(ctx).vinyl; s.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35 * v, t + 0.5); g.gain.setValueAtTime(0.35 * v, t + d - 0.1); g.gain.linearRampToValueAtTime(0, t + d + 0.3);
    s.connect(hp).connect(g).connect(out); s.start(t, Math.random() * 3); s.stop(t + d + 0.4);
  },
  rain(ctx, out, send, t, n, d, v) {
    const s = ctx.createBufferSource(); s.buffer = bufs(ctx).noise; s.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.03 * v, t + 2); g.gain.setValueAtTime(0.03 * v, t + d - 1); g.gain.linearRampToValueAtTime(0, t + d + 1);
    s.connect(lp).connect(hp).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + d + 1.1);
    // occasional drops on the window
    for (let k = 0; k < d * 1.5; k++) {
      const tt = t + Math.random() * d, o = osc(ctx, 'sine', 1800 + Math.random() * 2500), og = ctx.createGain();
      og.gain.setValueAtTime(0.012 * v, tt); og.gain.setTargetAtTime(0, tt, 0.015);
      o.connect(og).connect(send); o.start(tt); o.stop(tt + 0.1);
    }
  },
  wind(ctx, out, send, t, n, d, v) {
    const s = ctx.createBufferSource(); s.buffer = bufs(ctx).noise; s.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9; bp.frequency.value = 500;
    const lfo = osc(ctx, 'sine', 0.07 + Math.random() * 0.05), lg = ctx.createGain(); lg.gain.value = 300;
    lfo.connect(lg).connect(bp.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 * v, t + 3); g.gain.setValueAtTime(0.05 * v, t + d - 2); g.gain.linearRampToValueAtTime(0, t + d + 2);
    s.connect(bp).connect(g); g.connect(out); g.connect(send);
    s.start(t, Math.random()); s.stop(t + d + 2.1); lfo.start(t); lfo.stop(t + d + 2.1);
  },
  water(ctx, out, send, t, n, d, v) {
    const s = ctx.createBufferSource(); s.buffer = bufs(ctx).noise; s.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const lfo = osc(ctx, 'sine', 0.18), lg = ctx.createGain(); lg.gain.value = 0.015 * v;
    const g = ctx.createGain(); g.gain.value = 0.025 * v;
    lfo.connect(lg).connect(g.gain);
    s.connect(lp).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + d + 1); lfo.start(t); lfo.stop(t + d + 1);
  },
  // ambient voices
  apad(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 4;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.5;
    const g = env(ctx, t, d, 0.014 * v, 2.4, 1, 1, 1.6);
    for (const dt of [-8, 0, 7]) { const o = osc(ctx, 'sawtooth', f, dt); o.connect(lp); o.start(t); o.stop(end); }
    const s = osc(ctx, 'sine', f); const sg = ctx.createGain(); sg.gain.value = 1.5; s.connect(sg).connect(lp); s.start(t); s.stop(end);
    lp.connect(g); g.connect(out); g.connect(send);
  },
  air(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 4;
    const a = osc(ctx, 'sine', f), trem = osc(ctx, 'sine', 0.3 + Math.random() * 0.3), tg = ctx.createGain(), mix = ctx.createGain();
    tg.gain.value = 0.5; mix.gain.value = 0.5; trem.connect(tg).connect(mix.gain);
    const g = env(ctx, t, d, 0.03 * v, 3, 1, 1, 2);
    a.connect(g).connect(mix); mix.connect(out); mix.connect(send);
    for (const o of [a, trem]) { o.start(t); o.stop(end); }
  },
  drone(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 3;
    const g = env(ctx, t, d, 0.07 * v, 2.5, 1, 1, 1.5);
    for (const dt of [-4, 4]) { const o = osc(ctx, 'sine', f, dt); o.connect(g); o.start(t); o.stop(end); }
    g.connect(out);
  },
  apulse(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + d + 0.6;
    const a = osc(ctx, 'triangle', f), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = env(ctx, t, d * 0.5, 0.05 * v, 0.03, 0.3, 0.2, 0.2);
    a.connect(lp).connect(g); g.connect(out); g.connect(send); a.start(t); a.stop(end);
  },
  abell(ctx, out, send, t, n, d, v) {
    const f = hz(n), end = t + 4;
    const c = osc(ctx, 'sine', f), m = osc(ctx, 'sine', f * 3.5), mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.8, t); mg.gain.setTargetAtTime(0, t, 0.15);
    m.connect(mg).connect(c.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045 * v, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, 0.9);
    c.connect(g); g.connect(out); g.connect(send);
    for (const o of [c, m]) { o.start(t); o.stop(end); }
  },
  ...FOLK_INST,
};

// Plays events of one loop between two beat positions. Used live and for offline rendering.
export function scheduleEvents(ctx, out, send, events, bpm, fromBeat, toBeat, loopStartTime) {
  const spb = 60 / bpm;
  for (const e of events) {
    if (e.t < fromBeat || e.t >= toBeat) continue;
    INST[e.i](ctx, out, send, loopStartTime + e.t * spb, e.n, (e.d || 0.25) * spb, e.v ?? 0.8, e);
  }
}
export function makeReverb(ctx, seconds = 3.2) {
  const len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
  }
  const conv = ctx.createConvolver(); conv.buffer = buf; return conv;
}
// The signal chain of one track: warm low-pass (lo-fi), reverb send, level
export function trackChain(ctx, master, reverb, track) {
  const bus = ctx.createGain(); bus.gain.value = track.gain || 1;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = track.cutoff; lp.Q.value = 0.5;
  bus.connect(lp).connect(master);
  const send = ctx.createGain(); send.gain.value = (track.reverb ?? 0.35) * (track.gain || 1);
  send.connect(reverb);
  return { bus, send };
}

// ---------- live player with a playlist ----------
const STORE = 'gazda.music3'; // shuffle became the default: older saved settings keep only volume and on/off
const minutesPerTrack = 4;
const loopsOf = (tr) => Math.max(2, Math.round((minutesPerTrack * 60) / (tr.length * 60 / tr.bpm)));

export class MusicPlayer {
  constructor() {
    this.prefs = { on: true, volume: 0.15, track: -1, shuffle: true, kinds: {} };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      if (saved) Object.assign(this.prefs, saved);
      else {
        const old = JSON.parse(localStorage.getItem('gazda.music2'));
        if (old) { if (typeof old.volume === 'number') this.prefs.volume = old.volume; if (old.on === false) this.prefs.on = false; }
      }
    } catch { /* defaults */ }
    this.prefs.kinds = { ...DEFAULT_KINDS, ...this.prefs.kinds };
    if (!this.pool().length) Object.assign(this.prefs.kinds, DEFAULT_KINDS);
    if (!this.pool().includes(this.prefs.track)) { const p = this.pool(); this.prefs.track = p[Math.floor(Math.random() * p.length)]; }
    this.ctx = null; this.session = null; this.listeners = new Set();
    this.timer = null;
    this.seed = Math.floor(Math.random() * 1e6); // a different performance every visit
  }
  save() { try { localStorage.setItem(STORE, JSON.stringify(this.prefs)); } catch { /* ignore */ } this.changed(); }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { for (const fn of this.listeners) fn(this); }
  get playing() { return !!this.session; }
  // the tracks of the styles that are switched on
  pool() { return TRACKS.map((t, i) => i).filter((i) => this.prefs.kinds[TRACKS[i].kind]); }
  // Switching a style on starts it; switching off the one that is playing moves on. One always stays on.
  setKind(kind, on) {
    this.prefs.kinds[kind] = on;
    if (!this.pool().length) { this.prefs.kinds[kind] = true; this.changed(); return false; }
    if (on) { const p = this.pool().filter((i) => TRACKS[i].kind === kind); this.play(p[Math.floor(Math.random() * p.length)]); }
    else if (this.track.kind === kind) { if (this.session) this.next(); else this.prefs.track = this.pool()[0]; }
    this.save();
    return true;
  }
  get track() { return TRACKS[this.prefs.track]; }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 2.5;
      this.master.connect(comp).connect(this.ctx.destination);
      this.reverb = makeReverb(this.ctx);
      this.reverb.connect(this.master);
      this.master.gain.value = this.prefs.volume;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  // Browsers only allow sound after the player has clicked or tapped once.
  armAutoplay() {
    if (!this.prefs.on || this.session) return;
    const go = () => { window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true); if (this.prefs.on && !this.session) this.play(); };
    window.addEventListener('pointerdown', go, true);
    window.addEventListener('keydown', go, true);
  }

  play(index = this.prefs.track) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.stopSession(0.8);
    this.prefs.track = index; this.prefs.on = true; this.save();
    const track = TRACKS[index];
    const { bus, send } = trackChain(ctx, this.master, this.reverb, track);
    // fade in
    const lvl = bus.gain.value; bus.gain.setValueAtTime(0, ctx.currentTime); bus.gain.linearRampToValueAtTime(lvl, ctx.currentTime + 2);
    this.session = { track, bus, send, loopStart: ctx.currentTime + 0.3, loop: 0, beat: 0, spb: 60 / track.bpm, ev: track.gen(0, this.seed + index) };
    this.timer = setInterval(() => this.tick(), 50);
    this.tick();
    this.changed();
  }
  tick() {
    const s = this.session; if (!s) return;
    const ahead = document.hidden ? 1.6 : 0.4;
    const until = this.ctx.currentTime + ahead;
    while (s && this.session === s) {
      const endBeat = Math.min(s.track.length, (until - s.loopStart) / s.spb);
      if (endBeat > s.beat) { scheduleEvents(this.ctx, s.bus, s.send, s.ev, s.track.bpm, s.beat, endBeat, s.loopStart); s.beat = endBeat; }
      if (s.beat < s.track.length) break;
      s.loop++; s.loopStart += s.track.length * s.spb; s.beat = 0;
      s.ev = s.track.gen(s.loop, this.seed + this.prefs.track); // compose the next loop
      if (s.loop >= loopsOf(s.track)) {
        const wait = Math.max(0, (s.loopStart - this.ctx.currentTime) * 1000 - 150);
        clearInterval(this.timer); this.timer = null;
        setTimeout(() => { if (this.session === s) this.next(); }, wait);
        break;
      }
    }
  }
  stopSession(fade = 0.8) {
    const s = this.session; if (!s) return;
    clearInterval(this.timer); this.timer = null;
    const t = this.ctx.currentTime;
    for (const g of [s.bus, s.send]) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade); }
    setTimeout(() => { s.bus.disconnect(); s.send.disconnect(); }, (fade + 5) * 1000);
    this.session = null;
  }
  pause() { this.stopSession(); this.prefs.on = false; this.save(); }
  toggle() { if (this.session) this.pause(); else this.play(); }
  next() {
    const p = this.pool(), at = p.indexOf(this.prefs.track);
    if (this.prefs.shuffle && p.length > 1) { let i; do i = p[Math.floor(Math.random() * p.length)]; while (i === this.prefs.track); this.play(i); } else this.play(p[(at + 1) % p.length]);
  }
  prev() { const p = this.pool(), at = p.indexOf(this.prefs.track); this.play(p[(Math.max(at, 0) - 1 + p.length) % p.length]); }
  setVolume(v) {
    this.prefs.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    try { localStorage.setItem(STORE, JSON.stringify(this.prefs)); } catch { /* ignore */ }
  }
  setShuffle(on) { this.prefs.shuffle = on; this.save(); }
  progress() {
    const s = this.session; if (!s || !this.ctx) return 0;
    const len = s.track.length * s.spb;
    const into = (this.ctx.currentTime - s.loopStart) + s.loop * len;
    return Math.max(0, Math.min(1, into / (len * loopsOf(s.track))));
  }
  durationText(track) {
    const sec = Math.round(track.length * (60 / track.bpm) * loopsOf(track));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
}
