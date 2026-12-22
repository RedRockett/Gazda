// Friends: a personal friend code, friend requests, who's online, and room invites.
// The friend list is kept in this browser; the server only relays requests and shows presence.
import { ic } from './ui-icons.js';

const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const randCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_ABC[b % CODE_ABC.length]).join('');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

const STATUS_TEXT = { offline: 'Offline', online: 'Online', lobby: 'In a lobby', game: 'Playing a game' };

export function initFriends(socket, ui) {
  const { toast, openModal, closeModal, esc, getName, joinRoom, currentRoom } = ui;
  let profile = load('gazda.profile', null);
  if (!profile?.secret || !profile?.pub || !/^[A-Z2-9]{6}$/.test(profile.code || '')) {
    profile = { secret: randHex(24), pub: randHex(8), code: randCode() };
    save('gazda.profile', profile);
  }
  let friends = load('gazda.friends', []); // [{pub, name, code}]
  let incoming = []; // friend requests waiting for an answer
  const status = new Map(); // pub -> {online, status, room, open}
  let modalOpen = false;
  const listeners = new Set();
  const changed = () => { updateBadge(); listeners.forEach((f) => f()); if (modalOpen) renderModal(); };

  function hello() {
    socket.emit('hello', { ...profile, name: getName(false) || 'Player', friends: friends.map((f) => f.pub) }, (res) => {
      if (res?.error === 'Friend code clash, please reload.') { profile.code = randCode(); save('gazda.profile', profile); hello(); }
    });
  }
  socket.on('connect', hello);
  if (socket.connected) hello();

  function addFriend(f) {
    if (!friends.some((x) => x.pub === f.pub)) friends.push({ pub: f.pub, name: f.name, code: f.code });
    else friends = friends.map((x) => (x.pub === f.pub ? { ...x, name: f.name } : x));
    save('gazda.friends', friends);
    socket.emit('friends:set', { friends: friends.map((x) => x.pub) });
    changed();
  }

  socket.on('friend:incoming', (req) => {
    if (friends.some((f) => f.pub === req.pub) || incoming.some((r) => r.pub === req.pub)) return;
    incoming.push(req);
    toast(`👥 ${req.name} sent you a friend request.`);
    changed();
  });
  socket.on('friend:accepted', (f) => { addFriend(f); toast(`👥 ${f.name} accepted your friend request!`); });
  socket.on('friends:status', (list) => {
    status.clear();
    for (const s of list) {
      status.set(s.pub, s);
      // keep friends' names up to date
      const f = friends.find((x) => x.pub === s.pub);
      if (f && s.name && f.name !== s.name) { f.name = s.name; save('gazda.friends', friends); }
    }
    changed();
  });
  socket.on('friend:invited', ({ from, room }) => {
    openModal(`<h2>${ic('dice')} Game invite</h2>
      <p><b>${esc(from)}</b> invites you to play GAZDA in room <b>${esc(room)}</b>.</p>
      <div class="modal-actions"><button id="inv-no">Not now</button><button class="primary" id="inv-yes">Join room</button></div>`);
    document.getElementById('inv-no').onclick = closeModal;
    document.getElementById('inv-yes').onclick = () => { closeModal(); joinRoom(room); };
  });

  // ---------- friends window ----------
  function friendRow(f) {
    const s = status.get(f.pub) || { status: 'offline' };
    const canJoin = s.status === 'lobby' && s.open && s.room !== currentRoom();
    const canInvite = s.online && currentRoom() && ui.inLobby();
    return `<li class="friend">
      <span class="presence ${s.status}"></span>
      <span class="grow"><b>${esc(f.name || 'Friend')}</b><br><small>${STATUS_TEXT[s.status] || 'Offline'}${s.room && s.status === 'lobby' ? ` · room ${esc(s.room)}` : ''}</small></span>
      ${canJoin ? `<button data-join="${esc(s.room)}">Join</button>` : ''}
      ${canInvite ? `<button data-invite="${f.pub}">Invite</button>` : ''}
      <button class="ghost" data-remove="${f.pub}" title="Remove friend" aria-label="Remove ${esc(f.name)}">✕</button>
    </li>`;
  }

  function renderModal() {
    const sorted = [...friends].sort((a, b) => (status.get(b.pub)?.online ? 1 : 0) - (status.get(a.pub)?.online ? 1 : 0));
    openModal(`<h2>${ic('people')} Friends</h2>
      <div class="my-code">Your friend code <strong>${profile.code}</strong>
        <button id="fr-copy">Copy</button></div>
      <p class="hint" style="text-align:left">Give this code to a friend, or type theirs below to send a friend request.</p>
      <form id="fr-add" class="row"><input id="fr-code" maxlength="6" placeholder="FRIEND CODE" autocomplete="off" aria-label="Friend code" /><button class="primary">Send request</button></form>
      ${incoming.length ? `<h4>Friend requests</h4><ul class="friend-list">${incoming.map((r) => `
        <li class="friend"><span class="grow"><b>${esc(r.name)}</b><br><small>code ${esc(r.code)}</small></span>
          <button data-decline="${r.pub}">Decline</button><button class="primary" data-accept="${r.pub}">Accept</button></li>`).join('')}</ul>` : ''}
      <h4>Your friends (${friends.length})</h4>
      ${friends.length ? `<ul class="friend-list">${sorted.map(friendRow).join('')}</ul>` : '<p class="hint">No friends yet. Share your code to get started.</p>'}
      <div class="modal-actions"><button class="primary" id="fr-close">Close</button></div>`);
    const body = document.getElementById('modal-body');
    document.getElementById('fr-close').onclick = () => { modalOpen = false; closeModal(); };
    document.getElementById('fr-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(profile.code); toast('Friend code copied!'); } catch { toast(`Your code is ${profile.code}`); }
    };
    document.getElementById('fr-add').onsubmit = (e) => {
      e.preventDefault();
      const code = document.getElementById('fr-code').value.trim().toUpperCase();
      if (code.length !== 6) { toast('Friend codes have 6 characters.', 'error'); return; }
      socket.emit('friend:request', { code }, (res) => {
        if (res?.error) toast(res.error, 'error');
        else { toast(`Friend request sent${res.name ? ` to ${res.name}` : ''}.`); document.getElementById('fr-code').value = ''; }
      });
    };
    body.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (d.accept || d.decline) {
        const pub = d.accept || d.decline;
        socket.emit('friend:respond', { pub, accept: !!d.accept }, (res) => {
          if (res?.error) toast(res.error, 'error');
          else if (res.friend) { addFriend(res.friend); toast(`You and ${res.friend.name} are now friends.`); }
        });
        incoming = incoming.filter((r) => r.pub !== pub);
        changed();
      }
      if (d.remove) {
        friends = friends.filter((f) => f.pub !== d.remove);
        save('gazda.friends', friends);
        socket.emit('friends:set', { friends: friends.map((f) => f.pub) });
        changed();
      }
      if (d.join) { modalOpen = false; closeModal(); joinRoom(d.join); }
      if (d.invite) invite(d.invite);
    };
    modalOpen = true;
  }

  function invite(pub) {
    socket.emit('friend:invite', { pub }, (res) => {
      if (res?.error) toast(res.error, 'error');
      else toast(`Invite sent to ${friends.find((f) => f.pub === pub)?.name || 'your friend'}.`);
    });
  }

  function updateBadge() {
    document.querySelectorAll('.req-badge').forEach((el) => {
      el.textContent = incoming.length ? String(incoming.length) : '';
      el.hidden = !incoming.length;
    });
  }

  // The modal's close button and clicks outside both end "modal open" tracking.
  document.getElementById('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') modalOpen = false; });

  return {
    code: () => profile.code,
    open: renderModal,
    rename: hello,
    onChange: (f) => listeners.add(f),
    invite,
    // friends who are online right now, for the room's invite list
    onlineFriends: () => friends.filter((f) => status.get(f.pub)?.online).map((f) => ({ ...f, ...status.get(f.pub) })),
    count: () => friends.length,
  };
}
