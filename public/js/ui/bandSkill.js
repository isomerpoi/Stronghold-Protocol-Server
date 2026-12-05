import { useSkillDrag } from '/js/ui/skillDrag.js';
// ui/bandSkill.js — 策略（分队/领队）的主动技能（第三期；官方 key_auto_chess_skill_entry / btn_skill_detail /
// btn_active_skill）: the strip entry the shop bar carries during 休整期, the detail panel that opens from it, the four
// target gestures (NO_TARGET / COMMON_CHESS / MAP_TILE / SHOP_SLOT) and the availability rules that grey the 使用 button.
//
//   * The data says whether a band has one at all: 第三期's data/bands.json carries `skill` (the record in force) and
//     `skillChain` (every level, level 1 first — the server resolves band_skill_load_by_round / _by_coin_cost /
//     _by_bond_act_count and the multi-entry upgrades of a band such as band_shield / band_dance; `type: 'NONE'` is the
//     placeholder of a level not unlocked yet, and a level from 2 on may omit desc/descRaw = the level before it).
//     第二期 and 第一期 have no such keys: bandHasActiveSkill() is false, every component here renders nothing and no
//     layout space is reserved (DESIGN "official versions").
//   * The server says what it can do right now: m.private.bandSkill (one snapshot per m.private, PREP only) carries the cost,
//     the uses left, the cooldown, whether it is unlocked and — decisively — `usable` with a Chinese `reason`. This module
//     never re-derives a rule the server owns (unlock chains, uses, cooldown): it shows `reason` as given and only adds
//     the two checks the server cannot state before the player acts (phase, the own ready flag).
//   * The server also says WHAT is a legal target: m.private.bandSkill.targets = `{ uids?, tiles?, slots? }` (already filtered
//     by targetFilterType CHAR | EQUIP | PASSABLE | PASSABLE_AND_BUILDABLE over that player's board). The UI highlights
//     exactly that set and validates a click against it — it copies no terrain rule and no board size (第三期 is 36×55,
//     第一期 19×21: a fixed bound would be wrong).
//   * The intent is flat: g.bandSkill with {} / { uid } / { row, col } / { slot } (co-op carries no fieldId — a skill
//     reaches the own board only; 献身护卫's cross-player target is the server's own business). Failures use the existing
//     codes (WRONG_PHASE covers locked and ready, ALREADY the spent uses, RATE the cooldown, NO_FUNDS, BAD_TARGET,
//     BAD_TILE, SOLD_OUT); ui/gameActions.js acts them through `act`, which toasts the ERR_TEXT.
//   * Click for skill details or drag the round HUD button onto a legal target.
//   * Cancel: ESC, right-click, the 取消 button of the hint bar, or opening/waking another panel. The hint bar says so.
// Texts go through t() (docs/I18N.md).

import { useEffect, useRef, useState } from '/vendor/hooks.module.js';
import { html, Button, Icon, HexBadge, MicroLabel } from '/js/ui/components.js';
import { BandIcon, RichText, CoinGlyph } from '/js/ui/gameComponents.js';
import { tileScreen } from '/js/ui/facingWheel.js';
import { enemyIconUrl } from '/js/ui/assetUrls.js';
import { data } from '/js/data.js';
import { assets, TREASURE_ART_GROUP } from '/js/assets.js';
import { t, N_ } from '/client-shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const FLAMETAIL_SKILL = 'aceffect_band_62';

/** The target forms the official skillInfoDataDict uses (targetType). */
export const TARGET_TYPES = Object.freeze(['NO_TARGET', 'COMMON_CHESS', 'MAP_TILE', 'SHOP_SLOT']);
/** The availability kinds (skillAvailType): DEFAULT unbounded, ROUND_RESET per round, COOLDOWN rounds, ALL_LIMIT once. */
export const AVAIL_TYPES = Object.freeze(['DEFAULT', 'ROUND_RESET', 'COOLDOWN', 'ALL_LIMIT']);
/** The phase a strategy skill may be used in (the official tutorial: 开始作战之前 — the prep). */
export const SKILL_PHASE = 'PREP';
/** 宝藏探机's mark on the board (m.private.bandSkill.tileMarks[].kind). */
export const TREASURE_MARK = 'treasure';
/**
 * The icon a mark is drawn with: the official 宝箱 enemy icon (`enemy_9038_achest`, the maintainer's decision of
 * 2026-11-09 — 「直接用凯瑟琳的衍生物代替，显示一个宝箱图标」). In the asset manifest as `enemies.<id>.icon`.
 */
export const TREASURE_ICON_ENEMY = 'enemy_9038_achest';
/**
 * The drop sound. The manifest has no ui/battle key for it — the official file is only linked as the `born` sound of
 * three enemies (`sfx.units.enemy_10028_vtswd.born` …), so it is played through that entry [ASSUMED]; a manifest without
 * it plays nothing.
 */
export const TREASURE_SFX_UNIT = 'enemy_10028_vtswd';
/**
 * The official target hints (data/bands.json `skill.targetTip`, the game's own key names) in Chinese — N_ so the i18n
 * extractor sees them (t() is applied by skillTargetHint). A key this table lacks falls back to the line of its
 * targetType (the same words, [ASSUMED] where the official text is not extracted).
 */
export const TARGET_TIPS = Object.freeze({
  AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_BATTLE: N_('选择一名我方干员'),
  AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_SHOP: N_('选择调度中心的一张干员'),
  AUTO_CHESS_BANDSKILL_TIPS_EQUIP_SHOP: N_('选择调度中心的一张装备'),
  AUTO_CHESS_BANDSKILL_TIPS_BATTLEFIELD: N_('选择一个可用地块'),
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const intOr = (v, fallback = null) => (Number.isInteger(v) ? v : fallback);
/** The availability kind of a raw snapshot (an unknown one reads as DEFAULT — no counter). */
const availTypeOf = (s) => (AVAIL_TYPES.includes(s?.availType) ? s.availType : 'DEFAULT');

/**
 * The `skill` record of a band's data (data/bands.json, 第三期 only) — null in 第二期 / 第一期, which is the whole
 * version-compatibility gate of this feature.
 * @param {any} band
 * @returns {any|null}
 */
export function bandSkillRecord(band) {
  return isObj(band) && isObj(band.skill) ? band.skill : null;
}

/**
 * A band's skill as the levels it passes through (`bands.json` `skillChain`, level 1 first; the detail panel shows the
 * upgrade route). Each row keeps its own numbers and takes `desc` / `descRaw` from the level before it when the build
 * omits them (only level 1 always carries them). A band of 第二期 / 第一期 has no chain and no `skill`: [].
 * `type: 'NONE'` is the placeholder of a level that is not unlocked yet — never a usable skill.
 * @param {any} band
 * @returns {{ level: number, effectId: string, type: string, cost: number, availType: string, targetType: string|null,
 *   targetFilter: string|null, targetTip: string|null, unlockType: string, unlockParam: any[], desc: string,
 *   descRaw: string, specialRecruit: boolean }[]}
 */
export function skillChainOf(band) {
  const chain = isObj(band) && Array.isArray(band.skillChain) ? band.skillChain : null;
  const rows = (chain || (bandSkillRecord(band) ? [bandSkillRecord(band)] : [])).filter(isObj);
  const out = [];
  let desc = '';
  let descRaw = '';
  rows.forEach((r, i) => {
    // `desc` / `descRaw` may be left out from level 2 on: the level before it said the same thing
    if (typeof r.desc === 'string' && r.desc) desc = r.desc;
    if (typeof r.descRaw === 'string' && r.descRaw) descRaw = r.descRaw;
    out.push({
      level: Number.isInteger(r.level) ? r.level : i + 1,
      effectId: typeof r.effectId === 'string' ? r.effectId : '',
      type: typeof r.type === 'string' ? r.type : 'NONE',
      cost: Number.isInteger(r.cost) && r.cost > 0 ? r.cost : 0,
      availType: AVAIL_TYPES.includes(r.availType) ? r.availType : 'DEFAULT',
      targetType: typeof r.targetType === 'string' ? r.targetType : null,
      targetFilter: typeof r.targetFilter === 'string' ? r.targetFilter : null,
      targetTip: typeof r.targetTip === 'string' ? r.targetTip : null,
      unlockType: typeof r.unlockType === 'string' ? r.unlockType : 'band_skill_load',
      unlockParam: Array.isArray(r.unlockParam) ? r.unlockParam : [],
      desc,
      descRaw,
      specialRecruit: r.unusableAtSpecialRecruit === true,
    });
  });
  return out;
}

/**
 * Whether a band's data carries an ACTIVE skill at any level (the entry may be shown at all). A band whose level 1 is
 * the `NONE` placeholder but unlocks an ACTIVE one later (5 of 第三期's bands) answers true — the entry then shows why it
 * cannot be used. A PASSIVE-only band, and every band of 第二期 / 第一期 (no `skill` key), answer false.
 * @param {any} band
 */
export function bandHasActiveSkill(band) {
  const chain = skillChainOf(band);
  if (chain.length) return chain.some((r) => r.type === 'ACTIVE');
  const s = bandSkillRecord(band);
  return !!s && (s.type === 'ACTIVE' || s.active === true);
}

/**
 * The unlock line of one level of the chain — 「第 7 回合解锁」 / 「累计消耗资金达到 120 时解锁」 / 「【伊比利亚】盟约激活 4 人时
 * 解锁」 / 初始可用 for the base level. The conditions are the official unlockType / unlockParam of the data; the wording
 * is this build's [ASSUMED] (the snapshot's `unlockHint` is the server's own line and wins where it exists).
 * @param {ReturnType<typeof skillChainOf>[number]} row
 * @param {(bondId: string) => string} [bondName]
 */
export function skillLevelUnlockText(row, bondName = (id) => id) {
  if (!row) return '';
  const p = row.unlockParam;
  if (row.unlockType === 'band_skill_load_by_round' && Number.isFinite(Number(p[0]))) return t('第 {round} 回合解锁', { round: Number(p[0]) });
  if (row.unlockType === 'band_skill_load_by_coin_cost' && Number.isFinite(Number(p[0]))) return t('累计消耗资金达到 {cost} 时解锁', { cost: Number(p[0]) });
  if (row.unlockType === 'band_skill_load_by_bond_act_count' && typeof p[0] === 'string') {
    return t('【{bond}】盟约激活 {count} 人时解锁', { bond: bondName(p[0]), count: Number(p[1]) });
  }
  return t('初始可用');
}

/**
 * m.private.bandSkill as the UI keeps it: `{ effectId, bandId, name, level, levels, targetType, targetFilter, targetTip,
 * desc, cost, availType, left, max, cooldownLeft, unlocked, unlockHint, targets, usable, reason }`. Null without the
 * snapshot, for a PASSIVE band, or for a target form this build cannot draw.
 * @param {any} priv m.private
 * @returns {{ effectId: string, bandId: string|null, name: string, level: number|null, levels: number|null,
 *   targetType: string, targetFilter: string|null, targetTip: string|null, desc: string, cost: number,
 *   availType: string, left: number|null, max: number|null, cooldownLeft: number, unlocked: boolean|null,
 *   unlockHint: string, targets: { uids: number[], tiles: number[][], slots: number[] }, usable: boolean|null,
 *   reason: string } | null}
 */
export function skillOf(priv) {
  // the server's key is `bandSkill` (m.private.bandSkill); `skill` is the earlier spelling of this contract and is still
  // read, so a frame of either shape works. A page without the key simply has no entry (第二期 / 第一期, or a skill the
  // server does not send yet) — the whole version-compatibility gate is this one missing object.
  const s = isObj(priv) ? (isObj(priv.bandSkill) ? priv.bandSkill : priv.skill) : null;
  if (!isObj(s)) return null;
  // the contract in force sends `type: 'ACTIVE'`; `active: true` (the earlier shape) is still accepted, and `NONE` is the
  // placeholder of a level that is not unlocked yet (shown, never usable)
  const type = typeof s.type === 'string' ? s.type : s.active === true ? 'ACTIVE' : null;
  if (type !== 'ACTIVE' && type !== 'NONE') return null;
  if (typeof s.effectId !== 'string' || !s.effectId) return null;
  if (!TARGET_TYPES.includes(s.targetType)) return null;
  const targets = isObj(s.targets) ? s.targets : {};
  const uids = Array.isArray(targets.uids) ? targets.uids.filter((x) => Number.isInteger(x)) : [];
  const tiles = Array.isArray(targets.tiles)
    ? targets.tiles.filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1])).map(([r, c]) => [r, c])
    : [];
  const slots = Array.isArray(targets.slots) ? targets.slots.filter((x) => Number.isInteger(x) && x >= 0) : [];
  // 模拟宝藏 and its like: the tiles the skill marked during the prep (m.private.bandSkill.tileMarks, absent when the
  // skill leaves nothing on the board). A mark is { row, col, kind }, in BOARD coordinates like every target.
  const markRows = Array.isArray(s.tileMarks) ? s.tileMarks : [];
  const tileMarks = markRows
    .filter((m) => isObj(m) && Number.isInteger(m.row) && Number.isInteger(m.col))
    .map((m) => ({ row: m.row, col: m.col, kind: typeof m.kind === 'string' && m.kind ? m.kind : TREASURE_MARK }));
  return {
    effectId: s.effectId,
    bandId: typeof s.bandId === 'string' && s.bandId ? s.bandId : null,
    name: typeof s.name === 'string' ? s.name : '',
    level: intOr(s.level),
    levels: intOr(s.levels),
    targetType: s.targetType,
    targetFilter: typeof s.targetFilter === 'string' ? s.targetFilter : (typeof s.targetFilterType === 'string' ? s.targetFilterType : null),
    targetTip: typeof s.targetTip === 'string' ? s.targetTip : null,
    desc: typeof s.desc === 'string' ? s.desc : '',
    // the same text with the game's rich markup (<@ba.vup>, <@autochess.dgreen>): RichText renders it, like the band card
    descRaw: typeof s.descRaw === 'string' ? s.descRaw : '',
    cost: Number.isInteger(s.cost) && s.cost > 0 ? s.cost : 0,
    availType: AVAIL_TYPES.includes(s.availType) ? s.availType : 'DEFAULT',
    // Counters only where the official rule HAS counters. `DEFAULT` (availCount 0) and `COOLDOWN` have none — the data's
    // availCount of a COOLDOWN skill is the COOLDOWN LENGTH in rounds, never a number of uses, so it must not surface as
    // "left N" or as the current cooldown; the cooldown in force is only the server's `cooldownLeft` (0 = ready).
    left: availTypeOf(s) === 'COOLDOWN' ? null : intOr(s.left),
    max: availTypeOf(s) === 'COOLDOWN' ? null : intOr(s.max),
    cooldownLeft: Number.isInteger(s.cooldownLeft) && s.cooldownLeft > 0 ? s.cooldownLeft : 0,
    unlocked: typeof s.unlocked === 'boolean' ? s.unlocked : null,
    unlockHint: typeof s.unlockHint === 'string' ? s.unlockHint : '',
    // `type: 'NONE'`: the level in force is the not-yet-unlocked placeholder (bands.json skillChain), never usable
    pending: type === 'NONE',
    // the special-recruit mode the official table switches this skill off in (data unusableAtSpecialRecruit)
    specialRecruit: s.unusableAtSpecialRecruit === true || s.specialRecruit === true,
    targets: { uids, tiles, slots },
    tileMarks,
    usable: typeof s.usable === 'boolean' ? s.usable : null,
    reason: typeof s.reason === 'string' ? s.reason : '',
  };
}

/** The gesture a skill needs: 'none' | 'chess' | 'tile' | 'slot' (null without a skill). @param {any} skill */
export function skillMode(skill) {
  if (!skill) return null;
  if (skill.targetType === 'NO_TARGET') return 'none';
  if (skill.targetType === 'COMMON_CHESS') return 'chess';
  if (skill.targetType === 'MAP_TILE') return 'tile';
  if (skill.targetType === 'SHOP_SLOT') return 'slot';
  return null;
}

/**
 * The legal targets of a skill as a list (uids / [row, col] pairs / slot indices), empty for a skill without a target
 * and for one whose snapshot did not list any (the button then stays inert rather than offering a wrong click).
 * @param {any} skill @returns {any[]}
 */
export function skillTargetList(skill) {
  const mode = skillMode(skill);
  if (mode === 'chess') return [...skill.targets.uids];
  if (mode === 'tile') return skill.targets.tiles.map(([r, c]) => [r, c]);
  if (mode === 'slot') return [...skill.targets.slots];
  return [];
}

/** Whether a skill has any legal target right now (a NO_TARGET one always has). @param {any} skill */
export function skillHasTargets(skill) {
  return skillMode(skill) === 'none' || skillTargetList(skill).length > 0;
}

/** A stable key of a target — `u:12`, `t:2:3`, `s:4` — for sets and React keys. @param {any} target */
export function targetKey(target) {
  if (!isObj(target)) return '';
  if (Number.isInteger(target.uid)) return `u:${target.uid}`;
  if (Number.isInteger(target.row) && Number.isInteger(target.col)) return `t:${target.row}:${target.col}`;
  if (Number.isInteger(target.slot)) return `s:${target.slot}`;
  return '';
}

/**
 * Whether `target` is one the server listed for this skill (the click a page may send).
 * @param {any} skill @param {any} target
 */
export function skillTargetValid(skill, target) {
  const mode = skillMode(skill);
  if (!mode) return false;
  if (mode === 'none') return true;
  if (mode === 'chess') return Number.isInteger(target?.uid) && skill.targets.uids.includes(target.uid);
  if (mode === 'tile') return Number.isInteger(target?.row) && Number.isInteger(target?.col)
    && skill.targets.tiles.some(([r, c]) => r === target.row && c === target.col);
  return Number.isInteger(target?.slot) && skill.targets.slots.includes(target.slot);
}

/**
 * The fields g.bandSkill carries for a target — `{}` / `{ uid }` / `{ row, col }` / `{ slot }` — or null when the target
 * is not legal for this skill (nothing is sent then).
 * @param {any} skill @param {any} target
 * @returns {Record<string, number>|null}
 */
export function skillRequestFor(skill, target = null) {
  if (!skill) return null;
  const mode = skillMode(skill);
  if (!mode) return null;
  if (mode === 'none') return {};
  if (!skillTargetValid(skill, target)) return null;
  if (mode === 'chess') return { uid: target.uid };
  if (mode === 'tile') return { row: target.row, col: target.col };
  return { slot: target.slot };
}

/**
 * Whether the 使用 button works, and the Chinese line that says why not. The server's verdict is the rule: `usable` is
 * what the match host computed from the official data (unlock level, uses spent this round / this match, cooldown, funds,
 * special recruit) and `reason` is its own Chinese line, shown as given. This page only adds the two things the server
 * cannot know before the player acts — the phase (a skill is used 开始作战之前) and the own ready flag (a ready player may
 * not use one) — and, for a frame that carries no explicit verdict at all, falls back to reading `cooldownLeft` /
 * `left` / `unlocked` / `cost`.
 * @param {any} skill skillOf(priv)
 * @param {{ phase?: string|null, ready?: boolean, funds?: number|null }} [o]
 * @returns {{ usable: boolean, reason: string }}
 */
export function skillAvailability(skill, { phase = null, ready = false, funds = null } = {}) {
  if (!skill) return { usable: false, reason: '' };
  if (phase && phase !== SKILL_PHASE) return { usable: false, reason: t('只能在休整期使用') };
  if (ready) return { usable: false, reason: t('取消准备后才能使用策略') };
  // `type: 'NONE'` is a data fact (the level in force is a placeholder), stronger than a generic server refusal
  if (skill.pending) return { usable: false, reason: skill.reason || skill.unlockHint || t('尚未解锁') };
  // the server's word decides — including the COOLDOWN skills whose data `availCount` is a cooldown length, not a count
  if (skill.usable === false) return { usable: false, reason: skill.reason || t('当前无法使用该策略') };
  if (skill.usable === true) return { usable: true, reason: '' };
  // no explicit verdict (an older frame): the readings a player can still act on
  if (skill.unlocked === false) return { usable: false, reason: skill.unlockHint || t('尚未解锁') };
  if (skill.cooldownLeft > 0) return { usable: false, reason: t('冷却中（还需 {n} 回合）', { n: skill.cooldownLeft }) };
  if (skill.left === 0) {
    return { usable: false, reason: skill.availType === 'ALL_LIMIT' ? t('本场模拟已用完') : t('本回合已用完') };
  }
  if (skill.cost > 0 && Number.isFinite(funds) && funds < skill.cost) return { usable: false, reason: t('资金不足（需 {cost} 资金）', { cost: skill.cost }) };
  return { usable: true, reason: '' };
}

/**
 * The uses line of the panel: 本回合剩余 N/M 次 · 本场剩余 N 次 · 冷却 N 回合 · 不限次数. A skill with no counter (`DEFAULT`) and
 * one on cooldown (`COOLDOWN`, whose data `availCount` is the cooldown length) say nothing about a remaining count when
 * they are ready — the description already states the rule.
 * @param {any} skill
 */
export function skillUsesText(skill) {
  if (!skill) return '';
  if (skill.cooldownLeft > 0) return t('冷却 {n} 回合', { n: skill.cooldownLeft });
  if (skill.availType === 'COOLDOWN') return '';
  if (skill.availType === 'DEFAULT' || skill.left == null) return t('不限次数');
  const hasMax = Number.isInteger(skill.max) && skill.max > 0;
  if (skill.availType === 'ALL_LIMIT') {
    return hasMax ? t('本场剩余 {left}/{max} 次', { left: skill.left, max: skill.max }) : t('本场剩余 {left} 次', { left: skill.left });
  }
  return hasMax ? t('本回合剩余 {left}/{max} 次', { left: skill.left, max: skill.max }) : t('本回合剩余 {left} 次', { left: skill.left });
}

/** The short badge on the entry button: `×2` / `冷却 1` / '' when the skill has no counter. @param {any} skill */
export function skillBadgeText(skill) {
  if (!skill) return '';
  if (skill.cooldownLeft > 0) return t('冷却 {n}', { n: skill.cooldownLeft });
  if (skill.left == null) return '';
  return t('×{left}', { left: skill.left });
}

/** What the hint bar asks for: the official targetTip when this build knows it, else the line of the target form. */
export function skillTargetHint(skill) {
  const official = skill?.targetTip ? TARGET_TIPS[skill.targetTip] : null;
  if (official) return t(official);
  const mode = skillMode(skill);
  if (mode === 'chess') return t('选择一名我方干员');
  if (mode === 'tile') return t('选择一个可用地块');
  if (mode === 'slot') return t('选择调度中心的一张商品');
  return t('点击「使用」发动该策略');
}

/** The tier line of a skill with several levels (m.private.bandSkill level/levels — the server resolved the upgrade chain). */
export function skillLevelText(skill) {
  if (!skill || !Number.isInteger(skill.level)) return '';
  const levels = Number.isInteger(skill.levels) && skill.levels > 1 ? skill.levels : 0;
  if (skill.level <= 1 && !levels) return '';
  return levels ? t('等级 {level}/{levels}', { level: skill.level, levels }) : t('等级 {level}', { level: skill.level });
}

/** The unlock line of the panel, '' when the skill is unlocked (or the snapshot does not say). @param {any} skill */
export function skillUnlockText(skill) {
  if (!skill || skill.unlocked !== false) return '';
  return skill.unlockHint ? t('解锁条件：{text}', { text: skill.unlockHint }) : t('尚未解锁');
}

// Source textures and timing from autochess_battle_skill_activate in the original battle UI bundle.
const CAST_TEXTURES = '/guicheng-strategy-fx-a2d773f1f7fa/';
const CAST_TRIANGLES = [[-24, -16], [20, -21], [-20, 16], [24, 18]];

function BandSkillCastBurst() {
  const root = useRef(null);
  useEffect(() => {
    if (!root.current || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const [light, ...triangles] = root.current.children;
    const glow = light.animate([
      { opacity: 0, scale: '0.65' }, { opacity: 0.85, scale: '1', offset: 0.16 },
      { opacity: 0, scale: '1.22' },
    ], { duration: 1000, easing: 'ease-out' });
    const sparks = triangles.map((img, index) => {
      const [dx, dy] = CAST_TRIANGLES[index];
      return img.animate([
        { opacity: 0.9, transform: 'translate(-50%, -50%) scale(0.7)' },
        { opacity: 0, transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.25)` },
      ], { duration: 400, delay: index * 35, easing: 'ease-out' });
    });
    return () => [glow, ...sparks].forEach(animation => animation.cancel());
  }, []);
  return html`<span ref=${root} aria-hidden="true" data-testid="band-skill-cast-burst"
      style="position:absolute;inset:0;pointer-events:none;z-index:1;mix-blend-mode:screen">
    <img alt="" src=${CAST_TEXTURES + 'lightsheet.png'}
      style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill;opacity:0" />
    ${CAST_TRIANGLES.map((_, index) => html`<img key=${index} alt="" src=${CAST_TEXTURES + 'triangle.png'}
      style="position:absolute;top:50%;left:50%;width:14px;height:14px;opacity:0" />`)}
  </span>`;
}

/**
 * The entry button the shop bar carries (休整期 only). Renders null without an ACTIVE skill — 第二期 / 第一期's bands have
 * none, so the shop bar keeps its own layout unchanged.
 * @param {{ skill:any, band:any, phase?:string|null, ready?:boolean, funds?:number|null, busy?:boolean, active?:boolean,
 *   onOpen:()=>void }} props
 */
export function BandSkillButton({ skill, band, phase = null, ready = false, funds = null, busy = false, active = false, cast = null, onOpen, onAim, targetAt, targetRect, onCast }) {
  const hasSkill = !!skill && bandHasActiveSkill(band);
  useEffect(() => {
    if (!hasSkill) return;
    for (const file of ['lightsheet.png', 'triangle.png']) new Image().src = CAST_TEXTURES + file;
  }, [hasSkill]);
  const gate = skillAvailability(skill, { phase, ready, funds });
  const gesture = useSkillDrag({ enabled: hasSkill && gate.usable && !busy && !!targetAt,
    onAim, targetAt, targetRect, onCast, onOpen });
  if (!hasSkill) return null;
  const badge = skillBadgeText(skill);
  const name = skill.name || band?.effectName || '';
  const title = gate.usable
    ? t('策略「{name}」· 使用主动技能', { name })
    : t('策略「{name}」：{reason}', { name, reason: gate.reason });
  // the button's accessible name says the uses too (the badge is decorative: a screen reader hears one sentence, the
  // count included, instead of the badge glyph); a skill with no counter keeps the plain sentence
  const uses = skillUsesText(skill);
  const label = !uses
    ? title
    : gate.usable
      ? t('策略「{name}」· 使用主动技能 · {uses}', { name, uses })
      : t('策略「{name}」：{reason} · {uses}', { name, reason: gate.reason, uses });
  return html`<button type="button" class=${cx('toolbtn', 'bskill-entry', !gate.usable && 'is-off', active && 'is-on')}
      data-testid="band-skill-entry" data-skill=${skill.effectId} data-target=${skill.targetType}
      aria-disabled=${gate.usable ? undefined : 'true'} aria-expanded=${active ? 'true' : 'false'} aria-haspopup="dialog"
      aria-label=${label} disabled=${busy} title=${gate.usable ? title + ' · ' + t('点击查看，拖动释放') : title}
      onPointerDown=${gesture.down} onClick=${gesture.click}
      onContextMenu=${e => e.preventDefault()} onDragStart=${e => e.preventDefault()}>
    <${BandIcon} bandId=${band?.bandId || skill.bandId} size="sm" class="bskill-entry__icon" />
    ${cast ? html`<${BandSkillCastBurst} key=${cast.seq} />` : null}
    ${badge ? html`<span class="bskill-entry__uses num" aria-hidden="true">${badge}</span>` : null}
    ${(skill.cost > 0 || skill.effectId === FLAMETAIL_SKILL) ? html`<span class="bskill-entry__cost"><${HexBadge} value=${skill.cost} tone=${gate.usable ? 'gold' : 'dark'} size="sm" /></span>` : null}
  </button>`;
}

/**
 * The detail panel (the lobby-free popup above the shop bar): the band card of 本局信息 (the same .iband block,
 * ui/enemyDrawer.js) with the official skill block on it — name, level, description, cost, uses and unlock line — and
 * the 使用 button (greyed with its reason, the reason line spelled out under it).
 * @param {{ band:any, skill:any, phase?:string|null, ready?:boolean, funds?:number|null, busy?:boolean,
 *   targeting?:boolean, onUse:()=>void, onCancelTarget?:()=>void, onClose:()=>void }} props
 */
export function BandSkillPanel({ band, skill, phase = null, ready = false, funds = null, busy = false, targeting = false, onUse, onCancelTarget = null, onClose }) {
  if (!skill) return null;
  const gate = skillAvailability(skill, { phase, ready, funds });
  const uses = skillUsesText(skill);
  const unlock = skillUnlockText(skill);
  const level = skillLevelText(skill);
  const desc = skill.descRaw || skill.desc;
  const bandText = band?.descRaw || band?.desc || '';
  const liveCost = skill.effectId === FLAMETAIL_SKILL || skill.effectId === 'aceffect_band_71';
  const bandDesc = liveCost ? bandText.replace(/(消耗\s*)[0-9]+/, (_, prefix) => `${prefix}${skill.cost}`) : bandText;
  // the levels of the strategy's skill (bands.json skillChain): the route the detail panel may open — the level in force
  // is marked and the rest say what unlocks them (the numbers themselves are the server's `level` / `levels`)
  const chain = skillChainOf(band);
  const bondName = (id) => data.lookup('bonds', id)?.name || id;
  return html`<section class="bskill-panel" role="dialog" aria-label=${t('策略：{name}', { name: skill.name || band?.name || '' })}
      data-testid="band-skill-panel" data-skill=${skill.effectId}>
    <header class="bskill-panel__top">
      <${MicroLabel} tone="mint">STRATEGY // ${t('我的策略')}</${MicroLabel}>
      <button type="button" class="bskill-panel__close" aria-label=${t('关闭')} title=${t('关闭')} onClick=${onClose}><${Icon} name="close" /></button>
    </header>
    <div class="iband bskill-panel__band">
      <${BandIcon} bandId=${band?.bandId || skill.bandId} size="md" />
      <div>
        <b>${band?.name || ''} <small class="t-lo">${band?.effectName || ''}</small></b>
        <${RichText} text=${bandDesc} class="iband__desc" />
      </div>
    </div>
    <div class="bskill-panel__skill">
      <div class="bskill-panel__head">
        <b class="bskill-panel__name">${skill.name}</b>
        ${level ? html`<span class="bskill-panel__lv num">${level}</span>` : null}
        ${(skill.cost > 0 || liveCost)
          ? html`<span class="bskill-panel__cost" title=${t('消耗 {cost} 资金', { cost: skill.cost })}><${CoinGlyph} class="bskill-panel__coin" /><b class="num">${skill.cost}</b></span>`
          : null}
        ${uses ? html`<span class="bskill-panel__uses">${uses}</span>` : null}
      </div>
      ${desc ? html`<${RichText} text=${desc} class="bskill-panel__desc" />` : null}
      ${skillMode(skill) === 'none' ? null : html`<p class="bskill-panel__hint"><${Icon} name="info" /><span>${skillTargetHint(skill)}</span></p>`}
      ${unlock ? html`<p class="bskill-panel__unlock" role="note"><${Icon} name="info" /><span>${unlock}</span></p>` : null}
      ${skill.specialRecruit ? html`<p class="bskill-panel__note" role="note"><${Icon} name="info" /><span>${t('特殊招募期间不可用')}</span></p>` : null}
      ${Array.isArray(skill.tileMarks) && skill.tileMarks.length
        ? html`<p class="bskill-panel__note" role="note" data-testid="band-skill-mark-note"><${Icon} name="info" /><span>${t(TREASURE_NOTE)}</span></p>`
        : null}
      ${gate.usable ? null : html`<p class="bskill-panel__why" role="status" data-testid="band-skill-why">${gate.reason}</p>`}
      ${chain.length > 1 ? html`<details class="bskill-panel__chain">
        <summary>${t('升级后效果')} <small class="t-lo">${t('共 {n} 级', { n: chain.length })}</small></summary>
        <ol class="bskill-panel__levels">
          ${chain.map((row) => html`<li key=${row.level} class=${row.level === skill.level ? 'is-on' : ''} data-level=${row.level}>
            <b class="num">${t('等级 {level}', { level: row.level })}</b>
            <span class="bskill-panel__chainunlock t-lo">${skillLevelUnlockText(row, bondName)}</span>
            <${RichText} text=${row.descRaw || row.desc} class="bskill-panel__chaindesc" />
          </li>`)}
        </ol>
      </details>` : null}
    </div>
    <footer class="bskill-panel__actions">
      ${targeting
        ? html`<${Button} variant="secondary" size="sm" onClick=${onCancelTarget}>${t('取消选择')}<//>`
        : html`<${Button} variant="primary" size="sm" loading=${busy} disabled=${busy || !gate.usable} title=${gate.usable ? null : gate.reason}
            data-testid="band-skill-use" onClick=${onUse}>${t('使用')}<//>`}
    </footer>
  </section>`;
}

/**
 * The hint bar while a target is being picked (the four gestures): what to tap and how to back out. Its 取消 button is
 * the keyboard-free way out; ESC and the right mouse button do the same (screens/game.js).
 * @param {{ skill:any, onCancel:()=>void }} props
 */
export function BandSkillTargetBar({ skill, onCancel }) {
  if (!skill) return null;
  return html`<div class="bskill-target" role="status" data-testid="band-skill-target">
    <${Icon} name="book" class="bskill-target__icon" />
    <span class="bskill-target__text"><b>${skill.name}</b> · ${skillTargetHint(skill)}</span>
    <span class="bskill-target__esc t-lo">${t('右键或 ESC 取消')}</span>
    <${Button} variant="ghost" size="sm" onClick=${onCancel}>${t('取消')}<//>
  </div>`;
}

/**
 * The funds the use cost, floating up from the shop bar the way the field's damage numbers do (.ff-float,
 * css/screens/game.css) — `seq` restarts the animation: a new use is a new key.
 * @param {{ amount:number, seq:number }} props
 */
export function BandSkillSpendFx({ amount, seq }) {
  if (!(amount > 0) || !seq) return null;
  return html`<span key=${seq} class="ff-float ff-float--heal bskill-spend" aria-hidden="true">-${amount}</span>`;
}

/** The chest icon's URL from the asset manifest, or null (then a plain gold diamond is drawn instead). */
export function treasureIconUrl(m) {
  try { return enemyIconUrl(m, TREASURE_ICON_ENEMY) || null; } catch { return null; }
}

/**
 * A mark's box on screen, in viewport px: `{ x, y, s, size }` — the tile's CENTRE, its edge in px at that depth (it follows
 * the camera's zoom, so the mark scales with the board), and `size = s · MARK_RATIO`. Null while the view cannot place that
 * tile (no geometry yet, the tile off its board).
 * @param {any} view the field view (render/app.js or the DOM fallback)
 * @param {number} row @param {number} col
 * @returns {{ x: number, y: number, s: number, size: number } | null}
 */
export function markBox(view, row, col) {
  if (!Number.isInteger(row) || !Number.isInteger(col)) return null;
  const g = tileScreen(view, row, col);
  if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return null;
  const s = Number.isFinite(g.s) && g.s > 0 ? g.s : 40;
  // a board object takes ~2/3 of its tile; the clamps only guard absurd zooms (a 3 px or 400 px tile)
  return { x: g.x, y: g.y, s, size: Math.max(10, Math.min(140, s * MARK_RATIO)) };
}

/**
 * Where the mark icons go, in viewport px: `{ key, x, y, s, size, kind }` per marked tile the view can still locate.
 * Pure and camera-bound: it describes ONE moment — the component's animation loop (see below) calls `markBox` itself on
 * every frame instead, so a mark never lags the camera.
 * @param {any} view @param {Array<{row:number,col:number,kind?:string}>} marks
 * @returns {{ key: string, x: number, y: number, s: number, size: number, kind: string }[]}
 */
export function tileMarkBoxes(view, marks) {
  const out = [];
  for (const m of Array.isArray(marks) ? marks : []) {
    const b = markBox(view, m?.row, m?.col);
    if (!b) continue;
    out.push({ key: `${m.row},${m.col}`, ...b, kind: m.kind || TREASURE_MARK });
  }
  return out;
}

/** How much of its tile's edge a mark covers (an official board object is about this). */
export const MARK_RATIO = 0.68;

/**
 * The marks a strategy skill left on the board (m.private.bandSkill.tileMarks — 宝藏探机's 模拟宝藏): a small chest
 * standing ON its tile, with a contact shadow and a slow (±2 px, 3 s) breathing motion.
 *
 * The optional local art is a rendered closed pose of the roguelike chest. The CSS chest is used when that art
 * has not been extracted or cannot load.
 *
 * Geometry: the box is `size = tile edge × MARK_RATIO` and its BOTTOM edge sits a tenth of a tile BELOW the tile's centre
 * (`translate(-50%, -100%)`), so the chest stands on the tile instead of being centred in mid-air; the shadow is the
 * lowest sliver of the box.
 *
 * **It follows the camera every frame.** Camera moves (a drag's shop-collapsed zoom, a pan, a zoom, the prep camera's
 * flight) change `tileScreen()` on every frame, and React does not re-render for that — a position computed in render
 * drifts away from its tile until the camera stops. So the render only builds the marks (once per mark set) and an rAF loop
 * reads `markBox()` per frame and writes `left/top/width/height` on the elements directly: no state, no React re-render,
 * and the mark stays on its tile even mid-drag. The loop stops when the marks go away (the component unmounts, the prep
 * ends, the round changes — game.js hands it an empty list) and restarts on a new mark set.
 *
 * An INERT overlay above the tiles and below the HUD (`.bskill-marks`, `pointer-events: none`): the marked tile keeps every
 * tap and drop it had — the mark must never eat a deploy, and a tap on the tile still opens its own terrain card. Nothing
 * is rendered without a mark (第二期 / 第一期, a skill that leaves nothing, a frame whose board is elsewhere).
 * @param {{ view:any, marks:Array<{row:number,col:number,kind?:string}>, icon?:string|null }} props
 */
export function BandSkillTileMarks({ view, marks, icon = null }) {
  const list = (Array.isArray(marks) ? marks : []).filter((m) => m && Number.isInteger(m.row) && Number.isInteger(m.col));
  const els = useRef(new Map());
  const hasTreasure = list.some(mark => mark.kind !== 'fearOnPass');
  const [closed, setClosed] = useState(null);
  useEffect(() => {
    if (!hasTreasure || icon) return undefined;
    let alive = true;
    assets.local().then(() => {
      const url = assets.localUrl(TREASURE_ART_GROUP, 'closed');
      return url ? assets.image(url).then((img) => (img ? url : null)) : null;
    }).then((url) => { if (alive) setClosed(url); }).catch(() => {});
    return () => { alive = false; };
  }, [hasTreasure, icon]);
  const art = icon || closed;
  // a new mark set (a placement, a round change, another skill) restarts the loop; the same set does not
  const sig = list.map((m) => `${m.row},${m.col},${m.kind || TREASURE_MARK}`).join('|');
  useEffect(() => {
    if (!view || !sig || typeof requestAnimationFrame !== 'function') return undefined;
    let raf = 0;
    let alive = true;
    const frame = () => {
      if (!alive) return;
      for (const m of list) {
        const el = els.current.get(`${m.row},${m.col}`);
        if (!el) continue;
        const b = markBox(view, m.row, m.col);
        // the camera has not placed that tile (yet): hide it rather than leave it at a stale spot
        const geo = b ? `${b.x.toFixed(1)},${b.y.toFixed(1)},${b.size.toFixed(1)}` : '';
        if ((el.dataset.geo || '') === geo) continue; // nothing moved: leave the DOM alone
        el.dataset.geo = geo;
        if (!b) { el.style.visibility = 'hidden'; continue; }
        el.style.visibility = 'visible';
        // the whole position is one `transform` (no layout in the loop): the tile's centre, then the element's own
        // bottom-centre anchoring (`translate(-50%, -100%)`) — the chest's base sits 0.1 tile below the centre
        el.style.transform = `translate3d(${b.x.toFixed(1)}px, ${(b.y + b.s * 0.1).toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.style.width = `${b.size.toFixed(1)}px`;
        el.style.height = `${b.size.toFixed(1)}px`;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { alive = false; if (raf) cancelAnimationFrame(raf); };
  }, [view, sig]);
  if (!list.length) return null;
  return html`<div class="bskill-marks" data-testid="band-skill-marks" aria-hidden="true">
    ${list.map((m) => {
      const key = `${m.row},${m.col}`;
      return html`<span key=${key} class=${cx('bskill-mark', `bskill-mark--${m.kind || TREASURE_MARK}`)}
        data-mark=${key} style="visibility:hidden"
        ref=${(el) => { if (el) els.current.set(key, el); else els.current.delete(key); }}>
      ${m.kind === 'fearOnPass' ? html`<span aria-hidden="true"
        style="position:absolute;left:50%;top:100%;width:90%;height:48%;transform:translate(-50%,-50%);background:rgba(152,87,215,.28);border:2px solid #d6a4ff;clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%);"></span>`
        : html`<span class="bskill-mark__shadow" aria-hidden="true"></span>
      ${art
        ? html`<img class="bskill-mark__icon" src=${art} alt="" draggable=${false} />`
        : html`<span class="bskill-mark__chest" aria-hidden="true">
            <i class="bskill-mark__lid"></i><i class="bskill-mark__body"></i><i class="bskill-mark__lock"></i>
          </span>`}`}
    </span>`;
    })}
  </div>`;
}

/** The one line that explains a mark (the skill panel's note — an inert overlay cannot be hovered). */
export const TREASURE_NOTE = N_('模拟宝藏：被敌人触碰即消失；存活到战斗结束 +1 资金');
