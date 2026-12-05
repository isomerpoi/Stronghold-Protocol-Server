// server/sim/content/kits/ops/third-nothin.js — 乌有 (char_455_nothin) kit, tier 3, 行商 (merchant).
// A 第三期 shop operator (act3autochess@V3_1): its chess id (`chess_char_3_20_a`) names another operator on the default
// data, so this is a charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_20_a (Lv4) and its elite _b (Lv7).
//
// - 特性 (行商): 再部署时间减少、撤退不返还费用、在场每 3 s 消耗 3 点费用（不足自动撤退）— the ENGINE's merchant default
//   (professions.js `installMerchant`, `trait.bb.interval` / `.cost`), so the kit adds nothing for it.
// - 出其不意 (talent 0): 若 `delay`(4) s 内没有主动攻击过，下一次攻击的攻击力提升至 `atk_scale`(155%/160%) 并晕眩目标
//   `stun`(4) s. Tracked from `unit.lastAttackAt` on the `beforeAttack` hook; the damage multiplier is applied to the
//   attack's own hits in the `hit` hook (dmg.amount × scale, the 155 % "提升至" not "+55 %") and the stun lands on each
//   target of that attack once [ASSUMED: 官方未说明是否只晕眩主目标；按"这一次攻击的全部击中目标"实现].
// - 未雨绸缪 (S1, AUTO, 5 s): 主动开启时 生命低于 `max_hp_ratio`(20%) 才值得停手 —— 效果为 停止攻击（noAttack）、不阻挡敌人
//   （blockCnt −99 + releaseBlocked，被阻挡的敌人继续走）、更不容易被选中（taunt +`taunt_level` = −1）、每秒回复
//   `hp_recovery_per_sec_by_max_hp_ratio`(9%/12%) 最大生命（生命回复速度：`hpRegenRatio`，不受禁疗影响，§7.2）。
//   被动：携带该技能时阻挡数 +`block_cnt`(1) — a persistent buff while that skill is the selected one。
// - 临阵（S2, MANUAL, 无限持续可主动关闭 → `kind: 'toggle'`）: 攻击力 +`atk`(30%/40%)，并在开启时从三种效果里**随机一种**:
//   (a) 每次攻击使目标攻击速度 −`attack_speed_down.attack_speed`(25/30)，持续 `duration`(5) s 不叠加;
//   (b) 攻击速度 +`attack_speed`(20/25); (c) 物理闪避 +`prob`(35%/40%) 且阻挡数 +`block_cnt`(1).
//   随机抽取用 `battle.rng.pick`（同一 seed 确定性），具体分支记在 `unit.mem` 里便于测试与回放。

import { num, talentBb, skillBbOf, up, onHitBy, statBuff } from '../shared/tier1.js';

const S1 = 'skchr_nothin_1';
const S2 = 'skchr_nothin_2';
const BLOCK_KEY = 'talent:nothin:s1block';
const ASPD_KEY = 'skill:nothin:s2aspd';
const DODGE_KEY = 'skill:nothin:s2dodge';
const SLOW_KEY = 'skill:nothin:s2slow';

export default {
  char_455_nothin: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const delay = num(t.delay, 4);
    const critScale = Math.max(1, num(t.atk_scale, 1.55));
    const critStun = num(t.stun);
    const s1Block = Math.max(0, Math.floor(num(b1.block_cnt)));
    const s1Regen = num(b1.hp_recovery_per_sec_by_max_hp_ratio);
    const s1Taunt = num(b1.taunt_level);
    const hpThreshold = num(b1.max_hp_ratio, 0.2);
    const s2Atk = num(b2.atk);
    const s2Slow = Math.abs(num(b2['nothin_s_2[a][attack_speed_down].attack_speed']));
    const s2SlowDur = num(b2['nothin_s_2[a][attack_speed_down].duration'], 5);
    const s2Aspd = num(b2.attack_speed);
    const s2Prob = num(b2.prob);
    const s2Block = Math.max(0, Math.floor(num(b2.block_cnt)));

    const clearS2 = (battle, unit) => {
      for (const k of [ASPD_KEY, DODGE_KEY, BLOCK_KEY + ':s2']) if (unit.findBuff(k)) battle.removeBuff(unit, k);
    };

    return {
      skills: {
        [S1]: {
          kind: 'duration',
          duration: num(def.skill?.duration, 5), trigger: 'NEVER',
          mods: { hpRegenRatio: s1Regen, blockCnt: -99, taunt: s1Taunt },
          attack: { noAttack: true },
          onStart({ battle, unit }) { battle.releaseBlocked(unit); },
        },
        [S2]: {
          kind: 'toggle',
          mods: { atkPct: s2Atk },
          onStart({ battle, unit }) {
            clearS2(battle, unit);
            const roll = battle.rng.pick(['slow', 'aspd', 'dodge']);
            unit.mem.nothinRoll = roll;
            if (roll === 'aspd' && s2Aspd > 0) statBuff(battle, unit, ASPD_KEY, { aspd: s2Aspd });
            if (roll === 'dodge') {
              if (s2Prob > 0) battle.addBuff(unit, { key: DODGE_KEY, mods: { dodgePhys: s2Prob }, duration: Infinity, persist: true });
              if (s2Block > 0) statBuff(battle, unit, BLOCK_KEY + ':s2', { blockCnt: s2Block });
            }
          },
          onEnd({ battle, unit }) { clearS2(battle, unit); unit.mem.nothinRoll = null; },
        },
      },
      talents: [
        { // 出其不意
          install(battle, unit) {
            if (!(critScale > 1) && !(critStun > 0)) return;
            battle.on('beforeAttack', (ctx) => {
              if (ctx.attacker !== unit) return;
              const last = unit.lastAttackAt;
              unit.mem.nothinCrit = last == null ? true : battle.time - last >= delay;
            }, { owner: unit, priority: -50 });
            onHitBy(battle, unit, ({ dmg, target }) => {
              if (!up(unit) || !dmg || !dmg.isAttack || !unit.mem.nothinCrit) return;
              if (critScale > 1) {
                if (typeof dmg.amount === 'number') dmg.amount *= critScale;
                else if (typeof dmg.value === 'number') dmg.value *= critScale;
              }
              if (critStun > 0 && target && target.alive) battle.applyStatus(target, 'stun', { duration: critStun, source: unit });
              unit.mem.nothinCrit = false;
            });
            // S2 (a): 每次攻击使目标攻击速度下降，持续 5 s 不叠加（同名效果取最强）
            onHitBy(battle, unit, ({ target, dmg }) => {
              if (!up(unit) || !dmg?.isAttack || !target?.alive) return;
              if (unit.mem.nothinRoll !== 'slow' || !(s2Slow > 0)) return;
              battle.applyStrongest(target, SLOW_KEY, { value: s2Slow, mods: (value) => ({ aspd: -value }), duration: s2SlowDur, source: unit });
            });
          },
        },
      ],
      install(battle, unit) {
        // S1 被动：携带该技能时阻挡数 +block_cnt（不是技能期间）
        if (unit.skill?.id !== S1) return;
        if (s1Block > 0) statBuff(battle, unit, BLOCK_KEY, { blockCnt: s1Block });
        battle.on('tick', () => {
          const sk = unit.skill;
          if (unit.hpRatio < hpThreshold && up(unit) && unit.canAct && sk.ready && !sk.active && !sk.opCooling && !unit.s.flags.silence && !unit.s.flags.noSkill) {
            sk.activate('lowHp');
          }
        }, { owner: unit });
      },
    };
  },
};
