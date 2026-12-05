import { T, areaAllies, allTargets, byPriority, castSlot, canCast, stepToward, hurt } from './helpers.js';
import { blockWeight, ep, skill } from './archetypes.js';
import { completeAbilities } from './native.js';
import { MOVE_SCALE } from '../../constants.js';

function kitAcceleration(ab, enemy) {
  const boar = enemy.defId === 'enemy_1309_mhboar_2';
  const prefix = boar ? 'Rush.mhboar_t[trigger]' : 'Rush.enemy_mmstck_t[trigger]';
  const interval = T(ab, prefix + '.interval') ?? 0.5;
  const cap = T(ab, prefix + '.trig_cnt') ?? 25;
  const acceleration = T(ab, prefix + '.move_speed') ?? 0.5;
  const state = { stacks: 0, attempts: 0, elapsed: 0, period: 0, strike: false, near: new Set() };
  const reset = battle => {
    state.stacks = 0; state.attempts = 0; state.elapsed = 0; state.period = 0; state.strike = false;
    battle.removeBuff(enemy, 'ab:acceleration');
  };
  return [boar && blockWeight(2), {
    blocked() { state.strike = true; },
    tick(battle, unit, ability, dt) {
      if (unit.s.flags.stun || unit.s.flags.bind || (boar && (unit.s.flags.freeze || unit.s.flags.levitate)) || unit.mem.hitByChainAt === battle.time) {
        reset(battle); return;
      }
      if (!unit.blockedBy) {
        state.elapsed += dt;
        state.period += dt;
        while (state.period >= interval && state.attempts < cap) {
          state.period -= interval;
          state.attempts++;
          if (state.elapsed >= (T(ab, 'Rush.mhboar_t_predelay.predelay') ?? 0)) state.stacks++;
        }
        battle.addBuff(unit, { key: 'ab:acceleration', mods: { moveMul: 1 + state.stacks * acceleration } });
      }
      if (boar) {
        const near = new Set(areaAllies(battle, unit, unit.x, unit.y, 0.5).filter(target => battle.grid.isLow(target.tileR, target.tileC)));
        for (const target of near) if (!state.near.has(target) && unit.moving) {
          hurt(battle, unit, target, unit.s.moveSpeed * (T(ab, 'Crash.atk_scale') ?? 800), 'phys');
        }
        state.near = near;
      }
    },
    attack(ctx, battle, unit) {
      if (!state.strike) return;
      const target = ctx.targets[0];
      const dealt = target?.alive && hurt(battle, unit, target, unit.s.moveSpeed * (T(ab, 'FirstAttack.atk_scale') ?? 550), boar ? 'phys' : 'arts', { canDodge: true });
      if (!boar || dealt > 0) reset(battle);
    },
  }];
}

function kitSailor(ab) {
  return [ep('neural', T(ab, '1.attack@ep_damage_ratio') ?? 0.3), { iv: 0.1, tick(battle, enemy) {
    const tile = battle.grid.tile(enemy.tileR, enemy.tileC);
    if (!/bridge|suspension/.test(tile.key ?? '') && !(enemy.mem.cannonBoostUntil > battle.time)) return;
    battle.addBuff(enemy, { key: 'ab:sailorSpeed', duration: T(ab, 'MoveSpeedUp.speed_up_duration') ?? 1,
      refresh: 'replace', mods: { moveMul: 1 + (T(ab, 'MoveSpeedUp.move_speed') ?? 2) }, visible: true });
  } }];
}

function kitFestivalBalloon(ab) {
  completeAbilities(ab);
  return [{ spawn(battle, enemy) { enemy.counted = false; }, death(ctx, battle, enemy) {
    if (ctx.reason !== 'killed') return;
    for (const device of battle.units) {
      if (!device.alive || !device.mem.carnival || !(device.defId === 'trap_186_cnvfwks' || /firework|fwrkt/.test(device.defId))) continue;
      battle.heal({ source: enemy, target: device, amount: device.s.maxHp * (T(ab, 'heal.hp_ratio') ?? 0.03) });
    }
  } }];
}

// 帕拉杜利斯 locks a point on starting the rush, then resumes its ordinary route.
// Its native record provides the cooldown and impact scales. No separate chase
// speed was recovered, so use the unit's current movement speed [ASSUMED].
function kitPaladulis(ab, enemy) {
  completeAbilities(ab);
  let charge, blockedUntil = 0;
  const key = 'ab:paladulisRush';
  const direction = () => {
    const next = enemy.route?.pts?.[enemy.route.ptIdx];
    if (!next) return { dx: enemy.facing, dy: 0 };
    const dx = next.x - enemy.x, dy = next.y - enemy.y;
    return Math.abs(dx) >= Math.abs(dy) ? { dx: Math.sign(dx) || enemy.facing, dy: 0 } : { dx: 0, dy: Math.sign(dy) };
  };
  // Rushes bypass ordinary pathfinding. Use the same passability rules for sight and movement.
  const clearSteps = (battle, dx, dy, limit = Infinity) => {
    const row = enemy.tileR, col = enemy.tileC;
    let steps = 0;
    while (steps < limit && battle.grid.groundPassable(row + (steps + 1) * dy, col + (steps + 1) * dx)) steps++;
    return steps;
  };
  const targetAhead = (battle, { dx, dy }) => {
    const limit = clearSteps(battle, dx, dy);
    return byPriority(enemy, allTargets(battle, enemy).filter(target =>
      !target.isFlying && (dx ? target.tileR === enemy.tileR : target.tileC === enemy.tileC)
      && (target.x - enemy.x) * dx + (target.y - enemy.y) * dy > 0
      && (target.tileC - enemy.tileC) * dx + (target.tileR - enemy.tileR) * dy <= limit))[0];
  };
  const finish = battle => {
    charge = null;
    enemy.moving = false;
    if (enemy.route) enemy.route.pts = null;
    battle.removeBuff(enemy, key);
  };
  return [skill(ab.sk.rush, battle => {
    const dir = direction();
    const target = targetAhead(battle, dir);
    charge = { ...dir, x: target.tileC, y: target.tileR, inPlay: false };
    battle.addBuff(enemy, { key, flags: { noMove: true, unblockable: true, disarm: true } });
  }, { cond: battle => !charge && !enemy.blockedBy && battle.time >= blockedUntil && !!targetAhead(battle, direction()) }), {
    tick(battle, unit, state, dt) {
      if (!charge || !canCast(unit, false, battle) || unit.s.flags.bind) return;
      if (unit.s.flags.inPlay || unit.findBuff('inPlay')) charge.inPlay = true;
      const { dx, dy } = charge;
      const remaining = charge.inPlay ? Infinity : (charge.x - unit.tileC) * dx + (charge.y - unit.tileR) * dy;
      if ((dx ? unit.tileR !== charge.y : unit.tileC !== charge.x) || remaining < 0) {
        finish(battle); return;
      }
      // A device can become an obstacle during the rush. Stop inside the final open tile.
      const steps = clearSteps(battle, dx, dy, remaining);
      const end = steps < remaining ? steps + 0.49 : steps;
      const arrived = stepToward(unit, unit.tileC + end * dx, unit.tileR + end * dy, unit.s.moveSpeed * MOVE_SCALE * dt);
      unit.moving = !arrived;
      if (!charge.inPlay) {
        const victim = areaAllies(battle, unit, unit.x, unit.y, 0.45).find(target =>
          !target.isFlying && target.tileR === unit.tileR && target.tileC === unit.tileC
          && battle.grid.groundPassable(target.tileR, target.tileC));
        if (victim) battle.dealDamage({ source: unit, target: victim, amount: unit.s.atk * T(ab, 'CollideChar.atk_scale_collide'),
          type: 'phys', applyWay: 'NONE', tags: ['enemyAbility'] });
        if (!arrived && !victim) return;
        castSlot(battle, unit, ab.sk.rushEndNormal);
      } else {
        if (!arrived) return;
        const crash = ab.sk.rushEndAdvance;
        castSlot(battle, unit, crash);
        battle.dealDamage({ source: unit, target: unit, amount: unit.s.atk * crash.bb.atk_scale_pure,
          type: 'true', applyWay: 'NONE', tags: ['enemyAbility'] });
        if (unit.alive) battle.applyStatus(unit, 'stun', { source: unit, duration: crash.bb.stun });
        blockedUntil = battle.time + crash.bb.stun + crash.bb.cooldown;
      }
      finish(battle);
    },
  }];
}

export const MOVEMENT_KITS = Object.freeze({
  enemy_1309_mhboar_2: kitAcceleration,
  enemy_1413_mmstck: kitAcceleration,
  enemy_10040_cnvbln: kitFestivalBalloon,
  enemy_10043_sailor: kitSailor,
  enemy_10163_mnctur_2: kitPaladulis,
});
