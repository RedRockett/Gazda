// Builds a static, single-player demo (you vs 2 computer players) into demo-dist/.
// It needs no server: upload the folder to any static host, e.g. GitHub Pages.
// Run with: npm run build-demo
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'demo-dist');
const THREE_VERSION = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/three/package.json'))).version;
const cdn = 'https://cdn.jsdelivr.net/npm';

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const copy = (from, to = from) => {
  fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true });
  fs.copyFileSync(path.join(root, from), path.join(out, to));
};
for (const f of ['main.js', 'scene.js', 'pieces.js', 'streetlife.js', 'world.js', 'scenery.js', 'dice.js', 'icons.js', 'friends.js', 'closeup.js', 'afterlife.js', 'cinema.js', 'daylight.js', 'music.js', 'folk.js', 'fx.js', 'sfx.js', 'backdrop.js', 'ui-icons.js', 'endgame.js', 'i18n.js', 'i18n-sr.js', 'style.css']) copy(`public/${f}`, f);
copy('shared/board.js');
copy('shared/laws.js');
copy('shared/tempo.js');
copy('game/engine.js');
copy('game/afterlife.js');
copy('game/report.js');
copy('game/clock.js');
copy('demo/fake-io.js');
copy('demo/crypto-shim.js');
copy('game/bots.js');
copy('game/dealer.js');

let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
html = html.replace(/href="\/vendor\/fonts\/(\w+)\/(\d+)\.css"/g, (_, fam, w) => `href="${cdn}/@fontsource/${fam}@5/${w}.css"`);
html = html.replace('href="/style.css"', 'href="./style.css"');
// the preload list uses server addresses; the demo finds its modules itself
html = html.replace(/\s*<!-- fetch all the game's modules[^>]*-->(\s*<link rel="modulepreload"[^>]*>)+/, '');
// the demo runs embedded on another site: no home-screen app manifest there
html = html.replace(/\s*<!-- "Add to Home Screen"[\s\S]*?<meta name="theme-color" content="#3a2c52" \/>/, '');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">
    {
      "imports": {
        "three": "${cdn}/three@${THREE_VERSION}/build/three.module.min.js",
        "three/addons/": "${cdn}/three@${THREE_VERSION}/examples/jsm/",
        "/shared/board.js": "./shared/board.js",
        "/shared/laws.js": "./shared/laws.js",
        "/shared/tempo.js": "./shared/tempo.js",
        "crypto": "./demo/crypto-shim.js"
      }
    }
  </script>`);
html = html.replace('<script src="/socket.io/socket.io.min.js"></script>', '<script type="module" src="./demo/fake-io.js"></script>');
html = html.replace('src="/main.js"', 'src="./main.js"');
html = html.replace('<title>GAZDA — 3D board game</title>', `<title>GAZDA — 3D board game demo</title>
  <meta name="claude:search" content="A playable 3D property-trading board game in the browser, set in Serbia, with a miniature city in the middle of the board. You play against two computer players: roll the dice, buy streets, build houses and hotels, trade and bankrupt your rivals. Players can even vote on new rules." />
  <style>#lobby-join .or, #lobby-join .row, .home-friends, #invite-section, #btn-friends-2 { display: none !important; } .demo-note { font-size: .85rem; color: var(--muted); text-align: center; margin-top: 14px; }</style>`);
html = html.replace('<button id="btn-create" class="primary big">Create a new room</button>',
  '<button id="btn-create" class="primary big">Play against 2 computer players</button>\n        <p class="demo-note">Single-player demo. The full game also has online rooms for 2–6 friends.</p>');
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(`Demo built in ${out}`);
