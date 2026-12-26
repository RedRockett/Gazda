// What ownership looks like on the board: a glowing frame and a rim bar in the owner's colour,
// gold trim for a complete colour set, a barrier over mortgaged streets, and the houses and hotels.
//
// Everything is drawn with instancing: one draw call per kind of thing, however many there are.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILES, GROUP_TILES } from '/shared/board.js';
import { BOARD_Y } from './world.js';
import { isCyrillic } from './i18n.js';
import * as FX from './fx.js';
import { sfx } from './sfx.js';

const W = 1.125, C = 1.6, BAND = C * 0.23; // same tile sizes as scene.js
const GOLD = '#efb93f';

// ---------- small geometry kit: painted parts merged into one geometry ----------
function kit() {
  const list = [];
  const add = (geo, color, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) c.toArray(a, k * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    list.push(g);
  };
  return { add, done: () => { const g = mergeGeometries(list); list.forEach((x) => x.dispose()); return g; } };
}
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
function prism(points, length) { // a cross-section in (z, y), stretched along x
  const s = new THREE.Shape(); points.forEach(([z, y], k) => (k ? s.lineTo(z, y) : s.moveTo(z, y))); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
  g.translate(0, 0, -length / 2); g.rotateY(Math.PI / 2);
  return g;
}

const ROOF = '#c2512b', ROOF_DARK = '#8f3819', WALL = '#f6e8cb', STONE = '#a9a59b', SHUTTER = '#2f7a4c', DOOR = '#5b3418';

function houseGeometries() {
  const b = kit(), g = kit(), w = 0.145, d = 0.17, h = 0.11, rise = 0.08;
  b.add(box(w + 0.03, 0.014, d + 0.05), STONE, [0, 0.007, 0]);
  b.add(prism([[-d / 2, 0], [d / 2, 0], [d / 2, h], [0, h + rise], [-d / 2, h]], w), WALL);
  const over = 0.018, e = d / 2 + over, y0 = h - over * rise / (d / 2), t = 0.022;
  const roof = (len, up, color, x = 0) => b.add(prism([[-e, y0], [0, h + rise], [e, y0], [e, y0 + up], [0, h + rise + up * 1.3], [-e, y0 + up]], len), color, [x, 0, 0]);
  roof(w + 0.014, t, ROOF);
  for (const s of [-1, 1]) roof(0.009, t + 0.004, '#fff3da', s * (w / 2 + 0.01)); // pale verges keep a row of roofs readable from afar
  b.add(box(w + 0.02, 0.01, 0.018), ROOF_DARK, [0, h + rise + t * 1.3, 0]);
  const pitch = Math.atan2(rise, d / 2);
  for (const s of [-1, 1]) for (const f of [0.4, 0.75]) b.add(box(w + 0.012, 0.004, 0.006), ROOF_DARK, [0, h + rise + t * 1.25 - f * (h + rise - y0 + t * 0.25), s * e * f], [s * pitch, 0, 0]);
  b.add(box(0.03, 0.08, 0.03), WALL, [w * 0.24, h + rise + 0.005, -0.036]);
  b.add(box(0.04, 0.012, 0.04), ROOF_DARK, [w * 0.24, h + rise + 0.05, -0.036]);
  b.add(box(0.034, 0.066, 0.008), DOOR, [-0.036, 0.043, d / 2 + 0.002]);
  const win = (x, y, z, turn, lit) => {
    g.add(box(0.03, 0.038, 0.007), lit, [x, y, z], [0, turn, 0]);
    const ax = Math.cos(turn), az = -Math.sin(turn);
    for (const s of [-1, 1]) b.add(box(0.011, 0.043, 0.009), SHUTTER, [x + ax * s * 0.0205, y, z + az * s * 0.0205], [0, turn, 0]);
  };
  win(0.03, 0.068, d / 2 + 0.001, 0, '#ffffff');
  win(-0.035, 0.068, -d / 2 - 0.001, 0, '#ffffff'); win(0.035, 0.068, -d / 2 - 0.001, 0, '#c9b8a0');
  for (const s of [-1, 1]) { win(s * (w / 2 + 0.001), 0.066, -0.04, Math.PI / 2, s > 0 ? '#ffffff' : '#c9b8a0'); win(s * (w / 2 + 0.001), 0.066, 0.04, Math.PI / 2, '#ffffff'); }
  return [b.done(), g.done()];
}

function hotelGeometries() {
  const b = kit(), g = kit(), w = 0.58, d = 0.19, h = 0.25, FACE = '#f3deb4', FOOT = '#c4573f', COPPER = '#3d9480', COPPER_DARK = '#256355'; // cream walls and a green copper roof, like Hotel Moskva
  b.add(box(w + 0.05, 0.016, d + 0.07), STONE, [0, 0.008, 0]);
  b.add(box(w, h, d), FACE, [0, h / 2, 0]);
  b.add(box(w + 0.012, 0.085, d + 0.012), FOOT, [0, 0.045, 0]);
  b.add(box(w + 0.03, 0.016, d + 0.03), WALL, [0, h, 0]);                 // cornice
  // a low hipped roof with a taller middle part
  const roof = (len, dep, y, rise) => {
    const x = len / 2, z = dep / 2, r = len / 2 - z * 0.8;
    const p = [[-x, 0, z], [x, 0, z], [r, rise, 0], [-r, rise, 0], [x, 0, -z], [-x, 0, -z]];
    const f = [0, 1, 2, 0, 2, 3, 4, 5, 3, 4, 3, 2, 1, 4, 2, 5, 0, 3];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(f.flatMap((k) => p[k]), 3)); geo.computeVertexNormals();
    b.add(geo, COPPER, [0, y, 0]);
    b.add(box(r * 2, 0.012, 0.018), COPPER_DARK, [0, y + rise, 0]);
  };
  roof(w + 0.05, d + 0.05, h + 0.008, 0.075);
  b.add(box(0.17, 0.12, d + 0.02), FACE, [0, h + 0.055, 0]);
  b.add(box(0.185, 0.012, d + 0.035), WALL, [0, h + 0.112, 0]);
  for (const z of [1, -1]) g.add(box(0.05, 0.05, 0.008), '#ffffff', [0, h + 0.06, z * (d / 2 + 0.012)]);
  roof(0.2, d + 0.05, h + 0.118, 0.05);
  // awning, door, flowers
  for (let k = 0; k < 6; k++) b.add(box(0.03, 0.008, 0.055), k % 2 ? '#ffffff' : '#c6363c', [-0.075 + k * 0.03, 0.092, d / 2 + 0.03], [0.4, 0, 0]);
  b.add(box(0.07, 0.07, 0.012), DOOR, [0, 0.05, d / 2 + 0.005]);
  for (const s of [-1, 1]) {
    for (const z of [d / 2 + 0.002, -d / 2 - 0.002]) {
      for (let k = 0; k < 3; k++) {
        const x = s * (0.1 + k * 0.075);
        g.add(box(0.036, 0.055, 0.008), (k + (z > 0) + (s > 0)) % 4 ? '#ffffff' : '#a08c70', [x, 0.165, z]);
        b.add(box(0.05, 0.01, 0.022), WALL, [x, 0.131, z]);
        g.add(box(0.044, 0.045, 0.008), '#ffffff', [x, 0.05, z + Math.sign(z) * 0.005]);
      }
    }
    for (const z of [-0.047, 0.047]) { g.add(box(0.008, 0.055, 0.036), '#ffffff', [s * (w / 2 + 0.002), 0.165, z]); g.add(box(0.008, 0.045, 0.04), '#ffffff', [s * (w / 2 + 0.007), 0.05, z]); }
  }
  for (const z of [d / 2 + 0.002, -d / 2 - 0.002]) g.add(box(0.05, 0.065, 0.008), '#ffffff', [0, 0.165, z]);
  return [b.done(), g.done()];
}

function barrierGeometry() { // a red-and-white road barrier with a padlock
  const b = kit(), len = 0.78;
  for (const s of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.018, 0.018, 0.17, 10), '#3a3d42', [s * 0.33, 0.085, 0]);
    b.add(new THREE.CylinderGeometry(0.055, 0.062, 0.018, 16), '#3a3d42', [s * 0.33, 0.009, 0]);
    b.add(new THREE.SphereGeometry(0.024, 12, 8), '#ffb020', [s * 0.33, 0.185, 0]);
  }
  const n = 9;
  for (let k = 0; k < n; k++) b.add(box(len / n, 0.075, 0.028), k % 2 ? '#ffffff' : '#d3222a', [(k - (n - 1) / 2) * (len / n), 0.12, 0]);
  b.add(box(0.12, 0.095, 0.05), GOLD, [0, 0.105, 0.03]);
  b.add(new THREE.TorusGeometry(0.038, 0.011, 8, 16, Math.PI), '#dfe4ea', [0, 0.152, 0.03]);
  b.add(new THREE.CylinderGeometry(0.014, 0.014, 0.056, 10), '#3b2a08', [0, 0.112, 0.03], [Math.PI / 2, 0, 0]);
  return b.done();
}

// ---------- textures ----------
const tex = (cv) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
function frameTexture(draw) {
  const cv = document.createElement('canvas'); cv.width = 360; cv.height = 512; // 320 px per unit
  draw(cv.getContext('2d'));
  return tex(cv);
}
const ring = (x, inset, width, style) => { x.strokeStyle = style; x.lineWidth = width; const k = inset + width / 2; x.strokeRect(k, k, 360 - 2 * k, 512 - 2 * k); };
const ownerFrame = () => frameTexture((x) => {
  for (let k = 0; k < 22; k++) ring(x, 11 + k * 1.7, 1.8, `rgba(255,255,255,${0.62 * (1 - k / 22) ** 1.6})`); // soft glow inwards
  ring(x, 2, 11, '#ffffff');
  ring(x, 1, 3, '#7d7d7d'); // a darker edge, so white and yellow show on the pale paper too
  ring(x, 11, 2, '#9a9a9a');
});
const setFrame = () => frameTexture((x) => {
  ring(x, 12, 5, '#ffffff');
  ring(x, 11, 1.5, 'rgba(90,60,0,.9)'); ring(x, 16.5, 1.5, 'rgba(90,60,0,.7)');
});
function signTexture(cv = document.createElement('canvas')) {
  cv.width = 256; cv.height = 80;
  const x = cv.getContext('2d');
  x.fillStyle = '#17263f'; x.fillRect(0, 0, 256, 80);
  x.strokeStyle = '#f0be4a'; x.lineWidth = 7; x.strokeRect(4, 4, 248, 72);
  x.fillStyle = '#ffe9a8'; x.font = '700 56px "Oswald", "Arial Narrow", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(isCyrillic() ? 'ХОТЕЛ' : 'HOTEL', 128, 44, 226);
  return cv;
}

// Light given off in the part's own colour, so one material can light many different things.
function glowsInItsColour(mat) {
  mat.emissive.set('#ffffff');
  mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance *= vColor.rgb;\n#elif defined( USE_INSTANCING_COLOR )\n totalEmissiveRadiance *= vColor.rgb;\n#endif'); };
  return mat;
}

const OWNABLE = TILES.map((t, i) => (t.price ? i : -1)).filter((i) => i >= 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();
const DAY_GLASS = new THREE.Color('#33475c'), NIGHT_GLASS = new THREE.Color('#5a4322');

export class Streets {
  // board: the BoardScene, geomOf: tile index → position and direction
  constructor(board, geomOf) {
    this.board = board;
    this.place = new Map(OWNABLE.map((i) => {
      const g = geomOf(i), out = [-g.inward[0], -g.inward[1]];
      return [i, { x: g.x, z: g.z, out, yaw: Math.atan2(out[0], out[1]) }]; // local +z points away from the board's centre
    }));
    this.tiles = new Map(OWNABLE.map((i) => [i, { color: null, set: false, closed: false, grow: 1, shut: 1, houses: 0, items: [] }]));
    this.set = new Map(); // name → InstancedMesh

    const flat = new THREE.PlaneGeometry(W, C).rotateX(-Math.PI / 2);
    const glow = (map, order) => { const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order }); return m; };
    const [house, houseGlass] = houseGeometries(), [hotel, hotelGlass] = hotelGeometries();
    const walls = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.35 });
    this.glass = glowsInItsColour(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.1 }));
    this.bar = glowsInItsColour(new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1 }));
    const caps = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.25, clearcoat: 0.5 });
    this.gold = glow(setFrame(), 3);
    const signArt = tex(signTexture());
    this.sign = new THREE.MeshStandardMaterial({ map: signArt, emissiveMap: signArt, emissive: '#ffffff', roughness: 0.4 });

    const n = OWNABLE.length, make = (name, geo, mat, max, shadow, order = 0) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = shadow; m.count = 0; m.visible = false; m.renderOrder = order;
      board.scene.add(m); this.set.set(name, m);
      return m;
    };
    make('veil', flat, new THREE.MeshBasicMaterial({ color: '#a4a9b2', blending: THREE.MultiplyBlending, transparent: true, toneMapped: false, depthWrite: false, // darkens the paper but keeps the print readable
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), n, false, 1);
    make('frame', flat, glow(ownerFrame(), 2), n, false, 2);
    make('gold', flat, this.gold, n, false, 3);
    make('bar', new THREE.CapsuleGeometry(0.068, 0.82, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.62, 1), this.bar, n, true);
    const cap = [-1, 1].map((s) => new THREE.CapsuleGeometry(0.076, 0.05, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.72, 1).translate(s * 0.42, 0, 0));
    cap.push(new THREE.SphereGeometry(0.07, 12, 8).scale(1, 0.95, 1).translate(0, 0.01, 0));
    make('caps', mergeGeometries(cap), caps, n, true);
    make('barrier', barrierGeometry(), walls, n, true);
    make('house', house, walls, 160, true);
    make('houseGlass', houseGlass, this.glass, 160, false);
    make('hotel', hotel, walls, n, true);
    make('hotelGlass', hotelGlass, this.glass, n, false);
    const face = new THREE.PlaneGeometry(0.36, 0.112);
    make('sign', mergeGeometries([face.clone().translate(0, 0, 0.007), face.clone().rotateY(Math.PI).translate(0, 0, -0.007)]), this.sign, n, false);
    this.setNight(0.2);
  }

  // 0 = midday, 1 = night: lights in the windows, the hotel signs and the owners' bars
  setNight(k) {
    this.night = Math.max(0, Math.min(1, k));
    this.glass.color.lerpColors(DAY_GLASS, NIGHT_GLASS, this.night);
    this.glass.emissive.set('#ffbe5c'); this.glass.emissiveIntensity = this.night * 2.1;
    this.sign.emissiveIntensity = 0.15 + this.night * 0.95;
    this.bar.emissiveIntensity = 0.1 + this.night * 0.6;
  }

  // The signs follow the alphabet, like the printed board
  redraw() { signTexture(this.sign.map.image); this.sign.map.needsUpdate = true; }

  // ---------- following the game ----------
  sync(state, animate = false) {
    const b = this.board;
    const ownerOf = (i) => (b.hiddenOwner.has(i) ? null : state.owners[i]);
    const whole = new Set();
    for (const tiles of Object.values(GROUP_TILES)) { const o = ownerOf(tiles[0]); if (o && TILES[tiles[0]].type === 'property' && tiles.every((i) => ownerOf(i) === o)) tiles.forEach((i) => whole.add(i)); }
    const color = new Map(state.players.map((p) => [p.id, p.color]));
    for (const [i, t] of this.tiles) {
      const owner = ownerOf(i);
      t.color = owner ? color.get(owner) || '#888888' : null;
      t.set = whole.has(i);
      t.closed = !!(b.hiddenMortgage.has(i) ? b.hiddenMortgage.get(i) : state.mortgaged[i]);
      const count = state.houses[i] || 0;
      if (count !== t.houses) {
        const more = count > t.houses;
        if (animate && !more) FX.dust(b, b.buildingSpot(i), { n: 10 });
        t.houses = count;
        t.items = count === 5 ? [{ hotel: true, x: 0, y: 0, squash: 0 }]
          : Array.from({ length: count }, (_, k) => ({ x: (k - (count - 1) / 2) * 0.222, y: 0, squash: 0 }));
        if (animate && more) this.drop(i, t.items[t.items.length - 1]);
      }
    }
    this.write();
  }

  // The new building falls from the sky, lands with a squash and kicks up dust
  drop(i, it) {
    const b = this.board; it.y = 3;
    b.tween(520, (t) => { it.y = 3 * (1 - t * t); this.write(); }).then(() => {
      it.y = 0; sfx.thunk(); FX.dust(b, b.buildingSpot(i), { n: 12, spread: 0.55 });
      b.tween(260, (t) => { it.squash = Math.sin(t * Math.PI) * 0.28 * (1 - t * 0.5); this.write(); }).then(() => { it.squash = 0; this.write(); });
    });
  }
  showOwner(i) {
    const t = this.tiles.get(i); if (!t) return;
    this.board.tween(450, (k) => { t.grow = Math.max(0.01, k < 0.7 ? (k / 0.7) * 1.06 : 1.06 - ((k - 0.7) / 0.3) * 0.06); this.write(); }).then(() => { t.grow = 1; this.write(); });
  }
  showMortgage(i) {
    const t = this.tiles.get(i); if (!t?.closed) return;
    this.board.tween(500, (k) => { t.shut = Math.max(0.01, k); this.write(); }).then(() => { t.shut = 1; this.write(); });
  }

  // ---------- drawing ----------
  write() {
    const n = {}; for (const k of this.set.keys()) n[k] = 0;
    const put = (name, p, lx, y, lz, scale = [1, 1, 1], color = null, yaw = p.yaw) => {
      const m = this.set.get(name), c = Math.cos(p.yaw), s = Math.sin(p.yaw);
      _q.setFromAxisAngle(UP, yaw);
      m.setMatrixAt(n[name], _m.compose(_p.set(p.x + lx * c + lz * s, BOARD_Y + y, p.z - lx * s + lz * c), _q, _s.set(...scale)));
      if (color) m.setColorAt(n[name], _c.set(color));
      n[name]++;
    };
    for (const [i, t] of this.tiles) {
      const p = this.place.get(i);
      if (t.color) {
        const g = Math.min(1.03, t.grow);
        put('frame', p, 0, 0.004, 0, [g, 1, g], t.closed ? _c.set(t.color).lerp(new THREE.Color('#6b6f76'), 0.45).getStyle() : t.color);
        put('bar', p, 0, 0.012, C / 2 + 0.1, [t.grow, 1, 1], t.color);
        if (t.set) { if (!t.closed) put('gold', p, 0, 0.005, 0, [g, 1, g], GOLD); put('caps', p, 0, 0.012, C / 2 + 0.1, [t.grow, 1, 1]); }
      }
      if (t.closed) {
        put('veil', p, 0, 0.003, (-C / 2) * (1 - t.shut), [0.97, 1, 0.97 * t.shut]);
        const street = TILES[i].type === 'property';
        put('barrier', p, 0, (1 - t.shut) * 0.8, street ? -C / 2 + BAND / 2 : 0.12, [t.shut, t.shut, t.shut]);
      }
      t.items.forEach((it, k) => {
        const sq = [1 + it.squash, 1 - it.squash, 1 + it.squash], z = -C / 2 + BAND / 2;
        if (it.hotel) {
          put('hotel', p, it.x, it.y, z, sq); put('hotelGlass', p, it.x, it.y, z, sq);
          put('sign', p, 0, it.y + 0.475 * (1 - it.squash), z, [1, 1, 1], null, 0); // always turned to the players' side
        } else {
          put('house', p, it.x, it.y, z, sq, ['#ffffff', '#f4ead9', '#fff6e4', '#efe6dc'][(i + k) % 4]); put('houseGlass', p, it.x, it.y, z, sq);
        }
      });
    }
    for (const [name, m] of this.set) {
      m.count = n[name]; m.visible = n[name] > 0;
      m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // Complete sets breathe slowly
  tick(now) { this.gold.opacity = 0.82 + Math.sin(now / 900) * 0.18; }
}
