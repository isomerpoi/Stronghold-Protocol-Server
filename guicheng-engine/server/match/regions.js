// server/match/regions.js — presenting 第三期's composite maps (36 × 55, seven regions) to the sim.
//
// The sim's tile keys have ONE stride (COLS = 21) and `Battle` refuses a composite map outright (server/sim/Battle.js:96
// throws a RangeError, deliberately: a 55-wide row must never be indexed with a 21-wide stride). One BATTLE therefore
// simulates ONE REGION (server/sim/grid.js `regionStage`), while the match, the prep board and the client keep reading
// the composite in arena coordinates.
//
// WHICH region is the shared rule — `shared/regions.js playerRegionId(stage, seat)`, the same function the renderer calls
// (public/js/render/stageView.js), so client and server cannot pick different regions. This module only adds the part
// the sim needs and shared/regions.js must not know about:
//
//   localizeField({ stage, seat, routes, spawns, rect })
//     a field's battle options in region-local coordinates: the region's sub-stage, its local `rect`, the routes
//     translated (`grid.js toLocalRoute`) and every route of another region dropped — together with the spawns that use
//     it, whose route indices are renumbered (a spawn left pointing at a dropped index would fall back to route 0 and
//     quietly send its enemies down another lane).
//
// A 19 × 21 stage (第一期, 第二期, the plugin content sets) has no regions: `playerRegionId` answers null, this module
// returns null and the caller keeps its options untouched — those builds stay byte for byte what they were.

import { playerRegionId, regionsOf, regionRectOf, unionRectOf, stageForField } from '../../shared/regions.js';
import { GEO } from '../../shared/constants.js';
import { regionStage, regionFrame, toLocalRoute, cropStage, cropFrame } from '../sim/grid.js';
import { normalizeRoute } from '../sim/simdata.js';

/**
 * 第三期's normal-round wave templates (waves.json `act3autochess_NN`) do NOT state their routes in arena coordinates:
 * every seat's field plays the same template, so a route is written in the REGION's own field frame, whose origin is the
 * region's corner (r0, c0) plus this offset — the two bottom rows of a player region are its 整备区 (`tile_achand`) and
 * 背包 (`tile_acbag`) platforms and its two left columns the border, none of which a route crosses. Measured on the data
 * (test/match/v3-wave-route-frame.test.js): with this origin all 29 WALK routes of act3autochess_01…07 start on a
 * `tile_start` and end on a `tile_end` of the seat's region on all ten composite maps; read as arena coordinates, 0 of
 * them end on a `tile_end` (the "enemies walk along the 整备区 row and leak" report of 2026-11-09, and every seat but
 * seat 0 losing all its routes to "outside this region").
 */
export const WAVE_ROUTE_ORIGIN = Object.freeze([2, 2]);

/**
 * One wave-template route moved from its region field frame into arena coordinates for region `rect`. The route is
 * normalised first (server/sim/simdata.js normalizeRoute — the very function Battle applies) so that every checkpoint
 * form of the data (`[r, c]`, typed arrays, `steps`) is translated, not just `{ pos }` objects. Non-coordinate keys
 * (`spawnRandom` …) are kept. A route without a start or an end is returned as it is (toLocalRoute then drops it).
 */
export function waveRouteToArena(route, rect, offset = WAVE_ROUTE_ORIGIN) {
  if (!route || typeof route !== 'object' || !Array.isArray(rect)) return route;
  const n = normalizeRoute(route);
  if (!n || !Array.isArray(n.start) || !Array.isArray(n.end)) return route;
  const dr = rect[0] + offset[0], dc = rect[2] + offset[1];
  const at = (p) => [p[0] + dr, p[1] + dc];
  const { start, end, checkpoints, steps, s, e, startPosition, endPosition, cp, m, ...rest } = route;
  return {
    ...rest,
    motion: n.motion,
    start: at(n.start),
    end: at(n.end),
    checkpoints: n.checkpoints.map((c) => (Array.isArray(c.pos) ? { ...c, pos: at(c.pos) } : c)),
  };
}

/**
 * V3's Boss templates have a six-row, 17-column map. The actual 13x21 Boss region
 * places that template at [1,2]: [1,8] is the central gate [2,10], with portals below.
 * Move the routes into the arena before the shared crop translates them back.
 */
export function localizeBossField(stage, boss, opts, log) {
  const authored = /^act3autochess_h0[78]_/.test(opts.waveId ?? '');
  const routes = authored && Array.isArray(opts.routes)
    ? opts.routes.map((route) => waveRouteToArena(route, boss.rect, [1, 2]))
    : opts.routes;
  const spawns = authored && Array.isArray(opts.spawns) ? opts.spawns.map(spawn => spawn.route
    ? { ...spawn, route: waveRouteToArena(spawn.route, boss.rect, [1, 2]) } : spawn) : opts.spawns;
  const local = localizeRect({ stage, arenaRect: boss.rect, routes, spawns,
    rect: opts.rect, where: `boss region ${boss.id}`, log });
  // Rows 7–12 are the enemy preview pen, not part of the fight or its camera frame.
  return local && authored ? { ...local, rect: { ...GEO.BOSS_RECT } } : local;
}

/**
 * The ARENA rect a field is cut to — the one value the sim (`cropStage`), the client's renderer (`stageRect`) and the
 * battle spec all have to agree on:
 *
 *   normal      the seats' regions (one seat → that region; a pair on one field → their union)
 *   boss/hidden the stage's `role: 'boss'` region (the official data names no regions for it)
 *
 * null for a 19 × 21 stage (no regions) and when the region cannot be found — the caller then keeps the arena and sends
 * no `stageRect` at all, which is exactly the older versions' frame.
 * @param {any} stage @param {{ kind?: string, seats?: number[] }} [o]
 * @returns {number[] | null} [r0, r1, c0, c1]
 */
export function fieldArenaRect(stage, { kind = 'normal', seats = [] } = {}) {
  if (!stage) return null;
  if (!(regionsOf(stage) || []).length) return null;
  if (kind === 'unite' && seats.length >= 2) {
    const unite = regionsOf(stage).find(r => r.role === 'unite');
    return unite ? [...unite.rect] : null;
  }
  if (kind === 'boss' || kind === 'hidden') {
    const boss = bossRegionOf(stage);
    return boss ? [...boss.rect] : null;
  }
  const ids = [...new Set((Array.isArray(seats) ? seats : []).map((s) => playerRegionId(stage, s)).filter((v) => v != null))];
  if (!ids.length) return null;
  if (ids.length >= 2) return unionRectOf(stage, ids);
  return regionRectOf(stage, ids[0]);
}

/**
 * The stage's boss region (`role: 'boss'`), or null. The official data has no "which regions the boss uses" field: the
 * third period's 最终攻势 field IS the boss region, so it is found by ROLE, never by a hard-coded id or rect.
 * @param {any} stage
 */
export function bossRegionOf(stage) {
  const list = regionsOf(stage) || [];
  return list.find((r) => r && r.role === 'boss' && Array.isArray(r.rect) && r.rect.length === 4) ?? null;
}

/**
 * The battle view of one region: its sub-stage, its frame (arena ↔ region-local) and the local rect the field covers.
 * @param {any} stage @param {number|null} regionId @returns {{ id: number, stage: any, frame: any, rect: any } | null}
 */
export function regionViewOf(stage, regionId) {
  if (!Number.isInteger(regionId)) return null;
  const sub = regionStage(stage, regionId);
  if (!sub) return null;
  const frame = regionFrame(stage, regionId);
  if (!frame) return null;
  return { id: regionId, stage: sub, frame, rect: { r0: 0, r1: frame.rows - 1, c0: 0, c1: frame.cols - 1 } };
}

/** The region a seat fights in, as a view; null for a stage without regions. */
export function regionViewForSeat(stage, seat = null) {
  return regionViewOf(stage, playerRegionId(stage, seat));
}

/**
 * A field cut to an explicit ARENA rect: `cropStage` + `cropFrame`, the same route/spawn rule as everywhere else. Used by
 * the fields whose region is not a player's (the boss region, a pair's union).
 * @param {{ stage: any, arenaRect: number[], routes?: any[]|null, spawns?: any[]|null, rect?: any|null,
 *   where?: string, log?: { warn?: (m: string) => void }|null }} o
 * @returns {{ arenaRect: number[], stage: any, rect: any, routes?: any[], spawns?: any[], clipRect?: any } | null}
 */
export function localizeRect({ stage, arenaRect = null, routes = null, spawns = null, rect = null, where = 'field', log = null } = {}) {
  if (!Array.isArray(arenaRect) || arenaRect.length !== 4) return null;
  const sub = cropStage(stage, arenaRect);
  if (!sub) return null;
  const frame = cropFrame(arenaRect);
  if (!frame) return null;
  const fields = localizeRoutesAndSpawns({ routes, spawns, frame, stageId: stage?.id, where, log });
  return {
    arenaRect: [...arenaRect],
    stage: sub,
    // the whole crop is the field
    rect: { r0: 0, r1: sub.size[0] - 1, c0: 0, c1: sub.size[1] - 1 },
    ...fields,
    ...(rect ? { clipRect: frame.localRect(rect) } : {}),
  };
}

/**
 * A field's battle options cut to `seat`'s region, or null when the stage is not composite (keep the caller's options)
 * or the region cannot be built.
 * @param {{ stage: any, seat?: number|null, routes?: any[]|null, spawns?: any[]|null, rect?: any|null,
 *   log?: { warn?: (m: string) => void }|null }} o
 * @returns {{ regionId: number, arenaRect: number[], stage: any, rect: any, routes?: any[], spawns?: any[],
 *   clipRect?: any } | null}
 */
export function localizeField({ stage, seat = null, routes = null, spawns = null, rect = null, log = null } = {}) {
  const view = regionViewForSeat(stage, seat);
  if (!view) return null;
  const frame = view.frame;
  const fields = localizeRoutesAndSpawns({ routes, spawns, frame, stageId: stage?.id, where: `region ${view.id}`, log });
  return {
    regionId: view.id,
    // the region's own rect — what the client needs to cut the same field (BattleSpec.stageRect)
    arenaRect: [frame.rect.r0, frame.rect.r1, frame.rect.c0, frame.rect.c1],
    stage: view.stage,
    rect: { ...view.rect },
    ...fields,
    // a field rect in arena coordinates (a boss window) is clipped into the region instead
    ...(rect ? { clipRect: frame.localRect(rect) } : {}),
  };
}

/**
 * The route/spawn half of a field's localisation — ONE implementation, shared by a single player's field (above) and a
 * pair field's union (below): translate each route into `frame`, drop the ones that start or end outside it, and drop the
 * spawns that name a dropped route while RENUMBERING the rest (a spawn left pointing at a removed index would fall back
 * to route 0 and quietly send its enemies down another lane).
 * @param {{ routes?: any[]|null, spawns?: any[]|null, frame: any, stageId?: string|null, where?: string,
 *   log?: { warn?: (m: string) => void }|null }} o
 * @returns {{ routes?: any[], spawns?: any[] }}
 */
export function localizeRoutesAndSpawns({ routes = null, spawns = null, frame = null, stageId = null, where = 'field', log = null } = {}) {
  if (!frame) return {};
  const outRoutes = [];
  /** old route index → new index, or null when that route lies outside this frame */
  const remap = new Map();
  (Array.isArray(routes) ? routes : []).forEach((route, i) => {
    const local = toLocalRoute(route, frame);
    if (!local) { remap.set(i, null); return; }
    remap.set(i, outRoutes.length);
    outRoutes.push(local);
  });
  let outSpawns = null;
  if (Array.isArray(spawns)) {
    outSpawns = [];
    for (const s of spawns) {
      if (!s || typeof s !== 'object') continue;
      const next = { ...s };
      if (next.route && typeof next.route === 'object') {
        // an explicit route travels with its spawn (and is dropped with it when it lies outside)
        const local = toLocalRoute(next.route, frame);
        if (!local) continue;
        next.route = local;
      } else if (Number.isInteger(next.routeIndex)) {
        const mapped = remap.has(next.routeIndex) ? remap.get(next.routeIndex) : next.routeIndex;
        if (mapped == null) continue;
        next.routeIndex = mapped;
      }
      outSpawns.push(next);
    }
  }
  // a field whose every route lies elsewhere fields no enemies at all: legitimate for a stage cut this way, but it is the
  // first thing to look at when a map change stops sending enemies, so it is named once in the log
  const routeCount = Array.isArray(routes) ? routes.length : 0;
  if (routeCount > 0 && outRoutes.length === 0) {
    log?.warn?.(`[regions] stage ${stageId ?? '?'} ${where}: none of its ${routeCount} route(s) lies in this field — the field has no enemies`);
  }
  return {
    ...(outRoutes.length ? { routes: outRoutes } : {}),
    ...(outSpawns ? { spawns: outSpawns } : {}),
  };
}

/**
 * A PAIR field (最终攻势 / 联防): both seats fight on one sub-stage cut to the UNION of their two regions.
 *
 * [ASSUMED] the union is the two player regions' bounding box — for m01's R0 ([0,6,0,19]) + R1 ([0,6,35,54]) a 7 × 55
 * strip whose middle 15 columns carry the arena's own (empty) glyphs. The rect itself is `shared/regions.js
 * unionRectOf(stage, regionIds)` — the very call the client's union view makes (`stageForField(stage, seat, { unionOf })`),
 * so the two sides cannot cut different fields. `cropStage`/`cropFrame` do the cut and the translation (server/sim/grid.js).
 * @param {{ stage: any, seats: number[], routes?: any[]|null, spawns?: any[]|null, rect?: any|null,
 *   log?: { warn?: (m: string) => void }|null }} o
 */
export function localizeMergedField({ stage, seats = [], routes = null, spawns = null, rect = null, log = null } = {}) {
  const ids = [...new Set((Array.isArray(seats) ? seats : []).map((s) => playerRegionId(stage, s)).filter((v) => v != null))];
  const box = ids.length ? unionRectOf(stage, ids) : null;
  if (!box) return null;
  const local = localizeRect({ stage, arenaRect: box, routes, spawns, rect, where: `regions ${ids.join('+')}`, log });
  return local ? { regionIds: ids, ...local } : null;
}



// ---------------------------------------------------------------------------------------------------------------
// The NORMAL field: the player's region PROJECTED into the canonical 19 × 21 board (owner's decision of 2026-11-09)
//
// The battle of a normal round runs the same projected stage the prep board uses (`shared/regions.js stageForField`,
// which places the region's deploy band on GEO.FIELD's rows). One geometry for prep and battle: the client keeps ONE
// board (19 × 21, content on the field band), the sim keeps 19 × 21 tile keys, and no second coordinate system exists.
// The raw region crop (`regionStage`, 7 × 20, region-local) is still what a PAIR field is built from, and `stageRect`
// still travels so the client can identify the cut — it just never has to apply one for a normal round.
//
// Routes and spawns are arena coordinates: they go through the projection's own shift, which is DERIVED from the
// projected stage (the region's own row text is located inside it) instead of recomputing stageForField's formula here —
// one rule, and a test pins the two together.

/** The region's shift into the projected board, read back from the projection itself: `{dr, dc}` or null. */
const SHIFT_CACHE = new WeakMap(); // stage → Map(seat → {dr, dc} | null)

export function projectedShiftOf(stage, seat = null) {
  const rect = regionRectOf(stage, playerRegionId(stage, seat));
  const projected = stageForField(stage, seat);
  if (!rect || !projected || projected === stage || !Array.isArray(projected.rows)) return null;
  let cache = SHIFT_CACHE.get(stage);
  if (!cache) SHIFT_CACHE.set(stage, (cache = new Map()));
  const key = Number.isInteger(seat) ? seat : null;
  if (cache.has(key)) return cache.get(key);
  const raw = stage && typeof stage.raw === 'object' && stage.raw ? stage.raw : stage;
  const srcRows = raw && Array.isArray(raw.rows) ? raw.rows : [];
  const rowAt = (r) => (typeof srcRows[r] === 'string' ? srcRows[r] : Array.isArray(srcRows[r]) ? srcRows[r].join('') : '');
  const [r0, r1, c0, c1] = rect;
  // every non-empty region row must land at the same (dr, dc): three of them are enough to be sure, and a map whose
  // slice is not found answers null (the caller then keeps its unprojected options rather than guessing)
  let found = null;
  for (let ar = r0; ar <= r1; ar++) {
    const line = rowAt(ar).slice(c0, c1 + 1);
    if (!line || !/[^.]/.test(line)) continue;
    let hit = null;
    for (let pr = 0; pr < projected.rows.length && !hit; pr++) {
      const pc = projected.rows[pr].indexOf(line);
      if (pc >= 0) hit = { dr: pr - (ar - r0), dc: pc };
    }
    if (!hit) continue;
    // every non-empty region row must land at the SAME (dr, dc); one that disagrees means the slice was ambiguous and the
    // answer is "unknown" (the caller then keeps the unprojected options instead of guessing a geometry)
    if (!found) found = hit;
    else if (found.dr !== hit.dr || found.dc !== hit.dc) return null;
  }
  cache.set(key, found);
  return found;
}

/**
 * A normal field's battle view: the projected 19 × 21 stage, its full rect, the routes/spawns shifted into it, plus the
 * arena rect for the client's own bookkeeping (`stageRect`). Null for a stage without regions (keep the caller's).
 * @param {{ stage: any, seat: number|null, routes?: any[]|null, spawns?: any[]|null, log?: { warn?: (m: string) => void }|null }} o
 */
export function projectedFieldOf({ stage, seat = null, routes = null, spawns = null, log = null } = {}) {
  const projected = stage && stageForField(stage, seat);
  if (!projected || projected === stage) return null;
  const shift = projectedShiftOf(stage, seat);
  if (!shift) return null;
  const rect = regionRectOf(stage, playerRegionId(stage, seat));
  if (!rect) return null;
  const [r0, r1, c0, c1] = rect;
  // the projection shifts region-local tiles by (dr, dc): the same frame shape localizeRoutesAndSpawns takes
  const frame = {
    rows: projected.size[0], cols: projected.size[1],
    contains: (r, c) => Number.isInteger(r) && Number.isInteger(c) && r >= r0 && r <= r1 && c >= c0 && c <= c1,
    toLocal: (r, c) => [r - r0 + shift.dr, c - c0 + shift.dc],
    localRect: (rc) => {
      if (!rc) return null;
      const lr0 = Math.max(rc.r0, r0), lr1 = Math.min(rc.r1, r1), lc0 = Math.max(rc.c0, c0), lc1 = Math.min(rc.c1, c1);
      if (lr0 > lr1 || lc0 > lc1) return null;
      return { r0: lr0 - r0 + shift.dr, r1: lr1 - r0 + shift.dr, c0: lc0 - c0 + shift.dc, c1: lc1 - c0 + shift.dc };
    },
  };
  // the wave template's routes are in the region's field frame (WAVE_ROUTE_ORIGIN): bring them to arena coordinates of
  // THIS seat's region first, then through the projection like everything else
  const arenaRoutes = Array.isArray(routes) ? routes.map((r) => waveRouteToArena(r, rect)) : routes;
  const arenaSpawns = Array.isArray(spawns)
    ? spawns.map((sp) => (sp && typeof sp === 'object' && sp.route && typeof sp.route === 'object' ? { ...sp, route: waveRouteToArena(sp.route, rect) } : sp))
    : spawns;
  const fields = localizeRoutesAndSpawns({ routes: arenaRoutes, spawns: arenaSpawns, frame, stageId: stage?.id, where: `region ${playerRegionId(stage, seat)} projected`, log });
  return {
    regionId: playerRegionId(stage, seat),
    arenaRect: [...rect],
    stage: projected,
    // the whole projected board: the region's content sits on it and nothing of it is clipped
    rect: { r0: 0, r1: projected.size[0] - 1, c0: 0, c1: projected.size[1] - 1 },
    ...fields,
  };
}

