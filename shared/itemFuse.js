// shared/itemFuse.js — 组合装备: two carried items that name each other fuse into a third record.
//
// The official tables encode the relation on each half (the trap chess records' `canFuse` / `fuseWith` / `fuseResult`,
// `_third_period_extract/data/autochess/V3_1/trapChessDataDict.json`; tools/build-data.mjs copies the fields into
// data/items.json once the pipeline carries them). FUSE_PAIRS mirrors the five 第三期 pairs for a build without those
// fields, and every reader prefers the record's own data, so the table stops mattering as soon as the fields are there.
//
// Both sides read this module:
//   * the battle installs the fused record instead of the two halves, one effect only
//     (server/sim/content/items/battle.js `installedItemIds`);
//   * the match fuses the two pieces when one operator carries both (server/match/player/acquire.js
//     `checkItemFusions`), so the player really holds the fused item.
// [ASSUMED] the fused record REPLACES both halves (its own buffs are their union plus the fusion-only ones).

/**
 * The known fusion pairs `[half key A, half key B, fused item id]`; keys are item ids without the `_a` / `_b` suffix.
 * These are the ten official 第三期 records (`canFuse: true`), verbatim.
 */
export const FUSE_PAIRS = Object.freeze([
  Object.freeze(['chess_item_3_16_e', 'chess_item_5_11_e', 'chess_item_6_06_e_a']), // 不退者之盾 + 不退者力场 ⇒ 不退者卫护系统
  Object.freeze(['chess_item_4_12_e', 'chess_item_5_12_e', 'chess_item_6_05_e_a']), // 驱逐者警棍 + 驱逐者瓦斯 ⇒ 驱逐者防暴装备
  Object.freeze(['chess_item_4_13_e', 'chess_item_6_07_e', 'chess_item_6_08_e_a']), // 动能单手弩 + 动能加速器 ⇒ 动能轰击弩
  Object.freeze(['chess_item_4_14_e', 'chess_item_6_09_e', 'chess_item_6_10_e_a']), // 汲取者之喙 + 汲取者之心 ⇒ 汲取者之镰
  Object.freeze(['chess_item_5_05_e', 'chess_item_6_01_e', 'chess_item_6_12_e_a']), // 天马之盔 + 天马之枪 ⇒ 天马之耀
]);

/** Item key of an id: the id without its `_a` / `_b` suffix. */
const plainKey = (id) => String(id ?? '').replace(/_[ab]$/, '');

/**
 * The record's own fusion data — `{ partner, result }`: the partner's item key and the fused item id — or null when the
 * record carries no `fuseWith` (a build whose items.json predates those fields).
 * @param {object|null} rec
 */
export function fuseOf(rec) {
  if (!rec || typeof rec.fuseWith !== 'string' || !rec.fuseWith) return null;
  return { partner: plainKey(rec.fuseWith), result: typeof rec.fuseResult === 'string' && rec.fuseResult ? rec.fuseResult : null };
}

/**
 * The item id two carried items fuse into, or null.
 * @param {string} idA @param {string} idB the two item ids
 * @param {{ keyOf?: (id: string) => string, record?: (id: string) => object|null }} [opts] `keyOf` names an id's item key
 *   (the sim's itemKeyOf follows a plugin record's effectRef; the default is "strip `_a` / `_b`"), `record` reads an item
 *   record — the data's own `fuseWith` / `fuseResult` win over FUSE_PAIRS.
 */
export function fuseResultOf(idA, idB, { keyOf = plainKey, record = null } = {}) {
  if (!idA || !idB) return null;
  const ka = keyOf(idA), kb = keyOf(idB);
  if (!ka || !kb || ka === kb) return null;
  if (record) {
    for (const [x, y] of [[idA, idB], [idB, idA]]) {
      const f = fuseOf(record(x));
      if (f && f.partner === keyOf(y) && f.result) return f.result;
    }
  }
  for (const [x, y, result] of FUSE_PAIRS) if ((x === ka && y === kb) || (y === ka && x === kb)) return result;
  return null;
}

/** Whether equipping this item can fuse with an equipped partner into an available item. */
export function canFuseWithCarried(id, items, record) {
  return (items || []).some((it) => {
    const partner = typeof it === 'string' ? it : it?.id;
    const result = fuseResultOf(id, partner, { record });
    return !!(result && record(result));
  });
}

/**
 * The items of one carrier as they take effect: a fusion pair collapses into its fused item id, everything else stays.
 * `installed` keeps the order: the first half's position carries the fused item.
 * @param {string[]} ids carried item ids
 * @param {{ keyOf?: (id: string) => string, record?: (id: string) => object|null }} [opts]
 */
export function fuseCarried(ids, opts = {}) {
  const list = Array.isArray(ids) ? ids : [];
  const keyOf = opts.keyOf ?? plainKey;
  const out = [];
  const used = new Set();
  for (let i = 0; i < list.length; i++) {
    if (used.has(i)) continue;
    const key = keyOf(list[i]);
    let fused = null;
    for (let j = i + 1; j < list.length && !fused; j++) {
      if (used.has(j) || keyOf(list[j]) === key) continue;
      fused = fuseResultOf(list[i], list[j], opts);
      if (fused) used.add(j);
    }
    out.push(fused ?? list[i]);
  }
  return out;
}
