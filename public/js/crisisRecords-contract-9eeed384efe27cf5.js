import { checkCrisis, CRISIS_RULES } from '/client-shared/crisis.js';
// Only a server m.result for this player can advance a contract record.
// 重燃作战 (rules rn1) keeps its own records (sp.crisis.rn1.best.<mode>); 孤垒行动's stay where they were
// (sp.crisis.best.<mode>, untouched) — a result of another season's table advances nothing.
// 弧光作战 (rules arc1, 2026-11-05) keeps its own too (sp.crisis.arc1.best.<mode>): readBest(mode, 'arc1').
const ARC_RULES = 'arc1';
const RULES = [CRISIS_RULES, ARC_RULES];
const listeners = new Set();
const key = (mode, rules = CRISIS_RULES) => `sp.crisis.${rules}.best.${mode}`;
const modeOK = (mode) => mode === 'solo' || mode === 'quad';
export function readBest(mode, rules = CRISIS_RULES) {
  if (!modeOK(mode) || !RULES.includes(rules)) return 0;
  try {
    const n = Number(localStorage.getItem(key(mode, rules)) ?? 0);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch { return 0; }
}
export function resultContract(result, playerId) {
  const c = result?.crisis;
  const valid = c?.rules === CRISIS_RULES || (c?.rules === ARC_RULES && c.season === 'arc') ? checkCrisis(c) : null;
  if (!playerId || !result?.players?.some((p) => p.playerId === playerId) || !valid
    || !valid.tags.length || c.total !== valid.total) return null;
  return c;
}
export function recordBest(result, playerId) {
  const c = resultContract(result, playerId);
  if (!c) return null;
  const previous = readBest(c.mode, c.rules), best = !result.test && result.victory === true ? Math.max(previous, c.total) : previous;
  if (best > previous) {
    try { localStorage.setItem(key(c.mode, c.rules), String(best)); } catch { /* private mode */ }
    for (const fn of [...listeners]) fn(c.mode, best);
  }
  return { mode: c.mode, previous, best };
}
export function subscribeBest(fn) { listeners.add(fn); return () => listeners.delete(fn); }
globalThis.addEventListener?.('storage', (event) => {
  if (event.key === null || RULES.some((r) => event.key?.startsWith(`sp.crisis.${r}.best.`))) {
    for (const mode of ['solo', 'quad']) for (const fn of [...listeners]) fn(mode, readBest(mode));
  }
});

// 弧光作战 · 作战回顾 (the owner, 2026-11-06): this account's runs of the season on this device — how many, how many won,
// and per 盟约 (bond id) how often it was active at the end of a run (`m.result.players[].bonds`). Each result once (its key).
const REVIEW_KEY = 'sp.crisis.arc1.review';
const reviewSubs = new Set();
const emptyReview = () => ({ v: 1, runs: 0, wins: 0, bonds: {}, keys: [], done: [], last: [] });
export function readArcReview(playerId = null) {
  try {
    const all = JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}');
    const r = all && all[playerId || 'local'];
    return r && r.v === 1 ? r : emptyReview();
  } catch { return emptyReview(); }
}
export function recordArcReview(result, playerId, resultKey) {
  const c = resultContract(result, playerId);
  if (result?.test || !c || c.rules !== ARC_RULES || !resultKey) return null;
  let all = {};
  try { all = JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}') || {}; } catch { all = {}; }
  const id = playerId || 'local';
  const r = all[id] && all[id].v === 1 ? all[id] : emptyReview();
  if (r.keys.includes(resultKey)) return r;
  const me = result.players.find((p) => p.playerId === playerId);
  const won = result.victory === true && me?.victory !== false;
  r.runs += 1; if (won) r.wins += 1;
  // 已完成指标: the tags of the season this account has won with; last: the latest runs (newest first)
  r.done = Array.isArray(r.done) ? r.done : [];
  if (won) for (const t of c.tags || []) if (typeof t === 'string' && !r.done.includes(t)) r.done.push(t);
  r.last = [{ at: Date.now(), mode: c.mode, total: c.total, won }, ...(Array.isArray(r.last) ? r.last : [])].slice(0, 10);
  for (const b of me?.bonds || []) {
    if (!b || typeof b.bondId !== 'string' || !(b.active || b.layers > 0)) continue;
    const e = r.bonds[b.bondId] || (r.bonds[b.bondId] = { runs: 0, wins: 0, best: 0 });
    e.runs += 1; if (won) { e.wins += 1; e.best = Math.max(e.best, c.total); }
  }
  r.keys = [...r.keys, resultKey].slice(-60);
  all[id] = r;
  try { localStorage.setItem(REVIEW_KEY, JSON.stringify(all)); } catch { /* private mode */ }
  for (const fn of [...reviewSubs]) fn(r);
  return r;
}
export function subscribeArcReview(fn) { reviewSubs.add(fn); return () => reviewSubs.delete(fn); }
