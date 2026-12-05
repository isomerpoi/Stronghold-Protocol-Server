// server/match-twenty-20261023/crisisArc.js — 危机合约「弧光作战」(shared/crisisArc.js) in the match. crisis.js calls in:
//   arcSeasonSetup   Match constructor (crisisSeasonSetup): the fixed map 滞空焦点, the contract seed's enemy schedule and
//                    leaders, its 卫戍协议 mix (arcMix), rngWaves of that seed. The match's own seed (shops, 机变, strategies, banned bonds, battles)
//                    is the lobby's fresh one — the 开局种子 decides the enemies only (the owner, 2026-11-05)
//   arcRoundStart    a player's first prep: 气密检修 / 磁性约束 seal their fixed tiles for the whole match (as K2)
//   arcPrice         the shop: 应急合约 doubles the price of its professions
//   arcLiterals      every field's list: the group's batches take turns with the mix's (穿插)
//   arcSpawns        a normal field's list: 交通管制 / 南北管制 bring their units from round `from` on (no reward)
//   arcFlags         flags.crisis.arc of a field (server/sim/crisisArc.js and content/devices.js read it)

import { ARC_SEASON, ARC_SEALS, ARC_POSTS, ARC_KEYS, arcSchedule, arcWeighted } from '../../shared/crisisArc.js';
import { createRng, deriveSeed } from '../sim/rng.js';
import { tileKey } from './board.js';
import { roundMods, isFlyKey, routeByMotion, classOf, setupMatchWaves } from './waves.js';

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
export const isArcMatch = (m) => !!(m && m.crisis && m.crisis.season === 'arc');
/** A 弧光作战 mechanic's numbers in this match, or null. */
export const afx = (m, name) => (isArcMatch(m) && m.crisis.fx.arc && m.crisis.fx.arc[name]) || null;

/** The contract seed (the room's 开局种子, opts.crisis.waveSeed); a match started without one (tests, tools) uses its own. */
export const arcSeed = (m) => ((Number.isInteger(m.crisis.waveSeed) && m.crisis.waveSeed > 0 ? m.crisis.waveSeed : m.seed) >>> 0);

/** A seed's schedule with the contract's swaps (晋升: 弧光锋卫长 wherever 弧光锋卫 would come). */
export function arcPicks(seed, arc = {}) {
  const sch = arcSchedule(seed);
  if (!arc || !arc.jediPromote) return sch;
  const sw = (k) => (k === ARC_KEYS.jedi ? ARC_KEYS.jedi2 : k);
  return { ...sch, picks: sch.picks.map((p) => (p ? Object.freeze({ ...p, key: sw(p.key), normal: sw(p.normal), elite: sw(p.elite) }) : p)) };
}

export function arcSeasonSetup(m) {
  const seed = arcSeed(m);
  const sch = arcPicks(seed, m.crisis.fx.arc);
  if (m.gd.stage(ARC_SEASON.stage)) { m.stageId = ARC_SEASON.stage; m.stage = m.gd.stage(m.stageId); }
  // waves.js roundPick reads the schedule a factions array carries (no random type of the official table this season)
  const factions = [];
  Object.defineProperty(factions, 'schedule', { value: Object.freeze({ typeSlots: sch.picks.slice(1).map(() => 'SPECIAL'), picks: sch.picks }), enumerable: false });
  m.factions = factions;
  // the season's two leaders (the owner, 2026-11-06): 第 14 回合 多萝西, 第 15 回合 “唤醒” — fixed, not drawn from the seed
  if (m.gd.boss(ARC_LEADERS.boss)) m.bossId = ARC_LEADERS.boss;
  else { const bw = m.gd.bossWeights(false); if (bw.length) m.bossId = arcWeighted(bw, sch.leader); }
  if (m.gd.hiddenRound && m.gd.boss(ARC_LEADERS.hidden)) m.hiddenBossId = ARC_LEADERS.hidden;
  else { const hw = m.gd.bossWeights(true); if (m.hiddenBossId && hw.length) m.hiddenBossId = arcWeighted(hw, sch.hidden); }
  m.rngWaves = createRng(deriveSeed(seed, 'waves'));
  m.arcMix = arcMix(m.gd, seed);
  m.arcWaveSeed = seed;
}

/** 弧光作战's leaders (data/bosses.json): round 14 and round 15. */
export const ARC_LEADERS = Object.freeze({ boss: 'boss_arc1', hidden: 'boss_arc2' });

/** 弧光作战 always goes on to “唤醒” after 多萝西 falls (no 隐秘核心 layer threshold), while the team still has life. */
export const arcHiddenEligible = (m) => isArcMatch(m) && !!m.gd.hiddenRound && m.hiddenBossId === ARC_LEADERS.hidden
  && (m.teamLp ?? 0) > num(m.gd.hiddenCore && m.gd.hiddenCore.minTeamLpExclusive, 0);

/** A player's prep opens (crisisRoundStart): the sealed tiles, once, before anything is deployed. */
export function arcRoundStart(ps) {
  const m = ps.m, cx = ps.cx;
  const g = afx(m, 'sealGround'), h = afx(m, 'sealHigh');
  if ((!g && !h) || !cx || cx.arcSealed) return;
  cx.arcSealed = true;
  const keys = [...ARC_SEALS.ground.slice(0, g ? g.n : 0), ...ARC_SEALS.high.slice(0, h ? h.n : 0)].map(([r, c]) => tileKey(r, c));
  cx.blocked = [...new Set([...(cx.blocked || []), ...keys])];
  for (const k of keys) ps.tileOverrides[k] = 'none';
  ps.invalidateDeployMap();
}

/** Does the prep show / send sealed tiles (K2 or the season's seals)? */
export const arcSeals = (m) => !!(afx(m, 'sealGround') || afx(m, 'sealHigh'));

const PRICES = ['priceSpecial', 'priceCs', 'priceWt'];
/** 应急合约: an operator's shop price × mul for each picked contract of its profession. */
export function arcPrice(ps, slot, price) {
  if (!isArcMatch(ps.m) || !slot || slot.kind !== 'chess' || slot.sold) return price;
  const prof = ps.gd.chess(slot.id)?.profession;
  let mul = 1;
  for (const k of PRICES) { const f = afx(ps.m, k); if (f && f.profs.includes(prof)) mul *= num(f.mul, 1); }
  return mul !== 1 ? Math.round(price * mul) : price;
}

/** The ground routes of a wave (route index, by entrance row: one per entrance). */
function entrances(wave) {
  const out = [];
  (wave && Array.isArray(wave.routes) ? wave.routes : []).forEach((r, i) => {
    if (!r || r.motion === 'FLY' || r.motion === 'E_NUM' || !Array.isArray(r.start)) return;
    if (!out.some((o) => o.row === r.start[0] && o.col === r.start[1])) out.push({ i, row: r.start[0], col: r.start[1] });
  });
  return out.sort((a, b) => b.row - a.row || a.i - b.i);
}

const ARC_SET = new Set(Object.values(ARC_KEYS));

/**
 * 穿插 (the owner, 2026-11-05: 弧光 enemies mixed with the usual 卫戍协议 ones): beside its 弧光 groups the contract seed
 * brings a normal match's enemies — setupMatchWaves (three random 特训 factions over the 15 rounds) drawn from the same
 * seed, so one seed is one mix. Per round { key, normal, elite, fly } (index = round; 0 null).
 */
export function arcMix(gd, seed) {
  const s = setupMatchWaves(gd, createRng(deriveSeed(seed >>> 0, 'arc-mix')));
  return s.picks.map((p) => (p ? Object.freeze({ key: p.key, normal: p.normal, elite: p.elite, fly: !!p.fly }) : null));
}

const isLiteral = (m, s) => !!s && !s.tag && !ARC_SET.has(s.enemyKey) && !!m.gd.enemy(s.enemyKey);
/**
 * Every field's list (crisisSpawns, first): the template's own enemies (源石虫, the leaders' escorts …) stay; of the
 * round's group, its normal batches and its elite batches each take turns with the round's 卫戍协议 mix (arcMix) in time
 * order — the 1st, 3rd … batch 弧光, the 2nd, 4th … the mix's normal / elite on the same route (a flier only where the
 * wave has a flying route, else that batch stays 弧光). The feature (the group's key) and the leaders stay.
 */
export function arcLiterals(m, list, wave) {
  if (!isArcMatch(m) || !Array.isArray(list)) return list;
  const pick = wave && wave.pick, mix = Array.isArray(m.arcMix) ? m.arcMix[m.round] : null;
  if (!pick || !mix) return list;
  const routes = (wave && wave.routes) || [];
  const flyRoute = routes.findIndex((r) => r && r.motion === 'FLY');
  const swap = new Map();
  for (const [own, other] of [[pick.normal, mix.normal], [pick.elite, mix.elite]]) {
    if (!own || !other || own === other || !m.gd.enemy(other)) continue;
    const fly = isFlyKey(m.gd, other);
    if (fly && flyRoute < 0) continue;
    list.map((s, i) => i).filter((i) => list[i] && !list[i].tag && list[i].enemyKey === own && num(list[i].count, 1) > 0)
      .sort((a, b) => num(list[a].time) - num(list[b].time) || a - b)
      .forEach((i, k) => { if (k % 2 === 1) swap.set(i, { key: other, fly }); });
  }
  if (!swap.size) return list;
  return list.map((s, i) => {
    const w = swap.get(i);
    if (!w) return s;
    const o = { ...s, enemyKey: w.key, mods: { ...(s.mods || {}), slot: classOf(m.gd, w.key) } };
    if (w.fly !== isFlyKey(m.gd, s.enemyKey)) { o.routeIndex = w.fly ? flyRoute : routeByMotion(routes, false); delete o.route; }
    if (o.preview) o.preview = { ...o.preview, fly: w.fly, elite: m.gd.enemy(w.key)?.rank !== 'NORMAL' };
    return o;
  });
}

/**
 * A normal field's list (crisisSpawns, last): the round's feature at least once (a template without its slot — the first
 * rounds — gives its last normal unit up for it), then 交通管制 / 南北管制's units at the start, from round `from` on.
 */
export function arcSpawns(m, list, { wave = null, ps = null } = {}) {
  const pick = wave && wave.pick;
  if (pick && pick.key && !list.some((s) => s.enemyKey === pick.key && num(s.count, 1) > 0)) {
    // the group's normal batch, latest first; with none (a one-batch template stays 卫戍协议's), the latest plain batch
    let at = -1;
    list.forEach((s, i) => { if (!s.tag && s.enemyKey === pick.normal && num(s.count, 1) > 0 && (at < 0 || num(s.time) >= num(list[at].time))) at = i; });
    if (at < 0) list.forEach((s, i) => { if (isLiteral(m, s) && num(s.count, 1) > 0 && (at < 0 || num(s.time) >= num(list[at].time))) at = i; });
    if (at >= 0) {
      const s = list[at], n = Math.max(1, Math.trunc(num(s.count, 1)));
      const one = { ...s, enemyKey: pick.key, count: 1, interval: 0, time: num(s.time) + (n - 1) * num(s.interval), mods: { ...(s.mods || {}), slot: classOf(m.gd, pick.key) } };
      if (isFlyKey(m.gd, s.enemyKey) && !isFlyKey(m.gd, pick.key)) {   // a flier's batch gave it up: the group walks
        one.routeIndex = routeByMotion((wave && wave.routes) || [], false); delete one.route;
        if (one.preview) one.preview = { ...one.preview, fly: false };
      }
      list = n > 1 ? [...list.slice(0, at), { ...s, count: n - 1 }, ...list.slice(at + 1), one] : [...list.slice(0, at), one, ...list.slice(at + 1)];
    }
  }
  const park = afx(m, 'termPark'), patrol = afx(m, 'sisyPatrol');
  if ((!park || m.round < park.from) && (!patrol || m.round < patrol.from)) return list;
  const gates = entrances(wave);
  if (!gates.length) return list;
  const mods = { ...roundMods(m.gd.enemyScale(m.round)), crisisNoReward: true };
  const unit = (key, gate, time) => ({ time: time * m.gd.combatTimeScale, enemyKey: key, routeIndex: gate.i, count: 1, interval: 0, mods: { ...mods },
    ...(ps ? { ownerPlayerId: ps.playerId } : {}) });
  const out = list.slice();
  if (park && m.round >= park.from) for (let i = 0; i < num(park.n, 2); i++) out.push(unit(ARC_KEYS.term, gates[i % gates.length], i * 2));
  if (patrol && m.round >= patrol.from) {
    const n = Math.min(gates.length, (patrol.gates || []).length || 1);
    for (let i = 0; i < n; i++) out.push(unit(ARC_KEYS.sisy, gates[i], 1));
  }
  return out;
}

/** flags.crisis.arc of a field: the contract's mechanics, the field's kind, the round's enemy scale, 值守口令's posts. */
export function arcFlags(m, kind) {
  if (!isArcMatch(m)) return null;
  const a = m.crisis.fx.arc || {};
  return { ...a, kind, round: m.round, mods: roundMods(m.gd.enemyScale(m.round)), ...(kind === 'normal' ? { posts: ARC_POSTS } : {}) };
}
