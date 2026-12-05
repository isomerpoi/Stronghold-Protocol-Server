// server/sim/content/garrisons/battle.js — IN_BATTLE 特质 (garrisons) of the operators on the field.
//
// Each operator carries `unit.def.raw.garrisonIds` (elite chess carry the `_b` garrisons); the IN_BATTLE ones are
// dispatched here by their effectKey (bbStr.key for battle runes, else effectType — docs/DATA.md §4):
//
//   ADD_BOND            grants `give_garrison_id` to other operators before the first deployment (targets parsed from
//                       the text: 身前一格 / 身前一格【X】/ 自身和身前一格 / 同一行最右边 / 所有【X】). A unit owns a garrison id
//                       at most once (耀骑士临光 already carries the 144/159 it grants to itself). A granted trait keeps
//                       its data cap like a native one: 华法琳's garrison_95 stops at 7 / 14 layers per battle (PRTS 下半
//                       3月27日更新#2: 「从 初始12/精锐24 降低至 初始7/精锐14」; GitHub #175, PR #192 by @kukiC).
//   layer events        act1autochess_gar_event_useskill (skillStart) · _selfkillenemy (kill, every check_cnt) ·
//                       _selfdead (death 'killed'; texts with 替身 also on every substitute ⇄ body swap, read from the
//                       dollkeeper flag unit.trait.doll) · _consume_ammo (ammoUsed; range_id 0-1 self, 1-1 front tile,
//                       x-5 self + 4 adjacent, pooled counter) · _enemy_abflag_inrange (an enemy in range ENTERS
//                       'freeze' / 'fear', × prob) · act2autochess_gar_event_onstart (every deploy) ·
//                       act2autochess_gar_event_allyenemy_sleepstun_inrange (an enemy or operator in range ENTERS
//                       sleep / stun). "进入…时": re-applying a running status (a refresh) is not a new entry
//                       (engine statusApplied ctx.entered) — except a pulse that re-applies its own short status as a
//                       fresh one (applyStatus `reenter`: 缇缇 S2's sleep ward, DESIGN §24.8).
//                       Targets: bond_by_id / bond_self (own active bonds) / bond_actived_maxstack;
//                       amounts: by_count / by_charcount_samerow / by_charlevel; conditions character_same_row /
//                       character_same_col (≥ check_count incl. self). Gains go through support.gainLayers with
//                       reason 'garrison', source = the trait's owner, cap = max_add_count_per_battle per (instance, bond)
//                       — per instance for bond_actived_maxstack (塑心: the highest bond may change, the cap does not).
//   act1autochess_gar_event_addition_cnt (魔王)  layerGain: a 'garrison' gain whose source stands on the tile in front
//                       of 魔王 (range_id 1-1) — or was knocked out there this instant (幽灵鲨 "被击倒时"; engine ctx.tile)
//                       — gets +extra_cnt per bond (the extra does not count toward the source's per-battle cap).
//   stat traits         GAIN_BUFF (battleRuneKey char_attribute_mul "攻击力和生命值+20%": a rune on the chess's base
//                       attributes, so atkMul / hpMul), attr_common_global_buff (spRecoveryFlat; "+X%" ATK / HP would be
//                       直接乘算), attrByBond ("每叠加N层…+X%": 直接乘算, support directMods),
//                       respawnTimeByBond, attrByBond_add_onstart, ab_damageScaleByBond — layer readers use
//                       floor(Σ layers of the listed ACTIVE bonds / divide_num) and are recomputed after every layer
//                       gain (research 02 §5 [ASSUMED] only active bonds count).
//   hit modifiers       act1autochess_gar_eff_attack_enemy (dmg.amount × atk vs check_tag enemies),
//                       ab_damageScaleByBond (bound / sluggish targets), _chaos (弱点伤害, research 04 glossary:
//                       phys/arts → whichever deals MORE after the engine's mitigation incl. the attacker's DEF/RES
//                       ignore and dealt/taken multipliers; a tie keeps the type).
//   NONE                风丸 "2 copies merge" — prep rule (chess.upgradeNum 2), nothing in battle.
//
// 第三期 (M0 数据第三期, 卫戍特质 of 335 records):
//   temp layers         「使已激活的【X】临时层数+N」 (bb.bond_add_as_tmp,  garrison_13 "战斗开始时") and 「转化N层【X】临时
//                       层数为固定层数」 (SERVER_CONVERT_TEMP_BOND / _BY_BOND_CHAR, garrison_184 / 21). TEMP layers live in
//                       the battle only (battle.addTempLayers, support.gainTempLayers): they raise the 「受层数影响」 readings
//                       of the bond for this battle through support.bondLayersTotal and never settle — so a conversion can
//                       only happen while both counters exist, i.e. at the battle's end (see below).
//   SERVER_BATTLE_FIN   a 第三期-only eventType; the match's dispatcher has no hook for it (server/match/effectsMeta.js
//                       GARRISON_HOOK maps only the prep-side families), and two of its traits handle the battle-only temp
//                       counter. Its traits therefore install here, on `battleEnd` — the instant the official 「进入休整期
//                       时」/「战斗结束时」 begins. `S.gainLayers` writes `pp.layerGains`, which the settle applies
//                       (server/match/match/settle.js), so such a gain reaches the match exactly like any other IN_BATTLE
//                       layer gain. No 第一/第二期 data carries this eventType (data/*.json, data/versions/*), so the default
//                       version's behaviour is unchanged (test/content/v3-garrisons-temp.test.js).
//
// Hooks: priority 0, except 弱点伤害 (damageCalculate, WEAKNESS_PRIORITY −10: decided on the final amount after the ATK
// multipliers). install() registers nothing when no operator carries an IN_BATTLE garrison.

import { skillStackCapBonus } from '../bands/skill.js';
import * as S from '../support/index.js';
import { mitigate, attackInput } from '../../attack.js';
import { frontOf } from '../../dir.js';
import { ELEMENT } from '../../constants.js';
import { summonRightmostReserve } from '../bands/battle.js';

const ids = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const EMPTY = Object.freeze([]);
/** Status keys for check_ab_flag values used by the data (16 = 冻结, 33 = 恐惧). */
const AB_FLAG_STATUS = Object.freeze({ 16: 'freeze', 33: 'fear', 1001: 'stun', 1002: 'levitate' });
/** 第三期's battle-end eventType (no match-side hook; installed here, see the header). */
const BATTLE_FIN = 'SERVER_BATTLE_FIN';

/** Alive operators of one player (「存活的我方干员」). */
function aliveOps(battle, pid) {
  let n = 0;
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && u.alive) n++;
  return n;
}

/** Operators of one player standing on this battlefield and counting the bond `bondId` (「场上每有一名【X】干员」). */
function onFieldOfBond(battle, pid, bondId) {
  let n = 0;
  for (const u of battle.allyUnits) {
    if (!S.isOp(u) || u.ownerId !== pid || !S.onField(u)) continue;
    if (S.unitBonds(u).includes(bondId)) n++;
  }
  return n;
}

function garrisonIdsOf(u) {
  const list = u?.def?.raw?.garrisonIds ?? u?.def?.garrisonIds;
  return Array.isArray(list) ? list : EMPTY;
}

/** 远牙: the trait its own traits grant also gains on body / substitute switches (act2autochess_gar_event_onstart). */
const FAR_TOOTH_CHAR = 'char_430_fartth';
let FAR_TOOTH = null;
let FAR_TOOTH_DATA = null;
const FAR_TOOTH_DEFAULT = Object.freeze(new Set(['garrison_108_a', 'garrison_108_b']));
/**
 * The garrison ids 远牙's own traits grant (bbStr.give_garrison_id): garrison_108_a/b (granted by garrison_148_a/b), or
 * on another version's build (S.isVersionData) the grants found by charId over its official chess records — garrison
 * and chess ids are season-local.
 */
function farToothGrants() {
  const d = S.gameData();
  if (!S.isVersionData(d)) return FAR_TOOTH_DEFAULT;
  if (FAR_TOOTH_DATA !== d) {
    FAR_TOOTH_DATA = d;
    FAR_TOOTH = new Set();
    for (const [id, c] of Object.entries(d.chess || {})) {
      if (c?.charId !== FAR_TOOTH_CHAR || !S.isOfficialId('chess', id) || !Array.isArray(c.garrisonIds)) continue;
      for (const gid of c.garrisonIds) {
        const give = S.garrisonRecord(gid)?.bbStr?.give_garrison_id;
        if (typeof give === 'string' && give) FAR_TOOTH.add(give);
      }
    }
  }
  return FAR_TOOTH;
}

// ---------------------------------------------------------------------------------------------------------------------
// install

export function install(battle, units = battle.allyUnits) {
  const state = S.battleStore(battle, 'garrisons:instances', () => ({ owned: new Map(), all: [], hooked: false }));
  if (!state.hooked) {
    state.hooked = true;
    battle.on('reserveCreated', ({ unit }) => install(battle, [unit]));
  }
  const all = [];
  const owned = state.owned; // unit → Set(garrisonId)
  const add = (unit, g, grantedBy = null) => {
    let set = owned.get(unit);
    if (!set) { set = new Set(); owned.set(unit, set); }
    if (set.has(g.garrisonId)) return null;
    set.add(g.garrisonId);
    const bb = g.bb || {};
    const baseCap = S.num(bb.max_add_count_per_battle, 0);
    const capOwner = grantedBy && g.bbStr?.fork_shared_grant_cap ? grantedBy.unit : unit;
    const cap = baseCap > 0 ? baseCap + skillStackCapBonus(capOwner.player?.input?.skillMarks, capOwner.uid) : Infinity;
    const it = {
      unit, g, gid: g.garrisonId, key: g.effectKey, bb, bbStr: g.bbStr || {}, grantedBy,
      baseCap: cap, cap, capKey: `gar:${g.garrisonId}:${capOwner.id}`, cnt: 0, k: -1,
    };
    all.push(it);
    return it;
  };
  for (const u of units) {
    if (!S.isOp(u)) continue;
    const records = garrisonIdsOf(u).map(gid => S.garrisonRecord(gid)).filter(Boolean);
    // Trigger payloads execute when their parent event fires. They are not opening passives.
    const triggered = new Set(records.filter(g => [
      'act3autochess_gar_effect_minus_respawn', 'act3autochess_gar_effect_switchcharinhand[trigger]',
      'act3autochess_gar_effect_addsp_inrange', 'act3autochess_gar_effect_attrbybond_inrange',
    ].includes(g.bbStr?.garrison_trigger_buff_key)).map(g => g.bbStr.garrison_trigger_buff_garrison_key));
    for (const g of records) {
      if (triggered.has(g.garrisonId)) continue;
      // 第三期's battle-end family (SERVER_BATTLE_FIN) installs here too: only the keys this module implements do anything
      // (the INSTALLERS lookup is by effectKey), and the family exists in no 第一/第二期 data set.
      if (g && (g.eventType === 'IN_BATTLE' || g.eventType === BATTLE_FIN)) add(u, g);
    }
  }
  if (!all.length) return;

  const grants = [];
  for (const it of all.slice()) {
    if (it.key !== 'ADD_BOND' && it.g.battleRuneKey !== 'give_garrion_to_front') continue;
    const g2 = S.garrisonRecord(it.bbStr.give_garrison_id ?? it.bbStr.give_garrion_id);
    if (!g2 || g2.eventType !== 'IN_BATTLE') continue;
    for (const t of grantTargets(battle, it)) {
      const got = add(t, g2, it);
      if (got) grants.push(got);
    }
  }

  const by = new Map();
  for (const it of all) {
    let arr = by.get(it.key);
    if (!arr) { arr = []; by.set(it.key, arr); }
    arr.push(it);
  }
  state.all.push(...all);
  raiseStackCaps(battle, state.all);
  installUrsusTempBonus(battle, by);
  for (const [key, list] of by) {
    const inst = INSTALLERS[key];
    if (inst) inst(battle, list);
  }
  installHitMods(battle, by);
  installReaders(battle, by);

  if (grants.length) {
    battle.on('battleStart', () => {
      for (const it of grants) S.fxOn(battle, 'garrisonGrant', it.unit, `gar:${it.grantedBy.gid}`, it.gid, { from: it.grantedBy.unit.id });
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// ADD_BOND targets (before deployment: home tiles)

function opsOf(battle, pid) {
  const out = [];
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && !u.removed) out.push(u);
  return out;
}
function opAtHome(battle, pid, r, c) {
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && !u.removed && u.homeR === r && u.homeC === c) return u;
  return null;
}

function grantTargets(battle, it) {
  const u = it.unit;
  const desc = it.g.desc || '';
  const need = it.bbStr.check_bond_id || null;
  const ok = (t) => !!t && (!need || S.isMember(battle, t, need));
  if (it.bbStr.fork_grant_behind) {
    const [row, col] = frontOf(u.homeR, u.homeC, u.dir, -1);
    const target = opAtHome(battle, u.ownerId, row, col);
    return ok(target) ? [target] : [];
  }
  const front = () => { const [fr, fc] = frontOf(u.homeR, u.homeC, u.dir); return opAtHome(battle, u.ownerId, fr, fc); };
  if (desc.includes('所有')) return opsOf(battle, u.ownerId).filter(ok);
  if (desc.includes('同一行最右边')) {
    let best = null;
    for (const t of opsOf(battle, u.ownerId)) {
      if (t.homeR !== u.homeR) continue;
      // a board position ("最右边" of the player's own board: the mirrored Final Assault right side counts from the left)
      const col = (x) => (x.player && x.player.mirror ? -x.homeC : x.homeC);
      if (!best || col(t) > col(best)) best = t;
    }
    return ok(best) ? [best] : [];
  }
  const out = [];
  if (desc.includes('自身和身前') && ok(u)) out.push(u);
  const f = front();
  if (ok(f)) out.push(f);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// layer gains

function targetBonds(battle, it) {
  const u = it.unit;
  switch (it.bbStr.bond_type) {
    case 'bond_self': return S.unitBonds(u).filter((b) => S.bondActive(battle, u.ownerId, b));
    case 'bond_allinrange': {
      if (it.bbStr.bond_range_id !== 'b-4') return EMPTY;
      const [r, c] = frontOf(u.tileR, u.tileC, u.dir, -1);
      const behind = opAtTile(battle, u.ownerId, r, c);
      return behind ? S.unitBonds(behind) : EMPTY;
    }
    case 'bond_actived_maxstack': { const b = S.topActiveBond(battle, u.ownerId); return b ? [b] : EMPTY; }
    default: return ids(it.bbStr.bond_id);
  }
}

function amountOf(battle, it) {
  const bb = it.bb;
  switch (it.bbStr.bond_add_type) {
    case 'by_charcount_samerow': return S.rowMates(battle, it.unit).length * S.num(bb.bond_add_count_multi, S.num(bb.bond_add_count, 1));
    case 'by_charlevel': return S.tierOf(it.unit) * S.num(bb.bond_add_count, 1);
    default: return S.num(bb.bond_add_count, 0);
  }
}

function conditionMet(battle, it) {
  const ck = it.bbStr.conditionkey;
  const need = S.num(it.bb.check_count, 0);
  if (ck === 'character_same_row') return S.rowMates(battle, it.unit).length >= need;
  if (ck === 'character_same_col') {
    let n = 0;
    for (const a of battle.allyUnits) if (S.isOp(a) && a.ownerId === it.unit.ownerId && S.onField(a) && a.tileC === it.unit.tileC) n++;
    return n >= need;
  }
  return true;
}

/** Fire a layer-gain garrison instance. Returns the layers added. */
export function fireGain(battle, it) {
  if (!conditionMet(battle, it)) return 0;
  const bonds = targetBonds(battle, it);
  if (!bonds.length) return 0;
  let n = amountOf(battle, it);
  // bond_actived_maxstack (塑心 garrison_90 "当前已激活且层数最多的盟约层数+1（每场作战至多10层）"): the cap is the instance's
  // own over the battle, whichever bond is the highest at each gain — per (instance, bond) a change of the highest bond
  // granted a fresh 10 (PR #178 review). The base amount counts toward it (魔王's extra does not, as in gainLayers).
  const whole = it.bbStr.bond_type === 'bond_actived_maxstack' && Number.isFinite(it.cap);
  if (whole) {
    n = Math.min(Math.floor(n), Math.max(0, Math.floor(it.cap) - (it.wholeUsed ?? 0)));
    if (!(n > 0)) return 0;
  }
  // 第三期: bb.bond_add_as_tmp ("使已激活的【X】临时层数+N", garrison_13 战斗开始时) writes the battle-only temp counter.
  const added = S.num(it.bb.bond_add_as_tmp, 0) > 0
    ? S.gainTempLayers(battle, {
      playerId: it.unit.ownerId, bonds, n, requireActive: true, source: it.unit, reason: 'garrison',
      cap: whole ? Infinity : it.cap, capKey: whole ? null : it.capKey,
    })
    : S.gainLayers(battle, {
      playerId: it.unit.ownerId, bonds, n, requireActive: true, source: it.unit, reason: 'garrison',
      cap: whole ? Infinity : it.cap, capKey: whole ? null : it.capKey,
    });
  if (whole && added > 0) it.wholeUsed = (it.wholeUsed ?? 0) + n;
  if (added > 0) S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, it.key, { n: added });
  return added;
}

/**
 * 第三期 SERVER_CONVERT_TEMP_BOND(_BY_BOND_CHAR): turn `want` TEMP layers of `it.bbStr.bond` into persistent layers at the
 * battle's end. The temp stack only holds so many layers, and two conversion traits of one player must not convert the
 * same layer twice — the per-battle store keeps what this battle's conversions already charged. The persistent gain goes
 * through `S.gainLayers` (settled by the match like any other IN_BATTLE layer gain).
 *
 * [ASSUMED] `bb.count` reads as "convert N layers" (转化N层…为固定层数), not "convert 1 layer per N": garrison_184_a's
 * text says 2 with bb.count 2 and its elite 4 with bb.count 4, so the blackboard is the layer count itself.
 * [ASSUMED] `_BY_BOND_CHAR`'s 「场上每有一名【乌萨斯】干员」 counts operators only (`S.isOp`: summons / tokens / devices
 * are not 干员), at their normal and elite form alike (both are the same operator on the field), and only while they stand
 * on this battlefield (`S.onField`: deployed and alive) — the text says 场上, not 存活.
 */
function convertTemp(battle, it, want) {
  const bond = it.bbStr.bond;
  const pid = it.unit.ownerId;
  if (typeof bond !== 'string' || !bond || !(want > 0)) return 0;
  const used = S.battleStore(battle, 'support:tempConvert', () => new Map());
  const key = `${pid}|${bond}`;
  const room = S.tempLayersOf(battle, pid, bond) - (used.get(key) ?? 0);
  const n = Math.min(Math.floor(want), Math.max(0, Math.floor(room)));
  if (!(n > 0)) return 0;
  const added = S.gainLayers(battle, { playerId: pid, bonds: bond, n, requireActive: true, source: it.unit, reason: 'garrison' });
  if (added > 0) {
    used.set(key, (used.get(key) ?? 0) + n);
    S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, it.key, { n: added });
  }
  return added;
}

// ---------------------------------------------------------------------------------------------------------------------
// 第三期 in-range / cap-shape traits (act3autochess_gar_effect_addsp_inrange, _attrbybond_inrange, _bondstackmax)
//
// `range_id` is the official client's effect shape: '0-1' self, '1-1' the tile in front, 'x-5' self + the 4 orthogonal
// neighbours ("使自身及周围四格的干员…"), 'x-4' the 8 neighbours ("周围八格…", the holder excluded). [ASSUMED] '1-5'
// (garrison_233 「使身前一格干员回复2点技力」) is the front operator alone: the official text names one operator, so the
// shape id is not widened to its cross.

/** Operators an in-range 第三期 trait reaches (own player, on the field). */
function shapeTargets(battle, holder, shape, { bondId = null, includeSelf = true } = {}) {
  const out = [];
  const cur = S.onField(holder) ? holder : null;
  if (includeSelf && cur && !['x-4', '1-1', '1-5', 'fork_behind'].includes(shape)) out.push(cur);
  const add = (u) => {
    if (!u || !S.isOp(u) || !S.onField(u) || u === holder || u.ownerId !== holder.ownerId) return;
    if (bondId && !S.unitBonds(u).includes(bondId)) return;
    if (!out.includes(u)) out.push(u);
  };
  const d = (u) => Math.abs(u.tileR - holder.tileR) + Math.abs(u.tileC - holder.tileC);
  const adj = (u) => Math.abs(u.tileR - holder.tileR) <= 1 && Math.abs(u.tileC - holder.tileC) <= 1;
  switch (shape) {
    case '1-1': { const [r, c] = frontOf(holder.tileR, holder.tileC, holder.dir); add(opAtTile(battle, holder.ownerId, r, c)); break; }
    case '1-5': { const [r, c] = frontOf(holder.tileR, holder.tileC, holder.dir); add(opAtTile(battle, holder.ownerId, r, c)); break; }
    case 'fork_behind': { const [r, c] = frontOf(holder.tileR, holder.tileC, holder.dir, -1); add(opAtTile(battle, holder.ownerId, r, c)); break; }
    case 'x-5': for (const u of battle.allyUnits) if (d(u) === 1) add(u); break;
    case 'x-4': for (const u of battle.allyUnits) if (adj(u)) add(u); break;
    default: break;
  }
  return out;
}

function opAtTile(battle, pid, r, c) {
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && S.onField(u) && u.tileR === r && u.tileC === c) return u;
  return null;
}

/**
 * act3autochess_gar_effect_bondstackmax 「…的叠层上限+N / +N%」: raise the per-battle cap (bb.max_add_count_per_battle, the
 * instance's `cap`) of OTHER operators' traits. Applied once at install, so the targets are read at their battle-start
 * tiles (homeR/homeC — the same reading ADD_BOND's 身前一格 takes before the first deployment). An already unbounded cap
 * stays unbounded, and a cap of 0 (no limit in the data) is not raised: `add()` maps it to Infinity.
 */
function raiseStackCaps(battle, all) {
  const bonuses = new Map();
  for (const it of all) it.cap = it.baseCap;
  const holders = all.filter(it => it.key === 'act3autochess_gar_effect_bondstackmax' && !it.unit.removed);
  for (const it of holders) {
    const flat = S.num(it.bb.max_add, 0);
    const factor = S.num(it.bb.max_factor, 0);
    if (!(flat > 0) && !(factor > 0)) continue;
    const want = ids(it.bbStr.filter_bond_ids);
    const shareSelf = S.num(it.bb.filter_bond_by_self, 0) > 0;
    const shape = it.bbStr.range_id;
    const own = S.unitBonds(it.unit);
    for (const u of battle.allyUnits) {
      if (!S.isOp(u) || u === it.unit || u.ownerId !== it.unit.ownerId || u.removed) continue;
      if (shape === 'x-4') {
        if (Math.abs(u.homeR - it.unit.homeR) > 1 || Math.abs(u.homeC - it.unit.homeC) > 1) continue;
      } else if (shape === '1-1') {
        const [fr, fc] = frontOf(it.unit.homeR, it.unit.homeC, it.unit.dir);
        if (u.homeR !== fr || u.homeC !== fc) continue;
      } else if (!S.num(it.bb.use_global_range, 0)) continue;
      const bonds = S.unitBonds(u);
      if (want.length && !want.some((b) => bonds.includes(b))) continue;
      if (shareSelf && !bonds.some((b) => own.includes(b))) continue;
      for (const o of all) {
        if (o === it || o.unit !== u) continue;
        if (!Number.isFinite(o.cap)) continue;
        const bonus = bonuses.get(o) ?? { scale: 1, flat: 0 };
        if (flat > 0) bonus.flat += flat;
        else bonus.scale *= 1 + factor;
        bonuses.set(o, bonus);
      }
    }
  }
  for (const [trait, bonus] of bonuses) {
    trait.cap = Math.round(trait.baseCap * bonus.scale) + bonus.flat;
  }
}

/**
 * act3autochess_gar_effect_ursusexbondcnt (garrison_23) 「【乌萨斯】盟约获得强化：击倒单位时叠加的临时层数提升至4层；在场6名
 * 不同【乌萨斯】干员时，提升至6层」: the trait does not add layers itself — it raises the amount the 乌萨斯 BOND stacks on a
 * knock-down, which the bond's own installer owns. The two sides exchange data through one battle store namespace (no
 * cross-import): this writer sums bb.ex_bond_cnt (the base 2 → 4/6 step) and bb["ex_bond_cnt[power]"] (the second step at
 * the bond's 6-member tier); the bond installer reads the same object. [ASSUMED] the tier gate itself belongs to the bond
 * (it knows the member count); a data set without the blackboard writes 0, so 第一/第二期 are unchanged.
 */
function installUrsusTempBonus(battle, by) {
  const list = by.get('act3autochess_gar_effect_ursusexbondcnt') ?? EMPTY;
  if (!list.length) return;
  for (const it of list) {
    const st = S.battleStore(battle, 'bond:ursusTempBonus:' + it.unit.ownerId, () => ({ add: 0, powerAdd: 0 }));
    st.add += S.num(it.bb.ex_bond_cnt, 0);
    st.powerAdd += S.num(it.bb['ex_bond_cnt[power]'], 0);
  }
}

const byUnit = (list) => {
  const m = new Map();
  for (const it of list) {
    let a = m.get(it.unit);
    if (!a) { a = []; m.set(it.unit, a); }
    a.push(it);
  }
  return m;
};

function isFrontOf(holder, u) {
  if (!u || u === holder || u.ownerId !== holder.ownerId || !S.onField(u)) return false;
  const [fr, fc] = frontOf(holder.tileR, holder.tileC, holder.dir);
  return u.tileR === fr && u.tileC === fc;
}
/**
 * 魔王: the gain's source (an operator of the holder's player) stands in front of it. `tile` = the engine's layerGain
 * ctx.tile: where the source stands, or where it was knocked out this very instant (幽灵鲨 "被击倒时" gains fire on death).
 */
function sourceInFront(holder, u, tile) {
  if (!u || u === holder || u.ownerId !== holder.ownerId || !S.isOp(u) || !Array.isArray(tile)) return false;
  const [fr, fc] = frontOf(holder.tileR, holder.tileC, holder.dir);
  return tile[0] === fr && tile[1] === fc;
}
function ammoScope(it, u) {
  const h = it.unit;
  switch (it.bbStr.range_id) {
    case '1-1': return S.onField(h) && isFrontOf(h, u);
    case 'x-5': return u === h || (S.onField(h) && S.onField(u) && u.ownerId === h.ownerId && S.isOp(u) && Math.abs(u.tileR - h.tileR) + Math.abs(u.tileC - h.tileC) === 1);
    default: return u === h;
  }
}

function fireTriggeredEffect(battle, it) {
  const effect = S.garrisonRecord(it.bbStr.garrison_trigger_buff_garrison_key);
  const ps = it.unit.player;
  if (!effect || !ps) return false;
  const bb = effect.bb || {};
  if (effect.effectKey === 'act3autochess_gar_effect_addsp_inrange') {
    const targets = shapeTargets(battle, it.unit, effect.bbStr?.range_id, { bondId: effect.bbStr?.bond_id });
    for (const unit of targets) unit.skill?.gainSp(S.num(bb.sp), 'garrison');
  } else if (effect.effectKey === 'act3autochess_gar_effect_attrbybond_inrange') {
    const bond = effect.bbStr?.bond_id;
    const perBond = effect.bbStr?.count_mode === 'per_bond'; // fork data only (bondSteps)
    if (!perBond && !S.bondActive(battle, it.unit.ownerId, bond)) return true;
    const steps = perBond
      ? bondSteps(battle, it.unit.ownerId, ids(bond), Math.max(1, S.num(bb.denominator)), effect.bbStr)
      : Math.floor(S.bondLayersTotal(battle, it.unit.ownerId, bond) / Math.max(1, S.num(bb.denominator)));
    if (steps <= 0) return true;
    const mods = S.directMods({ atk: steps * S.num(bb.atk_base) });
    if (bb.attack_speed_base) mods.aspd = steps * bb.attack_speed_base;
    for (const unit of shapeTargets(battle, it.unit, effect.bbStr?.range_id)) {
      battle.addBuff(unit, { key: `gar:${effect.garrisonId}:${it.unit.id}`, duration: bb.attr_duration, mods, refresh: 'replace' });
    }
  } else if (effect.effectKey === 'act3autochess_gar_effect_minus_respawn') {
    for (const unit of ps.units) {
      if ((!battle.isDown(unit) && unit.reserveSlot == null) || !(unit.respawnAt > battle.time)) continue;
      if (bb.use_to_attackrange && !S.inRange(it.unit, unit) && battle.onOwnBoard(ps, unit.tileR, unit.tileC)) continue;
      const remaining = unit.respawnAt - battle.time;
      unit.respawnAt = battle.time + (S.num(bb.is_ratio)
        ? remaining * Math.max(0, S.num(bb.remaining_respawn_time, 1))
        : Math.max(0, remaining - S.num(bb.remaining_respawn_time)));
    }
    S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, 'respawn');
  } else if (effect.effectKey === 'act3autochess_gar_effect_switchcharinhand[trigger]') {
    const bonds = ids(effect.bbStr?.switch_bond_id);
    if (summonRightmostReserve(battle, it.unit, tags => bonds.some(bond => tags.includes(bond)), { swap: true })) {
      S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, 'reserve');
    }
  } else return false;
  return true;
}

function fireGarrisonEvent(battle, it) {
  if (!fireTriggeredEffect(battle, it)) fireGain(battle, it);
}

function eventInRange(it, target) {
  const dr = Math.abs(Math.round(target.y) - it.unit.tileR);
  const dc = Math.abs(Math.round(target.x) - it.unit.tileC);
  if (it.bbStr.range_id === 'x-1') return dr + dc <= 2;
  if (it.bbStr.range_id === 'x-4') return Math.max(dr, dc) <= 1;
  return S.inRange(it.unit, target);
}

/** Fork data only (bbStr.fork_range_id, owner 2026-11-21 艾丽妮): x-1 = the 12 tiles around (+ own), x-4 = the 8 around. */
function forkShapeInRange(unit, rangeId, target) {
  const dr = Math.abs(Math.round(target.y) - unit.tileR), dc = Math.abs(Math.round(target.x) - unit.tileC);
  if (rangeId === 'x-1') return dr + dc <= 2;
  if (rangeId === 'x-4') return Math.max(dr, dc) <= 1;
  return S.inRange(unit, target);
}

const INSTALLERS = {
  fork_gar_adjacent_bond_kill(battle, list) {
    battle.on('kill', ({ killer, victim }) => {
      if (!killer || victim?.side !== 'enemy') return;
      for (const it of list) {
        const unit = it.unit;
        if (killer === unit || (S.onField(unit) && S.isOp(killer) && S.onField(killer)
          && killer.ownerId === unit.ownerId && S.isMember(battle, killer, it.bbStr.bond_id)
          && Math.abs(killer.tileR - unit.tileR) + Math.abs(killer.tileC - unit.tileC) === 1)) fireGain(battle, it);
      }
    });
  },
  fork_gar_attr_adjacent_bond(battle, list) {
    const update = () => {
      for (const it of list) {
        const key = `gar:${it.gid}`;
        const count = S.onField(it.unit) ? shapeTargets(battle, it.unit, 'x-4', { bondId: it.bbStr.bond_id }).length : 0;
        if (count === it.k) continue;
        it.k = count;
        if (count > 0) S.passiveBuff(battle, it.unit, key, attrMods(it.bb, count));
        else battle.removeBuff(it.unit, key);
      }
    };
    battle.on('deploy', update);
    battle.on('death', update);
    battle.on('tick', update);
  },
  fork_gar_clemensa_burst(battle, list) {
    battle.on('elementBurst', ({ target }) => {
      if (target?.side !== 'enemy') return;
      for (const { unit, gid, bb, bbStr } of list) {
        if (!S.onField(unit)) continue;
        const layers = S.bondLayersTotal(battle, unit.ownerId, bbStr.bond_id);
        const aspd = Math.floor(layers / bb.divide_num) * bb.attack_speed;
        const key = `gar:${gid}`;
        if (aspd > 0) battle.addBuff(unit, { key, duration: ELEMENT.erosion.enemy.duration, mods: { aspd }, refresh: 'replace' });
        else battle.removeBuff(unit, key);
      }
    });
    battle.on('damageApplied', ({ source, target, dmg }) => {
      if (!dmg?.isAttack || target.side !== 'enemy' || !target.alive || !target.s.flags.burstLock) return;
      for (const { unit, bb } of list) {
        if (source !== unit) continue;
        // Erosion HP damage uses elemental resistance. Credit the attacker without its damage multipliers.
        battle.dealDamage({
          source: null, credit: unit, target, amount: unit.s.atk * bb.elemental_damage_ratio,
          type: 'elemental', element: 'erosion', attackType: 'ADDITION', noSp: true,
        });
      }
    });
  },
  act3autochess_gar_effect_switchhand_triggergar(battle, list) {
    const byHolder = byUnit(list);
    const onKnockdown = ({ unit }) => {
      for (const it of byHolder.get(unit) || EMPTY) {
        const bonds = ids(it.bbStr.switch_bond_id);
        // The rightmost eligible reserve has both 卡西米尔 and 突袭.
        const reserve = summonRightmostReserve(battle, unit, tags => bonds.every(bond => tags.includes(bond)));
        fireGain(battle, it);
        if (reserve) fireGain(battle, { ...it, unit: reserve, capKey: `gar:${it.gid}:${reserve.id}` });
      }
    };
    battle.on('death', (ctx) => {
      if (ctx.reason === 'killed') onKnockdown(ctx);
    });
    // 骑士家族 reports a knockdown even when the module keeps Nearl deployed.
    battle.on('nearl2:knockdown', onKnockdown);
  },

  act3autochess_gar_effect_block_eprecoverspeed_inrange(battle, list) {
    let speed = 0;
    battle.on('battleStart', () => {
      for (const it of list) {
        const bond = it.bbStr.bond_id;
        if (!S.onField(it.unit) || !S.bondActive(battle, it.unit.ownerId, bond)) continue;
        const layers = S.bondLayersTotal(battle, it.unit.ownerId, bond);
        speed += Math.floor(layers / Math.max(1, S.num(it.bb.denominator, 1))) * S.num(it.bb.ep_break_recover_speed_base);
      }
    }, { once: true });
    battle.on('elementBurst', (burst) => {
      if (burst.target.side === 'enemy' && burst.element === 'erosion') burst.recoverySpeedAdd += speed;
    });
  },

  act1autochess_gar_event_recoverhp_enemy_abflag_inrange(battle, list) {
    battle.on('statusApplied', ({ target, status, entered }) => {
      if (!entered || target?.side !== 'enemy') return;
      for (const it of list) {
        if (status !== (AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze') || !S.onField(it.unit) || !S.inRange(it.unit, target)) continue;
        // [ASSUMED] The text only says "数次". One pulse immediately, then two at one-second intervals.
        for (let i = 0; i < 3; i++) battle.after(i, () => {
          if (S.onField(it.unit)) battle.heal({ source: it.unit, target: it.unit, amount: it.unit.s.maxHp * S.num(it.bb.hp_ratio) });
        });
      }
    });
  },
  act1autochess_gar_event_useskill(battle, list) {
    const m = byUnit(list);
    battle.on('skillStart', ({ unit }) => {
      const arr = m.get(unit);
      if (arr) for (const it of arr) fireGarrisonEvent(battle, it);
    });
  },

  // Pure Eyjafjalla: any enemy defeated in her current range counts, including allied kills.
  act1autochess_gar_event_enemykilled_inrange(battle, list) {
    battle.on('kill', ({ victim }) => {
      if (victim?.side !== 'enemy') return;
      for (const it of list) {
        if (!S.onField(it.unit) || !eventInRange(it, victim)) continue;
        if (++it.cnt % Math.max(1, S.num(it.bb.kill_count, 1)) === 0) fireGarrisonEvent(battle, it);
      }
    });
  },

  act1autochess_gar_event_selfkillenemy(battle, list) {
    const m = byUnit(list);
    for (const it of list) it.allies = /我方干员/.test(it.g.desc || '');
    battle.on('kill', ({ killer, victim }) => {
      const arr = killer ? m.get(killer) : null;
      if (!arr || !victim) return;
      for (const it of arr) {
        if (!(victim.side === 'enemy' || (it.allies && victim.side === 'ally' && victim.kind === 'op'))) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.check_cnt, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_selfdead(battle, list) {
    const m = byUnit(list);
    battle.on('death', ({ unit, reason, wasDeployed }) => {
      if (reason !== 'killed') return;
      const arr = m.get(unit);
      if (arr) for (const it of arr) {
        if (unit.def?.charId === 'char_1036_fang2' && !wasDeployed) continue;
        fireGarrisonEvent(battle, it);
      }
    });
    const swaps = list.filter((it) => /替身/.test(it.g.desc || ''));
    if (!swaps.length) return;
    battle.on('dollSwap', ({ unit }) => {
      for (const it of swaps) if (it.unit === unit && S.onField(unit)) fireGarrisonEvent(battle, it);
    });
  },

  act1autochess_gar_event_consume_ammo(battle, list) {
    battle.on('ammoUsed', ({ unit }) => {
      if (!unit) return;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (!ammoScope(it, unit)) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.consume_count, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_enemy_abflag_inrange(battle, list) {
    const watched = new Set(list.map((it) => AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze'));
    // "进入冻结/恐惧时": only a new entry (engine ctx.entered — a refresh of a running freeze is not one)
    battle.on('statusApplied', ({ target, status, entered }) => {
      if (!target || !watched.has(status) || !entered || target.side !== 'enemy') return;
      for (const it of list) {
        if (status !== (AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze')) continue;
        if (!S.onField(it.unit) || !(it.bbStr.fork_range_id ? forkShapeInRange(it.unit, it.bbStr.fork_range_id, target) : S.inRange(it.unit, target))) continue;
        if (battle.rng() < S.num(it.bb.prob, 1)) fireGarrisonEvent(battle, it);
      }
    });
  },

  act2autochess_gar_event_onstart(battle, list) {
    const m = byUnit(list);
    battle.on('deploy', ({ unit }) => {
      const arr = m.get(unit);
      if (arr) for (const it of arr) {
        if (battle._startDeploying && it.bbStr.garrison_trigger_buff_key === 'act3autochess_gar_effect_attrbybond_inrange') continue;
        fireGarrisonEvent(battle, it);
      }
    });
    const opening = list.filter(it => it.bbStr.garrison_trigger_buff_key === 'act3autochess_gar_effect_attrbybond_inrange');
    if (opening.length) battle.on('battleStart', () => {
      for (const it of opening) if (S.onField(it.unit)) fireTriggeredEffect(battle, it);
    }, { once: true });
    // Player-confirmed: 远牙's granted trait also gains on each body / substitute switch (DESIGN §28.5).
    // Restrict this extra trigger to that trait; use its existing amounts, active-bond checks and battle cap.
    const granted = farToothGrants();
    const farTooth = byUnit(list.filter((it) => granted.has(it.gid)));
    if (farTooth.size) battle.on('dollSwap', ({ unit }) => {
      const arr = farTooth.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
  },

  act2autochess_gar_event_allyenemy_sleepstun_inrange(battle, list) {
    battle.on('statusApplied', ({ target, status, entered }) => { // "进入沉睡/晕眩时": new entries only (ctx.entered)
      if (!target || (status !== 'sleep' && status !== 'stun') || !entered) return;
      if (!(target.side === 'enemy' || (target.side === 'ally' && target.kind === 'op'))) return;
      for (const it of list) if (S.onField(it.unit) && eventInRange(it, target)) fireGain(battle, it);
    });
  },

  act1autochess_gar_event_addition_cnt(battle, list) {
    battle.on('layerGain', (ctx) => {
      if (ctx.reason !== 'garrison' || !ctx.source) return;
      for (const it of list) {
        const h = it.unit;
        if (h.ownerId !== ctx.playerId || !S.onField(h)) continue;
        if (it.bbStr.range_id && it.bbStr.range_id !== '1-1') continue;
        if (sourceInFront(h, ctx.source, ctx.tile)) ctx.n += S.num(it.bb.extra_cnt, 0);
      }
    });
  },

  // 医疗阿米娅 grants extra layers from garrisons and equipment. The source's cap counts the base layers.
  act3autochess_gar_effect_ex_bond_cnt(battle, list) {
    const addBonus = ctx => {
      if (!ctx.source || (ctx.reason !== 'garrison' && ctx.reason !== 'item')) return;
      for (const it of list) if (ctx.source === it.unit && ctx.playerId === it.unit.ownerId) ctx.n += S.num(it.bb.extra_cnt);
    };
    battle.on('layerGain', ctx => { if (!ctx.temp) addBonus(ctx); });
    battle.on('beforeTempLayerGain', addBonus);
  },

  // 第三期: 「<战斗开始时>使已激活的【乌萨斯】临时层数+4」 (garrison_13, bb.bond_add_as_tmp — fireGain writes the temp counter).
  act3autochess_gar_event_battlestart(battle, list) {
    battle.on('battleStart', () => { for (const it of list) fireGain(battle, it); });
  },

  // 第三期 battle-end family (SERVER_BATTLE_FIN) — see the header. The official texts:
  //   garrison_184 SERVER_CONVERT_TEMP_BOND               「<进入休整期时>转化2层【乌萨斯】临时层数为固定层数」
  //   garrison_21  SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR  「…场上每有一名【乌萨斯】干员，转化1层…为固定层数」
  //   garrison_31  SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR「<战斗结束时>每有一名存活的我方干员，使已激活的【伊比利亚】
  //                                                       【聚合】层数+1」 (garrison_163: 「自身已激活的盟约」, bb.max_count)
  // 「转化…为固定层数」 = temp → persistent. Both counters exist only at the battle's end (temp layers never settle), which
  // is why this runs on battleEnd and not in the prep phase. [ASSUMED]: the number converted is charged against the temp
  // stack this battle (two conversion traits of one player cannot convert the same layer twice) and the persistent gain
  // goes through the usual `S.gainLayers` (so 魔王's +1 and the 999 cap apply as for any 「层数+N」).
  SERVER_CONVERT_TEMP_BOND(battle, list) {
    battle.on('battleEnd', () => { for (const it of list) convertTemp(battle, it, S.num(it.bb.count, 0)); });
  },

  SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR(battle, list) {
    battle.on('battleEnd', () => {
      for (const it of list) {
        const group = it.bbStr.bond2 || it.bbStr.bond;
        const n = S.num(it.bb.count, 0) * onFieldOfBond(battle, it.unit.ownerId, group);
        convertTemp(battle, it, n);
      }
    });
  },

  SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR(battle, list) {
    battle.on('battleEnd', () => {
      for (const it of list) {
        const pid = it.unit.ownerId;
        // [ASSUMED] 「存活的我方干员」 = alive operators of this player (a knocked-out operator is not 存活), counted at
        // their normal and elite form alike; summons / tokens are no 干员. bb.max_count caps the total (garrison_163's
        // 9 / 18 read as 至多叠加N层, the same reading SERVER_ADD_BOND_UPGRADE_LAYER's max_count takes).
        let n = S.num(it.bb.count, 0) * aliveOps(battle, pid);
        if (S.num(it.bb.max_count, 0) > 0) n = Math.min(n, S.num(it.bb.max_count));
        if (!(n > 0)) continue;
        // [ASSUMED] bond:"SELF" (garrison_163 「自身已激活的盟约」) = the bonds THIS operator counts whose bond is active,
        // not every active bond of the player: the text scopes the gain to 自身.
        const bonds = it.bbStr.bond === 'SELF'
          ? S.unitBonds(it.unit).filter((b) => S.bondActive(battle, pid, b))
          : ids(it.bbStr.bond);
        const added = S.gainLayers(battle, { playerId: pid, bonds, n, requireActive: true, source: it.unit, reason: 'garrison' });
        if (added > 0) S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, it.key, { n: added });
      }
    });
  },

  // 第三期 「回复N点技力」 (act3autochess_gar_effect_addsp_inrange): 146 「使周围八格的【阿戈尔】干员回复5点技力」,
  // 154 「自身获得1点sp」, 233 「使身前一格干员回复2点技力」, and 169 (no text; bbStr.garrison_event_key
  // gar_event_enemykilled_inrange → the holder's own kill in its range). [ASSUMED] the untagged forms run when the holder is
  // deployed (the records name no event; a battle-start one-shot is the same instant for a deployed operator).
  act3autochess_gar_effect_addsp_inrange(battle, list) {
    const grant = (it, units) => {
      const sp = S.num(it.bb.sp, 0);
      if (!(sp > 0)) return;
      for (const u of units) if (u && u.alive && u.skill && !u.skill.noSkill) u.skill.gainSp(sp, 'garrison');
    };
    const onKill = list.filter((it) => it.bbStr.garrison_event_key === 'gar_event_enemykilled_inrange');
    if (onKill.length) {
      battle.on('kill', ({ killer, victim }) => {
        if (!killer || !victim || victim.side !== 'enemy') return;
        for (const it of onKill) if (it.unit === killer && S.inRange(it.unit, victim)) grant(it, [it.unit]);
      });
    }
    const onDeploy = list.filter((it) => !it.bbStr.garrison_event_key);
    if (!onDeploy.length) return;
    // battleStart, not the first `deploy`: the neighbours this shape reaches may be deployed after the holder
    battle.on('battleStart', () => {
      for (const it of onDeploy) {
        if (!S.onField(it.unit)) continue;
        grant(it, shapeTargets(battle, it.unit, it.bbStr.range_id, { bondId: ids(it.bbStr.bond_id)[0] ?? null }));
      }
    });
  },

  // 第三期 「【X】盟约每叠加N层，使自身及周围四格的干员…+Y，持续30秒」 (act3autochess_gar_effect_attrbybond_inrange):
  // every whole N (bb.denominator) layers of bb.bond_id re-applies a bb.attr_duration-second buff to the shape's operators
  // (atk_base → +ATK%, attack_speed_base → +attack speed). The layer count is the bond's TOTAL (persistent + 临时层数,
  // support.bondLayersTotal — the 第三期 reading).
  act3autochess_gar_effect_attrbybond_inrange(battle, list) {
    const bondId = (it) => (ids(it.bbStr.bond_id)[0] ?? null);
    const perBond = (it) => it.bbStr.count_mode === 'per_bond';
    const stepsOf = (it) => {
      const div = Math.max(1, S.num(it.bb.denominator, 1));
      // bbStr.count_mode 'per_bond' (fork data only): every listed bond, each floored on its own (bondSteps)
      if (perBond(it)) return bondSteps(battle, it.unit.ownerId, ids(it.bbStr.bond_id), div, it.bbStr);
      const b = bondId(it);
      if (!b || !S.bondActive(battle, it.unit.ownerId, b)) return 0;
      return Math.floor(S.bondLayersTotal(battle, it.unit.ownerId, b) / div);
    };
    const modsOf = (it) => {
      const mods = {};
      const atk = S.num(it.bb.atk_base, 0);
      const aspd = S.num(it.bb.attack_speed_base, 0);
      if (atk) Object.assign(mods, S.directMods({ atk }));
      if (aspd) mods.aspd = aspd;
      return mods;
    };
    const apply = (it) => {
      const k = stepsOf(it);
      if (k <= (it.k ?? 0)) return; // one buff per new layer step (a re-entry does not stack the same step)
      it.k = k;
      const dur = S.num(it.bb.attr_duration, 0);
      for (const u of shapeTargets(battle, it.unit, it.bbStr.range_id)) {
        battle.addBuff(u, { key: `gar:${it.gid}:${u.id}`, duration: dur > 0 ? dur : 1, refresh: 'replace', mods: modsOf(it) });
      }
    };
    const watched = new Set(list.flatMap((it) => (perBond(it) ? ids(it.bbStr.bond_id) : [bondId(it)])).filter(Boolean));
    let pending = false;
    battle.on('layerGain', (ctx) => {
      if (!ctx || !watched.has(ctx.bondId) || pending) return;
      // layerGain fires BEFORE the layer is applied (server/sim/battle/economy.js addLayers), so read the new total on the
      // next tick — the same deferral installReaders uses for its 「每叠加N层」 recompute.
      pending = true;
      battle.after(0, () => {
        pending = false;
        for (const it of list) if (it.unit.ownerId === ctx.playerId) apply(it);
      });
    });
    for (const it of list) { it.k = stepsOf(it); } // the layers the battle starts with do not re-grant a step
  },

  // 第三期 「对每名敌人首次造成伤害时使目标陷入N秒寒冷」 (garrison_88, bb.cold 2 / 4): per (trait instance, enemy), once.
  act3autochess_gar_effect_firstdamgecold(battle, list) {
    const seen = new Map();
    for (const it of list) seen.set(it, new Set());
    battle.on('damaged', ({ source, target, amount, type }) => {
      if (!source || target?.side !== 'enemy' || !(amount > 0) || type === 'element') return;
      for (const it of list) {
        if (it.unit !== source) continue;
        const set = seen.get(it);
        if (!set || set.has(target.id)) continue;
        set.add(target.id);
        const cold = S.num(it.bb.cold, 0);
        if (cold > 0) battle.applyStatus(target, 'cold', { duration: cold, source: it.unit });
      }
    });
  },

  // 第三期 「攻击范围内及整备区干员的再部署时间-N秒 / -N%」 (garrison_150 / 171): a redeploy multiplier on the operators in
  // the holder's reach. [ASSUMED] the engine has only a multiplicative `redeployMul` of the unit's own `respawnTime`, so the
  // flat form is applied as a per-unit multiplier 1 − N/respawnTime; the 整备区 (bench) has no unit in a battle, so only the
  // in-range operators are reached (bb.use_to_attackrange).
  act3autochess_gar_effect_minus_respawn(battle, list) {
    const apply = () => {
      for (const it of list) {
        const holder = it.unit;
        if (!S.onField(holder)) continue;
        const targets = S.num(it.bb.use_to_attackrange, 0) ? shapeTargets(battle, holder, 'x-5') : [holder];
        for (const u of targets) {
          if (!u || !u.alive) continue;
          const base = u.base && S.num(u.base.respawnTime, 0) > 0 ? S.num(u.base.respawnTime) : 0;
          const ratio = S.num(it.bb.is_ratio, 0) > 0;
          if (!ratio && !(base > 0)) continue;
          const mul = ratio ? Math.max(0, S.num(it.bb.remaining_respawn_time, 1))
            : Math.max(0, 1 - S.num(it.bb.remaining_respawn_time, 0) / base);
          S.passiveBuff(battle, u, `gar:${it.gid}`, { redeployMul: mul });
        }
      }
    };
    battle.on('battleStart', apply);
    battle.on('deploy', apply);
  },

  // 第三期 「【阿戈尔】每叠加N层，自身及周围四格干员每次造成伤害时使目标移动速度-1%，持续3秒」 (garrison_59): every hit by
  // [ASSUMED] Repeated hits refresh the slow. Its magnitude counts whole bond steps at the time of the hit.
  act3autochess_gar_effect_attackslow_inrange(battle, list) {
    const ready = new Map();
    for (const it of list) {
      const div = Math.max(1, S.num(it.bb.denominator, 1));
      const bond = ids(it.bbStr.bond_id)[0] ?? null;
      ready.set(it, () => bond && S.bondActive(battle, it.unit.ownerId, bond)
        ? Math.floor(S.bondLayersTotal(battle, it.unit.ownerId, bond) / div) : 0);
    }
    battle.on('damaged', ({ source, target, amount, type }) => {
      if (!source || target?.side !== 'enemy' || !(amount > 0) || type === 'element') return;
      for (const it of list) {
        const steps = ready.get(it)();
        if (!steps || !S.onField(it.unit)) continue;
        const reach = shapeTargets(battle, it.unit, it.bbStr.range_id);
        if (!reach.includes(source)) continue;
        battle.addBuff(target, {
          key: `gar:${it.gid}:slow`, duration: Math.max(0.1, S.num(it.bb.slow_duration, 3)),
          refresh: 'replace', mods: { moveMul: Math.max(0, 1 + steps * S.num(it.bb.numerator, 0)) },
        });
      }
    });
  },

  // 第三期 「攻击范围内每有一名我方干员部署使已激活的【X】层数+N」 (garrison_64): another operator of the holder's player
  // deployed inside its attack range. [ASSUMED] the holder's own deployment is not counted (it is not 另一名); the per-battle
  // cap comes from bb.max_add_count_per_battle like every other layer-gain trait.
  act3autochess_gar_event_onstart_inrange(battle, list) {
    battle.on('deploy', ({ unit }) => {
      if (!unit || unit.kind !== 'op') return;
      for (const it of list) {
        if (unit === it.unit || unit.ownerId !== it.unit.ownerId) continue;
        if (!S.onField(it.unit) || !S.inRange(it.unit, unit)) continue;
        fireGain(battle, it);
      }
    });
  },

  // 第三期 「周围八格/攻击范围内每有一名敌人触发元素损伤爆发使已激活的【X】层数+N」 (garrison_38 / 41): the enemy's burst,
  // whoever caused it. Range: bbStr.range_id 'x-4' = the 8 tiles around the holder, else its attack range (S.inRange).
  act3autochess_gar_event_enemy_epbreak_inrange(battle, list) {
    battle.on('elementBurst', ({ target }) => {
      if (!target || target.side !== 'enemy' || !target.alive) return;
      for (const it of list) {
        const holder = it.unit;
        if (!S.onField(holder)) continue;
        let hit;
        if (it.bbStr.range_id === 'x-4') {
          const er = Math.round(target.y), ec = Math.round(target.x);
          hit = Math.abs(er - holder.tileR) <= 1 && Math.abs(ec - holder.tileC) <= 1;
        } else hit = S.inRange(holder, target);
        if (hit) fireGain(battle, it);
      }
    });
  },

  GAIN_BUFF(battle, list) {
    for (const it of list) {
      const mods = {};
      if (S.num(it.bb.atk, 0) > 0) mods.atkMul = S.num(it.bb.atk);
      if (S.num(it.bb.max_hp, 0) > 0) mods.hpMul = S.num(it.bb.max_hp);
      if (S.num(it.bb.def, 0) > 0) mods.defMul = S.num(it.bb.def);
      S.passiveBuff(battle, it.unit, `gar:${it.gid}`, mods);
    }
  },

  attr_common_global_buff(battle, list) {
    for (const it of list) {
      const mods = {};
      if (S.num(it.bb.sp_recovery_per_sec, 0)) mods.spRecoveryFlat = S.num(it.bb.sp_recovery_per_sec);
      Object.assign(mods, S.directMods({ atk: S.num(it.bb.atk, 0), hp: S.num(it.bb.max_hp, 0) }));
      if (S.num(it.bb.attack_speed, 0)) mods.aspd = S.num(it.bb.attack_speed);
      S.passiveBuff(battle, it.unit, `gar:${it.gid}`, mods);
    }
  },

  // grants are resolved in install(); 风丸's rule lives in the prep economy
  ADD_BOND() {},
  NONE() {},
};

// ---------------------------------------------------------------------------------------------------------------------
// layer readers (每叠加N层)

const READERS = new Set([
  'act1autochess_gar_eff_attrByBond', 'act1autochess_gar_eff_respawnTimeByBond',
  'act2autochess_gar_eff_attrByBond_add_onstart', 'act2autochess_gar_eff_ab_damageScaleByBond',
]);

/**
 * Whole layer steps of `bonds` (active ones only) for player `pid`: floor(Σ layers / div), or with bbStr.count_mode
 * 'per_bond' Σ floor(layers / div) — each bond counted on its own (「各自每叠加N层」). Only data that sets count_mode
 * reads per bond (the 规程 fork V3_1F: 烛煌, 深巡, 锏); every other data set sums, as before.
 */
function bondSteps(battle, pid, bonds, div, bbStr) {
  const perBond = bbStr && bbStr.count_mode === 'per_bond';
  let sum = 0, steps = 0;
  for (const b of bonds) {
    if (!S.bondActive(battle, pid, b)) continue;
    const l = S.bondLayersTotal(battle, pid, b);
    if (perBond) steps += Math.floor(l / div);
    else sum += l;
  }
  return perBond ? steps : Math.floor(sum / div);
}

/** floor(Σ layers of the listed active bonds / divide_num) — per bond with bbStr.count_mode 'per_bond' (bondSteps). */
export function stepsOf(battle, it) {
  const div = Math.max(1, S.num(it.bb.divide_num, 1));
  return bondSteps(battle, it.unit.ownerId, it.bonds ?? (it.bonds = ids(it.bbStr.bond_id)), div, it.bbStr);
}

function attrMods(bb, k) {
  // "每叠加N层，本干员攻击力+X%": a 直接乘算 bonus like every other "+X%" of the 卫戍 systems (support directMods)
  const m = S.directMods({ atk: S.num(bb.atk, 0) * k, hp: S.num(bb.max_hp, 0) * k, def: S.num(bb.def, 0) * k });
  if (S.num(bb.attack_speed, 0)) m.aspd = S.num(bb.attack_speed) * k;
  if (S.num(bb.hp_recovery_per_sec, 0)) m.hpRegen = S.num(bb.hp_recovery_per_sec) * k;
  if (S.num(bb.sp_recovery_per_sec, 0)) m.spRecoveryFlat = S.num(bb.sp_recovery_per_sec) * k;
  return m;
}

function applyReader(battle, it) {
  const k = stepsOf(battle, it);
  if (k === it.k) return;
  it.k = k;
  const u = it.unit;
  const key = `gar:${it.gid}`;
  switch (it.key) {
    case 'act1autochess_gar_eff_attrByBond':
      if (k > 0) S.passiveBuff(battle, u, key, attrMods(it.bb, k));
      else battle.removeBuff(u, key);
      break;
    case 'act1autochess_gar_eff_respawnTimeByBond':
      // 耀骑士临光's 144: −1.5 % / −3 % per 3 卡西米尔 layers with no minimum in the blackboard (divide_num, respawn_time
      // only) — clamped at 0 like every other redeploy multiplier, so a knock-out timer can reach 0 s (GitHub #370;
      // until 0.2.1 a 0.05 floor kept it at 5 % of the base time from 192 layers, 96 for the elite)
      if (k > 0) S.passiveBuff(battle, u, key, { redeployMul: Math.max(0, 1 + S.num(it.bb.respawn_time, 0) * k) });
      else battle.removeBuff(u, key);
      break;
    case 'act2autochess_gar_eff_attrByBond_add_onstart': {
      if (S.onField(u)) onstartBuff(battle, it, u.deployedAt + S.num(it.bb.duration) - battle.time);
      break;
    }
    default: break; // damageScale reads it.k in the hit hook
  }
}

function onstartBuff(battle, it, duration) {
  const k = Math.max(0, it.k);
  const key = `gar:${it.gid}`;
  if (!(k > 0) || !(duration > 0)) { battle.removeBuff(it.unit, key); return; }
  battle.addBuff(it.unit, { key, duration, refresh: 'replace', mods: { atkFlat: S.num(it.bb.atk, 0) * k, hpFlat: S.num(it.bb.max_hp, 0) * k } });
}

function installReaders(battle, by) {
  for (const it of by.get('fork_gar_attr_flat') ?? EMPTY) {
    S.passiveBuff(battle, it.unit, `gar:${it.gid}`, attrMods(it.bb, 1));
  }
  const list = [];
  for (const key of READERS) for (const it of by.get(key) ?? EMPTY) list.push(it);
  if (!list.length) return;
  const recompute = () => { for (const it of list) applyReader(battle, it); };
  recompute();
  let pending = false;
  battle.on('layerGain', () => {
    if (pending) return;
    pending = true;
    battle.after(0, () => { pending = false; recompute(); });
  });
  const onstart = by.get('act2autochess_gar_eff_attrByBond_add_onstart');
  if (onstart) {
    const m = byUnit(onstart);
    battle.on('deploy', ({ unit }) => {
      const arr = m.get(unit);
      if (!arr) return;
      for (const it of arr) { it.k = stepsOf(battle, it); onstartBuff(battle, it, S.num(it.bb.duration, 0)); }
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// hit modifiers

/**
 * 弱点伤害 (research 04 §glossary: "each hit is dealt as whichever of physical/arts yields MORE damage against that
 * target's DEF/RES"): the engine's own mitigation formula incl. the attacker's DEF/RES ignore stats; a tie keeps the
 * original type.
 */
export function weaknessType(source, target, dmg) {
  const ss = source && source.s ? source.s : null;
  const ign = {
    defIgnorePct: S.num(dmg.defIgnorePct, 0) + (ss ? S.num(ss.defIgnorePct, 0) : 0),
    defIgnoreFlat: S.num(dmg.defIgnoreFlat, 0) + (ss ? S.num(ss.defIgnoreFlat, 0) : 0),
    resIgnorePct: S.num(dmg.resIgnorePct, 0) + (ss ? S.num(ss.resIgnorePct, 0) : 0),
    resIgnoreFlat: S.num(dmg.resIgnoreFlat, 0) + (ss ? S.num(ss.resIgnoreFlat, 0) : 0),
  };
  const ts = target.s;
  // Native weakness theory includes ATK/scales/additions/penetration, not source damage or injury multipliers.
  const ph = mitigate(attackInput(dmg.amount, 'phys', ts), 'phys', ts, ign);
  const ar = mitigate(attackInput(dmg.amount, 'arts', ts), 'arts', ts, ign);
  if (ar > ph + 1e-9) return 'arts';
  if (ph > ar + 1e-9) return 'phys';
  return dmg.type;
}
const bound = (t) => !!(t.s && t.s.flags && t.s.flags.bind) || !!t.findBuff('bind');

/** Priority of the 弱点伤害 conversion: after default-priority source calculation modifiers, so the scaled input decides. */
export const WEAKNESS_PRIORITY = -10;

function installHitMods(battle, by) {
  const scales = byUnit(by.get('fork_gar_target_atk_scale') ?? EMPTY);
  if (scales.size) {
    battle.on('damageCalculate', ({ source, target, dmg }) => {
      if (target?.side !== 'enemy' || !dmg || dmg.type === 'element' || dmg.tags?.includes('dot')) return;
      for (const it of scales.get(source) ?? EMPTY) {
        if (it.bbStr.target === 'flying' ? target.isFlying : source.blocking?.includes(target)) dmg.amount *= it.bb.atk;
      }
    });
  }
  const m = new Map();
  const push = (it, kind) => {
    let a = m.get(it.unit);
    if (!a) { a = []; m.set(it.unit, a); }
    a.push({ it, kind });
  };
  for (const it of by.get('act1autochess_gar_eff_attack_enemy') ?? EMPTY) push(it, 'tag');
  for (const it of by.get('act2autochess_gar_eff_ab_damageScaleByBond') ?? EMPTY) push(it, 'ab');
  if (m.size) {
    battle.on('hit', ({ source, target, dmg }) => {
      const arr = source ? m.get(source) : null;
      if (!arr || !target || target.side !== 'enemy' || !dmg || dmg.type === 'element') return;
      for (let i = 0; i < arr.length; i++) {
        const { it, kind } = arr[i];
        if (kind === 'tag') {
          // an ATK multiplier: fixed-value DoT ticks are not ATK-based
          if (Array.isArray(dmg.tags) && dmg.tags.includes('dot')) continue;
          const tags = target.def && target.def.tags;
          if (Array.isArray(tags) && tags.includes(it.bbStr.check_tag)) dmg.amount *= S.num(it.bb.atk, 1);
        } else if (it.k > 0) {
          const hit = (S.num(it.bb.check_ab_flag, 0) && bound(target)) || (S.num(it.bb.check_sluggish, 0) && !!target.findBuff('sluggish'));
          if (hit) dmg.mul = S.num(dmg.mul, 1) * (1 + S.num(it.bb.damage_scale_per_stack, 0) * it.k);
        }
      }
    });
  }
  const chaos = new Set((by.get('act1autochess_gar_eff_chaos') ?? EMPTY).map((it) => it.unit));
  const weakness = new Set((by.get('fork_gar_weakness_attack') ?? EMPTY).map((it) => it.unit));
  if (chaos.size || weakness.size) {
    battle.on('damageCalculate', ({ source, target, dmg }) => {
      if (!source || !target || target.side !== 'enemy' || !dmg) return;
      if (!chaos.has(source) && !weakness.has(source)) return;   // owner: skills too
      if (dmg.type === 'phys' || dmg.type === 'arts') dmg.type = weaknessType(source, target, dmg);
    }, { priority: WEAKNESS_PRIORITY });
  }
}
