// server/sim/content/enemies/arclight.js — the 弧光行动 enemies 危机合约「弧光作战」brought in (2026-11-05: data/enemies.json,
// level 0 of the official enemy_database, abilities from the handbook) and their part of KITS (content/enemies.js).
// Numbers come from their talent blackboards; the season's tags that change them are read from battle.cx.arc
// (server/sim/crisisArc.js; flags.crisis.arc — absent outside the season). The rest of the crew is older:
// 弧光锋卫 (leaders.js), 弧光镜卫 / 镜卫长 (special.js kitDefDecay), 军用猎狗 (stats only); 莱茵生命高级工程科成员 is a
// plain ranged caster (STATS_ONLY).

import { T, hurt, areaAllies, spawnChildren, remainingRoute, canCast } from './helpers.js';
import { blockWeight } from './archetypes.js';
import { areaSelectable } from '../../targeting.js';
import { LEADER_KITS } from './leaders.js';

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const arcOf = (b) => (b && b.cx && b.cx.arc) || null;
const tsOf = (b) => (b && b.cx ? num(b.cx.ts, 2) : 2);
const POLICE = 'enemy_1333_cbbgen';
const TERM = 'enemy_1332_cbterm';

/** Is ally `u` standing on a 重力按钮 (stage legend `gravity`, content/devices.js installGravity)? */
function onGravityButton(b, u) {
  const legend = b.stage?.legend || b.stage?.raw?.tiles || {};
  const t = b.grid.tile(u.tileR, u.tileC);
  const g = t && legend[t.glyph];
  return !!(g && typeof g.gravity === 'string');
}

/**
 * 特里蒙城防军 / “交通警察” (PRTS 天赋 ReduceBlockCnt): an attack that lands on an operator lowers its block by
 * `normal_block_cnt` (−1) for `duration` (3) s. Owner 2026-11-06: one debuff, never more (any number of them hitting the
 * same operator keep one −1, the timer refreshed), and an operator on a gravity button is not touched (the official
 * `tile_block_cnt` 0 there is not used). The blocks it can no longer hold are released by the engine (ai.js
 * enforceBlockCapacity).
 */
function reduceBlock(ab) {
  const down = T(ab, 'ReduceBlockCnt.normal_block_cnt') ?? -1, dur = T(ab, 'ReduceBlockCnt.duration') ?? 3;
  return {
    dealt(c, b) {
      const t = c.target;
      if (!t || !t.alive || t.side !== 'ally' || t.kind === 'device' || !(dur > 0) || !(down < 0)) return;
      if (onGravityButton(b, t)) return;
      b.addBuff(t, { key: 'ab:blockDown', refresh: 'replace', duration: dur, mods: { blockCnt: Math.max(-1, down) } });
    },
  };
}

/** “交通警察” (天赋 Invisible): 隐匿 and move speed ×move_speed for its first invisible_duration s. */
function earlyStealth(ab) {
  const dur = T(ab, 'Invisible.invisible_duration') ?? 0, mv = T(ab, 'Invisible.move_speed') ?? 1;
  return {
    spawn(b, e) {
      if (dur > 0) b.addBuff(e, { key: 'ab:invisible', duration: dur, flags: { stealth: true }, ...(mv !== 1 ? { mods: { moveMul: mv } } : {}) });
    },
  };
}

/**
 * “肇事者”量产型: blocked only by a blocker of block ≥ 3; unblocked, every ground operator it runs into takes
 * ATK × rush_damage + current move speed × atk_scale physical damage — once per contact (the next one after it has left
 * that operator's tile). Gravity's speed counts (content/devices.js: 顺重力 ×2.4 for its weight 3). 连环事故: a stun too.
 */
const RUSH_REACH = 0.5;
function kitCbRush(ab) {
  const k = T(ab, 'Rush.rush_damage') ?? 0, scale = T(ab, 'Rush.atk_scale') ?? 0;
  return [blockWeight(3), {
    spawn(b, e, a) { a.touch = new Set(); },
    tick(b, e, a) {
      if (e.blockedBy || e.hidden || !e.moving) { a.touch.clear(); return; }
      const now = new Set();
      for (const u of areaAllies(b, e, e.x, e.y, RUSH_REACH)) {
        if (u.isFlying || !u.ground || u.kind === 'device') continue;
        now.add(u.id);
        if (a.touch.has(u.id)) continue;
        const amount = e.s.atk * k + e.s.moveSpeed * scale;
        hurt(b, e, u, amount, 'phys', { tags: ['rush'] });
        const stun = arcOf(b) && arcOf(b).rushStun;
        if (stun && u.alive) b.applyStatus(u, 'stun', { duration: num(stun.stun) * tsOf(b), source: e });
        b.fx('explode', { x: u.x, y: u.y, r: 0.5, kind: 'rush', id: e.id });
      }
      a.touch = now;
    },
  }];
}

/**
 * “十字路口”量产型: no normal attack and it never stops for one; every FourDir.interval (1) s it fires up, down, left and
 * right — the first operator within FourDir.range (1.2) tiles of each line takes ATK × FourDirAttack (0.5) arts
 * (全向信号: every one within `range` tiles of the lines) — and every operator within Close.radius (0.7) takes ATK ×
 * CloseAttack (1) arts. Not displaced (失衡免疫).
 */
const LINES = [[0, -1], [0, 1], [-1, 0], [1, 0]];
function kitCbSisy(ab) {
  const iv = T(ab, 'FourDir.interval') ?? 1, range = T(ab, 'FourDir.range') ?? 1.2;
  const line = T(ab, 'AttackTrigger.attack@FourDirAttack') ?? 0.5, close = T(ab, 'AttackTrigger.attack@CloseAttack') ?? 1;
  const radius = T(ab, 'Close.radius') ?? 0.7;
  return [{
    iv: iv > 0 ? iv : 1,
    spawn(b, e) {
      e.profile.noAttack = true;
      b.addBuff(e, { key: 'ab:noDisplace', flags: { noDisplace: true }, persist: true });
    },
    tick(b, e) {
      if (!canCast(e, false, b)) return;
      const beam = arcOf(b) && arcOf(b).sisyBeam;
      const reach = beam ? Math.max(range, num(beam.range, range)) : range;
      const near = new Set();
      for (const u of areaAllies(b, e, e.x, e.y, radius)) if (!u.isFlying && u.kind !== 'device') near.add(u);
      for (const [dr, dc] of LINES) {
        const hits = [];
        for (const u of b.allies()) {
          if (!u.alive || u.kind === 'device' || !areaSelectable(e, u)) continue;
          const along = dc ? (u.x - e.x) * dc : (u.y - e.y) * dr, off = dc ? Math.abs(u.y - e.y) : Math.abs(u.x - e.x);
          if (along > 1e-9 && along <= reach + 1e-9 && off < 0.5) hits.push([along, u]);
        }
        hits.sort((p, q) => p[0] - q[0] || p[1].id - q[1].id);
        for (const [, u] of beam ? hits : hits.slice(0, 1)) hurt(b, e, u, e.s.atk * line, 'arts', { tags: ['fourDir'] });
        b.fx('explode', { x: e.x + dc * reach / 2, y: e.y + dr * reach / 2, r: 0.3, kind: 'fourDir', id: e.id });
      }
      for (const u of near) hurt(b, e, u, e.s.atk * close, 'arts', { tags: ['closeAttack'] });
    },
  }];
}

/**
 * “交通亭”量产型: blocked only by a blocker of block ≥ 4; each damage instance it takes lowers its DEF by passive.def /
 * max_stack_cnt and its RES by passive.magic_resistance / max_stack_cnt (110 stacks; 出厂标准: at most `max`). Destroyed
 * (not silenced): Boom.delay (1) s later it blows up — every operator within Boom.radius (1.25) takes ATK × atk_scale (2)
 * physical (计划报废 ×mul) — and Eject.delay (1.1) s later a “交通警察” jumps out where it stood. 固件更新: the first
 * one destroyed also comes back there once at `hp` of its life (that one does not come back, and pays nothing).
 */
function kitCbTerm(ab) {
  const stacks = T(ab, 'passive.max_stack_cnt') ?? 0, def = T(ab, 'passive.def') ?? 0, res = T(ab, 'passive.magic_resistance') ?? 0;
  const scale = T(ab, 'Boom.atk_scale') ?? 0, r = T(ab, 'Boom.radius') ?? 1.25, boomAt = T(ab, 'Boom.delay') ?? 1, ejectAt = T(ab, 'Eject.delay') ?? 1.1;
  const police = ab.tS['passive.enemy_key'] || POLICE;
  return [blockWeight(4), {
    taken(c, b, e) {
      if (!(stacks > 0)) return;
      const spec = arcOf(b) && arcOf(b).termSpec;
      const max = spec ? Math.min(stacks, Math.max(0, Math.trunc(num(spec.max, stacks)))) : stacks;
      if (max > 0) b.addBuff(e, { key: 'ab:defDecay', refresh: 'stack', stacks: 1, maxStacks: max, persist: true, mods: { defFlat: def / stacks, resFlat: res / stacks } });
    },
    death(c, b, e) {
      if (c.reason !== 'killed') return;
      const arc = arcOf(b) || {};
      const x = e.x, y = e.y, atk = e.s.atk, silenced = !!e.s.flags.silence;
      const route = remainingRoute(e), mods = e.mods || null;
      const mul = arc.termBoom ? num(arc.termBoom.mul, 1) : 1;
      if (!silenced && scale > 0) {
        b.after(boomAt, () => {
          if (b.finished) return;
          b.fx('explode', { x, y, r, kind: 'deathBoom', id: e.id });
          for (const u of areaAllies(b, e, x, y, r)) if (!u.isFlying) hurt(b, e, u, atk * scale * mul, 'phys', { tags: ['deathBoom'] });
        }, { holdsBattle: true });
      }
      b.after(ejectAt, () => {
        if (b.finished) return;
        spawnChildren(b, e, police, 1, { pos: [y, x], route });
        if (arc.termReboot && !(mods && mods.arcRebooted)) {
          const again = { ...(mods || {}), hpMul: num(mods && mods.hpMul, 1) * num(arc.termReboot.hp, 0.5), arcRebooted: true, crisisNoReward: true };
          spawnChildren(b, e, TERM, 1, { pos: [y, x], route, mods: again });
        }
      }, { holdsBattle: true });
    },
  }];
}

export const ARCLIGHT_KITS = Object.freeze({
  enemy_1328_cbjedi_2: LEADER_KITS.enemy_1328_cbjedi,                // 弧光锋卫长 · bleeds while 失衡 (as 弧光锋卫)
  enemy_1326_cbagen: (ab) => [reduceBlock(ab)],                      // 特里蒙城防军 · its hit: block −1, once (not on a gravity button)
  enemy_1333_cbbgen: (ab) => [earlyStealth(ab), reduceBlock(ab)],    // “交通警察” · 4 s stealth ×1.1 speed; block −1 / 0
  enemy_1330_cbrush: kitCbRush,                                      // “肇事者”量产型 · block ≥ 3; runs operators down
  enemy_1331_cbsisy: kitCbSisy,                                      // “十字路口”量产型 · four lines + close arts, walking
  enemy_1332_cbterm: kitCbTerm,                                      // “交通亭”量产型 · block ≥ 4; DEF/RES decay; blast + police
  // R-11突击动力装甲（“唤醒”第二形态唤起，2026-11-06）· 同时攻击四个目标，每次 Passive.attack@ranged.atk_scale 倍攻击
  enemy_1256_lyacpa: (ab) => [{ spawn(b, e) { e.profile.maxTargets = 4; e.profile.atkScale = T(ab, 'Passive.attack@ranged.atk_scale') ?? 0.5; } }],
});
