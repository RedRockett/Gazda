// Browser stand-in for the two Node "crypto" functions the rules engine uses.
export function randomInt(min, max) {
  if (max === undefined) { max = min; min = 0; }
  const r = new Uint32Array(1);
  globalThis.crypto.getRandomValues(r);
  return min + (r[0] % (max - min));
}

export function randomBytes(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return { toString: () => [...a].map((x) => x.toString(16).padStart(2, '0')).join('') };
}
