// server/sim/content/kits/ops/third-jaksel.js — 杰克 (char_347_jaksel) kit, tier 1, 斗士 (fighter).
// 第三期 shop operator (act3autochess@V3_1): a charId kit in THIRD_KIT_FILES (README "Registering a kit", §35.22.9).
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_12_a (Lv4) / _b (Lv7).
//
// - 极速闪避 (talent 0): 物理闪避 `prob`(18%/21%)；闪避成功后攻击速度 +`charge_atk_speed_on_evade.attack_speed`(6)，
//   持续 `…duration`(5) s 不叠加. The dodge is a persistent `dodgePhys` buff; the proc rides the engine's dodge hook.
// - 出其不意·先手 (S1, AUTO, 下次攻击): 攻击力提升至 `atk_scale`(180%/210%) — `attack: { atkScale }`.
// - 闪避 (S2, MANUAL, 10 s): 停止攻击（noAttack）、额外物理闪避 `prob`(50%/60%)；闪避成功后立即反击一次，
//   造成 `attack@atk_scale`(135%/150%) 物理伤害，反击间隔不小于 `base_attack_time`(0.8/0.6) 的攻击间隔系数。
//   动画/逻辑上"反击"是额外一击：用 `hit` 钩子（见你踩过的坑②：普通攻击走 `hit`，不是 `attack.onHit`）在闪避后
//   对最近敌人补一次伤害，并用 `unit.mem` 记录冷却时间。

import { num, talentBb, skillBbOf, statBuff, up, enemiesInGrid } from '../shared/tier1.js';

const S1 = 'skchr_jaksel_1';
const S2 = 'skchr_jaksel_2';
const DODGE_KEY = 'talent:jaksel:dodge';
const ASPD_KEY = 'talent:jaksel:aspd';

export default {
  char_347_jaksel: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const tDodge = num(t.prob);
    const evAspd = num(t['charge_atk_speed_on_evade.attack_speed']);
    const evDur = num(t['charge_atk_speed_on_evade.duration'], 5);
    const s1Scale = Math.max(0.01, num(b1.atk_scale, 1));
    const s2Dodge = num(b2['jaksel_skill_2[evade].prob']);
    const s2Scale = num(b2['attack@atk_scale'], 1);
    const s2Bat = num(b2.base_attack_time, 0.8);

    return {
      skills: {
        [S1]: { kind: 'instant', attack: { atkScale: s1Scale } },
        [S2]: {
          kind: 'duration',
          duration: num(def.skill?.duration, 10),
          mods: { dodgePhys: s2Dodge },
          attack: { noAttack: true },
          onStart({ unit }) { unit.mem.jakselCounter = -Infinity; },
        },
      },
      talents: [{
        install(battle, unit) {
          if (tDodge > 0) statBuff(battle, unit, DODGE_KEY, { dodgePhys: tDodge });
          battle.on('dodge', ({ target, cancelled }) => {
            if (target !== unit || !cancelled || !up(unit)) return;
            if (evAspd > 0) battle.addBuff(unit, { key: ASPD_KEY, mods: { aspd: evAspd }, duration: evDur });
            if (unit.skill?.id !== S2 || !unit.skill.active || !unit.canAct) return;
            if (battle.time - unit.mem.jakselCounter < unit.s.interval * s2Bat) return;
            const foe = enemiesInGrid(battle, unit, null, { n: 1, canHitFly: false })[0];
            if (!foe) return;
            unit.mem.jakselCounter = battle.time;
            battle.dealDamage(unit, foe, { amount: unit.s.atk * s2Scale, type: 'phys', isSkill: true, tags: ['skill', 'jaksel:s2'] });
            battle.fx('strike', { x: foe.x, y: foe.y, id: unit.id, skill: 'jaksel:s2' });
          }, { owner: unit });
        },
      }],
    };
  },
};
