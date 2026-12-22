// Things to do after losing, plus the quick reactions everybody can send.
// The engine keeps the state; the rules live here so they're easy to read and to test.
import { votesRequired } from '../shared/laws.js';

// ---------- the people's vote (Nomicopoly) ----------
// All bankrupt players together are "the people". They count as ONE extra voter, not one each:
//   · more of them said yes than no  → one extra YES
//   · more of them said no than yes  → one extra NO
//   · a tie, or nobody voted         → nothing: the vote is counted exactly as if they weren't there
// Only votes that were cast count among the people (an active player who doesn't vote still counts as No).
//
// When the people do decide, the room has one more voter (n + 1), and the usual rule is applied to it:
//   more than half   floor((n+1)/2) + 1     two thirds   ceil(2(n+1)/3)     everyone   n + 1
// So with "everyone", a No from the people blocks a law just as any other No would, and a Yes changes
// nothing. A Yes from the people can never hurt a law, and a No can never help it, because one more voter
// raises the number of votes needed by one at most.
//
// Example, more than half: 2 players left, one for and one against. Normally 1 of 2 → rejected.
// With the people for it: 2 of 3 → passed.

export function peopleChoice(yes, no) { return yes > no ? 'yes' : no > yes ? 'no' : null; }

// Everything about the count right now. `rule` = votesNeeded law, `votes` = active players' votes by id,
// `people` = bankrupt players' votes by id.
export function tally(rule, active, votes, people = {}) {
  const yes = active.filter((q) => votes[q.id] === true).length;
  const undecided = active.filter((q) => !(q.id in votes)).length;
  const cast = Object.values(people);
  const pYes = cast.filter(Boolean).length, pNo = cast.length - pYes;
  return { ...count(rule, active.length, yes, peopleChoice(pYes, pNo)), undecided, people: { yes: pYes, no: pNo, choice: peopleChoice(pYes, pNo) } };
}
function count(rule, n, yes, choice) {
  const voters = n + (choice ? 1 : 0), total = yes + (choice === 'yes' ? 1 : 0);
  const needed = votesRequired(rule, voters);
  return { yes: total, no: voters - total, needed, voters, passed: total >= needed };
}

// Can the result still change? `waiting` = bankrupt players who could still vote.
export function settled(rule, active, votes, people, waiting) {
  const t = tally(rule, active, votes, people);
  const base = active.filter((q) => votes[q.id] === true).length;
  const choices = new Set();
  const { yes, no } = t.people;
  for (let y = 0; y <= waiting; y++) for (let n = 0; y + n <= waiting; n++) choices.add(peopleChoice(yes + y, no + n));
  const results = new Set();
  for (const c of choices) for (const y of [base, base + t.undecided]) results.add(count(rule, active.length, y, c).passed);
  return results.size === 1;
}

// Bankrupt people who are really there: computers and players who are offline are never waited for.
export const canStillVote = (players, people) => players.filter((q) => q.bankrupt && !q.bot && q.connected && !Object.hasOwn(people, q.id));

// ---------- backing a winner ----------
// A bankrupt player may back one remaining player, once per game, for bragging rights only.
export function backError(game, p, target) {
  if (game.status !== 'playing') return 'The game is not running.';
  if (!p.bankrupt) return 'Only players who are out can back a winner.';
  if (p.backed) return 'You have already backed a player.';
  const q = typeof target === 'string' ? game.player(target) : null;
  if (!q || q === p || q.bankrupt) return 'Pick a player who is still in the game.';
  return null;
}
export function backingResult(players, winnerId) {
  const backers = players.filter((q) => q.backed);
  if (!backers.length || !winnerId) return null;
  const right = backers.filter((q) => q.backed === winnerId).map((q) => q.name);
  return right.length ? `🎖️ Called it! Backed the winner: ${right.join(', ')}.` : '🎖️ Nobody backed the winner. What a surprise!';
}

// ---------- quick reactions ----------
export const REACTIONS = ['bravo', 'haha', 'opa', 'jao', 'srce', 'vatra', 'kafa', 'ajde'];
const GAP_MS = 1000, WINDOW_MS = 10000, MAX_IN_WINDOW = 5;
// Returns an error, or null if the reaction may be shown. `now` is a parameter so tests don't have to wait.
export function reactError(p, r, now = Date.now()) {
  if (typeof r !== 'string' || !REACTIONS.includes(r)) return 'Unknown reaction.';
  const recent = (p.reactions || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_IN_WINDOW || (recent.length && now - recent[recent.length - 1] < GAP_MS)) return 'Slow down a little.';
  recent.push(now);
  p.reactions = recent;
  return null;
}
