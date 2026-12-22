// Sound effects for game moments, synthesised with Web Audio (no files).
// Every effect has a pool of variants: each time one is picked at random (never the same one twice
// in a row) and its pitch is nudged a little, so long games don't sound repetitive.
// They follow the 🔊 button (stored as 'gazda.sound').

let ctx = null, out = null, room = null;
let volume = 0.7; // the Sound effects volume slider (0–1)
export function setSfxVolume(v) { volume = Math.max(0, Math.min(1, v)); if (out) out.gain.value = 0.8 * volume; }
function audio() {
  try { if (localStorage.getItem('gazda.sound') === 'off') return null; } catch { /* storage blocked */ }
  if (volume <= 0) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3;
    out = ctx.createGain(); out.gain.value = 0.8 * volume;
    out.connect(comp).connect(ctx.destination);
    // a small, warm room so effects don't sound dry
    const len = Math.floor(ctx.sampleRate * 1.1), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4; }
    const conv = ctx.createConvolver(); conv.buffer = buf;
    room = ctx.createGain(); room.gain.value = 0.22;
    room.connect(conv).connect(out);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
let noiseBuf = null;
function noise(c) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s;
}
function send(node, wet = 1) { node.connect(out); if (wet > 0) { const g = ctx.createGain(); g.gain.value = wet; node.connect(g).connect(room); } }
function tone(c, t, freq, dur, { type = 'sine', vol = 0.2, attack = 0.005, glide = null, wet = 0.6 } = {}) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.setTargetAtTime(0, t + attack, dur / 3);
  o.connect(g); send(g, wet);
  o.start(t); o.stop(t + dur * 2 + 0.1);
}
function hiss(c, t, dur, { vol = 0.2, type = 'bandpass', freq = 2000, q = 1, to = null, wet = 0.4, attack = 0.01 } = {}) {
  const s = noise(c), f = c.createBiquadFilter(), g = c.createGain();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.setTargetAtTime(0, t + attack, dur / 3);
  s.connect(f).connect(g); send(g, wet);
  s.start(t, Math.random()); s.stop(t + dur * 2 + 0.1);
}
// FM bell (coins, register bells, chimes)
function bell(c, t, freq, dur, { vol = 0.1, ratio = 3.5, index = 1.2, wet = 0.7 } = {}) {
  const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
  car.frequency.value = freq; mod.frequency.value = freq * ratio;
  mg.gain.setValueAtTime(freq * index, t); mg.gain.setTargetAtTime(0, t, dur / 4);
  mod.connect(mg).connect(car.frequency);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, dur / 3);
  car.connect(g); send(g, wet);
  car.start(t); mod.start(t); car.stop(t + dur * 2 + 0.1); mod.stop(t + dur * 2 + 0.1);
}
// brass-like note
function horn(c, t, freq, dur, { vol = 0.05, wet = 0.5 } = {}) {
  const a = c.createOscillator(), b = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
  a.type = b.type = 'sawtooth'; a.frequency.value = freq; b.frequency.value = freq; b.detune.value = 8;
  lp.type = 'lowpass'; lp.Q.value = 1.4;
  lp.frequency.setValueAtTime(freq * 1.2, t); lp.frequency.linearRampToValueAtTime(freq * 5, t + 0.05); lp.frequency.setTargetAtTime(freq * 3, t + 0.05, 0.1);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.setTargetAtTime(vol * 0.8, t + 0.03, 0.1); g.gain.setTargetAtTime(0, t + dur, 0.05);
  a.connect(lp); b.connect(lp); lp.connect(g); send(g, wet);
  a.start(t); b.start(t); a.stop(t + dur + 0.4); b.stop(t + dur + 0.4);
}

// ---------- variant pools ----------
const last = {};
function play(name, variants, ...args) {
  const c = audio(); if (!c) return;
  let i = Math.floor(Math.random() * variants.length);
  if (variants.length > 1 && i === last[name]) i = (i + 1 + Math.floor(Math.random() * (variants.length - 1))) % variants.length;
  last[name] = i;
  const p = 0.94 + Math.random() * 0.12; // ±6% pitch
  try { variants[i](c, c.currentTime + 0.005, p, ...args); } catch { /* sound is optional */ }
}

const POOLS = {
  // coins landing (payments, salary)
  cash: [
    (c, t, p, n = 4) => { for (let k = 0; k < n; k++) bell(c, t + k * 0.07 + Math.random() * 0.02, (2300 + Math.random() * 1200) * p, 0.25, { vol: 0.05, ratio: 2.76, index: 0.6 }); },
    (c, t, p, n = 4) => { tone(c, t, 180 * p, 0.12, { vol: 0.12, glide: 90, wet: 0.2 }); for (let k = 0; k < n + 2; k++) bell(c, t + 0.03 + k * 0.045, (1800 + Math.random() * 2400) * p, 0.18, { vol: 0.035, ratio: 3.1, index: 0.8 }); },
    (c, t, p) => { hiss(c, t, 0.18, { vol: 0.08, freq: 3200, q: 0.8 }); bell(c, t + 0.12, 2637 * p, 0.5, { vol: 0.06, ratio: 2.5, index: 0.5 }); },
    (c, t, p, n = 4) => { for (let k = 0; k < n; k++) bell(c, t + k * 0.09, [1568, 1976, 2349, 3136][k % 4] * p, 0.35, { vol: 0.045, ratio: 4.1, index: 0.4 }); },
  ],
  // rent: the register
  register: [
    (c, t, p) => { hiss(c, t, 0.05, { vol: 0.22, freq: 3000, q: 2 }); bell(c, t + 0.06, 2637 * p, 0.9, { vol: 0.08, ratio: 2.4 }); bell(c, t + 0.14, 3136 * p, 0.9, { vol: 0.06, ratio: 2.4 }); },
    (c, t, p) => { tone(c, t, 120 * p, 0.15, { type: 'triangle', vol: 0.18, glide: 70, wet: 0.2 }); hiss(c, t + 0.02, 0.12, { vol: 0.1, type: 'lowpass', freq: 1500 }); bell(c, t + 0.1, 2093 * p, 1.1, { vol: 0.09, ratio: 3.0 }); },
    (c, t, p) => { [2093, 2637, 3136].forEach((f, k) => bell(c, t + k * 0.06, f * p, 0.7, { vol: 0.06, ratio: 2.0, index: 0.7 })); hiss(c, t, 0.06, { vol: 0.15, freq: 4000, q: 1.5 }); },
  ],
  // paper notes flying past
  whoosh: [
    (c, t, p) => hiss(c, t, 0.35, { vol: 0.1, freq: 600 * p, to: 3000 * p, q: 0.7 }),
    (c, t, p) => hiss(c, t, 0.5, { vol: 0.08, freq: 2400 * p, to: 500 * p, q: 0.9 }),
    (c, t, p) => { for (let k = 0; k < 5; k++) hiss(c, t + k * 0.05, 0.06, { vol: 0.05, freq: (1800 + k * 300) * p, q: 2 }); },
    (c, t, p) => hiss(c, t, 0.28, { vol: 0.12, type: 'highpass', freq: 1200 * p, to: 4000 * p, q: 0.5, attack: 0.08 }),
  ],
  // rubber stamp
  stamp: [
    (c, t, p) => { tone(c, t, 160 * p, 0.18, { vol: 0.45, glide: 60, wet: 0.3 }); hiss(c, t, 0.08, { vol: 0.22, type: 'lowpass', freq: 900 }); },
    (c, t, p) => { tone(c, t, 120 * p, 0.22, { vol: 0.4, glide: 50, wet: 0.3 }); hiss(c, t, 0.05, { vol: 0.25, freq: 2500, q: 0.8 }); },
    (c, t, p) => { tone(c, t, 180 * p, 0.12, { vol: 0.3, glide: 80 }); tone(c, t + 0.09, 150 * p, 0.16, { vol: 0.42, glide: 55 }); hiss(c, t + 0.09, 0.08, { vol: 0.2, type: 'lowpass', freq: 800 }); },
  ],
  // buying: a short fanfare
  fanfare: [
    (c, t, p) => [[523, 0], [659, 0.09], [784, 0.18], [1047, 0.3]].forEach(([f, d], k) => horn(c, t + d, f * p, k === 3 ? 0.5 : 0.12)),
    (c, t, p) => { horn(c, t, 784 * p, 0.1); horn(c, t + 0.12, 784 * p, 0.1); horn(c, t + 0.24, 1047 * p, 0.55); },
    (c, t, p) => [[392, 0], [523, 0.1], [698, 0.2], [880, 0.3]].forEach(([f, d], k) => horn(c, t + d, f * p, k === 3 ? 0.45 : 0.12, { vol: 0.045 })),
    (c, t, p) => [[587, 0], [622, 0.08], [740, 0.16], [880, 0.24], [1175, 0.36]].forEach(([f, d], k) => horn(c, t + d, f * p, k === 4 ? 0.5 : 0.09, { vol: 0.04 })), // a little Balkan brass lick
  ],
  // a house lands on the board
  thunk: [
    (c, t, p) => { tone(c, t, 220 * p, 0.12, { type: 'triangle', vol: 0.3, glide: 90 }); hiss(c, t, 0.12, { vol: 0.12, type: 'lowpass', freq: 1200 }); },
    (c, t, p) => { tone(c, t, 340 * p, 0.08, { type: 'square', vol: 0.06, glide: 200 }); tone(c, t, 150 * p, 0.16, { vol: 0.3, glide: 70 }); },
    (c, t, p) => { tone(c, t, 260 * p, 0.1, { type: 'triangle', vol: 0.25, glide: 120 }); for (let k = 0; k < 3; k++) tone(c, t + 0.08 + k * 0.05, (500 - k * 60) * p, 0.04, { type: 'triangle', vol: 0.06 }); },
  ],
  // police siren in the distance
  siren: [
    (c, t, p) => { // wail up and down
      const o = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain(), len = 3.9;
      o.type = 'triangle'; lp.type = 'lowpass'; lp.frequency.value = 1400;
      for (let k = 0; k <= 3; k++) { o.frequency.setValueAtTime(620 * p, t + k * 1.3); o.frequency.linearRampToValueAtTime(940 * p, t + k * 1.3 + 0.65); if (k < 3) o.frequency.linearRampToValueAtTime(620 * p, t + k * 1.3 + 1.3); }
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.04, t + 0.6); g.gain.setValueAtTime(0.04, t + len - 0.8); g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(lp).connect(g); send(g, 0.8); o.start(t); o.stop(t + len + 0.1);
    },
    (c, t, p) => { // European hi-lo
      for (let k = 0; k < 8; k++) tone(c, t + k * 0.45, (k % 2 ? 580 : 780) * p, 0.42, { type: 'triangle', vol: 0.035 * Math.sin(Math.PI * (k + 0.5) / 8), attack: 0.03, wet: 0.9 });
    },
  ],
  // bankruptcy
  sad: [
    (c, t, p) => { [[392, 0], [370, 0.35], [349, 0.7]].forEach(([f, d]) => horn(c, t + d, f * p, 0.3)); horn(c, t + 1.05, 330 * p, 0.9); },
    (c, t, p) => [659, 587, 523, 440].forEach((f, k) => bell(c, t + k * 0.28, f * p, 0.9, { vol: 0.08, ratio: 1, index: 0.8 })),
    (c, t, p) => tone(c, t, 1400 * p, 1.1, { type: 'sine', vol: 0.08, glide: 300 * p, attack: 0.05 }), // slide whistle down
  ],
  // free parking jackpot
  jackpot: [
    (c, t, p) => { for (let k = 0; k < 16; k++) bell(c, t + k * 0.05, (2000 + Math.random() * 2500) * p, 0.2, { vol: 0.04, ratio: 2.76, index: 0.6 }); [523, 659, 784, 1047, 1319].forEach((f, k) => bell(c, t + 0.2 + k * 0.08, f * p, 0.6, { vol: 0.08, ratio: 1, index: 0.5 })); },
    (c, t, p) => { [523, 659, 784, 1047].forEach((f, k) => horn(c, t + k * 0.1, f * p, k === 3 ? 0.7 : 0.1)); for (let k = 0; k < 20; k++) bell(c, t + 0.3 + k * 0.04, (2400 + Math.random() * 2000) * p, 0.18, { vol: 0.03 }); },
    (c, t, p) => { for (let k = 0; k < 10; k++) bell(c, t + k * 0.07, [1047, 1319, 1568, 2093][k % 4] * p * (k >= 4 ? 2 : 1), 0.4, { vol: 0.05, ratio: 3.5 }); },
  ],
  rocket: [
    (c, t, p) => { tone(c, t, 700 * p, 0.6, { vol: 0.018, glide: 1900 * p, attack: 0.05 }); hiss(c, t, 0.6, { vol: 0.03, freq: 2500, q: 3, to: 5000 }); },
    (c, t, p) => hiss(c, t, 0.55, { vol: 0.05, freq: 1500 * p, q: 6, to: 4500 * p }),
    (c, t, p) => { tone(c, t, 1200 * p, 0.5, { vol: 0.014, glide: 2600 * p, attack: 0.08 }); hiss(c, t, 0.5, { vol: 0.03, type: 'highpass', freq: 3000 }); },
  ],
  boom: [
    (c, t, p) => { tone(c, t, 90 * p, 0.5, { vol: 0.22, glide: 40, wet: 0.9 }); hiss(c, t, 0.7, { vol: 0.18, type: 'lowpass', freq: 700, to: 200, wet: 0.9 }); for (let k = 0; k < 10; k++) hiss(c, t + 0.25 + Math.random() * 0.6, 0.03, { vol: 0.04, freq: 4000 + Math.random() * 3000, q: 2 }); },
    (c, t, p) => { tone(c, t, 70 * p, 0.7, { vol: 0.25, glide: 30, wet: 1 }); hiss(c, t, 0.9, { vol: 0.14, type: 'lowpass', freq: 500, to: 150, wet: 1 }); },
    (c, t, p) => { tone(c, t, 110 * p, 0.35, { vol: 0.18, glide: 50 }); for (let k = 0; k < 22; k++) hiss(c, t + 0.15 + Math.random() * 0.9, 0.02, { vol: 0.04, freq: 5000 + Math.random() * 2000, q: 3 }); },
  ],
  // distant thunder: a soft, low rumble (the storm before the rainbow)
  thunder: [
    (c, t, p) => { hiss(c, t, 2.2, { vol: 0.09, type: 'lowpass', freq: 380 * p, to: 120, wet: 1 }); tone(c, t + 0.05, 55 * p, 1.6, { vol: 0.08, glide: 38, wet: 1 }); },
    (c, t, p) => { hiss(c, t, 0.15, { vol: 0.06, type: 'lowpass', freq: 900 * p, to: 400 }); hiss(c, t + 0.12, 2.6, { vol: 0.08, type: 'lowpass', freq: 300 * p, to: 90, wet: 1 }); },
    (c, t, p) => { for (let k = 0; k < 3; k++) hiss(c, t + k * 0.45, 1.2, { vol: 0.06, type: 'lowpass', freq: (320 - k * 60) * p, to: 100, wet: 1 }); },
  ],
  powerDown: [
    (c, t, p) => { tone(c, t, 220 * p, 0.9, { type: 'sawtooth', vol: 0.05, glide: 35 }); tone(c, t, 110 * p, 0.9, { vol: 0.12, glide: 25 }); },
    (c, t, p) => { hiss(c, t, 0.08, { vol: 0.2, freq: 3000, q: 2 }); tone(c, t + 0.05, 160 * p, 1.2, { type: 'square', vol: 0.03, glide: 30 }); tone(c, t + 0.05, 80 * p, 1.2, { vol: 0.14, glide: 20 }); },
  ],
  // judge's gavel
  gavel: [
    (c, t, p, n = 2) => { for (let k = 0; k < n; k++) { tone(c, t + k * 0.22, 240 * p, 0.09, { type: 'triangle', vol: 0.33, glide: 140 }); hiss(c, t + k * 0.22, 0.04, { vol: 0.2, freq: 1800, q: 1.5 }); } },
    (c, t, p, n = 2) => { for (let k = 0; k < n; k++) { tone(c, t + k * 0.2, 320 * p, 0.07, { type: 'square', vol: 0.05, glide: 180 }); tone(c, t + k * 0.2, 180 * p, 0.12, { vol: 0.3, glide: 110 }); } },
    (c, t, p, n = 2) => { for (let k = 0; k < n; k++) { tone(c, t + k * 0.25, 200 * p, 0.11, { type: 'triangle', vol: 0.3, glide: 120 }); hiss(c, t + k * 0.25, 0.05, { vol: 0.15, type: 'lowpass', freq: 1400 }); } },
  ],
  // auctions: a coin clink for a new bid, a "you were outbid" alert, a clock tick, and an "aww" when nobody bids
  bid: [
    (c, t, p) => { tone(c, t, 1560 * p, 0.12, { type: 'triangle', vol: 0.12 }); tone(c, t + 0.06, 2340 * p, 0.18, { vol: 0.08 }); },
    (c, t, p) => { tone(c, t, 1320 * p, 0.1, { type: 'triangle', vol: 0.12 }); tone(c, t + 0.05, 1980 * p, 0.2, { vol: 0.07 }); },
    (c, t, p) => { hiss(c, t, 0.03, { vol: 0.08, freq: 6000, q: 2 }); tone(c, t, 1760 * p, 0.16, { type: 'triangle', vol: 0.11 }); },
  ],
  outbid: [
    (c, t, p) => { tone(c, t, 660 * p, 0.12, { type: 'square', vol: 0.05 }); tone(c, t + 0.13, 440 * p, 0.2, { type: 'square', vol: 0.05 }); },
    (c, t, p) => { tone(c, t, 587 * p, 0.12, { type: 'triangle', vol: 0.16 }); tone(c, t + 0.12, 392 * p, 0.22, { type: 'triangle', vol: 0.16 }); },
  ],
  tick: [
    (c, t, p) => { hiss(c, t, 0.03, { vol: 0.25, freq: 3200 * p, q: 4 }); tone(c, t, 1200 * p, 0.04, { type: 'square', vol: 0.03 }); },
  ],
  aww: [
    (c, t, p) => { tone(c, t, 392 * p, 0.35, { type: 'sawtooth', vol: 0.05, glide: 370 * p }); tone(c, t + 0.35, 370 * p, 0.35, { type: 'sawtooth', vol: 0.05, glide: 349 * p }); tone(c, t + 0.7, 349 * p, 0.8, { type: 'sawtooth', vol: 0.05, glide: 300 * p }); },
    (c, t, p) => { tone(c, t, 330 * p, 0.5, { type: 'triangle', vol: 0.18, glide: 300 * p }); tone(c, t + 0.45, 262 * p, 0.9, { type: 'triangle', vol: 0.16, glide: 220 * p }); },
  ],
  // drawing a card
  card: [
    (c, t, p) => { hiss(c, t, 0.22, { vol: 0.09, freq: 1800 * p, to: 4500 * p, q: 0.8 }); hiss(c, t + 0.25, 0.03, { vol: 0.12, freq: 3000, q: 1 }); },
    (c, t, p) => { hiss(c, t, 0.16, { vol: 0.08, type: 'highpass', freq: 2500 * p, q: 0.5 }); tone(c, t + 0.18, 900 * p, 0.05, { type: 'triangle', vol: 0.05 }); },
    (c, t, p) => { for (let k = 0; k < 3; k++) hiss(c, t + k * 0.05, 0.05, { vol: 0.06, freq: (2200 + k * 500) * p, q: 1.2 }); },
  ],
  // a piece hopping from space to space (very soft)
  step: [
    (c, t, p) => tone(c, t, 520 * p, 0.05, { type: 'triangle', vol: 0.05, glide: 380 * p, wet: 0.2 }),
    (c, t, p) => tone(c, t, 440 * p, 0.05, { type: 'sine', vol: 0.06, glide: 300 * p, wet: 0.2 }),
    (c, t, p) => hiss(c, t, 0.03, { vol: 0.05, type: 'bandpass', freq: 1400 * p, q: 2, wet: 0.1 }),
    (c, t, p) => tone(c, t, 600 * p, 0.04, { type: 'triangle', vol: 0.04, glide: 420 * p, wet: 0.2 }),
  ],
  // dice hitting the tray
  dice: [
    (c, t, p, v = 1) => hiss(c, t, 0.04, { vol: 0.35 * v, freq: (2200 + Math.random() * 1200) * p, q: 1.2, attack: 0.002, wet: 0.3 }),
    (c, t, p, v = 1) => { hiss(c, t, 0.03, { vol: 0.3 * v, freq: 3200 * p, q: 2, attack: 0.002, wet: 0.3 }); tone(c, t, 1800 * p, 0.03, { type: 'triangle', vol: 0.05 * v, wet: 0.2 }); },
    (c, t, p, v = 1) => { hiss(c, t, 0.05, { vol: 0.28 * v, freq: 1600 * p, q: 1, attack: 0.002, wet: 0.3 }); tone(c, t, 900 * p, 0.04, { type: 'triangle', vol: 0.06 * v, wet: 0.2 }); },
    (c, t, p, v = 1) => hiss(c, t, 0.035, { vol: 0.32 * v, type: 'highpass', freq: 2400 * p, q: 0.7, attack: 0.002, wet: 0.3 }),
  ],
};

export const sfx = {
  cash: (n = 4) => play('cash', POOLS.cash, n),
  register: () => play('register', POOLS.register),
  whoosh: () => play('whoosh', POOLS.whoosh),
  stamp: () => play('stamp', POOLS.stamp),
  fanfare: () => play('fanfare', POOLS.fanfare),
  thunk: () => play('thunk', POOLS.thunk),
  siren: () => play('siren', POOLS.siren),
  sirenSoft: () => play('siren', POOLS.siren),
  sad: () => play('sad', POOLS.sad),
  jackpot: () => play('jackpot', POOLS.jackpot),
  rocket: () => play('rocket', POOLS.rocket),
  boom: () => play('boom', POOLS.boom),
  powerDown: () => play('powerDown', POOLS.powerDown),
  thunder: () => play('thunder', POOLS.thunder),
  gavel: (n = 2) => play('gavel', POOLS.gavel, n),
  card: () => play('card', POOLS.card),
  bid: () => play('bid', POOLS.bid),
  outbid: () => play('outbid', POOLS.outbid),
  tick: () => play('tick', POOLS.tick),
  aww: () => play('aww', POOLS.aww),
  step: () => play('step', POOLS.step),
  dice: (v = 1) => play('dice', POOLS.dice, v),
};
