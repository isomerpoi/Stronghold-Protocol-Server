// server/sim/content/kits/ops/third-astesi.js — 星极 (char_274_astesi) kit, tier 2, 近卫 (WARRIOR / artsfghter).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_2_19_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「攻击造成法术伤害」 is the record's own `dmgType: arts` (the artsfghter profession) — no kit code.
// - 天体仪 (talent 0): 每在场上停留 `interval`(20 s) 攻击速度 +`attack_speed`(3)，最多 `max_stack_cnt`(5) 层 — one
//   `battle.every` per interval, stacking an `aspd` buff.
// - 星座守护 (S1, 30 s): 攻击力 +`atk`(30%)，防御力 +`def`(45%).
// - 星辉剑 (S2, 11 s): 攻击力 +`atk`(45%)，防御力 +`def`(45%)，阻挡数 +`block_cnt`(1)，并且同时攻击阻挡的所有敌人
//   ([ASSUMED] the record gives no target count: `maxTargets` = her block count after the bonus, 2).

import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_astesi_1';
const S2 = 'skchr_astesi_2';
const STACK_KEY = 'talent:astesi:sextant';

export default {
  char_274_astesi: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const every = Math.max(1e-6, num(t0.interval, 20));
    const step = num(t0.attack_speed);
    const cap = Math.max(1, Math.floor(num(t0.max_stack_cnt, 1)));
    const blockAdd = Math.max(0, Math.floor(num(b2.block_cnt)));
    const blockNow = Math.max(1, Math.floor(num(chess?.stats?.blockCnt, 1)) + blockAdd);

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 30),
        mods: { atkPct: num(b1.atk), defPct: num(b1.def) },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 11),
          mods: { atkPct: num(b2.atk), defPct: num(b2.def), blockCnt: blockAdd },
          targeting: { maxTargets: blockNow },   // 「同时攻击阻挡的所有敌人」 [ASSUMED: no count in the record]
        },
      },
      talents: [
        { // 天体仪
          install(battle, unit) {
            if (!(step > 0)) return;
            battle.on('deploy', ({ unit: deployed, move }) => {
              if (deployed !== unit || move) return;
              const deployment = unit.deploySeq;
              let stacks = 0;
              battle.every(every, (b, timer) => {
                if (!unit.alive || !unit.deployed || unit.deploySeq !== deployment) { timer.cancel(); return; }
                battle.addBuff(unit, {
                  key: STACK_KEY, mods: { aspd: step }, refresh: 'stack', stacks: 1, maxStacks: cap,
                });
                battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, skill: 'astesi:sextant' });
                if (++stacks >= cap) timer.cancel();
              }, { owner: unit });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
