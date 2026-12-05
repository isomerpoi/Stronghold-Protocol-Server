import * as S from '../support/index.js';
import { COLS, MOVE_SCALE } from '../../constants.js';
import { canTargetEnemy, sortEnemyTargets } from '../../targeting.js';
import { setForm } from '../enemies/helpers.js';

const KEY = 'enemy_9024_acsgnt';
const MODE = 'bond:kjerag:mode';
const PROFILE = Object.freeze({ canHitFly: false });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function updateRange(battle, unit, radius) {
  const keys = [];
  for (let r = Math.max(battle.rect.r0, Math.ceil(unit.y - radius)); r <= Math.min(battle.rect.r1, Math.floor(unit.y + radius)); r++) {
    for (let c = Math.max(battle.rect.c0, Math.ceil(unit.x - radius)); c <= Math.min(battle.rect.c1, Math.floor(unit.x + radius)); c++) {
      if (Math.hypot(c - unit.x, r - unit.y) <= radius + 1e-9) keys.push(r * COLS + c);
    }
  }
  unit.baseRangeKeys = keys;
  unit.rangeKeys = keys;
  unit.rangeKeySet = new Set(keys);
}

function kitOf(raw, layers) {
  const bb = raw.talents.bb;
  const skill = name => raw.skills.find(record => record.prefabKey === name);
  const radius = raw.stats.rangeRadius;
  const attractRadius = skill('Attract').bb.range_radius;
  return {
    trait: { attack: 'ranged', dmgType: 'arts', projectile: 'orb', canHitFly: true,
      maxTargets: 1, splashRadius: skill('PowerAttack').bb.range_radius, noHeal: true },
    skill: {
      kind: 'duration', duration: 5, spType: 'time', spCost: skill('Attract')?.spCost || raw.sp.maxSp, initSp: raw.sp.initSp, trigger: 'NEVER',
      attack: { noAttack: true },
      onTick({ battle, unit, dt }) {
        unit.mem.attractTick = (unit.mem.attractTick ?? 0.5) + dt;
        if (unit.mem.attractTick < 0.5) return;
        unit.mem.attractTick = 0;
        for (const target of battle.foesInRadius(unit.x, unit.y, attractRadius)) {
          if (target.motion === 'FLY' || !canTargetEnemy(unit, target, PROFILE)) continue;
          const tile = [Math.round(unit.y), Math.round(unit.x)];
          if (!battle.grid.groundPassable(...tile) || !battle.grid.findPath(Math.round(target.y), Math.round(target.x), ...tile)) continue;
          battle.applyStatus(target, 'attract', { source: unit, duration: 0.6, point: tile });
        }
      },
    },
    install(battle, unit) {
      unit.base.spRecovery = raw.sp.increment;
      unit.ground = true;
      unit.mem.mobileBlocker = true;
      battle.addBuff(unit, { key: 'bond:kjerag:noHeal', persist: true, allowDead: true, flags: { healFree: true } });
      unit.mem.snowy = false;
      let modeAt = -Infinity;
      let path = null, goal = null, gridVersion = -1;
      const mode = snowy => {
        unit.mem.snowy = snowy;
        modeAt = battle.time;
        battle.removeBuff(unit, MODE);
        battle.addBuff(unit, { key: MODE, persist: true,
          flags: snowy ? { noMove: true, selfBound: true } : { noBlock: true },
          mods: snowy ? { blockCnt: bb['BlockEnemy.block_cnt'] } : {} });
        setForm(battle, unit, snowy ? 'snowy' : 'giant');
      };
      const applyLayers = () => {
        const steps = Math.floor(layers() / bb['BondBuff.stackStep']);
        const ratio = unit.hpRatio;
        S.passiveBuff(battle, unit, 'bond:kjerag:giantLayers', {
          hpPct: bb['BondBuff.base_max_hp'] + steps * bb['BondBuff.max_hp_per_stack'],
          atkPct: bb['BondBuff.base_atk'] + steps * bb['BondBuff.attack_per_stack'],
        });
        if (unit.alive) unit.hp = Math.max(1, unit.s.maxHp * ratio);
      };
      applyLayers();
      battle.on('layerGain', ({ playerId, bondId }) => {
        if (playerId === unit.ownerId && bondId === 'kjeragShip') applyLayers();
      }, { owner: unit });
      battle.on('hit', ctx => {
        if (ctx.source === unit && unit.mem.snowy && ctx.target?.s.flags.freeze) ctx.dmg.mul *= bb['FrozenBreak.atk_scale'];
      }, { owner: unit });
      battle.on('damaged', ({ source, target }) => {
        if (source !== unit || !unit.mem.snowy || !target?.s.flags.freeze) return;
        for (const buff of [...target.buffs]) if (buff.flags?.freeze) battle.removeBuff(target, buff.key);
      }, { owner: unit });
      battle.on('deploy', ({ unit: deployed }) => {
        if (deployed !== unit) return;
        // This autonomous ally shares walkable tiles with the deployed formation.
        const index = unit.tileR * COLS + unit.tileC;
        if (battle._occ[index] === unit) battle._occ[index] = null;
        mode(false);
      }, { owner: unit });
      battle.on('tick', ({ dt }) => {
        if (!unit.alive || !unit.deployed) return;
        const candidates = battle.enemies.filter(target => target.motion !== 'FLY' && canTargetEnemy(unit, target, PROFILE));
        sortEnemyTargets(battle, unit, candidates, null);
        const near = candidates.some(target => distance(unit, target) <= skill('Switch2Snowy').bb.range_radius);
        if (!unit.mem.snowy && near && unit.canAct) mode(true);
        if (unit.mem.snowy && !unit.blocking.length && !near && battle.time - modeAt >= bb['SwitchMode.interval'] && !unit.skill.active) mode(false);
        if (unit.mem.snowy && unit.skill.ready && unit.canAct && candidates.some(target => distance(unit, target) <= attractRadius)) unit.skill.activate('snowMountain');
        unit.moving = false;
        if (!unit.mem.snowy && unit.canAct && !unit.s.flags.noMove) {
          const target = candidates[0];
          const nextGoal = target ? Math.round(target.y) * COLS + Math.round(target.x) : null;
          if (nextGoal !== goal || gridVersion !== battle.grid.version || !path?.length) {
            goal = nextGoal;
            gridVersion = battle.grid.version;
            path = target ? battle.grid.findPath(Math.round(unit.y), Math.round(unit.x), Math.round(target.y), Math.round(target.x)) : null;
          }
          let remaining = unit.s.moveSpeed * MOVE_SCALE * dt;
          while (path?.length && remaining > 0) {
            const [r, c] = path[0], dx = c - unit.x, dy = r - unit.y, length = Math.hypot(dx, dy);
            if (length < 1e-8) { path.shift(); continue; }
            const step = Math.min(length, remaining);
            unit.x += dx / length * step;
            unit.y += dy / length * step;
            unit.moving = true;
            remaining -= step;
            if (step === length) path.shift();
          }
          unit.tileR = Math.round(unit.y);
          unit.tileC = Math.round(unit.x);
        }
        updateRange(battle, unit, radius + (unit.mem.snowy ? bb['BlockEnemy.attack@ability_range_radius'] : 0));
      }, { owner: unit });
    },
  };
}

export function spawnSnowGiant(battle, playerId) {
  const raw = battle.data.rawEnemy(KEY);
  if (!raw) return null;
  const player = battle.getPlayer(playerId);
  const members = S.bondMembers(battle, playerId, 'kjeragShip').filter(S.onField);
  const anchor = members[0];
  if (!anchor) return null;
  const tiles = [];
  for (let r = battle.rect.r0; r <= battle.rect.r1; r++) {
    for (let c = battle.rect.c0; c <= battle.rect.c1; c++) {
      if (player?.half === 'L' && c > 10 || player?.half === 'R' && c < 11) continue;
      if (battle.grid.groundPassable(r, c) && !battle._occ[r * COLS + c] && !battle.downOn(r, c)) tiles.push([r, c]);
    }
  }
  tiles.sort((a, b) => Math.hypot(a[0] - anchor.y, a[1] - anchor.x) - Math.hypot(b[0] - anchor.y, b[1] - anchor.x));
  const tile = tiles[0];
  if (!tile) return null;
  const def = { ...raw, stats: { ...raw.stats, spRecovery: raw.sp.increment },
    immunities: raw.stats.immunities, rangeGrid: [[0, 0]], dmgType: 'arts', attackKind: 'ranged' };
  return battle.spawnToken(playerId, KEY, ...tile, { def, artId: KEY,
    kit: kitOf(raw, () => S.bondLayersTotal(battle, playerId, 'kjeragShip')) });
}
