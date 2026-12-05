import { T, areaAllies, areaAlliesInTiles, targetsNear, byPriority, hurt, castSlot } from './helpers.js';
import { blockWeight, skill } from './archetypes.js';
import { PROJECTILE_SPEEDS } from '../../constants.js';

// Loaded rounds use a different attack from the empty weapon. Keep their effect on
// the projectile itself so using the last round cannot change an in-flight hit.
function kitPathfinder(ab, enemy) {
  const gunner = ab.key === 'enemy_1216_cansld';
  const courier = ab.key === 'enemy_1219_mtrbty';
  const sniper = !gunner && !courier;
  const scale = T(ab, 'shotbuff.attack@headshot_atk_scale') ?? 1;
  const trapBonus = T(ab, 'shotbuff.attack@headshot_trapdamage') ?? 0;
  const maxAmmo = enemy.def.raw.sp?.maxSp ?? (gunner ? 2 : 1);
  return [{
    spawn(battle, unit) {
      ab.ammo = Math.min(maxAmmo, enemy.def.raw.sp?.initSp ?? maxAmmo);
      unit.profile.melee = !sniper && ab.ammo < 1;
      if (courier) unit.profile.canTarget = target => !target.isFlying;
    },
    before(ctx, battle, unit) {
      unit.profile.deferHit = ab.ammo >= 1;
      if (!courier || !unit.profile.deferHit || unit.blockedBy || !ctx.targets[0]?.alive) return;
      const candidates = targetsNear(battle, unit, unit.base.rangeRadius + 0.25)
        .filter(target => !target.isFlying && !target.findBuff('ab:courierDisarm'));
      if (candidates.length) ctx.targets = byPriority(unit, candidates).slice(0, 1);
    },
    attack(ctx, battle, unit) {
      if (!unit.profile.deferHit) return;
      ab.ammo = Math.max(0, ab.ammo + (T(ab, 'shotbuff.attack@headshot_sp') ?? -1));
      unit.profile.melee = !sniper && ab.ammo < 1;
      const target = ctx.targets[0];
      if (!target) return;
      const attackId = battle._attackSeq;
      const hit = (primary, isProjectile) => {
        if (!primary?.alive) return;
        const victims = gunner ? [primary, ...areaAlliesInTiles(battle, unit, primary.tileR, primary.tileC, 'box')
          .filter(other => other !== primary)] : [primary];
        for (const victim of victims) {
          const deployment = victim.deploySeq;
          const main = victim === primary;
          battle.dealDamage({ source: unit, target: victim, amount: unit.s.atk * scale,
            type: courier ? 'arts' : 'phys', isAttack: true, attackId, isProjectile,
            attackType: main ? 'NORMAL' : 'SPLASH', ...(main ? {} : { dodgeMode: 'ignore' }) });
          if (!victim.alive || victim.deploySeq !== deployment) continue;
          if (courier) battle.addBuff(victim, { key: 'ab:courierDisarm',
            duration: T(ab, 'shotbuff.attack@headshot_disarmed_duration') ?? 15,
            flags: { disarm: true }, visible: true, source: unit });
          if (trapBonus > 0 && (victim.def?.tags?.includes('TAG_TRAP_WPNSTS') || victim.defId?.endsWith('_wpnsts'))) {
            battle.dealDamage({ source: unit, target: victim, type: 'arts', amount: trapBonus * scale, isProjectile });
          }
        }
      };
      if ((unit.x - target.x) ** 2 + (unit.y - target.y) ** 2 <= 0.75 ** 2) hit(target, false);
      else battle.addProjectile({ from: unit, target, source: unit, visual: 'enemy', speed: PROJECTILE_SPEEDS.enemy,
        onHit: impact => hit(impact.target, true) });
    },
  }];
}

function kitCarnivorousPlant(ab, enemy) {
  const eat = ab.sk.Eat;
  const duration = eat?.bb.duration ?? 20;
  let meal = null;
  const targets = battle => byPriority(enemy, targetsNear(battle, enemy, 1)
    .filter(unit => !unit.isFlying && !unit.def?.tags?.includes('DEVOUR_IMMU')));
  const release = battle => {
    if (!meal) return;
    const { unit, deployment, respawnDelay } = meal;
    if (!unit.alive && !unit.removed && unit.deploySeq === deployment) {
      unit.respawnAt = Math.min(unit.respawnAt, battle.time + respawnDelay);
    }
    meal = null;
  };
  return [{ death(ctx, battle) { release(battle); } }, skill(ab.sk.Devour, (battle, unit) => {
    const victim = targets(battle)[0];
    const deployment = victim.deploySeq;
    battle.kill(victim, unit);
    if (victim.kind === 'op' && !victim.alive && victim.deploySeq === deployment) {
      meal = { unit: victim, deployment, respawnDelay: Math.max(0, victim.respawnAt - battle.time) };
      victim.respawnAt += duration;
    }
    ab.immune = new Set(['stun', 'freeze', 'levitate', 'fear', 'sleep']);
    castSlot(battle, unit, eat, duration);
    battle.addBuff(unit, { key: 'ab:digestion', duration, flags: { noMove: true, noDisplace: true, disarm: true },
      onRemove() { ab.immune = null; release(battle); } });
  }, { cond: battle => !enemy.findBuff('ab:digestion') && targets(battle).length > 0,
    turn: { atk: true, own: true } })];
}

// These native buffs come from the event's music mechanism. No variation means the base mode.
function musicMode(enemy) {
  if (enemy.findBuff('enemy_act29side[buff_depressed]')) return 'depressed';
  if (enemy.findBuff('enemy_act29side[buff_enthu]')) return 'enthu';
  return null;
}

function applyMusic(battle, enemy, ab) {
  const mode = musicMode(enemy);
  if (!mode) {
    battle.removeBuff(enemy, 'ab:music');
    return mode;
  }
  const prefix = `switchMode.enemy_act29side[buff_${mode}].`;
  battle.addBuff(enemy, { key: 'ab:music', mods: {
    aspd: T(ab, prefix + 'attack_speed') ?? 0,
    atkPct: T(ab, prefix + 'atk') ?? 0,
    defPct: T(ab, prefix + 'def') ?? 0,
    moveMul: T(ab, prefix + 'move_speed') ?? 1,
  } });
  return mode;
}

function kitMusician(ab, enemy) {
  const horn = enemy.defId.includes('ltnhor');
  const clarinet = enemy.defId.includes('ltnclr');
  const radius = mode => horn ? enemy.def.raw.stats.rangeRadius : mode === 'enthu' ? 2.2 : 1.5;
  return [{
    spawn(battle, unit, state) {
      state.attacks = 0;
      state.stacks = 0;
      if (!clarinet) { unit.base.rangeRadius = radius(null); unit.profile.melee = false; unit.markDirty(); }
    },
    iv: 0.5,
    tick(battle, unit, state) {
      const mode = applyMusic(battle, unit, ab);
      if (!clarinet) {
        unit.base.rangeRadius = radius(mode);
        unit.markDirty();
      } else if (!unit.blockedBy) {
        state.stacks = Math.min(T(ab, 'atkboostCore.max_stack_count') ?? 30, state.stacks + 1);
        battle.addBuff(unit, { key: 'ab:clarinetPower', mods: { atkFinal: state.stacks * (T(ab, 'atkboostCore.atk') ?? 30) } });
      }
    },
    before(ctx, battle, unit, state) {
      const mode = applyMusic(battle, unit, ab);
      if (horn) state.damageType = mode === 'enthu' ? 'arts' : 'phys';
      if (clarinet || state.attacks !== 2) return;
      const selected = ab.sk[horn ? (mode === 'enthu' ? 'attackTwoTarget_enthu' : 'attackTwoTarget')
        : (mode === 'enthu' ? 'aoeAttack_enthu' : 'aoeAttack')];
      castSlot(battle, unit, selected);
      if (horn) {
        const extra = targetsNear(battle, unit, radius(mode)).find(target => !ctx.targets.includes(target));
        if (extra) ctx.targets.push(extra);
      } else {
        const primary = ctx.targets[0];
        if (primary) for (const target of areaAllies(battle, unit, unit.x, unit.y, mode === 'enthu' ? 3 : 1.5)) {
          if (!ctx.targets.includes(target)) hurt(battle, unit, target, unit.s.atk, 'arts', { tags: ['splash'] });
        }
      }
    },
    hitOut(ctx, battle, unit, state) {
      if (horn && ctx.dmg.isAttack) ctx.dmg.type = state.damageType ?? 'phys';
    },
    dealt(ctx, battle, unit) {
      if (clarinet && musicMode(unit) === 'depressed') battle.applyStatus(ctx.target, 'stun', {
        duration: T(ab, 'atkboostCore.attack@stun_duration') ?? 10, source: unit });
    },
    attack(ctx, battle, unit, state) {
      state.attacks = (state.attacks + 1) % 3;
      if (!clarinet) return;
      state.stacks = 0;
      battle.removeBuff(unit, 'ab:clarinetPower');
    },
  }];
}

function kitColdShield(ab) {
  return [{ iv: T(ab, 'ColdShield.interval') ?? 3, tick(battle, enemy, state) {
    const heated = battle.units.some(unit => unit.alive && unit.defId === 'trap_137_winfire'
      && unit.mem.lit && !unit.mem.extinguished && Math.abs(unit.x - enemy.x) <= 1.5 && Math.abs(unit.y - enemy.y) <= 1.5);
    state.stacks = Math.max(0, Math.min(T(ab, 'ColdShield.max_stack_cnt') ?? 10, (state.stacks ?? 0) + (heated ? -1 : 1)));
    battle.addBuff(enemy, { key: 'ab:coldShield', mods: {
      defPct: state.stacks * (T(ab, 'ColdShield.def') ?? 0.1),
      resFlat: state.stacks * (T(ab, 'ColdShield.magic_resistance') ?? 5),
    }, visible: true });
  } }];
}

function kitWarningProtection(ab) {
  const marked = unit => !unit.isFlying && !!unit.findBuff('ubtower_warning_mask[target]');
  const distance = (unit, other) => (unit.x - other.x) ** 2 + (unit.y - other.y) ** 2;
  return [{ iv: 0.1, tick(battle, enemy, state) {
    const multiplier = 1 - (T(ab, 'Talent1.damage_resistance') ?? 0.25);
    for (const target of battle.enemiesInRadius(enemy.x, enemy.y, 1.7)) {
      battle.addBuff(target, { key: `ab:warningProtection:${enemy.id}`, duration: 0.2, refresh: 'replace',
        mods: { physTakenMul: multiplier, artsTakenMul: multiplier } });
    }
    const candidates = targetsNear(battle, enemy, 10).filter(marked);
    if (!candidates.includes(state.target)) {
      state.target = candidates.sort((a, b) => Number(battle.grid.isLow(b.tileR, b.tileC)) - Number(battle.grid.isLow(a.tileR, a.tileC))
        || distance(enemy, a) - distance(enemy, b) || a.id - b.id)[0];
    }
    if (!state.target) {
      if (state.route) {
        enemy.route = state.route;
        enemy.route.pts = null;
        state.route = null;
        state.goal = null;
        enemy.profile.melee = true;
        enemy.base.rangeRadius = state.radius;
        enemy.profile.canTarget = null;
        battle.removeBuff(enemy, 'ab:warningPursuit');
      }
      return;
    }
    const target = state.target;
    if (!state.route) {
      state.route = enemy.route;
      state.radius = enemy.base.rangeRadius;
      enemy.profile.melee = false;
      enemy.base.rangeRadius = 0.5;
      enemy.profile.canTarget = ally => ally === enemy.blockedBy || marked(ally);
    }
    const inReach = candidates.some(candidate => distance(enemy, candidate) <= 0.75 ** 2);
    battle.addBuff(enemy, { key: 'ab:warningPursuit', mods: { moveMul: 1 + (T(ab, 'WarningTalent.move_speed') ?? 0.5) },
      flags: { noMove: inReach } });
    let col = target.tileC, row = target.tileR;
    if (!battle.grid.groundPassable(row, col)) {
      const adjacent = [[row, col - 1], [row, col + 1], [row - 1, col], [row + 1, col]]
        .filter(([r, c]) => battle.grid.groundPassable(r, c))
        .sort(([ar, ac], [br, bc]) => (ar - enemy.y) ** 2 + (ac - enemy.x) ** 2 - (br - enemy.y) ** 2 - (bc - enemy.x) ** 2);
      if (!adjacent.length) return;
      [row, col] = adjacent[0];
    }
    const goal = row * battle.grid.cols + col;
    if (state.goal === goal) return;
    state.goal = goal;
    enemy.route = { ...state.route, legs: [{ t: 'move', r: row, c: col }, { t: 'wait', time: Infinity }],
      legIdx: 0, ptIdx: 0, pts: null, waitLeft: null, suffix: null, version: -1 };
  } }];
}

function kitReaper(ab) {
  const missile = ab.sk.SkyProjectile;
  return [blockWeight(3), skill(missile, (battle, enemy) => {
    const targets = targetsNear(battle, enemy, enemy.base.rangeRadius);
    const count = 3;
    for (let index = 0; index < count; index++) {
      const target = targets[index % targets.length];
      battle.addProjectile({ from: enemy, target, source: enemy, visual: 'enemy', speed: 6,
        onHit(ctx) {
          if (!ctx.target?.alive) return;
          for (const victim of areaAllies(battle, enemy, ctx.target.x, ctx.target.y, 1.1)) {
            hurt(battle, enemy, victim, enemy.s.atk * missile.bb.atk_scale, 'phys', { tags: ['splash'] });
          }
        } });
    }
  }, { cond: (battle, enemy) => targetsNear(battle, enemy, enemy.base.rangeRadius).length > 0,
    turn: { atk: true, own: true, clip: 0 } })];
}

export const CONDITIONAL_KITS = Object.freeze({
  enemy_1213_mtrsnp: kitPathfinder,
  enemy_1216_cansld: kitPathfinder,
  enemy_1219_mtrbty: kitPathfinder,
  enemy_10003_trwlpl_2: kitCarnivorousPlant,
  enemy_1373_ltnhor: kitMusician,
  enemy_1373_ltnhor_2: kitMusician,
  enemy_1375_ltnclr: kitMusician,
  enemy_1375_ltnclr_2: kitMusician,
  enemy_1376_ltndru: kitMusician,
  enemy_1376_ltndru_2: kitMusician,
  enemy_1387_winshd: kitColdShield,
  enemy_10196_ubba: kitWarningProtection,
  enemy_10196_ubba_2: kitWarningProtection,
  enemy_10123_uareap: kitReaper,
});
