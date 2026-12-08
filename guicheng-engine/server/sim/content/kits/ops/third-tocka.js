// 冻河：三种一次性标记分别响应受伤、技能就绪或技能开启。每次触发都结算自身天赋。
import { num, talentBb, skillRec } from '../shared/tier1.js';
// The trigger-effect state machine is the same module `S.*` re-exports, imported directly: a kit may not import a folder
// index (`test/content/kits_layout.test.js` forbids `…/index.js` specifiers — they would also create an import cycle).
import {
  applyTriggerEffect, holdsTriggerEffect, triggerEffectOf, consumeTriggerEffect, triggerEffect, triggerCastable,
  attackParamsOf,
} from '../../../triggerEffect.js';

const S1 = 'skchr_tocka_1';
const S2 = 'skchr_tocka_2';
const S3 = 'skchr_tocka_3';
const SELF_ATK_KEY = 'skill:tocka:selfatk';
const T2_TAG = 'tocka:t2';
const aspdKey = source => 'trigger:tocka:aspd:' + source.id;
const newest = (a,b) => b.deploySeq - a.deploySeq || b.id - a.id;
export default {
  char_4244_tocka: (bb, chess, def) => {
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const b3 = skillRec(chess, S3)?.bb ?? {};
    const t0 = talentBb(chess, 0);
    const t1 = talentBb(chess, 1);
    const t1Attack = attackParamsOf(t1);

    const s1Targets = Math.max(1, Math.floor(num(b1.max_target, 1)));
    const s2Targets = Math.max(1, Math.floor(num(b2.max_target, 1)));
    const s3Aspd = num(b3.attack_speed);
    const s3Scale = num(b3['attack@atk_scale'], 1);
    const s3Targets = Math.max(1, Math.floor(num(b3['attack@max_target'], 1)));
    const s3Stun = num(b3['attack@stun']);
    const initAtk = num(b3.bonus_init_atk);
    const decAtk = num(b3.bonus_atk_dec_per_sec);
    const bonusSecs = num(b3.bonus_duration, 15);
    const bonusSp = num(b3.bonus_sp);
    const t2Secs = num(t1Attack.t2_buff_duration, 8);
    const t2Magic = num(t1Attack.t2_magic_atk_scale);
    const t2Atk = num(t1Attack.t2_atk);
    const t2Range = num(t1Attack.projectile_range, 1.5);

    function payload(unit) {
      const params = { once: true, skillId: unit.skill.id, onTrigger: { sp: num(t0.sp), heal_scale: num(t0.heal_scale) } };
      if (unit.skill.id === S1) params.onHit = {
        shield_atk_scale: num(b1.shield_atk_scale), shield_time: num(b1.shield_time, 10), stun: num(b1.stun) };
      if (unit.skill.id === S2) params.onCastable = {
        attack_speed: num(b2.attack_speed), buff_duration: num(b2.buff_duration, 15), autoCast: true, buffKey: aspdKey(unit) };
      return params;
    }

    function installRider(battle, caster) {
      if (!(t2Magic > 0) || caster.mem.tockaRider) return;
      caster.mem.tockaRider = true;
      battle.on('hit', (c) => {
        if (c.source !== caster || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
        if (!c.dmg.isAttack || c.dmg.type === 'element') return;
        if (!caster.mem.tockaAoe) return;
        caster.mem.tockaAoe = false;
        battle.fx('aoe', { x: c.target.x, y: c.target.y, radius: t2Range, id: caster.id, dmgType: 'arts', skill: T2_TAG });
        const victims = [c.target, ...battle.foesInRadius(c.target.x, c.target.y, t2Range).filter((e) => e !== c.target)];
        for (const e of victims) {
          if (!e.alive || e.side !== 'enemy') continue;
          if (e !== c.target) {
            battle.dealDamage(caster, e, { amount: c.dmg.amount, type: 'phys', isSkill: true, tags: ['talent', T2_TAG] });
          }
          battle.applyStatus(e, 'weaken', { duration: t2Secs, value: -t2Atk, source: caster });
          battle.addBuff(e, { key: T2_TAG + ':' + caster.id, duration: t2Secs, refresh: 'replace',
            interval: 1, source: caster, onTick() {
              battle.dealDamage(caster, e, { amount: caster.s.atk * t2Magic, type: 'arts', isSkill: true, tags: ['talent', T2_TAG] });
            } });
        }
      }, { owner: caster });
    }

    function applyTo(battle, unit, target) {
      if (!target || !target.alive) return false;
      const ok = applyTriggerEffect(battle, { source: unit, target, params: payload(unit) });
      if (!ok) return false;
      installRider(battle, unit);
      unit.mem.tockaAoe = true;
      battle.fx('buff', { x: target.x, y: target.y, id: target.id, skill: 'tocka:apply' });
      return true;
    }

    function others(battle, unit, inRange = false) {
      return battle.alliesFor(unit).filter(a => a !== unit && a.kind === 'op'
        && (!inRange || unit.rangeKeySet.has(battle.grid.key(a.tileR, a.tileC))));
    }

    function canMarkSecond(a, unit) {
      return !a.skill.noSkill && a.skill.kind !== 'passive' && !a.skill.active
        && !holdsTriggerEffect(a, unit) && !a.findBuff(aspdKey(unit));
    }

    function triggerThird(battle, unit, holder) {
      triggerEffect(battle, holder, 'skillStart', unit);
      consumeTriggerEffect(battle, holder, 'transfer', unit);
      decayingAtk(battle, unit, holder);
      const ratio = a => a.skill.spTotal / Math.max(1, a.skill.spCost * a.skill.maxCharges);
      const next = others(battle, unit, true).filter(a => a !== holder && !holdsTriggerEffect(a, unit))
        .sort((a,b) => ratio(b) - ratio(a) || newest(a,b))[0];
      if (next) applyTo(battle, unit, next);
    }

    /** 自身（与持有者）攻击力 +bonus_init_atk，按 bonus_atk_dec_per_sec 每秒衰减。 */
    function decayingAtk(battle, unit, extraTarget) {
      if (!(initAtk > 0)) return;
      for (const target of [unit, extraTarget]) {
        battle.addBuff(target, { key: SELF_ATK_KEY + ':' + unit.id, mods: { atkPct: initAtk },
          duration: bonusSecs, interval: 1, refresh: 'replace', tags: ['skill'],
          onTick({ unit: marked, buff }) {
            buff.mods.atkPct = Math.max(0, buff.mods.atkPct - decAtk);
            marked.markDirty();
          } });
      }
    }

    return {
      // ------------------------------------------------------------------------------------------------- S1 一无所有之人
      skillId: S1,
      skill: {
        kind: 'instant',
        onStart({ battle, unit }) {
          const available = others(battle, unit, true).filter(a => !holdsTriggerEffect(a, unit))
            .sort((a,b) => a.hpRatio - b.hpRatio || newest(a,b));
          for (const a of available.slice(0, s1Targets)) applyTo(battle, unit, a);
        },
      },
      skills: {
        // --------------------------------------------------------------------------------------------- S2 意欲呼啸之心
        [S2]: {
          kind: 'instant',
          // 全场选友方，独立于普攻。没有可标记的干员时保留技力。
          trigger: { rule: 'SP_FULL', utility: true },
          canActivate({ battle, unit }) {
            return others(battle, unit).some(a => canMarkSecond(a, unit));
          },
          onStart({ battle, unit }) {
            const all = others(battle, unit).filter(a => canMarkSecond(a, unit)).sort(newest);
            for (const a of all.slice(0, s2Targets)) applyTo(battle, unit, a);
          },
        },
        // --------------------------------------------------------------------------------------------- S3 踽踽独行之春
        [S3]: {
          kind: 'duration',
          duration: num(def.skill?.duration ?? skillRec(chess, S3)?.duration, 20),
          mods: { aspd: s3Aspd },
          attack: { atkScale: s3Scale, maxTargets: s3Targets },
          onStart({ battle, unit }) {
            const eligible = others(battle, unit, true).sort(newest);
            const holder = eligible.find(a => holdsTriggerEffect(a, unit));
            if (holder) triggerThird(battle, unit, holder);
            else if (eligible.length) applyTo(battle, unit, eligible[0]);
            if (bonusSp > 0) battle.every(1, (b, timer) => {
              if (!unit.alive || !unit.skill.active) { timer.cancel(); return; }
              for (const ally of others(b, unit)) if (holdsTriggerEffect(ally, unit)) ally.skill.gainSp(bonusSp, 'tocka');
            }, { owner: unit });
          },
        },
      },
      talents: [
        { // 夜的哑然：`onTrigger` 面随 payload 交给引擎（触发时 +sp / 治疗），这里只把「再次施加也算触发」挂到事件上
          install(battle, unit) {
            if (num(t0.sp) <= 0 && num(t0.heal_scale) <= 0) return;
            battle.on('triggerEffect', (c) => {
              if (!c || c.source !== unit) return;
              battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, skill: 'tocka:trigger' });
              if (c.healed) battle.fx('heal', { x: c.healed.x, y: c.healed.y, id: unit.id, skill: 'tocka:trigger' });
            }, { owner: unit });
          },
        },
      ],
      install(battle, unit) {
        // S3：每次普攻命中额外眩晕 attack@stun(0.5) s（引擎不消费这个键，归 kit）
        if (s3Stun > 0) {
          battle.on('hit', (c) => {
            if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
            const sk = unit.skill;
            if (!sk || sk.id !== S3 || !sk.active || !c.dmg.isAttack) return;
            battle.applyStatus(c.target, 'stun', { duration: s3Stun, source: unit });
          }, { owner: unit });
        }
        function readyEffect(holder) {
          if (!triggerCastable(battle, holder, unit)) return;
          triggerEffect(battle, holder, 'castable', unit);
          consumeTriggerEffect(battle, holder, 'castable', unit);
        }
        battle.on('skillStart', ({ unit: holder }) => {
          const mark = triggerEffectOf(holder, unit);
          if (!mark || !unit.alive) return;
          if (mark.params.skillId === S3) triggerThird(battle, unit, holder);
          if (mark.params.skillId === S2) readyEffect(holder);
        }, { owner: unit });
        if (unit.skill.id !== S2) return;
        battle.on('death', ({ unit: holder }) => {
          if (triggerEffectOf(holder, unit)?.params.skillId === S2) consumeTriggerEffect(battle, holder, 'leave', unit);
        }, { owner: unit });
        battle.every(0.2, () => {
          if (!unit.alive) return;
          for (const a of others(battle, unit)) {
            if (!holdsTriggerEffect(a, unit)) continue;
            const sk = a.skill, flags = a.s.flags;
            if (!sk.ready || sk.active || sk.pending || !a.canAct || flags.silence || flags.noSkill ||
              flags.freeze || flags.sleep || flags.levitate) continue;
            // 只触发增益。实际施放沿用技能自己的选敌、攻击节奏和阻回。
            if (sk.hasCastTarget()) readyEffect(a);
          }
        }, { owner: unit });
      },
    };
  },
};
