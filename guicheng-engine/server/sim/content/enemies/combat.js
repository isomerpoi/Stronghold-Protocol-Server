import { T, areaAllies, areaAlliesInTiles, targetsNear, hurt, castSlot, canCast } from './helpers.js';
import { skill, deathBoom } from './archetypes.js';
import { straightClear } from '../../grid.js';
import { completeAbilities } from './native.js';

function alignedTargets(battle, enemy) {
  return targetsNear(battle, enemy, Math.max(battle.grid.rows, battle.grid.cols))
    .filter(unit => Math.abs(unit.x - enemy.x) <= 0.3 || Math.abs(unit.y - enemy.y) <= 0.3)
    .filter(unit => straightClear(battle.grid, enemy.x, enemy.y, { x: unit.tileC, y: unit.tileR }))
    .sort((a, b) => (a.x - enemy.x) ** 2 + (a.y - enemy.y) ** 2 - (b.x - enemy.x) ** 2 - (b.y - enemy.y) ** 2);
}

function kitRapidCrossbow(ab, enemy) {
  completeAbilities(ab);
  const skillData = ab.sk.CrossAttack ?? ab.sk.CrossBomb;
  const bombs = !!ab.sk.CrossBomb;
  return [{ hitIn(ctx, battle, unit) {
    if (!unit.blockedBy && ['phys', 'arts'].includes(ctx.dmg.type)) ctx.dmg.mul *= 1 - (T(ab, 'DmgResist.damage_resistance') ?? 0);
  } }, skill(skillData, (battle, unit) => {
    const target = alignedTargets(battle, unit)[0];
    if (!target) return;
    const horizontal = Math.abs(target.y - unit.y) <= 0.3;
    const direction = Math.sign(horizontal ? target.x - unit.x : target.y - unit.y);
    const count = skillData.bb.times ?? 3;
    battle.addBuff(unit, { key: 'ab:crossVolley', duration: 1, flags: { noMove: true, disarm: true } });
    for (let index = 0; index < count; index++) battle.after(index * 0.2, () => {
      if (!unit.alive || !canCast(unit, true, battle)) return;
      const next = alignedTargets(battle, unit).find(candidate => horizontal
        ? Math.abs(candidate.y - unit.y) <= 0.3 && Math.sign(candidate.x - unit.x) === direction
        : Math.abs(candidate.x - unit.x) <= 0.3 && Math.sign(candidate.y - unit.y) === direction);
      if (!next) return;
      battle.addProjectile({ from: unit, target: next, speed: 12, visual: 'enemy', source: unit, onHit(ctx) {
        if (!ctx.target?.alive) return;
        const selected = bombs ? areaAllies(battle, unit, ctx.target.x, ctx.target.y, skillData.bb.projectile_range ?? 1.1) : [ctx.target];
        for (const victim of selected) hurt(battle, unit, victim, unit.s.atk * (skillData.bb.atk_scale ?? 1), 'phys', { canDodge: !bombs });
      } });
    }, { owner: unit });
  }, { sil: true, cond: (battle, unit) => !unit.blockedBy && alignedTargets(battle, unit).length > 0,
    turn: { atk: true, clip: 1, own: true } })];
}

function kitSnowball(ab) {
  return [{
    spawn(battle, enemy, state) {
      state.first = true;
      enemy.base.rangeRadius = enemy.def.raw?.stats?.rawRangeRadius ?? 2.5;
      enemy.profile.melee = false;
    },
    before(ctx, battle, enemy, state) {
      state.throwing = state.first && !enemy.blockedBy;
      enemy.profile.atkScale = state.throwing ? T(ab, 'FirstAttack.attack@first_atk_scale') ?? 1.5 : 1;
    },
    attack(ctx, battle, enemy, state) {
      if (!state.throwing) return;
      state.first = false;
      const target = ctx.targets[0];
      if (target) for (const unit of areaAlliesInTiles(battle, enemy, target.tileR, target.tileC, 'plus', 1)) {
        if (unit !== target) hurt(battle, enemy, unit, enemy.s.atk * (T(ab, 'FirstAttack.attack@first_atk_scale') ?? 1.5), 'phys');
      }
      enemy.profile.melee = true;
      enemy.base.rangeRadius = 0;
    },
  }];
}

function kitSprayCan(ab) {
  return [deathBoom({ scale: T(ab, 'Boom.atk_scale') ?? 1, type: 'arts', r: 1.55,
    status: { key: 'cold', dur: T(ab, 'Boom.freeze') ?? 10 }, sil: true }), {
    before(ctx, battle, enemy) { enemy.base.bat = (T(ab, 'Boom.attack@cooldown') ?? 4) + (T(ab, 'Boom.attack@attack_cd') ?? 3); enemy.markDirty(); },
    attack(ctx, battle, enemy) {
      const targets = ctx.targets.slice();
      const count = T(ab, 'Boom.attack@times') ?? 3;
      for (let index = 1; index < count; index++) battle.after(index * (T(ab, 'Boom.attack@cooldown') ?? 4) / (count - 1), () => {
        if (!enemy.alive || !canCast(enemy, false, battle)) return;
        for (const target of targets) if (target.alive) hurt(battle, enemy, target, enemy.s.atk, 'arts', { canDodge: true });
      }, { owner: enemy });
    },
    death(ctx, battle, enemy) {
      if (ctx.reason !== 'killed' || enemy.s.flags.silence) return;
      for (const heater of battle.units) if (heater.alive && (heater.defId === 'trap_137_winfire' || /heater/.test(heater.defId)) && Math.abs(heater.tileR - enemy.tileR) <= 1 && Math.abs(heater.tileC - enemy.tileC) <= 1) {
        heater.mem.extinguished = true;
        heater.mem.lit = false;
        battle.removeBuff(heater, 'device:heating');
        battle.fx('phase', { id: heater.id, x: heater.x, y: heater.y, kind: 'extinguished' });
      }
    },
  }];
}

function kitFirstBlockStrike(ab) {
  return [{
    spawn(battle, enemy, state) { state.power = true; },
    blocked(ctx, battle, enemy, state) { state.power = true; },
    before(ctx, battle, enemy, state) {
      if (!state.power || enemy.s.flags.silence) return;
      state.power = false;
      castSlot(battle, enemy, ab.sk.PowerHit);
      battle.addBuff(enemy, { key: 'ab:firstBlockStrike', duration: 0.1, mods: { atkPct: ab.sk.PowerHit.bb.atk } });
    },
    hitOut(ctx) {
      if (ctx.dmg.isAttack && ['trap_141_sheltr', 'trap_183_sheltk'].includes(ctx.target.defId)
        && !ctx.target.mem.fortified && !ctx.target.skill?.active) ctx.dmg.mul *= T(ab, 'DmgUp.sheltr_atk_scale');
    },
    attack(ctx, battle, enemy) { battle.removeBuff(enemy, 'ab:firstBlockStrike'); },
  }];
}

function kitBlinkHunter(ab) {
  const teleport = ab.sk.Blink;
  return [{ taken(ctx, battle, enemy, state) {
    const skillTime = enemy.mem.ab.skillTime ?? 0;
    if (!ctx.dmg?.isAttack || !ctx.source?.alive || ctx.source.side !== 'ally' || skillTime + 1e-9 < (state.ready ?? 0)) return;
    if (!canCast(enemy, true, battle) || ctx.source.isFlying) return;
    const source = ctx.source;
    const candidates = [];
    for (let row = source.tileR - 1; row <= source.tileR + 1; row++) for (let col = source.tileC - 1; col <= source.tileC + 1; col++) {
      if (battle.grid.groundPassable(row, col)) candidates.push({ row, col, distance: (row - source.y) ** 2 + (col - source.x) ** 2 });
    }
    const point = candidates.sort((a, b) => a.distance - b.distance || a.row - b.row || a.col - b.col)[0];
    if (!point) return;
    state.ready = skillTime + (teleport.bb.cooldown ?? teleport.cd);
    castSlot(battle, enemy, teleport);
    battle._unblock(enemy);
    enemy.x = point.col; enemy.y = point.row;
    if (enemy.route) enemy.route.pts = null;
    battle.fx('blink', { id: enemy.id, x: enemy.x, y: enemy.y, kind: 'hunter' });
  } }];
}

function kitFourBombs(ab) {
  const throwBombs = (battle, enemy, state) => {
    if (!state.armed || state.used || enemy.blockedBy || !canCast(enemy, true, battle) || !alignedTargets(battle, enemy).length) return;
    state.used = true;
    state.armed = false;
    const bomb = ab.sk.Bomb;
    castSlot(battle, enemy, bomb);
    let remaining = 4;
    const finish = () => { if (--remaining === 0) battle.off(collision); };
    const collision = battle.on('projectileStep', ctx => {
      const projectile = ctx.projectile;
      if (projectile.data?.bombOwner !== enemy.id) return;
      const target = areaAllies(battle, enemy, projectile.x, projectile.y, 0.3)[0];
      if (!target) return;
      ctx.cancel = true;
      for (const unit of areaAllies(battle, enemy, projectile.x, projectile.y, bomb.bb.projectile_range)) {
        hurt(battle, enemy, unit, enemy.s.atk * bomb.bb.atk_scale, 'phys', { tags: ['splash'] });
      }
      battle.fx('explode', { x: projectile.x, y: projectile.y, r: bomb.bb.projectile_range, kind: 'bomb' });
      finish();
    });
    battle.after(10.1, () => battle.off(collision));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const to = { x: dx > 0 ? battle.rect.c1 + 0.5 : dx < 0 ? battle.rect.c0 - 0.5 : enemy.x,
        y: dy > 0 ? battle.rect.r1 + 0.5 : dy < 0 ? battle.rect.r0 - 0.5 : enemy.y };
      battle.addProjectile({ from: enemy, to, speed: 8, visual: 'enemy', source: enemy,
        data: { bombOwner: enemy.id }, onHit: finish });
    }
    battle.removeBuff(enemy, 'ab:bombReady');
    battle.addBuff(enemy, { key: 'ab:unburdened', persist: true, mods: {
      moveFlat: T(ab, 'Light.move_speed') ?? 0.7, massFlat: T(ab, 'Light.mass_level') ?? -2 } });
  };
  return [{ sil: true,
    taken(ctx, battle, enemy, state) {
      if (state.used || state.armed || enemy.blockedBy || !(ctx.amount > 0) || !enemy.alive) return;
      state.armed = true;
      battle.addBuff(enemy, { key: 'ab:bombReady', persist: true, flags: { disarm: true, unblockable: true } });
      throwBombs(battle, enemy, state);
    },
    tick: throwBombs,
  }];
}

export const COMBAT_KITS = Object.freeze({
  enemy_1385_winbom: kitSprayCan,
  enemy_1385_winbom_2: kitSprayCan,
  enemy_1388_wingnt: kitSnowball,
  enemy_1388_wingnt_2: kitSnowball,
  enemy_1403_gunsho: kitRapidCrossbow,
  enemy_1403_gunsho_2: kitRapidCrossbow,
  enemy_1405_boomer_2: kitFourBombs,
  enemy_1406_chghmr: kitFirstBlockStrike,
  enemy_1409_bdguad_2: kitRapidCrossbow,
  enemy_2135_shkrbt: kitBlinkHunter,
});
