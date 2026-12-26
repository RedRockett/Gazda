// The 3D world around the board: a miniature Belgrade in the centre of the board,
// and an outdoor terrace with a wooden table around it. Everything is generated in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isCyrillic, translit } from './i18n.js';
import { ICONS, NAME_FONT, roundRect, fitText, CARD_TEXT } from './icons.js';
import { buildScenery } from './scenery.js';

export const BOARD_Y = 0.15; // printed board surface
const LAND_Y = BOARD_Y + 0.03; // where land meshes are placed (bevel included)
export const LAND_TOP = BOARD_Y + 0.15; // walkable top of the land
const WATER_Y = BOARD_Y + 0.09;
const EDGE = 4.42; // the city is modelled on this square, then scaled down
const CITY_SCALE = 0.7, CITY_YSCALE = 0.72; // smaller and lower so it never hides the properties
export const CITY_HALF = EDGE * CITY_SCALE;

// ---------- small helpers ----------
let seed = 20261220;
function rnd() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (a, b) => a + rnd() * (b - a);
const pickR = (arr) => arr[Math.floor(rnd() * arr.length)];

function canvasTexture(w, h, draw, repeat) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
  }
  tex.anisotropy = 8;
  return tex;
}

function smooth(points, n = 180) {
  const c = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  return c.getPoints(n).slice(0, -1).map((v) => [v.x, v.z]);
}
function ellipse(cx, cz, rx, rz, n = 40, rot = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, z = Math.sin(a) * rz;
    out.push([cx + x * Math.cos(rot) - z * Math.sin(rot), cz + x * Math.sin(rot) + z * Math.cos(rot)]);
  }
  return out;
}
function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const toShape = (pts) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
const toPath = (pts) => new THREE.Path(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
function flatShape(pts, holes = []) {
  const s = toShape(pts);
  holes.forEach((h) => s.holes.push(toPath(h)));
  const g = new THREE.ShapeGeometry(s, 24);
  g.rotateX(-Math.PI / 2);
  return g;
}
function lerpLine(pts, z) { // x on a polyline given as [[x,z],…] sorted by z
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    if (z >= z1 && z <= z2) return x1 + ((z - z1) / (z2 - z1)) * (x2 - x1);
  }
  return z < pts[0][1] ? pts[0][0] : pts[pts.length - 1][0];
}

// ---------- performance: merge static meshes that share a look into one draw call ----------
function matKey(m) {
  return [m.type, m.color?.getHexString(), m.roughness, m.metalness, m.clearcoat, m.map?.uuid, m.normalMap?.uuid,
    m.transparent, m.opacity, m.side, m.flatShading, m.vertexColors, m.fog, m.emissive?.getHexString()].join('|');
}
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  root.traverse((o) => {
    if (o.userData.dynamic) return;
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || o.isSkinnedMesh) return;
    for (let p = o.parent; p && p !== root; p = p.parent) if (p.userData.dynamic) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) return; // keep anything unusual as it is
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const key = matKey(o.material) + (g.attributes.color ? '|c' : '');
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [], cast: false, receive: false });
    const b = buckets.get(key);
    b.geos.push(g); b.cast ||= o.castShadow; b.receive ||= o.receiveShadow;
    victims.push(o);
  });
  for (const o of victims) o.parent.remove(o);
  for (const b of buckets.values()) {
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, b.mat);
    m.castShadow = b.cast; m.receiveShadow = b.receive;
    root.add(m);
  }
}

// ---------- geography (x = east, z = south; north is the back of the board) ----------
const SAVA_RIGHT = [[-0.1, -0.6], [-1.0, 1.1], [-1.95, 3.0], [-2.0, 4.4]];
const SAVA_LEFT = [[-1.0, -1.0], [-1.95, 0.9], [-2.95, 3.2], [-3.2, 4.4]];
const bankR = (z) => lerpLine(SAVA_RIGHT, z);
const bankL = (z) => lerpLine(SAVA_LEFT, z);

const RAW = {
  north: [[-4.35, -4.35], [4.35, -4.35], [4.35, -2.55], [2.6, -2.7], [1.0, -2.95], [-0.8, -3.0], [-2.4, -2.75], [-4.35, -2.45]],
  newbg: [[-4.35, -1.95], [-2.8, -1.85], [-1.6, -1.7], [-0.95, -1.5], [-1.0, -1.0], [-1.95, 0.9], [-2.95, 3.2], [-3.2, 4.35], [-4.35, 4.35]],
  oldbg: [[0.2, -1.25], [0.9, -1.15], [1.6, -0.95], [3.0, -0.8], [4.35, -0.7], [4.35, 4.35], [-2.0, 4.35], [-1.95, 3.0], [-1.0, 1.1], [-0.1, -0.6]],
};
const LAKE = ellipse(-0.95, 3.75, 0.5, 0.19, 40, -0.25);
const BEACH = ellipse(-0.95, 3.75, 0.64, 0.31, 40, -0.25);
const ISLAND = ellipse(-0.4, -2.3, 1.05, 0.3, 40, 0.06);
const KALEMEGDAN = [[0.25, -1.12], [1.25, -0.95], [1.35, -0.42], [0.45, -0.5]];
const PLAZA = { x0: 0.15, x1: 1.55, z0: 2.75, z1: 3.85 };
const AVALA = { x: 3.25, z: 3.15, r: 1.15, h: 0.5 };
const HRAM = { x: 2.15, z: 1.55 };

const LAND = {};
for (const k of Object.keys(RAW)) LAND[k] = smooth(RAW[k]);
LAND.island = ISLAND;
const onLand = (x, z) => (inside(LAND.oldbg, x, z) && !inside(LAKE, x, z)) || inside(LAND.newbg, x, z) || inside(LAND.north, x, z) || inside(LAND.island, x, z);
const avalaHeight = (x, z) => {
  const d = Math.hypot(x - AVALA.x, z - AVALA.z);
  return d > AVALA.r * 1.1 ? 0 : AVALA.h * Math.exp(-((d / (AVALA.r * 0.5)) ** 2));
};
const groundY = (x, z) => LAND_TOP + avalaHeight(x, z);

// ---------- textures ----------
const grassTex = () => canvasTexture(256, 256, (c, w, h) => {
  c.fillStyle = '#6fae4f'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = pickR(['#5f9f43', '#7dbb5a', '#68a84a', '#86c063', '#5a9640']);
    c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3);
  }
}, 0.7);

const pavingTex = () => canvasTexture(256, 256, (c, w, h) => {
  c.fillStyle = '#d9d2c2'; c.fillRect(0, 0, w, h);
  c.strokeStyle = '#bfb6a3'; c.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32, h); c.stroke();
    c.beginPath(); c.moveTo(0, i * 32); c.lineTo(w, i * 32); c.stroke();
  }
}, 2.5);

const cityGroundTex = () => canvasTexture(256, 256, (c, w, h) => {
  c.fillStyle = '#b9b4aa'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { c.fillStyle = rnd() < 0.5 ? '#aaa59b' : '#c5c0b6'; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
}, 1);

const waterTex = () => canvasTexture(512, 512, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#3fb7c9'); g.addColorStop(1, '#2a9fb8');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineCap = 'round';
  for (let i = 0; i < 170; i++) {
    const x = rnd() * w, y = rnd() * h, l = 8 + rnd() * 26;
    c.lineWidth = 1 + rnd() * 2;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 3, x + l, y); c.stroke();
  }
}, 2.2);

// Seamless ripple normals, computed from a sum of waves.
function waterNormals() {
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d'), img = c.createImageData(S, S);
  const waves = [];
  for (let i = 0; i < 14; i++) waves.push([Math.round(rr(-9, 9)), Math.round(rr(-9, 9)), rr(0.3, 1), rr(0, 6.28)]);
  const hgt = (x, y) => waves.reduce((sum, [a, b, amp, ph]) => sum + amp * Math.sin((2 * Math.PI * (a * x + b * y)) / S + ph), 0);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1);
    const n = new THREE.Vector3(-dx * 0.6, -dy * 0.6, 1).normalize();
    const o = (y * S + x) * 4;
    img.data[o] = (n.x * 0.5 + 0.5) * 255; img.data[o + 1] = (n.y * 0.5 + 0.5) * 255; img.data[o + 2] = (n.z * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  return t;
}

// Window textures hold 4×4 repeats of a window grid, with some windows lit (warm light).
// Each building samples them at a random window-aligned offset, so no two light up the same way.
const WIN = { old: { cols: 3, rows: 3, lit: 0.16 }, slab: { cols: 4, rows: 4, lit: 0.2 }, glass: { cols: 4, rows: 8, lit: 0.22 } };
function windowsTex(style) {
  const N = 512, cfg = WIN[style], cols = cfg.cols * 4, rows = cfg.rows * 4, cw = N / cols, ch = N / rows;
  const lit = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) if (rnd() < cfg.lit) lit.push([i, j]);
  const win = (i, j) => style === 'glass'
    ? [i * cw + 3, j * ch + 4, cw - 5, ch - 5]
    : [i * cw + cw * 0.28, j * ch + ch * 0.25, cw * 0.44, ch * 0.45];
  const map = canvasTexture(N, N, (c) => {
    c.fillStyle = style === 'glass' ? '#c9d7e2' : '#ffffff'; c.fillRect(0, 0, N, N);
    if (style === 'glass') {
      c.fillStyle = '#ffffff';
      for (let j = 0; j < rows; j++) c.fillRect(0, j * ch, N, 3);
      for (let i = 0; i < cols; i++) c.fillRect(i * cw, 0, 2, N);
    } else {
      c.fillStyle = style === 'slab' ? '#58697a' : '#4d5c6b';
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) c.fillRect(...win(i, j));
    }
    c.fillStyle = '#ffd98a';
    for (const [i, j] of lit) c.fillRect(...win(i, j));
  });
  const emissiveMap = canvasTexture(N, N, (c) => {
    c.fillStyle = '#000000'; c.fillRect(0, 0, N, N);
    c.fillStyle = '#ffc965';
    for (const [i, j] of lit) c.fillRect(...win(i, j));
  });
  for (const t of [map, emissiveMap]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap };
}

// ---------- buildings (merged into a few meshes for speed) ----------
const STYLE_K = { old: 6, slab: 5, glass: 3 };
class CityBuilder {
  constructor() { this.parts = { old: [], slab: [], glass: [] }; this.roofs = []; this.footprints = []; }

  box(style, x, z, w, d, h, wall, roof, rot = 0, y0 = LAND_TOP - 0.005) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv, K = STYLE_K[style];
    const cfg = WIN[style];
    const ou = Math.floor(rnd() * cfg.cols * 4) / (cfg.cols * 4), ov = Math.floor(rnd() * cfg.rows * 4) / (cfg.rows * 4);
    const colors = new Float32Array(24 * 3);
    const cw = new THREE.Color(wall), cr = new THREE.Color(roof);
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const i = f * 4 + v;
        const col = f === 2 ? cr : cw;
        colors.set([col.r, col.g, col.b], i * 3);
        if (f === 2 || f === 3) { uv.setXY(i, 0.001, 0.999); continue; } // plain wall corner of the texture
        const fw = f < 2 ? d : w;
        uv.setXY(i, uv.getX(i) * fw * K / 4 + ou, uv.getY(i) * h * K / 4 + ov);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.rotateY(rot);
    g.translate(x, y0 + h / 2, z);
    this.parts[style].push(g);
    this.footprints.push([x, z, Math.max(w, d) * 0.6]);
    if (style !== 'old' && h > 0.3 && rnd() < 0.7) { // rooftop machinery
      const ox = (rnd() - 0.5) * w * 0.4, oz = (rnd() - 0.5) * d * 0.4;
      this.box('slab', x + ox, z + oz, w * 0.35, d * 0.3, 0.035, '#a3a8ad', '#8d9297', rot, y0 + h);
      this.footprints.pop();
    }
    return y0 + h;
  }

  pitched(x, z, w, d, h, color, rot, y0) {
    this.roofs.push({ x, z, w, d, h, color, rot, y0 });
  }

  free(x, z, r) { return !this.footprints.some(([fx, fz, fr]) => Math.hypot(fx - x, fz - z) < fr + r); }

  meshes() {
    const out = [];
    for (const [style, list] of Object.entries(this.parts)) {
      if (!list.length) continue;
      const tex = windowsTex(style);
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map, emissiveMap: tex.emissiveMap, emissive: '#ffffff', emissiveIntensity: 0.85, vertexColors: true,
        roughness: style === 'glass' ? 0.25 : 0.85, metalness: style === 'glass' ? 0.35 : 0,
      });
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = m.receiveShadow = true;
      out.push(m);
    }
    if (this.roofs.length) {
      const geo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      geo.rotateY(Math.PI / 4);
      geo.translate(0, 0.5, 0);
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), this.roofs.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      this.roofs.forEach((r, i) => {
        q.setFromAxisAngle(up, r.rot);
        m4.compose(new THREE.Vector3(r.x, r.y0, r.z), q, new THREE.Vector3(r.w, r.h, r.d));
        im.setMatrixAt(i, m4);
        im.setColorAt(i, new THREE.Color(r.color));
      });
      im.castShadow = true;
      out.push(im);
    }
    return out;
  }
}

const WALLS = ['#efe6d2', '#e8d5b5', '#f3efe6', '#ddc9a8', '#e9dcc8', '#d4cabb', '#f0d9c0'];
const ROOF_FLAT = ['#8c8279', '#9a948c', '#7d756d'];
const TERRACOTTA = ['#b5562f', '#a84a2a', '#c0653a', '#9c4527'];

// ---------- landmarks ----------
function mat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...opts }); }
function shadowy(o) { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

function avalaTower() {
  const g = new THREE.Group();
  const concrete = mat('#e4e1da'), red = mat('#d23b30'), glass = mat('#55636f', { roughness: 0.3, metalness: 0.4 });
  for (let k = 0; k < 3; k++) { // tripod legs
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.28, 8), concrete);
    const a = (k / 3) * Math.PI * 2;
    leg.position.set(Math.cos(a) * 0.05, 0.13, Math.sin(a) * 0.05);
    leg.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3);
    g.add(leg);
  }
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.04, 0.85, 12), concrete);
  shaft.position.y = 0.26 + 0.425; g.add(shaft);
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.1, 16), glass);
  pod.position.y = 0.96; g.add(pod);
  const podTop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.075, 0.04, 16), concrete);
  podTop.position.y = 1.03; g.add(podTop);
  for (let k = 0; k < 4; k++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.07, 6), k % 2 ? concrete : red);
    seg.position.y = 1.085 + k * 0.07; g.add(seg);
  }
  return shadowy(g);
}

// LED strips on Kula Belgrade, in the colours of the Serbian flag (red top, blue middle, white bottom).
// The materials are shared by all floors, so the city's update() can fade them on and off.
export const KULA_LEDS = {
  red: { mat: new THREE.MeshBasicMaterial({ color: '#ff2a35' }), on: new THREE.Color('#ff2a35') },
  blue: { mat: new THREE.MeshBasicMaterial({ color: '#2f6dff' }), on: new THREE.Color('#2f6dff') },
  white: { mat: new THREE.MeshBasicMaterial({ color: '#ffffff' }), on: new THREE.Color('#ffffff') },
};

function kulaBeograd() { // twisted tower at the riverside
  const g = new THREE.Group();
  const glass = mat('#9fc3d9', { roughness: 0.15, metalness: 0.55 });
  const N = 26;
  const leds = [];
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const s = 0.2 - t * 0.05;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, s * 0.8), glass);
    slab.position.y = 0.03 + i * 0.058;
    slab.rotation.y = t * 1.0;
    g.add(slab);
    // a glowing ring around the top edge of every floor, twisting with the tower
    const colour = i >= (2 * N) / 3 ? 'red' : i >= N / 3 ? 'blue' : 'white';
    const ring = new THREE.Mesh(new THREE.BoxGeometry(s + 0.012, 0.017, s * 0.8 + 0.012), KULA_LEDS[colour].mat);
    ring.position.y = slab.position.y + 0.026;
    ring.rotation.y = slab.rotation.y;
    leds.push(ring);
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.012, 0.18, 6), mat('#dfe6ea', { metalness: 0.6 }));
  spire.position.y = N * 0.058 + 0.09;
  g.add(spire);
  shadowy(g);
  for (const r of leds) g.add(r); // lights cast no shadows
  return g;
}

function hramSvetogSave() {
  const g = new THREE.Group();
  const white = mat('#f4f1ea'), copper = mat('#5fa58f', { roughness: 0.5, metalness: 0.2 }), gold = mat('#e3b23c', { metalness: 0.8, roughness: 0.3 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 0.44), white); base.position.y = 0.1; g.add(base);
  for (const [dx, dz] of [[0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]]) {
    const apse = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 20, 1, false, 0, Math.PI), white);
    apse.position.set(dx, 0.1, dz);
    apse.rotation.y = Math.atan2(dx, dz) - Math.PI / 2;
    g.add(apse);
  }
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.12, 24), white); drum.position.y = 0.26; g.add(drum);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), copper); dome.position.y = 0.32; g.add(dome);
  for (const [dx, dz] of [[0.17, 0.17], [-0.17, 0.17], [0.17, -0.17], [-0.17, -0.17]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 12), white); t.position.set(dx, 0.26, dz); g.add(t);
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), copper); d.position.set(dx, 0.32, dz); g.add(d);
  }
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.08, 0.012), gold); cross.position.y = 0.51; g.add(cross);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 0.012), gold); arm.position.y = 0.52; g.add(arm);
  return shadowy(g);
}

function kalemegdan(group, city) {
  const stone = mat('#b9ab8e');
  const pts = KALEMEGDAN;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x2 - x1, z2 - z1);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.045), stone);
    wall.position.set((x1 + x2) / 2, LAND_TOP + 0.045, (z1 + z2) / 2);
    wall.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    group.add(wall);
    const bastion = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 6), stone);
    bastion.position.set(x1, LAND_TOP + 0.06, z1);
    group.add(bastion);
    city.footprints.push([x1, z1, 0.08]);
  }
  // Pobednik monument
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.42, 8), mat('#d9d2c2'));
  col.position.set(0.42, LAND_TOP + 0.21, -0.98);
  const statue = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 6), mat('#4b6b5c', { metalness: 0.5 }));
  statue.position.set(0.42, LAND_TOP + 0.455, -0.98);
  group.add(col, statue);
  city.footprints.push([0.42, -0.98, 0.05]);
  // Clock tower
  city.box('old', 0.95, -0.72, 0.08, 0.08, 0.2, '#e3d7bf', '#7a6f63');
  city.pitched(0.95, -0.72, 0.09, 0.09, 0.08, '#4f6b5a', 0, LAND_TOP + 0.195);
}

function bridge(group, x1, z1, x2, z2, color = '#8d969e', width = 0.11) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const b = new THREE.Group();
  const deckMat = mat(color, { roughness: 0.6 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 0.035, width), deckMat);
  deck.position.y = LAND_TOP + 0.02;
  b.add(deck);
  const road = new THREE.Mesh(new THREE.BoxGeometry(len, 0.002, width * 0.7), mat('#4a4f55'));
  road.position.y = LAND_TOP + 0.039;
  b.add(road);
  for (const t of [-0.3, 0, 0.3]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, width * 0.8), deckMat);
    pier.position.set(t * len, WATER_Y + 0.03, 0);
    b.add(pier);
  }
  b.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  b.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
  group.add(shadowy(b));
  return b;
}

// Štark Arena: oval glass lobby, sloping ribbed metal shell and a shallow domed roof.
function starkArena() {
  const g = new THREE.Group();
  const panel = new THREE.MeshPhysicalMaterial({ color: '#d5dae0', metalness: 0.65, roughness: 0.28, clearcoat: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: '#3f6f98', roughness: 0.12, metalness: 0.35, emissive: '#ffcf80', emissiveIntensity: 0.35 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.37, 0.025, 56), mat('#c9c2b4', { roughness: 0.9 }));
  base.position.y = 0.0125;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 56), glass);
  band.position.y = 0.05;
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.325, 0.012, 56), panel);
  lip.position.y = 0.081;
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.315, 0.08, 56), panel);
  shell.position.y = 0.127;
  const R = 0.23 / Math.sin(0.5);
  const roof = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 8, 0, Math.PI * 2, 0, 0.5), new THREE.MeshPhysicalMaterial({ color: '#f1f3f5', metalness: 0.3, roughness: 0.35, clearcoat: 1 }));
  roof.scale.y = 0.6; roof.position.y = 0.167 - R * Math.cos(0.5) * 0.6;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.006, 6, 40), mat('#c6363c'));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.186;
  g.add(base, band, lip, shell, roof, ring);
  const ribMat = mat('#9aa3ad', { metalness: 0.6, roughness: 0.35 });
  for (let k = 0; k < 32; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (k / 32) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.118, 0.012), ribMat);
    rib.position.set(0.276, 0.127, 0);
    rib.rotation.z = Math.atan2(0.085, 0.08);
    pivot.add(rib);
    g.add(pivot);
  }
  // entrance canopy facing the river
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.008, 0.16), mat('#c6363c'));
  canopy.position.set(0.33, 0.07, 0);
  g.add(canopy);
  return shadowy(g);
}

// Boat hull outline seen from above: square-ish stern at -x, pointed bow at +x.
function hullShape(L, W) {
  const sh = new THREE.Shape();
  sh.moveTo(-L / 2 + W * 0.15, -W / 2);
  sh.lineTo(L * 0.18, -W / 2);
  sh.quadraticCurveTo(L * 0.42, -W / 2, L / 2, 0);
  sh.quadraticCurveTo(L * 0.42, W / 2, L * 0.18, W / 2);
  sh.lineTo(-L / 2 + W * 0.15, W / 2);
  sh.quadraticCurveTo(-L / 2, W / 2, -L / 2, W * 0.3);
  sh.lineTo(-L / 2, -W * 0.3);
  sh.quadraticCurveTo(-L / 2, -W / 2, -L / 2 + W * 0.15, -W / 2);
  return sh;
}
function slab(shape, depth, color, y, opts = {}) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat(color, opts));
  m.position.y = y;
  return m;
}
let cabinTex = null;
function cabinWindows() {
  cabinTex ||= canvasTexture(128, 32, (c, w, h) => {
    c.fillStyle = '#f5f3ee'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#2d4a63';
    for (let x = 6; x < w - 8; x += 14) c.fillRect(x, 9, 9, 13);
  });
  return cabinTex;
}

// River cruiser: two-tone hull, wooden deck, cabin with a row of windows, sun deck and a little flag.
function tourBoat(color = '#ffffff', L = 0.42, decks = 2) {
  const W = L * 0.26;
  const g = new THREE.Group();
  g.add(slab(hullShape(L, W), 0.022, '#1f3f66', -0.012, { roughness: 0.5 }));
  g.add(slab(hullShape(L, W), 0.03, color, 0.012, { roughness: 0.4 }));
  g.add(slab(hullShape(L * 0.96, W * 0.86), 0.004, '#b98a5a', 0.046, { roughness: 0.8 }));
  const winMat = new THREE.MeshStandardMaterial({ map: cabinWindows(), roughness: 0.4 });
  const white = mat('#f8f7f3', { roughness: 0.4 });
  for (let d = 0; d < decks; d++) {
    const cl = L * (0.55 - d * 0.15), cw = W * (0.72 - d * 0.08);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(cl, 0.03, cw), winMat);
    cab.position.set(-L * 0.06 - d * L * 0.04, 0.066 + d * 0.034, 0);
    g.add(cab);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(cl * 1.06, 0.005, cw * 1.08), mat(d === decks - 1 ? '#c6363c' : '#f8f7f3'));
    roof.position.set(cab.position.x, cab.position.y + 0.018, 0);
    g.add(roof);
  }
  // railing posts along the bow
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(L * 0.28, 0.012, 0.003), white);
    rail.position.set(L * 0.27, 0.056, s * W * 0.38);
    g.add(rail);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.08, 6), mat('#cccccc'));
  mast.position.set(-L * 0.44, 0.08, 0);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.02), new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, map: canvasTexture(6, 6, (c) => { [['#c6363c', 0], ['#0c4076', 2], ['#ffffff', 4]].forEach(([col, y]) => { c.fillStyle = col; c.fillRect(0, y, 6, 2); }); }),
  }));
  flag.position.set(-L * 0.44 - 0.016, 0.108, 0);
  g.add(mast, flag);
  return shadowy(g);
}

// Splav: a floating river restaurant on pontoons, with a deck, a little house and sun umbrellas.
function splav(roofColor = '#a84a2a') {
  const g = new THREE.Group();
  const L = 0.24, W = 0.12;
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, L, 10), mat('#3c4a55'));
    p.rotation.z = Math.PI / 2; p.position.set(0, 0.002, s * W * 0.32);
    g.add(p);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(L, 0.008, W), mat('#b98a5a', { roughness: 0.9 }));
  deck.position.y = 0.02;
  // one material for the whole house (windows on every side; the top is under the roof) so all splavovi merge into one draw call
  const house = new THREE.Mesh(new THREE.BoxGeometry(L * 0.45, 0.04, W * 0.7), new THREE.MeshStandardMaterial({ map: cabinWindows(), roughness: 0.6 }));
  house.position.set(-L * 0.2, 0.044, 0);
  const roofGeo = new THREE.CylinderGeometry(W * 0.46, W * 0.46, L * 0.5, 3);
  roofGeo.rotateZ(Math.PI / 2); roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, mat(roofColor));
  roof.scale.y = 0.55; roof.position.set(-L * 0.2, 0.074, 0);
  g.add(deck, house, roof);
  ['#ffffff', '#c6363c'].forEach((c, k) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.04, 5), mat('#dddddd'));
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.014, 10), mat(c));
    const x = L * 0.2, z = (k ? 1 : -1) * W * 0.22;
    pole.position.set(x, 0.044, z); top.position.set(x, 0.068, z);
    g.add(pole, top);
  });
  return shadowy(g);
}

// White V-shaped wake that trails a moving boat.
function wake(L) {
  const sh = new THREE.Shape();
  sh.moveTo(-L * 0.45, 0); sh.lineTo(-L * 1.5, -L * 0.32); sh.lineTo(-L * 1.5, -L * 0.24); sh.lineTo(-L * 0.5, 0.004);
  sh.lineTo(-L * 1.5, L * 0.24); sh.lineTo(-L * 1.5, L * 0.32); sh.closePath();
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }));
  m.position.y = 0.004;
  return m;
}

// ---------- the city ----------
export function buildCity(scene) {
  const group = new THREE.Group();
  const city = new CityBuilder();

  // Water
  const water = waterTex();
  const ripples = waterNormals();
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(EDGE * 2, EDGE * 2),
    new THREE.MeshPhysicalMaterial({ map: water, normalMap: ripples, normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, color: '#ffffff' }));
  // sharp, steady ripples when the river is seen from far away at a shallow angle
  water.anisotropy = ripples.anisotropy = 8;
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = WATER_Y;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);
  const riverbed = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2 + 0.06, WATER_Y - BOARD_Y, EDGE * 2 + 0.06), mat('#1d6f84'));
  riverbed.position.y = BOARD_Y + (WATER_Y - BOARD_Y) / 2 - 0.002;
  group.add(riverbed);

  // Land
  const grass = new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 0.95 });
  const shore = mat('#d9c89a', { roughness: 0.9 });
  const extrude = (pts, holes = []) => {
    const s = toShape(pts);
    holes.forEach((h) => s.holes.push(toPath(h)));
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.035, bevelSegments: 2, curveSegments: 24 });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, [grass, shore]);
    m.position.y = LAND_Y;
    m.receiveShadow = true; m.castShadow = true;
    group.add(m);
  };
  extrude(LAND.north); extrude(LAND.newbg); extrude(LAND.oldbg, [LAKE]); extrude(LAND.island);

  const decal = (geo, material, lift = 0.003) => {
    const m = new THREE.Mesh(geo, material);
    m.position.y = LAND_TOP + lift;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  // Ada lake beach, city paving, plaza and fields
  decal(flatShape(BEACH, [LAKE]), mat('#ead9a6', { roughness: 1 }));
  const cityGround = new THREE.MeshStandardMaterial({ map: cityGroundTex(), roughness: 1 });
  decal(flatShape(smooth([[0.45, -0.3], [2.6, -0.55], [3.2, 0.2], [3.0, 1.9], [1.4, 2.2], [0.25, 1.6], [-0.35, 0.3]], 80)), cityGround);
  decal(flatShape(smooth([[-4.15, -1.35], [-1.6, -1.35], [-1.6, -0.4], [-2.35, 1.4], [-3.0, 3.0], [-4.15, 3.2]], 80)), cityGround);
  decal(flatShape([[PLAZA.x0, PLAZA.z0], [PLAZA.x1, PLAZA.z0], [PLAZA.x1, PLAZA.z1], [PLAZA.x0, PLAZA.z1]]),
    new THREE.MeshStandardMaterial({ map: pavingTex(), roughness: 0.9 }), 0.005);
  const fieldColors = ['#c9b25a', '#9fbf5a', '#b8c96a', '#d6c27a', '#8fb54d'];
  for (let i = 0; i < 16; i++) {
    const x = rr(-4.0, 3.8), z = rr(-4.1, -3.2), w = rr(0.45, 0.9), d = rr(0.3, 0.55);
    if (!inside(LAND.north, x - w / 2, z) || !inside(LAND.north, x + w / 2, z + d)) continue;
    decal(flatShape([[x, z], [x + w, z], [x + w, z + d], [x, z + d]]), mat(pickR(fieldColors), { roughness: 1 }), 0.002 + i * 0.0002);
  }

  // Avala hill
  const prof = [];
  for (let i = 0; i <= 20; i++) { const r = (i / 20) * AVALA.r * 1.1; prof.push(new THREE.Vector2(Math.max(r, 0.0001), avalaHeight(AVALA.x + r, AVALA.z))); }
  prof.reverse();
  const hill = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), mat('#6aa94c', { roughness: 0.95 }));
  hill.position.set(AVALA.x, LAND_TOP - 0.004, AVALA.z);
  hill.receiveShadow = true;
  group.add(hill);
  const tower = avalaTower();
  tower.position.set(AVALA.x, LAND_TOP + AVALA.h - 0.01, AVALA.z);
  group.add(tower);
  city.footprints.push([AVALA.x, AVALA.z, 0.15]);

  // Landmarks
  kalemegdan(group, city);
  const hram = hramSvetogSave();
  hram.position.set(HRAM.x, LAND_TOP, HRAM.z);
  group.add(hram);
  city.footprints.push([HRAM.x, HRAM.z, 0.4]);

  // Old town (Stari grad, Vračar)
  const blocked = (x, z, r) => inside(KALEMEGDAN, x, z) || Math.hypot(x - HRAM.x, z - HRAM.z) < 0.42 + r ||
    (x > PLAZA.x0 - 0.15 && x < PLAZA.x1 + 0.15 && z > PLAZA.z0 - 0.15) || Math.hypot(x - AVALA.x, z - AVALA.z) < AVALA.r + 0.1 ||
    x < bankR(z) + 0.75;
  for (let x = 0.45; x < 3.25; x += 0.27) {
    for (let z = -0.42; z < 2.25; z += 0.27) {
      const cx = x + rr(-0.03, 0.03), cz = z + rr(-0.03, 0.03);
      const w = rr(0.15, 0.22), d = rr(0.15, 0.22);
      if (blocked(cx, cz, 0.12) || !inside(LAND.oldbg, cx - 0.12, cz - 0.12) || !inside(LAND.oldbg, cx + 0.12, cz + 0.12)) continue;
      const core = Math.hypot(cx - 1.25, cz - 0.45) < 0.75;
      if (core && rnd() < 0.3) {
        city.box('glass', cx, cz, w, d, rr(0.45, 0.85), pickR(['#b7cbe0', '#a9bfd6', '#c6d4df']), '#6d7680');
      } else {
        const h = rr(0.14, core ? 0.42 : 0.3);
        const top = city.box('old', cx, cz, w, d, h, pickR(WALLS), pickR(ROOF_FLAT));
        if (rnd() < 0.55) city.pitched(cx, cz, w * 1.02, d * 1.02, rr(0.06, 0.1), pickR(TERRACOTTA), 0, top);
      }
    }
  }

  // the riverside along the Sava
  const kula = kulaBeograd();
  const kz = 0.95, kx = bankR(kz) + 0.33;
  kula.position.set(kx, LAND_TOP, kz);
  group.add(kula);
  city.footprints.push([kx, kz, 0.16]);
  for (let z = -0.25; z < 2.6; z += 0.3) {
    for (const off of [0.28, 0.58]) {
      const x = bankR(z) + off + rr(-0.03, 0.03);
      if (!city.free(x, z, 0.11) || !inside(LAND.oldbg, x - 0.12, z)) continue;
      city.box('glass', x, z, rr(0.15, 0.2), rr(0.15, 0.2), rr(0.4, off < 0.4 ? 0.95 : 0.7), pickR(['#a9cde3', '#b9d7e8', '#9cbfd8']), '#5d6870');
    }
  }

  // New Belgrade blocks
  city.box('glass', -1.55, -1.12, 0.2, 0.2, 1.25, '#7fa7c9', '#4a5560'); // Ušće tower
  const arena = starkArena();
  arena.scale.z = 0.72; arena.position.set(-2.75, LAND_TOP, 0.55);
  group.add(shadowy(arena));
  city.footprints.push([-2.75, 0.55, 0.32]);
  // Genex tower (two towers joined by a bridge, with a round restaurant on top)
  city.box('slab', -3.78, 2.35, 0.14, 0.2, 1.05, '#c8c1b6', '#6f6a62');
  city.box('slab', -3.42, 2.35, 0.14, 0.2, 0.8, '#c8c1b6', '#6f6a62');
  city.box('slab', -3.6, 2.35, 0.24, 0.1, 0.06, '#b5ada1', '#6f6a62', 0, LAND_TOP + 0.68);
  const resto = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 20), mat('#8e877c'));
  resto.position.set(-3.78, LAND_TOP + 1.08, 2.35);
  group.add(shadowy(resto));
  for (let x = -4.1; x < -1.2; x += 0.42) {
    for (let z = -1.2; z < 3.9; z += 0.42) {
      const cx = x + rr(-0.04, 0.04), cz = z + rr(-0.04, 0.04);
      if (cx > bankL(cz) - 0.35 || !inside(LAND.newbg, cx - 0.2, cz - 0.2) || !inside(LAND.newbg, cx + 0.2, cz + 0.2)) continue;
      if (!city.free(cx, cz, 0.18)) continue;
      const kind = rnd();
      if (kind < 0.45) {
        const rot = rnd() < 0.5 ? 0 : Math.PI / 2;
        city.box('slab', cx, cz, 0.36, 0.11, rr(0.22, 0.5), pickR(['#e7e3dc', '#d9d4cc', '#efe9df', '#cfd3d6']), '#8a8580', rot);
      } else if (kind < 0.75) {
        city.box('slab', cx, cz, 0.15, 0.15, rr(0.5, 0.85), pickR(['#e7e3dc', '#d6d0c6', '#c7ccd1']), '#7c7873');
      } else if (kind < 0.9) {
        city.box('glass', cx, cz, 0.18, 0.18, rr(0.35, 0.7), pickR(['#9fc0da', '#b1c9d8']), '#55606a');
      }
    }
  }

  // Zemun: old houses with red roofs, and the Gardoš tower
  city.box('old', -3.65, -1.62, 0.1, 0.1, 0.32, '#b8734e', '#6b3c26');
  city.pitched(-3.65, -1.62, 0.11, 0.11, 0.12, '#5c3a2a', 0, LAND_TOP + 0.315);
  for (let i = 0; i < 46; i++) {
    const x = rr(-4.15, -2.35), z = rr(-1.85, -1.3);
    if (!inside(LAND.newbg, x, z) || !city.free(x, z, 0.06)) continue;
    const w = rr(0.09, 0.14), d = rr(0.08, 0.12), h = rr(0.07, 0.11), rot = rr(-0.2, 0.2);
    const top = city.box('old', x, z, w, d, h, pickR(WALLS), '#8c8279', rot);
    city.pitched(x, z, w * 1.05, d * 1.05, rr(0.05, 0.08), pickR(TERRACOTTA), rot, top);
  }
  // Borča / villages on the north bank
  for (let i = 0; i < 40; i++) {
    const x = rr(-3.6, 1.2), z = rr(-3.05, -2.7);
    if (!inside(LAND.north, x, z) || !city.free(x, z, 0.07)) continue;
    const w = rr(0.08, 0.12), h = rr(0.06, 0.09);
    const top = city.box('old', x, z, w, w, h, pickR(WALLS), '#8c8279');
    city.pitched(x, z, w * 1.05, w * 1.05, 0.05, pickR(TERRACOTTA), 0, top);
  }

  // Bridges
  bridge(group, -1.95, 0.27, -0.25, 0.05); // Brankov most
  const gaz = bridge(group, -2.75, 2.0, -1.15, 2.0, '#7d8790'); // Gazela
  const arch = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.018, 6, 40, Math.PI), mat('#6c7680', { metalness: 0.5 }));
  arch.position.y = LAND_TOP + 0.03; arch.scale.y = 0.45;
  gaz.add(arch);
  const ada = bridge(group, -3.35, 3.7, -1.75, 3.7, '#e9e9e9'); // Most na Adi
  const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 0.85, 8), mat('#f5f5f5'));
  pylon.position.set(-0.25, LAND_TOP + 0.45, 0);
  ada.add(shadowy(pylon));
  const cable = [];
  for (let k = 1; k <= 6; k++) {
    for (const s of [-1, 1]) cable.push(-0.25, LAND_TOP + 0.84, 0, -0.25 + s * k * 0.11, LAND_TOP + 0.04, 0);
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cable, 3));
  ada.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: '#ffffff' })));
  bridge(group, 2.95, -0.7, 2.95, -2.75); // Pančevački most
  bridge(group, -3.35, -1.82, -3.35, -2.6, '#7d8790'); // Pupinov most

  // Trees
  const trees = [];
  const addTree = (x, z, s = rr(0.05, 0.08)) => {
    if (!onLand(x, z) || !city.free(x, z, s * 0.7)) return;
    if (x > PLAZA.x0 - 0.02 && x < PLAZA.x1 + 0.02 && z > PLAZA.z0 - 0.02 && z < PLAZA.z1 + 0.02) return;
    trees.push([x, z, s]);
  };
  for (let i = 0; i < 260; i++) { const [x, z] = [rr(-1.45, 0.65), rr(-2.62, -1.98)]; if (inside(ISLAND, x, z)) addTree(x, z, rr(0.06, 0.09)); }
  for (let i = 0; i < 160; i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * AVALA.r; if (r > 0.14) addTree(AVALA.x + Math.cos(a) * r, AVALA.z + Math.sin(a) * r, rr(0.05, 0.08)); }
  for (let i = 0; i < 70; i++) { const x = rr(0.25, 1.35), z = rr(-1.12, -0.42); if (inside(KALEMEGDAN, x, z)) addTree(x, z); }
  for (let i = 0; i < 160; i++) addTree(rr(-4.3, 4.3), rr(-4.3, -2.6), rr(0.05, 0.09));
  for (let i = 0; i < 140; i++) addTree(rr(-4.2, -1.1), rr(-1.3, 4.3), rr(0.045, 0.07));
  for (let i = 0; i < 90; i++) addTree(rr(-0.2, 4.3), rr(-0.5, 4.3), rr(0.045, 0.07));
  for (let i = 0; i < 40; i++) { const a = rnd() * Math.PI * 2; addTree(-0.95 + Math.cos(a) * rr(0.68, 0.85), 3.75 + Math.sin(a) * rr(0.32, 0.45)); }
  for (let t = 0; t <= 1; t += 0.09) { // plaza edges
    addTree(PLAZA.x0 + t * (PLAZA.x1 - PLAZA.x0), PLAZA.z0 - 0.09, 0.07);
    addTree(PLAZA.x1 + 0.09, PLAZA.z0 + t * (PLAZA.z1 - PLAZA.z0), 0.07);
  }
  const conifer = (x, z) => Math.hypot(x - AVALA.x, z - AVALA.z) < AVALA.r ? rnd() < 0.6 : rnd() < 0.15;
  const kinds = trees.map(([x, z]) => conifer(x, z));
  const nCone = kinds.filter(Boolean).length, nRound = trees.length - nCone;
  const leaf = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  const roundMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), leaf, Math.max(1, nRound));
  const coneGeo = new THREE.ConeGeometry(0.75, 2.2, 7); coneGeo.translate(0, 0.4, 0);
  const coneMesh = new THREE.InstancedMesh(coneGeo, leaf, Math.max(1, nCone));
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 1, 6); trunkGeo.translate(0, 0.5, 0);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#6b4a2f', roughness: 1 }), trees.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const greens = ['#3f8f3a', '#4c9e3f', '#2f7a34', '#5aa845', '#3b8a45', '#6bb34f', '#7cb84f'];
  const pines = ['#2c6b3a', '#24603a', '#336f3f'];
  let ri = 0, ci = 0;
  trees.forEach(([x, z, s], i) => {
    const gy = groundY(x, z);
    m4.compose(new THREE.Vector3(x, gy - 0.005, z), q.identity(), new THREE.Vector3(s, s * 0.9, s));
    trunkMesh.setMatrixAt(i, m4);
    if (kinds[i]) {
      m4.compose(new THREE.Vector3(x, gy + s * 0.9, z), q.setFromEuler(e.set(0, rnd() * 3, 0)), new THREE.Vector3(s, s, s));
      coneMesh.setMatrixAt(ci, m4); coneMesh.setColorAt(ci++, new THREE.Color(pickR(pines)));
    } else {
      m4.compose(new THREE.Vector3(x, gy + s * 1.35, z), q.setFromEuler(e.set(rnd(), rnd() * 3, rnd())), new THREE.Vector3(s, s * 1.1, s));
      roundMesh.setMatrixAt(ri, m4); roundMesh.setColorAt(ri++, new THREE.Color(pickR(greens)));
    }
  });
  for (const m of [roundMesh, coneMesh, trunkMesh]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }

  // Fountain on the square
  const stone = mat('#e7e1d3', { roughness: 0.6 });
  const fx = (PLAZA.x0 + PLAZA.x1) / 2, fz = (PLAZA.z0 + PLAZA.z1) / 2;
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.06, 40, 1, true), stone);
  basin.position.set(fx, LAND_TOP + 0.035, fz);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.29, 40), new THREE.MeshPhysicalMaterial({ color: '#5ccfe0', roughness: 0.05, clearcoat: 1, normalMap: ripples, normalScale: new THREE.Vector2(0.3, 0.3) }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(fx, LAND_TOP + 0.05, fz);
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.16, 12), stone);
  pillar.position.set(fx, LAND_TOP + 0.13, fz);
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), stone);
  bowl.position.set(fx, LAND_TOP + 0.22, fz);
  const spray = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#dff6ff', transparent: true, opacity: 0.55 }));
  spray.position.set(fx, LAND_TOP + 0.3, fz);
  group.add(shadowy(basin), pool, shadowy(pillar), shadowy(bowl), spray);
  spray.userData.dynamic = true;
  city.footprints.push([fx, fz, 0.35]);

  for (const m of city.meshes()) group.add(m);

  // Boats: moored river restaurants (splavovi) and two moving cruisers
  const savaAngle = -Math.atan2(1.9, -0.95); // along the Sava bank
  for (let z = 0.3; z < 2.4; z += 0.42) {
    const b = splav(z % 0.84 < 0.42 ? '#a84a2a' : '#2f5d7c');
    b.position.set(bankR(z) - 0.11, WATER_Y, z);
    b.rotation.y = savaAngle;
    group.add(b);
  }
  for (let x = 1.7; x < 3.8; x += 0.45) {
    const b = splav(x % 0.9 < 0.45 ? '#2f5d7c' : '#a84a2a');
    b.position.set(x, WATER_Y, -1.03 + (x - 1.7) * 0.06);
    group.add(b);
  }
  const cruiser = tourBoat('#ffffff', 0.46, 2);
  cruiser.add(wake(0.46));
  const ferry = tourBoat('#f2c14e', 0.34, 1);
  ferry.add(wake(0.34));
  const movers = [
    { mesh: cruiser, path: (t) => [0.9 + t * 3.4, -1.72], speed: 0.012 },
    { mesh: ferry, path: (t) => { const z = 4.2 - t * 4.6; return [(bankL(z) + bankR(z)) / 2, z]; }, speed: 0.009 },
  ];
  movers.forEach((m, i) => {
    m.t = i * 0.5;
    m.mesh.userData.dynamic = true;
    m.mesh.traverse((o) => { o.castShadow = false; });
    group.add(m.mesh);
  });

  // ---------- life: cars on the bridges, rowing boats on Ada lake, Avala's warning light ----------
  const lanes = [[-1.95, 0.27, -0.25, 0.05], [-2.75, 2.0, -1.15, 2.0], [-3.35, 3.7, -1.75, 3.7], [2.95, -0.7, 2.95, -2.75], [-3.35, -1.82, -3.35, -2.6]];
  const cars = [];
  lanes.forEach((ln, b) => { for (let k = 0; k < 4; k++) cars.push({ ln, t: rnd(), dir: k % 2 ? 1 : -1, speed: rr(0.05, 0.09) / Math.hypot(ln[2] - ln[0], ln[3] - ln[1]) }); });
  const carMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.055, 0.022, 0.03), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.3 }), cars.length);
  const carColors = ['#c6363c', '#f2f2f2', '#2b5d9c', '#f2c14e', '#3b3b3b', '#4c9e3f'];
  cars.forEach((c, i) => carMesh.setColorAt(i, new THREE.Color(pickR(carColors))));
  carMesh.userData.dynamic = true;
  group.add(carMesh);

  const kayaks = [0, 1].map((k) => {
    const kg = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.07, 4, 8), mat(k ? '#f2c14e' : '#c6363c'));
    hull.rotation.z = Math.PI / 2; hull.scale.set(1, 1, 0.7);
    const rower = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), mat('#2b5d9c'));
    rower.position.y = 0.014;
    kg.add(hull, rower);
    kg.userData.dynamic = true;
    group.add(kg);
    return { mesh: kg, t: k * 0.5 };
  });

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff3b2f' }));
  beacon.position.set(AVALA.x, LAND_TOP + AVALA.h - 0.01 + 1.37, AVALA.z);
  beacon.userData.dynamic = true;
  group.add(beacon);

  mergeStatic(group);

  // ---------- city reactions to big game moments (police, blackout, Kula light shows) ----------
  // window and glass materials, to dim them during a blackout
  const lit = [];
  group.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) if (m.emissive && m.emissiveIntensity > 0 && !lit.includes(m)) { m.userData.baseGlow = m.emissiveIntensity; lit.push(m); }
  });
  const glowTex = canvasTexture(64, 64, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  });
  // three police cars that only appear when someone goes to jail
  const policeLanes = [lanes[0], lanes[1], lanes[3]];
  const police = policeLanes.map((ln, k) => {
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.026, 0.036), new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.3, metalness: 0.2 }));
    body.position.y = 0.013;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.018, 0.032), new THREE.MeshStandardMaterial({ color: '#1f3f8f', roughness: 0.4 }));
    roof.position.set(-0.004, 0.034, 0);
    const redM = new THREE.MeshBasicMaterial({ color: '#ff2020' }), blueM = new THREE.MeshBasicMaterial({ color: '#2060ff' });
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.009, 0.014), redM); red.position.set(-0.004, 0.047, -0.009);
    const blue = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.009, 0.014), blueM); blue.position.set(-0.004, 0.047, 0.009);
    const halo = (color) => { const m = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false }); const sp = new THREE.Sprite(m); sp.scale.setScalar(0.22); return sp; };
    const hr = halo('#ff2a2a'), hb = halo('#2a6bff');
    hr.scale.setScalar(0.4); hb.scale.setScalar(0.4);
    hr.position.copy(red.position); hb.position.copy(blue.position);
    // coloured light spilling onto the road around the car
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.34, 24), new THREE.MeshBasicMaterial({ map: glowTex, color: '#ff2a2a', transparent: true, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.003;
    car.add(body, roof, red, blue, hr, hb, pool);
    car.visible = false;
    car.userData.dynamic = true;
    group.add(car);
    return { car, ln, redM, blueM, hr, hb, pool, t: k * 0.3, dir: k % 2 ? -1 : 1 };
  });
  // flashing light pools in the streets, as if more patrols were around the corner
  const streetSpots = [[-2.3, -1.2], [1.6, 1.3], [-0.9, -2.6], [2.2, 2.6], [0.4, -0.9]];
  const streetPools = streetSpots.map(([x, z]) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.62, 28), new THREE.MeshBasicMaterial({ map: glowTex, color: '#ff2a2a', transparent: true, depthWrite: false, opacity: 0 }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, LAND_TOP + 0.015, z);
    m.visible = false; m.userData.dynamic = true; group.add(m);
    return m;
  });
  const show = { police: null, kula: null, blackout: null };

  group.scale.set(CITY_SCALE, CITY_YSCALE, CITY_SCALE);
  group.position.y = BOARD_Y * (1 - CITY_YSCALE); // keep the base on the board surface
  scene.add(group);

  const fo = CITY_HALF + 0.1, fi = CITY_HALF - 0.005;
  const frameShape = new THREE.Shape([[-fo, -fo], [fo, -fo], [fo, fo], [-fo, fo]].map(([x, y]) => new THREE.Vector2(x, y)));
  frameShape.holes.push(new THREE.Path([[-fi, -fi], [-fi, fi], [fi, fi], [fi, -fi]].map(([x, y]) => new THREE.Vector2(x, y))));
  const frameGeo = new THREE.ExtrudeGeometry(frameShape, { depth: 0.11, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 3 });
  frameGeo.rotateX(-Math.PI / 2);
  const frame = new THREE.Mesh(frameGeo, new THREE.MeshPhysicalMaterial({ color: '#5a3520', roughness: 0.4, clearcoat: 0.9, clearcoatRoughness: 0.2 }));
  frame.position.y = BOARD_Y - 0.01;
  frame.castShadow = frame.receiveShadow = true;
  scene.add(frame);

  // ---------- life above the city: a hot-air balloon and a flock of birds (in board coordinates) ----------
  const balloon = new THREE.Group();
  const gores = canvasTexture(256, 8, (c, w) => {
    const cols = ['#c6363c', '#ffffff', '#0c4076', '#ffffff'];
    for (let i = 0; i < 16; i++) { c.fillStyle = cols[i % 4]; c.fillRect((i * w) / 16, 0, w / 16 + 1, 8); }
  });
  const env = new THREE.Mesh(new THREE.LatheGeometry([[0.0, 0], [0.06, 0.02], [0.14, 0.12], [0.24, 0.3], [0.28, 0.46], [0.26, 0.6], [0.18, 0.7], [0.0, 0.74]].map(([x, y]) => new THREE.Vector2(x, y)), 32),
    new THREE.MeshStandardMaterial({ map: gores, roughness: 0.6, side: THREE.DoubleSide }));
  env.position.y = 0.12;
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.07), mat('#8a5a2b'));
  basket.position.y = 0.0;
  const ropes = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([a, b]) => [a * 0.03, 0.025, b * 0.03, a * 0.06, 0.14, b * 0.06]), 3)), new THREE.LineBasicMaterial({ color: '#5a4a3a' }));
  balloon.add(env, basket, ropes);
  scene.add(balloon);

  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([0.035, 0, 0, -0.03, 0, 0, -0.01, 0.025, -0.08, 0.035, 0, 0, -0.03, 0, 0, -0.01, 0.025, 0.08], 3));
  birdGeo.computeVertexNormals();
  const birds = new THREE.InstancedMesh(birdGeo, new THREE.MeshBasicMaterial({ color: '#2f3640', side: THREE.DoubleSide }), 11);
  const flock = Array.from({ length: 11 }, (_, i) => ({ a: rnd() * 6.28, r: rr(1.6, 2.6), h: rr(2.2, 2.9), sp: rr(0.18, 0.26), ph: rnd() * 6.28 }));
  scene.add(birds);

  const lm = new THREE.Matrix4(), lq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), lv = new THREE.Vector3(), ls = new THREE.Vector3();
  let time = 0;
  let night = 0; // 0 by day … 1 in the evening: windows glow brighter

  return {
    setNight(k) { night = k; },
    // ----- reactions to game moments -----
    // Police cars race over the bridges with flashing lights; Kula strobes red and blue.
    police(dur = 4.5) {
      show.police = { t: 0, dur };
      show.kula = { t: 0, dur, mode: 'police' };
      police.forEach((p) => { p.car.visible = true; });
      streetPools.forEach((m) => { m.visible = true; });
    },
    // Kula Belgrade's LEDs chase floor by floor in one colour, then return to the flag colours.
    kulaFlash(color, dur = 3.5) { show.kula = { t: 0, dur, mode: 'flash', color: new THREE.Color(color) }; },
    // Power cut: windows and Kula go dark, then flicker back on.
    blackout(dur = 3.4) { show.blackout = { t: 0, dur }; },

    // Settings: hide or show the moving details (cars, birds, balloon, rowing boats).
    setLife(on) {
      balloon.visible = birds.visible = carMesh.visible = on;
      kayaks.forEach((k) => { k.mesh.visible = on; });
    },
    update(dt) {
      time += dt;
      // cars drive back and forth over the bridges, keeping to their side of the road
      cars.forEach((c, i) => {
        c.t += c.dir * c.speed * dt;
        if (c.t > 1) c.t -= 1; if (c.t < 0) c.t += 1;
        const [x1, z1, x2, z2] = c.ln, dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
        const side = c.dir * 0.022;
        lv.set(x1 + dx * c.t - (dz / len) * side, LAND_TOP + 0.052, z1 + dz * c.t + (dx / len) * side);
        lq.setFromAxisAngle(up, -Math.atan2(dz * c.dir, dx * c.dir));
        carMesh.setMatrixAt(i, lm.compose(lv, lq, ls.set(1, 1, 1)));
      });
      carMesh.instanceMatrix.needsUpdate = true;
      // rowing boats loop around the lake
      kayaks.forEach((k) => {
        k.t = (k.t + dt * 0.025) % 1;
        const a = k.t * Math.PI * 2, ca = Math.cos(-0.25), sa = Math.sin(-0.25);
        const ex = Math.cos(a) * 0.36, ez = Math.sin(a) * 0.1;
        k.mesh.position.set(-0.95 + ex * ca - ez * sa, WATER_Y + 0.008, 3.75 + ex * sa + ez * ca);
        const tx = -Math.sin(a) * 0.36 * ca - Math.cos(a) * 0.1 * sa, tz = -Math.sin(a) * 0.36 * sa + Math.cos(a) * 0.1 * ca;
        k.mesh.rotation.y = -Math.atan2(tz, tx);
      });
      // Kula Belgrade's LEDs fade slowly on and off (about a six-second cycle), never quite fully dark
      const glow = 0.5 - 0.5 * Math.cos((time / 6) * Math.PI * 2);
      const level = 0.1 + 0.9 * glow * glow * (3 - 2 * glow);
      let power = 1; // dimmed by a blackout
      if (show.blackout) {
        const b = show.blackout; b.t += dt;
        const p = b.t / b.dur;
        if (p >= 1) { show.blackout = null; }
        else if (p < 0.08) power = 1 - p / 0.08;                          // lights go out
        else if (p < 0.6) power = 0;                                        // dark
        else power = Math.random() < (p - 0.6) / 0.4 ? 1 : 0.05;            // flicker back on
        if (p > 0.95) power = 1;
      }
      for (const m of lit) m.emissiveIntensity = m.userData.baseGlow * power * (1 + night * 1.5);
      const k = show.kula;
      if (k) {
        k.t += dt;
        const p = k.t / k.dur;
        if (p >= 1) show.kula = null;
        const fade = p < 0.08 ? p / 0.08 : p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1;
        const bands = [KULA_LEDS.white, KULA_LEDS.blue, KULA_LEDS.red];
        bands.forEach((led, b) => {
          let c;
          if (k.mode === 'police') c = (Math.floor(k.t * 6) + b) % 2 ? new THREE.Color('#ff2030') : new THREE.Color('#2060ff');
          else {
            const chase = Math.floor(k.t * 7) % 3 === b ? 1 : 0.35;
            c = k.color.clone().multiplyScalar(chase);
          }
          led.mat.color.copy(led.on).multiplyScalar(level).lerp(c, fade).multiplyScalar(power);
        });
      } else for (const led of Object.values(KULA_LEDS)) led.mat.color.copy(led.on).multiplyScalar(level * power);
      if (show.police) {
        const pz = show.police; pz.t += dt;
        const p = pz.t / pz.dur;
        const fade = p < 0.1 ? p / 0.1 : p > 0.85 ? Math.max(0, 1 - (p - 0.85) / 0.15) : 1;
        const ph = Math.floor(pz.t * 7) % 2;
        police.forEach((pc) => {
          pc.t += pc.dir * dt * 0.55;
          if (pc.t > 1) { pc.t = 1; pc.dir = -1; } if (pc.t < 0) { pc.t = 0; pc.dir = 1; }
          const [x1, z1, x2, z2] = pc.ln, dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
          const side = pc.dir * 0.022;
          pc.car.position.set(x1 + dx * pc.t - (dz / len) * side, LAND_TOP + 0.041, z1 + dz * pc.t + (dx / len) * side);
          pc.car.rotation.y = -Math.atan2(dz * pc.dir, dx * pc.dir);
          pc.car.scale.setScalar(Math.max(0.01, fade));
          pc.redM.color.set(ph ? '#ff2020' : '#401010'); pc.blueM.color.set(ph ? '#101840' : '#2060ff');
          pc.hr.material.opacity = ph ? 1 : 0.1; pc.hb.material.opacity = ph ? 0.1 : 1;
          pc.pool.material.color.set(ph ? '#ff2a2a' : '#2a6bff'); pc.pool.material.opacity = 0.85 * fade;
        });
        streetPools.forEach((m, i) => {
          const on = (Math.floor(pz.t * 5 + i * 0.7) % 2) === 0;
          m.material.color.set(on ? '#ff2a2a' : '#2a6bff');
          m.material.opacity = (0.55 + 0.35 * Math.abs(Math.sin(pz.t * 9 + i))) * fade;
        });
        if (p >= 1) { show.police = null; police.forEach((pc) => { pc.car.visible = false; }); streetPools.forEach((m) => { m.visible = false; }); }
      }
      // Avala's red warning light blinks, the fountain breathes
      beacon.visible = Math.sin(time * 4) > -0.2;
      spray.scale.set(1, 0.8 + Math.sin(time * 3) * 0.25, 1);
      // the balloon drifts in a slow circle and bobs
      const ba = time * 0.03;
      balloon.position.set(Math.cos(ba) * 2.4, 2.6 + Math.sin(time * 0.7) * 0.08, Math.sin(ba) * 1.8 - 0.4);
      balloon.rotation.y = time * 0.05;
      // birds circle and flap
      flock.forEach((b, i) => {
        b.a += dt * b.sp;
        lv.set(Math.cos(b.a) * b.r, b.h + Math.sin(time + b.ph) * 0.1, Math.sin(b.a) * b.r * 0.8);
        lq.setFromAxisAngle(up, -b.a - Math.PI / 2);
        birds.setMatrixAt(i, lm.compose(lv, lq, ls.set(1, Math.sin(time * 9 + b.ph), 1)));
      });
      birds.instanceMatrix.needsUpdate = true;

      water.offset.x += dt * 0.012;
      water.offset.y += dt * 0.006;
      ripples.offset.x -= dt * 0.02;
      ripples.offset.y += dt * 0.013;
      for (const m of movers) {
        m.t = (m.t + dt * m.speed * 2) % 1;
        const [x, z] = m.path(m.t);
        const [x2, z2] = m.path(Math.min(0.999, m.t + 0.01));
        m.mesh.position.set(x, WATER_Y + Math.sin(performance.now() / 500) * 0.004, z);
        m.mesh.rotation.y = -Math.atan2(z2 - z, x2 - x);
      }
    },
  };
}

// ---------- terrace, table and lighting ----------
const woodTex = (base, dark, planks, repeat) => canvasTexture(1024, 1024, (c, w, h) => {
  c.fillStyle = base; c.fillRect(0, 0, w, h);
  const ph = h / planks;
  for (let p = 0; p < planks; p++) {
    const tint = rr(-14, 14);
    c.fillStyle = `rgba(${tint > 0 ? '255,230,200' : '60,30,10'},${Math.abs(tint) / 140})`;
    c.fillRect(0, p * ph, w, ph);
    for (let i = 0; i < 26; i++) {
      c.strokeStyle = `rgba(70,35,15,${rr(0.05, 0.2)})`;
      c.lineWidth = rr(0.6, 2.2);
      const y0 = p * ph + rr(0, ph);
      c.beginPath(); c.moveTo(0, y0);
      for (let x = 0; x <= w; x += 64) c.lineTo(x, y0 + Math.sin(x / rr(60, 160) + i) * rr(1, 5));
      c.stroke();
    }
    for (let k = 0; k < 2; k++) { // knots
      const x = rr(0, w), y = p * ph + rr(ph * 0.2, ph * 0.8);
      c.strokeStyle = 'rgba(60,28,10,0.35)';
      for (let r = 2; r < 14; r += 3) { c.beginPath(); c.ellipse(x, y, r * 2.2, r * 0.7, 0, 0, Math.PI * 2); c.stroke(); }
    }
    c.fillStyle = dark; c.fillRect(0, p * ph, w, 3);
  }
}, repeat);

// ---------- the room around the board: five scenes to pick in the lobby ----------
const SCENES = {
  terrace: {
    sky: [[0, '#3f86d6'], [0.38, '#8cc2ee'], [0.5, '#e6f1f4'], [0.53, '#cfe0c8'], [1, '#7d9b62']], bg: '#9cc8ef', fog: '#dfeaf0', clouds: 1,
    hemi: ['#d8ecff', '#7a6448', 0.55], sun: ['#fff0d6', 1.9, [-9, 18, -7]], env: 0.35,
    table: 'oak', deck: ['#b99a76', 'rgba(70,50,30,0.6)'], rail: '#e9e4d8', ground: 'grass', bushes: ['#4f8f3f', '#3e7d39', '#5c9c48', '#447f3c'], pots: true,
  },
  kafana: {
    sky: [[0, '#070b1e'], [0.38, '#18204a'], [0.5, '#3b2e4c'], [0.53, '#161d14'], [1, '#0c110a']], bg: '#0e1330', fog: '#131a30', clouds: 0, stars: true,
    hemi: ['#7d8cd0', '#2a2018', 0.42], sun: ['#ffd6a8', 1.05, [-9, 18, -7]], env: 0.22,
    table: 'gingham', deck: ['#6b5641', 'rgba(25,15,8,0.6)'], rail: '#3b3027', ground: 'grassNight', bushes: ['#24411f', '#1f3a1d', '#2c4a26'], pots: true, stringLights: true,
  },
  winter: {
    sky: [[0, '#8fa9c2'], [0.42, '#d5e1ea'], [0.5, '#f3f6f8'], [0.53, '#eef2f5'], [1, '#d7e0e6']], bg: '#d3dfe8', fog: '#e6edf2', clouds: 1,
    hemi: ['#eaf2ff', '#a7b2bb', 0.75], sun: ['#fff8f0', 1.45, [-9, 16, -6]], env: 0.42,
    table: 'walnut', deck: ['#d9d6d0', 'rgba(120,120,130,0.35)'], rail: '#f6f6f6', ground: 'snow', bushes: ['#e9eff2', '#dde7ec', '#cdd9d2', '#5f7a62'], pots: false, snow: true,
  },
  beach: {
    sky: [[0, '#3b4a8c'], [0.28, '#c46a8d'], [0.42, '#f59f6a'], [0.5, '#ffd89c'], [0.505, '#4aa0c4'], [1, '#226f96']], bg: '#f2a874', fog: '#f4c49c', clouds: 0.55,
    hemi: ['#ffd9b4', '#6a5a50', 0.5], sun: ['#ffb27a', 1.85, [-16, 9, -10]], env: 0.35,
    table: 'driftwood', deck: ['#d8c29c', 'rgba(120,95,60,0.45)'], rail: '#f6efe2', ground: 'sand', bushes: ['#6d9a4a', '#88a85a', '#7a9a4c'], bushCount: 36, pots: true, sea: true,
  },
  casino: {
    sky: null, bg: '#170d10', fog: '#170d10',
    hemi: ['#ffe2b8', '#2a1a14', 0.5], sun: ['#ffe8c4', 1.75, [1, 20, 3]], env: 0.3,
    table: 'felt', deck: null, rail: null, ground: 'carpet', bushes: null, pots: true, room: true,
  },
  // a river raft (splav) on the Sava at dusk, with Belgrade's lights across the water
  splav: {
    sky: [[0, '#1d2550'], [0.33, '#6a4a7a'], [0.46, '#f0906a'], [0.5, '#ffc890'], [0.505, '#33486a'], [1, '#1b2a44']], bg: '#4a4060', fog: '#5b4c68', clouds: 0.4,
    hemi: ['#ffd2b0', '#2a3040', 0.5], sun: ['#ffb27a', 1.6, [-16, 9, -10]], env: 0.3,
    table: 'oak', deck: ['#8a6a48', 'rgba(40,25,15,0.55)'], deckSize: 40, railR: 19.5, rail: '#6b4a30', ground: 'river', bushes: null, pots: false, stringLights: true,
  },
  // a Serbian village yard: farmhouse, plum trees, chickens
  selo: {
    sky: [[0, '#4a8fd8'], [0.4, '#9ccbf0'], [0.5, '#eef5f2'], [0.53, '#c8dcb0'], [1, '#7d9b62']], bg: '#a6d0f0', fog: '#e4eee8', clouds: 1,
    hemi: ['#e2f0ff', '#7a6448', 0.6], sun: ['#fff2d8', 1.9, [-10, 18, -6]], env: 0.35,
    table: 'linen', deck: null, rail: null, ground: 'grass', bushes: ['#4f8f3f', '#5c9c48', '#447f3c'], bushCount: 50, pots: false,
  },
  // a Belgrade rooftop at night, the city all around and far below
  rooftop: {
    sky: [[0, '#05081a'], [0.36, '#141a40'], [0.5, '#3a2a50'], [0.53, '#0c0f1c'], [1, '#05060c']], bg: '#0b1028', fog: '#121830', clouds: 0, stars: true,
    hemi: ['#8a96d8', '#241c20', 0.45], sun: ['#ffd9b0', 1.1, [-9, 18, -7]], env: 0.25,
    table: 'slate', deck: ['#8d9096', 'rgba(40,40,45,0.5)'], deckTiles: true, deckSize: 60, rail: '#3c3f45', ground: 'asphalt', groundY: -60, bushes: null, pots: true,
  },
};
export const SCENE_NAMES = Object.keys(SCENES);

const glowTexture = () => canvasTexture(64, 64, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, w);
});
const noiseTex = (base, specks, n, repeat) => canvasTexture(256, 256, (c, w, h) => {
  c.fillStyle = base; c.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { c.fillStyle = pickR(specks); c.globalAlpha = rr(0.15, 0.5); c.fillRect(rnd() * w, rnd() * h, rr(1, 3), rr(1, 3)); }
  c.globalAlpha = 1;
}, repeat);
function tableMaterials(kind) {
  switch (kind) {
    case 'walnut': return [new THREE.MeshStandardMaterial({ map: woodTex('#5c3620', 'rgba(20,10,4,0.6)', 9, null), roughness: 0.45 }), '#3d2414'];
    case 'driftwood': return [new THREE.MeshStandardMaterial({ map: woodTex('#cfbb9d', 'rgba(110,95,75,0.45)', 9, null), roughness: 0.8 }), '#a8957a'];
    case 'gingham': return [new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#fbf7f0'; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(198,40,40,0.55)';
      for (let k = 0; k < 8; k += 2) { c.fillRect(k * 32, 0, 32, h); c.fillRect(0, k * 32, w, 32); }
    }, 9) }), '#6b2a22'];
    case 'linen': return [new THREE.MeshStandardMaterial({ roughness: 0.95, map: canvasTexture(256, 256, (c, w, h) => {
      // a white tablecloth with red cross-stitch folk embroidery (rosettes and a band)
      c.fillStyle = '#fbf8f1'; c.fillRect(0, 0, w, h);
      const st = (x, y, col = '#b8282e') => { c.fillStyle = col; c.fillRect(x, y, 5, 5); };
      for (const [cx, cy] of [[64, 64], [192, 192]]) {
        for (let k = -4; k <= 4; k++) { st(cx + k * 6, cy); st(cx, cy + k * 6); }
        for (let k = 1; k <= 3; k++) { st(cx + k * 6, cy + k * 6); st(cx - k * 6, cy - k * 6); st(cx + k * 6, cy - k * 6); st(cx - k * 6, cy + k * 6); }
        for (const [dx, dy] of [[-30, 0], [30, 0], [0, -30], [0, 30]]) { st(cx + dx, cy + dy, '#1f3f7a'); st(cx + dx + 6, cy + dy, '#1f3f7a'); st(cx + dx, cy + dy + 6, '#1f3f7a'); st(cx + dx + 6, cy + dy + 6, '#1f3f7a'); }
      }
      for (let x = 0; x < w; x += 12) { st(x, 126); st(x + 6, 120); st(x + 6, 132); } // zigzag band
    }, 9) }), '#e9e2d4'];
    case 'slate': return [new THREE.MeshStandardMaterial({ map: noiseTex('#34373d', ['#2a2c31', '#3f434a', '#2f3237'], 2500, 9), roughness: 0.5, metalness: 0.1 }), '#1f2125'];
    case 'felt': return [new THREE.MeshStandardMaterial({ map: noiseTex('#1f6b45', ['#185a39', '#257a50', '#1b6040'], 3000, 12), roughness: 1 }), '#4a1f14'];
    default: return [new THREE.MeshStandardMaterial({ map: woodTex('#a8653a', 'rgba(60,30,12,0.55)', 9, null), roughness: 0.55 }), '#7f4724'];
  }
}
function groundMaterial(kind) {
  if (kind === 'river') {
    const n = waterNormals(); n.repeat.set(40, 40);
    return new THREE.MeshPhysicalMaterial({ color: '#2b4a66', roughness: 0.18, metalness: 0.1, clearcoat: 1, normalMap: n, normalScale: new THREE.Vector2(0.6, 0.6) });
  }
  if (kind === 'asphalt') return new THREE.MeshStandardMaterial({ color: '#0c0d12', roughness: 1 });
  if (kind === 'snow') return new THREE.MeshStandardMaterial({ map: noiseTex('#f4f7f9', ['#dfe7ee', '#ffffff', '#e8eef4'], 2500, 60), roughness: 1 });
  if (kind === 'sand') return new THREE.MeshStandardMaterial({ map: noiseTex('#e6cfa3', ['#d4b98a', '#f0dcb6', '#c9ad7d'], 3000, 60), roughness: 1 });
  if (kind === 'carpet') return new THREE.MeshStandardMaterial({ roughness: 1, map: canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#6e1420'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(214,170,80,0.55)'; c.lineWidth = 3;
    for (let x = 0; x <= w; x += 64) for (let y = 0; y <= h; y += 64) { c.beginPath(); c.moveTo(x, y - 22); c.lineTo(x + 22, y); c.lineTo(x, y + 22); c.lineTo(x - 22, y); c.closePath(); c.stroke(); }
    c.fillStyle = 'rgba(30,5,10,0.35)'; for (let x = 32; x < w; x += 64) for (let y = 32; y < h; y += 64) c.fillRect(x - 4, y - 4, 8, 8);
  }, 40) });
  const t = grassTex(); t.repeat.set(60, 60);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 1, color: kind === 'grassNight' ? '#4a5e48' : '#ffffff' });
}

export function buildEnvironment(scene, renderer, preset = 'terrace') {
  const S = SCENES[preset] || SCENES.terrace;
  const world = scene;
  scene = new THREE.Group(); // static props are collected here and merged at the end
  const updaters = [];
  const parts = { preset, S, sky: null, clouds: [], cloudColor: preset === 'beach' ? '#ffd2b8' : '#ffffff', stars: null, moon: null, lamps: null }; // for daylight.js
  const evening = ['terrace', 'winter', 'beach', 'selo'].includes(preset); // scenes where night falls during a game
  // soft reflections for metal and glass
  const pmrem = new THREE.PMREMGenerator(renderer);
  world.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  world.environmentIntensity = S.env;

  // sky
  if (S.sky) {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 16), new THREE.MeshBasicMaterial({
      side: THREE.BackSide, fog: false,
      map: canvasTexture(8, 512, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        for (const [at, col] of S.sky) g.addColorStop(at, col);
        c.fillStyle = g; c.fillRect(0, 0, w, h);
      }),
    }));
    world.add(sky); parts.sky = sky;
  }
  world.background = new THREE.Color(S.bg);
  if (S.clouds) {
    const cloudTex = canvasTexture(256, 128, (c, w, h) => {
      for (let i = 0; i < 18; i++) {
        const x = rr(50, w - 50), y = rr(55, 85), r = rr(18, 40);
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      }
    });
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, fog: false, transparent: true, opacity: rr(0.6, 0.95) * S.clouds, depthWrite: false, color: parts.cloudColor }));
      parts.clouds.push(sp.material);
      const a = rnd() * Math.PI * 2, r = rr(70, 130);
      sp.position.set(Math.cos(a) * r, rr(18, 45), Math.sin(a) * r);
      sp.scale.set(rr(30, 55), rr(12, 20), 1);
      scene.add(sp);
    }
  }
  if (S.stars || evening) {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, el = rr(0.08, 1.45), r = 150;
      pos.set([Math.cos(a) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(a) * Math.cos(el) * r], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 1.1, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.9 }));
    stars.userData.dynamic = true;
    world.add(stars);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff4d8', fog: false }));
    moon.position.set(-60, 70, -90); moon.scale.setScalar(16);
    world.add(moon);
    if (evening) { // there from the start, but invisible until dusk
      moon.material.transparent = true; moon.material.depthWrite = false;
      stars.material.opacity = moon.material.opacity = 0;
      parts.stars = stars; parts.moon = moon;
    }
  }
  world.fog = new THREE.Fog(S.fog, 55, 190);

  // lights
  const hemi = new THREE.HemisphereLight(S.hemi[0], S.hemi[1], S.hemi[2]);
  world.add(hemi);
  const sun = new THREE.DirectionalLight(S.sun[0], S.sun[1]);
  sun.position.set(...S.sun[2]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 2, far: 50 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  world.add(sun);

  // the round table (top surface at y = 0)
  const [tableTop, sideColor] = tableMaterials(S.table);
  const tableSide = new THREE.MeshStandardMaterial({ color: sideColor, roughness: 0.6 });
  const table = new THREE.Mesh(new THREE.CylinderGeometry(10.6, 10.4, 0.5, 96), [tableSide, tableTop, tableSide]);
  table.position.y = -0.25;
  table.receiveShadow = true; table.castShadow = true;
  scene.add(table);
  if (S.table === 'felt') { // padded rail around a card table
    const rim = new THREE.Mesh(new THREE.TorusGeometry(10.55, 0.28, 16, 120), new THREE.MeshPhysicalMaterial({ color: '#4a1f14', roughness: 0.35, clearcoat: 0.8 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; rim.castShadow = true;
    scene.add(rim);
  }
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 2.0, 4.0, 32), tableSide);
  leg.position.y = -2.5;
  scene.add(leg);

  // floor: a terrace deck, or carpet indoors
  if (S.deck) {
    const size = S.deckSize || 56;
    const deckTex = S.deckTiles
      ? canvasTexture(256, 256, (c, w, h) => { c.fillStyle = S.deck[0]; c.fillRect(0, 0, w, h); c.strokeStyle = S.deck[1]; c.lineWidth = 3; for (let k = 0; k <= w; k += 64) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, h); c.moveTo(0, k); c.lineTo(w, k); c.stroke(); } }, size / 4)
      : woodTex(S.deck[0], S.deck[1], 8, 7 * size / 56);
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.8 }));
    deck.rotation.x = -Math.PI / 2; deck.position.y = -4.5;
    deck.receiveShadow = true;
    scene.add(deck);
  }
  const R = S.railR || 27;
  if (S.rail) {
    const railMat = new THREE.MeshStandardMaterial({ color: S.rail, roughness: 0.7 });
    const posts = [];
    for (let s = -R; s <= R; s += 1.5) posts.push([s, -R], [s, R], [-R, s], [R, s]);
    const postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 2.6, 0.28), railMat, posts.length);
    posts.forEach(([x, z], i) => postMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, -4.5 + 1.3, z)));
    scene.add(postMesh);
    for (const y of [-4.5 + 2.6, -4.5 + 1.3]) {
      for (const [x, z, w, d] of [[0, -R, 2 * R, 0.35], [0, R, 2 * R, 0.35], [-R, 0, 0.35, 2 * R], [R, 0, 0.35, 2 * R]]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), railMat);
        rail.position.set(x, y, z);
        scene.add(rail);
      }
    }
  }
  // warm string lights along the railing (Kafana night)
  if (S.stringLights) {
    const tex = glowTexture(), cols = ['#ffd27a', '#ffb45a', '#ffe6a8'];
    const bulbs = [];
    for (let s = -R; s <= R; s += 1.2) for (const [x, z] of [[s, -R], [s, R], [-R, s], [R, s]]) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: pickR(cols), transparent: true, depthWrite: false }));
      const sag = Math.sin(((s + R) / 1.2) * Math.PI) * 0.35; // little droop between posts
      sp.position.set(x, -4.5 + 3.0 - Math.abs(sag), z); sp.scale.setScalar(0.9);
      sp.userData.dynamic = true; sp.userData.ph = rnd() * 6;
      world.add(sp); bulbs.push(sp);
    }
    updaters.push((dt, time) => { for (const b of bulbs) b.material.opacity = 0.75 + Math.sin(time * 2 + b.userData.ph) * 0.12; });
  }
  if (evening) { // lamps along the railing that come on at dusk (one draw call)
    const pos = [], col = [], c = new THREE.Color(), y = -4.5 + (preset === 'terrace' ? 4.1 : 3.1);
    for (let s = -R; s < R; s += 1.8) for (const [x, z] of [[s, -R], [R, s], [-s, R], [-R, -s]]) {
      pos.push(x, y - Math.abs(Math.sin(((s + R) / 7.2) * Math.PI)) * 0.4, z);
      c.set(pickR(['#ffd27a', '#ffb45a', '#ffe6a8'])); col.push(c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.lamps = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTexture(), size: 1.7, vertexColors: true, transparent: true, depthWrite: false, opacity: 0 }));
    parts.lamps.userData.dynamic = true;
    world.add(parts.lamps);
  }
  // indoors: panelled walls with wall lamps (Casino)
  if (S.room) {
    const walls = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 18, 64, 1, true), new THREE.MeshStandardMaterial({ side: THREE.BackSide, roughness: 0.8,
      map: canvasTexture(1024, 256, (c, w, h) => {
        c.fillStyle = '#3a1a12'; c.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 64) { c.fillStyle = x % 128 ? '#43201a' : '#4b2518'; c.fillRect(x + 4, 30, 56, h - 70); }
        c.fillStyle = '#b8893c'; c.fillRect(0, 22, w, 5); c.fillRect(0, h - 42, w, 5);
      }, null) }));
    walls.material.map.wrapS = THREE.RepeatWrapping; walls.material.map.repeat.set(6, 1);
    walls.position.y = -4.5 + 9;
    scene.add(walls);
    const ceiling = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: '#1c0e0c', roughness: 1 }));
    ceiling.rotation.x = Math.PI / 2; ceiling.position.y = -4.5 + 18;
    scene.add(ceiling);
    const tex = glowTexture();
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#ffcf86', transparent: true, depthWrite: false }));
      lamp.position.set(Math.cos(a) * 29.3, 0.5, Math.sin(a) * 29.3); lamp.scale.setScalar(3.2);
      lamp.userData.dynamic = true;
      world.add(lamp);
    }
  }

  // the ground outside (or the carpet indoors)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), groundMaterial(S.ground));
  ground.rotation.x = -Math.PI / 2; ground.position.y = S.groundY ?? (S.deck ? -5.2 : -4.5);
  ground.receiveShadow = !S.deck;
  scene.add(ground);
  if (S.sea) { // the sea beyond the beach
    const sea = new THREE.Mesh(new THREE.RingGeometry(75, 400, 96), new THREE.MeshPhysicalMaterial({ color: '#2f86ad', roughness: 0.15, clearcoat: 1 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -5.15;
    scene.add(sea);
  }
  if (S.bushes) {
    const bushes = [];
    for (let i = 0; i < (S.bushCount || 140); i++) {
      const a = rnd() * Math.PI * 2, r = rr(31, S.sea ? 68 : 90);
      bushes.push([Math.cos(a) * r, Math.sin(a) * r, rr(1.5, r > 50 ? 6 : 3.2)]);
    }
    const bushMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), bushes.length);
    bushes.forEach(([x, z, s], i) => {
      bushMesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, -5.2 + s * 0.8, z), new THREE.Quaternion(), new THREE.Vector3(s, s * 1.2, s)));
      bushMesh.setColorAt(i, new THREE.Color(pickR(S.bushes)));
    });
    scene.add(bushMesh);
  }
  // potted plants on the floor
  if (S.pots) {
    for (const [x, z] of [[-17, -13], [16, -15], [-20, 8]]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.8, 1.6, 20), new THREE.MeshStandardMaterial({ color: S.room ? '#2a2a2a' : '#b5683f', roughness: 0.8 }));
      pot.position.set(x, -4.5 + 0.8, z);
      scene.add(pot);
      for (let k = 0; k < 9; k++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.25, 2.4, 5), new THREE.MeshStandardMaterial({ color: pickR(['#3f8a3a', '#57a043']), flatShading: true }));
        const a = (k / 9) * Math.PI * 2;
        leaf.position.set(x + Math.cos(a) * 0.4, -4.5 + 2.4, z + Math.sin(a) * 0.4);
        leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        scene.add(leaf);
      }
    }
  }
  // gently falling snow (Winter)
  if (S.snow) {
    const n = 1400, pos = new Float32Array(n * 3), drift = [];
    for (let i = 0; i < n; i++) { pos.set([rr(-24, 24), rr(-4.5, 16), rr(-24, 24)], i * 3); drift.push(rr(0.3, 0.7)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const flakes = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTexture(), color: '#ffffff', size: 0.16, transparent: true, depthWrite: false, opacity: 0.9 }));
    flakes.userData.dynamic = true;
    world.add(flakes);
    updaters.push((dt, time) => {
      for (let i = 0; i < n; i++) {
        let y = pos[i * 3 + 1] - drift[i] * dt;
        if (y < -4.5) y = 16;
        pos[i * 3 + 1] = y;
        pos[i * 3] += Math.sin(time * 0.8 + i) * 0.002;
      }
      g.attributes.position.needsUpdate = true;
    });
  }
  // props, backdrop, things that move and little events for this scene
  const life = buildScenery({ world, group: scene, preset: SCENES[preset] ? preset : 'terrace', glow: glowTexture(), ground, R });
  updaters.push((dt, t) => life.update(dt, t));
  mergeStatic(scene);
  world.add(scene);
  let time = 0;
  return { sun, hemi, parts, update(dt) { time += dt; for (const u of updaters) u(dt, time); }, event: () => life.event() };
}

// ---------- card decks lying on the table ----------
const DECK_STYLE = {
  chance: { color: '#3a9db2', dark: '#1f6476', title: 'PROMAJA', icon: 'wind' },
  chest: { color: '#c4713a', dark: '#8a4420', title: 'KOMŠILUK', icon: 'flats' },
};

function cardBack(kind) {
  const st = DECK_STYLE[kind];
  return canvasTexture(320, 480, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, st.color); g.addColorStop(1, st.dark);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 8; roundRect(c, 16, 16, w - 32, h - 32, 18); c.stroke();
    c.lineWidth = 2; roundRect(c, 28, 28, w - 56, h - 56, 12); c.stroke();
    c.save(); c.translate(w / 2, h / 2 - 30);
    c.fillStyle = 'rgba(255,255,255,0.95)'; c.beginPath(); c.arc(0, 0, 95, 0, Math.PI * 2); c.fill();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    ICONS[st.icon](c, 150);
    c.restore();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `700 52px ${NAME_FONT}`;
    c.fillText(st.title, w / 2, h - 80);
  });
}

// Card face with the text of the card that was drawn.
export function cardFront(kind, text = '') {
  const st = DECK_STYLE[kind];
  return canvasTexture(320, 480, (c, w, h) => {
    c.fillStyle = '#fffdf4'; c.fillRect(0, 0, w, h);
    c.fillStyle = st.color; roundRect(c, 16, 16, w - 32, 80, 12); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 46px ${NAME_FONT}`;
    c.fillText(isCyrillic() ? translit(st.title) : st.title, w / 2, 57);
    c.save(); c.translate(w / 2, 165); ICONS[st.icon](c, 110); c.restore();
    c.fillStyle = '#2a2a2a';
    const { lines, lh } = fitText(c, text, CARD_TEXT.w, CARD_TEXT.h, CARD_TEXT);
    lines.forEach((l, i) => c.fillText(l, w / 2, CARD_TEXT.top + CARD_TEXT.h / 2 + (i - (lines.length - 1) / 2) * lh));
    c.strokeStyle = st.color; c.lineWidth = 6; roundRect(c, 8, 8, w - 16, h - 16, 16); c.stroke();
  });
}

function banknote(value, color) {
  return canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = color; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 4; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.arc(w * 0.72, h / 2, 34, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 44px ${NAME_FONT}`; c.fillText(value, w * 0.3, h / 2 - 6);
    c.font = `500 16px ${NAME_FONT}`; c.fillText('GAZDA BANKA', w * 0.3, h / 2 + 30);
  });
}

export function buildDecks(scene) {
  const decks = {};
  const spots = { chance: [-3.4, -7.7, 0.18], chest: [3.4, -7.7, -0.15] };
  const edge = new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.9 });
  for (const kind of ['chance', 'chest']) {
    const [x, z, rot] = spots[kind];
    const g = new THREE.Group();
    const back = new THREE.MeshPhysicalMaterial({ map: cardBack(kind), roughness: 0.45, clearcoat: 0.6 });
    const front = new THREE.MeshPhysicalMaterial({ map: cardFront(kind), roughness: 0.5 });
    const stack = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.16, 1.5), [edge, edge, back, edge, edge, edge]);
    stack.position.y = 0.08;
    stack.castShadow = stack.receiveShadow = true;
    const card = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.012, 1.5), [edge, edge, back, front, edge, edge]);
    card.position.y = 0.166;
    card.castShadow = true;
    g.add(stack, card);
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    scene.add(g);
    decks[kind] = { group: g, card, front };
  }

  // Banknote stacks and a coffee on the table, for atmosphere
  const notes = [['500', '#7a5aa6'], ['100', '#3f8f5a'], ['50', '#c0703a'], ['1000', '#b8443e']];
  notes.forEach(([v, col], k) => {
    const tex = banknote(v, col);
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
    const side = new THREE.MeshStandardMaterial({ color: '#f1eee4', roughness: 1 });
    const n = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05 + k * 0.015, 0.55), [side, side, top, side, side, side]);
    n.position.set(-1.3 + k * 0.85, 0.03 + k * 0.007, -8.1 + (k % 2) * 0.25);
    n.rotation.y = (k - 1.5) * 0.12;
    n.castShadow = n.receiveShadow = true;
    scene.add(n);
  });
  const porcelain = new THREE.MeshPhysicalMaterial({ color: '#fbf8f2', roughness: 0.2, clearcoat: 1 });
  const cup = new THREE.Group();
  const saucer = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.45, 0.01], [0.5, 0.06], [0.42, 0.05], [0, 0.04]].map(([a, b]) => new THREE.Vector2(a, b)), 40), porcelain);
  const body = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.04], [0.18, 0.05], [0.3, 0.18], [0.32, 0.42], [0.29, 0.42], [0.27, 0.2], [0, 0.17]].map(([a, b]) => new THREE.Vector2(a, b)), 40), porcelain);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.285, 32), new THREE.MeshPhysicalMaterial({ color: '#3b2314', roughness: 0.1, clearcoat: 1 }));
  coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.37;
  cup.add(saucer, body, coffee);
  cup.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  cup.position.set(-6.4, 0, -7.4);
  scene.add(cup);
  mergeStatic(cup);
  return decks;
}
