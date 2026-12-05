import { RANDOM_MODE } from './../../../shared/randomMode.js';
import { freeSlot } from './../board.js';
// server/match/player/round.js — PlayerState methods: the round lifecycle the match calls — startRound (income, pending
// coins, the shop, summon stacks topped up), endPrep, eliminate (every copy back to the pool), recompute (legality,
// out-of-range summons, temp pieces into free hand slots, bonds; onActiveBonds when the set of active bonds changed),
// the bond views — and battleInput (the player's PlayerBattleInput: board units with their loadout, their 补位 mark or
// their 自选 pick, carried 联防 state, the reached layers).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { boardOrder, pieceDir } from '../board.js';
import { computeBonds, bondSnapshot, activatedLayers, bondsWithGains } from '../bondsMeta.js';
import { crisisRoundStart, crisisBonds } from '../crisis.js';

export class PlayerRound {
  startRound(r) {
    this.round = { refreshes: 0, buys: 0, sells: 0, spent: 0, gainedChess: 0, arts: 0 };
    this.pendingLayerGains = null; // settled (or lapsed) at the last SETTLE
    if (r > 1) this.shop.upgradePrice = Math.max(0, this.shop.upgradePrice - 1);
    // 无限火力 开局模组（RANDOM_MODE.opening.modItemsPerRound）：R1 发 5 个、R2/R3 各 2 个（共 9 个）——
    // 随机模式下装备时销毁并给该干员永久模式 buff（生命 ×5 / 技力恢复 -50% 时间 / 复活一次 / 攻击 ×5 /
    // 防御 +30% / 阻挡 +2，见 bonds/core.js installRmMods；效果按干员去重，多模组同干员不叠加）。
    const modPer = RANDOM_MODE.opening && RANDOM_MODE.opening.modItemsPerRound;
    const modN = modPer && typeof modPer === 'object' && Number.isFinite(modPer[r]) ? Math.max(0, Math.floor(modPer[r])) : 0;
    if (this.m.random && !this.rmModGiven && modN > 0) {
      const rounds = Array.isArray(RANDOM_MODE.opening && RANDOM_MODE.opening.modRounds) ? RANDOM_MODE.opening.modRounds : [];
      if (!rounds.length || rounds.includes(r)) {
        if (rounds.length && r === rounds[rounds.length - 1]) this.rmModGiven = true;
        let granted = 0;
        for (let i = 0; i < modN; i++) {
          try { if (this.acquireItem(RANDOM_MODE.opening.modItemId, { source: 'randomMode:mod' })) granted++; } catch { /* full: skipped */ }
        }
        if (granted) this.m.toast(this, 'info', `无限火力：获得 ${granted} 个【无限火力模组】——装备给干员，获得生命×5、攻击×5、技力恢复翻倍、复活一次、防御+30%、阻挡+2`);
      }
    }
    // 随机模式 低阶逆袭 (RANDOM_MODE.lowTier.cellRounds): R3 / R6 各保底发放 1 件【突变细胞】(战斗结束装备者
    // 升 1 阶，最高 6 阶 — the item's own post_battle_transform effect) — once per player per match round, at the
    // round start so the player can equip it this prep. Full hand/temp ⇒ overflow rules of acquireItem apply.
    if (this.m.random && Array.isArray(RANDOM_MODE.lowTier.cellRounds) && RANDOM_MODE.lowTier.cellRounds.includes(r)
      && this.rmCellGiven < RANDOM_MODE.lowTier.cellRounds.indexOf(r) + 1) {
      this.rmCellGiven = RANDOM_MODE.lowTier.cellRounds.indexOf(r) + 1;
      try {
        const p = this.acquireItem('chess_item_5_08_e_a', { source: 'randomMode:cell' });
        if (p) this.m.toast(this, 'info', '随机模式：保底发放【突变细胞】——战斗结束装备者升 1 阶（最高 6 阶）');
      } catch { /* a full board+hand: skipped, the guarantee resumes next cell round */ }
    }
    // onIncome handlers may rewrite ev.income / ev.pending (e.g. 老鲤 withholds R1–R2 income until R3)
    // 随机模式 开局资金 (RANDOM_MODE.shop.startFunds): R1 的收入整段替换为配置值（构造器已把 funds 置 0——
    // 不叠加原版 income[1]，onIncome 的 band 效果照常跑在该值上），R2+ 走原版收入表
    const rmStart = this.m.random && r === 1 && Number.isFinite(RANDOM_MODE.shop.startFunds) ? Math.max(0, Math.trunc(RANDOM_MODE.shop.startFunds)) : null;
    const ev = { round: r, income: rmStart != null ? rmStart : this.gd.income(r), pending: this.pendingFunds };
    this.pendingFunds = 0;
    this.m.dispatch(this, 'onIncome', ev);
    const nonNeg = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
    this.addFunds(nonNeg(ev.income) + nonNeg(ev.pending), { reason: 'income' });
    // temp is NOT wiped here: the last prep's deadline resolved what the player could act on (endPrep); what overflowed
    // after it (battle-result grants, SETTLE merges, returned equipment) is shown and usable in this prep (tempDue).
    // Queued reward offers (a promotion's pick, a strategy's special refresh, an item offer) are kept until picked —
    // they do not lapse at the prep deadline (PRTS 卫戍协议/帮助: the temporary shop leaves its state when one is bought;
    // community report relayed by the maintainer on 2026-10-15) — so an offer left with 稍后 is shown again in this prep
    this.ready = false;
    // summon stacks removed from temp at the last prep deadline come back (PRTS 卫戍协议/帮助 §手牌区); full hand ⇒ temp
    for (const p of [...this.board.values()]) if (p.kind === 'chess') this.grantTokensFor(p);
    this.rollShop({ keepFrozen: true });
    // 随机模式 多人干员互传【信标】(RANDOM_MODE.beacon)：每回合商店/整备区固定刷新 1 件信标（coop 且存活队友
    // ≥2 时；走 acquireItem 常规入栏/暂存规则）。
    if (this.m.random && !this.m.isSolo) {
      const alivePlayers = this.m.alivePlayers();
      if (alivePlayers.length >= 2) {
        try {
          const got = this.acquireItem(RANDOM_MODE.beacon.itemId, { source: 'randomMode:beacon' });
          if (got) this.m.toast(this, 'info', '本回合刷新【信标】：装备后可把 1 名干员传给队友');
        } catch { /* full board+hand: skipped this round */ }
      }
    }
    this.shop.frozen = false;
    for (const s of this.shop.slots) if (s) s.frozen = false;
    // 危机合约 (server/match/crisis.js): the prep's counts, deferred promotion rewards, the round's sealed tiles
    if (this.m.crisis) crisisRoundStart(this, r);
    this.recompute();
    // 常规手牌区出现空位时自动移入 (PRTS 卫戍协议/帮助 §手牌区, GitHub #82): a piece that overflowed into temp while
    // the hand was full migrates back the moment a slot is free — e.g. a round-start item merge freed its pair's
    // slots after the golden overflowed. Runs after every round-start grant/merge, so temp is overflow-only again
    // before the prep (the temp-waits-while-hand-free invariant).
    if (this.m.random) this._absorbTempIntoHand();
  }



  /**
   * Prep deadline (Match.endPrep, after the <休整期结束时> onPrepEnd effects): the temp pieces due at this prep are
   * resolved; what overflowed after Ready or during onPrepEnd stays for the next prep, which `prepsEnded` now names.
   */
  endPrep() {
    this.resolveTemp();
    this.prepsEnded++;
    for (const uid of [...this._tempDue.keys()]) if (!this.temp.some((p) => p && p.uid === uid)) this._tempDue.delete(uid);
    // (queued reward offers stay: they last until picked, startRound — 0.3.0; this includes 随机模式 盲盒 offers, which
    // used to be auto-picked / dropped here: a 盲盒 left unpicked now simply waits for the player like every other offer)
    this.clearUnfrozenShop();
    // 随机模式 剩余金币转攻击力（叙拉古/远见金币爆表的出口）：prep 结束时剩余资金全部转化为随机一名
    // 已部署干员的永久攻击力（1 金币 = 1 ATK；rmGoldAtk[uid] 跨回合累积，战斗时经 spec flags 传入 sim）
    if (this.m.random && this.funds > 0) {
      const board = [...this.board.values()].filter((p) => p && p.kind === 'chess');
      if (board.length) {
        const idx = Math.min(board.length - 1, Math.floor(this.m.rngMeta() * board.length));
        const target = board[idx];
        const gain = Math.floor(this.funds);
        this.rmGoldAtk = this.rmGoldAtk || {};
        this.rmGoldAtk[target.uid] = (this.rmGoldAtk[target.uid] || 0) + gain;
        const name = this.gd.chess(target.id)?.name || target.id;
        this.m.toast(this, 'info', `剩余 ${gain} 金币转化为【${name}】的攻击力 +${gain}（金币不清零回档）`);
      }
    }
    // 随机模式: 结转资金 keeps any held band's perk (both picks count)
    if (!(this.m.random ? this.bandIds.concat(this.bandId ? [this.bandId] : []) : (this.bandId ? [this.bandId] : [])).some((b) => b && this.gd.leftoverKeptBands.includes(b))) this.funds = 0;
    this.ready = true;
    this.dirty();
  }


  // `effects` are kept: a 信标 gift still pending is delivered to the teammate at the next round start (builtin_gift is
  // flagged afterElimination — GitHub #86); nothing else of an eliminated player is dispatched.
  eliminate(round) {
    this.alive = false;
    this.ready = false;
    this.eliminatedRound = round;
    const all = [];
    for (const p of this.board.values()) all.push(p);
    for (const p of this.hand) if (p) all.push(p);
    for (const p of this.temp) if (p) all.push(p);
    for (const p of all) {
      this.returnCopies(p);
      if (p.kind === 'item') this.releaseItemStock(p);
      for (const it of p.items || []) this.releaseItemStock(it);
    }
    this.board.clear();
    this.hand.fill(null);
    this.temp.fill(null);
    this._tempDue.clear();
    this.offers = [];
    this.bounties = [];
    this.personalChoice = null;
    this.shop.slots = [];
    this.funds = 0;
    this.pendingFunds = 0;
    this.recompute();
  }

  recompute() {
    this.deployMap(); // a change of the deploy field (a boss round's prep) marks the legality stale
    if (this._legalityStale) this._evictIllegal();
    this._liftOutOfRange();
    // a free regular hand slot pulls a temp piece in (PRTS 卫戍协议/帮助 §手牌区 "常规手牌区出现空位时自动移入")
    this._fillHandFromTemp();
    // the states the last recompute stored: the change since then is reported once (_reportActiveBonds)
    const before = this.bonds;
    this.bonds = computeBonds(this.gd, this);
    // 危机合约 四方异盟: only the registered core bond reaches its upper tiers (server/match/crisis.js)
    if (this.m.crisis) crisisBonds(this, this.bonds);
    this.dirty();
    this._reportActiveBonds(before, this.bonds);
  }

  /**
   * onActiveBonds (docs/META.md §2.2): the set of active bonds differs between `before` and `after` — every path that
   * changes what the bonds count ends in recompute (a board edit in prep: place, move, swap, withdraw; buys, sells,
   * merges, transformations, temp moves, equipment, effects, an eviction). Bonds that light up pay their owed layer
   * milestones at once (维多利亚's hammers, 远见 / 奇迹's funds — the maintainer's report of 2026-10-15). Each recompute
   * reports the difference to the previous computed state, so a handler's own recompute (a hammer's onGain) reports
   * only what changed after it, and nothing twice. Never for an eliminated player (eliminate clears the board) nor a
   * detached copy (preview.js previewPlayer).
   */
  _reportActiveBonds(before, after) {
    if (!this.alive || typeof this.m.dispatch !== 'function') return;
    if (this.m.players && this.m.players.get(this.playerId) !== this) return;
    const activated = [];
    const deactivated = [];
    for (const id of this.gd.bondIds) {
      const was = !!(before && before[id] && before[id].active);
      const is = !!(after && after[id] && after[id].active);
      if (is && !was) activated.push(id);
      else if (was && !is) deactivated.push(id);
    }
    if (activated.length || deactivated.length) this.m.dispatch(this, 'onActiveBonds', { activated, deactivated });
  }

  activatedLayers() { return activatedLayers(this.bonds); }

  /**
   * The bond states the views show (m.private bonds, m.public players[].bonds): the computed states plus the pending
   * in-battle gains of this round's finished normal battle (bondsMeta.bondsWithGains). The 联防 field fights with them too
   * (battleInput `reached`); no other rule reads them.
   */
  bondsView() { return bondsWithGains(this.bonds, this.pendingLayerGains); }

  /**
   * `reached`: the bonds carry the layers this round's own combat reached (bondsView: the pending in-battle gains, capped
   * like settle()) — the 联防 field (unite.js; PRTS 卫戍协议/帮助 §联防阶段 "将以其阵地当前的状态", [ASSUMED] the current
   * state includes those layers, as the strip shows them). The gains stay pending: settle() adds them once.
   */
  battleInput({ side = 'L', colOffset = 0, carry = null, reached = false } = {}) {
    // a terrain change not yet followed by a recompute (a content hook at the prep end) never fields an illegal board
    this.deployMap();
    if (this._legalityStale) this.recompute();
    const units = [];
    for (const { r, c, piece } of boardOrder(this.board)) {
      if (piece.kind === 'chess') {
        const u = { uid: piece.uid, kind: 'chess', chessId: piece.id, row: r, col: c, dir: pieceDir(piece), items: (piece.items || []).map((i) => i.id) };
        const diy = typeof this.diyPickOf === 'function' ? this.diyPickOf(piece.id) : null;
        if (diy) {
          u.diy = { charId: diy.charId, skillIndex: diy.skillIndex, uniEquipId: diy.uniEquipId };
        } else if (this.fieldsStandIn(piece.id)) {
          u.standIn = true;
        } else {
          // DESIGN §16: the equipped skill / module (elite only) from the loadout (defaults when absent)
          const lo = this.loadoutFor(this.gd.chess(piece.id));
          u.skillIndex = lo.skillIndex;
          u.moduleId = lo.moduleId;
        }
        const rec = this.gd.chess(piece.id);
        const baseId = (rec || {}).baseId || piece.id;
        const skin = this.skins[baseId] || this.skins[piece.id] || (diy ? (this.skins[diy.charId] || this.skins[baseId]) : null);
        if (skin) u.skin = skin;
        // 0.2.2: the potential / 练度 of an operator the player owns (the chess as itself, an owned 自选 pick — the player's
        // 干员调配 settings, 潜能 6 / 精英2 Lv.60 by default and for bots; never a stand-in's nor a prototype pick's)
        const cv = u.standIn ? null : this.cultivationFor(this.gd.chess(piece.id));
        if (cv) { u.potential = cv.potential; u.cultivate = cv.cultivate; }
        // 皮肤 (docs/SKINS.md): the appearance this player wears for the operator the piece fields, carried into the sim
        // so it reaches Unit.skin and the snapshot every client draws from. A 自选 slot's own record has no charId (its
        // appearance is the PICK's operator), so the pick's operator decides the key first.
        const skinId = this.skinFor(this.gd.chess(piece.id), diy ? diy.charId : null);
        if (skinId) u.skin = skinId;
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid);
        units.push(u);
      } else if (piece.kind === 'token') {
        const u = { uid: piece.uid, kind: 'token', tokenId: piece.id, row: r, col: c, dir: pieceDir(piece), ownerUid: piece.ownerUid };
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid); // 联防: { sp } (unite.js)
        units.push(u);
      }
    }
    return {
      playerId: this.playerId,
      seat: this.seat,
      side,
      colOffset,
      units,
      bonds: this.m.crisis ? crisisBonds(this, bondSnapshot(reached ? this.bondsView() : this.bonds), { battle: true }) : bondSnapshot(reached ? this.bondsView() : this.bonds),
      bandId: this.bandId,
      // 随机模式: every held band (the sim installs each of them; a duplicate id = the same band twice)
      bandIds: this.m.random && Array.isArray(this.bandIds) && this.bandIds.length ? this.bandIds.slice() : (this.bandId ? [this.bandId] : []),
      playerEffects: this.effects.filter((e) => e.battle !== false).map((e) => ({
        id: e.id, key: e.key ?? null, source: e.iconKind ?? null, params: e.params ?? null, counter: e.counter ?? null, data: e.data ?? null,
      })),
      deviceOverrides: { ...this.deviceOverrides },
    };
  }

}
