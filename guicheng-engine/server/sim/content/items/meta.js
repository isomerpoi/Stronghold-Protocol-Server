// server/sim/content/items/meta.js — prep side of the items (docs/META.md registry API).
//
// The engine built-ins (server/match/builtinMeta.js) already implement most consume-on-equip items and Arts from the
// concrete item's params; they are reviewed and kept (盟约之币, 骑士储蓄罐, 随身身份牌, 精打细算玩偶, 简易通讯机 (tier ≤
// shop level), 见钱眼开玩偶, 人事部文档 (cap 9), 博士投影 (golden now / normal at the next round start), 拟态物质, 信标,
// 商业包装方案 (count from the concrete record: 8 / golden 7), 突变细胞 (after the battle the carrier is destroyed, its
// equipment — the cell too, which is not consumed (player feedback after 0.1.0) — returns to the hand, then a NORMAL
// random tier+1 operator, max 6, is gained into the hand, not onto the carrier's tile (PR #2)). The Arts' rangeGrid
// (画卷 = placed tile + the tile in front) and the per-round limit are engine rules.
// Overridden / added here (a built-in, when present, is wrapped — never re-implemented):
//   画卷         the copy keeps the target's items; a copied normal item that pairs with an owned one merges and the
//               golden stays in the hand (the built-in equipped the merged golden on the copy, and its live loop over
//               the target's items skipped the item after a merge)
//   紧急调度券   a shop operator leaves its slot only when it was actually granted (built-in cleared the slot first)
//   寻呼模块     the special refresh shows `refresh_cnt` DIFFERENT operators (fewer when the pool has no more)
//   教鞭       trap_create_self_choice {choice_event: hunter_band_1, choiceType PERSONAL_CHOOSE}: a personal choice of
//               one of THREE 战术特训 cards (choices.json cards.bounty payout `perfect`, e.g. 战术特训·飞行I "若各自行动阶段就
//               达成完美作战，获得1资金") whose enemy the mode can field — PRTS 卫戍协议：盟约 下半/PRTS盟约记录 §法术 教鞭
//               "使用后销毁，于3个战术特训的悬赏任务中选择一项", §机变阶段 "※以下悬赏任务仅由法术教鞭生成", and 杜宾 加练！
//               "<教鞭>：使用后为下场战斗添加额外敌人，若自身战斗完美作战可获得资金". onArt → ctx.offerBountyChoice
//               (Match.offerBountyChoice): the three cards go to the owner alone, who confirms one inside the PREP
//               (g.choice with the offer's id); the prep's deadline or an AI seat resolves it (docs/META.md §2.5). Until
//               0.2.2 the engine took one of the three at random (user playtest #6 item 4 review; the built-in drew any
//               tier ≤ II kill bounty, and research 04 §7 [ASSUMED] the band family `enemyeffect_b_*`).
//   “神秘顾客”  the same trap_create_self_choice ("选择一项特殊悬赏任务"; no band grants it in act2, research 04, and PRTS
//               lists no pool): still [ASSUMED simplification] 3 band bounties `enemyeffect_b_*` (research 04 §7 [ASSUMED]:
//               "adds 1 enemy to your next battle, killer gets `coin` funds") whose enemy can appear in the mode, one of them
//               taken at random; the built-in runs when the family is empty.
//   “神秘顾客”  trap_disney_special: when actively destroyed, +count funds and the Art passes to the next alive player
//               (seat order, cyclic)
//   天师古鼎     equip_with_another_gain_coin_when_gain_char: a 【炎】 carrier also holding 炎国短刀 (either quality)
//               gains `count` funds every time the player gains an operator, at most `max` times per round per item
//
// 第三期 (V3_1) — PERIOD3, a second table: the 第三期 build gives the same item ids other official buff keys, so the
// engine built-ins (matched by buff key) no longer bind them and every one of these items refused to equip ("effect not
// available"). Each entry binds the item keys of the loaded data whose normal record carries ITS effectId AND ITS buff —
// with no default-key fallback (unlike OVERRIDES): the default data's records carry the older keys, so nothing binds
// there and every behaviour of the default data and of 一/二期 stays exactly as it was.
//   随身身份牌  use_equip_bond_layer {layer}                   the target's bonds +layer (无需激活)
//   紧急调度券  use_equip_take_shop {count}                    take `count` random chess out of the shop
//   简易通讯机  equip_destory_first_bond_char {count}          `count` random chess of the target's FIRST bond
//   见钱眼开玩偶 use_equip_next_gold {count}                    +count funds at the next round start
//   卫戍推荐信  prep_end_act_bond {count}                       onPrepEnd: the holder's ACTIVE bonds +count
//   定期存折    equip_destory_gain_coin {value, delta}         destroyed on equip: funds = value + delta × rounds held
//   寻呼模块    use_equip_spe_goods_first_bond {option_count}  offer N distinct chess of the FIRST bond (≤ shop level)
//   一次性促销券 use_equip_spe_goods_equip {option_count}       offer N item cards (≤ shop level)
//   信标        equip_tier_recr_gift {refresh_cnt}             destroy carrier + item, offer N same-tier chess, gift next prep
//   拟态物质    use_equip_reward_same_tier {}                  the 3rd copy, else a same-bond one
//   人事部记录  equip_use_main_bond {}                         special refresh: the FIRST bond's operators (≤ shop level)
//   人事部文档  equip_use_deploy {count}                       deploy cap = count
//   投机骰子    equip_destory_skill_pool                     consume once, choose one of three active instructions
//
// Each override is declared in OVERRIDES by its item's effectId, the buff key it reads and its default-data item key
// (wrapEffect; versions M0, docs/META.md §2.1). The default data and the plugin content sets built on it bind the
// default key, as before versions M0. Another official version's build (support isVersionData) gives these ids to
// other items: there an override binds the item keys whose normal record carries its effectId AND its buff (support
// itemIdsWithEffect), so an effectId whose mechanic differs there binds nothing. The registry keys stay
// `item:<item key>`, as builtinMeta and the dispatcher expect.

import { itemKeyOf, itemRecord, itemIdsWithEffect, isVersionData, isCoreBond } from '../support/index.js';
import { metaBonds } from '../support/meta.js';
import { msg, dn } from '../../../../shared/i18n.js';

const int = (v, d = 0) => (Number.isFinite(v) ? Math.trunc(v) : d);

/** Params `{ ...bb, ...bbStr }` of the concrete record's buff with official key `key` (null when absent). */
function buffP(ctx, itemId, key) {
  const rec = itemId ? ctx.gd.item(itemId) : null;
  for (const b of (rec && Array.isArray(rec.buffs) ? rec.buffs : [])) if (b && b.key === key) return { ...(b.bb || {}), ...(b.bbStr || {}) };
  return null;
}

/** 【X】盟约干员 on the prep side: own bonds + 变形同构体 grants, or 调和 (maniShip) members while both bonds are active. */
function pieceIsMember(ctx, piece, bondId) {
  const bonds = metaBonds(ctx, piece);
  if (bonds.includes(bondId)) return true;
  return bonds.includes('maniShip') && isCoreBond(bondId) && ctx.bondActive('maniShip') && ctx.bondActive(bondId);
}

/** Cards drawn before “神秘顾客” takes one at random. */
const OFFER_SIZE = 3;
/** cards.bounty entries matching `test` whose enemy can appear in this mode. */
function bountyCards(ctx, test) {
  const all = ctx.data && ctx.data.choices && ctx.data.choices.cards && Array.isArray(ctx.data.choices.cards.bounty) ? ctx.data.choices.cards.bounty : [];
  const inactive = ctx.gd.inactiveEnemies instanceof Set ? ctx.gd.inactiveEnemies : new Set();
  return all.filter((c) => c && test(c) && ctx.gd.enemy(c.enemyKey) && !inactive.has(c.enemyKey));
}
/** The 战术特训 cards (perfect payout: the chooser's own phase perfect) — what 教鞭 offers. */
const isTraining = (c) => c.payout === 'perfect';
/** The band bounty family `enemyeffect_b_*` — what “神秘顾客” offers [ASSUMED]. */
const isBandBounty = (c) => /^enemyeffect_b_\d+$/.test(String(c.effectId));

function wrap(registry, key, hooks) {
  const base = registry.get(`item:${key}`) || {};
  registry.item(key, { ...base, ...hooks(base) });
}

/**
 * The overrides registerMeta installs, in registration order: the item's effectId, the buff key the override reads
 * and the item's key in the default data. 上半's 寻呼模块 (eff_acarm075) is one special refresh of same-bond operators
 * (use_equip_add_goods_rule_with_refresh_shop), not this pick of one of `refresh_cnt`: on that build `pager` binds nothing.
 */
const OVERRIDES = Object.freeze({
  dispatchTicket: Object.freeze({ effectId: 'eff_acarm115', buff: 'use_equip_reward_random_char_chess_in_shop', key: 'chess_item_2_02_e' }),
  pager: Object.freeze({ effectId: 'eff_acarm075', buff: 'use_equip_reward_special_goods_char_chess', key: 'chess_item_4_01_e' }),
  pointer: Object.freeze({ effectId: 'eff_acchal', buff: 'trap_create_self_choice', key: 'chess_item_6_03_m' }),
  customerBounty: Object.freeze({ effectId: 'eff_acdisney', buff: 'trap_create_self_choice', key: 'chess_item_6_01_m' }),
  scroll: Object.freeze({ effectId: 'eff_accopy', buff: 'trap_copy_front_char', key: 'chess_item_6_02_m' }),
  customerDestroy: Object.freeze({ effectId: 'eff_acdisney', buff: 'trap_disney_special', key: 'chess_item_6_01_m' }),
  cauldron: Object.freeze({ effectId: 'eff_acarm077', buff: 'equip_with_another_gain_coin_when_gain_char', key: 'chess_item_6_03_e' }),
});

const carriesBuff = (id, buff) => (itemRecord(id)?.buffs ?? []).some((b) => b && b.key === buff);

/**
 * The item keys an override binds in the loaded data: its default key, or on another version's build the keys whose
 * normal record carries its effectId and its buff, in data order (none: nothing is bound).
 */
function keysOf(o) {
  if (!isVersionData()) return [o.key];
  return [...new Set(itemIdsWithEffect(o.effectId, { normalOnly: true }).filter((id) => carriesBuff(id, o.buff)).map((id) => itemKeyOf(id)))];
}

/** wrap() on every item key override `o` binds in the loaded data (keysOf). */
function wrapEffect(registry, o, hooks) {
  for (const key of keysOf(o)) wrap(registry, key, hooks);
}

/**
 * The item keys a 第三期 entry binds: the official normal records carrying its effectId AND its buff, in data order —
 * no default-key fallback, so a build whose records use other keys (the default data, 一/二期) binds nothing and keeps
 * whatever the built-ins registered.
 */
function keysOf3(o) {
  return [...new Set(itemIdsWithEffect(o.effectId, { normalOnly: true }).filter((id) => carriesBuff(id, o.buff)).map((id) => itemKeyOf(id)))];
}

/** Counter key of one held 定期存折 (its printed value grows per item piece). */
const savingsKey = (uid) => `savings:${uid}`;

/** Tests: the 第三期 entries with the item keys of the loaded data each binds. */
export function period3Bindings() {
  return Object.entries(PERIOD3).map(([name, o]) => ({ name, effectId: o.effectId, buff: o.buff, keys: keysOf3(o) }));
}

/** 第一盟约 of a piece: its first data bond ("拥有该干员第一盟约的干员"). */
const firstBond = (ctx, uid) => ctx.pieceBonds(uid)[0] ?? null;

/** living teammates of `ctx` (not itself), best first: [{ playerId, score }] of the members of `bonds`. */
function bestBondMate(ctx, bonds) {
  const set = new Set(bonds);
  let best = -1;
  let pick = [];
  for (const t of ctx.teammates()) {
    let score = 0;
    for (const b of set) score += t.bondCount(b);
    if (score > best) { best = score; pick = [t]; } else if (score === best) pick.push(t);
  }
  return ctx.rng.pick(pick) || null;
}

/**
 * The 第三期 (V3_1) entries: the same item ids, other official buff keys (see the header). Each handler reads the buff
 * `p` of the entry; there is no `base` to fall back to because these keys bind nothing outside the 第三期 build.
 */
const PERIOD3 = Object.freeze({
  // 投机骰子: destroy on equip, then replace the current instruction through the owner's private choice.
  instructionDice: Object.freeze({ effectId: 'eff_acarm139', buff: 'equip_destory_skill_pool', hooks: () => ({
    onEquip(ctx, ev) {
      const result = ctx.offerBandInstruction(ev.item.id);
      if (!result.ok) { ev.error = result.error; ev.detail = result.detail; }
    },
  }) }),
  // 随身身份牌 — use_equip_bond_layer {layer}: "装备时销毁，并使携带者所属盟约层数+3（无需激活盟约）"
  bondPlate: Object.freeze({ effectId: 'eff_acarm124', buff: 'use_equip_bond_layer', hooks: () => ({
    onEquip(ctx, ev, get) {
      const p = get(ev.item);
      const n = Math.max(1, int(p.layer, 3));
      for (const b of ctx.pieceBonds(ev.target.uid)) ctx.addLayers(b, n, { requireActive: false, reason: 'item' });
    },
  }) }),
  // 紧急调度券 — use_equip_take_shop {count}: "随机获取当前调度中心内的1名干员（调度中心中对应干员消失）"
  takeShop: Object.freeze({ effectId: 'eff_acarm115', buff: 'use_equip_take_shop', hooks: () => ({
    onEquip(ctx, ev, get) {
      const n = Math.max(1, int(get(ev.item).count, 1));
      const tried = new Set();
      for (let k = 0; k < n; k++) {
        const slots = ctx.shopSlots();
        const idx = slots.map((s, i) => (s && s.kind === 'chess' && !s.sold && !tried.has(i) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) break;
        const i = ctx.rng.pick(idx);
        if (ctx.grantChess(slots[i].id)) ctx.setShopSlot(i, null);
        else { tried.add(i); k--; }
      }
    },
  }) }),
  // 简易通讯机 — equip_destory_first_bond_char {count}: "随机获得1名拥有该干员第一盟约的干员" (≤ shop level [ASSUMED])
  firstBondChar: Object.freeze({ effectId: 'eff_acarm114', buff: 'equip_destory_first_bond_char', hooks: () => ({
    onEquip(ctx, ev, get) {
      const n = Math.max(1, int(get(ev.item).count, 1));
      const bond = firstBond(ctx, ev.target.uid);
      // If the shop cannot offer another 协防干员, a radio on 暴躁铁皮 grants a copy of it.
      const target = ctx.gd.chess(ev.target.id);
      const ironhide = target?.charId === 'char_618_acrbot' ? ctx.gd.baseIdOf(ev.target.id) : null;
      let got = 0;
      for (let k = 0; k < n; k++) {
        const recruit = bond ? ctx.rollChess({ maxTier: ctx.shopLevel(), bond, recruitableOnly: true }) : null;
        const id = recruit ?? ironhide;
        if (id && ctx.grantChess(id, { requirePool: recruit != null })) got++;
      }
      if (!got) ctx.toast(msg('{who}：没有可获得的同盟约干员', { who: dn(ctx.gd.item(ev.item?.id)?.name || '') }), 'warn');
    },
  }) }),
  // 见钱眼开玩偶 — use_equip_next_gold {count}: "下回合额外获得2资金"
  nextGold: Object.freeze({ effectId: 'eff_acarm116', buff: 'use_equip_next_gold', hooks: () => ({
    onEquip(ctx, ev, get) { ctx.addPendingFunds(int(get(ev.item).count, 2)); },
  }) }),
  // 卫戍推荐信 — prep_end_act_bond {count}: "休整期结束时，使携带者所属的已激活盟约层数+1" (an equipped, kept item)
  prepEndBond: Object.freeze({ effectId: 'eff_acarm128', buff: 'prep_end_act_bond', hooks: () => ({
    onPrepEnd(ctx, ev, get) {
      const { item, holder } = ctx.source;
      if (!item || !holder) return;
      const p = get(item);
      const n = Math.max(1, int(p.count, 1));
      for (const b of ctx.pieceBonds(holder.uid)) if (ctx.bondActive(b)) ctx.addLayers(b, n, { requireActive: true, reason: 'item' });
    },
  }) }),
  // 定期存折 — equip_destory_gain_coin {value, n, delta}: "装备时销毁，获得 value 资金（持有时每回合+1）". The value grows
  // while the item is HELD — in the hand, not equipped (savingsTick below counts the rounds) — and is paid out once, when
  // it is equipped, which also destroys it (the record's kind is null, so the equip flow keeps it otherwise).
  // [ASSUMED] `delta` is the growth of the printed value per held round; `n` is its starting step (unused here).
  savings: Object.freeze({ effectId: 'eff_acarm129', buff: 'equip_destory_gain_coin', hooks: () => ({
    onEquip(ctx, ev, get) {
      const it = ev.item;
      const gain = int(get(it).value, 0) + ctx.counter(savingsKey(it.uid));
      if (gain > 0) ctx.addFunds(gain, 'item');
      ctx.destroyPiece(it.uid);
    },
  }) }),
  // 驮兽储蓄罐 — equip_destory_gain_random_coin {min, max}: the built-in pays the random funds; the 第三期 record's kind is
  // null ("装备时销毁"), so the item is destroyed here (the built-in leaves that to the consume-on-equip flow).
  treasurePot: Object.freeze({ effectId: 'eff_acarm157', buff: 'equip_destory_gain_random_coin', hooks: () => ({
    onEquip(ctx, ev, get, base) {
      if (base && typeof base.onEquip === 'function') base.onEquip.call(base, ctx, ev);
      if (ev.error) return;
      ctx.destroyPiece(ev.item.uid);
    },
  }) }),
  // 寻呼模块 — use_equip_spe_goods_first_bond {option_count, select_count}: "在调度中心出现至多3名拥有该干员第一盟约的干员，
  // 免费获取其中1名（不高于当前调度中心等级）"
  pager3: Object.freeze({ effectId: 'eff_acarm075', buff: 'use_equip_spe_goods_first_bond', hooks: () => ({
    onEquip(ctx, ev, get) {
      const p = get(ev.item);
      const n = Math.max(1, int(p.option_count, 3));
      const bond = firstBond(ctx, ev.target.uid);
      const maxTier = ctx.shopLevel();
      const ids = [];
      for (let k = 0; bond && k < n; k++) {
        const id = ctx.rollChess({ maxTier, bond, recruitableOnly: true, filter: (id) => !ids.includes(id) });
        if (!id) break;
        ids.push(id);
      }
      if (ids.length) ctx.offerChess(ids, { source: 'item' });
      else ctx.toast(msg('{who}：没有可获得的同盟约干员', { who: dn(ctx.gd.item(ev.item?.id)?.name || '') }), 'warn');
    },
  }) }),
  // 一次性促销券 — use_equip_spe_goods_equip {option_count, select_count}: "在调度中心出现3件装备，免费获取其中1件（不高于
  // 当前调度中心等级）"
  promoEquip: Object.freeze({ effectId: 'eff_acarm130', buff: 'use_equip_spe_goods_equip', hooks: () => ({
    onEquip(ctx, ev, get) {
      const p = get(ev.item);
      const n = Math.max(1, int(p.option_count, 3));
      const maxTier = ctx.shopLevel();
      const ids = [];
      for (let k = 0; k < n; k++) {
        const id = ctx.rollItem({ maxTier, exclude: ids });
        if (id && !ids.includes(id)) ids.push(id);
      }
      if (ids.length) ctx.offerItems(ids, { tier: maxTier, picks: Math.max(1, int(p.select_count, 1)) });
      else ctx.toast(msg('{who}：没有可获得的装备', { who: dn(ctx.gd.item(ev.item?.id)?.name || '') }), 'warn');
    },
  }) }),
  // 信标 — equip_tier_recr_gift {refresh_cnt, choice_cnt}: "装备时目标干员和本装备销毁，在调度中心出现2名与目标干员同等阶的
  // 干员，免费获取其中1名 / 若在同盟模拟中…下个休整期向相应盟约人数最多的队友发送1个原干员 / 无法装备给自编干员"
  beacon: Object.freeze({ effectId: 'eff_acarm109', buff: 'equip_tier_recr_gift', hooks: () => ({
    onEquip(ctx, ev, get) {
      const target = ctx.piece(ev.target.uid);
      if (!target) return;
      if (ctx.chessRecord(target.id)?.diyFor) { ev.error = 'BAD_TARGET'; ev.detail = 'no DIY operator'; return; }
      const p = get(ev.item);
      const tier = ctx.gd.tierOf(target.id);
      const n = Math.max(1, int(p.refresh_cnt, 2));
      const bonds = ctx.pieceBonds(target.uid);
      const original = target.id;
      ctx.destroyPiece(target.uid);
      const ids = [];
      for (let k = 0; k < n; k++) {
        let id = null;
        for (let t = tier; t >= 1 && !id; t--) id = ctx.rollChess({ tier: t, filter: (x) => !ids.includes(x) });
        if (id) ids.push(id);
      }
      if (ids.length) ctx.offerChess(ids, { source: 'item', tier });
      const to = ctx.chessRecord(original)?.diyFor ? null : bestBondMate(ctx, bonds);
      if (to) ctx.addEffect({ id: `gift:${ev.item.uid}`, key: 'effect:builtin_gift', hidden: true, battle: false, params: { toPlayerId: to.playerId, chessId: original, bonds } });
    },
  }) }),
  // 拟态物质 — use_equip_reward_same_tier {}: "若已拥有至少2名该初始干员，则再获得1名该初始干员；否则随机获得1名同阶干员"
  mimic: Object.freeze({ effectId: 'eff_acarm069', buff: 'use_equip_reward_same_tier', hooks: () => ({
    onEquip(ctx, ev) {
      const base = ctx.gd.baseIdOf(ev.target.id);
      const owned = [...ctx.board(), ...ctx.hand(), ...ctx.temp()].filter((p) => p && p.kind === 'chess' && !p.golden && ctx.gd.baseIdOf(p.id) === base).length;
      if (owned >= 2) {
        if (!ctx.grantChess(base, { requirePool: false })) ctx.toast(msg('{who}：卡池中已没有{name}', { who: dn(ctx.gd.item(ev.item?.id)?.name || ''), name: dn(ctx.gd.chess(base)?.name || '') }), 'warn');
        return;
      }
      const bonds = new Set(ctx.pieceBonds(ev.target.uid));
      const id = ctx.rollChess({ maxTier: 6, ignoreCounts: true, filter: (cid) => (ctx.gd.chess(cid)?.bonds ?? []).some((b) => bonds.has(b)) });
      if (!id || !ctx.grantChess(id, { requirePool: false })) ctx.toast(msg('{who}：没有可获得的同盟约干员', { who: dn(ctx.gd.item(ev.item?.id)?.name || '') }), 'warn');
    },
  }) }),
  // 人事部记录 — equip_use_main_bond {}: "立刻特殊刷新1次调度中心，优先出现拥有该干员第一盟约的干员（不高于当前调度中心
  // 等级）" — every chess slot of the shop is re-rolled inside the bond when the pool has one; a slot with nothing to
  // offer keeps what it shows [ASSUMED]. The record's kind is null ("装备时销毁"), so the item is destroyed here.
  mainBondRefresh: Object.freeze({ effectId: 'eff_acarm142', buff: 'equip_use_main_bond', hooks: () => ({
    onEquip(ctx, ev) {
      const bond = firstBond(ctx, ev.target.uid);
      const maxTier = ctx.shopLevel();
      const slots = ctx.shopSlots();
      for (let i = 0; i < slots.length; i++) {
        if (!slots[i] || slots[i].kind !== 'chess') continue;
        const id = bond ? ctx.rollChess({ maxTier, filter: (x) => (ctx.gd.chess(x)?.bonds ?? []).includes(bond) }) : null;
        if (id) ctx.setShopSlot(i, { kind: 'chess', id });
      }
      ctx.destroyPiece(ev.item.uid);
    },
  }) }),
  // 人事部文档 — equip_use_deploy {count}: "装备时销毁，最大可部署人数变为9"
  deployCap: Object.freeze({ effectId: 'eff_acarm070', buff: 'equip_use_deploy', hooks: () => ({
    onEquip(ctx, ev, get) { ctx.setDeployCapAtLeast(int(get(ev.item).count, 9)); },
  }) }),
});

/**
 * Tests: each override (OVERRIDES, registration order) with the item keys of the loaded data it binds to.
 */
export function itemMetaBindings() {
  return Object.entries(OVERRIDES).map(([name, o]) => ({ name, effectId: o.effectId, buff: o.buff, defaultKey: o.key, keys: keysOf(o) }));
}

/**
 * The hooks of a PERIOD3 entry: every handler gets `get(item)` — the entry's own buff params `{ ...bb, ...bbStr }` of the
 * concrete record ({ } when a record does not carry it, which cannot happen for a bound key) — and `base`, the handler the
 * registry had for this key before (the engine built-in, when the 第三期 record keeps its official buff key).
 */
function p3Hooks(o, base) {
  const out = {};
  for (const [name, fn] of Object.entries(o.hooks())) {
    out[name] = function (ctx, ev) {
      return fn.call(this, ctx, ev, (it) => buffP(ctx, it && it.id, o.buff) || {}, base);
    };
  }
  return out;
}

export function registerMeta(registry) {
  // 紧急调度券 — use_equip_reward_random_char_chess_in_shop {count}
  wrapEffect(registry, OVERRIDES.dispatchTicket, () => ({
    onEquip(ctx, ev) {
      const p = buffP(ctx, ev.item && ev.item.id, 'use_equip_reward_random_char_chess_in_shop') || {};
      const n = Math.max(1, int(p.count, 1));
      const tried = new Set();
      for (let k = 0; k < n; k++) {
        const slots = ctx.shopSlots();
        const idx = slots.map((s, i) => (s && s.kind === 'chess' && !s.sold && !tried.has(i) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) break;
        const i = ctx.rng.pick(idx);
        const got = ctx.grantChess(slots[i].id);
        if (got) ctx.setShopSlot(i, null);
        else { tried.add(i); k--; }
      }
    },
  }));

  // 寻呼模块 — use_equip_reward_special_goods_char_chess {refresh_cnt, choice_cnt}
  wrapEffect(registry, OVERRIDES.pager, () => ({
    onEquip(ctx, ev) {
      const p = buffP(ctx, ev.item && ev.item.id, 'use_equip_reward_special_goods_char_chess') || {};
      const n = Math.max(1, int(p.refresh_cnt, 3));
      const bonds = new Set(ctx.pieceBonds(ev.target.uid));
      const maxTier = ctx.shopLevel();
      const shares = (id) => { const c = ctx.gd.chess(id); return !!(c && Array.isArray(c.bonds) && c.bonds.some((b) => bonds.has(b))); };
      const ids = [];
      for (let k = 0; k < n; k++) {
        // never the same operator twice (user playtest #6 item 19): fewer cards when the pool has no other one
        const id = ctx.rollChess({ maxTier, filter: (x) => shares(x) && !ids.includes(x) });
        if (id) ids.push(id);
      }
      if (ids.length) ctx.offerChess(ids, { source: 'item' });
      // nothing to offer (e.g. 缪尔赛思's 调和 below shop level 6): still destroyed — say why (GitHub #401, builtinMeta toastNothing)
      else ctx.toast(msg('{who}：没有可获得的同盟约干员', { who: dn(ctx.gd.item(ev.item?.id)?.name || '') }), 'warn');
    },
  }));

  // 教鞭 — trap_create_self_choice {choice_event}: the server keeps the offered 战术特训 cards until confirmed.
  wrapEffect(registry, OVERRIDES.pointer, () => ({
    onArt(ctx, ev) {
      const result = ctx.offerBountyChoice(bountyCards(ctx, isTraining), ev.item.id);
      if (!result.ok) { ev.error = result.error; ev.detail = result.detail; }
    },
  }));

  // “神秘顾客” — a random band bounty (enemyeffect_b_*).
  wrapEffect(registry, OVERRIDES.customerBounty, (base) => ({
    onArt(ctx, ev) {
      const cards = bountyCards(ctx, isBandBounty);
      if (!cards.length) { if (typeof base.onArt === 'function') base.onArt.call(base, ctx, ev); return; }
      const offer = ctx.rng.shuffle(cards.slice()).slice(0, OFFER_SIZE);
      const card = ctx.rng.pick(offer);
      if (!card || !ctx.addBounty(card)) { ev.error = 'BAD_TARGET'; ev.detail = 'no bounty available'; }
    },
  }));

  // 画卷 — trap_copy_front_char: copy the operator in range (elite status included) and its equipment. The copied items
  // are gained unequipped, like any gained item — the hand, overflow temp, destroyed with the usual toast when both are
  // full — never put on the copy (PRTS 画卷 备注 "使用后销毁，获得的装备为未装备状态"; until 0.2.2 a copied item that did
  // not merge was equipped onto the copy). A copied normal item that completes a pair with an owned one merges at once,
  // the golden in the hand (research 04 addendum "两个同名道具（无论是否被装备）会自动合并…并自动返回整备区"). A copy that
  // completes a three-copy merge (GitHub #389, PR #390): the promotion returns the copies' equipment to the hand too
  // (PRTS 帮助 "在失去该干员（…合并等）…时自动卸除"), so the elite wears nothing and a copied normal item merges with the
  // returned original.
  wrapEffect(registry, OVERRIDES.scroll, () => ({
    onArt(ctx, ev) {
      const target = (ev.targets || []).find((p) => p && p.kind === 'chess');
      if (!target) { ev.error = 'BAD_TARGET'; ev.detail = 'no operator in range'; return; }
      // snapshot before the gain: a gain that completes a merge consumes the target and empties `target.items`, and an
      // item merge detaches the original's copy from `target.items` while we iterate (the built-in's live loop then
      // skipped the next item)
      const itemIds = (target.items || []).map((it) => it.id);
      const copy = ctx.grantChess(target.id, { requirePool: false, source: 'item:chess_item_6_02_m' });
      if (!copy) { ev.error = 'HAND_FULL'; return; }
      for (const itemId of itemIds) ctx.grantItem(itemId, { source: 'item:chess_item_6_02_m' });
    },
  }));

  // “神秘顾客” — trap_create_self_choice (bounty above) + trap_disney_special {count}
  wrapEffect(registry, OVERRIDES.customerDestroy, () => ({
    onDestroy(ctx, ev) {
      if (!ev || ev.reason !== 'player') return;
      const item = ev.item || ctx.source.piece;
      const p = buffP(ctx, item && item.id, 'trap_disney_special') || {};
      const n = int(p.count, 1);
      if (n > 0) ctx.addFunds(n, 'item');
      const mates = ctx.teammates();
      if (!mates.length || !item) return;
      const seat = Number.isInteger(ctx.seat) ? ctx.seat : 0;
      const dist = (t) => { const s = Number.isInteger(t.seat) ? t.seat : 0; return ((s - seat) % 64 + 64) % 64 || 64; };
      const next = mates.slice().sort((a, b) => dist(a) - dist(b))[0];
      if (next) next.grantItem(item.id, { source: 'item' });
    },
  }));

  // 天师古鼎 — equip_with_another_gain_coin_when_gain_char {count, max} {other_equip, bond}
  wrapEffect(registry, OVERRIDES.cauldron, (base) => ({
    onGain(ctx, ev) {
      if (typeof base.onGain === 'function') base.onGain.call(base, ctx, ev);
      if (!ev || ev.kind !== 'chess' || !ev.piece) return;
      const { piece, holder } = ctx.source;
      if (!piece || !holder) return;
      const p = buffP(ctx, piece.id, 'equip_with_another_gain_coin_when_gain_char');
      if (!p) return;
      const bond = typeof p.bond === 'string' && p.bond ? p.bond : 'yanShip';
      const others = String(p.other_equip || '').split(',').map((s) => itemKeyOf(s.trim())).filter(Boolean);
      const fresh = ctx.piece(holder.uid) || holder;
      const carries = (fresh.items || []).some((it) => it && it.uid !== piece.uid && others.includes(itemKeyOf(it.id)));
      if (!carries || !pieceIsMember(ctx, fresh, bond)) return;
      const k = `cauldron:${piece.uid}:${ctx.round}`;
      if (ctx.counter(k) >= Math.max(0, int(p.max, 3))) return;
      ctx.incCounter(k);
      ctx.addFunds(int(p.count, 2), 'item');
    },
  }));

  // 第三期 (V3_1) — the item ids whose 第三期 build carries another official buff key (PERIOD3; keysOf3 binds nothing
  // outside that build, so the default data and 一/二期 keep the built-ins above untouched)
  for (const o of Object.values(PERIOD3)) for (const key of keysOf3(o)) wrap(registry, key, (base) => p3Hooks(o, base));
  registerSavingsTick(registry);
}

/**
 * 定期存折's printed value grows every round the item is HELD — in the hand or the temp queue. The `item:` hooks only run
 * for EQUIPPED items, so a global handler counts the rounds per item piece and PERIOD3.savings reads it back when the item
 * is equipped (and destroys it). Registers nothing outside the 第三期 build.
 */
function registerSavingsTick(registry) {
  const keys = new Set(keysOf3(PERIOD3.savings));
  if (!keys.size) return;
  registry.global('v3-savings', {
    onRoundStart(ctx) {
      for (const p of [...ctx.hand(), ...ctx.temp()]) {
        if (!p || p.kind !== 'item' || !keys.has(itemKeyOf(p.id))) continue;
        const rec = ctx.gd.item(p.id);
        const buff = (rec && Array.isArray(rec.buffs) ? rec.buffs : []).find((b) => b && b.key === PERIOD3.savings.buff);
        const delta = buff ? int(buff.bb && buff.bb.delta, 1) : 1;
        if (delta > 0) ctx.incCounter(savingsKey(p.uid), delta);
      }
    },
  });
}
