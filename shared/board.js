// Board data, rules constants and cards for GAZDA.
// This file is shared: the server uses it for the rules, the browser uses it to draw the board.
// To translate or re-theme the game, edit the names and card texts here.

export const RULES = {
  startMoney: 1600,
  goSalary: 150,
  bail: 60,
  maxPlayers: 6,
  minPlayers: 2,
  houseSupply: 30,
  hotelSupply: 10,
  mortgageInterest: 0.1,
  currency: 'din',
  stationRent: [30, 75, 160],  // the owner has 1, 2 or all 3 transport spaces
  stationFlat: 30,             // … or this, under the Affordable Transportation Act
  utilityDice: [5, 9, 14],     // times the dice, with 1, 2 or all 3 utilities
};

export const GROUPS = {
  brick:    { color: '#B4532A', house: 50,  label: 'Brick' },
  olive:    { color: '#7F8F35', house: 60,  label: 'Olive' },
  teal:     { color: '#17827C', house: 90,  label: 'Teal' },
  plum:     { color: '#7C3B78', house: 110, label: 'Plum' },
  mustard:  { color: '#E0A526', house: 140, label: 'Mustard' },
  steel:    { color: '#3F74AD', house: 160, label: 'Steel blue' },
  cherry:   { color: '#C4315A', house: 190, label: 'Cherry' },
  graphite: { color: '#333B4B', house: 210, label: 'Graphite' },
};

const P = (name, group, price, rent) => ({ type: 'property', name, group, price, rent });
const S = (name, icon) => ({ type: 'station', name, price: 190, icon });
const U = (name, icon) => ({ type: 'utility', name, price: 160, icon });

// The board: 36 spaces, 8 between each pair of corners. Play goes clockwise from START (bottom left).
// rent arrays: [no houses, 1 house, 2, 3, 4, hotel]
export const TILES = [
  { type: 'go', name: 'START' },
  P('Pirot', 'brick', 70, [4, 25, 65, 165, 225, 275]),
  { type: 'chance', name: 'Promaja' },
  P('Vranje', 'brick', 80, [5, 30, 80, 205, 275, 345]),
  S('Stanica Novi Sad', '🚆'),
  P('Šabac', 'olive', 100, [7, 40, 115, 280, 385, 475]),
  P('Čačak', 'olive', 110, [8, 45, 125, 315, 425, 530]),
  { type: 'tax', name: 'Račun za grejanje', amount: 150, icon: 'heating' },
  P('Kraljevo', 'teal', 130, [9, 50, 145, 355, 485, 605]),
  { type: 'parking', name: 'Kafana' },
  P('Kragujevac', 'teal', 140, [10, 55, 160, 395, 535, 665]),
  P('Niš', 'teal', 160, [12, 65, 190, 465, 635, 790]),
  { type: 'chest', name: 'Komšiluk' },
  U('Struja Varnica', '⚡'),
  P('Smederevo', 'plum', 170, [13, 75, 200, 505, 685, 850]),
  P('Pančevo', 'plum', 180, [14, 80, 215, 540, 730, 910]),
  S('Noćni autobus', '🚌'),
  P('Subotica', 'plum', 200, [15, 80, 230, 570, 775, 965]),
  { type: 'jail', name: 'Pritvor' },
  P('Zlatibor', 'mustard', 220, [17, 90, 255, 640, 870, 1080]),
  P('Kopaonik', 'mustard', 230, [19, 100, 285, 710, 965, 1200]),
  { type: 'chance', name: 'Promaja' },
  P('Petrovaradin', 'mustard', 250, [21, 110, 310, 775, 1055, 1310]),
  U('Vodovod Izvor', '💧'),
  P('Zemun', 'steel', 270, [23, 120, 335, 835, 1140, 1420]),
  P('Novi Beograd', 'steel', 280, [24, 125, 350, 870, 1180, 1470]),
  P('Dorćol', 'steel', 300, [26, 135, 375, 930, 1265, 1575]),
  { type: 'gotojail', name: 'Racija' },
  P('Senjak', 'cherry', 320, [29, 150, 410, 1025, 1395, 1735]),
  S('Aerodrom Oblak', '✈️'),
  P('Vračar', 'cherry', 340, [32, 160, 450, 1115, 1515, 1890]),
  U('Internet Žica', '📶'),
  { type: 'chest', name: 'Komšiluk' },
  P('Dedinje', 'graphite', 370, [36, 180, 495, 1230, 1675, 2085]),
  { type: 'tax', name: 'Tehnički pregled', amount: 90, icon: 'car' },
  P('Knez Mihailova', 'graphite', 430, [44, 210, 580, 1445, 1965, 2445]),
];
export const BOARD_SIZE = TILES.length;
const typeAt = (type) => TILES.findIndex((t) => t.type === type);
const at = (name) => TILES.findIndex((t) => t.name === name);
export const JAIL_INDEX = typeAt('jail');       // Pritvor
export const PARKING_INDEX = typeAt('parking'); // Kafana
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
// advance{to}  nearest{target:'station'|'utility'}  money{amount}  jailfree  back{n}  forward{n}  jail
// repairs{house,hotel}  payeach{amount}  collecteach{amount}  perproperty{amount} (negative = pay)
// Every text has its Serbian version in public/i18n-sr.js, and must fit on the 3D card (test/cards.js checks both).
// Promaja (a draught) is what blows in out in town; Komšiluk (the neighbourhood) is home, family and neighbours.
export const CHANCE = [
  { text: 'The stove! Did you leave it on? Run back to START, and pick up your salary while you\'re there.', kind: 'advance', to: 0 },
  { text: 'Coffee under the Petrovaradin clock. Go now: its hands are swapped, so nobody will see you\'re late.', kind: 'advance', to: at('Petrovaradin') },
  { text: 'Grape harvest in Smederevo! Bring a crate and an empty stomach. Go to Smederevo.', kind: 'advance', to: at('Smederevo') },
  { text: 'You only went out for bread, but what an evening. Stroll all the way to Knez Mihailova.', kind: 'advance', to: at('Knez Mihailova') },
  { text: 'The Novi Sad train is leaving on time! Run before it changes its mind. Go to Stanica Novi Sad.', kind: 'advance', to: at('Stanica Novi Sad') },
  { text: 'Tram 2 is going round in circles again. Hop off at the next station; if it has an owner, pay double rent.', kind: 'nearest', target: 'station' },
  { text: 'You dozed off on the night bus. Wake up at the next station; if it has an owner, pay double rent.', kind: 'nearest', target: 'station' },
  { text: 'The power went out five minutes before the end of the film! Go to the next utility; if it has an owner, pay them 10× the dice.', kind: 'nearest', target: 'utility' },
  { text: 'There\'s money in last winter\'s coat! Thank yourself and collect 50 din.', kind: 'money', amount: 50 },
  { text: 'Grandma sends a pie with a secret filling. Keep this card: if you land in custody, the pie opens the door once.', kind: 'jailfree' },
  { text: 'Your phone is still on the table at the kafana! Go back 3 spaces to get it.', kind: 'back', n: 3 },
  { text: 'Karaoke at three in the morning, and the walls are thin. Off into custody, with no stop at START.', kind: 'jail' },
  { text: 'The handyman said it was an hour\'s work. That was in March. Pay 25 din per house and 100 din per hotel.', kind: 'repairs', house: 25, hotel: 100 },
  { text: 'Two windows open at once: promaja, the deadly draught! Tea, honey and a scarf cost you 15 din.', kind: 'money', amount: -15 },
  { text: 'Drinks are on you! Nobody remembers why, but everyone has already ordered. Pay every player 50 din.', kind: 'payeach', amount: 50 },
  { text: 'Your ajvar sold out before it had time to cool. Collect 150 din.', kind: 'money', amount: 150 },
  { text: 'The košava wind has taken your umbrella, and you with it. Go forward 2 spaces.', kind: 'forward', n: 2 },
  { text: 'Your old teacher is waving from across the street, and you still owe her homework. Go back 2 spaces.', kind: 'back', n: 2 },
  { text: 'Pickle season! Every property you own has a jar to sell. Collect 10 din per property.', kind: 'perproperty', amount: 10 },
  { text: 'The splav needs a DJ tonight, and you own a box of old cassettes. Collect 80 din.', kind: 'money', amount: 80 },
  { text: 'Car registration: window 3 sends you to window 7, and window 7 is at lunch. Pay 60 din.', kind: 'money', amount: -60 },
  { text: 'A parking spot on the first try, on a Friday night! The street applauds and chips in. Collect 40 din.', kind: 'money', amount: 40 },
];

export const CHEST = [
  { text: 'The good tomatoes are gone by seven. Hurry to START for your salary, then to the market.', kind: 'advance', to: 0 },
  { text: 'Your aunt from Vienna is here, and her suitcase barely fits in the lift. Collect 200 din.', kind: 'money', amount: 200 },
  { text: 'The old car started first time. Then it stopped. Pay 50 din for the tow.', kind: 'money', amount: -50 },
  { text: 'Someone finally bought the wardrobe that survived three moves. Collect 50 din.', kind: 'money', amount: 50 },
  { text: 'The lady on the first floor knows everyone. Keep this card: one word from her gets you out of custody once.', kind: 'jailfree' },
  { text: 'A barbecue on the balcony, smoke up to the fifth floor. Into custody you go, and START will have to wait.', kind: 'jail' },
  { text: 'Your sarma wins the block cook-off. The judges asked for seconds, then thirds. Collect 100 din.', kind: 'money', amount: 100 },
  { text: 'The sofa gives back ten years of small change. Collect 20 din and one sock.', kind: 'money', amount: 20 },
  { text: 'Slava at your place! The guests bring coffee, ratluk and envelopes. Collect 10 din from every player.', kind: 'collecteach', amount: 10 },
  { text: 'Grandpa\'s šljivovica came out better than ever. He says it\'s all in the plums. Collect 100 din.', kind: 'money', amount: 100 },
  { text: 'The washing machine danced a kolo across the bathroom and gave up. A new one costs 100 din.', kind: 'money', amount: -100 },
  { text: 'School trip! Juice, six sandwiches and pocket money. Pay 50 din.', kind: 'money', amount: -50 },
  { text: 'You helped carry a fridge up to the fourth floor. Collect 25 din and a coffee.', kind: 'money', amount: 25 },
  { text: 'The roof is leaking, exactly over the new carpet. Pay 40 din per house and 115 din per hotel.', kind: 'repairs', house: 40, hotel: 115 },
  { text: 'You returned every empty bottle in the cellar. Collect 10 din, and enjoy the space.', kind: 'money', amount: 10 },
  { text: 'Your kum pays back an old loan, and nobody had to remind him! Collect 100 din.', kind: 'money', amount: 100 },
  { text: 'Stair cleaning, light bulbs, and that intercom again. Pay 5 din for every property you own.', kind: 'perproperty', amount: -5 },
  { text: 'The pantry is full before the first frost, and the neighbours want the rest. Collect 120 din.', kind: 'money', amount: 120 },
  { text: 'You\'re only popping in for a coffee, but nobody arrives empty-handed. Pay 30 din.', kind: 'money', amount: -30 },
  { text: 'You win the kafana quiz: nobody else knew the second verse. Collect 60 din.', kind: 'money', amount: 60 },
  { text: 'The neighbourhood dog wants to show you something. Go forward 3 spaces.', kind: 'forward', n: 3 },
  { text: 'Everyone has borrowed a baking tray, and not one has come back. Collect 5 din from every player.', kind: 'collecteach', amount: 5 },
];

// Every player has a different colour and a different piece (the server enforces this).
// Eight colours that are easy to tell apart on the board (no near-duplicates like red/pink or blue/cyan)
export const PLAYER_COLORS = ['#E53935', '#1E88E5', '#43A047', '#FDD835', '#8E24AA', '#FB8C00', '#263238', '#F5F5F5'];
export const PLAYER_TOKENS = ['cone', 'sphere', 'cylinder', 'torus', 'box', 'octahedron',
  'sajkaca', 'opanak', 'gusle', 'truba', 'tesla', 'avala', 'cevapi', 'lopta'];
export const PIECE_NAMES = {
  cone: 'Pawn', sphere: 'Bell', cylinder: 'Rakija flask', torus: 'Fildžan', box: 'Tower', octahedron: 'Old car',
  sajkaca: 'Šajkača', opanak: 'Opanak', gusle: 'Gusle', truba: 'Guča trumpet', tesla: 'Tesla coil',
  avala: 'Avala tower', cevapi: 'Ćevapi', lopta: 'Basketball',
};
