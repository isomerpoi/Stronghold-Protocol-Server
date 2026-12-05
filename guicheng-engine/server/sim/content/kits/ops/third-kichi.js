// server/sim/content/kits/ops/third-kichi.js — 吉星 (char_4203_kichi) kit, tier 3, 狙击 (SNIPER / reaperrange).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_17_a (`trait.bb`, `talents[].bb`, `skills[].bb` at
// Lv4) and its elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「攻击范围内的所有敌人，对自己前方一横排的敌人攻击力提升至 `atk_scale`(150%)」:
//   [ASSUMED] 「所有敌人」 = no target cap (the record gives none; `maxTargets` is set high),
//   [ASSUMED] 「前方一横排」 = the tiles of her OWN row that lie ahead of her inside her range (a horizontal line on
//   screen) — her range grid is a 3-row box, so the row test is what the text names; those victims take ×`atk_scale`.
// - 好运连击！ (talent 0): 上场后每击倒过**一种**敌人，自身造成的伤害 +`damage_scale`(7%)，最多 `max_stack_cnt`(3) 层 —
//   the `kill` hook counts distinct enemy kinds she killed (`damageDealtMul` via `dmgDealtMul`).
// - 欢迎您来！ (S1, 33 s): 攻击间隔略微增大 (`base_attack_time` +0.5 s), 每次攻击后攻击力 +`atk`(15%)，最多 `max_stack_cnt`(4) 层.
// - 吉星高照！ (S2, 27 s): 攻击间隔增大 (+0.7 s), 攻击力 +`atk`(45%)；每次命中依次循环施加 停顿(`attack@sluggish` 1 s) →
//   束缚(`attack@unmoveable` 1 s, the engine's `bind`) → 晕眩(`attack@stun` 1 s).

import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_kichi_1';
const S2 = 'skchr_kichi_2';
const LUCK_KEY = 'talent:kichi:luck';
const S1_STACK_KEY = 'skill:kichi:welcome';
const CYCLE = Object.freeze(['sluggish', 'bind', 'stun']);

export default {
  char_4203_kichi: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const luckStep = num(t0.damage_scale);
    const luckMax = Math.max(0, Math.floor(num(t0.max_stack_cnt, 3)));
    const s1Step = num(b1.atk);
    const s1Max = Math.max(1, Math.floor(num(b1.max_stack_cnt, 1)));

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skills?.[S1]?.duration ?? skillRec(chess, S1)?.duration, 33),
        mods: { batPct: num(b1.base_attack_time) / Math.max(1e-6, num(chess?.stats?.bat, 1)), atkPct: 0 },
        // 每次攻击后攻击力+atk，最多 max_stack_cnt 层
        onAttack({ battle, unit }) {
          if (!(s1Step > 0)) return;
          battle.addBuff(unit, {
            key: S1_STACK_KEY, mods: { atkPct: s1Step }, refresh: 'stack', stacks: 1, maxStacks: s1Max,
            duration: Infinity, tags: ['skill'],
          });
          battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, skill: 'kichi:welcome' });
        },
        onEnd({ battle, unit }) { battle.removeBuff(unit, S1_STACK_KEY); },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 27),
          mods: { atkPct: num(b2.atk), batPct: num(b2.base_attack_time) / Math.max(1e-6, num(chess?.stats?.bat, 1)) },
          onStart({ unit }) { unit.mem.kichiCycle = 0; },
        },
      },
      talents: [
        { // 好运连击！
          install(battle, unit) {
            if (!(luckStep > 0) || !luckMax) return;
            unit.mem.kichiKills = new Set();
            battle.on('kill', (c) => {
              if (c.killer !== unit || !c.victim || c.victim.side !== 'enemy') return;
              const kind = c.victim.defId ?? c.victim.def?.id ?? c.victim.id;
              if (unit.mem.kichiKills.has(kind)) return;
              unit.mem.kichiKills.add(kind);
              const n = Math.min(luckMax, unit.mem.kichiKills.size);
              battle.addBuff(unit, { key: LUCK_KEY, mods: { dmgDealtMul: 1 + luckStep * n }, refresh: 'replace', visible: true });
            }, { owner: unit });
          },
        },
      ],
      install(battle, unit) {
        // 吉星高照！的循环异常：每次命中依次施加 停顿 → 束缚 → 晕眩（skill 的 attack.onHit 不为普通攻击触发，改用 hit 钩子）
        battle.on('hit', (c) => {
          if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
          const sk = unit.skill;
          if (!sk || sk.id !== S2 || !sk.active) return;
          if (c.dmg.type === 'element') return;
          const i = unit.mem.kichiCycle ?? 0;
          unit.mem.kichiCycle = (i + 1) % CYCLE.length;
          const status = CYCLE[i];
          const key = status === 'sluggish' ? 'attack@sluggish' : status === 'bind' ? 'attack@unmoveable' : 'attack@stun';
          const dur = num(b2[key], 1);
          if (dur > 0) battle.applyStatus(c.target, status, { duration: dur, source: unit });
        }, { owner: unit });
      },
    };
  },
};
