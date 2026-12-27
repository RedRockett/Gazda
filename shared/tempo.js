// Game speed (match option). One place for every clock, shared by the server and the browser, so the
// computer players wait exactly as long as the pictures on screen take, and everyone sees the same pace.
import { BOARD_SIZE as N } from './board.js';

export const TEMPO = {
  // anim: dice, walking, payments…   read: things with words on them (cards, laws)
  // think: a computer player's pause before the next step   bidGap: between their bids while a person can still bid   auction/extend/vote/people: clocks in ms
  normal: { anim: 1, read: 1, think: 450, bidGap: 1400, auction: 15000, extend: 7000, vote: 30000, people: 8000 },
  fast: { anim: 0.55, read: 0.8, think: 280, bidGap: 900, auction: 10000, extend: 5000, vote: 20000, people: 6000 },
};
export const tempo = (speed) => TEMPO[speed] || TEMPO.normal;
export const LAST_CALL_MS = 3000; // "going once, going twice, last call!" always gets its three seconds

// Browser side: how much to stretch an animation. __animScale is the slow-motion switch for testing.
let speedNow = 'normal';
export const setSpeed = (speed) => { speedNow = speed; };
export const animScale = (kind = 'anim') => (globalThis.__animScale || 1) * tempo(speedNow)[kind];

// Server side: roughly how long the browser needs to play one event (they play one after another).
const steps = (e) => (e.mode === 'back' ? e.from - e.to + N : e.to - e.from + N) % N;
export function eventMs(e, speed) {
  const T = tempo(speed), a = (ms) => ms * T.anim, r = (ms) => ms * T.read;
  switch (e.type) {
    case 'dice': return a(2100);
    case 'move': return e.mode === 'jump' ? a(3400) : a(steps(e) * (steps(e) > 12 ? 125 : 170) + 200);
    case 'buy': return a(e.auction ? 2700 : 1300);
    case 'unsold': return a(1700);
    case 'mortgage': return a(1300);
    case 'card': return a(1300) + r(3000);
    case 'law': return r(2200);
    case 'bankrupt': return a(3000);
    case 'military': return a(1700);
    case 'trade': return r(1500);
    case 'build': return a(e.houses === 5 && !e.sold ? 900 : 250);
    case 'money':
      if (e.reason === 'rent') return a(2150);
      if (e.reason === 'jackpot') return a(3000);
      if (e.reason === 'start' || e.reason === 'buy' || e.reason === 'build' || e.reason === 'sell' || e.reason === 'mortgage' || (e.reason === 'law' && e.from === 'bank')) return 0; // plays along with something else
      return a(1000);
    default: return 0;
  }
}
