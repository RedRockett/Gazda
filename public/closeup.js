// A small close-up of one space: shown for a moment when a piece lands, and while the mouse is over
// a space on the board. It sits under the money panel (over the table, not the buttons), ignores taps
// and goes away by itself. What it says comes from main.js, so the rules live in one place.
import * as THREE from 'three';
import { TILES } from '/shared/board.js';
import { tileGeom } from './scene.js';
import { BOARD_Y } from './world.js';

const GAP = 8;

function tileUnder(scene, x, y) {
  const r = scene.renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), scene.camera);
  const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_Y), new THREE.Vector3());
  if (!p) return -1;
  return TILES.findIndex((_, i) => { const g = tileGeom(i); return Math.abs(p.x - g.x) <= g.sx / 2 && Math.abs(p.z - g.z) <= g.sz / 2; });
}

// `html(tile, landing)` returns the card's contents; `landing` is { dice, dir } when a piece just landed.
export function createCloseup({ parent, panel, html }) {
  const el = document.createElement('div');
  el.id = 'closeup';
  el.className = 'panel';
  parent.appendChild(el);
  let landed = null, hovered = -1, timer = 0;

  function place() {
    const p = panel.getBoundingClientRect();
    const fitsBelow = p.bottom + GAP + el.offsetHeight <= window.innerHeight - GAP;
    el.style.left = `${fitsBelow ? p.left : p.right + GAP}px`;
    el.style.top = `${fitsBelow ? p.bottom + GAP : p.top}px`;
  }
  function draw() {
    const tile = hovered >= 0 ? hovered : landed?.tile ?? -1;
    if (tile >= 0) { el.innerHTML = html(tile, hovered >= 0 ? null : landed); place(); }
    el.classList.toggle('show', tile >= 0);
  }

  return {
    land(tile, info, ms = 3500) {
      landed = { tile, ...info };
      clearTimeout(timer);
      timer = setTimeout(() => { landed = null; draw(); }, ms);
      draw();
    },
    refresh: draw,
    watch(scene) {
      const cv = scene.renderer.domElement;
      let last = null;
      const hover = (i) => { if (i !== hovered) { hovered = i; draw(); } };
      cv.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        if (!last) requestAnimationFrame(() => { const m = last; last = null; if (m) hover(m.buttons || scene.follow ? -1 : tileUnder(scene, m.clientX, m.clientY)); });
        last = e;
      });
      cv.addEventListener('pointerleave', () => { last = null; hover(-1); });
    },
  };
}
