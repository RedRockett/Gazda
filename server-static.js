// Sends the game's files to the browser quickly:
//  - text files (HTML, CSS, JS…) are compressed with brotli or gzip, once, and kept in memory;
//  - third-party libraries get their version in the URL (/vendor/three@0.170.0/…) and are cached for a
//    year. A new version means a new URL, so nobody is ever stuck with an old one;
//  - the game's own files are checked with the server on every visit, so players get an update
//    straight after a deploy. If nothing changed, the answer is a tiny "304 Not Modified".
// Everything else (images, fonts, partial downloads, missing files) goes through express.static.
import express from 'express';
import fs from 'fs';
import { stat, readFile } from 'fs/promises';
import path from 'path';
import zlib from 'zlib';
import { createHash } from 'crypto';
import { promisify } from 'util';

const brotli = promisify(zlib.brotliCompress), gzip = promisify(zlib.gzip);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const REVALIDATE = 'public, max-age=0, must-revalidate';
const ONE_YEAR = 'public, max-age=31536000, immutable';
const MAX_FILE = 4 * 1024 * 1024; // bigger files are streamed as they are
const MAX_MEMORY = 32 * 1024 * 1024; // compressed copies kept in memory, all files together

// ---------- compressed copies in memory ----------
const cache = new Map(); // file → { stamp, bytes, tag, body, variants: { br, gzip } }
let memory = 0;
function drop(file) {
  const old = cache.get(file);
  if (old) { memory -= old.bytes; cache.delete(file); }
}
async function load(file, info, transform) {
  const stamp = `${info.mtimeMs}:${info.size}`;
  let entry = cache.get(file);
  if (entry?.stamp === stamp) return entry;
  let body = await readFile(file);
  if (transform) body = Buffer.from(transform(body.toString('utf8')));
  entry = { stamp, bytes: 0, body, tag: createHash('sha256').update(body).digest('hex').slice(0, 32), variants: {} };
  drop(file);
  cache.set(file, entry);
  remember(file, entry, body.length);
  return entry;
}
function remember(file, entry, bytes) {
  if (cache.get(file) !== entry) return; // replaced meanwhile
  entry.bytes += bytes; memory += bytes;
  for (const oldest of cache.keys()) {
    if (memory <= MAX_MEMORY) break;
    if (oldest !== file) drop(oldest);
  }
}
// Compress once, even when several players ask at the same moment
function compressed(file, entry, encoding) {
  return entry.variants[encoding] ??= (encoding === 'br'
    ? brotli(entry.body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: entry.body.length } })
    : gzip(entry.body, { level: 7 })
  ).then((buf) => { remember(file, entry, buf.length); return buf; });
}

// ---------- request details ----------
// The best encoding the browser accepts ("br;q=0" means: please don't)
export function pickEncoding(header = '') {
  const q = {};
  for (const part of String(header).toLowerCase().split(',')) {
    const [name, ...params] = part.trim().split(';');
    const weight = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    if (name) q[name.trim()] = weight ? Number(weight.slice(2)) || 0 : 1;
  }
  const br = q.br ?? q['*'] ?? 0, gz = q.gzip ?? q['*'] ?? 0;
  if (!br && !gz) return null;
  return br >= gz ? 'br' : 'gzip';
}
// The file a URL points to, or null if it isn't a plain path inside `root`
export function safeFile(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  if (p.split('/').some((part) => part.startsWith('.'))) return null; // "..", ".git", ".env"
  const file = path.join(root, p);
  return file.startsWith(root + path.sep) ? file : null;
}

function files(root, { cacheControl = REVALIDATE, transformIndex } = {}) {
  root = path.resolve(root);
  const handler = async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.headers.range) return next();
    const file = safeFile(root, req.path === '/' ? '/index.html' : req.path);
    const type = file && TYPES[path.extname(file).toLowerCase()];
    if (!type) return next();
    try {
      const info = await stat(file).catch(() => null);
      if (!info?.isFile() || info.size > MAX_FILE) return next();
      const isIndex = transformIndex && file === path.join(root, 'index.html');
      const entry = await load(file, info, isIndex ? transformIndex : null);
      const encoding = entry.body.length > 1024 ? pickEncoding(req.headers['accept-encoding']) : null;
      res.set({
        'Content-Type': type, 'Cache-Control': cacheControl, Vary: 'Accept-Encoding',
        ETag: `"${entry.tag}${encoding ? `-${encoding}` : ''}"`,
      });
      // The same content in any encoding is still the same content. Hosts may also add "W/" to the tag.
      const known = String(req.headers['if-none-match'] || '').split(',').map((t) => t.trim().replace(/^W\//, ''));
      if (known.includes('*') || known.some((t) => t.replace(/^"|"$|-(br|gzip)"$/g, '') === entry.tag)) return res.status(304).end();
      const body = encoding ? await compressed(file, entry, encoding) : entry.body;
      if (encoding) res.set('Content-Encoding', encoding);
      res.set('Content-Length', String(body.length));
      return req.method === 'HEAD' ? res.end() : res.end(body);
    } catch (e) { return next(e); }
  };
  const plain = express.static(root, { index: transformIndex ? false : 'index.html', setHeaders: (res) => res.set('Cache-Control', cacheControl) });
  return [handler, plain];
}

// ---------- the folders the game may serve ----------
export function serveGameFiles(app, base) {
  const modules = path.join(base, 'node_modules');
  const version = (pkg) => JSON.parse(fs.readFileSync(path.join(modules, pkg, 'package.json'), 'utf8')).version;
  const vendor = {
    three: { dir: 'three', v: version('three') },
    fonts: { dir: '@fontsource', v: `${version('@fontsource/oswald')}-${version('@fontsource/inter')}` },
    qrcode: { dir: 'qrcode-generator/dist', v: version('qrcode-generator') },
  };
  // index.html is written with plain /vendor/three/… addresses; the version is filled in when it's sent
  const addVersions = (html) => html.replace(/\/vendor\/(three|fonts|qrcode)\//g, (_, name) => `/vendor/${name}@${vendor[name].v}/`);

  for (const [name, { dir, v }] of Object.entries(vendor)) {
    const root = path.join(modules, dir);
    app.use(`/vendor/${name}@${v}`, files(root, { cacheControl: ONE_YEAR }));
    app.use(`/vendor/${name}`, files(root)); // the plain address still works, without the long cache
    // a page that was open during an update asks for the old version: send it the current file, uncached
    app.use((req, res, next) => {
      const m = req.url.match(new RegExp(`^/vendor/${name}@[^/]+(/.*)$`));
      if (m) { res.set('Cache-Control', 'no-store'); return res.redirect(302, `/vendor/${name}${m[1]}`); }
      next();
    });
  }
  app.use('/shared', files(path.join(base, 'shared')));
  app.use(files(path.join(base, 'public'), { transformIndex: addVersions }));
}
