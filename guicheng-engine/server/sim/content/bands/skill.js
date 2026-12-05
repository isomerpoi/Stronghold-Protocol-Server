// server/sim/content/bands/skill.js — the strategies' 主动技能 (band active skills, 第三期; skillInfoDataDict).
//
// Every strategy (band) may carry a skill in its own data record — `data/bands.json` (tools/build-data.mjs reads the
// official skillInfoDataDict into `band.skill`, the numbers untouched), plus `band.skillChain` when the strategy's skill
// has levels (the 未解锁 placeholder → 1级 → 2级 of 琳琅诗怀雅, the four 回合升级 of 妮芙):
//
//   skill        { effectId, type: 'ACTIVE'|'PASSIVE'|'NONE', cost, availType, availCount, targetType, targetFilter,
//                  targetTip, unlockType, unlockParam, minorUnlock, unlockEffectId, unusableAtSpecialRecruit, desc,
//                  descRaw }                                                    the first level (always written)
//   skillChain   [ { level: 1, …the same fields… }, { level: 2, … } ]          every level, base first (optional)
//
// A record with neither (the first two periods, a strategy without a skill) yields null everywhere — the strategy then
// simply has no active skill, never a crash, so an older `data/` keeps working.
//
//   skillChainOf(bandId)        the band's skill levels, base first (1 entry for a single-level skill, [] when none)
//   bandSkillOf(bandId)         the base entry of the chain, else null
//   hasActiveSkill(bandId)      any level of it is ACTIVE
//   activeSkillOf(bandId, st)   the level in effect for the state `st` (the unlock chain, see below), else null
//   skillUnlockTextOf(entry)    the official 「…解锁」/「升级」 line of its desc, or null when it unlocks at once
//   skillCostOf(entry, st)      the funds it costs now (the band's own cost changes, `st.costDelta`)
//   skillAvailOf(entry, st)     { left, cooldownLeft } — what the interface shows
//   skillUsable(entry, st)      null when usable, else { code, detail } (an ERR name + an English detail)
//   skillTargetsOf(...)         (match side) — not here: target legality needs the board
//
// The unlock chain (official): a level whose `unlockEffectId` names the next one stays in effect until its own
// `unlockType`/`unlockParam` condition is met, then the next level replaces it:
//
//   band_skill_load              no condition (the terminal level of a chain, or a single-level skill)
//   band_skill_load_by_round     round >= unlockParam[0]
//   band_skill_load_by_coin_cost funds spent this match >= unlockParam[0]
//   band_skill_load_by_shop_lv   the 调度中心's level >= unlockParam[0]
//
// A level's condition is the one that moves the band OFF it, so 琳琅诗怀雅's chain is [未解锁(60) → 1级(120) → 2级]:
// below 60 funds spent the band shows the locked level, 60–119 the 1级, 120+ the 2级 (the data's own descriptions,
// DATA.md "Skill levels"). `minorUnlock` only says the official client shows the step as a minor upgrade; no rule
// depends on it.
//
// [ASSUMED] Two things the data does not settle, marked at their lines below:
//   * COMMON_CHESS scope: the official tip of every such skill says 干员-战斗 (targetTip "…OPEARTOR_BATTLE"), so a
//     skill whose effect only means something at the next battle's start targets the BOARD only; the rest also accept
//     the hand (整备区) and the temp queue. BOARD_SCOPED lists them.
//   * SPECIAL_RECRUIT: `isUnusableAtSpecialRecruit` is read as "not during the 特殊招募 step", which this remake has
//     no state for yet, so the flag is carried but never refuses (see skillUsable).
//
// Pure ESM, no Node APIs, no clocks, no Math.random: the same state gives the same answer on the server and in the
// browser (the client renders the snapshot; it never derives these rules itself).

import { gameData, num } from '../support/index.js';

/** Own-property lookup of a record map (the same reading support/index.js does for its own lookups). */
const own = (o, k) => (o && typeof o === 'object' && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);

/** The skill types the official data uses. */
export const SKILL_TYPES = Object.freeze(['ACTIVE', 'PASSIVE', 'NONE']);

/** The target kinds (`targetType`). */
export const SKILL_TARGETS = Object.freeze(['COMMON_CHESS', 'SHOP_SLOT', 'MAP_TILE', 'NO_TARGET']);

/** The availability kinds (`skillAvailType`). */
export const SKILL_AVAIL = Object.freeze(['DEFAULT', 'ROUND_RESET', 'COOLDOWN', 'ALL_LIMIT']);

/**
 * [ASSUMED] Skills whose effect lands at the next battle's start: their target must be a board piece (the hand is not
 * in that battle). Every COMMON_CHESS skill is 「选择一名我方干员」 with the official tip 干员-战斗; these are the ones
 * whose own text says 下次战斗开始时 / 下场战斗.
 */
const BOARD_SCOPED = Object.freeze([
  'aceffect_band_37', // 药枚实验 1级   下次战斗开始时获得护盾 buff
  'aceffect_band_38', // 药枚实验 2级
  'aceffect_band_87', // 正直教官       下场战斗中卫戍叠层上限
  'aceffect_band_91', // 消解空间       下场战斗开始后首次受伤击倒
  'aceffect_band_101', // 意志鼓舞      下次战斗开始时击倒并复活
  'aceffect_band_102', // 全场聚焦      下次战斗开始时变精锐
]);

/** Strip the official rich-text tags (`<@autochess.dgreen>…</>`, `{@tag}`, `<@ba.vup>…</>`) from a data string. */
export function stripRichText(s) {
  return String(s ?? '')
    .replace(/<@[^>]*>/g, '')
    .replace(/<\/>/g, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\n/g, '\n')
    .trim();
}

/** The first 【…】 of a text (the skill's own title, as the official client shows it). */
function titleOf(desc) {
  const m = /【([^】]+)】/.exec(String(desc ?? ''));
  return m ? m[1] : null;
}

/** The 「…解锁」/「…升级」 line of a desc (what the interface shows while the skill is locked), or null. */
function unlockLineOf(desc) {
  for (const raw of String(desc ?? '').split(/\\n|\n/)) {
    const line = stripRichText(raw);
    if (/解锁|升级/.test(line)) return line;
  }
  return null;
}

/**
 * Normalise one raw skill record into the entry this module hands out. Numbers stay the data's (never defaulted to an
 * invented value): a missing `cost` reads as 0 (the official data always writes it), a missing `availCount` as 0.
 * @param {any} raw @param {string} bandId @param {any} band the band's own record (title / desc fallback)
 */
function normalise(raw, bandId, band) {
  if (!raw || typeof raw !== 'object') return null;
  const type = SKILL_TYPES.includes(raw.type) ? raw.type : (SKILL_TYPES.includes(raw.skillType) ? raw.skillType : 'NONE');
  if (type === 'NONE' && !raw.effectId && !raw.id) return null;
  // `descRaw` keeps the official tags (the client's RichText renders them); `desc` is the stripped text.
  const desc = String(raw.descRaw ?? raw.desc ?? band?.descRaw ?? band?.desc ?? '');
  const id = String(raw.effectId ?? raw.id ?? '');
  const targetType = SKILL_TARGETS.includes(raw.targetType) ? raw.targetType : null;
  const scope = targetType !== 'COMMON_CHESS' ? null : (BOARD_SCOPED.includes(id) ? 'board' : 'owned');
  // a condition's parameters are numbers, except 出航时刻's ("band_skill_load_by_bond_act_count": ['iberiaShip', '4'])
  const unlockParam = Array.isArray(raw.unlockParam)
    ? raw.unlockParam.map((v) => (typeof v === 'string' && v.trim() !== '' && !Number.isFinite(+v) ? v : num(v, 0)))
    : [];
  const entry = {
    id, bandId, type,
    level: Math.max(1, Math.trunc(num(raw.level, 1))), // display only (the officials' 1级/2级): the chain decides
    cost: Math.max(0, Math.trunc(num(raw.cost ?? raw.skillCost, 0))),
    availType: SKILL_AVAIL.includes(raw.availType ?? raw.skillAvailType) ? (raw.availType ?? raw.skillAvailType) : 'DEFAULT',
    availCount: Math.max(0, Math.trunc(num(raw.availCount ?? raw.skillAvailCount, 0))),
    targetType,
    targetFilter: typeof raw.targetFilter === 'string' ? raw.targetFilter : (typeof raw.targetFilterType === 'string' ? raw.targetFilterType : null),
    targetTip: typeof raw.targetTip === 'string' ? raw.targetTip : null,
    targetScope: scope,
    unlockType: typeof raw.unlockType === 'string' ? raw.unlockType : 'band_skill_load',
    unlockParam,
    minorUnlock: raw.minorUnlock === true,
    unlockEffectId: typeof raw.unlockEffectId === 'string' && raw.unlockEffectId ? raw.unlockEffectId : null,
    specialRecruit: (raw.unusableAtSpecialRecruit ?? raw.isUnusableAtSpecialRecruit) === true,
    title: titleOf(desc) ?? String(band?.effectName ?? ''),
    desc,
    text: stripRichText(desc),
    unlockText: unlockLineOf(desc),
  };
  return Object.freeze(entry);
}

/** The raw records a band's record carries: `skillChain` (every level, base first), `skills`, else the single `skill`. */
function rawSkillsOf(band) {
  if (!band) return [];
  if (Array.isArray(band.skillChain)) return band.skillChain;
  if (Array.isArray(band.skills)) return band.skills;
  if (band.skill && typeof band.skill === 'object') return [band.skill];
  return [];
}

/**
 * The `bands` map every reader here starts from. `data` is the data set the CALLER is playing — a match must pass its
 * own version's data (`Match.gd`, or the raw data set), because the process singleton is the DEFAULT version (第二期):
 * a 第三期 room's strategies have no `skill` record there, and reading it would report every one of them as having no
 * active skill (the 2026-11-08 browser report: the 策略 entry never rendered in a real V3 match).
 *
 * Accepted: nothing (the process singleton), a raw data set (`{ bands: … }`), or a GameData (`Match.gd`, which keeps
 * its data in `.raw`). An object that is neither falls back to the singleton, so a partial stub in a test keeps working.
 * @param {any} [data]
 * @returns {Record<string, any>}
 */
export function bandsMapOf(data = null) {
  if (data && typeof data === 'object') {
    if (data.bands && typeof data.bands === 'object') return data.bands;
    if (data.raw && data.raw.bands && typeof data.raw.bands === 'object') return data.raw.bands;
  }
  return gameData().bands || {};
}

/** One cache per `bands` map: a V3 room and a default room in one process never share a chain. */
let CHAIN_CACHE = new WeakMap();

/**
 * The band's skill levels, base first: the data's `skillChain` as written, else its single `skill`, and when the record
 * carries several levels linked by `unlockEffectId` the links order them (base → … → terminal). [] when the strategy has
 * no skill at all (an un-rebuilt data set, or a strategy without one).
 *
 * The build drops a level's `desc` / `descRaw` when they repeat the previous level's (a byte-saving rule), so the texts
 * are inherited along the chain here — a missing `desc` is never read as an empty string.
 * @param {string} bandId @param {any} [data] the caller's data set (bandsMapOf); the process singleton when omitted
 * @returns {readonly any[]}
 */
export function skillChainOf(bandId, data = null) {
  const key = String(bandId ?? '');
  const bands = bandsMapOf(data);
  let cache = CHAIN_CACHE.get(bands);
  if (!cache) CHAIN_CACHE.set(bands, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const band = own(bands, key);
  const raw = rawSkillsOf(band);
  // inherit the texts along the chain (L1 always carries them)
  const filled = raw.map((r, i) => {
    if (!r || typeof r !== 'object') return r;
    const prev = i > 0 && raw[i - 1] && typeof raw[i - 1] === 'object' ? raw[i - 1] : null;
    if (!prev) return r;
    if (r.desc !== undefined && r.descRaw !== undefined) return r;
    return { ...r, ...(r.desc === undefined && prev.desc !== undefined ? { desc: prev.desc } : {}), ...(r.descRaw === undefined && prev.descRaw !== undefined ? { descRaw: prev.descRaw } : {}) };
  });
  const raws = filled.map((r) => normalise(r, key, band)).filter(Boolean);
  if (!raws.length) { cache.set(key, Object.freeze([])); return cache.get(key); }
  // Order by the unlock links: a level named by another one's unlockEffectId comes after it.
  const byId = new Map(raws.map((e) => [e.id, e]));
  const targeted = new Set(raws.filter((e) => e.unlockEffectId && byId.has(e.unlockEffectId)).map((e) => e.unlockEffectId));
  const chain = [];
  const seen = new Set();
  let cur = raws.find((e) => !targeted.has(e.id)) ?? raws[0];
  while (cur && !seen.has(cur.id)) {
    chain.push(cur);
    seen.add(cur.id);
    cur = cur.unlockEffectId && byId.has(cur.unlockEffectId) ? byId.get(cur.unlockEffectId) : null;
  }
  // A level the links do not reach (broken or hand-made data) still counts: append it in data order.
  for (const e of raws) if (!seen.has(e.id)) chain.push(e);
  const out = Object.freeze(chain);
  cache.set(key, out);
  return out;
}

/** The strategy's base skill level, else null. @param {string} bandId @param {any} [data] */
export function bandSkillOf(bandId, data = null) {
  const chain = skillChainOf(bandId, data);
  return chain.length ? chain[0] : null;
}

/** 正直教官 raises this operator's finite battle trait caps for the prepared round. */
export function skillStackCapBonus(marks, uid) {
  const mark = Array.isArray(marks) ? marks.find((m) => m?.kind === 'layerCapAdd' && m.uid === uid) : null;
  return Math.max(0, Math.trunc(Number(mark?.add) || 0));
}

/** Does the strategy have any ACTIVE level? @param {string} bandId @param {any} [data] */
export function hasActiveSkill(bandId, data = null) {
  return skillChainOf(bandId, data).some((e) => e.type === 'ACTIVE');
}

/**
 * The state a skill's own rules read. Built by the match from the player's counters — this module never writes it.
 * @typedef {{ round: number, spent: number, shopLevel: number, usesRound: number, roundUsed: number,
 *   usesTotal: number, cooldownUntil: number, costDelta: number, funds: number }} SkillState
 */

/**
 * Is this level's own unlock condition met? @param {any} entry @param {SkillState} st
 */
export function skillGateOpen(entry, st) {
  const p = entry.unlockParam && entry.unlockParam.length ? entry.unlockParam[0] : null;
  switch (entry.unlockType) {
    case 'band_skill_load_by_round': return p == null || num(st?.round) >= p;
    case 'band_skill_load_by_coin_cost': return p == null || num(st?.spent) >= p;
    case 'band_skill_load_by_shop_lv': return p == null || num(st?.shopLevel) >= p;
    // 「【伊比利亚】盟约激活人数达到4时解锁」: unlockParam = [bondId, count]
    case 'band_skill_load_by_bond_act_count': {
      const bond = typeof entry.unlockParam?.[0] === 'string' ? entry.unlockParam[0] : null;
      const need = num(entry.unlockParam?.[1], 0);
      return !bond || num(st?.bondCounts?.[bond], 0) >= need;
    }
    default: return true;
  }
}

/**
 * The level in effect for `st`: follow the chain while the level in hand says it is done (its condition met and it
 * names a successor). A band whose first level is still locked keeps that level (type NONE, `unlockText` set).
 * @param {string} bandId @param {SkillState} st @param {any} [data] the caller's data set
 */
export function activeSkillOf(bandId, st, data = null) {
  const chain = skillChainOf(bandId, data);
  if (!chain.length) return null;
  let cur = chain[0];
  const byId = new Map(chain.map((e) => [e.id, e]));
  for (let i = 0; i < chain.length + 1; i++) {
    const next = cur.unlockEffectId ? byId.get(cur.unlockEffectId) : null;
    if (!next || !skillGateOpen(cur, st)) break;
    cur = next;
  }
  return cur;
}

/** The official 「…解锁」/「…升级」 line of a level, or null. @param {any} entry */
export function skillUnlockTextOf(entry) {
  return entry?.unlockText ?? null;
}

/**
 * The funds a level costs now: its own `cost` plus the strategy's running change (符/焰尾 -2 at each prep end, 车尔尼
 * +1 per use, 怒潮凛冬 -1 per 乌萨斯 purchase). Never negative.
 * @param {any} entry @param {Partial<SkillState>} [st]
 */
export function skillCostOf(entry, st = null) {
  return Math.max(0, Math.trunc(num(entry?.cost, 0) + num(st?.costDelta, 0)));
}

/**
 * What the interface shows for the level's availability.
 *   ROUND_RESET  reset each round: `left` = availCount − the uses of this round
 *   ALL_LIMIT    the whole match: `left` = availCount − every use
 *   COOLDOWN     `cooldownLeft` rounds left (its `availCount` is the cooldown's length, the official data's own reading
 *                — 但书/寻宝人 "（冷却3回合）", 小贾斯汀's is decided by the funds gained, hence availCount 0)
 *   DEFAULT      no count limit (`left: null`): funds and unlocks are the only bound
 * @param {any} entry @param {Partial<SkillState>} [st]
 * @returns {{ left: number | null, cooldownLeft: number }}
 */
export function skillAvailOf(entry, st = null) {
  const s = st || /** @type {any} */ ({});
  const cooldownLeft = Math.max(0, Math.trunc(num(s.cooldownUntil, 0) - num(s.round, 0)));
  if (entry?.availType === 'ROUND_RESET') {
    const used = num(s.roundUsed, -1) === num(s.round, -2) ? num(s.usesRound, 0) : 0;
    return { left: Math.max(0, num(entry.availCount, 0) - used), cooldownLeft };
  }
  if (entry?.availType === 'ALL_LIMIT') return { left: Math.max(0, num(entry.availCount, 0) - num(s.usesTotal, 0)), cooldownLeft };
  return { left: null, cooldownLeft };
}

/**
 * Whether the level may be used right now — everything but the target, which needs the board (the match checks it).
 * Returns null when usable, else `{ code, detail }` with an `ERR` name and a short English detail (the match turns it
 * into the error frame / the snapshot's `reason`; this module owns no text).
 *
 * A level `activeSkillOf` picked is unlocked by definition: its `unlockType`/`unlockParam` is the condition that moves
 * the band OFF it (the official 「第4回合时升级为…」), not a gate on the level itself. Only the placeholder level
 * (`type: 'NONE'`, the 「未解锁」 card whose successor the build carries) is locked.
 * @param {any} entry @param {Partial<SkillState>} [st]
 * @returns {{ code: string, detail: string } | null}
 */
export function skillUsable(entry, st = null) {
  if (!entry) return { code: 'BAD_TARGET', detail: 'no active skill' };
  if (entry.type !== 'ACTIVE') {
    return { code: 'WRONG_PHASE', detail: entry.unlockText ? `locked: ${stripRichText(entry.unlockText)}` : 'not an active skill' };
  }
  const s = st || {};
  // [ASSUMED] isUnusableAtSpecialRecruit / unusableAtSpecialRecruit: the match refuses it while a 特殊招募 is open
  // (PlayerBandSkill.specialRecruitBlocked) — carried here so the data's flag is visible to every reader.
  const { left, cooldownLeft } = skillAvailOf(entry, s);
  if (entry.availType === 'COOLDOWN' && cooldownLeft > 0) return { code: 'RATE', detail: `cooling down: ${cooldownLeft}` };
  if (left != null && left <= 0) return { code: 'ALREADY', detail: 'no uses left' };
  const cost = skillCostOf(entry, s);
  if (cost > num(s.funds, 0)) return { code: 'NO_FUNDS', detail: `costs ${cost}` };
  return null;
}

/**
 * A boot/dev check of every strategy's skill record: [] when the data is sound. Not a rule — a build-time sanity net
 * (the same shape as the tools' expected counts): a strategy whose `skill` is missing while its buff keys are `skill_*`
 * ones is reported, so a rebuild that drops the field is noticed instead of silently disabling 31 strategies.
 * @param {Record<string, any>} [data] the raw data set (defaults to the loaded one)
 * @returns {{ bandId: string, problem: string }[]}
 */
export function validateBandSkills(data = null) {
  const bands = bandsMapOf(data);
  const out = [];
  for (const [bandId, rec] of Object.entries(bands || {})) {
    const buffs = Array.isArray(rec?.buffs) ? rec.buffs : [];
    const skillBuffs = buffs.filter((b) => typeof b?.key === 'string' && b.key.startsWith('skill_'));
    const chain = skillChainOf(bandId, data);
    if (skillBuffs.length && !chain.length) out.push({ bandId, problem: 'skill_* buffs but no skill record' });
    if (!chain.length) continue;
    if (!hasActiveSkill(bandId) && skillBuffs.length) out.push({ bandId, problem: 'skill_* buffs but no ACTIVE level' });
    for (const e of chain) {
      if (e.type === 'ACTIVE' && !e.targetType) out.push({ bandId, problem: `${e.id}: ACTIVE without targetType` });
      if (e.type === 'ACTIVE' && e.availType === 'ROUND_RESET' && e.availCount <= 0) out.push({ bandId, problem: `${e.id}: ROUND_RESET with availCount 0` });
      if (e.unlockEffectId && !chain.some((x) => x.id === e.unlockEffectId)) out.push({ bandId, problem: `${e.id}: unlockEffectId ${e.unlockEffectId} is not in this band's chain` });
    }
  }
  return out;
}

/** Drop every memo (a new data set is installed: tests / a version switch in one process). */
export function resetSkillCache() {
  CHAIN_CACHE = new WeakMap();
}
