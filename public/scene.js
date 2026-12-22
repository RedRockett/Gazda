// 3D board, tokens, buildings and card animation (Three.js).
// Dice rolls are shown separately in a full-screen overlay (dice.js).
import * as THREE from 'three';
import { isCyrillic, translit } from './i18n.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TILES, GROUPS, JAIL_INDEX } from '/shared/board.js';
import { BOARD_Y, CITY_HALF, buildCity, buildEnvironment, buildDecks, cardFront } from './world.js';
import { ICONS, roundRect, wrapText, poly } from './icons.js';
import * as FX from './fx.js';
import { sfx } from './sfx.js';

// Board geometry (world units). Corners are 1.6 wide, normal tiles 1.0.
const W = 1, C = 1.6, H = (2 * C + 9 * W) / 2; // half board size = 6.1
const TEX = 3072; // board texture layout size (drawing coordinates)
// Real texture size: sharper on desktops, lighter on phones.
const TEX_REAL = typeof window !== 'undefined' && Math.max(window.screen?.width || 0, window.innerWidth) * (window.devicePixelRatio || 1) > 1400 ? 4096 : 3072;
const U = TEX / (2 * H); // pixels per world unit
const NAME_FONT = '"Oswald", "Arial Narrow", Arial, sans-serif';
const BODY_FONT = '"Inter", Arial, sans-serif';
const INK = '#20302a';
const LINE = '#2d5a3d';

// Centre, size and orientation of every tile. Play goes clockwise:
// START (bottom right) → left along the bottom → up the left side → along the top → down the right side.
export function tileGeom(i) {
  const corner = { 0: [H - C / 2, H - C / 2], 10: [-H + C / 2, H - C / 2], 20: [-H + C / 2, -H + C / 2], 30: [H - C / 2, -H + C / 2] };
  if (corner[i]) {
    const [x, z] = corner[i];
    return { x, z, sx: C, sz: C, corner: true, inward: [-Math.sign(x), -Math.sign(z)], along: [1, 0], angle: { 0: -Math.PI / 4, 10: Math.PI / 4, 20: (3 * Math.PI) / 4, 30: (-3 * Math.PI) / 4 }[i] };
  }
  const side = Math.floor(i / 10), k = i % 10;
  const off = C + (k - 0.5) * W;
  switch (side) {
    case 0: return { x: H - off, z: H - C / 2, sx: W, sz: C, inward: [0, -1], along: [1, 0], angle: 0 };
    case 1: return { x: -H + C / 2, z: H - off, sx: C, sz: W, inward: [1, 0], along: [0, 1], angle: Math.PI / 2 };
    case 2: return { x: -H + off, z: -H + C / 2, sx: W, sz: C, inward: [0, 1], along: [1, 0], angle: Math.PI };
    default: return { x: H - C / 2, z: -H + off, sx: C, sz: W, inward: [-1, 0], along: [0, 1], angle: -Math.PI / 2 };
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
  const a = tileGeom(i), b = tileGeom((i + 1) % 40);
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
  g.addColorStop(0, '#dcefd3'); g.addColorStop(1, '#cde5c2');
  ctx.fillStyle = g; ctx.fillRect(0, 0, TEX, TEX);
  for (let i = 0; i < 60000; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,70,40,0.05)';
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
      ctx.fillStyle = '#7a1d22'; ctx.fillText('GAZDA', 5, 7);
      ctx.fillStyle = '#c6363c'; ctx.fillText('GAZDA', 0, 0);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    } else {
      ctx.font = `500 46px ${NAME_FONT}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '12px';
      ctx.fillStyle = '#4f6e5b'; ctx.fillText('KUPI · GRADI · NAPLATI', 0, 0);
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
const SPLIT = { PETROVARADIN: 'PETRO- VARADIN', ELEKTROPRIVREDA: 'ELEKTRO- PRIVREDA' };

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
  ctx.strokeStyle = LINE; ctx.lineWidth = 5;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  // the name fills the space between `top` and `bottom`; the price sits along the outer edge
  const name = (top, bottom, max) => fitText(ctx, SPLIT[t.name.toUpperCase()] || t.name.toUpperCase(), { y: (top + bottom) / 2, maxW: w - 32, maxH: bottom - top, max });
  const price = (txt) => { ctx.fillStyle = INK; fitText(ctx, txt, { y: h / 2 - 38, maxW: w - 40, maxH: 60, max: 44, font: BODY_FONT, squeeze: 1 }); };

  switch (t.type) {
    case 'property': {
      const band = h * 0.23, col = GROUPS[t.group].color;
      const bg = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 + band);
      bg.addColorStop(0, col); bg.addColorStop(1, shade(col, -0.18));
      ctx.fillStyle = bg; ctx.fillRect(-w / 2, -h / 2, w, band);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-w / 2, -h / 2, w, 6);
      ctx.strokeRect(-w / 2, -h / 2, w, band);
      ctx.fillStyle = INK;
      name(-h / 2 + band + 12, h / 2 - 76, 58);
      price(`${t.price} din`);
      break;
    }
    case 'station':
      name(-h / 2 + 10, -42, 50);
      ctx.save(); ctx.translate(0, 38); (t.name.includes('Aerodrom') ? ICONS.plane : ICONS.train)(ctx, 112); ctx.restore();
      price(`${t.price} din`);
      break;
    case 'utility':
      name(-h / 2 + 10, -42, 50);
      ctx.save(); ctx.translate(0, 38); (t.icon === '⚡' ? ICONS.bolt : ICONS.drop)(ctx, 118); ctx.restore();
      price(`${t.price} din`);
      break;
    case 'chance':
      ctx.fillStyle = '#c7660f';
      fitText(ctx, 'ŠANSA', { y: -h / 2 + 52, maxW: w - 24, maxH: 80, max: 66 });
      ctx.save(); ctx.translate(0, 48); ICONS.question(ctx, 190); ctx.restore();
      break;
    case 'chest':
      ctx.fillStyle = '#1f5f8f';
      fitText(ctx, 'OPŠTINSKA KASA', { y: -h / 2 + 68, maxW: w - 24, maxH: 116, max: 52 });
      ctx.save(); ctx.translate(0, 66); ICONS.chest(ctx, 150); ctx.restore();
      break;
    case 'tax':
      name(-h / 2 + 10, -42, 50);
      ctx.save(); ctx.translate(0, 42); (t.amount >= 200 ? ICONS.bag : ICONS.ring)(ctx, 118); ctx.restore();
      price(`Plati ${t.amount} din`);
      break;
    default: break;
  }
  ctx.restore();
}

function drawCorner(ctx, i, g) {
  const s = C * U;
  ctx.strokeStyle = LINE; ctx.lineWidth = 5;
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  if (i === 0) {
    // START: big arrow along the bottom edge pointing left, the direction of play
    ctx.save(); ctx.rotate(-Math.PI / 4);
    ctx.font = `700 120px ${NAME_FONT}`;
    ctx.fillStyle = '#7a1d22'; ctx.fillText('START', 4, -36);
    ctx.fillStyle = '#c6363c'; ctx.fillText('START', 0, -40);
    ctx.font = `500 30px ${BODY_FONT}`; ctx.fillStyle = INK;
    ctx.fillText('Prolaskom uzmi 200 din', 0, 50);
    ctx.restore();
    const y = s * 0.34;
    ctx.fillStyle = '#c6363c';
    ctx.save(); ctx.translate(0, y);
    poly(ctx, [[0.42, -0.05], [-0.18, -0.05], [-0.18, -0.13], [-0.44, 0], [-0.18, 0.13], [-0.18, 0.05], [0.42, 0.05]], s);
    ctx.fill(); ctx.restore();
    return;
  }
  if (i === JAIL_INDEX) {
    const cell = s * 0.62;
    const x0 = s / 2 - cell, y0 = -s / 2;
    ctx.fillStyle = '#f2a03c'; ctx.fillRect(x0, y0, cell, cell);
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 8;
    ctx.strokeRect(x0, y0, cell, cell);
    ctx.lineWidth = 9; ctx.lineCap = 'round';
    for (let b = 1; b < 5; b++) {
      const bx = x0 + (cell * b) / 5;
      ctx.beginPath(); ctx.moveTo(bx, y0 + 22); ctx.lineTo(bx, y0 + cell - 22); ctx.stroke();
    }
    ctx.save(); ctx.translate(x0 + cell / 2, y0 + cell / 2); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 50px ${NAME_FONT}`;
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 6; ctx.strokeText('ZATVOR', 0, 0); ctx.fillText('ZATVOR', 0, 0);
    ctx.restore();
    ctx.fillStyle = INK; ctx.font = `700 54px ${NAME_FONT}`;
    ctx.save(); ctx.translate(-s / 2 + 48, -s / 2 + s * 0.32); ctx.rotate(Math.PI / 2); ctx.fillText('SAMO U', 0, 0); ctx.restore();
    ctx.fillText('POSETI', -s / 2 + s * 0.6, s / 2 - 48);
    return;
  }
  ctx.rotate(g.angle);
  if (i === 20) {
    ctx.fillStyle = '#1C4FA0'; ctx.font = `700 56px ${NAME_FONT}`; ctx.fillText('BESPLATAN', 0, -110);
    ICONS.parking(ctx, 170);
    ctx.fillStyle = '#1C4FA0'; ctx.fillText('PARKING', 0, 115);
  } else {
    ctx.fillStyle = INK; ctx.font = `700 60px ${NAME_FONT}`; ctx.fillText('IDI U', 0, -115);
    ctx.save(); ctx.translate(0, 0); ICONS.cap(ctx, 170); ctx.restore();
    ctx.fillStyle = INK; ctx.fillText('ZATVOR', 0, 120);
  }
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {}; c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

// ---------- tokens: polished metal figures on a coloured base ----------
function lathe(points, segs = 40) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}
export function tokenMesh(kind, color) {
  const metal = new THREE.MeshPhysicalMaterial({ color: '#dfe3e8', metalness: 1, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: '#25282c', metalness: 0.4, roughness: 0.45 });
  const body = new THREE.Group();
  const add = (geo, m = metal, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); body.add(o); return o; };
  switch (kind) {
    default: case 'cone': // classic pawn
      add(lathe([[0, 0], [0.13, 0], [0.135, 0.02], [0.12, 0.035], [0.08, 0.06], [0.055, 0.2], [0.095, 0.225], [0.095, 0.24], [0.045, 0.26], [0, 0.26]]));
      add(new THREE.SphereGeometry(0.075, 32, 20), metal, 0, 0.315);
      break;
    case 'sphere': // bell
      add(lathe([[0, 0.34], [0.03, 0.34], [0.05, 0.31], [0.07, 0.22], [0.1, 0.1], [0.15, 0.03], [0.165, 0], [0.155, -0.005], [0.13, 0.012], [0, 0.02]]));
      add(new THREE.TorusGeometry(0.03, 0.011, 10, 20), metal, 0, 0.37);
      add(new THREE.SphereGeometry(0.03, 16, 12), metal, 0, 0.03);
      break;
    case 'cylinder': // rakija bottle (čuturica)
      add(lathe([[0, 0], [0.12, 0], [0.13, 0.04], [0.132, 0.2], [0.11, 0.26], [0.045, 0.31], [0.038, 0.38], [0.05, 0.39], [0.05, 0.43], [0, 0.43]]));
      add(new THREE.TorusGeometry(0.133, 0.012, 8, 32), metal, 0, 0.12).rotation.x = Math.PI / 2;
      break;
    case 'torus': { // coffee cup with saucer (fildžan)
      add(lathe([[0, 0], [0.17, 0], [0.175, 0.012], [0.165, 0.02], [0.08, 0.026], [0, 0.026]]));
      add(lathe([[0, 0.026], [0.07, 0.026], [0.11, 0.07], [0.122, 0.18], [0.108, 0.18], [0.098, 0.08], [0, 0.07]]));
      const handle = add(new THREE.TorusGeometry(0.045, 0.013, 10, 20, Math.PI * 1.4), metal, 0.12, 0.11);
      handle.rotation.z = -Math.PI * 0.7;
      break;
    }
    case 'box': { // fortress tower
      add(lathe([[0, 0], [0.13, 0], [0.135, 0.02], [0.1, 0.05], [0.09, 0.27], [0.122, 0.3], [0.122, 0.33], [0, 0.33]]));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        add(new THREE.BoxGeometry(0.05, 0.05, 0.035), metal, Math.cos(a) * 0.1, 0.355, Math.sin(a) * 0.1).rotation.y = -a;
      }
      add(new THREE.BoxGeometry(0.03, 0.06, 0.01), dark, 0, 0.16, 0.093);
      break;
    }
    case 'sajkaca': { // traditional Serbian cap: boat-shaped crown with a crease and a cockade
      const band = add(new THREE.CylinderGeometry(0.105, 0.115, 0.045, 32), metal, 0, 0.022);
      band.scale.set(1.35, 1, 0.82);
      const crown = add(new THREE.SphereGeometry(0.105, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), metal, 0, 0.045);
      crown.scale.set(1.35, 0.95, 0.72);
      const crease = add(new THREE.BoxGeometry(0.25, 0.018, 0.012), metal, 0, 0.142);
      crease.scale.set(1, 1, 1);
      for (const s of [-1, 1]) { // the two peaks at front and back
        const peak = add(new THREE.ConeGeometry(0.03, 0.05, 12), metal, s * 0.12, 0.1);
        peak.rotation.z = -s * 0.9;
      }
      add(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 16), dark, 0.0, 0.08, 0.077).rotation.x = Math.PI / 2;
      break;
    }
    case 'opanak': { // traditional leather shoe with the curled-up toe (kljun)
      const sole = add(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 32), metal, 0, 0.012);
      sole.scale.set(1.9, 1, 1);
      const upper = add(new THREE.SphereGeometry(0.08, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), metal, -0.03, 0.022);
      upper.scale.set(1.55, 1.0, 0.9);
      const toe = add(new THREE.TorusGeometry(0.035, 0.014, 10, 24, Math.PI * 1.3), metal, 0.115, 0.06);
      toe.rotation.z = -Math.PI * 0.55;
      for (let k = 0; k < 4; k++) add(new THREE.TorusGeometry(0.07 - k * 0.006, 0.004, 6, 24, Math.PI), dark, -0.06 + k * 0.035, 0.03).rotation.y = Math.PI / 2;
      break;
    }
    case 'gusle': { // one-string folk fiddle: round body, long neck, carved head
      const body = add(new THREE.SphereGeometry(0.09, 32, 20), metal, 0, 0.11);
      body.scale.set(1, 1.15, 0.45);
      add(new THREE.CylinderGeometry(0.075, 0.075, 0.006, 32), dark, 0, 0.11, 0.035).rotation.x = Math.PI / 2;
      add(new THREE.CylinderGeometry(0.016, 0.02, 0.24, 12), metal, 0, 0.32);
      add(new THREE.ConeGeometry(0.03, 0.07, 4), metal, 0, 0.47);
      add(new THREE.BoxGeometry(0.004, 0.33, 0.004), dark, 0, 0.29, 0.03);
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8), metal, 0, 0.42, 0).rotation.z = Math.PI / 2;
      break;
    }
    case 'truba': { // Guča brass trumpet standing on its bell
      add(lathe([[0.0, 0.0], [0.11, 0.0], [0.1, 0.012], [0.06, 0.04], [0.03, 0.09], [0.02, 0.14], [0, 0.14]]));
      add(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 12), metal, 0, 0.21);
      const loop = add(new THREE.TorusGeometry(0.05, 0.013, 10, 24, Math.PI), metal, 0.05, 0.29);
      loop.rotation.z = 0;
      add(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 12), metal, 0.1, 0.23);
      for (let k = 0; k < 3; k++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10), metal, 0.05, 0.2 + k * 0.035, 0.02).rotation.x = Math.PI / 2;
      add(lathe([[0, 0], [0.018, 0], [0.012, 0.03], [0.02, 0.05], [0, 0.05]]), metal, 0.1, 0.17).rotation.z = Math.PI;
      break;
    }
    case 'tesla': { // Tesla coil: base, wound coil and the doughnut on top
      add(new THREE.CylinderGeometry(0.1, 0.12, 0.04, 32), metal, 0, 0.02);
      const pts = [];
      for (let k = 0; k <= 24; k++) pts.push([k % 2 ? 0.042 : 0.036, 0.04 + k * 0.011]);
      add(lathe([[0, 0.04], ...pts, [0, 0.04 + 24 * 0.011]]), metal);
      add(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), metal, 0, 0.33);
      add(new THREE.TorusGeometry(0.075, 0.03, 16, 40), metal, 0, 0.37).rotation.x = Math.PI / 2;
      add(new THREE.SphereGeometry(0.012, 10, 8), metal, 0, 0.405);
      break;
    }
    case 'avala': { // mini Avala TV tower
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        const leg = add(new THREE.CylinderGeometry(0.012, 0.018, 0.13, 8), metal, Math.cos(a) * 0.04, 0.06, Math.sin(a) * 0.04);
        leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      }
      add(new THREE.CylinderGeometry(0.018, 0.03, 0.26, 16), metal, 0, 0.25);
      add(new THREE.CylinderGeometry(0.05, 0.04, 0.05, 20), metal, 0, 0.36);
      add(new THREE.CylinderGeometry(0.03, 0.05, 0.02, 20), metal, 0, 0.395);
      add(new THREE.CylinderGeometry(0.006, 0.008, 0.1, 8), metal, 0, 0.455);
      break;
    }
    case 'cevapi': { // plate of ćevapi with lepinja and onion
      add(lathe([[0, 0], [0.15, 0], [0.165, 0.025], [0.155, 0.028], [0.13, 0.012], [0, 0.012]]));
      const lep = add(new THREE.SphereGeometry(0.09, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), metal, -0.03, 0.012);
      lep.scale.set(1, 0.35, 1);
      for (let k = 0; k < 5; k++) {
        const c = add(new THREE.CapsuleGeometry(0.014, 0.06, 4, 10), metal, -0.03 + (k - 2) * 0.03, 0.06, 0.0);
        c.rotation.x = Math.PI / 2;
      }
      for (let k = 0; k < 3; k++) add(new THREE.TorusGeometry(0.018, 0.005, 6, 14), metal, 0.1, 0.03 + k * 0.003, -0.05 + k * 0.025).rotation.x = Math.PI / 2;
      break;
    }
    case 'lopta': { // basketball on a little stand
      add(new THREE.CylinderGeometry(0.03, 0.06, 0.06, 20), metal, 0, 0.03);
      add(new THREE.SphereGeometry(0.12, 32, 24), metal, 0, 0.18);
      for (const [rx, ry] of [[Math.PI / 2, 0], [0, 0], [0, Math.PI / 2]]) {
        const seam = add(new THREE.TorusGeometry(0.121, 0.004, 6, 48), dark, 0, 0.18);
        seam.rotation.set(rx, ry, 0);
      }
      break;
    }
    case 'octahedron': { // little Yugo car, facing +x
      const shell = new THREE.Shape();
      shell.moveTo(-0.17, 0); shell.lineTo(0.17, 0); shell.lineTo(0.17, 0.08); shell.lineTo(0.08, 0.1);
      shell.lineTo(0.05, 0.18); shell.lineTo(-0.12, 0.18); shell.lineTo(-0.16, 0.1); shell.closePath();
      const geo = new THREE.ExtrudeGeometry(shell, { depth: 0.18, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 3 });
      geo.translate(0, 0.035, -0.09);
      add(geo);
      const glass = new THREE.MeshPhysicalMaterial({ color: '#223', metalness: 0.2, roughness: 0.05, clearcoat: 1 });
      const win = new THREE.Shape();
      win.moveTo(0.035, 0.11); win.lineTo(0.06, 0.17); win.lineTo(-0.11, 0.17); win.lineTo(-0.14, 0.11); win.closePath();
      const wg = new THREE.ExtrudeGeometry(win, { depth: 0.214, bevelEnabled: false });
      wg.translate(0, 0.035, -0.107);
      add(wg, glass);
      for (const [x, z] of [[0.1, 0.1], [-0.1, 0.1], [0.1, -0.1], [-0.1, -0.1]]) {
        add(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 20), dark, x, 0.045, z).rotation.x = Math.PI / 2;
      }
    }
  }
  body.position.y = 0.07;
  body.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  const g = new THREE.Group();
  const base = new THREE.Mesh(lathe([[0, 0], [0.2, 0], [0.21, 0.015], [0.205, 0.04], [0.18, 0.07], [0, 0.07]]),
    new THREE.MeshPhysicalMaterial({ color, metalness: 0.2, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 }));
  base.castShadow = true;
  g.add(base, body);
  g.userData.body = body;
  return g;
}

// Small rendered pictures of each piece, for the lobby and the player list.
const previewCache = new Map();
let previewKit = null;
export function tokenPreview(kind, color) {
  const key = `${kind}${color}`;
  if (previewCache.has(key)) return previewCache.get(key);
  try {
    if (!previewKit) {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setPixelRatio(1); r.setSize(160, 160);
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
      const sc = new THREE.Scene();
      sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
      sc.environmentIntensity = 0.8;
      sc.add(new THREE.HemisphereLight('#ffffff', '#667788', 1.2));
      const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(2, 4, 3); sc.add(sun);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
      cam.position.set(0.62, 0.55, 1.05); cam.lookAt(0, 0.21, 0);
      previewKit = { r, sc, cam };
    }
    const { r, sc, cam } = previewKit;
    const m = tokenMesh(kind, color);
    m.rotation.y = -0.7;
    sc.add(m);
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
    const body = new THREE.Mesh(bodyGeo, new THREE.MeshPhysicalMaterial({ color: '#173a28', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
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

    this.ownerMarks = new Map(); // tile -> mesh
    this.mortgageMarks = new Map();
    this.buildings = new Map(); // tile -> {count, group}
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

  resetView() {
    // During a follow shot, go to the default view once the shot ends.
    if (this.follow) { this.follow.resetAfter = true; return; }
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
    if (!tk || !this.followEnabled) return;
    if (this.follow) {
      const f = this.follow;
      f.mesh = tk.mesh; f.seq++; f.shot = null;
      if (f.returning) { f.returning = false; f.pos.copy(this.camera.position); f.target.copy(this.controls.target); }
      return;
    }
    const saved = { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    // keep the direction the player was looking from, but come in lower and closer
    const look = saved.pos.clone().sub(saved.target);
    const azimuth = Math.atan2(look.x, look.z);
    const fa = this.freeArea();
    const narrow = fa.freeW / fa.freeH < 1;
    this.follow = {
      mesh: tk.mesh, saved, azimuth,
      dist: narrow ? 11 : 8.5, polar: THREE.MathUtils.degToRad(narrow ? 36 : 48),
      target: saved.target.clone(), pos: saved.pos.clone(), resetAfter: false, seq: 0, returning: false,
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
    const home = this.defaultPose();
    this.userMoved = false;
    if (this.camera.position.distanceTo(home.pos) < 0.2 && this.controls.target.distanceTo(home.target) < 0.2) return;
    const job = (this.homing = {});
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    this.controls._sphericalDelta?.set(0, 0, 0);
    this.controls._panOffset?.set(0, 0, 0);
    if (this.controls._scale !== undefined) this.controls._scale = 1;
    this.tween(1400, (t) => {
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
    const mark = this.ownerMarks.get(i);
    if (mark) { const s0 = mark.scale.clone(); this.tween(450, (t) => mark.scale.set(s0.x * Math.max(0.01, t < 0.7 ? t / 0.7 * 1.2 : 1.2 - (t - 0.7) / 0.3 * 0.2), s0.y, s0.z)); }
  }
  revealMortgage(i) {
    if (!this.hiddenMortgage.delete(i)) return;
    this.syncOwnership(this.state, true);
    const mm = this.mortgageMarks.get(i);
    if (mm) this.tween(500, (t) => { mm.material.opacity = 0.45 * t; });
  }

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
    const ins = this.hudInsets();
    const fw = w + ins.left + ins.right, fh = h + ins.bottom + ins.top;
    this.camera.aspect = fw / fh;
    this.camera.setViewOffset(fw, fh, ins.right, ins.bottom, w, h);
    this.camera.updateProjectionMatrix();
    // The screen changed shape (phone rotated, window resized, a panel folded away): refit the board.
    const key = `${w}x${h}:${ins.left},${ins.right},${ins.top},${ins.bottom}`;
    if (this.layoutKey && key !== this.layoutKey && !this.follow) {
      clearTimeout(this.refitTimer);
      this.refitTimer = setTimeout(() => { if (!this.follow) this.glideHome(); }, 120);
    }
    this.layoutKey = key;
  }

  // Redraw the printed board (used once web fonts have loaded).
  redrawBoard() {
    this.boardTex.image = drawBoardTexture();
    this.boardTex.needsUpdate = true;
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
      t.mesh.userData.body.position.y = 0.07 + (pid === cur && !this.animating ? 0.04 + Math.sin(now / 350) * 0.03 : 0);
    }
    if (this.autoReturn && this.userMoved && !this.touching && !this.follow && !this.homing &&
        now - this.lastTouch > 5000 * (window.__animScale || 1)) this.glideHome();
    if (this.follow) this.updateFollow(Math.min(0.1, dt));
    else this.controls.update();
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
    dur *= window.__animScale || 1; // slow motion for testing
    return new Promise((done) => this.tweens.push({ start: performance.now(), dur, fn, done }));
  }

  // ---------- picking ----------
  setupPicking() {
    const ray = new THREE.Raycaster(), v = new THREE.Vector2();
    let down = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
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
        const cx = g.x + s / 2 - s * 0.31, cz = g.z - s / 2 + s * 0.31;
        const a = (slot / n) * Math.PI * 2;
        const r = n > 1 ? 0.22 : 0;
        return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      }
      const spots = [[-0.6, 0.62], [-0.15, 0.62], [0.3, 0.62], [-0.6, 0.15], [-0.6, -0.3], [0.6, 0.62]];
      const [dx, dz] = spots[slot % spots.length];
      return [g.x + dx, g.z + dz];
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
        const mesh = tokenMesh(p.token, p.color);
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
        if (e.houses === 5 && !e.sold) FX.celebrate(this, this.state.players.find((p) => p.id === e.pid)?.color || '#f2c14e', { rockets: 3 });
        return null;
      case 'bankrupt': if (!this.follow) this.shotAt(FX.spotOf(this, e.pid, 0)); await FX.bankrupt(this, e); this.removeToken(e.pid); return;
      case 'money':
        if (e.reason === 'rent') return FX.rent(this, e);
        if (e.reason === 'jackpot') return FX.jackpot(this, e);
        if (e.reason === 'start') return FX.salary(this, e);
        if (['tax', 'bail'].includes(e.reason) || (e.reason === 'card' && (e.to === 'bank' || e.to === 'pot'))) return FX.tax(this, e);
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
      const i = (e.from + s) % 40;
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
      if (lights) await Promise.race([lights, sleep(2600 * (window.__animScale || 1))]); // stay for the police lights
      if (toJail && this.follow) this.follow.focus = null;
    } else {
      const dir = e.mode === 'back' ? -1 : 1;
      let i = e.from;
      const steps = dir > 0 ? (e.to - e.from + 40) % 40 : (e.from - e.to + 40) % 40;
      const dur = steps > 12 ? 120 : 175;
      for (let s = 0; s < steps; s++) {
        i = (i + dir + 40) % 40;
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
  // While a Šansa / Opštinska kasa card is shown it is drawn in a second pass on top of everything,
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
    deck.front.map = cardFront(kind, text);
    deck.front.needsUpdate = true;
    const c = deck.card;
    const home = c.position.clone();
    this.cardsUp = (this.cardsUp || 0) + 1;
    c.traverse((o) => o.layers.set(1)); // drawn on top while it's up
    const target = deck.group.worldToLocal(new THREE.Vector3(kind === 'chance' ? -1.2 : 1.2, 3.2, -0.6));
    const face = -(Math.PI - 0.75);
    // the camera glides over and frames the card while it's shown, then goes back to the player's view
    let shot = false;
    if (this.followEnabled) {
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
    await sleep((shot ? 3000 : 2400) * (window.__animScale || 1));
    if (shot && this.follow?.mesh === c) { this.follow.shot = null; if (!this.animating) this.endFollow(); }
    await this.tween(600, go(target, home, face, 0, 1.7, 1));
    c.position.copy(home);
    c.traverse((o) => o.layers.set(0));
    this.cardsUp = Math.max(0, this.cardsUp - 1);
    deck.busy = false;
  }

  // ---------- ownership, mortgages, buildings ----------
  syncOwnership(state, animate = false) {
    const color = (pid) => state.players.find((p) => p.id === pid)?.color;
    for (let i = 0; i < TILES.length; i++) {
      const g = tileGeom(i);
      const owner = this.hiddenOwner.has(i) ? null : state.owners[i];
      let mark = this.ownerMarks.get(i);
      if (owner) {
        if (!mark) {
          const long = W * 0.84, thin = 0.13;
          const alongX = g.along[0] !== 0;
          mark = new THREE.Mesh(new THREE.CapsuleGeometry(thin / 2, long - thin, 6, 16),
            new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1 }));
          mark.rotation.set(alongX ? 0 : Math.PI / 2, 0, alongX ? Math.PI / 2 : 0);
          mark.scale.set(1, 1, 0.5);
          mark.position.set(g.x - g.inward[0] * (C / 2 + 0.1), BOARD_Y + 0.01, g.z - g.inward[1] * (C / 2 + 0.1));
          mark.castShadow = true;
          this.scene.add(mark);
          this.ownerMarks.set(i, mark);
        }
        mark.material.color.set(color(owner) || '#888');
      } else if (mark) {
        this.scene.remove(mark); this.ownerMarks.delete(i);
      }

      let mm = this.mortgageMarks.get(i);
      if (this.hiddenMortgage.has(i) ? this.hiddenMortgage.get(i) : state.mortgaged[i]) {
        if (!mm) {
          mm = new THREE.Mesh(new THREE.PlaneGeometry(g.sx * 0.98, g.sz * 0.98),
            new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }));
          mm.rotation.x = -Math.PI / 2;
          mm.position.set(g.x, BOARD_Y + 0.003, g.z);
          this.scene.add(mm);
          this.mortgageMarks.set(i, mm);
        }
      } else if (mm) { this.scene.remove(mm); this.mortgageMarks.delete(i); }

      const count = state.houses[i];
      const cur = this.buildings.get(i);
      if ((cur?.count || 0) !== count) {
        const before = cur?.count || 0;
        if (cur) this.scene.remove(cur.group);
        if (animate && count < before) FX.dust(this, this.buildingSpot(i), { n: 10 });
        if (count) {
          const grp = this.makeBuildings(i, count, animate && count > before ? (count === 5 ? 0 : count - 1) : -2);
          this.scene.add(grp);
          this.buildings.set(i, { count, group: grp });
        } else this.buildings.delete(i);
      }
    }
  }

  buildingSpot(i) {
    const g = tileGeom(i), bandDepth = C * 0.23;
    return new THREE.Vector3(g.x + g.inward[0] * (C / 2 - bandDepth / 2), BOARD_Y, g.z + g.inward[1] * (C / 2 - bandDepth / 2));
  }

  // dropIndex: which building falls from the sky (-1 = pop all in, -2 = no animation)
  makeBuildings(i, count, dropIndex = -1) {
    const g = tileGeom(i);
    const grp = new THREE.Group();
    const bandDepth = C * 0.23;
    const cx = g.x + g.inward[0] * (C / 2 - bandDepth / 2), cz = g.z + g.inward[1] * (C / 2 - bandDepth / 2);
    const rotY = Math.atan2(g.along[0], g.along[1]) - Math.PI / 2;
    // a box with a gable roof and a chimney, like classic board-game houses
    const make = (color, w, h, d) => {
      const m = new THREE.Group();
      const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      box.position.y = h / 2;
      const roofGeo = new THREE.CylinderGeometry(d * 0.62, d * 0.62, w * 1.06, 3);
      roofGeo.rotateZ(Math.PI / 2);
      roofGeo.rotateX(-Math.PI / 2); // point the triangle up
      const roof = new THREE.Mesh(roofGeo, mat);
      roof.scale.y = 0.9;
      roof.position.y = h + d * 0.28;
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(w * 0.14, d * 0.45, w * 0.14), mat);
      chimney.position.set(w * 0.26, h + d * 0.32, -d * 0.12);
      box.castShadow = roof.castShadow = chimney.castShadow = true;
      m.add(box, roof, chimney);
      return m;
    };
    if (count === 5) {
      grp.add(make('#C62828', 0.5, 0.2, 0.24));
    } else {
      for (let k = 0; k < count; k++) {
        const h = make('#2E9E4F', 0.17, 0.13, 0.2);
        h.position.x = (k - (count - 1) / 2) * 0.22;
        grp.add(h);
      }
    }
    grp.position.set(cx, BOARD_Y, cz);
    grp.rotation.y = rotY;
    if (dropIndex >= 0 && grp.children[dropIndex]) {
      // the new building drops from the sky, lands with a squash, and kicks up dust
      const b = grp.children[dropIndex];
      const y0 = b.position.y;
      b.position.y = y0 + 3;
      const world = this.buildingSpot(i);
      this.tween(520, (t) => { b.position.y = y0 + 3 * (1 - t * t); }).then(() => {
        sfx.thunk();
        FX.dust(this, world, { n: 12, spread: 0.55 });
        this.tween(260, (t) => {
          const sq = Math.sin(t * Math.PI) * 0.28 * (1 - t * 0.5);
          b.scale.set(1 + sq, 1 - sq, 1 + sq);
        }).then(() => b.scale.set(1, 1, 1));
      });
    } else if (dropIndex === -1) {
      grp.scale.setScalar(0.01);
      this.tween(400, (t) => {
        const k = t < 0.7 ? (t / 0.7) * 1.15 : 1.15 - ((t - 0.7) / 0.3) * 0.15; // pop with a small overshoot
        grp.scale.setScalar(Math.max(0.01, k));
      });
    }
    return grp;
  }
}
