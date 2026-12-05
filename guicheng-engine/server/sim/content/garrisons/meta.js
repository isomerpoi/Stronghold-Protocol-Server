// server/sim/content/garrisons/meta.js — prep-side ("SERVER_*") 特质 (docs/META.md §2.3).
//
// One registry handler per effectKey (`garrison:<effectKey>`); the dispatcher calls it on the garrison's eventType hook
// with ctx.source = { piece, garrisonId, garrison, bb, bbStr, where }. Numbers come from the garrison's own bb / bbStr
// (normal `_a` and elite `_b` records). Layer wording: "（无需激活盟约）" → requireActive false; "已激活" / "激活且" →
// requireActive true. The dispatcher already repeats onGain garrisons ×2 / ×3 under 投资人 and skips hand pieces for
// conditionkey character_target_inboard.
//
// Re-triggers (铃兰 SERVER_TRIGGER_*, 瑰盐, 塞雷娅 / 白面鸮 "特质与其相同") go through the engine's
// ctx.triggerGarrisons (same handlers, 投资人 repeat, per-handler isolation, shared depth cap).
// triggerGainEffects(ctx, piece) is exported for 铃兰-style effects of other modules (bands.js 铃兰 御守之力).
//
// Decisions (documented, see research 02 §4 / 03 §5.5):
//   * "同一行有3名干员" / "同一行每有1名干员" count the trait's owner (board chess of that row, self included).
//   * POSITION "使自身及身后/身前一格干员的已激活盟约分别各层数+N": per target operator (a shared bond gets +N twice).
//   * 瑰盐 "优先…更靠上的和更靠右的": highest row first (DESIGN §3: row 0 is the bottom), then highest column.
//   * 购买价格为N (SERVER_CHESS_PRICE): bb.price is a discount off the tier price — 至简 (Ⅲ, 3) has 2 → 1, 红豆 (Ⅰ, 2)
//     has 1 → 1, exactly the N both official texts give (user playtest #5: 至简 costs 1). The dispatcher runs it before
//     every other onPrice modifier, so 远见's discount (to 0 at 150 layers since 0.1.3) and strategy caps act on the
//     lowered price.
//   * [ASSUMED] 余 SERVER_MOST_BOND: ties between most-member bonds are shuffled; the chess is a copy-weighted pool roll
//     of any tier (the text gives no tier cap); a bond without an available chess falls through to the next tied one.
//     第三期 伊桑 caps the reward at the current shop level and excludes the trait holder itself.
//   * [ASSUMED] 松果: the "免费特殊招募" is a free pick-one offer of `rewardOffer.count` (3) chess of the pool's tier.
//   * 拉普兰德 SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT "若为本回合首次主动刷新": per copy — the first manual refresh this
//     operator witnesses in the round (players' report after 0.1.0); an elite merged this round is a new 拉普兰德 and
//     fires +8 on its own first one (GitHub #169, the owner's decision of 2026-10-06); [ASSUMED] a copy bought after
//     selling one this round is a new copy (fires on its own first refresh).
//     "本回合每刷新过1次" (SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER, 阿罗玛 / 安洁莉娜 / 售出时)
//     fires on another event and reads the player's refreshes of the round (roundStats), like 本回合每获得过 / 每花费.

import { metaBonds, frontPiece, behindPiece, distinctTiers } from '../support/meta.js';

const ids = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : d);

/** "（无需激活盟约）" → false; "使已激活的…" / "当前激活且…" / "自身已激活的盟约" → true. */
export function requireActiveOf(g) {
  const d = (g && g.desc) || '';
  if (d.includes('无需激活')) return false;
  return /已激活|激活且/.test(d);
}

const bondOrder = (ctx) => (Array.isArray(ctx.gd && ctx.gd.bondIds) ? ctx.gd.bondIds : Object.keys(ctx.data.bonds || {}));

/** Active bond with the most layers (ties → bond data order), or null. */
export function topActiveBondMeta(ctx) {
  let best = null, bl = -1;
  for (const id of bondOrder(ctx)) {
    if (!ctx.bondActive(id)) continue;
    const l = ctx.layers(id);
    if (l > bl) { bl = l; best = id; }
  }
  return best;
}

/** Fresh view of the source piece (with row/col on the board). */
function selfView(ctx) {
  const p = ctx.source && ctx.source.piece;
  if (!p) return null;
  const v = Number.isInteger(p.uid) && p.uid > 0 ? ctx.piece(p.uid) : null;
  return v || p;
}
const onBoard = (v) => !!v && v.area === 'board' && Number.isInteger(v.row);
const chessOnBoard = (ctx) => ctx.board().filter((p) => p && p.kind === 'chess');

function forkInChessRange(source, target, range) {
  const dr = target.row - source.row;
  const dc = target.col - source.col;
  switch (source.dir) {
    case 'UP': return range.some(([row, col]) => row === -dc && col === dr);
    case 'LEFT': return range.some(([row, col]) => row === -dr && col === -dc);
    case 'DOWN': return range.some(([row, col]) => row === dc && col === -dr);
    default: return range.some(([row, col]) => row === dr && col === dc);
  }
}

function addAll(ctx, bonds, n, requireActive) {
  let total = 0;
  if (!(n > 0)) return 0;
  for (const b of bonds) if (b) total += ctx.addLayers(b, n, { requireActive });
  return total;
}

function sameRowCount(ctx, me) {
  if (!onBoard(me)) return 0;
  return chessOnBoard(ctx).filter((p) => p.row === me.row).length;
}
function rowCondition(ctx, me) {
  const { bb, bbStr } = ctx.source;
  // Maintainer 2026-10-10, #473's official-game recording: Ptilopsis's copied Gladiia / Yu prep-start gifts skip
  // the three-in-a-row gate. This is not a general change to copying or to either original operator's condition.
  const from = ctx.source.copiedFrom;
  if (from && ctx.source.garrison?.eventType === 'SERVER_PREP_START'
    && ctx.chessRecord(me?.id)?.charId === 'char_128_plosis'
    && ['char_474_glady', 'char_2026_yu'].includes(ctx.chessRecord(from.id)?.charId)) return true;
  if (bbStr.conditionkey === 'character_same_row') return sameRowCount(ctx, me) >= num(bb.check_count, 0);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// handlers

const H = {};

H.SERVER_GAIN_CHAR = {
  run(ctx) {
    for (let i = 0; i < Math.min(10, num(ctx.source.bb.count, 1)); i++) ctx.grantChess(ctx.source.bbStr.chess);
  },
};

H.SERVER_ADD_BOND_ACTIVATED_RANDOM = {
  run(ctx) {
    const active = bondOrder(ctx).filter((id) => ctx.bondActive(id));
    if (!active.length) return;
    for (let i = 0; i < Math.min(10, num(ctx.source.bb.rand_count, 1)); i++) ctx.addLayers(ctx.rng.pick(active), num(ctx.source.bb.count), { requireActive: true });
  },
};

H.SERVER_ADD_BOND_FRONT_ALL_LAYER = {
  run(ctx) {
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const dir = me.dir || 'RIGHT';
    for (const p of chessOnBoard(ctx)) {
      const ahead = dir === 'UP' ? p.col === me.col && p.row > me.row : dir === 'DOWN' ? p.col === me.col && p.row < me.row
        : dir === 'LEFT' ? p.row === me.row && p.col < me.col : p.row === me.row && p.col > me.col;
      if (ahead) addAll(ctx, metaBonds(ctx, p), num(ctx.source.bb.count), true);
    }
  },
};

H.SERVER_ADD_BOND = {
  run(ctx) {
    const { bb, bbStr, garrison, piece } = ctx.source;
    const me = selfView(ctx);
    if (!rowCondition(ctx, me)) return;
    if (bbStr.fork_other_board_bond && (!onBoard(me) || !chessOnBoard(ctx).some(target =>
      target.uid !== me.uid && metaBonds(ctx, target).includes(bbStr.fork_other_board_bond)))) return;
    const bonds = ids(bbStr.bond);
    // 录武官 (hidden 4_15) carries garrison_157 (【奇迹】+3) next to garrison_156 (【炎】+6、【奇迹】+3) with the same text:
    // the text grants 奇迹 once, so a bond already covered by the piece's SERVER_ADD_MULTIPLE_BOND is skipped.
    const rec = piece ? ctx.chessRecord(piece.id) : null;
    const covered = new Set();
    for (const gid of (rec && Array.isArray(rec.garrisonIds) ? rec.garrisonIds : [])) {
      const g = ctx.gd.garrison(gid);
      if (g && g !== garrison && g.effectType === 'SERVER_ADD_MULTIPLE_BOND' && g.eventType === garrison.eventType && g.desc === garrison.desc) for (const b of ids(g.bbStr && g.bbStr.bond)) covered.add(b);
    }
    addAll(ctx, bonds.filter((b) => !covered.has(b)), num(bb.count), requireActiveOf(garrison));
  },
};

H.SERVER_ADD_BOND_CHESS_ALL = {
  run(ctx) {
    const { bb, garrison } = ctx.source;
    addAll(ctx, metaBonds(ctx, ctx.source.piece), num(bb.count), requireActiveOf(garrison));
  },
};

// 「每回合至多叠加N层」 as a real cap (bb.cap_round, set only by data that wants it — the 规程 fork V3_1F; 规程 itself and
// every other version carry no cap_round and keep the uncapped amount): at most bb.max layers per bond per round for
// one trait instance. A 休整期结束时 trait can run more than once in a round (瑰盐 SERVER_TRIGGER_ANOTHER, the strategy
// skill that re-runs SERVER_PREP_FIN traits, server/match/bandSkill.js), so what was added is counted on the piece for
// the round (ctx.incPieceCounter; a 塞雷娅 copy counts on the copier, an elite merged this round starts at 0). Only
// layers actually added count (an inactive bond adds 0 under requireActive).
const ROUND_CAP_KEY = 'garrison:SERVER_ADD_BOND_METHOD:roundCap';
function addRoundCapped(ctx, bonds, n, max, requireActive) {
  if (!(n > 0)) return 0;
  const uid = ctx.source.piece && ctx.source.piece.uid;
  const tracked = Number.isInteger(uid) && uid > 0;
  let total = 0;
  for (const b of bonds) {
    const key = `${ROUND_CAP_KEY}:${ctx.source.garrisonId}:${b}`;
    const room = Math.min(n, max - (tracked ? ctx.pieceCounter(uid, key) : 0));
    if (!(room > 0)) continue;
    const got = ctx.addLayers(b, room, { requireActive });
    if (got > 0 && tracked) ctx.incPieceCounter(uid, key, got);
    total += got;
  }
  return total;
}

H.SERVER_ADD_BOND_METHOD = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    const multi = num(bb.multi, 1);
    const bonds = ids(bbStr.bond);
    const ra = requireActiveOf(garrison);
    const me = selfView(ctx);
    switch (bbStr.add_method) {
      case 'shoplv': addAll(ctx, bonds, ctx.shopLevel() * multi, ra); break;
      case 'round_gain_char': {
        const n = (ctx.roundStats().gainedChess | 0) * multi;
        // Both third-season rulesets publish the per-round limit as max.
        if ((ctx.data.config?.season === 'act3autochess' || num(bb.cap_round, 0) > 0) && num(bb.max, 0) > 0) addRoundCapped(ctx, bonds, n, num(bb.max), ra);
        else addAll(ctx, bonds, n, ra);
        break;
      }
      case 'hand_count': addAll(ctx, bonds, ctx.hand().filter((p) => p && p.kind === 'chess').length * multi, ra); break;
      case 'same_row': addAll(ctx, bonds, sameRowCount(ctx, me) * multi, ra); break;
      case 'same_bond_diff_lv':
        // V1's garrison_53 text names both bonds although its blackboard names only Victoria.
        if (ctx.data.config?.season === 'act1autochess' && /^garrison_53_[ab]$/.test(ctx.source.garrisonId)) bonds.push('miraShip');
        for (const b of bonds) addAll(ctx, [b], distinctTiers(ctx, (p) => metaBonds(ctx, p).includes(b)).size * multi, ra);
        break;
      default: break;
    }
  },
};

H.SERVER_ADD_MULTIPLE_BOND = {
  run(ctx) {
    const { bbStr, garrison } = ctx.source;
    const bonds = ids(bbStr.bond);
    const counts = ids(bbStr.count).map((x) => num(x));
    bonds.forEach((b, i) => addAll(ctx, [b], counts[i] ?? counts[counts.length - 1] ?? 0, requireActiveOf(garrison)));
  },
};

H.SERVER_ADD_BOND_ACTIVATED_MOST_LAYER = {
  run(ctx) {
    const b = topActiveBondMeta(ctx);
    if (b) ctx.addLayers(b, num(ctx.source.bb.count), { requireActive: true });
  },
};

H.SERVER_ADD_ACT_BOND_DIFF_LV_MOST_LAYER = {
  run(ctx) {
    const b = topActiveBondMeta(ctx);
    if (!b) return;
    const n = distinctTiers(ctx, (p) => metaBonds(ctx, p).includes(b)).size;
    ctx.addLayers(b, n * num(ctx.source.bb.multi, 1), { requireActive: true });
  },
};

H.SERVER_ADD_BOND_IN_HAND = {
  run(ctx) {
    const n = num(ctx.source.bb.count);
    for (const p of ctx.hand()) {
      if (!p || p.kind !== 'chess') continue;
      for (const b of metaBonds(ctx, p)) if (ctx.bondActive(b)) ctx.addLayers(b, n, { requireActive: true });
    }
  },
};

// "使自身及身后/身前一格干员的已激活盟约分别各层数+N": the trait's 付与对象 are two operators (PRTS 下半 更新记录 on
// 断崖: "自身外的付与对象从 身前一格干员 调整至 身后一格干员"); each target's active bonds get +N, so a bond both
// operators share gets +N twice (same per-operator reading as 流明 "每名干员所在的已激活盟约分别层数+N").
H.SERVER_ADD_BOND_POSITION = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const other = bbStr.dir === 'behind' ? behindPiece(ctx, me) : frontPiece(ctx, me);
    const targets = [me];
    if (other && other.kind === 'chess' && other.uid !== me.uid) targets.push(other);
    for (const t of targets) for (const b of metaBonds(ctx, t)) if (ctx.bondActive(b)) ctx.addLayers(b, num(bb.count), { requireActive: true });
  },
};

H.FORK_PREP_START_RANGE_BONDS = {
  garrisonHooks: () => ['onPrepStart'],
  onPrepStart(ctx) {
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const range = ctx.chessRecord(me.id)?.rangeGrid ?? [];
    for (const target of chessOnBoard(ctx)) {
      if (target.uid !== me.uid && !forkInChessRange(me, target, range)) continue;
      for (const bond of metaBonds(ctx, target)) {
        if (ctx.bondActive(bond)) ctx.addLayers(bond, num(ctx.source.bb.count), { requireActive: true });
      }
    }
  },
};

H.SERVER_ADD_BOND_ROUND_COIN_COST = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    const per = Math.max(1, num(bb.count, 1));
    addAll(ctx, ids(bbStr.bond), Math.floor((ctx.roundStats().spent | 0) / per) * num(bb.layer), requireActiveOf(garrison));
  },
};

H.SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    let n = (ctx.roundStats().refreshes | 0) * num(bb.multiplier);
    if (num(bb.cap_round, 0) > 0 && num(bb.max_layer, 0) > 0) {
      addRoundCapped(ctx, ids(bbStr.bond), n, num(bb.max_layer), requireActiveOf(garrison));
      return;
    }
    if (num(bb.max_layer, 0) > 0) n = Math.min(n, num(bb.max_layer));
    addAll(ctx, ids(bbStr.bond), n, requireActiveOf(garrison));
  },
};

// 拉普兰德 "<刷新时>若为本回合首次主动刷新…，此干员在整备区时也有效": the refresh count is the operator's own — the manual
// refreshes this copy witnessed this round (board or hand), so a 拉普兰德 bought after the round's first refresh still
// fires on the next one (players' report after 0.1.0: "获得该干员后该回合的首次刷新" also stacks — the official behaviour;
// read as each trait instance counting its own SERVER_REFRESH_SHOP triggers against bb.refresh_cnt). A re-triggered trait
// (ev.trigger) is no manual refresh: it neither fires nor counts. A new copy (bought, granted) starts at 0, and so does
// an elite merged this round: a new 拉普兰德, its own first manual refresh this round adds +8 even when its copies
// already fired (GitHub #169; the owner's decision of 2026-10-06 — PlayerState._mergeChess carries no counter over).
// A copy gained by a refresh's own effects (贾维's gift on every 6th refresh, or the elite that gift completes) did not
// witness that refresh: the dispatcher runs the chess that stood there when it happened (effectsMeta.js onRefresh), so
// her first is the next manual refresh (PR #196). [ASSUMED]: a copy bought after selling one this round is a new copy — "获得该干员后" — and fires on its own first
// refresh (the server cannot tell it from any other copy; each such +4 costs her price + a refresh − the 1-fund refund,
// and needs her in the shop again).
const REFRESH_CNT_KEY = 'garrison:SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT:refreshes'; // per-piece counter (module-prefixed)
H.SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT = {
  onRefresh(ctx, ev) {
    if (ev && ev.trigger) return;
    const { bb, bbStr, garrison, piece } = ctx.source;
    if (!piece || !Number.isInteger(piece.uid) || piece.uid <= 0) return;
    if (ctx.incPieceCounter(piece.uid, REFRESH_CNT_KEY) !== num(bb.refresh_cnt, 1)) return;
    addAll(ctx, ids(bbStr.bond), num(bb.layer), requireActiveOf(garrison));
  },
};

// "购买价格为N": bb.price is the discount off the chess's tier price — 至简 (Ⅲ, 3 资金) carries 2 and 红豆 (Ⅰ, 2 资金)
// carries 1, and both texts say 购买价格为1 (read as the new price, 至简 cost 2; user playtest #5). The dispatcher runs
// this first on onPrice (effectsMeta.js), so bonds (远见 −1: 1 → 0) and strategies see the lowered price.
H.SERVER_CHESS_PRICE = {
  onPrice(ctx, ev) {
    const p = ctx.source.bb.price;
    if (!Number.isFinite(p) || !ev) return;
    ctx.modifyPrice(-p);
  },
};

H.SERVER_GAIN_EQUIP = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    if (!ctx.gd.item(bbStr.chess)) return;
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) ctx.grantItem(bbStr.chess, { requirePool: false });
  },
};

H.SERVER_GAIN_FREE_REFRESH_COUNT = {
  run(ctx) { ctx.grantFreeRefresh(num(ctx.source.bb.count, 1)); },
};

H.SERVER_GAIN_RANDOM_EQUIP_CHESS_IN_POOL = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const rounds = ids(bbStr.round_list).map((x) => num(x, -1));
    if (rounds.length && !rounds.includes(ctx.round)) return;
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
      const r = ctx.rollPool(bbStr.pool);
      const id = r && r.kind === 'item' ? r.id : ctx.rollItem({ maxTier: ctx.shopLevel() });
      if (id) ctx.grantItem(id);
    }
  },
};

/** Weighted item roll of an equip pool; elite garrisons use the pool's `goldenWeights` when present. */
function rollEquip(ctx, poolId, golden) {
  const pool = ctx.data.choices && ctx.data.choices.pools ? ctx.data.choices.pools[poolId] : null;
  if (golden && pool && Array.isArray(pool.weighted) && Array.isArray(pool.goldenWeights) && pool.goldenWeights.length === pool.weighted.length) {
    const pairs = pool.weighted.map((x, i) => [x[0], Math.max(0, num(pool.goldenWeights[i]))]).filter(([id, w]) => w > 0 && ctx.gd.item(id));
    let total = 0;
    for (const [, w] of pairs) total += w;
    if (total > 0) {
      let r = ctx.rng() * total;
      for (const [id, w] of pairs) { r -= w; if (r < 0) return id; }
      return pairs[pairs.length - 1][0];
    }
  }
  const r = ctx.rollPool(poolId);
  return r && r.kind === 'item' ? r.id : null;
}

const KATHE_REGULAR_HAMMER = 'chess_item_1_01_e_a';
const KATHE_ULTIMATE_HAMMER = 'chess_item_6_11_e_a';
const KATHE_RARE_FALLBACK_CHANCE = 0.05;

/** The client identifies the ordinary, special and ultimate tiers, but the draw weights are server-side. */
function rollKatheHammer(ctx, poolId, golden) {
  const special = Object.values(ctx.data.items).filter(item =>
    item.family === 'hammer' && !item.isGolden && item.shopExcluded);
  const regular = golden ? special.map(item => item.id) : [KATHE_REGULAR_HAMMER];
  const rare = golden ? [KATHE_ULTIMATE_HAMMER] : special.map(item => item.id);
  const pool = ctx.data.choices?.pools?.[poolId];
  if (pool?.weighted?.length && pool.assumed !== true) {
    const id = rollEquip(ctx, poolId, golden);
    if (regular.includes(id) || rare.includes(id)) return id;
  }
  const choices = rare.length && ctx.rng() < KATHE_RARE_FALLBACK_CHANCE ? rare : regular;
  return choices.length > 1 ? ctx.rng.pick(choices) : choices[0];
}

H.SERVER_POOL_EQUIP = {
  run(ctx) {
    const { bb, bbStr, garrisonId } = ctx.source;
    const golden = /_b$/.test(garrisonId);
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
      let id;
      if (garrisonId === 'garrison_139_a' || garrisonId === 'garrison_139_b') {
        id = rollKatheHammer(ctx, bbStr.pool, golden);
        if (id) ctx.grantItem(id, { requirePool: false });
      } else {
        id = rollEquip(ctx, bbStr.pool, golden);
        if (id) ctx.grantItem(id);
      }
    }
  },
};

H.SERVER_POOL_CHAR = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    if (!rowCondition(ctx, selfView(ctx))) return;
    const forkPool = bbStr.fork_chess_pool && ids(bbStr.fork_chess_pool);
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
      if (forkPool?.length) {
        const candidates = forkPool.slice();
        while (candidates.length) {
          const id = ctx.rng.pick(candidates);
          if (ctx.grantChess(id)) break;
          candidates.splice(candidates.indexOf(id), 1);
        }
        continue;
      }
      const r = ctx.rollPool(bbStr.pool);
      if (r && r.kind === 'chess') ctx.grantChess(r.id, { golden: !!r.golden });
    }
  },
};

H.SERVER_MOST_BOND = {
  run(ctx) {
    if (!rowCondition(ctx, selfView(ctx))) return;
    const thirdSeason = ctx.gd.raw?.config?.season === 'act3autochess';
    const selfId = ctx.gd.baseIdOf(ctx.source.piece?.id);
    const ethan = thirdSeason && (ctx.source.garrisonId === 'garrison_200_a' || ctx.source.garrisonId === 'garrison_200_b');
    const boardBonds = ethan ? ctx.boardBonds() : null;
    let best = [], bc = 0;
    for (const id of bondOrder(ctx)) {
      // Absolute elite counts do not identify a recruitable operator bond.
      if (ctx.gd.bond(id)?.countMode === 'BOARD_ALL_CHESS') continue;
      const c = boardBonds ? (boardBonds[id]?.count ?? 0) : ctx.bondCount(id);
      if (c > bc) { bc = c; best = [id]; } else if (c === bc && c > 0) best.push(id);
    }
    const order = best.length > 1 ? ctx.rng.shuffle(best.slice()) : best;
    for (const bond of order) {
      const id = ctx.rollChess({ bond, maxTier: thirdSeason ? ctx.shopLevel() : 6,
        recruitableOnly: thirdSeason,
        filter: candidate => !thirdSeason || (ctx.gd.baseIdOf(candidate) !== selfId &&
          Number.isInteger(ctx.gd.chess(candidate)?.tier) && ctx.gd.chess(candidate).tier <= ctx.shopLevel()) });
      if (id && ctx.grantChess(id)) return;
    }
  },
};

// 规程 fork (V3_1F) 老鲤 「<回合结束时>若本干员在作战区，随机获得一名【炎】干员（不高于当前调度中心等级）」 (elite: two).
// Fork data only: the effectKey and its eventType SERVER_ROUND_FIN exist in no other data set. The round ends after its
// battle; the match has no garrison hook there, so the trait runs on the next round's onRoundStart (the battle and the
// SETTLE are over, nobody has acted yet) — never on round 1, which ends no round. The dispatcher skips hand pieces
// (conditionkey character_target_inboard) and never runs the 临时整备区; onBoard re-checks the 作战区. The operator is a
// copy-weighted roll of the shared pool (and the player's 自选 stock) like 伊桑's (SERVER_MOST_BOND): bbStr.bond, tier ≤
// the 调度中心 level, recruitable only, the match's seeded meta RNG (ctx.rng); grantChess takes the pool copy and stows
// it like any gain — hand, else the overflow 临时整备区 (PlayerState.acquireChess / stow allowTemp). bb.count grants.
// It may roll 老鲤 himself (the text excludes nobody). SERVER_ROUND_FIN has no GARRISON_HOOK entry, so no re-trigger
// (铃兰, 瑰盐, strategy skills) can run it.
function laoliGrant(ctx) {
  if (!onBoard(selfView(ctx))) return;
  const { bb, bbStr } = ctx.source;
  const bond = bbStr.bond;
  if (!bond || !ctx.gd.bond(bond)) return;
  for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
    const id = ctx.rollChess({ bond, maxTier: ctx.shopLevel(), recruitableOnly: true });
    if (!id || !ctx.grantChess(id)) break;
  }
}

H.SERVER_ROUND_FIN_GAIN_BOND_CHAR = {
  // fork (老鲤 <进入休整期时>, a SERVER_PREP_START record exists only in fork data): fires when PREP opens instead
  garrisonHooks: (g) => [g?.eventType === 'SERVER_PREP_START' ? 'onPrepStart' : 'onRoundStart'],
  onPrepStart(ctx) { laoliGrant(ctx); },
  onRoundStart(ctx) {
    if (ctx.round > 1) laoliGrant(ctx);
  },
};

H.SERVER_ONCE_GOLD = {
  run(ctx) { ctx.addPendingFunds(num(ctx.source.bb.count)); },
};

H.SERVER_ONCE_GOLD_WITH_BOND_CONDITION = {
  run(ctx) {
    const { bb, bbStr, where } = ctx.source;
    if (where === 'hand' && !ids(bbStr.bond).some((b) => ctx.bondActive(b))) return;
    ctx.addPendingFunds(num(bb.count));
  },
};

H.SERVER_SELL_CHESS_GAIN_SPECIAL_GOODS = {
  onSold(ctx) {
    const { bbStr } = ctx.source;
    const poolId = bbStr[`pool${ctx.shopLevel()}`] || bbStr.max_pool;
    const pool = ctx.data.choices && ctx.data.choices.pools ? ctx.data.choices.pools[poolId] : null;
    const tier = pool && Number.isInteger(pool.tier) ? pool.tier : null;
    const count = Math.max(1, num(ctx.gd.rewardOffer ? ctx.gd.rewardOffer().count : 3, 3));
    const list = [];
    for (let i = 0; i < count * 4 && list.length < count; i++) { // loop-cap: 4 × rewardOffer().count (≤ MAX_OFFER_SLOTS)
      const r = ctx.rollPool(poolId);
      if (r && r.kind === 'chess' && !list.includes(r.id)) list.push(r.id);
    }
    if (list.length) ctx.offerChess(list, { tier });
    else if (tier) ctx.offerChess(null, { tier });
  },
};

// 「售出价格为N」 (garrison_30 售出价格为3 / 6): the piece's own 特质 replaces its sell price when it is sold.
H.SERVER_SELF_SELL_PRICE_FIXED = {
  garrisonHooks: () => ['onSold'],
  onSold(ctx, ev) {
    const price = num(ctx.source.bb.price, 0);
    if (price > 0 && ev) ev.gain = price;
  },
};

const FRONT_SELL_EFFECT = 'fork_front_sell_price';
const FRONT_SELL_DELTA_KEY = (uid) => `garrison:frontSellPriceDelta:${uid}`;

H.SERVER_FORK_FRONT_SELL_PRICE_DELTA = {
  run(ctx) {
    const self = selfView(ctx);
    if (!onBoard(self)) return;
    const target = frontPiece(ctx, self);
    if (target?.kind !== 'chess' || !Number.isInteger(target.uid)) return;
    const deltaKey = FRONT_SELL_DELTA_KEY(target.uid);
    const countKey = `${deltaKey}:count`;
    const count = ctx.counter(countKey);
    if (count >= ctx.source.bb.max_count) return;
    ctx.setCounter(countKey, count + 1);
    ctx.setCounter(deltaKey, ctx.counter(deltaKey) + ctx.source.bb.count);
    ctx.addEffect({ id: FRONT_SELL_EFFECT, key: `effect:${FRONT_SELL_EFFECT}`, hidden: true, battle: false });
  },
};

const frontSellPrice = {
  // The sold piece's own traits, including fixed prices, have already run.
  onSold(ctx, ev) {
    if (ev.piece?.kind !== 'chess' || !Number.isInteger(ev.piece.uid)) return;
    const key = FRONT_SELL_DELTA_KEY(ev.piece.uid);
    const delta = ctx.counter(key);
    if (delta > 0) {
      ev.gain += delta;
      ctx.setCounter(key, 0);
    }
  },
};

// 「休整期结束时自身售出价格+1（自身售出价格至多为4）」(garrison_27): accumulate per piece, pay it at the sale. bb.max is the
// bonus cap (3 → the base 1 + 3 the text's 4 names).
const SELL_DELTA_KEY = (uid) => `garrison:sellPriceDelta:${uid}`;
H.SERVER_SELF_SELL_PRICE_DELTA = {
  garrisonHooks: () => ['onPrepEnd', 'onSold'],
  onPrepEnd(ctx) {
    const uid = ctx.source.piece?.uid;
    if (!Number.isInteger(uid)) return;
    const key = SELL_DELTA_KEY(uid);
    const cap = num(ctx.source.bb.max, 0);
    ctx.setCounter(key, Math.min(cap > 0 ? cap : Infinity, ctx.counter(key) + num(ctx.source.bb.count, 1)));
  },
  onSold(ctx, ev) {
    const uid = ctx.source.piece?.uid;
    if (!Number.isInteger(uid) || !ev) return;
    const key = SELL_DELTA_KEY(uid);
    const delta = ctx.counter(key);
    if (delta > 0) { ev.gain = Math.max(0, (Number(ev.gain) || 0) + delta); ctx.setCounter(key, 0); }
  },
};

/**
 * A piece's CURRENT 售出价格 — what selling it now would pay (server/match/player/economy.js sell: the catalogue price,
 * then its own onSold traits): 温蒂's 「售出价格为N」 (SERVER_SELF_SELL_PRICE_FIXED) replaces it, 海沫's accumulated
 * 「休整期结束时自身售出价格+N」 (SERVER_SELF_SELL_PRICE_DELTA) is added. 旅骨 / 棘刺 read the sell price of other pieces with
 * it (2026-11-17 player report: 旅骨 behind 海沫 counted 海沫 as 1 whatever its grown price).
 */
function liveSellPrice(ctx, p) {
  return pieceSellPrice(ctx.gd, p, k => ctx.counter(k));
}

export function pieceSellPrice(gd, p, counter) {
  let price = num(gd.sellPrice(p.id), 0);
  const rec = gd.chess(p.id);
  for (const gid of (rec && Array.isArray(rec.garrisonIds) ? rec.garrisonIds : [])) {
    const g = gd.garrison(gid);
    if (g && g.effectKey === 'SERVER_SELF_SELL_PRICE_FIXED' && num(g.bb && g.bb.price, 0) > 0) price = num(g.bb.price);
  }
  if (Number.isInteger(p.uid)) price += num(counter(SELL_DELTA_KEY(p.uid)), 0) + num(counter(FRONT_SELL_DELTA_KEY(p.uid)), 0);
  return Math.max(0, price);
}

// 「休整期结束时使已激活的【伊比利亚】叠加等同于场上所有干员售出价格的层数（每回合至多叠加12层）」(garrison_32)
H.SERVER_ADD_BOND_BOARD_SELL_PRICE = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    let sum = 0;
    for (const p of chessOnBoard(ctx)) sum += liveSellPrice(ctx, p);
    let n = sum * num(bb.multi, 1);
    if (num(bb.max, 0) > 0) n = Math.min(n, num(bb.max));
    addAll(ctx, ids(bbStr.bond), n, requireActiveOf(garrison));
  },
};

// 「休整期结束时使自身及身前一格干员已激活的盟约叠加等同于其售出价格2倍的层数」(garrison_28): per target operator, its own
// active bonds; bb.count is a further factor (1 in the data) — [ASSUMED] the product of the two blackboard values.
H.SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const other = bbStr.dir === 'behind' ? behindPiece(ctx, me) : frontPiece(ctx, me);
    const targets = [me];
    if (other && other.kind === 'chess' && other.uid !== me.uid) targets.push(other);
    const multi = num(bb.count, 1) * num(bb.multi, 1);
    for (const t of targets) {
      const n = liveSellPrice(ctx, t) * multi;
      for (const b of metaBonds(ctx, t)) if (ctx.bondActive(b)) ctx.addLayers(b, n, { requireActive: true });
    }
  },
};

// 「休整期结束时场上每有一名携带装备的干员，使已激活的【维多利亚】【坚守】层数+2」(garrison_83)
H.SERVER_ADD_BOND_BOARD_EQUIP_CHAR = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    let carriers = 0;
    for (const p of chessOnBoard(ctx)) if (Array.isArray(p.items) && p.items.length) carriers++;
    addAll(ctx, ids(bbStr.bond), carriers * num(bb.count, 1), requireActiveOf(garrison));
  },
};

// 「进入休整期时使自身携带的装备变为精锐版本」(garrison_84)
H.SERVER_UPGRADE_SELF_EQUIP = {
  run(ctx) {
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const fresh = ctx.piece(me.uid);
    for (const it of (fresh && Array.isArray(fresh.items) ? fresh.items : [])) ctx.upgradeItem(it.uid);
  },
};

// 「进入休整期时获得一件/两件随机装备（不高于当前调度中心等级）」(garrison_158 / 159_b): bb is empty for both forms, so
// the count comes from the official text (一件 / 两件) — [ASSUMED]; the tier cap is the 调度中心 level.
H.SERVER_GAIN_RANDOM_EQUIP = {
  run(ctx) {
    const { bb, garrison } = ctx.source;
    const count = num(bb.count, 0) > 0 ? num(bb.count) : (/两件/.test(garrison && garrison.desc ? garrison.desc : '') ? 2 : 1);
    for (let i = 0; i < Math.min(10, count); i++) {
      const id = ctx.rollItem({ maxTier: ctx.shopLevel() });
      if (id) ctx.grantItem(id);
    }
  },
};

// 「获得{showtag_value_1}次免费刷新（触发2次后升级，至多获得3次免费刷新）」(garrison_74)
const UPGRADE_COUNTERS = new Map([
  ['SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT', 'garrison:freeRefreshUp:fired'],
  ['SERVER_ADD_BOND_UPGRADE_LAYER', 'garrison:upgradeLayers:fired'],
]);
/** The reward the next trigger will pay, using the same counters as the handler. */
export function nextGarrisonReward(garrison, counter) {
  const key = UPGRADE_COUNTERS.get(garrison.effectKey);
  if (!key) return null;
  const bb = garrison.bb ?? {};
  const base = num(bb.count, 1);
  const step = num(bb.delta_count, 0);
  const cap = base + num(bb.max_count, 0);
  const every = Math.max(1, num(bb.n, 1));
  const upgrades = Math.floor((counter(key) || 0) / every);
  return Math.min(base + step * upgrades, cap);
}

function takeGarrisonReward(ctx) {
  const { garrison } = ctx.source;
  const amount = nextGarrisonReward(garrison, ctx.counter);
  ctx.incCounter(UPGRADE_COUNTERS.get(garrison.effectKey));
  return amount;
}
H.SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT = {
  run(ctx) {
    ctx.grantFreeRefresh(takeGarrisonReward(ctx));
  },
};

// 「获得时【谢拉格】层数+{showtag_value_1}（每次触发后升级，至多叠加12层）」(garrison_50)
H.SERVER_ADD_BOND_UPGRADE_LAYER = {
  run(ctx) {
    const { bbStr, garrison } = ctx.source;
    addAll(ctx, ids(bbStr.bond), takeGarrisonReward(ctx), requireActiveOf(garrison));
  },
};

// 「获得一次特殊刷新，下次刷新至少出现一名谢拉格干员」(garrison_55): remembered on the player, spent by the holder's next
// refresh. [ASSUMED] the first slots are the ones replaced (the engine's other special refresh, builtinMeta
// use_equip_add_goods_rule_with_refresh_shop, walks the slots the same way), a frozen slot included, and the chess roll
// respects the 调度中心 level (the text names no tier).
const SPECIAL_REFRESH = 'garrison:specialRefreshBondChar';
H.SERVER_GAIN_SPECIAL_REFRESH_BOND_CHAR = {
  garrisonHooks: () => ['onGain', 'onRefresh'],
  onGain(ctx) {
    if (!ctx.source.bbStr.bond) return;
    ctx.incCounter(SPECIAL_REFRESH, Math.max(1, num(ctx.source.bb.count, 1)));
  },
  onRefresh(ctx) {
    const bond = ctx.source.bbStr.bond;
    const left = ctx.counter(SPECIAL_REFRESH);
    if (!bond || !(left > 0)) return;
    let placed = 0;
    for (let i = 0; i < ctx.shopSlots().length && placed < left; i++) {
      const id = ctx.rollChess({ bond, maxTier: ctx.shopLevel() });
      if (!id) break;
      if (ctx.setShopSlot(i, { kind: 'chess', id })) placed++;
    }
    if (placed > 0) ctx.setCounter(SPECIAL_REFRESH, Math.max(0, left - placed));
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// 第三期 (V3_1) economy / shop / price traits. Official texts as data/versions/act3autochess-v3_1/garrisons.json
// carries them; numbers always come from bb / bbStr.
//   * SELL PRICE. 售出价格 is `gd.sellPrice(id)` and reaches handlers as `ev.gain` on onSold (server/match/player/
//     economy.js sell). Three 第三期 traits change it, and each keeps its own state, because a trait must act at two
//     different moments: SERVER_SELF_SELL_PRICE_FIXED replaces the price at the sale itself (「售出价格为3」), while
//     SERVER_SELF_SELL_PRICE_DELTA accumulates 「休整期结束时自身售出价格+1」 per piece and adds it at the sale.
//     Band / bond handlers run before the garrisons (effectsMeta.js dispatch order), so a garrison's value is final.
//   * 「等同于…售出价格…层数」 (BOARD / POSITION_COUNT) sum the board's sell prices; 「每回合至多叠加N层」 is bb.max.
//   * 极光 and 忍冬 each use the player's match-long progress across their copies and forms. Each trigger, including
//     投资人 repeats, counts toward that trait's next upgrade. Its reward per trigger is capped at bb.count + bb.max_count.
//   * SERVER_GAIN_SPECIAL_REFRESH_BOND_CHAR 「获得一次特殊刷新，下次刷新至少出现一名【X】干员」 is remembered on the player
//     and spent by the trait holder's next refresh (onRefresh): up to bb.count slots become chess of bbStr.bond.

// ---------------------------------------------------------------------------------------------------------------------
// re-triggers — through the engine's ctx.triggerGarrisons (dispatcher: same handlers, 投资人 repeat for SERVER_GAIN,
// per-handler error isolation, shared depth cap)

const garrisonsOfPiece = (ctx, piece) => {
  const rec = piece ? ctx.chessRecord(piece.id) : null;
  return (rec && Array.isArray(rec.garrisonIds) ? rec.garrisonIds : []).map((gid) => ctx.gd.garrison(gid)).filter(Boolean);
};
const hasEvent = (ctx, piece, eventType) => garrisonsOfPiece(ctx, piece).some((g) => g.eventType === eventType);

/**
 * Run the garrisons of the owned chess `piece` whose eventType is `eventType` once more (ctx.triggerGarrisons).
 * `asPiece` runs them as that piece's own trait (塞雷娅 / 白面鸮 "特质与其相同"). SERVER_GAIN repeats ×投资人.
 * Returns the number of garrison effects run.
 */
export function runGarrisonsOf(ctx, piece, eventType, { asPiece = null } = {}) {
  if (!ctx || typeof ctx.triggerGarrisons !== 'function' || !piece || piece.kind !== 'chess' || !Number.isInteger(piece.uid)) return 0;
  const opts = asPiece && Number.isInteger(asPiece.uid) ? { asUid: asPiece.uid } : {};
  return ctx.triggerGarrisons(piece.uid, eventType, opts) | 0;
}

/** Run the 获得时 (SERVER_GAIN) garrisons of an owned chess piece once more (×投资人). Returns the effects run. */
export function triggerGainEffects(ctx, piece) {
  const p = piece && Number.isInteger(piece.uid) && piece.uid > 0 ? (ctx.piece(piece.uid) || piece) : piece;
  if (!p || p.kind !== 'chess') return 0;
  return runGarrisonsOf(ctx, p, 'SERVER_GAIN');
}

// 铃兰 60_a: "<进入休整期时>触发身前一格的其他干员的“获得时”类效果" (scope front)
// 瑰盐 82: "<售出时>触发场上一名拥有“休整期结束时”的干员的特质（优先触发部署位置更靠上的和更靠右的）" (scope farright).
// DESIGN §3: row 0 is the bottom, so "更靠上" = the highest row; then the highest column ("更靠右").
H.SERVER_TRIGGER_ANOTHER = {
  run(ctx) {
    const { bbStr } = ctx.source;
    const event = bbStr.event || 'SERVER_GAIN';
    const self = selfView(ctx);
    if (bbStr.scope === 'front') {
      if (!onBoard(self)) return;
      const f = frontPiece(ctx, self);
      if (f && f.kind === 'chess' && f.uid !== self.uid) runGarrisonsOf(ctx, f, event);
      return;
    }
    const cands = chessOnBoard(ctx).filter((p) => (!self || p.uid !== self.uid) && hasEvent(ctx, p, event));
    cands.sort((a, b) => (b.row - a.row) || (b.col - a.col));
    if (cands.length) runGarrisonsOf(ctx, cands[0], event);
  },
};

// 铃兰 60_b: "<进入休整期时>触发身前两格的其他干员的“获得时”类效果" (the two tiles in front, nearest first)
H.SERVER_TRIGGER_FRONT_COUNT = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const self = selfView(ctx);
    if (!onBoard(self)) return;
    for (let k = 1; k <= Math.min(8, num(bb.count, 1)); k++) {
      const f = frontPiece(ctx, self, k);
      if (f && f.kind === 'chess' && f.uid !== self.uid) runGarrisonsOf(ctx, f, bbStr.event || 'SERVER_GAIN');
    }
  },
};

// 塞雷娅 / 白面鸮: "身前一格干员若为“X”特质，本干员的特质与其相同" — the front operator's X garrisons run as the copier's
// own (self-relative effects use the copier's tile / bonds). A copier of the same kind in front copies what that one
// copies (the chain is followed, bounded).
function copyFront(ctx, eventType, selfKey) {
  const self = selfView(ctx);
  if (!onBoard(self)) return;
  let target = frontPiece(ctx, self);
  for (let i = 0; i < 8 && target && target.kind === 'chess'; i++) {
    const gs = garrisonsOfPiece(ctx, target).filter((g) => g.eventType === eventType);
    if (!gs.length) return;
    if (!gs.every((g) => g.effectKey === selfKey)) break;
    target = frontPiece(ctx, target);
  }
  if (!target || target.kind !== 'chess' || target.uid === self.uid) return;
  runGarrisonsOf(ctx, target, eventType, { asPiece: self });
}

H.SERVER_FRONT_SAME_EFFECT_PREP_FIN = {
  run(ctx) { copyFront(ctx, 'SERVER_PREP_FIN', 'SERVER_FRONT_SAME_EFFECT_PREP_FIN'); },
};
H.SERVER_FRONT_SAME_EFFECT_PREP_START = {
  run(ctx) { copyFront(ctx, 'SERVER_PREP_START', 'SERVER_FRONT_SAME_EFFECT_PREP_START'); },
};


/** effectKey → handler (the registered objects). */
export const HANDLERS = Object.freeze(H);

function registerForkShopBonds(registry) {
  const visi = registry.get('bond:visiShip');
  const visiTierCounter = 'fork:visi:tierDiscount';
  const visiBondCounter = 'fork:visi:bondDiscount2';
  const visiParams = ctx => ctx.data.bonds?.visiShip?.bb;
  if (visi) {
    const handler = { ...visi };
    for (const hook of ['onLayers', 'onActiveBonds', 'onRoundStart', 'onPrepStart', 'onPrepEnd', 'onBuy', 'onGain', 'onSold', 'onMerge']) {
      handler[hook] = (ctx, ev) => {
        visi[hook]?.(ctx, ev);
        const params = visiParams(ctx);
        const tierThreshold = params?.fork_tier_discount_layer;
        const bondThreshold = params?.fork_bond_discount2_layer;
        if (!(tierThreshold > 0 || bondThreshold > 0) || (hook === 'onLayers' && ev?.bondId !== 'visiShip')
            || !ctx.bondActive('visiShip')) return;
        const layers = ctx.layers('visiShip');
        if (tierThreshold > 0 && layers >= tierThreshold && !ctx.counter(visiTierCounter)) {
          ctx.setCounter(visiTierCounter, 1);
          ctx.toast('【远见】1、5、6阶干员购买价格永久降低', 'info');
        }
        if (bondThreshold > 0 && layers >= bondThreshold && !ctx.counter(visiBondCounter)) {
          ctx.setCounter(visiBondCounter, 1);
          ctx.toast('【远见】远见干员购买价格再次降低', 'info');
        }
      };
    }
    handler.onPrice = (ctx, ev) => {
      visi.onPrice(ctx, ev);
      if (ev?.kind !== 'chess') return;
      const params = visiParams(ctx);
      if (params?.fork_tier_discount_layer > 0 && ctx.counter(visiTierCounter)) {
        const tiers = ids(ctx.data.bonds.visiShip.bbStr?.fork_tier_discount_tiers);
        if (tiers.includes(String(ctx.chessRecord(ev.id)?.tier))) ctx.modifyPrice(-num(params.discount));
      }
      if (params?.fork_bond_discount2_layer > 0 && ctx.counter(visiBondCounter)
          && ctx.chessRecord(ev.id)?.bonds?.includes('visiShip')) {
        ctx.modifyPrice(-num(params.discount));
      }
    };
    registry.bond('visiShip', handler);
  }

  const mira = registry.get('bond:miraShip');
  const miraCounter = 'fork:mira:rewardProcs';
  if (mira) registry.bond('miraShip', {
    ...mira,
    onRefresh(ctx, ev) {
      const params = ctx.data.bonds?.miraShip?.bb;
      const step = params?.fork_reward_every_procs;
      if (!(step > 0) || ctx.layers('miraShip') < params.fork_reward_layer) return mira.onRefresh(ctx, ev);
      const before = ctx.grantFreeRefresh(0);
      mira.onRefresh(ctx, ev);
      if (ctx.grantFreeRefresh(0) <= before) return;
      if (ctx.incCounter(miraCounter) % step !== 0) return;
      const id = ctx.rollChess({ maxTier: ctx.shopLevel(), recruitableOnly: true });
      if (id) ctx.grantChess(id);
    },
  });
}

export function registerMeta(registry) {
  for (const [key, h] of Object.entries(H)) registry.garrison(key, h);
  registry.effect(FRONT_SELL_EFFECT, frontSellPrice);
  registerForkShopBonds(registry);
}
