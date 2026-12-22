// Single-player demo: runs the real rules engine inside the browser instead of on a server,
// and plays two computer opponents. It pretends to be the Socket.IO client that main.js expects.
import { Game } from '../game/engine.js';
import { botTick } from '../game/bots.js';

window.GAZDA_DEMO = true;
let game = null;
window.__demoGame = () => game; // for testing in the browser console
let human = null;
let socketRef = null;

class FakeSocket {
  constructor() {
    this.handlers = {};
    socketRef = this;
    setTimeout(() => this.fire('connect'), 0);
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  fire(ev, ...args) { (this.handlers[ev] || []).forEach((f) => f(...args)); }
  emit(ev, payload = {}, cb = () => {}) { setTimeout(() => this.handle(ev, payload, cb), 0); }

  handle(ev, p, cb) {
    if (ev === 'create') {
      game?.dispose();
      game = new Game('DEMO', (state, events) => this.fire('state', { state: structuredClone(state), events }));
      game.onReact = (r) => this.fire('react', r);
      const { player, error } = game.addPlayer(p.name);
      if (error) return cb({ error });
      human = player;
      game.handle(player.id, { type: 'addBot' });
      game.handle(player.id, { type: 'addBot' });
      cb({ code: 'DEMO', you: player.id, secret: player.secret });
      game.flush();
    } else if (ev === 'join') {
      const existing = game && p.secret && game.playerBySecret(p.secret);
      if (existing) { cb({ code: 'DEMO', you: existing.id, secret: existing.secret }); game.flush(); return; }
      cb({ error: 'This demo is single-player. Click “Play against 2 computer players” to start.' });
    } else if (ev === 'action') {
      if (!game) return cb({ error: 'Start a game first.' });
      cb({ error: game.handle(human.id, p) });
    }
  }
}
window.io = () => new FakeSocket();

// ---------- computer players (same logic as the server's) ----------
const busy = () => {
  const overlay = document.getElementById('dice-overlay');
  return (window.__scene?.animating > 0) || window.__scene?.cinema?.kind === 'intro' || (overlay && !overlay.hidden);
};
setInterval(() => { if (game && !busy()) botTick(game); }, 100);
