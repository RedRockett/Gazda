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
// advance{to}  nearest{target:'station'|'utility'}  money{amount}  jailfree  back{n}  forward{n}  jail
// repairs{house,hotel}  payeach{amount}  collecteach{amount}  perproperty{amount} (negative = pay)
// Every text has its Serbian version in public/i18n-sr.js, and must fit on the 3D card (test/cards.js checks both).
// Šansa is what happens out in town; Opštinska kasa is home, family and neighbours.
export const CHANCE = [
  { text: 'The stove! Did you leave it on? Run back to START, and pick up your salary while you\'re there.', kind: 'advance', to: 0 },
  { text: 'Coffee under the Petrovaradin clock. Go now: its hands are swapped, so nobody will see you\'re late.', kind: 'advance', to: 24 },
  { text: 'Grape harvest in Smederevo! Bring a crate and an empty stomach. Go to Smederevo.', kind: 'advance', to: 11 },
  { text: 'You only went out for bread, but what an evening. Stroll all the way to Beograd na vodi.', kind: 'advance', to: 39 },
  { text: 'The Subotica train is leaving on time! Run before it changes its mind. Go to Stanica Subotica.', kind: 'advance', to: 5 },
  { text: 'Tram 2 is going round in circles again. Hop off at the next station; if it has an owner, pay double rent.', kind: 'nearest', target: 'station' },
  { text: 'You dozed off on the night bus. Wake up at the next station; if it has an owner, pay double rent.', kind: 'nearest', target: 'station' },
  { text: 'The power went out five minutes before the end of the film! Go to the next utility; if it has an owner, pay them 10× the dice.', kind: 'nearest', target: 'utility' },
  { text: 'There\'s money in last winter\'s coat! Thank yourself and collect 50 din.', kind: 'money', amount: 50 },
  { text: 'Grandma sends a pie with a secret filling. Keep this card: if you land in jail, the pie opens the door once.', kind: 'jailfree' },
  { text: 'Your phone is still on the table at the kafana! Go back 3 spaces to get it.', kind: 'back', n: 3 },
  { text: 'Karaoke at three in the morning, and the walls are thin. Off to jail, with no stop at START.', kind: 'jail' },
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
  { text: 'The old Yugo started first time. Then it stopped. Pay 50 din for the tow.', kind: 'money', amount: -50 },
  { text: 'Someone finally bought the wardrobe that survived three moves. Collect 50 din.', kind: 'money', amount: 50 },
  { text: 'The lady on the first floor knows everyone. Keep this card: one word from her gets you out of jail once.', kind: 'jailfree' },
  { text: 'A barbecue on the balcony, smoke up to the fifth floor. Go to jail, and START will have to wait.', kind: 'jail' },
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
  cone: 'Pawn', sphere: 'Bell', cylinder: 'Rakija flask', torus: 'Fildžan', box: 'Tower', octahedron: 'Yugo',
  sajkaca: 'Šajkača', opanak: 'Opanak', gusle: 'Gusle', truba: 'Guča trumpet', tesla: 'Tesla coil',
  avala: 'Avala tower', cevapi: 'Ćevapi', lopta: 'Basketball',
};
