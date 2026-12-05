// server/sim/content/kits/ops/third-oxi.js — 塔露拉 (char_4247_oxi) kit, tier 6, 本源近卫 (primguard).
// A 第三期 shop operator (act3autochess@V3_1): that season gives her an id another operator holds on the default data
// (chess_char_6_16_a is 溯光星源 there), so this is a charId kit in THIRD_KIT_FILES, not a tier file (README
// "Registering a kit", DESIGN §35.22.9). Conventions: ../shared/tier6.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_6_16_a (talents[].bb and skill.bb at Lv4) and its
// elite _b (Lv7), built by tools/build-data.mjs from the third season's character_table / skill_table (v79 client:
// talents 绝不妥协 / 我即火焰, skills skchr_oxi_1 照耀白夜 / _2 陨断飘雪 / _3 日冕重烈). Every number is a blackboard key.
//
// - 绝不妥协 (talent 0): `trait.dmgType = 'arts'` — 「攻击造成法术伤害」 (the record's own dmgType is phys; the talent is
//   the only source that says arts). Every arts HP damage she deals attaches `ep_damage_ratio × ATK` of 灼燃损伤 (the
//   gauge: `battle.dealElementDamage`, official convention §7.2「N%攻击力的…损伤 ⇒ N × ATK」).
//   「停止攻击3秒后法术和元素伤害逐渐提升（最高…，每次攻击时衰减）」: after `arcane_idle_delay` s without an attack her
//   arts and elemental damage rise by `arcane_step` every `arcane_step_interval` s to `arcane_max` (`dmgDealtMul` — those
//   are her only two damage types), and every attack decays it to 0.
// - 我即火焰 tracks each enemy for five seconds after a burn burst. Adapted from the
//   0.4.1 op-oxi kit. The same ground cells drive the field damage and the rendered trail.
// - 日冕重烈 (S3, MANUAL, `duration` s): ATK +`atk`; she stops attacking and channels the field — every
//   `normal_interval` s a 簇火 wave leaves towards her facing: a band `2 × normal_half_width + 1` rows wide, travelling
//   `wave_speed` tiles/s up to `wave_exit_distance` tiles, exploding on the first enemy within `projectile_range` of the
//   front for `heatwave_atk_scale × ATK` arts damage in `range_radius` — elemental damage (元素伤害) instead when the
//   victim is in a 灼燃 burst (`burstLocked`). 「被同波次的多个「簇火」命中时，后续…降低至
//   `same_wave_repeat_damage_scale`」: per wave the first blast is full, later ones share it.
//   过载 starts at the midpoint of the 36-second channel (official Overdrive mechanic).
//   Each lane launches one projectile, and repeat damage is tracked separately for each target in the wave.
//   The original activity uses ALWAYS. The server's area-damage strategy holds a ready channel
//   until there is a selectable ground or airborne enemy somewhere on this battlefield.
//   PRTS 塔露拉 S3 notes give fixed 80/60-frame waves; 2.67 seconds in the text is rounded.
// - 照耀白夜 (S1, instant): every ground enemy on the target's tile takes `atk_scale × ATK` arts damage and is feared
//   for `fear` s.
// - 陨断飘雪 (S2, 5 charges, instant): a `shelter_hold_duration` s hold at `damage_resistance` damage reduction that
//   retaliates (`retaliate_atk_scale × ATK` arts within `ability_range_radius`) and heals her `heal_ratio` of it, then
//   ATK/DEF +`atk`/`def` for `stack_duration` s up to `max_stack_cnt` stacks.
// Not modelled: 潜能 (the chess record already carries the potential-4+ talent numbers) and 模组 (this version's data has
// no 塔露拉 module: character_table charEquip has no entry for her).

import { num, talentBb, skillRec, up } from '../shared/tier1.js';
import { bodyInKeys } from '../../../body.js';
import { canTargetEnemy, enemyStealthed, tileKeyOf } from '../../../targeting.js';
import { burstLocked, hasHp } from '../../../attack.js';
import { TICK, COLS } from '../../../constants.js';

const S1 = 'skchr_oxi_1';
const S2 = 'skchr_oxi_2';
const S3 = 'skchr_oxi_3';
const IDLE_KEY = 'talent:oxi:idle';
const S2_HOLD_KEY = 'skill:oxi:s2:hold';
const S2_STACK_KEY = 'skill:oxi:s2:stack';
/** Tag of the talent's own element rider — a 'damaged' ctx carrying it is never fed back into itself. */
const BURN_TAG = 'oxiTalentBurn';
const TRAIL_DURATION = 5;
const FIELD_LIFETIME_RATIO = 2;
const tileOf = key => [Math.floor(key/COLS),key%COLS];
/** 元素损伤 (gauge fill) of the attached 灼燃 damage; a lethal blow attaches nothing (hasHp). */
const isArtsHpDamage = (c) => !!c.dmg && c.dmg.type === 'arts' && c.amount > 0;

export default {
  char_4247_oxi: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const t1 = talentBb(chess, 1);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const b3 = skillRec(chess, S3)?.bb ?? bb;
    const duration = num(def.skill?.duration, 36);

    const epRatio = num(t0.ep_damage_ratio);
    const idleDelay = num(t0.arcane_idle_delay, 3);
    const idleStep = num(t0.arcane_step);
    const idleEvery = Math.max(1e-6, num(t0.arcane_step_interval, 0.5));
    const idleMax = Math.max(0, num(t0.arcane_max));
    /** The channel's numbers (read once: a skill's blackboard is constant while it runs). */
    const wave = {
      intervalNormal: Math.max(TICK, Math.round(num(b3.normal_interval, 2.67) / TICK) * TICK),
      intervalOver: Math.max(TICK, Math.round(num(b3.overload_interval, 2) / TICK) * TICK),
      halfNormal: Math.max(0, Math.floor(num(b3.normal_half_width, 0))),
      halfOver: Math.max(0, Math.floor(num(b3.overload_half_width, num(b3.normal_half_width, 0)))),
      speed: Math.max(0, num(b3.wave_speed, 0)),
      exit: Math.max(1, num(b3.wave_exit_distance, 5)),
      hitRange: Math.max(0.1, num(b3.projectile_range, 0.5)),
      blast: Math.max(0.5, num(b3.range_radius, 1.5)),
      scale: num(b3.heatwave_atk_scale),
      repeat: num(b3.same_wave_repeat_damage_scale, 0.15),
      birthDelay: Math.max(0, num(b3.random_birth_delay, 0)),
    };

    function launch(battle, unit, m) {
      const [dr, dc] = unit.fwd;
      const rect = battle.grid.rect;
      const behind = dr > 0 ? unit.tileR - rect.r0 : dr < 0 ? rect.r1 - unit.tileR
        : dc > 0 ? unit.tileC - rect.c0 : rect.c1 - unit.tileC;
      const ahead = dr > 0 ? rect.r1 - unit.tileR : dr < 0 ? unit.tileR - rect.r0
        : dc > 0 ? rect.c1 - unit.tileC : unit.tileC - rect.c0;
      const start = -Math.min(11, Math.max(0, behind));
      m.waves.push({ t: -wave.birthDelay, dr, dc, start, ahead, end: ahead + wave.exit, waveId: m.launched,
        r: unit.tileR, c: unit.tileC, atk: unit.s.atk, half: m.overload ? wave.halfOver : wave.halfNormal,
        spent: new Set(), targets: new Set() });
      m.launched++;
    }

    function showWave(battle, unit, w, travelled) {
      w.shown = true;
      const distance = w.ahead + 0.5 - travelled;
      if (!(distance > 0 && wave.speed > 0) || !battle.recordEvents) return;
      const x = w.c + w.dc * travelled, y = w.r + w.dr * travelled;
      const lanes = [];
      for (let k = -w.half; k <= w.half; k++) {
        const c = x + w.dr * k, r = y + w.dc * k;
        if (battle.grid.inRect(Math.round(r), Math.round(c))) lanes.push([k, c, r]);
      }
      if (lanes.length) battle.fx('oxiWave', { x, y, id: unit.id, waveId: w.waveId,
        lanes, dx: w.dc * distance, dy: w.dr * distance, dur: distance / wave.speed });
    }

    function clearS3(battle, unit) {
      if (!unit.mem.oxiS3) return;
      unit.mem.oxiS3 = null;
      battle.fx('oxiWaveEnd', { id: unit.id });
    }

    function blastAt(battle, unit, w, lane, x, y) {
      battle.fx('oxiBlast', { x, y, radius: wave.blast, id: unit.id, skill: 'oxi:s3', waveId: w.waveId, lane });
      for (const e of battle.foesInRadius(x, y, wave.blast)) {
        if (!e.alive || !canTargetEnemy(unit, e, { canHitFly: true })) continue;
        const scale = w.targets.has(e) ? wave.repeat : 1;
        w.targets.add(e);
        const amount = w.atk * wave.scale * scale;
        const inBurst = burstLocked(e) && e.elem && e.elem.burn > 0;
        battle.dealDamage({ source: unit, target: e, amount, type: inBurst ? 'elemental' : 'arts',
          ...(inBurst ? { element: 'burn', canDodge: false } : {}), isSkill: true, tags: ['skill', 'oxiS3'] });
      }
    }

    function tickS3(battle, unit, dt) {
      const m = unit.mem.oxiS3;
      if (!m) return;
      const sk = unit.skill;
      if (!up(unit) || unit.deploySeq !== m.seq || !sk || !sk.active || sk.activations !== m.act) { clearS3(battle, unit); return; }
      m.t += dt;
      if (!m.overload && m.t + 1e-9 >= duration / 2) {
        m.overload = true;
        battle.fx('oxiOverload', { x: unit.x, y: unit.y, id: unit.id, skill: 'oxi:s3' });
      }
      const every = m.overload ? wave.intervalOver : wave.intervalNormal;
      while (m.t + 1e-9 >= m.next + every) {
        m.next += every;
        launch(battle, unit, m);
      }
      for (const w of m.waves) {
        w.t += dt;
        if (w.t < 0) continue;
        const travelled = w.start + w.t * wave.speed;
        if (travelled > w.end) continue;
        if (!w.shown) showWave(battle, unit, w, travelled);
        const by = w.r + w.dr * travelled, bx = w.c + w.dc * travelled;
        for (let k = -w.half; k <= w.half; k++) {
          if (w.spent.has(k)) continue;
          const fy = by + w.dc * k, fx = bx + w.dr * k;
          if (!battle.grid.inRect(Math.round(fy), Math.round(fx))) continue;
          const hit = battle.foesInRadius(fx, fy, wave.hitRange).find(e => e.alive && canTargetEnemy(unit, e, { canHitFly: true }));
          if (!hit) continue;
          w.spent.add(k);
          blastAt(battle, unit, w, k, hit.x, hit.y);
        }
      }
      m.waves = m.waves.filter(w => w.start + w.t * wave.speed <= w.end && w.spent.size < 2 * w.half + 1);
    }

    return {
      // 绝不妥协: her normal attacks are arts (the record's own dmgType is phys).
      trait: { dmgType: 'arts' },
      skill: {
        kind: 'duration',
        trigger: { rule: 'GDGLOW_SKILL_2', canHitFly: true },
        duration,
        attack: { noAttack: true },
        mods: { atkPct: num(b3.atk) },
        onStart({ battle, unit, skill }) {
          unit.mem.oxiS3 = { seq: unit.deploySeq, act: skill.activations, overload: false, t: 0, next: 0, waves: [], launched: 0 };
          // oxi13 package: the opening volley belongs to the cast, not to the next 80-frame interval.
          launch(battle, unit, unit.mem.oxiS3);
        },
        onEnd({ battle, unit }) { clearS3(battle, unit); },
      },
      skills: {
        [S1]: {
          kind: 'instant',
          attack: {
            atkScale: num(b1.atk_scale, 1),
            dmgType: 'arts',
            splashRadius: 0.5,   // 「目标所在格子上的所有地面敌人」 [ASSUMED] one tile
            onHit({ battle, unit, target }) {
              const fear = num(b1.fear);
              if (!target || !target.alive || !(fear > 0)) return;
              for (const e of battle.foesInRadius(target.x, target.y, 0.5)) {
                if (!e.alive || !canTargetEnemy(unit, e, { canHitFly: false })) continue;
                battle.applyStatus(e, 'fear', { duration: fear, source: unit });
              }
            },
          },
        },
        [S2]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            const hold = Math.max(1e-6, num(b2.shelter_hold_duration, 0.2));
            const dr = Math.min(1, Math.max(0, num(b2.damage_resistance, 0)));
            battle.addBuff(unit, { key: S2_HOLD_KEY, mods: { physTakenMul: 1 - dr, artsTakenMul: 1 - dr }, duration: hold, tags: ['skill'] });
            const radius = Math.max(0.5, num(b2.ability_range_radius, 1));
            const scale = num(b2.retaliate_atk_scale);
            const healRatio = num(b2.heal_ratio);
            let dealt = 0;
            if (scale > 0) {
              for (const e of battle.foesInRadius(unit.x, unit.y, radius)) {
                if (!e.alive || !canTargetEnemy(unit, e, { canHitFly: false })) continue;
                const before = e.hp;
                battle.dealDamage(unit, e, { amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'oxiS2'] });
                dealt += Math.max(0, before - e.hp);
              }
              battle.fx('aoe', { x: unit.x, y: unit.y, radius, id: unit.id, dmgType: 'arts', skill: 'oxi:s2' });
              battle._ev(['nativeSkillSfx', unit.id, 'oxiS2Hit', unit.skill?.activations, 0]);
            }
            if (dealt > 0 && healRatio > 0) battle.heal(unit, unit, dealt * healRatio, { self: true });
            battle.addBuff(unit, {
              key: S2_STACK_KEY, mods: { atkPct: num(b2.atk), defPct: num(b2.def) },
              duration: num(b2.stack_duration), refresh: 'stack', stacks: 1,
              maxStacks: Math.max(1, Math.floor(num(b2.max_stack_cnt, 1))), tags: ['skill'],
            });
          },
        },
        // S3 is the default spec above (`skill`), so it is not repeated here.
      },
      talents: [
        { // 绝不妥协
          install(battle, unit) {
            unit.mem.oxiIdle = { idle: 0, ramp: 0 };
            battle.on('damaged', (c) => {
              if (!up(unit) || c.source !== unit || !c.target || c.target.side !== 'enemy') return;
              if (!(epRatio > 0) || !isArtsHpDamage(c)) return;
              if (c.dmg.tags && c.dmg.tags.includes(BURN_TAG)) return;
              if (!hasHp(c.target)) return;
              battle.dealElementDamage({
                source: unit, target: c.target, element: 'burn',
                amount: unit.s.atk * epRatio * (1 + unit.mem.oxiIdle.ramp), tags: [BURN_TAG],
              });
            }, { owner: unit });
            battle.on('attack', (c) => {
              if (c.attacker !== unit || !unit.mem.oxiIdle) return;
              unit.mem.oxiIdle.idle = 0;
              setRamp(battle, unit, 0);
            }, { owner: unit });
            // an accumulator, not battle.time: deterministic per tick and independent of when the unit deployed
            battle.on('tick', ({ dt }) => {
              const m = unit.mem.oxiIdle;
              if (!m || !up(unit)) return;
              m.idle += dt;
              if (m.idle < idleDelay) { setRamp(battle, unit, 0); return; }
              setRamp(battle, unit, Math.floor((m.idle - idleDelay) / idleEvery + 1e-9) * idleStep);
            }, { owner: unit });
            function setRamp(b, u, value) {
              const m = u.mem.oxiIdle;
              if (!m) return;
              const v = Math.max(0, Math.min(idleMax, value));
              if (Math.abs(v - m.ramp) < 1e-9) return;
              m.ramp = v;
              if (v <= 0) { b.removeBuff(u, IDLE_KEY); return; }
              b.addBuff(u, { key: IDLE_KEY, mods: { dmgDealtMul: 1 + v }, refresh: 'replace', visible: true });
            }
          },
        },
        { install(battle, unit) { // 我即火焰: footprints after 灼燃 bursts
          const dur = num(t1.field_duration), every = num(t1.field_interval), scale = num(t1.field_atk_scale);
          const cap = Math.max(0, Math.floor(num(t1.max_count))), life = every * FIELD_LIFETIME_RATIO;
          if (!(dur > 0) || !(every > 0)) return;
          const field = () => unit.mem.oxiField ?? (unit.mem.oxiField = { tiles: new Map(), trails: new Map(), burning: new Map() });
          /** RefreshTimedTileLease: the tile `e` stands on, renewed for field_duration s; a new one only below max_count. */
          const lease = (f, e) => {
            const key = tileKeyOf(e);
            if (key < 0) return;
            const [r, c] = tileOf(key);
            if (!battle.grid.groundPassable(r, c, true) || !battle.grid.isLow(r, c)) return;
            const fresh = !f.tiles.has(key);
            if (fresh && f.tiles.size >= cap) return;
            f.tiles.set(key, battle.time + dur);
            // A refresh extends the same client cell without restarting its particles.
            battle.fx('oxiFootprint', { x:c, y:r, id:unit.id, key:r+':'+c, dur });
          };
          /** Her footprints, trails and their ticks end with the deployment that made them (the abilities detach). */
          const clear = () => { const f = unit.mem.oxiField; if (f) {
            if (f.tiles.size) battle.fx('oxiFootprint',{x:unit.x,y:unit.y,id:unit.id,clear:true});
            f.tiles.clear(); f.trails.clear(); f.burning.clear(); } };
          // every deployment starts without them — a revive inside the knock-out's `death` hooks (命结之秘, M3茧甲)
          // comes back before her next tick
          battle.on('deploy', (c) => { if (c.unit === unit) clear(); }, { owner: unit });
          battle.on('elementBurst', (c) => {
            const e = c.target;
            if (c.element !== 'burn' || !e || e.side !== 'enemy' || !up(unit)) return;
            const f = field();
            f.trails.set(e, { until: battle.time + TRAIL_DURATION, tile: tileKeyOf(e), next: battle.time + every });
            lease(f, e);
          }, { owner: unit });
          battle.on('tick', () => {
            const f = unit.mem.oxiField;
            if (!f) return;
            if (!up(unit)) { clear(); return; }   // a knock-out or retreat with no revive
            const now = battle.time;
            for (const [key, until] of f.tiles) if (now >= until - 1e-9) f.tiles.delete(key);
            for (const [e, tr] of f.trails) {
              if (!e.alive || now >= tr.until - 1e-9) { f.trails.delete(e); continue; }
              if (e.hidden) continue;
              const key = tileKeyOf(e);
              if (key !== tr.tile) { tr.tile = key; lease(f, e); }
              let guard = 0;
              while (now >= tr.next - 1e-9 && guard++ < 8) { tr.next += every; lease(f, e); } // loop-cap: field_interval steps, 8 per tick
            }
            for (const [e, st] of f.burning) if (!e.alive || now >= st.until - 1e-9) f.burning.delete(e);
            if (!f.tiles.size && !f.burning.size) return;
            for (const e of battle.enemies) {
              if (!e.alive || !e.deployed || e.hidden || e.isFlying) continue;
              const on = f.tiles.size > 0 && bodyInKeys(e, f.tiles);
              const st = f.burning.get(e);
              if (!st) { if (on) f.burning.set(e, { next: now + every, until: now + life }); continue; }
              if (now < st.next - 1e-9) continue;
              st.next += every;
              if (!on) continue;
              st.until = now + life;
              const fl = e.s.flags;
              if (fl.untargetable || fl.invulnerable || (fl.stealth && enemyStealthed(e))) continue;
              battle.dealDamage(unit,e,{amount:unit.s.atk*scale,type:'arts',isSkill:true,tags:['talent','dot','oxiFootprint']});
            }
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        if (unit.skill?.id !== S3) return; // the channel only exists under 日冕重烈
        battle.on('tick', ({ dt }) => tickS3(battle, unit, dt), { owner: unit });
      },
    };
  },
};
