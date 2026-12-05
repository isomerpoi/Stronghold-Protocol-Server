// Miss.Christine: official skill/talent blackboards; neural gauge and palsy are distinct events.
import { num, talentBb, skillRec, skillBbOf, enemiesInGrid, up } from '../shared/tier1.js';
export default {
  char_4198_christ: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, 'skchr_christ_1'), b2 = skillBbOf(chess, 'skchr_christ_2');
    return {
      skills: {
        skchr_christ_1: {
          kind: 'duration', duration: skillRec(chess, 'skchr_christ_1')?.duration,
          mods: { atkPct: num(b1.atk) },
          attack: { maxTargets: num(b1['attack@max_target'], 2), onEachHit({ battle, unit, target, dealt }) {
            if (target.alive && dealt > 0) battle.dealElementDamage({ source: unit, target, amount: dealt * num(b1['attack@ep_damage_ratio']), element: 'neural' });
          } },
        },
        skchr_christ_2: {
          kind: 'duration', duration: skillRec(chess, 'skchr_christ_2')?.duration, attack: { noAttack: true },
          onStart({ battle, unit }) {
            const e = enemiesInGrid(battle, unit)[0];
            if (!e) return;
            const x = e.x, y = e.y, cast = {};
            unit.mem.christField = cast;
            battle.fx('zone', { x, y, radius: num(b2.projectile_range), dur: num(b2.projectile_delay_time), id: unit.id, skill: 'christ:s2' });
            let ticks = 0;
            battle.every(num(b2.interval, 1), (b, job) => {
              if (!up(unit) || unit.mem.christField !== cast || ++ticks > num(b2.projectile_delay_time, 20) / num(b2.interval, 1)) { job.cancel(); return; }
              for (const target of b.foesInRadius(x, y, num(b2.projectile_range, 1.5))) {
                b.dealDamage({ source: unit, target, amount: unit.s.atk * num(b2.atk_scale), type: 'arts', isSkill: true });
                if (target.alive && target.findBuff('neuralBurst')) b.dealDamage({ source: unit, target, amount: unit.s.atk * num(b2.atk_scale_ep), type: 'elemental', element: 'neural', isSkill: true });
              }
            }, { owner: unit });
          },
        },
      },
      talents: [{ install(battle, unit) {
        battle.on('palsyTrigger', ({ enemy }) => {
          if (up(unit) && enemy.alive && enemiesInGrid(battle, unit).includes(enemy)) battle.dealDamage({ source: unit, target: enemy, amount: unit.s.atk * num(t.atk_scale), type: 'elemental', element: 'neural' });
        }, { owner: unit });
      } }],
    };
  },
};
