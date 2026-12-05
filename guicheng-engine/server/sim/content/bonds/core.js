// server/sim/content/bonds/core.js — the core bonds (核心盟约): the 8 of 第一期 / 第二期 (research 02 §3.1–3.8) and the
// three 第三期 adds — 乌萨斯 ursusShip, 伊比利亚 iberiaShip, 莱塔尼亚 lethaniaShip (V3_1 bondInfoDict; `lateranoShip` is
// gone there — its installer stays for the earlier versions, whose data still activates it).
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
import { summonRightmostReserve } from '../bands/battle.js';
import { kjeragColdWind } from '../devices.js';
import { installSargonQuicksand } from './sargonQuicksand.js';
import { spawnSnowGiant } from './snowGiant.js';
import * as items from '../items.js';
import { FORCED_EXIT, ELEMENTS, MOVE_SCALE, COLS } from '../../constants.js';
import { canTargetEnemy, sortEnemyTargets } from '../../targeting.js';
import { damageAttackType, isHpLoss, reserveTransfer } from '../../attack.js';
import { dn, msg } from '../../../../shared/i18n.js';
import { bbCap } from '../../../../shared/plugins/officialBounds.js';
import { textFinite } from '../../../../shared/plugins/textNumber.js';

const num = S.num;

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
  // 第三期's bonds: no earlier build has a record for them, so their only key is the V3 one.
  ursusShip: 'act3autochess_bond_eff_ursus',
  iberiaShip: 'act3autochess_bond_eff_iberia[enemy]',
  lethaniaShip: 'act3autochess_bond_eff_lethania',
});

/**
 * 第三期 (V3_1) renamed the core bonds' effect blackboards (`act3autochess_bond_eff_*`, 炎/萨尔贡/谢拉格/叙拉古/卡西米尔
 * are `…_2` effects there) — a bond's main buff is looked up by the first key its record actually carries, so the
 * default / 第一期 / 第二期 key keeps winning wherever the record has it and 第三期's is found on its own data.
 */
const BUFF_KEYS_V3 = Object.freeze({
  yanShip: 'act3autochess_bond_eff_yan',
  sargonShip: 'act3autochess_bond_eff_sargon',
  victoriaShip: 'act3autochess_bond_eff_victoria',
  kjeragShip: 'act3autochess_bond_eff_kjerag',
  egirShip: 'act3autochess_bond_eff_egir',
  siracusaShip: 'act3autochess_bond_eff_siracusa',
  kazimierzShip: 'act3autochess_bond_eff_kazimierz',
});
const SARGON_SHARE_KEY = 'act2autochess_bond_eff_sargon[share]';
const EQUIP_REWARD_KEY = 'bond_layer_added_reward_equip';
const VICTORIA_COUNTER = 'bond:victoria:hammers';
const KJERAG_COUNTER = 'bond:kjerag:ice';

/**
 * The first finite number among `bb[keys[0]], bb[keys[1]], …`, else undefined. 第三期 renamed several parameters
 * (`base_atk` → `atk_base`, `base_max_hp` → `hp_base`, `base_damage` → `damage_value_base` …): every installer lists the
 * earlier name first, so a record the earlier builds carry reads exactly as before and the new name is the fallback.
 */
export function bbNum(bb, ...keys) {
  if (!bb || typeof bb !== 'object') return undefined;
  for (const k of keys) {
    const v = bb[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return undefined;
}

/**
 * Bond effect blackboard `{ ...bb, ...bbStr }` of a core bond (null when the data record is missing).
 *
 * Resolution is **the record's own data first**: in every build (default, 第一期, 第二期, 第三期) a bond's main effect
 * blackboard is its first `env_gbuff_new` buff — a season only renames that buff's `bbStr.key` (`act1autochess_…` →
 * `act3autochess_…`) and, for 第三期, renames the parameters inside it. The hardcoded key tables below are therefore only a
 * fallback (a record whose main buff carries another key), and nothing here has to be renamed when a season changes a
 * bond's direction or effect id (第三期's `bondeffect_yan_2` and friends).
 *
 * PREMISE (verified on all four builds' bonds.json under data/): the main buff is the record's FIRST `env_gbuff_new` one.
 * A future season that lists several equal `env_gbuff_new` buffs with the main one elsewhere must switch this to an
 * `effectId → bbStr.key` match instead of "first".
 */
export function bondBb(bondId, key = null) {
  const rec = S.bondRecord(bondId);
  if (key) return S.buffParams(rec, key);
  const own = S.buffParams(rec, 'env_gbuff_new');
  if (own) return own;
  for (const k of [BUFF_KEYS[bondId], BUFF_KEYS_V3[bondId]]) {
    if (!k) continue;
    const p = S.buffParams(rec, k);
    if (p) return p;
  }
  return bbOfRecord(rec);
}

/**
 * The main blackboard of a `bonds.json` record or of an `effects.json` record (same rule: its `env_gbuff_new` buff, else a
 * `act\dautochess_bond_eff_*` one, else its first buff). The effects records are what 第三期's
 * `auto_chess_effect_replace` points at (bands/battle.js `installEffectReplace`).
 */
function bbOfRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const own = S.buffParams(rec, 'env_gbuff_new');
  if (own) return own;
  const any = S.buffParams(rec, /^act\dautochess_bond_eff_/);
  if (any) return any;
  const first = Array.isArray(rec.buffs) ? rec.buffs[0] : null;
  return first && typeof first === 'object' ? { ...(first.bb || {}), ...(first.bbStr || {}) } : null;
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
  const L = () => S.bondLayersTotal(battle, pid, 'yanShip');
  const apply = () => {
    const mods = S.directMods({ atk: num(bbNum(bb, 'base_atk', 'atk_base')) + num(bbNum(bb, 'atk_per_stack')) * L() });
    for (const u of members) S.passiveBuff(battle, u, 'bond:yan', mods);
  };
  apply();
  onLayers(battle, pid, 'yanShip', apply);
  if (!reached(battle, pid, 'yanShip', bb.power_bond_char_cnt)) return;
  // 第三期's 6-member tier: 「【炎】干员每次攻击时造成攻击力6%的随机元素损伤」 — `ex_atk_scale_base` + `…_per_stack`·L,
  // capped at `ex_atk_scale_max`; the element is random among the engine's five (ELEMENTS, constants.js).
  const enemyBuff = bondBb('yanShip', 'act3autochess_bond_eff_yan[enemy]');
  const recoveryBase = num(enemyBuff?.ep_break_recover_speed_base);
  const recoveryPerLayer = num(enemyBuff?.ep_break_recover_speed_per_stack);
  if (recoveryBase || recoveryPerLayer) {
    battle.on('elementBurst', (burst) => {
      if (!isEnemyTarget(burst.target)) return;
      const speed = recoveryBase + recoveryPerLayer * L();
      burst.recoverySpeedAdd += Math.min(speed, num(enemyBuff.ep_break_recover_speed_max, Infinity));
    });
  }
  const exScale = num(bbNum(bb, 'ex_atk_scale_base'), 0);
  const exPer = num(bbNum(bb, 'ex_atk_scale_per_stack'), 0);
  const exMax = num(bbNum(bb, 'ex_atk_scale_max'), 0);
  if (exScale > 0 || exPer > 0) {
    const memberSet = new Set(members);
    battle.on('hit', ({ source: u, target: t, dmg }) => {
      if (!memberSet.has(u) || !isEnemyTarget(t) || dmg?.tags?.some((tag) => tag === 'item' || (typeof tag === 'string' && (tag.startsWith('bond:') || tag.startsWith('item:'))))) return;
      let scale = exScale + exPer * L();
      if (exMax > 0) scale = Math.min(exMax, scale);
      const amount = scale * num(u.s.atk, 0);
      if (!(amount > 0)) return;
      const el = ELEMENTS[Math.floor(battle.rng() * ELEMENTS.length) % ELEMENTS.length];
      battle.dealElementDamage({ source: u, target: t, amount, element: el });
    });
  }
  installYanFork(battle, pid, bb, members, L);
  // 炎佑 needs the record's own summon numbers (the 9-member tier's ATK ×`atk`, damage taken ×(1 − `damage_resistance`),
  // or the extra summons tier `ex_bond_char_cnt`). 第三期's 炎 has none of them and no summons tier, so no 炎佑 there.
  if (!(bb.atk != null || bb.damage_resistance != null || num(bb.ex_bond_char_cnt, 0) > 0)) return;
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
    const out = spawnYanyou(battle, pid, {
      atk: atk * share, hp: hp * share, count: ex ? 2 : 1,
      atkMul: ex ? num(bb.atk, 1) : 1,
      dmgTakenMul: ex ? Math.max(0, 1 - num(bb.damage_resistance, 0)) : 1,
    });
    for (const y of out) y.mem.bondYan = true;
  }, { once: true });
}

/**
 * The 规程 fork's (V3_1F) 6-member 炎 tier — keys that only its bonds.json carries (its 炎 record drops the 第三期 tier's
 * ex_atk_scale_* and the `[enemy]` recovery buff, so those two effects are gone there); no other data set has them, so
 * nothing below installs anywhere else:
 *   arts_burn_scale     every 法术 damage a member deals to an enemy (successful damage, damageApplied: amount > 0 after
 *                       mitigation, like 逻各斯's 「法术伤害的8%…凋亡损伤」) adds that share of it as 灼燃损伤 (burn gauge);
 *                       the burn fill is 'element' damage, never 法术, so it cannot feed itself.
 *   burst_atk_*         whenever any enemy of the field bursts (elementBurst, any element, whoever filled it), every
 *                       member on the field gets ATK +(burst_atk_base + burst_atk_per_step · floor(L / burst_atk_layer_step))
 *                       (直接乘算) for burst_duration_base + burst_duration_per_step · floor(L / burst_duration_layer_step)
 *                       s. One buff, no stacking: every burst replaces it — amount and duration both from the layers of
 *                       the latest burst (the owner: 「持续时间永远按照最新的爆条算增益时间」).
 */
function installYanFork(battle, pid, bb, members, L) {
  const burnScale = num(bbNum(bb, 'arts_burn_scale'), 0);
  const memberSet = new Set(members);
  if (burnScale > 0) {
    battle.on('damageApplied', (c) => {
      if (!memberSet.has(c.source) || !c.dmg || c.dmg.type !== 'arts' || !isEnemyTarget(c.target)) return;
      const amount = num(c.amount, 0) * burnScale;
      if (amount > 0) battle.dealElementDamage({ source: c.source, target: c.target, amount, element: 'burn' });
    });
  }
  const atkBase = num(bbNum(bb, 'burst_atk_base'), 0);
  const durBase = num(bbNum(bb, 'burst_duration_base'), 0);
  // owner 2026-11-21: the burst bonus is a damage multiplier (伤害倍率, ×dmgDealtMul, separate from the 3-炎 ATK bonus)
  const dmgBase = num(bbNum(bb, 'burst_dmg_scale_base'), 0);
  if (!(atkBase > 0 || dmgBase > 0) || !(durBase > 0)) return;
  const steps = (k) => { const d = num(bbNum(bb, k), 0); return d > 0 ? Math.floor(L() / d) : 0; };
  battle.on('elementBurst', (burst) => {
    // any enemy's burst counts, even one an earlier elementBurst handler already killed (the burst still happened)
    if (!burst.target || burst.target.side !== 'enemy') return;
    const atk = atkBase + num(bbNum(bb, 'burst_atk_per_step'), 0) * steps('burst_atk_layer_step');
    const duration = durBase + num(bbNum(bb, 'burst_duration_per_step'), 0) * steps('burst_duration_layer_step');
    const mods = dmgBase > 0
      ? { dmgDealtMul: dmgBase + num(bbNum(bb, 'burst_dmg_scale_per_step'), 0) * steps('burst_dmg_layer_step') }
      : S.directMods({ atk });
    for (const u of members) {
      if (S.onField(u)) battle.addBuff(u, { key: 'bond:yan:burst', duration, refresh: 'replace', mods });
    }
  });
}

// =====================================================================================================================
// 萨尔贡

function installSargon(battle, pid, bb, members) {
  const memberSet = new Set(members);
  const ps = S.player(battle, pid);
  const share = S.buffParams(S.bondRecord('sargonShip'), SARGON_SHARE_KEY);
  const band = ps?.bandId ?? null;
  const narant = !!(share && band && share.valid_in_band === band);
  const main = narant ? share : bb;
  const six = reached(battle, pid, 'sargonShip', num(main.power_bond_char_cnt, 6));
  if (six && !narant && bb.key === BUFF_KEYS_V3.sargonShip) installSargonQuicksand(battle, pid, memberSet);
  const atkStacks = six && !narant && !(bb.invalid_in_band && bb.invalid_in_band === band);
  const maxStacks = Math.max(1, Math.floor(num(main.max_buff_stack_cnt, 25)));
  const perAtk = num(bbNum(bb, 'base_atk'), 0);
  const syncAtk = (u) => {
    if (!atkStacks) return;
    let n = 0;
    for (const b of u.buffs) if (b.key === 'bond:sargon') n++;
    if (n > 0 && u.alive) battle.addBuff(u, { key: 'bond:sargon:atk', mods: S.directMods({ atk: perAtk * n }) });
    else battle.removeBuff(u, 'bond:sargon:atk');
  };
  battle.on('skillStart', ({ unit }) => {
    if (!memberSet.has(unit)) return;
    const L = S.bondLayersTotal(battle, pid, 'sargonShip');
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
    if (narant && six) lendAround(battle, unit, share, S.bondLayersTotal(battle, pid, 'sargonShip'));
  });
}

function lendAround(battle, from, share, L) {
  const duration = num(share.base_power_time, 0) + num(share.power_time_per_stack, 0) * L;
  if (!(duration > 0)) return;
  const maxTier = num(share.filter_item_level, 5);
  const n = lendNearbyEquipment(battle, from, { maxTier, duration });
  if (n) S.fxOn(battle, 'bondShare', from, 'bond:sargonShip', 'narant', { n, duration });
}

function lendNearbyEquipment(battle, from, options) {
  if (!S.itemsOf(from).length) return 0;
  const lend = deps.lendItemEffects ?? items.lendItemEffects;
  let n = 0;
  for (const a of S.alliesAround(battle, from, S.N8)) {
    if (!S.isOp(a)) continue;
    lend(battle, from, a, options);
    n++;
  }
  return n;
}

// =====================================================================================================================
// 维多利亚

function installVictoria(battle, pid, bb, members) {
  const apply = () => {
    const mul = num(bb.base_damage_scale, 1) + num(bb.damage_scale_per_stack, 0) * S.bondLayersTotal(battle, pid, 'victoriaShip');
    for (const u of members) {
      if (S.itemsOf(u).length >= 1) S.passiveBuff(battle, u, 'bond:victoria', { dmgDealtMul: mul });
    }
  };
  apply();
  onLayers(battle, pid, 'victoriaShip', apply);
  if (!reached(battle, pid, 'victoriaShip', bb.power_bond_char_cnt)) return;
  if (bb.share_equip_duration_base > 0) {
    battle.on('skillStart', ({ unit }) => {
      if (unit?.ownerId !== pid || !S.isMember(battle, unit, 'victoriaShip')) return;
      const duration = Math.min(num(bb.share_equip_duration_max, Infinity), bb.share_equip_duration_base
        + num(bb.share_equip_duration_per_stack, 0) * S.bondLayersTotal(battle, pid, 'victoriaShip'));
      const n = lendNearbyEquipment(battle, unit, { maxTier: 6, duration });
      if (n) S.fxOn(battle, 'bondShare', unit, 'bond:victoriaShip', 'rockrock', { n, duration });
    });
    return;
  }
  const normal = num(bb.atk_normal_equip, 0), golden = normal + num(bb.atk_golden_equip, 0);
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
    const target = ex + per * S.bondLayersTotal(battle, pid, 'kjeragShip');
    if (base > 0 && target > 0) c.dmg.mul *= target / base;
  };
  for (const u of members) onUnitHit(battle, u, onHit);
  battle.on('reserveCreated', ({ unit }) => {
    if (unit.ownerId !== pid || !S.isMember(battle, unit, 'kjeragShip')) return;
    members.push(unit);
    S.passiveBuff(battle, unit, 'bond:kjerag', { dmgDealtMul: base });
    onUnitHit(battle, unit, onHit);
  });
  if (reached(battle, pid, 'kjeragShip', bb.power_bond_char_cnt)) {
    if (bb.fork_ice_tile_duration > 0) installKjeragIce(battle, pid, bb);
    else if (bb.key === 'act3autochess_bond_eff_kjerag') battle.on('battleStart', () => spawnSnowGiant(battle, pid));
    else kjeragColdWind(battle, pid, bb);
  }
}

function installKjeragIce(battle, pid, bb) {
  const state = S.battleStore(battle, 'bond:fork:kjeragIce', () => ({ owners: [] }));
  state.owners.push(pid);
  if (state.owners.length > 1) return; // A shared co-op field creates one tile per freeze.

  let tiles = [];
  const onTile = (enemy, row, col) => Math.round(enemy.y) === row && Math.round(enemy.x) === col;
  battle.on('statusApplied', ({ target, status, entered }) => {
    if (status !== 'freeze' || !entered || target.side !== 'enemy' || !S.onField(target)) return;
    const row = Math.round(target.y), col = Math.round(target.x);
    const layers = Math.max(...state.owners.map(owner => S.bondLayersTotal(battle, owner, 'kjeragShip')));
    const duration = bb.ice_tile_cold_duration + Math.floor(layers / bb.ice_tile_layers_per_second);
    const occupants = new Set(battle.enemies.filter(e => S.onField(e) && onTile(e, row, col)).map(e => e.id));
    tiles.push({ row, col, expires: battle.time + bb.fork_ice_tile_duration, duration, occupants, seen: new Set([target.id]) });
  });
  battle.on('tick', () => {
    if (!tiles.length) return;
    // Freeze events caused by this scan queue their own tile for the next tick.
    const pending = tiles;
    tiles = [];
    for (const tile of pending) {
      if (battle.time >= tile.expires) continue;
      tiles.push(tile);
      for (const enemy of battle.enemies) {
        if (!S.onField(enemy) || tile.seen.has(enemy.id)) continue;
        if (!tile.occupants?.has(enemy.id) && !onTile(enemy, tile.row, tile.col)) continue;
        tile.seen.add(enemy.id);
        battle.applyStatus(enemy, 'cold', { duration: tile.duration });
      }
      tile.occupants = null;
    }
  });
}

// =====================================================================================================================
// 拉特兰

function installLaterano(battle, pid, bb, members) {
  const memberSet = new Set(members);
  battle.on('skillStart', ({ unit, skill }) => {
    if (!memberSet.has(unit) || !skill || skill.kind !== 'ammo' || !(skill.ammoLeft > 0)) return;
    const mul = 1 + num(bb.base_ammo_percent, 0) + num(bb.ammo_percent_per_stack, 0) * S.bondLayersTotal(battle, pid, 'lateranoShip');
    const n = Math.floor(skill.ammoLeft * mul + 1e-9);
    if (Number.isFinite(n) && n > skill.ammoLeft) skill.ammoLeft = n;
  }, { priority: -10 });
  if (!reached(battle, pid, 'lateranoShip', bb.power_bond_char_cnt)) return;
  const per = num(bb.atk_per_consume, 0), cap = num(bb.max_atk_for_consume, Infinity);
  if (!(per > 0)) return;
  const st = { used: 0, bonus: 0 };
  battle.on('ammoUsed', ({ unit }) => {
    if (!memberSet.has(unit) || st.bonus >= cap) return;
    st.used++;
    st.bonus = Math.min(cap, st.used * per);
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
    // The maintainer's 2026-10-11 联防 carry decision: reconstruct marks/attributes, but do not apply a second
    // opening HP loss (or trigger deaths/revives) to an operator restored from the previous field. Battle.start
    // applies its exact HP ratio and SP after the opening hooks. Fresh units and all other battle kinds still pay.
    const restored = battle.kind === 'unite' && Number.isFinite(t.carry?.hpPct) && t.carry.hpPct > 0;
  // PRTS: devour is physical HP loss sourced by its victim; the mark's owner receives the kill credit.
  if (amount > 0 && !restored) battle.dealHPLose({ source: t, credit: m, target: t, amount, type: 'phys', tags: ['bond:egir:devour'] });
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
    const mods = S.directMods({ hp: num(bb.base_max_hp, 0) + num(bb.max_hp_per_stack, 0) * S.bondLayersTotal(battle, pid, 'egirShip') });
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
  const switchCount = Math.max(0, Math.floor(num(bb.switch_cnt_max, 0)));
  const max = reached(battle, pid, 'egirShip', bb.power_bond_char_cnt)
    ? switchCount || Math.max(0, Math.floor(num(bb.max_free_respawn_cnt, 0))) : 0;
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
  if (switchCount > 0) battle.on('reserveCreated', ({ unit }) => {
    if (unit.ownerId !== pid || !S.isMember(battle, unit, 'egirShip')) return;
    members.push(unit);
    memberOps.add(unit);
    apply();
  });
  const knockedOut = new Set(); // members whose first knock-out of this battle has happened
  const batch = []; // members knocked out by a battle-start devour, revived (or not) once every pass is over
  let saved = 0;
  const respond = (u) => {
    if (switchCount > 0) {
      if (summonRightmostReserve(battle, u, bonds => bonds.includes('egirShip'), { swap: true })) saved++;
    } else if (battle.redeploy(u, { free: true })) {
      saved++;
      S.fxOn(battle, 'revive', u, 'bond:egirShip', 'respawn', { n: saved });
    }
  };
  start.flush.push(() => {
    for (const u of batch.splice(0).filter((x) => !x.alive && !x.removed).sort(egirReviveScan)) {
      if (saved >= max) break;
      respond(u);
    }
  });
  battle.on('death', (c) => {
    const u = c.unit;
    if (c.reason !== 'killed' || c.revivedBy || !memberOps.has(u) || knockedOut.has(u)) return;
    knockedOut.add(u);
    if (start.depth > 0) { batch.push(u); return; }
    if (saved >= max || u.alive || u.removed) return;
    respond(u);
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
  const fork = num(bb.fork_fear_duration, 0) > 0;
  const end = num(bb.end_duration, 0);
  const abnormal = num(bbNum(bb, 'ab_buff_duration_base'), 0) > 0 || num(bbNum(bb, 'abnormal_buff_count_limit'), 0) > 0;
  battle.on('deploy', ({ unit }) => {
    if (!memberSet.has(unit)) return;
    const L = S.bondLayersTotal(battle, pid, 'siracusaShip');
    const dur = num(bb.base_duration, 0) + num(bb.duration_per_stack, 0) * L;
    if (!(dur > 0)) return;
    battle.addBuff(unit, { key: 'bond:siracusa', duration: dur, mods: { aspd: num(bb.base_attack_speed, 0) + num(bb.attack_speed_per_stack, 0) * L } });
    if (!six || fork || abnormal) return;
    unit.mem.siraStealthEnd = Infinity;
    const off = ({ unit: u }) => { u.mem.siraStealthEnd = battle.time; };
    battle.addBuff(unit, { key: 'bond:siracusa:stealth', duration: dur, flags: { stealth: true }, status: 'stealth', onExpire: off, onRemove: off });
  });
  if (!six) return;
  if (fork) {
    installSiracusaFork(battle, pid, bb, memberSet);
    return;
  }
  // 第三期 rewrote the 6-member clause (its record carries `ab_buff_duration_base`, and no `fear`/`end_duration`),
  // 第一期/第二期 keep the 隐匿 + 真伤 + 恐惧 clause below untouched.
  if (abnormal) {
    siracusaAbnormal(battle, pid, bb, members);
    return;
  }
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
    const amount = num(bbNum(bb, 'base_damage', 'damage_value_base'), 0)
      + num(bbNum(bb, 'damage_per_stack', 'damage_value_per_stack'), 0) * S.bondLayersTotal(battle, pid, 'siracusaShip');
    S.fxOn(battle, 'bondProc', t, 'bond:siracusaShip', 'assassin', { from: u.id, amount });
    if (amount > 0) battle.dealDamage(u, t, { amount, type: 'true', canDodge: false, tags: ['bond:siracusa'] });
    // Fear and the stealth window belong to the earlier seasons.
    if (t.alive && num(bb.fear, 0) > 0) battle.applyStatus(t, 'fear', { duration: num(bb.fear, 0), source: u });
  };
  for (const u of members) onUnitDamaged(battle, u, onDmg);
}

// Native abnormal_buff[random_creator] draws six equally weighted keys. abnormal_buff[count] counts freeze
// and cold together; stun from the freeze movement restriction is not a separate STUNNED status.
const SIRACUSA_ABNORMAL = Object.freeze(['stun', 'fear', 'attract', 'cold', 'palsy', 'groundbind']);

function installSiracusaFork(battle, pid, bb, members) {
  const tag = 'bond:siracusa:fork';
  // owner 2026-11-22 (batch H/I, keyed by the fork-only fork_stealth_chance): "攻击敌人时" = 普通伤害 hits only (attacks and
  // direct skill damage, siracusaRolls), a fixed chance (no fork_chance_step); after the bonus damage procs, a roll of
  // fork_stealth_chance puts the member itself into 隐匿 for fork_stealth_duration s (batch I: only after a proc).
  const stealthChance = num(bb.fork_stealth_chance, 0);
  battle.on('damageApplied', ({ source, target, dmg }) => {
    if (!members.has(source) || !isEnemyTarget(target) || dmg?.tags?.includes(tag)) return;
    if (stealthChance > 0 && !siracusaRolls(dmg)) return;
    const layers = S.bondLayersTotal(battle, pid, 'siracusaShip');
    const step = num(bb.fork_chance_step, 0);
    const chance = bb.fork_proc_chance + (!stealthChance && step > 0 ? 0.01 * Math.floor(layers / step) : 0);
    if (battle.rng() >= Math.min(1, chance)) return;
    const amount = source.s.atk * (bb.fork_atk_scale + 0.01 * Math.floor(layers / bb.fork_atk_step));
    S.fxOn(battle, 'bondProc', target, 'bond:siracusaShip', 'assassin', { from: source.id, amount });
    battle.dealDamage({ source, target, amount, type: 'true', canDodge: false, tags: [tag] });
    if (target.alive) battle.applyStatus(target, 'fear', { source, duration: bb.fork_fear_duration });
    if (stealthChance > 0 && source.alive && battle.rng() < Math.min(1, stealthChance)) {
      battle.addBuff(source, { key: 'bond:siracusa:forkStealth', duration: num(bb.fork_stealth_duration, 3),
        flags: { stealth: true }, status: 'stealth' });
    }
  });
}

function siracusaAbnormal(battle, pid, bb, members) {
  const p = Math.min(1, Math.max(0, num(bb.prob)));
  const durBase = num(bb.ab_buff_duration_base);
  const durPer = num(bb.ab_buff_duration_per_stack);
  const durMax = num(bb.ab_buff_duration_max);
  const limit = Math.max(1, Math.round(num(bb.abnormal_buff_count_limit, 2)));
  const dmgBase = num(bb.damage_value_base);
  const dmgPer = num(bb.damage_value_per_stack);
  for (const u of members) {
    let nextAt = 0, deployment = 0;
    onUnitDamaged(battle, u, ({ target, dmg }) => {
      if (!isEnemyTarget(target) || !dmg || dmg.cancel || dmg.sourceless || isHpLoss(dmg)) return;
      // ATTACK_OR_COMBAT: weapon hits and combat skills, including their splashes. Equipment, bond and
      // talent riders have their own ability family even when the legacy interface labels a rider a skill.
      if (dmg.tags?.some(t => t === 'item' || t === 'talent' || (typeof t === 'string' && (t.startsWith('bond:') || t.startsWith('item:'))))) return;
      if (!dmg.isAttack && !dmg.isSkill && (damageAttackType(dmg) !== 'NORMAL' || dmg.tags?.length)) return;
      if (deployment !== u.deploySeq) { deployment = u.deploySeq; nextAt = 0; }
      if (battle.time + 1e-9 < nextAt || !(p > 0) || battle.rng() >= p) return;
      // The native template starts the per-member cooldown on a successful die, even if the target is immune.
      nextAt = battle.time + 0.2;
      const scaled = durBase + durPer * S.bondLayersTotal(battle, pid, 'siracusaShip');
      const duration = durMax > 0 ? Math.min(durMax, scaled) : scaled;
      const key = SIRACUSA_ABNORMAL[Math.floor(battle.rng() * SIRACUSA_ABNORMAL.length)];
      // 麻痹 uses the database stack buff (one stack per hit). The other five use ab_buff_duration.
      const applied = battle.applyStatus(target, key, {
        duration: key === 'palsy' ? Infinity : duration, source: u,
        ...(key === 'attract' || key === 'groundbind' ? { statusResistable: true } : null),
      });
      if (applied) S.fxOn(battle, 'bondProc', target, 'bond:siracusaShip', 'abnormal', { key, dur: duration });
    });
  }
  // The enemy ability reads the highest stack count in the current field. Multiple players do not install
  // a copy of the same periodic enemy buff; each eligible enemy can emit its own splash.
  const shared = core(battle);
  if (shared.hooked.has('siracusaAbnormalAura')) return;
  shared.hooked.add('siracusaAbnormalAura');
  battle.every(1, () => {
    const layers = Math.max(0, ...battle.players.map(p => S.bondLayersTotal(battle, p.playerId, 'siracusaShip')));
    const amount = dmgBase + dmgPer * layers;
    if (!(amount > 0)) return;
    for (const e of battle.enemies) {
      if (!e.alive || !e.deployed) continue;
      const kinds = new Set();
      for (const buff of e.buffs) {
        const key = buff.status ?? buff.key;
        if (key === 'freeze') kinds.add('cold');
        else if (SIRACUSA_ABNORMAL.includes(key)) kinds.add(key);
      }
      if (kinds.size < limit) continue;
      for (const recipient of battle.enemiesInRadius(e.x, e.y, 1.1)) {
        if (!recipient.alive || recipient.s.flags.untargetable) continue;
        battle.dealDamage({ source: null, credit: null, target: recipient, amount, type: 'true', attackType: 'SPLASH',
          applyWay: 'MELEE', dodgeMode: 'ignore', isSplash: true, tags: ['bond:siracusa:abnormal'] });
      }
    }
  });
}

// =====================================================================================================================
// 卡西米尔

function installKazimierz(battle, pid, bb, members) {
  const st = { deploys: 0 };
  const apply = () => {
    const cap = num(bb.base_max_atk_when_born, 0) + num(bb.max_atk_when_born_per_stack, 0) * S.bondLayersTotal(battle, pid, 'kazimierzShip');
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
  battle.on('reserveCreated', ({ unit }) => {
    if (unit.ownerId !== pid || !S.isMember(battle, unit, 'kazimierzShip')) return;
    members.push(unit);
    apply();
  });
  if (!reached(battle, pid, 'kazimierzShip', bb.power_bond_char_cnt)) return;
  if (bb.key === BUFF_KEYS_V3.kazimierzShip) {
    battle.on('death', ({ unit, reason }) => {
      if (reason !== 'killed' || unit.ownerId !== pid || !S.isGroundOp(unit) ||
          !S.isMember(battle, unit, 'kazimierzShip') || !battle.isDown(unit)) return;
      // Free the body tile before searching for a replacement. With no legal reserve, keep the normal redeploy.
      // [ASSUMED] The permanent exit is conditional on a successful substitution.
      unit.removed = true;
      const reserve = summonRightmostReserve(battle, unit, bonds => bonds.includes('kazimierzShip'));
      if (!reserve) { unit.removed = false; return; }
      unit.respawnAt = Infinity;
      unit.body = null;
    }, { priority: 1 }); // owner 2026-11-21: before the 被击倒时召唤 traits (priority 0, 历阵锐枪芬), which used the only reserve first
  }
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
  // Tier 2's rider on 普通伤害 hits: 第一期/第二期 carry `pure_atk_scale` on every NORMAL hit of a non-blocking member;
  // 第三期 dropped the pulse and rewrote it as "【卡西米尔】干员开启技能或部署后30秒内攻击时附带攻击力65%的真实伤害"
  // (`ex_damage_duration` 30, `ex_atk_scale_base` .65, `ex_atk_scale_per_stack`) — every member, blocking or not, for
  // that many seconds after its deployment or its skill start. [ASSUMED]: the two events open the same window (the text
  // does not say whether two windows add); `ex_atk_scale_max` (20) has no readable meaning in the record and is unused.
  const pure = num(bbNum(bb, 'pure_atk_scale'), 0);
  const exBase = num(bbNum(bb, 'ex_atk_scale_base'), 0);
  if (!(pure > 0) && !(exBase > 0)) return;
  const memberSet = new Set(members);
  const exDur = num(bbNum(bb, 'ex_damage_duration'), 0);
  const windowEnd = pure > 0 ? null : new Map(); // member → the end of its 开启技能/部署 window
  if (windowEnd) {
    const open = ({ unit }) => { if (memberSet.has(unit)) windowEnd.set(unit, battle.time + exDur); };
    battle.on('deploy', open);
    battle.on('skillStart', open);
  }
  const onDmg = (ctx) => {
    const u = ctx.source, t = ctx.target, dmg = ctx.dmg;
    if (!dmg || isHpLoss(dmg) || damageAttackType(dmg) !== 'NORMAL' || dmg.type === 'element'
      || !isEnemyTarget(t) || ownTag(dmg, 'bond:kazimierz')) return;
    let amount = 0;
    if (pure > 0) {
      if (u.blocking && u.blocking.length) return;
      amount = pure * u.s.atk;
    } else {
      if (!(exDur > 0)) return;
      const until = windowEnd.get(u);
      if (!(until != null && battle.time <= until + 1e-9)) return;
      const scale = exBase + num(bbNum(bb, 'ex_atk_scale_per_stack'), 0) * S.bondLayersTotal(battle, pid, 'kazimierzShip');
      amount = scale * u.s.atk;
    }
    if (!(amount > 0)) return;
    // [ASSUMED] Retain the legacy damaged-listener timing; PRTS settles class/source, not this relative phase.
    battle.dealDamage({ source: null, credit: u, target: t, amount, type: 'true',
      attackType: 'ADDITION', applyWay: 'NONE', calculation: 'precomputed', dodgeMode: 'ignore',
      origin: dmg, tags: ['bond:kazimierz'] });
  };
  for (const u of members) onUnitDamaged(battle, u, onDmg);
  battle.on('reserveCreated', ({ unit }) => {
    if (unit.ownerId !== pid || !S.isMember(battle, unit, 'kazimierzShip')) return;
    memberSet.add(unit);
    onUnitDamaged(battle, unit, onDmg);
  });
}

// =====================================================================================================================
// 第三期's core bonds: 乌萨斯 / 伊比利亚 / 莱塔尼亚

/** 一个小节 / 一个乐部: 莱塔尼亚's two summon units (PRTS enemy database enemy_9025_aclts / enemy_9026_acltm; the token
 *  record is the data build's — a build without them summons nothing, the bond's other parts stand). */
const LETHANIA_NOTE = 'enemy_9025_aclts';
const LETHANIA_BAR = 'enemy_9026_acltm';
// These two enemy-record allies walk on the field, block independently of the deployment grid,
// and choose a ground pursuit target even when the ranged 乐部 is attacking a flying unit.
function installLethaniaMarch(battle, unit, radius) {
  const ground = { canHitFly: false };
  let target = null, nextSeek = 0;
  unit.mem.mobileBlocker = true;
  if (radius > 0) unit.profile.skipEnemy = e => e.blockedBy !== unit && !unit.mem.lethaniaTargets?.has(e.id);
  battle.on('deploy', ({ unit: other }) => {
    if (other !== unit) return;
    const tile = battle.grid.key(unit.tileR, unit.tileC);
    if (battle._occ[tile] === unit) battle._occ[tile] = null;
    unit.ground = true;
  }, { owner: unit });
  battle.on('tick', ({ dt }) => {
    if (!unit.alive || !unit.deployed) return;
    unit.moving = false;
    const grid = battle.grid;
    if (!unit.blocking.length && unit.canAct && !unit.s.flags.noMove) {
      if (battle.time >= nextSeek || (target && !canTargetEnemy(unit, target, ground))) {
        nextSeek = battle.time + 0.25;
        const candidates = battle.enemies.filter(e => canTargetEnemy(unit, e, ground));
        sortEnemyTargets(battle, unit, candidates, null);
        const start = grid.key(unit.tileR, unit.tileC);
        target = candidates.find(e => grid.inRect(Math.round(e.y), Math.round(e.x))
          && grid.flowField(Math.round(e.y), Math.round(e.x)).dist[start] >= 0) ?? null;
      }
      if (target) {
        const er = Math.round(target.y), ec = Math.round(target.x);
        const next = grid.flowField(er, ec).next[grid.key(unit.tileR, unit.tileC)];
        const atGoal = unit.tileR === er && unit.tileC === ec;
        if (atGoal || next >= 0) {
          const dx = (atGoal ? target.x : next % grid.cols) - unit.x;
          const dy = (atGoal ? target.y : Math.floor(next / grid.cols)) - unit.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 1e-7) {
            const step = Math.min(distance, unit.s.moveSpeed * MOVE_SCALE * dt) / distance;
            unit.x += dx * step;
            unit.y += dy * step;
            unit.tileR = Math.round(unit.y);
            unit.tileC = Math.round(unit.x);
            unit.moving = step > 0;
          }
        }
      }
    }
    if (radius > 0) {
      // A moving enemy-origin ranged attack has a circle, not a fixed tile stencil.
      const inRange = battle.foesInRadius(unit.x, unit.y, radius);
      unit.mem.lethaniaTargets = new Set(inRange.map(e => e.id));
      const keys = inRange.map(e => Math.round(e.y) * COLS + Math.round(e.x));
      unit.rangeKeySet = new Set(keys);
      unit.rangeKeys = [...unit.rangeKeySet];
    } else {
      // A native melee enemy attacks the ground target it actually blocks (ai.js blockedTargets).
      unit.rangeKeys = [];
      unit.rangeKeySet.clear();
    }
  }, { owner: unit });
}
const URSUS_BLEED_KEY = 'bond:ursus:bleed';

/**
 * 乌萨斯 ursusShip (V3_1 bondInfoDict / bondeffect_ursus):
 *   members ATK +(`atk_base` + `atk_per_stack`·L), max HP +(`hp_base` + `hp_per_stack`·L);
 *   「击倒其他单位时为【乌萨斯】叠加2层临时层数」 — `temp_bond_stack_cnt` (2), `temp_bond_stack_cnt[power]` (4) at the
 *   6-member tier. The temp layers are in-battle only (battle.addTempLayers) and every magnitude above reads
 *   support.bondLayersTotal, so each gain refreshes the standing buff (a `layerGain` hook fires for the persistent
 *   counter only);
 *   6 members: 「受到伤害的{2}转化为10秒的生命流失，当伤害来源被击倒时不再流失」 (`damage_one_minus_base` +
 *   `damage_one_minus_per_stack`·L, ≤ `damage_one_minus_max`, `bleed_duration`), and 「阻挡敌人期间，敌人每秒受到相当于
 *   攻击力{3}的法术伤害」 (`atk_scale_base` + `atk_scale_per_stack`·L).
 */
function installUrsus(battle, pid, bb, members) {
  const L = () => S.bondLayersTotal(battle, pid, 'ursusShip');
  const memberSet = new Set(members);
  const apply = () => {
    const mods = S.directMods({
      atk: num(bbNum(bb, 'atk_base', 'base_atk'), 0) + num(bbNum(bb, 'atk_per_stack'), 0) * L(),
      hp: num(bbNum(bb, 'hp_base', 'base_max_hp'), 0) + num(bbNum(bb, 'hp_per_stack', 'max_hp_per_stack'), 0) * L(),
    });
    for (const u of members) S.passiveBuff(battle, u, 'bond:ursus', mods);
  };
  apply();
  onLayers(battle, pid, 'ursusShip', apply);

  const six = reached(battle, pid, 'ursusShip', num(bbNum(bb, 'power_bond_char_cnt'), 6));
  // 「击倒其他单位时为【乌萨斯】叠加2层临时层数」, 4 at the 6-member tier. A prep-side source may raise either count
  // without the bond record knowing it (卫戍特质 `_ursusexbondcnt`): it writes `{ add, powerAdd }` into the battle store
  // `bond:ursusTempBonus` during install, and this installer only READS it (no cross-import; absent = 0, so the default
  // data behaves exactly as before).
  const bonus = () => S.battleStore(battle, 'bond:ursusTempBonus:' + pid, () => ({ add: 0, powerAdd: 0 }));
  const perKillNow = () => {
    const b = bonus();
    return six
      ? num(bbNum(bb, 'temp_bond_stack_cnt[power]', 'temp_bond_stack_cnt'), 2) + num(b.powerAdd, 0)
      : num(bbNum(bb, 'temp_bond_stack_cnt'), 2) + num(b.add, 0);
  };
  battle.on('kill', ({ killer, victim }) => {
    if (!killer || killer === victim || !memberSet.has(killer)) return;
    const perKill = perKillNow();
    if (!(perKill > 0)) return;
    const added = S.gainTempLayers(battle, { playerId: pid, bonds: 'ursusShip', n: perKill, source: killer, reason: 'bond' });
    if (added > 0) apply();
  });
  if (!six) return;

  const convBase = num(bbNum(bb, 'damage_one_minus_base'), 0);
  const convPer = num(bbNum(bb, 'damage_one_minus_per_stack'), 0);
  const convCap = num(bbNum(bb, 'damage_one_minus_max'), 1);
  const bleedDur = num(bbNum(bb, 'bleed_duration'), 10);
  if ((convBase > 0 || convPer > 0) && bleedDur > 0) {
    battle.on('hpDamage', (c) => {
      const u = c.target;
      if (!memberSet.has(u) || !u.alive || u.removed || isHpLoss(c.dmg)) return;
      const ratio = Math.min(convCap > 0 ? convCap : 1, convBase + convPer * L());
      reserveTransfer(c, ratio, URSUS_BLEED_KEY, amount =>
        ursusBleed(battle, u, c.source ?? null, amount, bleedDur));
    });
  }

  const blockBase = num(bbNum(bb, 'atk_scale_base'), 0);
  const blockPer = num(bbNum(bb, 'atk_scale_per_stack'), 0);
  if (blockBase > 0 || blockPer > 0) {
    battle.every(1, () => {
      const scale = blockBase + blockPer * L();
      if (!(scale > 0)) return;
      for (const m of members) {
        if (!S.onField(m) || !m.blocking || !m.blocking.length) continue;
        const amount = scale * num(m.s.atk, 0);
        if (!(amount > 0)) continue;
        for (const e of m.blocking) {
          if (!e.alive) continue;
          battle.dealDamage({ source: m, target: e, amount, type: 'arts', attackType: 'BUFF',
            applyWay: 'NONE', dodgeMode: 'ignore', tags: ['bond:ursus'] });
        }
      }
    });
  }
}

/**
 * One 乌萨斯 bleed: `total` HP loss over `dur` s, one tick a second, as a 生命流失 (no shields, no damage multipliers) —
 * 「受到伤害的…转化为10秒的生命流失，当伤害来源被击倒时不再流失生命」. The credit is the damage's source (its knock-outs
 * count as that unit's). An independent buff instance per hit, so several hits bleed side by side.
 */
function ursusBleed(battle, unit, src, total, dur) {
  const ticks = Math.max(1, Math.round(dur));
  const per = total / ticks;
  if (!(per > 0)) return;
  let left = ticks;
  const buff = battle.addBuff(unit, {
    key: URSUS_BLEED_KEY, duration: ticks + 1e-6, refresh: 'independent', maxStacks: 8, interval: 1, source: src,
    onTick({ battle: b, unit: u }) {
      if (!u.alive || u.removed) return;
      if (src && (!src.alive || src.removed)) { b.removeBuff(u, buff); return; }
      if (left <= 0) { b.removeBuff(u, buff); return; }
      left--;
      b.dealHPLose({ source: src, credit: src, target: u, amount: per, type: 'true', tags: ['bond:ursus:bleed', 'hpLoss'] });
      if (left <= 0) b.removeBuff(u, buff);
    },
  });
  return buff;
}

/**
 * 伊比利亚 iberiaShip (bondeffect_iberia, buff key `act3autochess_bond_eff_iberia[enemy]`):
 *   「干员或炼金单元每次造成伤害时，使目标每秒受到该单位攻击力{0}的持续法术伤害，至多叠加10次，持续10秒」
 *   (`dot_atk_scale_base` + `dot_atk_scale_per_stack`·L, `dot_duration`) — a member, or a summon it owns (炼金单元), as the
 *   applyer; the stacks are the record's 10 (the text's 「至多叠加10次」: no blackboard key).
 *   6 members: the dot ×2, plus 「使目标移动速度-4%（至多-80%），持续10秒」
 *   (`[speed].move_speed`, `[speed].max_stack_cnt`, `[speed].speed_duration`), plus 「20%概率弹射到周围一定范围内的敌人
 *   造成300%攻击力的法术伤害」 (`prob_base` + `prob_per_stack`·L, `range_radius`, `atk_scale`).
 */
function installIberia(battle, pid, bb, members) {
  const L = () => S.bondLayersTotal(battle, pid, 'iberiaShip');
  const memberSet = new Set(members);
  const isSource = (u) => !!u && (memberSet.has(u) || (u.kind === 'token' && memberSet.has(u.ownerUnit)));
  const six = reached(battle, pid, 'iberiaShip', num(bbNum(bb, 'power_bond_char_cnt'), 6));
  const dotDur = num(bbNum(bb, 'dot_duration'), 10);
  const dotBase = num(bbNum(bb, 'dot_atk_scale_base'), 0);
  const dotPer = num(bbNum(bb, 'dot_atk_scale_per_stack'), 0);
  const MAX_DOT_STACKS = 10; // 「至多叠加10次」 (effect text; the blackboard carries no count)
  const SPP = 'act3autochess_bond_eff_iberia[enemy][speed]';
  const slowPer = Math.abs(num(bbNum(bb, `${SPP}.move_speed`), 0));
  const slowN = num(bbNum(bb, `${SPP}.max_stack_cnt`), 0);
  const slowDur = num(bbNum(bb, `${SPP}.speed_duration`), dotDur);
  const slowCap = slowPer * Math.max(1, Math.round(slowN));
  const srcBase = num(bbNum(bb, 'prob_base'), 0);
  const srcPer = num(bbNum(bb, 'prob_per_stack'), 0);
  const bounceR = num(bbNum(bb, 'range_radius'), 0);
  const bounceScale = num(bbNum(bb, 'atk_scale'), 0);
  /** enemy → { n: dot stacks, per: damage a stack ticks for, until, src } */
  const dot = new Map();
  /** enemy → slow stack count (the `slow` status carries the resulting fraction) */
  const slow = new Map();

  battle.on('hit', ({ source: u, target: t, dmg }) => {
    if (!isSource(u) || !isEnemyTarget(t)) return;
    // its own riders (the tick, the riposte) are damage the bond caused: they do not apply or re-roll it
    if (dmg?.tags?.some((tag) => tag === 'item' || (typeof tag === 'string' && (tag.startsWith('bond:') || tag.startsWith('item:'))))) return;
    const atk = num(u.s.atk, 0);
    const mult = six ? 2 : 1;
    if (dotDur > 0 && atk > 0) {
      const per = (dotBase + dotPer * L()) * mult * atk;
      if (per > 0) {
        const cur = dot.get(t) ?? { n: 0, per: 0, until: 0, src: null };
        cur.n = Math.min(MAX_DOT_STACKS, cur.n + 1);
        cur.per = per;
        cur.until = battle.time + dotDur;
        cur.src = u;
        dot.set(t, cur);
      }
    }
    if (!six) return;
    if (slowPer > 0 && slowDur > 0) {
      const cur = slow.get(t) ?? { n: 0 };
      cur.n = Math.min(Math.max(1, Math.round(slowN)), cur.n + 1);
      slow.set(t, cur);
      battle.applyStatus(t, 'slow', { duration: slowDur, value: Math.min(slowCap, slowPer * cur.n), source: u });
    }
    if (bounceR > 0 && bounceScale > 0 && atk > 0) {
      const p = Math.min(1, srcBase + srcPer * L());
      if (p > 0 && battle.rng() < p) {
        const amount = bounceScale * atk;
        S.fxOn(battle, 'bondProc', t, 'bond:iberiaShip', 'bounce', { from: u.id, amount, r: bounceR });
        // [ASSUMED] the riposte hits every OTHER enemy within `range_radius` of the struck target: the record gives one
        // radius and one damage scale, not a target count.
        for (const e of battle.foesInRadius(t.x, t.y, bounceR)) {
          if (!e.alive || e === t) continue;
          battle.dealDamage({ source: u, target: e, amount, type: 'arts', attackType: 'BUFF',
            applyWay: 'NONE', dodgeMode: 'ignore', tags: ['bond:iberia:bounce'] });
        }
      }
    }
  });

  if (dotDur > 0) {
    battle.every(1, () => {
      for (const [e, s] of dot) {
        if (!e.alive || e.removed || !(s.n > 0) || battle.time > s.until + 1e-9) { dot.delete(e); continue; }
        battle.dealDamage({ source: s.src, target: e, amount: s.per * s.n, type: 'arts', attackType: 'BUFF',
          applyWay: 'NONE', dodgeMode: 'ignore', tags: ['bond:iberia', 'dot', 'periodic'] });
      }
    });
  }
}

/**
 * 莱塔尼亚 lethaniaShip (bondeffect_lethania):
 *   「【莱塔尼亚】干员和召唤物攻击力{0}」 (`atk_base` + `atk_per_stack`·L, on members and the summons they own);
 *   「场上敌人被击倒时在附近召唤"一个小节"（场上最多存在10个）」 (`summon_cnt_max_1`) — the official enemy_9025_aclts;
 *   6 members: 「召唤"一个小节"时{1}概率改为"一个乐部"」 (`big_prob_base` + `big_prob_per_stack`·L ≤ `big_prob_max`,
 *   enemy_9026_acltm), 「在场时使【莱塔尼亚】干员攻击速度提升」, 「场上召唤物上限提升至20」 (`summon_cnt_max_2`), and
 *   「场上我方干员被击倒时会额外召唤"一个小节"」.
 *   The ASPD value exists only in effectDesc (攻速+20 — the blackboard has no ASPD key): [ASSUMED] 20, 仅文案，数值缺失.
 */
function installLethania(battle, pid, bb, members) {
  const L = () => S.bondLayersTotal(battle, pid, 'lethaniaShip');
  const memberSet = new Set(members);
  const atkMods = () => S.directMods({ atk: num(bbNum(bb, 'atk_base', 'base_atk'), 0) + num(bbNum(bb, 'atk_per_stack'), 0) * L() });
  const applyOne = (u) => S.passiveBuff(battle, u, 'bond:lethania', atkMods());
  const apply = () => {
    for (const u of members) applyOne(u);
    for (const t of battle.allyUnits) if (t.alive && t.kind === 'token' && memberSet.has(t.ownerUnit)) applyOne(t);
  };
  apply();
  onLayers(battle, pid, 'lethaniaShip', apply);
  battle.on('reserveCreated', ({ unit }) => {
    if (unit.ownerId !== pid || !S.isMember(battle, unit, 'lethaniaShip')) return;
    members.push(unit);
    apply();
  });
  // summons, and the tokens a member's skill makes: 「干员和召唤物攻击力」 covers both
  battle.on('deploy', ({ unit }) => {
    if (unit && unit.kind === 'token' && (memberSet.has(unit.ownerUnit) || unit.ownerId === pid)) applyOne(unit);
  });

  const six = reached(battle, pid, 'lethaniaShip', num(bbNum(bb, 'power_bond_char_cnt'), 6));
  const cap1 = num(bbNum(bb, 'summon_cnt_max_1'), 10);
  const cap2 = num(bbNum(bb, 'summon_cnt_max_2'), 20);
  const bigBase = num(bbNum(bb, 'big_prob_base'), 0);
  const bigPer = num(bbNum(bb, 'big_prob_per_stack'), 0);
  const bigCap = num(bbNum(bb, 'big_prob_max'), 1);
  const enemyDef = id => battle.data?.rawEnemy?.(id);
  const summonDef = id => {
    const raw = enemyDef(id);
    if (!raw) return null;
    const radius = raw.stats?.rangeRadius || 0;
    const rangeGrid = [];
    for (let r = -Math.ceil(radius); r <= Math.ceil(radius); r++) {
      for (let c = -Math.ceil(radius); c <= Math.ceil(radius); c++) {
        if (Math.hypot(r, c) <= radius) rangeGrid.push([r, c]);
      }
    }
    return { ...raw, rangeGrid, abnormal: ['healFree'], dmgType: raw.stats?.dmgType ?? 'arts',
      attackKind: radius > 0 ? 'ranged' : 'melee', projectile: radius > 0 ? 'orb' : 'none',
      canHitFly: radius > 0 };
  };
  const hasToken = id => !!(enemyDef(id) || battle.data?.getToken?.(id));
  const auraKey = 'bond:lethania:aspd';
  const aspd = num(enemyDef(LETHANIA_BAR)?.talents?.bb?.['Aura.base_attack_speed'], 20);
  const updateAura = () => {
    const live = battle.allyUnits.some(u => u.defId === LETHANIA_BAR && u.ownerId === pid && S.onField(u));
    for (const u of members) {
      if (live) S.passiveBuff(battle, u, auraKey, { aspd });
      else if (u.findBuff(auraKey)) battle.removeBuff(u, auraKey);
    }
  };
  const kitOf = (id, def) => ({
    trait: { noHeal: true },
    install(b, unit) {
      b.addBuff(unit, { key: 'bond:lethania:healFree', flags: { healFree: true }, persist: true, allowDead: true });
      installLethaniaMarch(b, unit, def.stats?.rangeRadius ?? 0);
      const bb = def?.talents?.bb || {};
      const ratio = num(bb['Bleeding.hp_ratio'], 0);
      const interval = num(bb['Bleeding.interval'], 1);
      if (ratio > 0 && interval > 0) b.every(interval, () => {
        if (unit.alive) b.dealHPLose({ target: unit, amount: unit.s.maxHp * ratio });
      }, { owner: unit });
      if (id !== LETHANIA_BAR) return;
      const hitsToCharge = num(def?.sp?.maxSp, 3);
      let attacks = 0;
      b.on('beforeAttack', ctx => {
        if (ctx.attacker !== unit || !ctx.targets.length) return;
        if (++attacks <= hitsToCharge) return;
        attacks = 0;
        ctx.targets = [...ctx.targets, ctx.targets[0]];
      }, { owner: unit });
      b.on('death', ({ unit: dead }) => { if (dead === unit) updateAura(); }, { owner: unit });
    },
  });
  const count = () => battle.allyUnits.filter((t) => t.alive && t.kind === 'token' && t.ownerId === pid
    && (t.defId === LETHANIA_NOTE || t.defId === LETHANIA_BAR)).length;
  const ownerOf = () => members.find((m) => S.onField(m)) ?? members[0] ?? null;
  /** Summon one 小节 (or, from the 6-member tier, a 乐部) on a free tile near (r, c); null when the field is full. */
  const summonNear = (r, c) => {
    const cap = six ? cap2 : cap1;
    if (!(cap > 0) || count() >= cap) return null;
    const o = ownerOf();
    if (!o) return null;
    let id = LETHANIA_NOTE;
    if (six && bigBase + bigPer * L() > 0) {
      const p = Math.min(bigCap > 0 ? bigCap : 1, bigBase + bigPer * L());
      if (battle.rng() < p) id = LETHANIA_BAR;
    }
    if (!hasToken(id)) id = id === LETHANIA_NOTE && hasToken(LETHANIA_BAR) ? LETHANIA_BAR : LETHANIA_NOTE;
    if (!hasToken(id)) return null; // the data build has no summon record: nothing to summon
    const tiles = [[0, 0], ...S.N8, [2, 0], [-2, 0], [0, 2], [0, -2]];
    for (const [dr, dc] of tiles) {
      if (!battle.grid.groundPassable(r + dr, c + dc)) continue;
      const def = summonDef(id);
      const u = battle.spawnToken(o, id, r + dr, c + dc, {
        anySource: true,
        ...(def ? { def, artId: id, stats: { moveSpeed: def.stats.moveSpeed }, kit: kitOf(id, def) } : {}),
      });
      if (u) {
        if (id === LETHANIA_BAR) updateAura();
        return u;
      }
    }
    return null;
  };

  // 「场上敌方单位被击倒时在附近召唤…」 — every enemy the field loses (any killer: the bond names the field's enemies)
  battle.on('kill', ({ victim }) => {
    if (!victim || victim.side !== 'enemy') return;
    summonNear(Math.round(victim.y), Math.round(victim.x));
  });
  if (!six) return;
  // 「场上我方干员被击倒时会额外召唤"一个小节"」
  battle.on('death', ({ unit }) => {
    if (!unit || unit.side !== 'ally' || unit.kind !== 'op' || unit.ownerId !== pid) return;
    summonNear(unit.tileR, unit.tileC);
  });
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
  // 第三期 (V3_1): 拉特兰 is gone from that season's bond set, these three replace it.
  ursusShip: installUrsus,
  iberiaShip: installIberia,
  lethaniaShip: installLethania,
});

/**
 * 第三期's `auto_chess_effect_replace` pairs of a player's strategy: `{ <fromEffectId>: <toEffectId> }`, or null when the
 * band replaces nothing (the default / 第一期 / 第二期 builds: no band carries the key, so `install` never allocates).
 *
 * Read straight from the strategy's own record instead of only from the battle store: the content modules install in
 * `bonds → … → bands` order (content/index.js DOMAIN_NAMES), so `bands/battle.js installEffectReplace` has not run yet
 * when this layer installs its bonds. The store is still honoured first (it is the published contract); this is the
 * derivation that makes the replacement independent of that order.
 */
function bandEffectReplaceOf(ps) {
  const rec = ps && ps.bandId ? S.bandRecord(ps.bandId) : null;
  let out = null;
  for (const b of (rec && Array.isArray(rec.buffs) ? rec.buffs : [])) {
    const bb = b && b.key === 'auto_chess_effect_replace' ? b.bbStr : null;
    if (!bb || typeof bb !== 'object') continue;
    for (const [from, to] of Object.entries(bb)) {
      if (from === 'key' || typeof to !== 'string' || !to) continue;
      (out ?? (out = {}))[from] = to;
    }
  }
  return out;
}

export function install(battle) {
  if (!battle || !Array.isArray(battle.players)) return;
  // 第三期's `auto_chess_effect_replace` (7 strategies swap a bond's effect: 望's 炎 → the classic 炎 direction, 洛洛's the
  // other way round …). A replaced bond takes its numbers from that effect's `effects.json` record instead of its own.
  // No replacement (the default / 第一期 / 第二期 builds) ⇒ the plain `bondBb` lookup, byte-identical to before; the tables
  // are read once per player here, never per frame.
  const rep = S.battleStore(battle, 'bandEffectReplace', () => new Map());
  for (const p of battle.players) {
    const pid = p.playerId;
    if (!p.bonds || typeof p.bonds !== 'object') continue;
    const published = rep.size ? rep.get(pid) : null;
    const pairs = published ? null : bandEffectReplaceOf(p);
    for (const [bondId, fn] of Object.entries(INSTALLERS)) {
      if (!S.bondActive(battle, pid, bondId)) continue;
      let toEffect = published ? (published.get(bondId) ?? null) : null;
      if (!toEffect && pairs) toEffect = pairs[S.bondRecord(bondId)?.effectId] ?? null;
      const replacement = toEffect ? S.effectRecord(toEffect) : null;
      let bb = bbOfRecord(replacement) ?? bondBb(bondId);
      if (!bb) continue;
      if (replacement && bondId === 'yanShip') {
        const spawn = S.buffParams(replacement, /_eff_yan\[spawn\]$/);
        if (spawn) bb = { ...bb, ...spawn, key: bb.key };
      }
      const members = S.bondMembers(battle, pid, bondId);
      if (!members.length) continue;
      fn(battle, pid, bb, members);
    }
  }
}

/**
 * Equipment milestones: every `layer` layers pay `count` items of `pool` once (counter = milestones paid).
 * This is a bond effect, so it pays only while the bond is active.
 * milestones crossed while it was inactive ("无需激活" sources such as 烛煌) are paid as soon as it lights up — the
 * onActiveBonds hook of the recompute that activated it, e.g. placing the third member in prep (the maintainer's report
 * of the official game, 2026-10-15; research 02 §3.3 / §8 Q7: the payout counts layers added while inactive) — and
 * the hooks below catch up anything a capped nested dispatch skipped; same rule as 远见 / 奇迹 (addon/meta.js).
 */
function payLayerEquipment(ctx, bondId, counter, toastText) {
  if (!ctx.bondActive(bondId)) return 0;
  const p = S.buffParams(ctx.data?.bonds?.[bondId] ?? S.bondRecord(bondId), EQUIP_REWARD_KEY);
  const step = Math.floor(num(p?.layer, 0));
  if (!p || !(step > 0)) return 0;
  const due = Math.floor(ctx.layers(bondId) / step);
  // [ASSUMED] DESIGN §32.5: each milestone pays at most the official `count` cap. Official count is 1.
  const count = Math.min(bbCap('count'), Math.max(0, Math.floor(num(p.count, 1))));
  let granted = 0;
  // re-read the counter every milestone: grantItem dispatches onGain, which re-enters this function (nested payments
  // must not be paid twice by the outer loop)
  for (let guard = 0; guard < 100; guard++) {
    const paid = ctx.counter(counter);
    if (paid >= due) break;
    ctx.setCounter(counter, paid + 1);
    for (let i = 0; i < count; i++) {
      const id = ctx.rollItem({ pool: p.pool });
      // onPrepEnd: grantItem stows this and does not merge until the next prep start, so a second copy does not
      // take an equipped hammer off for the fight (effectsMeta _deferItemMerge). [ASSUMED] every item that hook grants.
      if (id && ctx.grantItem(id, { source: `bond:${bondId}` })) granted++;
    }
  }
  if (granted && typeof ctx.toast === 'function') ctx.toast(toastText(granted), 'info');
  return granted;
}

export function payHammers(ctx) {
  return payLayerEquipment(ctx, 'victoriaShip', VICTORIA_COUNTER, n => msg('【维多利亚】获得{n}件维式重锤', { n }));
}

function payKjeragIce(ctx) {
  return payLayerEquipment(ctx, 'kjeragShip', KJERAG_COUNTER,
    () => msg('{who}：获得{name}', { who: dn('谢拉格'), name: dn('谢拉格不融冰') }));
}

/**
 * Catch up rewards on bond activation and ordinary match hooks. onLayers only handles the reward bond's own gains.
 */
const EQUIP_REWARD_HOOKS = Object.freeze(['onLayers', 'onActiveBonds', 'onRoundStart', 'onPrepStart', 'onPrepEnd', 'onBuy', 'onGain', 'onSold', 'onMerge']);

export function registerMeta(registry) {
  for (const [bondId, pay] of [['victoriaShip', payHammers], ['kjeragShip', payKjeragIce]]) {
    const prev = typeof registry.get === 'function' ? registry.get(`bond:${bondId}`) : null;
    const handler = { ...(prev || {}) };
    for (const hook of EQUIP_REWARD_HOOKS) {
      const before = prev && typeof prev[hook] === 'function' ? prev[hook] : null;
      handler[hook] = function layerEquipment(ctx, ev) {
        if (before) before.call(this, ctx, ev);
        if (hook === 'onLayers' && ev?.bondId !== bondId) return;
        pay(ctx);
      };
    }
    registry.bond(bondId, handler);
  }
}
