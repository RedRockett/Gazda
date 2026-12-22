// Full-screen dice roll animation, shown over the game to every player.
import * as THREE from 'three';
import { sfx } from './sfx.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { animScale } from '/shared/tempo.js';

// Box faces in Three.js order: +x, -x, +y, -y, +z, -z
const FACE_VALUES = [1, 6, 2, 5, 3, 4];
const FACE_UP = {
  1: new THREE.Euler(0, 0, Math.PI / 2), 6: new THREE.Euler(0, 0, -Math.PI / 2),
  2: new THREE.Euler(0, 0, 0), 5: new THREE.Euler(Math.PI, 0, 0),
  3: new THREE.Euler(-Math.PI / 2, 0, 0), 4: new THREE.Euler(Math.PI / 2, 0, 0),
};
const PIPS = {
  1: [[0.5, 0.5]], 2: [[0.27, 0.27], [0.73, 0.73]], 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]],
};
const SPEEDS = { full: [1300, 750], quick: [800, 450] }; // [throw, hold the result]
const FADE_MS = 350;

function faceTextures(n) {
  const S = 256;
  const color = document.createElement('canvas'); color.width = color.height = S;
  const bump = document.createElement('canvas'); bump.width = bump.height = S;
  const c = color.getContext('2d'), b = bump.getContext('2d');
  const g = c.createRadialGradient(S * 0.35, S * 0.3, 10, S / 2, S / 2, S * 0.75);
  g.addColorStop(0, '#fffdf6'); g.addColorStop(1, '#efe8d8');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  b.fillStyle = '#ffffff'; b.fillRect(0, 0, S, S);
  const r = n === 1 ? 34 : 22;
  for (const [x, y] of PIPS[n]) {
    const px = x * S, py = y * S;
    const pg = c.createRadialGradient(px - r * 0.3, py - r * 0.3, 1, px, py, r);
    if (n === 1) { pg.addColorStop(0, '#e0434b'); pg.addColorStop(1, '#8e1219'); }
    else { pg.addColorStop(0, '#3a3a3f'); pg.addColorStop(1, '#0c0c10'); }
    c.fillStyle = pg; c.beginPath(); c.arc(px, py, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 2;
    c.beginPath(); c.arc(px, py, r + 1, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
    const bg = b.createRadialGradient(px, py, 0, px, py, r + 3);
    bg.addColorStop(0, '#000'); bg.addColorStop(0.8, '#555'); bg.addColorStop(1, '#fff');
    b.fillStyle = bg; b.beginPath(); b.arc(px, py, r + 3, 0, Math.PI * 2); b.fill();
  }
  const map = new THREE.CanvasTexture(color); map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap: new THREE.CanvasTexture(bump) };
}

function feltTexture() {
  const S = 512, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#1d7a4c'); g.addColorStop(1, '#0d4a2c');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    c.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
  }
  c.strokeStyle = 'rgba(226,190,110,0.55)'; c.lineWidth = 4;
  c.beginPath(); c.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 1.5;
  c.beginPath(); c.arc(S / 2, S / 2, S * 0.41, 0, Math.PI * 2); c.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Dice hitting the tray: a pool of clack sounds from sfx.js (varied so rolls don't all sound alike)
function clack(volume) { sfx.dice(Math.min(1, volume)); }

const ease = (t) => 1 - (1 - t) ** 3;
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export class DiceOverlay {
  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'dice-overlay';
    this.el.hidden = true;
    this.el.innerHTML = `<div class="dice-caption"></div><div class="dice-stage"></div>
      <div class="dice-result"><div class="dice-sum"></div><div class="dice-parts"></div><div class="dice-badge">DUPLE!</div></div>
      <div class="dice-sparks"></div>`;
    document.body.appendChild(this.el);
    this.el.addEventListener('click', () => { this.skip = true; });
    this.ready = false;
  }

  init() {
    if (this.ready) return;
    this.ready = true;
    const stage = this.el.querySelector('.dice-stage');
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    stage.appendChild(this.renderer.domElement);

    const scene = this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.6;
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    this.camera.position.set(0, 8.2, 6.2);
    this.camera.lookAt(0, 0, 0.2);

    scene.add(new THREE.HemisphereLight('#fff7e8', '#203028', 0.7));
    const spot = new THREE.SpotLight('#fff3dc', 90, 30, Math.PI / 5, 0.5, 1.6);
    spot.position.set(-2, 9, 3);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0005;
    scene.add(spot);
    this.glow = new THREE.PointLight('#ffd27a', 0, 6);
    this.glow.position.set(0, 1.6, 0);
    scene.add(this.glow);

    // Felt dice tray with a wooden rim
    const felt = new THREE.Mesh(new THREE.CircleGeometry(3.3, 64), new THREE.MeshStandardMaterial({ map: feltTexture(), roughness: 1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.receiveShadow = true;
    scene.add(felt);
    const wood = new THREE.MeshPhysicalMaterial({ color: '#6b3a1f', roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.25 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.42, 0.2, 20, 96), wood);
    rim.rotation.x = -Math.PI / 2; rim.position.y = 0.08; rim.scale.z = 1.4;
    rim.castShadow = rim.receiveShadow = true;
    scene.add(rim);
    const inlay = new THREE.Mesh(new THREE.TorusGeometry(3.42, 0.035, 8, 96), new THREE.MeshStandardMaterial({ color: '#e2be6e', metalness: 0.9, roughness: 0.3 }));
    inlay.rotation.x = -Math.PI / 2; inlay.position.y = 0.36;
    scene.add(inlay);

    const mats = FACE_VALUES.map((n) => {
      const { map, bumpMap } = faceTextures(n);
      return new THREE.MeshPhysicalMaterial({ map, bumpMap, bumpScale: 3, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, sheen: 0.2 });
    });
    const geo = new RoundedBoxGeometry(0.9, 0.9, 0.9, 4, 0.13);
    this.dice = [0, 1].map(() => {
      const d = new THREE.Mesh(geo, mats);
      d.castShadow = true;
      scene.add(d);
      return d;
    });
    const onResize = () => {
      const w = window.innerWidth, h = window.innerHeight;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      // back the camera off until the whole tray (and room for the result) fits the screen
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const dist = Math.max(13, 4.0 / (tanHalf * (w / h)));
      this.camera.position.set(0, 8.2, 6.2).normalize().multiplyScalar(dist);
      this.camera.lookAt(0, 0, 0.2);
      this.camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', onResize);
    onResize();
  }

  // Plays the throw and resolves when the overlay has faded out.
  play(values, player, label = '', mode = 'full') {
    if (mode === 'off') return Promise.resolve();
    const [THROW_MS, HOLD_MS] = (SPEEDS[mode] || SPEEDS.full).map((ms) => ms * animScale());
    this.init();
    const [a, b] = values;
    const doubles = a === b;
    const el = this.el;
    el.querySelector('.dice-caption').innerHTML = player
      ? `<span class="dot" style="background:${player.color}"></span>${esc(player.name)} ${label ? esc(label) : 'rolls'}`
      : '';
    el.querySelector('.dice-sum').textContent = a + b;
    el.querySelector('.dice-parts').textContent = `${a} + ${b}`;
    el.classList.toggle('doubles', doubles);
    el.classList.remove('show-result', 'fade');
    el.querySelector('.dice-sparks').innerHTML = '';
    el.hidden = false;
    window.__diceOverlayActive = false;
    requestAnimationFrame(() => el.classList.add('visible'));
    this.skip = false;

    const Y = 0.45;
    const plans = this.dice.map((d, k) => {
      const end = new THREE.Vector3(k ? 0.75 : -0.7, Y, k ? -0.3 : 0.35).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3));
      const start = new THREE.Vector3(5.5 + k * 0.6, 2.8 + k * 0.4, k ? -0.2 : 2.2);
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.9);
      const target = new THREE.Quaternion().setFromEuler(FACE_UP[values[k]]).premultiply(yaw);
      const axis = new THREE.Vector3(Math.random() * 0.4, Math.random() - 0.5, 1).normalize();
      return { d, start, end, target, axis, spin: Math.PI * (6 + Math.random() * 3), delay: k * 70, hit: 0 };
    });
    const impacts = [0.3, 0.58, 0.78, 0.9];
    const heights = [0.95, 0.38, 0.12];
    const q = new THREE.Quaternion();
    const t0 = performance.now();

    return new Promise((resolve) => {
      let shownResult = false;
      this.renderer.setAnimationLoop(() => {
        const now = performance.now();
        let elapsed = window.__diceDebugTime ?? now - t0; // debug hook: freeze the animation at a moment
        if (this.skip && elapsed < THROW_MS + HOLD_MS) elapsed = THROW_MS + HOLD_MS;
        let shake = 0;
        for (const p of plans) {
          const t = Math.min(1, Math.max(0, (elapsed - p.delay) / THROW_MS));
          // forward travel slows down
          const k = ease(t);
          p.d.position.lerpVectors(p.start, p.end, k);
          // height: a fall, then smaller and smaller bounces
          let y = 0;
          if (t < impacts[0]) y = (p.start.y - Y) * (1 - (t / impacts[0]) ** 2);
          else for (let i = 0; i < heights.length; i++) {
            if (t >= impacts[i] && t < impacts[i + 1]) {
              const u = (t - impacts[i]) / (impacts[i + 1] - impacts[i]);
              y = 4 * heights[i] * u * (1 - u);
            }
          }
          p.d.position.y = Y + y;
          // spin that unwinds exactly onto the rolled face
          q.setFromAxisAngle(p.axis, p.spin * (1 - t) ** 2.2);
          p.d.quaternion.copy(q).multiply(p.target);
          const hits = impacts.filter((x) => t >= x).length;
          if (hits > p.hit) { p.hit = hits; clack(1 / hits); shake = Math.max(shake, 0.06 / hits); }
        }
        this.camera.position.x = (Math.random() - 0.5) * shake;
        if (elapsed >= THROW_MS + 80 && !shownResult) {
          shownResult = true;
          el.classList.add('show-result');
          if (doubles) this.sparks();
        }
        this.glow.intensity = shownResult ? 6 + Math.sin(now / 120) * 2 : 0;
        window.__diceOverlayActive = elapsed > 250 && elapsed < THROW_MS + HOLD_MS;
        this.renderer.render(this.scene, this.camera);
        if (elapsed >= THROW_MS + HOLD_MS) {
          el.classList.add('fade');
          resolve(); // the piece sets off while the overlay fades
          if (elapsed >= THROW_MS + HOLD_MS + FADE_MS) {
            this.renderer.setAnimationLoop(null);
            el.classList.remove('visible', 'fade', 'show-result');
            el.hidden = true;
            window.__diceOverlayActive = false;
          }
        }
      });
    });
  }

  sparks() {
    const box = this.el.querySelector('.dice-sparks');
    const colors = ['#ffd45e', '#ff8a5c', '#ffffff', '#7fd1ff', '#c6363c'];
    for (let i = 0; i < 40; i++) {
      const s = document.createElement('i');
      const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 220;
      s.style.setProperty('--dx', `${Math.cos(a) * r}px`);
      s.style.setProperty('--dy', `${Math.sin(a) * r - 60}px`);
      s.style.background = colors[i % colors.length];
      s.style.animationDelay = `${Math.random() * 120}ms`;
      box.appendChild(s);
    }
  }
}
