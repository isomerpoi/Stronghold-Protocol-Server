// Death offspring, Sarkaz reborn constructs, and the enemies that maintain them.
import { T, stOf, spawnChildren, remainingRoute, areaAllies, elem, hurt, nthOf } from './helpers.js';
import { reborn, skill } from './archetypes.js';
import { completeAbilities } from './native.js';

export const REBORN_FORMS = new Set(['enemy_1220_dzoms', 'enemy_1220_dzoms_2', 'enemy_1221_dzomg', 'enemy_1221_dzomg_2']);

/** A summon starts on a traversable tile even when its mother was displaced next to terrain. */
export function summonAt(battle, parent, key, count, { spread = 0.2, position = null, route = null, mods = null } = {}) {
  const raw = battle.data.getEnemy(key);
  if (!raw || !(count > 0)) return [];
  const from = position ?? [parent.y, parent.x];
  let center = from, distance = Infinity;
  const inside = point => point[0] >= battle.rect.r0 - 0.49 && point[0] <= battle.rect.r1 + 0.49
    && point[1] >= battle.rect.c0 - 0.49 && point[1] <= battle.rect.c1 + 0.49;
  const legal = point => inside(point) && battle.grid.groundPassable(Math.round(point[0]), Math.round(point[1]));
  if (raw.motion !== 'FLY' && !legal(from)) {
    for (let row = battle.rect.r0; row <= battle.rect.r1; row++) {
      for (let col = battle.rect.c0; col <= battle.rect.c1; col++) {
        if (!battle.grid.groundPassable(row, col)) continue;
        const d = (row - from[0]) ** 2 + (col - from[1]) ** 2;
        if (d < distance) { distance = d; center = [row, col]; }
      }
    }
    if (!Number.isFinite(distance)) return [];
  }
  const children = [];
  const limit = Math.max(0, Math.min(20, Math.floor(count)));
  for (let index = 0; index < limit; index++) {
    let pos = [center[0] + (battle.rng() - 0.5) * spread, center[1] + (battle.rng() - 0.5) * spread];
    if (raw.motion !== 'FLY' && !legal(pos)) pos = center;
    children.push(...spawnChildren(battle, parent, key, 1, { pos, route: route ?? remainingRoute(parent),
      ...(mods ? { mods } : {}) }));
  }
  return children;
}

export function deathChildren(ab, { prefix = 'deathrattle', sil = false, count = null, key = null, delay: defaultDelay = 0 } = {}) {
  const child = key ?? ab.tS[prefix + '.enemy_key'];
  const number = count ?? T(ab, prefix + '.cnt') ?? 1;
  const delay = T(ab, prefix + '.delay') ?? defaultDelay;
  const spread = T(ab, prefix + '.offset_bound') ?? 0.2;
  return { sil, death(ctx, battle, enemy) {
    if (ctx.reason !== 'killed' || !child) return;
    const position = [enemy.y, enemy.x], route = remainingRoute(enemy);
    const create = () => summonAt(battle, enemy, child, number, { spread, position, route });
    if (delay > 0) battle.after(delay, create, { holdsBattle: true });
    else create();
  } };
}

function kitMutation(ab) {
  const spawn = ab.sk.SummonToken;
  return [deathChildren(ab, { sil: true }), skill(spawn, (battle, enemy) =>
    summonAt(battle, enemy, spawn.bs.enemy_key, spawn.bb.cnt ?? 1), { sil: true })];
}

function updateConstructBlock(battle, blocker) {
  if (!blocker?.alive) return;
  const held = blocker.blocking.filter(enemy => enemy.alive && REBORN_FORMS.has(enemy.defId));
  if (!held.length) { battle.removeBuff(blocker, 'ab:constructBlock'); return; }
  const cap = Math.max(...held.map(enemy => T(enemy.mem.ab, 'buff_to_blocker.max_valid_stack_cnt') ?? 6));
  battle.addBuff(blocker, { key: 'ab:constructBlock', duration: 0.2, refresh: 'replace',
    mods: { blockCnt: Math.min(cap, held.length) } });
}

function kitConstruct(ab) {
  return [{
    hitIn(ctx) { if (ctx.dmg.type === 'phys' || ctx.dmg.type === 'arts') ctx.dmg.mul *= 1 - (T(ab, 'dmg_res.damage_resistance') ?? 0); },
    blocked(ctx, battle) { updateConstructBlock(battle, ctx.blocker); },
    iv: 0.1,
    tick(battle, enemy) {
      updateConstructBlock(battle, enemy.blockedBy);
      let atk = 0, ratio = 0;
      for (const key of ['enemy_1224_dsuply', 'enemy_1224_dsuply_2']) {
        const suppliers = battle.aliveEnemies().filter(unit => unit.defId === key && !unit.s.flags.silence);
        const first = suppliers[0]?.mem.ab;
        if (!first) continue;
        const prefix = key.endsWith('_2') ? 'aura.enemy_dsuply_2_t[attr_buff]' : 'aura.enemy_dsuply_t[attr_buff]';
        atk += Math.min(suppliers.length, T(first, prefix + '.max_valid_stack_cnt') ?? 5) * (T(first, prefix + '.atk') ?? 0);
        ratio = Math.max(ratio, T(first, 'aura.ep_damage_ratio') ?? 0);
      }
      enemy.mem.constructElement = ratio;
      if (atk > 0) battle.addBuff(enemy, { key: 'ab:constructSupply', duration: 0.2, refresh: 'replace', mods: { atkPct: atk } });
      else battle.removeBuff(enemy, 'ab:constructSupply');
    },
    dealt(ctx, battle, enemy) {
      if (enemy.mem.constructElement > 0) elem(battle, enemy, ctx.target, 'apoptosis', enemy.s.atk * enemy.mem.constructElement);
    },
  }];
}

function kitSupplier() {
  // The affected constructs own the single aggregation hook, avoiding duplicate gauge damage from overlapping auras.
  return [];
}

function kitSarkaz(ab) {
  const list = [deathChildren(ab)];
  if (ab.key.startsWith('enemy_1226_')) list.push({ iv: 0.2, tick(battle, enemy) {
    const count = battle.aliveEnemies().filter(unit => REBORN_FORMS.has(unit.defId)).length;
    battle.addBuff(enemy, { key: 'ab:constructGrowth', mods: { atkPct: Math.min(count, T(ab, 'aura.max_valid_stack_cnt') ?? 6) * (T(ab, 'aura.atk') ?? 0) } });
  } });
  if (ab.key.startsWith('enemy_1225_')) list.push({
    spawn(battle, enemy) { enemy.profile.deferHit = true; },
    attack(ctx, battle, enemy) {
      const primary = ctx.targets[0];
      if (!primary) return;
      const targets = [primary], seen = new Set(targets);
      const maximum = T(ab, 'epdamage.attack@max_target') ?? 4;
      const radius = T(ab, 'epdamage.attack@projectile_range') ?? 1.6;
      for (let index = 0; index < maximum - 1; index++) {
        const previous = targets[targets.length - 1];
        const next = areaAllies(battle, enemy, previous.x, previous.y, radius).filter(unit => !seen.has(unit))
          .sort((a, b) => (a.x - previous.x) ** 2 + (a.y - previous.y) ** 2 - (b.x - previous.x) ** 2 - (b.y - previous.y) ** 2)[0];
        if (!next) break;
        seen.add(next); targets.push(next);
      }
      for (const [index, target] of targets.entries()) {
        const scale = (T(ab, 'epdamage.attack@chain.atk_scale') ?? 0.85) ** index;
        hurt(battle, enemy, target, enemy.s.atk * scale, 'arts', { isSkill: false });
        elem(battle, enemy, target, 'apoptosis', enemy.s.atk * scale * (T(ab, 'epdamage.attack@ep_damage_ratio') ?? 0.3));
      }
      battle.fx('chain', { id: enemy.id, ids: targets.map(unit => unit.id), kind: 'arts' });
    },
  });
  return list;
}

function kitLondiniumShell(ab) {
  return [deathChildren(ab, { prefix: 'Attack', key: ab.tS['Attack.enemy_key'] }), {
    spawn(battle, enemy) { enemy.profile.deferHit = true; },
    attack(ctx, battle, enemy) {
      for (const target of ctx.targets) {
        const x = target.x, y = target.y, attack = enemy.s.atk;
        const radius = T(ab, 'Attack.attack@projectile_radius') ?? 1.1;
        battle.fx('telegraph', { x, y, r: radius, dur: T(ab, 'Attack.attack@projectile_delay_time') ?? 4, kind: 'shell' });
        battle.after(T(ab, 'Attack.attack@projectile_delay_time') ?? 4, () => {
          battle.fx('explode', { x, y, r: radius, kind: 'shell' });
          for (const unit of areaAllies(battle, enemy, x, y, radius)) hurt(battle, enemy, unit, attack, 'phys', { isSkill: false });
        }, { holdsBattle: true });
      }
    },
  }];
}

function kitFat(ab) {
  const attack = ab.sk.StunAttack;
  return [deathChildren(ab, { prefix: 'Attack', delay: 1 }), { attack(ctx, battle, enemy, state) {
    state.attacks = (state.attacks ?? 0) + 1;
    if (state.attacks % nthOf(attack) !== 0) return;
    const primary = ctx.targets[0];
    for (const unit of areaAllies(battle, enemy, enemy.x, enemy.y, 1)) {
      if (unit !== primary) hurt(battle, enemy, unit, enemy.s.atk, 'phys', { isSkill: true });
      battle.applyStatus(unit, 'stun', { duration: attack.bb.stun, source: enemy });
    }
    battle.fx('telegraph', { x: enemy.x, y: enemy.y, r: 1, kind: 'stun' });
  } }];
}

function kitKnight(ab) {
  const weaken = ab.sk.AtkDesWeaken;
  return [reborn({ dur: T(ab, 'reborn.duration') ?? 5 }), skill(weaken, (battle, enemy) => {
    const target = battle.allies().filter(unit => unit.kind === 'op').sort((a, b) => b.s.atk - a.s.atk)[0];
    if (target) battle.addBuff(target, { key: `ab:weaken:${enemy.id}`, duration: weaken.bb.duration,
      refresh: 'extend', mods: { atkPct: weaken.bb.atk }, visible: true });
  })];
}

const complete = builder => (ab, enemy, battle) => { completeAbilities(ab); return builder(ab, enemy, battle); };
export const REINFORCEMENT_KITS = Object.freeze({
  enemy_1064_snsbr: ab => [{ hitOut(ctx) { if (ctx.target.s.flags.freeze) ctx.dmg.mul *= T(ab, 'atkup.atk_scale') ?? 1; } }],
  enemy_1103_wdkght_2: ab => [{
    spawn(battle, enemy) { stOf(battle).deathWatch.add(enemy); },
    otherDeath(ctx, battle, enemy, state) {
      if (ctx.unit?.side !== 'enemy' || ctx.unit === enemy || ctx.reason !== 'killed') return;
      state.count = Math.min(T(ab, 'enhance.max_stack_cnt') ?? 10, (state.count ?? 0) + 1);
      battle.addBuff(enemy, { key: 'ab:fallenKnights', mods: {
        atkPct: state.count * (T(ab, 'enhance.atk') ?? 0), aspd: state.count * (T(ab, 'enhance.attack_speed') ?? 0) } });
    },
  }],
  enemy_1104_lfkght: kitKnight,
  enemy_1104_lfkght_3: kitKnight,
  enemy_1131_sbeast: kitMutation,
  enemy_1131_sbeast_2: kitMutation,
  enemy_1132_sarchn: kitMutation,
  enemy_1132_sarchn_2: kitMutation,
  enemy_1133_harchn: kitMutation,
  enemy_1133_harchn_2: kitMutation,
  enemy_1138_tumor: ab => [{ iv: 0.1, tick(battle, enemy) {
    if (enemy.blockedBy) battle.addBuff(enemy.blockedBy, { key: `ab:tumor:${enemy.id}`, duration: 0.2,
      refresh: 'replace', mods: { aspd: (T(ab, 'atkSpeedDown.attack_speed') ?? 0) * 100 } });
  } }],
  enemy_1220_dzoms: kitConstruct,
  enemy_1220_dzoms_2: kitConstruct,
  enemy_1221_dzomg: kitConstruct,
  enemy_1221_dzomg_2: kitConstruct,
  enemy_1222_dpvt: kitSarkaz,
  enemy_1222_dpvt_2: kitSarkaz,
  enemy_1223_dmech: kitSarkaz,
  enemy_1223_dmech_2: kitSarkaz,
  enemy_1224_dsuply: kitSupplier,
  enemy_1224_dsuply_2: kitSupplier,
  enemy_1225_dkmage: kitSarkaz,
  enemy_1225_dkmage_2: kitSarkaz,
  enemy_1226_dklord: complete(kitSarkaz),
  enemy_1226_dklord_2: complete(kitSarkaz),
  enemy_1361_dthrow: kitLondiniumShell,
  enemy_1361_dthrow_2: kitLondiniumShell,
  enemy_1362_dfat: complete(kitFat),
  enemy_1362_dfat_2: complete(kitFat),
  enemy_10077_mpbarr: ab => [skill(ab.sk.Spawn, (battle, enemy) =>
    summonAt(battle, enemy, ab.sk.Spawn.bs.enemy_key, 1), { sil: true })],
});
