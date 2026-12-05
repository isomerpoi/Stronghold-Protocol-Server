import { squadOf } from '../../shared/teamRules-20261023.js';
import { SharedPool } from './pool.js';

// Runtime-only, keyed by the canonical pool's entries: a setup reroll or checkpoint restore invalidates it.
// Checkpoints already retain every piece's poolCopies, so reconstructing stock needs no new save format.
const stocks = new WeakMap();
export const independentShopPoolEnabled = m => m?.opts?.independentShopPool === true;

function squadPoolEnabled(m) {
  return !independentShopPoolEnabled(m) && m?.rules20261023 === true;
}

function poolKey(m, ps) {
  return squadPoolEnabled(m) ? squadOf(m, ps.playerId)[0] : ps.playerId;
}
export function heldChessCopies(ps) {
  const held = new Map();
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) {
    if (p.kind !== 'chess' || ps.gd.chess(p.id)?.isDiy) continue;
    const base = ps.gd.baseIdOf(p.id);
    held.set(base, (held.get(base) || 0) + (p.poolCopies || 0));
  }
  return held;
}
export function chessPoolFor(ps) {
  const m = ps.m;
  if (!independentShopPoolEnabled(m) && !squadPoolEnabled(m)) return m.pool;
  let state = stocks.get(m);
  if (!state || state.source !== m.pool.entries) {
    state = { source: m.pool.entries, players: new Map() };
    stocks.set(m, state);
  }
  const key = poolKey(m, ps);
  let pool = state.players.get(key);
  if (!pool) {
    // Each independent player or legacy squad starts with the full stock for this mode and its bans.
    pool = new SharedPool(m.gd, { banned: m.bannedChess });
    const owner = m.players?.get(ps.playerId) ?? ps;
    for (const [base, copies] of poolHeldCopies(m, owner)) pool.take(base, copies, { overdraw: true });
    state.players.set(key, pool);
  }
  return pool;
}

export function poolOwners(m) {
  if (independentShopPoolEnabled(m)) return m.order;
  if (squadPoolEnabled(m)) return m.squads.map(ids => m.players.get(ids[0])).filter(Boolean);
  return [null];
}

export function poolHeldCopies(m, ps) {
  if (!squadPoolEnabled(m)) return heldChessCopies(ps);
  const sum = new Map();
  for (const id of squadOf(m, ps.playerId)) {
    const p = m.players.get(id);
    if (!p) continue;
    for (const [base, n] of heldChessCopies(p)) sum.set(base, (sum.get(base) || 0) + n);
  }
  return sum;
}
