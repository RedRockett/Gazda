// Board data, rules constants and cards for GAZDA.
// This file is shared: the server uses it for the rules, the browser uses it to draw the board.
// To translate or re-theme the game, edit the names and card texts here.

export const RULES = {
  startMoney: 1500,
  goSalary: 200,
  bail: 50,
  maxPlayers: 6,
  minPlayers: 2,
  houseSupply: 32,
  hotelSupply: 12,
  mortgageInterest: 0.1,
  currency: 'din',
};

export const GROUPS = {
  brown:     { color: '#8B4513', house: 50,  label: 'Brown' },
  lightblue: { color: '#7EC8E3', house: 50,  label: 'Light blue' },
  pink:      { color: '#D93A96', house: 100, label: 'Pink' },
  orange:    { color: '#F7941D', house: 100, label: 'Orange' },
  red:       { color: '#E31E24', house: 150, label: 'Red' },
  yellow:    { color: '#F5D300', house: 150, label: 'Yellow' },
  green:     { color: '#1FA055', house: 200, label: 'Green' },
  darkblue:  { color: '#1C4FA0', house: 200, label: 'Dark blue' },
};

const P = (name, group, price, rent) => ({ type: 'property', name, group, price, rent });
const S = (name) => ({ type: 'station', name, price: 200 });
const U = (name, icon) => ({ type: 'utility', name, price: 150, icon });

// rent arrays: [no houses, 1 house, 2, 3, 4, hotel]
export const TILES = [
  { type: 'go', name: 'START' },
  P('Pirot', 'brown', 60, [2, 10, 30, 90, 160, 250]),
  { type: 'chest', name: 'Opštinska kasa' },
  P('Vranje', 'brown', 60, [4, 20, 60, 180, 320, 450]),
  { type: 'tax', name: 'Porez na dohodak', amount: 200 },
  S('Stanica Subotica'),
  P('Kraljevo', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
  { type: 'chance', name: 'Šansa' },
  P('Čačak', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
  P('Šabac', 'lightblue', 120, [8, 40, 100, 300, 450, 600]),
  { type: 'jail', name: 'Zatvor' },
  P('Smederevo', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  U('Elektroprivreda', '⚡'),
  P('Sombor', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  P('Pančevo', 'pink', 160, [12, 60, 180, 500, 700, 900]),
  S('Stanica Novi Sad'),
  P('Kragujevac', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  { type: 'chest', name: 'Opštinska kasa' },
  P('Subotica', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  P('Niš', 'orange', 200, [16, 80, 220, 600, 800, 1000]),
  { type: 'parking', name: 'Besplatan parking' },
  P('Zlatibor', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  { type: 'chance', name: 'Šansa' },
  P('Kopaonik', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  P('Petrovaradin', 'red', 240, [20, 100, 300, 750, 925, 1100]),
  S('Beograd Centar'),
  P('Zemun', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  P('Dorćol', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  U('Beogradski vodovod', '💧'),
  P('Novi Beograd', 'yellow', 280, [24, 120, 360, 850, 1025, 1200]),
  { type: 'gotojail', name: 'Idi u zatvor' },
  P('Vračar', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  P('Senjak', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  { type: 'chest', name: 'Opštinska kasa' },
  P('Dedinje', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
  S('Aerodrom Nikola Tesla'),
  { type: 'chance', name: 'Šansa' },
  P('Knez Mihailova', 'darkblue', 350, [35, 175, 500, 1100, 1300, 1500]),
  { type: 'tax', name: 'Porez na luksuz', amount: 100 },
  P('Beograd na vodi', 'darkblue', 400, [50, 200, 600, 1400, 1700, 2000]),
];

export const JAIL_INDEX = 10;
export const OWNABLE = new Set(['property', 'station', 'utility']);

export const GROUP_TILES = {};
TILES.forEach((t, i) => {
  if (t.type === 'property') (GROUP_TILES[t.group] ||= []).push(i);
});
export const STATIONS = TILES.map((t, i) => (t.type === 'station' ? i : -1)).filter((i) => i >= 0);
export const UTILITIES = TILES.map((t, i) => (t.type === 'utility' ? i : -1)).filter((i) => i >= 0);

export const mortgageValue = (i) => TILES[i].price / 2;
export const unmortgageCost = (i) => Math.ceil((TILES[i].price / 2) * (1 + RULES.mortgageInterest));

// Card actions:
// advance{to}  nearest{target:'station'|'utility'}  money{amount}  jailfree  back{n}  jail
// repairs{house,hotel}  payeach{amount}  collecteach{amount}
export const CHANCE = [
  { text: 'Advance to START. Collect 200 din.', kind: 'advance', to: 0 },
  { text: 'Weekend at the fortress: advance to Petrovaradin. If you pass START, collect 200 din.', kind: 'advance', to: 24 },
  { text: 'Visit the Smederevo fortress: advance to Smederevo. If you pass START, collect 200 din.', kind: 'advance', to: 11 },
  { text: 'Take a walk by the river: advance to Beograd na vodi.', kind: 'advance', to: 39 },
  { text: 'Catch the train at Stanica Subotica. If you pass START, collect 200 din.', kind: 'advance', to: 5 },
  { text: 'Advance to the nearest station. If it is owned, pay the owner twice the rent.', kind: 'nearest', target: 'station' },
  { text: 'Advance to the nearest station. If it is owned, pay the owner twice the rent.', kind: 'nearest', target: 'station' },
  { text: 'Advance to the nearest utility. If it is owned, roll the dice and pay the owner 10× the result.', kind: 'nearest', target: 'utility' },
  { text: 'The bank pays you a dividend of 50 din.', kind: 'money', amount: 50 },
  { text: 'Get out of jail free. Keep this card until you need it.', kind: 'jailfree' },
  { text: 'Go back 3 spaces.', kind: 'back', n: 3 },
  { text: 'Go directly to jail. Do not pass START.', kind: 'jail' },
  { text: 'General repairs on all your property: pay 25 din per house and 100 din per hotel.', kind: 'repairs', house: 25, hotel: 100 },
  { text: 'Parking ticket in Knez Mihailova: pay 15 din.', kind: 'money', amount: -15 },
  { text: 'You were elected president of the house council. Pay every player 50 din.', kind: 'payeach', amount: 50 },
  { text: 'Your construction loan matures. Collect 150 din.', kind: 'money', amount: 150 },
];

export const CHEST = [
  { text: 'Advance to START. Collect 200 din.', kind: 'advance', to: 0 },
  { text: 'Bank error in your favour. Collect 200 din.', kind: 'money', amount: 200 },
  { text: 'Dentist bill: pay 50 din.', kind: 'money', amount: -50 },
  { text: 'You sold your old Yugo. Collect 50 din.', kind: 'money', amount: 50 },
  { text: 'Get out of jail free. Keep this card until you need it.', kind: 'jailfree' },
  { text: 'Go directly to jail. Do not pass START.', kind: 'jail' },
  { text: 'Holiday fund matures. Collect 100 din.', kind: 'money', amount: 100 },
  { text: 'Tax refund. Collect 20 din.', kind: 'money', amount: 20 },
  { text: 'It is your slava! Collect 10 din from every player.', kind: 'collecteach', amount: 10 },
  { text: 'Life insurance matures. Collect 100 din.', kind: 'money', amount: 100 },
  { text: 'Hospital fees: pay 100 din.', kind: 'money', amount: -100 },
  { text: 'School fees: pay 50 din.', kind: 'money', amount: -50 },
  { text: 'Consulting fee. Collect 25 din.', kind: 'money', amount: 25 },
  { text: 'Street repairs: pay 40 din per house and 115 din per hotel.', kind: 'repairs', house: 40, hotel: 115 },
  { text: 'Second place at the rakija festival. Collect 10 din.', kind: 'money', amount: 10 },
  { text: 'Your aunt in Vienna left you 100 din.', kind: 'money', amount: 100 },
];

// Every player has a different colour and a different piece (the server enforces this).
// Eight colours that are easy to tell apart on the board (no near-duplicates like red/pink or blue/cyan)
export const PLAYER_COLORS = ['#E53935', '#1E88E5', '#43A047', '#FDD835', '#8E24AA', '#FB8C00', '#263238', '#F5F5F5'];
export const PLAYER_TOKENS = ['cone', 'sphere', 'cylinder', 'torus', 'box', 'octahedron',
  'sajkaca', 'opanak', 'gusle', 'truba', 'tesla', 'avala', 'cevapi', 'lopta'];
export const PIECE_NAMES = {
  cone: 'Pawn', sphere: 'Bell', cylinder: 'Rakija flask', torus: 'Fildžan', box: 'Tower', octahedron: 'Yugo',
  sajkaca: 'Šajkača', opanak: 'Opanak', gusle: 'Gusle', truba: 'Guča trumpet', tesla: 'Tesla coil',
  avala: 'Avala tower', cevapi: 'Ćevapi', lopta: 'Basketball',
};
