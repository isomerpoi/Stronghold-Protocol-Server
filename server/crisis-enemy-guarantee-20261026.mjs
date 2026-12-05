import { CRISIS_ROUTES, crisisMissingTargets, isCrisisSeed } from '../shared/crisis.js';
import { crisisPreview } from './crisis-rn1-20261026.mjs';
import { randomInt } from 'node:crypto';
import { enemyTargetRounds } from '../shared/crisisEnemyPlan-20261026.js';
import { isFlyKey, classOf, routeByMotion, gateOf } from './match-twenty-20261023/waves.js';

const KEY = Symbol.for('sp.crisis-enemy-guarantee-20261026');

export function guaranteeWave(m, wave) {
  if (!m.crisis || !wave?.spawns || m.round === m.gd.bossRound || m.round === m.gd.hiddenRound) return wave;
  const routes = [...new Set(m.crisis.tags.map(t => t.split('-')[0]))].sort().map(id => CRISIS_ROUTES[id])
    .filter(r => enemyTargetRounds(r, m.seed).includes(m.round));
  if (!routes.length) return wave;
  const out = { ...wave, spawns: wave.spawns.map(s => ({ ...s })), actions: (wave.actions || []).map(a => ({ ...a })) };
  const protectedKeys = new Set(routes.flatMap(r => r.targets.keys));
  for (const route of routes) {
    if (out.spawns.some(s => s.count > 0 && route.targets.keys.includes(s.enemyKey))) continue;
    const keys = route.targets.keys.filter(k => m.gd.enemy(k));
    if (!keys.length) throw Error(`Missing crisis enemy data: ${route.id}`);
    const key = keys[((m.seed >>> 0) + m.round) % keys.length];
    // Replace one ordinary random unit. A split-off unit keeps its original
    // time; the remaining group starts one interval later. Total never grows.
    const ordinary = s => s.count > 0 && !s.tag && s.countInTotal !== false;
    let at = out.spawns.findIndex(s => ordinary(s) && !protectedKeys.has(s.enemyKey));
    if (at < 0) {
      // A target's extra copies are still replaceable. Reserve at least one
      // individual for every selected route already present, including overlaps.
      const present = new Map(routes.map(r => [r.id, out.spawns.reduce((n, s) => n + (r.targets.keys.includes(s.enemyKey) ? Math.max(0, s.count || 0) : 0), 0)]));
      at = out.spawns.findIndex(s => ordinary(s) && routes.every(r => !r.targets.keys.includes(s.enemyKey) || present.get(r.id) > 1));
    }
    // Only when no ordinary individual can be spared, append this one missing
    // target. Never delete another route's sole target or a scripted spawn.
    const source = at >= 0 ? out.spawns[at] : { time: 0, mods: { ...m.gd.enemyScale(m.round) } };
    const fly = isFlyKey(m.gd, key);
    const ri = routeByMotion(out.routes || [], fly), start = out.routes?.[ri]?.start?.slice(0, 2) || null;
    const replacement = { ...source, enemyKey: key, count: 1, interval: 0, routeIndex: ri,
      mods: { ...source.mods, slot: classOf(m.gd, key) },
      preview: { gate: gateOf(start, false), start, fly, elite: m.gd.enemy(key)?.rank !== 'NORMAL', boss: false } };
    delete replacement.actionIndex;
    delete replacement.route;
    const action = out.actions.find(a => a.index === source.actionIndex);
    if (action) { action.count = Math.max(0, action.count - 1); action.valid = action.count > 0; }
    if (at < 0) out.spawns.push(replacement);
    else if (source.count > 1) {
      out.spawns[at] = { ...source, count: source.count - 1, time: source.time + (source.interval || 0) };
      out.spawns.push(replacement);
    } else out.spawns[at] = replacement;
  }
  return out;
}

export function configureEnemyGuarantee(match) {
  if (!match.crisis || match[KEY]) return match;
  let wave = match.wave;
  Object.defineProperty(match, 'wave', { configurable: true, enumerable: true,
    get() { return wave; }, set(value) { wave = guaranteeWave(this, value); } });
  Object.defineProperty(match, KEY, { value: true });
  return match;
}

export function installEnemyGuarantee(lobby) {
  if (lobby[KEY]) return { alreadyInstalled: true };
  const rn1 = lobby.constructor.prototype[Symbol.for('sp.crisis-rn1-20261026')];
  const start = lobby.start;
  if (!rn1 || !String(start).includes('targetIssue')) throw Error('Unexpected crisis start chain');
  lobby.start = function (session, ...rest) {
    const room = this.roomOf(session);
    if (!room?.crisis || room.match) return start.call(this, session, ...rest);
    if (!isCrisisSeed(room.crisisSeed)) room.crisisSeed = randomInt(1, 2 ** 32);
    const preview = crisisPreview(this.dataFor(room), room.crisis.mode, room.crisisSeed, room.stageBans || []);
    const missing = crisisMissingTargets(room.crisis, preview).filter(id => CRISIS_ROUTES[id]?.targets?.stages);
    if (missing.length) return { error: 'BAD_TARGET', detail: `本局种子与地图下，这些指标没有目标，不能开始：${missing.map(id => `${id} ${CRISIS_ROUTES[id].name}`).join('、')}` };
    return rn1.start.call(this, session, ...rest);
  };
  const Base = lobby.MatchClass;
  class EnemyGuaranteedMatch {
    constructor(opts) { return configureEnemyGuarantee(new Base(opts)); }
  }
  lobby.MatchClass = EnemyGuaranteedMatch;
  Object.defineProperty(lobby, KEY, { value: Base });
  return { installed: true };
}
