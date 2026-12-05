import { COLS } from '../../../constants.js';

/** The same absolute cells the sim uses for targeting, clipped to the live field. */
export function packTiles(battle, unit) {
  const tiles = [];
  for (const key of unit.rangeKeys) {
    const row = Math.floor(key / COLS);
    const col = key % COLS;
    if (battle.grid.inRect(row, col)) tiles.push([row, col]);
  }
  return tiles;
}

function fieldFx(battle, unit, skill, on) {
  const duration = Number.isFinite(skill.timeLeft) && skill.timeLeft > 0 ? skill.timeLeft : 0.85;
  battle.fx('packField', {
    x: unit.x, y: unit.y, id: unit.id, src: unit.id, skill: skill.id, skin: unit.skin, on,
    ...(on && { tiles: packTiles(battle, unit), dur: duration }),
  });
}

export function withBattleEffects(build) {
  return (...args) => {
    const kit = build(...args);
    const install = kit.install;
    kit.install = (battle, unit) => {
      install?.(battle, unit);
      const skillId = unit.skill?.id;
      if (!skillId) return;
      const self = { owner: unit };

      // Takeoff visuals belong to the actual attack, even when it has no target or its damage never lands.
      battle.on('attack', ({ attacker, targets, isSkill }) => {
        if (attacker !== unit || !battle.recordEvents) return;
        const target = targets[0];
        if (!target && skillId.startsWith('skchr_am_oblivionis_')) return; // The talent owns the targetless projectile.
        battle.fx('packAttack', {
          x: target?.x ?? unit.x, y: target?.y ?? unit.y, id: target?.id ?? null, target: target?.id ?? null,
          sx: unit.x, sy: unit.y, src: unit.id, skill: skillId, skin: unit.skin, mask: unit.mem.makotoMask,
          enhanced: !!(isSkill || unit.skill.active), heal: target?.side === unit.side && !battle.isAllyTarget(target),
        });
      }, self);

      // Persona fields start on their authoritative mask change, which can also happen without a skill activation.
      if (!skillId.startsWith('skchr_makoto_')) {
        battle.on('skillStart', ({ unit: caster, skill }) => {
          if (caster === unit && battle.recordEvents) fieldFx(battle, unit, skill, true);
        }, self);
        battle.on('skillEnd', ({ unit: caster, skill }) => {
          if (caster === unit && skill.isTimed && battle.recordEvents) fieldFx(battle, unit, skill, false);
        }, self);
      }

      let time = -1;
      const shown = new Set();
      if (skillId === 'skchr_am_timoris_2') {
        battle.on('statusApplied', ({ source, target, status, entered }) => {
          if (source !== unit || !entered || status !== 'fear' || !unit.skill.active) return;
          battle.fx('packImpact', { x: target.x, y: target.y, id: target.id, src: unit.id, skin: unit.skin,
            skill: skillId, phase: 'debuff', enhanced: true });
        }, self);
      }
      // Projectile arrivals, skill ticks and real heals settle independently of the attack animation.
      battle.on('hpChanged', ({ source, target, kind, delta, dmg }) => {
        if (source !== unit || !target || !Number.isFinite(delta)) return;
        if (dmg?.tags?.includes('am:oblivionis:note')) return; // Its authoritative note hit owns this effect.
        const heal = kind === 'heal' && delta >= 0.5;
        if (!heal && !(delta <= -0.5 && kind === 'damage' && target !== unit && (dmg?.isAttack || dmg?.isSkill))) return;
        if (battle.time !== time) { time = battle.time; shown.clear(); }
        const key = target.id * 2 + Number(heal);
        if (shown.has(key)) return;
        shown.add(key);
        battle.fx('packImpact', {
          x: target.x, y: target.y, id: target.id, src: unit.id, skill: skillId,
          enhanced: !!(dmg?.isSkill || unit.skill.active), heal, mask: unit.mem.makotoMask, skin: unit.skin,
          weakness: skillId === 'skchr_makoto_3' && unit.mem.makotoMask === 'thanatos' && dmg?.tags?.includes('makoto'),
        });
      }, self);
    };
    return kit;
  };
}
