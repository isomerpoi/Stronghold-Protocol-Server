import {squadOf} from '../../shared/teamRules-20261023.js';
import { SharedPool } from './pool.js';
import { DEFAULT_SEATS } from '../../shared/constants.js';

// Runtime-only, keyed by the canonical pool's entries: a setup reroll or checkpoint restore invalidates it.
// Checkpoints already retain every piece's poolCopies, so reconstructing stock needs no new save format.
const stocks = new WeakMap();
export const independentShopPoolEnabled = m => m?.opts?.independentShopPool === true;
export const personalPoolsEnabled = m => independentShopPoolEnabled(m) || (m?.rules20261022 === true && !m.isSolo && m.players.size > DEFAULT_SEATS);
export function heldChessCopies(ps, returning = null) {
  const pieces = [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)];
  if (independentShopPoolEnabled(ps.m) && ps.rmStolen?.piece) pieces.push(ps.rmStolen.piece);
  // A sale or discard may detach a piece before the first stock access after a restore.
  if (returning && !pieces.some(p => p.uid === returning.uid)) pieces.push(returning);
  const held = new Map();
  for (const p of pieces) {
    if (p.kind !== 'chess' || ps.gd.chess(p.id)?.isDiy) continue;
    const base = ps.gd.baseIdOf(p.id);
    held.set(base, (held.get(base) || 0) + (p.poolCopies || 0));
  }
  return held;
}
export function chessPoolFor(ps, returning = null) {
  const m = ps.m;
  if (!personalPoolsEnabled(m)) return m.pool;
  let state = stocks.get(m);
  if (!state || state.source !== m.pool.entries) {
    state = { source: m.pool.entries, players: new Map() };
    stocks.set(m, state);
  }
  const key = squadPoolEnabled(m) ? squadOf(m, ps.playerId)[0] : ps.playerId;
  let pool = state.players.get(key);
  if (!pool) {
    // Each player gets the ordinary co-op stock, without the former team-size expansion.
    const gd = independentShopPoolEnabled(m) ? m.gd : Object.assign(Object.create(m.gd), { seatScale: 1 });
    pool = new SharedPool(gd, { banned: m.bannedChess, unlimited: !!m.pool.unlimited });
    const owner = m.players?.get(ps.playerId) ?? ps;
    for (const [base, copies] of poolHeldCopies(m, owner, returning)) pool.take(base, copies, { overdraw: true });
    state.players.set(key, pool);
  }
  return pool;
}

function squadPoolEnabled(m) {
  return !independentShopPoolEnabled(m) && m.rules20261023;
}

export function poolOwners(m) {
  if (!squadPoolEnabled(m)) return m.order;
  return m.squads.map(ids => m.players.get(ids[0])).filter(Boolean);
}

export function poolHeldCopies(m, ps, returning = null) {
  if (!squadPoolEnabled(m)) return heldChessCopies(ps, returning);
  const sum = new Map();
  for (const id of squadOf(m, ps.playerId)) {
    const owner = m.players.get(id);
    if (!owner) continue;
    for (const [base, copies] of heldChessCopies(owner, owner === ps ? returning : null)) {
      sum.set(base, (sum.get(base) || 0) + copies);
    }
  }
  return sum;
}
