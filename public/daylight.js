// Day to night: over a game the outdoor daytime scenes drift from day through sunset to evening.
// The hour comes from how far the game is (rounds played), so everyone at the table sees the same light.
// Only existing lights and colours change; nothing is added or removed, so no shader is rebuilt mid-game.
import * as THREE from 'three';
import { skylineNight } from './scenery.js';

const FULL_ROUNDS = 18; // by this round it is evening
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// How far the game is, 0..1: by the match clock when the game has a time limit, otherwise by rounds.
export function gameProgress(state) {
  if (!state?.turn) return 0;
  const minutes = state.settings?.gameLength;
  if (state.clock && minutes > 0) return Math.min(1, Math.max(0, 1 - state.clock.remainingMs / (minutes * 60000)));
  const seat = Math.max(0, state.players.findIndex((p) => p.id === state.turn.playerId)) / state.players.length;
  return Math.min(1, Math.max(0, ((state.round || 1) - 1 + seat) / FULL_ROUNDS));
}

// sunset and evening per scene; the day look is the scene's own preset (world.js)
const DUSK = {
  terrace: [
    { sky: [[0, '#3b4c92'], [0.3, '#93689c'], [0.42, '#ee946c'], [0.5, '#ffd6a0'], [0.53, '#a89a70'], [1, '#5a6b42']], bg: '#dc9c84', fog: '#e6bda2',
      hemi: ['#ffccaa', '#6a5444', 0.46], sun: ['#ffa566', 1.65, [-14, 12, -9]], env: 0.32, clouds: ['#ffb99c', 0.9], stars: 0, glow: 0.45 },
    { sky: [[0, '#070c24'], [0.34, '#182452'], [0.46, '#43406e'], [0.5, '#6a4f68'], [0.53, '#1a221f'], [1, '#0d120f']], bg: '#141a3a', fog: '#1f2745',
      hemi: ['#7f92e6', '#2c2624', 0.5], sun: ['#ffcf9c', 0.82, [-9, 18, -7]], env: 0.2, clouds: ['#39406a', 0.5], stars: 0.9, glow: 1 },
  ],
  winter: [
    { sky: [[0, '#5b6ba6'], [0.32, '#a88bb6'], [0.44, '#f0b0a4'], [0.5, '#ffe0c4'], [0.53, '#d8c4cc'], [1, '#aeb0c6']], bg: '#cfa9b4', fog: '#dcc0c6',
      hemi: ['#ffd6d0', '#8d8f9c', 0.5], sun: ['#ffb488', 1.35, [-14, 12, -8]], env: 0.36, clouds: ['#ffc6bc', 0.9], stars: 0, glow: 0.45 },
    { sky: [[0, '#0a1230'], [0.34, '#20305f'], [0.46, '#465484'], [0.5, '#6b6a92'], [0.53, '#3b4566'], [1, '#232b45']], bg: '#1a2448', fog: '#2b3657',
      hemi: ['#8a9eea', '#3a4058', 0.48], sun: ['#ffd3a6', 0.78, [-9, 17, -7]], env: 0.21, clouds: ['#46507c', 0.5], stars: 0.85, glow: 1 },
  ],
  beach: [
    { sky: [[0, '#2a2f70'], [0.26, '#7d4683'], [0.41, '#dd6a5c'], [0.5, '#ffb877'], [0.505, '#3a6d92'], [1, '#1b4f72']], bg: '#c9786c', fog: '#d49a86',
      hemi: ['#ffc8ac', '#5e4e50', 0.5], sun: ['#ff9f6c', 1.65, [-16, 10, -10]], env: 0.32, clouds: ['#f08a7c', 1], stars: 0.12, glow: 0.5 },
    { sky: [[0, '#070b24'], [0.32, '#1b2252'], [0.45, '#4a3a68'], [0.5, '#7a5268'], [0.505, '#1b3a58'], [1, '#0c2238']], bg: '#171c40', fog: '#262a4a',
      hemi: ['#8292e4', '#30282a', 0.5], sun: ['#ffcc98', 0.82, [-11, 17, -8]], env: 0.2, clouds: ['#3c3c66', 0.8], stars: 0.9, glow: 1 },
  ],
};
DUSK.selo = DUSK.terrace;

const ROWS = 512;
function skyRows(stops) { // the gradient as one colour per row, ready to mix
  const c = document.createElement('canvas'); c.width = 1; c.height = ROWS;
  const x = c.getContext('2d', { willReadFrequently: true }), g = x.createLinearGradient(0, 0, 0, ROWS);
  for (const [at, col] of stops) g.addColorStop(at, col);
  x.fillStyle = g; x.fillRect(0, 0, 1, ROWS);
  return x.getImageData(0, 0, 1, ROWS).data;
}
const look = (o) => ({
  rows: skyRows(o.sky), bg: new THREE.Color(o.bg), fog: new THREE.Color(o.fog),
  hemi: new THREE.Color(o.hemi[0]), ground: new THREE.Color(o.hemi[1]), hemiI: o.hemi[2],
  sun: new THREE.Color(o.sun[0]), sunI: o.sun[1], pos: new THREE.Vector3(...o.sun[2]), env: o.env,
  cloud: new THREE.Color(o.clouds[0]), cloudO: o.clouds[1], stars: o.stars, glow: o.glow,
});

export function createDaylight(s) {
  const env = s.env, parts = env.parts, later = DUSK[parts?.preset];
  // indoor and night-time scenes keep one light, and there the board's houses are lit from the start
  if (parts?.preset && !['terrace', 'winter', 'beach', 'selo'].includes(parts.preset)) s.setNight(0.85);
  if (!later || !parts.sky) return { setState() {}, update() {}, enabled: true, set() {}, value: 0 };
  const S = parts.S, world = s.scene;
  const keys = [look({ ...S, clouds: [parts.cloudColor, 1], stars: 0, glow: 0 }), ...later.map(look)];
  // fx.js dims the light for a moment (sirens, fireworks, blackouts) relative to these values
  const base = (s.lightBase = { sun: S.sun[1], hemi: S.hemi[2], env: S.env });

  // the sky picture is repainted in place
  const tex = parts.sky.material.map, cv = tex.image, W = cv.width, cx = cv.getContext('2d');
  const img = cx.createImageData(W, ROWS);
  // things that light up: windows of houses around the table, stars, moon, lamps along the railing
  const windows = [];
  world.traverse((o) => { const m = o.material; if (m?.emissive?.getHexString?.() === '7a5a1a' && !windows.includes(m)) { m.userData.dayGlow = m.emissiveIntensity; windows.push(m); } });
  const cloudO = parts.clouds.map((m) => m.opacity);

  let target = 0, cur = 0, shown = -1, sunAt = -1, first = true, dimmed = false;

  function apply(t) {
    // 0–15 % full day, then sunset half way, evening from 85 %
    const p = Math.min(1, Math.max(0, (t - 0.15) / 0.7)) * 2;
    const a = keys[p < 1 ? 0 : 1], b = keys[p < 1 ? 1 : 2], k = smooth(p < 1 ? p : p - 1);
    const mix = (x, y) => x + (y - x) * k;
    const d = img.data;
    for (let y = 0; y < ROWS; y++) {
      const r = mix(a.rows[y * 4], b.rows[y * 4]), g = mix(a.rows[y * 4 + 1], b.rows[y * 4 + 1]), bl = mix(a.rows[y * 4 + 2], b.rows[y * 4 + 2]);
      for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = 255; }
    }
    cx.putImageData(img, 0, 0); tex.needsUpdate = true;
    world.background.lerpColors(a.bg, b.bg, k);
    world.fog.color.lerpColors(a.fog, b.fog, k);
    env.hemi.color.lerpColors(a.hemi, b.hemi, k); env.hemi.groundColor.lerpColors(a.ground, b.ground, k);
    env.sun.color.lerpColors(a.sun, b.sun, k);
    base.sun = mix(a.sunI, b.sunI); base.hemi = mix(a.hemiI, b.hemiI); base.env = mix(a.env, b.env);
    parts.clouds.forEach((m, i) => { m.color.lerpColors(a.cloud, b.cloud, k); m.opacity = cloudO[i] * mix(a.cloudO, b.cloudO); });
    const stars = mix(a.stars, b.stars), glow = mix(a.glow, b.glow);
    parts.stars.material.opacity = stars; parts.moon.material.opacity = stars;
    parts.lamps.material.opacity = glow * 0.9;
    skylineNight.value = smooth((glow - 0.15) / 0.85);
    for (const m of windows) m.emissiveIntensity = m.userData.dayGlow + glow * 3;
    s.city.setNight(glow);
    s.setNight(0.2 + glow * 0.8); // house windows, hotel signs and owners' bars on the board
    // the sun moves in tiny steps, because each one redraws the shadows
    if (Math.abs(t - sunAt) > 0.012 || t === target) {
      sunAt = t; env.sun.position.lerpVectors(a.pos, b.pos, k);
      s.shadowFrames = Math.max(s.shadowFrames, 1);
    }
  }
  function lights() { env.sun.intensity = base.sun; env.hemi.intensity = base.hemi; world.environmentIntensity = base.env; }

  return {
    enabled: true,
    get value() { return cur; },
    setState(state) { if (state.turn) target = gameProgress(state); },
    set(t) { target = cur = t; apply(shown = t); lights(); }, // jump (testing)
    update(dt) {
      const want = this.enabled ? target : 0;
      if (first) { first = false; if (want < 0.15) { cur = shown = want; } else { cur = want; } } // rejoining: start at the right hour
      const gap = want - cur;
      // normally a slow drift; switching the setting or starting a new game takes a couple of seconds
      if (gap) cur = Math.abs(gap) < 1e-4 ? want : cur + Math.sign(gap) * Math.min(Math.abs(gap), dt * (Math.abs(gap) > 0.12 || !this.enabled ? 0.35 : 0.012));
      const step = Math.abs(cur - shown) > 0.0025 || (cur === want && cur !== shown);
      if (step) apply(shown = cur);
      // a dimming effect is running: it works from `base` and we take the lights back when it is done
      if (s.duskJob) dimmed = true;
      else if (step || dimmed) { dimmed = false; lights(); }
    },
  };
}
