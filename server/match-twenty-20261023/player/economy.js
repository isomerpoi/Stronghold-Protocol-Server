import { chessPoolFor } from '../personalPools.js';
import { RANDOM_MODE } from './../../../shared/randomMode.js';
// server/match/player/economy.js — PlayerState methods: the economy — funds, spending (onSpend), prep-side bond layer
// gains (clamped by layerGainRoom), the shop (onPrice prices, copy-weighted rolls from the shared pool plus the player's
// own 自选 stock — player/diy.js —, freeze) and its intents: g.buy, g.refresh, g.freeze, g.levelUp, g.sell.
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { ERR, PHASE, layerGainRoom } from '../../../shared/constants.js';
import { ruleOption } from '../../../shared/plugins/rules.js';
import { freeSlot } from '../board.js';
import { computeBonds } from '../bondsMeta.js';
import { OK, fail } from './common.js';
import { crisisFunds, crisisLayers, crisisPrice, crisisBuyIssue, crisisBought, crisisRefreshIssue, crisisRefreshed, crisisLevelTax, crisisLevelled, crisisSellIssue, crisisSold } from '../crisis.js';

export class PlayerEconomy {
  addFunds(n, { reason = '' } = {}) {
    if (!Number.isFinite(n) || n === 0) return 0;
    let v = Math.trunc(n);
    // 危机合约 资本冻结: a prep's income other than the round's waits for the next prep (server/match/crisis.js)
    if (this.m.crisis && v > 0) { v = crisisFunds(this, v, reason); if (v === 0) return 0; }
    const before = this.funds;
    this.funds = Math.max(0, this.funds + v);
    if (v > 0) this.stats.fundsGained += v;
    this.dirty();
    return this.funds - before;
  }

  spend(n) {
    const v = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
    if (v > this.funds) return false;
    this.funds -= v;
    this.stats.gold += v;
    this.round.spent += v;
    this.dirty();
    return true;
  }

  /** onSpend, dispatched once a payment's action is complete (buy / refresh / levelUp / reward / effect). */
  _afterSpend(amount, reason) {
    if (!(amount > 0)) return;
    this.m.dispatch(this, 'onSpend', { amount, reason, total: this.stats.gold });
  }

  /**
   * Bond layer gain (prep-side). `requireActive` = "使已激活的【X】层数+N". Returns layers added: at most the room left
   * under BOND_LAYER_CAP (999, shared/constants.js) — a gain at the cap adds 0 and dispatches nothing.
   */
  addLayers(bondId, n, { requireActive = false, reason = '' } = {}) {
    if (!this.gd.bond(bondId) || !Number.isFinite(n) || n <= 0) return 0;
    if (requireActive && !(this.bonds[bondId] && this.bonds[bondId].active)) return 0;
    const rmUncap = !!(this.m.random && RANDOM_MODE.bonds.layerCap === 0);
    // 无限火力 精锐叠层乘区：目标盟约在场（棋盘+整备）的精锐干员数 → n × 1.5^elite（封顶 eliteLayerCap）
    let gain = Math.floor(n);
    // 危机合约 成长迟滞 / 主次协定 / 整备层数限流 (server/match/crisis.js)
    if (this.m.crisis) { gain = crisisLayers(this, bondId, n); if (!(gain > 0)) return 0; }
    if (this.m.random && reason !== 'rm:eliteMul') {
      const mul = Number(RANDOM_MODE.milestones && RANDOM_MODE.milestones.eliteLayerMul) || 0;
      const capTiers = Number(RANDOM_MODE.milestones && RANDOM_MODE.milestones.eliteLayerCap) || 0;
      if (mul > 1 && capTiers > 0) {
        let elites = 0;
        for (const p of [...this.board.values(), ...this.hand.filter(Boolean), ...this.temp.filter(Boolean)]) {
          if (p && p.kind === 'chess' && this.gd.chess(p.id)?.isGolden) elites++;
        }
        if (elites > 0) {
          const k = Math.min(elites, capTiers);
          gain = Math.floor(n * Math.pow(mul, k));
        }
      }
    }
    const before = this.layers[bondId] || 0;
    const add = rmUncap ? Math.max(0, gain) : layerGainRoom(before, gain);
    if (add <= 0) return 0;
    this.layers[bondId] = before + add;
    this.recompute();
    // A live prep gain, not a view delta: reconnects and combat-result backfill must not replay the cue.
    if ([PHASE.ROUND_START, PHASE.SP_DRAFT, PHASE.PREP].includes(this.m.phase)) {
      this.m.sendTo(this.playerId, { t: 'm.layer', playerId: this.playerId, bondId, add });
    }
    this.m.dispatch(this, 'onLayers', { bondId, from: before, to: before + add, reason });
    return add;
  }


  /** Effective price of a shop slot after onPrice modifiers (never negative). */
  priceOf(slot) {
    if (!slot) return 0;
    if (slot.mystery) return Number.isInteger(slot.mysteryPrice) ? Math.max(1, slot.mysteryPrice) : this._mysteryPrice();
    const ev = { slot, kind: slot.kind, id: slot.id, price: slot.basePrice };
    this.m.dispatch(this, 'onPrice', ev, { quiet: true });
    const p = Number(ev.price);
    const out = Number.isFinite(p) ? Math.max(0, Math.round(p)) : slot.basePrice;
    // 危机合约 集中采购税: from the round's 4th operator on
    return this.m.crisis ? crisisPrice(this, slot, out) : out;
  }


  _rollChessSlot() {
    // 随机模式 盲盒 (shared/randomMode.js shop): the slot carries NO chess id — the candidates are drawn only at
    // buy (pick 1 via a reward offer). The flat price is snapshotted here so a FROZEN box keeps the price of the
    // round it was rolled in (freezing locks the deal; an unfrozen box is re-rolled with the current round's price).
    // 阵营盲盒：由 rollShop 统一在本次刷新里指定 1 个（见 _assignFactionBox）。
    if (this.m.random) {
      return { kind: 'chess', id: null, mystery: true, mysteryFaction: null, mysteryPrice: this._mysteryPrice(), frozen: false, sold: false };
    }
    // the slotted 自选 pieces join the draw once the 调度中心 reaches their slot's level (player/diy.js diyRollEntries)
    const id = chessPoolFor(this).roll(this.m.rngShop, { maxTier: this.shop.level, extra: this.diyRollEntries() });
    return id ? { kind: 'chess', id, basePrice: this.gd.chessPrice(id), frozen: false, sold: false } : null;
  }


  _rollItemSlot() {
    // startRound rolls the shop before recompute, so the cached this.bonds can be one round behind.
    // bondBias therefore calls computeBonds at the roll (no rng). The official rule passes null and
    // does not call it, so the shop's rng stays today's two draws.
    let bias = null;
    if (ruleOption(this.m?.rules, 'shopBias') === 'bondBias') {
      const bonds = computeBonds(this.gd, this);
      bias = new Set();
      for (const [id, st] of Object.entries(bonds)) if (st && st.active) bias.add(id);
    }
    // 随机模式: 5/6 阶装备刷新权重提升 300%（rareEquipWeight = 4）
    const rare = this.m.random && Number.isFinite(RANDOM_MODE.shop.rareEquipWeight) && RANDOM_MODE.shop.rareEquipWeight > 1
      ? { rareWeight: RANDOM_MODE.shop.rareEquipWeight } : {};
    const id = chessPoolFor(this).rollItem(this.m.rngShop, this.shop.level, this.m.itemPool, rare, bias);
    return id ? { kind: 'item', id, basePrice: this.gd.itemPrice(id), frozen: false, sold: false } : null;
  }


  /**
   * Reroll the shop. keepFrozen → frozen unsold slots survive (round start); otherwise everything is rerolled
   * (manual refresh). Slot counts follow the current level.
   */
  rollShop({ keepFrozen = false } = {}) {
    if (this._consumeTestShop()) return;
    const { chess: nChess, item: nItem } = this.gd.shopSlots(this.shop.level);
    const old = this.shop.slots;
    const layout = this.shop.layout || { chess: old.length, item: 0 };
    const oldChess = old.slice(0, layout.chess);
    const oldItems = old.slice(layout.chess);
    const keep = (s, kind) => (keepFrozen && s && s.kind === kind && !s.sold && s.frozen ? { ...s } : null);
    // frozen slots keep their position; sold / empty / unfrozen positions are rerolled
    const slots = [];
    for (let i = 0; i < nChess; i++) slots.push(keep(oldChess[i], 'chess') ?? this._rollChessSlot());
    for (let i = 0; i < nItem; i++) slots.push(keep(oldItems[i], 'item') ?? this._rollItemSlot());
    this.shop.slots = slots;
    this.shop.layout = { chess: nChess, item: nItem };
    // 随机模式 阵营盲盒：每次刷新固定 1 个（占用一个盲盒槽位）
    if (this.m.random) this._assignFactionBox(slots, nChess);
    for (const s of slots) if (s) s.frozen = this.shop.frozen;
    this.dirty();
  }

  /**
   * A test match's queued next shop (g.test shop) replaces this roll once and draws no rng. Queued layouts are validated by the command; level upgrades stay blocked until the roll consumes the queue.
   * The defensive fallback handles only corrupted internal state.
   * [ASSUMED] The queue replaces frozen slots too. Absent on a normal match, so this returns false immediately.
   * @returns {boolean} true when the queue was applied
   */
  _consumeTestShop() {
    const queued = this._testShopNext;
    if (this.m.test !== true || !queued) return false;
    this._testShopNext = null;
    const { chess: nChess, item: nItem } = this.gd.shopSlots(this.shop.level);
    const ok = Array.isArray(queued) && queued.length === nChess + nItem && queued.every((s, i) => {
      const kind = i < nChess ? 'chess' : 'item';
      return !!s && s.kind === kind && (kind === 'chess' ? !!this.gd.chess(s.id) : !!this.gd.item(s.id));
    });
    if (!ok) return false;
    const slots = queued.map((s) => ({
      kind: s.kind, id: s.id,
      basePrice: s.kind === 'chess' ? this.gd.chessPrice(s.id) : this.gd.itemPrice(s.id),
      frozen: false, sold: false,
    }));
    this.shop.slots = slots;
    this.shop.layout = { chess: nChess, item: nItem };
    for (const s of slots) if (s) s.frozen = this.shop.frozen;
    this.dirty();
    return true;
  }

  /**
   * The 调度中心's upgrade opens the new level's extra slots at once — EMPTY: no card is drawn into them (a `null` slot).
   * The next roll (a manual refresh or the round start) fills them with the other unfrozen slots; the cards already shown
   * stay where they are (chess slots keep their index, the item slot stays after them). Official: the footage of a 1→2
   * upgrade (bilibili BV1AXwuzdEys 1:39, GitHub #332 / PR #333 by @2321Robin) shows the new slot appear and stay empty, and
   * the texts only name the slots — the tutorial's 休整期 page 「升级后将出现更多的商品栏位」, PRTS 帮助 「增加刷新栏位」 —,
   * never a card that comes with them. 0.2.0 drew a card into each new slot instead (item 19 of the community report of
   * 2026-10-06, 「升级商店获得新的商店位时用新卡补上，而不是空着」, one uncorroborated remark; its follow-on, that the new card
   * follows the freeze toggle, was [ASSUMED]); until then the extra slots waited for the next roll as well.
   */
  _openLevelSlots() {
    const { chess: nChess, item: nItem } = this.gd.shopSlots(this.shop.level);
    const old = this.shop.slots;
    const layout = this.shop.layout || { chess: old.length, item: 0 };
    if (nChess <= layout.chess && nItem <= layout.item) return;
    const chess = old.slice(0, layout.chess);
    const items = old.slice(layout.chess);
    while (chess.length < nChess) chess.push(null); // loop-cap: shopSlots chess max 8
    while (items.length < nItem) items.push(null);
    this.shop.slots = [...chess, ...items];
    this.shop.layout = { chess: chess.length, item: items.length };
  }

  /** Combat start: unfrozen slots are emptied (research 01 A1). */
  clearUnfrozenShop() {
    this.shop.slots = this.shop.slots.map((s) => (s && s.frozen && !s.sold ? s : null));
    this.dirty();
  }

  /**
   * g.buy {slot}. A full regular hand refuses every purchase, also one whose copy would complete a merge at once (PRTS
   * 卫戍协议/帮助 §手牌区 "当常规手牌区全满无空位时，玩家将无法执行使手牌溢出的操作" — "例如招募/购入等通常情况下会增加手牌的
   * 操作"; BWIKI 盟约 "当整备区达到上限后将无法进行涉及到整备区的操作（购买、撤回等）"; GitHub #82: the reporter's first-hand
   * check in the official game, "哪怕是已经有了两个相同干员情况"). Until 0.1.3 such a purchase was let through.
   */
  buy(slotIdx) {
    const g = this._gate(); if (g) return g;
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= this.shop.slots.length) return fail(ERR.BAD_TARGET);
    const slot = this.shop.slots[slotIdx];
    if (!slot) return fail(ERR.BAD_TARGET);
    if (slot.sold) return fail(ERR.SOLD_OUT);
    if (this.m.crisis) { const no = crisisBuyIssue(this, slotIdx); if (no) return no; }
    const price = this.priceOf(slot);
    if (this.funds < price) return fail(ERR.NO_FUNDS);
    const handFull = freeSlot(this.hand) < 0;
    // 随机模式 盲盒: pay the flat price, then a 3-pick-1 offer of freshly drawn candidates (pushRewardOffer stores it
    // in this.offers — server state, so a refresh / reconnect shows the same offer and nothing can redraw it). The
    // hand check uses the candidates: a full hand only refuses when no candidate completes a merge (the pick would
    // have nowhere to go) — the payment is skipped then, so no funds are ever lost to a full hand.
    if (slot.mystery) {
      const faction = typeof slot.mysteryFaction === 'string' ? slot.mysteryFaction : null;
      const list = this._mysteryCandidates(RANDOM_MODE.shop.revealChoices, faction);
      if (!list.length) return fail(ERR.SOLD_OUT, 'empty pool');
      if (handFull && !list.some((id) => this.completesChessMerge(id))) return fail(ERR.HAND_FULL);
      this.spend(price);
      slot.sold = true;
      this.stats.buys++;
      this.round.buys++;
      const factionName = faction ? (this.gd.bond(faction)?.name || faction) : null;
      const offer = this.pushRewardOffer('mystery', { ids: list, label: factionName ? `阵营盲盒·${factionName}` : '盲盒',
        extra: { rerolls: Math.max(0, Math.floor(RANDOM_MODE.shop.rerolls || 0)), mysteryFaction: faction, factionPickIdx: faction ? 0 : null } });
      if (!offer) {
        // unreachable (list non-empty), but never eat the funds if an offer could not be queued
        this.addFunds(price, { reason: 'mystery-refund' });
        return fail(ERR.BAD_TARGET, 'no offer');
      }
      this.m.dispatch(this, 'onBuy', { piece: null, slot, price, kind: 'mystery' });
      this._afterSpend(price, 'buy');
      this.recompute();
      return OK;
    }
    let piece;
    if (slot.kind === 'chess') {
      const rec = this.gd.chess(slot.id);
      // a DIY slot sells only as this player's own 自选 piece (a slotted slot's record carries `diyFor`)
      if (!rec || (rec.isDiy && !rec.diyFor)) return fail(ERR.BAD_TARGET);
      // Already displayed operators stay purchasable after stock runs out (#498; 路标月报#2,
      // BV1eLXXBqEgF 2:50–2:57: nine owned + four shop offers => thirteen owned).
      // acquireChess records every copy, including the deficit; future rolls still exclude empty stock.
      if (handFull) return fail(ERR.HAND_FULL);
      this.spend(price);
      slot.sold = true;
      piece = this.acquireChess(slot.id, { source: 'buy' });
    } else {
      if (!this.gd.item(slot.id)) return fail(ERR.BAD_TARGET);
      // Already displayed equipment stays purchasable after stock runs out (#624, maintainer 2026-10-14).
      // acquireItem records the debt. Future rolls still exclude empty stock. SOLD_OUT is only this slot, already sold.
      if (handFull) return fail(ERR.HAND_FULL);
      this.spend(price);
      slot.sold = true;
      piece = this.acquireItem(slot.id, { source: 'buy', displayed: true });
    }
    this.stats.buys++;
    this.round.buys++;
    if (this.m.crisis) crisisBought(this, slot);
    this.m.dispatch(this, 'onBuy', { piece, slot, price, kind: slot.kind });
    this._afterSpend(price, 'buy');
    this.recompute();
    return OK;
  }



  refresh() {
    const g = this._gate(); if (g) return g;
    if (this.m.crisis) { const no = crisisRefreshIssue(this); if (no) return no; }
    const free = this.shop.freeRefreshes > 0;
    const price = free ? 0 : this.gd.refreshPrice;
    if (!free && this.funds < price) return fail(ERR.NO_FUNDS);
    if (free) this.shop.freeRefreshes--;
    else this.spend(price);
    // A manual refresh cancels the freeze: the new cards are not frozen (official, the owner's play of 2026-10-14;
    // GitHub #584, DESIGN §32.14.7). A refresh that fails (funds, phase) returns above and leaves the freeze on.
    this.shop.frozen = false;
    this.rollShop({ keepFrozen: false });
    this.stats.refreshes++;
    this.round.refreshes++;
    if (this.m.crisis) crisisRefreshed(this);
    this.m.dispatch(this, 'onRefresh', { slots: this.shop.slots, free, price });
    this._afterSpend(price, 'refresh');
    this.dirty();
    return OK;
  }

  freeze() {
    const g = this._gate(); if (g) return g;
    this.shop.frozen = !this.shop.frozen;
    for (const s of this.shop.slots) if (s && !s.sold) s.frozen = this.shop.frozen;
    this.dirty();
    return OK;
  }

  levelUp() {
    if (this.m.test === true && this._testShopNext) return fail(ERR.WRONG_PHASE);
    const g = this._gate(); if (g) return g;
    if (this.shop.level >= this.gd.maxShopLevel) return fail(ERR.MAX_LEVEL);
    // 危机合约 升格管制: each upgrade costs the contract's tax more
    const price = Math.max(0, this.shop.upgradePrice) + (this.m.crisis ? crisisLevelTax(this) : 0);
    if (this.funds < price) return fail(ERR.NO_FUNDS);
    this.spend(price);
    if (this.m.crisis) crisisLevelled(this);
    this.shop.level++;
    this.shop.upgradePrice = this.gd.upgradeBase(this.shop.level) ?? 0;
    this._openLevelSlots();
    this.m.tickerFor('SHOP_LEVEL', [this.name, String(this.shop.level)], { playerId: this.playerId, param: String(this.shop.level) });
    this.m.dispatch(this, 'onLevelUp', { level: this.shop.level, price });
    this._afterSpend(price, 'levelUp');
    this.dirty();
    return OK;
  }

  sell(uid) {
    const g = this._gate(); if (g) return g;
    const loc = this.find(uid);
    if (!loc) return fail(ERR.BAD_TARGET);
    if (loc.piece.kind !== 'chess') return fail(ERR.BAD_TARGET, loc.piece.kind === 'item' ? 'items cannot be sold' : 'tokens cannot be sold');
    if (this.m.crisis) { const no = crisisSellIssue(this); if (no) return no; }
    const piece = loc.piece;
    // Returned equipment can always wait in the overflow queue, even when all fifteen visible slots are occupied.
    this._detach(loc);
    this.removeTokensOf(piece.uid);
    for (const it of piece.items || []) this.stow(it, { allowTemp: true });
    piece.items = [];
    // 随机模式 (无限火力) 无限火力装置返还：卖出带 rm_mod 效果的干员时，按效果计数返还同款装置（整备区满进暂存）。
    // 返还即移除 effect（rm_mod:{uid}）——同一件装置不会返还两次（装置装备时即销毁，effect 是唯一凭证）。
    if (this.m.random && RANDOM_MODE.opening.modItemId) {
      const mods = this.effects.filter((e) => e && e.key === 'effect:rm_mod' && e.params && e.params.uid === piece.uid);
      if (mods.length) {
        for (let k = 0; k < mods.length; k++) {
          try { if (!this.acquireItem(RANDOM_MODE.opening.modItemId, { source: 'randomMode:modRefund' })) break; } catch { break; }
        }
        this.effects = this.effects.filter((e) => !(e && e.key === 'effect:rm_mod' && e.params && e.params.uid === piece.uid));
        this.m.toast(this, 'info', `已返还 ${mods.length} 件【无限火力装置】（卖出带装置加成的干员）`);
      }
    }
    this.returnCopies(piece);
    const ev = { piece, gain: this.gd.sellPrice(piece.id) };
    this.m.dispatch(this, 'onSold', ev);
    const gain = Number.isFinite(ev.gain) ? Math.max(0, Math.trunc(ev.gain)) : 1;
    this.addFunds(gain, { reason: 'sell' });
    this.stats.sells++;
    this.round.sells++;
    if (this.m.crisis) crisisSold(this);
    this.checkItemMerges();
    this.recompute();
    return OK;
  }

  _candidateFactions() {
    if (this._factionCands) return this._factionCands;
    const raw = (this.gd.raw && this.gd.raw.chess) || {};
    const inactive = this.gd.modeInactiveBonds instanceof Set ? this.gd.modeInactiveBonds : new Set();
    const set = new Set();
    for (const id of Object.keys(raw)) {
      const c = raw[id];
      if (!c || c.isGolden || c.visible === false || c.isHidden) continue;
      for (const b of (Array.isArray(c.bonds) ? c.bonds : [])) {
        if (inactive.has(b) || set.has(b)) continue;
        const rec = this.gd.bond(b);
        if (rec && rec.isCore) set.add(b);
      }
    }
    this._factionCands = [...set];
    return this._factionCands;
  }

  _factionCounts() {
    const count = new Map();
    const distinct = new Set();
    const base = (id) => (typeof this.gd.baseIdOf === 'function' ? this.gd.baseIdOf(id) : id);
    for (const p of this.board.values()) if (p && p.kind === 'chess') distinct.add(base(p.id));
    for (const p of this.hand) if (p && p.kind === 'chess') distinct.add(base(p.id));
    for (const p of this.temp) if (p && p.kind === 'chess') distinct.add(base(p.id));
    for (const bid of distinct) {
      const rec = this.gd.chess(bid);
      if (!rec || !Array.isArray(rec.bonds)) continue;
      for (const b of rec.bonds) count.set(b, (count.get(b) || 0) + 1);
    }
    return count;
  }

  _mainFactionOf(counts, cands) {
    let main = null, bestN = 0, bestL = -1;
    for (const f of cands) {
      const n = counts.get(f) || 0;
      if (n <= 0) continue;
      const l = (this.layers && this.layers[f]) || 0;
      if (n > bestN || (n === bestN && l > bestL)) { bestN = n; bestL = l; main = f; }
    }
    return main;
  }

  _weightedFaction(cands, counts) {
    const cfg = RANDOM_MODE.shop.factionBox || {};
    const weightK = Number.isFinite(cfg.weightK) ? cfg.weightK : 5;
    const maxShare = Number.isFinite(cfg.maxShare) ? cfg.maxShare : 0.5;
    const w = cands.map((f) => 1 + weightK * Math.min(counts.get(f) || 0, 6) / 6);
    const wsum = w.reduce((s, x) => s + x, 0);
    let p = wsum > 0 ? w.map((x) => x / wsum) : w.map(() => 1 / w.length);
    if (cands.length >= 3) {
      for (let i = 0; i < 5; i++) {
        const over = p.map((x) => Math.max(0, x - maxShare));
        const excess = over.reduce((s, x) => s + x, 0);
        if (excess < 1e-9) break;
        const free = p.map((x, j) => (x < maxShare ? w[j] : 0));
        const fs = free.reduce((s, x) => s + x, 0);
        p = p.map((x, j) => Math.min(x, maxShare) + (fs > 0 ? excess * free[j] / fs : 0));
      }
    }
    const r = this.m.rngShop();
    let acc = 0;
    for (let i = 0; i < p.length; i++) { acc += p[i]; if (r < acc) return cands[i]; }
    return cands[cands.length - 1];
  }

  _factionBoxFaction(frozenFaction = null) {
    const cands = this._candidateFactions();
    if (!cands.length) return null;
    const counts = this._factionCounts();
    const main = this._mainFactionOf(counts, cands);
    const st = this._factionPity || (this._factionPity = { main: null, miss: 0 });
    if (st.main !== main) { st.main = main; st.miss = 0; }
    const cfg = RANDOM_MODE.shop.factionBox || {};
    const pity = Number.isFinite(cfg.pity) ? cfg.pity : 4;
    let pick;
    if (frozenFaction != null) pick = frozenFaction;
    else if (main && st.miss >= pity - 1) pick = main;   // 第 pity 次必出主阵营
    else pick = this._weightedFaction(cands, counts);
    if (main) { if (pick === main) st.miss = 0; else st.miss++; }
    return pick;
  }

  _assignFactionBox(slots, nChess) {
    const idxs = [];
    for (let i = 0; i < nChess; i++) if (slots[i] && slots[i].mystery && !slots[i].sold) idxs.push(i);
    if (!idxs.length) return;
    const frozenIdx = idxs.find((i) => typeof slots[i].mysteryFaction === 'string' && slots[i].mysteryFaction);
    if (frozenIdx != null) { this._factionBoxFaction(slots[frozenIdx].mysteryFaction); return; }
    const faction = this._factionBoxFaction();
    if (!faction) return;
    const applyTo = idxs.filter((i) => !slots[i].frozen);
    const pool = applyTo.length ? applyTo : idxs;
    slots[pool[Math.floor(this.m.rngShop() * pool.length)]].mysteryFaction = faction;
  }
}
