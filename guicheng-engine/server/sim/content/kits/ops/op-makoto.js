import { packTiles, withBattleEffects } from '../shared/packEffects.js';
// Persona phases are simulation state; the view follows the emitted form.
import { weaknessRetype } from '../../items/battle.js';
import {
  NINE, altSkills, copyGrid, defOf, fx, gridKeys, num, onTiles, selectedId, skillData, talentBb, traitBb,
} from '../shared/mod-tier3.js';

export default {
  char_4217_makoto: withBattleEffects((bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0), t1 = talentBb(d, 1);
    const dollHpBonus = num(traitBb(d).max_hp);
    const stats = { atk: num(t0.atk, 0.4), bat: num(t0.base_attack_time, 0.4), hp: num(t0.max_hp_t1, 0.35) + dollHpBonus, sluggish: num(t0.sluggish, 0) };
    const sees = num(t1.atk_scale, 1.8);
    const sid = selectedId(chess, d);
    const baseBat = Math.max(0.1, num(chess?.stats?.bat, 1) || 1);

    const bodyGrid = copyGrid(d.rangeGrid) ?? copyGrid(chess?.rangeGrid) ?? null;

    const dollRaw = num(traitBb(d).duration, num(d?.raw?.trait?.bb?.duration, 20));
    const dollDuration = dollRaw > 0 ? dollRaw : 20;
    const maskToken = m => m === 'orpheus' ? 'token_makoto_orpheus' : 'token_makoto_thanatos';
    const maskForm = m => sid === 'skchr_makoto_3'
      ? (m === 'orpheus' ? 'doll3p2' : 'doll3p1')
      : (m === 'orpheus' ? 'doll1' : 'doll2');
    const maskGrid = (() => {
      const cands = [d.skill?.rangeGrid, ...(d.skills ?? []).map((s) => s?.rangeGrid), d.talents?.[0]?.rangeGrid, d.talents?.[1]?.rangeGrid]
        .filter((g) => Array.isArray(g) && g.length);
      return cands.reduce((a, b) => (b.length > (a?.length ?? 0) ? b : a), null) ?? copyGrid(d.talents?.[0]?.rangeGrid) ?? NINE;
    })();

    const showMask = (battle, unit) => {
      const f = maskForm(unit.mem.makotoMask);
      if (unit.mem.makotoForm === f) return;
      unit.mem.makotoForm = f;
      unit.mem.makotoHeal = 0;
      unit.form = f;
      battle.fx('phase', { x: unit.x, y: unit.y, id: unit.id, kind: f, form: f });
      if (battle.recordEvents) {
        const untilSubstituteEnds = unit.findBuff('trait:substitute')?.timeLeft;
        const dur = Number.isFinite(untilSubstituteEnds) && untilSubstituteEnds > 0 ? untilSubstituteEnds : dollDuration;
        fx(battle, 'packMask', unit, { token: maskToken(unit.mem.makotoMask), skill: sid, mask: unit.mem.makotoMask,
          skin: unit.skin, src: unit.id, tiles: packTiles(battle, unit), dur });
      }
    };
    const hideMask = (battle, unit) => {
      if (unit.mem.makotoForm == null) return;
      unit.mem.makotoForm = null;
      unit.form = null;
      battle.fx('phase', { x: unit.x, y: unit.y, id: unit.id, kind: 'base', form: null });
      fx(battle, 'packField', unit, { src: unit.id, skill: sid, on: false });
    };

    const applyMask = (battle, unit) => {
      if (unit.trait.doll && unit.alive) {
        if (unit.mem.makotoMask == null) {
          unit.mem.makotoMask = sid === 'skchr_makoto_1' ? 'orpheus' : 'thanatos';
          unit.mem.makotoRelay = unit.mem.makotoMask === 'thanatos' ? 1 : 2;
          unit.rangeGrid = maskGrid;
          battle.refreshRange(unit);
        }
        if (sid === 'skchr_makoto_3' && unit.mem.makotoMask === 'orpheus' && !unit.findBuff('makoto:dollBlock')) {
          const sub = unit.findBuff('trait:substitute');
          // Replace the profession's zero-block offset with the mask's block count.
          const bonus = num(bb['attack@block_cnt'], 2) - unit.base.blockCnt - (sub?.mods?.blockCnt ?? 0);
          battle.addBuff(unit, { key: 'makoto:dollBlock', mods: { blockCnt: bonus } });
        }
        unit.mem.makotoSaw = true;
        showMask(battle, unit);
        if (!unit.findBuff('makoto:mask')) {
          const mods = {};
          if (stats.atk) mods.atkPct = stats.atk;
          if (stats.bat) mods.batPct = stats.bat / baseBat;
          if (stats.hp > 0 && stats.hp < 5) {
            const sub = unit.findBuff('trait:substitute');
            const share = num(sub?.mods?.hpMul, 1) || 1;
            if (share > 0) mods.hpMul = (1 + stats.hp) / share;
          }
          battle.addBuff(unit, { key: 'makoto:mask', mods });
        }
      } else {
        if (unit.findBuff('makoto:mask')) battle.removeBuff(unit, 'makoto:mask');
        if (unit.findBuff('makoto:dollBlock')) battle.removeBuff(unit, 'makoto:dollBlock');
        hideMask(battle, unit);
      }
    };

    const allOutAttack = (battle, unit) => {
      if (!(sees > 0)) return;
      const list = battle.enemiesInRadius(unit.x, unit.y, 1.5);
      if (!list.length) return;
      fx(battle, 'aoe', unit, { radius: 1.5, skill: 'makotoSees' });
      for (const e of list) {
        battle.dealDamage(unit, e, { amount: unit.s.atk * sees, type: 'true', isSkill: true, tags: ['talent', 'makotoSees'] });
      }
    };

    const use = (battle, unit, m, initial = true) => {
      if (initial && sid === 'skchr_makoto_3' && unit.mem.makotoMask === 'thanatos' && unit.trait.doll) m = 'orpheus';

      battle.emit('dollSwitch', { unit, reason: 'skill', done: false });

      if (unit.rangeGrid !== maskGrid) { unit.rangeGrid = maskGrid; battle.refreshRange(unit); }
      unit.mem.makotoMask = m;

      if (m === 'orpheus') unit.mem.makotoRelay = 2;
      else if (unit.mem.makotoRelay !== 2) unit.mem.makotoRelay = 1;
      applyMask(battle, unit);
    };

    const restartBar = (battle, unit, reason = 'relay') => {
      const sk = unit.skill;
      if (!sk || sk.noSkill || sk.kind !== 'duration') return false;
      if (sk.active) { sk.timeLeft = sk.duration; return true; }
      sk.sp = 0;
      return sk.activate(reason, { free: true });
    };

    // S2 grants a fresh duration; S3's recast and lethal paths preserve the current one.
    const relayToOrpheus = (battle, unit) => {
      const existing = unit.findBuff('trait:substitute');
      if (existing) existing.timeLeft = dollDuration;
      unit.mem.makotoRelay = 2;
      use(battle, unit, 'orpheus', false);    // emit `dollSwitch` (a fresh DOLL_SWITCH + dollDuration state), mask = P2
      restartBar(battle, unit);               // the user's "这时候是新的技能条": the P2 half gets its own 20 s bar
    };

    const hurtAllyInRange = (battle, unit, lim) => {
      const keys = new Set(gridKeys(maskGrid, unit));
      return battle.injuredAlliesInKeys(keys, unit).find((a) => a.hpRatio < lim) ?? null;
    };

    const orpheusRegen = (battle, unit, heal, healN) => {
      if (!(heal > 0)) return;
      const hurt = battle.injuredAlliesInKeys(new Set(gridKeys(maskGrid, unit)), unit).slice(0, healN);
      for (const a of hurt) battle.heal(unit, a, unit.s.atk * heal, a === unit ? { ignoreHealFree: true } : undefined);
    };

    const thanatosAttack = (s, o) => {
      const scv = num(s.bb['attack@atk_scale'], 2);
      const fear = num(o.fear, 0), p = num(o.prob, 0), killAt = num(o.killAt, 0), kill = num(o.kill, 0);
      const spec = {
        atkScale: scv,
        dmgType: 'arts',

        maxTargets: o.maxTargets ?? undefined,
        tags: ['skill', 'makoto'],
        onEachHit({ battle, unit, target }) {
          if (!target || !target.alive) return;

          if (!fear || !(p > 0)) return;
          const wasFeared = !!target.findBuff('fear');   // "范围内恐惧中的敌人" — the state before this hit's own roll
          let feared = false;
          if (battle.rng.chance(p)) { battle.applyStatus(target, 'fear', { duration: fear, source: unit }); feared = true; }
          if (!target.alive || !(wasFeared || feared)) return;
          if (kill > 0 && target.hp < unit.s.atk * killAt) {
            battle.dealDamage(unit, target, { amount: kill, type: 'true', isSkill: true, tags: ['skill', 'makotoExecute'] });
          }
        },
      };
      // The trigger only inspects attack.noAttack; effectiveProfile enumerates combat overrides.
      return new Proxy(spec, {
        get: (t, k) => (k === 'noAttack' ? true : t[k]),
      });
    };

    const hurtLowAlly = (battle, unit) => hurtAllyInRange(battle, unit, 0.5);
    const healLowAlly = (battle, unit, hs) => {
      const a = hurtLowAlly(battle, unit);
      if (!a || !(hs > 0)) return null;

      battle.heal(unit, a, unit.s.atk * hs, a === unit ? { ignoreHealFree: true } : undefined);
      return a;
    };

    const s1 = (s) => ({
      kind: 'duration',
      duration: dollDuration,
      trigger: { rule: 'ACTIVE_RANGE', grid: maskGrid },

      targeting: { canHitFly: true },
      attack: {
        atkScale: num(s.bb['attack@atk_scale'], 2.1),
        dmgType: 'arts',

        maxTargets: 1,
        tags: ['skill', 'makoto'],
      },
      onStart({ battle, unit, reason }) {
        if (reason === 'relay') return;
        use(battle, unit, 'orpheus');
      },
    });
    const s2 = (s) => ({
      kind: 'duration',
      duration: dollDuration,
      relayMask: 'orpheus',                  // 塔纳托斯 → 俄耳甫斯 (the user's chain)
      trigger: { rule: 'ACTIVE_RANGE', grid: maskGrid },
      attack: thanatosAttack(s, {
        maxTargets: Math.max(1, Math.floor(num(s.bb['attack@max_target'], 4))),
        fear: num(s.bb['attack@fear'], 1.5), prob: num(s.bb['attack@prob'], 0.35),
        killAt: num(s.bb['attack@kill_atk_scale'], 2.5), kill: num(s.bb['attack@kill_damage'], 1e7),
      }),
      onStart({ battle, unit, reason }) {
        if (reason === 'relay') return;      // the relay's fresh bar: the state entry already ran in relayToOrpheus
        use(battle, unit, 'thanatos');
      },
    });
    const s3 = (s) => {
      const heal = num(s.bb['attack@heal_scale'], 0.3), healN = Math.max(1, Math.floor(num(s.bb['attack@max_target_heal'], 4)));

      return {
        onRecast({ battle, unit }) {
          if (!unit.trait.doll || unit.trait.dollSwitching || unit.mem.makotoMask !== 'thanatos') return false;
          use(battle, unit, 'orpheus', false);
          return true;
        },

        kind: 'duration',
        duration: dollDuration,

        trigger: { rule: 'ACTIVE_RANGE', grid: maskGrid },
        mods: { aspd: num(s.bb['talent@attack_speed'], 45) },

        targeting: { rangeGrid: maskGrid, maxTargets: Math.max(1, Math.floor(num(s.bb['attack@max_target'], 4))), allInRange: false, canHitFly: true },

        attack: thanatosAttack(s, {
          maxTargets: Math.max(1, Math.floor(num(s.bb['attack@max_target'], 4))),
        }),
        onStart({ battle, unit, reason }) {
          if (reason !== 'relay') use(battle, unit, 'thanatos');
        },
        onTick({ battle, unit, skill, dt }) {
          if (unit.mem.makotoMask !== 'orpheus' || !skill.active) return;
          unit.mem.makotoHeal = (unit.mem.makotoHeal ?? 0) + (dt || 0);
          if (unit.mem.makotoHeal < 1) return;
          unit.mem.makotoHeal = 0;
          orpheusRegen(battle, unit, heal, healN);
        },
      };
    };
    const skills = altSkills(chess, d, bb, {
      skchr_makoto_1: s1,
      skchr_makoto_2: s2,
      skchr_makoto_3: s3,
    });
    const kit = {
      trait: {
        canAttack: (battle, u) => {
          const m = u.mem.makotoMask ?? null;
          if (m == null) return true;
          if (u.trait.dollSwitching) return false;
          return !(m === 'orpheus' && sid === 'skchr_makoto_3');
        },
      },
      skillId: 'skchr_makoto_2',
      skill: skills.skchr_makoto_2,
      skills,
      talents: [
        { install(battle, unit) {
          battle.on('fatal', (ctx) => {
            if (ctx.unit !== unit || ctx.prevented) return;
            if (!unit.trait.doll || unit.mem.makotoMask !== 'thanatos') return;

            if (sid !== 'skchr_makoto_2' || unit.trait.dollSwitching) return;
            ctx.prevented = true;                       // 不死：这一击不击倒他
            relayToOrpheus(battle, unit);               // 改为召唤俄耳甫斯（全新的 20 s）
            unit.hp = unit.s.maxHp;                     // 切换重设生命至最大值（PRTS 傀儡师特性）
            unit.markDirty();
          }, { owner: unit, priority: -100 });

          if (stats.sluggish > 0) {
            battle.on('fatal', (ctx) => {
              if (ctx.unit !== unit || !ctx.prevented) return;
              const keys = new Set(gridKeys(maskGrid, unit));
              for (const e of battle.enemies) {
                if (!e.alive || e.hidden) continue;
                if (!onTiles(e, keys)) continue;
                battle.applyStatus(e, 'sluggish', { duration: stats.sluggish, source: unit });
              }
              fx(battle, 'aoe', unit, { radius: 1.5, skill: 'makotoSluggish' });
            }, { owner: unit, priority: -210 });
          }
        } },
      ],
      install(battle, unit) {
        if (sid === 'skchr_makoto_1') {
          const hs = num(skillData(chess, d, bb, 'skchr_makoto_1').bb['attack@heal_scale'], 0.5);
          battle.on('beforeAttack', (ctx) => {
            if (ctx.attacker !== unit || !unit.skill?.active || !unit.alive) return;
            if (unit.mem.makotoMask !== 'orpheus') return;      // only 俄耳甫斯 heals ("范围内…改为对其治疗")
            if (!hurtLowAlly(battle, unit)) return;             // no ally below half HP on the net ⇒ the attack stands
            healLowAlly(battle, unit, hs);
            ctx.targets = [];
            ctx.cancel = true;                                  // the damage of this attack does not happen
          }, { owner: unit, priority: -100 });
        }

        battle.on('tick', () => {
          if (unit.alive && unit.trait.doll && unit.mem.makotoFatalRelay) {
            unit.mem.makotoFatalRelay = false;
            unit.mem.makotoMask = 'orpheus';
            unit.mem.makotoRelay = 2;
            applyMask(battle, unit);

            unit.hp = unit.s.maxHp;
            unit.markDirty();
          }

          if (!unit.trait.doll && unit.alive && unit.mem.makotoRelay === 1 && (unit.skill?.spec?.relayMask ?? null)) {
            relayToOrpheus(battle, unit);
            return;
          }
          if (unit.trait.doll && unit.alive) unit.mem.makotoSaw = true;
          else if (unit.mem.makotoSaw) { unit.mem.makotoSaw = false; allOutAttack(battle, unit); }
          applyMask(battle, unit);

          if (unit.trait.doll && unit.alive && unit.skill && !unit.skill.active && !unit.findBuff('trait:dollSwitching')) {
            restartBar(battle, unit, 'relay');
          }

          if (!unit.trait.doll && bodyGrid && unit.rangeGrid !== bodyGrid) { unit.rangeGrid = bodyGrid; battle.refreshRange(unit); }
          if (!unit.trait.doll && unit.mem.makotoMask != null) { unit.mem.makotoMask = null; unit.mem.makotoRelay = 0; }
        }, { owner: unit });
        battle.on('death', ({ unit: fallen, reason }) => {
          if (fallen !== unit) return;
          const strike = unit.mem.makotoSaw && reason === 'killed';
          unit.mem.makotoSaw = false;
          unit.mem.makotoFatalRelay = false;
          unit.mem.makotoMask = unit.mem.makotoForm = null;
          unit.mem.makotoRelay = 0;
          if (strike) allOutAttack(battle, unit);
        }, { owner: unit });
        if (sid === 'skchr_makoto_3') {
          battle.on('hit', ({ source, target, dmg }) => {
            if (source === unit && unit.mem.makotoMask === 'thanatos' && dmg?.isAttack && dmg.tags?.includes('makoto'))
              weaknessRetype(dmg, unit, target);
          }, { owner: unit, priority: 5 });
          battle.on('fatal', (ctx) => {
            if (ctx.unit !== unit || ctx.prevented || !unit.alive || unit.trait.dollSwitching) return;
            if (!unit.trait.doll || unit.mem.makotoMask !== 'thanatos') return;
            ctx.prevented = true;
            unit.mem.makotoFatalRelay = true;
          }, { owner: unit, priority: -150 });
        }

        if (sid === 'skchr_makoto_3') battle.on('hit', ({target, dmg}) => {
          if (!unit.alive || !unit.trait.doll || unit.mem.makotoMask !== 'orpheus' || !target || !dmg ||
              target.ownerId !== unit.ownerId || target.side !== 'ally' || target.kind !== 'op' ||
              (dmg.type !== 'phys' && dmg.type !== 'arts') || !onTiles(target, new Set(gridKeys(maskGrid, unit)))) return;
          if (battle.rng.chance(num(bb['attack@prob'], 0.35))) {
            dmg.cancel = true;
            fx(battle, 'dodge', target);
          }
        }, {owner: unit});
      },
    };
    return kit;
  }),
};
