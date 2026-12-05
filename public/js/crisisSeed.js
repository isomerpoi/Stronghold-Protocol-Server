// 危机合约 · 开局种子 (重燃作战 S1). A match draws all of its randomness from one 32-bit seed (server Match: rngSetup /
// shop / waves / draft / bots …, lobby.js seedFn): the same seed with the same 指标 and the same BAN 地图 opens on the
// same map, leaders and first shop. Players read it as an 8-character code — 7 Crockford base-32 digits (no I L O U)
// and 1 check digit, shown XXXX-XXXX — so a mistyped digit is caught before a run starts.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const check = (v) => v.reduce((s, x, i) => (s + x * (2 * (i % 8) + 1)) % 32, 7);

export const isSeed = (n) => Number.isInteger(n) && n > 0 && n <= 0xFFFFFFFF;

/** 2914847301 → '2PVT-2J51' ('' for anything that is not a seed). */
export function seedCode(seed) {
  if (!isSeed(seed)) return '';
  const v = [];
  for (let i = 6; i >= 0; i--) v.push(Math.floor(seed / 2 ** (5 * i)) % 32);
  v.push(check(v));
  const s = v.map((x) => B32[x]).join('');
  return s.slice(0, 4) + '-' + s.slice(4);
}

/** A typed code (any case, with or without the dash; I/L read as 1, O as 0) → { seed } or { error }. */
export function parseSeedCode(text) {
  const s = String(text ?? '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[\s-]/g, '');
  if (!s) return { error: '请输入 8 位种子码' };
  if (s.length !== 8) return { error: '种子码是 8 位，例如 2PVT-2J51' };
  const v = [...s].map((c) => B32.indexOf(c));
  if (v.some((x) => x < 0)) return { error: '种子码含有无效字符' };
  if (check(v.slice(0, 7)) !== v[7]) return { error: '校验位不对，可能抄错了一位' };
  const seed = v.slice(0, 7).reduce((n, x) => n * 32 + x, 0);
  return isSeed(seed) ? { seed } : { error: '超出种子范围' };
}

export function randomSeed() {
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (!a[0]);
  return a[0];
}
