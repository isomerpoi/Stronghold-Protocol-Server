// server/sim/content/kits/ops/third-meteo.js — 陨星 (char_219_meteo) kit, tier 1, 狙击 (SNIPER / aoesniper).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_17_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「攻击造成群体物理伤害」 is the aoesniper profession's own splash — no kit code.
// - 爆破附着改装 (talent 0): 「普通攻击和技能释放时，`prob`(15%) 几率当次攻击的攻击力 +`atk`(60%)」— a `hit` hook roll
//   ([ASSUMED] the skill-cast part rides on the same roll: the projectile a skill fires is the attack it modifies).
// - 霰射弹头 (S1, AUTO): 下次攻击的爆炸范围扩大，`atk_scale`(150%) × ATK 物理 — [ASSUMED] the wider blast radius (+1 tile).
// - 高爆弹头 (S2, instant): 立即发射火焰弹，对目标范围所有敌人造成 `atk_scale`(210%) × ATK 物理，命中目标
//   `duration`(10) s 内防御力 −`def`(170).

import { num, talentBb, skillRec, RING1 } from '../shared/tier1.js';
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skchr_meteo_1';
const S2 = 'skchr_meteo_2';
const ARMOR_KEY = 'skill:meteo:defdown';

export default {
  char_219_meteo: (bb, chess, _def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const prob = num(t0.prob);
    const bonus = num(t0.atk);
    const s2Scale = num(b2.atk_scale, 2.1);
    const s2Def = num(b2.def);
    const s2Secs = num(b2.duration, 10);
    const firstFoe = (battle, unit) => (battle.enemiesInKeys(unit.rangeKeys || [], unit, { canHitFly: true }) || [])[0] ?? null;

    return {
      skill: {
        kind: 'instant',
        attack: { atkScale: num(b1.atk_scale, 1.5), splashRadius: 1.5 },   // 「爆炸范围扩大」 [ASSUMED +1 tile]
      },
      skills: {
        [S2]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            const e = firstFoe(battle, unit);
            if (!e) return;
            battle.fx('aoe', { x: e.x, y: e.y, radius: RING1, id: unit.id, dmgType: 'phys', skill: 'meteo:he' });
            for (const t of battle.foesInRadius(e.x, e.y, RING1)) {
              if (!t.alive || !canTargetEnemy(unit, t, { canHitFly: true })) continue;
              battle.dealDamage(unit, t, {
                amount: unit.s.atk * s2Scale, type: 'phys', isSkill: true, tags: ['skill', 'meteo:he'],
              });
              if (s2Def) {
                battle.addBuff(t, { key: ARMOR_KEY, mods: { defFlat: s2Def }, duration: s2Secs, refresh: 'replace' });
              }
            }
          },
        },
      },
      talents: [
        { // 爆破附着改装
          install(battle, unit) {
            if (!(prob > 0) || !(bonus > 0)) return;
            battle.on('hit', (c) => {
              if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
              if (c.dmg.type === 'element') return;
              if (!battle.rng.chance(prob)) return;
              c.dmg.amount *= 1 + bonus;
              battle.fx('crit', { x: c.target.x, y: c.target.y, id: unit.id });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
