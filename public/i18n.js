// Languages: English, Serbian (Latin) and Serbian (Cyrillic).
//
// The game is written in English. Instead of threading a translate() call through every line of
// UI code, this module watches the page and translates text as it appears: exact phrases from the
// dictionary, and sentences with names or amounts in them through patterns ("{} bought {} for {}.").
// That also covers the game log and error messages the server sends, so every player sees the game
// in their own language, even in the same room.
//
// Cyrillic is generated from the Serbian Latin text. Player names and chat are never changed.
import { SR, SR_PATTERNS } from './i18n-sr.js';
import { TILES, PIECE_NAMES } from '/shared/board.js';

export const LANGS = [
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'sr', label: 'Srpski', short: 'SR' },
  { id: 'sr-cyr', label: 'Српски', short: 'СР' },
];
const KEY = 'gazda.lang';
let lang = (() => {
  try { const v = localStorage.getItem(KEY); if (LANGS.some((l) => l.id === v)) return v; } catch {}
  const nav = (navigator.language || '').toLowerCase();
  return nav.startsWith('sr') || nav.startsWith('bs') || nav.startsWith('hr') || nav.startsWith('me') ? 'sr' : 'en';
})();
export const getLang = () => lang;
export const isSerbian = () => lang !== 'en';
export const isCyrillic = () => lang === 'sr-cyr';

// ---------- Latin → Cyrillic ----------
const CYR = {
  a: 'а', b: 'б', c: 'ц', č: 'ч', ć: 'ћ', d: 'д', đ: 'ђ', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'ј', k: 'к', l: 'л',
  m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', š: 'ш', t: 'т', u: 'у', v: 'в', z: 'з', ž: 'ж',
  // letters that only appear in foreign words, written the Serbian way
  q: 'к', w: 'в', x: 'кс', y: 'ј',
};
const DIGRAPH = { lj: 'љ', nj: 'њ', dž: 'џ' };
// Brand names and foreign words that stay in Latin letters
const KEEP_LATIN = /(Nomicopoly|Lo-fi|lo-fi|WhatsApp|Viber|Telegram|Email|SMS|Esc|QR|3D|Casus belli|https?:\/\/\S+)/g;
function cyrWord(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2), low2 = two.toLowerCase();
    if (DIGRAPH[low2]) {
      const c = DIGRAPH[low2];
      out += two[0] === two[0].toLowerCase() ? c : c.toUpperCase();
      i++; continue;
    }
    const ch = s[i], low = ch.toLowerCase(), m = CYR[low];
    if (!m) { out += ch; continue; }
    out += ch === low ? m : (m.length > 1 ? m[0].toUpperCase() + (s[i + 1] && s[i + 1] === s[i + 1].toUpperCase() ? m.slice(1).toUpperCase() : m.slice(1)) : m.toUpperCase());
  }
  return out;
}
export function translit(s) {
  if (!s) return s;
  let out = '', last = 0;
  for (const m of s.matchAll(KEEP_LATIN)) { out += cyrWord(s.slice(last, m.index)) + m[0]; last = m.index + m[0].length; }
  return out + cyrWord(s.slice(last));
}

// Serbian words that appear untranslated (street names, piece names…): only Cyrillic changes them
const NATIVE = new Set([
  ...TILES.map((t) => t.name), ...Object.values(PIECE_NAMES), 'Šansa', 'Opštinska kasa', 'GAZDA', 'START', 'Beogradsko izdanje',
  'Kafana', 'GAZDA · KUPI · GRADI · NAPLATI', 'KUPI · GRADI · NAPLATI',
]);

// ---------- translation ----------
const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
const PATTERNS = SR_PATTERNS.map(([en, sr]) => [new RegExp(`^${esc(en).replace(/\{\}/g, '(.+?)')}$`, 's'), sr]);
const cache = new Map();

function fill(template, groups) {
  // the template's own words are Serbian Latin (→ Cyrillic if needed); the values are translated on their own
  return template.split(/(\{\d\})/).map((part) => {
    const m = part.match(/^\{(\d)\}$/);
    return m ? tr(groups[Number(m[1]) - 1] ?? '') : (isCyrillic() ? translit(part) : part);
  }).join('');
}

// Translate one piece of English text into the current language (unknown text is returned unchanged)
export function tr(s) {
  if (lang === 'en' || s == null) return s;
  s = String(s);
  if (!/[A-Za-zčćžšđČĆŽŠĐ]/.test(s)) return s; // numbers, symbols, emoji
  const key = `${lang}|${s}`;
  if (cache.has(key)) return cache.get(key);
  let out = s;
  if (Object.hasOwn(SR, s)) out = isCyrillic() ? translit(SR[s]) : SR[s];
  else if (NATIVE.has(s)) out = isCyrillic() ? translit(s) : s;
  // a list of streets and money ("Niš, Zemun, 120 din")
  else if (s.includes(', ') && s.split(', ').every((x) => NATIVE.has(x) || /^\d+ din$/.test(x))) out = isCyrillic() ? translit(s) : s;
  else {
    let done = false;
    for (const [re, sr] of PATTERNS) {
      const m = s.match(re);
      if (m) { out = fill(sr, m.slice(1)); done = true; break; }
    }
    if (!done) {
      // a leading emoji or symbol ("📜 Everyone gets 500 din", "⚖️ NEW LAW PROPOSED")
      const m = s.match(/^([^\p{L}\p{N}"“(]+)(\p{L}.*)$/su);
      if (m) { const rest = tr(m[2]); if (rest !== m[2]) out = m[1] + rest; }
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, out);
  return out;
}
export const t = tr;

// ---------- translating the page as it changes ----------
const ATTRS = ['placeholder', 'title', 'aria-label'];
const textSrc = new WeakMap(); // text node → { src, out }
const attrSrc = new WeakMap(); // element → { attr: { src, out } }
const SKIP = 'script, style, textarea, [translate="no"], .notr';

function translateText(n) {
  const el = n.parentElement;
  if (!el || el.closest(SKIP)) return;
  const rec = textSrc.get(n), cur = n.data;
  const src = rec && rec.out === cur ? rec.src : cur;
  let out = src;
  if (lang !== 'en') {
    const m = src.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (m[2]) {
      let core = tr(m[2]);
      // Serbian written straight into the page (How to play): only needs Cyrillic
      if (core === m[2] && isCyrillic() && el.closest('[data-sr]')) core = translit(m[2]);
      out = m[1] + core + m[3];
    }
  }
  textSrc.set(n, { src, out });
  if (out !== cur) n.data = out;
}
function translateAttr(el, a) {
  if (!el.hasAttribute(a) || el.closest(SKIP)) return;
  const recs = attrSrc.get(el) || {};
  const cur = el.getAttribute(a), rec = recs[a];
  const src = rec && rec.out === cur ? rec.src : cur;
  const out = lang === 'en' ? src : tr(src);
  recs[a] = { src, out }; attrSrc.set(el, recs);
  if (out !== cur) el.setAttribute(a, out);
}
function walk(root) {
  if (root.nodeType === 3) { translateText(root); return; }
  if (root.nodeType !== 1 || root.matches?.(SKIP)) return;
  for (const a of ATTRS) if (root.hasAttribute(a)) translateAttr(root, a);
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let n;
  while ((n = tw.nextNode())) {
    if (n.nodeType === 3) translateText(n);
    else for (const a of ATTRS) if (n.hasAttribute(a)) translateAttr(n, a);
  }
}

let observer = null;
export function startPageTranslation() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') translateText(r.target);
      else if (r.type === 'attributes') translateAttr(r.target, r.attributeName);
      else r.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  walk(document.body);
  document.documentElement.lang = lang === 'en' ? 'en' : lang === 'sr' ? 'sr-Latn' : 'sr-Cyrl';
}

export function setLang(id) {
  if (!LANGS.some((l) => l.id === id) || id === lang) return;
  lang = id;
  try { localStorage.setItem(KEY, id); } catch {}
  cache.clear();
  document.documentElement.lang = lang === 'en' ? 'en' : lang === 'sr' ? 'sr-Latn' : 'sr-Cyrl';
  walk(document.body);
  window.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
}
