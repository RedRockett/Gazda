"""Contrast check for the scene themes: measures every visible text in the real interface.

Needs Python Playwright and a served demo build (npm run build-demo). Not part of `npm test`.
  python3 test/contrast.py URL [--shots PREFIX] [--size 1280x720] [--lang en] [--themes a,b] [--views a,b]
Normal text must reach 4.5:1, large text (24px, or 18.66px bold) 3:1, against the worst colour of its
background. Panels that let the table show through are tested over both black and white.
"""
import argparse, asyncio, os, re, sys
from playwright.async_api import async_playwright

THEMES = ['terrace', 'kafana', 'winter', 'beach', 'casino', 'splav', 'selo', 'rooftop']
ap = argparse.ArgumentParser(); ap.add_argument('url'); ap.add_argument('--shots'); ap.add_argument('--size', default='1280x720')
ap.add_argument('--lang', default='en'); ap.add_argument('--themes', default=','.join(THEMES)); ap.add_argument('--views', default='')
ap.add_argument('--players', type=int, default=6)
A = ap.parse_args(); W, H = map(int, A.size.split('x')); MOB = W < 860
NM = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'node_modules')

MEASURE = r"""() => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const parse = (c) => { cv.clearRect(0,0,1,1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0,0,1,1); const d = cv.getImageData(0,0,1,1).data; return [d[0],d[1],d[2],d[3]/255]; };
  const over = (t, b) => [0,1,2].map((i) => t[i]*t[3] + b[i]*(1-t[3]));
  const lum = (c) => { const f = (v) => { v/=255; return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4; }; return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2]); };
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
  const COL = /(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/gi;
  // every colour that can be behind this element, from the page up
  const backs = (el) => {
    const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(e);
    let set = [[0,0,0],[255,255,255]];
    for (const e of chain) {
      const s = getComputedStyle(e), c = parse(s.backgroundColor);
      if (c[3] > 0) set = set.map((b) => over(c, b));
      if (s.backgroundImage !== 'none' && !s.webkitBackgroundClip.includes('text')) {
        const strip = s.backgroundSize.includes('3px');
        const stops = strip ? [] : (s.backgroundImage.replace(/url\("[^"]*"\)/g, '').match(COL) || []).map(parse);
        if (stops.length) set = stops.flatMap((g) => set.map((b) => over(g, b)));
      }
      const uniq = new Map(set.map((b) => [b.map(Math.round).join(), b])); set = [...uniq.values()];
      if (set.length > 40) { set.sort((a, b) => lum(a) - lum(b)); set = [set[0], set[set.length-1]]; }
    }
    return set;
  };
  const out = [];
  for (const root of ['#game', '#modal', '#cardpop', '#toasts']) {
    const r = document.querySelector(root); if (!r || r.hidden) continue;
    const tw = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) {
      const el = n.parentElement, text = n.data.trim(); if (!text || /^[\p{Extended_Pictographic}\uFE0F]+$/u.test(text) || el.closest('[hidden], button:disabled, .out, option, #view')) continue;
      if (!el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
      const s = getComputedStyle(el), px = parseFloat(s.fontSize), big = px >= 24 || (px >= 18.66 && s.fontWeight >= 600);
      const c = parse(s.color); let min = 99, at = null;
      for (const b of backs(el)) { const v = cr(over(c, b), b); if (v < min) { min = v; at = b; } }
      out.push({ text: text.slice(0, 40), cls: `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 40), min: +min.toFixed(2), big, color: s.color, bg: at.map(Math.round).join() });
    }
  }
  // player colours: the outline of every dot and strip against what is behind it
  for (const el of document.querySelectorAll('#game .pdot, #game .cu-owner i, #modal .pdot, #game .chip')) {
    if (!el.checkVisibility()) continue;
    const ring = parse((getComputedStyle(el).boxShadow.match(COL) || ['#000'])[0]), fill = parse(getComputedStyle(el).backgroundColor);
    const v = Math.min(...backs(el.parentElement).map((b) => Math.max(cr(over(ring, b), b), cr(fill, b))));
    out.push({ text: '(dot)', cls: el.className, min: +v.toFixed(2), big: true, color: getComputedStyle(el).backgroundColor, bg: '' });
  }
  return out;
}"""

# a busy six-player table: black and white players, buildings, a mortgage, jail, someone away
SETUP = r"""([n, scene]) => { const g = window.__demoGame(), me = g.players[0];
  while (g.players.length < n) g.handle(me.id, { type: 'addBot' });
  const cols = ['#263238', '#F5F5F5', '#FDD835', '#1E88E5', '#8E24AA', '#43A047'];
  g.players.forEach((p, i) => { p.color = cols[i]; });
  g.settings.scene = scene; g.settings.freeParking = true; g.settings.nomic = true;
  g.handle(me.id, { type: 'start' });
  for (const k in g.laws) if (k === 'freeParking') g.laws[k] = true;
  g.pot = 350; g.turn.idx = 0; g.turn.phase = 'roll';
  const own = (i, k) => { g.owners[i] = g.players[k % n].id; };
  [1, 3, 5, 6, 8, 9].forEach((i) => own(i, 0)); [11, 12, 13, 14].forEach((i) => own(i, 1)); [16, 18, 19].forEach((i) => own(i, 2)); [37, 39].forEach((i) => own(i, 0));
  g.houses[1] = 3; g.houses[3] = 2; g.houses[37] = 5; g.houses[39] = 4; g.mortgaged[5] = true;
  g.players[1].jailCards.push('x'); g.players[1].inJail = true; g.players[1].money = 12450;
  if (g.players[3]) { g.players[3].bot = false; g.players[3].connected = false; g.players[3].gone = true; } if (g.players[4]) g.players[4].connected = false;
  g.say(g.players[0], 'Ko prvi kupi Kalemegdan?'); g.say(g.players[1], 'Ja, naravno'); g.say(g.players[2], 'Polako…');
  g.flush(); }"""
OFF = "(() => { const g = window.__demoGame(); g.auction = null; g.players[0].bankrupt = false; clearTimeout(g.auctionTimer); g.vote = null; g.trade = null; g.turn.phase = 'roll'; g.turn.idx = 0; g.turn.moveOptions = null; document.getElementById('modal').hidden = true; document.getElementById('cardpop').hidden = true; document.getElementById('side').classList.remove('open'); g.flush(); })();"
click = lambda q: f"document.querySelector('{q}').click();"
VIEWS = {
  'game': "document.querySelector('[data-tab=mine]').click();",
  'log': click('[data-tab=log]') , 'chat': click('[data-tab=chat]'),
  'side': "document.getElementById('side').classList.add('open');" + click('[data-tab=mine]'),
  'laws': click('#btn-laws'), 'trade': click('#btn-trade'), 'menu': click('#btn-menu'),
  'settings': click('#btn-menu') + "[...document.querySelectorAll('#modal .mtile')].find((b) => /Settings|Podešavanja|Подешавања/.test(b.textContent)).click();",
  'help': click('#btn-menu') + "[...document.querySelectorAll('#modal .mtile')].find((b) => /How|Kako|Како/.test(b.textContent)).click(); document.querySelectorAll('.help-sec').forEach((d) => { d.open = true; });",
  'music': click('#btn-music'),
  'auction': "(() => { const g = window.__demoGame(); g.auction = { tile: 24, bid: 140, bidderId: g.players[1].id, out: {}, endsAt: Date.now() + 9000 }; g.flush(); setTimeout(() => { document.getElementById('auction-call').textContent = 'Going once…'; }, 300); })();",
  'vote': "(() => { const g = window.__demoGame(); g.vote = { id: 1, law: 'rentPct', from: 100, to: 150, pid: g.players[1].id, votes: { [g.players[1].id]: true, [g.players[2].id]: false }, people: {}, endsAt: Date.now() + 20000 }; g.flush(); })();",
  'move': "(() => { const g = window.__demoGame(); const p = g.players[0]; p.pos = 4; g.turn.phase = 'move'; g.turn.rolled = [5, 3]; g.turn.moveOptions = [{ steps: 8, dir: 1 }, { steps: 5, dir: 1, single: true }, { steps: 3, dir: 1, single: true }, { steps: 3, dir: -1, single: true }, { steps: 8, dir: -1 }]; g.flush(); })();",
  'deed': "document.querySelector('#tab-mine [data-deed=\"37\"]').click();",
  'card': "(() => { const c = document.getElementById('cardpop'); c.className = 'chance'; c.innerHTML = '<h3>ŠANSA</h3><div class=\"who\">Ana drew:</div><p>Collect 50 din</p>'; c.hidden = false; })(); document.getElementById('toasts').innerHTML = '<div class=\"toast\">Offer sent.</div><div class=\"toast error\">You cannot trade right now.</div>';",
  'out': "(() => { const g = window.__demoGame(); g.players[0].bankrupt = true; g.players[0].backed = null; g.turn.idx = 1; g.flush(); setTimeout(() => document.querySelector('[data-back-open]')?.click(), 250); })();",
  'backing': "(() => { const g = window.__demoGame(); g.players[0].bankrupt = true; g.players[0].backed = g.players[1].id; g.turn.idx = 1; g.vote = { id: 2, law: 'rentPct', from: 100, to: 150, pid: g.players[1].id, votes: { [g.players[1].id]: true }, people: { [g.players[0].id]: true }, endsAt: Date.now() + 20000 }; g.flush(); })();",
  'react': "document.querySelector('.react-open').click(); (() => { const g = window.__demoGame(); [0, 1, 2].forEach((i) => g.onReact({ pid: g.players[i].id, r: ['bravo', 'vatra', 'kafa'][i] })); })();",
  'closeup': "window.__scene.onLand({ to: 37 });",
}

async def cdn(route):
    m = re.match(r'https://cdn.jsdelivr.net/npm/(@fontsource/\w+|three)@[^/]+/(.*)', route.request.url)
    f = os.path.join(NM, m.group(1), m.group(2)) if m else ''
    if not os.path.isfile(f): return await route.fulfill(status=404, body='')
    await route.fulfill(path=f, content_type='text/css' if f.endswith('.css') else 'application/javascript' if f.endswith('.js') else 'font/woff2')

async def main():
    views = A.views.split(',') if A.views else [v for v in VIEWS if v != 'side']
    bad = 0
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        c = await b.new_context(viewport={'width': W, 'height': H}, is_mobile=MOB, has_touch=MOB, locale='en-US')
        # measuring needs no 3D picture: skip the (slow, software) drawing unless screenshots are wanted
        if not A.shots: await c.add_init_script("for (const P of [WebGL2RenderingContext, WebGLRenderingContext]) for (const n of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','clear','blitFramebuffer','generateMipmap']) if (P.prototype[n]) P.prototype[n] = () => {};")
        await c.add_init_script("const si = window.setInterval; window.setInterval = (f, t, ...a) => (t === 900 ? 0 : si(f, t, ...a));"  # computer players sit still
            f"localStorage.setItem('gazda.settings', JSON.stringify({{dice:'off',quality:'low',life:false,cinema:false,autoEnd:false}})); localStorage.setItem('gazda.music3', JSON.stringify({{on:false}})); localStorage.setItem('gazda.lang', '{A.lang}');")
        p = await c.new_page(); p.set_default_timeout(90000)
        p.on('pageerror', lambda e: print('PAGEERR', e, flush=True))
        await p.route('https://cdn.jsdelivr.net/**', cdn)
        await p.goto(A.url); await p.wait_for_function('!!window.__demoGame'); await p.wait_for_timeout(2500)
        await p.fill('#name', 'Ana'); await p.evaluate("document.getElementById('btn-create').click()"); await p.wait_for_timeout(1200)
        await p.evaluate(SETUP, [A.players, A.themes.split(',')[0]]); await p.wait_for_function('!!window.__scene'); await p.wait_for_timeout(5000)
        for th in A.themes.split(','):
            await p.evaluate("(t) => { const g = window.__demoGame(); g.settings.scene = t; g.flush(); }", th)
            await p.wait_for_timeout(2500 if A.shots else 300)
            lows, n, lowest = [], 0, 99
            for v in views:
                await p.evaluate(OFF); await p.wait_for_timeout(350); await p.evaluate(VIEWS[v]); await p.wait_for_timeout(900 if A.shots else 650)
                if A.shots: await p.screenshot(path=f'{A.shots}{th}_{v}.png')
                res = await p.evaluate(MEASURE); n += len(res)
                for r in res:
                    if not r['big']: lowest = min(lowest, r['min'])
                    if r['min'] < (3 if r['big'] else 4.5): lows.append((v, r['min'], r['cls'], r['text'], r['color'], r['bg']))
            print(f'{th:8} {n} texts, lowest normal text {lowest}:1, {len(lows)} too low', await p.evaluate('document.body.dataset.theme'), flush=True)
            seen = set()
            for l in lows:
                if (l[2], l[4]) not in seen: seen.add((l[2], l[4])); print('   ', *l, flush=True)
            bad += len(lows)
        await b.close()
    print('CONTRAST OK' if not bad else f'CONTRAST: {bad} problems'); sys.exit(bool(bad))
asyncio.run(main())
