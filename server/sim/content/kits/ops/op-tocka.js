// op-tocka.js -- 冻河 (char_4244_tocka), owned 6-star pick.
// Simplified faithful kit: S1 is a support pulse (heal one ally for the shield
// scale), S2 is the ASPD gift, S3 is the long ASPD/ATK stance. Trigger-effect
// bookkeeping of the talents is not modelled by the sim, so the skills carry
// the visible numbers from the skill table.
import { num, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_tocka_1';
const S2 = 'skchr_tocka_2';
const S3 = 'skchr_tocka_3';

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};

export default {
  char_4244_tocka: (bb, chess) => {
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    return {
      skills: {
        [S1]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            const allies = battle.alliesFor(unit).filter((a) => a !== unit && a.alive && a.deployed);
            if (allies.length) battle.heal(unit, allies[0], unit.s.atk * num(b1.shield_atk_scale, 1));
          },
        },
        [S2]: {
          kind: 'duration', duration: num(b2.buff_duration, 15),
          mods: { aspd: num(b2.attack_speed) },
        },
        [S3]: {
          kind: 'duration',
          mods: { aspd: num(b3.attack_speed), atkPct: num(b3['bonus_init_atk']) },
          attack: { atkScale: num(b3['attack@atk_scale'], 1) },
        },
      },
    };
  },
};
