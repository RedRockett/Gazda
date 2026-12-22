// Checks how the server sends the page's files: right type, compressed copies identical to the file,
// caching, and nothing outside the public folders. Run with: node test/static.js
import assert from 'assert';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { serveGameFiles, pickEncoding } from '../server-static.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
async function serve(base) {
  const app = express(); serveGameFiles(app, base);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // raw requests: unlike fetch, http.request doesn't tidy up "../" or unpack the answer
  const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port: server.address().port, path: url, method, headers }, (res) => {
      const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, h: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject).end();
  });
  return { get, close: () => server.close() };
}
const { get, close } = await serve(root);
const unpack = { br: zlib.brotliDecompressSync, gzip: zlib.gunzipSync };
const typeOf = { '.js': /^text\/javascript/, '.mjs': /^text\/javascript/, '.css': /^text\/css/, '.woff2': /^font\/woff2/, '.png': /^image\/png/, '.webmanifest': /^application\/manifest\+json/, '': /^text\/html/ };

// ---------- every address the page uses ----------
const html = (await get('/')).body.toString();
const urls = new Set(['/', ...[...html.matchAll(/(?:href|src)="(\/[^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('/socket.io'))]);
urls.add(html.match(/"qrcode": "([^"]+)"/)[1]);
assert(html.includes(`"three": "${[...urls].find((u) => u.endsWith('three.module.min.js'))}"`), 'preloaded three is the one the page imports');
for (const css of [...urls].filter((u) => u.endsWith('.css'))) {
  for (const m of (await get(css)).body.toString().matchAll(/url\(\.\/(files\/[^)]+\.woff2)\)/g)) urls.add(path.posix.join(path.posix.dirname(css), m[1]));
}
// the preload list has every module the game imports, so none is fetched late
for (const f of fs.readdirSync(path.join(root, 'public')).filter((x) => x.endsWith('.js'))) assert(urls.has(`/${f}`), `${f} is missing from the preload list in index.html`);

const onDisk = (u) => {
  const m = u.match(/^\/vendor\/(three|fonts|qrcode)@[^/]+\/(.*)$/);
  if (m) return path.join(root, 'node_modules', { three: 'three', fonts: '@fontsource', qrcode: 'qrcode-generator/dist' }[m[1]], m[2]);
  return path.join(root, u.startsWith('/shared/') ? '' : 'public', u);
};
for (const u of urls) {
  const plain = await get(u);
  assert.equal(plain.status, 200, u);
  assert.match(plain.h['content-type'], typeOf[path.extname(u)], u);
  assert.match(plain.h['cache-control'], u.startsWith('/vendor/') ? /max-age=31536000, immutable/ : /max-age=0/, u);
  if (u !== '/') assert(plain.body.equals(fs.readFileSync(onDisk(u))), `${u} differs from the file`);
  for (const enc of ['br', 'gzip']) {
    const r = await get(u, { 'accept-encoding': enc });
    const text = !/\.(woff2|png)$/.test(u);
    if (!text) assert.equal(r.h['content-encoding'], undefined, `${u} is already compressed`);
    else { assert.equal(r.h.vary, 'Accept-Encoding', u); if (plain.body.length > 1024) assert.equal(r.h['content-encoding'], enc, u); }
    const body = r.h['content-encoding'] ? unpack[r.h['content-encoding']](r.body) : r.body;
    assert(body.equals(plain.body), `${u} (${enc}) unpacks to something else`);
    assert.equal(Number(r.h['content-length']), r.body.length, u);
    const head = await get(u, { 'accept-encoding': enc }, 'HEAD');
    assert.equal(head.status, 200, u); assert.equal(head.body.length, 0, u); assert.equal(head.h['content-length'], r.h['content-length'], u);
    for (const tag of [r.h.etag, `W/${r.h.etag.replace(/^W\//, '')}`]) {
      const again = await get(u, { 'accept-encoding': enc, 'if-none-match': tag });
      assert.equal(again.status, 304, `${u} should be 304`); assert.equal(again.body.length, 0);
    }
  }
}

// ---------- which encoding ----------
assert.equal(pickEncoding('gzip, deflate, br, zstd'), 'br');
assert.equal(pickEncoding('br;q=0, gzip'), 'gzip');
assert.equal(pickEncoding('*'), 'br');
assert.equal(pickEncoding('identity'), null);
assert.equal(pickEncoding(undefined), null);

// ---------- nothing outside the public folders ----------
for (const u of ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/shared/../server.js', '/shared/..%2f..%2fpackage.json', '/vendor/three/../express/package.json',
  '/vendor/three/%2e%2e/express/package.json', '/..%5cserver.js', '/server.js', '/package.json', '/game/engine.js', '/node_modules/three/package.json', '/.gitignore', '/%00.js', '/%E0%A4%A.js', '/vendor/fonts@1/../../server.js']) {
  let r = await get(u, { 'accept-encoding': 'br' });
  if (r.status === 302) r = await get(r.h.location);
  assert(r.status >= 400 && r.status < 500, `${u} gave ${r.status}`);
}

// ---------- an old version address, partial downloads, other methods ----------
const old = await get('/vendor/three@0.1.0/build/three.module.min.js');
assert.equal(old.status, 302); assert.equal(old.h['cache-control'], 'no-store');
const now = await get(old.h.location); assert.equal(now.status, 200); assert.match(now.h['cache-control'], /max-age=0/);
const part = await get('/main.js', { range: 'bytes=0-9', 'accept-encoding': 'br' });
assert.equal(part.status, 206); assert.equal(part.body.length, 10); assert.equal(part.h['content-encoding'], undefined);
assert.equal((await get('/main.js', {}, 'POST')).status, 404);
close();

// ---------- a changed game file reaches players at once; many players at the same moment ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gazda-static-'));
fs.mkdirSync(path.join(tmp, 'public')); fs.mkdirSync(path.join(tmp, 'shared'));
fs.symlinkSync(fs.realpathSync(path.join(root, 'node_modules')), path.join(tmp, 'node_modules'));
const file = path.join(tmp, 'public/a.js');
fs.writeFileSync(file, '// one\n'.repeat(500));
const site = await serve(tmp);
const first = await get2('/a.js');
fs.writeFileSync(file, '// second\n'.repeat(500));
const changed = await get2('/a.js', first.h.etag);
assert.equal(changed.status, 200); assert(unpack.br(changed.body).toString().startsWith('// second'));
const crowd = await Promise.all(Array.from({ length: 50 }, () => get2('/a.js')));
assert(crowd.every((r) => r.body.equals(changed.body)));
function get2(u, tag) { return site.get(u, { 'accept-encoding': 'br', ...(tag ? { 'if-none-match': tag } : {}) }); }
site.close(); fs.rmSync(tmp, { recursive: true });
console.log(`static files: ${urls.size} addresses checked, all good`);
process.exit(0);
