import { o3Meta } from '../crisis-o3-20261027.mjs';
// server/match/crisis.js — 危机合约 (shared/crisis.js) in a match: the tags that act outside the battle, and what the
// battles need (crisisFlags → spec flags.crisis, read by server/sim/crisis.js). A match without opts.crisis (every room
// but the event's) never reaches anything here: every entry point returns at once when `m.crisis` is null.
//
// Where each tag acts (the rest are battle tags, server/sim/crisis.js):
//   O1 目标生命上限   gd.startLp capped                         G1 / G2 基础资金   gd.income (withheld 4–6, back at 7)
//   N3 领袖计时       gd.bossLevelTime / bossOvertimeAfterReal × (1 − cut)
//   A1 / L1 领袖生命  the shared pool × (1 + hp) (crisisPoolMul)   M1 后备封存       the hand has 7 slots (gd.benchSize)
//   K1 / K4 部署位    crisisDeployCap                           K3 / J3 / J1 / M2  crisisBoardIssue (g.move)
//   J1 / J4 / J6 / H5 crisisEquipIssue (g.equip)                G3 / H4 / H5 / H1 / H2  the shop (crisisPrice, crisisBuyIssue, …)
//   G4 资本冻结       crisisFunds (income in a prep waits for the next one)   H3 授衔延误  crisisMergeOffer
//   I1 / I2 / I4 层数 crisisLayers (prep) / crisisBattleLayers (SETTLE)       K2 轮换封锁  crisisRoundStart
//   A3 / N2 波次      crisisSpawns                               O2 / O3 / M3 / M4 / M5  the boss round and 联防 (Match)
// Every count resets when its player's prep opens (crisisRoundStart). Bots play under the same refusals.

import { ERR, PHASE } from '../../shared/constants.js';
import { crisisRules, inRounds, CRISIS_ROUTES } from '../../shared/crisis.js';
import { fail } from './player/common.js';
import { tileKey, parseKey } from './board.js';
import { createRng, deriveSeed } from '../sim/rng.js';

/** The tag's numbers in this match (route id), or null. */
export const cfx = (m, id) => (m && m.crisis && m.crisis.fx[id]) || null;
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

/**
 * Match constructor, once GameData and the room type are known and before the players exist: the checked contract
 * (null for every other match — and for a 随机模式 match or a selection of the other room type) and the GameData
 * numbers it changes (this match's own instance).
 */
export function setupCrisis(m) {
  const c = m.opts && m.opts.crisis ? crisisRules(m.opts.crisis) : null;
  if (!c || m.random || (c.mode === 'solo') !== (m.mode === 'solo')) return null;
  const gd = m.gd, fx = c.fx;
  if (fx.O1) { const f = gd.startLp.bind(gd); gd.startLp = (id) => Math.min(f(id), fx.O1.cap); }
  if (fx.G1 || fx.G2) {
    const f = gd.income.bind(gd);
    const base = (r) => Math.max(0, f(r) - (fx.G1 && r >= fx.G1.from ? fx.G1.cut : 0));
    const held = (r) => (fx.G2 && inRounds(fx.G2.rounds, r) ? Math.min(fx.G2.hold, base(r)) : 0);
    gd.income = (r) => {
      let v = base(r) - held(r);
      if (fx.G2 && r === fx.G2.back) for (let k = fx.G2.rounds[0]; k <= fx.G2.rounds[1]; k++) v += held(k);
      return v;
    };
  }
  if (fx.N3) {
    const f = gd.bossLevelTime.bind(gd), k = 1 - fx.N3.cut;
    gd.bossLevelTime = (r) => { const v = f(r); return v == null ? v : v * k; };
    Object.defineProperty(gd, 'bossOvertimeAfterReal', { value: gd.bossOvertimeAfterReal * k, configurable: true });
  }
  if (fx.M1) Object.defineProperty(gd, 'benchSize', { value: fx.M1.hand, configurable: true });
  return c;
}

/** Match constructor, once the players exist: each one's effects column lists the tags (no battle part). */
export function crisisPlayers(m) {
  if (!m.crisis) return;
  for (const ps of m.players.values()) {
    ps.cx = { buys: 0, chessBuys: 0, actions: 0, consumables: 0, refreshes: 0, moved: [], prepLayers: {}, layerCarry: {}, deferred: [], lock: null, blocked: [], core: null };
    if (m.crisis.fx.M1 && ps.hand.length !== m.crisis.fx.M1.hand) ps.hand = new Array(m.crisis.fx.M1.hand).fill(null);
    // one entry for the whole contract (the client's tooltip lists the tags with their texts: js/ui/crisisTags.js)
    const names = m.crisis.tags.map((id) => {
      const [rid, tier] = id.split('-');
      const route = CRISIS_ROUTES[rid];
      return `${route.name}${route.risk[m.crisis.mode].length > 1 ? ['Ⅰ', 'Ⅱ', 'Ⅲ'][tier - 1] : ''}`;
    });
    ps.effects.push({ id: 'crisis', key: null, name: `危机合约 · 风险 ${m.crisis.total}`, desc: names.join('、'), iconKind: 'crisis', iconId: 'crisis',
      battle: false, data: { mode: m.crisis.mode, tags: m.crisis.tags.slice(), total: m.crisis.total } });
  }
}

/** The pool multiplier of the leader fights (A1 every enemy, L1 the leader on top). */
export const crisisPoolMul = (m) => (1 + num(cfx(m, 'A1')?.hp)) * (1 + num(cfx(m, 'L1')?.hp));

/**
 * 领袖组 L2–L5 of the Final Assault (the Hidden Core keeps its one leader): null, or { mode, shares (each leader's pool
 * as a share of the normal pool), second (the other leader's boss id; L5 meets the match's leader twice), p }. With
 * fewer than two boss fields L4 / L5 put both leaders on the one field (as L2).
 */
export function crisisLeaderSetup(m, hidden, bossId, fieldCount) {
  if (hidden || !m.crisis) return null;
  const fx = m.crisis.fx;
  let mode = ['L2', 'L3', 'L4', 'L5'].find((k) => fx[k]);
  if (!mode) return null;
  const p = fx[mode];
  const shares = mode === 'L3' ? [p.hp, p.hp2] : [p.hp, p.hp];
  if ((mode === 'L4' || mode === 'L5') && fieldCount < 2) mode = 'L2';
  let second = bossId;
  if (mode !== 'L5') {
    const pairs = (m.gd.bossWeights(false) || []).filter(([id, w]) => id !== bossId && m.gd.boss(id) && w > 0);
    if (pairs.length) {
      const rng = createRng(deriveSeed(m.seed, 'crisis:leader2'));
      let r = rng() * pairs.reduce((s, [, w]) => s + w, 0);
      second = pairs[pairs.length - 1][0];
      for (const [id, w] of pairs) { r -= w; if (r < 0) { second = id; break; } }
    }
  }
  return { mode, shares, second, p };
}

/**
 * A boss field's spawns and routes under the setup: the leader units (tag boss / part) carry their pool (`leaderIdx`);
 * L2 / L3 add the other leader to every field (L3 holds it for the sim's signal, `crisisLeader2`), L4 gives the second
 * field the other leader, L5 gives each field its own pool of the one leader. `buildWave(bossId)` builds a leader wave.
 */
export function crisisLeaderSpawns(setup, fieldIdx, spawns, routes, buildWave) {
  const leaderTag = (s) => s && (s.tag === 'boss' || s.tag === 'part');
  const own = (idx) => spawns.map((s) => (leaderTag(s) ? { ...s, leaderIdx: idx } : s));
  const other = (extra) => {
    const w = buildWave(setup.second);
    const off = routes.length;
    return { spawns: (w.spawns || []).filter(leaderTag).map((s) => ({ ...s, ...extra, leaderIdx: 1, routeIndex: (Number(s.routeIndex) || 0) + off })), routes: [...routes, ...(w.routes || [])], overrides: w.overrides || {} };
  };
  if (setup.mode === 'L2' || setup.mode === 'L3') {
    const o = other(setup.mode === 'L3' ? { crisisLeader2: true } : {});
    return { spawns: [...own(0), ...o.spawns], routes: o.routes, overrides: o.overrides };
  }
  if (setup.mode === 'L4' && fieldIdx === 1) {
    const o = other({});
    return { spawns: [...spawns.filter((s) => !leaderTag(s)), ...o.spawns], routes: o.routes, overrides: o.overrides };
  }
  return { spawns: own(Math.min(1, fieldIdx)), routes };
}

// ---------------------------------------------------------------------------------------------------------------------
// the prep

/** A player's prep opens (PlayerState.startRound): the counts restart, deferred rewards arrive, K2 moves its seal. */
export function crisisRoundStart(ps, r) {
  const m = ps.m, cx = ps.cx;
  if (!m.crisis || !cx) return;
  cx.buys = 0; cx.chessBuys = 0; cx.actions = 0; cx.consumables = 0; cx.refreshes = 0; cx.moved = []; cx.prepLayers = {};
  cx.lock = null;
  cx.boardAtPrep = [...ps.board.values()].filter((p) => p.kind === 'chess').map((p) => p.uid);
  // H3: the promotion rewards of the last round come now, at the tier they had when the elite was made
  const due = cx.deferred.splice(0);
  for (const t of due) ps.pushRewardOffer('merge', { tier: t });
  if (due.length) m.toast(ps, 'info', `授衔延误：发放上回合的 ${due.length} 份晋升奖励`);
  // K2: one ground tile and one high tile sealed this round, shown at once (the round's own pick, every player alike)
  if (cfx(m, 'K2')) {
    const before = cx.blocked;
    for (const k of before) delete ps.tileOverrides[k];
    ps.invalidateDeployMap();
    cx.blocked = sealedTiles(ps, r, before);
    for (const k of cx.blocked) ps.tileOverrides[k] = 'none';
    ps.invalidateDeployMap();
  }
}

/**
 * K2's preset: the round's two sealed board tiles — one melee (ground) and one ranged (high) tile of the stage's own
 * board, the same for every player of the match — drawn from the stage's legal tiles by the match seed and the round,
 * never a tile used two rounds in a row.
 */
function sealedTiles(ps, r, last = []) {
  const map = ps.deployMap();
  const ground = [], high = [];
  for (let row = 9; row <= 12; row++) for (let col = 2; col <= 10; col++) {
    const k = tileKey(row, col), cls = map.get(k);
    if (cls === 'melee') ground.push(k);
    else if (cls === 'ranged') high.push(k);
  }
  const rng = createRng(deriveSeed(ps.m.seed, `crisis:K2:${r}`));
  const pick = (list) => {
    const fresh = list.filter((k) => !last.includes(k));
    const from = fresh.length ? fresh : list;
    return from.length ? from[Math.floor(rng() * from.length)] : null;
  };
  return [pick(ground), pick(high)].filter(Boolean);
}

/** K1 / K4: the deploy cap a player has (PlayerState.deployCap reads it). */
export function crisisDeployCap(ps, cap) {
  const m = ps.m;
  const k1 = cfx(m, 'K1');
  const own = (c) => (k1 ? Math.min(c, k1.cap) : c);
  cap = own(cap);
  const k4 = cfx(m, 'K4');
  if (k4 && m.players) {
    // the team's slots less `cut`, shared out by what the players actually deploy (nobody above their own cap)
    let room = -k4.cut, used = 0;
    for (const p of m.players.values()) {
      if (!p.alive || p.left) continue;
      room += p === ps ? cap : own(p._baseDeployCap());
      if (p !== ps) used += p.deployCount;
    }
    cap = Math.max(0, Math.min(cap, room - used));
  }
  return cap;
}

const isGoldenItem = (ps, it) => !!(it && ps.gd.item(it.id)?.isGolden);
const isElite = (ps, p) => !!(p && p.kind === 'chess' && ps.gd.isGolden(p.id));

/**
 * K3 / J3 / J1 / M2 on the board a move leaves: `next` = Map 'r,c' → piece (chess and tokens) after the move, `moved` =
 * the uid of a board operator that changes its tile (M2), or null. Returns a refusal or null.
 */
export function crisisBoardIssue(ps, next, moved = null) {
  const m = ps.m;
  if (!m.crisis) return null;
  const chess = [...next].filter(([, p]) => p && p.kind === 'chess');
  const k3 = cfx(m, 'K3');
  if (k3) {
    const at = new Set(chess.map(([k]) => k));
    for (const [k] of chess) {
      const [r, c] = parseKey(k);
      const n = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([a, b]) => at.has(tileKey(a, b))).length;
      if (n > k3.max) return fail(ERR.BAD_TILE, `疏散阵型：每名干员相邻的干员最多 ${k3.max} 名`);
    }
  }
  const j3 = cfx(m, 'J3');
  const beforeElites = [...ps.board.values()].filter(p => isElite(ps, p)).length;
  if (j3 && chess.filter(([, p]) => isElite(ps, p)).length > Math.max(j3.cap, beforeElites)) return fail(ERR.BOARD_FULL, `精锐限额：在场精锐干员最多 ${j3.cap} 名`);
  const j1 = cfx(m, 'J1');
  if (j1 && chess.reduce((n, [, p]) => n + (p.items || []).filter((it) => isGoldenItem(ps, it)).length, 0) > j1.cap) {
    return fail(ERR.BAD_TARGET, `军备配给：场上最多携带 ${j1.cap} 件进阶装备`);
  }
  const m2 = cfx(m, 'M2');
  if (m2 && moved != null && m.round >= m2.from && ps.cx && ps.cx.boardAtPrep.includes(moved) && !ps.cx.moved.includes(moved)
    && ps.cx.moved.length >= m2.cap) return fail(ERR.BAD_TARGET, `阵地固守：本休整期最多调整 ${m2.cap} 名原有在场干员`);
  return null;
}

/** M2: a board operator that changed its tile (after a successful move). */
export function crisisMoved(ps, uid) {
  const m2 = cfx(ps.m, 'M2');
  if (m2 && ps.cx && ps.m.round >= m2.from && ps.cx.boardAtPrep.includes(uid) && !ps.cx.moved.includes(uid)) ps.cx.moved.push(uid);
}

/** J3: may a merge put its elite onto the board (else it goes to the hand)? */
export function crisisEliteRoom(ps) {
  const j3 = cfx(ps.m, 'J3');
  if (!j3) return true;
  return [...ps.board.values()].filter((p) => isElite(ps, p)).length < j3.cap;
}

/** H5: one more counted action (buy, sell, a consumable) — a refusal once the prep's quota is used. */
export function crisisAction(ps, take = false) {
  const h5 = cfx(ps.m, 'H5');
  if (!h5 || !ps.cx) return null;
  if (ps.cx.actions >= h5.cap) return fail(ERR.BAD_TARGET, `流通审计：本休整期的购买/出售/消耗品次数已用完（${h5.cap} 次）`);
  if (take) ps.cx.actions++;
  return null;
}

/**
 * g.equip (before anything changes): J6 consumable rations, J1 / J4 advanced equipment on a deployed operator, H5.
 * Returns a refusal or null; `after(ps, rec)` books the counts once the equip went through.
 */
export function crisisEquipIssue(ps, item, target, consume) {
  const m = ps.m;
  if (!m.crisis || !ps.cx) return null;
  const rec = ps.gd.item(item.id);
  if (consume) {
    const j6 = cfx(m, 'J6');
    const cost = rec && rec.isGolden ? 2 : 1;
    if (j6 && ps.cx.consumables + cost > j6.cap) return fail(ERR.BAD_TARGET, `消耗品配给：本休整期最多使用 ${j6.cap} 份消耗装备`);
    const a = crisisAction(ps);
    if (a) return a;
    return null;
  }
  const onBoard = [...ps.board.values()].includes(target);
  if (onBoard && rec && rec.isGolden) {
    const j1 = cfx(m, 'J1');
    if (j1) {
      const n = [...ps.board.values()].reduce((s, p) => s + (p.items || []).filter((it) => isGoldenItem(ps, it)).length, 0);
      if (n + 1 > j1.cap) return fail(ERR.BAD_TARGET, `军备配给：场上最多携带 ${j1.cap} 件进阶装备`);
    }
    const j4 = cfx(m, 'J4');
    if (j4) {
      const same = (p) => [...p.board.values()].reduce((s, c) => s + (c.items || []).filter((it) => it.id === item.id).length, 0);
      if (same(ps) + 1 > j4.each) return fail(ERR.BAD_TARGET, `制式限流：同名进阶装备每名玩家最多携带 ${j4.each} 件`);
      let team = 0;
      for (const p of m.players.values()) if (p.alive && !p.left) team += same(p);
      if (team + 1 > j4.team) return fail(ERR.BAD_TARGET, `制式限流：同名进阶装备全队最多携带 ${j4.team} 件`);
    }
  }
  return null;
}

/** g.equip went through: book a consumable (J6, H5). */
export function crisisEquipped(ps, item, consume) {
  if (!ps.m.crisis || !ps.cx || !consume) return;
  const rec = ps.gd.item(item.id);
  if (cfx(ps.m, 'J6')) ps.cx.consumables += rec && rec.isGolden ? 2 : 1;
  if (cfx(ps.m, 'H5')) ps.cx.actions++;
}

/** G3: an operator's price this round (the 4th purchase on costs `tax` more) — pure, priceOf reads it. */
export function crisisPrice(ps, slot, price) {
  const g3 = cfx(ps.m, 'G3');
  if (!g3 || !ps.cx || !slot || slot.kind !== 'chess' || slot.sold) return price;
  return ps.cx.chessBuys >= g3.free ? price + g3.tax : price;
}

/** g.buy (before paying): H4's sealed slot, H5. */
export function crisisBuyIssue(ps, idx) {
  if (!ps.m.crisis || !ps.cx) return null;
  if (cfx(ps.m, 'H4') && ps.cx.lock === idx) return fail(ERR.BAD_TARGET, '商店封存：本次刷新后最左侧商品不可购买');
  return crisisAction(ps);
}

/** g.buy went through. */
export function crisisBought(ps, slot) {
  if (!ps.m.crisis || !ps.cx) return;
  ps.cx.buys++;
  if (slot && slot.kind === 'chess') ps.cx.chessBuys++;
  if (cfx(ps.m, 'H5')) ps.cx.actions++;
}

/** g.sell (before selling): H5. */
export const crisisSellIssue = (ps) => (ps.m.crisis ? crisisAction(ps) : null);
export function crisisSold(ps) { if (ps.m.crisis && ps.cx && cfx(ps.m, 'H5')) ps.cx.actions++; }

/** g.refresh (before paying): H1 from its round on, free refreshes counted. */
export function crisisRefreshIssue(ps) {
  const h1 = cfx(ps.m, 'H1');
  if (!h1 || !ps.cx || ps.m.round < h1.from) return null;
  return ps.cx.refreshes >= h1.cap ? fail(ERR.BAD_TARGET, `频率限制：本回合主动刷新最多 ${h1.cap} 次`) : null;
}

/** A manual refresh went through: H1 counts it, H4 seals the leftmost operator slot until the next refresh. */
export function crisisRefreshed(ps) {
  if (!ps.m.crisis || !ps.cx) return;
  ps.cx.refreshes++;
  if (cfx(ps.m, 'H4')) ps.cx.lock = ps.shop.slots.findIndex((s) => s && s.kind === 'chess');
}

/** H2: the 调度中心's upgrade costs `tax` more. */
export const crisisLevelTax = (ps) => num(cfx(ps.m, 'H2')?.tax);

/**
 * G4: money that comes in during a prep — anything but the round's income (sales, refunds, bonds, 特质, strategies,
 * equipment) — waits for the next prep: it goes to the pending funds. Returns what is credited now.
 */
export function crisisFunds(ps, v, reason) {
  if (!(v > 0) || !cfx(ps.m, 'G4') || reason === 'income' || ps.m.phase !== PHASE.PREP) return v;
  ps.pendingFunds += v;
  ps.dirty();
  return 0;
}

/** H3: a promotion's reward offer waits for the next round (its tier as of now). True when deferred. */
export function crisisMergeOffer(ps) {
  if (!cfx(ps.m, 'H3') || !ps.cx) return false;
  const ro = ps.gd.rewardOffer();
  ps.cx.deferred.push(Math.min(ps.shop.level + ro.tierOffset, ro.maxTier));
  ps.m.toast(ps, 'info', '授衔延误：晋升奖励将于下一回合发放');
  return true;
}

/** The share of a layer gain I1 / I2 leave (the core bond the player named keeps its full gain under I2). */
function layerShare(ps, bondId) {
  let k = 1;
  const i1 = cfx(ps.m, 'I1');
  if (i1) k *= i1.mul;
  const i2 = cfx(ps.m, 'I2');
  if (i2 && ps.gd.bond(bondId)?.isCore && ps.cx && ps.cx.core && ps.cx.core !== bondId) k *= i2.mul;
  return k;
}

/** A prep-side gain (PlayerState.addLayers): I1 / I2 with the fractions carried per bond, then I4's prep quota. */
export function crisisLayers(ps, bondId, n) {
  const m = ps.m;
  if (!m.crisis || !ps.cx || !(n > 0)) return n;
  const k = layerShare(ps, bondId);
  let gain = n;
  if (k !== 1) {
    const exact = n * k + num(ps.cx.layerCarry[bondId]);
    gain = Math.floor(exact + 1e-9);
    ps.cx.layerCarry[bondId] = exact - gain;
  }
  const i4 = cfx(m, 'I4');
  if (i4 && [PHASE.ROUND_START, PHASE.SP_DRAFT, PHASE.PREP].includes(m.phase)) {
    const used = num(ps.cx.prepLayers[bondId]);
    gain = Math.max(0, Math.min(gain, i4.cap - used));
    ps.cx.prepLayers[bondId] = used + gain;
  }
  return gain;
}

/**
 * SETTLE: a battle's layer gains. The battle scaled them itself (I1 / I2, flags.crisis.layers — its live bonds
 * fought with the scaled count); what is left here is the fraction each bond carries to its next gain.
 */
export function crisisBattleLayers(ps, gains) {
  if (!ps.m.crisis || !ps.cx || !gains || !(cfx(ps.m, 'I1') || cfx(ps.m, 'I2'))) return gains || {};
  const out = {};
  for (const [id, n] of Object.entries(gains)) {
    const exact = num(n) + num(ps.cx.layerCarry[id]);
    out[id] = Math.floor(exact + 1e-9);
    ps.cx.layerCarry[id] = exact - out[id];
  }
  return out;
}

/** The round up to which a player may (re)name its core bond (I2 主次协定 / I3 四方异盟; both read one designation). */
const CORE_BY = 3;
const coreTag = (m) => cfx(m, 'I2') || cfx(m, 'I3');
const coreTaken = (ps, bondId) => !!cfx(ps.m, 'I3') && [...ps.m.players.values()].some((p) => p !== ps && p.alive && !p.left && p.cx && p.cx.core === bondId);

/**
 * `g.crisisCore { bondId }` — the player's core bond: I2's main core (its layers are not cut) and I3's registered core
 * (the only core bond reaching its upper member tiers; four different ones in the team). Open until the end of round
 * CORE_BY, then fixed (an unnamed one is named for the player: the core bond with the most layers no teammate holds).
 */
export function crisisSetCore(ps, bondId) {
  if (!coreTag(ps.m) || !ps.cx) return fail(ERR.WRONG_PHASE, 'no core designation');
  if (ps.m.round > CORE_BY) return fail(ERR.WRONG_PHASE, '核心盟约已锁定');
  const b = ps.gd.bond(bondId);
  if (!b || !b.isCore) return fail(ERR.BAD_TARGET, '只能指定核心盟约');
  if (coreTaken(ps, bondId)) return fail(ERR.BAD_TARGET, '四方异盟：该核心盟约已被队友登记');
  ps.cx.core = bondId;
  ps.recompute();
  return { ok: true };
}

/** End of a round's settle: an unnamed core is fixed at the end of round CORE_BY. */
export function crisisRoundEnd(ps, r) {
  if (!coreTag(ps.m) || !ps.cx || ps.cx.core || r !== CORE_BY) return;
  let best = null, bestN = -1;
  for (const id of ps.gd.bondIds || []) {
    if (!ps.gd.bond(id)?.isCore || coreTaken(ps, id)) continue;
    const n = num(ps.layers[id]) + num(ps.bonds[id]?.count) * 0.001;
    if (n > bestN) { best = id; bestN = n; }
  }
  if (best) { ps.cx.core = best; ps.m.toast(ps, 'info', `核心盟约定为【${ps.gd.bond(best).name}】`); ps.recompute(); }
}

/**
 * I3 on the computed bond states (PlayerState.recompute): a core bond other than the player's registered one stays at
 * its base tier (active, layers working); `battle` = the battle input's snapshot, whose member count stops below the
 * second threshold so no upper-tier effect of the sim fires either.
 */
export function crisisBonds(ps, bonds, { battle = false } = {}) {
  if (!cfx(ps.m, 'I3') || !bonds) return bonds;
  for (const [id, b] of Object.entries(bonds)) {
    const rec = ps.gd.bond(id);
    if (!b || !rec || !rec.isCore || id === (ps.cx && ps.cx.core)) continue;
    const th = Array.isArray(rec.thresholds) ? rec.thresholds : [];
    if (battle && th.length > 1 && b.count >= th[1]) b.count = th[1] - 1;
    if (b.tier > 1) { b.tier = 1; if (!battle) b.cxCapped = true; }
  }
  return bonds;
}

// ---------------------------------------------------------------------------------------------------------------------
// 联防 (M3 / M4) and 互援试炼 (M5)

/** M4: the perfect players allowed to help this round (none who helped the round before); M3's helper cap (or null). */
export function crisisUnite(m, perfects) {
  const m4 = cfx(m, 'M4');
  const last = m._cxHelped && m._cxHelped.round === m.round - 1 ? m._cxHelped.ids : [];
  return { perfects: m4 ? perfects.filter((p) => !last.includes(p.playerId)) : perfects, max: cfx(m, 'M3') ? cfx(m, 'M3').helpers : null };
}
export function crisisHelpers(m, helpers) { if (m.crisis) m._cxHelped = { round: m.round, ids: helpers.map((p) => p.playerId) }; }

const TRIAL_HEAVY = 'enemy_1402_tgshd_2';
const TRIAL_CASTER = 'enemy_1275_dwlock_2';

/**
 * M5: the round's forced support battles after its combat and 联防 — the alive players paired off (by seat), each pair
 * on one field, each player bringing one heavy elite and one caster elite of the round's scaling; `limit` in field
 * seconds. A 联防 plan (unite.js shape, `crisisTrial`) or null (not this round, or fewer than two players).
 */
export function crisisTrialPlan(m) {
  const m5 = cfx(m, 'M5');
  if (!m5 || !m5.rounds.includes(m.round)) return null;
  const alive = m.alivePlayers().slice().sort((a, b) => a.seat - b.seat);
  if (alive.length < 2) return null;
  const sc = m.gd.enemyScale(m.round);
  const groups = [];
  for (let i = 0; i + 1 < alive.length; i += 2) {
    const pair = alive.slice(i, i + 2);
    const leaked = [];
    for (const ps of pair) for (const key of [TRIAL_HEAVY, TRIAL_CASTER]) {
      if (m.gd.enemy(key)) leaked.push({ enemyKey: key, mods: { hpMul: sc.hpMul, atkMul: sc.atkMul, speedMul: sc.speedMul }, lpr: 1, sourcePlayerId: ps.playerId, tag: null, bounty: null });
    }
    groups.push({ fieldId: `cx${groups.length + 1}`, helpers: pair, leakers: pair, leaked });
  }
  const helpers = groups.flatMap((g) => g.helpers);
  return { helpers, leakers: helpers, leaked: groups.flatMap((g) => g.leaked), notReentered: new Map(), groups, crisisTrial: true, limit: m5.dur * m.gd.combatTimeScale };
}

/** m.private `crisis`: what the shop / board / bond UI shows of the contract. */
export function crisisPrivate(ps) {
  const m = ps.m;
  if (!m.crisis || !ps.cx) return null;
  const fx = m.crisis.fx, cx = ps.cx;
  const v = { mode: m.crisis.mode, tags: m.crisis.tags, total: m.crisis.total, ...o3Meta(m) };
  if (fx.H4 && cx.lock != null && cx.lock >= 0) v.lockedSlot = cx.lock;
  if (fx.H1 && m.round >= fx.H1.from) v.refreshLeft = Math.max(0, fx.H1.cap - cx.refreshes);
  if (fx.H5) v.actionsLeft = Math.max(0, fx.H5.cap - cx.actions);
  if (fx.J6) v.consumablesLeft = Math.max(0, fx.J6.cap - cx.consumables);
  if (fx.M2 && m.round >= fx.M2.from) v.movesLeft = Math.max(0, fx.M2.cap - cx.moved.length);
  if (fx.I2 || fx.I3) { v.core = cx.core; v.coreBy = CORE_BY; v.coreMode = fx.I3 ? (fx.I2 ? 'both' : 'register') : 'main'; }
  if (fx.K2) v.sealed = cx.blocked.slice();
  if (fx.G4) v.frozenFunds = true;
  if (fx.H2) v.levelTax = fx.H2.tax;
  if (fx.G3) v.chessBuys = cx.chessBuys;
  if (fx.H3 && cx.deferred.length) v.deferredOffers = cx.deferred.length;
  return v;
}

// ---------------------------------------------------------------------------------------------------------------------
// the battles

/**
 * Spawn list edits of a field (before the onBattleStart handlers): N2 squeezes the timing of rounds 4–13, A3 adds the
 * third echelon of rounds 5–13 (the round's elite, on the first route — the list the preview shows), held by the sim
 * until its time.
 */
export function crisisSpawns(m, spawns, { kind = 'normal', wave = null, players = 1 } = {}) {
  if (!m.crisis || !Array.isArray(spawns)) return spawns;
  const n2 = cfx(m, 'N2');
  let out = spawns;
  if (n2 && kind === 'normal' && inRounds(n2.rounds, m.round)) {
    const k = 1 - n2.cut;
    out = out.map((s) => ({ ...s, time: num(s.time) * k, interval: num(s.interval) * k }));
  }
  const a3 = cfx(m, 'A3');
  if (a3 && kind === 'normal' && inRounds(a3.rounds, m.round)) {
    // the round's elite on the route its own actions take (a flyer keeps a flyer's route), with the round's scaling
    const want = wave && wave.pick && wave.pick.elite;
    const host = out.find((s) => s.enemyKey === want) || out.find((s) => m.gd.enemy(s.enemyKey)?.rank === 'ELITE');
    if (host) {
      const mods = { ...(host.mods || {}) };
      delete mods.bountyCoins; delete mods.bountyId;
      out = [...out, { time: num(a3.at) * m.gd.combatTimeScale, enemyKey: host.enemyKey, routeIndex: host.routeIndex ?? 0, ...(host.route ? { route: host.route } : {}),
        count: Math.max(1, a3.perField * players), interval: 1, mods, crisisReserve: true }];
    }
  }
  return out;
}

/**
 * The spec's `flags.crisis` of a field (kind 'normal' | 'unite' | 'boss' | 'hidden'; `fieldPlayers` = its players'
 * PlayerStates — J2 picks their items).
 */
export function crisisFlags(m, flags, { kind = 'normal', fieldPlayers = [] } = {}) {
  if (!m.crisis) return flags;
  const fx = m.crisis.fx, r = m.round;
  const c = { ts: m.gd.combatTimeScale, round: r };
  const enemy = {};
  if (fx.A1) enemy.hp = fx.A1.hp;
  if (fx.B1) enemy.atk = fx.B1.atk;
  if (fx.C1) { enemy.def = fx.C1.def; enemy.res = fx.C1.res; }
  if (fx.N1) enemy.move = fx.N1.move;
  if (fx.B2) { enemy.rangedRange = fx.B2.range; enemy.rangedBat = fx.B2.interval; }
  if (fx.L1) enemy.leaderAspd = fx.L1.aspd;
  if (Object.keys(enemy).length) c.enemy = enemy;
  if (fx.D1 || fx.E1) c.ally = { atk: num(fx.D1?.atk), hp: num(fx.E1?.hp) };
  if (fx.F1) c.spCost = fx.F1.sp;
  if (fx.F2) c.spCut = fx.F2.cut;
  if (fx.F3) c.silence = fx.F3.dur;
  if (fx.C2) c.shell = { period: fx.C2.period, cut: fx.C2.cut };
  if (fx.D2) c.fatigue = { from: fx.D2.from, cut: fx.D2.cut, reset: fx.D2.reset };
  if (fx.D3) c.zones = { period: fx.D3.period, cut: fx.D3.cut };
  if (fx.D4) c.decay = fx.D4.keep;
  if (fx.E2) c.healCut = { start: fx.E2.start, period: fx.E2.period, dur: fx.E2.dur, cut: fx.E2.cut };
  if (fx.E3) c.revive = fx.E3.min;
  if (fx.J5) c.victoria = { normal: fx.J5.normal, golden: fx.J5.golden };
  // I1 / I2: every layer the battle gains (its live bonds and the result), per player: the named main core keeps all
  if (fx.I1 || fx.I2) {
    const core = {};
    for (const ps of m.players.values()) if (ps.cx && ps.cx.core) core[ps.playerId] = ps.cx.core;
    c.layers = { mul: num(fx.I1?.mul, 1), coreMul: num(fx.I2?.mul, 1), core, cores: fx.I2 ? (m.gd.bondIds || []).filter((id) => m.gd.bond(id)?.isCore) : [] };
  }
  if (kind === 'normal') {
    if (fx.A2 && inRounds(fx.A2.rounds, r)) c.echo = { n: fx.A2.perField, delay: fx.A2.delay, hp: fx.A2.hp };
    if (fx.A3 && inRounds(fx.A3.rounds, r)) c.reserve = { at: fx.A3.at };
    if (fx.B3) c.impact = { n: fx.B3.perField, mul: fx.B3.mul, stun: fx.B3.stun };
  }
  // 领袖组 in the Final Assault (bossRounds sets m._cxLeaders): the mechanics that live on the field
  if ((kind === 'boss') && m._cxLeaders) {
    const L = m._cxLeaders;
    if (L.mode === 'L3') c.leaders = { mode: 'L3', at: L.p.at, below: L.p.below };
    else if (L.mode === 'L4') c.leaders = { mode: 'L4', gap: L.p.gap, cut: L.p.cut, atk: L.p.atk };
    else if (L.mode === 'L5') c.leaders = { mode: 'L5', swap: L.p.swap };
  }
  if (fx.J2 && r >= fx.J2.from) {
    const list = [];
    for (const ps of fieldPlayers) list.push(...topItems(ps, fx.J2.n));
    if (list.length) c.itemsOff = { dur: fx.J2.dur, list };
  }
  return { ...flags, crisis: c };
}

/** J2: the `n` equipped items of the highest tier on a player's deployed operators ([uid, itemId]; ties: board order). */
function topItems(ps, n) {
  const all = [];
  let i = 0;
  for (const p of ps.board.values()) {
    if (p.kind !== 'chess') continue;
    for (const it of p.items || []) {
      const rec = ps.gd.item(it.id);
      all.push({ uid: p.uid, id: it.id, tier: num(rec?.tier) * 2 + (rec?.isGolden ? 1 : 0), i: i++ });
    }
  }
  all.sort((a, b) => b.tier - a.tier || a.i - b.i);
  return all.slice(0, n).map((x) => [x.uid, x.id]);
}
