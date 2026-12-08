// server/match/bandSkill.js — 策略主动技能 (a strategy's active skill, 第三期 "策略主动技能"). Two method containers:
//
//   PlayerBandSkill  the player's own skill state (PlayerState.prototype) — round counters, cooldown, the strategy's
//                    running cost change, the next-battle marks and the `special recruit` latch. Every field is an
//                    integer derived from the match round and per-player counters: no clock, no timestamp, so a
//                    reconnect or a replay rebuilds the same state.
//   MatchBandSkills  the intent (`g.bandSkill`), the snapshot the interface reads (`m.private.bandSkill`), the target
//                    legality and the 31 strategies' effects (Match.prototype).
//
// The data (cost, availability, targets, unlock chain) lives in `server/sim/content/bands/skill.js` — the only reader of
// `data/bands.json`'s `skill` field; this module never re-derives those rules. What it adds is what needs the board:
// which pieces / tiles / shop slots a skill may target, and what using it does.
//
// Server-authoritative by design: the client renders `m.private.bandSkill` and never computes `usable`, `usesLeft`,
// `cooldownLeft` or `targets` itself (one rule set, no drift). A message a client should not have sent is refused with
// the existing ERR codes — no new codes, no new i18n entries:
//
//   WRONG_PHASE  the wrong phase, `ready`, or a level that is not unlocked yet (detail names the unlock)
//   ALREADY      this round's / this match's uses are spent
//   RATE         the cooldown rounds are not over
//   NO_FUNDS     the funds are short (detail: the effective cost)
//   BAD_TARGET   a piece that is not yours / not a chess, an empty slot, a target kind the skill does not take
//   BAD_TILE     a tile that is not on this player's board
//   SOLD_OUT     a shop slot already bought
//
// PHASE [ASSUMED]: usable in PREP and in the 机变 draft (SP_DRAFT) — the official tutorial only says 「开始作战之前」,
// and the 机变 draft is still before the battle; ROUND_START (income, before the prep opens) is not usable, and neither
// is a player who has already pressed 准备完成 (the same rule as every other prep intent, PlayerState._gate).
//
// The next-battle marks (「下次战斗开始时…」 × 6 strategies, plus the tile marks of 宝藏探机 / 溃心领域) reach the battle
// through PlayerState.battleInput's `skillMarks`: one array per player, entries `{ kind, uid?, row?, col?, … }`.
// Consuming them is the battle content's job (server/sim/content/bands/battle.js, the
// `// --- active skills: owned by band-skill ---` block, owner: bands-fix); this module only produces them. A mark lives
// for one round — `bandSkillOnRoundStart` drops the previous round's.

import { ERR, PHASE } from '../../shared/constants.js';
import { OK, fail } from './match/common.js';
import { inField, legalTiles, tileKey } from './board.js';
import { isGoldenId } from '../sim/content/support/index.js';
import {
  activeSkillOf, hasActiveSkill, skillAvailOf, skillChainOf, skillCostOf, skillUsable, stripRichText,
} from '../sim/content/bands/skill.js';

/** The tier of a chess record, clamped to the official 1..6. */
const tierOfChess = (rec) => Math.max(1, Math.min(6, Math.trunc(Number(rec?.tier) || 1)));

/** A fresh skill state (PlayerState constructor). */
export function newBandSkillState() {
  return {
    roundUsed: -1, // the round the ROUND_RESET uses belong to
    usesRound: 0, // uses in that round
    usesTotal: 0, // uses this match (ALL_LIMIT)
    cooldownUntil: 0, // the round a COOLDOWN skill is ready again
    costDelta: 0, // the strategy's running cost change (焰尾 -2/prep end, 拜松 -1/prep end, 车尔尼 +1/use)
    seq: 0, // use counter (m.bandSkill.seq, the client's ordering key)
    effectId: null, // the level last used (a display detail)
    marks: {}, // uid → { kind, … } for the NEXT battle (one round)
    tiles: [], // [{ row, col, kind }] tile marks for the NEXT battle (one round)
    pending: {}, // latches that outlive a use (an equipment discount, a repayment owed)
  };
}

/** The player's skill state, created on first use (an older snapshot / a test may not have it). */
const stateOf = (ps) => (ps.bandSkill || (ps.bandSkill = newBandSkillState()));

// ---------------------------------------------------------------------------------------------------
// PlayerState side
// ---------------------------------------------------------------------------------------------------

export class PlayerBandSkill {
  /**
   * The state `server/sim/content/bands/skill.js` reads for this player (a plain snapshot — it never writes back).
   * @returns {{ round: number, spent: number, shopLevel: number, usesRound: number, roundUsed: number,
   *   usesTotal: number, cooldownUntil: number, costDelta: number, funds: number }}
   */
  bandSkillSource() {
    return stateOf(this).instruction ?? this.bandId;
  }

  bandSkillState() {
    const s = stateOf(this);
    /** @type {Record<string, number>} the member count of each bond (出航时刻's unlock reads 伊比利亚's) */
    const bondCounts = {};
    for (const [bondId, st] of Object.entries(this.bonds || {})) bondCounts[bondId] = Number(st?.count) || 0;
    return {
      round: Number(this.m?.round) || 0,
      spent: Number(this.stats?.gold) || 0,
      shopLevel: Number(this.shop?.level) || 1,
      usesRound: s.usesRound,
      roundUsed: s.roundUsed,
      usesTotal: s.usesTotal,
      cooldownUntil: s.cooldownUntil,
      costDelta: s.costDelta,
      funds: Number(this.funds) || 0,
      bondCounts,
    };
  }

  /** The level in effect for this player (the unlock chain resolved against its state), else null. */
  activeBandSkill() {
    if (!this.bandId) return null;
    // the ROOM's data set (this match's `gd`), never the process singleton: another official version's strategies have
    // no `skill` record in the default data (2026-11-08: a V3 room got no snapshot at all)
    return activeSkillOf(this.bandSkillSource(), this.bandSkillState(), this.m?.gd ?? this.gd ?? null);
  }

  /** The marks this board's next battle starts with (PlayerState.battleInput `skillMarks`); [] when none. */
  bandSkillMarks() {
    const s = stateOf(this);
    const out = [];
    for (const [uid, mark] of Object.entries(s.marks || {})) out.push({ uid: Number(uid), ...mark });
    for (const t of s.tiles || []) out.push({ ...t });
    return out;
  }

  /**
   * Is a 特殊招募 window open? The official 特殊招募 is the **promotion reward** (晋级奖励: after a merge, pick 1 of 3 free
   * higher-tier operators — `pushRewardOffer('merge')`, docs/PLAYING.md §晋级奖励) or the 教鞭's personal choice; the
   * skills the data marks `unusableAtSpecialRecruit` (the ones that rewrite the 调度中心) wait for it to close.
   *
   * NOT a 特殊招募: the round-1 opening offer and every other effect's offer (`offerChess` sources 'effect' / 'item' /
   * 'choice' / a strategy's own key) — those are 起手资源 / 特质 / 机变 grants. Gating on them greyed every such skill out
   * at the start of a match (the owner's 2026-11-08 browser report: 雅拉「人才锁定」 unusable in round 1). Only the HEAD
   * offer is pickable, so only it counts.
   */
  specialRecruitBlocked() {
    if (this.personalChoice) return true; // 教鞭: the Art's personal choice over bounty cards
    const head = this.offers && this.offers[0];
    return !!head && head.source === 'merge'; // 晋级奖励 (the promotion reward)
  }

  /** One use was accepted: count it (`availType` decides which counter), stamp the level and the ordering key. */
  bandSkillCountUse(entry) {
    const s = stateOf(this);
    const round = Number(this.m?.round) || 0;
    if (entry.availType === 'ROUND_RESET') {
      if (s.roundUsed !== round) { s.roundUsed = round; s.usesRound = 0; }
      s.usesRound++;
    }
    s.usesTotal++;
    s.seq++;
    s.effectId = entry.id;
    if (entry.availType === 'COOLDOWN' && entry.availCount > 0) s.cooldownUntil = round + entry.availCount;
    return s.seq;
  }
}

// ---------------------------------------------------------------------------------------------------
// Match side
// ---------------------------------------------------------------------------------------------------

import { chessPoolFor, independentShopPoolEnabled } from './personalPools.js';

export class MatchBandSkills {
  // ---- state hooks (called from PlayerState / the round) --------------------------------------------

  /** Round start: a new round's ROUND_RESET uses are fresh and the previous round's next-battle marks expire. */
  removeLostTreasures(ps, result) {
    if (!ps || !result?.lostTreasures?.length) return;
    const lost = new Set(result.lostTreasures.map(([r,c]) => `${r},${c}`));
    const s = stateOf(ps);
    s.tiles = s.tiles.filter(t => t.kind !== 'treasure' || !lost.has(`${t.row},${t.col}`));
    ps.invalidateDeployMap();
    ps.dirty();
  }

  bandSkillOnRoundStart(ps) {
    const s = stateOf(ps);
    s.roundUsed = -1;
    s.usesRound = 0;
    s.marks = {};
    s.pending.prepFin = [];
    s.tiles = (s.tiles || []).filter(t => t.kind === 'treasure');
    return s;
  }

  /**
   * Prep end, before the funds are cleared: the strategies whose text says 「每回合休整期结束时指令消耗资金…」 (焰尾 -2,
   * 拜松 -1) and 信仰搅拌机's owed 目标生命值 repayment.
   */
  bandSkillOnPrepEnd(ps) {
    const s = stateOf(ps);
    const effectId = ps.activeBandSkill()?.id;
    if (effectId === 'aceffect_band_62') s.costDelta -= 2; // 焰尾 骑士团长: 每回合休整期结束时消耗资金 -2
    if (effectId === 'aceffect_band_75') s.costDelta -= 1; // 拜松 打包速递: 每回合休整期结束时消耗资金 -1
    const owed = s.pending.repay;
    if (owed && Number.isFinite(owed.lp) && owed.lp > 0) {
      const mate = this.players?.get?.(owed.playerId) ?? null;
      if (mate && mate.alive) {
        mate.lp += owed.lp;
        this.markPrivate(mate);
        this.toast(ps, 'info', `已为${mate.name}回复${owed.lp}点目标生命值`); // i18n-ignore: 策略技能提示
      }
      s.pending.repay = null;
    }
    s.pending.prepFin = [];
    s.pending.equipDiscount = 0;
    return s;
  }

  /** A purchase went through (`g.buy`): 怒潮凛冬's cost drops by 1 for every 乌萨斯 chess bought. */
  bandSkillOnBought(ps, slot) {
    if (slot?.kind !== 'chess' || ps.activeBandSkill()?.id !== 'aceffect_band_71') return;
    if (!ps.gd.chess(slot.id)?.bonds?.includes('ursusShip')) return;
    stateOf(ps).costDelta -= 1;
    ps.dirty?.();
  }

  // ---- the money a shop slot costs (called from PlayerState.priceOf / buy) ---------------------------

  /** The strategy's own price change (内部货源: the next equipment is 1 cheaper, down to 0). */
  bandSkillPriceOf(ps, slot) {
    if (!slot || slot.kind !== 'item') return 0;
    return Number(stateOf(ps).pending.equipDiscount) > 0 ? -1 : 0;
  }

  /** The discount was used up by the purchase that just happened. */
  bandSkillAfterPrice(ps, slot) {
    const s = stateOf(ps);
    if (!slot || slot.kind !== 'item') return;
    if (Number(s.pending.equipDiscount) > 0) { s.pending.equipDiscount = 0; ps.dirty?.(); }
  }

  /** 好多委托！ offers two instructions; 投机骰子 offers three to any strategy during PREP. */
  offerBandInstruction(ps, { sourceItemId = null } = {}) {
    if (!sourceItemId && ps.bandId !== 'band_random') return;
    if (this.phase !== PHASE.PREP || ps.ready) return fail(ERR.WRONG_PHASE);
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (ps.personalChoice) return fail(ERR.BAD_TARGET, 'personal choice pending');
    const count = sourceItemId ? 3 : 2;
    const skillState = ps.bandSkillState();
    const mode = this.mode === 'solo' ? 'SINGLE' : 'MULTI';
    const disabled = new Set([...(this.disabledBonds ?? []), ...(this.gd.modeInactiveBonds ?? [])]);
    // [ASSUMED] The event table identifies BAND_SKILL but does not list its pool or weights.
    const candidates = Object.entries(this.gd.raw.bands ?? {}).flatMap(([id, band]) => {
      if (id === ps.bandSkillSource() || !band.modeTypeList?.includes(mode)) return [];
      if (band.bondIds?.length && band.bondIds.every(bond => disabled.has(bond))) return [];
      const entry = activeSkillOf(id, skillState, this.gd);
      if (entry?.type !== 'ACTIVE' || !BAND_SKILL_EFFECTS[entry.id]) return [];
      return [{ id, name: entry.title, desc: entry.desc, kind: 'tactic' }];
    });
    if (candidates.length < count) return fail(ERR.BAD_TARGET, 'no instruction choices');
    const cards = this.rngMeta.shuffle(candidates).slice(0, count);
    ps.personalChoice = { id: `${this.battlePrefix}.choice.${this.nextUid()}`, round: this.round, kind: 'bandInstruction',
      ...(sourceItemId ? { sourceItemId } : {}), cards };
    ps.dirty();
    return OK;
  }

  replaceBandInstruction(ps, id) {
    const s = stateOf(ps);
    // These counters belong to the old instruction. Keep the monotone effect sequence and existing battle marks.
    Object.assign(s, { instruction: id, roundUsed: -1, usesRound: 0, usesTotal: 0, cooldownUntil: 0, costDelta: 0 });
  }

  // ---- the snapshot the interface reads ------------------------------------------------------------

  /**
   * `m.private.bandSkill` (the client UI): the level in effect, what the interface shows about it, the legal targets and
   * one verdict (`usable` + a Chinese `reason`). Null when the strategy carries no active skill at all, so an older data
   * set's snapshot is unchanged.
   * @param {any} ps
   */
  bandSkillSnapshot(ps) {
    const bandId = ps.bandSkillSource();
    // everything the schedule reads comes from THIS match's version data (`this.gd`), never the process singleton
    if (!bandId || !hasActiveSkill(bandId, this.gd)) return null;
    const st = ps.bandSkillState();
    const entry = activeSkillOf(bandId, st, this.gd);
    if (!entry) return null;
    const { left, cooldownLeft } = skillAvailOf(entry, st);
    let refuse = this._skillPhaseRefusal(ps);
    if (!refuse && entry.specialRecruit && ps.specialRecruitBlocked()) refuse = { code: 'BAD_TARGET', detail: 'special recruit open', reason: '特殊招募进行中，无法使用' }; // i18n-ignore
    if (!refuse) refuse = this._skillStateRefusal(entry, st);
    return {
      // the client's contract (public/js/ui/bandSkill.js skillOf): `type` + `effectId` are what it gates on, `left` /
      // `max` / `unlockHint` / `specialRecruit` are what its panel reads. `skillId` / `usesLeft` / `unlockText` stay as
      // aliases of the first shape of this snapshot, so nothing that read them breaks.
      effectId: entry.id,
      skillId: entry.id,
      type: entry.type,
      bandId,
      active: entry.type === 'ACTIVE',
      level: entry.level,
      levels: skillChainOf(bandId, this.gd).length,
      name: entry.title,
      desc: entry.desc,
      descRaw: entry.desc,
      cost: skillCostOf(entry, st),
      availType: entry.availType,
      left,
      usesLeft: left,
      max: entry.availType === 'DEFAULT' || entry.availType === 'COOLDOWN' ? null : entry.availCount,
      cooldownLeft,
      unlocked: entry.type === 'ACTIVE',
      unlockText: entry.unlockText ? stripRichText(entry.unlockText) : null,
      unlockHint: entry.unlockText ? stripRichText(entry.unlockText) : null,
      specialRecruit: entry.specialRecruit,
      targetType: entry.targetType,
      targetFilter: entry.targetFilter,
      targetFilterType: entry.targetFilter,
      targetTip: entry.targetTip,
      targetScope: entry.targetScope,
      targets: entry.type === 'ACTIVE' ? this.bandSkillTargets(ps, entry) : {},
      // 宝藏探机's tile, for the interface to draw while the prep runs (only this round's, and only the kind the client
      // draws); omitted entirely when there is none, so a strategy without one sends the same frame as before
      ...this._tileMarksField(ps),
      usable: !refuse,
      reason: refuse ? refuse.reason : null,
    };
  }

  /** `{ tileMarks }` for the snapshot — or nothing at all when the player has no marked tile. */
  _tileMarksField(ps) {
    const seen = new Set();
    const tileMarks = [];
    for (const t of stateOf(ps).tiles || []) {
      if (!t || (t.kind !== 'treasure' && t.kind !== 'fearOnPass')) continue;
      const row = Number(t.row), col = Number(t.col);
      if (!Number.isInteger(row) || !Number.isInteger(col)) continue;
      const key = `${row},${col}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tileMarks.push({ row, col, kind: t.kind, ...(Number.isFinite(Number(t.coin)) ? { coin: Number(t.coin) } : {}) });
    }
    return tileMarks.length ? { tileMarks } : {};
  }

  // ---- the intent ----------------------------------------------------------------------------------

  /**
   * `g.bandSkill { uid?, slot?, row?, col? }` — the player's own strategy's active skill.
   * @param {any} ps @param {{ uid?: number, slot?: number, row?: number, col?: number }} msg
   */
  bandSkill(ps, msg = {}) {
    if (!ps.alive) return fail(ERR.ELIMINATED);
    const phaseRefusal = this._skillPhaseRefusal(ps);
    if (phaseRefusal) return fail(ERR.WRONG_PHASE, phaseRefusal.detail);
    const entry = ps.activeBandSkill();
    if (!entry) return fail(ERR.BAD_TARGET, 'no active skill');
    if (entry.type !== 'ACTIVE') return fail(ERR.WRONG_PHASE, 'locked');
    if (entry.specialRecruit && ps.specialRecruitBlocked()) return fail(ERR.BAD_TARGET, 'special recruit open');
    const stateRefusal = this._skillStateRefusal(entry, ps.bandSkillState());
    if (stateRefusal) return fail(stateRefusal.code, stateRefusal.detail);
    const target = this._skillTarget(ps, entry, msg);
    if (target.error) return fail(target.error, target.detail);
    const cost = skillCostOf(entry, ps.bandSkillState());
    if (cost > 0 && !ps.spend(cost)) return fail(ERR.NO_FUNDS, `costs ${cost}`);
    let applied;
    try {
      applied = this._applyBandSkill(ps, entry, target) !== false;
    } catch (e) {
      this.reportError?.('bandSkill', e);
      applied = false;
    }
    // a skill that could do nothing gives the funds back: the use never happened
    if (!applied && cost > 0) ps.addFunds(cost, { reason: 'bandSkill-refund' });
    if (!applied) return fail(ERR.BAD_TARGET, 'nothing to do');
    const seq = ps.bandSkillCountUse(entry);
    this.broadcast({
      t: 'm.bandSkill', playerId: ps.playerId, seq, round: this.round, effectId: entry.id, bandId: ps.bandSkillSource(),
      target: target.repr || null,
    });
    ps.recompute?.();
    ps.dirty?.();
    this.markPublic();
    return OK;
  }

  /** Phase [ASSUMED] (see the header): PREP and the 机变 draft, never while `ready`, never mid-battle. */
  _skillPhaseRefusal(ps) {
    if (this.phase !== PHASE.PREP && this.phase !== PHASE.SP_DRAFT) {
      return { code: 'WRONG_PHASE', detail: 'not in prep', reason: '当前阶段无法使用策略技能' }; // i18n-ignore
    }
    if (ps.ready) return { code: 'WRONG_PHASE', detail: 'ready', reason: '已准备完成，取消准备后可使用' }; // i18n-ignore
    return null;
  }

  /** The skill's own availability (skill.js) with the interface's Chinese reason. */
  _skillStateRefusal(entry, st) {
    const refuse = skillUsable(entry, st);
    if (!refuse) return null;
    const reason = refuse.code === 'ALREADY' ? '本回合的使用次数已用完' // i18n-ignore
      : refuse.code === 'RATE' ? '策略技能冷却中' // i18n-ignore
        : refuse.code === 'NO_FUNDS' ? '资金不足' // i18n-ignore
          : '该策略技能尚未解锁'; // i18n-ignore
    return { ...refuse, reason };
  }

  // ---- targets -------------------------------------------------------------------------------------

  /**
   * The legal targets of a level — for the interface and for the check alike, so what the client highlights is exactly
   * what the server accepts: `{ uids }` (COMMON_CHESS), `{ tiles }` (MAP_TILE), `{ slots }` (SHOP_SLOT), `{}`.
   */
  bandSkillTargets(ps, entry) {
    if (!entry || entry.targetType === 'NO_TARGET') return {};
    if (entry.targetType === 'COMMON_CHESS') {
      const uids = [];
      for (const piece of this._skillChessPieces(ps, entry)) uids.push(piece.uid);
      return { uids };
    }
    if (entry.targetType === 'SHOP_SLOT') {
      const slots = [];
      const wantItem = entry.targetFilter === 'EQUIP';
      const wantChess = !wantItem && (entry.targetFilter === 'CHAR' || !entry.targetFilter);
      (ps.shop?.slots || []).forEach((s, i) => {
        if (!s || s.sold) return;
        if (wantItem && s.kind !== 'item') return;
        if (wantChess && s.kind !== 'chess') return;
        slots.push(i);
      });
      return { slots };
    }
    if (entry.targetType === 'MAP_TILE') return { tiles: this._skillTiles(ps, entry) };
    return {};
  }

  _hasPrepFinGarrison(ps, piece) {
    const gd = ps?.gd || this.gd;
    const rec = piece?.kind === 'chess' ? gd?.chess?.(piece.id) : null;
    return Array.isArray(rec?.garrisonIds) && rec.garrisonIds.some((gid) => gd?.garrison?.(gid)?.eventType === 'SERVER_PREP_FIN');
  }

  /** The chess pieces a skill may name: a board-only skill (its effect lands in the battle) or any owned piece. */
  _skillChessPieces(ps, entry) {
    const out = [];
    const ok = (piece) => piece && piece.kind === 'chess' && (entry.id !== 'aceffect_band_90' || this._hasPrepFinGarrison(ps, piece));
    if (entry.targetScope === 'board') {
      for (const piece of ps.board?.values?.() ?? []) if (ok(piece)) out.push(piece);
      return out;
    }
    for (const piece of ps.allChess?.() ?? []) if (ok(piece)) out.push(piece);
    return out;
  }

  /** Strategy terrain uses the player's current field, including the mirrored Boss half. */
  _skillTiles(ps, entry) {
    const treasure = entry.id === 'aceffect_band_100';
    const fear = ['aceffect_band_107', 'aceffect_band_108', 'aceffect_band_109', 'aceffect_band_110'].includes(entry.id);
    const map = treasure || fear ? this.deployMapFor(ps, undefined, { groundOnly: true }) : ps.deployMap?.();
    if (!map) return [];
    const taken = new Set(fear ? [] : ps.board?.keys());
    if (treasure) for (const unit of this.prepMapChars?.(ps) ?? []) taken.add(tileKey(unit.y, unit.x));
    for (const mark of stateOf(ps).tiles || []) {
      if ((treasure && mark.kind === 'treasure') || (fear && mark.kind === 'fearOnPass')) {
        taken.add(tileKey(mark.row, mark.col));
      }
    }
    return legalTiles(map, 'ranged').filter(([row, col]) => !taken.has(tileKey(row, col)));
  }

  /** Resolve `msg` into the target of `entry`'s kind, or `{ error, detail }`. */
  _skillTarget(ps, entry, msg) {
    const legal = this.bandSkillTargets(ps, entry);
    if (entry.targetType === 'NO_TARGET') return { repr: null };
    if (entry.targetType === 'COMMON_CHESS') {
      const uid = Number(msg?.uid);
      if (!Number.isInteger(uid)) return { error: ERR.BAD_TARGET, detail: 'uid required' };
      if (!(legal.uids || []).includes(uid)) return { error: ERR.BAD_TARGET, detail: 'not your chess' };
      const loc = ps.find(uid);
      if (!loc || loc.piece.kind !== 'chess') return { error: ERR.BAD_TARGET, detail: 'not a chess' };
      return { piece: loc.piece, area: loc.area, repr: { uid } };
    }
    if (entry.targetType === 'SHOP_SLOT') {
      const slot = Number(msg?.slot);
      if (!Number.isInteger(slot)) return { error: ERR.BAD_TARGET, detail: 'slot required' };
      const s = (ps.shop?.slots || [])[slot];
      if (!s) return { error: ERR.BAD_TARGET, detail: 'no such slot' };
      if (s.sold) return { error: ERR.SOLD_OUT };
      if (!(legal.slots || []).includes(slot)) return { error: ERR.BAD_TARGET, detail: 'wrong kind of slot' };
      return { slot, slotState: s, repr: { slot } };
    }
    if (entry.targetType === 'MAP_TILE') {
      const row = Number(msg?.row);
      const col = Number(msg?.col);
      if (!Number.isInteger(row) || !Number.isInteger(col)) return { error: ERR.BAD_TARGET, detail: 'row/col required' };
      if (!inField(row, col)) return { error: ERR.BAD_TILE, detail: 'not on this board' };
      if (!(legal.tiles || []).some(([r, c]) => r === row && c === col)) return { error: ERR.BAD_TILE, detail: 'tile not usable' };
      return { row, col, repr: { row, col } };
    }
    return { error: ERR.BAD_TARGET, detail: 'unknown target type' };
  }

  // ---- helpers the effects use ---------------------------------------------------------------------

  /** Apply the level's effect; false when nothing could be done (the funds are refunded by the caller). */
  _applyBandSkill(ps, entry, target) {
    const fn = BAND_SKILL_EFFECTS[entry.id];
    if (!fn) return false;
    return fn.call(this, ps, entry, target) !== false;
  }

  /** A copy-weighted chess id from the shared pool on the META stream (the same draw in a replay and a resync). */
  skillRollChess(ps, { maxTier = 6, tier = null, bond = null, filter = null } = {}) {
    const f = (id) => {
      if (bond) {
        const c = ps.gd.chess(id);
        if (!c || !Array.isArray(c.bonds) || !c.bonds.includes(bond)) return false;
      }
      return typeof filter === 'function' ? !!filter(id) : true;
    };
    const extra = typeof ps.diyStockEntries === 'function' ? ps.diyStockEntries() : null;
    return chessPoolFor(ps).roll(this.rngMeta, { maxTier, tier: Number.isInteger(tier) ? tier : null, filter: f, extra });
  }

  /** A fresh shop slot for a chess id. */
  skillChessSlot(ps, id) {
    return { kind: 'chess', id, basePrice: ps.gd.chessPrice(id), frozen: false, sold: false };
  }

  /** Write one shop slot (a special refresh / a replacement). */
  skillSetSlot(ps, idx, slot) {
    if (!Array.isArray(ps.shop?.slots) || idx < 0 || idx >= ps.shop.slots.length) return false;
    ps.shop.slots[idx] = slot;
    return true;
  }

  /** Reroll the shop, guaranteeing one chess of `pick()` in its first chess slot (the official 特殊刷新). */
  skillRerollShop(ps, pick) {
    if (ps.gd.shopSlots(ps.shop.level).chess < 1) return false;
    const id = pick();
    if (!id) return false;
    ps.shop.frozen = false;
    ps.rollShop({ keepFrozen: false });
    const idx = ps.shop.slots.findIndex(slot => slot?.kind === 'chess' && !slot.sold);
    this.skillSetSlot(ps, idx < 0 ? 0 : idx, this.skillChessSlot(ps, id));
    return this.skillFinishRefresh(ps);
  }

  /** Count one completed instruction refresh after all shop slots have been filled. */
  skillFinishRefresh(ps) {
    ps.stats.refreshes++;
    ps.round.refreshes++;
    this.dispatch(ps, 'onRefresh', { slots: ps.shop.slots, free: true, price: 0 });
    return true;
  }

  /** A banned recruitment bond still consumes the instruction, including its normal cost changes. */
  skillRecruitFromBond(ps, bond, replaced = null) {
    if (this.disabledBonds?.includes(bond) || this.gd.modeInactiveBonds?.has(bond)) return true;
    const maxTier = replaced ? tierOfChess(ps.gd.chess(replaced.id)) : ps.shop.level;
    if (replaced && !this.skillDestroyPiece(ps, replaced)) return false;
    return !!this.skillGrantChess(ps, this.skillRollChess(ps, { maxTier, bond }));
  }

  /** Grant a chess for free — a strategy's gain is a subscription, never a purchase (`onBuy` does not fire). */
  skillGrantChess(ps, id, opts = {}) {
    return id ? ps.acquireChess(id, { source: 'bandSkill', ...opts }) : null;
  }

  /** Take the chess of a shop slot for free and empty the slot. */
  skillTakeShopSlot(ps, idx) {
    const s = (ps.shop?.slots || [])[idx];
    if (!s || s.sold || s.kind !== 'chess') return null;
    const piece = this.skillGrantChess(ps, s.id);
    if (!piece) return null;
    s.sold = true;
    return piece;
  }

  /** Remove a piece for good (the 突变细胞 / strategy shape: equipment returns to the hand, copies to the pool). */
  skillDestroyPiece(ps, piece) {
    const loc = ps.find(piece.uid);
    if (!loc) return false;
    ps.returnCopies(piece);
    ps._detach(loc);
    ps.removeTokensOf(piece.uid);
    for (const it of piece.items || []) ps.stow(it, { allowTemp: true });
    piece.items = [];
    return true;
  }

  /** The alive player with the lowest 目标生命值 other than `ps` (献身护卫's partner), else null. */
  lowestLpPlayer(ps) {
    let best = null;
    for (const other of this.players?.values?.() ?? []) {
      if (other === ps || !other.alive) continue;
      if (!best || other.lp < best.lp) best = other;
    }
    return best;
  }

  /** The bonds of a piece that are active for this player (条文修正 / 东之极道). */
  activeBondsOfPiece(ps, piece) {
    const bonds = ps.gd.chess(piece.id)?.bonds;
    if (!Array.isArray(bonds)) return [];
    return bonds.filter((b) => ps.bonds?.[b]?.active);
  }

  /** Mark a piece for its next battle (one round long). */
  markPiece(ps, uid, mark) {
    stateOf(ps).marks[String(uid)] = { ...mark };
    return true;
  }

  /** Mark a tile for the next battle (宝藏探机 / 溃心领域). */
  markTile(ps, row, col, mark) {
    if (mark.kind === 'treasure' && stateOf(ps).tiles.some(t => t.kind === 'treasure' && t.row === row && t.col === col)) return false;
    stateOf(ps).tiles.push({ row, col, ...mark });
    if (mark.kind === 'treasure') ps.invalidateDeployMap();
    return true;
  }
}

// ---------------------------------------------------------------------------------------------------
// The 31 strategies (36 ACTIVE levels) — one entry per effectId
// ---------------------------------------------------------------------------------------------------
// Every effect is written from the official skill text (`data/bands.json` `descRaw`); the numbers come from the data
// (skill.js). `[ASSUMED]` marks the ones whose timing or target scope the sources do not settle — see the header of
// skill.js for the COMMON_CHESS scope rule. Plain `function`s (never arrows): `_applyBandSkill` calls them with the
// Match as `this`, so they reach `this.pool` / `this.rngMeta` / the helpers above.

const BAND_SKILL_EFFECTS = {
  // ---- band_shield 桑葚 药枚实验 1/2 级: 下次战斗开始时，每次攻击 20%/35% 概率获得 1 层护盾（最多 1 层） ----------
  aceffect_band_37: function shield1(ps, entry, t) { return BAND_SKILL_EFFECTS.aceffect_band_38.call(this, ps, entry, t, 0.2); },
  aceffect_band_38: function shield2(ps, entry, t, chance = 0.35) { return this.markPiece(ps, t.piece.uid, { kind: 'shieldOnAttack', chance, maxLayers: 1 }); },

  // ---- band_rich 琳琅诗怀雅 最佳品味 1/2 级: 随机获取调度中心内的 1/2 名干员 -------------------------------
  aceffect_band_54: function taste1(ps, entry, t) { return BAND_SKILL_EFFECTS.aceffect_band_55.call(this, ps, entry, t, 1); },
  aceffect_band_55: function taste2(ps, entry, t, count = 2) {
    const idxs = (ps.shop?.slots || []).map((s, i) => (s && !s.sold && s.kind === 'chess' ? i : -1)).filter((i) => i >= 0);
    const rng = this.rngMeta;
    let taken = 0;
    while (taken < count && idxs.length) {
      const idx = idxs.splice(rng.int(idxs.length), 1)[0];
      if (this.skillTakeShopSlot(ps, idx)) taken++;
    }
    return taken > 0;
  },

  // ---- band_kazimier 焰尾 骑士团长: 1 名卡西米尔干员（≤ 调度中心等级） ----------------------------------------
  // 「每回合休整期结束时指令消耗资金-2，使用后指令重置并可再次使用」: the -2 per prep end (bandSkillOnPrepEnd) is undone by a
  // use, like 拜松 / 怒潮凛冬 — without the reset the cost reached 0 after three rounds and stayed free forever (2026-11-17).
  aceffect_band_62: function kazimier(ps) {
    if (!this.skillRecruitFromBond(ps, 'kazimierzShip')) return false;
    stateOf(ps).costDelta = 0;
    return true;
  },

  // ---- band_egir 歌蕾蒂娅 猎人战法: 1 名阿戈尔干员 -------------------------------------------------------------
  aceffect_band_68: function egir(ps) {
    return this.skillRecruitFromBond(ps, 'egirShip');
  },

  // ---- band_lethania 车尔尼 流动乐章: 1 名莱塔尼亚干员，每次使用后费用永久 +1 -----------------------------------
  aceffect_band_70: function lethania(ps) {
    if (!this.skillRecruitFromBond(ps, 'lethaniaShip')) return false;
    stateOf(ps).costDelta += 1;
    return true;
  },

  // ---- band_ursus 怒潮凛冬 无惧风雪: 1 名乌萨斯干员（每买一名乌萨斯 -1，见 bandSkillOnBought） --------------------
  aceffect_band_71: function ursus(ps) {
    if (!this.skillRecruitFromBond(ps, 'ursusShip')) return false;
    stateOf(ps).costDelta = 0;
    return true;
  },

  // ---- band_price 天空盒 内部货源: 下一件购买的装备 -1（最多减至 0） --------------------------------------------
  aceffect_band_73: function price(ps) { stateOf(ps).pending.equipDiscount = 1; return true; },

  // ---- band_support 雅拉 人才锁定: 刷新调度中心，必定含 1 名高一级（≤6）的干员 --------------------------------
  aceffect_band_74: function support(ps) {
    const tier = Math.min(6, ps.shop.level + 1);
    return this.skillRerollShop(ps, () => this.skillRollChess(ps, { tier }));
  },

  // ---- band_closeout 拜松 打包速递: 获得调度中心中的所有干员 ---------------------------------------------------
  aceffect_band_75: function closeout(ps) {
    const idxs = (ps.shop?.slots || []).map((s, i) => (s && !s.sold && s.kind === 'chess' ? i : -1)).filter((i) => i >= 0);
    let taken = 0;
    for (const i of idxs) if (this.skillTakeShopSlot(ps, i)) taken++;
    if (taken > 0) stateOf(ps).costDelta = 0;
    return taken > 0;
  },

  // ---- band_equipment Mechanist 精巧设计: 调度中心出现 1 件新装备（替换一件） -----------------------------------
  aceffect_band_78: function equipment(ps) {
    const slots = ps.shop?.slots || [];
    const itemIdx = slots.map((s, i) => (s && s.kind === 'item' && !s.sold ? i : -1)).filter((i) => i >= 0);
    const idx = itemIdx.length ? itemIdx[0] : Math.max(0, slots.length - 1);
    const pool = independentShopPoolEnabled(this) ? chessPoolFor(ps) : this.pool;
    const id = pool.rollItem(this.rngMeta, ps.shop.level, this.itemPool, null);
    if (!id || !slots[idx]) return false;
    this.skillSetSlot(ps, idx, { kind: 'item', id, basePrice: ps.gd.itemPrice(id), frozen: false, sold: false });
    return true;
  },

  // ---- band_yan 杜遥夜 广交豪杰: 刷新调度中心，优先出 1 名炎干员 -----------------------------------------------
  aceffect_band_79: function yan(ps) {
    if (this.disabledBonds?.includes('yanShip') || this.gd.modeInactiveBonds.has('yanShip')) return false;
    return this.skillRerollShop(ps, () => this.skillRollChess(ps, { maxTier: ps.shop.level, bond: 'yanShip' }));
  },

  // ---- band_fund 小贾斯汀 私募基金: 随机 1-6 资金，冷却回合数 = 获得的资金 ---------------------------------------
  aceffect_band_80: function fund(ps) {
    const gain = 1 + this.rngMeta.int(6);
    ps.addFunds(gain, { reason: 'bandSkill' });
    stateOf(ps).cooldownUntil = (Number(this.round) || 0) + gain;
    return true;
  },

  // ---- band_yan2 望 黑白相易: 移除一名我方干员，获得 1 名不高于其等阶的炎干员 -----------------------------------
  aceffect_band_83: function yan2(ps, entry, t) {
    return this.skillRecruitFromBond(ps, 'yanShip', t.piece);
  },

  // ---- band_iberia 引星棘刺 出航时刻: 调度中心内的干员替换为不高于其等阶的伊比利亚干员 ---------------------------
  aceffect_band_84: function iberiaDirect(ps, entry, t) {
    return HANDLERS.aceffect_band_85(ps, entry, t);
  },
  aceffect_band_85: function iberia(ps, entry, t) {
    const id = this.skillRollChess(ps, { maxTier: tierOfChess(ps.gd.chess(t.slotState.id)), bond: 'iberiaShip' });
    return id ? this.skillSetSlot(ps, t.slot, this.skillChessSlot(ps, id)) : false;
  },

  // ---- band_pudd 布丁 电气化!: 销毁调度中心的一件装备，下次战斗开始时全场空栏干员暂时获得它 -----------------------
  aceffect_band_86: function pudd(ps, entry, t) {
    if (!t.slotState || t.slotState.kind !== 'item') return false;
    const itemId = t.slotState.id;
    // the official text refuses an 装备时销毁 item
    if (ps.gd.item(itemId)?.destroyOnEquip) return false;
    t.slotState.sold = true;
    return this.markPiece(ps, 0, { kind: 'tempEquipAll', itemId, slotCap: ps.gd.equipPerChess });
  },

  // ---- band_limit 坚雷 正直教官: 下场战斗中卫戍能力的叠层上限 + 当前回合数 ---------------------------------------
  aceffect_band_87: function limit(ps, entry, t) {
    return this.markPiece(ps, t.piece.uid, { kind: 'layerCapAdd', add: Number(this.round) || 0 });
  },

  // ---- band_jenga 但书 条文修正: 该干员已激活的所有盟约层数 +9（冷却 3 回合，数据 availCount） ---------------------
  aceffect_band_89: function jenga(ps, entry, t) {
    let added = 0;
    for (const bondId of this.activeBondsOfPiece(ps, t.piece)) {
      if (ps.addLayers(bondId, 9, { reason: 'bandSkill' }) > 0) added++;
    }
    return added > 0;
  },

  // ---- band_prepfin 苏苏洛 强制休整: 该干员的「休整期结束时」类特质本回合额外触发一次 ----------------------------
  aceffect_band_90: function prepfin(ps, entry, t) {
    if (!this._hasPrepFinGarrison(ps, t.piece)) return false;
    const s = stateOf(ps);
    if (!Array.isArray(s.pending.prepFin)) s.pending.prepFin = [];
    s.pending.prepFin.push({ uid: t.piece.uid, piece: t.piece });
    return true;
  },

  // ---- band_breakaway Misery 消解空间: 下场战斗首次受伤时击倒，并召唤整备区最右侧干员 ---------------------------
  aceffect_band_91: function breakaway(ps, entry, t) {
    return this.markPiece(ps, t.piece.uid, { kind: 'knockOnFirstDamage', summonRightmost: true });
  },

  // ---- band_transfer 风丸 纸片替身: 调度中心内的干员变为相同等阶的随机干员 -------------------------------------
  aceffect_band_92: function transfer(ps, entry, t) {
    const id = this.skillRollChess(ps, { tier: tierOfChess(ps.gd.chess(t.slotState.id)) });
    return id ? this.skillSetSlot(ps, t.slot, this.skillChessSlot(ps, id)) : false;
  },

  // ---- band_protect 信仰搅拌机 献身护卫: 目标生命值降到全场最低，获得差额资金（≤10），休整期结束时为对方回血 -------
  aceffect_band_94: function protect(ps) {
    const lowest = this.lowestLpPlayer(ps);
    if (!lowest) return false; // solo / nobody else alive: nothing to give and nothing to owe [ASSUMED]
    const diff = Math.max(0, Math.min(10, ps.lp - lowest.lp));
    if (diff <= 0) return false;
    ps.lp -= diff;
    ps.addFunds(diff, { reason: 'bandSkill' });
    stateOf(ps).pending.repay = { playerId: lowest.playerId, lp: diff };
    return true;
  },

  // ---- band_copy 夕 幻画为真: 获得该干员的复制体，包括精锐状态和携带的装备 ---------------------------------------
  aceffect_band_96: function copy(ps, entry, t) {
    const src = t.piece;
    // an elite piece's id is the elite record's own, so granting the same id keeps the 精锐 state
    const piece = this.skillGrantChess(ps, src.id);
    if (!piece) return false;
    for (const item of src.items || []) ps.acquireItem(item.id, { source: 'bandSkill' });
    return true;
  },

  // ---- band_gain 铃兰 御守之力: 触发该干员的「获得时」类特质 ---------------------------------------------------
  aceffect_band_97: function gain(ps, entry, t) {
    return this.dispatcher.triggerGarrisons(ps, t.piece, 'SERVER_GAIN') > 0;
  },

  // ---- band_upgrade 缪尔赛思 至纯凝结: 立即使该干员晋升为精锐干员 ----------------------------------------------
  aceffect_band_99: function upgrade(ps, entry, t) {
    if (isGoldenId(t.piece.id)) return false; // already elite
    return ps.promote(t.piece);
  },

  // ---- band_treasure 寻宝人 宝藏探机: 地块部署「模拟宝藏」，存活到战斗结束 +1 资金（战斗侧：bands-fix） -----------
  aceffect_band_100: function treasure(ps, entry, t) {
    return this.markTile(ps, t.row, t.col, { kind: 'treasure', coin: 1 });
  },

  // ---- band_survive 百炼嘉维尔 意志鼓舞: 下次战斗开始时立即击倒并复活，额外 2 次复活 ----------------------------
  aceffect_band_101: function survive(ps, entry, t) {
    return this.markPiece(ps, t.piece.uid, { kind: 'reviveOnStart', extraRespawns: 2 });
  },

  // ---- band_evolve 大嘴莫布 全场聚焦: 下次战斗开始时变为精锐，持续至战斗结束 -------------------------------------
  aceffect_band_102: function evolve(ps, entry, t) {
    if (isGoldenId(t.piece.id) || !ps.gd.goldenIdOf?.(t.piece.id)) return false;
    return this.markPiece(ps, t.piece.uid, { kind: 'eliteInBattle' });
  },

  // ---- band_sell 三船光平 东之极道: 出售该干员，为所有已激活盟约叠加等同该干员等阶的层数 -------------------------
  aceffect_band_105: function sell(ps, entry, t) {
    const tier = tierOfChess(ps.gd.chess(t.piece.id));
    const res = ps.sell(t.piece.uid);
    if (res && res.error) return false;
    for (const bondId of Object.keys(ps.bonds || {})) {
      if (ps.bonds[bondId]?.active) ps.addLayers(bondId, tier, { reason: 'bandSkill' });
    }
    return true;
  },

  // ---- band_high 渡桥 专享情报: 特殊刷新，出现的干员优先为已部署在场上的干员 -------------------------------------
  aceffect_band_106: function high(ps) {
    const deployed = new Set();
    for (const piece of ps.board.values()) {
      if (piece.kind !== 'chess') continue;
      const id = ps.gd.baseIdOf(piece.id);
      if (ps.poolOf(id).left(id) > 0) deployed.add(id);
    }
    if (!deployed.size || !ps.gd.shopSlots(ps.shop.level).chess) return false;
    ps.shop.frozen = false;
    ps.rollShop({ preferredChess: deployed });
    return this.skillFinishRefresh(ps);
  },

  // ---- band_dance 妮芙 溃心领域 1-4 级: 地块，战斗开始后首次经过的敌人恐惧 3 秒（战斗侧：bands-fix） --------------
  aceffect_band_107: function dance1(ps, entry, t) { return this.markTile(ps, t.row, t.col, { kind: 'fearOnPass', seconds: 3 }); },
  aceffect_band_108: function dance2(ps, entry, t) { return this.markTile(ps, t.row, t.col, { kind: 'fearOnPass', seconds: 3 }); },
  aceffect_band_109: function dance3(ps, entry, t) { return this.markTile(ps, t.row, t.col, { kind: 'fearOnPass', seconds: 3 }); },
  aceffect_band_110: function dance4(ps, entry, t) { return this.markTile(ps, t.row, t.col, { kind: 'fearOnPass', seconds: 3 }); },

  // ---- band_mess 昆图斯 不稳定要素: 该干员变为更高一阶的随机干员（最高 6 阶） ------------------------------------
  aceffect_band_112: function mess(ps, entry, t) {
    const id = this.skillRollChess(ps, { tier: Math.min(6, tierOfChess(ps.gd.chess(t.piece.id)) + 1) });
    if (!id) return false;
    ps.transformChess(t.piece, id);
    return true;
  },
};

/** The effect table's keys, for the tests (one entry per ACTIVE level of the data). */
export const BAND_SKILL_EFFECT_IDS = Object.freeze(Object.keys(BAND_SKILL_EFFECTS));

/** `skillChainOf` is re-exported for callers that only import this module (the tests). */
export { skillChainOf };
