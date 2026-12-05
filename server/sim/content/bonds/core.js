import { powi } from '../../detmath.js';
// server/sim/content/bonds/core.js — the 8 core bonds (核心盟约, research 02 §3.1–3.8), battle side + prep side.
//
//   炎 yanShip           members ATK +(base_atk + atk_per_stack·L); 6: one “炎佑” (its template ATK / max HP + 30 %
//                        of the 炎 ATK / max HP sums at battle start — PRTS "增加…（最终加算）"); 9: two 炎佑, ATK ×atk,
//                        damage taken ×(1 − damage_resistance)
//   (every bond "+X%" ATK / max HP here is 直接乘算 — S.directMods, additive with the other percentages, PRTS 盟约记录)
//   萨尔贡 sargonShip    member skill start → every member on the field gets an independent stack (ASPD +base_attack_speed
//                        for base_time + time_per_stack·L s, ≤ max_buff_stack_cnt); 6: each stack also ATK +base_atk
//                        (additive, one 直接乘算 buff); 6 + band_narant: instead lends the caster's equipment (tier ≤
//                        filter_item_level) to the 8 surrounding operators (items.js lendItemEffects)
//   维多利亚 victoriaShip members carrying equipment deal ×(base_damage_scale + damage_scale_per_stack·L);
//                        6: ATK +atk_normal_equip per item (+atk_golden_equip more per golden item; 直接乘算);
//                        prep: every `layer` layers → `count` item(s) from `pool` (bond_layer_added_reward_equip)
//   谢拉格 kjeragShip    members deal ×base_damage_scale, vs cold / frozen enemies ×(base_ex_damage_scale +
//                        ex_damage_scale_per_stack·L) instead; 6: cold wind (devices.js kjeragColdWind)
//   拉特兰 lateranoShip  member ammo skills start with floor(ammo × (1 + base_ammo_percent + ammo_percent_per_stack·L));
//                        6: every ammo used by a member → all members ATK +atk_per_consume (≤ max_atk_for_consume)
//   阿戈尔 egirShip      members max HP +(base_max_hp + max_hp_per_stack·L) (直接乘算); battle start devour (see devour():
//                        the marker's gained base ATK is a 最终加算, `atkFinal`, not scaled by its ATK +%);
//                        5: max_free_respawn_cnt free redeploys, one per member on its first knock-out — the devour's
//                        knock-outs by board position once every devour is over (egirReviveScan), later ones at once
//   叙拉古 siracusaShip  every member deployment: ASPD +(base + per·L) for (base_duration + per·L) s; 6: 隐匿 for the same
//                        time, and while hidden / end_duration s after, every 普通伤害 hit (siracusaRolls) procs (PRD,
//                        nominal `prob`) base_damage + damage_per_stack·L true damage + fear `fear` s
//   卡西米尔 kazimierzShip every deployment of one of the player's operators (initial ones included): members ATK
//                        +atk_when_born, total ≤ base_max_atk_when_born + max_atk_when_born_per_stack·L; 6: blocking
//                        members pulse damage_atk_scale×ATK true damage + stun around them every damage_interval s,
//                        non-blocking members' NORMAL damage carries source-less true ADDITION damage
//
// Numbers: data/bonds.json buffs (support.buffParams by bbStr.key); 炎佑's 30 % is parsed from the effect text.
// Tiers: a bond's upper tier is reached when count ≥ the blackboard threshold (power_bond_char_cnt / ex_bond_char_cnt)
// or the bond's tier index says so. Members = support.isMember (own bonds, 变形同构体, 调和 enjoying core bonds).
// Live layers: effects that read L at a moment (stack duration, ammo, deploy buffs, proc damage, cold multiplier) read
// the live value; standing buffs (炎 ATK, 维多利亚, 阿戈尔 HP, 卡西米尔 cap) are refreshed one tick after a `layerGain`.
// Two players in one field: everything is per player (own members, own deployments); the 谢拉格 wind and 炎佑 act on
// every enemy of the field (debuffs on shared enemies help both, research 06 §8.6).
// Hook priorities: 拉特兰 skillStart −10 (after kits' own ammo changes), 阿戈尔 death 11 (5-tier revive, before 不屈's
// death 10; every `fatal` saver runs before any death hook), layerGain −100 (after 魔王-style modifiers).

import * as S from '../support/index.js';
import { spawnYanyou } from '../tokens.js';
import { kjeragColdWind, startColdWind } from '../devices.js';
import * as items from '../items.js';
import { FORCED_EXIT } from '../../constants.js';
// 随机模式 (娱乐模式): pure-ESM config (no Node APIs) — the public/sim copy shares this file byte-identical
import { RANDOM_MODE as RM_BONDS_CFG } from '../../../../shared/randomMode.js';
import { damageAttackType, isHpLoss } from '../../attack.js';
import { msg } from '../../../../shared/i18n.js';
import { bbCap } from '../../../../shared/plugins/officialBounds.js';
import { textFinite } from '../../../../shared/plugins/textNumber.js';

const num = S.num;
/** 随机模式 bond knobs (null outside — the import is just the config table; battle.rm gates the runtime). */
const RM_BONDS = RM_BONDS_CFG.bonds || null;

/** Injection point for tests (lendItemEffects stub); null ⇒ items.js export. */
export const deps = { lendItemEffects: null };

const BUFF_KEYS = Object.freeze({
  yanShip: 'act1autochess_bond_eff_yan',
  sargonShip: 'act1autochess_bond_eff_sargon',
  victoriaShip: 'act1autochess_bond_eff_victoria',
  kjeragShip: 'act1autochess_bond_eff_kjerag',
  lateranoShip: 'act1autochess_bond_eff_laterano',
  egirShip: 'act1autochess_bond_eff_egir',
  siracusaShip: 'act2autochess_bond_eff_siracusa',
  kazimierzShip: 'act2autochess_bond_eff_kazimierz',
});
const SARGON_SHARE_KEY = 'act2autochess_bond_eff_sargon[share]';
const VICTORIA_REWARD_KEY = 'bond_layer_added_reward_equip';
const VICTORIA_COUNTER = 'bond:victoria:hammers';

/** Bond effect blackboard `{ ...bb, ...bbStr }` of a core bond (null when the data record is missing). */
export function bondBb(bondId, key = BUFF_KEYS[bondId]) {
  return S.buffParams(S.bondRecord(bondId), key);
}

/** Has player `pid` reached the tier of `bondId` that needs `cnt` members? (active + count / tier index) */
export function reached(battle, pid, bondId, cnt) {
  const st = S.bondState(battle, pid, bondId);
  if (!st || !st.active) return false;
  const need = num(cnt, 0);
  // On another version's build (S.isVersionData) a threshold the record lacks is a tier that data does not have: not
  // reached. 上半's 炎 has no 9-member tier (no ex_bond_char_cnt); counting it as reached gave 6 炎 the 9-member tier's
  // 2 炎佑. The default data never gets here (every core bond's main buff carries power_bond_char_cnt and 炎's
  // ex_bond_char_cnt is 9); a plugin content set built on it keeps the old rule, reached.
  if (!(need > 0)) return !S.isVersionData();
  if (num(st.count, 0) >= need) return true;
  const th = S.bondRecord(bondId)?.thresholds;
  const idx = Array.isArray(th) ? th.indexOf(need) : -1;
  return idx >= 0 && S.bondTier(battle, pid, bondId) >= idx + 1;
}

/** "总和的30%" → 0.3 (炎佑 stat share, text only). A percent, not a count: finite, not forced to 64. */
export function yanyouShare() {
  const text = String(S.bondRecord('yanShip')?.effectDesc ?? S.bondRecord('yanShip')?.desc ?? '');
  const raw = textFinite(text, /总和的\s*(\d+(?:\.\d+)?)\s*%/, NaN);
  const v = Number(raw) / 100;
  return v > 0 && v <= 10 ? v : 0.3;
}

const PRD = new Map();
/**
 * Pseudo-random-distribution constant C for a nominal probability p: attempt n since the last proc succeeds with
 * min(1, C·n), and the long-run proc rate equals p (3 % → C ≈ 0.00139, research 02 §3.7).
 */
export function prdConstant(p) {
  if (!(p > 0)) return 0;
  if (p >= 1) return 1;
  if (PRD.has(p)) return PRD.get(p);
  const rate = (c) => {
    let exp = 0, notYet = 1;
    const nMax = Math.ceil(1 / c) + 1;
    for (let n = 1; n <= nMax && notYet > 0; n++) {
      const pn = Math.min(1, n * c);
      exp += n * notYet * pn;
      notYet *= 1 - pn;
    }
    return exp > 0 ? 1 / exp : 1;
  };
  let lo = 0, hi = p;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (rate(mid) < p) lo = mid; else hi = mid;
  }
  const c = (lo + hi) / 2;
  PRD.set(p, c);
  return c;
}

// =====================================================================================================================
// per-battle plumbing

/** Shared per-battle state: layer refreshers, one hit / damaged / skillStart dispatch per battle. */
function core(battle) {
  return S.battleStore(battle, 'bonds:core', () => ({
    refreshers: new Map(), // `${pid}|${bondId}` → [fn]
    pending: new Set(),
    hitFns: new Map(),     // source unit → [fn(ctx)]
    dmgFns: new Map(),     // source unit → [fn(ctx)]
    hooked: new Set(),
  }));
}

function onLayers(battle, pid, bondId, fn) {
  const st = core(battle);
  const k = `${pid}|${bondId}`;
  if (!st.refreshers.has(k)) st.refreshers.set(k, []);
  st.refreshers.get(k).push(fn);
  if (st.hooked.has('layerGain')) return;
  st.hooked.add('layerGain');
  battle.on('layerGain', (c) => {
    const key = `${c.playerId}|${c.bondId}`;
    const list = st.refreshers.get(key);
    if (!list || st.pending.has(key)) return;
    st.pending.add(key);
    // the gain is recorded after the hook: re-read the live layers next tick
    battle.after(0, () => { st.pending.delete(key); for (const f of list) f(); });
  }, { priority: -100 });
}

function onUnitHit(battle, unit, fn) {
  const st = core(battle);
  if (!st.hitFns.has(unit)) st.hitFns.set(unit, []);
  st.hitFns.get(unit).push(fn);
  if (st.hooked.has('hit')) return;
  st.hooked.add('hit');
  battle.on('hit', (c) => {
    const list = c.source ? st.hitFns.get(c.source) : undefined;
    if (list) for (let i = 0; i < list.length; i++) list[i](c);
  });
}

function onUnitDamaged(battle, unit, fn) {
  const st = core(battle);
  if (!st.dmgFns.has(unit)) st.dmgFns.set(unit, []);
  st.dmgFns.get(unit).push(fn);
  if (st.hooked.has('damaged')) return;
  st.hooked.add('damaged');
  battle.on('damaged', (c) => {
    const list = c.source ? st.dmgFns.get(c.source) : undefined;
    if (list) for (let i = 0; i < list.length; i++) list[i](c);
  });
}

const isEnemyTarget = (t) => !!t && t.side === 'enemy' && t.alive;
const ownTag = (dmg, tag) => !!dmg && Array.isArray(dmg.tags) && dmg.tags.includes(tag);

// =====================================================================================================================
// 炎

function installYan(battle, pid, bb, members) {
  const L = () => S.bondLayers(battle, pid, 'yanShip');
  const apply = () => {
    const mods = S.directMods({ atk: num(bb.base_atk) + num(bb.atk_per_stack) * L() });
    for (const u of members) S.passiveBuff(battle, u, 'bond:yan', mods);
  };
  apply();
  onLayers(battle, pid, 'yanShip', apply);
  if (!reached(battle, pid, 'yanShip', bb.power_bond_char_cnt)) return;
  const ex = reached(battle, pid, 'yanShip', bb.ex_bond_char_cnt);
  battle.on('battleStart', () => {
    // PRTS: the sums count real 炎 operators only (调和 operators' stats are not collected unless they are 炎 too)
    let atk = 0, hp = 0;
    for (const u of S.playerOps(battle, pid, { fieldOnly: true })) {
      if (!S.unitBonds(u).includes('yanShip')) continue;
      atk += num(u.s.atk, 0);
      hp += num(u.s.maxHp, 0);
    }
    if (!(hp > 0)) return;
    const share = yanyouShare();
    // 随机模式 (RANDOM_MODE.bonds.yan.yanyouMul): 6 人炎佑属性及灼燃损伤频率翻倍 — the share (its ATK / max HP,
    // hence the 20 %-of-ATK burn on every hit and the channel ticks) scales by the factor
    const ym = battle.rm && battle.rm.rmBonds && battle.rm.rmBonds.yan ? Number(battle.rm.rmBonds.yan.yanyouMul) : 1;
    const out = spawnYanyou(battle, pid, {
      atk: atk * share * (ym > 0 ? ym : 1), hp: hp * share * (ym > 0 ? ym : 1), count: ex ? 2 : 1,
      atkMul: ex ? num(bb.atk, 1) : 1,
      dmgTakenMul: ex ? Math.max(0, 1 - num(bb.damage_resistance, 0)) : 1,
    });
    for (const y of out) y.mem.bondYan = true;
  }, { once: true });
}

// =====================================================================================================================
// 萨尔贡

function installSargon(battle, pid, bb, members) {
  const memberSet = new Set(members);
  const ps = S.player(battle, pid);
  const share = S.buffParams(S.bondRecord('sargonShip'), SARGON_SHARE_KEY);
  // 随机模式: any of the player's held bands qualifies (valid_in_band matches a pick; invalid_in_band none may match)
  const bands = ps ? (Array.isArray(ps.bandIds) && ps.bandIds.length ? ps.bandIds : ps.bandId ? [ps.bandId] : []) : [];
  const band = ps?.bandId ?? null;
  const narant = !!(share && share.valid_in_band && bands.includes(share.valid_in_band));
  const main = narant ? share : bb;
  const six = reached(battle, pid, 'sargonShip', num(main.power_bond_char_cnt, 6));
  const atkStacks = six && !narant && !(bb.invalid_in_band && bands.includes(bb.invalid_in_band));
  const maxStacks = Math.max(1, Math.floor(num(main.max_buff_stack_cnt, 25)));
  const perAtk = num(bb.base_atk, 0);
  const syncAtk = (u) => {
    if (!atkStacks) return;
    let n = 0;
    for (const b of u.buffs) if (b.key === 'bond:sargon') n++;
    if (n > 0 && u.alive) battle.addBuff(u, { key: 'bond:sargon:atk', mods: S.directMods({ atk: perAtk * n }) });
    else battle.removeBuff(u, 'bond:sargon:atk');
  };
  battle.on('skillStart', ({ unit }) => {
    if (!memberSet.has(unit)) return;
    const L = S.bondLayers(battle, pid, 'sargonShip');
    const dur = num(main.base_time, 0) + num(main.time_per_stack, 0) * L;
    if (dur > 0) {
      for (const m of members) {
        if (!S.onField(m)) continue;
        battle.addBuff(m, {
          key: 'bond:sargon', duration: dur, refresh: 'independent', maxStacks,
          mods: { aspd: num(main.base_attack_speed, 0) },
          onExpire: ({ unit: u }) => syncAtk(u), onRemove: ({ unit: u }) => syncAtk(u),
        });
        syncAtk(m);
      }
    }
    if (narant && six) lendAround(battle, unit, share, S.bondLayers(battle, pid, 'sargonShip'));
  });
}

function lendAround(battle, from, share, L) {
  if (!S.itemsOf(from).length) return;
  const lend = typeof deps.lendItemEffects === 'function' ? deps.lendItemEffects
    : typeof items.lendItemEffects === 'function' ? items.lendItemEffects : null;
  if (!lend) return;
  const duration = num(share.base_power_time, 0) + num(share.power_time_per_stack, 0) * L;
  if (!(duration > 0)) return;
  const maxTier = num(share.filter_item_level, 5);
  let n = 0;
  for (const a of S.alliesAround(battle, from, S.N8)) {
    if (!S.isOp(a)) continue;
    lend(battle, from, a, { maxTier, duration });
    n++;
  }
  if (n) S.fxOn(battle, 'bondShare', from, 'bond:sargonShip', 'narant', { n, duration });
}

// =====================================================================================================================
// 维多利亚

function installVictoria(battle, pid, bb, members) {
  const apply = () => {
    const mul = num(bb.base_damage_scale, 1) + num(bb.damage_scale_per_stack, 0) * S.bondLayers(battle, pid, 'victoriaShip');
    for (const u of members) {
      if (S.itemsOf(u).length >= 1) S.passiveBuff(battle, u, 'bond:victoria', { dmgDealtMul: mul });
    }
  };
  apply();
  onLayers(battle, pid, 'victoriaShip', apply);
  if (!reached(battle, pid, 'victoriaShip', bb.power_bond_char_cnt)) return;
  let normal = num(bb.atk_normal_equip, 0), golden = normal + num(bb.atk_golden_equip, 0);
  // 危机合约 维式军备管制 (server/sim/crisis.js): +50 % / +80 % become the contract's numbers
  const vic = battle.cx && battle.cx.victoria;
  if (vic) { normal = num(vic.normal, normal); golden = num(vic.golden, golden); }
  for (const u of members) {
    const ids = S.itemsOf(u);
    if (!ids.length) continue;
    let add = num(bb.power_atk, 0);
    if (bb.power_atk == null) for (const id of ids) add += S.isGoldenId(id) ? golden : normal;
    if (add > 0) S.passiveBuff(battle, u, 'bond:victoria:atk', S.directMods({ atk: add }));
  }
}

// =====================================================================================================================
// 谢拉格

function installKjerag(battle, pid, bb, members) {
  const base = num(bb.base_damage_scale, 1);
  for (const u of members) S.passiveBuff(battle, u, 'bond:kjerag', { dmgDealtMul: base });
  const ex = num(bb.base_ex_damage_scale, base), per = num(bb.ex_damage_scale_per_stack, 0);
  const onHit = (c) => {
    const t = c.target;
    if (!isEnemyTarget(t) || !c.dmg) return;
    const f = t.s.flags;
    if (!f.cold && !f.freeze) return;
    const target = ex + per * S.bondLayers(battle, pid, 'kjeragShip');
    if (base > 0 && target > 0) c.dmg.mul *= target / base;
  };
  for (const u of members) onUnitHit(battle, u, onHit);
  if (reached(battle, pid, 'kjeragShip', bb.power_bond_char_cnt)) {
    // 随机模式 (RANDOM_MODE.bonds.kjerag.stormFloor): 全屏寒风随层数延长至整场常驻 — the gust duration never drops
    // below the floor (60 s ≥ every combat limit ⇒ the wind is effectively permanent once the tier is reached)
    const floor = battle.rm && battle.rm.rmBonds && battle.rm.rmBonds.kjerag ? Number(battle.rm.rmBonds.kjerag.stormFloor) : 0;
    if (floor > 0) {
      const interval = num(bb['bond_eff_kjerag[storm].interval'], 0);
      const stormBase = num(bb['bond_eff_kjerag[storm].base_time'], 0);
      const stormPer = num(bb['bond_eff_kjerag[storm].time_per_stack'], 0);
      const layers = () => S.bondLayers(battle, pid, 'kjeragShip');
      startColdWind(battle, { playerId: pid, interval, duration: () => Math.max(floor, stormBase + stormPer * layers()) });
    } else {
      kjeragColdWind(battle, pid, bb);
    }
  }
}

// =====================================================================================================================
// 拉特兰

function installLaterano(battle, pid, bb, members) {
  const memberSet = new Set(members);
  // 随机模式 基础质变：拉特兰成员 dmgDealtMul ×(1 + dmgPerLayer × L)（无上限；层数变化时刷新）
  const rmLatCfg = battle.rm && battle.rm.rmBonds ? battle.rm.rmBonds.laterano : null;
  if (rmLatCfg && Number.isFinite(rmLatCfg.dmgPerLayer) && rmLatCfg.dmgPerLayer > 0) {
    const apply = () => {
      const L = S.bondLayers(battle, pid, 'lateranoShip');
      const mul = 1 + rmLatCfg.dmgPerLayer * L;
      for (const m of members) S.passiveBuff(battle, m, 'bond:rm:laterano:dmg', { dmgDealtMul: mul });
    };
    apply();
    battle.on('layerGain', (c) => { if (c && c.playerId === pid && c.bondId === 'lateranoShip') apply(); }, { owner: 'laterano' });
  }
  battle.on('skillStart', ({ unit, skill }) => {
    if (!memberSet.has(unit) || !skill || skill.kind !== 'ammo' || !(skill.ammoLeft > 0)) return;
    // 仅无限火力的豁免技能（ammoBonusExempt）：弹药数与消耗与原版一致——层数按成员数封顶（≤6，原版按成员数叠层），
    // 不吃随机模式的层数膨胀（325/799 的弹药暴涨）。其余技能用完整层数。
    const rawLayers = S.bondLayers(battle, pid, 'lateranoShip');
    const layers = battle.rm && skill.spec?.ammoBonusExempt ? Math.min(rawLayers, memberSet.size || 6) : rawLayers;
    const mul = 1 + num(bb.base_ammo_percent, 0) + num(bb.ammo_percent_per_stack, 0) * layers;
    const n = Math.floor(skill.ammoLeft * mul + 1e-9);
    if (Number.isFinite(n) && n > skill.ammoLeft) skill.ammoLeft = n;
  }, { priority: -10 });
  if (!reached(battle, pid, 'lateranoShip', bb.power_bond_char_cnt)) return;
  const per = num(bb.atk_per_consume, 0), cap = num(bb.max_atk_for_consume, Infinity);
  if (!(per > 0)) return;
  // 随机模式 (RANDOM_MODE.bonds.laterano.uncapConsumeAtk): uncapMembers 人羁绊起消耗弹药带来的攻击力加成上限解除
  const rmUncap = !!(rmLatCfg && rmLatCfg.uncapConsumeAtk && members.length >= (rmLatCfg.uncapMembers ?? 2));
  const effCap = rmUncap ? Infinity : cap;
  const st = { used: 0, bonus: 0 };
  battle.on('ammoUsed', ({ unit }) => {
    if (!memberSet.has(unit) || st.bonus >= effCap) return;
    st.used++;
    st.bonus = Math.min(effCap, st.used * per);
    for (const m of members) S.passiveBuff(battle, m, 'bond:laterano:ammo', S.directMods({ atk: st.bonus }));
  });
}

// =====================================================================================================================
// 阿戈尔

// "更靠左和靠上": left first (on the player's own board: mirrored players count from the field's right), then top first —
// row 0 is the BOTTOM row (DESIGN §3), so the top of the board is the highest row index. The order is a board position,
// independent of the members' directions (only "身前" follows each member's `dir`). The devour marks in this order (PRTS
// "从最先部署（更靠左和靠上的）的【阿戈尔】干员开始"; the battle's initial deployment order, Battle.start).
const boardCol = (u) => (u.player && u.player.mirror ? -u.tileC : u.tileC);
const egirOrder = (a, b) => boardCol(a) - boardCol(b) || b.tileR - a.tileR || a.id - b.id;

// 5-tier revives of the battle-start devour's knock-outs: the player's scan 「检测左下到右上哪些鱼睡着了给他复活」 (a
// community report the owner relayed on 2026-10-07, DESIGN §25.22.5) — on the player's own board as the player sees it:
// row 0 is the bottom of the screen (render/projection.js: nearest the camera), col 0 its left; a mirrored player from its
// own left, the field's right, as egirOrder. [ASSUMED] the columns from the left, bottom first inside a column (the
// act-2 positional orders — the deployment and egirOrder — go column by column from the left). The other reading, the
// rows from the bottom with left first inside a row (act 1's deployment order), is
// `a.tileR - b.tileR || boardCol(a) - boardCol(b) || a.id - b.id`; test/content/bonds_core.test.js '阿戈尔 5 (community
// report, 2026-10-07) step 3: …' pins this one (its layout leaves a different member down under each reading).
const egirReviveScan = (a, b) => boardCol(a) - boardCol(b) || a.tileR - b.tileR || a.id - b.id;

/**
 * The battle-start devour window, shared by every player's 阿戈尔 on the field: `passes` = devour passes still to run
 * (one per player with the bond active, counted at install), `depth` > 0 while one resolves, `flush` = the 5-tier
 * players' revive batches, run once the last pass is over.
 */
function egirStart(battle) {
  return S.battleStore(battle, 'bonds:egir:start', () => ({ passes: 0, depth: 0, flush: [] }));
}

/**
 * 联防: an operator forced out at the deployment (carry.down, Battle.start, before battleStart) still stands on its
 * deploy position for the devour (PRTS 盟约记录 最先部署). The forced exit is not a knock-out, so it takes no 5-tier slot.
 */
function egirDownAtStart(battle, u) {
  return S.isOp(u) && !u.alive && u.removeReason === FORCED_EXIT && !!u.carry && u.carry.down === true
    && battle.isDown(u);
}

/**
 * Battle-start devour (research 02 §3.6 algorithm): members in order (further left on the player's own board — the
 * Final Assault right side is mirrored, so its board-left is the field's right — then higher on the board first) mark
 * the operator on the tile in front of them (one step along each member's own direction `dir`), and through marked
 * members the tiles in front of
 * those (chain); never themselves, a unit already marked by them or a unit that marked them. The marker gains the base
 * ATK and block count of everything it marked — the ATK as a 最终加算 (`atkFinal`, PRTS 盟约记录 "该付与来源获得所有标记单位
 * 的基础攻击力（最终加算）和阻挡数"): added after its percentages, so its skill's ATK +% does not scale it (it was `atkFlat`
 * until 0.1.3: 1000 base ATK, +100 %, +2000 devoured gave 6000 instead of 4000; GitHub #165 point 2, PR #176, the owner's
 * decision of 2026-10-06, DESIGN §24.7). Then each mark makes its target lose damage_value HP as a
 * 物理流失 (PRTS 盟约记录: "造成5000点物理流失", 修正 "【吞噬】的物理流失来源为被付与目标自身；单位被【吞噬】击杀时，击杀来源始终为
 * 对应标记的付与来源"; PRTS 作战机制: a 物理流失 "会受到目标当前防御力…影响而相应衰减") — less the target's DEF as a physical hit
 * (its own source: no DEF ignore), then battle.loseHp: no shields, dodge or damage multipliers (DEF-free until 0.1.1); the
 * kill is credited to the marker — in marking order. One 物理流失 per mark ("每个标记令目标受到一次5000点物理流失"): a member
 * in a chain loses one to every 阿戈尔 behind it (DESIGN §25.22.5: an elite 斯卡蒂 behind two of them, 7513 HP at 60
 * layers, loses 2 × 4751). A target knocked out during the pass has its remaining marks cancelled, also when it is back at
 * once (不屈's 立刻重新部署, 埃芒加德 / M3茧甲; the 5-tier revive waits for the last pass, installEgir): PRTS 盟约记录 "目标首次被
 * 击倒后解除自身被付与但还未触发的【吞噬】效果". Only the target's state cancels a mark: a marker knocked out by an earlier
 * mark still resolves its own, credited to it (PRTS names only the target; "击杀来源始终为对应标记的付与来源") — GitHub #165
 * point 3, PR #176, the owner's decision of 2026-10-06; until 0.1.3 a marker off the field gave no further mark.
 * Not modelled: the 流失's own source (PRTS: the target itself) — the hooks see the marker as the source, as for the
 * credit (an open question, DESIGN §24.7).
 * 联防: the operators down since the end of their own combat (forced out by Battle.start) mark, are marked and resolve
 * their marks like standing ones, but nothing resolves on them (below; per players' reports, owner's decision 2026-10-04).
 * Whose operator stands in front does not matter (PRTS "依次吞噬身前一格干员", no own-side limit; the owner's decision of
 * 2026-10-05 after GitHub #140 comment 4): on a shared field (联防, boss) a teammate's operator — standing, or entering
 * 联防 down — is marked like an own one, gives the same base ATK / block count, and the chain goes on through it when it
 * is an 阿戈尔 (S.isMember: its own bonds). Its knock-out is its owner's (their bonds' revives, 不屈 …), credited to the
 * marker as usual. Each devoured operator adds its tier to 阿戈尔 once (IN_BATTLE gain, disabled in 联防 / boss fields).
 * Tokens / devices / empty tiles are never devoured.
 */
function devour(battle, pid, bb, members) {
  // 联防: an operator down at the end of its own combat (carryState.down — Battle.start forced it out right before
  // battleStart, FORCED_EXIT) takes part in the devour as if it stood on its tile, then stays out: it marks in its turn,
  // it is "the unit in front" of another (the chain goes on through it when it is a member), its base ATK / block count
  // for its marker and its own marks resolve (their 物理流失 lands, credited to it as usual); only the marks ON it resolve
  // nothing — it is forced out, so it is never knocked out again, revived or devoured. Per players' reports (community
  // report #3, GitHub #33 item 3), owner's decision 2026-10-04; until 0.1.2 the forced exit came first and the chain broke.
  const downAtStart = (u) => egirDownAtStart(battle, u);
  // Historical text says bottom then left; [ASSUMED] season one's unspecified order follows its deployment.
  const order = members.filter((u) => S.onField(u) || downAtStart(u)).sort(S.isVersionData()
    ? (a, b) => a.tileR - b.tileR || boardCol(a) - boardCol(b) || a.id - b.id : egirOrder);
  // the operator in front, whoever owns it (until 0.1.3 only the player's own): a living one, else one lying there since
  // the 联防 start (carry.down, forced out) — a teammate's included
  const opAtTile = (r, c) => {
    const a = S.allyAt(battle, r, c);
    if (a) return S.isOp(a) && a.alive ? a : null;
    const d = battle.downOn(r, c);
    return d && downAtStart(d) ? d : null;
  };
  const markedBy = new Map(); // marker → [targets]
  const marks = [];
  for (const m of order) {
    const trench = S.itemsOf(m).map((id) => S.buffParams(S.itemRecord(id), 'act1autochess_equip_acarm078_global_buff')).find(Boolean);
    const targets = (u) => S.itemsOf(u).some((id) => S.buffParams(S.itemRecord(id), 'act1autochess_equip_acarm078_global_buff'))
      ? S.N4.map(([dr, dc]) => opAtTile(u.tileR + dr, u.tileC + dc)).filter(Boolean) : [opAtTile(...S.frontTile(u))].filter(Boolean);
    const mine = [];
    const seen = new Set([m]);
    const queue = [m];
    for (let guard = 0; queue.length && guard < 64; guard++) {
      const x = queue.shift();
      for (const t of targets(x)) {
        if (seen.has(t)) continue;
        if ((markedBy.get(t) ?? []).includes(m)) continue;
        seen.add(t);
        mine.push(t);
        // through a marked 阿戈尔 (for the player's own operators: exactly its members; a teammate's by its own bonds)
        if (S.isMember(battle, t, 'egirShip')) queue.push(t);
      }
    }
    markedBy.set(m, mine);
    if (!mine.length) continue;
    let atk = 0, block = 0;
    for (const t of mine) { atk += num(t.base.atk, 0); block += num(t.base.blockCnt, 0); marks.push([m, t]); }
    const mods = {};
    if (trench && S.itemsOf(m).some((id) => id.replace(/_[ab]$/, '') === trench.equip_chess_id)) {
      // [ASSUMED] "等量生命值" uses the victims' base max HP, matching the devour's base ATK/block inheritance.
      mods.hpFlat = mine.reduce((n, t) => n + num(t.base.maxHp), 0);
    }
    if (atk > 0) mods.atkFinal = atk; // 最终加算 (units.js _recalc)
    if (block > 0) mods.blockCnt = block;
    if (Object.keys(mods).length) S.passiveBuff(battle, m, 'bond:egir:devour', mods);
  }
  const amount = num(bb.damage_value, 0);
  const layered = new Set();
  // a target knocked out during the pass = off the field, or in another deployment than when the marks were placed (items
  // deploymentOf: 不屈 and the 复活 of 埃芒加德 / M3茧甲 redeploy it at once; the 5-tier revive did until 0.2.0) — a
  // revived member was standing again when its pending marks used to knock it out a second time and spend every revive
  // at t = 0 (GitHub #33)
  const dep = new Map();
  for (const [, t] of marks) if (!dep.has(t)) dep.set(t, items.deploymentOf(t));
  const knocked = (t) => !t.alive || items.deploymentOf(t) !== dep.get(t);
  for (const [m, t] of marks) {
    // every mark resolves whatever became of its marker — knocked out by an earlier mark (and revived or not), or down
    // since its own combat (downAtStart); a mark on a unit knocked out during the pass, or lying down since the 联防
    // start, resolves nothing (`knocked`: it is off the field)
    if (knocked(t)) continue;
    S.fxOn(battle, 'devour', t, 'bond:egirShip', 'devour', { from: m.id });
    // 无限火力 阿戈尔 325 质变：吞噬不再致死友方——物理流失降为 1 点（被吞目标另有 50% 减伤盾，见
    // installMilestonePerBond 的 bond:rm:egir:fed）
    const msFed = battle.rm && S.bondLayers(battle, pid, 'egirShip') >= 325;
    const dmgAmount = msFed ? 1 : amount;
    // The maintainer's 2026-10-11 联防 carry decision: reconstruct marks/attributes, but do not apply a second
    // opening HP loss (or trigger deaths/revives) to an operator restored from the previous field. Battle.start
    // applies its exact HP ratio and SP after the opening hooks. Fresh units and all other battle kinds still pay.
    const restored = battle.kind === 'unite' && Number.isFinite(t.carry?.hpPct) && t.carry.hpPct > 0;
  // PRTS: devour is physical HP loss sourced by its victim; the mark's owner receives the kill credit.
  if (dmgAmount > 0 && !restored) battle.dealHPLose({ source: t, credit: m, target: t, amount: dmgAmount, type: 'phys', tags: ['bond:egir:devour'] });
    if (!layered.has(t)) {
      layered.add(t);
      S.gainLayers(battle, { playerId: pid, bonds: 'egirShip', n: S.tierOf(t), source: m, reason: 'bond' });
    }
  }
}

function installEgir(battle, pid, bb, members) {
  // HP (every tier): a match-long buff put on the members when the battle is built, so each one is deployed with it
  // (Battle._deploy: full HP of the raised max HP) and the battle-start devour finds it — the community report's step 1,
  // 「第一步给所有鱼加盟约的血量」 (DESIGN §25.22.5: an elite 深巡, 2904 HP and DEF 655, loses 5000 − 655 = 4345 to a mark and
  // stands from 15 layers on, 2904 × 1.50 = 4356). The layers the devour adds raise it one tick later (onLayers; the HP
  // ratio is kept).
  const apply = () => {
    const mods = S.directMods({ hp: num(bb.base_max_hp, 0) + num(bb.max_hp_per_stack, 0) * S.bondLayers(battle, pid, 'egirShip') });
    for (const u of members) S.passiveBuff(battle, u, 'bond:egir', mods);
  };
  apply();
  onLayers(battle, pid, 'egirShip', apply);
  // 5: "前3名【阿戈尔】干员首次被击倒时立刻复活" — 3 slots (bonds.json max_free_respawn_cnt), one per member at most, on its first
  // knock-out ('killed') of the battle; a member never knocked out takes none (GitHub #105, #140 "没被吃的阿戈尔干员也会占用
  // 复活名额"; the owner's decision of 2026-10-05). Which knock-outs take them — a community report the owner relayed on
  // 2026-10-07 (DESIGN §25.22.5): 「第一步给所有鱼加盟约的血量，第二步是开始一个个大鱼吃小鱼，第三步是检测左下到右上哪些鱼睡着了
  // 给他复活」. The members the battle-start devour knocks out wait until every player's devour pass on the field is over
  // (`egirStart`); then those still down are revived by board position (egirReviveScan) while slots last, and the others
  // stay down, their first knock-out spent. A knock-out later in the fight takes a slot left, at once, in time order.
  // Until 0.2.0 the devour's knock-outs took the slots in knock-out order (DESIGN §24.3), so the food knocked out first
  // — often the end of a chain, marked by every 阿戈尔 behind it — took them while a member further left stayed down.
  // Within the window a knock-out is otherwise like any other: 被击倒 triggers fire (克莱门莎, 幽灵鲨 …) and 不屈 rolls
  // (priority 10); a member it redeploys is awake at the scan and takes no slot [ASSUMED: the scan takes the members
  // still down, 「哪些鱼睡着了」]. However many members mark one, its pending marks are cancelled once it is knocked out
  // (devour), so a multi-devoured member spends one slot at most. Its own saver acts first: a kit or item saver that
  // prevents the knock-out is a `fatal` hook (斯卡蒂's DRE-Y −50, kit savers 10 … −60, 坚固维式重锤 PRIO_REVIVE −100), so the
  // unit is never knocked out and no slot is used; a 复活 (M3茧甲 13, 埃芒加德 12 — items reviveNow, a knock-out and a free
  // redeploy since 0.2.0) answers the knock-out before this hook and marks it `revivedBy`: that knock-out is not the
  // member's first either — the slot waits for its first unanswered knock-out (the owner's decision of 2026-10-05: an
  // operator's own revive uses no slot; [ASSUMED] for 埃芒加德, a band, as for M3茧甲, the item revive the owner named).
  // An operator entering 联防 down (FORCED_EXIT) is not knocked out either; a 调和 member counts like any other. Each
  // battle (normal, 联防, boss) counts its own. PRTS: the knocked-out unit's next deployment has 0 redeploy time and 0
  // cost, i.e. it IS knocked out (被击倒 triggers fire) and redeploys where it lies (the engine's rest tile,
  // Battle._layBody: the tile it was knocked out on — a raid-relocated member comes back where it fell —, or its own home
  // when it fell on another board piece's home; PRTS 卫戍协议/帮助 §作战阶段 单位部署) with full HP, SP reset and `deploy`
  // effects (卡西米尔 / 叙拉古). Death priority 11: before 不屈 (10), whose redeploy "also consumes a 复活 charge" — for a
  // knock-out in the fight the slot is always the one used. Until 0.1.3 the slots were fixed at battle start for the
  // first 3 members by position (§23.20); until 0.1.2 the first 3 knocked out took them but a revived member's pending
  // marks could knock it out again (GitHub #33, fixed in devour since).
  const max = reached(battle, pid, 'egirShip', bb.power_bond_char_cnt) ? Math.max(0, Math.floor(num(bb.max_free_respawn_cnt, 0))) : 0;
  const start = egirStart(battle);
  start.passes++;
  battle.on('battleStart', () => {
    start.depth++;
    try {
      devour(battle, pid, bb, members);
    } finally {
      start.depth--;
      if (--start.passes <= 0) for (const flush of start.flush.splice(0)) flush();
    }
  }, { once: true });
  if (!(max > 0)) return;
  const memberOps = new Set(members.filter(S.isOp));
  const knockedOut = new Set(); // members whose first knock-out of this battle has happened
  const batch = []; // members knocked out by a battle-start devour, revived (or not) once every pass is over
  let revives = 0;
  const revive = (u) => {
    if (!battle.redeploy(u, { free: true })) return;
    revives++;
    S.fxOn(battle, 'revive', u, 'bond:egirShip', 'respawn', { n: revives });
  };
  start.flush.push(() => {
    for (const u of batch.splice(0).filter((x) => !x.alive && !x.removed).sort(egirReviveScan)) {
      if (revives >= max) break;
      revive(u);
    }
  });
  battle.on('death', (c) => {
    const u = c.unit;
    if (c.reason !== 'killed' || c.revivedBy || !memberOps.has(u) || knockedOut.has(u)) return;
    knockedOut.add(u);
    if (start.depth > 0) { batch.push(u); return; }
    if (revives >= max || u.alive || u.removed) return;
    revive(u);
  }, { priority: 11 });
}

// =====================================================================================================================
// 叙拉古

/**
 * Does a member's damage instance try the tier-6 proc? PRTS 盟约记录 叙拉古: "※仅在造成普通伤害时尝试造成来源为干员自身的
 * 真实附加伤害和恐惧", "每次造成普通伤害时尝试触发" — 普通伤害 is the attack type NORMAL (PRTS 伤害分类: the default type,
 * group damage included unless it is 溅射), not "a normal attack" (community report 「叙拉古盟约真伤概率数值没有正确递增
 * 成长」, GitHub #79: it rolled on normal attacks only). So skill hits roll — 德克萨斯 剑雨, 缄默德克萨斯's bursts and
 * sword rain, 阿罗玛 S1 / S2, 忍冬 S1 / S2, 伺夜 S3 — and so do 荒芜拉普兰德's S3 drone attacks (PRTS 备注 "不属于普通攻击/
 * 技能直接伤害": neither an attack nor skill damage, still 普通伤害). Not: 溅射 (`isSplash`); 持续伤害 (tags dot / periodic:
 * 荒芜拉普兰德's S3 pulse, PRTS 备注 "持续法术伤害"; 缄默德克萨斯 S1, "伤害分类为法术持续伤害"); 附加伤害 (tag `addition`:
 * 拉普兰德's module, 忍冬's 追凶 — PRTS "法术附加伤害"; item procs and the bonds' riders, own proc included [ASSUMED: 附加,
 * PRTS gives no class]); element damage; 无来源 damage (坚守's thorns); 流失.
 */
function siracusaRolls(dmg) {
  if (!dmg || dmg.isSplash || dmg.sourceless || dmg.type === 'element' || dmg.type === 'elemental') return false;
  const tags = dmg.tags;
  if (!Array.isArray(tags)) return true;
  for (let i = 0; i < tags.length; i++) {
    const t = tags[i];
    if (t === 'dot' || t === 'periodic' || t === 'addition' || t === 'item' || t === 'hpLoss') return false;
    if (typeof t === 'string' && t.startsWith('bond:')) return false;
  }
  return true;
}

function installSiracusa(battle, pid, bb, members) {
  const memberSet = new Set(members);
  const six = reached(battle, pid, 'siracusaShip', bb.power_bond_char_cnt);
  const end = num(bb.end_duration, 0);
  battle.on('deploy', ({ unit }) => {
    if (!memberSet.has(unit)) return;
    const L = S.bondLayers(battle, pid, 'siracusaShip');
    const dur = num(bb.base_duration, 0) + num(bb.duration_per_stack, 0) * L;
    if (!(dur > 0)) return;
    battle.addBuff(unit, { key: 'bond:siracusa', duration: dur, mods: { aspd: num(bb.base_attack_speed, 0) + num(bb.attack_speed_per_stack, 0) * L } });
    if (!six) return;
    unit.mem.siraStealthEnd = Infinity;
    const off = ({ unit: u }) => { u.mem.siraStealthEnd = battle.time; };
    battle.addBuff(unit, { key: 'bond:siracusa:stealth', duration: dur, flags: { stealth: true }, status: 'stealth', onExpire: off, onRemove: off });
  });
  if (!six) return;
  const c = prdConstant(num(bb.prob, 0));
  if (!(c > 0)) return;
  const st = { n: 0 };
  const onDmg = (ctx) => {
    const u = ctx.source, t = ctx.target, dmg = ctx.dmg;
    if (!isEnemyTarget(t) || !siracusaRolls(dmg)) return;
    const hidden = u.s.flags.stealth || battle.time <= num(u.mem.siraStealthEnd, -Infinity) + end + 1e-9;
    if (!hidden) return;
    st.n++;
    if (!(battle.rng() < Math.min(1, c * st.n))) return;
    st.n = 0;
    const amount = num(bb.base_damage, 0) + num(bb.damage_per_stack, 0) * S.bondLayers(battle, pid, 'siracusaShip');
    S.fxOn(battle, 'bondProc', t, 'bond:siracusaShip', 'assassin', { from: u.id, amount });
    if (amount > 0) battle.dealDamage(u, t, { amount, type: 'true', canDodge: false, tags: ['bond:siracusa'] });
    if (t.alive && num(bb.fear, 0) > 0) battle.applyStatus(t, 'fear', { duration: num(bb.fear, 0), source: u });
  };
  for (const u of members) onUnitDamaged(battle, u, onDmg);
}

// =====================================================================================================================
// 卡西米尔

function installKazimierz(battle, pid, bb, members) {
  const st = { deploys: 0 };
  const apply = () => {
    const cap = num(bb.base_max_atk_when_born, 0) + num(bb.max_atk_when_born_per_stack, 0) * S.bondLayers(battle, pid, 'kazimierzShip');
    const bonus = Math.max(0, Math.min(cap, st.deploys * num(bb.atk_when_born, 0)));
    if (!(bonus > 0)) return;
    for (const u of members) S.passiveBuff(battle, u, 'bond:kazimierz', S.directMods({ atk: bonus }));
  };
  battle.on('deploy', ({ unit }) => {
    if (!S.isOp(unit) || unit.ownerId !== pid) return;
    st.deploys++;
    apply();
  });
  onLayers(battle, pid, 'kazimierzShip', apply);
  if (!reached(battle, pid, 'kazimierzShip', bb.power_bond_char_cnt)) return;
  const iv = num(bb.damage_interval, 0), radius = num(bb.range_radius, 0), scale = num(bb.damage_atk_scale, 0), stun = num(bb.stun, 0);
  if (iv > 0 && scale > 0) {
    battle.every(iv, () => {
      for (const m of members) {
        if (!S.onField(m) || !m.blocking || !m.blocking.length) continue;
        const hits = battle.foesInRadius(m.x, m.y, radius);
        if (!hits.length) continue;
        const amount = scale * m.s.atk;
        for (const e of hits) {
          if (!e.alive) continue;
          battle.dealDamage({ source: m, target: e, amount, type: 'true', attackType: 'NORMAL',
            applyWay: 'NONE', dodgeMode: 'ignore', isSplash: true, tags: ['bond:kazimierz'] });
          if (e.alive && stun > 0) battle.applyStatus(e, 'stun', { duration: stun, source: m });
        }
        S.fxOn(battle, 'aoe', m, 'bond:kazimierzShip', 'pulse', { radius, dmgType: 'true', n: hits.length });
      }
    });
  }
  const pure = num(bb.pure_atk_scale, 0);
  if (!(pure > 0)) return;
  const onDmg = (ctx) => {
    const u = ctx.source, t = ctx.target, dmg = ctx.dmg;
    if (!dmg || isHpLoss(dmg) || damageAttackType(dmg) !== 'NORMAL' || dmg.type === 'element'
      || !isEnemyTarget(t) || ownTag(dmg, 'bond:kazimierz')) return;
    if (u.blocking && u.blocking.length) return;
    // [ASSUMED] Retain the legacy damaged-listener timing; PRTS settles class/source, not this relative phase.
    battle.dealDamage({ source: null, credit: u, target: t, amount: pure * u.s.atk, type: 'true',
      attackType: 'ADDITION', applyWay: 'NONE', calculation: 'precomputed', dodgeMode: 'ignore',
      origin: dmg, tags: ['bond:kazimierz'] });
  };
  for (const u of members) onUnitDamaged(battle, u, onDmg);
}

// =====================================================================================================================
// entry points

const INSTALLERS = Object.freeze({
  yanShip: installYan,
  sargonShip: installSargon,
  victoriaShip: installVictoria,
  kjeragShip: installKjerag,
  lateranoShip: installLaterano,
  egirShip: installEgir,
  siracusaShip: installSiracusa,
  kazimierzShip: installKazimierz,
});

export function install(battle) {
  if (!battle || !Array.isArray(battle.players)) return;
  for (const p of battle.players) {
    const pid = p.playerId;
    if (!p.bonds || typeof p.bonds !== 'object') continue;
    for (const [bondId, fn] of Object.entries(INSTALLERS)) {
      if (!S.bondActive(battle, pid, bondId)) continue;
      const bb = bondBb(bondId);
      if (!bb) continue;
      const members = S.bondMembers(battle, pid, bondId);
      if (!members.length) continue;
      fn(battle, pid, bb, members);
    }
    // 随机模式 (娱乐模式, shared/randomMode.js bonds): the high-frequency layer triggers — every player, after its
    // own bonds installed (the counters read the active-bond state). No-op outside randomMode (battle.rm null).
    if (battle.rm && battle.rm.rmBonds) {
      installRandomLayers(battle, pid);
      // 无限火力 高层数质变（盟约里程碑 325 / 799）：通用攻速/溅射 + 各盟约专属质变
      installMilestones(battle, pid);
      // 无限火力 模组（effect:rm_mod，寻呼模块装备时加）：装备干员永久 buff + 复活一次
      installRmMods(battle, pid);
    }
  }
}

// =====================================================================================================================
// 随机模式 盟约高频叠层 (RANDOM_MODE.bonds — battle.rm.rmBonds; all gains go through S.gainLayers, so 联防 / boss
// fields with layerGainsEnabled:false stay no-ops exactly like every other in-battle gain)

/** rank of a killed enemy: a 精英怪 (ELITE / BOSS rank) for the 炎 trigger; everything else is a 杂兵 for 助力. */
const isEliteRank = (e) => !!e && (e.isBoss || e.def?.rank === 'ELITE' || e.def?.rank === 'BOSS');

function installRandomLayers(battle, pid) {
  const cfg = battle.rm.rmBonds || {};
  const yan = cfg.yan || null;
  const laterano = cfg.laterano || null;
  const egir = cfg.egir || null;
  const victoria = cfg.victoria || null;
  const kjerag = cfg.kjerag || null;
  const deput = cfg.deput || null;
  const memberIds = (bondId) => new Set(S.bondMembers(battle, pid, bondId).map((u) => u.id));

  // ---- 通用：每击杀一个敌人，击杀干员所在的（已激活）盟约各 +killsPerLayer 层（RANDOM_MODE.bonds.killsPerLayer）----
  const killsPerLayer = Number(cfg.killsPerLayer) > 0 ? Math.floor(cfg.killsPerLayer) : 0;
  if (killsPerLayer > 0) {
    battle.on('kill', ({ killer, victim }) => {
      if (!killer || killer.side !== 'ally' || killer.ownerId !== pid || killer.kind !== 'op') return;
      if (!victim || victim.side !== 'enemy') return;
      const bonds = S.unitBonds(killer);
      if (!bonds || !bonds.length) return;
      for (const bondId of bonds) {
        if (!S.bondActive(battle, pid, bondId)) continue;
        S.gainLayers(battle, { playerId: pid, bonds: bondId, n: killsPerLayer, source: killer, reason: 'bond' });
      }
    }, { priority: 450 });
  }

  // ---- 【炎】: 炎干员每释放 2 次技能 +1（perSkill 0.5 累加，避免小数层被 floor 掉）；击破精英怪 +5（任意我方单位击杀均可）----
  if (yan && (yan.perSkill > 0 || yan.perEliteKill > 0)) {
    const yanIds = () => memberIds('yanShip');
    if (yan.perSkill > 0) {
      const stY = { casts: 0 };
      battle.on('skillStart', ({ unit }) => {
        if (!yanIds().has(unit?.id) || !S.bondActive(battle, pid, 'yanShip')) return;
        stY.casts += yan.perSkill;
        if (stY.casts >= 1) {
          const n = Math.floor(stY.casts);
          stY.casts -= n;
          S.gainLayers(battle, { playerId: pid, bonds: 'yanShip', n, source: unit, reason: 'bond' });
        }
      });
    }
    if (yan.perEliteKill > 0) {
      battle.on('kill', ({ killer, victim }) => {
        if (!killer || killer.side !== 'ally' || killer.ownerId !== pid || !isEliteRank(victim)) return;
        if (!S.bondActive(battle, pid, 'yanShip')) return;
        S.gainLayers(battle, { playerId: pid, bonds: 'yanShip', n: yan.perEliteKill, source: killer, reason: 'bond' });
      }, { priority: 500 });
    }
  }

  // ---- 【拉特兰】: 全队每消耗 5 发技能弹药 +1 ----
  if (laterano && laterano.ammoPerLayer > 0) {
    const st = { used: 0 };
    battle.on('ammoUsed', ({ unit }) => {
      if (!unit || unit.ownerId !== pid || !S.bondActive(battle, pid, 'lateranoShip')) return;
      st.used++;
      if (st.used % laterano.ammoPerLayer === 0) {
        S.gainLayers(battle, { playerId: pid, bonds: 'lateranoShip', n: 1, source: unit, reason: 'bond' });
      }
    });
  }

  // ---- 【阿戈尔】: 每击倒 2~3 只怪物 +1（killsPerLayer=2 + killsPerLayerCycle=3 的锯齿节奏：杀 2 只 +1、再杀
  // 1 只（第 3 只）+1、再杀 2 只 +1……平均 2.5 杀/层；吞噬等阶叠层保留：devour 自己的 gainLayers 不动）----
  if (egir && egir.killsPerLayer > 0) {
    const st = { kills: 0, cycle: 0 };
    const egirNeed = () => {
      // 锯齿：第 0 层要 2 杀，第 1 层要 1 杀（cycle 长 3 = 2+1），循环
      const kpl = Math.max(1, Math.floor(egir.killsPerLayer));
      const cyc = Number.isFinite(egir.killsPerLayerCycle) && egir.killsPerLayerCycle >= kpl ? Math.floor(egir.killsPerLayerCycle) : kpl;
      return st.cycle % 2 === 0 ? kpl : Math.max(1, cyc - kpl);
    };
    battle.on('kill', ({ killer, victim }) => {
      if (!killer || killer.side !== 'ally' || killer.ownerId !== pid || !victim || victim.side !== 'enemy') return;
      if (!S.bondActive(battle, pid, 'egirShip')) return;
      st.kills++;
      if (st.kills >= egirNeed()) {
        st.kills = 0;
        st.cycle++;
        S.gainLayers(battle, { playerId: pid, bonds: 'egirShip', n: 1, source: killer, reason: 'bond' });
      }
    }, { priority: 500 });
  }

  // ---- 【维多利亚】: 携带装备的维多利亚干员每造成 15 次伤害 +1（原伤害乘算不动；25 层掉重锤在 prep 侧 payHammers）----
  if (victoria && victoria.hitsPerLayer > 0) {
    const vicArmed = () => {
      const out = new Set();
      for (const m of S.bondMembers(battle, pid, 'victoriaShip')) if (S.itemsOf(m).length >= 1) out.add(m.id);
      return out;
    };
    const st = { hits: 0 };
    for (const u of S.bondMembers(battle, pid, 'victoriaShip')) {
      onUnitHit(battle, u, (c) => {
        if (!isEnemyTarget(c.target) || !c.dmg) return;
        if (!vicArmed().has(u.id) || !S.bondActive(battle, pid, 'victoriaShip')) return;
        st.hits++;
        if (st.hits % victoria.hitsPerLayer === 0) {
          S.gainLayers(battle, { playerId: pid, bonds: 'victoriaShip', n: 1, source: u, reason: 'bond' });
        }
      });
    }
  }

  // ---- 【谢拉格】: 场上每 1 名敌人被冻结或死于冻结 +1 ----
  if (kjerag && kjerag.perFreeze > 0) {
    battle.on('statusApplied', ({ target, status }) => {
      if (status !== 'freeze' || !isEnemyTarget(target)) return;
      if (!S.bondActive(battle, pid, 'kjeragShip')) return;
      S.gainLayers(battle, { playerId: pid, bonds: 'kjeragShip', n: kjerag.perFreeze, source: null, reason: 'bond' });
    });
    battle.on('kill', ({ killer, victim }) => {
      if (!victim || victim.side !== 'enemy' || !victim.s.flags.freeze) return;
      if (!S.bondActive(battle, pid, 'kjeragShip')) return;
      S.gainLayers(battle, { playerId: pid, bonds: 'kjeragShip', n: kjerag.perFreeze, source: killer || null, reason: 'bond' });
    }, { priority: 500 });
  }

  // ---- 【助力】: 每击杀 40 只杂兵 → 当前所有已激活的核心盟约层数 +10 ----
  if (deput && deput.killsPerPulse > 0 && deput.pulseLayers > 0) {
    const st = { kills: 0 };
    battle.on('kill', ({ killer, victim }) => {
      if (!killer || killer.side !== 'ally' || killer.ownerId !== pid || !victim || victim.side !== 'enemy') return;
      if (!S.bondActive(battle, pid, 'deputShip')) return;
      st.kills++;
      if (st.kills % deput.killsPerPulse !== 0) return;
      const actives = S.activeBondIds(battle, pid).filter((id) => S.isCoreBond(id));
      if (actives.length) {
        S.gainLayers(battle, { playerId: pid, bonds: actives, n: deput.pulseLayers, source: killer, reason: 'bond' });
      }
    }, { priority: 600 });
  }

  // ---- per-player kill counter shared by 炎/阿戈尔/助力: single 'kill' listener per bond would be cleaner, but the
  //      triggers differ (elite vs any vs pulse cadence), so each keeps its own listener above (priorities 500/600 —
  //      after enemies.js' own kill dispatch at 1000, before nothing in particular matters here).
}

/**
 * 维多利亚 hammer milestones: every `layer` layers pay `count` item(s) of `pool` once (counter = milestones paid).
 * A bond effect, so it pays only while 维多利亚 is active (official tip "叠加的盟约…只有在盟约被激活时才会发挥作用");
 * milestones crossed while it was inactive ("无需激活" sources such as 烛煌) are paid as soon as it lights up — the
 * onActiveBonds hook of the recompute that activated it, e.g. placing the third member in prep (the maintainer's report
 * of the official game, 2026-10-15; research 02 §3.3 / §8 Q7: the payout counts layers added while inactive) — and
 * the hooks below catch up anything a capped nested dispatch skipped; same rule as 远见 / 奇迹 (addon/meta.js).
 */
export function payHammers(ctx) {
  if (!ctx.bondActive('victoriaShip')) return 0;
  const p = S.buffParams(ctx.data?.bonds?.victoriaShip ?? S.bondRecord('victoriaShip'), VICTORIA_REWARD_KEY);
  // 随机模式 (RANDOM_MODE.bonds.victoria.hammerPerLayers — RANDOM_MODE imported here; ctx.randomMode is the match's
  // flag): 每 25 层在整备区自动掉 1 件维式重锤（prep 侧触发，替换官方的 layer 步长）
  let step = Math.floor(num(p?.layer, 0));
  if (typeof ctx.randomMode === 'function' ? ctx.randomMode() : false) {
    const rmStep = Math.floor(num(RM_BONDS?.victoria?.hammerPerLayers, 0));
    if (rmStep > 0) step = rmStep;
  }
  if (!p || !(step > 0)) return 0;
  const due = Math.floor(ctx.layers('victoriaShip') / step);
  // [ASSUMED] DESIGN §32.5: each milestone pays at most the official `count` cap. Official count is 1.
  const count = Math.min(bbCap('count'), Math.max(0, Math.floor(num(p.count, 1))));
  let granted = 0;
  // re-read the counter every milestone: grantItem dispatches onGain, which re-enters this function (nested payments
  // must not be paid twice by the outer loop)
  for (let guard = 0; guard < 100; guard++) {
    const paid = ctx.counter(VICTORIA_COUNTER);
    if (paid >= due) break;
    ctx.setCounter(VICTORIA_COUNTER, paid + 1);
    for (let i = 0; i < count; i++) {
      const id = ctx.rollItem({ pool: p.pool });
      // onPrepEnd: grantItem stows this and does not merge until the next prep start, so a second copy does not
      // take an equipped hammer off for the fight (effectsMeta _deferItemMerge). [ASSUMED] every item that hook grants.
      if (id && ctx.grantItem(id, { source: 'bond:victoriaShip' })) granted++;
    }
  }
  if (granted && typeof ctx.toast === 'function') ctx.toast(msg('【维多利亚】获得{n}件维式重锤', { n: granted }), 'info');
  return granted;
}

/**
 * Hooks on which owed hammers are (caught up and) paid; onLayers only for 维多利亚's own gains; onActiveBonds when the
 * active set changes (the bond lighting up — payHammers reads the counter, so the hammer of a milestone comes once
 * however often the bond goes off and on again).
 */
const HAMMER_HOOKS = Object.freeze(['onLayers', 'onActiveBonds', 'onRoundStart', 'onPrepStart', 'onPrepEnd', 'onBuy', 'onGain', 'onSold', 'onMerge']);

export function registerMeta(registry) {
  const prev = typeof registry.get === 'function' ? registry.get('bond:victoriaShip') : null;
  const handler = { ...(prev || {}) };
  for (const hook of HAMMER_HOOKS) {
    const before = prev && typeof prev[hook] === 'function' ? prev[hook] : null;
    handler[hook] = function hammers(ctx, ev) {
      if (before) before.call(this, ctx, ev);
      if (hook === 'onLayers' && !(ev && ev.bondId === 'victoriaShip')) return;
      payHammers(ctx);
    };
  }
  registry.bond('victoriaShip', handler);
}

// =====================================================================================================================
// 随机模式 (无限火力) 高层数质变（盟约里程碑 325 / 799）—— installMilestones。
//
// 通用层（RANDOM_MODE.milestones）：
//   * aspd:    达到阈值(325→+50 / 799→+100)的盟约，其阵营干员永久获得对应攻速加成（passiveBuff, 层数变化时刷新）。
//   * splash:  799 时该阵营干员的普通攻击附带范围伤害（命中点半径 1.5 内其它敌人受 100% 伤害，isSplash 防递归）。
//
// 盟约专属层（按 bonds.milestones 表逐项实现，见各 install 分支注释；数值都来自下表，便于调参）：
const MS = RM_BONDS_CFG.milestones || {};
const MS_ASPD = MS.aspd || {};
const MS_SPLASH = MS.splash || {};

/** 玩家已激活盟约里达到阈值 `t` 的盟约 id 列表（任一盟约达到即激活其阵营的通用质变）。 */
function bondsAtLeast(battle, pid, t) {
  const out = [];
  for (const bondId of S.activeBondIds(battle, pid)) {
    if (S.bondLayers(battle, pid, bondId) >= t) out.push(bondId);
  }
  return out;
}

/**
 * 高层数质变：通用攻速 / 溅射（ thresholds 325 / 799，RANDOM_MODE.milestones）。
 * 每个玩家安装一次；层数变化时重算（onLayers 管道）。已激活盟约达到阈值 → 其阵营干员获得对应 buff。
 */
function installMilestones(battle, pid) {
  const MS_KEY_A = 'bond:rm:milestone:aspd';
  const MS_KEY_S = 'bond:rm:milestone:splash';
  const announced = new Set();
  const apply = () => {
    // 攻速：逐阈值取最高档（799 覆盖 325 的加成——两档叠加取 799 档）
    for (const u of S.playerOps(battle, pid, { fieldOnly: false })) {
      let aspd = 0;
      for (const bondId of S.unitBonds(u)) {
        if (!S.bondActive(battle, pid, bondId)) continue;
        const L = S.bondLayers(battle, pid, bondId);
        for (const [t, add] of Object.entries(MS_ASPD)) {
          if (L >= Number(t) && Number(add) > aspd) aspd = Number(add);
        }
      }
      if (aspd > 0) S.passiveBuff(battle, u, MS_KEY_A, { aspd });
      else battle.removeBuff(u, MS_KEY_A);
    }
  };
  apply();
  for (const bondId of S.activeBondIds(battle, pid)) onLayers(battle, pid, bondId, apply);
  // 里程碑达成播报（每档每盟约一次）
  for (const bondId of S.activeBondIds(battle, pid)) {
    onLayers(battle, pid, bondId, () => {
      const L = S.bondLayers(battle, pid, bondId);
      for (const [t, add] of Object.entries(MS_ASPD)) {
        const k = `${bondId}:${t}`;
        if (L >= Number(t) && !announced.has(k)) {
          announced.add(k);
          const rec = S.bondRecord(bondId);
          S.fxOn(battle, 'bondMilestone', null, `bond:${bondId}`, 'milestone', { layers: L, aspd: Number(add), name: rec && rec.name });
        }
      }
    });
  }
  // 溅射（799）：该阵营干员的普攻命中后，命中点半径 radius 内其它敌人受 scale 倍伤害（不再溅射的溅射）
  const splashCfg = MS_SPLASH[799] || MS_SPLASH[Object.keys(MS_SPLASH)[0]] || null;
  if (splashCfg && Number(splashCfg.radius) > 0) {
    const radius = Number(splashCfg.radius);
    const scale = Number(splashCfg.scale) || 1;
    const splashers = new Set();
    // 重入护栏：一次溅射引发的处理链中不再触发新的溅射（弹道 onHit → hit → splash → dealDamage → hit …会无限
    // 递归；guard 在进入时压栈、退出时弹栈，栈非空 = 正在一次溅射里，跳过）
    let splashing = 0;
    const refresh = () => {
      splashers.clear();
      for (const bondId of S.activeBondIds(battle, pid)) {
        if (S.bondLayers(battle, pid, bondId) < 799) continue;
        for (const u of S.bondMembers(battle, pid, bondId)) splashers.add(u.id);
      }
    };
    refresh();
    for (const bondId of S.activeBondIds(battle, pid)) onLayers(battle, pid, bondId, refresh);
    battle.on('hit', (c) => {
      if (splashing > 0) return; // 重入：溅射链里不再溅射
      const u = c.source;
      if (!u || u.ownerId !== pid || !splashers.has(u.id)) return;
      const t = c.target;
      if (!isEnemyTarget(t) || !c.dmg || c.dmg.isSplash || c.dmg.cancel) return;
      const amount = c.dmg.amount * scale;
      if (!(amount > 0)) return;
      splashing++;
      try {
        for (const e of battle.foesInRadius(t.x, t.y, radius)) {
          if (e === t || !e.alive) continue;
          battle.dealDamage(u, e, { amount, type: c.dmg.type, canDodge: false, isSplash: true, tags: ['bond:rm:milestone'] });
        }
      } finally {
        splashing--;
      }
    });
  }
  // 盟约专属质变
  installMilestonePerBond(battle, pid);
}

/**
 * 盟约专属质变（325 / 799）。实现按需求文档（2026-10-10 无限火力高层数质变）逐盟约落地；
 * 效果常驻（thresholds 达成后整场生效），数值不进 data 表（娱乐模式专属）。
 */
function installMilestonePerBond(battle, pid) {
  const L = (bondId) => S.bondLayers(battle, pid, bondId);
  const active = (bondId) => S.bondActive(battle, pid, bondId);

  // ---- 阿戈尔 ----
  if (active('egirShip')) {
    const members = () => S.bondMembers(battle, pid, 'egirShip');
    // 325: 吞噬不再致死友方（battleStart devour 的 loseHp 拦截：改为 1 点真伤）+ 被吞目标 50% 减伤
    if (L('egirShip') >= 325) {
      battle.on('battleStart', () => {
        for (const u of S.playerOps(battle, pid)) {
          S.passiveBuff(battle, u, 'bond:rm:egir:fed', { dmgTakenMul: 0.5 });
        }
      }, { once: true, priority: -200 });
    }
    // 799: 全图真伤波浪（普攻转化）+ 致命伤无条件满血复活 + 复活爆炸
    if (L('egirShip') >= 799) {
      const revived = new Set();
      battle.on('fatal', (c) => {
        const u = c.unit;
        if (!u || u.side !== 'ally' || u.ownerId !== pid || !members().some((m) => m.id === u.id)) return;
        if (revived.has(u.id)) return; // 每场每单位一次（防无限复活死循环）
        c.prevented = true;
        revived.add(u.id);
        u.hp = Math.max(1, u.s.maxHp);
        u.markDirty();
        S.fxOn(battle, 'revive', u, 'bond:egirShip', 'ascension', {});
        // 复活爆炸：全图敌人受自身最大生命 500% 物理流失
        const boom = 5 * u.s.maxHp;
        for (const e of [...battle.enemies]) {
          if (!e.alive) continue;
          battle.loseHp(e, boom, { source: u, tags: ['bond:egirShip:ascension'] });
        }
      }, { priority: -90 });
    }
  }

  // ---- 谢拉格 ----
  if (active('kjeragShip')) {
    const members = () => S.bondMembers(battle, pid, 'kjeragShip');
    // 325: 冻结判定无视免疫（对 Boss 强制生效）+ 冻结目标 -70% def/res
    if (L('kjeragShip') >= 325) {
      // 冻结目标减防减抗：statusApplied 后补一个脆弱 buff
      battle.on('statusApplied', (c) => {
        if (c.status !== 'freeze' || !isEnemyTarget(c.target)) return;
        if (!members().some((m) => m.ownerId === pid)) return; // 本玩家的冻结来源不可考，简化为全队
        battle.addBuff(c.target, { key: 'bond:rm:kjerag:shatter', mods: { defFlat: -Math.floor(c.target.s.def * 0.7), resFlat: -Math.floor(c.target.s.res * 0.7) } });
      });
    }
    // 799: 冻结伤害 ×5 + 低血量即死（对 Boss 免疫）——经由成员的 hit hook（shared depth 防处决链递归）
    if (L('kjeragShip') >= 799) {
      let depth = 0;
      const onHit = (u) => (c) => {
        if (depth > 0) return;
        const t = c.target;
        if (!isEnemyTarget(t) || !c.dmg || c.dmg.cancel) return;
        if (!t.s.flags.freeze) return;
        c.dmg.mul *= 5;
        // 即死碎裂：只对 NORMAL 杂兵保留（精英/领袖/Boss 免疫）；豁免单击封顶
        const isBossUnit = t.isBoss || t.tag === 'boss' || t._budgetClass === 'boss';
        const isElite = t._budgetClass === 'elite' || t.def?.rank === 'ELITE';
        if (t.alive && !isBossUnit && !isElite && t.hp / Math.max(1, t.s.maxHp) < 0.25) {
          // 即死碎裂：直接真伤清算（绕过防御；杂兵也生效）；豁免单击封顶（tags 匹配 dealDamage 豁免表）
          depth++;
          try {
            battle.dealDamage(u, t, { amount: t.hp + 1, type: 'true', canDodge: false, tags: ['bond:rm:kjerag:shatter'] });
          } finally { depth--; }
        }
      };
      for (const u of members()) onUnitHit(battle, u, onHit(u));
    }
  }

  // ---- 炎 ----
  if (active('yanShip')) {
    // 325: 炎佑全属性 100% 继承 + 免疫 + 80% 减伤 —— 通过修改 yanyouShare 的乘区（spawnYanyou 之前改）
    if (L('yanShip') >= 325) {
      // yanyouShare 是模块函数；用 buff 兜底：battleStart 后给所有 bondYan token 加减伤
      battle.on('battleStart', () => {
        battle.after(0.1, () => {
          for (const u of battle.allyUnits) {
            if (!u.alive || !u.mem.bondYan) continue;
            S.passiveBuff(battle, u, 'bond:rm:yan:yanyou', { dmgTakenMul: 0.2 });
          }
        });
      }, { once: true, priority: 200 });
    }
    // 799: 技能期间 100% 穿透 —— 成员 hit hook（补 pierce tag：无限火力单击封顶豁免识别用）
    if (L('yanShip') >= 799) {
      const onHit = (u) => (c) => {
        if (!c.dmg || c.dmg.cancel) return;
        if (!u.skill || !u.skill.active || !u.skill.isTimed) return;
        c.dmg.defIgnorePct = 1;
        c.dmg.resIgnorePct = 1;
        c.dmg.tags = Array.isArray(c.dmg.tags) ? [...c.dmg.tags, 'bond:rm:yan:pierce'] : ['bond:rm:yan:pierce'];
      };
      for (const u of S.bondMembers(battle, pid, 'yanShip')) onUnitHit(battle, u, onHit(u));
    }
  }

  // ---- 萨尔贡 ----
  if (active('sargonShip')) {
    const members = () => S.bondMembers(battle, pid, 'sargonShip');
    // 325: 3 人即享 6 人加成（aspd 与 atk）+ 增益常驻不衰退
    if (L('sargonShip') >= 325) {
      const ASPD = 120; // 原 6 人 base_attack_speed 量级
      battle.on('skillStart', ({ unit }) => {
        if (!members().some((m) => m.id === unit?.id)) return;
        for (const m of members()) {
          if (!S.onField(m)) continue;
          battle.addBuff(m, { key: 'bond:rm:sargon:perpetual', mods: { aspd: ASPD } }); // 无 duration = 常驻
        }
      });
    }
    // 799: 技能期间技力正常回复 + 技能结束回满技力
    if (L('sargonShip') >= 799) {
      const memberSet = () => new Set(members().map((m) => m.id));
      battle.on('skillStart', ({ unit }) => {
        const s = unit && unit.skill;
        if (!s || !memberSet().has(unit.id)) return;
        s._rmSargonIgnoreActive = true; // gainSp 的活动期不回技判断旁路（skills.js 读取）
      });
      battle.on('skillEnd', ({ unit }) => {
        const s = unit && unit.skill;
        if (!s || !memberSet().has(unit.id)) return;
        s._rmSargonIgnoreActive = false;
        s.sp = s.spCost;
        s.charges = s.maxCharges;
        s._normalize();
      });
    }
  }

  // ---- 维多利亚 ----
  if (active('victoriaShip')) {
    const members = () => S.bondMembers(battle, pid, 'victoriaShip');
    const refresh325 = () => {
      if (L('victoriaShip') < 325) return;
      // 未带装备者视为带满阶重锤（dmgDealtMul 同带装）+ 每件在场重锤全阵营 +50 攻速
      let hammers = 0;
      for (const u of S.playerOps(battle, pid, { fieldOnly: true })) hammers += S.itemsOf(u).filter((id) => String(id).includes('hammer')).length;
      const aspd = hammers * 50;
      for (const u of members()) {
        const armed = S.itemsOf(u).length >= 1;
        if (!armed) S.passiveBuff(battle, u, 'bond:rm:vic:virtual', { dmgDealtMul: 2.0 });
        if (aspd > 0) S.passiveBuff(battle, u, 'bond:rm:vic:hammeraspd', { aspd });
        else battle.removeBuff(u, 'bond:rm:vic:hammeraspd');
      }
    };
    refresh325();
    onLayers(battle, pid, 'victoriaShip', refresh325);
    // 799: 重锤携带者伤害 ×1.5 独立乘区 + 攻击全屏震波（战栗+眩晕）
    if (L('victoriaShip') >= 799) {
      const onHit = (u) => (c) => {
        const t = c.target;
        if (!isEnemyTarget(t) || !c.dmg || c.dmg.cancel || c.dmg.isSplash) return;
        if (S.itemsOf(u).length < 1) return;
        c.dmg.mul *= 1.5;
        // 震波：命中点半径 2.5 内敌人 5s 战栗 + 1s 眩晕
        for (const e of battle.foesInRadius(t.x, t.y, 2.5)) {
          if (!e.alive) continue;
          battle.applyStatus(e, 'tremble', { duration: 5, source: u });
          battle.applyStatus(e, 'stun', { duration: 1, source: u, force: true });
        }
      };
      for (const u of members()) onUnitHit(battle, u, onHit(u));
    }
  }

  // ---- 拉特兰 ----
  if (active('lateranoShip')) {
    const members = () => S.bondMembers(battle, pid, 'lateranoShip');
    const latCfg = battle.rm && battle.rm.rmBonds ? battle.rm.rmBonds.laterano : null;
    // 圣光统计（真实/虚拟分开；result.budget.laterano 输出）
    const holy = { realTriggers: 0, realDmg: 0, virtualTriggers: 0, virtualDmg: 0, alternation: 0 };
    if (battle._rmLaterano == null) battle._rmLaterano = holy; else Object.assign(battle._rmLaterano, holy);
    const lastHolyAt = new Map(); // unit.id → battle.time（0.3s 内置冷却）
    const fireHoly = (u, virtual) => {
      const L799 = Math.max(0, L('lateranoShip'));
      const scale = (latCfg?.holyAtkScale ?? 5);
      let amount = scale * u.s.atk * (1 + L799 / 799);
      // 物法交替（alternateAt799）：圣光在物理/法术伤害间交替（全局交替计数），799 层起伤害 ×alternateMul
      let type = 'true';
      if (latCfg?.alternateAt799) {
        const alt = holy.alternation++;
        type = alt % 2 === 0 ? 'phys' : 'arts';
        amount *= (latCfg.alternateMul ?? 2);
      }
      for (const e of [...battle.enemies]) {
        if (!e.alive) continue;
        battle.dealDamage(u, e, { amount, type, canDodge: false, tags: ['bond:rm:laterano:holy'] });
      }
      if (virtual) { holy.virtualTriggers++; holy.virtualDmg += amount; }
      else { holy.realTriggers++; holy.realDmg += amount; }
    };
    // ammoBonusExempt 补偿：豁免技能不吃 325 ×3 / 799 返还，弹药与原版一致——改为 dmgDealtMul 补偿
    // （325 ×1.5 / 799 ×2），并延续到 onEnd 的轰炸尾部窗口（蕾缪安 shell 10s），保证结束效果也吃到补偿。
    const COMP_KEY = 'bond:rm:laterano:ammoComp';
    const COMP_TAIL = 10;
    const compMulOf = () => { const Lv = L('lateranoShip'); return Lv >= 799 ? 2 : Lv >= 325 ? 1.5 : 1; };
    const isExempt = (sk) => !!(sk && sk.spec && sk.spec.ammoBonusExempt);
    battle.on('skillStart', ({ unit, skill }) => {
      if (!isExempt(skill) || !members().some((m) => m.id === unit?.id)) return;
      const mul = compMulOf();
      if (mul > 1) battle.addBuff(unit, { key: COMP_KEY, mods: { dmgDealtMul: mul }, source: unit, visible: true });
    }, { priority: -30 });
    battle.on('skillEnd', ({ unit, skill }) => {
      if (!isExempt(skill) || !members().some((m) => m.id === unit?.id)) return;
      const b = unit.findBuff(COMP_KEY);
      if (b) { b.duration = COMP_TAIL; b.timeLeft = COMP_TAIL; } // 延续到轰炸结束
    }, { priority: -30 });
    // 325: 非弹药干员视为弹药模组（攻击叠攻）+ 弹药容量 +200%（ammoBonusExempt 技能不吃容量加成）+ 虚拟弹药每 5 次附加 1.5×ATK 真伤
    if (L('lateranoShip') >= 325) {
      const virtualCount = new Map(); // unit.id → 虚拟命中计数
      battle.on('skillStart', ({ unit, skill }) => {
        if (!members().some((m) => m.id === unit?.id) || !skill) return;
        const mul = 1 + 2; // +200%
        if (skill.kind === 'ammo' && skill.ammoLeft > 0 && !skill.spec?.ammoBonusExempt) {
          const n = Math.floor(skill.ammoLeft * mul);
          if (n > skill.ammoLeft) skill.ammoLeft = n;
        } else if (skill.kind !== 'ammo') {
          // 非弹药技能：给 unit 记弹药模组标记——攻击命中视为消耗 1 发弹药（ammoUsed hook 模拟）
          if (!unit.mem.rmLateranoVirtual) {
            unit.mem.rmLateranoVirtual = true;
            onUnitHit(battle, unit, (c) => {
              if (!isEnemyTarget(c.target) || !c.dmg || !c.dmg.isAttack) return;
              battle.emit('ammoUsed', { unit, left: 0, skill: null, virtual: true });
              // 虚拟弹药每 virtualPerHits 次，下一次攻击附加 virtualAtkScale × ATK 真伤
              const n = (virtualCount.get(unit.id) || 0) + 1;
              virtualCount.set(unit.id, n);
              if (n >= (latCfg?.virtualPerHits ?? 5) && unit.alive) {
                virtualCount.set(unit.id, 0);
                if (c.target && c.target.alive) {
                  battle.dealDamage(unit, c.target, { amount: (latCfg?.virtualAtkScale ?? 1.5) * unit.s.atk, type: 'true', canDodge: false, tags: ['bond:rm:laterano:virtual'] });
                }
              }
            });
          }
        }
      }, { priority: -20 });
    }
    // 799: 90% 概率不消耗弹药（ammoBonusExempt 不返还）+ 圣光（真实 15% / 虚拟 5%，单干员 0.3s CD）
    if (L('lateranoShip') >= 799) {
      // 物理法术双重伤害：拉特兰成员的攻击在物理/法术间交替，799 层起伤害 ×alternateMul（配置 RANDOM_MODE.bonds.laterano）
      if (latCfg && latCfg.alternateAt799) {
        battle.on('hit', (c) => {
          const u = c.source;
          if (!u || u.side !== 'ally' || !members().some((m) => m.id === u.id)) return;
          if (!c.dmg || c.dmg.cancel) return;
          if (!c.dmg.isAttack && !c.dmg.isSkill) return;
          if (Array.isArray(c.dmg.tags) && c.dmg.tags.some((tg) => tg === 'bond:rm:laterano:holy' || tg === 'bond:rm:laterano:virtual')) return;
          const alt = (u.mem.latDual = (u.mem.latDual || 0) + 1);
          c.dmg.type = alt % 2 === 0 ? 'phys' : 'arts';
          c.dmg.mul = (Number.isFinite(c.dmg.mul) ? c.dmg.mul : 1) * (latCfg.alternateMul ?? 2);
        }, { priority: 5 });
      }
      battle.on('ammoUsed', (c) => {
        const u = c.unit;
        if (!u || u.ownerId !== pid || !members().some((m) => m.id === u.id)) return;
        const cd = latCfg?.holyCd ?? 0.3;
        const now = battle.time;
        if (c.virtual) {
          // 虚拟弹药：不参与返还；可判圣光（holyChanceVirtual，与真实弹药共用同一 CD）
          if (battle.rng() < (latCfg?.holyChanceVirtual ?? 0.05) && (lastHolyAt.get(u.id) ?? -Infinity) <= now - cd) {
            lastHolyAt.set(u.id, now);
            fireHoly(u, true);
          }
          return;
        }
        if (battle.rng() < 0.9 && !c.skill?.spec?.ammoBonusExempt) {
          // 不消耗：还回去一发（豁免技能不返还——弹药数与原版一致）
          if (c.skill && Number.isFinite(c.left) && c.skill.ammoLeft != null) c.skill.ammoLeft++;
        }
        // 圣光：每次 ammoUsed 判定（无论是否被返还）；真实弹药 holyChance
        if (battle.rng() < (latCfg?.holyChance ?? 0.15) && (lastHolyAt.get(u.id) ?? -Infinity) <= now - cd) {
          lastHolyAt.set(u.id, now);
          fireHoly(u, false);
        }
      }, { priority: -50 });
    }
  }
}

/**
 * 无限火力 模组（RANDOM_MODE.opening.modBuff；prep 侧 builtinMeta 在寻呼模块装备时加 effect:rm_mod，
 * params.uid = 装备干员的 uid）。战斗安装：给对应 uid 的干员永久 buff——生命 ×hpMul、攻击 ×atkMul、
 * 防御 ×defMul、技力恢复速度 ×spRecoveryMul（"恢复时间 -50%"）、阻挡数 +blockCnt；reviveOnce 的干员
 * 首次被击倒时原地满血复活一次（每场一次，fatal hook）。效果可叠加（多个模组同干员）。
 */
function installRmMods(battle, pid) {
  const ps = S.player(battle, pid);
  if (!ps || !Array.isArray(ps.playerEffects)) return;
  const buffCfg = RM_BONDS_CFG.opening && RM_BONDS_CFG.opening.modBuff;
  if (!buffCfg) return;
  const modsByUid = new Map();
  for (const ref of ps.playerEffects) {
    if (!ref || ref.key !== 'effect:rm_mod') continue;
    const uid = ref.params && Number.isFinite(ref.params.uid) ? ref.params.uid : null;
    if (uid == null) continue;
    modsByUid.set(uid, (modsByUid.get(uid) ?? 0) + 1);
  }
  if (!modsByUid.size) return;
  const reviveUids = new Set();
  for (const u of S.playerOps(battle, pid, { fieldOnly: false })) {
    const n = modsByUid.get(u.uid);
    if (!n) continue;
    const mods = {
      hpMul: powi(buffCfg.hpMul ?? 1, n),
      atkMul: powi(buffCfg.atkMul ?? 1, n),
      defMul: powi(buffCfg.defMul ?? 1, n),
      spRecoveryMul: powi(buffCfg.spRecoveryMul ?? 1, n),
    };
    // 技能冷却 ×cdMul（-75% = 0.25；skills.js 手动技能冷却读取，多件取最小）
    if (Number.isFinite(buffCfg.cdMul) && buffCfg.cdMul > 0) mods.cdMul = buffCfg.cdMul;
    // 双倍效果（多件叠加：×2^n）
    if (Number.isFinite(buffCfg.dmgDealtMul) && buffCfg.dmgDealtMul > 0 && buffCfg.dmgDealtMul !== 1) mods.dmgDealtMul = powi(buffCfg.dmgDealtMul, n);
    const block = (buffCfg.blockCnt ?? 0) * n;
    if (block > 0) mods.blockCnt = block;
    S.passiveBuff(battle, u, 'bond:rm:mod', mods);
    if (buffCfg.reviveOnce) reviveUids.add(u.uid);
  }
  if (!reviveUids.size) return;
  const revived = new Set();
  battle.on('fatal', (c) => {
    const u = c.unit;
    if (!u || u.side !== 'ally' || u.ownerId !== pid || !reviveUids.has(u.uid)) return;
    if (revived.has(u.uid)) return;
    revived.add(u.uid);
    c.prevented = true;
    u.hp = Math.max(1, u.s.maxHp);
    u.markDirty();
    S.fxOn(battle, 'revive', u, 'rm:mod', 'modRevive', {});
  }, { priority: -80 });
}
