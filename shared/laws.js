// Skupština: the rulebook. Every law here is read by the rules engine, so a law that passes a vote
// changes the game immediately. Shared by the server and the browser.
import { RULES } from './board.js';

const din = (v) => `${v} ${RULES.currency}`;
const pct = (v) => `${v}%`;
const onOff = (v) => (v ? 'On' : 'Off');

export const LAW_GROUPS = ['Money', 'Property', 'Movement', 'Dice & custody', 'Lawmaking', 'One-time acts'];
export const LAWS = [
  // Money
  { group: 'Money', key: 'goSalary', name: 'START salary', desc: 'Paid when you pass START.', choices: [100, 150, 200, 250, 300, 400], fmt: din },
  { group: 'Money', key: 'basicIncome', name: 'Basic income', desc: 'Every player gets this from the bank at the start of their turn.', choices: [0, 10, 25, 50], fmt: din },
  { group: 'Money', key: 'wealthTax', name: 'Wealth tax on START', desc: 'When you pass START you pay this share of your cash.', choices: [0, 5, 10, 20], fmt: pct },
  { group: 'Money', key: 'taxPct', name: 'Taxes', desc: 'The heating bill and the car inspection are multiplied by this.', choices: [0, 50, 100, 200], fmt: pct },
  { group: 'Money', key: 'cardPct', name: 'Card money', desc: 'Money won or paid on Promaja and Komšiluk cards is multiplied by this.', choices: [50, 100, 200], fmt: pct },
  { group: 'Money', key: 'freeParking', name: 'Kafana jackpot', desc: 'Taxes and fines go into a pot; landing on Kafana wins it.', choices: [true, false], fmt: onOff },
  { group: 'Money', key: 'tourism', name: 'Tourism grant', desc: 'Landing on Kafana pays you this from the bank.', choices: [0, 50, 100], fmt: din },
  { group: 'Money', key: 'doubleGo', name: 'Land on START pays double', desc: 'Landing exactly on START pays the salary twice.', choices: [true, false], fmt: onOff },
  // Property
  { group: 'Property', key: 'propertyPct', name: 'Property prices', desc: 'What streets, stations and utilities cost to buy from the bank.', choices: [50, 75, 100, 125, 150], fmt: pct },
  { group: 'Property', key: 'rentPct', name: 'Rent', desc: 'Every rent is multiplied by this.', choices: [50, 75, 100, 150, 200], fmt: pct },
  { group: 'Property', key: 'robinHood', name: 'Robin Hood rent', desc: 'This share of every rent goes to the poorest other player instead of the owner.', choices: [0, 10, 25], fmt: pct },
  { group: 'Property', key: 'landlordJail', name: 'Rent from custody', desc: 'Owners who are in custody still collect rent.', choices: [true, false], fmt: onOff },
  { group: 'Property', key: 'buildPct', name: 'Building costs', desc: 'Houses and hotels cost this much of the normal price.', choices: [50, 75, 100, 150], fmt: pct },
  { group: 'Property', key: 'stationFlat', name: 'Affordable Transportation Act', desc: `Rent at every station is a flat ${RULES.stationFlat} din, however many stations the owner has.`, choices: [true, false], fmt: onOff },
  { group: 'Property', key: 'buildWithoutSet', name: 'Small Business Encouragement Act', desc: 'Build houses and hotels without owning the whole colour group (still build evenly on the streets you own).', choices: [true, false], fmt: onOff },
  { group: 'Property', key: 'rentCap', name: 'Rent control', desc: 'No rent may be higher than this.', choices: [0, 100, 250, 500], fmt: (v) => (v ? din(v) : 'No limit') },
  { group: 'Property', key: 'propertyTax', name: 'Property tax', desc: 'At the end of every round, owners pay this for each property they own.', choices: [0, 5, 10, 20], fmt: (v) => (v ? `${din(v)} each` : 'None') },
  { group: 'Property', key: 'auctions', name: 'Auctions', desc: 'A street nobody buys goes up for auction.', choices: [true, false], fmt: onOff },
  // Movement
  { group: 'Movement', key: 'moveBackward', name: 'Move backwards', desc: 'After rolling, you may move backwards instead of forwards (no salary for passing START backwards).', choices: [true, false], fmt: onOff },
  { group: 'Movement', key: 'singleDie', name: 'Move one die', desc: 'After rolling, you may move by just one of the two dice instead of their total.', choices: [true, false], fmt: onOff },
  { group: 'Movement', key: 'shortMoveRent', name: 'Short-move rent', desc: 'If you move by just one die, you also pay any rent owed on the space the full roll would have reached.', choices: [true, false], fmt: onOff },
  { group: 'Movement', key: 'casusBelli', name: 'Casus belli', desc: 'When you land on a space with other pieces, you take this much from each of them.', choices: [0, 25, 50, 100], fmt: (v) => (v ? din(v) : 'Off') },
  { group: 'Movement', key: 'military', name: 'The Room and Board Act', desc: 'THE MILITARY tours the board: at the end of every round it moves forward by one die from START, and the owner of the property it lands on pays the rent to the Defense Budget.', choices: [true, false], fmt: onOff },
  // Dice & custody
  { group: 'Dice & custody', key: 'doublesAgain', name: 'Doubles roll again', desc: 'Rolling doubles gives you another roll.', choices: [true, false], fmt: onOff },
  { group: 'Dice & custody', key: 'doublesBonus', name: 'Doubles bonus', desc: 'The bank pays you this every time you roll doubles.', choices: [0, 25, 50, 100], fmt: din },
  { group: 'Dice & custody', key: 'tripleJail', name: 'Three doubles → custody', desc: 'Rolling doubles three times in a row puts you in custody.', choices: [true, false], fmt: onOff },
  { group: 'Dice & custody', key: 'jailOpen', name: 'Custody', desc: 'Off abolishes custody: nobody can be sent there, and everyone inside walks free.', choices: [true, false], fmt: (v) => (v ? 'Open' : 'Abolished') },
  { group: 'Dice & custody', key: 'jailTurns', name: 'Time in custody', desc: 'Tries at rolling doubles before you must pay bail.', choices: [1, 2, 3, 4], fmt: (v) => `${v} ${v === 1 ? 'try' : 'tries'}` },
  { group: 'Dice & custody', key: 'bail', name: 'Bail', desc: 'What it costs to get out of custody.', choices: [0, 30, 60, 100, 200], fmt: din },
  { group: 'Dice & custody', key: 'visitFee', name: 'Passing-by fee', desc: 'Landing on Pritvor while only passing by costs this.', choices: [0, 25, 50], fmt: din },
  // Lawmaking
  { group: 'Lawmaking', key: 'lawBonus', name: 'Lawmaker bonus', desc: 'Paid by the bank to whoever proposed a law that passes.', choices: [0, 25, 50, 100], fmt: din },
  { group: 'Lawmaking', key: 'sunlight', name: 'Sunlight Is the Best Disinfectant Act', desc: 'When a law passes, its two sponsors (the proposer and the first player to vote yes) each pay this to the bank.', choices: [0, 25, 50, 100], fmt: (v) => (v ? din(v) : 'Off') },
  { group: 'Lawmaking', key: 'votesNeeded', name: 'Votes needed', desc: 'How many players must vote yes for a law to pass. Yes, this law can change too.', choices: ['majority', 'twothirds', 'unanimous'], fmt: (v) => ({ majority: 'More than half', twothirds: 'Two thirds', unanimous: 'Everyone' }[v]) },
  // One-time acts: they don't change a rule, they happen once when passed
  { group: 'One-time acts', act: true, key: 'liquidity', name: 'The Liquidity Act', desc: 'Every player immediately receives this from the bank. A one-time payment.', choices: [250, 500, 1000], fmt: (v) => `Everyone gets ${din(v)}` },
  { group: 'One-time acts', act: true, key: 'amnesty', name: 'Amnesty Act', desc: 'Everyone in custody is released at once.', choices: [true], fmt: () => 'Free everyone in custody' },
  { group: 'One-time acts', act: true, key: 'debtRelief', name: 'Debt Relief Act', desc: 'The bank pays off every debt, bringing players in the red back to 0 din.', choices: [true], fmt: () => 'Cancel all debts' },
  { group: 'One-time acts', act: true, key: 'eminentDomain', name: 'Eminent Domain Act', desc: 'The bank takes back every mortgaged property. Owners keep the money they borrowed.', choices: [true], fmt: () => 'Seize mortgaged land' },
];
export const LAW_BY_KEY = Object.fromEntries(LAWS.map((l) => [l.key, l]));

// The starting rulebook. Auctions, Kafana and double START come from the match options.
export function startingLaws(settings = {}) {
  return {
    goSalary: RULES.goSalary, rentPct: 100, taxPct: 100, bail: RULES.bail, jailTurns: 3, buildPct: 100, tripleJail: true,
    auctions: settings.auctions !== false, freeParking: !!settings.freeParking, doubleGo: !!settings.doubleGo,
    lawBonus: 50, votesNeeded: 'majority',
    basicIncome: 0, wealthTax: 0, cardPct: 100, propertyPct: 100, robinHood: 0, landlordJail: true,
    doublesAgain: true, doublesBonus: 0, jailOpen: true, visitFee: 0,
    tourism: 0, stationFlat: false, buildWithoutSet: false, rentCap: 0, propertyTax: 0,
    moveBackward: false, singleDie: false, shortMoveRent: false, casusBelli: 0, military: false, sunlight: 0,
  };
}
export const lawText = (key, value) => LAW_BY_KEY[key]?.fmt(value) ?? String(value);

// Yes votes needed out of n voters
export function votesRequired(rule, n) {
  if (rule === 'unanimous') return n;
  if (rule === 'twothirds') return Math.ceil((2 * n) / 3);
  return Math.floor(n / 2) + 1;
}
