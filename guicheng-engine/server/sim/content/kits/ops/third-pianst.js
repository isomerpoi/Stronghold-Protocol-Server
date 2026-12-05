// server/sim/content/kits/ops/third-pianst.js — 车尔尼 (char_4047_pianst) kit, tier 3, 重装 (TANK / artsprotector).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_01_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「**技能开启时**普通攻击会造成法术伤害」: both skills carry `attack: { dmgType: 'arts' }`, so her attacks are
//   arts only while one of them runs (the record itself is `dmgType: phys`).
// - 回声 (talent 0): 法术抗性 +`magic_resistance`(10)；每次受到**法术**攻击时对来源造成 `atk_scale`(85%) × ATK 的法术伤害
//   — a persistent `resFlat` buff plus a `damaged` hook that reflects on arts HP damage she takes.
// - 纷飞十指 (S1, 27 s): 攻击力 +`atk`(35%)，法术抗性 +`magic_resistance`(65).
// - 曲惊四座 (S2, 20 s): 生命上限 +`max_hp`(50%)、自身更容易受到敌人攻击 (`taunt_level` 1)；每次受到攻击攻击力 +`atk`(20%)，
//   最多 `max_stack_cnt`(10) 层；技能结束时对周围所有敌人造成 `atk_scale`(170%) × ATK 的法术伤害
//   ([ASSUMED] the end blast radius: the record names only fx bounds, so RING1 = the 8 surrounding tiles).

import { num, talentBb, skillRec, statBuff, RING1 } from '../shared/tier1.js';

const S1 = 'skchr_pianst_1';
const S2 = 'skchr_pianst_2';
const ECHO_KEY = 'talent:pianst:res';
const STACK_KEY = 'skill:pianst:stacks';
const REFLECT_TAG = 'pianst:echo';

export default {
  char_4047_pianst: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const resUp = num(t0.magic_resistance);
    const reflectScale = num(t0.atk_scale);
    const stackStep = num(b2.atk);
    const stackMax = Math.max(1, Math.floor(num(b2.max_stack_cnt, 1)));
    const endScale = num(b2.atk_scale);

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 27),
        mods: { atkPct: num(b1.atk), resFlat: num(b1.magic_resistance) },
        attack: { dmgType: 'arts' },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 20),
          mods: { hpPct: num(b2.max_hp), taunt: num(b2.taunt_level, 1) },
          attack: { dmgType: 'arts' },
          onEnd({ battle, unit }) {
            if (!(endScale > 0)) return;
            battle.fx('aoe', { x: unit.x, y: unit.y, radius: RING1, id: unit.id, dmgType: 'arts', skill: 'pianst:end' });
            for (const e of battle.foesInRadius(unit.x, unit.y, RING1)) {
              if (!e.alive || e.side !== 'enemy') continue;
              battle.dealDamage(unit, e, {
                amount: unit.s.atk * endScale, type: 'arts', isSkill: true, tags: ['skill', 'pianst:end'],
              });
            }
          },
        },
      },
      talents: [
        { // 回声
          install(battle, unit) {
            if (resUp) statBuff(battle, unit, ECHO_KEY, { resFlat: resUp });
            // 每次受到攻击时攻击力 +atk（曲惊四座期间，最多 max_stack_cnt 层）
            battle.on('damaged', (c) => {
              if (c.target !== unit || !(c.amount > 0)) return;
              const sk = unit.skill;
              if (!sk || sk.id !== S2 || !sk.active) return;
              battle.addBuff(unit, {
                key: STACK_KEY, mods: { atkPct: stackStep }, refresh: 'stack', stacks: 1, maxStacks: stackMax,
                duration: Infinity, tags: ['skill'],
              });
            }, { owner: unit });
            // 受到法术攻击时反伤
            if (!(reflectScale > 0)) return;
            battle.on('damaged', (c) => {
              if (c.target !== unit || !c.dmg || c.dmg.type !== 'arts' || !(c.amount > 0)) return;
              if (c.dmg.tags && c.dmg.tags.includes(REFLECT_TAG)) return;
              const src = c.source;
              if (!src || src.side !== 'enemy' || !src.alive) return;
              battle.dealDamage(unit, src, {
                amount: unit.s.atk * reflectScale, type: 'arts', isSkill: true, tags: ['talent', REFLECT_TAG],
              });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
