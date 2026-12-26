// The playing pieces: enamelled figures in the player's colour with gold trim, wood, leather and
// glass details, each on an enamel base with a gold rim.
//
// Every piece is only two meshes (enamel and metal). The parts are painted with vertex colours and
// merged, so six players cost far fewer draw calls than one mesh per part would.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ENAMEL = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
const METAL = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 0.24, clearcoat: 0.5, clearcoatRoughness: 0.15 });

ENAMEL.userData.shared = METAL.userData.shared = true; // the effects never dispose these

const PI = Math.PI;
const WOOD = '#8a5a30', DARKWOOD = '#5a3619', LEATHER = '#6e3f1f', CREAM = '#f3e7cf', INK = '#1d1f23', GLASS = '#1d2b38';

// ---------- shapes ----------
const lathe = (pts, segs = 36) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
const cyl = (a, b, h, n = 20) => new THREE.CylinderGeometry(a, b, h, n);
const ball = (r, n = 28) => new THREE.SphereGeometry(r, n, Math.round(n * 0.65));
const torus = (r, t, n = 32, arc = PI * 2) => new THREE.TorusGeometry(r, t, 8, n, arc);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const tube = (pts, r, closed = false, n = 40) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n, r, 8, closed);
function outline(points, depth, bevel = 0.012) {
  const s = new THREE.Shape(); points.forEach(([x, y], k) => (k ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, -depth / 2);
  return g;
}
// A skin over cross-sections placed along x: section(u) → [x, [[z, y], …]]
function loft(section, n) {
  const pos = [], idx = []; let m = 0;
  for (let k = 0; k <= n; k++) { const [x, ring] = section(k / n); m = ring.length; for (const [z, y] of ring) pos.push(x, y, z); }
  for (let k = 0; k < n; k++) for (let j = 0; j < m - 1; j++) { const a = k * m + j, b = a + m; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------- the figures (facing +x) ----------
// k: { add(geometry, colour, position, rotation, scale), metal(…) }, c: the player's enamel colours
const FIGURES = {
  cone({ add, metal }, c) { // classic pawn
    add(lathe([[0, 0], [0.15, 0], [0.155, 0.03], [0.135, 0.06], [0.09, 0.095], [0.065, 0.19], [0.06, 0.24], [0, 0.24]]), c.main);
    metal(torus(0.152, 0.012), c.trim, [0, 0.03, 0], [PI / 2, 0, 0]);
    metal(lathe([[0, 0.235], [0.1, 0.24], [0.11, 0.255], [0.1, 0.27], [0, 0.275]]), c.trim);
    add(ball(0.098), c.main, [0, 0.355, 0]);
    metal(ball(0.022, 12), c.trim, [0, 0.458, 0]);
  },
  sphere({ add, metal }, c) { // bell
    add(lathe([[0.02, 0.37], [0.06, 0.365], [0.09, 0.33], [0.105, 0.24], [0.125, 0.14], [0.17, 0.06], [0.178, 0.035], [0.16, 0.035], [0.11, 0.14], [0, 0.3]]), c.main);
    metal(torus(0.172, 0.014, 40), c.trim, [0, 0.042, 0], [PI / 2, 0, 0]);
    metal(torus(0.109, 0.009, 36), c.trim, [0, 0.235, 0], [PI / 2, 0, 0]);
    metal(torus(0.038, 0.014, 20), c.trim, [0, 0.405, 0]);
    metal(ball(0.035, 14), c.trim, [0, 0.03, 0]);
    for (let k = 0; k < 8; k++) metal(ball(0.012, 8), c.trim, [Math.cos(k * PI / 4) * 0.127, 0.155, Math.sin(k * PI / 4) * 0.127]);
  },
  cylinder({ add, metal }, c) { // čuturica: the flat round rakija flask
    add(lathe([[0, -0.062], [0.09, -0.062], [0.135, -0.045], [0.148, 0], [0.135, 0.045], [0.09, 0.062], [0, 0.062]]), c.main, [0, 0.185, 0], [PI / 2, 0, 0]);
    metal(torus(0.15, 0.011, 40), c.trim, [0, 0.185, 0]);
    for (const s of [-1, 1]) {
      metal(torus(0.082, 0.008, 32), c.trim, [0, 0.185, s * 0.06]);
      metal(ball(0.022, 12), c.trim, [0, 0.185, s * 0.06], null, [1, 1, 0.5]);
      for (let k = 0; k < 6; k++) metal(ball(0.014, 8), c.trim, [Math.cos(k * PI / 3) * 0.052, 0.185 + Math.sin(k * PI / 3) * 0.052, s * 0.061], null, [1, 1, 0.5]);
      for (const x of [-0.065, 0.065]) add(cyl(0.02, 0.026, 0.06, 10), WOOD, [x, 0.03, s * 0.035]);
    }
    add(cyl(0.032, 0.042, 0.07), c.deep, [0, 0.355, 0]);
    metal(torus(0.036, 0.009, 20), c.trim, [0, 0.388, 0], [PI / 2, 0, 0]);
    add(cyl(0.03, 0.024, 0.05), WOOD, [0, 0.415, 0]);
    add(ball(0.028, 14), WOOD, [0, 0.445, 0]);
    add(tube([[-0.135, 0.25, 0], [-0.13, 0.35, 0.01], [-0.06, 0.43, 0.03], [0.06, 0.43, -0.03], [0.13, 0.35, -0.01], [0.135, 0.25, 0]], 0.009), LEATHER);
  },
  torus({ add, metal }, c) { // Turkish coffee in a fildžan, with a cube of ratluk on the saucer
    add(lathe([[0, 0.006], [0.1, 0.006], [0.195, 0.028], [0.198, 0.038], [0.1, 0.02], [0, 0.02]]), CREAM);
    metal(torus(0.196, 0.008, 44), c.trim, [0, 0.034, 0], [PI / 2, 0, 0]);
    add(torus(0.15, 0.007, 40), c.main, [0, 0.029, 0], [PI / 2, 0, 0], [1, 1, 0.5]);
    add(lathe([[0, 0.022], [0.062, 0.022], [0.07, 0.04], [0.112, 0.1], [0.13, 0.23], [0.118, 0.23], [0.1, 0.11], [0, 0.06]]), c.main);
    metal(torus(0.124, 0.009, 40), c.trim, [0, 0.231, 0], [PI / 2, 0, 0]);
    metal(torus(0.119, 0.006, 40), c.trim, [0, 0.14, 0], [PI / 2, 0, 0]);
    add(cyl(0.114, 0.114, 0.004, 32), '#3a1f10', [0, 0.208, 0]);
    add(torus(0.07, 0.012, 28), '#b07a45', [0, 0.209, 0], [PI / 2, 0, 0], [1, 1, 0.25]);
    metal(torus(0.05, 0.014, 20, PI * 1.25), c.trim, [0.128, 0.14, 0], [0, 0, -PI * 0.62]);
    add(box(0.045, 0.04, 0.045), '#f4b8c4', [-0.115, 0.055, 0.11], [0, 0.5, 0]);
  },
  box({ add, metal }, c) { // Kalemegdan tower with a flag
    add(lathe([[0, 0], [0.155, 0], [0.155, 0.03], [0.118, 0.07], [0.108, 0.27], [0.142, 0.31], [0.142, 0.345], [0.11, 0.345], [0.11, 0.325], [0, 0.325]], 32), c.main);
    metal(torus(0.156, 0.01), c.trim, [0, 0.02, 0], [PI / 2, 0, 0]);
    metal(torus(0.112, 0.009), c.trim, [0, 0.262, 0], [PI / 2, 0, 0]);
    for (let k = 0; k < 7; k++) { const a = (k / 7) * PI * 2; add(box(0.034, 0.055, 0.062), c.light, [Math.cos(a) * 0.127, 0.37, Math.sin(a) * 0.127], [0, -a, 0]); }
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2;
      add(box(0.02, 0.07, 0.028), INK, [Math.cos(a) * 0.108, 0.195, Math.sin(a) * 0.108], [0, -a, 0]);
    }
    for (const s of [-1, 1]) { add(box(0.056, 0.085, 0.02), DARKWOOD, [0, 0.095, s * 0.113]); metal(torus(0.032, 0.008, 16, PI), c.trim, [0, 0.135, s * 0.118]); }
    metal(cyl(0.007, 0.007, 0.2, 8), c.trim, [0, 0.42, 0]);
    add(outline([[0, 0], [0.115, -0.035], [0, -0.07]], 0.008, 0), c.main, [0.005, 0.515, 0]);
    metal(ball(0.014, 10), c.trim, [0, 0.522, 0]);
  },
  octahedron({ add, metal }, c) { // the old car
    const y = 0.035;
    add(outline([[-0.195, 0.015], [0.195, 0.015], [0.2, 0.075], [0.185, 0.1], [0.08, 0.115], [-0.18, 0.115], [-0.2, 0.09]], 0.19), c.main, [0, y, 0]);
    add(outline([[0.075, 0.11], [0.02, 0.195], [-0.135, 0.195], [-0.175, 0.11]], 0.165), c.main, [0, y, 0]);
    add(outline([[0.055, 0.12], [0.012, 0.183], [-0.05, 0.183], [-0.05, 0.12]], 0.196, 0), GLASS, [0, y, 0]);
    add(outline([[-0.062, 0.12], [-0.062, 0.183], [-0.128, 0.183], [-0.152, 0.12]], 0.196, 0), GLASS, [0, y, 0]);
    add(box(0.01, 0.075, 0.145), GLASS, [0.063, y + 0.155, 0], [0, 0, 0.58]);
    add(box(0.01, 0.07, 0.145), GLASS, [-0.172, y + 0.155, 0], [0, 0, -0.42]);
    for (const x of [-1, 1]) metal(box(0.022, 0.024, 0.225), c.chrome, [x * 0.213, y + 0.032, 0]);
    metal(box(0.012, 0.03, 0.13), c.trim, [0.208, y + 0.074, 0]);
    for (const s of [-1, 1]) {
      add(box(0.014, 0.034, 0.036), '#fff6cf', [0.209, y + 0.074, s * 0.08]);
      add(box(0.012, 0.03, 0.045), '#d3222a', [-0.21, y + 0.078, s * 0.075]);
      metal(box(0.36, 0.009, 0.004), c.trim, [0, y + 0.075, s * 0.108]);
      for (const x of [-0.12, 0.12]) { add(cyl(0.052, 0.052, 0.045, 20), INK, [x, 0.052, s * 0.095], [PI / 2, 0, 0]); metal(cyl(0.027, 0.027, 0.05, 14), c.chrome, [x, 0.052, s * 0.095], [PI / 2, 0, 0]); }
    }
    add(box(0.09, 0.018, 0.11), WOOD, [-0.06, y + 0.224, 0]); // luggage for the coast
    add(box(0.05, 0.035, 0.08), LEATHER, [-0.045, y + 0.25, 0.005]);
  },
  sajkaca({ add, metal }, c) { // šajkača: a boat-shaped cap with a deep fold along the top
    const half = 0.195;
    const cap = (grow, h) => loft((u) => {
      const x = (u * 2 - 1) * half * grow, w = Math.max(0.001, Math.sqrt(Math.max(0, 1 - Math.abs(u * 2 - 1) ** 2.6)));
      const peak = h * (0.86 + 0.14 * (u * 2 - 1) ** 2) * Math.max(0.35, w ** 0.35);
      const s = 0.125 * grow * w;
      return [x, [[-s, 0], [-s * 1.04, h * 0.4], [-s * 0.72, peak * 0.93], [-s * 0.5, peak], [-s * 0.24, peak * 0.86], [0, peak * 0.62], [s * 0.24, peak * 0.86], [s * 0.5, peak], [s * 0.72, peak * 0.93], [s * 1.04, h * 0.4], [s, 0]]];
    }, 28);
    add(cap(1, 0.23), c.main);
    add(loft((u) => { // the turned-up band
      const a = u * PI * 2, r = 1.05, cx = Math.cos(a), sz = Math.sin(a), p = 2 / 2.6;
      const X = Math.sign(cx) * Math.abs(cx) ** p * half * r, Z = Math.sign(sz) * Math.abs(sz) ** p * 0.128 * r;
      return [X, [[Z, 0], [Z, 0.075]]];
    }, 48), c.deep);
    for (const s of [-1, 1]) {
      metal(cyl(0.03, 0.03, 0.014, 18), c.trim, [0.02, 0.055, s * 0.138], [PI / 2, 0, 0]);
      add(cyl(0.017, 0.017, 0.02, 14), '#c6363c', [0.02, 0.055, s * 0.138], [PI / 2, 0, 0]);
    }
    metal(cyl(0.032, 0.032, 0.014, 18), c.trim, [half * 1.05, 0.055, 0], [0, 0, PI / 2]);
    add(cyl(0.018, 0.018, 0.02, 14), '#c6363c', [half * 1.05, 0.055, 0], [0, 0, PI / 2]);
  },
  opanak({ add, metal }, c) { // the leather shoe with the curled toe
    add(outline([[-0.17, -0.04], [-0.14, -0.072], [0.06, -0.085], [0.16, -0.045], [0.185, 0], [0.16, 0.045], [0.06, 0.085], [-0.14, 0.072], [-0.17, 0.04]], 0.034, 0.006), LEATHER, [0, 0.02, 0], [-PI / 2, 0, 0]);
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    add(loft((u) => { // one skin from the heel to the toe
      const x = -0.168 + u * 0.325, w = 0.002 + 0.083 * Math.min(1, (1 - (1 - Math.min(1, u * 4)) ** 2) ** 0.5) * (1 - smooth(0.62, 1.02, u) * 0.82);
      const h = (0.125 - 0.06 * smooth(0.42, 0.72, u) - 0.022 * smooth(0.7, 1, u)) * (0.75 + 0.25 * Math.min(1, u * 8));
      const ring = []; for (let k = 0; k <= 16; k++) { const a = (k / 16) * PI; ring.push([-Math.cos(a) * w * (1 - 0.12 * Math.sin(a) ** 3), 0.03 + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.62 * h]); }
      return [x, ring];
    }, 36), c.main);
    add(cyl(0.056, 0.056, 0.006, 28), '#24150c', [-0.088, 0.155, 0], null, [1.12, 1, 1]);
    metal(torus(0.058, 0.0095, 32), c.trim, [-0.088, 0.156, 0], [PI / 2, 0, 0], [1.12, 1, 1]);
    add(tube([[0.125, 0.052, 0], [0.17, 0.06, 0], [0.21, 0.1, 0], [0.205, 0.155, 0], [0.165, 0.17, 0], [0.145, 0.145, 0]], 0.019), c.main);
    metal(ball(0.027, 12), c.trim, [0.145, 0.142, 0]);
    // woven straps over the instep
    for (let k = 0; k < 4; k++) {
      const x = 0.0 + k * 0.032, w = 0.087 - k * 0.0095, h = 0.131 - k * 0.0165;
      metal(tube([[x - 0.016, 0.035, -w], [x - 0.008, h * 0.75, -w * 0.93], [x, h + 0.012, -w * 0.3], [x, h + 0.012, w * 0.3], [x - 0.008, h * 0.75, w * 0.93], [x - 0.016, 0.035, w]], 0.007), c.trim);
    }
  },
  gusle({ add, metal }, c) { // the one-string fiddle with a carved horse's head
    add(ball(0.125), c.main, [0, 0.135, 0], null, [1, 1.08, 0.5]);
    for (const s of [-1, 1]) {
      add(cyl(0.097, 0.097, 0.012, 30), CREAM, [0, 0.14, s * 0.06], [PI / 2, 0, 0]);
      metal(torus(0.099, 0.009, 32), c.trim, [0, 0.14, s * 0.063]);
      for (const [x, y] of [[-0.045, 0.17], [0.045, 0.17], [-0.045, 0.105], [0.045, 0.105]]) add(cyl(0.011, 0.011, 0.014, 10), INK, [x, y, s * 0.061], [PI / 2, 0, 0]);
      metal(cyl(0.004, 0.004, 0.34, 6), c.chrome, [0, 0.29, s * 0.052], [-s * 0.13, 0, 0]);
      add(box(0.06, 0.014, 0.02), DARKWOOD, [0, 0.15, s * 0.07]);
    }
    add(cyl(0.022, 0.028, 0.23, 14), WOOD, [0, 0.36, 0]);
    metal(torus(0.026, 0.007, 18), c.trim, [0, 0.29, 0], [PI / 2, 0, 0]);
    add(outline([[-0.028, 0], [0.026, 0], [0.024, 0.04], [0.052, 0.034], [0.098, 0.006], [0.116, 0.022], [0.108, 0.05], [0.055, 0.1], [0.036, 0.14], [0.018, 0.108], [-0.02, 0.09], [-0.036, 0.045]], 0.034, 0.008), c.main, [0, 0.455, 0]);
    metal(tube([[-0.036, 0.46, 0], [-0.046, 0.5, 0], [-0.03, 0.548, 0], [0.012, 0.573, 0]], 0.012, false, 16), c.trim);
    for (const s of [-1, 1]) metal(ball(0.009, 8), c.trim, [0.048, 0.528, s * 0.026]);
    metal(cyl(0.008, 0.008, 0.12, 8), c.trim, [0, 0.415, 0], [PI / 2, 0, 0]);
  },
  truba({ add, metal }, c) { // a Guča trumpet, raised to play
    const tilt = 0.32, put = (x, y, z = 0) => [x * Math.cos(tilt) - y * Math.sin(tilt), 0.24 + x * Math.sin(tilt) + y * Math.cos(tilt), z];
    add(cyl(0.03, 0.075, 0.05, 20), c.deep, [0, 0.025, 0]);
    metal(cyl(0.014, 0.018, 0.17, 12), c.trim, [0, 0.12, 0]);
    const flare = lathe([[0.02, -0.16], [0.023, -0.05], [0.034, 0.03], [0.06, 0.085], [0.108, 0.12], [0.1, 0.118], [0.05, 0.08], [0.018, 0]], 32);
    add(flare, c.main, put(0.09, 0.035), [0, 0, tilt - PI / 2]);
    metal(torus(0.107, 0.01, 36), c.trim, put(0.21, 0.035), [0, PI / 2, tilt], null, 'ZXY');
    const loop = [[-0.19, -0.045], [-0.1, -0.045], [0.06, -0.045], [0.11, -0.025], [0.11, 0.015], [0.07, 0.035], [-0.1, 0.035], [-0.15, 0.03], [-0.155, -0.005], [-0.1, -0.014], [0.03, -0.014]].map(([x, y], k) => put(x, y, k > 6 ? 0.012 : 0));
    metal(tube(loop, 0.0125, false, 70), c.trim);
    metal(cyl(0.024, 0.013, 0.035, 14), c.trim, put(-0.205, -0.045), [0, 0, tilt + PI / 2]);
    for (let k = 0; k < 3; k++) {
      add(cyl(0.021, 0.021, 0.115, 14), c.main, put(-0.045 + k * 0.045, -0.002, 0.004), [0, 0, tilt]);
      metal(cyl(0.023, 0.023, 0.012, 14), c.trim, put(-0.045 + k * 0.045, 0.058, 0.004), [0, 0, tilt]);
      metal(cyl(0.007, 0.007, 0.035, 8), c.trim, put(-0.045 + k * 0.045, 0.078, 0.004), [0, 0, tilt]);
      add(cyl(0.016, 0.016, 0.009, 12), CREAM, put(-0.045 + k * 0.045, 0.097, 0.004), [0, 0, tilt]);
    }
  },
  tesla({ add, metal }, c) { // Tesla coil
    add(cyl(0.12, 0.15, 0.05, 32), c.main, [0, 0.025, 0]);
    metal(torus(0.137, 0.009), c.trim, [0, 0.05, 0], [PI / 2, 0, 0]);
    for (let k = 0; k < 3; k++) metal(torus(0.095 + k * 0.013, 0.006, 32), '#e08a4a', [0, 0.062 + k * 0.016, 0], [PI / 2, 0, 0]);
    const pts = []; for (let k = 0; k <= 32; k++) pts.push([k % 2 ? 0.052 : 0.045, 0.05 + k * 0.0078]);
    metal(lathe([[0, 0.05], ...pts, [0, 0.3]], 24), '#d9803f');
    metal(cyl(0.028, 0.05, 0.03, 20), c.trim, [0, 0.31, 0]);
    add(torus(0.105, 0.045, 40), c.main, [0, 0.36, 0], [PI / 2, 0, 0]);
    metal(torus(0.151, 0.006, 40), c.trim, [0, 0.36, 0], [PI / 2, 0, 0]);
    metal(cyl(0.07, 0.07, 0.03, 24), c.trim, [0, 0.365, 0]);
    metal(ball(0.03, 16), c.trim, [0, 0.42, 0]);
    for (const [a, s] of [[0.4, 1.3], [2.5, 1.15], [4.6, 1.25]]) { // sparks
      const g = outline([[0, 0], [0.035, 0.03], [0.026, 0.036], [0.062, 0.075], [0.02, 0.046], [0.03, 0.038], [-0.006, 0.006]], 0.016, 0);
      add(g, '#7fd0ff', [Math.cos(a) * 0.13, 0.385, -Math.sin(a) * 0.13], [0, a, 0], s);
    }
  },
  avala({ add, metal }, c) { // the Avala TV tower on its three legs
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * PI * 2 + PI / 2;
      add(tube([[Math.cos(a) * 0.135, 0, Math.sin(a) * 0.135], [Math.cos(a) * 0.07, 0.09, Math.sin(a) * 0.07], [0, 0.185, 0]], 0.02, false, 10), c.main);
      metal(ball(0.027, 12), c.trim, [Math.cos(a) * 0.135, 0.012, Math.sin(a) * 0.135], null, [1, 0.6, 1]);
    }
    add(cyl(0.027, 0.036, 0.22, 3), c.main, [0, 0.26, 0]);
    metal(torus(0.042, 0.009, 24), c.trim, [0, 0.175, 0], [PI / 2, 0, 0]);
    add(lathe([[0, 0.335], [0.04, 0.34], [0.085, 0.37], [0.088, 0.385], [0, 0.385]], 28), c.main);
    add(cyl(0.083, 0.083, 0.028, 28), GLASS, [0, 0.398, 0]);
    metal(torus(0.087, 0.008, 32), c.trim, [0, 0.413, 0], [PI / 2, 0, 0]);
    add(lathe([[0, 0.455], [0.045, 0.452], [0.055, 0.43], [0.084, 0.414], [0, 0.414]], 28), c.main);
    for (let k = 0; k < 4; k++) add(cyl(0.012 - k * 0.002, 0.013 - k * 0.002, 0.036, 10), k % 2 ? '#f5f5f5' : '#d3222a', [0, 0.472 + k * 0.034, 0]);
  },
  cevapi({ add, metal }, c) { // ćevapi in lepinja, with onion and kajmak
    add(lathe([[0, 0.004], [0.11, 0.004], [0.19, 0.045], [0.196, 0.06], [0.18, 0.056], [0.115, 0.022], [0, 0.022]], 44), c.main);
    metal(torus(0.193, 0.01, 44), c.trim, [0, 0.058, 0], [PI / 2, 0, 0]);
    add(ball(0.125), '#e6b26a', [-0.02, 0.035, -0.01], null, [1, 0.33, 0.95]);
    for (let k = 0; k < 5; k++) add(new THREE.CapsuleGeometry(0.021, 0.12, 4, 12), k % 2 ? '#6b3419' : '#7b3f20', [-0.09 + k * 0.043, 0.085 + (k % 2) * 0.006, 0.015], [PI / 2, 0, (k - 2) * 0.05]);
    for (const [x, z, r] of [[-0.07, 0.01, 0.3], [0.015, 0.02, -0.2]]) add(new THREE.CapsuleGeometry(0.021, 0.11, 4, 12), '#74391c', [x + 0.02, 0.125, z], [PI / 2, 0, r]);
    add(ball(0.115), '#dda052', [-0.045, 0.118, -0.085], [-0.75, 0, 0.08], [1, 0.36, 0.92]);
    for (let k = 0; k < 9; k++) add(box(0.022, 0.014, 0.018), '#fdf7ee', [0.105 + (k % 3) * 0.022 - 0.01, 0.05 + (k % 2) * 0.012, -0.04 + Math.floor(k / 3) * 0.035], [0.2 * k, k, 0.1 * k]);
    add(ball(0.033, 14), '#fffaf0', [0.045, 0.058, 0.118], null, [1.2, 0.7, 1]);
    metal(cyl(0.005, 0.005, 0.12, 6), c.trim, [0.02, 0.17, 0.01], [0, 0, 0.12]);
    metal(ball(0.012, 8), c.trim, [0.013, 0.232, 0.01]);
  },
  lopta({ add, metal }, c) { // basketball
    metal(lathe([[0, 0], [0.095, 0], [0.09, 0.015], [0.05, 0.03], [0.06, 0.055], [0.05, 0.06], [0, 0.03]]), c.trim);
    add(ball(0.15, 36), c.main, [0, 0.195, 0]);
    const seam = (rot, r = 0.1505, pos = [0, 0.195, 0]) => add(torus(r, 0.0055, 44), c.line, pos, rot);
    seam([PI / 2, 0, 0]); seam([0, 0.4, 0]); 
    const t = 0.4 + PI / 2;
    for (const s of [-1, 1]) seam([0, t, 0], 0.118, [Math.cos(0.4) * 0.093 * s * 1, 0.195, -Math.sin(0.4) * 0.093 * s]);
  },
};

// ---------- building a piece ----------
const lum = (hex) => { const n = parseInt(String(hex).slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const mix = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
function palette(color) {
  const l = lum(color);
  const warm = ['#FDD835', '#FB8C00'].includes(String(color).toUpperCase());
  return {
    main: color,
    deep: mix(color, '#000000', l > 0.9 ? 0.25 : 0.45), // folds and shaded parts
    light: mix(color, '#ffffff', l < 0.25 ? 0.18 : 0.35),
    trim: warm ? '#f2f4f7' : '#eebb48', // gold would disappear on yellow and orange: those get silver
    chrome: '#e6eaef',
    line: l < 0.3 ? '#e8b84a' : INK, // seams that show on dark colours too
  };
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function collector() {
  const parts = { enamel: [], metal: [] };
  const push = (list) => (geo, color, pos = null, rot = null, scale = null, order = 'XYZ') => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    _q.setFromEuler(_e.set(...(rot || [0, 0, 0]), order));
    const s = scale == null ? [1, 1, 1] : typeof scale === 'number' ? [scale, scale, scale] : scale;
    g.applyMatrix4(_m.compose(new THREE.Vector3(...(pos || [0, 0, 0])), _q, new THREE.Vector3(...s)));
    const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) c.toArray(arr, k * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    list.push(g);
  };
  return { parts, kit: { add: push(parts.enamel), metal: push(parts.metal) } };
}
const cache = new Map(); // "kind#colour" → merged geometries, shared by the board and the small pictures
function geometries(kind, color) {
  const key = `${kind}${color}`;
  if (cache.has(key)) return cache.get(key);
  const c = palette(color);
  const build = (fn) => {
    const { parts, kit } = collector(); fn(kit);
    const merged = [parts.enamel, parts.metal].map((list) => { const g = list.length ? mergeGeometries(list) : null; list.forEach((x) => x.dispose()); return g; });
    return merged;
  };
  const out = {
    body: build((k) => (FIGURES[kind] || FIGURES.cone)(k, c)),
    base: build(({ add, metal }) => {
      add(lathe([[0, 0], [0.205, 0], [0.215, 0.012], [0.212, 0.035], [0.185, 0.055], [0, 0.055]], 44), c.main);
      metal(torus(0.19, 0.011, 44), c.trim, [0, 0.053, 0], [PI / 2, 0, 0]);
    }),
  };
  cache.set(key, out);
  return out;
}

export const BODY_Y = 0.05; // where the figure stands on its base
export function buildPiece(kind, color) {
  const geo = geometries(kind, color);
  const group = (list) => {
    const g = new THREE.Group();
    list.forEach((x, k) => { if (!x) return; const m = new THREE.Mesh(x, k ? METAL : ENAMEL); m.castShadow = true; m.receiveShadow = k === 0; g.add(m); });
    return g;
  };
  const piece = new THREE.Group(), body = group(geo.body);
  body.position.y = BODY_Y;
  piece.add(group(geo.base), body);
  piece.userData.body = body;
  piece.userData.kind = kind;
  return piece;
}

// ---------- idle movement (only the player whose turn it is) ----------
// Each piece has its own little habit; amounts are small, and `k` eases it in and out.
const HABITS = {
  sphere: (b, t, k) => { b.rotation.x = Math.sin(t * 3.4) * 0.13 * k; },                                       // the bell rings
  octahedron: (b, t, k) => { b.position.y += Math.abs(Math.sin(t * 9)) * 0.006 * k; b.rotation.z = Math.sin(t * 1.7) * 0.03 * k; }, // engine running
  lopta: (b, t, k) => { b.position.y += Math.abs(Math.sin(t * 3.2)) * 0.07 * k; b.rotation.y = t * 0.6 * k; },  // dribbling
  truba: (b, t, k) => { b.rotation.z = Math.sin(t * 2.6) * 0.09 * k; },                                          // playing
  gusle: (b, t, k) => { b.rotation.z = Math.sin(t * 1.8) * 0.07 * k; },
  tesla: (b, t, k) => { b.rotation.y = Math.sin(t * 0.9) * 0.6 * k; },
};
export function idle(piece, t, active) {
  const b = piece.userData.body, u = piece.userData;
  u.idle = Math.max(0, Math.min(1, (u.idle || 0) + (active ? 0.04 : -0.08)));
  if (!u.idle && !u.moved) return;
  const k = u.idle;
  b.position.y = BODY_Y + (0.035 + Math.sin(t * 2.8) * 0.02) * k;
  b.rotation.set(0, 0, 0);
  const habit = HABITS[u.kind] || ((o, s, a) => { o.rotation.z = Math.sin(s * 2) * 0.045 * a; o.rotation.y = Math.sin(s * 0.8) * 0.12 * a; });
  if (k) habit(b, t, k);
  u.moved = k > 0;
}
