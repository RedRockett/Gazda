// The cinematic camera: a low sweep around the table when a game starts, and now and then a slow, low
// shot of the scenery while somebody else is thinking. It only borrows the camera: any tap, key, move
// of a piece or question for the player ends the shot, and it always hands back the exact normal view.
import * as THREE from 'three';

const CENTRE = new THREE.Vector3(0, 0.3, 0);
const RAD = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); }; // no jerk at either end
const mix = (a, b, k) => a + (b - a) * k;

// Everything between 11 and 14 units from the centre is free of props in every scene (the table ends at
// 10.6, chairs are lower than the table, the nearest parasol starts at 14.2), so low shots stay in that ring.
// az: degrees around the table (0 = the player's side), el: height angle, r: distance, look: [ahead, height]
const INTRO = { dur: 5.8, az: [104, 0], el: [7.5, 13], r: [13.4, 12.6], look: [5, 1.5], rise: 2.6 };
const SHOTS = [
  { dur: 7.6, az: [-52, -20], el: [8, 9.5], r: [13.4, 12.8], look: [6, 1.9] },
  { dur: 7.6, az: [56, 22], el: [9.5, 8], r: [12.8, 13.4], look: [6, 1.9] },
  { dur: 7.2, az: [18, -14], el: [12, 9.5], r: [13.4, 13], look: [7, 2.1] },
  { dur: 7.6, az: [-88, -58], el: [9, 11], r: [13.2, 13.2], look: [5, 1.7] },
];
const IN = 2.3, OUT = 2.3;    // seconds to glide into and out of an idle shot
const BACK = 0.95;            // seconds to get back when a shot is cut short
const QUIET_TOUCH = 8000;     // the player hasn't touched anything for this long
const QUIET_GAME = 4000;      // …and nothing has moved on the board for this long
const EVERY = [38000, 70000]; // pause between two idle shots

export function createCinema(s) {
  let shot = null;            // { kind: 'intro' | 'idle' | 'back', t, … }
  let lastInput = performance.now(), lastBusy = performance.now(), nextIdle = performance.now() + 25000, last = -1;
  const look = new THREE.Vector3(), rel = new THREE.Vector3();
  const slow = () => window.__animScale || 1; // slow motion for testing

  // position ⇄ angle around the table, height angle and distance; moving in these keeps clear of the board
  const polar = (pos) => { rel.copy(pos).sub(CENTRE); const r = rel.length(); return { az: Math.atan2(rel.x, rel.z), el: Math.asin(rel.y / r), r }; };
  const place = (az, el, r) => s.camera.position.set(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r).add(CENTRE);
  const wide = () => { const a = s.freeArea(), k = a.freeW / a.freeH; return k < 1 ? 0.62 : k > 2 ? 0.9 : 0.8; }; // a wider lens for low shots
  function zoom(z) { if (s.camera.zoom !== z) { s.camera.zoom = z; s.camera.updateProjectionMatrix(); } }
  function setHome(pose) { shot.home = { pos: pose.pos.clone(), target: pose.target.clone(), ...polar(pose.pos) }; }

  function begin(def, kind) {
    const c = s.controls;
    // someone who keeps their own angle (auto-return off) gets that angle back, everyone else the board view
    const own = kind === 'idle' && s.userMoved && !s.autoReturn;
    shot = { kind, def, t: 0, own, zoom: wide() };
    setHome(own ? { pos: s.camera.position, target: c.target } : s.defaultPose());
    s.homing = null;
    if (!own) s.userMoved = false;
    c.enabled = false;
  }
  function finish() {
    const { home } = shot, c = s.controls;
    shot = null;
    zoom(1);
    s.camera.position.copy(home.pos); c.target.copy(home.target);
    // forget any drag momentum left over from before the shot
    c._sphericalDelta?.set(0, 0, 0); c._panOffset?.set(0, 0, 0);
    if (c._scale !== undefined) c._scale = 1;
    c.enabled = true;
    c.update();
  }
  // Low pose at time k (0..1) mixed with the normal view: w = 1 is all shot, w = 0 the normal view
  function pose(def, k, w) {
    const h = shot.home, az = mix(def.az[0], def.az[1], k) * RAD;
    place(mix(h.az, az, w), mix(h.el, mix(def.el[0], def.el[1], k) * RAD, w), mix(h.r, mix(def.r[0], def.r[1], k), w));
    look.set(-Math.sin(az) * def.look[0], def.look[1], -Math.cos(az) * def.look[0]);
    s.controls.target.lerpVectors(h.target, look, w);
    s.camera.lookAt(s.controls.target);
    zoom(mix(1, shot.zoom, w));
  }

  const input = (e) => {
    lastInput = performance.now();
    if (e.type !== 'pointermove') api.stop();
  };
  for (const type of ['pointerdown', 'wheel', 'keydown', 'pointermove']) window.addEventListener(type, input, { capture: true, passive: true });

  const api = {
    enabled: true,
    attention: () => false, // set by main.js: something on screen wants the player (a card, a vote, a window…)
    waiting: () => false,   // set by main.js: somebody else is on turn and this player has nothing to do
    get active() { return !!shot; },
    get kind() { return shot?.kind || null; },

    intro() {
      if (!this.enabled || s.follow) return;
      begin(INTRO, 'intro');
      pose(INTRO, 0, 1);
    },
    idle(i) {
      if (s.follow) return;
      if (i === undefined) { do i = Math.floor(Math.random() * SHOTS.length); while (i === last); }
      last = i;
      begin(SHOTS[i], 'idle');
    },
    // End the shot now, with a short glide back to the normal view
    stop() {
      if (!shot || shot.kind === 'back') return;
      const { home, own } = shot;
      shot = { kind: 'back', t: 0, own, home, from: polar(s.camera.position), at: s.controls.target.clone(), zoom0: s.camera.zoom };
    },
    // The follow camera takes over from wherever the camera is; returns the view it should go back to
    handOver() {
      if (!shot) return null;
      const { home } = shot;
      shot = null;
      s.controls.enabled = true;
      return { pos: home.pos, target: home.target };
    },
    // Straight back to the normal view (the "reset view" button)
    cancel() { if (shot) finish(); },
    // The screen changed shape while filming: end in the view that fits the new shape
    refit() { if (shot && !shot.own) setHome(s.defaultPose()); },

    // Called every frame; true while this module holds the camera
    update(dt, now) {
      if (s.follow || s.animating || s.cardsUp) lastBusy = now;
      if (s.follow) { if (s.camera.zoom !== 1) zoom(s.camera.zoom > 0.998 ? 1 : mix(s.camera.zoom, 1, 1 - Math.exp(-dt * 4.5))); return false; }
      const attention = this.attention();
      if (!shot) {
        if (now < nextIdle) return false;
        if (!this.enabled || document.hidden || attention || !this.waiting() || s.touching || s.homing ||
            now - lastBusy < QUIET_GAME || now - Math.max(lastInput, s.lastTouch) < QUIET_TOUCH) { nextIdle = now + 500; return false; }
        this.idle();
      }
      if (shot.kind !== 'back' && (!this.enabled || attention ||
          (shot.kind === 'idle' && (s.animating || s.cardsUp || !this.waiting())))) this.stop();
      shot.t += dt / slow();
      const { t, def } = shot;
      if (shot.kind === 'intro') {
        if (t >= def.dur) { nextIdle = now + EVERY[0]; finish(); return true; }
        const k = t / def.dur;
        pose(def, 1 - (1 - k) ** 1.7, 1 - smooth((t - def.rise) / (def.dur - def.rise)));
      } else if (shot.kind === 'idle') {
        if (t >= def.dur) { nextIdle = now + mix(EVERY[0], EVERY[1], Math.random()); finish(); return true; }
        pose(def, t / def.dur, Math.min(smooth(t / IN), smooth((def.dur - t) / OUT)));
      } else {
        const k = t / BACK;
        if (k >= 1) { nextIdle = now + EVERY[0]; finish(); return true; }
        const q = k ** 0.8, w = q * q * (3 - 2 * q), h = shot.home, f = shot.from;
        place(mix(f.az, h.az, w), mix(f.el, h.el, w), mix(f.r, h.r, w));
        s.controls.target.lerpVectors(shot.at, h.target, w);
        s.camera.lookAt(s.controls.target);
        zoom(mix(shot.zoom0, 1, w));
      }
      return true;
    },
  };
  return api;
}
