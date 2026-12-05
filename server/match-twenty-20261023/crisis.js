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
//   I1 / I2 / I4 层数 crisisLayers (prep) / crisisBattleLayers (SETTLE)       K2 固定封锁  crisisRoundStart
//   A3 / N2 波次      crisisSpawns                               O2 / O3 / M3 / M4 / M5  the boss round and 联防 (Match)
//   下半 波次 P1 Ⅱ Q4 Ⅱ Q7 Ⅱ Q8 Ⅱ Q9 Ⅱ T4 U1  crisisSpawns          S3 护卫合流  crisisLeaderSpawns
// Every count resets when its player's prep opens (crisisRoundStart). Bots play under the same refusals.
//
// 下半「重燃作战」(rules rn1): the season's leaders are fixed (crisisSeasonSetup, crisisLeaderSetup: shared/crisis.js
// CRISIS_SEASON); H2's first upgrade is free (crisisLevelled), G4 lets the Final Assault's prep money through, K2 seals
// its two tiles for the whole match, K3 and E3 became battle tags, M4 lets a helper help again (its next battle opens
// weaker: flags `tired`).

import { ERR, PHASE } from '../../shared/constants.js';
import { crisisRules, inRounds, CRISIS_ROUTES, CRISIS_SEASON, CRISIS_RULES, crisisRulesOf } from '../../shared/crisis.js';
import { isArcMatch, arcSeed, arcSeasonSetup, arcRoundStart, arcSeals, arcPrice, arcLiterals, arcSpawns, arcFlags } from './crisisArc.js';
import { fail } from './player/common.js';
import { tileKey } from './board.js';
import { createRng, deriveSeed } from '../sim/rng.js';
import { isFlyKey } from './waves.js';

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

/**
 * Match constructor, right after the per-match setup (setupMatchWaves): the season's fixed leaders — the Final
 * Assault's and the Hidden Core's — replace the drawn ones (a leader missing from the data keeps the draw).
 */
export function crisisSeasonSetup(m) {
  if (!m.crisis) return;
  // 弧光作战 (crisisArc.js): its own map, schedule and leaders
  if (isArcMatch(m)) return arcSeasonSetup(m);
  if (m.gd.boss(CRISIS_SEASON.leader)) m.bossId = CRISIS_SEASON.leader;
  if (m.hiddenBossId && m.gd.boss(CRISIS_SEASON.hidden)) m.hiddenBossId = CRISIS_SEASON.hidden;
}

/** Match constructor, once the players exist: each one's effects column lists the tags (no battle part). */
export function crisisPlayers(m) {
  if (!m.crisis) return;
  for (const ps of m.players.values()) {
    ps.cx = { buys: 0, chessBuys: 0, actions: 0, consumables: 0, refreshes: 0, moved: [], prepLayers: {}, layerCarry: {}, deferred: [], lock: null, blocked: [], core: null, levelUps: 0 };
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
  // the season's second leader (L5 meets the match's leader twice); a weighted draw only without it in the data
  if (mode !== 'L5' && CRISIS_SEASON.second !== bossId && m.gd.boss(CRISIS_SEASON.second)) second = CRISIS_SEASON.second;
  else if (mode !== 'L5') {
    const pairs = (m.gd.bossWeights(false) || []).filter(([id, w]) => id !== bossId && m.gd.boss(id) && w > 0);
    if (pairs.length) {
      const rng = createRng(deriveSeed(m.seed, 'crisis:leader2'));
      let r = rng() * pairs.reduce((s, [, w]) => s + w, 0);
      second = pairs[pairs.length - 1][0];
      for (const [id, w] of pairs) { r -= w; if (r < 0) { second = id; break; } }
    }
  }
  // S3 护卫合流: the second leader's escorts come along (not with L5: one leader twice)
  const escorts = mode !== 'L5' && fx.S3 ? num(fx.S3.share) : 0;
  return { mode, shares, second, p, escorts };
}

/**
 * A boss field's spawns and routes under the setup: the leader units (tag boss / part) carry their pool (`leaderIdx`);
 * L2 / L3 add the other leader to every field (L3 holds it for the sim's signal, `crisisLeader2`), L4 gives the second
 * field the other leader, L5 gives each field its own pool of the one leader. `buildWave(bossId)` builds a leader wave.
 * S3 护卫合流 (`setup.escorts`): the other leader's escorts join it — that share of each of its level's batches (rounded
 * down, at least one), on the level's own times and entrances; with L3 they wait for its arrival too (`crisisAfter`:
 * their time from it).
 */
export function crisisLeaderSpawns(setup, fieldIdx, spawns, routes, buildWave) {
  const leaderTag = (s) => s && (s.tag === 'boss' || s.tag === 'part');
  const own = (idx) => spawns.map((s) => (leaderTag(s) ? { ...s, leaderIdx: idx } : s));
  const other = (extra) => {
    const w = buildWave(setup.second);
    const off = routes.length;
    const lead = (w.spawns || []).filter(leaderTag).map((s) => ({ ...s, ...extra, leaderIdx: 1, routeIndex: (Number(s.routeIndex) || 0) + off }));
    const esc = setup.escorts > 0 ? (w.spawns || []).filter((s) => !leaderTag(s)).map((s) => ({ ...s, mods: s.mods ? { ...s.mods } : undefined,
      count: Math.max(1, Math.floor(num(s.count, 1) * setup.escorts + 1e-9)), routeIndex: (Number(s.routeIndex) || 0) + off,
      ...(setup.mode === 'L3' ? { crisisLeader2: true, crisisAfter: num(s.time) } : {}) })) : [];
    return { spawns: [...lead, ...esc], routes: [...routes, ...(w.routes || [])], overrides: w.overrides || {} };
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
  // K2 固定封锁: one ground tile and one high tile sealed from the first prep to the end, every player alike (drawn
  // once, before anybody deploys — nothing is ever moved off them)
  if (cfx(m, 'K2') && !cx.sealDrawn) {
    cx.sealDrawn = true;
    cx.blocked = sealedTiles(ps, 1);
    for (const k of cx.blocked) ps.tileOverrides[k] = 'none';
    ps.invalidateDeployMap();
  }
  arcRoundStart(ps);
}

/**
 * K2's preset: the two sealed board tiles — one melee (ground) and one ranged (high) tile of the stage's own board,
 * the same for every player of the match — drawn from the stage's legal tiles by the match seed.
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
    // the team's own slots less `cut` (K1 does not take its share first: a player's cap is the smaller of the two),
    // shared out by what the players actually deploy (nobody above their own cap)
    let room = -k4.cut, used = 0;
    for (const p of m.players.values()) {
      if (!p.alive || p.left) continue;
      room += p._baseDeployCap();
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
  price = arcPrice(ps, slot, price);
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

/** H2: the 调度中心's upgrade costs `tax` more — from the player's (free + 1)-th upgrade on. */
export function crisisLevelTax(ps) {
  const h2 = cfx(ps.m, 'H2');
  if (!h2) return 0;
  return ps.cx && num(ps.cx.levelUps) < num(h2.free) ? 0 : num(h2.tax);
}
/** A paid upgrade went through (H2 counts them). */
export function crisisLevelled(ps) { if (ps.m.crisis && ps.cx) ps.cx.levelUps = num(ps.cx.levelUps) + 1; }

/**
 * G4: money that comes in during a prep — anything but the round's income (sales, refunds, bonds, 特质, strategies,
 * equipment) — waits for the next prep: it goes to the pending funds. Returns what is credited now.
 */
export function crisisFunds(ps, v, reason) {
  const g4 = cfx(ps.m, 'G4');
  // the preps up to round `until` only: money of the Final Assault's prep would wait for a prep that may never come
  if (!(v > 0) || !g4 || reason === 'income' || ps.m.phase !== PHASE.PREP || ps.m.round > num(g4.until, Infinity)) return v;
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

/** The perfect players allowed to help this round (all of them: M4 lets a helper help again since 下半); M3's helper cap. */
export function crisisUnite(m, perfects) {
  return { perfects, max: cfx(m, 'M3') ? cfx(m, 'M3').helpers : null };
}
/**
 * The round's helpers. M4 轮值支援: one who also helped the round before is tired — the player's next normal battle
 * opens weaker (crisisFlags `tired`; once, however many rounds in a row).
 */
export function crisisHelpers(m, helpers) {
  if (!m.crisis) return;
  const last = m._cxHelped && m._cxHelped.round === m.round - 1 ? m._cxHelped.ids : [];
  const ids = helpers.map((p) => p.playerId);
  if (cfx(m, 'M4')) m._cxTired = { round: m.round + 1, ids: ids.filter((id) => last.includes(id)) };
  m._cxHelped = { round: m.round, ids };
}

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
  // the rules and the 开局种子 (the HUD's seed chip: js/ui/crisisTags.js CrisisShopLine)
  const v = { rules: crisisRulesOf(m.crisis), mode: m.crisis.mode, tags: m.crisis.tags, total: m.crisis.total, seed: isArcMatch(m) ? arcSeed(m) : m.seed,
    ...(isArcMatch(m) ? { season: 'arc' } : {}), ...o3Meta(m) };
  if (fx.H4 && cx.lock != null && cx.lock >= 0) v.lockedSlot = cx.lock;
  if (fx.H1 && m.round >= fx.H1.from) v.refreshLeft = Math.max(0, fx.H1.cap - cx.refreshes);
  if (fx.H5) v.actionsLeft = Math.max(0, fx.H5.cap - cx.actions);
  if (fx.J6) v.consumablesLeft = Math.max(0, fx.J6.cap - cx.consumables);
  if (fx.M2 && m.round >= fx.M2.from) v.movesLeft = Math.max(0, fx.M2.cap - cx.moved.length);
  if (fx.I2 || fx.I3) { v.core = cx.core; v.coreBy = CORE_BY; v.coreMode = fx.I3 ? (fx.I2 ? 'both' : 'register') : 'main'; }
  if (fx.K2 || arcSeals(m)) v.sealed = cx.blocked.slice();
  if (fx.G4) v.frozenFunds = true;
  if (fx.H2) v.levelTax = fx.H2.tax;
  if (fx.G3) v.chessBuys = cx.chessBuys;
  if (fx.H3 && cx.deferred.length) v.deferredOffers = cx.deferred.length;
  if (fx.U1 && inRounds(fx.U1.rounds, m.round)) { const who = crisisPressure(m); v.pressure = { round: m.round, playerId: who, me: who === ps.playerId }; }
  if (fx.R4 && inRounds(fx.R4.rounds, m.round)) v.bounty = { round: m.round, key: crisisBountyKey(m, ps) };
  return v;
}

// ---------------------------------------------------------------------------------------------------------------------
// the battles

/**
 * Spawn list edits of a field (before the onBattleStart handlers): N2 squeezes the timing of rounds 4–13, A3 adds the
 * third echelon of rounds 5–13 (the round's elite, on the first route — the list the preview shows), held by the sim
 * until its time. 下半: T4 gathers the end of a SPECIAL entry (after N2), Q4 Ⅱ / Q8 Ⅱ / Q9 Ⅱ regroup their targets, Q7 Ⅱ
 * and U1 bring extra enemies (no reward); in the Final Assault P1 Ⅱ adds 冰爆源石虫. `ps` = the field's player (normal).
 */
export function crisisSpawns(m, spawns, { kind = 'normal', wave = null, players = 1, ps = null, noMark = false } = {}) {
  if (!m.crisis || !Array.isArray(spawns)) return spawns;
  const n2 = cfx(m, 'N2');
  let out = isArcMatch(m) ? arcLiterals(m, spawns, wave) : spawns;
  if (kind === 'boss') return bossSpawns(m, out);
  if (n2 && kind === 'normal' && inRounds(n2.rounds, m.round)) {
    const k = 1 - n2.cut;
    out = out.map((s) => ({ ...s, time: num(s.time) * k, interval: num(s.interval) * k }));
  }
  const pick = wave && wave.pick;
  const t4 = cfx(m, 'T4');
  if (t4 && kind === 'normal' && pick && pick.type === 'SPECIAL' && inRounds(t4.rounds, m.round)) out = gather(m, out, pick, t4, ps);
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
  if (kind !== 'normal') return out;
  const own = (s) => !s.bounty && !s.crisisReserve;
  // R4 破阵悬赏 (last: the list as it will spawn)
  const r4 = cfx(m, 'R4');
  const mark = r4 && ps && !noMark && inRounds(r4.rounds, m.round);
  // Q4 Ⅱ 方阵重整: a phalanx batch comes out at half its spacing (the same count)
  const q4 = cfx(m, 'Q4');
  if (q4 && q4.squad) out = out.map((s) => (PHALANX.includes(s.enemyKey) && own(s) && num(s.interval) > 0 ? { ...s, interval: num(s.interval) * (1 - q4.squad) } : s));
  // Q8 Ⅱ 伙友护影: in the 影刃 entry's rounds its elite-slot 卫队 come with the blades — the same entrance, time and spacing
  const q8 = cfx(m, 'Q8');
  if (q8 && q8.together && pick && pick.key === BLADE && pick.elite === HOLY) {
    const blades = out.filter((s) => s.enemyKey === BLADE && own(s)).sort((a, b) => num(a.time) - num(b.time));
    let k = 0;
    if (blades.length) {
      out = out.map((s) => {
        if (s.enemyKey !== HOLY || !own(s)) return s;
        const b = blades[k++ % blades.length];
        const o = { ...s, time: num(b.time), interval: num(b.interval), routeIndex: b.routeIndex ?? 0 };
        if (b.route) o.route = b.route; else delete o.route;
        return o;
      });
    }
  }
  // Q9 Ⅱ 穿刺突进: lancers in pairs — a batch splits in two that come out side by side (the same count)
  const q9 = cfx(m, 'Q9');
  if (q9 && q9.pairs) {
    out = out.flatMap((s) => {
      const n = Math.trunc(num(s.count, 1));
      if (s.enemyKey !== LANCER || !own(s) || n < 2) return [s];
      const a = Math.ceil(n / 2), iv = num(s.interval) * 2;
      return [{ ...s, count: a, interval: a > 1 ? iv : 0 }, { ...s, count: n - a, interval: n - a > 1 ? iv : 0 }];
    });
  }
  // Q7 Ⅱ 潮涌术阵: the 领潮员 entry's rounds get `extra` more at `at` s from its entrance
  const q7 = cfx(m, 'Q7');
  if (q7 && q7.extra && pick && pick.key === TIDE_LEAD) {
    const host = out.find((s) => s.enemyKey === TIDE_LEAD && own(s));
    if (host) out = [...out, added(m, host, TIDE_LEAD, q7.extra, q7.at)];
  }
  // U1 分线承压: the round's pressured player gets `n` of the round's elite at `at` s (its entrance, its route)
  const u1 = cfx(m, 'U1');
  if (u1 && ps && crisisPressure(m) === ps.playerId) {
    const want = pick && pick.elite;
    const host = out.find((s) => s.enemyKey === want && own(s)) || out.find((s) => own(s) && m.gd.enemy(s.enemyKey)?.rank === 'ELITE');
    if (host) out = [...out, added(m, host, host.enemyKey, u1.n, u1.at)];
  }
  if (mark) out = markBounty(m, out, ps);
  if (isArcMatch(m)) out = arcSpawns(m, out, { wave, ps });
  return out;
}

/** R4: the field's natural elites of a spawn list (rank ELITE, none a tag or a 悬赏 brought), unit by unit, in spawn order. */
function eliteUnits(m, list) {
  const units = [];
  list.forEach((s, i) => {
    if (s.bounty || s.crisisReserve || s.tag || (s.mods && (s.mods.crisisNoReward || s.mods.bountyId != null || s.mods.bountyCoins != null))) return;
    if (m.gd.enemy(s.enemyKey)?.rank !== 'ELITE') return;
    const n = Math.max(1, Math.trunc(num(s.count, 1)));
    for (let j = 0; j < n; j++) units.push({ i, j, t: num(s.time) + j * num(s.interval), key: s.enemyKey });
  });
  return units.sort((a, b) => a.t - b.t || a.i - b.i || a.j - b.j);
}

/**
 * R4: the elite marked in `ps`'s field this round — { key, nth } (the nth unit of that key, in spawn order) or null —
 * drawn by the seed (RN-E12:round:field) from the round's own list once, at the prep's start: what the prep shows is what
 * the battle marks, whatever 悬赏 the player takes meanwhile (withBounties re-times units, never adds natural ones).
 */
function bountyPick(m, ps) {
  if (!m.wave || !Array.isArray(m.wave.spawns)) return null;
  const st = m._cxBountyKey && m._cxBountyKey.round === m.round ? m._cxBountyKey : (m._cxBountyKey = { round: m.round, by: {} });
  if (!Object.hasOwn(st.by, ps.playerId)) {
    st.by[ps.playerId] = null;
    const base = crisisSpawns(m, m.wave.spawns.map((s) => ({ ...s, ownerPlayerId: ps.playerId })), { kind: 'normal', wave: m.wave, players: 1, ps, noMark: true });
    const units = eliteUnits(m, base);
    if (units.length) {
      const rng = createRng(deriveSeed(m.seed, `RN-E12:${m.round}:${ps.seat}`));
      const u = units[Math.floor(rng() * units.length)];
      st.by[ps.playerId] = { key: u.key, nth: units.filter((x) => x.key === u.key).indexOf(u) };
    }
  }
  return st.by[ps.playerId];
}

/** R4 破阵悬赏: the picked elite cut out of its batch as a unit of its own, `mods.crisisBounty` (the sim: HP in A1's bucket, the reward of its first knock-out). No elite: no mark. */
function markBounty(m, list, ps) {
  const pick = bountyPick(m, ps);
  if (!pick) return list;
  const same = eliteUnits(m, list).filter((x) => x.key === pick.key);
  if (!same.length) return list;
  const u = same[Math.min(pick.nth, same.length - 1)];
  const out = [];
  list.forEach((s, i) => {
    if (i !== u.i) { out.push(s); return; }
    const n = Math.max(1, Math.trunc(num(s.count, 1))), iv = num(s.interval), t = num(s.time);
    if (u.j > 0) out.push({ ...s, count: u.j });
    out.push({ ...s, time: t + u.j * iv, count: 1, interval: 0, mods: { ...(s.mods || {}), crisisBounty: true } });
    if (n - u.j - 1 > 0) out.push({ ...s, time: t + (u.j + 1) * iv, count: n - u.j - 1 });
  });
  return out;
}

/** R4: the key of the elite marked in `ps`'s field this round (the prep's notice), or null. */
export function crisisBountyKey(m, ps) {
  const r4 = cfx(m, 'R4');
  if (!r4 || !inRounds(r4.rounds, m.round)) return null;
  const pick = bountyPick(m, ps);
  return pick ? pick.key : null;
}

/** U4 援护回响 (settle): a 联防 nobody got through — its helpers' and leakers' next normal battle has the reward (crisisFlags). */
export function crisisUniteClean(m, plan, survivors) {
  if (!m.crisis || !cfx(m, 'U4') || !plan || !survivors) return;
  // per 联防 field (unite.js uniteGroups): a field nobody got through rewards its own helpers and leakers
  const groups = Array.isArray(plan.groups) && plan.groups.length ? plan.groups : [plan];
  const helpers = [], helped = [];
  for (const g of groups) {
    if (!Array.isArray(g.leakers) || !g.leakers.length) continue;
    if (g.leakers.some((p) => (survivors.get(p.playerId) || 0) > 0)) continue;
    for (const p of g.helpers || []) helpers.push(p.playerId);
    for (const p of g.leakers) helped.push(p.playerId);
  }
  m._cxEcho = helpers.length || helped.length ? { round: m.round + 1, helpers, helped } : null;
}

/** A spawn a tag brings in: `n` × `key` at `at` real s on `host`'s entrance and route, the round's scaling, no reward. */
function added(m, host, key, n, at) {
  const mods = { ...(host.mods || {}), crisisNoReward: true };
  delete mods.bountyCoins; delete mods.bountyId;
  const o = { time: num(at) * m.gd.combatTimeScale, enemyKey: key, routeIndex: host.routeIndex ?? 0, count: Math.max(1, Math.trunc(num(n, 1))), interval: 1, mods };
  if (host.route) o.route = host.route;
  if (host.ownerPlayerId != null) o.ownerPlayerId = host.ownerPlayerId;
  return o;
}

/**
 * T4 重燃梯队: the last `share` (rounded up) of the round's SPECIAL entry's enemies come together at `at` s from two of
 * the entry's entrances (drawn by the seed: RN-M05:round:field), half each; tier Ⅱ adds `extra` of the round's elite
 * there (its own entrance when it moves otherwise — flying / ground — than the entry; no reward).
 */
function gather(m, list, pick, t4, ps) {
  const mine = (s) => s.enemyKey === pick.key && !s.bounty && !s.crisisReserve;
  const units = [];
  list.forEach((s, i) => {
    if (!mine(s)) return;
    const n = Math.max(1, Math.trunc(num(s.count, 1)));
    for (let j = 0; j < n; j++) units.push({ i, j, t: num(s.time) + j * num(s.interval) });
  });
  if (!units.length) return list;
  units.sort((a, b) => a.t - b.t || a.i - b.i || a.j - b.j);
  const move = Math.min(units.length, Math.ceil(units.length * num(t4.share) - 1e-9));
  const cut = new Map();
  for (const u of units.slice(units.length - move)) cut.set(u.i, (cut.get(u.i) || 0) + 1);
  // the entry's entrances: its batches' routes
  const ents = [];
  for (const s of list) if (mine(s) && !ents.some((e) => e.routeIndex === (s.routeIndex ?? 0) && e.route === (s.route ?? null))) ents.push({ routeIndex: s.routeIndex ?? 0, route: s.route ?? null, host: s });
  const rng = createRng(deriveSeed(m.seed, `RN-M05:${m.round}:${ps ? ps.seat : 0}`));
  const a = ents.splice(Math.floor(rng() * ents.length), 1)[0];
  const b = ents.length ? ents[Math.floor(rng() * ents.length)] : a;
  const out = [];
  list.forEach((s, i) => {
    const k = cut.get(i) || 0, n = Math.max(1, Math.trunc(num(s.count, 1)));
    if (!k) out.push(s);
    else if (n > k) out.push({ ...s, count: n - k });
  });
  const at = num(t4.at) * m.gd.combatTimeScale;
  const there = (e, n) => {
    const o = { ...e.host, time: at, count: n, interval: GATHER_GAP, routeIndex: e.routeIndex };
    if (e.route) o.route = e.route; else delete o.route;
    return o;
  };
  const half = Math.ceil(move / 2);
  if (half > 0) out.push(there(a, half));
  if (move > half) out.push(there(b, move - half));
  const extra = Math.trunc(num(t4.extra));
  if (extra > 0 && pick.elite && m.gd.enemy(pick.elite)) {
    const eh = list.find((s) => s.enemyKey === pick.elite && !s.bounty && !s.crisisReserve) || null;
    const same = isFlyKey(m.gd, pick.elite) === isFlyKey(m.gd, pick.key);
    const n1 = Math.ceil(extra / 2);
    for (const [e, n] of [[a, n1], [b, extra - n1]]) {
      if (!(n > 0)) continue;
      const spot = same ? e : eh;
      if (!spot) continue;
      const host = { ...(eh || e.host), routeIndex: spot.routeIndex ?? 0 };
      if (spot.route) host.route = spot.route; else delete host.route;
      out.push(added(m, host, pick.elite, n, t4.at));
    }
  }
  return out;
}

/** The Final Assault's spawn edits: P1 Ⅱ 冰晶殉爆 — every 冰爆源石虫 batch `add` more over the same window. */
function bossSpawns(m, list) {
  const p1 = cfx(m, 'P1');
  if (!p1 || !(num(p1.add) > 0)) return list;
  return list.map((s) => {
    if (s.enemyKey !== ICE_SLIME || s.tag) return s;
    const n = Math.max(1, Math.trunc(num(s.count, 1))), k = n + Math.trunc(p1.add);
    return { ...s, count: k, interval: (n * num(s.interval)) / k };
  });
}

/**
 * U1 分线承压: the round's pressured player (rounds `rounds`, the seed's RN-C01:round draw among the alive players) —
 * never the same one two rounds running, at most `each` rounds a player; null when none may. Drawn once per round, at
 * its first ask (the prep: crisisPrivate), so it is public from the prep's start.
 */
export function crisisPressure(m) {
  const u1 = cfx(m, 'U1'), r = m.round;
  if (!u1 || !inRounds(u1.rounds, r)) return null;
  const st = m._cxPressure || (m._cxPressure = { by: {}, n: {} });
  if (Object.hasOwn(st.by, r)) return st.by[r];
  const last = st.by[r - 1] ?? null;
  const cands = m.alivePlayers().slice().sort((a, b) => a.seat - b.seat).filter((p) => p.playerId !== last && num(st.n[p.playerId]) < u1.each);
  const rng = createRng(deriveSeed(m.seed, `RN-C01:${r}`));
  const who = cands.length ? cands[Math.floor(rng() * cands.length)].playerId : null;
  st.by[r] = who;
  if (who) st.n[who] = num(st.n[who]) + 1;
  return who;
}

/**
 * The spec's `flags.crisis` of a field (kind 'normal' | 'unite' | 'boss' | 'hidden'; `fieldPlayers` = its players'
 * PlayerStates — J2 picks their items).
 */
export function crisisFlags(m, flags, { kind = 'normal', fieldPlayers = [], trial = false } = {}) {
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
  // U4 援护回响: the enemies a 联防 takes over (not M5's trial enemies) — HP in A1's bucket
  if (fx.U4 && kind === 'unite' && !trial) enemy.hp = num(enemy.hp) + fx.U4.hp;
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
  if (fx.E3) c.revive = { delay: fx.E3.delay };
  if (fx.K3) c.crowd = { adj: fx.K3.adj, dur: fx.K3.dur, cut: fx.K3.cut };
  if (fx.F4) c.overload = { dur: fx.F4.dur, regen: fx.F4.regen, cut: fx.F4.cut };
  if (fx.J5) c.victoria = { normal: fx.J5.normal, golden: fx.J5.golden };
  // 下半 enemy routes: their targets' HP / attack interval / regeneration (the Hidden Core keeps its own)
  if (kind !== 'hidden') { const foes = crisisFoeStats(m); if (foes) c.foes = foes; }
  // 下半 enemy routes' mechanics on the field (server/sim/crisis.js installRn1), wherever their targets come
  if (kind !== 'hidden') {
    if (fx.Q3) c.vanguard = { keys: [VANGUARD], cut: fx.Q3.cut, radius: fx.Q3.radius };
    if (fx.R1) c.husk = { keys: [PUPPET], buff: 'ab:regen', vuln: fx.R1.vuln, dur: fx.R1.dur, radius: fx.R1.radius };
    if (fx.R2) c.riot = { keys: PRISONERS, sp: fx.R2.sp, cap: fx.R2.cap };
    if (fx.R3) c.expose = { stun: STUNNERS, splash: [SPLASHER], eye: [EYE], vuln: fx.R3.vuln, dur: fx.R3.dur, gap: fx.R3.gap };
    if (fx.R5) c.mirror = { keys: MIRRORS, idle: fx.R5.idle, layers: fx.R5.layers, vuln: fx.R5.vuln };
  }
  // I1 / I2: every layer the battle gains (its live bonds and the result), per player: the named main core keeps all
  if (fx.I1 || fx.I2) {
    const core = {};
    for (const ps of m.players.values()) if (ps.cx && ps.cx.core) core[ps.playerId] = ps.cx.core;
    c.layers = { mul: num(fx.I1?.mul, 1), coreMul: num(fx.I2?.mul, 1), core, cores: fx.I2 ? (m.gd.bondIds || []).filter((id) => m.gd.bond(id)?.isCore) : [] };
  }
  if (kind === 'normal') {
    const tired = fx.M4 && m._cxTired && m._cxTired.round === r ? fieldPlayers.filter((ps) => m._cxTired.ids.includes(ps.playerId)).map((ps) => ps.playerId) : [];
    if (tired.length) c.tired = { players: tired, dur: fx.M4.dur, cut: fx.M4.cut };
    if (fx.A2 && inRounds(fx.A2.rounds, r)) c.echo = { n: fx.A2.perField, delay: fx.A2.delay, hp: fx.A2.hp };
    if (fx.A3 && inRounds(fx.A3.rounds, r)) c.reserve = { at: fx.A3.at };
    if (fx.B3) c.impact = { n: fx.B3.perField, mul: fx.B3.mul, stun: fx.B3.stun };
    // R4 破阵悬赏: the marked elite is in the spawn list (crisisSpawns: mods.crisisBounty)
    if (fx.R4 && inRounds(fx.R4.rounds, r)) c.bounty = { hp: fx.R4.hp, sp: fx.R4.sp, heal: fx.R4.heal };
    // U4 援护回响: the reward of last round's clean 联防 (crisisUniteClean)
    const echo = fx.U4 && m._cxEcho && m._cxEcho.round === r ? m._cxEcho : null;
    const pid = fieldPlayers[0] && fieldPlayers[0].playerId;
    if (echo && echo.helpers.includes(pid)) c.echoSp = fx.U4.sp;
    if (echo && echo.helped.includes(pid)) c.echoGuard = { cut: fx.U4.cut, dur: fx.U4.dur };
  }
  // U3 联防迟援: every 联防 (M5's trials too)
  if (fx.U3 && kind === 'unite') c.lateHelp = { delay: fx.U3.delay };
  // 领袖组 in the Final Assault (bossRounds sets m._cxLeaders): the mechanics that live on the field
  if ((kind === 'boss') && m._cxLeaders) {
    const L = m._cxLeaders;
    // S5 接力号令 Ⅱ: the second leader comes earlier
    if (L.mode === 'L2') c.leaders = { mode: 'L2' };
    else if (L.mode === 'L3') c.leaders = { mode: 'L3', at: fx.S5?.at ?? L.p.at, below: fx.S5?.below ?? L.p.below };
    else if (L.mode === 'L4') c.leaders = { mode: 'L4', gap: L.p.gap, cut: L.p.cut, atk: L.p.atk };
    else if (L.mode === 'L5') c.leaders = { mode: 'L5', swap: L.p.swap };
    if (fx.S4 && L.mode !== 'L5') c.sync = { period: fx.S4.period, gap: fx.S4.gap, cut: fx.S4.cut, cutDur: fx.S4.cutDur, vuln: fx.S4.vuln, vulnDur: fx.S4.vulnDur };
    if (fx.S5 && L.mode === 'L3') c.relay = {};
    // S6 双首破局: L2's leaders are both there from the start — its moment is 3 s in
    if (fx.S6 && (L.mode === 'L2' || L.mode === 'L3')) c.breach = { start: 3, sp: fx.S6.sp, shield: fx.S6.shield, shieldDur: fx.S6.shieldDur, after: fx.S6.after, aspd: fx.S6.aspd };
  }
  // 下半 escort routes and the quad rotation in the Final Assault
  if (kind === 'boss') {
    if (fx.P2) c.guards = { leader: SAMI, unit: GUARDSMAN, layer: fx.P2.layer, layers: fx.P2.layers, vuln: fx.P2.vuln, dur: fx.P2.dur, coop: fx.P2.coop,
      coopShare: fx.P2.coopShare, windows: fx.P2.windows };
    if (fx.P3) c.grail = { unit: GRAIL, vuln: fx.P3.vuln, dur: fx.P3.dur, radius: fx.P3.radius };
    if (fx.U2) c.press = { from: fx.U2.from, every: fx.U2.every, dur: fx.U2.dur, aspd: fx.U2.aspd };
  }
  // 下半 map routes (server/sim/content/devices.js): T1–T3 on their own map, every battle there; T5 on every map
  const win = (p) => ({ from: p.from, every: p.every, dur: p.dur });
  if (fx.T1 && m.stageId === MAP_WIND) c.flowFlip = win(fx.T1);
  if (fx.T2 && m.stageId === MAP_SMOKE) c.smokeOff = win(fx.T2);
  if (fx.T3 && m.stageId === MAP_TIDE) c.ebb = win(fx.T3);
  if (fx.T5) c.coldWind = fx.T5.off ? { off: true } : { mul: fx.T5.mul };
  if (fx.J2 && r >= fx.J2.from) {
    const list = [];
    for (const ps of fieldPlayers) list.push(...topItems(ps, fx.J2.n));
    if (list.length) c.itemsOff = { dur: fx.J2.dur, list };
  }
  const arc = arcFlags(m, kind);
  if (arc) c.arc = arc;
  return { ...flags, crisis: c };
}

// ---------------------------------------------------------------------------------------------------------------------
// 下半 enemy routes (Q 敌群异变, R 破绽悬赏, S 领袖强化, P 护卫强化): what they change in their targets' data. `bb` / `skills`
// go into the battle's enemyOverrides (crisisOverrides: talent blackboards, a skill's cooldowns and blackboard — the
// sim's kits read them through abOf); `hp` / `bat` / `regen` go to the sim as flags `foes` (server/sim/crisis.js
// crisisEnemy: HP in A1's additive bucket, attack interval ×(1 − bat), HP regeneration per second). The mechanics of the
// routes (auras, windows, rewards, extra spawns) are elsewhere.

const PRISONERS = ['enemy_1116_liprr', 'enemy_1116_liprr_2', 'enemy_1118_lidbox_2', 'enemy_1119_vofsd', 'enemy_1121_lifbos', 'enemy_1121_lifbos_2'];
const STRONG = ['enemy_1045_hammer', 'enemy_1045_hammer_2', 'enemy_1160_hvyslr', 'enemy_1160_hvyslr_2', 'enemy_1320_wdrrl_2', 'enemy_1275_dwlock_2'];
// R3's list by the skill each one completes: 重击 (its stun lands), 首次溅射 (its first attack lands), 死亡之眼 (the burst)
const STUNNERS = STRONG.slice(0, 4), SPLASHER = 'enemy_1320_wdrrl_2', EYE = 'enemy_1275_dwlock_2';
const VANGUARD = 'enemy_10124_uashld_2', PUPPET = 'enemy_9010_acpupp', MIRRORS = ['enemy_1329_cbshld', 'enemy_1329_cbshld_2'];
const SAMI = 'enemy_9033_acdeer', GUARDSMAN = 'enemy_1081_sotisd', GRAIL = 'enemy_1430_lrrook';
// the spawn-list routes' targets (crisisSpawns)
const PHALANX = ['enemy_1169_duphlx', 'enemy_1169_duphlx_2'], BLADE = 'enemy_1175_dushdo_2', HOLY = 'enemy_1174_duholy_2';
const LANCER = 'enemy_1072_dlancer', TIDE_LEAD = 'enemy_1161_tidmag_2', ICE_SLIME = 'enemy_1067_snslime';
// the map routes' maps (shared/crisis.js MAP: their targets)
const MAP_WIND = 'act2autochess_m01', MAP_SMOKE = 'act2autochess_m03', MAP_TIDE = 'act2autochess_m04';
/** T4: the field seconds between two units of a gathered batch. */
const GATHER_GAP = 0.5;
/** The defined entries of `o` only (a tier without a number leaves the data as it is). */
const only = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
const each = (keys, ch) => Object.fromEntries(keys.map((k) => [k, ch]));
/** route → (its tier's params) → { enemy key: { bb?, skills?: { prefabKey: { cooldown?, initCooldown?, bb? } }, hp?, bat?, regen? } } */
const FOES = {
  Q1: (p) => ({ enemy_1042_frostd: { hp: p.hp, bb: only({ 'defup.range_radius': p.radius, 'atkSpeedDown.attack_speed': p.aspd }) } }),
  Q2: (p) => ({ enemy_9007_acelem: { hp: p.hp, bb: only({ '1.ep_damage_scale': p.elem, '1.atk_scale': p.ratio }) } }),
  Q3: (p) => (p.regen ? { enemy_1061_zomshd: { regen: p.regen } } : {}),
  Q4: (p) => each(['enemy_1169_duphlx', 'enemy_1169_duphlx_2'], { bb: { 'auraDefup.def': p.def } }),
  Q5: (p) => ({ ...each(['enemy_1288_duskls', 'enemy_1288_duskls_2'], { bb: only({ 'Revive[Trigger].interval': p.revive, 'Revive[Trigger].prop_max_hp': p.hits }) }),
    enemy_1292_duskld: { bb: only({ 'Revive[Trigger].interval': p.revive, 'Revive[Trigger].prop_max_hp': p.guardHits }) } }),
  Q6: (p) => ({ enemy_9006_actoxi: { bb: only({ '1.projectile_range': p.radius, '1.projectile_life_time': p.dur }) } }),
  Q7: (p) => each(['enemy_1161_tidmag', 'enemy_1161_tidmag_2'], { bb: { 'EpDamage.attack@ep_damage_ratio': p.ratio } }),
  Q8: (p) => ({ enemy_1174_duholy_2: { bb: { 'traitAbility.range_radius': p.radius } }, ...(p.cut ? { enemy_1175_dushdo_2: { bb: { 'traitAbility.base_attack_time': -p.cut } } } : {}) }),
  Q9: (p) => ({ enemy_1072_dlancer: { hp: p.hp, bb: { 'rush.dlancer_t[trigger].move_speed': p.move } } }),
  R1: (p) => ({ enemy_9010_acpupp: { bb: { 'Aura.max_damage_block_cnt': p.shield, 'Revive[Trigger].interval': p.reborn } } }),
  R2: (p) => each(PRISONERS, { bb: only({ 'confinement.times': p.hits, 'liberty.atk': p.atk }) }),
  R3: (p) => each(STRONG, { bat: p.bat }),
  S1: (p) => ({ enemy_9017_achunt: { skills: { 1: { cooldown: p.cd } } } }),
  S2: (p) => ({ enemy_9033_acdeer: { skills: { Lasso: only({ initCooldown: p.icd, cooldown: p.cd, bb: p.targets ? { max_target: p.targets } : null }) } } }),
  P1: (p) => ({ enemy_1067_snslime: { hp: p.hp, bb: { 'boom.atk_scale': p.blast } } }),
  P3: (p) => ({ enemy_1430_lrrook: { hp: p.hp, bb: { 'takeDmg.damage_scale': p.share } } }),
};

/** The picked enemy routes' changes, merged per enemy key (once per match). */
function crisisFoes(m) {
  if (!m.crisis) return {};
  if (m._cxFoes) return m._cxFoes;
  const out = {};
  for (const [id, f] of Object.entries(FOES)) {
    const p = m.crisis.fx[id];
    if (!p) continue;
    for (const [key, ch] of Object.entries(f(p))) {
      const o = out[key] || (out[key] = {});
      if (num(ch.hp)) o.hp = num(o.hp) + ch.hp;
      if (num(ch.bat)) o.bat = num(o.bat) + ch.bat;
      if (num(ch.regen)) o.regen = ch.regen;
      if (ch.bb && Object.keys(ch.bb).length) o.bb = { ...(o.bb || {}), ...ch.bb };
      if (ch.skills) for (const [k, v] of Object.entries(ch.skills)) (o.skills || (o.skills = {}))[k] = { ...((o.skills && o.skills[k]) || {}), ...v };
    }
  }
  return (m._cxFoes = out);
}

/**
 * A battle's enemy overrides (Battle opts.enemyOverrides): the wave's own, with the picked enemy routes' talent and skill
 * changes laid over — a skill the level switched off (cooldown ≥ 999: the co-op 铳's 最终之罚) stays off. The Hidden Core
 * keeps the wave's own.
 */
export function crisisOverrides(m, base, kind) {
  const out = { ...(base || {}) };
  if (!m.crisis || kind === 'hidden') return out;
  for (const [key, ch] of Object.entries(crisisFoes(m))) {
    if (!ch.bb && !ch.skills) continue;
    const rec = m.gd.enemy(key);
    if (!rec) continue;
    const ov = { ...(out[key] || {}) };
    if (ch.bb) {
      const t = ov.talents || {};
      ov.talents = { ...t, bb: { ...(t.bb || {}), ...ch.bb }, bbStr: { ...(t.bbStr || {}) } };
    }
    if (ch.skills) {
      const list = Array.isArray(ov.skills) ? ov.skills : (Array.isArray(rec.skills) ? rec.skills : []);
      ov.skills = list.map((sk) => {
        const c = sk && ch.skills[sk.prefabKey];
        if (!c || num(sk.cooldown) >= 999) return sk;
        return { ...sk, ...(c.cooldown != null ? { cooldown: c.cooldown } : {}), ...(c.initCooldown != null ? { initCooldown: c.initCooldown } : {}),
          bb: { ...(sk.bb || {}), ...(c.bb || {}) } };
      });
    }
    out[key] = ov;
  }
  return out;
}

/** The sim's `foes` flag: { enemy key: { hp, bat, regen } } of the picked enemy routes, or null. */
function crisisFoeStats(m) {
  const out = {};
  for (const [key, ch] of Object.entries(crisisFoes(m))) {
    const o = only({ hp: ch.hp || null, bat: ch.bat || null, regen: ch.regen || null });
    if (Object.keys(o).length) out[key] = o;
  }
  return Object.keys(out).length ? out : null;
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
