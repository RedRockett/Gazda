# GAZDA: a 3D multiplayer property-trading game

GAZDA is a browser board game about buying streets, building on them and bankrupting your friends. Its own 36-space board is set in Serbia and runs from Pirot to Knez Mihailova.
It supports 2–6 players. Each player joins a room with a 5-letter code on their own phone or computer.

The game has:

- buying properties
- auctions
- rent, which doubles once you own a full colour set
- houses and hotels, which must be built evenly across a set
- mortgages, with 10% interest to pay them off
- trading between players
- police raids (Racija) and custody (Pritvor)
- Promaja and Komšiluk cards
- the Skupština, where players vote on new rules
- bankruptcy

---

## 1. Run it on your own computer

1. **Install Node.js.** Download the "LTS" version from https://nodejs.org and install it with the default options.
2. **Unzip** `gazda.zip` to a folder, for example `Documents/gazda`.
3. **Open a terminal in that folder.**
   - Windows: open the folder in File Explorer, click the address bar, type `cmd` and press Enter.
   - Mac: right-click the folder and choose **New Terminal at Folder**.
4. **Install the libraries** (only needed once):
   ```
   npm install
   ```
5. **Start the game server:**
   ```
   npm start
   ```
   You should see: `GAZDA is running → open http://localhost:3000`
6. **Play.** Open http://localhost:3000, type your name and click **Create a new room**.
   To test alone, open a second browser window and join the same code. Each browser tab counts as a separate player.
7. **Stop the server** by pressing `Ctrl + C` in the terminal.

### Play with friends on the same Wi-Fi

1. Find your computer's local IP address.
   - Windows: run `ipconfig` and look for the "IPv4 Address", for example `192.168.1.23`.
   - Mac: hold Option, click the Wi-Fi icon and read the "IP Address".
2. Your friends open `http://192.168.1.23:3000`, using your own address.
3. If they can't connect, allow Node.js through your firewall when Windows asks.

---

## 2. Put it online for free (Render)

Do this when you want friends anywhere to play from a normal link.

1. **Create a GitHub account** at https://github.com, then create a new repository named `gazda`.
2. **Upload the files.** On the repository page, click **Add file → Upload files** and drag in everything from the folder **except `node_modules`**, then click **Commit changes**.
3. **Create a Render account** at https://render.com and sign in with GitHub.
4. In Render, click **New → Web Service** and pick your `gazda` repository.
5. Fill in these settings:
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
6. Click **Deploy**. After a minute or two you get a link like `https://gazda-xxxx.onrender.com`. Send it to your friends.

**What to know about the free plan**

- The server sleeps after 15 minutes with no players. The first visit after that takes about a minute to wake it.
- Rooms are kept in memory. A restart or redeploy ends any games in progress. Start a new room when that happens.
- For a server that never sleeps, Render's paid Starter plan works without any code changes.

Other hosts that run Node.js with WebSockets also work, such as Railway, Fly.io or your own VPS. Use the same two commands: `npm install` and `npm start`. The server reads the `PORT` environment variable automatically.

---

## 3. Before the match: the lobby

1. Type your name and click **Create a new room**.
2. Invite people in any of these ways:
   - Send the room link with **Copy link**, or with the WhatsApp, Viber, Telegram, email or SMS buttons.
   - Let them scan the **QR code** with their phone.
   - Tell them the 5-letter **room code**. They type it on the home screen and click **Join**.
   - Click **Invite** next to a friend in the **Friends online** list. They get a pop-up with a **Join room** button.
3. Each player picks a piece and a colour. A piece or colour that someone else has can't be chosen.
4. Guests press **I'm ready**.
5. The host sets the **Match options** (only the host can change them; changing one asks everyone to press Ready again):

| Option | Choices | What it does |
|---|---|---|
| Starting money | 1200 / 1600 / 2000 / 2500 | Money each player starts with |
| Players | 2–6 | Number of seats in the room |
| Auctions | On / Off (skip) | Off: a street you don't buy stays with the bank (the button says **Pass**). The host can also switch this during the game in **☰ Menu → Settings → Match rules** |
| Kafana jackpot | On / Off | Taxes, fines and bail go into a pot. Landing on Kafana wins it |
| Land on START | 150 / 300 | 300: landing exactly on START pays double |
| Skupština ⭐ | On (default) / Off | Recommended. Players change the rules during the game by voting on new laws (see below) |
| Game speed | Normal / Fast | Fast: quicker dice, walking and computer players, 10-second auctions and 20-second votes. Everyone in the room sees the same speed |
| Game length | No limit / 30 / **60** / 90 minutes | 60 is the default. When time is up, the round is played to its end and the player with the highest net worth wins. The clock stops while nobody is connected |
| Turn timer | Off / 30s / 60s / 90s | When time runs out, the game rolls, passes or ends the turn for that player |

6. Empty seats can be filled with **🤖 Add computer player**.
7. Use the **Chat** box to talk. In the game, chat is in the **💬 Chat** tab of the side panel.
8. When everyone is ready, the host clicks **Start game**.

### The Skupština: voting on new rules

The *Skupština* (assembly) makes changing the rules a move of its own.

1. The **Skupština** is on by default (it's the recommended way to play). The host can turn it off in the lobby's Match options.
2. The game runs on a rulebook of laws. Open it any time with **⚖️ Laws** at the top of the screen:

| Group | Law | Choices | Starts at |
|---|---|---|---|
| Money | START salary | 100–400 din | 150 din |
| Money | Basic income (paid at the start of every turn) | 0–50 din | 0 |
| Money | Wealth tax on START (share of your cash) | 0–20% | 0% |
| Money | Taxes | 0–200% | 100% |
| Money | Card money (Promaja / Komšiluk) | 50–200% | 100% |
| Money | Kafana jackpot | On / Off | from Match options |
| Money | Tourism grant (paid for landing on Kafana) | 0–100 din | 0 |
| Money | Land on START pays double | On / Off | from Match options |
| Property | Property prices | 50–150% | 100% |
| Property | Rent (all rents multiplied) | 50–200% | 100% |
| Property | Robin Hood rent (share of rent to the poorest other player) | 0–25% | 0% |
| Property | Rent from custody (owners in custody still collect) | On / Off | On |
| Property | Building costs | 50–150% | 100% |
| Property | **Affordable Transportation Act**: station rent is a flat 30 din | On / Off | Off |
| Property | **Small Business Encouragement Act**: build without the full colour set | On / Off | Off |
| Property | Rent control (maximum rent) | No limit / 100–500 din | No limit |
| Property | Property tax per property, every round | 0–20 din | 0 |
| Property | Auctions | On / Off | from Match options |
| Movement | **Move backwards** after rolling | On / Off | Off |
| Movement | **Move one die** instead of the total | On / Off | Off |
| Movement | **Short-move rent**: one-die moves still pay rent where the full roll would have landed | On / Off | Off |
| Movement | **Casus belli**: take money from each player on the space you land on | Off / 25–100 din | Off |
| Movement | **The Room and Board Act**: THE MILITARY tank tours the board one die per round; owners where it stops pay rent to the Defense Budget | On / Off | Off |
| Dice & custody | Doubles roll again | On / Off | On |
| Dice & custody | Doubles bonus | 0–100 din | 0 |
| Dice & custody | Three doubles → custody | On / Off | On |
| Dice & custody | Custody (Abolished frees everyone in custody) | Open / Abolished | Open |
| Dice & custody | Time in custody (tries at doubles) | 1–4 | 3 |
| Dice & custody | Bail | 0–200 din | 60 din |
| Dice & custody | Passing-by fee | 0–50 din | 0 |
| Lawmaking | Lawmaker bonus | 0–100 din | 50 din |
| Lawmaking | **Sunlight Is the Best Disinfectant Act**: the two sponsors of a passed law (proposer and first yes vote) each pay | Off / 25–100 din | Off |
| Lawmaking | Votes needed | More than half / Two thirds / Everyone | More than half |

**One-time acts** happen once when passed instead of changing a rule:

| Act | Effect |
|---|---|
| **The Liquidity Act** | Every player receives 250, 500 or 1000 din from the bank |
| Amnesty Act | Everyone in custody is released |
| Debt Relief Act | The bank pays off all debts (players in the red go back to 0) |
| Eminent Domain Act | The bank takes back every mortgaged property |

With **Move backwards** or **Move one die** in force, after rolling you pick your move from buttons that show where each one lands, and whether there's rent to pay or a street for sale.

3. On your turn, click **⚖️ Propose a law** (or open ⚖️ Laws), pick a new value, and confirm. You can propose one law per turn.
4. A voting panel appears for everyone with **👍 Yes / 👎 No**, a live tally and a 30-second countdown. The proposer votes yes automatically. Not voting counts as no. The game pauses the turn until the vote ends.
5. If enough players say yes, the law changes immediately: a **NEW LAW** banner pops up over the city, the tower flashes the proposer's colour, and the proposer earns the lawmaker bonus. Otherwise you see **REJECTED**.
6. Computer players vote in their own interest (landlords like high rents, poorer players like the jackpot…) and sometimes propose laws themselves.
7. Every passed law is listed in the **Law book** at the bottom of the ⚖️ Laws panel.

Even **Votes needed** can be changed by vote, so the rules about rules can change too.

### Friends

1. Click **👥 Friends** on the home screen or in the room.
2. Your 6-letter **friend code** is at the top. Send it to a friend, or type their code and click **Send request**.
3. They click **Accept** (a red number on 👥 Friends shows waiting requests).
4. The friend list shows who is online: green = online, orange = in a lobby, blue = playing. Click **Join** to go to their open lobby, or **Invite** to call them into yours.

Your friend code and friend list are kept in your browser. If you use another browser or clear site data, you get a new code. While the server runs, friends are remembered; after a server restart, players reconnect automatically when they open the page again.

---

## 4. How to play

| Step | What happens |
|---|---|
| Your turn | Click **Roll dice**. Everyone sees the dice thrown on a felt tray, then your piece walks clockwise from START, as the arrow shows. |
| Unowned property | **Buy** it, or **Send to auction**. In an auction everyone can bid, and it ends 7 seconds after the last bid (5 in a Fast game), or 3 seconds after everybody else has pressed **I'm out**. |
| Owned property | You automatically pay rent to the owner. Mortgaged properties charge no rent. |
| Doubles | You roll again. Three doubles in a row puts you in custody. |
| Custody | Roll doubles, pay 60 din, or use a release pass card. After 3 failed tries you pay the 60 din and move. |
| Building | Own a full colour set, then use **My properties → + House**. A 5th building is a hotel. |
| Short on money | Your balance can go negative. Sell buildings or mortgage property to get back above zero, or declare bankruptcy. |
| Trading | Click **🤝 Trade**, pick properties and money on both sides, and send the offer. |
| Winning | The last player who isn't bankrupt wins. |
| Out, but still here | A bankrupt player can stay and back one player as the winner (once, no money, revealed at the end). With the Skupština on all bankrupt players together count as one extra vote; a tie or no votes adds nothing. |
| Quick reactions | Anyone can send one of 8 emoji that float over the board. Settings can hide them. |

Other controls:

- Click any space on the board to see its property card.
- Drag to rotate the board, scroll or pinch to zoom, and click **🎥 View** to reset the camera. Five seconds after you stop moving the camera, it glides back to the board view on its own (turn this off in **Settings → Camera auto-return**).
- When a piece moves, the camera zooms in and follows it, then glides back to the view you had. Turn this off in **☰ Menu → Settings → Follow camera**.
- Big moments are animated, with sound effects (they follow the 🔊 button):
  - **Rent:** the owner's property lights up in their colour, a RENT card pops up, and banknotes fly from the payer to the owner. The camera pulls back to show both pieces.
  - **Buying:** the camera cuts to the street, a SOLD stamp lands in your colour, and confetti flies.
  - **Passing START:** banknotes jump out of the START corner into your piece (+150).
  - **Taxes, bail and card payments:** notes fly to the bank (the money stacks on the table), or to the Kafana pot.
  - **Kafana jackpot:** a coin fountain and a JACKPOT banner.
  - **Building:** each new house or hotel drops from the sky with a puff of dust.
  - **Mortgaging:** a MORTGAGED or PAID OFF stamp.
  - **A police raid:** a flashing police light bar and a siren.
  - **Bankruptcy:** a BANKRUPT stamp, and the piece topples over.
  - The balances in the player list count up and down as the money arrives.
- The Belgrade diorama reacts to the biggest moments:
  - **A police raid:** police cars race across the bridges with flashing lights, red and blue light spills through the streets, the tower strobes red and blue, the daylight dims, and a soft siren plays.
  - **Completing a colour set:** fireworks over the city in your colour, a "FULL SET!" label, and the tower flashes your colour.
  - **Building a hotel:** fireworks in your colour.
  - **Big rent (200 din or more):** the tower flashes the owner's colour.
  - **Kafana jackpot:** a gold fireworks show.
  - **Bankruptcy:** a city-wide blackout. The windows and the tower go dark, then flicker back on.
  - **Winning:** a grand fireworks finale in the winner's colour.
- Click **🎵** (top right in the game, or the round 🎵 button in the lobby) for the music player: 24 original tracks: 9 lo-fi, 7 ambient, 4 kolo and 4 trubači (brass). Each style has its own On/Off switch in the player; **kolo and trubači are off until you turn them on**. They're composed live by your browser, so every loop is a little different and the music doesn't get repetitive in a long game. The player has play/pause, previous/next, shuffle and volume. Shuffle is on by default. Music starts at 15% volume after your first click (browsers don't allow sound before that). It's also in **☰ Menu → 🎵 Music**.
- When you draw a Promaja or Komšiluk card, the camera glides over to the card so you can read it, then returns to your view (with the Follow camera setting on).
- Every sound effect has several variations, picked at random, so they don't get boring.
- Now and then the city puts on a show: the GAZDA blimp drifts over Belgrade, a plane passes with a contrail, a few fireworks go up, or the tower runs a light show. Turn this off with **☰ Menu → Settings → City life**.
- Click **🔊** to turn sound effects on or off. Their volume, and the music volume, are sliders in **☰ Menu → Settings**. Click the dice tray to skip the animation.
- If you reload the page or lose your connection, you rejoin your seat automatically.
- If a player leaves for good, the host can remove them with ✕ next to their name. Their properties go back to the bank.

---

## 5. Changing the game

| You want to… | Edit |
|---|---|
| Rename streets, change prices, rents or card texts | `shared/board.js`. Everything about the board is in this one file. |
| Change starting money, bail or the START bonus | `RULES` at the top of `shared/board.js` |
| Change the rules logic | `game/engine.js` |
| Change how the board and tokens look | `public/scene.js` and `public/icons.js` |
| Change the dice animation | `public/dice.js` |
| Change or add background music | `public/music.js`. Each track is a `lofi({...})` or `ambient({...})` entry with a key, tempo and chord progression; add yours to `TRACKS` |
| Change the 3D Belgrade in the middle, the table or the terrace | `public/world.js` |
| Change buttons, panels or colours | `public/main.js` and `public/style.css` |
| Change match options or their choices | `DEFAULT_SETTINGS` and `SETTING_CHOICES` in `game/engine.js` |
| Rewrite the cards | `shared/board.js` (English text and effect) and `public/i18n-sr.js` (Serbian). `node test/cards.js` checks both |
| Change how computer players play | `game/bots.js` |

After changing anything, stop the server with `Ctrl + C` and run `npm start` again.
If you're hosting on Render, upload the changed file to GitHub and Render redeploys automatically.

Run `npm test` to play 400 random games against the rules engine. It checks that no rule breaks, for example uneven building or lost cards.

---

## Project layout

```
server.js          web server, multiplayer rooms, friends and invites (Express + Socket.IO)
server-static.js   sends the page's files compressed, with versioned addresses for the libraries
game/engine.js     all game rules (the server is the referee; browsers can't cheat)
shared/board.js    board, prices, rents, cards, used by both server and browser
public/index.html  page layout
game/afterlife.js  after losing: backing a winner, the people's vote; quick reactions
game/bots.js       computer players (including how they vote in Skupština)
shared/laws.js     the Skupština rulebook: every law, its choices and its starting value
public/main.js     lobby, match options, chat, buttons, panels, trading, auctions
public/afterlife.js  panel for players who are out, people's vote, quick reactions
public/friends.js  friend codes, requests, online status, invites
public/scene.js    3D board, tokens, dice, houses, card animation (Three.js)
public/world.js    3D miniature Belgrade, wooden table, terrace, card decks, lighting
public/dice.js     full-screen dice throw animation
public/fx.js       animations for rent, buying, START, jackpot, building, mortgages, custody, bankruptcy
public/sfx.js      sound effects, each with a pool of variations
public/music.js    background music player, lo-fi and ambient tracks, composed live with Web Audio
public/folk.js     kolo and trubači: the tunes (written as scale steps) and their instruments
public/icons.js    board icons (train, plane, wind, ...)
public/style.css   look and feel
test/fuzz.js       automated rules test
```

The name, board, prices, cards and artwork are GAZDA's own, and the companies on the board are invented. `test/names.js` fails if a name from another board game or a real company slips back in. Before a commercial release, have a trademark lawyer look at it.

## New in this version

- **Bidding fixed**: a press on a bid button could be lost, and a typed amount wiped, whenever somebody else bid at that moment. The auction panel now stays put, its buttons raise the current bid (+1, +10, +50, +100), and computer players leave more time between bids. An open window (laws, a card, the menu) steps aside when an auction or a vote starts, instead of covering it.
- **Kolo and trubači music**: eight original tunes in the style of Serbian dances and brass bands. Off by default; switch them on in the music player.
- **A new board of GAZDA's own**: 36 spaces in a new order, new colour groups, prices and rents, street-sign plates with building plots, three transport spaces and three (invented) utilities. The corners are START, **Kafana**, **Pritvor** (custody) and **Racija** (a police raid).
- **New names**: the card decks are **Promaja** (a draught: what blows in from town) and **Komšiluk** (the neighbours), and voting on rules is the **Skupština**.
- Everyone starts with 1600 din and collects 150 din at START.
- The big 3D card is now shown in Serbian too.
- **Free view** (camera button, replaces Reset): nothing moves the camera until your turn starts. Tap it again to go back to the board view.
- **People vote first**: computer players hold their votes on a law until every person still in the game has voted. If someone doesn't answer, they vote in the last 4 seconds. People who are offline or bankrupt are not waited for.
- **Property cards in trades**: tap a property in a trade offer (or **View cards**) to see its price and rents before you answer. Each one also says what the trade does to your sets. Closing the offer keeps it one tap away under **View offer**. The Propose a trade window has a card button beside each property.
- **Every game has an ending**: when only computer players are left, the game ends at once and the richest one wins. The host can also end it: ☰ Menu → **End game now**. **Game length** (match option) is 60 minutes by default. Every ending shows the ranking, a wealth chart, awards and **Play again**. Code: `game/clock.js`, `game/report.js`, `public/endgame.js`.
- **Quicker games**: computer players trade to complete sets and build sooner, auctions have an **I'm out** button, and the new **Game speed** option has a Fast setting.
- **New pieces, houses and hotels**: enamel pieces in each player's colour, streets framed in their owner's colour, gold trim on a full set. Code: `public/pieces.js`, `public/streetlife.js`.
- **Camera and light**: an opening sweep around the table, quiet scenery shots while others play, and day turning to evening in Terrace, Winter, Beach and Village. Both can be switched off in Settings.
- **Menus match the scene** you play in.
- **Original Promaja and Komšiluk cards** (22 in each deck), quick 😀 reactions, and things to do after going bankrupt: back a winner and vote with "the people".
- **Home page and lobby redesign**: an illustrated Belgrade skyline at sunset (Genex, Ušće, Kula with LED rings, Hram Svetog Save, Avala, Kalemegdan, river and bridge) with dice, coins, houses and banknotes drifting past. Match options are grouped into sections, with picture tiles for scenes and bot levels. Player rows show each player's colour. The ☰ Menu is now a tile grid.
- **Table & scene** (match option): Terrace, Kafana night (string lights and stars), Winter (falling snow), Sunset beach, Casino (green felt, wall lamps).
- **Computer players trade** with each other and now and then with you (at most one offer to you every few rounds, fewer if you say no, and never the same offer twice). Prices are judged in `game/dealer.js`. All waiting times are in `shared/tempo.js`.
- **Computer players** difficulty (match option):
  - Easy: cautious and makes mistakes.
  - Normal.
  - Hard: blocks sets at auction, offers trades for the missing street of a set, mortgages smartly and builds cheap sets first.
- **Coming back after switching apps**: your seat is kept in this browser for 12 hours, so if your phone closes the tab in the background you go straight back into your room or game when you open GAZDA again (from the link, a bookmark or the home-screen icon). Typing the same room code again also puts you back in your own seat. The home page also shows a **↩ Return to room ABCDE** button for the last room you were in (even if you left it by accident); ✕ forgets it. If the host leaves the lobby, hosting passes to another person, never to a computer player. The page reconnects by itself when it comes back to the front. To play two players on one device, use a private window for the second one.
- **Full screen**: the ⛶ button in the top bar (and next to 🎵 on the home page), ☰ Menu → Settings → Full screen, or press **F**. iPhones don't let web pages go full screen; there, tap Share → **Add to Home Screen** and open GAZDA from the home-screen icon instead.
- **Table & scene**: 8 scenes — Terrace, Kafana night, Winter (Kopaonik lodge), Sunset beach, Casino, River splav, Village (selo) and Rooftop. Each has props around the table, a backdrop (skyline, mountains, sea, village), things that always move (smoke, waves, ski lift, slot machines, chickens, neon, searchlights…) and occasional little events (a cat on the terrace, a waiter, a skier or deer, a dolphin or speedboat, a jackpot, a tour boat, a tractor or sheep, fireworks or a plane). Code: `public/scenery.js`.
- **Auto end turn** (☰ Menu → Settings, on by default): when your move is done and you owe nothing, the turn passes after 3 seconds. Tap ✋ Wait to build or trade first; it pauses while a window is open.
- **Nobody gets stuck**: 60 seconds after a player disconnects, a computer plays carefully for them until they return, and hosting passes to another connected person.
- **Auctions**: a gavel and banner for a win, an UNSOLD stamp when nobody bids, bid and outbid sounds, and "Going once… Going twice… Last call!".
- **Easier to read**: bigger street names and prices, and a close-up card when a piece lands (or when you point at a space).
- **Own icon set** for buttons and menus: `public/ui-icons.js`.
- **Languages**: English, Srpski (latinica) and Српски (ћирилица). Pick one on the home page, in the room header or in ☰ Menu → Settings; the choice is remembered. Each player sees the game in their own language, even in the same room: the game log, cards, laws and server messages are translated in the browser (`public/i18n.js`, phrases in `public/i18n-sr.js`). Cyrillic is generated from the Latin text, and the printed board switches to Cyrillic too. To add or fix a phrase, edit `public/i18n-sr.js`: the key is the English text exactly as the game shows it, and `{}` in a pattern stands for a name or amount.
- **Bigger board, pop-up actions**: the camera fits the whole board as large as the screen allows. The Roll / Propose buttons pop up beside the board (bottom-right on wide screens and in phone landscape, bottom in portrait) and shrink to a small status pill while you wait.
- **Phones**: dedicated portrait and landscape layouts; the money panel can be shrunk with « / », 📋 opens or folds the properties panel, and the camera refits when you rotate the phone. Fixed the shimmering river in portrait.
- **More diorama life events**: drone show (flag → GAZDA → heart), helicopter tour, banner plane, air show with tricolour smoke, hot-air balloon festival, and a thunderstorm (dark clouds, heavy rain, lightning and thunder) that clears to a rainbow. These join the blimp, planes (now with 4 liveries), fireworks and the Kula light show.
