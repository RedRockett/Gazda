// Set dressing around the table for each scene: props on the floor where the camera can see them,
// a backdrop on the horizon, things that always move a little (smoke, waves, lights), and now and
// then a small event (a cat strolls past, a skier, a dolphin, a jackpot…). Everything is generated in code.
import * as THREE from 'three';

const FLOOR = -4.5; // top of the deck / floor the table stands on
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// ---------- materials and simple shapes ----------
const mats = new Map();
function M(color, o = {}) {
  const key = color + JSON.stringify(o);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...o }));
  return mats.get(key);
}
function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent?.add(m);
  return m;
}
const box = (w, h, d, mat, x, y, z, p) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, p);
const cyl = (rt, rb, h, mat, x, y, z, p, seg = 10) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, p);
const cone = (r, h, mat, x, y, z, p, seg = 8) => mesh(new THREE.ConeGeometry(r, h, seg), mat, x, y, z, p);
const ball = (r, mat, x, y, z, p, seg = 10) => mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)), mat, x, y, z, p);
const at = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };
const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
const faceCentre = (x, z) => Math.atan2(-x, -z); // rotation.y that turns an object's +z towards the table

function glowSprite(tex, color, size, parent) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, fog: false }));
  s.scale.setScalar(size); s.userData.dynamic = true;
  parent?.add(s);
  return s;
}

// ---------- furniture and people ----------
function chair(style = 'wood') {
  const g = new THREE.Group();
  const c = { wood: '#8a5a34', metal: '#3c3f45', white: '#f2efe8', red: '#9e2a2b', rattan: '#c8a26a' }[style] || '#8a5a34';
  const m = M(c);
  box(1.5, 0.16, 1.5, m, 0, 1.75, 0, g);
  box(1.5, 1.7, 0.14, m, 0, 2.6, -0.68, g);
  for (const [x, z] of [[-0.62, -0.62], [0.62, -0.62], [-0.62, 0.62], [0.62, 0.62]]) cyl(0.07, 0.07, 1.75, m, x, 0.88, z, g, 6);
  return g;
}
function person({ shirt = '#2f5d8a', pants = '#2a2a33', skin = '#e2b48f', hair = '#3a2a1e', hat = null } = {}) {
  const g = new THREE.Group();
  cyl(0.22, 0.26, 1.6, M(pants), 0, 0.8, 0, g, 8);
  const body = cyl(0.42, 0.36, 1.5, M(shirt), 0, 2.35, 0, g, 10); body.name = 'body';
  const head = ball(0.32, M(skin), 0, 3.4, 0, g, 12); head.name = 'head';
  ball(0.33, M(hair), 0, 3.52, -0.05, g, 10).scale.set(1, 0.7, 1);
  if (hat === 'šajkača') { box(0.62, 0.2, 0.34, M('#4a3d2c'), 0, 3.75, 0, g); }
  if (hat === 'chef') cyl(0.28, 0.24, 0.5, M('#ffffff'), 0, 3.95, 0, g, 10);
  for (const s of [-1, 1]) { const arm = cyl(0.11, 0.11, 1.2, M(shirt), s * 0.5, 2.4, 0, g, 6); arm.name = s < 0 ? 'armL' : 'armR'; }
  return g;
}
function cat(color = '#d98c3a') {
  const g = new THREE.Group(), m = M(color);
  const body = ball(0.5, m, 0, 0.55, 0, g, 10); body.scale.set(0.7, 0.7, 1.4);
  ball(0.33, m, 0, 0.95, 0.68, g, 10);
  for (const s of [-1, 1]) cone(0.1, 0.22, m, s * 0.17, 1.25, 0.7, g, 4);
  for (const [x, z] of [[-0.2, 0.4], [0.2, 0.4], [-0.2, -0.4], [0.2, -0.4]]) cyl(0.07, 0.07, 0.4, m, x, 0.2, z, g, 5);
  const tail = cyl(0.05, 0.07, 0.9, m, 0, 0.95, -0.85, g, 5); tail.rotation.x = -0.7; tail.name = 'tail';
  return g;
}
function bird(color = '#8e96a3', wing = '#6f7784') {
  const g = new THREE.Group();
  const body = ball(0.22, M(color), 0, 0, 0, g, 8); body.scale.set(0.8, 0.8, 1.5);
  ball(0.14, M(color), 0, 0.12, 0.3, g, 8);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.28), M(wing, { side: THREE.DoubleSide }));
    w.geometry.translate(s * 0.3, 0, 0); w.position.y = 0.05; w.name = s < 0 ? 'wingL' : 'wingR'; g.add(w);
  }
  return g;
}
function flap(b, t, speed = 18) { const a = Math.sin(t * speed) * 0.8; b.getObjectByName('wingL').rotation.z = a; b.getObjectByName('wingR').rotation.z = -a; }
function tree(x, z, s = 1, colors = ['#4f8f3f', '#5c9c48', '#3e7d39'], parent, y = FLOOR) {
  cyl(0.25 * s, 0.35 * s, 3 * s, M('#6b4a2e'), x, y + 1.5 * s, z, parent, 6);
  const c = mesh(new THREE.IcosahedronGeometry(1.7 * s, 0), M(pick(colors)), x, y + 3.8 * s, z, parent);
  c.scale.y = 1.15;
}
function pine(x, z, s = 1, snowy = false, parent, y = FLOOR) {
  cyl(0.2 * s, 0.25 * s, 1.2 * s, M('#5b3d26'), x, y + 0.6 * s, z, parent, 6);
  for (let k = 0; k < 3; k++) cone((1.9 - k * 0.5) * s, 2.2 * s, M(snowy && k === 2 ? '#e9f0f4' : '#2f5d3a'), x, y + (1.9 + k * 1.2) * s, z, parent, 8);
  if (snowy) cone(1.95 * s, 0.5 * s, M('#f4f7f9'), x, y + 1.25 * s, z, parent, 8);
}
function palm(x, z, s = 1, parent) {
  const g = new THREE.Group(); g.position.set(x, FLOOR, z);
  let px = 0, py = 0;
  for (let k = 0; k < 7; k++) { const seg = cyl(0.22 * s, 0.26 * s, 1.1 * s, M('#8a6a45'), px, py + 0.55 * s, 0, g, 7); seg.rotation.z = -0.06 * k; px += 0.09 * k * s; py += 1.05 * s; }
  const crown = new THREE.Group(); crown.position.set(px, py, 0); crown.name = 'crown'; g.add(crown);
  for (let k = 0; k < 7; k++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.45 * s, 3.2 * s, 4), M('#3f7d3a'));
    leaf.scale.z = 0.25; leaf.geometry.translate(0, 1.6 * s, 0);
    leaf.rotation.set(1.15, (k / 7) * Math.PI * 2, 0, 'YXZ');
    crown.add(leaf);
  }
  parent?.add(g);
  return g;
}
// a gable roof: a triangular prism over a w × d footprint
function gableRoof(w, d, rh, mat) {
  const sh = new THREE.Shape([new THREE.Vector2(-w * 0.56, 0), new THREE.Vector2(w * 0.56, 0), new THREE.Vector2(0, rh)]);
  const g = new THREE.ExtrudeGeometry(sh, { depth: d * 1.08, bevelEnabled: false });
  g.translate(0, 0, -d * 0.54);
  return new THREE.Mesh(g, mat);
}
function house(w, h, d, wall, roof, parent, x, z, ry = 0, y = FLOOR) {
  const g = new THREE.Group(); at(g, x, y, z, ry);
  box(w, h, d, M(wall), 0, h / 2, 0, g);
  const r = gableRoof(w, d, w * 0.42, M(roof)); r.position.y = h; g.add(r);
  for (const s of [-1, 1]) box(w * 0.18, h * 0.28, 0.05, M('#ffe7a6', { emissive: '#7a5a1a', emissiveIntensity: 0.25 }), s * w * 0.25, h * 0.55, d / 2 + 0.03, g);
  parent?.add(g);
  return g;
}

// A smoke / steam emitter: soft sprites that rise, grow and fade
function smoke(world, tex, x, y, z, { color = '#d8d8d8', rate = 3, life = 4, size = 1.4, rise = 1.4, opacity = 0.45 } = {}) {
  const pool = [];
  for (let i = 0; i < Math.ceil(rate * life) + 1; i++) {
    const s = glowSprite(tex, color, size, world);
    s.material.opacity = 0; s.userData.age = (i / rate) % life; s.userData.dx = rand(-0.3, 0.3);
    pool.push(s);
  }
  return (dt) => {
    for (const s of pool) {
      const u = s.userData; u.age = (u.age + dt) % life;
      const k = u.age / life;
      s.position.set(x + u.dx * k * 3, y + k * rise * life, z + k * 0.6);
      s.scale.setScalar(size * (0.5 + k * 1.6));
      s.material.opacity = opacity * Math.sin(k * Math.PI);
    }
  };
}

// A distant city skyline with lit windows, as a ring of blocks
function windowTex(lit = 0.35, night = true) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = night ? '#1b1f2e' : '#c9ccd2'; x.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 14; j++) {
    x.fillStyle = Math.random() < lit ? (night ? pick(['#ffd88a', '#ffe8b8', '#bfe0ff']) : '#8fb2d4') : (night ? '#262b3d' : '#9aa6b4');
    x.fillRect(4 + i * 10, 4 + j * 9, 6, 6);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  return t;
}
// By day the towers are pale; this value (0..1, set by daylight.js) fades them to dark towers with lit windows
export const skylineNight = { value: 0 };
function towerMaterial(map, nightMap) {
  const m = new THREE.MeshBasicMaterial({ map, fog: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = skylineNight; sh.uniforms.nightMap = { value: nightMap };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight; uniform sampler2D nightMap;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(nightMap, vMapUv).rgb, uNight);');
  };
  m.customProgramCacheKey = () => 'tower-night';
  return m;
}
function skyline(parent, { r0 = 70, r1 = 120, n = 70, base = -5.2, hMin = 6, hMax = 30, night = true, arc = [0, Math.PI * 2] } = {}) {
  const texs = [windowTex(night ? 0.35 : 0.5, night), windowTex(night ? 0.22 : 0.5, night), windowTex(night ? 0.5 : 0.5, night)];
  const darks = night ? null : [windowTex(0.4, true), windowTex(0.25, true)];
  darks?.forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  for (let i = 0; i < n; i++) {
    const a = rand(arc[0], arc[1]), r = rand(r0, r1);
    const [x, z] = polar(a, r), h = rand(hMin, hMax) * (Math.random() < 0.12 ? 1.8 : 1), w = rand(4, 9);
    const tex = pick(texs).clone(); tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(Math.max(1, w / 5), Math.max(1, h / 8));
    const b = box(w, h, w, darks ? towerMaterial(tex, darks[i % 2]) : new THREE.MeshBasicMaterial({ map: tex, fog: true }), x, base + h / 2, z, parent);
    b.rotation.y = -a;
  }
}

// ======================= the scenes =======================
export function buildScenery({ world, group, preset, glow, ground, R = 27 }) {
  const consts = []; // updaters that always run
  const active = []; // running events
  const events = []; // [name, start()] for this scene
  let lastEvent = '';
  const play = (dur, step, end) => active.push({ t: 0, dur, step, end });
  const dyn = (o) => { o.userData.dynamic = true; world.add(o); return o; };
  const remove = (o) => { world.remove(o); o.traverse((m) => { if (m.isSprite) m.material.dispose(); }); };

  // chairs around the table, a little different per scene
  const chairStyle = { terrace: 'white', kafana: 'wood', winter: 'wood', beach: 'rattan', casino: 'red', splav: 'wood', selo: 'wood', rooftop: 'metal' }[preset] || 'wood';
  for (const a of [0.25, 1.85, 3.45, 5.0]) {
    const [x, z] = polar(a, 12.6);
    group.add(at(chair(chairStyle), x, FLOOR, z, faceCentre(x, z) + Math.PI));
  }

  // ---- a walker: something that crosses the floor along a path (cat, waiter, chickens…) ----
  function stroll(obj, path, dur, { bob = 0.06, speed = 9, onStep } = {}) {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, FLOOR, z)));
    obj.position.copy(curve.getPointAt(0)); // start on the path, not in the middle of the board
    dyn(obj);
    play(dur, (k, dt, t) => {
      const p = curve.getPointAt(k), q = curve.getPointAt(Math.min(1, k + 0.01));
      obj.position.set(p.x, FLOOR + Math.abs(Math.sin(t * speed)) * bob, p.z);
      obj.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
      onStep?.(obj, k, t);
    }, () => remove(obj));
  }
  // ---- a flyer: birds, planes… on a path in the air ----
  function fly(obj, path, dur, onStep) {
    const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
    obj.position.copy(curve.getPointAt(0)); obj.lookAt(curve.getPointAt(0.01));
    dyn(obj);
    play(dur, (k, dt, t) => {
      const p = curve.getPointAt(k), q = curve.getPointAt(Math.min(1, k + 0.01));
      obj.position.copy(p); obj.lookAt(q);
      onStep?.(obj, k, t);
    }, () => remove(obj));
  }
  const side = () => (Math.random() < 0.5 ? -1 : 1);

  switch (preset) {
    // ---------------- Terrace: a sunny Belgrade terrace ----------------
    case 'terrace': {
      // flower boxes with red geraniums along the railing, a side table with coffee, a bicycle
      for (let s = -R + 3; s <= R - 3; s += 6) for (const [x, z] of [[s, -R + 0.8], [-R + 0.8, s], [R - 0.8, s]]) {
        box(x === s ? 3.4 : 0.9, 0.8, x === s ? 0.9 : 3.4, M('#8b5a3a'), x, FLOOR + 3.0, z, group);
        for (let k = 0; k < 5; k++) ball(0.32, M(pick(['#d6333b', '#e84a5f', '#f2f2f2', '#c62a6a'])), x + (x === s ? (k - 2) * 0.65 : 0), FLOOR + 3.55, z + (x === s ? 0 : (k - 2) * 0.65), group, 6);
      }
      const side1 = new THREE.Group(); at(side1, -15.5, FLOOR, -8);
      cyl(1.2, 1.2, 0.12, M('#f2efe8'), 0, 3.1, 0, side1, 20); cyl(0.1, 0.1, 3.1, M('#3c3f45'), 0, 1.55, 0, side1, 6);
      cyl(0.18, 0.14, 0.35, M('#ffffff'), 0.3, 3.35, 0.2, side1, 10); cyl(0.12, 0.12, 0.5, M('#d9e6f2', { transparent: true, opacity: 0.6 }), -0.3, 3.4, -0.2, side1, 8);
      group.add(side1);
      // a parasol
      const umb = new THREE.Group(); at(umb, 16, FLOOR, -9);
      cyl(0.08, 0.08, 8, M('#e9e4d8'), 0, 4, 0, umb, 6);
      const top = cone(4.2, 1.4, M('#c8343a'), 0, 8.3, 0, umb, 8); top.rotation.y = 0.2;
      group.add(umb);
      // Belgrade on the horizon and trees beyond the railing
      skyline(group, { r0: 85, r1: 140, n: 50, night: false, hMin: 8, hMax: 26, base: -5.2 });
      for (let i = 0; i < 20; i++) { const [x, z] = polar(rand(0, Math.PI * 2), rand(32, 55)); tree(x, z, rand(1.2, 2.2), undefined, group, -5.2); }
      // a Serbian flag on a pole, waving
      const pole = new THREE.Group(); at(pole, -R + 1.5, FLOOR, -R + 1.5);
      cyl(0.1, 0.12, 14, M('#dddddd'), 0, 7, 0, pole, 6); group.add(pole);
      const flagGeo = new THREE.PlaneGeometry(4.2, 2.8, 12, 4); flagGeo.translate(2.1, 0, 0);
      const flagTex = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = 96; c.height = 64; const x = c.getContext('2d'); [['#c6363c', 0], ['#0c4076', 21], ['#ffffff', 42]].forEach(([col, y]) => { x.fillStyle = col; x.fillRect(0, y, 96, 22); }); return c; })());
      flagTex.colorSpace = THREE.SRGBColorSpace;
      const flag = dyn(mesh(flagGeo, new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.9 }), -R + 1.5, FLOOR + 12.4, -R + 1.5));
      const fp = flagGeo.attributes.position, fx = Float32Array.from(fp.array);
      consts.push((dt, t) => { for (let i = 0; i < fp.count; i++) { const x0 = fx[i * 3]; fp.array[i * 3 + 2] = Math.sin(x0 * 1.6 - t * 4) * 0.25 * (x0 / 4.2); } fp.needsUpdate = true; flag.geometry.computeVertexNormals(); });
      // butterflies over the flower boxes
      const flies = [];
      for (let i = 0; i < 4; i++) { const b = dyn(bird(pick(['#ffd23f', '#ffffff', '#ff9b3f']), pick(['#ffd23f', '#ffe9a8']))); b.scale.setScalar(0.6); b.userData = { ...b.userData, ph: rand(0, 6), c: polar(rand(0, Math.PI * 2), rand(14, 22)) }; flies.push(b); }
      consts.push((dt, t) => flies.forEach((b) => { const u = b.userData, a = t * 0.35 + u.ph; b.position.set(u.c[0] + Math.cos(a) * 3, FLOOR + 3.5 + Math.sin(t * 1.7 + u.ph) * 0.8, u.c[1] + Math.sin(a * 1.3) * 3); b.rotation.y = a; flap(b, t + u.ph, 22); }));
      events.push(['cat', () => { const s = side(); stroll(cat(pick(['#d98c3a', '#3a3a3a', '#e8e2d8', '#8a7a6a'])), [[s * 26, -14], [s * 16, -12], [s * 12, -4], [s * 13, 6], [s * 26, 10]], 16, { onStep: (o, k, t) => { o.getObjectByName('tail').rotation.z = Math.sin(t * 3) * 0.5; } }); }]);
      events.push(['pigeons', () => { for (let i = 0; i < 5; i++) { const b = bird(); b.scale.setScalar(1.3); const s = side(), z0 = rand(-14, -6); fly(b, [[s * 60, 20, z0 - 20], [s * 18, 4, z0], [s * 14, FLOOR + 0.4 + i * 0.05, z0 + i * 1.2], [s * 14, FLOOR + 0.4, z0 + i * 1.2], [-s * 20, 14, z0 + 10], [-s * 70, 30, z0 + 30]], 14 + i * 0.4, (o, k, t) => { if (k < 0.3 || k > 0.62) flap(o, t, 16); }); } }]);
      break;
    }
    // ---------------- Kafana: evening in a kafana garden ----------------
    case 'kafana': {
      const tex = glow;
      // a tamburica band on a little stage
      const stage = new THREE.Group(); at(stage, 0, FLOOR, -19);
      box(12, 0.5, 5, M('#5b3a24'), 0, 0.25, 0, stage);
      const band = [];
      [['#7a1f1f', -3.5], ['#1f3a7a', 0], ['#2a2a2a', 3.5]].forEach(([shirt, x], i) => {
        const p = person({ shirt, hat: i === 1 ? 'šajkača' : null }); at(p, x, 0.5, 0); stage.add(p);
        const inst = i === 2 ? box(0.9, 1.9, 0.5, M('#a8743c'), 0.5, 2.0, 0.6, p) : box(0.8, 0.35, 0.25, M('#c8924c'), 0, 2.4, 0.55, p);
        inst.rotation.z = i === 2 ? 0.15 : -0.5;
        band.push(p);
      });
      stage.userData.dynamic = true; world.add(stage);
      consts.push((dt, t) => band.forEach((p, i) => { p.rotation.z = Math.sin(t * 2.2 + i) * 0.06; p.getObjectByName('armR').rotation.x = Math.sin(t * 9 + i) * 0.4; }));
      // a grill with glowing coals and smoke (ćevapi!)
      const grill = new THREE.Group(); at(grill, 17, FLOOR, -9);
      box(3, 2.4, 1.6, M('#2b2b2b'), 0, 1.2, 0, grill); box(2.8, 0.1, 1.4, M('#ff6a1a', { emissive: '#ff4a00', emissiveIntensity: 1.2 }), 0, 2.45, 0, grill);
      group.add(grill);
      const coal = glowSprite(tex, '#ff7a2a', 3.5, world); coal.position.set(17, FLOOR + 2.8, -9);
      consts.push((dt, t) => { coal.material.opacity = 0.55 + Math.sin(t * 13) * 0.08 + Math.sin(t * 5.3) * 0.08; });
      consts.push(smoke(world, tex, 17, FLOOR + 3, -9, { color: '#bfb6ad', rate: 2.5, life: 5, size: 1.6, rise: 1.2, opacity: 0.3 }));
      // barrels and lanterns
      for (const [x, z] of [[-16, -10], [-17.5, -7.5], [19, 6]]) cyl(1, 1, 2.4, M('#7a4a28'), x, FLOOR + 1.2, z, group, 12);
      for (const [x, z] of [[-14, -14], [14, -15], [-21, 4]]) { cyl(0.08, 0.08, 6, M('#2b2b2b'), x, FLOOR + 3, z, group, 6); const l = glowSprite(tex, '#ffcf7a', 3, world); l.position.set(x, FLOOR + 6.2, z); }
      // fireflies over the grass
      const ff = [];
      for (let i = 0; i < 26; i++) { const s = glowSprite(tex, '#e8ff8a', 0.5, world); s.userData.c = polar(rand(0, Math.PI * 2), rand(14, 26)); s.userData.ph = rand(0, 9); ff.push(s); }
      consts.push((dt, t) => ff.forEach((s) => { const u = s.userData; s.position.set(u.c[0] + Math.sin(t * 0.4 + u.ph) * 2, FLOOR + 2 + Math.sin(t * 0.7 + u.ph) * 1.2, u.c[1] + Math.cos(t * 0.3 + u.ph) * 2); s.material.opacity = Math.max(0, Math.sin(t * 1.5 + u.ph * 3)) * 0.9; }));
      skyline(group, { r0: 90, r1: 140, n: 40, night: true, hMin: 6, hMax: 20 });
      events.push(['waiter', () => { const s = side(); const w = person({ shirt: '#ffffff', pants: '#1a1a1a' }); box(1.2, 0.08, 1.2, M('#b8b8b8', { metalness: 0.6, roughness: 0.3 }), 0.6, 2.9, 0.5, w); cyl(0.16, 0.13, 0.5, M('#d9a54a'), 0.6, 3.2, 0.5, w, 8); stroll(w, [[s * 24, -16], [s * 14, -12], [s * 12, 0], [s * 15, 10], [s * 26, 14]], 15, { bob: 0.08, speed: 7 }); }]);
      events.push(['cat', () => { const s = side(); stroll(cat('#2b2b2b'), [[s * 26, 8], [s * 13, 4], [s * 12, -6], [s * 22, -16], [s * 30, -20]], 14, { onStep: (o, k, t) => { o.getObjectByName('tail').rotation.z = Math.sin(t * 3) * 0.5; } }); }]);
      break;
    }
    // ---------------- Winter: a mountain lodge (Kopaonik) ----------------
    case 'winter': {
      const tex = glow;
      // mountains on the horizon
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + rand(-0.15, 0.15), r = rand(110, 150), h = rand(35, 70);
        const [x, z] = polar(a, r);
        cone(rand(28, 45), h, M('#7f8fa0'), x, -5.2 + h / 2, z, group, 7);
        cone(rand(10, 14), h * 0.32, M('#f4f7f9'), x, -5.2 + h * 0.84, z, group, 7);
      }
      for (let i = 0; i < 40; i++) { const [x, z] = polar(rand(0, Math.PI * 2), rand(32, 75)); pine(x, z, rand(1.3, 2.6), true, group, -5.2); }
      // a log cabin with warm windows and a smoking chimney
      const cabin = house(9, 5, 7, '#7a5232', '#f2f5f7', group, -15, -40, 0.5, -5.2);
      box(1, 4, 1, M('#6f6a66'), 2.2, 7, 0, cabin);
      consts.push(smoke(world, tex, -15 + Math.cos(0.5) * 2.2, -5.2 + 9.5, -40 - Math.sin(0.5) * 2.2, { color: '#e6e9ee', rate: 2, life: 6, size: 2.2, rise: 1.6, opacity: 0.5 }));
      // a snowman with a scarf, and a sled
      const sm = new THREE.Group(); at(sm, 16, FLOOR, -11, -0.6);
      ball(1.3, M('#f7f9fb'), 0, 1.2, 0, sm, 12); ball(0.95, M('#f7f9fb'), 0, 3.0, 0, sm, 12); ball(0.65, M('#f7f9fb'), 0, 4.35, 0, sm, 12);
      cone(0.12, 0.7, M('#ff7a1a'), 0, 4.35, 0.85, sm, 6).rotation.x = Math.PI / 2;
      cyl(0.7, 0.75, 0.3, M('#c6363c'), 0, 3.75, 0, sm, 12);
      cyl(0.5, 0.5, 0.9, M('#222222'), 0, 5.1, 0, sm, 10);
      group.add(sm);
      const sled = new THREE.Group(); at(sled, -16, FLOOR, -9, 0.4);
      box(1.4, 0.15, 3.2, M('#a0522d'), 0, 0.6, 0, sled); for (const s of [-1, 1]) box(0.1, 0.5, 3.4, M('#555555'), s * 0.6, 0.3, 0, sled);
      group.add(sled);
      // a ski lift on the slope behind: chairs move along the cable
      const liftA = new THREE.Vector3(-60, 0, -70), liftB = new THREE.Vector3(30, 38, -125);
      for (let k = 0; k <= 4; k++) { const p = liftA.clone().lerp(liftB, k / 4); cyl(0.35, 0.45, 9, M('#5a5f66'), p.x, p.y - 4.5 - 5.2 + 5, p.z, group, 6); }
      const cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints([liftA.clone().setY(liftA.y + 4), liftB.clone().setY(liftB.y + 4)]), new THREE.LineBasicMaterial({ color: '#333333' }));
      dyn(cable);
      const chairs = [];
      for (let k = 0; k < 10; k++) { const c = dyn(new THREE.Group()); box(1.6, 0.3, 1.0, M('#c6363c'), 0, -2.2, 0, c); cyl(0.05, 0.05, 2.2, M('#333333'), 0, -1.1, 0, c, 4); chairs.push(c); }
      consts.push((dt, t) => chairs.forEach((c, k) => { const u = ((t * 0.012) + k / chairs.length) % 1; c.position.copy(liftA).lerp(liftB, u); c.position.y += 4; }));
      events.push(['skier', () => { const g = person({ shirt: pick(['#e53935', '#1e88e5', '#fdd835']), pants: '#2a2a33' }); g.scale.setScalar(0.9); const s = side(); fly(g, [[s * 70, 26, -90], [s * 40, 10, -60], [s * 25, 1, -40], [-s * 5, -3.5, -32], [-s * 40, -5, -36]], 12, (o, k) => { o.rotation.x = 0; o.rotation.z = Math.sin(k * 30) * 0.25; }); }]);
      events.push(['deer', () => { const d = new THREE.Group(); const m = M('#8a5a34'); const b = ball(0.9, m, 0, 2.4, 0, d, 10); b.scale.set(0.8, 0.8, 1.6); ball(0.45, m, 0, 3.4, 1.3, d, 8); for (const [x, z] of [[-0.4, 0.8], [0.4, 0.8], [-0.4, -0.8], [0.4, -0.8]]) cyl(0.1, 0.08, 2, m, x, 1, z, d, 5); for (const s of [-1, 1]) { const a = cyl(0.05, 0.05, 1, M('#d9c9a8'), s * 0.25, 4.2, 1.2, d, 4); a.rotation.z = s * 0.5; } const s = side(); stroll(d, [[s * 34, -26], [s * 22, -22], [s * 18, -18], [s * 22, -14], [s * 36, -8]], 18, { bob: 0.12, speed: 6 }); }]);
      break;
    }
    // ---------------- Beach: sunset on the coast ----------------
    case 'beach': {
      for (const [x, z, s] of [[-17, -12, 1.4], [18, -13, 1.6], [-21, 6, 1.3], [22, 4, 1.2], [-34, -30, 2], [36, -28, 2.2], [-50, 10, 2.4], [48, 18, 2.2]]) {
        const p = palm(x, z, s, world); p.userData.dynamic = true; p.userData.ph = rand(0, 6);
        consts.push((dt, t) => { const c = p.getObjectByName('crown'); c.rotation.z = Math.sin(t * 0.9 + p.userData.ph) * 0.06; c.rotation.x = Math.cos(t * 0.7 + p.userData.ph) * 0.05; });
      }
      // beach umbrellas and loungers
      for (const [x, z, col] of [[-14, -16, '#2e86c1'], [14, -17, '#f39c12'], [0, -23, '#e74c3c']]) {
        cyl(0.08, 0.08, 6, M('#ffffff'), x, FLOOR + 3, z, group, 6);
        cone(3.2, 1.2, M(col), x, FLOOR + 6.2, z, group, 10);
        const l = box(2, 0.25, 5, M('#f4efe6'), x + 2.6, FLOOR + 0.8, z + 1, group); l.rotation.y = 0.2;
        const back = box(2, 0.25, 1.6, M('#f4efe6'), x + 2.4, FLOOR + 1.4, z - 1.2, group); back.rotation.set(-0.8, 0.2, 0);
      }
      // lifeguard tower
      const lg = new THREE.Group(); at(lg, 26, -5.2, -36, -0.6);
      for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) cyl(0.18, 0.18, 7, M('#e8e8e8'), x, 3.5, z, lg, 6);
      box(4, 3, 4, M('#e74c3c'), 0, 8.5, 0, lg); box(4.6, 0.4, 4.6, M('#ffffff'), 0, 10.2, 0, lg);
      group.add(lg);
      // sailboats drifting on the sea, and the shoreline foam breathing
      const boats = [];
      for (let i = 0; i < 5; i++) {
        const b = dyn(new THREE.Group());
        box(5, 1, 1.6, M('#ffffff'), 0, 0.5, 0, b);
        const sail = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1, -0.8), new THREE.Vector3(0, 9, 0), new THREE.Vector3(0, 1, 2)]), M(pick(['#ffffff', '#f6e8d0', '#ffd0a0']), { side: THREE.DoubleSide }));
        sail.geometry.computeVertexNormals(); sail.rotation.y = Math.PI / 2; b.add(sail);
        b.userData = { ...b.userData, a: rand(0, Math.PI * 2), r: rand(95, 170), v: rand(0.004, 0.009) * side(), ph: rand(0, 6) };
        boats.push(b);
      }
      consts.push((dt, t) => boats.forEach((b) => { const u = b.userData; u.a += u.v * dt; const [x, z] = polar(u.a, u.r); b.position.set(x, -5.2 + Math.sin(t + u.ph) * 0.2, z); b.rotation.y = -u.a + (u.v > 0 ? 0 : Math.PI); b.rotation.z = Math.sin(t * 0.8 + u.ph) * 0.06; }));
      const foam = dyn(new THREE.Mesh(new THREE.RingGeometry(74, 76.5, 96), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false })));
      foam.rotation.x = -Math.PI / 2; foam.position.y = -5.1;
      consts.push((dt, t) => { const k = (Math.sin(t * 0.8) + 1) / 2; foam.scale.setScalar(1 + k * 0.02); foam.material.opacity = 0.25 + k * 0.35; });
      // gulls circling
      const gulls = [];
      for (let i = 0; i < 5; i++) { const g = dyn(bird('#f4f4f4', '#d6d6d6')); g.scale.setScalar(2.2); g.userData.ph = rand(0, 6); g.userData.r = rand(30, 55); gulls.push(g); }
      consts.push((dt, t) => gulls.forEach((g) => { const a = t * 0.12 + g.userData.ph; g.position.set(Math.cos(a) * g.userData.r, 22 + Math.sin(t * 0.5 + g.userData.ph) * 3, Math.sin(a) * g.userData.r - 30); g.rotation.y = -a; flap(g, t + g.userData.ph, 4); }));
      events.push(['dolphin', () => { const d = new THREE.Group(); const b = ball(1.2, M('#5d6f82'), 0, 0, 0, d, 10); b.scale.set(0.7, 0.7, 2.4); cone(0.5, 1, M('#5d6f82'), 0, 0.9, 0, d, 4); const a0 = rand(-2.4, -0.7), [x, z] = polar(a0, rand(90, 120)); const dir = new THREE.Vector3(Math.cos(a0 + Math.PI / 2), 0, Math.sin(a0 + Math.PI / 2)); let hops = 0; fly(d, [0, 0.33, 0.66, 1].map((k) => [x + dir.x * k * 30, -5.2 + (k === 0 || k === 1 ? -3 : 6), z + dir.z * k * 30]), 6, (o, k) => { o.rotateX(Math.sin(k * Math.PI * 2) * 0.02); hops++; }); }]);
      events.push(['speedboat', () => { const g = new THREE.Group(); box(5, 1.2, 2, M('#ffffff'), 0, 0.6, 0, g); box(2, 1, 1.6, M('#2e86c1'), -0.5, 1.6, 0, g); const s = side(); fly(g, [[s * 220, -4.6, -95], [0, -4.6, -88], [-s * 220, -4.6, -100]], 14, (o) => { o.rotateY(Math.PI / 2); }); }]);
      break;
    }
    // ---------------- Casino ----------------
    case 'casino': {
      const tex = glow;
      // rows of slot machines whose screens keep changing
      const screens = [];
      const screenCols = ['#ff3b5c', '#ffd23f', '#3bd1ff', '#7dff6a', '#ff7af0'];
      for (let i = 0; i < 14; i++) {
        const a = -2.65 + (i / 13) * 2.15 + (i >= 7 ? 0.9 : 0), [x, z] = polar(a, 22);
        const g = new THREE.Group(); at(g, x, FLOOR, z, faceCentre(x, z));
        box(2.2, 4.8, 1.8, M(pick(['#8e1b2b', '#1f2a6b', '#6b4a1f'])), 0, 2.4, 0, g);
        box(2.3, 0.5, 1.9, M('#d4af37', { metalness: 0.7, roughness: 0.3 }), 0, 4.9, 0, g);
        const sc = box(1.6, 1.2, 0.1, new THREE.MeshBasicMaterial({ color: pick(screenCols) }), 0, 3.3, 0.92, g);
        sc.userData.ph = rand(0, 10); screens.push(sc);
        g.userData.dynamic = true; world.add(g);
      }
      consts.push((dt, t) => screens.forEach((s) => { const k = Math.floor(t * 1.5 + s.userData.ph); s.material.color.set(screenCols[k % screenCols.length]); }));
      // a roulette table whose wheel spins
      const rt = new THREE.Group(); at(rt, 17, FLOOR, -11, -0.6);
      box(7, 3, 4, M('#1f6b45'), 0, 1.5, 0, rt); box(7.4, 0.3, 4.4, M('#4a1f14'), 0, 3.05, 0, rt);
      group.add(rt);
      const wheel = dyn(cyl(1.3, 1.3, 0.3, M('#2a1a10', { metalness: 0.3 }), 0, 0, 0, null, 18));
      wheel.position.set(17 + Math.cos(-0.6) * 2, FLOOR + 3.4, -11 - Math.sin(-0.6) * 2);
      for (let k = 0; k < 9; k++) box(0.3, 0.32, 0.9, M(k % 2 ? '#b71c1c' : '#111111'), Math.cos(k * 0.7) * 0.9, 0.02, Math.sin(k * 0.7) * 0.9, wheel).rotation.y = -k * 0.7;
      consts.push((dt) => { wheel.rotation.y += dt * 1.2; });
      // a chandelier with twinkling crystals
      const ch = new THREE.Group(); ch.position.set(0, FLOOR + 16, -14);
      cyl(3, 1.5, 1.5, M('#d4af37', { metalness: 0.8, roughness: 0.25 }), 0, 0, 0, ch, 12);
      const sparks = [];
      for (let k = 0; k < 18; k++) { const [x, z] = polar((k / 18) * Math.PI * 2, 2.7); const s = glowSprite(tex, '#fff3c4', 1.2, ch); s.position.set(x, -0.9, z); s.userData.ph = rand(0, 9); sparks.push(s); }
      ch.userData.dynamic = true; world.add(ch);
      consts.push((dt, t) => sparks.forEach((s) => { s.material.opacity = 0.5 + Math.sin(t * 3 + s.userData.ph * 5) * 0.4; }));
      events.push(['jackpot', () => {
        const sc = pick(screens), m = sc.parent;
        const coins = [];
        for (let i = 0; i < 40; i++) { const c = dyn(cyl(0.22, 0.22, 0.05, M('#f2c14e', { metalness: 0.8, roughness: 0.3 }), 0, 0, 0, null, 12)); const p = new THREE.Vector3(0, 3.3, 1.2).applyMatrix4(m.matrixWorld); c.position.copy(p); c.userData.v = new THREE.Vector3(rand(-2, 2), rand(4, 8), rand(2, 5)).applyAxisAngle(new THREE.Vector3(0, 1, 0), m.rotation.y); coins.push(c); }
        play(4, (k, dt, t) => { sc.material.color.set(Math.floor(t * 10) % 2 ? '#ffffff' : '#ffd23f'); coins.forEach((c) => { c.userData.v.y -= 14 * dt; c.position.addScaledVector(c.userData.v, dt); if (c.position.y < FLOOR + 0.05) { c.position.y = FLOOR + 0.05; c.userData.v.set(0, 0, 0); } c.rotation.x += dt * 8; }); }, () => coins.forEach(remove));
      }]);
      events.push(['ball', () => { const b = dyn(ball(0.16, M('#ffffff'), 0, 0, 0, null, 8)); play(6, (k) => { const a = -k * 30 * (1 - k * 0.6), r = 1.15 - k * 0.35; b.position.set(wheel.position.x + Math.cos(a) * r, wheel.position.y + 0.25, wheel.position.z + Math.sin(a) * r); }, () => remove(b)); }]);
      break;
    }
    // ---------------- Splav: a river raft on the Sava at dusk ----------------
    case 'splav': {
      const tex = glow;
      // Belgrade's lights across the water, a bridge with moving car lights
      skyline(group, { r0: 80, r1: 115, n: 55, night: true, hMin: 6, hMax: 24, base: -5.3, arc: [Math.PI * 1.05, Math.PI * 1.95] });
      const bridgeZ = -70;
      box(260, 1.2, 4, M('#3a3f4a'), 0, 4, bridgeZ, group);
      for (let x = -120; x <= 120; x += 30) box(2, 10, 3, M('#2f343d'), x, -1, bridgeZ, group);
      const cars = [];
      for (let i = 0; i < 16; i++) { const s = glowSprite(tex, i % 2 ? '#fff2c8' : '#ff4a3a', 1.6, world); s.userData = { ...s.userData, x: rand(-130, 130), v: (i % 2 ? 1 : -1) * rand(8, 14) }; cars.push(s); }
      consts.push((dt) => cars.forEach((s) => { const u = s.userData; u.x += u.v * dt; if (u.x > 130) u.x = -130; if (u.x < -130) u.x = 130; s.position.set(u.x, 5.2, bridgeZ + (u.v > 0 ? 1 : -1)); }));
      // the raft's lanterns and a life ring
      for (const [x, z] of [[-R, -R], [R, -R], [-R, R], [R, R], [0, -R - 0.3]]) { const l = glowSprite(tex, '#ffd27a', 3, world); l.position.set(x, FLOOR + 4, z); }
      const ring = mesh(new THREE.TorusGeometry(1.1, 0.3, 8, 18), M('#e8452c'), -R + 0.6, FLOOR + 2.6, -8, group); ring.rotation.y = Math.PI / 2;
      // the water shimmers and the raft rocks gently
      if (ground?.material?.normalMap) consts.push((dt) => { ground.material.normalMap.offset.x += dt * 0.01; ground.material.normalMap.offset.y += dt * 0.006; });
      // swans paddling
      const swans = [];
      for (let i = 0; i < 2; i++) { const sw = dyn(new THREE.Group()); const b = ball(0.9, M('#ffffff'), 0, 0.4, 0, sw, 10); b.scale.set(0.8, 0.6, 1.4); const n = cyl(0.15, 0.2, 1.5, M('#ffffff'), 0, 1.2, 0.8, sw, 6); n.rotation.x = -0.3; cone(0.12, 0.4, M('#ff8a1a'), 0, 1.9, 1.15, sw, 5).rotation.x = Math.PI / 2; sw.userData.ph = i * 0.6; swans.push(sw); }
      consts.push((dt, t) => swans.forEach((s) => { const a = t * 0.05 + s.userData.ph; s.position.set(Math.cos(a) * 36, -5.2, Math.sin(a) * 36); s.rotation.y = -a; }));
      events.push(['tourboat', () => { const g = new THREE.Group(); box(14, 2, 4, M('#ffffff'), 0, 1, 0, g); box(10, 1.8, 3.4, M('#2c3e50'), 0, 2.8, 0, g); for (let k = -4; k <= 4; k += 2) { const s = glowSprite(tex, '#ffe0a0', 1.6, g); s.position.set(k, 2.8, 1.8); } const s = side(); fly(g, [[s * 200, -5, -50], [0, -5, -45], [-s * 200, -5, -52]], 30, (o) => o.rotateY(Math.PI / 2)); }]);
      events.push(['fish', () => { const f = new THREE.Group(); const b = ball(0.5, M('#9fb4c4', { metalness: 0.5 }), 0, 0, 0, f, 8); b.scale.set(0.5, 0.6, 1.4); const [x, z] = polar(rand(0, Math.PI * 2), rand(30, 45)); fly(f, [[x - 2, -6.5, z], [x, -2.5, z], [x + 2, -6.5, z]], 1.6); }]);
      break;
    }
    // ---------------- Selo: a Serbian village yard ----------------
    case 'selo': {
      const tex = glow;
      // a wooden fence (instead of a railing), the farmhouse, a hay stack, plum trees, a well
      for (let s = -R; s <= R; s += 2.2) for (const [x, z, ry] of [[s, -R, 0], [-R, s, Math.PI / 2], [R, s, Math.PI / 2]]) {
        box(0.25, 2.4, 0.25, M('#8a6a45'), x, FLOOR + 1.2, z, group);
        const rail = box(2.3, 0.18, 0.12, M('#9a7a55'), x, FLOOR + 1.6, z, group); rail.rotation.y = ry;
      }
      const farm = house(16, 7, 10, '#f2ece0', '#b8452e', group, -8, -44, 0.1, FLOOR);
      box(1.2, 3, 1.2, M('#d8cfc2'), 4, 11, 0, farm);
      consts.push(smoke(world, tex, -8 + 4, FLOOR + 13.5, -44 - 0.4, { color: '#e1ddd6', rate: 1.6, life: 6, size: 2, rise: 1.5, opacity: 0.45 }));
      house(9, 5, 7, '#d9c7a8', '#8a5a34', group, 24, -40, -0.5, FLOOR);
      for (const [x, z] of [[-17, -12], [18, -10], [-34, -24], [34, -22], [-40, 6], [42, 8]]) {
        cyl(0.3, 0.4, 3, M('#6b4a2e'), x, FLOOR + 1.5, z, group, 6);
        const c = mesh(new THREE.IcosahedronGeometry(2.4, 0), M('#4e8a3a'), x, FLOOR + 4.4, z, group); c.scale.y = 0.9;
        for (let k = 0; k < 6; k++) ball(0.22, M('#5a2a7a'), x + rand(-1.8, 1.8), FLOOR + rand(3.2, 5.6), z + rand(-1.8, 1.8), group, 6); // plums
      }
      cone(3.2, 6, M('#d9b45a'), 20, FLOOR + 3, -20, group, 9); cyl(0.12, 0.12, 8, M('#6b4a2e'), 20, FLOOR + 4, -20, group, 5);
      const well = new THREE.Group(); at(well, -20, FLOOR, -18);
      cyl(1.6, 1.6, 1.8, M('#9a9a95'), 0, 0.9, 0, well, 14); for (const s of [-1, 1]) box(0.25, 4, 0.25, M('#6b4a2e'), s * 1.4, 2.6, 0, well);
      const roof = gableRoof(3.4, 2.4, 1.4, M('#8a5a34')); roof.position.y = 4.6; well.add(roof);
      group.add(well);
      // fields and hills beyond
      for (let i = 0; i < 10; i++) { const [x, z] = polar(rand(Math.PI * 1.1, Math.PI * 1.9), rand(70, 120)); const f = box(rand(20, 40), 0.2, rand(14, 26), M(pick(['#c9b25a', '#8fae4a', '#b89a52', '#6f9a42'])), x, FLOOR + 0.05, z, group); f.rotation.y = rand(0, 3); }
      for (let i = 0; i < 9; i++) { const [x, z] = polar((i / 9) * Math.PI * 2, rand(140, 170)); ball(rand(30, 50), M('#6f8f52'), x, -25, z, group, 9); }
      // chickens pecking around the yard
      const hens = [];
      for (let i = 0; i < 6; i++) {
        const h = dyn(new THREE.Group()); const c = pick(['#ffffff', '#c8794a', '#8a4a2a']);
        const b = ball(0.45, M(c), 0, 0.6, 0, h, 8); b.scale.set(0.8, 0.85, 1.1);
        const hd = ball(0.25, M(c), 0, 1.05, 0.38, h, 8); hd.name = 'head';
        cone(0.08, 0.2, M('#e6a52a'), 0, 1.02, 0.65, h, 4).rotation.x = Math.PI / 2;
        box(0.1, 0.18, 0.18, M('#d6262d'), 0, 1.32, 0.38, h);
        const [x, z] = polar(rand(-2.4, -0.7), rand(14, 20)); h.position.set(x, FLOOR, z); h.userData.ph = rand(0, 9); h.rotation.y = rand(0, 6);
        hens.push(h);
      }
      consts.push((dt, t) => hens.forEach((h) => { const u = h.userData, k = (t * 0.7 + u.ph) % 4; h.getObjectByName('head').position.y = k < 0.6 ? 1.05 - Math.sin(k / 0.6 * Math.PI) * 0.45 : 1.05; if (k > 3.2) { h.rotation.y += dt * 1.5; h.position.x += Math.sin(h.rotation.y) * dt * 0.8; h.position.z += Math.cos(h.rotation.y) * dt * 0.8; } }));
      // laundry on a line, swaying
      const line = new THREE.Group(); at(line, 16, FLOOR, -26, 0.3);
      for (const s of [-1, 1]) cyl(0.1, 0.1, 5, M('#6b4a2e'), s * 5, 2.5, 0, line, 5);
      const cloths = [];
      for (let k = 0; k < 5; k++) { const c = box(1.3, 1.6, 0.05, M(pick(['#ffffff', '#c6363c', '#3b6fb5', '#f2d24a'])), -3.6 + k * 1.8, 3.8, 0, line); c.geometry.translate(0, -0.8, 0); c.position.y = 4.6; cloths.push(c); }
      line.userData.dynamic = true; world.add(line);
      consts.push((dt, t) => cloths.forEach((c, k) => { c.rotation.x = Math.sin(t * 1.6 + k) * 0.18; }));
      events.push(['tractor', () => { const g = new THREE.Group(); box(3, 1.6, 4.2, M('#c62828'), 0, 1.6, 0, g); box(2.4, 2, 1.8, M('#c62828'), 0, 3.2, -0.9, g); box(2.2, 1.6, 1.6, M('#bfe0ff', { transparent: true, opacity: 0.5 }), 0, 3.3, -0.9, g); for (const [x, z, r] of [[-1.6, -1.2, 1.2], [1.6, -1.2, 1.2], [-1.6, 1.6, 0.7], [1.6, 1.6, 0.7]]) { const w = cyl(r, r, 0.6, M('#222222'), x, r, z, g, 12); w.rotation.z = Math.PI / 2; } const s = side(); stroll(g, [[s * 90, -34], [s * 30, -32], [-s * 30, -33], [-s * 90, -35]], 22, { bob: 0.08, speed: 12 }); }]);
      events.push(['sheep', () => { const s = side(); for (let i = 0; i < 6; i++) { const sh = new THREE.Group(); const b = ball(0.9, M('#f2efe8'), 0, 1.4, 0, sh, 8); b.scale.set(0.9, 0.85, 1.3); ball(0.4, M('#3a3a3a'), 0, 1.6, 1.15, sh, 8); for (const [x, z] of [[-0.4, 0.6], [0.4, 0.6], [-0.4, -0.6], [0.4, -0.6]]) cyl(0.1, 0.1, 0.8, M('#3a3a3a'), x, 0.4, z, sh, 5); const dz = (i % 3) * 2.4, dx = Math.floor(i / 3) * 3; setTimeout(() => stroll(sh, [[s * (40 + dx), -24 + dz], [s * 18, -20 + dz], [-s * 18, -22 + dz], [-s * (40 + dx), -26 + dz]], 20, { bob: 0.1, speed: 8 }), i * 500); } }]);
      break;
    }
    // ---------------- Rooftop: Belgrade at night from a roof ----------------
    case 'rooftop': {
      const tex = glow;
      skyline(group, { r0: 34, r1: 120, n: 110, night: true, base: -60, hMin: 30, hMax: 70 });
      // antennas and water tanks with blinking red lights, AC units, a neon sign
      const blinkers = [];
      for (const [x, z, h] of [[-20, -20, 9], [21, -19, 12], [-22, 18, 7]]) { cyl(0.12, 0.18, h, M('#8a8f96', { metalness: 0.6 }), x, FLOOR + h / 2, z, group, 6); const s = glowSprite(tex, '#ff2a2a', 1.6, world); s.position.set(x, FLOOR + h + 0.2, z); blinkers.push(s); }
      for (const [x, z] of [[17, -9], [-17, -10], [19, 9]]) { box(3, 2, 2.2, M('#b8bcc2'), x, FLOOR + 1, z, group); cyl(0.8, 0.8, 0.1, M('#55595e'), x, FLOOR + 2.05, z, group, 14); }
      const tank = cyl(2.4, 2.4, 4, M('#6d5a48'), -14, FLOOR + 6, -22, group, 14); for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) cyl(0.12, 0.12, 4, M('#3c3f45'), -14 + x, FLOOR + 2, -22 + z, group, 5);
      consts.push((dt, t) => blinkers.forEach((s, i) => { s.material.opacity = (Math.sin(t * 2.5 + i * 2) > 0.6) ? 1 : 0.08; }));
      const neonC = document.createElement('canvas'); neonC.width = 1024; neonC.height = 160;
      const nx = neonC.getContext('2d'); nx.font = 'bold 96px Oswald, Impact, sans-serif'; nx.textAlign = 'center'; nx.textBaseline = 'middle'; nx.shadowColor = '#ff3b8a'; nx.shadowBlur = 28; nx.fillStyle = '#ffd1e6'; nx.fillText('KAFANA · GAZDA', 512, 80);
      const neonTex = new THREE.CanvasTexture(neonC); neonTex.colorSpace = THREE.SRGBColorSpace;
      const neon = dyn(mesh(new THREE.PlaneGeometry(18, 2.8), new THREE.MeshBasicMaterial({ map: neonTex, transparent: true, depthWrite: false, fog: false }), 0, FLOOR + 6, -R + 0.5));
      consts.push((dt, t) => { neon.material.opacity = Math.sin(t * 17) > 0.97 ? 0.3 : 0.95; });
      // searchlights sweeping the sky
      const beams = [];
      for (const x of [-70, 80]) { const b = dyn(mesh(new THREE.ConeGeometry(5, 120, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, fog: false }), x, 0, -110)); b.geometry.translate(0, -60, 0); b.rotation.x = Math.PI; beams.push(b); }
      consts.push((dt, t) => beams.forEach((b, i) => { b.rotation.z = Math.sin(t * 0.25 + i * 2) * 0.5; b.rotation.x = Math.PI - 0.35 + Math.cos(t * 0.2 + i) * 0.15; }));
      // string lights over the roof
      for (let k = 0; k < 24; k++) { const s = glowSprite(tex, pick(['#ffd27a', '#ffe6a8']), 0.9, world); s.position.set(-R + 2 + (k / 23) * (2 * R - 4), FLOOR + 7 - Math.sin((k / 23) * Math.PI) * 1.2, -R + 1.5); }
      events.push(['plane', () => { const g = new THREE.Group(); box(1, 0.6, 6, M('#dddddd'), 0, 0, 0, g); box(8, 0.2, 1.4, M('#dddddd'), 0, 0, 0, g); const l1 = glowSprite(tex, '#ff3030', 2, g); l1.position.set(-4, 0, 0); const l2 = glowSprite(tex, '#30ff60', 2, g); l2.position.set(4, 0, 0); const s = side(); fly(g, [[s * 200, 45, -160], [0, 40, -90], [-s * 200, 50, 20]], 26, (o, k, t) => { l1.material.opacity = l2.material.opacity = Math.sin(t * 6) > 0 ? 1 : 0.15; }); }]);
      events.push(['fireworks', () => {
        const [cx, cz] = polar(rand(Math.PI * 1.1, Math.PI * 1.9), rand(70, 100)), cols = ['#ff4a5a', '#4ad7ff', '#ffd24a', '#a64aff', '#ffffff'];
        for (let b = 0; b < 4; b++) setTimeout(() => {
          const col = pick(cols), sparks = [];
          const c = new THREE.Vector3(cx + rand(-15, 15), rand(25, 40), cz + rand(-10, 10));
          for (let i = 0; i < 40; i++) { const s = glowSprite(tex, col, 2.2, world); s.position.copy(c); s.userData.v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(10, 16)); sparks.push(s); }
          play(2.2, (k, dt) => sparks.forEach((s) => { s.userData.v.y -= 6 * dt; s.position.addScaledVector(s.userData.v, dt); s.material.opacity = 1 - k; }), () => sparks.forEach(remove));
        }, b * 700);
      }]);
      break;
    }
  }

  return {
    update(dt, time) {
      for (const u of consts) u(dt, time);
      for (let i = active.length - 1; i >= 0; i--) {
        const a = active[i]; a.t += dt;
        const k = Math.min(1, a.t / a.dur);
        a.step(k, dt, a.t);
        if (k >= 1) { active.splice(i, 1); a.end?.(); }
      }
    },
    // play one of this scene's little events (not the same one twice in a row)
    event() {
      if (!events.length || active.length > 6) return;
      const choices = events.filter(([n]) => n !== lastEvent);
      const [name, start] = pick(choices.length ? choices : events);
      lastEvent = name;
      start();
    },
  };
}
