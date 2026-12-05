// server/sim/content/bands/battle.js — battle side of the strategies (bands, data/bands.json; research 01 §11).
//
// Each player of a battle installs the IN_BATTLE parts of its own band, dispatched on the band buff's bbStr.key
// (numbers from the blackboard, never hard-coded). Band buffs apply in every battle kind (normal / 联防 / boss /
// hidden); IN_BATTLE layer gains are no-ops where the match disables them (support.gainLayers).
//
//   act1autochess_band2_buff  阿米娅 众志合一   ≥ value_i active bonds (highest i) ⇒ every operator ATK +atk_i,
//                                               HP +max_hp_i (直接乘算 — support directMods —, bonds snapshot at combat start)
//   act1autochess_band28_buff 埃芒加德 命结之秘 the first max_respawn_cnt operator knock-downs of the battle revive at
//                                               once — PRTS 备注 "“复活”的实现方式为：受益者因移动之外的原因退场时下次部署
//                                               的再部署时间和费用归零": the knock-out stands (被击倒时 effects run) and the
//                                               operator redeploys at once, free, where it lies (部署时 effects run, SP
//                                               reset): items reviveNow, a `death` hook after M3茧甲's and before 阿戈尔
//                                               5 / 不屈 (in place until 0.2.0, community report 「…砾和瑕光这种死亡和部
//                                               署的叠层效果，如果有艾芒加德的3次复活似乎是无法触发」)
//   act1autochess_band13_buff 克莱门莎 崇高牺牲 a <bond_id> operator knocked down ⇒ +its tier (等阶) <bond_id> layers
//                                               (bond_add_type by_charlevel; the bond must be active)
//   act1autochess_band16_buff 大帝 加急调派     "每次部署后再部署时间减少50%": every deployment of an operator stacks one
//                                               redeploy ×(1 + respawn_time) for the rest of the battle, with no cap (PRTS
//                                               卫戍协议：盟约 下半 / PRTS盟约记录 备注 "※该策略效果可无限叠加"; a 20-stack cap
//                                               until 0.2.2 — GitHub #328, PR #329)
//   act1autochess_band17_buff 桑葚 药枚实验     at combat start the player's units on the front-most (最右边) column: each
//                                               attack has `prob` to gain 1 shield layer (max 1)
//   act1autochess_band18_buff 休谟斯 回收利用   a ground (地面) operator's skill ends ⇒ a random operator on its 4
//                                               neighbouring tiles gains `sp` SP
//   act1autochess_band15_buff 卡莱莎 食腐之蝶   an operator knocked down ⇒ every other unit of the player on the field
//                                               ATK +atk × n, n ≤ max_stack_cnt (+20 % … +200 %, additive stacks),
//                                               until that unit is knocked down itself or the battle ends
//   act1autochess_band19_buff 陈 以己之长       the player's operators' physical / arts damage becomes 弱点伤害
//   act2autochess_band12_buff 夕 墨色真颜       at combat start operators of which ≥ 2 of the same name (same base chess,
//                                               elite or not) stand on the field get ATK +atk
//   act2autochess_band3_buff  伊奥莱塔 统御号令 at combat start n = elite operators on the field ⇒ every elite operator
//                                               ATK +atk_per_cnt × n, HP +max_hp_per_cnt × n (all 直接乘算)
//   auto_chess_change_map     Touch 外勤医疗    "所有玩家场地上出现一名<预备干员-医疗>": once selected in this match, its
//                                               retained team grant gives every player's field the map character of the
//                                               variant whose common_condition holds for that player's elites on the field
//                                               (condition_golden_chess_le cnt → 预备干员-医疗, _ge cnt → Touch), spawned at
//                                               combat start on its stage slot (tokens.spawnMapChar). [ASSUMED] that slot's
//                                               aggroSeq precedes ordinary initial operators; deploySeq stays the runtime spawn
// Prep-only bands (economy / shop / grants / layers at prep end or round start) live in bands/meta.js.

import { TREASURE_ART } from '../../../../shared/constants.js';
import { versionById, versionOfData } from '../../../../shared/versions.js';
import {
  num, buffsOf, bandRecord, isOp, onField, isElite, tierOf, unitBonds, activeBondIds, playerOps, passiveBuff, fxOn,
  matchBands, gainLayers, alliesAround, N4, baseChessId, isGroundOp, directMods, isVersionData, isFirstPeriod,
  battleStore, effectRecord, gameData,
} from '../support/index.js';
import { weaknessRetype, addShieldLayer, PRIO_RESPAWN, reviveNow, installItem, installedItemIds } from '../items/battle.js';
import { spawnMapChar } from '../tokens.js';

export const AMEDIC_BAND = 'band_amedic';
/**
 * 'death' priority of 埃芒加德's revive: a knock-out (so after every `fatal` saver — kits', 坚固维式重锤's 不死), after the
 * operator's own M3茧甲 (PRIO_RESPAWN 13), before 阿戈尔 5's first-knock-out revive (11) and 不屈 (10).
 */
export const PRIO_BAND_REVIVE = PRIO_RESPAWN - 1;

const keyOf = (bandId, part = '') => `band:${bandId}${part ? `:${part}` : ''}`;
const deployedOps = (battle, pid) => playerOps(battle, pid, { fieldOnly: true });

// ---------------------------------------------------------------------------------------------------------------
// band buff behaviours: (battle, ps, params, bandId)

const BY_KEY = {
  // 阿米娅 众志合一
  act1autochess_band2_buff(battle, ps, p, bandId) {
    const n = activeBondIds(battle, ps.playerId).length;
    let atk = 0, hp = 0;
    for (let i = 1; i <= 9 && p[`value_${i}`] != null; i++) {
      if (n >= num(p[`value_${i}`], Infinity)) { atk = num(p[`atk_${i}`]); hp = num(p[`max_hp_${i}`]); }
    }
    if (!(atk > 0 || hp > 0)) return;
    const mods = directMods({ atk, hp });
    for (const u of playerOps(battle, ps.playerId)) passiveBuff(battle, u, keyOf(bandId), mods);
  },

  // 埃芒加德 命结之秘
  act1autochess_band28_buff(battle, ps, p, bandId) {
    const max = Math.floor(num(p.max_respawn_cnt, 3));
    if (!(max > 0)) return;
    let used = 0;
    battle.on('death', (c) => {
      const u = c.unit;
      if (used >= max || !isOp(u) || u.ownerId !== ps.playerId || !reviveNow(battle, c, 'band')) return;
      used++;
      fxOn(battle, 'revive', u, keyOf(bandId), bandId, { left: max - used });
    }, { priority: PRIO_BAND_REVIVE });
  },

  // 克莱门莎 崇高牺牲: PRTS requires the 阿戈尔 bond to be active.
  act1autochess_band13_buff(battle, ps, p, bandId) {
    const bond = typeof p.bond_id === 'string' && p.bond_id ? p.bond_id : null;
    if (!bond) return;
    const byLevel = p.bond_add_type == null || p.bond_add_type === 'by_charlevel';
    const onKnockdown = (u) => {
      if (!isOp(u) || u.ownerId !== ps.playerId || !unitBonds(u).includes(bond)) return;
      const n = byLevel ? tierOf(u) : Math.max(1, Math.floor(num(p.value, 1)));
      if (gainLayers(battle, { playerId: ps.playerId, bonds: bond, n, requireActive: true, source: u, reason: 'band' }) > 0) {
        fxOn(battle, 'layer', u, keyOf(bandId), bandId, { bond, n });
      }
    };
    battle.on('death', ({ unit, reason }) => { if (reason === 'killed') onKnockdown(unit); });
    if (versionById(versionOfData(gameData()))?.season === 'act3autochess') {
      // 归溟幽灵鲨 S2 counts as being knocked down without producing a death event.
      battle.on('dollSwap', ({ unit, form, reason }) => {
        if (form === 'doll' && reason === 'skill') onKnockdown(unit);
      });
    }
  },

  // 大帝 加急调派
  act1autochess_band16_buff(battle, ps, p, bandId) {
    const mul = Math.max(0, 1 + num(p.respawn_time, 0));
    if (mul === 1) return;
    const key = keyOf(bandId);
    if (isFirstPeriod()) {
      // The historical text has one reduction, without "每次部署后".
      for (const u of playerOps(battle, ps.playerId)) passiveBuff(battle, u, key, { redeployMul: mul });
      return;
    }
    battle.on('deploy', (c) => {
      const u = c.unit;
      if (!isOp(u) || u.ownerId !== ps.playerId) return;
      battle.addBuff(u, { key, mods: { redeployMul: mul }, refresh: 'stack', stacks: 1, maxStacks: Infinity, persist: true, allowDead: true });
    });
  },

  // 桑葚 药枚实验
  act1autochess_band17_buff(battle, ps, p, bandId) {
    const pr = num(p.prob);
    if (!(pr > 0)) return;
    const key = keyOf(bandId, 'shield');
    const chosen = new Set();
    battle.on('battleStart', () => {
      const units = battle.allies(ps.playerId);
      // "最右边的所有我方单位": the rightmost column of the player's own board (a board position, whatever the units'
      // directions; the mirrored Final Assault right side counts from the field's left)
      const boardCol = (u) => (ps.mirror ? -u.tileC : u.tileC);
      let front = -Infinity;
      for (const u of units) front = Math.max(front, boardCol(u));
      for (const u of units) if (boardCol(u) === front) chosen.add(u);
    });
    battle.on('attack', (c) => {
      const u = c.attacker;
      if (!chosen.has(u) || !u.alive) return;
      if (!(pr >= 1 || battle.rng() < pr)) return;
      if (addShieldLayer(battle, u, key, 1)) fxOn(battle, 'shield', u, keyOf(bandId), bandId);
    });
  },

  // 休谟斯 回收利用 ("地面干员技能结束时…": a melee-position operator on any tile — support isGroundOp)
  act1autochess_band18_buff(battle, ps, p, bandId) {
    const sp = num(p.sp);
    if (!(sp > 0)) return;
    battle.on('skillEnd', (c) => {
      const u = c.unit;
      if (!isOp(u) || u.ownerId !== ps.playerId || c.reason === 'death' || !onField(u) || !isGroundOp(u)) return;
      const cands = alliesAround(battle, u, N4).filter((a) => a.kind === 'op' && a.skill && !a.skill.noSkill && a.skill.kind !== 'passive');
      const t = cands.length ? battle.rng.pick(cands) : null;
      if (!t) return;
      t.skill.gainSp(sp, 'band');
      fxOn(battle, 'spGain', t, keyOf(bandId), bandId, { n: sp, from: u.id });
    });
  },

  // 卡莱莎 食腐之蝶
  act1autochess_band15_buff(battle, ps, p, bandId) {
    const step = num(p.atk);
    const cap = Math.max(1, Math.floor(num(p.max_stack_cnt, 10)));
    if (!(step > 0)) return;
    const key = keyOf(bandId);
    battle.on('death', (c) => {
      const d = c.unit;
      if (c.reason !== 'killed' || !isOp(d) || d.ownerId !== ps.playerId) return;
      for (const a of battle.allies(ps.playerId)) {
        if (a === d) continue;
        const cur = a.findBuff(key);
        const n = Math.min(cap, (cur && cur.data ? cur.data.n : 0) + 1);
        battle.addBuff(a, { key, mods: directMods({ atk: step * n }), refresh: 'replace', data: { n }, visible: true });
      }
    });
  },

  // 陈 以己之长
  act1autochess_band19_buff(battle, ps) {
    battle.on('hit', (c) => {
      const s = c.source;
      if (!isOp(s) || s.ownerId !== ps.playerId || !c.target || c.target.side !== 'enemy') return;
      if (isVersionData() && s.def?.position !== 'RANGED') return;
      weaknessRetype(c.dmg, s, c.target);
    }, { priority: 5 });
  },

  // Season one: the four strategies' extra clause applies only in 标准模拟.
  act1autochess_band31_buff(battle, ps, p, bandId) {
    if (battle.data.raw.config?.modes?.[battle.opts.modeId]?.difficulty !== 'FUNNY') return;
    for (const u of playerOps(battle, ps.playerId)) passiveBuff(battle, u, `${keyOf(bandId)}:standard`, directMods({ atk: num(p.atk), def: num(p.def), hp: num(p.max_hp) }));
  },

  // 夕 墨色真颜
  act2autochess_band12_buff(battle, ps, p, bandId) {
    const atk = num(p.atk);
    if (!atk) return;
    battle.on('battleStart', () => {
      const groups = new Map();
      for (const u of deployedOps(battle, ps.playerId)) {
        const b = baseChessId(u);
        if (!groups.has(b)) groups.set(b, []);
        groups.get(b).push(u);
      }
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        for (const u of list) passiveBuff(battle, u, keyOf(bandId), directMods({ atk }));
      }
    });
  },

  // 伊奥莱塔 统御号令
  act2autochess_band3_buff(battle, ps, p, bandId) {
    const a = num(p.atk_per_cnt), h = num(p.max_hp_per_cnt);
    if (!(a > 0 || h > 0)) return;
    battle.on('battleStart', () => {
      const elites = deployedOps(battle, ps.playerId).filter(isElite);
      const n = elites.length;
      if (!n) return;
      const mods = directMods({ atk: a * n, hp: h * n });
      for (const u of elites) passiveBuff(battle, u, keyOf(bandId), mods);
    });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Touch 外勤医疗 (auto_chess_change_map, every player's field)

/** Map-character variants of band_amedic: [{ cond, cnt, chars: [tokenId…] }]. */
export function amedicVariants(bandId = AMEDIC_BAND) {
  const out = [];
  for (const b of buffsOf(bandRecord(bandId))) {
    if (b.key !== 'auto_chess_change_map') continue;
    const chars = new Set();
    for (const [k, v] of Object.entries(b.p)) if (k.includes('#') && num(v) > 0) chars.add(k.split('#')[0]);
    out.push({ cond: String(b.p.common_condition || ''), cnt: num(b.p.cnt, 0), chars: [...chars] });
  }
  return out;
}

/** Map characters for a player with `elites` elite operators on the field. */
export function amedicCharsFor(elites, variants = amedicVariants()) {
  for (const v of variants) {
    const ok = /_ge$/.test(v.cond) ? elites >= v.cnt : /_le$/.test(v.cond) ? elites <= v.cnt : false;
    if (ok) return v.chars;
  }
  return [];
}

function installMapChars(battle) {
  const variants = amedicVariants();
  if (!variants.length) return;
  const holders = battle.players.filter((ps) => matchBands(battle, ps.playerId).includes(AMEDIC_BAND));
  if (!holders.length) return;
  battle.on('battleStart', () => {
    const chars = [];
    for (const ps of holders) {
      const elites = deployedOps(battle, ps.playerId).filter(isElite).length;
      for (const id of amedicCharsFor(elites, bandRecord(ps.bandId)?.effectRef === AMEDIC_BAND ? amedicVariants(ps.bandId) : variants)) chars.push({ playerId: ps.playerId, id });
    }
    for (const [i, { playerId, id }] of chars.entries()) {
      // The reserve medic occupies this stage slot in preparation; Touch replaces it at battle start. [ASSUMED]
      // Replacement preserves the slot's priority before ordinary deployments. Shared-field ordering between
      // prepared characters follows player order, as for other initial placements (lifecycle.js).
      const u = spawnMapChar(battle, playerId, id, { preBattleAggroSeq: i - chars.length });
      if (u) fxOn(battle, 'summon', u, keyOf(AMEDIC_BAND), AMEDIC_BAND);
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------

/** Band buff keys with a battle part (tests / tooling). */
export const BATTLE_BUFF_KEYS = Object.freeze([...Object.keys(BY_KEY), 'auto_chess_change_map']);

/** Map-wide support: Touch's characters or historical 森蚺's device aliases. */
export function isMapCharBuff(b) {
  return b.key === 'auto_chess_change_map' && Object.keys(b.p || {}).some((k) => (k.startsWith('char_') || k.startsWith('trap_')) && k.includes('#'));
}

/** Does this band have a battle part? */
export function hasBattlePart(bandId) {
  // 第三期's `auto_chess_effect_replace` bands have no battle handler of their own: they swap which effect a bond runs
  if (Object.keys(effectReplaceOf(bandId)).length) return true;
  return buffsOf(bandRecord(bandId)).some((b) => (b.bbKey && BY_KEY[b.bbKey]) || isMapCharBuff(b));
}

/**
 * 第三期's `auto_chess_effect_replace` — the flat `{ <fromEffectId>: <toEffectId> }` map of a strategy's buff (e.g.
 * 望's `bondeffect_yan_2 → bondeffect_yan`, 洛洛's the other way round). Only pairs that resolve to real `effects.json`
 * records are kept (the prep side reads the same key with other shapes). {} = the band replaces nothing.
 */
export function effectReplaceOf(bandId) {
  const out = {};
  const rec = bandId ? bandRecord(bandId) : null;
  for (const b of (rec && Array.isArray(rec.buffs) ? rec.buffs : [])) {
    const bb = b && b.key === 'auto_chess_effect_replace' ? b.bbStr : null;
    if (!bb || typeof bb !== 'object') continue;
    for (const [from, to] of Object.entries(bb)) {
      if (from === 'key' || typeof to !== 'string' || !to || !effectRecord(to)) continue;
      out[from] = to;
    }
  }
  return out;
}

/**
 * Publish each player's replacement map for the bonds layer: `Map<playerId, Map<bondId, toEffectId>>` in the battle store
 * `bandEffectReplace` (`bonds/core.js` reads it when it resolves a bond's blackboard). A band names effect ids, so the
 * bond id comes from the loaded data (`bonds[id].effectId === from`) — a build whose records carry another effect id (the
 * default, 第一期, 第二期) writes nothing, which keeps those builds byte-identical. [ASSUMED] a player with several such
 * strategies keeps one entry per bond, the later band winning (each strategy replaces its own effect; the record says
 * nothing about two strategies replacing one bond).
 */
function installEffectReplace(battle) {
  const store = battleStore(battle, 'bandEffectReplace', () => new Map());
  const bonds = gameData().bonds || {};
  for (const ps of battle.players) {
    const raw = ps && ps.bandId ? effectReplaceOf(ps.bandId) : null;
    if (!raw) continue;
    for (const [from, to] of Object.entries(raw)) {
      for (const [bondId, rec] of Object.entries(bonds)) {
        if (!rec || rec.effectId !== from) continue;
        let map = store.get(ps.playerId);
        if (!map) store.set(ps.playerId, (map = new Map()));
        map.set(bondId, to);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// --- active skills: owned by band-skill (策略主动技能, 第三期) -------------------------------------------------
//
// `PlayerState.battleInput` carries `skillMarks` for the battle the prep prepared: the marks a strategy's ACTIVE skill
// left (server/match/bandSkill.js). One round long — the match clears them at the next round start — so each is read
// once here. A mark is `{ kind, uid?, row?, col?, … }`: `uid` = a piece (0 = every ally of that player), `row`/`col` =
// a board tile. No clock and no extra randomness beyond `battle.rng()`: a replay of the same input is identical.
//
//   shieldOnAttack{chance, maxLayers}    桑葚 药枚实验 1/2 级: each attack, `chance` to gain 1 shield layer
//   tempEquipAll{itemId}                 布丁 电气化!: every ally with a free slot wears the item until the battle ends
//   fearOnPass{seconds}                  妮芙 溃心领域 1-4 级: the first enemy over the tile is feared 3 s
//   knockOnFirstDamage{reserve}          Misery 消解空间: first damage knocks the operator down and summons the bench reserve
//   treasure{coin}                       寻宝人 宝藏探机: a 模拟宝藏 on the tile until an enemy touches it, +coin if it lasts
//   reviveOnStart{extraRespawns}          百炼嘉维尔 意志鼓舞: immediate knock-out/revive, then up to two more revives
//   eliteInBattle                        resolved to the elite record when the match builds the battle input
//   layerCapAdd                         坚雷 正直教官: garrisons/battle.js adds it to the named operator's finite caps

const SKILL_MARK_SHIELD = 'skill:shieldOnAttack';

/** The ally units a mark names (`uid` 0 = the whole field). */
const skillMarkUnits = (ps, uid) => (ps.units || []).filter((u) => uid === 0 || u.uid === uid);

/** Apply a strategy's ACTIVE-skill shield: each attack, `chance` to gain one layer (cap `maxLayers`). */
function skillShieldOnAttack(battle, ps, m, bandId) {
  const chance = num(m.chance, 0);
  if (!(chance > 0)) return;
  const units = new Set(skillMarkUnits(ps, m.uid));
  if (!units.size) return;
  const key = keyOf(bandId ?? SKILL_MARK_SHIELD, 'shieldOnAttack');
  const cap = Math.max(1, Math.floor(num(m.maxLayers, 1)));
  battle.on('attack', (c) => {
    const u = c.attacker;
    if (!units.has(u) || !u.alive) return;
    if (!(chance >= 1 || battle.rng() < chance)) return;
    if (addShieldLayer(battle, u, key, cap)) fxOn(battle, 'shield', u, key, bandId ?? SKILL_MARK_SHIELD);
  });
}

/** 电气化!: every ally holding a free slot wears the item for this battle only (`lent`). */
function skillTempEquipAll(battle, ps, m) {
  const itemId = m.itemId;
  if (!itemId) return;
  const slotCap = Math.max(0, Math.floor(num(m.slotCap, 2)));
  battle.on('battleStart', () => {
    for (const u of skillMarkUnits(ps, 0)) {
      if (!u?.alive || !isOp(u) || (u.items?.length ?? 0) >= slotCap) continue;
      try { installItem(battle, u, itemId, { lent: true }); } catch (e) { battle._handlerError?.(`skill:${itemId}`, u, e); }
    }
  });
}

/** 溃心领域: the first enemy whose tile becomes the marked one is feared for `seconds`. */
function skillFearOnPass(battle, ps, m) {
  const seconds = num(m.seconds, 3);
  const row = Number(m.row), col = Number(m.col);
  if (!(seconds > 0) || !Number.isInteger(row) || !Number.isInteger(col)) return;
  const [r, c] = battle.mapTile(ps, row, col);
  let triggered = false;
  battle.on('tick', () => {
    if (triggered) return;
    for (const e of battle.aliveEnemies()) {
      if (!e?.alive || Math.round(e.y) !== r || Math.round(e.x) !== c) continue;
      triggered = true;
      battle.applyStatus(e, 'fear', { duration: seconds });
      break;
    }
  });
}

/** 意志鼓舞 spends the extra revives only when they successfully return this operator to the field. */
function skillReviveOnStart(battle, ps, m) {
  const u = skillMarkUnits(ps, m.uid).find(isOp);
  if (!u) return;
  let opening = false;
  let left = Math.max(0, Math.floor(num(m.extraRespawns, 0)));
  battle.on('death', (c) => {
    if (c.unit !== u || (!opening && left <= 0)) return;
    // 「复活」 also covers a withdrawal such as Nearl's deployment skill ending. A raid jump is a move.
    if (!reviveNow(battle, c, 'band-skill', { allowRetreat: !opening })) return;
    if (!opening) left--;
    fxOn(battle, 'revive', u, keyOf('band_survive'), 'band_survive', { left });
  }, { priority: PRIO_BAND_REVIVE });
  battle.on('battleStart', () => {
    if (!u.alive) return;
    opening = true;
    battle.kill(u);
    opening = false;
  });
}

/** Find the next eligible operator; swaps replace a live bench slot for this battle. */
export function summonRightmostReserve(battle, source, matches, { swap = false } = {}) {
  const ps = source.player;
  if (!ps) return null;
  const bench = ps.battleBench ??= [...(ps.input.bench || [])];
  for (let i = bench.length - 1; i >= 0; i--) {
    const entry = bench[i];
    if (!entry) continue;
    const resident = entry.reserveUnit;
    if (resident) {
      if (resident.alive || resident.removed || resident.respawnAt > battle.time + 1e-9) continue;
    } else if (ps.units.some(unit => unit.uid === entry.uid)) continue;
    const def = resident?.def ?? battle.data.getChess(entry.chessId, entry);
    if (!def || !matches(def.raw?.bonds || [])) continue;
    if (swap) {
      const row = source.tileR, col = source.tileC;
      const ranged = def.position === 'RANGED' || def.position === 'ALL';
      if (!battle.grid.canStand(row, col, { ranged }) || battle.downOn(row, col, source)) continue;
      source.reserveSlot = i;
      bench[i] = { reserveUnit: source };
      const unit = deployBenchAt(battle, ps, entry, source, { row, col });
      if (unit) { source.body = null; return unit; }
      bench[i] = entry;
      source.reserveSlot = null;
    } else {
      bench[i] = null;
      const unit = summonBenchReserve(battle, ps, entry, source);
      if (unit) return unit;
      bench[i] = entry;
    }
  }
  return null;
}

/** 消解空间: summon on the nearest legal tile on this board, leaving the fallen operator's recovery tile reserved. */
export function summonBenchReserve(battle, ps, input, source) {
  if (!input || (input.uid != null && ps.units.some(unit => unit.uid === input.uid))) return;
  const def = input.reserveUnit?.def ?? battle.data.getChess(input.chessId, input);
  if (!def) return;
  const ranged = def.position === 'RANGED' || def.position === 'ALL';
  const { r0, r1, c0, c1 } = battle.rect;
  let tile = null;
  let distance = Infinity;
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const next = Math.abs(row - source.tileR) + Math.abs(col - source.tileC);
      if (next >= distance || !battle.onOwnBoard(ps, row, col) ||
          !battle.grid.canStand(row, col, { ranged }) || battle.isReservedTile(row, col)) continue;
      tile = { row, col };
      distance = next;
    }
  }
  if (tile) return deployBenchAt(battle, ps, input, source, tile);
}

function deployBenchAt(battle, ps, input, source, tile) {
  const resident = input.reserveUnit;
  if (resident) {
    const prior = [resident.homeR, resident.homeC, resident.dir];
    [resident.homeR, resident.homeC, resident.dir] = [tile.row, tile.col, source.dir];
    if (battle._deploy(resident)) return resident;
    [resident.homeR, resident.homeC, resident.dir] = prior;
    return null;
  }
  const unit = battle._createAllyFromInput(ps, { ...input, ...tile, abs: true, dir: source.dir });
  if (!unit) return;
  battle._setupUnit(unit);
  for (const itemId of installedItemIds(unit)) installItem(battle, unit, itemId);
  battle.emit('reserveCreated', { unit });
  return battle._deploy(unit) ? unit : null;
}

function skillKnockOnFirstDamage(battle, ps, m) {
  const uid = Number(m.uid);
  if (!Number.isInteger(uid)) return;
  let done = false;
  battle.on('damaged', (c) => {
    if (done) return;
    const u = c && c.target;
    if (!u || u.ownerId !== ps.playerId || u.uid !== uid || !u.alive || !(c.amount > 0)) return;
    done = true;
    battle.kill(u);
    summonBenchReserve(battle, ps, m.reserve, u);
  });
}

/**
 * 宝藏探机 (寻宝人): 「部署 1 个『模拟宝藏』：被敌人触碰就会永久消失，战斗结束时若仍存在则获得额外 1 资金」.
 *
 * The coin is paid through the settlement coin channel (`battle.addCoins`, the bounty path), never a new one.
 */
const TREASURE_ID = 'enemy_9038_achest';
const TREASURE_FALLBACK = 'token_10041_cathy_catsld';

function skillTreasure(battle, ps, m) {
  if (battle.kind === 'unite') return;
  if (!Number.isInteger(m.row) || !Number.isInteger(m.col)) return;
  const [row, col] = battle.mapTile(ps, m.row, m.col);
  const coin = Math.max(0, Math.trunc(num(m.coin, 1)));
  battle.on('battleStart', () => {
    // a map object: it takes no deployment slot and no hand piece (spawnToken neither knows nor touches either)
    const raw = battle.data?.rawEnemy?.(TREASURE_ID);
    if (raw && !battle.grid.groundPassable(row, col)) return;
    const def = raw && { name: raw.name, position: 'MELEE', stats: raw.stats,
      immunities: raw.stats.immunities, rangeGrid: [[0, 0]] };
    const u = battle.spawnToken(ps.playerId, raw ? TREASURE_ID : TREASURE_FALLBACK, row, col, {
      ...(def ? { def } : { anySource: true, artId: TREASURE_ART }),
      untargetable: true, preBattleAggroSeq: -1000,
    });
    if (!u) return;
    u.mem = u.mem && typeof u.mem === 'object' ? u.mem : {};
    u.mem.mockTreasure = { coin, row, col, ownerId: ps.playerId };
    let gone = false;
    let settled = false;
    const take = (why) => {
      if (gone || !u.alive) return;
      gone = true;
      fxOn(battle, 'die', u, keyOf(ps.bandId, 'treasure'), ps.bandId, { why });
      battle.retreat(u, { reason: 'expired', permanent: true });
    };
    // Ordinary enemies make contact at the block radius. Heavier and unblockable enemies can walk onto the tile.
    const onTileContact = () => {
      if (gone || !u.alive) return;
      for (const e of battle.aliveEnemies()) {
        if (!e || !e.alive || (raw && e.isFlying)) continue;
        if (Math.round(e.y) === row && Math.round(e.x) === col) { take('touched'); return; }
      }
    };
    if (raw) {
      battle.on('blocked', ({ blocker }) => { if (blocker === u) take('touched'); }, { owner: u });
      battle.on('tick', onTileContact, { owner: u });
    } else battle.every(0.25, onTileContact, { owner: u });
    // 「战斗结束时若仍存在则获得额外 1 资金」
    battle.on('battleEnd', ({result}) => {
      if (settled) return;
      settled = true;
      if (gone || !u.alive || u.removed) {
        const pp = result.perPlayer[ps.playerId];
        if (pp) (pp.lostTreasures ??= []).push([m.row, m.col]);
        return;
      }
      gone = true;
      battle.addCoins(ps.playerId, coin);
    });
  });
}

/** Read one player's `skillMarks` (PlayerState.battleInput). */
function installSkillMarks(battle) {
  for (const ps of battle.players) {
    const marks = ps && ps.input && Array.isArray(ps.input.skillMarks) ? ps.input.skillMarks : null;
    if (!marks || !marks.length) continue;
    const bandId = ps.bandId ?? null;
    for (const m of marks) {
      if (!m || typeof m !== 'object') continue;
      try {
        if (m.kind === 'shieldOnAttack') skillShieldOnAttack(battle, ps, m, bandId);
        else if (m.kind === 'tempEquipAll') skillTempEquipAll(battle, ps, m);
        else if (m.kind === 'fearOnPass') skillFearOnPass(battle, ps, m);
        else if (m.kind === 'knockOnFirstDamage') skillKnockOnFirstDamage(battle, ps, m);
        else if (m.kind === 'treasure') skillTreasure(battle, ps, m);
        else if (m.kind === 'reviveOnStart') skillReviveOnStart(battle, ps, m);
      } catch (e) { battle._handlerError?.(`skill:${m.kind}`, null, e); }
    }
  }
}

export function install(battle) {
  installEffectReplace(battle);
  for (const ps of battle.players) {
    const band = ps.bandId ? bandRecord(ps.bandId) : null;
    if (!band) continue;
    for (const b of buffsOf(band)) {
      const f = b.bbKey ? BY_KEY[b.bbKey] : null;
      if (!f) continue;
      try { f(battle, ps, b.p, ps.bandId); } catch (e) { battle._handlerError?.(`band:${ps.bandId}`, null, e); }
    }
  }
  installMapChars(battle);
  installSkillMarks(battle);
}
