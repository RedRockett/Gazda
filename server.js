// GAZDA multiplayer server: serves the game page, runs every room's rules,
// drives computer players, and relays friend requests, presence and invites.
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomInt, createHash } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { Game } from './game/engine.js';
import { botStep } from './game/bots.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three')));
app.use('/vendor/fonts', express.static(path.join(__dirname, 'node_modules/@fontsource')));
app.use('/vendor/qrcode', express.static(path.join(__dirname, 'node_modules/qrcode-generator/dist')));
app.get('/health', (_req, res) => res.send('ok'));

const server = createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });

// ======================= rooms =======================
const rooms = new Map(); // code -> Game
const ROOM_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I to avoid confusion

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += ROOM_LETTERS[randomInt(ROOM_LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}

function createRoom() {
  const code = newCode();
  let lastStatus = 'lobby';
  const game = new Game(code, (state, events) => {
    io.to(code).emit('state', { state, events });
    if (state.status !== lastStatus) { lastStatus = state.status; roomPresenceChanged(game); }
  });
  rooms.set(code, game);
  return game;
}

function attach(socket, game, player) {
  socket.data.code = game.code;
  socket.data.pid = player.id;
  socket.join(game.code);
  player.connected = true;
  presenceChanged(socket.data.pub);
}

// Computer players: one move per second per room, waiting while dice and pieces animate on screen.
setInterval(() => {
  const now = Date.now();
  for (const g of rooms.values()) {
    if (g.status !== 'playing' || !g.players.some((p) => p.bot && !p.bankrupt)) continue;
    if (!g.players.some((p) => !p.bot && p.connected)) continue; // nobody is watching: pause the bots
    if (now - g.lastAnimAt < 3800) continue;
    try { botStep(g); } catch (e) { console.error('[bot]', e); }
  }
}, 1000).unref();

// ======================= friends & presence =======================
// Each browser has a profile: a secret (never shared), a public id and a short friend code.
// The friend list itself lives in each browser; the server only relays requests and shows who's online.
const users = new Map(); // pub -> { secretHash, name, code, sockets:Set, friends:Set<pub> }
const byCode = new Map(); // friend code -> pub
const pendingFor = new Map(); // pub -> [ [event, payload], ... ] delivered at next hello
const hash = (s) => createHash('sha256').update(String(s)).digest('hex');
const CODE_RE = /^[A-Z2-9]{6}$/;

function deliver(pub, event, payload) {
  const u = users.get(pub);
  if (u?.sockets.size) { for (const id of u.sockets) io.to(id).emit(event, payload); return true; }
  if (!pendingFor.has(pub)) pendingFor.set(pub, []);
  const q = pendingFor.get(pub);
  q.push([event, payload]);
  if (q.length > 30) q.shift();
  return false;
}

function statusOf(pub) {
  const u = users.get(pub);
  if (!u || !u.sockets.size) return { online: false, status: 'offline' };
  for (const id of u.sockets) {
    const code = io.sockets.sockets.get(id)?.data.code;
    const g = code && rooms.get(code);
    if (g) {
      if (g.status === 'lobby') return { online: true, status: 'lobby', room: g.code, open: g.players.length < g.settings.maxPlayers };
      return { online: true, status: 'game' };
    }
  }
  return { online: true, status: 'online' };
}

function friendStatuses(u) {
  return [...u.friends].map((pub) => ({ pub, name: users.get(pub)?.name, ...statusOf(pub) }));
}

function presenceChanged(pub) {
  if (!pub) return;
  const me = users.get(pub);
  for (const [otherPub, other] of users) {
    if (otherPub !== pub && other.friends.has(pub) && other.sockets.size) {
      for (const id of other.sockets) io.to(id).emit('friends:status', friendStatuses(other));
    }
  }
  if (me?.sockets.size) for (const id of me.sockets) io.to(id).emit('friends:status', friendStatuses(me));
}

function roomPresenceChanged(game) {
  for (const id of io.sockets.adapter.rooms.get(game.code) || []) presenceChanged(io.sockets.sockets.get(id)?.data.pub);
}

io.on('connection', (socket) => {
  const reply = (cb, data) => typeof cb === 'function' && cb(data);
  const me = () => users.get(socket.data.pub);

  // ---------- profile / friends ----------
  socket.on('hello', ({ secret, pub, code, name, friends } = {}, cb) => {
    secret = String(secret || ''); pub = String(pub || ''); code = String(code || '').toUpperCase();
    if (secret.length < 16 || !/^[a-f0-9]{8,32}$/.test(pub) || !CODE_RE.test(code)) return reply(cb, { error: 'Bad profile.' });
    let u = users.get(pub);
    if (u && u.secretHash !== hash(secret)) return reply(cb, { error: 'This profile is in use elsewhere.' });
    const owner = byCode.get(code);
    if (owner && owner !== pub) return reply(cb, { error: 'Friend code clash, please reload.' });
    if (!u) { u = { secretHash: hash(secret), sockets: new Set(), friends: new Set() }; users.set(pub, u); }
    u.name = String(name || 'Player').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
    u.code = code;
    byCode.set(code, pub);
    u.friends = new Set((Array.isArray(friends) ? friends : []).map(String).filter((f) => /^[a-f0-9]{8,32}$/.test(f)).slice(0, 200));
    u.sockets.add(socket.id);
    socket.data.pub = pub;
    reply(cb, { ok: true });
    for (const [event, payload] of pendingFor.get(pub) || []) socket.emit(event, payload);
    pendingFor.delete(pub);
    presenceChanged(pub);
  });

  socket.on('friend:request', ({ code } = {}, cb) => {
    const u = me(); if (!u) return reply(cb, { error: 'Not ready yet, try again.' });
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code === u.code) return reply(cb, { error: 'That is your own friend code.' });
    const target = byCode.get(code);
    if (!target) return reply(cb, { error: `No player with code ${code || '?'} has been online since the server started. Ask them to open the game, then try again.` });
    if (u.friends.has(target)) return reply(cb, { error: 'You are already friends.' });
    deliver(target, 'friend:incoming', { pub: socket.data.pub, name: u.name, code: u.code });
    reply(cb, { ok: true, name: users.get(target)?.name });
  });

  socket.on('friend:respond', ({ pub, accept } = {}, cb) => {
    const u = me(); if (!u) return reply(cb, { error: 'Not ready yet.' });
    const other = users.get(String(pub));
    if (!other) return reply(cb, { error: 'That player is not known any more.' });
    if (accept) {
      deliver(String(pub), 'friend:accepted', { pub: socket.data.pub, name: u.name, code: u.code });
      u.friends.add(String(pub));
      reply(cb, { ok: true, friend: { pub: String(pub), name: other.name, code: other.code } });
      presenceChanged(socket.data.pub);
    } else {
      reply(cb, { ok: true });
    }
  });

  socket.on('friends:set', ({ friends } = {}) => { // after removing a friend in the browser
    const u = me(); if (!u || !Array.isArray(friends)) return;
    u.friends = new Set(friends.map(String).filter((f) => /^[a-f0-9]{8,32}$/.test(f)).slice(0, 200));
    socket.emit('friends:status', friendStatuses(u));
  });

  socket.on('friend:invite', ({ pub } = {}, cb) => {
    const u = me(); if (!u) return reply(cb, { error: 'Not ready yet.' });
    const g = rooms.get(socket.data.code);
    if (!g || g.status !== 'lobby') return reply(cb, { error: 'Open a room first, then invite friends to it.' });
    if (!u.friends.has(String(pub))) return reply(cb, { error: 'You can only invite friends.' });
    if (!statusOf(String(pub)).online) return reply(cb, { error: 'That friend is offline right now.' });
    deliver(String(pub), 'friend:invited', { from: u.name, room: g.code });
    reply(cb, { ok: true });
  });

  // ---------- rooms ----------
  socket.on('create', ({ name } = {}, cb) => {
    if (socket.data.code) return reply(cb, { error: 'Already in a room. Reload the page first.' });
    const game = createRoom();
    const { player, error } = game.addPlayer(name);
    if (error) return reply(cb, { error });
    attach(socket, game, player);
    reply(cb, { code: game.code, you: player.id, secret: player.secret });
    game.flush(); // after the reply, so the browser already knows who it is
  });

  socket.on('join', ({ code, name, secret } = {}, cb) => {
    code = String(code || '').toUpperCase().trim();
    const game = rooms.get(code);
    if (!game) return reply(cb, { error: `Room ${code || '?'} does not exist (rooms vanish when the server restarts).` });
    const existing = secret && game.playerBySecret(String(secret));
    if (existing) {
      attach(socket, game, existing);
      reply(cb, { code, you: existing.id, secret: existing.secret });
      return game.flush();
    }
    // coming back to a seat that no longer exists (removed by the host…): don't quietly add a new player
    if (secret && !name) return reply(cb, { error: `Your seat in room ${code} is no longer there.` });
    const { player, error } = game.addPlayer(name);
    if (error) return reply(cb, { error });
    attach(socket, game, player);
    reply(cb, { code, you: player.id, secret: player.secret });
    game.flush();
  });

  socket.on('action', (action, cb) => {
    const game = rooms.get(socket.data.code);
    if (!game) return reply(cb, { error: 'You are not in a room.' });
    const error = game.handle(socket.data.pid, action);
    reply(cb, { error });
    if (action?.type === 'leave' && !error) {
      socket.leave(game.code);
      socket.data.code = null;
      presenceChanged(socket.data.pub);
    }
  });

  socket.on('disconnect', () => {
    const u = me();
    if (u) { u.sockets.delete(socket.id); presenceChanged(socket.data.pub); }
    const game = rooms.get(socket.data.code);
    const p = game?.player(socket.data.pid);
    if (!p) return;
    // Only mark offline if no other tab of the same player is still connected.
    const stillHere = [...(io.sockets.adapter.rooms.get(game.code) || [])]
      .some((id) => io.sockets.sockets.get(id)?.data.pid === p.id);
    if (!stillHere) game.setConnected(p, false);
  });
});

// Clean up rooms nobody has touched for 3 hours, and empty rooms after 10 minutes.
setInterval(() => {
  const now = Date.now();
  for (const [code, g] of rooms) {
    const anyoneOnline = g.players.some((p) => p.connected && !p.bot);
    const idle = now - g.lastActivity;
    if ((!anyoneOnline && idle > 10 * 60e3) || idle > 3 * 3600e3) {
      g.dispose();
      rooms.delete(code);
    }
  }
}, 60e3).unref();

server.listen(PORT, () => {
  console.log(`GAZDA is running → open http://localhost:${PORT}`);
});
