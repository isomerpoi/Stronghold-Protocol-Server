// op-oxi.js -- 塔露拉 (char_4247_oxi), owned 6-star pick.
// S1: a heavy next hit with fear. S2: a short ATK/DEF stance. S3 日冕重烈: she stops attacking and channels a
// fire-rain field — every normal_interval s a row band (normal_half_width rows either side of her) sends one 簇火
// forward, and each 簇火 explodes on the first enemy it touches for heatwave_atk_scale × ATK arts damage (element
// damage instead on a target inside its 灼燃 burst). In the second half (过载) the interval and band widen to the
// data's overload values. Clusters of one volley share a hit set: a later cluster on a target the same volley
// already hit deals same_wave_repeat_damage_scale of the damage. The two talents are represented by the arts damage
// type and the trait text in backups.json; no extra runtime mechanic is required for the pick to be playable.
import { num, skillRec } from '../shared/tier1.js';
import { canTargetEnemy } from '../../../targeting.js';

const GROUND = Object.freeze({ canHitFly: false });
/** The renderer's gap between fireball trail events (the client joins them into one moving flame). */
const WAVE_FX_EVERY = 0.08;

const S1 = 'skchr_oxi_1';
const S2 = 'skchr_oxi_2';
const S3 = 'skchr_oxi_3';

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};

export default {
  char_4247_oxi: (bb, chess) => {
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    const heatScale = num(b3.heatwave_atk_scale, 1.6);
    const normalInterval = Math.max(0.01, num(b3.normal_interval, 2.67));
    const overloadInterval = Math.max(0.01, num(b3.overload_interval, 2.0));
    const normalHalfWidth = Math.max(0, Math.floor(num(b3.normal_half_width, 2)));
    const overloadHalfWidth = Math.max(0, Math.floor(num(b3.overload_half_width, 6)));
    const waveSpeed = Math.max(0.1, num(b3.wave_speed, 2.3));
    const hitRadius = Math.max(0.1, num(b3.projectile_range, 0.5));
    const blastRadius = Math.max(0.1, num(b3.range_radius, 1.5));
    const exitDistance = Math.max(0.1, num(b3.wave_exit_distance, 5));
    const repeatScale = Math.max(0, num(b3.same_wave_repeat_damage_scale, 0.15));
    const duration = Math.max(0.01, num(skillRec(chess, S3)?.duration, 36));

    /** One 簇火: it starts on the caster's column/row, runs forward, and explodes on the first enemy it touches. */
    const spawnCluster = (battle, unit, volley, x, y) => {
      const [dr, dc] = unit.fwd;
      volley.clusters.push({
        x, y, dr, dc, travelled: 0, fx: 0, fxX: x, fxY: y,
      });
    };

    /** A volley: one 簇火 in every row of the band, sharing its hit set (same-wave repeat damage). */
    const spawnVolley = (battle, unit, halfWidth) => {
      const volley = { hit: new Set(), clusters: [] };
      const spawnX = unit.x + (unit.fwd?.[1] ?? 0) * 0.5;
      const spawnY = Math.round(unit.y) + (unit.fwd?.[0] ?? 0) * 0.5;
      for (let k = -halfWidth; k <= halfWidth; k++) {
        const y = spawnY + k;
        const x = spawnX;
        if (!battle.grid.inRect(Math.round(y), Math.round(x))) continue;
        spawnCluster(battle, unit, volley, x, y);
      }
      if (volley.clusters.length) unit.mem.oxiS3?.waves.push(volley);
      return volley;
    };

    /** The explosion of one 簇火: every targetable ground enemy in range; the first hit of a volley is full. */
    const explode = (battle, unit, volley, cluster) => {
      const burstTargets = battle.foesInRadius(cluster.x, cluster.y, blastRadius)
        .filter((e) => e && e.alive && e.side === 'enemy' && canTargetEnemy(unit, e, GROUND));
      battle.fx('oxiBlast', { x: cluster.x, y: cluster.y, id: unit.id, r: blastRadius, skill: 'oxi:s3' });
      for (const e of burstTargets) {
        const repeat = volley.hit.has(e);
        volley.hit.add(e);
        const amt = Math.max(0, unit.s.atk * heatScale * (repeat ? repeatScale : 1));
        if (!(amt > 0)) continue;
        const burning = !!e.findBuff?.('burnBurst');
        battle.dealDamage(unit, e, {
          amount: amt,
          type: burning ? 'elemental' : 'arts',
          ...(burning ? { element: 'burn' } : {}),
          isSkill: true,
          isSplash: true,
          tags: ['skill', 'oxi:s3'],
        });
        if (!unit.alive || !unit.skill?.active || unit.mem.oxiS3?.waves === undefined) return;
      }
    };

    /** Move every live 簇火, emit its trail, and resolve the ones that touch an enemy or leave their 5-tile path. */
    const tickWaves = (battle, unit, dt) => {
      const m = unit.mem.oxiS3;
      if (!m) return;
      for (const volley of m.waves) {
        volley.clusters = volley.clusters.filter((c) => {
          const oldX = c.x, oldY = c.y;
          const step = waveSpeed * dt;
          c.x += c.dc * step;
          c.y += c.dr * step;
          c.travelled += step;
          c.fx += dt;
          if (c.fx >= WAVE_FX_EVERY) {
            c.fx = 0;
            battle.fx('oxiWave', {
              x: c.x, y: c.y, fromX: c.fxX, fromY: c.fxY,
              dr: c.dr, dc: c.dc, id: unit.id, skill: 'oxi:s3',
            });
            c.fxX = oldX;
            c.fxY = oldY;
          }
          const touched = battle.foesInRadius(c.x, c.y, hitRadius)
            .some((e) => e && e.alive && e.side === 'enemy' && canTargetEnemy(unit, e, GROUND));
          if (touched) {
            explode(battle, unit, volley, c);
            return false;
          }
          const row = Math.round(c.y), col = Math.round(c.x);
          return c.travelled < exitDistance && battle.grid.inRect(row, col);
        });
      }
      m.waves = m.waves.filter((v) => v.clusters.length > 0);
    };

    return {
      skills: {
        [S1]: {
          kind: 'instant',
          attack: {
            atkScale: num(b1.atk_scale, 1),
            onHit({ battle, unit, target }) {
              if (target && target.alive && target.side === 'enemy' && num(b1.fear) > 0) {
                battle.applyStatus(target, 'fear', { duration: num(b1.fear), source: unit });
              }
            },
          },
        },
        [S2]: {
          kind: 'duration', duration: 5,
          mods: { atkPct: num(b2.atk), defPct: num(b2.def) },
          attack: { atkScale: 1 },
        },
        [S3]: {
          kind: 'duration',
          duration,
          mods: { atkPct: num(b3.atk) },
          attack: { noAttack: true },   // 停止攻击以持续引导
          onStart({ battle, unit, skill }) {
            unit.mem.oxiS3 = {
              acc: 0,
              seq: unit.deploySeq,
              act: skill.activations,
              waves: [],
            };
            spawnVolley(battle, unit, normalHalfWidth);   // the channel is visible from the cast
          },
          onTick({ battle, unit, skill, dt }) {
            const m = unit.mem.oxiS3;
            if (!m || unit.deploySeq !== m.seq || !skill.active || skill.activations !== m.act) return;
            const elapsed = Math.max(0, skill.duration - Math.max(0, skill.timeLeft));
            const overloaded = elapsed >= skill.duration / 2 - 1e-9;
            const interval = overloaded ? overloadInterval : normalInterval;
            m.acc += dt;
            // loop-cap: at most the number of intervals elapsed, even after a very large dt
            let guard = 0;
            while (m.acc + 1e-9 >= interval && guard++ < 64) {
              m.acc -= interval;
              spawnVolley(battle, unit, overloaded ? overloadHalfWidth : normalHalfWidth);
            }
            tickWaves(battle, unit, dt);
          },
          onEnd({ unit }) { unit.mem.oxiS3 = null; },
        },
      },
    };
  },
};
