// 3D board, tokens, buildings and card animation (Three.js).
// Dice rolls are shown separately in a full-screen overlay (dice.js).
import * as THREE from 'three';
import { isCyrillic, translit, tr } from './i18n.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TILES, GROUPS, JAIL_INDEX, PARKING_INDEX, BOARD_SIZE, RULES } from '/shared/board.js';
import { BOARD_Y, CITY_HALF, buildCity, buildEnvironment, buildDecks, cardFront } from './world.js';
import { ICONS, roundRect, wrapText, poly } from './icons.js';
import { createCinema } from './cinema.js';
import { createDaylight } from './daylight.js';
import * as FX from './fx.js';
import { buildPiece, idle } from './pieces.js';
import { Streets } from './streetlife.js';
import { sfx } from './sfx.js';
import { animScale } from '/shared/tempo.js';

// Board geometry (world units): four corners with SIDE spaces between them. The board stays 12.2 wide.
const H = 6.1, C = 1.6, SIDE = BOARD_SIZE / 4 - 1, W = (2 * H - 2 * C) / SIDE;
const TEX = 3072; // board texture layout size (drawing coordinates)
// Real texture size: sharper on desktops, lighter on phones.
const TEX_REAL = typeof window !== 'undefined' && Math.max(window.screen?.width || 0, window.innerWidth) * (window.devicePixelRatio || 1) > 1400 ? 4096 : 3072;
const U = TEX / (2 * H); // pixels per world unit
const NAME_FONT = '"Oswald", "Arial Narrow", Arial, sans-serif';
const BODY_FONT = '"Inter", Arial, sans-serif';
const INK = '#1d2b3a';
const LINE = '#2b4257';
const inkOn = (hex) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.3 ? INK : '#ffffff'; };

// Centre, size and orientation of every tile. Play goes clockwise:
// START (bottom left) → up the left side → along the top → down the right side → back along the bottom.
export function tileGeom(i) {
  const side = Math.floor(i / (SIDE + 1)), k = i % (SIDE + 1);
  if (k === 0) {
    const [sx, sz] = [[-1, 1], [-1, -1], [1, -1], [1, 1]][side];
    return { x: sx * (H - C / 2), z: sz * (H - C / 2), sx: C, sz: C, corner: true, inward: [-sx, -sz], along: [1, 0], angle: [1, 3, -3, -1][side] * (Math.PI / 4) };
  }
  const off = C + (k - 0.5) * W;
  switch (side) {
    case 0: return { x: -H + C / 2, z: H - off, sx: C, sz: W, inward: [1, 0], along: [0, 1], angle: Math.PI / 2 };
    case 1: return { x: -H + off, z: -H + C / 2, sx: W, sz: C, inward: [0, 1], along: [1, 0], angle: Math.PI };
    case 2: return { x: H - C / 2, z: -H + off, sx: C, sz: W, inward: [-1, 0], along: [0, 1], angle: -Math.PI / 2 };
    default: return { x: H - off, z: H - C / 2, sx: W, sz: C, inward: [0, -1], along: [1, 0], angle: 0 };
  }
}

function tileAt(x, z) {
  for (let i = 0; i < TILES.length; i++) {
    const g = tileGeom(i);
    if (Math.abs(x - g.x) <= g.sx / 2 && Math.abs(z - g.z) <= g.sz / 2) return i;
  }
  return -1;
}

// Direction of travel on a tile (towards the next tile), as a Y rotation for tokens.
function headingAt(i) {
  const a = tileGeom(i), b = tileGeom((i + 1) % BOARD_SIZE);
  return Math.atan2(-(b.z - a.z), b.x - a.x);
}

// ---------- board texture ----------
function drawBoardTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = TEX_REAL;
  const ctx = cv.getContext('2d');
  // In Serbian Cyrillic the printed board is in Cyrillic too
  if (isCyrillic()) {
    const fill = ctx.fillText.bind(ctx), stroke = ctx.strokeText.bind(ctx);
    ctx.fillText = (t, ...a) => fill(translit(String(t)), ...a);
    ctx.strokeText = (t, ...a) => stroke(translit(String(t)), ...a);
    const measure = ctx.measureText.bind(ctx);
    ctx.measureText = (t) => measure(translit(String(t))); // so Cyrillic names are fitted by their own width
  }
  ctx.scale(TEX_REAL / TEX, TEX_REAL / TEX); // draw in layout units, rendered at full resolution
  const px = (v) => (v + H) * U;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // paper
  const g = ctx.createRadialGradient(TEX / 2, TEX / 2, TEX * 0.2, TEX / 2, TEX / 2, TEX * 0.75);
  g.addColorStop(0, '#2d566e'); g.addColorStop(1, '#1c3b50');
  ctx.fillStyle = g; ctx.fillRect(0, 0, TEX, TEX);
  for (let i = 0; i < 60000; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(5,20,35,0.07)';
    ctx.fillRect(Math.random() * TEX, Math.random() * TEX, 2, 2);
  }

  // centre: decorative frame around the city and the GAZDA wordmark
  const f = CITY_HALF + 0.12;
  ctx.strokeStyle = '#b8954a'; ctx.lineWidth = 6;
  ctx.strokeRect(px(-f), px(-f), 2 * f * U, 2 * f * U);
  ctx.lineWidth = 2;
  ctx.strokeRect(px(-f - 0.06), px(-f - 0.06), 2 * (f + 0.06) * U, 2 * (f + 0.06) * U);
  const mid = (CITY_HALF + 0.12 + (H - C)) / 2; // centred in the gap between the city frame and the properties
  const wordmark = (x, z, rot, big) => {
    ctx.save(); ctx.translate(px(x), px(z)); ctx.rotate(rot);
    if (big) {
      ctx.font = `700 132px ${NAME_FONT}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '22px';
      ctx.fillStyle = '#0f2433'; ctx.fillText('GAZDA', 5, 7);
      ctx.fillStyle = '#f2c14e'; ctx.fillText('GAZDA', 0, 0);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    } else {
      ctx.font = `500 46px ${NAME_FONT}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '12px';
      ctx.fillStyle = '#c3d6df'; ctx.fillText('KUPI · GRADI · NAPLATI', 0, 0);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    }
    ctx.restore();
  };
  wordmark(0, mid, 0, true);
  wordmark(0, -mid, Math.PI, true);
  wordmark(-mid, 0, Math.PI / 2, false);
  wordmark(mid, 0, -Math.PI / 2, false);

  for (let i = 0; i < TILES.length; i++) drawTile(ctx, i, px);

  ctx.strokeStyle = LINE; ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, TEX - 12, TEX - 12);
  ctx.lineWidth = 6;
  ctx.strokeRect(C * U, C * U, TEX - 2 * C * U, TEX - 2 * C * U);
  return cv;
}

// Long one-word names are split where the word itself joins, or they'd be tiny on the board
const SPLIT = { PETROVARADIN: 'PETRO- VARADIN' };
const TILE_ICON = { '🚆': 'train', '🚌': 'bus', '✈️': 'plane', '⚡': 'bolt', '💧': 'drop', '📶': 'signal' };

// Text as large as fits a box: tries every size and line split, and may squeeze letters a little
// (long single words like PETROVARADIN stay tall that way). `y` is the middle of the box.
function fitText(ctx, text, { y, maxW, maxH, max, weight = 700, font = NAME_FONT, squeeze = 1.14 }) {
  const lead = 1.08;
  for (let size = max; size >= 18; size--) {
    ctx.font = `${weight} ${size}px ${font}`;
    const lines = wrapText(ctx, text, maxW * squeeze);
    if (lines.length * size * lead > maxH || lines.some((l) => ctx.measureText(l).width > maxW * squeeze)) continue;
    lines.forEach((l, k) => ctx.fillText(l, 0, y + (k - (lines.length - 1) / 2) * size * lead, maxW));
    return;
  }
}

function drawTile(ctx, i, px) {
  const t = TILES[i], g = tileGeom(i);
  ctx.save();
  ctx.translate(px(g.x), px(g.z));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;

  if (g.corner) { drawCorner(ctx, i, g); ctx.restore(); return; }

  ctx.rotate(g.angle);
  const w = W * U, h = C * U; // local frame: width along the edge, "up" = towards the board centre
  const paper = { chance: '#d9eff3', chest: '#f7e0c8', tax: '#efe6d6' }[t.type] || '#fbf4e4';
  ctx.fillStyle = paper; ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = LINE; ctx.lineWidth = 5;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = INK;
  // the name fills the space between `top` and `bottom`; the price sits along the outer edge
  const name = (top, bottom, max, side = 32) => fitText(ctx, SPLIT[t.name.toUpperCase()] || t.name.toUpperCase(), { y: (top + bottom) / 2, maxW: w - side, maxH: bottom - top, max });
  const price = (txt) => { ctx.fillStyle = INK; fitText(ctx, txt, { y: h / 2 - 34, maxW: w - 40, maxH: 60, max: 46, font: BODY_FONT, squeeze: 1 }); };

  switch (t.type) {
    case 'property': {
      // towards the centre: an empty building plot, pegged out with string; below it the street sign
      const plot = h * 0.23, col = GROUPS[t.group].color, c = new THREE.Color(col).lerp(new THREE.Color('#fbf4e4'), 0.62);
      ctx.fillStyle = `#${c.getHexString()}`; ctx.fillRect(-w / 2 + 2.5, -h / 2 + 2.5, w - 5, plot);
      ctx.strokeStyle = shade(col, -0.08); ctx.lineWidth = 4; ctx.setLineDash([15, 10]);
      ctx.strokeRect(-w / 2 + 17, -h / 2 + 15, w - 34, plot - 24); ctx.setLineDash([]);
      ctx.fillStyle = shade(col, -0.12);
      for (const x of [-1, 1]) for (const y of [15, plot - 9]) { ctx.beginPath(); ctx.arc(x * (w / 2 - 17), -h / 2 + y, 7, 0, 7); ctx.fill(); }
      const top = -h / 2 + plot + 12, bottom = h / 2 - 68;
      ctx.fillStyle = 'rgba(25,30,40,.28)'; roundRect(ctx, -w / 2 + 15, top + 4, w - 28, bottom - top, 20); ctx.fill();
      ctx.fillStyle = col; roundRect(ctx, -w / 2 + 13, top, w - 26, bottom - top, 20); ctx.fill();
      ctx.strokeStyle = inkOn(col); ctx.globalAlpha = 0.9; ctx.lineWidth = 4; roundRect(ctx, -w / 2 + 22, top + 9, w - 44, bottom - top - 18, 13); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = inkOn(col);
      name(top + 18, bottom - 18, 62, 66);
      price(`${t.price} din`);
      break;
    }
    case 'station':
    case 'utility':
      name(-h / 2 + 14, -38, 52);
      ctx.save(); ctx.translate(0, 46); ICONS[TILE_ICON[t.icon]](ctx, 128); ctx.restore();
      price(`${t.price} din`);
      break;
    case 'chance':
    case 'chest':
      ctx.fillStyle = t.type === 'chance' ? '#1f6476' : '#8a4420';
      name(-h / 2 + 18, -h / 2 + 96, 60, 24);
      ctx.save(); ctx.translate(0, 50); (t.type === 'chance' ? ICONS.wind : ICONS.flats)(ctx, 214); ctx.restore();
      break;
    case 'tax':
      name(-h / 2 + 14, -38, 48);
      ctx.save(); ctx.translate(0, 42); ICONS[t.icon](ctx, 124); ctx.restore();
      price(`Plati ${t.amount} din`);
      break;
    default: break;
  }
  ctx.restore();
}

// Corners are drawn turned towards the centre of the board, inside a square of side s
function drawCorner(ctx, i, g) {
  const s = C * U, box = (fill) => { ctx.fillStyle = fill; ctx.fillRect(-s / 2, -s / 2, s, s); };
  const frame = () => { ctx.strokeStyle = LINE; ctx.lineWidth = 5; ctx.strokeRect(-s / 2, -s / 2, s, s); };
  const big = (txt, y, size, fill, edge) => {
    ctx.font = `700 ${size}px ${NAME_FONT}`; ctx.lineJoin = 'round';
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = size * 0.2; ctx.strokeText(txt, 0, y); }
    ctx.fillStyle = fill; ctx.fillText(txt, 0, y);
  };
  if (i === 0) { // a painted road with a chequered start line and chevrons
    box('#2c8a5a');
    ctx.save(); ctx.beginPath(); ctx.rect(-s / 2, -s / 2, s, s); ctx.clip(); ctx.rotate(g.angle);
    const q = 27;
    for (let r = 0; r < 3; r++) for (let c = -12; c < 12; c++) { ctx.fillStyle = (r + c) & 1 ? '#ffffff' : '#17222c'; ctx.fillRect(c * q, 58 + r * q, q, q); }
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 15; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const y of [-196, -158]) { ctx.beginPath(); ctx.moveTo(-34, y + 26); ctx.lineTo(0, y); ctx.lineTo(34, y + 26); ctx.stroke(); }
    big('START', -52, 118, '#ffffff', '#1a5a39');
    ctx.font = `700 32px ${BODY_FONT}`; ctx.fillStyle = '#ffe9a8'; ctx.fillText(`uzmi ${RULES.goSalary} din`, 0, 30);
    ctx.restore(); frame();
    return;
  }
  if (i === JAIL_INDEX) { // a cell in the inner corner; the strip around it is for those just passing by
    box('#fbf4e4');
    const cell = s * 0.62, [ix, iz] = g.inward, cx = ix * (s - cell) / 2, cy = iz * (s - cell) / 2;
    ctx.fillStyle = '#33506b'; ctx.fillRect(cx - cell / 2, cy - cell / 2, cell, cell);
    ctx.save(); ctx.beginPath(); ctx.rect(cx - cell / 2, cy - cell / 2, cell, cell); ctx.clip(); ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(255,255,255,.07)'; for (let k = -5; k < 6; k += 2) ctx.fillRect(-cell / 2, k * 21, cell, 21);
    ctx.rotate(g.angle);
    ctx.strokeStyle = '#a9bccb'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    for (let b = -4; b <= 4; b++) { ctx.beginPath(); ctx.moveTo(b * 38, -cell); ctx.lineTo(b * 38, cell); ctx.stroke(); }
    ctx.fillStyle = '#ffffff'; roundRect(ctx, -106, -34, 212, 68, 10); ctx.fill();
    ctx.strokeStyle = '#2f7de0'; ctx.lineWidth = 6; roundRect(ctx, -99, -27, 198, 54, 7); ctx.stroke();
    big('PRITVOR', 2, 46, '#1d3a5c');
    ctx.restore();
    ctx.strokeStyle = LINE; ctx.lineWidth = 7; ctx.strokeRect(cx - cell / 2, cy - cell / 2, cell, cell);
    const m = s / 2 - s * 0.19; // middle of the strip
    ctx.fillStyle = INK; ctx.font = `700 50px ${NAME_FONT}`;
    ctx.save(); ctx.translate(ix * s * 0.12, -iz * m); ctx.rotate(iz > 0 ? Math.PI : 0); ctx.fillText('SAMO', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(-ix * m, iz * s * 0.1); ctx.rotate(ix < 0 ? -Math.PI / 2 : Math.PI / 2); ctx.fillText('PROLAZIŠ', 0, 0); ctx.restore();
    frame();
    return;
  }
  if (i === PARKING_INDEX) { // Kafana: a checked tablecloth with a coffee on it
    box('#fffaf0');
    const n = 9, q = s / n;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const k = (a & 1) + (b & 1); if (!k) continue; ctx.fillStyle = k === 2 ? '#c23a36' : '#e79a92'; ctx.fillRect(-s / 2 + a * q, -s / 2 + b * q, q + 0.5, q + 0.5); }
    ctx.save(); ctx.rotate(g.angle);
    ctx.save(); ctx.translate(0, -50); ICONS.coffee(ctx, 210); ctx.restore();
    ctx.fillStyle = '#5b1f16'; roundRect(ctx, -128, 72, 256, 78, 14); ctx.fill();
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 4; roundRect(ctx, -120, 80, 240, 62, 9); ctx.stroke();
    big('KAFANA', 113, 54, '#ffe9a8');
    ctx.restore(); frame();
    return;
  }
  // Racija: police tape and a flashing light
  box('#17324f');
  ctx.save(); ctx.beginPath(); ctx.rect(-s / 2, -s / 2, s, s); ctx.clip(); ctx.rotate(g.angle);
  for (const y of [-214, 146]) for (let k = -9; k < 9; k++) { ctx.fillStyle = k & 1 ? '#ffffff' : '#2f7de0'; ctx.beginPath(); ctx.moveTo(k * 40, y); ctx.lineTo(k * 40 + 40, y); ctx.lineTo(k * 40 + 24, y + 34); ctx.lineTo(k * 40 - 16, y + 34); ctx.fill(); }
  ctx.save(); ctx.translate(0, -72); ICONS.beacon(ctx, 190); ctx.restore();
  big('RACIJA!', 62, 84, '#ffffff', '#0d2136');
  ctx.font = `700 31px ${BODY_FONT}`; ctx.fillStyle = '#ffd65a'; ctx.fillText('pravac pritvor', 0, 122);
  ctx.restore(); frame();
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {}; c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

// Small rendered pictures of each piece, for the lobby and the player list.
const PREVIEW_TURN = { cylinder: 0.3, gusle: 0.3, octahedron: 0.02, sajkaca: -0.3, opanak: 0.05, truba: 0.1, cevapi: 0.2, box: 0.3 }; // each piece from its best side
const previewCache = new Map();
// Fill the picture with the piece, whatever its height, so it stays readable at 30 pixels
function frameToFit(cam, m) {
  const size = new THREE.Box3().setFromObject(m), mid = size.getCenter(new THREE.Vector3());
  const r = Math.max(0.25, 0.105 + size.getSize(new THREE.Vector3()).y * 0.48);
  cam.position.copy(mid).add(new THREE.Vector3(0.46, 0.42, 0.78).setLength(r / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2))));
  cam.lookAt(mid);
}
let previewKit = null;
export function tokenPreview(kind, color) {
  const key = `${kind}${color}`;
  if (previewCache.has(key)) return previewCache.get(key);
  try {
    if (!previewKit) {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setPixelRatio(1); r.setSize(160, 160);
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; // keeps the player's colour true
      const sc = new THREE.Scene();
      sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
      sc.environmentIntensity = 0.45;
      sc.add(new THREE.HemisphereLight('#ffffff', '#8a90a0', 1.1));
      const sun = new THREE.DirectionalLight('#ffffff', 1.7); sun.position.set(2, 4, 3); sc.add(sun);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
      previewKit = { r, sc, cam };
    }
    const { r, sc, cam } = previewKit;
    const m = buildPiece(kind, color);
    m.rotation.y = PREVIEW_TURN[kind] ?? -0.7;
    sc.add(m);
    frameToFit(cam, m);
    r.render(sc, cam);
    const url = r.domElement.toDataURL('image/png');
    sc.remove(m);
    previewCache.set(key, url);
    return url;
  } catch { return ''; }
}

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

// THE MILITARY: a little olive tank with a Serbian flag
function makeTank() {
  const g = new THREE.Group();
  const olive = new THREE.MeshPhysicalMaterial({ color: '#5d6b3a', roughness: 0.55, clearcoat: 0.4 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2b2b26', roughness: 0.8 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.24), olive); hull.position.y = 0.09;
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.22), olive); front.position.set(0.22, 0.08, 0); front.rotation.z = -0.5;
  for (const z of [-0.13, 0.13]) { const tr = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.07), dark); tr.position.set(0, 0.04, z); g.add(tr); }
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.07, 20), olive); turret.position.set(-0.02, 0.175, 0);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 10), dark); barrel.rotation.z = Math.PI / 2; barrel.position.set(0.14, 0.18, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.2, 6), dark); mast.position.set(-0.08, 0.3, 0.05);
  const flag = new THREE.Group();
  ['#c6363c', '#0c4076', '#ffffff'].forEach((c, k) => {
    const band = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.022), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide }));
    band.position.set(0.05, -k * 0.022, 0); flag.add(band);
  });
  flag.position.set(-0.08, 0.39, 0.05);
  g.add(hull, front, turret, barrel, mast, flag);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.scale.setScalar(1);
  return g;
}

export class BoardScene {
  constructor(container, opts = {}) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 2); // full sharpness on high-resolution screens
    this.renderer.setPixelRatio(this.maxRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // shadows are only redrawn when something moves
    this.shadowFrames = 3;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2.25;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 70;
    // Auto-return: 5 seconds after the player stops moving the camera, it glides back to the board view
    this.autoReturn = true;
    this.userMoved = false; this.touching = false; this.lastTouch = 0; this.homing = null;
    this.controls.addEventListener('start', () => { this.touching = true; this.userMoved = true; this.homing = null; });
    this.controls.addEventListener('end', () => { this.touching = false; this.lastTouch = performance.now(); });

    this.env = buildEnvironment(this.scene, this.renderer, opts.scene);
    this.city = buildCity(this.scene);
    this.decks = buildDecks(this.scene);

    // Board body with a bevelled edge, and the printed top
    const edge = new THREE.Shape();
    const e = H + 0.18, r = 0.12;
    edge.moveTo(-e + r, -e); edge.lineTo(e - r, -e); edge.quadraticCurveTo(e, -e, e, -e + r);
    edge.lineTo(e, e - r); edge.quadraticCurveTo(e, e, e - r, e); edge.lineTo(-e + r, e);
    edge.quadraticCurveTo(-e, e, -e, e - r); edge.lineTo(-e, -e + r); edge.quadraticCurveTo(-e, -e, -e + r, -e);
    const bodyGeo = new THREE.ExtrudeGeometry(edge, { depth: BOARD_Y - 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3 });
    bodyGeo.rotateX(-Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, new THREE.MeshPhysicalMaterial({ color: '#142a3a', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
    body.position.y = 0.01; // top sits just below the printed board (no shadow flicker)
    body.castShadow = body.receiveShadow = true;
    this.scene.add(body);

    this.boardTex = new THREE.CanvasTexture(drawBoardTexture());
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.boardTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.boardTop = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H),
      new THREE.MeshPhysicalMaterial({ map: this.boardTex, roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.5 }));
    this.boardTop.rotation.x = -Math.PI / 2;
    this.boardTop.position.y = BOARD_Y;
    this.boardTop.receiveShadow = true;
    this.scene.add(this.boardTop);

    // Glowing ring under the player whose turn it is
    this.turnRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.32, 48),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.turnRing.rotation.x = -Math.PI / 2;
    this.turnRing.visible = false;
    this.scene.add(this.turnRing);

    this.streets = new Streets(this, tileGeom); // owner frames, mortgages, houses and hotels
    this.tokens = new Map(); // pid -> {mesh, pos, inJail}
    this.highlight = null;
    this.queue = Promise.resolve();
    this.animating = 0;
    this.tweens = [];
    this.hiddenOwner = new Set();     // bought tiles whose owner bar waits for the SOLD stamp
    this.hiddenMortgage = new Map();  // tile → mortgage look to keep until the stamp lands
    this.dying = new Set();           // bankrupt players whose piece still has to topple
    this.shakeUntil = 0; this.shakeAmt = 0;
    this.followEnabled = true;
    // periodic city life (blimp, plane, fireworks, Kula light show); follows the "City life" setting
    this.lifeOn = true;
    this.ambient = [];               // long, shadow-free animations
    this.nextAmbient = performance.now() + 25000 + Math.random() * 20000;
    this.lastAmbient = null; // camera follows moving pieces (Settings → Follow camera)
    this.follow = null;
    this.state = null;
    this.onDice = null; // set by main.js: plays the dice overlay

    this.cinema = createCinema(this);     // opening sweep and quiet scenery shots
    this.daylight = createDaylight(this); // day turns to evening over a game
    this.setupPicking();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.resize();
    this.resetView();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // Space taken by HUD panels, so the board is centred in the free area.
  // Phones in landscape get their own HUD layout (see style.css), and the camera frames the board
  // in whatever space the panels leave free.
  hudInsets() {
    const W = window.innerWidth, H = window.innerHeight;
    const game = document.getElementById('game');
    const el = (id) => document.getElementById(id);
    if (H <= 520 && W > H) {
      // phone in landscape: the board gets the whole height and the width up to the button column;
      // the small money panel and the action pop-up float over the table at the corners
      const pl = el('players');
      return { left: Math.round((pl?.offsetWidth || 100) * 0.35), right: 60, top: 0, bottom: 0 };
    }
    if (W > 860) { // desktop / tablet
      // the right column holds the properties panel and the action pop-up under it
      return { left: 0, right: 340, bottom: 0, top: 0 };
    }
    // phone in portrait: buttons and players along the top, actions at the bottom
    const pl = el('players');
    return { left: 0, right: 0, top: 62 + (pl?.offsetHeight || 110) + 6, bottom: 150 };
  }

  // Free screen area around the board and the camera distance that fits a given width/height there.
  freeArea() {
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight;
    const ins = this.hudInsets();
    return { w, h, ins, freeW: Math.max(160, w - ins.left - ins.right), freeH: Math.max(160, h - ins.top - ins.bottom), fullH: h + ins.top + ins.bottom };
  }
  fitDist(wantW, wantH) {
    const a = this.freeArea();
    const k = a.fullH / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    return k * Math.max(wantW / a.freeW, wantH / a.freeH);
  }

  // Free view: the camera belongs to the player. Nothing moves it (pieces, cards, purchases, scenery
  // shots, the automatic return, panels changing size) until it is switched off again.
  get following() { return this.followEnabled && !this.freeView; }
  setFreeView(on, home = true) {
    if (!!this.freeView === on) return;
    this.freeView = on;
    if (on) {
      const f = this.follow;
      this.cinema.stop();
      clearTimeout(this.refitTimer);
      this.homing = null;
      if (f) { // leave the close-up and hand back the view the player had before it
        f.returning = false; this.follow = null;
        this.controls.enabled = true;
        this.glideTo(f.resetAfter ? this.defaultPose() : f.saved, 600);
      }
    } else {
      this.resize(); // catch up with panels that changed size meanwhile
      if (home && !this.follow) this.glideHome();
    }
  }

  resetView() {
    // During a follow shot, go to the default view once the shot ends.
    if (this.follow) { this.follow.resetAfter = true; return; }
    this.cinema.cancel();
    this.userMoved = false; this.homing = null;
    const { pos, target, dist } = this.defaultPose();
    this.camera.position.copy(pos);
    this.controls.target.copy(target);
    this.controls.update();
    this.scene.fog.near = Math.max(55, dist + 25);
    this.scene.fog.far = this.scene.fog.near + 140;
  }

  defaultPose() {
    const a = this.freeArea();
    const aspect = a.freeW / a.freeH;
    // portrait looks almost straight down; very wide screens (phones in landscape) get a lower, more tilted view
    const dir = (aspect < 1 ? new THREE.Vector3(0, 0.95, 0.3) : aspect < 1.25 ? new THREE.Vector3(0, 0.9, 0.45) : aspect < 1.8 ? new THREE.Vector3(0, 0.8, 0.6) : new THREE.Vector3(0, 0.74, 0.67)).normalize();
    // the board (13.4 units with a little margin) must fit both the free width and, seen at this tilt, the free height
    const dist = this.fitBoard(dir, 0.3);
    return { pos: dir.multiplyScalar(dist).add(new THREE.Vector3(0, 0, 0.3)), target: new THREE.Vector3(0, 0, 0.3), dist };
  }

  // Closest camera distance (along `dir`, aimed at the board centre) at which all four corners of the
  // board, rim included, project inside the free screen area. Perspective is accounted for exactly.
  fitBoard(dir, tz = 0) {
    const a = this.freeArea();
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const limX = tanHalf * a.freeW / a.fullH * 0.97, limY = tanHalf * a.freeH / a.fullH * 0.97;
    const R = H + 0.3, target = new THREE.Vector3(0, 0, tz);
    const corners = [[-R, -R], [R, -R], [-R, R], [R, R]].map(([x, z]) => new THREE.Vector3(x, BOARD_Y, z));
    const cam = new THREE.PerspectiveCamera(), v = new THREE.Vector3();
    const fits = (d) => {
      cam.position.copy(dir).multiplyScalar(d).add(target); cam.lookAt(target); cam.updateMatrixWorld();
      const inv = cam.matrixWorldInverse;
      return corners.every((c) => { v.copy(c).applyMatrix4(inv); const z = -v.z; return z > 0.5 && Math.abs(v.x) / z <= limX && Math.abs(v.y) / z <= limY; });
    };
    let lo = 8, hi = 200;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    return hi;
  }

  // ---------- follow camera ----------
  // When a piece moves, the camera glides in close and follows it; afterwards it glides back
  // to exactly where the player had left the free camera.
  // A short camera shot on a tile, for moments without a moving piece (buying, bankruptcy)
  shotAt(pos) {
    const o = new THREE.Object3D(); o.position.copy(pos);
    this.beginFollow(null, o);
  }

  beginFollow(pid, obj = null) {
    const tk = obj ? { mesh: obj } : this.tokens.get(pid);
    if (!tk || !this.following) return;
    if (this.follow) {
      const f = this.follow;
      f.mesh = tk.mesh; f.seq++; f.shot = null;
      if (f.returning) { f.returning = false; f.pos.copy(this.camera.position); f.target.copy(this.controls.target); }
      return;
    }
    const saved = this.cinema.handOver() || { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    // keep the direction the player was looking from, but come in lower and closer
    const look = saved.pos.clone().sub(saved.target);
    const azimuth = Math.atan2(look.x, look.z);
    const fa = this.freeArea();
    const narrow = fa.freeW / fa.freeH < 1;
    this.follow = {
      mesh: tk.mesh, saved, azimuth,
      dist: narrow ? 11 : 8.5, polar: THREE.MathUtils.degToRad(narrow ? 36 : 48),
      target: this.controls.target.clone(), pos: this.camera.position.clone(), resetAfter: false, seq: 0, returning: false,
    };
    this.controls.enabled = false;
  }

  async endFollow() {
    const f = this.follow;
    if (!f) return;
    const seq = f.seq;
    await new Promise((r) => setTimeout(r, 450)); // hold on the landing for a moment
    if (this.follow !== f || f.seq !== seq || this.animating) return; // another move started
    f.returning = true;
    const back = f.resetAfter ? this.defaultPose() : f.saved;
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    await this.tween(900, (t) => {
      if (!f.returning) return; // a new move started: keep following instead
      const k = ease(t);
      this.camera.position.lerpVectors(p0, back.pos, k);
      this.controls.target.lerpVectors(t0, back.target, k);
      this.camera.lookAt(this.controls.target);
    });
    if (!f.returning) return;
    this.follow = null;
    // forget any drag momentum left over from before the shot
    this.controls._sphericalDelta?.set(0, 0, 0);
    this.controls._panOffset?.set(0, 0, 0);
    if (this.controls._scale !== undefined) this.controls._scale = 1;
    this.controls.enabled = true;
    this.controls.update();
  }

  // Glide back to the default board view (after the player has looked around)
  glideHome() {
    if (this.cinema.active) { this.cinema.refit(); return; }
    const home = this.defaultPose();
    this.userMoved = false;
    if (this.camera.position.distanceTo(home.pos) < 0.2 && this.controls.target.distanceTo(home.target) < 0.2) return;
    this.glideTo(home, 1400);
  }
  glideTo(home, ms) {
    const job = (this.homing = {});
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    this.controls._sphericalDelta?.set(0, 0, 0);
    this.controls._panOffset?.set(0, 0, 0);
    if (this.controls._scale !== undefined) this.controls._scale = 1;
    this.tween(ms, (t) => {
      if (this.homing !== job || this.follow) return; // the player grabbed the camera again, or a move started
      const k = ease(t);
      this.camera.position.lerpVectors(p0, home.pos, k);
      this.controls.target.lerpVectors(t0, home.target, k);
    }).then(() => { if (this.homing === job) this.homing = null; });
  }

  focusOn(points) { if (this.follow) this.follow.focus = points; }
  shake(amount = 0.06, ms = 200) { this.shakeAmt = amount; this.shakeUntil = performance.now() + ms; }
  revealOwner(i) {
    if (!this.hiddenOwner.delete(i)) return;
    this.syncOwnership(this.state, true);
    this.streets.showOwner(i);
  }
  revealMortgage(i) {
    if (!this.hiddenMortgage.delete(i)) return;
    this.syncOwnership(this.state, true);
    this.streets.showMortgage(i);
  }
  setNight(k) { this.streets.setNight(k); } // 0 = day … 1 = night: windows, hotel signs, owner bars

  updateFollow(dt) {
    const f = this.follow;
    if (!f || f.returning) return;
    const m = f.mesh.getWorldPosition(new THREE.Vector3());
    const sh = f.shot; // a framed shot (the drawn card) overrides distance and angle
    let want = new THREE.Vector3(m.x, sh?.exact ? m.y : BOARD_Y + 0.25, m.z), dist = sh?.dist ?? f.dist;
    // on tall, narrow screens aim a little inwards so the view shows board rather than empty table
    if (!sh) { const fa = this.freeArea(); if (fa.freeW / fa.freeH < 1) want.lerp(new THREE.Vector3(0, want.y, 0), 0.38); }
    if (f.focus?.length) {
      // frame several things at once (payer and owner during rent)
      const pts = f.focus.map((fn) => fn());
      const box = new THREE.Box3().setFromPoints(pts);
      want = box.getCenter(new THREE.Vector3()).setY(BOARD_Y + 0.25);
      const size = box.getSize(new THREE.Vector3());
      dist = Math.max(f.dist, Math.hypot(size.x, size.z) * 1.05 + 4.5, this.fitDist(size.x + 3.5, size.z * 0.8 + 3));
    }
    // on narrow or short screens pull back far enough that the piece and its neighbours stay in view
    dist = Math.max(dist, sh ? this.fitDist(4.4, 3.4) : this.fitDist(5.6, 4.2));
    const k = 1 - Math.exp(-dt * 4.5); // smooth, frame-rate independent
    f.target.lerp(want, k);
    f.curDist = (f.curDist ?? f.dist) + (dist - (f.curDist ?? f.dist)) * k;
    if (sh) { f.curPolar = (f.curPolar ?? f.polar) + (sh.polar - (f.curPolar ?? f.polar)) * k; f.curAz = (f.curAz ?? f.azimuth) + Math.atan2(Math.sin(sh.azimuth - (f.curAz ?? f.azimuth)), Math.cos(sh.azimuth - (f.curAz ?? f.azimuth))) * k; }
    else { f.curPolar = (f.curPolar ?? f.polar) + (f.polar - (f.curPolar ?? f.polar)) * k; f.curAz = (f.curAz ?? f.azimuth) + Math.atan2(Math.sin(f.azimuth - (f.curAz ?? f.azimuth)), Math.cos(f.azimuth - (f.curAz ?? f.azimuth))) * k; }
    const off = new THREE.Vector3().setFromSphericalCoords(f.curDist, f.curPolar, f.curAz);
    f.pos.lerp(want.clone().add(off), k);
    this.camera.position.copy(f.pos);
    if (performance.now() < this.shakeUntil) {
      const a = this.shakeAmt;
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a));
    }
    this.controls.target.copy(f.target);
    this.camera.lookAt(f.target);
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    const same = this.lastSize === `${w}x${h}`;
    const ins = this.freeView && same && this.lastIns ? this.lastIns : this.hudInsets(); // in free view the picture never shifts
    this.lastIns = ins; this.lastSize = `${w}x${h}`;
    const fw = w + ins.left + ins.right, fh = h + ins.bottom + ins.top;
    this.camera.aspect = fw / fh;
    this.camera.setViewOffset(fw, fh, ins.right, ins.bottom, w, h);
    this.camera.updateProjectionMatrix();
    // The screen changed shape (phone rotated, window resized, a panel folded away): refit the board.
    const key = `${w}x${h}:${ins.left},${ins.right},${ins.top},${ins.bottom}`;
    if (this.layoutKey && key !== this.layoutKey && !this.follow && !this.freeView) {
      clearTimeout(this.refitTimer);
      this.refitTimer = setTimeout(() => { if (!this.follow && !this.freeView) this.glideHome(); }, 120);
    }
    this.layoutKey = key;
  }

  // Redraw the printed board (used once web fonts have loaded).
  redrawBoard() {
    this.boardTex.image = drawBoardTexture();
    this.boardTex.needsUpdate = true;
    this.streets.redraw();
  }

  frame() {
    const now = performance.now();
    const dt = this.clock.getDelta();
    // While the dice overlay covers the screen, skip drawing the board.
    if (window.__diceOverlayActive) return;
    this.adaptQuality(dt);
    this.city.update(Math.min(0.1, dt));
    this.env.update?.(Math.min(0.1, dt));
    this.ambient = this.ambient.filter((tw) => {
      const t = Math.min(1, (now - tw.start) / tw.dur);
      tw.fn(t);
      if (t >= 1) { tw.done(); return false; }
      return true;
    });
    // the scene around the table has its own little events (a cat, a skier, a jackpot…)
    if (this.lifeOn && this.env?.event && now > (this.nextSceneLife ??= now + 9000)) {
      if (!this.cardsUp && !this.follow && this.state?.status === 'playing') { this.env.event(); this.nextSceneLife = now + 20000 + Math.random() * 20000; }
      else this.nextSceneLife = now + 3000;
    }
    if (this.lifeOn && now > this.nextAmbient) {
      // only when nothing else is going on
      if (!this.animating && !this.follow && !this.cardsUp && this.state?.status === 'playing') {
        this.nextAmbient = now + 45000 + Math.random() * 40000;
        this.ambientEvent();
      } else this.nextAmbient = now + 4000;
    }
    this.tweens = this.tweens.filter((tw) => {
      const t = Math.min(1, (now - tw.start) / tw.dur);
      tw.fn(t);
      if (t >= 1) { tw.done(); return false; }
      return true;
    });
    // the current player's token floats gently above a glowing ring
    const cur = this.state?.status === 'playing' ? this.state.turn?.playerId : null;
    const tk = cur && this.tokens.get(cur);
    this.turnRing.visible = !!tk;
    if (tk) {
      const p = this.state.players.find((x) => x.id === cur);
      this.turnRing.material.color.set(p?.color || '#fff');
      this.turnRing.position.set(tk.mesh.position.x, BOARD_Y + 0.005, tk.mesh.position.z);
      const s = 1 + Math.sin(now / 300) * 0.12;
      this.turnRing.scale.set(s, s, s);
      this.turnRing.material.opacity = 0.55 + Math.sin(now / 300) * 0.25;
    }
    for (const [pid, t] of this.tokens) {
      idle(t.mesh, now / 1000, pid === cur && !this.animating);
    }
    this.streets.tick(now);
    if (this.autoReturn && !this.freeView && this.userMoved && !this.touching && !this.follow && !this.homing &&
        now - this.lastTouch > 5000 * (window.__animScale || 1)) this.glideHome();
    this.daylight.update(Math.min(0.1, dt));
    const filming = this.cinema.update(Math.min(0.1, dt), now);
    if (this.follow) this.updateFollow(Math.min(0.1, dt));
    else if (!filming) this.controls.update();
    if (this.tweens.length || this.shadowFrames > 0) {
      this.renderer.shadowMap.needsUpdate = true;
      if (this.shadowFrames > 0) this.shadowFrames--;
    }
    // Depth precision: the river, shores and paving are millimetres apart, so when the camera pulls far
    // back (phones in portrait) a tiny near plane makes them flicker. Move the near plane out with distance.
    const near = Math.min(3, Math.max(0.2, this.camera.position.distanceTo(this.controls.target) * 0.07));
    if (Math.abs(near - this.camera.near) > this.camera.near * 0.05) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    if (this.cardsUp > 0) this.renderWithCardOnTop();
    else this.renderer.render(this.scene, this.camera);
  }

  // Only on genuinely slow devices: if frames stay well below 30 per second for several seconds,
  // render slightly fewer pixels. Never below the screen's own resolution (1×), so it never looks blurry.
  adaptQuality(dt) {
    this.started ??= performance.now();
    if (performance.now() - this.started < 5000) return; // ignore loading hiccups
    if (dt > 0.25) return; // tab was hidden or paused
    this.fpsSamples = (this.fpsSamples || []);
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length < 120) return;
    const sorted = [...this.fpsSamples].sort((x, y) => x - y);
    const median = sorted[sorted.length >> 1];
    this.fpsSamples = [];
    const r = this.renderer.getPixelRatio();
    let next = r;
    if (median > 1 / 28) this.slow = (this.slow || 0) + 1; else this.slow = 0;
    if (this.slow >= 2 && r > 1) { next = Math.max(1, r - 0.5); this.slow = 0; }
    else if (median < 1 / 50 && r < this.maxRatio) next = Math.min(this.maxRatio, r + 0.5);
    if (next !== r) { this.renderer.setPixelRatio(next); this.resize(); }
  }

  // Settings › Graphics: 'high' (sharpest, soft detailed shadows), 'balanced', or 'low' (no shadows, 1× pixels).
  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.maxRatio = q === 'low' ? 1 : q === 'balanced' ? Math.min(dpr, 1.25) : Math.min(dpr, 2);
    this.renderer.setPixelRatio(this.maxRatio);
    const shadows = q !== 'low';
    const sun = this.env?.sun;
    if (sun) {
      const size = q === 'high' ? 4096 : 2048;
      if (sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        sun.shadow.map?.dispose(); sun.shadow.map = null;
      }
    }
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => { const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.needsUpdate = true; }); });
    }
    this.fpsSamples = []; this.slow = 0;
    this.resize();
    this.dirtyShadows(3);
  }

  // Ask for the shadows to be redrawn on the next few frames.
  dirtyShadows(frames = 2) { this.shadowFrames = Math.max(this.shadowFrames, frames); }

  // Like tween(), but for long background animations that don't need shadows redrawn every frame
  ambientTween(dur, fn) {
    dur *= window.__animScale || 1;
    return new Promise((done) => this.ambient.push({ start: performance.now(), dur, fn, done }));
  }

  ambientEvent(kind) {
    const events = {
      blimp: FX.blimp, plane: FX.plane, fireworks: FX.skyFireworks, kula: FX.kulaShow,
      drones: FX.droneShow, helicopter: FX.helicopter, bannerPlane: FX.bannerPlane, airShow: FX.airShow,
      balloons: FX.balloonFestival, shower: FX.shower,
    };
    const kinds = Object.keys(events);
    if (!kind) {
      // never repeat one of the last three
      this.recentAmbient ||= [];
      do kind = kinds[Math.floor(Math.random() * kinds.length)]; while (this.recentAmbient.includes(kind));
      this.recentAmbient = [...this.recentAmbient, kind].slice(-3);
    }
    this.lastAmbient = kind;
    return events[kind](this);
  }

  tween(dur, fn) {
    dur *= animScale(); // game speed (and slow motion for testing)
    return new Promise((done) => this.tweens.push({ start: performance.now(), dur, fn, done }));
  }

  // ---------- picking ----------
  setupPicking() {
    const ray = new THREE.Raycaster(), v = new THREE.Vector2();
    let down = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (this.cinema.active) return; // that tap ended a camera shot
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const r = el.getBoundingClientRect();
      v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(v, this.camera);
      const hit = ray.intersectObject(this.boardTop)[0];
      if (!hit) return;
      const i = tileAt(hit.point.x, hit.point.z);
      if (i >= 0) this.onTileClick?.(i);
    });
  }

  flashTile(i) {
    const g = tileGeom(i);
    if (!this.highlight) {
      this.highlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color: '#fff7c2', transparent: true, opacity: 0, depthWrite: false }));
      this.highlight.rotation.x = -Math.PI / 2;
      this.scene.add(this.highlight);
    }
    const h = this.highlight;
    h.position.set(g.x, BOARD_Y + 0.004, g.z);
    h.scale.set(g.sx, g.sz, 1);
    this.tween(1000, (t) => { h.material.opacity = 0.5 * Math.sin(t * Math.PI); });
  }

  // ---------- positions ----------
  tokenSpot(state, pid, tile, inJail) {
    const players = state.players.filter((p) => !p.bankrupt);
    const others = players.filter((p) => p.pos === tile && !!p.inJail === !!inJail);
    let slot = others.findIndex((p) => p.id === pid);
    if (slot < 0) slot = others.length;
    const g = tileGeom(tile);
    const n = Math.max(others.length, 1);
    if (tile === JAIL_INDEX) {
      const s = C;
      if (inJail) {
        const cx = g.x + g.inward[0] * s * 0.19, cz = g.z + g.inward[1] * s * 0.19;
        const a = (slot / n) * Math.PI * 2;
        const r = n > 1 ? 0.22 : 0;
        return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      }
      const spots = [[-0.6, 0.62], [-0.15, 0.62], [0.3, 0.62], [-0.6, 0.15], [-0.6, -0.3], [0.6, 0.62]];
      const [dx, dz] = spots[slot % spots.length];
      return [g.x + dx * g.inward[0], g.z - dz * g.inward[1]];
    }
    const grid = [[-0.22, -0.16], [0.22, -0.16], [-0.22, 0.26], [0.22, 0.26], [0, 0.05], [0, 0.48]];
    const [a, b] = grid[slot % grid.length];
    const scale = g.corner ? 1.5 : 1;
    // a = along the edge, b = towards the outside of the board
    return [g.x + (g.along[0] * a - g.inward[0] * b) * scale, g.z + (g.along[1] * a - g.inward[1] * b) * scale];
  }

  // ---------- state sync ----------
  update(state, events = []) {
    const prev = this.state;
    this.state = state;
    this.daylight.setState(state);
    if (prev) {
      for (const e of events) {
        if (e.type === 'buy') this.hiddenOwner.add(e.tile);
        if (e.type === 'mortgage' && !this.hiddenMortgage.has(e.tile)) this.hiddenMortgage.set(e.tile, !e.on);
        if (e.type === 'bankrupt') this.dying.add(e.pid);
      }
    }
    this.syncOwnership(state, !!prev);
    this.syncMilitary(state, events);
    this.dirtyShadows();
    for (const p of state.players) {
      let tk = this.tokens.get(p.id);
      if (p.bankrupt) {
        if (tk && !this.dying.has(p.id)) { this.scene.remove(tk.mesh); this.tokens.delete(p.id); }
        continue;
      }
      if (!tk) {
        const mesh = buildPiece(p.token, p.color);
        tk = { mesh, pos: p.pos, inJail: p.inJail };
        const [x, z] = this.tokenSpot(state, p.id, p.pos, p.inJail);
        mesh.position.set(x, BOARD_Y, z);
        mesh.rotation.y = headingAt(p.pos);
        this.scene.add(mesh);
        this.tokens.set(p.id, tk);
      }
    }
    const evs = this.planEvents(prev ? events : events.filter((e) => e.type === 'dice' || e.type === 'move'));
    this.queue = this.queue.then(async () => {
      this.animating++;
      try {
        for (const e of evs) await this.playEvent(e);
      } catch (err) { console.error(err); } finally {
        this.animating--;
        // whatever happened, never leave anything hidden
        if (!this.animating) {
          for (const i of [...this.hiddenOwner]) this.revealOwner(i);
          for (const i of [...this.hiddenMortgage.keys()]) this.revealMortgage(i);
          for (const pid of [...this.dying]) this.removeToken(pid);
        }
      }
      if (this.follow && !this.animating) this.endFollow();
      if (!this.animating) this.settleTokens(this.state);
    });
    if (!prev) this.settleTokens(state);
    return this.queue;
  }

  // Pair events that belong together: START salary rides along with the move that passes START,
  // and a purchase payment plays inside the SOLD animation.
  planEvents(events) {
    const out = [];
    events.forEach((e, k) => {
      if (e.type === 'money' && e.reason === 'start') {
        const mv = events.slice(k + 1).find((x) => x.type === 'move' && x.pid === e.to);
        if (mv) { (mv.salary ||= []).push(e); return; }
      }
      if (e.type === 'money' && e.reason === 'buy') {
        const b = events.find((x) => x.type === 'buy' && x.tile === e.tile);
        if (b) { b.pay = e; return; }
      }
      if (['dice', 'move', 'money', 'buy', 'unsold', 'mortgage', 'bankrupt', 'build', 'law', 'proposal', 'card', 'military'].includes(e.type)) out.push(e);
    });
    return out;
  }

  async playEvent(e) {
    switch (e.type) {
      case 'dice': return this.onDice?.(e);
      case 'move': this.beginFollow(e.pid); return this.moveToken(e);
      case 'buy': if (!this.follow) { const g = tileGeom(e.tile); this.shotAt(new THREE.Vector3(g.x, BOARD_Y, g.z)); } return e.auction ? FX.auctionSold(this, e, e.pay) : FX.bought(this, e, e.pay);
      case 'unsold': if (!this.follow) { const g = tileGeom(e.tile); this.shotAt(new THREE.Vector3(g.x, BOARD_Y, g.z)); } return FX.unsold(this, e);
      case 'mortgage': return FX.mortgaged(this, e);
      case 'proposal': sfx.gavel(1); return null;
      case 'military': return this.moveMilitary(e);
      case 'card': this.onCard?.(e); sfx.card(); return this.flipCard(e.deck, e.text);
      case 'law': return FX.lawResult(this, e);
      case 'build':
        // a new hotel is a big deal: fireworks over the city in the builder's colour
        if (e.houses === 5 && !e.sold) FX.cheer(this, e.pid);
        if (e.houses === 5 && !e.sold) FX.celebrate(this, this.state.players.find((p) => p.id === e.pid)?.color || '#f2c14e', { rockets: 3 });
        return null;
      case 'bankrupt': if (!this.follow) this.shotAt(FX.spotOf(this, e.pid, 0)); await FX.bankrupt(this, e); this.removeToken(e.pid); return;
      case 'money':
        if (e.reason === 'rent') return FX.rent(this, e);
        if (e.reason === 'jackpot') return FX.jackpot(this, e);
        if (e.reason === 'start') return FX.salary(this, e);
        if (['tax', 'bail'].includes(e.reason) || (e.reason === 'card' && (e.to === 'bank' || e.to === 'pot'))) return FX.tax(this, e);
        // small sums from the bank (basic income, bonuses) and loans play along with whatever comes next
        if (e.from === 'bank' && ['law', 'sell', 'mortgage'].includes(e.reason) || e.reason === 'build') { FX.payment(this, e); return null; }
        return FX.payment(this, e);
      default: return null;
    }
  }

  // The winner gets a grand fireworks finale over the city
  celebrateWinner(color) {
    FX.celebrate(this, color, { rockets: 12 });
    setTimeout(() => this.city?.kulaFlash?.(color, 6), 3500);
  }

  // ---------- THE MILITARY (Room and Board Act) ----------
  militarySpot(i) {
    const g = tileGeom(i);
    return new THREE.Vector3(g.x + g.inward[0] * 0.3, BOARD_Y, g.z + g.inward[1] * 0.3);
  }
  syncMilitary(state, events) {
    const m = state.military;
    if (!m && this.tank) { this.scene.remove(this.tank); this.tank = null; return; }
    if (m && !this.tank) {
      this.tank = makeTank();
      // a tank that is about to drive in starts where the event says it came from
      const ev = events.find((e) => e.type === 'military');
      const at = ev ? ev.from : m.pos;
      this.tank.position.copy(this.militarySpot(at));
      this.tank.rotation.y = headingAt(at);
      this.tank.scale.setScalar(0.01);
      this.scene.add(this.tank);
      this.tween(500, (t) => this.tank?.scale.setScalar(Math.max(0.01, t < 0.7 ? t / 0.7 * 1.15 : 1.15 - (t - 0.7) / 0.3 * 0.15)));
    }
  }
  async moveMilitary(e) {
    const tank = this.tank; if (!tank) return;
    for (let s = 1; s <= e.die; s++) {
      const i = (e.from + s) % BOARD_SIZE;
      const a = tank.position.clone(), b = this.militarySpot(i), r0 = tank.rotation.y, r1 = Math.atan2(-(b.z - a.z), b.x - a.x);
      await this.tween(240, (t) => {
        const k = ease(t);
        tank.position.lerpVectors(a, b, k);
        tank.position.y = BOARD_Y + Math.abs(Math.sin(t * Math.PI * 2)) * 0.02; // rumbling
        tank.rotation.y = angleLerp(r0, r1, Math.min(1, t * 3));
      });
      sfx.step();
    }
    const r0 = tank.rotation.y, r1 = headingAt(e.to);
    await this.tween(200, (t) => { tank.rotation.y = angleLerp(r0, r1, ease(t)); });
    FX.floatText(this, this.militarySpot(e.to).setY(BOARD_Y + 0.8), `🪖 THE MILITARY · ${e.die}`, '#c9d48a', { size: 0.32, rise: 0.5, dur: 1600 });
  }

  removeToken(pid) {
    this.dying.delete(pid);
    const tk = this.tokens.get(pid);
    if (tk && this.state.players.find((p) => p.id === pid)?.bankrupt) { this.scene.remove(tk.mesh); this.tokens.delete(pid); }
  }

  settleTokens(state) {
    for (const p of state.players) {
      const tk = this.tokens.get(p.id);
      if (!tk) continue;
      tk.pos = p.pos; tk.inJail = p.inJail;
      const [x, z] = this.tokenSpot(state, p.id, p.pos, p.inJail);
      const from = tk.mesh.position.clone(), r0 = tk.mesh.rotation.y, r1 = headingAt(p.pos);
      if (Math.hypot(from.x - x, from.z - z) < 0.01 && Math.abs(r0 - r1) < 0.01) continue;
      this.tween(300, (t) => {
        tk.mesh.position.set(from.x + (x - from.x) * ease(t), BOARD_Y, from.z + (z - from.z) * ease(t));
        tk.mesh.rotation.y = angleLerp(r0, r1, ease(t));
      });
    }
  }

  async moveToken(e) {
    const tk = this.tokens.get(e.pid);
    if (!tk) return;
    const st = this.state;
    const hop = async (tile, dur, height, inJail = false, spin = 0, face = null) => {
      const [x, z] = this.tokenSpot(st, e.pid, tile, inJail);
      const from = tk.mesh.position.clone();
      const r0 = tk.mesh.rotation.y;
      const r1 = face ?? (Math.hypot(x - from.x, z - from.z) > 0.01 ? Math.atan2(-(z - from.z), x - from.x) : r0);
      await this.tween(dur, (t) => {
        const k = ease(t);
        tk.mesh.position.set(from.x + (x - from.x) * k, BOARD_Y + Math.sin(t * Math.PI) * height, from.z + (z - from.z) * k);
        tk.mesh.rotation.y = angleLerp(r0, r1, Math.min(1, t * 3)) + spin * k;
      });
      tk.mesh.rotation.y = r1;
    };
    if (e.mode === 'jump') {
      const toJail = e.to === JAIL_INDEX;
      // going to jail: frame the jail corner and the city together, so the police in the diorama are in shot
      if (toJail && this.follow) {
        const jg = tileGeom(JAIL_INDEX);
        this.follow.focus = [() => new THREE.Vector3(jg.x, BOARD_Y, jg.z), () => new THREE.Vector3(0.4, BOARD_Y, 0.4)];
      }
      const lights = toJail ? FX.toJail(this) : null;
      await hop(e.to, 800, 2.4, toJail, Math.PI * 2, headingAt(e.to));
      if (toJail) FX.flinch(this, e.pid); // rattles the bars
      if (lights) await Promise.race([lights, sleep(2600 * animScale())]); // stay for the police lights
      if (toJail && this.follow) this.follow.focus = null;
    } else {
      const dir = e.mode === 'back' ? -1 : 1;
      let i = e.from;
      const steps = dir > 0 ? (e.to - e.from + BOARD_SIZE) % BOARD_SIZE : (e.from - e.to + BOARD_SIZE) % BOARD_SIZE;
      const dur = steps > 12 ? 110 : 155;
      for (let s = 0; s < steps; s++) {
        i = (i + dir + BOARD_SIZE) % BOARD_SIZE;
        await hop(i, dur, 0.32);
        sfx.step();
        if (i === 0 && e.salary?.length) { for (const m of e.salary.splice(0)) FX.salary(this, m); }
      }
      // land facing along the road (forward, even after "go back 3")
      const r0 = tk.mesh.rotation.y, r1 = headingAt(e.to);
      await this.tween(200, (t) => { tk.mesh.rotation.y = angleLerp(r0, r1, ease(t)); });
    }
    tk.pos = e.to;
    this.flashTile(e.to);
    this.onLand?.(e);
    if (e.salary?.length) for (const m of e.salary.splice(0)) await FX.salary(this, m);
  }

  // Lift the top card of a deck, fly it above the city facing the players, then put it back.
  // While a Promaja / Komšiluk card is shown it is drawn in a second pass on top of everything,
  // so the 3D city, the blimp, clouds, drones or a piece can never hide it.
  renderWithCardOnTop() {
    const r = this.renderer, cam = this.camera, CARD = 1;
    if (!this.overlayLights) {
      this.overlayLights = [];
      this.scene.traverse((o) => { if (o.isLight) { o.layers.enable(CARD); this.overlayLights.push(o); } });
    }
    cam.layers.set(0);
    r.render(this.scene, cam);
    const bg = this.scene.background, auto = r.autoClear;
    this.scene.background = null; r.autoClear = false;
    r.clearDepth();
    cam.layers.set(CARD);
    r.render(this.scene, cam);
    cam.layers.set(0);
    this.scene.background = bg; r.autoClear = auto;
  }

  async flipCard(kind, text = '') {
    const deck = this.decks?.[kind];
    if (!deck) return;
    // a second card from the same deck waits for the first one to go back, instead of being skipped
    for (let i = 0; deck.busy && i < 100; i++) await sleep(100);
    deck.busy = true;
    deck.front.map?.dispose();
    deck.front.map = cardFront(kind, tr(text));
    deck.front.needsUpdate = true;
    const c = deck.card;
    const home = c.position.clone();
    this.cardsUp = (this.cardsUp || 0) + 1;
    c.traverse((o) => o.layers.set(1)); // drawn on top while it's up
    const target = deck.group.worldToLocal(new THREE.Vector3(kind === 'chance' ? -1.2 : 1.2, 3.2, -0.6));
    const face = -(Math.PI - 0.75);
    // the camera glides over and frames the card while it's shown, then goes back to the player's view
    let shot = false;
    if (this.following) {
      this.beginFollow(null, c);
      if (this.follow?.mesh === c) { this.follow.shot = { dist: 6.1, polar: 0.72, azimuth: deck.group.rotation.y, exact: true }; shot = true; }
    }
    const go = (from, to, r0, r1, s0, s1) => (t) => {
      const k = ease(t);
      c.position.lerpVectors(from, to, k);
      c.position.y += Math.sin(t * Math.PI) * 0.8;
      c.rotation.x = r0 + (r1 - r0) * k;
      c.scale.setScalar(s0 + (s1 - s0) * k);
    };
    await this.tween(700, go(home, target, 0, face, 1, 1.7));
    await sleep((shot ? 3000 : 2400) * animScale('read'));
    if (shot && this.follow?.mesh === c) { this.follow.shot = null; if (!this.animating) this.endFollow(); }
    await this.tween(600, go(target, home, face, 0, 1.7, 1));
    c.position.copy(home);
    c.traverse((o) => o.layers.set(0));
    this.cardsUp = Math.max(0, this.cardsUp - 1);
    deck.busy = false;
  }

  // ---------- ownership, mortgages, buildings ----------
  syncOwnership(state, animate = false) { this.streets.sync(state, animate); }

  buildingSpot(i) {
    const g = tileGeom(i), bandDepth = C * 0.23;
    return new THREE.Vector3(g.x + g.inward[0] * (C / 2 - bandDepth / 2), BOARD_Y, g.z + g.inward[1] * (C / 2 - bandDepth / 2));
  }
}
