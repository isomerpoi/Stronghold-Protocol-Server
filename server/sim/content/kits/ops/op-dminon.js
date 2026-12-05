// op-dminon.js -- 国度 (char_4246_dminon), owned 6-star pick.
// Simplified faithful kit: S1 is the ASPD stance, S2 adds ATK and one tile of
// range, S3 is the long ATK/ASPD stance. The trait's 50% physical/arts dodge is
// installed as a permanent talent buff; the "国度" ground aura is represented
// by the arts damage type and the trait text in backups.json.
import { num, skillRec, statBuff } from '../shared/tier1.js';

const S1 = 'skchr_dminon_1';
const S2 = 'skchr_dminon_2';
const S3 = 'skchr_dminon_3';

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};

export default {
  char_4246_dminon: (bb, chess) => {
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    return {
      skills: {
        [S1]: {
          kind: 'duration',
          mods: { aspd: num(b1.attack_speed) },
        },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk), aspd: num(b2.attack_speed), rangeExtend: 1 },
        },
        [S3]: {
          kind: 'duration',
          mods: { atkPct: num(b3.atk), aspd: num(b3.attack_speed) },
          attack: { atkScale: 1 },
        },
      },
      talents: [
        { install(battle, unit) { statBuff(battle, unit, 'talent:dminon:dodge', { dodgePhys: 0.5, dodgeArts: 0.5 }); } },
      ],
    };
  },
};
