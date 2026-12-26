// Animated effects for game moments: rent, buying, taxes, salary, jackpot, building, mortgages,
// jail and bankruptcy. Every effect works on a BoardScene (`s`) and returns a promise that resolves
// when the part the game should wait for is over (lingering fades continue on their own).
import * as THREE from 'three';
import { TILES, JAIL_INDEX, PARKING_INDEX, GROUP_TILES } from '/shared/board.js';
import { BOARD_Y, CITY_HALF } from './world.js';
import { LAW_BY_KEY, lawText } from '/shared/laws.js';
import { tileGeom } from './scene.js';
import { sfx } from './sfx.js';
import { tr } from './i18n.js';
import { animScale } from '/shared/tempo.js';

const FONT = '"Oswald", "Arial Narrow", Arial, sans-serif';
const BODY = '"Inter", Arial, sans-serif';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * animScale()));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const din = (n) => `${Math.round(n).toLocaleString('sr-RS')} din`;
// light player colours (white) get a darker shade where they are drawn on the light board or as text
const light = (hex) => { const n = parseInt(String(hex).slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 215; };
const ink = (hex) => (light(hex) ? '#8f8a80' : hex);
const BANK = new THREE.Vector3(0, 0.35, -8.1); // the banknote stacks on the table

// ---------- small helpers ----------
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function sprite(tex, width, aspect) {
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(m);
  sp.scale.set(width, width / aspect, 1);
  sp.renderOrder = 1000;
  sp.userData.base = sp.scale.clone();
  return sp;
}
function dispose(obj, s) {
  s.scene.remove(obj);
  obj.traverse?.((o) => { if (o.material && !o.material.userData?.shared) { o.material.map?.dispose(); o.material.dispose(); } });
}
// where a player, the bank or the pot is on the table right now
export function spotOf(s, who, lift = 0.45) {
  if (who === 'bank' || who == null) return BANK.clone();
  if (who === 'pot') { const g = tileGeom(PARKING_INDEX); return new THREE.Vector3(g.x, BOARD_Y + 0.3, g.z); }
  const tk = s.tokens.get(who);
  if (tk) return tk.mesh.position.clone().add(new THREE.Vector3(0, lift, 0));
  const p = s.state?.players.find((q) => q.id === who);
  const g = tileGeom(p ? p.pos : 0);
  return new THREE.Vector3(g.x, BOARD_Y + lift, g.z);
}
const tileSpot = (i, y = 0) => { const g = tileGeom(i); return new THREE.Vector3(g.x, BOARD_Y + y, g.z); };
const nameOf = (s, pid) => s.state?.players.find((p) => p.id === pid)?.name || '';
const colorOf = (s, pid) => s.state?.players.find((p) => p.id === pid)?.color || '#d4a017';

// ---------- floating "+120 din" text ----------
function textTex(text, color) {
  const fs = 76, pad = 18;
  const meas = document.createElement('canvas').getContext('2d');
  meas.font = `700 ${fs}px ${FONT}`;
  const w = Math.ceil(meas.measureText(text).width) + pad * 2, h = fs + pad * 2;
  return { tex: canvasTex(w, h, (c) => {
    c.font = `700 ${fs}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round'; c.lineWidth = 12; c.strokeStyle = 'rgba(25,18,10,0.85)'; c.strokeText(text, w / 2, h / 2 + 3);
    c.fillStyle = color; c.fillText(text, w / 2, h / 2 + 3);
  }), aspect: w / h };
}
export function floatText(s, pos, text, color = '#fff', { size = 0.42, rise = 1.1, dur = 1600 } = {}) {
  text = tr(text);
  const { tex, aspect } = textTex(text, color);
  const sp = sprite(tex, size * aspect, aspect);
  sp.position.copy(pos);
  s.scene.add(sp);
  const y0 = pos.y;
  s.tween(dur, (t) => {
    sp.position.y = y0 + rise * (1 - (1 - t) ** 2);
    const pop = t < 0.15 ? easeOutBack(t / 0.15) : 1;
    sp.scale.copy(sp.userData.base).multiplyScalar(Math.max(0.01, pop));
    sp.material.opacity = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
  }).then(() => dispose(sp, s));
}

// ---------- banknotes ----------
const noteCache = new Map();
function noteMaterial(value) {
  if (noteCache.has(value)) return noteCache.get(value);
  const col = { 500: '#7a5aa6', 100: '#3f8f5a', 50: '#c0703a', 20: '#3a78b8' }[value];
  const tex = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = col; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 5; c.strokeRect(9, 9, w - 18, h - 18);
    c.fillStyle = 'rgba(255,255,255,0.3)'; c.beginPath(); c.arc(w * 0.73, h / 2, 34, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 48px ${FONT}`; c.fillText(value, w * 0.3, h / 2 - 8);
    c.font = `600 15px ${FONT}`; c.fillText('GAZDA BANKA', w * 0.3, h / 2 + 30);
  });
  const m = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.7 });
  m.userData.shared = true;
  noteCache.set(value, m);
  return m;
}
const NOTE_GEO = new THREE.PlaneGeometry(0.46, 0.23);
function denomFor(amount) { return amount >= 400 ? 500 : amount >= 100 ? 100 : amount >= 40 ? 50 : 20; }

// Notes fly from one point to another in arcs. getTo may be a function (the target can move).
export function flyNotes(s, from, getTo, amount, { count, onArrive, dur = 750, gap = 85 } = {}) {
  const n = count ?? Math.max(2, Math.min(8, Math.ceil(amount / 75)));
  const mat = noteMaterial(denomFor(amount / Math.max(1, n / 2)));
  const target = typeof getTo === 'function' ? getTo : () => getTo;
  const jobs = [];
  for (let k = 0; k < n; k++) {
    jobs.push(sleep(k * gap).then(() => {
      const note = new THREE.Mesh(NOTE_GEO, mat);
      note.renderOrder = 10;
      s.scene.add(note);
      const a = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.25));
      const spin = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2);
      const tilt = Math.random() * Math.PI;
      return s.tween(dur, (t) => {
        const b = target();
        const k2 = ease(t);
        const height = 0.8 + a.distanceTo(b) * 0.22;
        note.position.lerpVectors(a, b, k2);
        note.position.y += Math.sin(t * Math.PI) * height;
        note.rotation.set(-Math.PI / 2 + Math.sin(t * 6 + tilt) * 0.6, t * spin, Math.cos(t * 5 + tilt) * 0.4);
        const sc = t > 0.85 ? 1 - (t - 0.85) / 0.15 * 0.8 : Math.min(1, 0.4 + t * 4);
        note.scale.setScalar(sc);
      }).then(() => { s.scene.remove(note); if (k === n - 1) onArrive?.(); });
    }));
  }
  return Promise.all(jobs);
}

// ---------- light beam, rings, banners, stamps ----------
let beamTex = null;
function beamTexture() {
  return beamTex ||= canvasTex(8, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.35, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
}
export function beam(s, tile, color, dur = 2200) {
  const g = tileGeom(tile);
  const r = Math.min(g.sx, g.sz) * 0.55;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 2.6, 32, 1, true),
    new THREE.MeshBasicMaterial({ map: beamTexture(), color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.position.set(g.x, BOARD_Y + 1.3, g.z);
  s.scene.add(m);
  return s.tween(dur, (t) => {
    const grow = Math.min(1, t / 0.18);
    m.scale.set(1, Math.max(0.01, ease(grow)), 1);
    m.position.y = BOARD_Y + 1.3 * m.scale.y;
    m.material.opacity = (t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25) * (0.6 + Math.sin(t * 25) * 0.08);
    m.rotation.y = t * 2;
  }).then(() => { s.scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
}
export function ring(s, pos, color = '#fff', { size = 2, dur = 700 } = {}) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(pos.x, BOARD_Y + 0.02, pos.z);
  s.scene.add(m);
  return s.tween(dur, (t) => {
    m.scale.setScalar(0.3 + ease(t) * size);
    m.material.opacity = 1 - t;
  }).then(() => { s.scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
}
// A card that pops up above the board: "RENT / 120 din / Ana → Marko"
export function banner(s, pos, { title, amount, line, color }) {
  title = tr(title); amount = tr(amount); line = tr(line);
  const W = 560, H = 300;
  const tex = canvasTex(W, H, (c) => {
    c.shadowColor = 'rgba(0,0,0,0.35)'; c.shadowBlur = 18; c.shadowOffsetY = 6;
    rr(c, 16, 12, W - 32, H - 34, 26); c.fillStyle = '#fffaf0'; c.fill();
    c.shadowColor = 'transparent';
    c.save(); rr(c, 16, 12, W - 32, H - 34, 26); c.clip();
    c.fillStyle = color; c.fillRect(16, 12, W - 32, 86);
    c.restore();
    c.lineWidth = 4; c.strokeStyle = '#4a3f35'; rr(c, 16, 12, W - 32, H - 34, 26); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 58px ${FONT}`; c.fillStyle = light(color) ? '#4a3f35' : '#fff'; c.lineWidth = 8; c.strokeStyle = light(color) ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.25)';
    c.strokeText(title, W / 2, 58); c.fillText(title, W / 2, 58);
    c.font = `700 84px ${FONT}`; c.fillStyle = '#2b2118'; c.fillText(amount, W / 2, 156, W - 70);
    c.font = `600 32px ${BODY}`; c.fillStyle = '#6b5d4f'; c.fillText(line, W / 2, 228, W - 60);
  });
  const sp = sprite(tex, 2.3, W / H);
  sp.position.copy(pos);
  s.scene.add(sp);
  sp.scale.setScalar(0.01);
  s.tween(380, (t) => { sp.scale.copy(sp.userData.base).multiplyScalar(Math.max(0.01, easeOutBack(t))); sp.position.y = pos.y + (1 - t) * -0.3; });
  return {
    close: () => s.tween(350, (t) => { sp.material.opacity = 1 - t; sp.position.y = pos.y + t * 0.4; }).then(() => dispose(sp, s)),
  };
}
// A rubber stamp slammed onto a tile: SOLD, MORTGAGED, BANKRUPT …
export async function stamp(s, pos, text, color, { size = 1.25, hold = 1100, angle = -0.2 } = {}) {
  text = tr(text);
  color = ink(color);
  const W = 512, H = 220;
  const tex = canvasTex(W, H, (c) => {
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 14;
    rr(c, 18, 18, W - 36, H - 36, 24); c.stroke();
    c.lineWidth = 4; rr(c, 34, 34, W - 68, H - 68, 14); c.stroke();
    c.font = `700 112px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, W / 2, H / 2 + 6, W - 90);
    // worn ink
    c.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 260; k++) { c.globalAlpha = Math.random() * 0.7; c.beginPath(); c.arc(Math.random() * W, Math.random() * H, Math.random() * 3.5, 0, Math.PI * 2); c.fill(); }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size * H / W),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
  m.rotation.set(-Math.PI / 2, 0, angle);
  m.renderOrder = 20;
  s.scene.add(m);
  const y = BOARD_Y + 0.03;
  await s.tween(240, (t) => {
    const k = t * t;
    m.position.set(pos.x, y + (1 - k) * 1.6, pos.z);
    m.scale.setScalar(2.6 - 1.6 * k);
    m.material.opacity = Math.min(1, t * 2.2) * 0.95;
  });
  sfx.stamp();
  ring(s, pos, color, { size: 2.4, dur: 600 });
  s.shake?.(0.06, 220);
  (async () => {
    await sleep(hold);
    await s.tween(500, (t) => { m.material.opacity = 0.95 * (1 - t); });
    s.scene.remove(m); m.geometry.dispose(); m.material.dispose(); tex.dispose();
  })();
}

// ---------- confetti, coins, dust, police lights ----------
const CONFETTI_GEO = new THREE.PlaneGeometry(0.07, 0.11);
export function confetti(s, pos, colors, { n = 90, power = 3.2, dur = 2200 } = {}) {
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const mesh = new THREE.InstancedMesh(CONFETTI_GEO, mat, n);
  const col = new THREE.Color(), parts = [];
  for (let k = 0; k < n; k++) {
    col.set(colors[k % colors.length]); mesh.setColorAt(k, col);
    const a = Math.random() * Math.PI * 2, up = power * (0.7 + Math.random() * 0.6), out = 0.6 + Math.random() * 1.6;
    parts.push({ v: new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out), r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6), spin: 4 + Math.random() * 10 });
  }
  mesh.renderOrder = 15;
  s.scene.add(mesh);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  return s.tween(dur, (t) => {
    const time = t * dur / 1000;
    parts.forEach((pt, k) => {
      // fall with air drag, flutter on the way down
      const drag = 1 - Math.exp(-time * 1.6);
      p.set(pos.x + pt.v.x * drag / 1.6 + Math.sin(time * 3 + k) * 0.05, pos.y + pt.v.y * drag / 1.6 - 1.4 * time * time, pos.z + pt.v.z * drag / 1.6);
      p.y = Math.max(BOARD_Y + 0.02, p.y);
      e.set(pt.r.x + time * pt.spin, pt.r.y + time * pt.spin * 0.7, pt.r.z); q.setFromEuler(e);
      sc.setScalar(t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1);
      m4.compose(p, q, sc); mesh.setMatrixAt(k, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }).then(() => { s.scene.remove(mesh); mesh.dispose(); mat.dispose(); });
}
const COIN_GEO = new THREE.CylinderGeometry(0.11, 0.11, 0.025, 20);
const COIN_MAT = new THREE.MeshPhysicalMaterial({ color: '#f2c14e', metalness: 1, roughness: 0.25, emissive: '#5a3c00', emissiveIntensity: 0.4 });
export function coinFountain(s, from, getTo, { n = 26, dur = 1100 } = {}) {
  const jobs = [];
  for (let k = 0; k < n; k++) {
    jobs.push(sleep(k * 45).then(() => {
      const c = new THREE.Mesh(COIN_GEO, COIN_MAT);
      s.scene.add(c);
      const side = new THREE.Vector3((Math.random() - 0.5) * 1.6, 0, (Math.random() - 0.5) * 1.6);
      const peak = 1.8 + Math.random() * 1.2, sp = 8 + Math.random() * 8;
      return s.tween(dur, (t) => {
        const b = getTo();
        const k2 = ease(t);
        c.position.lerpVectors(from, b, k2).addScaledVector(side, Math.sin(t * Math.PI) * 0.6);
        c.position.y += Math.sin(t * Math.PI) * peak;
        c.rotation.set(t * sp, t * sp * 0.6, 0);
        c.scale.setScalar(t > 0.88 ? 1 - (t - 0.88) / 0.12 * 0.9 : 1);
      }).then(() => s.scene.remove(c));
    }));
  }
  return Promise.all(jobs);
}
let puffTex = null;
function puffTexture() {
  return puffTex ||= canvasTex(64, 64, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  });
}
export function dust(s, pos, { n = 12, color = '#d8cbb4', spread = 0.7, dur = 900, size = 0.35 } = {}) {
  const jobs = [];
  for (let k = 0; k < n; k++) {
    const m = new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false });
    const sp = new THREE.Sprite(m);
    const a = (k / n) * Math.PI * 2 + Math.random() * 0.4;
    sp.position.set(pos.x, BOARD_Y + 0.08, pos.z);
    s.scene.add(sp);
    jobs.push(s.tween(dur * (0.8 + Math.random() * 0.4), (t) => {
      const r = ease(t) * spread;
      sp.position.set(pos.x + Math.cos(a) * r, BOARD_Y + 0.08 + t * 0.25, pos.z + Math.sin(a) * r);
      sp.scale.setScalar(size * (0.6 + t));
      m.opacity = 0.8 * (1 - t);
    }).then(() => { s.scene.remove(sp); m.dispose(); }));
  }
  return Promise.all(jobs);
}
export function policeLights(s, dur = 2800) {
  const g = tileGeom(JAIL_INDEX);
  // a little police light bar hovering over the jail, flashing red and blue
  const bar = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.22), new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.4 }));
  const redM = new THREE.MeshBasicMaterial({ color: '#ff2020' }), blueM = new THREE.MeshBasicMaterial({ color: '#2060ff' });
  const red = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.2), redM); red.position.set(-0.22, 0.11, 0);
  const blue = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.2), blueM); blue.position.set(0.22, 0.11, 0);
  const glow = (color) => { const m = new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false }); const sp = new THREE.Sprite(m); sp.scale.setScalar(1.3); sp.renderOrder = 30; return sp; };
  const gr = glow('#ff3030'), gb = glow('#3070ff');
  gr.position.copy(red.position); gb.position.copy(blue.position);
  bar.add(body, red, blue, gr, gb);
  bar.position.set(g.x, BOARD_Y + 1.1, g.z);
  s.scene.add(bar);
  // light pools on the board
  const pool = (color) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1.1, 40), new THREE.MeshBasicMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 5; s.scene.add(m); return m;
  };
  const pr = pool('#ff3030'), pb = pool('#3070ff');
  return s.tween(dur, (t) => {
    const ph = Math.floor(t * dur / 170) % 2;
    const fade = t < 0.1 ? t / 0.1 : t > 0.85 ? 1 - (t - 0.85) / 0.15 : 1;
    bar.position.y = BOARD_Y + 1.1 + Math.sin(t * 12) * 0.03;
    bar.rotation.y = t * 1.5;
    bar.scale.setScalar(Math.max(0.01, fade));
    redM.color.set(ph ? '#ff2020' : '#4a1010'); blueM.color.set(ph ? '#10204a' : '#2060ff');
    gr.material.opacity = (ph ? 0.9 : 0.05) * fade; gb.material.opacity = (ph ? 0.05 : 0.9) * fade;
    const a = t * 10;
    pr.position.set(g.x + Math.cos(a) * 0.4, BOARD_Y + 0.02, g.z + Math.sin(a) * 0.4);
    pb.position.set(g.x - Math.cos(a) * 0.4, BOARD_Y + 0.021, g.z - Math.sin(a) * 0.4);
    pr.material.opacity = (ph ? 0.55 : 0.1) * fade; pb.material.opacity = (ph ? 0.1 : 0.55) * fade;
  }).then(() => {
    for (const o of [bar, pr, pb]) { s.scene.remove(o); o.traverse((x) => { x.geometry?.dispose(); x.material?.dispose(); }); }
  });
}

// ---------- token reactions ----------
export function flinch(s, pid) {
  const tk = s.tokens.get(pid); if (!tk) return Promise.resolve();
  const m = tk.mesh, y0 = m.position.y, rz = m.rotation.z;
  return s.tween(520, (t) => {
    m.position.y = y0 + Math.sin(t * Math.PI) * 0.25;
    m.rotation.z = rz + Math.sin(t * Math.PI * 6) * 0.25 * (1 - t);
  }).then(() => { m.position.y = y0; m.rotation.z = rz; });
}
export function cheer(s, pid) {
  const tk = s.tokens.get(pid); if (!tk) return Promise.resolve();
  const m = tk.mesh, y0 = m.position.y, ry = m.rotation.y;
  return s.tween(600, (t) => {
    m.position.y = y0 + Math.sin(t * Math.PI) * 0.4;
    m.rotation.y = ry + ease(t) * Math.PI * 2;
  }).then(() => { m.position.y = y0; m.rotation.y = ry; });
}
export async function topple(s, pid) {
  const tk = s.tokens.get(pid); if (!tk) return;
  const m = tk.mesh;
  const mats = [];
  m.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; mats.push(o.material); } });
  const r0 = m.rotation.x;
  sfx.sad();
  await s.tween(900, (t) => {
    const k = t < 0.8 ? (t / 0.8) ** 2 : 1 - Math.sin((t - 0.8) / 0.2 * Math.PI) * 0.06;
    m.rotation.x = r0 + k * (Math.PI / 2);
    m.position.y = BOARD_Y + Math.sin(k * Math.PI / 2) * 0.12;
  });
  dust(s, m.position, { color: '#9a958e', n: 14, spread: 0.6 });
  await sleep(500);
  await s.tween(700, (t) => { for (const mt of mats) mt.opacity = 1 - t; m.position.y = BOARD_Y + 0.12 - t * 0.2; });
}

// ---------- whole moments ----------
// Rent: the owner's property lights up, a rent card pops up, money flies from payer to owner.
export async function rent(s, e) {
  const color = colorOf(s, e.to);
  const tilePos = tileSpot(e.tile, 0);
  s.focusOn?.([() => spotOf(s, e.from, 0), () => spotOf(s, e.to, 0)]);
  beam(s, e.tile, color, 2600);
  ring(s, tilePos, color, { size: 2.2 });
  if (e.amount >= 200) s.city?.kulaFlash?.(color, 3);
  const b = banner(s, tileSpot(e.tile, 1.6), { title: 'RENT', amount: din(e.amount), line: `${nameOf(s, e.from)}  →  ${nameOf(s, e.to)}`, color });
  flinch(s, e.from);
  await sleep(420);
  s.onMoney?.(e.from, -e.amount);
  floatText(s, spotOf(s, e.from, 0.9), `−${din(e.amount)}`, '#ff6b5e');
  sfx.whoosh();
  await flyNotes(s, spotOf(s, e.from, 0.5), () => spotOf(s, e.to, 0.5), e.amount, {
    dur: 900,
    onArrive: () => {
      s.onMoney?.(e.to, e.amount);
      floatText(s, spotOf(s, e.to, 0.9), `+${din(e.amount)}`, '#7be38a');
      sfx.register();
      ring(s, spotOf(s, e.to, 0), color, { size: 1.6 });
      cheer(s, e.to);
    },
  });
  await sleep(550);
  b.close();
  s.focusOn?.(null);
  await sleep(100);
}

// Generic payment: notes fly between a player and the bank / pot / another player.
export async function payment(s, e, { quiet = false } = {}) {
  const from = spotOf(s, e.from, 0.5), toFn = () => spotOf(s, e.to, 0.5);
  const isPlayer = (w) => w && w !== 'bank' && w !== 'pot';
  if (isPlayer(e.from)) { s.onMoney?.(e.from, -e.amount); floatText(s, spotOf(s, e.from, 0.9), `−${din(e.amount)}`, '#ff6b5e', { size: 0.34 }); }
  if (!quiet) sfx.whoosh();
  await flyNotes(s, from, toFn, e.amount, {
    count: Math.max(2, Math.min(6, Math.ceil(e.amount / 100))),
    onArrive: () => {
      if (isPlayer(e.to)) { s.onMoney?.(e.to, e.amount); floatText(s, spotOf(s, e.to, 0.9), `+${din(e.amount)}`, '#7be38a', { size: 0.34 }); }
      sfx.cash(3);
    },
  });
}

export async function tax(s, e) {
  const label = e.reason === 'bail' ? 'BAIL' : e.reason === 'tax' ? (TILES[e.tile]?.name || 'TAX') : null;
  if (label && e.tile != null) floatText(s, tileSpot(e.tile, 1.2), label.toUpperCase(), '#ffd36b', { size: 0.36, rise: 0.5, dur: 1800 });
  if (e.reason === 'tax') flinch(s, e.from);
  await payment(s, e);
}

// Passing START: notes jump up from the START corner into the piece.
export function salary(s, e) {
  const g = tileGeom(0);
  const from = new THREE.Vector3(g.x, BOARD_Y + 0.2, g.z);
  ring(s, from, '#ffd36b', { size: 2.5 });
  return flyNotes(s, from, () => spotOf(s, e.to, 0.5), e.amount, {
    count: 4, dur: 650,
    onArrive: () => { s.onMoney?.(e.to, e.amount); floatText(s, spotOf(s, e.to, 0.9), `+${din(e.amount)}`, '#7be38a', { size: 0.36 }); sfx.cash(4); },
  });
}

export async function jackpot(s, e) {
  const color = '#f2c14e';
  const from = tileSpot(PARKING_INDEX, 0.25);
  s.focusOn?.([() => from.clone(), () => spotOf(s, e.to, 0)]);
  beam(s, PARKING_INDEX, color, 3000);
  const b = banner(s, tileSpot(PARKING_INDEX, 1.6), { title: 'JACKPOT!', amount: din(e.amount), line: `Kafana → ${nameOf(s, e.to)}`, color: '#c99a1d' });
  sfx.jackpot();
  celebrate(s, '#f2c14e', { rockets: 6, extra: ['#fff3c4', '#ffb300'] });
  confetti(s, from.clone().setY(BOARD_Y + 0.4), ['#f2c14e', '#fff3c4', '#e53935', '#1e88e5', '#ffffff'], { n: 120, power: 4 });
  await coinFountain(s, from, () => spotOf(s, e.to, 0.5), { n: 30 });
  s.onMoney?.(e.to, e.amount);
  floatText(s, spotOf(s, e.to, 1), `+${din(e.amount)}`, '#ffe27a', { size: 0.5 });
  cheer(s, e.to);
  await sleep(900);
  b.close(); s.focusOn?.(null);
}

// Buying: SOLD stamp in the buyer's colour, confetti, then the ownership bar appears.
export async function bought(s, e, pay) {
  const color = colorOf(s, e.pid);
  const pos = tileSpot(e.tile, 0);
  if (pay) payment(s, pay, { quiet: true });
  beam(s, e.tile, color, 1800);
  await sleep(250);
  await stamp(s, pos, 'SOLD', color, { size: 1.15, angle: (Math.random() - 0.5) * 0.5 });
  s.revealOwner?.(e.tile);
  sfx.fanfare();
  if (ownsSet(s, e.pid, e.tile)) {
    celebrate(s, color, { rockets: 4 });
    floatText(s, tileSpot(e.tile, 2), 'FULL SET!', '#ffe27a', { size: 0.5, rise: 0.6, dur: 2200 });
  }
  confetti(s, pos.clone().setY(BOARD_Y + 0.3), [color, '#ffffff', '#f2c14e'], { n: 70, power: 2.6, dur: 1800 });
  floatText(s, tileSpot(e.tile, 1.3), TILES[e.tile].name, '#fff', { size: 0.36, rise: 0.5, dur: 1800 });
  cheer(s, e.pid);
  await sleep(700);
}

// Won at auction: a gavel bangs three times on the street, a banner shows the price, then the usual SOLD
export async function auctionSold(s, e, pay) {
  const color = colorOf(s, e.pid);
  const pos = tileSpot(e.tile, 0);
  const gavel = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#6b3f22', roughness: 0.45 });
  const band = new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: 0.8, roughness: 0.3 });
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.6, 18), wood); head.rotation.z = Math.PI / 2;
  for (const x of [-0.22, 0.22]) { // bands wrap the head (its own axis is y)
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 18), band); b.position.y = x; head.add(b); }
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.1, 10), wood); handle.position.set(0, 0, 0.6); handle.rotation.x = Math.PI / 2;
  const arm = new THREE.Group(); arm.add(head, handle);
  head.position.set(0, 0, 0);
  gavel.add(arm);
  arm.position.set(0, 0, 0);
  gavel.position.copy(pos).add(new THREE.Vector3(0, 0.25, 0));
  gavel.lookAt(new THREE.Vector3(0, gavel.position.y, 0)); // handle points to the centre of the board
  gavel.scale.setScalar(1.8); // big enough to read from the default camera
  gavel.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  s.scene.add(gavel);
  const tw = (s.ambientTween || s.tween).bind(s);
  let card = null; // the SOLD AT AUCTION banner, closed once the purchase has played
  // swing in, then three strikes
  await tw(350, (t) => { arm.position.y = 1.6 * (1 - t) + 0.45 * t; arm.rotation.x = -1.1 * (1 - t) - 0.5 * t; });
  for (let k = 0; k < 3; k++) {
    await tw(140, (t) => { arm.rotation.x = -0.5 + 0.5 * t * t; arm.position.y = 0.45 - 0.29 * t * t; });
    sfx.gavel(1);
    dust(s, pos.clone().setY(BOARD_Y + 0.05), { n: 6 });
    if (k === 2) card = banner(s, tileSpot(e.tile, 2.5), { title: 'SOLD AT AUCTION', amount: din(e.amount || 0), line: `${nameOf(s, e.pid)} · ${TILES[e.tile].name}`, color });
    await tw(k === 2 ? 260 : 180, (t) => { arm.rotation.x = -0.5 * t; arm.position.y = 0.16 + 0.29 * t; });
  }
  tw(400, (t) => { arm.position.y = 0.45 + t * 1.6; gavel.traverse((m) => { if (m.isMesh) { m.material.transparent = true; m.material.opacity = 1 - t; } }); })
    .then(() => { s.scene.remove(gavel); gavel.traverse((m) => m.geometry?.dispose()); wood.dispose(); band.dispose(); });
  await bought(s, e, pay);
  card?.close();
}

// Nobody bid: a grey UNSOLD stamp, and the street stays with the bank
export async function unsold(s, e) {
  const pos = tileSpot(e.tile, 0);
  sfx.aww();
  floatText(s, tileSpot(e.tile, 1.3), 'Stays with the bank', '#e8e2d8', { size: 0.32, rise: 0.5, dur: 2000 });
  await stamp(s, pos, 'UNSOLD', '#7a7f87', { size: 1.1, hold: 1000, angle: (Math.random() - 0.5) * 0.4 });
}

export async function mortgaged(s, e) {
  const pos = tileSpot(e.tile, 0);
  if (e.on) await stamp(s, pos, 'MORTGAGED', '#b3261e', { size: 1.2, hold: 900 });
  else await stamp(s, pos, 'PAID OFF', '#2e7d32', { size: 1.1, hold: 900 });
  s.revealMortgage?.(e.tile);
}

export async function bankrupt(s, e) {
  s.focusOn?.([() => spotOf(s, e.pid, 0)]);
  const pos = spotOf(s, e.pid, 0);
  floatText(s, pos.clone().setY(BOARD_Y + 1.1), `${nameOf(s, e.pid)} is bankrupt`, '#ffb4a8', { size: 0.34, rise: 0.6, dur: 2600 });
  stamp(s, pos, 'BANKRUPT', '#4a3f35', { size: 1.3, hold: 1600 });
  blackout(s);
  await topple(s, e.pid);
  s.focusOn?.(null);
}

export function toJail(s) {
  s.city?.police?.(4.6);   // police cars race through the diorama
  dusk(s, 4600, 0.62);
  sfx.sirenSoft(3);
  return policeLights(s);
}

// Dim the daylight for a while so city lights and fireworks stand out (depth 0..1)
export function dusk(s, ms, depth) {
  const env = s.env; if (!env?.sun) return;
  const base = (s.lightBase ||= { sun: env.sun.intensity, hemi: env.hemi?.intensity ?? 0, env: s.scene.environmentIntensity ?? 1 });
  const job = (s.duskJob = {});
  (s.ambientTween ? s.ambientTween.bind(s) : s.tween.bind(s))(ms, (t) => {
    if (s.duskJob !== job) return; // a newer dusk took over
    const k = (t < 0.12 ? t / 0.12 : t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1) * depth;
    env.sun.intensity = base.sun * (1 - k);
    const fl = s.flash || 0; // lightning flashes during a storm
    if (env.hemi) env.hemi.intensity = base.hemi * (1 - k * 0.8) + base.hemi * 1.6 * fl;
    s.scene.environmentIntensity = base.env * (1 - k * 0.8) + base.env * 1.2 * fl;
  }).then(() => {
    if (s.duskJob !== job) return;
    s.duskJob = null; // daylight.js may move the lights again
    env.sun.intensity = base.sun; if (env.hemi) env.hemi.intensity = base.hemi; s.scene.environmentIntensity = base.env;
  });
}

// ---------- fireworks over the diorama ----------
function launch(s, color) {
  const r = CITY_HALF * 0.75;
  const x = (Math.random() - 0.5) * 2 * r, z = (Math.random() - 0.5) * 2 * r;
  const start = new THREE.Vector3(x, BOARD_Y + 0.3, z);
  const peak = new THREE.Vector3(x + (Math.random() - 0.5) * 0.6, BOARD_Y + 1.7 + Math.random() * 0.9, z + (Math.random() - 0.5) * 0.6);
  const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color: '#fff4d0', transparent: true, depthWrite: false }));
  head.scale.setScalar(0.16); head.renderOrder = 40;
  const trailGeo = new THREE.BufferGeometry().setFromPoints([start.clone(), start.clone()]);
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0.8 }));
  s.scene.add(head, trail);
  sfx.rocket();
  return s.tween(650, (t) => {
    const k = 1 - (1 - t) ** 2;
    head.position.lerpVectors(start, peak, k);
    const tail = head.position.clone().lerp(start, 0.35 * (1 - t) + 0.05);
    trailGeo.setFromPoints([tail, head.position]);
  }).then(() => {
    s.scene.remove(head, trail); head.material.dispose(); trail.material.dispose(); trailGeo.dispose();
    burst(s, peak, color);
  });
}
function burst(s, at, color) {
  const N = 150;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), vel = [];
  const base = new THREE.Color(color), white = new THREE.Color('#fff6d8'), c = new THREE.Color();
  for (let k = 0; k < N; k++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    const sp = 1.5 + Math.random() * 0.6;
    vel.push(new THREE.Vector3(r * Math.cos(a) * sp, u * sp, r * Math.sin(a) * sp));
    c.copy(Math.random() < 0.22 ? white : base);
    col.set([c.r, c.g, c.b], k * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.26, map: puffTexture(), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.renderOrder = 40;
  s.scene.add(pts);
  sfx.boom();
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false }));
  flash.position.copy(at); flash.renderOrder = 39; s.scene.add(flash);
  return s.tween(1700, (t) => {
    const time = t * 1.7, drag = (1 - Math.exp(-time * 2.2)) / 2.2;
    for (let k = 0; k < N; k++) {
      const v = vel[k];
      pos[k * 3] = at.x + v.x * drag;
      pos[k * 3 + 1] = at.y + v.y * drag - 0.45 * time * time;
      pos[k * 3 + 2] = at.z + v.z * drag;
    }
    geo.attributes.position.needsUpdate = true;
    mat.size = 0.26 * (1 - t * 0.5);
    mat.opacity = t < 0.6 ? 1 : (1 - (t - 0.6) / 0.4) * (0.6 + Math.random() * 0.4); // twinkle as it fades
    flash.scale.setScalar(2.4 * (1 - t) + 0.01);
    flash.material.opacity = Math.max(0, 0.85 - t * 2.5);
  }).then(() => { s.scene.remove(pts, flash); geo.dispose(); mat.dispose(); flash.material.dispose(); });
}
export async function fireworks(s, colors, { n = 4, gap = 380 } = {}) {
  for (let k = 0; k < n; k++) {
    launch(s, colors[k % colors.length]);
    await sleep(gap * (0.7 + Math.random() * 0.6));
  }
}
// A player completes a colour set, builds a hotel, or wins
export function celebrate(s, color, { rockets = 4, extra = ['#ffffff', '#f2c14e'] } = {}) {
  s.city?.kulaFlash?.(color, 3.5);
  dusk(s, 900 + rockets * 420 + 1800, Math.min(0.5, 0.2 + rockets * 0.03));
  return fireworks(s, [color, ...extra, color], { n: rockets });
}
export function blackout(s) {
  s.city?.blackout?.(3.4);
  sfx.powerDown();
  dusk(s, 3600, 0.78);
}
const ownsSet = (s, pid, tile) => {
  const g = TILES[tile]?.group;
  return TILES[tile]?.type === 'property' && GROUP_TILES[g].every((i) => s.state.owners[i] === pid);
};

// ---------- Skupština ----------
export async function lawResult(s, e) {
  const law = LAW_BY_KEY[e.law];
  const color = e.passed ? colorOf(s, e.pid) : '#8a8178';
  const pos = new THREE.Vector3(0, BOARD_Y + 1.9, 0.3);
  sfx.gavel(e.passed ? 3 : 2);
  const short = law.act ? { liquidity: `+${e.to} din`, amnesty: 'Amnesty', debtRelief: 'Debts cleared', eminentDomain: 'Land seized' }[e.law] : lawText(e.law, e.to);
  const b = banner(s, pos, e.passed
    ? { title: law.act ? 'ACT PASSED' : 'NEW LAW', amount: short, line: `${law.name} · passed ${e.yes}–${e.no}`, color }
    : { title: 'REJECTED', amount: short, line: law.act ? `${law.name} · ${e.yes}–${e.no}` : `${law.name} stays ${lawText(e.law, e.from)} · ${e.yes}–${e.no}`, color });
  if (e.passed) {
    s.city?.kulaFlash?.(color, 3);
    confetti(s, new THREE.Vector3(0, BOARD_Y + 1.6, 0.3), [color, '#ffffff', '#f2c14e'], { n: 60, power: 1.6, dur: 1800 });
  }
  await wait(2200 * animScale('read'));
  b.close();
}

// ---------- periodic city life: things that happen over the diorama now and then ----------
function blimpTexture() {
  // The envelope is a sphere stretched 2.4× along its length, which stretches the texture about 3×
  // sideways on its flanks. So the artwork is drawn pre-squeezed by the same amount (SQ) to come out undistorted.
  const SQ = 1 / 3;
  return canvasTex(2048, 1024, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#fbfcfd'); g.addColorStop(0.55, '#e6e9ed'); g.addColorStop(1, '#a9b0b8');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    // thin Serbian tricolour stripe running all the way round, just below the name
    [['#c6363c', 0.56], ['#0c4076', 0.59], ['#ffffff', 0.62]].forEach(([col, y]) => { c.fillStyle = col; c.fillRect(0, h * y, w, h * 0.03); });
    // the name, centred on each flank (u = 0.25 and 0.75)
    for (const x of [0.25, 0.75]) {
      c.save(); c.translate(w * x, h * 0.41); c.scale(SQ, 1);
      c.font = `700 300px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineJoin = 'round'; c.lineWidth = 22; c.strokeStyle = '#ffffff'; c.strokeText('GAZDA', 0, 0);
      c.fillStyle = '#c6363c'; c.fillText('GAZDA', 0, 0);
      c.restore();
    }
  });
}
export function blimp(s) {
  const g = new THREE.Group();
  const env = new THREE.Mesh(new THREE.SphereGeometry(0.5, 40, 20), new THREE.MeshStandardMaterial({ map: blimpTexture(), roughness: 0.5, metalness: 0.1 }));
  env.scale.set(2.4, 0.8, 0.8); // long along x; the name sits on both sides
  const finMat = new THREE.MeshStandardMaterial({ color: '#c6363c', roughness: 0.5 });
  for (const [ry, rz] of [[0, 0], [0, Math.PI / 2]]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.02), finMat);
    fin.position.set(-1.05, 0, 0); fin.rotation.set(rz, ry, 0);
    g.add(fin);
  }
  const gond = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.12), new THREE.MeshStandardMaterial({ color: '#2b3440', roughness: 0.4 }));
  gond.position.set(0.1, -0.43, 0);
  const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color: '#ff3b2f', transparent: true, depthWrite: false }));
  lamp.position.set(0.1, -0.52, 0); lamp.scale.setScalar(0.18);
  g.add(env, gond, lamp);
  const side = Math.random() < 0.5 ? 1 : -1;
  const a = new THREE.Vector3(-11 * side, 3.3, -0.5 + Math.random() * 1.5), b = new THREE.Vector3(11 * side, 3.6, 1.5 + Math.random() * 2);
  g.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  g.scale.setScalar(1.5);
  s.scene.add(g);
  return s.ambientTween(34000, (t) => {
    g.position.lerpVectors(a, b, t);
    g.position.y += Math.sin(t * 20) * 0.06;
    g.rotation.z = Math.sin(t * 14) * 0.03;
    lamp.material.opacity = Math.sin(t * 160) > 0.6 ? 1 : 0.1;
  }).then(() => { s.scene.remove(g); g.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); });
}
export function plane(s) {
  const g = new THREE.Group();
  const livery = [['#f4f6f8', '#0c4076', '#c6363c'], ['#f4f6f8', '#1b5e20', '#f2c14e'], ['#eceff1', '#37474f', '#ff7043'], ['#fafafa', '#6a1b9a', '#26c6da']][Math.floor(Math.random() * 4)];
  const white = new THREE.MeshStandardMaterial({ color: livery[0], roughness: 0.4 });
  const blue = new THREE.MeshStandardMaterial({ color: livery[1], roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.7, 12), white); body.rotation.z = Math.PI / 2;
  const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.66, 12, 1, false, Math.PI * 0.6, Math.PI * 0.8), blue); belly.rotation.z = Math.PI / 2;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), white); nose.position.x = 0.35;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.8), new THREE.MeshStandardMaterial({ color: '#b9c3cf', roughness: 0.4 }));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.012), new THREE.MeshStandardMaterial({ color: livery[2] })); tail.position.set(-0.32, 0.08, 0);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.01, 0.26), white); stab.position.set(-0.32, 0.02, 0);
  g.add(body, belly, nose, wing, tail, stab);
  // a mostly sideways pass in front of the city, so it crosses the screen rather than flying at the camera
  const ang = (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.6, r = 10;
  const a = new THREE.Vector3(Math.cos(ang) * r, 2.7, Math.sin(ang) * r * 0.5 + 0.8), b = new THREE.Vector3(-Math.cos(ang) * r, 3.0, -Math.sin(ang) * r * 0.5 + 0.8);
  g.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  g.scale.setScalar(1.7);
  s.scene.add(g);
  // contrail: puffs left behind that spread and fade
  const trail = [];
  let lastPuff = 0;
  return s.ambientTween(24000, (t) => {
    const k = Math.min(1, t / 0.6);
    g.position.lerpVectors(a, b, k);
    g.visible = t < 0.6;
    if (t < 0.6 && t - lastPuff > 0.004) {
      lastPuff = t;
      const m = new THREE.SpriteMaterial({ map: puffTexture(), color: '#aab6c4', transparent: true, depthWrite: false, opacity: 0.7 });
      const sp = new THREE.Sprite(m); sp.position.copy(g.position).add(new THREE.Vector3(Math.cos(g.rotation.y) * -0.6, 0, Math.sin(g.rotation.y) * 0.6));
      sp.scale.setScalar(0.18); sp.userData.born = t; s.scene.add(sp); trail.push(sp);
    }
    for (const sp of trail) {
      const age = (t - sp.userData.born) / 0.5;
      sp.scale.setScalar(0.18 + age * 0.7);
      sp.material.opacity = Math.max(0, 0.75 * (1 - age));
    }
  }).then(() => {
    s.scene.remove(g); g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    for (const sp of trail) { s.scene.remove(sp); sp.material.dispose(); }
  });
}
export function kulaShow(s) {
  const seq = ['#ff2030', '#2f6dff', '#ffffff', '#ff2030', '#2f6dff', '#ffffff'];
  seq.forEach((c, k) => setTimeout(() => s.city?.kulaFlash?.(c, 1.4), k * 1100));
  return Promise.resolve();
}
export function skyFireworks(s) {
  const palettes = [['#e53935', '#1e88e5', '#ffffff'], ['#f2c14e', '#ffffff', '#ffb300'], ['#8e24aa', '#43a047', '#fdd835'], ['#fb8c00', '#1e88e5', '#ffffff']];
  return fireworks(s, palettes[Math.floor(Math.random() * palettes.length)], { n: 3 + Math.floor(Math.random() * 3), gap: 500 });
}

// ---------- more city events ----------
const glowMat = (color, opacity = 1) => new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false, opacity });
const cleanup = (s, ...objs) => { for (const o of objs) { s.scene.remove(o); o.traverse?.((x) => { x.geometry?.dispose(); if (x.material && !x.material.userData?.shared) { x.material.map && x.material.map !== puffTex && x.material.map.dispose(); x.material.dispose(); } }); } };

// Drone show: drones rise from Ušće and draw the Serbian flag, the word GAZDA and a heart in the sky
function textPoints(text, n) {
  const c = document.createElement('canvas'); c.width = 220; c.height = 60;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.font = `700 52px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 110, 32);
  const data = x.getImageData(0, 0, 220, 60).data, pts = [];
  for (let yy = 0; yy < 60; yy += 3) for (let xx = 0; xx < 220; xx += 3) if (data[(yy * 220 + xx) * 4 + 3] > 128) pts.push([xx / 220 - 0.5, 0.5 - yy / 60]);
  const out = [];
  for (let k = 0; k < n; k++) out.push(pts[Math.floor((k * pts.length) / n)]);
  return out;
}
export function droneShow(s) {
  const N = 96, W = 4.6, H = 1.35, center = new THREE.Vector3(0.3, BOARD_Y + 2.4, 0.6);
  // formations in a flat plane facing the usual camera (tilted back a little)
  const tilt = new THREE.Matrix4().makeRotationX(-0.55);
  const place = (u, v) => new THREE.Vector3(u * W, v * H * 2, 0).applyMatrix4(tilt).add(center);
  const flag = [], word = [], heart = [], pad = [];
  for (let k = 0; k < N; k++) {
    const row = Math.floor(k / 32), col = k % 32;
    flag.push({ p: place(col / 31 - 0.5, 0.33 - row * 0.33), c: ['#ff2a35', '#2f6dff', '#ffffff'][row] });
    const a = (k / N) * Math.PI * 2, hx = 16 * Math.sin(a) ** 3, hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    heart.push({ p: place(hx / 60, hy / 40), c: '#ff3b5c' });
    pad.push(new THREE.Vector3(-0.9 + (k % 12) * 0.16, BOARD_Y + 0.35, 0.2 + Math.floor(k / 12) * 0.16));
  }
  textPoints('GAZDA', N).forEach(([u, v]) => word.push({ p: place(u, v * 0.9), c: '#ffd36b' }));
  const drones = pad.map((p) => { const sp = new THREE.Sprite(glowMat('#ffffff')); sp.scale.setScalar(0.27); sp.position.copy(p); sp.renderOrder = 45; s.scene.add(sp); return sp; });
  dusk(s, 25000, 0.55);
  // timeline: rise → flag → GAZDA → heart → land
  const steps = [[null, flag, 3.2], [flag, flag, 2.6], [flag, word, 2.4], [word, word, 3.2], [word, heart, 2.4], [heart, heart, 3], [heart, null, 3.2]];
  const total = steps.reduce((n, st) => n + st[2], 0);
  const col = new THREE.Color(), col2 = new THREE.Color();
  return s.ambientTween(total * 1000, (t) => {
    let time = t * total, i = 0;
    while (i < steps.length - 1 && time > steps[i][2]) { time -= steps[i][2]; i++; }
    const [from, to, dur] = steps[i];
    const k = ease(Math.min(1, time / dur));
    drones.forEach((d, n) => {
      const a = from ? from[n].p : pad[n], b = to ? to[n].p : pad[n];
      d.position.lerpVectors(a, b, k);
      d.position.y += Math.sin(t * 60 + n) * 0.01;
      col.set(from ? from[n].c : '#ffffff'); col2.set(to ? to[n].c : '#ffffff');
      d.material.color.copy(col).lerp(col2, k);
      d.material.opacity = 0.75 + Math.sin(t * 90 + n * 1.7) * 0.25;
    });
  }).then(() => cleanup(s, ...drones));
}

// Helicopter: flies in, circles the city twice, flies off
export function helicopter(s) {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.4 }), white = new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.4 }), dark = new THREE.MeshStandardMaterial({ color: '#263238', roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), red); body.scale.set(1.5, 1, 1);
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), new THREE.MeshStandardMaterial({ color: '#90caf9', roughness: 0.1, metalness: 0.3 })); glass.position.set(0.1, 0.02, 0);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.015, 0.42, 8), white); boom.rotation.z = Math.PI / 2; boom.position.set(-0.32, 0.03, 0);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.01), red); fin.position.set(-0.52, 0.07, 0);
  const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.12, 0.012), dark); tailRotor.position.set(-0.52, 0.07, 0.02);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6), dark); mast.position.y = 0.14;
  const rotor = new THREE.Group(); rotor.position.y = 0.17;
  for (const r of [0, Math.PI / 2]) { const blade = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.006, 0.03), dark); blade.rotation.y = r; rotor.add(blade); }
  for (const z of [-0.08, 0.08]) { const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.32, 6), dark); skid.rotation.z = Math.PI / 2; skid.position.set(0, -0.13, z); g.add(skid); }
  const beacon = new THREE.Sprite(glowMat('#ff3b2f')); beacon.scale.setScalar(0.12); beacon.position.set(0, -0.12, 0);
  g.add(body, glass, boom, fin, tailRotor, mast, rotor, beacon);
  g.scale.setScalar(1.6);
  s.scene.add(g);
  const R = 3.2, h = BOARD_Y + 2.2, start = Math.random() * Math.PI * 2;
  const enter = new THREE.Vector3(Math.cos(start) * 12, h + 1, Math.sin(start) * 12);
  const circ = (a) => new THREE.Vector3(Math.cos(a) * R, h + Math.sin(a * 2) * 0.15, Math.sin(a) * R * 0.8 + 0.4);
  const prev = new THREE.Vector3();
  return s.ambientTween(26000, (t) => {
    prev.copy(g.position);
    if (t < 0.15) g.position.lerpVectors(enter, circ(start), ease(t / 0.15));
    else if (t < 0.85) g.position.copy(circ(start + ((t - 0.15) / 0.7) * Math.PI * 4));
    else g.position.lerpVectors(circ(start + Math.PI * 4), enter.clone().multiplyScalar(-1).setY(h + 1.5), ease((t - 0.85) / 0.15));
    const dx = g.position.x - prev.x, dz = g.position.z - prev.z;
    if (Math.hypot(dx, dz) > 1e-4) g.rotation.y = -Math.atan2(dz, dx);
    g.rotation.z = -0.12; // nose down in flight
    rotor.rotation.y = t * 2600;
    tailRotor.rotation.z = t * 3000;
    beacon.material.opacity = Math.sin(t * 300) > 0.5 ? 1 : 0.1;
  }).then(() => cleanup(s, g));
}

// Banner plane: a little yellow plane towing an advertising banner
function bannerTexture() {
  return canvasTex(1024, 128, (c, w, h) => {
    c.fillStyle = '#fffdf6'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#c6363c'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8);
    c.font = `700 76px ${FONT}`; c.fillStyle = '#c6363c'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('GAZDA · KUPI · GRADI · NAPLATI', w / 2, h / 2 + 4, w - 40);
  });
}
export function bannerPlane(s) {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: '#f2c14e', roughness: 0.45 }), dark = new THREE.MeshStandardMaterial({ color: '#263238' });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.42, 10), yellow); body.rotation.z = Math.PI / 2;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.62), yellow); wing.position.set(0.04, 0.04, 0);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.01), yellow); tail.position.set(-0.2, 0.05, 0);
  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.16, 0.02), dark); prop.position.x = 0.23;
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.2), new THREE.MeshStandardMaterial({ map: bannerTexture(), side: THREE.DoubleSide, roughness: 0.8 }));
  banner.position.set(-1.25, -0.02, 0);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.4, 4), dark); rope.rotation.z = Math.PI / 2; rope.position.set(-0.3, 0, 0);
  g.add(body, wing, tail, prop, banner, rope);
  g.scale.setScalar(1.5);
  const dir = Math.random() < 0.5 ? 1 : -1;
  const a = new THREE.Vector3(-11 * dir, BOARD_Y + 2.5, 1.6), b = new THREE.Vector3(11 * dir, BOARD_Y + 2.7, 0.4);
  g.rotation.y = dir > 0 ? 0 : Math.PI;
  if (dir < 0) banner.scale.x = -1; // keep the text reading left to right from the usual view
  s.scene.add(g);
  return s.ambientTween(22000, (t) => {
    g.position.lerpVectors(a, b, t);
    g.position.y += Math.sin(t * 25) * 0.05;
    prop.rotation.x = t * 3000;
    banner.rotation.x = Math.sin(t * 90) * 0.12; // fluttering
  }).then(() => cleanup(s, g));
}

// Air show: three jets in a V trailing red, blue and white smoke
export function airShow(s) {
  const jets = [], smoke = [];
  const colors = ['#e53935', '#1e4fb8', '#ffffff'];
  const grey = new THREE.MeshStandardMaterial({ color: '#9aa4ae', roughness: 0.35, metalness: 0.4 });
  const ang = (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.5;
  const dirV = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang) * 0.4).normalize();
  const side = new THREE.Vector3(-dirV.z, 0, dirV.x);
  [[0, 0], [-0.55, -0.45], [-0.55, 0.45]].forEach(([back, off], k) => {
    const j = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.5, 10), grey); body.rotation.z = -Math.PI / 2;
    const wing = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.05, 0, 0), new THREE.Vector3(-0.18, 0, 0.28), new THREE.Vector3(-0.18, 0, -0.28)]), grey);
    wing.geometry.computeVertexNormals(); wing.material = grey.clone(); wing.material.side = THREE.DoubleSide;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.008), grey); fin.position.set(-0.17, 0.05, 0);
    j.add(body, wing, fin); j.scale.setScalar(1.5);
    j.rotation.y = -Math.atan2(dirV.z, dirV.x);
    j.userData = { back, off, color: colors[k], last: 0 };
    s.scene.add(j); jets.push(j);
  });
  const start = dirV.clone().multiplyScalar(-12).add(new THREE.Vector3(0, BOARD_Y + 2.9, 0.6)), end = dirV.clone().multiplyScalar(12).add(new THREE.Vector3(0, BOARD_Y + 3.1, 0.6));
  sfx.whoosh?.();
  return s.ambientTween(14000, (t) => {
    const k = Math.min(1, t / 0.55);
    for (const j of jets) {
      const { back, off } = j.userData;
      j.position.lerpVectors(start, end, k).addScaledVector(dirV, back).addScaledVector(side, off);
      j.visible = t < 0.55;
      if (t < 0.55 && t - j.userData.last > 0.0025) {
        j.userData.last = t;
        const sp = new THREE.Sprite(glowMat(j.userData.color, 0.85));
        sp.position.copy(j.position).addScaledVector(dirV, -0.4); sp.scale.setScalar(0.24); sp.userData.born = t; sp.renderOrder = 41;
        s.scene.add(sp); smoke.push(sp);
      }
    }
    for (const sp of smoke) {
      const age = (t - sp.userData.born) / 0.45;
      sp.scale.setScalar(0.24 + age * 0.9);
      sp.position.y -= 0.0008;
      sp.material.opacity = Math.max(0, 0.85 * (1 - age));
    }
  }).then(() => cleanup(s, ...jets, ...smoke));
}

// Balloon festival: striped hot-air balloons rise from around the board and drift away
function balloonMesh(cols) {
  const tex = canvasTex(256, 8, (c, w) => { for (let i = 0; i < 12; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect((i * w) / 12, 0, w / 12 + 1, 8); } });
  const g = new THREE.Group();
  const env = new THREE.Mesh(new THREE.LatheGeometry([[0.0, 0], [0.06, 0.02], [0.14, 0.12], [0.24, 0.3], [0.28, 0.46], [0.26, 0.6], [0.18, 0.7], [0.0, 0.74]].map(([x, y]) => new THREE.Vector2(x, y)), 28),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide }));
  env.position.y = 0.12;
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.07), new THREE.MeshStandardMaterial({ color: '#8a5a2b' }));
  g.add(env, basket);
  return g;
}
export function balloonFestival(s) {
  const sets = [['#e53935', '#fdd835'], ['#1e88e5', '#ffffff'], ['#43a047', '#fdd835'], ['#8e24aa', '#ff7043'], ['#c6363c', '#0c4076', '#ffffff'], ['#fb8c00', '#26c6da']];
  const balloons = sets.map((cols, k) => {
    const b = balloonMesh(cols);
    const a = (k / sets.length) * Math.PI * 2 + Math.random() * 0.4;
    b.userData = { from: new THREE.Vector3(Math.cos(a) * 7.5, 0.1, Math.sin(a) * 6.5), drift: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(3), delay: k * 0.06, spin: Math.random() * 6 };
    b.scale.setScalar(0.01);
    s.scene.add(b);
    return b;
  });
  return s.ambientTween(32000, (t) => {
    for (const b of balloons) {
      const { from, drift, delay, spin } = b.userData;
      const u = Math.max(0, (t - delay) / (1 - delay));
      b.position.copy(from).addScaledVector(drift, u);
      b.position.y = 0.1 + u * u * 5.5 + u * 1.5;
      b.rotation.y = spin + u * 2;
      b.scale.setScalar(u > 0 ? Math.min(1.3, u * 12) : 0.01);
      b.visible = u < 0.98;
    }
  }).then(() => cleanup(s, ...balloons));
}

// Passing shower: a cloud drifts over the city with rain, followed by a rainbow over the river
export function shower(s) {
  // A storm rolls in: dark clouds, the city dims, heavy rain and lightning. Then the clouds
  // lighten and drift on, and a rainbow appears.
  const storm = new THREE.Group();
  // slate-grey storm clouds; a little self-glow keeps them grey (not black) while the city is dimmed
  const dark = new THREE.MeshLambertMaterial({ color: '#5d6673', emissive: '#2b313a', transparent: true, opacity: 0.97 });
  const mid = new THREE.MeshLambertMaterial({ color: '#7a8390', emissive: '#363c46', transparent: true, opacity: 0.95 });
  const puffs = [];
  for (let layer = 0; layer < 2; layer++) {
    for (let k = 0; k < 16; k++) {
      const r = 0.45 + Math.random() * 0.4;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), layer ? mid : dark);
      puff.position.set((k - 7.5) * 0.36 + (Math.random() - 0.5) * 0.25, layer * 0.32 + Math.random() * 0.2, (Math.random() - 0.5) * 1.6);
      puff.scale.y = 0.62;
      puff.userData.bob = Math.random() * Math.PI * 2;
      storm.add(puff); puffs.push(puff);
    }
  }
  // heavy rain falls from under the whole cloud bank
  const DROPS = 520, pos = new Float32Array(DROPS * 6);
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: '#cfe0f5', transparent: true, opacity: 0.9 }));
  const drops = Array.from({ length: DROPS }, () => ({ x: (Math.random() - 0.5) * 5.4, z: (Math.random() - 0.5) * 1.8, ph: Math.random() }));
  // lightning: a jagged bolt and a flash of light
  const boltGeo = new THREE.BufferGeometry();
  const bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: '#f4f6ff', transparent: true, opacity: 0 }));
  const glow = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: '#9fb6ff', transparent: true, opacity: 0, linewidth: 3 }));
  const makeBolt = (x, z, top) => {
    const pts = []; let px = x, pz = z;
    for (let i = 0; i <= 9; i++) {
      const y = top - (top - BOARD_Y - 0.12) * (i / 9);
      pts.push(new THREE.Vector3(px, y, pz));
      px += (Math.random() - 0.5) * 0.32; pz += (Math.random() - 0.5) * 0.18;
    }
    boltGeo.setFromPoints(pts);
  };
  // rainbow: seven thin arcs
  const rainbow = new THREE.Group();
  ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#3949ab', '#8e24aa'].forEach((c, k) => {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(2.4 - k * 0.07, 0.035, 6, 64, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false }));
    rainbow.add(arc);
  });
  rainbow.position.set(-0.3, BOARD_Y, -0.6);
  rainbow.rotation.y = 0.25;
  s.scene.add(storm, rain, bolt, glow, rainbow);

  const DUR = 34000;
  dusk(s, DUR * 0.62, 0.55); // the city goes dark under the storm
  // the storm rolls in, sits over the city, then drifts away
  const a = new THREE.Vector3(-11, BOARD_Y + 3.0, 0.6), mid0 = new THREE.Vector3(0, BOARD_Y + 3.0, 0.4), b = new THREE.Vector3(12, BOARD_Y + 3.3, 0);
  const strikes = [0.2, 0.27, 0.33, 0.41, 0.47, 0.52].map((t) => t + (Math.random() - 0.5) * 0.03);
  let nextStrike = 0, strikeAt = -1;
  const grey = new THREE.Color('#5d6673'), light = new THREE.Color('#e4e7ec');
  const greyMid = new THREE.Color('#7a8390');
  const glowDark = new THREE.Color('#2b313a'), glowMid = new THREE.Color('#363c46'), glowLight = new THREE.Color('#9aa0a8');
  return s.ambientTween(DUR, (t) => {
    if (t < 0.16) storm.position.lerpVectors(a, mid0, ease(t / 0.16));
    else if (t < 0.56) storm.position.copy(mid0).add(new THREE.Vector3((t - 0.16) * 2.2, 0, 0));
    else storm.position.lerpVectors(mid0.clone().add(new THREE.Vector3(0.88, 0, 0)), b, ease((t - 0.56) / 0.44));
    // the clouds lighten as the storm passes
    const clear = t < 0.52 ? 0 : Math.min(1, (t - 0.52) / 0.16);
    dark.color.copy(grey).lerp(light, clear); mid.color.copy(greyMid).lerp(light, clear);
    dark.emissive.copy(glowDark).lerp(glowLight, clear); mid.emissive.copy(glowMid).lerp(glowLight, clear);
    dark.opacity = mid.opacity = 0.97 - clear * 0.25;
    puffs.forEach((p, i) => { p.position.y += Math.sin(t * 40 + p.userData.bob) * 0.0006; });

    const raining = t > 0.12 && t < 0.58;
    rain.visible = raining;
    if (raining) {
      rain.material.opacity = t < 0.18 ? (t - 0.12) / 0.06 * 0.9 : t > 0.52 ? (0.58 - t) / 0.06 * 0.9 : 0.9;
      for (let i = 0; i < DROPS; i++) {
        const d = drops[i], fall = ((t * 90 + d.ph) % 1);
        const x = storm.position.x + d.x + fall * 0.12, z = storm.position.z + d.z, y = storm.position.y - 0.3 - fall * 2.75;
        pos.set([x, y, z, x - 0.035, y - 0.32, z], i * 6);
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
    // lightning strikes, each followed a moment later by thunder
    if (nextStrike < strikes.length && t >= strikes[nextStrike]) {
      nextStrike++; strikeAt = t;
      makeBolt(storm.position.x + (Math.random() - 0.5) * 3.6, storm.position.z + (Math.random() - 0.5) * 1.0, storm.position.y - 0.2);
      setTimeout(() => sfx.thunder?.(), 350 + Math.random() * 900);
    }
    const since = (t - strikeAt) * DUR; // ms since the last strike
    const on = strikeAt >= 0 && since < 260 ? (since < 70 || (since > 120 && since < 190) ? 1 : 0.25) : 0;
    bolt.material.opacity = on; glow.material.opacity = on * 0.6;
    s.flash = on;

    // the rainbow fades in after the rain and out again
    const rb = t < 0.6 ? 0 : t < 0.7 ? (t - 0.6) / 0.1 : t > 0.92 ? 1 - (t - 0.92) / 0.08 : 1;
    rainbow.children.forEach((arc) => { arc.material.opacity = rb * 0.55; });
  }).then(() => { s.flash = 0; cleanup(s, storm, rain, bolt, glow, rainbow); });
}
