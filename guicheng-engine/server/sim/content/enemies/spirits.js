import { sin, cos } from '../../detmath.js';
import { dirVec } from '../../dir.js';
import { areaAllies, allTargets, byPriority, canCast } from './helpers.js';
import { skill } from './archetypes.js';

const SOUL = 'enemy_1428_lrsoul';
const LASER_TIME = 7.8;

function collect(battle, enemy, state) {
  if (state.charges >= 3) return;
  for (const soul of battle.enemiesInRadius(enemy.x, enemy.y, 0.25)) {
    if (soul.defId !== SOUL || !soul.alive || soul.hidden || soul.isFlying) continue;
    battle._remove(soul, 'absorbed');
    if (++state.charges === 3) break;
  }
}

const aligned = (battle, enemy) => allTargets(battle, enemy).filter(target =>
  target.tileR === enemy.tileR || target.tileC === enemy.tileC);

function kitLaser(ab) {
  const laser = ab.sk.Laser;
  const state = { charges: 0, beam: null };
  const key = 'ab:soulLaser';
  return [{
    spawn(battle, enemy) { enemy.profile.canTarget = target => !target.isFlying; },
    tick(battle, enemy, ability, dt) {
      collect(battle, enemy, state);
      const beam = state.beam;
      if (!beam) return;
      beam.time += dt;
      if (beam.time > LASER_TIME || !canCast(enemy, false, battle)) {
        state.beam = null;
        battle.removeBuff(enemy, key);
        return;
      }
      if (beam.time + 1e-9 < beam.pulse) return;
      const bonus = Math.min(beam.cap, beam.pulse * laser.bb.atk_step);
      battle.addBuff(enemy, { key, flags: { noMove: true, disarm: true }, mods: { atkPct: bonus } });
      beam.pulse++;
      for (const victim of areaAllies(battle, enemy, enemy.x, enemy.y, battle.grid.cols + battle.grid.rows)) {
        const x = victim.x - enemy.x, y = victim.y - enemy.y;
        if (x * beam.dx + y * beam.dy < 0 || Math.abs(x * beam.dy - y * beam.dx) > 0.325) continue;
        battle.dealDamage({ source: enemy, target: victim, amount: enemy.s.atk * laser.bb.atk_scale,
          type: 'arts', attackType: 'BUFF', dodgeMode: 'ignore', tags: ['enemyAbility', 'periodic'] });
      }
    },
  }, skill(laser, (battle, enemy) => {
    const target = byPriority(enemy, aligned(battle, enemy))[0];
    const horizontal = target.tileR === enemy.tileR;
    const dx = horizontal ? Math.sign(target.x - enemy.x) || enemy.facing : 0;
    const dy = horizontal ? 0 : Math.sign(target.y - enemy.y);
    state.beam = { dx, dy, time: 0, pulse: 1, cap: state.charges * laser.bb.atk_ladder };
    state.charges = 0;
    battle.addBuff(enemy, { key, flags: { noMove: true, disarm: true } });
    battle.fx('beam', { from: enemy.id, to: target.id, x: enemy.x, y: enemy.y, kind: 'arts', dur: LASER_TIME });
  }, { cond: (battle, enemy) => state.charges > 0 && !state.beam && aligned(battle, enemy).length > 0,
    turn: { clip: LASER_TIME } })];
}

function kitOrbit(ab) {
  const ability = ab.sk.summonFireball;
  const state = { charges: 0, orbs: [] };
  return [{
    tick(battle, enemy, kit, dt) {
      collect(battle, enemy, state);
      for (let i = state.orbs.length - 1; i >= 0; i--) {
        const orb = state.orbs[i];
        orb.angle += dt * (50 * Math.PI / 180);
        const x = enemy.x + 0.9 * (orb.dx * cos(orb.angle) - orb.dy * sin(orb.angle));
        const y = enemy.y + 0.9 * (orb.dx * sin(orb.angle) + orb.dy * cos(orb.angle));
        const victim = areaAllies(battle, enemy, x, y, 0.45)[0];
        if (!victim) continue;
        battle.dealDamage({ source: enemy, target: victim, amount: enemy.s.atk * ability.bb.atk_scale,
          type: 'arts', attackType: 'SPLASH', dodgeMode: 'ignore', tags: ['enemyAbility'] });
        battle.fx('explode', { x, y, r: 0.45, id: enemy.id, kind: 'arts' });
        state.orbs.splice(i, 1);
      }
    },
  }, skill(ability, (battle, enemy) => {
    --state.charges;
    const [dy, dx] = dirVec(enemy.dir);
    state.orbs.push({ dx, dy, angle: 0 });
  }, { cond: () => state.charges > 0 && state.orbs.length < ability.bb.max_projectile_count })];
}

export const SPIRIT_KITS = {
  enemy_1429_lrwzrd: kitLaser,
  enemy_1429_lrwzrd_2: kitLaser,
  enemy_1431_lrmzrd: kitOrbit,
  enemy_1431_lrmzrd_2: kitOrbit,
};
