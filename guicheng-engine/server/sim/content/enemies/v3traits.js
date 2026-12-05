import { T, stOf, areaAllies, auraAllies, targetsNear, hurt, unbalancedNow } from './helpers.js';
import { kitRefraction, stealth, ep } from './archetypes.js';
import { summonAt, deathChildren } from './reinforcements.js';

const ENVIRONMENT = new WeakMap();
export function environmentOf(battle) {
  let value = ENVIRONMENT.get(battle);
  if (!value) { value = { crusts: [], vortices: [] }; ENVIRONMENT.set(battle, value); }
  return value;
}

function kitParasite(ab) {
  return [{
    spawn(battle, enemy) { stOf(battle).deathWatch.add(enemy); },
    otherDeath(ctx, battle, enemy) {
      const victim = ctx.unit;
      if (ctx.reason !== 'killed' || victim?.side !== 'enemy' || victim === enemy) return;
      if ((victim.x - enemy.x) ** 2 + (victim.y - enemy.y) ** 2 > (T(ab, 'Aura.range_radius') ?? 1.5) ** 2) return;
      summonAt(battle, enemy, ab.tS['Aura.enemy_key'], 1, { position: [victim.y, victim.x] });
    },
  }];
}

function kitMirrorWave(ab) {
  return [...kitRefraction(ab), { sil: true, death(ctx, battle, enemy) {
    if (ctx.reason !== 'killed') return;
    const radius = T(ab, 'refracting.range_radius') ?? 1.2;
    const target = battle.enemiesInRadius(enemy.x, enemy.y, radius).filter(unit => unit !== enemy && unit.alive)
      .sort((a, b) => a.s.res - b.s.res || a.id - b.id)[0];
    if (target) battle.addBuff(target, { key: `ab:mirrorWave:${enemy.id}`, persist: true,
      mods: { resFlat: T(ab, 'refracting.acrefd[magic-resistance].magic_resistance') ?? 10 }, visible: true });
  } }];
}

function kitMirrorEye(ab) {
  return [...kitRefraction(ab), { sil: true, taken(ctx, battle) {
    if (ctx.type !== 'arts' || !ctx.source?.alive || ctx.source.side !== 'ally' || !(ctx.amount > 0)) return;
    battle.addBuff(ctx.source, { key: 'ab:mirrorEye', duration: T(ab, 'refracting.duration') ?? 3,
      refresh: 'extend', mods: { aspd: T(ab, 'refracting.attack_speed') ?? -50 }, visible: true });
  } }];
}

function kitCritical(ab) {
  const hit = new Set();
  return [{
    hitOut(ctx) { if (!hit.has(ctx.target.id)) ctx.dmg.mul *= T(ab, 'CriticalHit.damage_scale') ?? 2; },
    dealt(ctx, battle, enemy) {
      if (!(ctx.amount > 0) || hit.has(ctx.target.id)) return;
      hit.add(ctx.target.id);
      battle.addBuff(ctx.target, { key: `ab:criticalHealBlock:${enemy.id}`, duration: T(ab, 'CriticalHit.duration') ?? 5,
        flags: { noHeal: true, healFree: true }, visible: true });
    },
  }];
}

function kitShadow(ab) {
  return [stealth(), { iv: 0.1, tick(battle, enemy) {
    for (const unit of auraAllies(battle, enemy, enemy.x, enemy.y, T(ab, 'Aura.range_radius') ?? 1.8)) {
      battle.addBuff(unit, { key: 'ab:shadowBlock', duration: 0.2, refresh: 'replace',
        mods: { blockCnt: T(ab, 'Aura.block_cnt') ?? -1 } });
    }
  } }];
}

function kitIceMage(ab) {
  return [{
    sil: true,
    death(ctx, battle, enemy) {
      if (ctx.reason !== 'killed') return;
      const x = enemy.x, y = enemy.y, attack = enemy.s.atk;
      battle.after(1.2, () => {
        const targets = [...areaAllies(battle, enemy, x, y, 1.65), ...battle.enemiesInRadius(x, y, 1.65)];
        battle.fx('explode', { x, y, r: 1.65, kind: 'cold' });
        for (const target of targets) {
          if (!target.alive || target.isFlying || target.s.flags.liftoff) continue;
          battle.dealDamage({ source: enemy, target, amount: attack * (T(ab, 'boom.atk_scale') ?? 1.3), type: 'arts',
            attackType: 'SPLASH', dodgeMode: 'ignore', tags: ['enemyAbility', 'iceMageExplosion'] });
          if (target.alive) battle.applyStatus(target, 'cold', { duration: T(ab, 'boom.cold') ?? 5, source: enemy });
        }
      }, { holdsBattle: true });
    },
  }, {
    tick(battle, enemy, state, dt) {
      if (!unbalancedNow(battle, enemy)) { state.elapsed = 0; return; }
      state.elapsed = (state.elapsed ?? 0) + dt;
      const interval = T(ab, 'unbalanced_bleed.interval') ?? 0.066;
      while (state.elapsed >= interval && enemy.alive) {
        state.elapsed -= interval;
        battle.dealDamage({ source: null, credit: enemy, target: enemy, amount: T(ab, 'unbalanced_bleed.damage') ?? 0,
          type: 'true', attackType: 'BUFF', applyWay: 'NONE', dodgeMode: 'ignore', tags: ['enemyAbility', 'periodic'] });
      }
    },
  }];
}

function kitFlesh(ab) {
  return [deathChildren(ab, { prefix: 'Summon' }), {
    hitOut(ctx) {
      if (!ctx.dmg.isAttack) return;
      ctx.dmg.mul *= (T(ab, 'DamageUp.add_on') ?? 1) + (ctx.target.blocking?.length ?? 0) * (T(ab, 'DamageUp.scale_ratio') ?? 0.2);
    },
    dealt(ctx, battle, enemy) {
      if (ctx.amount > 0) battle.heal({ source: enemy, target: enemy, amount: ctx.amount * (T(ab, 'vampire.heal_scale') ?? 2.2) });
    },
  }];
}

function kitBoneGuard(ab) {
  return [deathChildren(ab, { prefix: 'Summon' }), {
    taken(ctx, battle) {
      if (!ctx.source?.alive || ctx.source.side !== 'ally' || !(ctx.amount > 0)) return;
      battle.addBuff(ctx.source, { key: 'ab:boneGuardSlow', duration: T(ab, 'Summon.duration') ?? 5,
        refresh: 'extend', mods: { aspd: T(ab, 'Summon.attack_speed') ?? -40 } });
    },
    iv: 0.1,
    tick(battle, enemy) {
      for (const bomb of battle.enemiesInRadius(enemy.x, enemy.y, T(ab, 'BmbcarBuff.range_radius') ?? 1)) {
        if (!/bmbcar/.test(bomb.defId)) continue;
        battle.addBuff(bomb, { key: 'ab:boneGuardHold', duration: 0.2, refresh: 'replace', flags: { noMove: true } });
      }
    },
  }];
}

function kitSoda(ab) {
  return [{ iv: 0.1, tick(battle, enemy) {
    battle.dealDamage({ source: null, credit: enemy, target: enemy,
      amount: (T(ab, 'Passive.fixed_value_damage') ?? 120) * 0.1, type: 'true',
      attackType: 'BUFF', dodgeMode: 'ignore', tags: ['enemyAbility', 'periodic'] });
  } }, { iv: T(ab, 'Passive.enemy_nscola[speed].interval') ?? 0.5,
    tick(battle, enemy, state) {
      const stopped = enemy.blockedBy || enemy.s.flags.stun || enemy.s.flags.noMove;
      state.stacks = stopped ? 0 : Math.min(T(ab, 'Passive.enemy_nscola[speed].max_time') ?? 25, (state.stacks ?? 0) + 1);
      if (!enemy.blockedBy) battle.addBuff(enemy, { key: 'ab:sodaSpeed',
        mods: { moveMul: 1 + state.stacks * (T(ab, 'Passive.enemy_nscola[speed].move_speed') ?? 0.3) } });
    },
  }];
}

function kitBread(ab) {
  return [{ iv: T(ab, 'Passive.interval') ?? 2.5, tick(battle, enemy) {
    if (enemy.blockedBy) return;
    const x = enemy.x, y = enemy.y, damage = enemy.s.atk * T(ab, 'Passive.atk_scale');
    const radius = T(ab, 'Passive.range_radius') ?? 1;
    // Fixed landing point; a half-second drop at normal projectile speed.
    battle.addProjectile({ source: enemy, from: { x, y: y - 0.5 }, to: { x, y }, visual: 'enemy', speed: 1,
      onHit() {
        for (const unit of areaAllies(battle, enemy, x, y, radius)) {
          if (!unit.isFlying && !unit.s.flags.liftoff) hurt(battle, enemy, unit, damage, 'phys', { tags: ['splash'] });
        }
        battle.fx('explode', { id: enemy.id, x, y, r: radius, kind: 'physical' });
      } });
  } }];
}

function kitSplit(ab) {
  const split = (battle, enemy, state) => {
      if (state.split || enemy.hp >= enemy.s.maxHp * (T(ab, '0.hp_ratio') ?? 0.5) || !enemy.alive) return;
      state.split = true;
      const key = ab.sk['0']?.bs.enemy_key ?? enemy.defId;
      const ratio = enemy.hp / enemy.s.maxHp;
      const children = summonAt(battle, enemy, key, 1, { spread: (ab.sk['0']?.bb.offset_bound ?? 0.3) * 2 });
      for (const child of children) {
        child.hp = child.s.maxHp * ratio;
        const ability = child.mem.ab?.list.find(ability => ability.splitDetector);
        if (ability) ability.split = true;
      }
      battle.fx('phase', { id: enemy.id, x: enemy.x, y: enemy.y, kind: 'split' });
  };
  return [{ sil: true, splitDetector: true, taken(ctx, battle, enemy, state) { split(battle, enemy, state); },
    tick: split }];
}

function kitFeeder(ab) {
  return [{ spawn(battle, enemy, state) {
    const roll = battle.rng();
    const first = T(ab, '0.prob1') ?? 0.2, second = T(ab, '0.prob2') ?? 0.5;
    state.child = roll < first ? ab.tS['0.enemy_1'] : roll < first + second ? ab.tS['0.enemy_2'] : ab.tS['0.enemy_3'];
  }, death(ctx, battle, enemy, state) {
    if (ctx.reason !== 'killed') return;
    const children = summonAt(battle, enemy, state.child, T(ab, '0.cnt') ?? 1, { spread: 0 });
    for (const child of children) battle.addBuff(child, { key: 'ab:fedSpeed', persist: true,
      mods: { moveMul: 1 + (T(ab, '0.move_speed') ?? 2) } });
  } }];
}

function kitDeposit() {
  return [{ death(ctx, battle, enemy) {
    if (ctx.reason !== 'killed') return;
    const row = enemy.tileR, col = enemy.tileC, grid = battle.grid, index = grid.key(row, col);
    const tile = grid.tile(row, col);
    if (!grid.isLow(row, col) || !grid.groundPassable(row, col) || ['start', 'end', 'telin', 'telout'].includes(tile.special)) return;
    const shell = battle.spawnDevice('trap_156_dsshell', row, col,
      { name: '赘生甲壳', hp: 3000, def: 320, blockCnt: 0, obstacle: true });
    if (!shell) return;
    const crusts = environmentOf(battle).crusts;
    crusts.push(shell);
    const platform = { ...tile, height: 'HIGH', build: 'RANGED' };
    grid.tiles[index] = platform;
    // The shell shares its platform with a ranged operator.
    if (battle._occ[index] === shell) battle._occ[index] = null;
    battle.addBuff(shell, { key: 'ab:carapace', persist: true,
      flags: { noBlock: true, healFree: true, untargetable: true, isolated: true } });
    battle.on('death', ({ unit }) => {
      if (unit !== shell) return;
      const at = crusts.indexOf(shell);
      if (at >= 0) crusts.splice(at, 1);
      if (grid.tiles[index] === platform) grid.tiles[index] = tile;
      const occupant = battle._occ[index];
      if (occupant?.alive && occupant !== shell) {
        battle.kill(occupant, null);
        if (Number.isFinite(occupant.respawnAt)) occupant.respawnAt = battle.time + (occupant.respawnAt - battle.time) * 0.65;
      }
    }, { owner: shell });
  } }];
}

function kitPredator(ab) {
  return [{ sil: true, iv: 0.1, tick(battle, enemy, state) {
    if (state.ate) return;
    const crusts = environmentOf(battle).crusts;
    const radius = ab.sk['0']?.bb.range_radius ?? 0.35;
    if (enemy.blockedBy) return;
    const shell = crusts.find(unit => unit.alive && (unit.x - enemy.x) ** 2 + (unit.y - enemy.y) ** 2 <= radius ** 2);
    if (!shell) return;
    state.ate = true;
    battle.kill(shell, enemy);
    const mods = { hpPct: ab.sk['1']?.bb.maxhp ?? 0.7, atkPct: ab.sk['1']?.bb.atk ?? 0.4 };
    const gained = enemy.base.maxHp * mods.hpPct;
    battle.addBuff(enemy, { key: 'ab:carapaceGrowth', mods, persist: true, visible: true });
    enemy.hp = Math.min(enemy.s.maxHp, enemy.hp + gained);
    battle.fx('grow', { x: enemy.x, y: enemy.y, id: enemy.id });
  } }];
}

export const V3_TRAIT_KITS = Object.freeze({
  enemy_1191_krgrg: kitIceMage,
  enemy_1191_krgrg_2: kitIceMage,
  enemy_1360_dfello: kitFlesh,
  enemy_1363_spnshd_2: kitBoneGuard,
  enemy_1434_dsshel: kitDeposit,
  enemy_1435_dsflys: ab => [ep('neural', T(ab, '0.attack@ep_damage_ratio') ?? 0.15), { before(ctx, battle, enemy) {
    const high = targetsNear(battle, enemy, enemy.base.rangeRadius).filter(unit => unit.elevated || battle.grid.tile(unit.tileR, unit.tileC).height === 'HIGH');
    if (high.length) ctx.targets = high.slice(0, 1);
  } }],
  enemy_1436_dsdivi: kitSplit,
  enemy_1436_dsdivi_2: kitSplit,
  enemy_1437_dsfull: kitFeeder,
  enemy_1437_dsfull_2: kitFeeder,
  enemy_1438_dspred: kitPredator,
  enemy_9030_acpara: kitParasite,
  enemy_9031_acrefd: kitMirrorWave,
  enemy_9034_acblk: kitShadow,
  enemy_9039_acrefm: kitMirrorEye,
  enemy_9040_accrit: kitCritical,
  enemy_10146_nscola: kitSoda,
  enemy_10147_nsbomb: kitBread,
  enemy_10229_agactr_2: ab => [{ iv: 0.1, tick(battle, enemy) {
    for (const unit of battle.enemiesInRadius(enemy.x, enemy.y, T(ab, 'AuraAttributeUp.range_radius') ?? 2.5)) {
      if (unit === enemy || unit.isFlying) continue;
      battle.addBuff(unit, { key: 'ab:chefAura', duration: 0.2, refresh: 'replace', mods: {
        resFlat: T(ab, 'AuraAttributeUp.magic_resistance') ?? 25,
        aspd: T(ab, 'AuraAttributeUp.attack_speed') ?? 50,
      } });
    }
  } }],
});
