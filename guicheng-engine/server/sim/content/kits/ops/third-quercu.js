// 夏栎: skills convert attacks to healing; shelter uses the shared strongest-value rule.
import { num, talentBb, skillRec, skillBbOf, alliesInGridOf, up, holdProtect, PROTECT_TICK_HOLD, giveSp } from '../shared/tier1.js';
export default {
  char_492_quercu: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, 'skchr_quercu_1'), b2 = skillBbOf(chess, 'skchr_quercu_2');
    const healing = { dmgType: 'heal', heal: { mode: 'single' }, healScale: num(chess.trait?.bb?.heal_scale, 0.75) };
    return {
      skills: {
        skchr_quercu_1: { kind: 'toggle', trigger: 'SP_FULL', mods: { atkPct: num(b1.atk) }, attack: healing },
        skchr_quercu_2: { kind: 'duration', duration: skillRec(chess, 'skchr_quercu_2')?.duration, mods: { aspd: num(b2.attack_speed) }, attack: healing,
          // owner 2026-11-20 (player report): her S2 turns attacks into heals, so it waits for an injured ally like a heal skill
          heal: true, trigger: { rule: 'DEFAULT', allies: true },
          onHit({ target, heal }) { if (heal > 0) giveSp(target, num(b2.sp, 1)); },
        },
      },
      talents: [{ install(battle, unit) {
        const sync = () => {
          if (!up(unit)) return;
          for (const a of alliesInGridOf(battle, unit)) if (a.hpRatio >= num(t.hp_ratio, 0.7)) holdProtect(battle, a, num(t.damage_resistance), PROTECT_TICK_HOLD, unit);
        };
        battle.on('tick', sync, { owner: unit });
        battle.on('deploy', sync, { owner: unit });
        battle.on('hit', sync, { owner: unit, priority: -100 });
      } }],
    };
  },
};
