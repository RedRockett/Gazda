// GAZDA rules engine. The server owns the only real copy of the game;
// browsers send actions and receive the state back.
import { randomInt, randomBytes } from 'crypto';
import {
  RULES, TILES, GROUPS, GROUP_TILES, STATIONS, UTILITIES, OWNABLE, JAIL_INDEX, BOARD_SIZE,
  CHANCE, CHEST, PLAYER_COLORS, PLAYER_TOKENS, mortgageValue, unmortgageCost,
} from '../shared/board.js';
import { LAWS, LAW_BY_KEY, startingLaws, lawText } from '../shared/laws.js';
import { tempo, eventMs, LAST_CALL_MS } from '../shared/tempo.js';
import { offerAnswered } from './dealer.js';
import { tally, settled, canStillVote, backError, backingResult, reactError } from './afterlife.js';
import { MatchStats, ranking } from './report.js';
import { MatchClock } from './clock.js';

const shuffle = (arr) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};
const die = () => randomInt(1, 7);
const isTile = (i) => Number.isInteger(i) && i >= 0 && i < TILES.length;
const isAmount = (n) => Number.isInteger(n) && n >= 0 && n <= 1e7;
const money = (n) => `${n} ${RULES.currency}`;

// Match options the host can change in the lobby.
export const DEFAULT_SETTINGS = { startMoney: RULES.startMoney, maxPlayers: 6, auctions: true, freeParking: false, doubleGo: false, turnTimer: 0, nomic: true, botLevel: 'normal', speed: 'normal', gameLength: 60, scene: 'terrace' };
export const SETTING_CHOICES = {
  startMoney: [1200, 1600, 2000, 2500],
  maxPlayers: [2, 3, 4, 5, 6],
  auctions: [true, false],
  freeParking: [true, false],
  doubleGo: [true, false],
  nomic: [true, false],
  botLevel: ['easy', 'normal', 'hard'],
  speed: ['normal', 'fast'],
  scene: ['terrace', 'kafana', 'winter', 'beach', 'casino', 'splav', 'selo', 'rooftop'],
  turnTimer: [0, 30, 60, 90],
  gameLength: [0, 30, 60, 90], // minutes; 0 = no limit
};
const BOT_NAMES = ['Jelena', 'Nikola', 'Milica', 'Stefan', 'Ivana', 'Luka', 'Teodora', 'Vuk'];

export class Game {
  constructor(code, onFlush, opts = {}) {
    this.code = code;
    this.onFlush = onFlush || (() => {});
    this.fixed = { auction: opts.auctionMs, extend: opts.auctionExtendMs, vote: opts.voteMs, people: opts.peopleMs }; // for tests
    this.awayMs = opts.awayMs ?? 60000; // how long a disconnected player has before a computer plays for them
    this.minuteMs = opts.minuteMs ?? 60000; // the tests use a shorter minute
    this.clock = null; // MatchClock when the game has a time limit
    this.stats = null; // MatchStats of the running game
    this.report = null; // final ranking, wealth chart and awards, once the game has ended
    this.status = 'lobby'; // lobby | playing | ended
    this.players = [];
    this.hostId = null;
    this.owners = Array(TILES.length).fill(null);
    this.houses = Array(TILES.length).fill(0); // 5 = hotel
    this.mortgaged = Array(TILES.length).fill(false);
    this.housesLeft = RULES.houseSupply;
    this.hotelsLeft = RULES.hotelSupply;
    this.decks = {
      chance: shuffle(CHANCE.map((_, i) => i)),
      chest: shuffle(CHEST.map((_, i) => i)),
    };
    this.turn = null;
    this.auction = null;
    this.auctionTimer = null;
    this.trade = null;
    this.winnerId = null;
    this.lastDice = [1, 1];
    this.log = [];
    this.events = [];
    this.lastActivity = Date.now();
    this.settings = { ...DEFAULT_SETTINGS };
    // Skupština: the rulebook every rule below reads from, and the vote on a proposed change
    this.laws = startingLaws(this.settings);
    this.vote = null; this.voteTimer = null; this.voteSeq = 0; this.lawLog = [];
    this.military = null; // THE MILITARY token (Room and Board Act): { pos }
    this.onReact = () => {}; // quick reactions go out on their own, without a copy of the whole game
    this.pot = 0; // Kafana jackpot
    this.chat = [];
    this.chatSeq = 0;
    this.turnSerial = 0;
    this.round = 1; // goes up once every player has had a turn
    this.turnTimer = null;
    this.turnDeadline = null;
    this.timerKey = null;
    this.lastDiceAt = 0;
    this.lastAnimAt = 0; // last dice/move event
    this.animUntil = 0;  // when the browsers will have played everything sent so far; computer players wait for it
  }

  // ---------- helpers ----------
  // the clocks depend on the game speed
  clockMs(name) { return this.fixed[name] ?? tempo(this.settings.speed)[name]; }
  player(id) { return this.players.find((p) => p.id === id); }
  playerBySecret(secret) { return this.players.find((p) => p.secret === secret); }
  active() { return this.players.filter((p) => !p.bankrupt); }
  current() { return this.turn ? this.players[this.turn.idx] : null; }
  isCurrent(p) { return this.status === 'playing' && this.current() === p; }
  addLog(msg) {
    this.log.push(msg);
    if (this.log.length > 80) this.log.shift();
  }
  emit(ev) {
    if (ev.type === 'dice') this.lastDiceAt = Date.now();
    if (ev.type === 'dice' || ev.type === 'move') this.lastAnimAt = Date.now();
    // big moments play a longer animation: give computer players a moment longer before they act
    if (['buy', 'bankrupt', 'jackpot', 'law'].includes(ev.type) || (ev.type === 'money' && ['rent', 'tax'].includes(ev.reason))) this.lastAnimAt = Date.now() + 1800;
    this.animUntil = Math.max(this.animUntil, Date.now()) + eventMs(ev, this.settings.speed);
    this.stats?.event(ev);
    this.events.push(ev);
  }
  flush() {
    this.updateTurnTimer();
    this.updateClock();
    const ev = this.events;
    this.events = [];
    this.lastActivity = Date.now();
    this.onFlush(this.publicState(), ev);
  }

  price(i) { return Math.round((TILES[i].price * this.laws.propertyPct) / 100); }
  houseCost(group) { return Math.round((GROUPS[group].house * this.laws.buildPct) / 100); }
  ownsGroup(pid, group) { return GROUP_TILES[group].every((i) => this.owners[i] === pid); }
  groupHasBuildings(group) { return GROUP_TILES[group].some((i) => this.houses[i] > 0); }
  tileHasBuildingsInGroup(i) { return TILES[i].type === 'property' && this.groupHasBuildings(TILES[i].group); }

  publicState() {
    const t = this.turn;
    return {
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, color: p.color, token: p.token, money: p.money, pos: p.pos,
        inJail: p.inJail, jailTurns: p.jailTurns, jailCards: p.jailCards.length,
        bankrupt: p.bankrupt, connected: p.connected, ready: !!p.ready, bot: !!p.bot, away: this.isAway(p), backed: p.backed || null,
      })),
      settings: this.settings,
      laws: this.laws,
      military: this.military,
      round: this.round,
      lawLog: this.lawLog.slice(-30),
      vote: this.vote && {
        id: this.vote.id, pid: this.vote.pid, law: this.vote.law, act: this.vote.act, from: this.vote.from, to: this.vote.to,
        votes: this.vote.votes, ...this.voteTotals(),
        remainingMs: Math.max(0, this.vote.endsAt - Date.now()), totalMs: this.clockMs('vote'),
      },
      pot: this.pot,
      chat: this.chat.slice(-40),
      turnRemainingMs: this.turnDeadline ? Math.max(0, this.turnDeadline - Date.now()) : null,
      owners: this.owners,
      houses: this.houses,
      mortgaged: this.mortgaged,
      housesLeft: this.housesLeft,
      hotelsLeft: this.hotelsLeft,
      turn: t && {
        playerId: this.players[t.idx].id, phase: t.phase, again: t.again,
        doubles: t.doubles, pending: t.pending, proposed: !!t.proposed,
        moveOptions: t.moveOptions || null, rolled: t.rolled || null,
      },
      auction: this.auction && {
        tile: this.auction.tile, bid: this.auction.bid, bidderId: this.auction.bidderId,
        remainingMs: Math.max(0, this.auction.endsAt - Date.now()), totalMs: this.clockMs('auction'), out: Object.keys(this.auction.out),
      },
      trade: this.trade,
      winnerId: this.winnerId,
      lastDice: this.lastDice,
      log: this.log.slice(-40),
      clock: this.clock && this.clock.state(),
      ...(this.status === 'ended' && { report: this.report }),
    };
  }

  // ---------- lobby ----------
  addPlayer(name) {
    if (this.status !== 'lobby') return { error: 'This game has already started.' };
    if (this.players.length >= this.settings.maxPlayers) return { error: `This room is full (${this.settings.maxPlayers} players).` };
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return { error: 'Someone in this room already has that name.' };
    }
    const color = PLAYER_COLORS.find((c) => !this.players.some((p) => p.color === c));
    const token = PLAYER_TOKENS.find((t) => !this.players.some((p) => p.token === t));
    const p = {
      id: randomBytes(6).toString('hex'),
      secret: randomBytes(18).toString('hex'),
      name, color, token,
      money: RULES.startMoney, pos: 0, inJail: false, jailTurns: 0, jailCards: [],
      bankrupt: false, connected: true, creditor: null, ready: false, bot: false,
    };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.addLog(`${p.name} joined.`);
    return { player: p };
  }

  removeFromLobby(p) {
    clearTimeout(p.awayTimer);
    this.players = this.players.filter((x) => x !== p);
    this.addLog(`${p.name} left.`);
    // hosting passes to a person, never to a computer player; with only computers left, the next person in becomes host
    if (this.hostId === p.id) this.hostId = this.players.find((x) => !x.bot)?.id ?? null;
  }

  // ---------- disconnects ----------
  // p.gone: disconnected for longer than the grace period. In a running game a computer then plays for
  // them (see isAway and bots.js) until they come back; if they were the host, hosting passes on.
  isAway(p) { return !!p.gone && this.status === 'playing' && !p.bot && !p.bankrupt; }

  setConnected(p, connected) {
    if (connected) this.reconnect(p);
    else {
      p.connected = false;
      clearTimeout(p.awayTimer);
      p.awayTimer = setTimeout(() => {
        if (p.connected || !this.players.includes(p)) return;
        p.gone = true;
        // with nobody left in the room there is no one to tell, and the room's idle clock keeps running
        if (this.updateAway()) this.flush();
      }, this.awayMs);
      p.awayTimer.unref?.();
    }
    this.flush();
  }

  // Back in control at once (the caller flushes, so the browser can be told who it is first)
  reconnect(p) {
    clearTimeout(p.awayTimer);
    p.connected = true; p.gone = false;
    if (p.awayNoted) { p.awayNoted = false; if (!p.bankrupt) this.addLog(`${p.name} is back and playing again.`); }
    this.updateAway();
  }

  // Pass hosting on from a host who is gone, and announce takeovers. Returns false if nobody is here.
  updateAway() {
    const here = this.players.filter((q) => !q.bot && q.connected);
    if (!here.length) return false;
    const host = this.player(this.hostId);
    if (host?.gone) {
      const next = here.find((q) => !q.bankrupt) || here[0];
      this.hostId = next.id;
      this.addLog(`👑 ${next.name} is now the host.`);
    }
    for (const q of this.players) {
      if (this.isAway(q) && !q.awayNoted) { q.awayNoted = true; this.addLog(`🤖 ${q.name} is offline, so a computer plays for them until they return.`); }
    }
    return true;
  }

  // ---------- action entry point ----------
  handle(pid, a) {
    const p = this.player(pid);
    if (!p) return 'You are not in this game.';
    if (!a || typeof a.type !== 'string') return 'Bad request.';
    if (a.type === 'react') return this.react(p, a.r);
    let err = null;
    try {
      switch (a.type) {
        case 'start': err = this.start(p); break;
        case 'leave': err = this.status === 'lobby' ? (this.removeFromLobby(p), null) : 'Use “Declare bankruptcy” to leave a running game.'; break;
        case 'kick': err = this.kick(p, a.target); break;
        case 'choose': err = this.choose(p, a); break;
        case 'restart': err = this.restart(p); break;
        case 'endGame': err = this.endGame(p); break;
        case 'settings': err = this.changeSettings(p, a.settings); break;
        case 'ready': err = this.setReady(p, a.ready); break;
        case 'addBot': err = this.addBot(p); break;
        case 'chat': err = this.say(p, a.text); break;
        case 'propose': err = this.propose(p, a.law, a.value); break;
        case 'vote': err = this.castVote(p, a.yes); break;
        case 'back': err = this.back(p, a.target); break;
        case 'move': err = this.chooseMove(p, a.option); break;
        case 'roll': err = this.roll(p); break;
        case 'buy': err = this.buy(p); break;
        case 'decline': err = this.decline(p); break;
        case 'bid': err = this.bid(p, a.add !== undefined ? this.raise(a.add) : a.amount); break;
        case 'passBid': err = this.passBid(p); break;
        case 'endTurn': err = this.endTurn(p); break;
        case 'payBail': err = this.payBail(p); break;
        case 'useCard': err = this.useJailCard(p); break;
        case 'build': err = this.build(p, a.tile); break;
        case 'sell': err = this.sell(p, a.tile); break;
        case 'mortgage': err = this.mortgage(p, a.tile); break;
        case 'unmortgage': err = this.unmortgage(p, a.tile); break;
        case 'proposeTrade': err = this.proposeTrade(p, a.trade); break;
        case 'respondTrade': err = this.respondTrade(p, !!a.accept); break;
        case 'cancelTrade': err = this.cancelTrade(p); break;
        case 'bankrupt': err = this.declareBankruptcy(p); break;
        default: err = 'Unknown action.';
      }
    } catch (e) {
      console.error('[game error]', e);
      err = 'Something went wrong on the server.';
    }
    this.updateAway();
    this.flush();
    return err;
  }

  start(p) {
    if (this.status !== 'lobby') return 'The game has already started.';
    if (p.id !== this.hostId) return 'Only the host can start the game.';
    if (this.players.length < RULES.minPlayers) return 'You need at least 2 players.';
    const waiting = this.players.filter((q) => !q.bot && q.id !== this.hostId && !q.ready);
    if (waiting.length) return `Waiting for ${waiting.map((q) => q.name).join(', ')} to be ready.`;
    for (const key of ['token', 'color']) {
      if (new Set(this.players.map((q) => q[key])).size !== this.players.length) return 'Two players have the same piece or colour. Pick different ones first.';
    }
    for (const q of this.players) q.money = this.settings.startMoney;
    this.resetLaws();
    this.status = 'playing'; this.round = 1;
    this.beginMatch();
    this.animUntil = Date.now() + 6000; this.lastAnimAt = Date.now() + 2500; // computer players wait for the opening camera sweep
    this.turnSerial++;
    this.turn = { idx: 0, phase: 'roll', doubles: 0, again: false, pending: null };
    this.addLog('The game has started! Good luck.');
    this.addLog(`It's ${this.players[0].name}'s turn.`);
    return null;
  }

  // Pick your playing piece and/or colour in the lobby.
  choose(p, { token, color } = {}) {
    if (this.status !== 'lobby') return 'You can only change your piece before the game starts.';
    if (token !== undefined) {
      if (!PLAYER_TOKENS.includes(token)) return 'Unknown piece.';
      if (this.players.some((q) => q !== p && q.token === token)) return 'Someone else already has that piece.';
      p.token = token;
    }
    if (color !== undefined) {
      if (!PLAYER_COLORS.includes(color)) return 'Unknown colour.';
      if (this.players.some((q) => q !== p && q.color === color)) return 'Someone else already has that colour.';
      p.color = color;
    }
    return null;
  }

  // ---------- pre-match lobby ----------
  changeSettings(p, s) {
    if (p.id !== this.hostId) return 'Only the host can change the match options.';
    if (!s || typeof s !== 'object') return 'Bad request.';
    // During a game the host may switch auctions on or off; everything else is set in the lobby.
    if (this.status !== 'lobby') {
      const keys = Object.keys(s);
      if (this.status !== 'playing' || keys.length !== 1 || keys[0] !== 'auctions') return 'Match options can only be changed before the game starts.';
      if (this.settings.nomic) return 'This game is played with the Skupština: rules only change by a vote. Propose it in ⚖️ Laws on your turn.';
      if (!SETTING_CHOICES.auctions.includes(s.auctions)) return 'That option is not available.';
      if (this.settings.auctions === s.auctions) return null;
      this.settings.auctions = s.auctions;
      this.laws.auctions = s.auctions;
      this.addLog(s.auctions
        ? `${p.name} turned auctions on: streets nobody buys go up for auction.`
        : `${p.name} turned auctions off: streets nobody buys stay with the bank.`);
      return null;
    }
    for (const [k, v] of Object.entries(s)) {
      if (!(k in SETTING_CHOICES) || !SETTING_CHOICES[k].includes(v)) return 'That option is not available.';
      if (k === 'maxPlayers' && v < this.players.length) return `There are already ${this.players.length} players in the room.`;
    }
    Object.assign(this.settings, s);
    for (const q of this.players) if (!q.bot) q.ready = false; // rules changed: everyone confirms again
    this.addLog(`${p.name} changed the match options.`);
    return null;
  }

  setReady(p, on) {
    if (this.status !== 'lobby') return 'The game has already started.';
    p.ready = !!on;
    return null;
  }

  addBot(p) {
    if (p.id !== this.hostId) return 'Only the host can add computer players.';
    if (this.status !== 'lobby') return 'Computer players can only join before the game starts.';
    const name = BOT_NAMES.find((n) => !this.players.some((q) => q.name.toLowerCase().startsWith(n.toLowerCase())));
    const { player, error } = this.addPlayer(`${name || 'Bot'} (bot)`);
    if (error) return error;
    player.bot = true; player.ready = true; player.secret = null;
    return null;
  }

  say(p, text) {
    text = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) return null;
    const now = Date.now();
    if (p.lastChat && now - p.lastChat < 600) return 'Slow down a little.';
    p.lastChat = now;
    this.chat.push({ n: ++this.chatSeq, pid: p.id, name: p.name, color: p.color, text });
    if (this.chat.length > 60) this.chat.shift();
    return null;
  }

  // ---------- turn timer (optional match option) ----------
  clearTurnTimer() {
    clearTimeout(this.turnTimer);
    this.turnTimer = null; this.turnDeadline = null; this.timerKey = null;
  }

  updateTurnTimer() {
    const T = this.settings.turnTimer;
    const p = this.current();
    // no timer for bots, during auctions, or while a player is in debt (they need time to raise money)
    if (this.status !== 'playing' || !T || this.auction || this.vote || !p || p.bot || this.isAway(p) || p.money < 0) { this.clearTurnTimer(); return; }
    const key = `${this.turnSerial}|${this.turn.phase}|${this.lastDiceAt}`;
    if (key === this.timerKey) return;
    clearTimeout(this.turnTimer);
    this.timerKey = key;
    const grace = Date.now() - this.lastDiceAt < 1500 ? 6000 : 0; // time for the dice and the walk to play out
    const ms = T * 1000 + grace;
    this.turnDeadline = Date.now() + ms;
    this.turnTimer = setTimeout(() => this.onTurnTimeout(key), ms);
  }

  onTurnTimeout(key) {
    if (key !== this.timerKey || this.status !== 'playing') return;
    const p = this.current();
    this.timerKey = null;
    this.addLog(`⏱ ${p.name} ran out of time.`);
    const phase = this.turn.phase;
    if (phase === 'roll') this.roll(p);
    else if (phase === 'buy') this.decline(p);
    else if (phase === 'done') this.endTurn(p);
    else if (phase === 'move') this.chooseMove(p, 0);
    this.flush();
  }

  // ---------- game length and the end of the game ----------
  // A new game (or a restart) begins: fresh clock, fresh statistics
  beginMatch() {
    this.clock?.stop();
    const L = this.settings.gameLength;
    this.clock = L ? new MatchClock(L, this.minuteMs, (mark) => this.onClock(mark)) : null;
    this.report = null;
    this.stats = new MatchStats(this);
  }

  updateClock() { this.clock?.run(this.status === 'playing' && this.players.some((q) => !q.bot && q.connected)); }

  onClock(mark) {
    if (this.status !== 'playing') return;
    this.addLog(mark === 'last'
      ? '⏱ Last round! When everyone has had their turn, the richest player wins.'
      : '⏱ 5 minutes left!');
    this.emit({ type: 'clock', mark });
    this.flush();
  }

  richest() { return this.player(ranking(this)[0].id); }

  // The host stops the game now, whatever is going on: the richest player wins. A bankrupt host can too.
  endGame(p) {
    if (p.id !== this.hostId) return 'Only the host can end the game.';
    if (this.status !== 'playing') return 'No game is running.';
    this.addLog(`${p.name} (host) ended the game.`);
    this.finish(this.richest(), 'host');
    return null;
  }

  // The one way a game ends. reason: 'last' (only one player left), 'time' (the clock ran out),
  // 'bots' (every person is out, only computer players are left) or 'host' (the host ended it).
  finish(winner, reason) {
    clearTimeout(this.auctionTimer); clearTimeout(this.voteTimer);
    this.auction = null; this.vote = null; this.trade = null;
    this.status = 'ended';
    this.winnerId = winner?.id ?? null;
    this.clock?.stop(); this.clearTurnTimer();
    this.report = this.stats?.report(reason, reason === 'time') ?? null;
    if (!winner) return;
    if (reason === 'bots') this.addLog('Only computer players are left, so the game ends here.');
    if (reason !== 'last') this.addLog(`${reason === 'time' ? '⏱ Time is up! ' : ''}${winner.name} is the richest with ${money(this.report.ranking[0].worth)}.`);
    this.addLog(`🏆 ${winner.name} wins the game — the new GAZDA!`);
    const called = backingResult(this.players, this.winnerId);
    if (called) this.addLog(called);
  }

  // Host starts a fresh game with the same players, pieces and colours.
  restart(p) {
    if (p.id !== this.hostId) return 'Only the host can restart the game.';
    if (this.status === 'lobby') return 'The game has not started yet.';
    clearTimeout(this.auctionTimer);
    this.owners.fill(null); this.houses.fill(0); this.mortgaged.fill(false);
    this.housesLeft = RULES.houseSupply; this.hotelsLeft = RULES.hotelSupply;
    this.decks = { chance: shuffle(CHANCE.map((_, i) => i)), chest: shuffle(CHEST.map((_, i) => i)) };
    this.auction = null; this.trade = null; this.winnerId = null; this.lastDice = [1, 1]; this.pot = 0;
    this.resetLaws();
    this.round = 1; this.lastAnimAt = Date.now() + 2500; this.animUntil = Date.now() + 6000; this.offerBook = null; this.botLaws = null;
    this.turnSerial++;
    for (const q of this.players) {
      Object.assign(q, { money: this.settings.startMoney, pos: 0, inJail: false, jailTurns: 0, jailCards: [], bankrupt: false, creditor: null, backed: null });
    }
    this.status = 'playing';
    this.beginMatch();
    this.turn = { idx: 0, phase: 'roll', doubles: 0, again: false, pending: null };
    this.log = [];
    this.addLog(`${p.name} (host) restarted the game. Good luck!`);
    this.addLog(`It's ${this.players[0].name}'s turn.`);
    this.emit({ type: 'restart' });
    return null;
  }

  kick(p, targetId) {
    if (p.id !== this.hostId) return 'Only the host can remove players.';
    const t = this.player(targetId);
    if (!t || t === p) return 'Unknown player.';
    if (this.status === 'lobby') { this.removeFromLobby(t); return null; }
    if (this.status !== 'playing' || t.bankrupt) return 'That player is not in the game.';
    if (t.connected) return 'You can only remove players who have disconnected.';
    this.addLog(`${p.name} (host) removed ${t.name} from the game.`);
    this.bankrupt(t, true);
    return null;
  }

  // ---------- turn flow ----------
  canAct(p) {
    if (!this.isCurrent(p)) return "It's not your turn.";
    if (this.auction) return 'Wait for the auction to finish.';
    if (this.vote) return 'Wait for the vote on the new law to finish.';
    return null;
  }

  roll(p) {
    const e = this.canAct(p); if (e) return e;
    if (this.turn.phase !== 'roll') return 'You cannot roll right now.';
    if (p.money < 0) return 'You are in debt. Sell buildings or mortgage property first, or declare bankruptcy.';
    const d1 = die(), d2 = die();
    const sum = d1 + d2, dbl = d1 === d2;
    this.lastDice = [d1, d2];
    this.emit({ type: 'dice', pid: p.id, dice: [d1, d2] });
    this.turn.phase = 'resolving';
    if (dbl && this.laws.doublesBonus > 0) {
      p.money += this.laws.doublesBonus;
      this.cash('bank', p.id, this.laws.doublesBonus, 'law');
      this.addLog(`${p.name} gets the doubles bonus: ${money(this.laws.doublesBonus)}.`);
    }

    if (p.inJail) {
      if (dbl) {
        this.addLog(`${p.name} rolled ${d1}+${d2} — doubles! Out of custody.`);
        p.inJail = false; p.jailTurns = 0;
      } else {
        p.jailTurns++;
        if (p.jailTurns >= this.laws.jailTurns) {
          this.addLog(`${p.name} rolled ${d1}+${d2}. Last try failed — pays ${money(this.laws.bail)} bail.`);
          this.pay(p, null, this.laws.bail, true, { reason: 'bail', tile: JAIL_INDEX });
          p.inJail = false; p.jailTurns = 0;
        } else {
          this.addLog(`${p.name} rolled ${d1}+${d2}. Still in custody (try ${p.jailTurns}/${this.laws.jailTurns}).`);
          this.turn.phase = 'done';
          return null;
        }
      }
      this.turn.again = false; // leaving jail never gives an extra roll
      this.moveBy(p, sum);
    } else {
      if (dbl) {
        this.turn.doubles++;
        if (this.laws.tripleJail && this.turn.doubles >= 3) {
          this.addLog(`${p.name} rolled doubles three times in a row — straight into custody!`);
          this.sendToJail(p);
          this.settle();
          return null;
        }
        this.turn.again = this.laws.doublesAgain;
        this.addLog(`${p.name} rolled ${d1}+${d2} — doubles${this.laws.doublesAgain ? ', roll again after this' : ''}.`);
      } else {
        this.turn.again = false;
        this.addLog(`${p.name} rolled ${d1}+${d2}.`);
      }
      // Movement laws: let the player choose how to use the roll
      const options = this.moveOptions(d1, d2);
      if (options.length > 1) {
        this.turn.phase = 'move';
        this.turn.rolled = [d1, d2];
        this.turn.moveOptions = options;
        return null;
      }
      this.moveBy(p, sum);
    }
    this.settle();
    return null;
  }

  // The ways a roll can be used under the current laws: [{ steps, dir, single }]
  moveOptions(d1, d2) {
    const counts = [d1 + d2];
    if (this.laws.singleDie) for (const d of [d1, d2]) if (!counts.includes(d)) counts.push(d);
    const out = counts.map((steps) => ({ steps, dir: 1, single: steps !== d1 + d2 }));
    if (this.laws.moveBackward) for (const steps of counts) out.push({ steps, dir: -1, single: steps !== d1 + d2 });
    return out;
  }

  chooseMove(p, index) {
    const e = this.canAct(p); if (e) return e;
    const t = this.turn;
    if (t.phase !== 'move') return 'There is no move to choose right now.';
    const o = t.moveOptions?.[index];
    if (!o) return 'That move is not available.';
    const [d1, d2] = t.rolled, sum = d1 + d2, from = p.pos;
    t.phase = 'resolving'; t.moveOptions = null;
    if (o.dir > 0 && !o.single) this.addLog(`${p.name} moves ${sum} forward.`);
    else this.addLog(`${p.name} moves ${o.steps} ${o.dir > 0 ? 'forward' : 'backwards'}${o.single ? ' (one die)' : ''}.`);
    if (o.dir > 0) this.moveBy(p, o.steps);
    else this.moveBackBy(p, o.steps, sum);
    // Short-move rent: using one die still costs the rent on the space the full roll would have reached
    if (o.single && this.laws.shortMoveRent && !p.bankrupt) {
      const full = (from + o.dir * sum + BOARD_SIZE * 2) % BOARD_SIZE;
      const owner = this.owners[full];
      if (owner && owner !== p.id && !this.mortgaged[full] && full !== p.pos) {
        const rent = this.rentFor(full, sum);
        const o2 = this.player(owner);
        if (rent > 0 && !(o2.inJail && !this.laws.landlordJail)) {
          this.addLog(`Short-move rent: ${p.name} still owes ${money(rent)} for ${TILES[full].name} to ${o2.name}.`);
          this.pay(p, owner, rent, false, { reason: 'rent', tile: full });
        }
      }
    }
    this.settle();
    return null;
  }

  // Walk backwards by n spaces (no START salary when going backwards)
  moveBackBy(p, n, diceSum) {
    const from = p.pos;
    p.pos = (from - n + TILES.length) % TILES.length;
    this.emit({ type: 'move', pid: p.id, from, to: p.pos, mode: 'back' });
    this.land(p, diceSum);
  }

  // After landing is fully resolved, decide what the current player can do next.
  settle() {
    if (!this.turn || this.status !== 'playing') return;
    const p = this.current();
    if (p.bankrupt) { this.advanceTurn(); return; }
    if (this.turn.phase === 'buy' || this.auction) return;
    if (p.inJail) this.turn.again = false;
    this.turn.phase = this.turn.again ? 'roll' : 'done';
    this.turn.pending = null;
  }

  endTurn(p) {
    const e = this.canAct(p); if (e) return e;
    if (this.turn.phase !== 'done') return 'Finish your move first.';
    if (p.money < 0) return 'You are in debt. Raise money or declare bankruptcy before ending your turn.';
    this.advanceTurn();
    return null;
  }

  advanceTurn() {
    if (this.status !== 'playing') return;
    const prevIdx = this.turn.idx;
    let idx = this.turn.idx;
    for (let k = 0; k < this.players.length; k++) {
      idx = (idx + 1) % this.players.length;
      if (!this.players[idx].bankrupt) break;
    }
    if (idx <= prevIdx) { // everyone has had a turn
      this.endOfRound();
      this.stats?.endRound();
      if (this.clock?.last) { this.finish(this.richest(), 'time'); return; }
    }
    this.turnSerial++;
    this.turn = { idx, phase: 'roll', doubles: 0, again: false, pending: null };
    this.addLog(`It's ${this.players[idx].name}'s turn.`);
    const income = this.laws.basicIncome, q = this.players[idx];
    this.stats?.turnStarted(q);
    if (income > 0) {
      q.money += income;
      this.cash('bank', q.id, income, 'law');
      this.addLog(`${q.name} receives basic income: ${money(income)}.`);
    }
  }

  // ---------- movement ----------
  // Tells the browsers about a payment so they can animate it. from/to: a player id, 'bank' or 'pot'.
  cash(from, to, amount, reason, tile) {
    if (amount > 0) this.emit({ type: 'money', from, to, amount, reason, tile });
  }

  passGo(p) {
    const pay = this.laws.goSalary;
    p.money += pay;
    this.cash('bank', p.id, pay, 'start', 0);
    this.addLog(`${p.name} passed START and collected ${money(pay)}.`);
    const wt = Math.round((Math.max(0, p.money) * this.laws.wealthTax) / 100);
    if (wt > 0) {
      this.addLog(`${p.name} pays the wealth tax: ${money(wt)} (${this.laws.wealthTax}% of their cash).`);
      this.pay(p, null, wt, true, { reason: 'wealth' });
    }
  }

  moveBy(p, steps, opts = {}) {
    const from = p.pos;
    const to = (from + steps) % TILES.length;
    if (from + steps >= TILES.length) this.passGo(p);
    if (to === 0 && steps > 0 && this.laws.doubleGo) {
      p.money += this.laws.goSalary;
      this.cash('bank', p.id, this.laws.goSalary, 'start', 0);
      this.addLog(`${p.name} landed exactly on START: another ${money(this.laws.goSalary)}!`);
    }
    p.pos = to;
    this.emit({ type: 'move', pid: p.id, from, to, mode: 'walk' });
    this.land(p, steps, opts);
  }

  moveTo(p, dest, opts = {}) {
    const steps = (dest - p.pos + TILES.length) % TILES.length;
    this.moveBy(p, steps, opts);
  }

  moveBack(p, n) {
    const from = p.pos;
    p.pos = (from - n + TILES.length) % TILES.length;
    this.emit({ type: 'move', pid: p.id, from, to: p.pos, mode: 'back' });
    this.land(p, this.lastDice[0] + this.lastDice[1]);
  }

  sendToJail(p) {
    if (!this.laws.jailOpen) {
      this.addLog(`Custody is abolished — ${p.name} stays free!`);
      if (this.isCurrent(p)) this.turn.again = false;
      return;
    }
    const from = p.pos;
    p.pos = JAIL_INDEX; p.inJail = true; p.jailTurns = 0;
    if (this.isCurrent(p)) this.turn.again = false;
    this.emit({ type: 'move', pid: p.id, from, to: JAIL_INDEX, mode: 'jump' });
    this.addLog(`${p.name} is taken into custody.`);
  }

  land(p, diceSum, opts = {}) {
    const i = p.pos, t = TILES[i];
    // Casus belli: moving onto someone's space lets you take money from them
    if (this.laws.casusBelli > 0) {
      for (const q of this.active()) {
        if (q === p || q.pos !== i || q.inJail) continue;
        const take = Math.min(this.laws.casusBelli, Math.max(0, q.money));
        if (take <= 0) continue;
        this.addLog(`⚔️ Casus belli! ${p.name} takes ${money(take)} from ${q.name}.`);
        this.pay(q, p.id, take, false, { reason: 'steal', tile: i });
      }
    }
    switch (t.type) {
      case 'property': case 'station': case 'utility': {
        const owner = this.owners[i];
        if (owner === null) {
          this.turn.phase = 'buy';
          this.turn.pending = i;
          this.addLog(`${p.name} landed on ${t.name} (for sale, ${money(this.price(i))}).`);
        } else if (owner === p.id) {
          this.addLog(`${p.name} landed on their own ${t.name}.`);
        } else if (this.mortgaged[i]) {
          this.addLog(`${p.name} landed on ${t.name} — it's mortgaged, no rent.`);
        } else {
          let dice = diceSum;
          if (opts.util10) {
            const a = die(), b = die();
            dice = a + b;
            this.emit({ type: 'dice', pid: p.id, dice: [a, b] });
            this.addLog(`${p.name} rolls ${a}+${b} for the utility.`);
          }
          const rent = this.rentFor(i, dice, opts);
          const o = this.player(owner);
          if (o.inJail && !this.laws.landlordJail) {
            this.addLog(`${o.name} is in custody and can't collect rent for ${t.name} — by law!`);
            break;
          }
          // Robin Hood rent: part of the rent goes to the poorest other player
          const poor = this.laws.robinHood > 0
            ? this.active().filter((q) => q !== p && q !== o).sort((a, b) => a.money - b.money)[0] : null;
          const share = poor ? Math.round((rent * this.laws.robinHood) / 100) : 0;
          this.addLog(`${p.name} pays ${money(rent)} rent to ${o.name} for ${t.name}.`);
          this.pay(p, owner, rent - share, false, { reason: 'rent', tile: i });
          if (share > 0) {
            this.addLog(`Robin Hood rent: ${money(share)} of it goes to ${poor.name}.`);
            this.pay(p, poor.id, share, false, { reason: 'robin', tile: i });
          }
        }
        break;
      }
      case 'tax':
        const tax = Math.round((t.amount * this.laws.taxPct) / 100);
        if (tax > 0) {
          this.addLog(`${p.name} pays ${t.name}: ${money(tax)}.`);
          this.pay(p, null, tax, true, { reason: 'tax', tile: i });
        } else this.addLog(`${p.name} lands on ${t.name}, but taxes have been abolished by law!`);
        break;
      case 'gotojail':
        this.sendToJail(p);
        break;
      case 'chance': this.drawCard(p, 'chance'); break;
      case 'chest': this.drawCard(p, 'chest'); break;
      case 'parking':
        if (this.laws.tourism > 0) {
          p.money += this.laws.tourism;
          this.cash('bank', p.id, this.laws.tourism, 'law', i);
          this.addLog(`${p.name} gets the tourism grant: ${money(this.laws.tourism)}.`);
        }
        if (this.laws.freeParking && this.pot > 0) {
          this.addLog(`☕ ${p.name} drops into the Kafana and wins the jackpot: ${money(this.pot)}!`);
          p.money += this.pot;
          this.cash('pot', p.id, this.pot, 'jackpot', i);
          this.emit({ type: 'jackpot', pid: p.id, amount: this.pot });
          this.pot = 0;
        }
        break;
      case 'jail':
        if (this.laws.visitFee > 0) {
          this.addLog(`${p.name} pays the passing-by fee: ${money(this.laws.visitFee)}.`);
          this.pay(p, null, this.laws.visitFee, true, { reason: 'tax', tile: i });
        }
        break;
      default: break; // START
    }
  }

  rentFor(i, dice, opts = {}) {
    const r = Math.round((this.baseRent(i, dice, opts) * this.laws.rentPct) / 100);
    return this.laws.rentCap > 0 ? Math.min(r, this.laws.rentCap) : r;
  }

  baseRent(i, dice, opts = {}) {
    const t = TILES[i], owner = this.owners[i];
    if (t.type === 'property') {
      const h = this.houses[i];
      if (h > 0) return t.rent[h];
      return t.rent[0] * (this.ownsGroup(owner, t.group) ? 2 : 1);
    }
    if (t.type === 'station') {
      if (this.laws.stationFlat) return RULES.stationFlat * (opts.double ? 2 : 1); // Affordable Transportation Act
      const n = STATIONS.filter((s) => this.owners[s] === owner).length;
      return RULES.stationRent[n - 1] * (opts.double ? 2 : 1);
    }
    if (t.type === 'utility') {
      const n = UTILITIES.filter((u) => this.owners[u] === owner).length;
      const mult = opts.util10 || n < 1 ? 10 : RULES.utilityDice[n - 1];
      return mult * dice;
    }
    return 0;
  }

  // Payments always go through; a player may drop below zero and must then raise money.
  pay(from, toId, amount, toPot = false, info = {}) {
    if (amount <= 0) return;
    this.cash(from.id, toId || (toPot && this.laws.freeParking ? 'pot' : 'bank'), amount, info.reason || 'pay', info.tile);
    from.money -= amount;
    from.creditor = toId;
    if (toId) this.player(toId).money += amount;
    else if (toPot && this.laws.freeParking) this.pot += amount;
    if (from.money < 0) this.addLog(`${from.name} is ${money(-from.money)} in debt!`);
  }

  // ---------- cards ----------
  drawCard(p, deckName) {
    const deck = this.decks[deckName];
    const list = deckName === 'chance' ? CHANCE : CHEST;
    const idx = deck.shift();
    const card = list[idx];
    if (card.kind !== 'jailfree') deck.push(idx);
    const title = deckName === 'chance' ? 'Promaja' : 'Komšiluk';
    this.emit({ type: 'card', pid: p.id, deck: deckName, title, text: card.text });
    this.addLog(`${p.name} drew ${title}: “${card.text}”`);

    switch (card.kind) {
      case 'advance': this.moveTo(p, card.to); break;
      case 'nearest': {
        const targets = card.target === 'station' ? STATIONS : UTILITIES;
        const dest = targets.find((x) => x > p.pos) ?? targets[0];
        this.moveTo(p, dest, card.target === 'station' ? { double: true } : { util10: true });
        break;
      }
      case 'money':
      {
        const amt = Math.round((card.amount * this.laws.cardPct) / 100);
        if (amt > 0) { p.money += amt; this.cash('bank', p.id, amt, 'card'); } else this.pay(p, null, -amt, true, { reason: 'card' });
        if (this.laws.cardPct !== 100) this.addLog(`Card money is at ${this.laws.cardPct}% by law: ${money(Math.abs(amt))}.`);
      }
        break;
      case 'jailfree': p.jailCards.push({ deck: deckName, idx }); break;
      case 'back': this.moveBack(p, card.n); break;
      case 'forward': this.moveBy(p, card.n); break;
      case 'jail': this.sendToJail(p); break;
      case 'perproperty': {
        const n = this.owners.filter((o) => o === p.id).length;
        const amt = Math.round((n * card.amount * this.laws.cardPct) / 100);
        if (!amt) break;
        this.addLog(amt > 0 ? `${p.name} collects ${money(amt)} for ${n} propert${n === 1 ? 'y' : 'ies'}.` : `${p.name} pays ${money(-amt)} for ${n} propert${n === 1 ? 'y' : 'ies'}.`);
        if (amt > 0) { p.money += amt; this.cash('bank', p.id, amt, 'card'); } else this.pay(p, null, -amt, true, { reason: 'card' });
        break;
      }
      case 'repairs': {
        let h = 0, ht = 0;
        this.owners.forEach((o, i) => {
          if (o !== p.id) return;
          if (this.houses[i] === 5) ht++; else h += this.houses[i];
        });
        const cost = h * card.house + ht * card.hotel;
        if (cost > 0) {
          this.addLog(`${p.name} pays ${money(cost)} for ${h} house(s) and ${ht} hotel(s).`);
          this.pay(p, null, cost, true, { reason: 'card' });
        }
        break;
      }
      case 'payeach':
        for (const q of this.active()) if (q !== p) this.pay(p, q.id, Math.round((card.amount * this.laws.cardPct) / 100), false, { reason: 'card' });
        break;
      case 'collecteach':
        for (const q of this.active()) if (q !== p) this.pay(q, p.id, Math.round((card.amount * this.laws.cardPct) / 100), false, { reason: 'card' });
        break;
      default: break;
    }
  }

  // ---------- buying & auctions ----------
  buy(p) {
    const e = this.canAct(p); if (e) return e;
    if (this.turn.phase !== 'buy') return 'There is nothing to buy right now.';
    const i = this.turn.pending, t = TILES[i];
    const price = this.price(i);
    if (p.money < price) return `You need ${money(price)} — you have ${money(p.money)}. Mortgage something or let it go to auction.`;
    p.money -= price;
    this.cash(p.id, 'bank', price, 'buy', i);
    this.owners[i] = p.id;
    this.addLog(`${p.name} bought ${t.name} for ${money(price)}.`);
    this.emit({ type: 'buy', pid: p.id, tile: i });
    this.turn.phase = 'resolving';
    this.settle();
    return null;
  }

  decline(p) {
    const e = this.canAct(p); if (e) return e;
    if (this.turn.phase !== 'buy') return 'There is nothing to auction right now.';
    const i = this.turn.pending;
    if (!this.laws.auctions) {
      this.addLog(`${p.name} passed on ${TILES[i].name}. It stays with the bank.`);
      this.turn.phase = 'resolving';
      this.settle();
      return null;
    }
    this.turn.phase = 'auction';
    this.auction = { tile: i, bid: 0, bidderId: null, out: {}, endsAt: Date.now() + this.clockMs('auction') };
    this.addLog(`${p.name} passed on ${TILES[i].name}. Auction! Anyone can bid.`);
    this.scheduleAuction();
    return null;
  }

  scheduleAuction() {
    clearTimeout(this.auctionTimer);
    if (!this.auction) return;
    this.auctionTimer = setTimeout(() => { this.finishAuction(); this.flush(); },
      Math.max(0, this.auction.endsAt - Date.now()));
  }

  // "+10": on top of whatever the highest bid is when it arrives, so a quick rival can't make it too low
  raise(add) { return this.auction && [1, 10, 50, 100].includes(add) ? this.auction.bid + add : NaN; }

  bid(p, amount) {
    const a = this.auction;
    if (!a) return 'There is no auction running.';
    if (p.bankrupt) return 'You are out of the game.';
    if (!isAmount(amount)) return 'Enter a whole number.';
    if (amount <= a.bid) return `Your bid must be higher than ${money(a.bid)}.`;
    if (amount > p.money) return `You only have ${money(p.money)}.`;
    a.bid = amount; a.bidderId = p.id; delete a.out[p.id];
    a.endsAt = Math.max(a.endsAt, Date.now() + this.clockMs('extend'));
    this.addLog(`${p.name} bids ${money(amount)}.`);
    this.lastCall();
    this.scheduleAuction();
    return null;
  }

  // "I'm out": a player who won't bid any more (they can still change their mind until the hammer falls)
  passBid(p) {
    const a = this.auction;
    if (!a) return 'There is no auction running.';
    if (p.bankrupt) return 'You are out of the game.';
    if (a.bidderId === p.id) return 'You have the highest bid.';
    a.out[p.id] = true;
    this.lastCall();
    this.scheduleAuction();
    return null;
  }

  // Nobody left who could or wants to outbid the leader: no need to wait for the whole clock
  lastCall() {
    const a = this.auction;
    if (this.active().some((q) => q.id !== a.bidderId && !a.out[q.id] && q.money > a.bid)) return;
    a.endsAt = Math.min(a.endsAt, Date.now() + (a.bidderId ? LAST_CALL_MS : 900));
  }

  finishAuction() {
    const a = this.auction;
    if (!a) return;
    clearTimeout(this.auctionTimer);
    this.auction = null;
    const t = TILES[a.tile];
    const winner = a.bidderId && this.player(a.bidderId);
    if (winner && !winner.bankrupt) {
      this.pay(winner, null, a.bid, false, { reason: 'buy', tile: a.tile });
      this.owners[a.tile] = winner.id;
      this.addLog(`${winner.name} won ${t.name} at auction for ${money(a.bid)}.`);
      this.emit({ type: 'buy', pid: winner.id, tile: a.tile, auction: true, amount: a.bid });
    } else {
      this.addLog(`No bids — ${t.name} stays with the bank.`);
      this.emit({ type: 'unsold', tile: a.tile });
    }
    if (this.status !== 'playing') return;
    this.turn.phase = 'resolving';
    this.settle();
  }

  // ---------- jail ----------
  payBail(p) {
    const e = this.canAct(p); if (e) return e;
    if (!p.inJail) return 'You are not in custody.';
    if (this.turn.phase !== 'roll') return 'You can only pay bail before rolling.';
    if (p.money < this.laws.bail) return `Bail is ${money(this.laws.bail)}.`;
    this.pay(p, null, this.laws.bail, true, { reason: 'bail', tile: JAIL_INDEX });
    p.inJail = false; p.jailTurns = 0;
    this.addLog(`${p.name} paid ${money(this.laws.bail)} bail and is free.`);
    return null;
  }

  useJailCard(p) {
    const e = this.canAct(p); if (e) return e;
    if (!p.inJail) return 'You are not in custody.';
    if (this.turn.phase !== 'roll') return 'Use the card before rolling.';
    const c = p.jailCards.pop();
    if (!c) return 'You have no release pass.';
    this.decks[c.deck].push(c.idx);
    p.inJail = false; p.jailTurns = 0;
    this.addLog(`${p.name} used a release pass.`);
    return null;
  }

  // ---------- building & mortgages (allowed any time during the game) ----------
  ownedProperty(p, i) {
    if (this.status !== 'playing') return 'The game is not running.';
    if (p.bankrupt) return 'You are out of the game.';
    if (!isTile(i) || !OWNABLE.has(TILES[i].type)) return 'That is not a property.';
    if (this.owners[i] !== p.id) return 'You do not own that.';
    return null;
  }

  build(p, i) {
    const e = this.ownedProperty(p, i); if (e) return e;
    const t = TILES[i];
    if (t.type !== 'property') return 'You can only build on city/street properties.';
    const g = GROUP_TILES[t.group];
    const free = this.laws.buildWithoutSet; // Small Business Encouragement Act: no full set needed
    if (!free && !this.ownsGroup(p.id, t.group)) return `You need all ${GROUPS[t.group].label.toLowerCase()} properties first.`;
    const mineInGroup = free ? g.filter((x) => this.owners[x] === p.id) : g;
    if (mineInGroup.some((x) => this.mortgaged[x])) return 'Pay off the mortgages in this colour group first.';
    if (this.houses[i] >= 5) return 'This property already has a hotel.';
    if (this.houses[i] > Math.min(...mineInGroup.map((x) => this.houses[x]))) return 'Build evenly: add houses to your other properties in this group first.';
    const cost = this.houseCost(t.group);
    if (p.money < cost) return `A building costs ${money(cost)}.`;
    if (this.houses[i] === 4) {
      if (this.hotelsLeft <= 0) return 'The bank has no hotels left.';
      this.hotelsLeft--; this.housesLeft += 4;
    } else {
      if (this.housesLeft <= 0) return 'The bank has no houses left.';
      this.housesLeft--;
    }
    p.money -= cost;
    this.cash(p.id, 'bank', cost, 'build', i);
    this.houses[i]++;
    this.emit({ type: 'build', pid: p.id, tile: i, houses: this.houses[i] });
    this.addLog(`${p.name} built ${this.houses[i] === 5 ? 'a hotel' : 'a house'} on ${t.name}.`);
    return null;
  }

  sell(p, i) {
    const e = this.ownedProperty(p, i); if (e) return e;
    const t = TILES[i];
    if (!this.houses[i]) return 'There is nothing built here.';
    const g = GROUP_TILES[t.group];
    const mineInGroup = g.filter((x) => this.owners[x] === p.id);
    if (this.houses[i] < Math.max(...mineInGroup.map((x) => this.houses[x]))) return 'Sell evenly: sell from the other properties in this group first.';
    if (this.houses[i] === 5) {
      if (this.housesLeft < 4) return 'The bank does not have 4 houses to replace the hotel. Sell a hotel elsewhere first or wait.';
      this.hotelsLeft++; this.housesLeft -= 4;
    } else {
      this.housesLeft++;
    }
    const refund = Math.round(this.houseCost(t.group) / 2);
    p.money += refund;
    this.cash('bank', p.id, refund, 'sell', i);
    this.houses[i]--;
    this.emit({ type: 'build', pid: p.id, tile: i, houses: this.houses[i], sold: true });
    this.addLog(`${p.name} sold a building on ${t.name} for ${money(refund)}.`);
    return null;
  }

  mortgage(p, i) {
    const e = this.ownedProperty(p, i); if (e) return e;
    if (this.mortgaged[i]) return 'Already mortgaged.';
    if (this.tileHasBuildingsInGroup(i)) return 'Sell all buildings in this colour group first.';
    this.mortgaged[i] = true;
    p.money += mortgageValue(i);
    this.cash('bank', p.id, mortgageValue(i), 'mortgage', i);
    this.emit({ type: 'mortgage', pid: p.id, tile: i, on: true });
    this.addLog(`${p.name} mortgaged ${TILES[i].name} for ${money(mortgageValue(i))}.`);
    return null;
  }

  unmortgage(p, i) {
    const e = this.ownedProperty(p, i); if (e) return e;
    if (!this.mortgaged[i]) return 'It is not mortgaged.';
    const cost = unmortgageCost(i);
    if (p.money < cost) return `Paying off the mortgage costs ${money(cost)}.`;
    p.money -= cost;
    this.cash(p.id, 'bank', cost, 'unmortgage', i);
    this.mortgaged[i] = false;
    this.emit({ type: 'mortgage', pid: p.id, tile: i, on: false });
    this.addLog(`${p.name} paid off the mortgage on ${TILES[i].name} (${money(cost)}).`);
    return null;
  }

  // ---------- trading ----------
  validTradeSide(owner, side) {
    if (!side || typeof side !== 'object') return 'Bad trade.';
    if (!isAmount(side.money)) return 'Money amounts must be whole numbers.';
    if (!Array.isArray(side.props) || side.props.length > 28) return 'Bad trade.';
    if (new Set(side.props).size !== side.props.length) return 'Bad trade.';
    for (const i of side.props) {
      if (!isTile(i) || this.owners[i] !== owner.id) return `${owner.name} no longer owns everything in this offer.`;
      if (this.tileHasBuildingsInGroup(i)) return `${TILES[i].name}: sell the buildings in its colour group before trading it.`;
    }
    if (side.money > Math.max(0, owner.money)) return `${owner.name} does not have ${money(side.money)}.`;
    return null;
  }

  proposeTrade(p, tr) {
    if (this.status !== 'playing' || p.bankrupt) return 'You cannot trade now.';
    if (this.trade) return 'Another trade is already waiting for an answer.';
    if (!tr || typeof tr !== 'object') return 'Bad trade.';
    const other = this.player(tr.to);
    if (!other || other === p || other.bankrupt) return 'Pick a player to trade with.';
    const give = { money: tr.give?.money ?? 0, props: tr.give?.props ?? [] };
    const get = { money: tr.get?.money ?? 0, props: tr.get?.props ?? [] };
    const e = this.validTradeSide(p, give) || this.validTradeSide(other, get);
    if (e) return e;
    if (!give.money && !get.money && !give.props.length && !get.props.length) return 'The trade is empty.';
    this.trade = { from: p.id, to: other.id, give, get }; this.tradeSerial = this.turnSerial;
    this.addLog(`${p.name} offered a trade to ${other.name}.`);
    return null;
  }

  respondTrade(p, accept) {
    const tr = this.trade;
    if (!tr || tr.to !== p.id) return 'There is no trade waiting for you.';
    const from = this.player(tr.from);
    this.trade = null;
    if (from.bot) offerAnswered(this, tr, accept);
    if (!accept) { this.addLog(`${p.name} declined ${from.name}'s trade.`); return null; }
    const e = this.validTradeSide(from, tr.give) || this.validTradeSide(p, tr.get);
    if (e) { this.addLog('Trade cancelled — something changed since it was offered.'); return e; }
    from.money += tr.get.money - tr.give.money;
    p.money += tr.give.money - tr.get.money;
    for (const i of tr.give.props) this.owners[i] = p.id;
    for (const i of tr.get.props) this.owners[i] = from.id;
    this.addLog(`${p.name} accepted the trade with ${from.name}.`);
    const list = (side) => [...side.props.map((i) => TILES[i].name), ...(side.money ? [money(side.money)] : [])].join(', ') || '—';
    this.addLog(`🤝 ${from.name} gets ${list(tr.get)} · ${p.name} gets ${list(tr.give)}`);
    this.emit({ type: 'trade', from: from.id, to: p.id, give: tr.give, get: tr.get });
    return null;
  }

  cancelTrade(p) {
    if (!this.trade || this.trade.from !== p.id) return 'You have no open trade offer.';
    if (p.bot) offerAnswered(this, this.trade, false);
    this.trade = null;
    this.addLog(`${p.name} withdrew their trade offer.`);
    return null;
  }

  // ---------- bankruptcy ----------
  declareBankruptcy(p) {
    if (this.status !== 'playing' || p.bankrupt) return 'You cannot do that now.';
    this.bankrupt(p, false);
    return null;
  }

  bankrupt(p, toBank) {
    // Sell all buildings back to the bank at half price.
    this.owners.forEach((o, i) => {
      if (o !== p.id || !this.houses[i]) return;
      p.money += Math.round((this.houses[i] * this.houseCost(TILES[i].group)) / 2);
      if (this.houses[i] === 5) this.hotelsLeft++; else this.housesLeft += this.houses[i];
      this.houses[i] = 0;
    });
    const cred = !toBank && p.money < 0 && p.creditor ? this.player(p.creditor) : null;
    if (cred && !cred.bankrupt) {
      cred.money += p.money; // the creditor only keeps what the debtor could really pay
      this.owners.forEach((o, i) => { if (o === p.id) this.owners[i] = cred.id; });
      cred.jailCards.push(...p.jailCards);
      this.addLog(`${p.name} is bankrupt! Everything they own goes to ${cred.name}.`);
    } else {
      this.owners.forEach((o, i) => {
        if (o === p.id) { this.owners[i] = null; this.mortgaged[i] = false; }
      });
      for (const c of p.jailCards) this.decks[c.deck].push(c.idx);
      this.addLog(`${p.name} is bankrupt! Their properties go back to the bank.`);
    }
    p.money = 0; p.jailCards = []; p.bankrupt = true; p.inJail = false;
    this.emit({ type: 'bankrupt', pid: p.id });
    if (this.vote) {
      if (this.vote.pid === p.id) { clearTimeout(this.voteTimer); this.vote = null; this.addLog(`The vote is cancelled: ${p.name} is out of the game.`); }
      else { delete this.vote.votes[p.id]; this.checkVote(); } // from now on they vote with the people
    }

    if (this.trade && (this.trade.from === p.id || this.trade.to === p.id)) this.trade = null;
    if (this.auction && this.auction.bidderId === p.id) { this.auction.bid = 0; this.auction.bidderId = null; }

    const left = this.active();
    if (left.length <= 1) {
      this.finish(left[0], 'last');
      return;
    }
    // every person is out: don't let the computers play on by themselves (someone who is away is still a person)
    if (!left.some((q) => !q.bot)) { this.finish(this.richest(), 'bots'); return; }
    if (this.current() === p && !this.auction) this.advanceTurn();
  }

  dispose() { for (const p of this.players) clearTimeout(p.awayTimer); clearTimeout(this.auctionTimer); clearTimeout(this.voteTimer); this.clearTurnTimer(); this.clock?.stop(); }

  // Things that happen once every player has had a turn
  endOfRound() {
    this.round++;
    // Property tax
    if (this.laws.propertyTax > 0) {
      for (const q of this.active()) {
        const n = this.owners.filter((o) => o === q.id).length;
        if (!n) continue;
        const tax = n * this.laws.propertyTax;
        this.addLog(`Property tax: ${q.name} pays ${money(tax)} for ${n} propert${n === 1 ? 'y' : 'ies'}.`);
        this.pay(q, null, tax, true, { reason: 'tax' });
      }
    }
    // The Room and Board Act: THE MILITARY advances one die and bills the owner of where it stops
    if (this.laws.military) {
      if (!this.military) this.military = { pos: 0 };
      const d = die(), from = this.military.pos, to = (from + d) % TILES.length;
      this.military.pos = to;
      this.emit({ type: 'military', from, to, die: d });
      const owner = this.owners[to], t = TILES[to];
      if (owner && !this.mortgaged[to] && OWNABLE.has(t.type)) {
        const o = this.player(owner);
        const rent = this.rentFor(to, d);
        this.addLog(`🪖 THE MILITARY rolls ${d} and moves to ${t.name}. ${o.name} pays ${money(rent)} rent to the Defense Budget.`);
        this.pay(o, null, rent, false, { reason: 'military', tile: to });
      } else {
        this.addLog(`🪖 THE MILITARY rolls ${d} and moves to ${t.name}.`);
      }
    }
  }

  // ---------- Skupština: propose and vote on new laws ----------
  resetLaws() {
    clearTimeout(this.voteTimer);
    this.laws = startingLaws(this.settings);
    this.vote = null; this.lawLog = []; this.military = null;
  }

  // One-time acts
  runAct(key, value) {
    if (key === 'liquidity') {
      for (const q of this.active()) { q.money += value; this.cash('bank', q.id, value, 'law'); }
      this.addLog(`💸 The Liquidity Act: every player receives ${money(value)} from the bank.`);
    } else if (key === 'amnesty') {
      const freed = this.active().filter((q) => q.inJail);
      for (const q of freed) { q.inJail = false; q.jailTurns = 0; }
      this.addLog(freed.length ? `🕊️ Amnesty! ${freed.map((q) => q.name).join(', ')} walk${freed.length === 1 ? 's' : ''} free.` : '🕊️ Amnesty declared — but nobody was inside.');
    } else if (key === 'debtRelief') {
      const owing = this.active().filter((q) => q.money < 0);
      for (const q of owing) { this.cash('bank', q.id, -q.money, 'law'); q.money = 0; q.creditor = null; }
      this.addLog(owing.length ? `🧾 Debt relief: the bank pays off the debts of ${owing.map((q) => q.name).join(', ')}.` : '🧾 Debt relief declared — but nobody was in debt.');
    } else if (key === 'eminentDomain') {
      const seized = [];
      this.owners.forEach((o, i) => { if (o && this.mortgaged[i]) { seized.push(TILES[i].name); this.owners[i] = null; this.mortgaged[i] = false; } });
      this.addLog(seized.length ? `🏛️ Eminent domain: the bank takes back ${seized.join(', ')}.` : '🏛️ Eminent domain declared — but nothing was mortgaged.');
    }
  }

  // ---------- after losing, and quick reactions (rules in afterlife.js) ----------
  back(p, target) {
    const e = backError(this, p, target); if (e) return e;
    p.backed = target;
    this.addLog(`🎖️ ${p.name} is backing ${this.player(target).name} to win.`);
    return null;
  }
  react(p, r) {
    if (this.status === 'lobby') return 'The game is not running.';
    const e = reactError(p, r); if (e) return e;
    this.lastActivity = Date.now();
    this.onReact({ pid: p.id, r });
    return null;
  }

  // The count so far, with the people's vote (all bankrupt players = one voter)
  voteTally() { return tally(this.laws.votesNeeded, this.active(), this.vote.votes, this.vote.people); }
  voteTotals() {
    const { yes, no, undecided, needed, voters, people } = this.voteTally();
    return { yes, no: no - undecided, needed, voters, people: { ...people, votes: this.vote.people } };
  }

  propose(p, key, value) {
    if (!this.settings.nomic) return 'The Skupština is off for this game.';
    if (this.status !== 'playing') return 'The game is not running.';
    if (!this.isCurrent(p)) return 'You can propose a law on your own turn.';
    if (this.auction) return 'Wait for the auction to finish.';
    if (this.vote) return 'A vote is already under way.';
    if (this.turn.proposed) return 'You can propose one law per turn.';
    if (p.money < 0) return 'Get out of debt before you make laws.';
    const law = LAW_BY_KEY[key];
    if (!law || !law.choices.includes(value)) return 'That law or value does not exist.';
    if (!law.act && this.laws[key] === value) return 'That is already the law.';
    this.turn.proposed = true;
    this.vote = { id: ++this.voteSeq, pid: p.id, law: key, act: !!law.act, from: law.act ? null : this.laws[key], to: value, votes: { [p.id]: true }, people: {}, endsAt: Date.now() + this.clockMs('vote') };
    this.addLog(law.act
      ? `⚖️ ${p.name} proposes ${law.name}: ${lawText(key, value)}. Everyone votes!`
      : `⚖️ ${p.name} proposes a new law — ${law.name}: ${lawText(key, this.laws[key])} → ${lawText(key, value)}. Everyone votes!`);
    this.emit({ type: 'proposal', pid: p.id, law: key, from: this.vote.from, to: value });
    this.armVoteTimer(this.clockMs('vote'));
    this.checkVote();
    return null;
  }

  armVoteTimer(ms) {
    const id = this.vote.id;
    clearTimeout(this.voteTimer);
    this.voteTimer = setTimeout(() => { if (this.vote?.id === id) { this.resolveVote(); this.flush(); } }, ms);
  }

  castVote(p, yes) {
    const v = this.vote;
    if (!v) return 'There is nothing to vote on.';
    const box = p.bankrupt ? v.people : v.votes; // bankrupt players vote together, as the people
    if (Object.hasOwn(box, p.id)) return 'You have already voted.';
    box[p.id] = p.bankrupt ? yes === true : !!yes;
    this.checkVote();
    return null;
  }

  // Close the vote early once the result can no longer change.
  checkVote() {
    const v = this.vote; if (!v) return;
    const waiting = canStillVote(this.players, v.people).length;
    if (settled(this.laws.votesNeeded, this.active(), v.votes, v.people, waiting)) return this.resolveVote();
    // Only the people are left: they get a few seconds, never the whole clock
    if (!v.lastCall && this.active().every((q) => q.id in v.votes)) {
      v.lastCall = true;
      const ms = Math.min(this.clockMs('people'), Math.max(0, v.endsAt - Date.now()));
      v.endsAt = Date.now() + ms;
      this.armVoteTimer(ms);
    }
  }

  resolveVote() {
    const v = this.vote; if (!v) return;
    const { yes, no, needed: need, passed, people } = this.voteTally(); // an active player who didn't vote counts as no
    clearTimeout(this.voteTimer);
    this.vote = null;
    if (people.choice) this.addLog(`🗣️ The people are ${people.choice === 'yes' ? 'for' : 'against'} it (${people.yes}–${people.no}).`);
    else if (people.yes) this.addLog("🗣️ The people's vote is a tie, so it doesn't count.");
    const law = LAW_BY_KEY[v.law], author = this.player(v.pid);
    if (passed) {
      this.lawLog.push({ n: this.lawLog.length + 1, law: v.law, act: !!law.act, from: v.from, to: v.to, pid: v.pid, name: author?.name, yes, no });
      if (law.act) {
        this.addLog(`✅ ${law.name} passed (${yes}–${no})!`);
        this.runAct(v.law, v.to);
      } else {
        this.laws[v.law] = v.to;
        if (['auctions', 'freeParking', 'doubleGo'].includes(v.law)) this.settings[v.law] = v.to; // keep the match options in step
        this.addLog(`✅ Law passed (${yes}–${no}): ${law.name} is now ${lawText(v.law, v.to)}.`);
        if (v.law === 'military') this.military = v.to ? (this.military || { pos: 0 }) : null;
      }
      // Sunlight Is the Best Disinfectant Act: the two sponsors pay
      if (this.laws.sunlight > 0) {
        const second = Object.keys(v.votes).find((id) => id !== v.pid && v.votes[id] === true);
        for (const s of [author, second && this.player(second)]) {
          if (!s || s.bankrupt) continue;
          this.addLog(`Sunlight Act: sponsor ${s.name} pays ${money(this.laws.sunlight)} to the bank.`);
          this.pay(s, null, this.laws.sunlight, false, { reason: 'law' });
        }
      }
      if (v.law === 'jailOpen' && !v.to) {
        for (const q of this.active()) if (q.inJail) { q.inJail = false; q.jailTurns = 0; this.addLog(`${q.name} walks out of the abolished cells.`); }
      }
      if (v.law === 'freeParking' && !v.to && this.pot > 0) { this.addLog(`The Kafana pot (${money(this.pot)}) goes back to the bank.`); this.pot = 0; }
      const bonus = this.laws.lawBonus;
      if (author && !author.bankrupt && bonus > 0) {
        author.money += bonus;
        this.cash('bank', author.id, bonus, 'law');
        this.addLog(`${author.name} receives the lawmaker bonus: ${money(bonus)}.`);
      }
    } else {
      this.addLog(law.act
        ? `❌ ${law.name} rejected (${yes}–${no}, needed ${need}).`
        : `❌ Proposal rejected (${yes}–${no}, needed ${need}): ${law.name} stays ${lawText(v.law, v.from)}.`);
    }
    this.emit({ type: 'law', passed, pid: v.pid, law: v.law, from: v.from, to: v.to, yes, no });
  }
}
