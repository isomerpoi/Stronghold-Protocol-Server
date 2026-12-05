// server/sim/crisis.js — 危机合约 (shared/crisis.js) inside a battle: the tags that act on the field. Pure ESM, served
// to browsers like the rest of the sim (the server and every client build the same battle from the same spec).
//
// The match puts what this battle needs into the spec flags (`flags.crisis`, server/match/crisis.js crisisFlags); a
// battle without it is untouched. Times in the flags are REAL seconds of the battle clock players see (the HUD's
// countdown); `ts` (config combatTimeScale, 2) turns them into field-clock (game) seconds.
//
//   enemy   { hp, atk, def, res, move, rangedRange, rangedBat, leaderAspd }  A1 B1 C1 N1 B2 L1 — every enemy at spawn
//           (a leader's HP is the shared pool: the match sizes it, `hp` never touches a pool unit)
//   foes    { [enemy key]: { hp, bat, regen } } the 下半 enemy routes' targets: HP + hp in A1's additive bucket, attack
//           interval ×(1 − bat), HP regeneration `regen` per second (their talent / skill changes are enemyOverrides)
//   ally    { atk, hp }            D1 E1 — every ally unit (operators and summons), fractions taken off
//   spCost  F1 — skill SP cost × (1 + spCost)                spCut  F2 — SP given by items / bonds / strategies × (1 − cut)
//   silence F3 — no operator skill starts in the first N s   shell  C2 — enemies take −cut phys / arts, swapping every period
//   fatigue D2 — a unit's 6th+ consecutive normal attack on one enemy −cut (reset: another target, or `reset` s apart)
//   zones   D3 — the board's two halves take turns (period) dealing −cut damage
//   decay   D4 — the external damage amplification (bonds, items, strategies) above +100 % keeps only `keep` of itself
//   healCut E2 — from `start` s, every `period` s, `dur` s in which allies receive −cut healing (regen and shields untouched)
//   revive  E3 { delay } — a revive answering a knock-out (阿戈尔 5, 不屈, M3茧甲, 埃芒加德 … — any redeploy of a knocked-out
//           operator) happens `delay` s after the knock-out instead; the redeploy timer itself is untouched
//   crowd   K3 { adj, dur, cut } — an operator of the battle-start deployment with ≥ adj of its player's operators on its
//           four sides (summons do not count, nor any later move) deals −cut for the first `dur` s
//   overload F4 { dur, regen, cut } — the first `dur` s of the battle: the operators' natural SP ×(1 + regen), their skill
//           damage −cut (healing and shields untouched; a redeploy does not open a new window)
//   tired   M4 { players, dur, cut } — the units of these players deal −cut for the first `dur` s
//   echo    A2 — the first `n` normal enemies of the stage: `delay` s after their first knock-out an echo of `hp` of their
//           life walks the route again (no echo of its own, no coins, no layers)
//   reserve A3 — spawns marked `crisisReserve` join the field at `at` s if the battle is still on
//   impact  B3 — the first `n` elites of the stage: their first attack deals ×mul and stuns its targets `stun` s
//   itemsOff J2 — [[uid, itemId], …] whose battle effects start only after `dur` s
//   victoria J5 — read by the 维多利亚 bond (content/bonds/core.js): equipment ATK +normal / +golden
//   下半 mechanics (installRn1; the match names the enemy keys):
//   vanguard Q3 { keys, cut, radius } — the other enemies within radius of a living 中坚盾卫 −cut (guard; several: one cut)
//   mirror  R5 { keys, idle, layers, vuln } — a mirror that took no damage for idle s sheds `layers` of its 'ab:defDecay'
//           (content/enemies/special.js kitDefDecay); its stacks full once, it takes +vuln until its death
//   husk    R1 { keys, buff, vuln, dur, radius } — a puppet knocked down for good in its 再生 form (`buff` on it): the
//           enemies within radius lose their hit shields and take +vuln for dur s
//   riot    R2 { keys, sp, cap } — a prisoner knocked out while confined ('ab:confined'): its killer and the operators on
//           the 8 tiles around the killer +sp SP (a strategy's, reason 'band': F2 halves it), at most cap per unit
//   expose  R3 { stun, splash, eye, vuln, dur, gap } — a listed enemy completing its skill (`stun`: its stun lands;
//           `splash`: its first attack lands; `eye`: its 死亡之眼 bursts, event enemySkillDone) takes +vuln for dur s;
//           a new window at least gap s after the last one opened
//   guards  P2 { leader, unit, layer, layers, vuln, dur, coop, coopShare, windows } — the Final Assault: `leader` −layer
//           per living `unit` of this field (at most `layers`); a `unit` knocked out, +vuln for dur s (coop s when two
//           players' units each took ≥ coopShare of its life off it), at most `windows` at once (the earliest-ending
//           one makes way)
//   grail   P3 { unit, vuln, dur, radius } — a chalice knocked out: the ground enemies within radius +vuln for dur s
//           (and a target in the reach of several shares with the nearest only: content/enemies.js chaliceShare)
//   sync    S4 { period, gap, cut, cutDur, vuln, vulnDur } — every period s (L3: from the second leader's arrival) the
//           two leaders' pools compared: more than gap apart, the one further up −cut for cutDur s; else both +vuln
//           for vulnDur s; no check once one is down
//   relay   S5 (L3) — the second leader's arrival readies the first one's next skill; the second one's first waits half
//   breach  S6 { start, sp, shield, shieldDur, after, aspd } (L2 / L3) — the second leader's arrival (L2: start s in):
//           this field's operators +sp SP (reason 'band') and a shield of `shield` of their max HP for shieldDur s, once
//           each; after s later both leaders +aspd until one of them is down
//   press   U2 { from, every, dur, aspd } — from s on, every every s, the fields b1 / b2 in turn: that field's enemies
//           +aspd for dur s
//   flowFlip T1 / smokeOff T2 / ebb T3 { from, every, dur } — their map's devices in windows; coldWind T5 { mul | off }
//           (content/devices.js; here only the windows' notices)
//   bounty  R4 { hp, sp, heal } — the elite the match marked (spawn mods.crisisBounty): HP + hp in A1's bucket; its first
//           knock-out: every operator of the field +sp SP (a strategy's) and a heal of `heal` of its max HP
//   lateHelp U3 { delay } — a 联防: the units on the field at the start are out of it for `delay` s (hidden: no block,
//           no attack, no skill, no SP, no damage) and come in where they stand, their carried HP / SP kept
//   echoSp  U4 — the next normal battle of a clean 联防's helper: every operator +echoSp SP at the start (a strategy's)
//   echoGuard U4 { cut, dur } — … of its leaker: the allies take −cut damage for the first dur s
//
// 下半「重燃作战」(rules rn1) sums the tags' damage changes in buckets (design §1.4 7, battle._cx vuln / guard / weak): an
// enemy's 受到伤害 +X% (vuln, at most +60 %) and −X% (guard, at most −50 %: C2, L4), an ally's 造成伤害降低 (weak, at most
// −60 %: D3, K3, F4, M4) — each bucket summed and capped, then × (1 + vuln) × (1 − guard) × (1 − weak). D2, D4 and B3
// stay factors of their own, as do the enemies' own damage cuts and the allies' 脆弱 / element weaknesses.

import { powi } from './detmath.js';
import { arcEnemyAdds, arcEnemy, arcAllies, installArc } from './crisisArc.js';

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const KEY = 'crisis';
const EXTERNAL = /^(bond|item|band):/;
const VULN_CAP = 0.6, GUARD_CAP = 0.5, WEAK_CAP = 0.6;
const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/** The battle's crisis rules from its flags (Battle constructor), or null. */
export function crisisOf(flags) {
  const c = flags && flags.crisis;
  return c && typeof c === 'object' && !Array.isArray(c) ? { ...c, ts: num(c.ts, 2) > 0 ? num(c.ts, 2) : 2 } : null;
}

/** Field-clock seconds of `s` real seconds. */
const sec = (cx, s) => num(s, 0) * cx.ts;

/** `fn` at `first` field seconds, then every `period` (battle timers, owned by the crisis key). */
function periodic(battle, first, period, fn) {
  const go = () => { fn(); if (period > 0) battle.every(period, fn, { owner: KEY }); };
  if (first > 0) battle.after(first, go, { owner: KEY }); else go();
}

/**
 * spawnEnemy (battle/spawns.js), right after the unit exists: the enemy stat tags, and the stage marks of 回声前锋 /
 * 冲击前锋. `opts` = the spawn options (its route, mods, owner) — kept on the unit for an echo.
 */
export function crisisEnemy(battle, e, opts) {
  const cx = battle.cx;
  const en = cx.enemy || null;
  const foe = cx.foes && e.defId && Object.hasOwn(cx.foes, e.defId) ? cx.foes[e.defId] : null;
  const b = e.base;
  // R4: the elite the match marked
  // (a unit of the spawn list — `seq`: a split / summoned child carries its parent's mods; never an A2 copy)
  const marked = !!(cx.bounty && opts.mods && opts.mods.crisisBounty && opts.seq != null && !opts._cxClone);
  if (marked) e._cxBounty = true;
  // HP: one additive bucket — A1 (and U4), the enemy routes' targets, R4's mark (design §1.4 5); 弧光作战's own
  // tags of the kind (crisisArc.js) join it, as their ATK joins B1's
  const arc = arcEnemyAdds(cx, e);
  const hp = num(en && en.hp) + num(foe && foe.hp) + (marked ? num(cx.bounty.hp) : 0) + arc.hp;
  if (hp && !e.bossPool && opts.tag !== 'boss') { b.maxHp *= 1 + hp; e.markDirty(); }
  if (foe) {
    if (num(foe.bat) > 0 && b.bat > 0) b.bat *= Math.max(0.05, 1 - num(foe.bat));
    if (num(foe.regen) > 0) b.hpRecoveryPerSec = num(foe.regen);
    e.markDirty();
  }
  const atk = num(en && en.atk) + arc.atk;
  if (atk) { b.atk *= 1 + atk; e.markDirty(); }
  if (en) {
    if (num(en.def)) b.def += num(en.def);
    if (num(en.res)) b.res = Math.min(100, b.res + num(en.res));
    if (num(en.move)) b.moveSpeed *= 1 + num(en.move);
    if (e.def && e.def.applyWay === 'RANGED' && b.rangeRadius > 0) {
      if (num(en.rangedRange)) b.rangeRadius += num(en.rangedRange);
      if (num(en.rangedBat)) b.bat *= 1 - num(en.rangedBat);
    }
    if (num(en.leaderAspd) && opts.tag === 'boss') b.aspd += num(en.leaderAspd);
    e.markDirty();
  }
  if (cx.arc) arcEnemy(battle, e);
  const st = battle._cx;
  // a unit a tag brought in (Q7 Ⅱ, T4 Ⅱ, U1 — server/match/crisis.js added): its knock-out pays nothing (economy.js)
  if (opts.mods && opts.mods.crisisNoReward) e._cxNoReward = true;
  if (!opts._precounted || opts._cxClone) return;
  const rank = e.def && e.def.rank;
  if (cx.echo && rank === 'NORMAL' && st.echoMarked < num(cx.echo.n)) {
    st.echoMarked++;
    e._cxEcho = { enemyKey: e.defId, routeIndex: opts.routeIndex ?? 0, route: opts.route ?? null, mods: opts.mods ?? null,
      ownerPlayerId: opts.ownerPlayerId ?? null, sourcePlayerId: opts.sourcePlayerId ?? null };
    battle.fx('crisisMark', { id: e.id, kind: 'echo' });
  }
  if (cx.impact && rank === 'ELITE' && st.impactMarked < num(cx.impact.n)) {
    st.impactMarked++;
    e._cxImpact = true;
    battle.fx('crisisMark', { id: e.id, kind: 'impact' });
  }
}

/**
 * Battle constructor, once the players' units exist and before any kit is installed (a kit may read the stats it
 * starts with): D1 / E1 on every ally unit — operators and summons, once per unit (a redeploy keeps it).
 */
export function crisisAllies(battle) {
  const cx = battle.cx;
  // vuln / guard / weak: the damage buckets (header) — providers `c → fraction` of a `hit` ctx (vuln / guard: an enemy
  // target; weak: an ally source on an enemy), summed by installCrisis's hook
  // onLeader2: what the second leader's arrival starts (L3 — installCrisis; S4 / S5 / S6)
  battle._cx = { echoMarked: 0, impactMarked: 0, noReward: 0, vuln: [], guard: [], weak: [], onLeader2: [], leader2At: null };
  const allyMods = cx && cx.ally && (num(cx.ally.atk) || num(cx.ally.hp)) ? cx.ally : null;
  if (allyMods) {
    const tune = (u) => {
      if (!u || u.side !== 'ally' || u._cxTuned || u.kind === 'device') return;
      u._cxTuned = true;
      if (num(allyMods.atk)) u.base.atk *= Math.max(0, 1 - num(allyMods.atk));
      if (num(allyMods.hp)) u.base.maxHp *= Math.max(0.05, 1 - num(allyMods.hp));
      u.markDirty();
      if (u.alive && u.deployed) u.hp = Math.min(u.hp, u.s.maxHp);
    };
    for (const u of battle.allyUnits) tune(u);
    battle.on('deploy', ({ unit }) => tune(unit), { priority: 1000, owner: KEY });
  }
  if (cx && cx.arc) arcAllies(battle);
}

/** Battle constructor, after content: hooks and timers of the field-wide tags. */
export function installCrisis(battle) {
  const cx = battle.cx;
  if (!cx) return;
  // F2: SP handed out by equipment, bonds and strategies
  if (num(cx.spCut) > 0) {
    battle.on('spGain', (c) => {
      if (c.unit && c.unit.side === 'ally' && (c.reason === 'item' || c.reason === 'bond' || c.reason === 'band')) c.amount *= 1 - num(cx.spCut);
    }, { priority: -100, owner: KEY });
  }
  // E2: the healing window
  if (cx.healCut) {
    const h = cx.healCut, start = sec(cx, h.start), period = sec(cx, h.period), dur = sec(cx, h.dur);
    const inWindow = (t) => period > 0 && t >= start - 1e-9 && ((t - start) % period) < dur - 1e-9;
    battle.on('heal', (c) => {
      if (c.target && c.target.side === 'ally' && !(c.opts && c.opts.regen) && inWindow(battle.time)) c.amount *= 1 - num(h.cut);
    }, { priority: -100, owner: KEY });
    if (period > 0) periodic(battle, start, period, () => battle.fx('crisisPulse', { kind: 'heal', dur }));
  }
  // C2 / D3 / K3 / F4 / M4 (the buckets), D2 / D4 / B3: one `hit` hook
  const st = battle._cx;
  const shell = cx.shell && sec(cx, cx.shell.period) > 0 ? cx.shell : null;
  const fatigue = cx.fatigue || null;
  const zones = cx.zones && sec(cx, cx.zones.period) > 0 ? cx.zones : null;
  const keep = cx.decay != null ? Math.max(0, Math.min(1, num(cx.decay, 1))) : null;
  const impact = cx.impact || null;
  let zoneFirst = 0;
  if (zones) {
    zoneFirst = battle.rng() < 0.5 ? 0 : 1;
    const period = sec(cx, zones.period);
    periodic(battle, 0, period, () => battle.fx('crisisZone', { side: zoneOf(battle, (zoneFirst + Math.floor(battle.time / period + 1e-9)) % 2), period }));
    st.weak.push((c) => (zoneOf(battle, (zoneFirst + Math.floor(battle.time / period + 1e-9)) % 2, c.source) === 'hit' ? num(zones.cut) : 0));
  }
  if (shell) {
    const period = sec(cx, shell.period);
    periodic(battle, 0, period, () => battle.fx('crisisShell', { type: Math.floor(battle.time / period + 1e-9) % 2 === 0 ? 'phys' : 'arts', period }));
    st.guard.push((c) => {
      const phase = Math.floor(battle.time / period + 1e-9) % 2;
      return (phase === 0 && c.dmg.type === 'phys') || (phase === 1 && c.dmg.type === 'arts') ? num(shell.cut) : 0;
    });
  }
  // K3 疏散阵型: the crowded operators of the battle-start deployment, by their board tiles
  if (cx.crowd && sec(cx, cx.crowd.dur) > 0) {
    const k3 = cx.crowd, dur = sec(cx, k3.dur), first = [], crowded = new Set();
    battle.on('deploy', ({ unit, initial }) => { if (initial && unit && unit.kind === 'op' && unit.side === 'ally') first.push(unit); }, { owner: KEY });
    battle.on('battleStart', () => {
      const at = new Set(first.map((u) => `${u.ownerId}|${u.homeR}|${u.homeC}`));
      for (const u of first) {
        const n = SIDES.filter(([dr, dc]) => at.has(`${u.ownerId}|${u.homeR + dr}|${u.homeC + dc}`)).length;
        if (n >= num(k3.adj, 3)) { crowded.add(u); battle.fx('crisisMark', { id: u.id, kind: 'crowd', dur }); }
      }
    }, { once: true, owner: KEY });
    st.weak.push((c) => (crowded.has(c.source) && battle.time < dur - 1e-9 ? num(k3.cut) : 0));
  }
  // F4 循环超载: one window from the battle's start — natural SP faster (no SP of its own: F2 does not touch it), the
  // operators' skill damage lower
  if (cx.overload && sec(cx, cx.overload.dur) > 0) {
    const f4 = cx.overload, dur = sec(cx, f4.dur);
    const isOp = (u) => !!u && u.kind === 'op' && u.side === 'ally';
    if (num(f4.regen) > 0) {
      battle.on('spGain', (c) => {
        if (c.reason === 'time' && isOp(c.unit) && battle.time < dur - 1e-9) c.amount *= 1 + num(f4.regen);
      }, { priority: -90, owner: KEY });
    }
    st.weak.push((c) => (c.dmg.isSkill && isOp(c.source) && battle.time < dur - 1e-9 ? num(f4.cut) : 0));
    battle.fx('crisisPulse', { kind: 'overload', dur });
  }
  // M4 轮值支援: a helper two rounds running opens this battle weaker (match: crisisHelpers)
  if (cx.tired && Array.isArray(cx.tired.players) && cx.tired.players.length && sec(cx, cx.tired.dur) > 0) {
    const m4 = cx.tired, dur = sec(cx, m4.dur), ids = new Set(m4.players);
    st.weak.push((c) => (ids.has(c.source.ownerId) && battle.time < dur - 1e-9 ? num(m4.cut) : 0));
    battle.fx('crisisPulse', { kind: 'tired', dur, players: m4.players.slice() });
  }
  {
    const fat = fatigue ? new Map() : null;
    const sum = (list, c) => { let v = 0; for (const f of list) v += num(f(c)); return v > 0 ? v : 0; };
    battle.on('hit', (c) => {
      const { dmg, target } = c;
      const src = c.source;
      if (!dmg || !target) return;
      if (target.side === 'enemy' && (st.vuln.length || st.guard.length)) {
        const v = Math.min(VULN_CAP, sum(st.vuln, c)), g = Math.min(GUARD_CAP, sum(st.guard, c));
        if (v > 0 || g > 0) dmg.mul *= (1 + v) * (1 - g);
      }
      if (impact && src && src._cxImpact && src.side === 'enemy' && dmg.isAttack && target.side === 'ally') {
        if (src._cxImpactAid == null) src._cxImpactAid = dmg.attackId;
        if (src._cxImpactAid === dmg.attackId) {
          dmg.mul *= num(impact.mul, 1);
          if (num(impact.stun) > 0 && target.alive) battle.applyStatus(target, 'stun', { duration: sec(cx, impact.stun), source: src });
        }
      }
      if (!src || src.side !== 'ally' || target.side !== 'enemy') return;
      if (st.weak.length) {
        const w = Math.min(WEAK_CAP, sum(st.weak, c));
        if (w > 0) dmg.mul *= 1 - w;
      }
      if (fat && dmg.isAttack && !dmg.isSkill) {
        let fs = fat.get(src);
        if (!fs) fat.set(src, (fs = { aid: -1, target: null, n: 0, at: -Infinity }));
        if (dmg.attackId !== fs.aid) {
          const fresh = fs.target !== target || battle.time - fs.at > sec(cx, fatigue.reset) + 1e-9;
          fs.n = fresh ? 1 : fs.n + 1;
          fs.aid = dmg.attackId;
          fs.target = target;
        }
        if (fs.target === target) fs.at = battle.time;
        if (fs.target === target && fs.n >= num(fatigue.from, 6)) dmg.mul *= 1 - num(fatigue.cut);
      }
      if (keep != null && keep < 1) {
        let ext = 1;
        for (const b of src.buffs) {
          if (!b || !b.mods || !EXTERNAL.test(String(b.key))) continue;
          const m = num(b.mods.dmgDealtMul, 1) * (dmg.type === 'phys' ? num(b.mods.physDealtMul, 1) : dmg.type === 'arts' ? num(b.mods.artsDealtMul, 1) : 1);
          if (m > 0 && Number.isFinite(m)) ext *= powi(m, Math.max(1, Math.trunc(num(b.stacks, 1))));
        }
        if (ext > 2) dmg.mul *= (2 + (ext - 2) * keep) / ext;
      }
    }, { priority: -50, owner: KEY });
  }
  // A2: echoes; their knock-outs pay nothing (addCoins / addLayers: the knock-out in progress, Battle._killing)
  if (cx.echo) {
    battle.on('kill', ({ victim }) => {
      if (!victim || !victim._cxEcho || victim._cxEchoed) return;
      victim._cxEchoed = true;
      const o = victim._cxEcho;
      battle.after(sec(cx, cx.echo.delay), () => {
        if (battle.finished) return;
        const mods = { ...(o.mods || {}), hpMul: num(o.mods && o.mods.hpMul, 1) * num(cx.echo.hp, 0.4) };
        delete mods.bountyCoins;
        delete mods.bountyId;
        const clone = battle.spawnEnemy(o.enemyKey, { routeIndex: o.routeIndex, route: o.route, mods, ownerPlayerId: o.ownerPlayerId,
          sourcePlayerId: o.sourcePlayerId, countInTotal: true, _cxClone: true });
        if (clone) { clone._cxClone = true; clone.bounty = null; battle.fx('crisisMark', { id: clone.id, kind: 'clone' }); }
      }, { owner: KEY, holdsBattle: true });
    }, { priority: 10000, owner: KEY });
  }
  // A3: the reserve batch
  if (battle._cxReserve && battle._cxReserve.length) {
    const list = battle._cxReserve;
    battle._cxReserve = null;
    battle.after(sec(cx, cx.reserve && cx.reserve.at), () => {
      if (battle.finished) return;
      for (const s of list) battle._queueSpawn({ ...s, crisisReserve: false, time: battle.time }, true);
      battle._pending.sort((a, b) => a.time - b.time || a.seq - b.seq);
      battle.fx('crisisPulse', { kind: 'reserve', n: list.length });
    }, { owner: KEY });
  }
  // I1 / I2: the layers the battle gains (live bonds and the result) — a player's named main core keeps its full gain
  if (cx.layers) {
    const L = cx.layers, carry = new Map();
    battle.on('layerGain', (c) => {
      let k = num(L.mul, 1);
      const core = L.core && L.core[c.playerId];
      if (Array.isArray(L.cores) && L.cores.includes(c.bondId) && core && core !== c.bondId) k *= num(L.coreMul, 1);
      if (k === 1) return;
      const key = c.playerId + '|' + c.bondId;
      const exact = num(c.n) * k + (carry.get(key) || 0);
      c.n = Math.floor(exact + 1e-9);
      carry.set(key, exact - c.n);
    }, { priority: 1000, owner: KEY });
  }
  // 领袖组 (the Final Assault; one pool per leader, battle.sharedBoss.parts)
  const L = cx.leaders;
  const parts = battle.sharedBoss && Array.isArray(battle.sharedBoss.parts) ? battle.sharedBoss.parts : null;
  const ratio = (p) => (p && p.maxHp > 0 ? Math.max(0, p.hp) / p.maxHp : 0);
  if (L && parts && parts.length > 1) {
    // L3 第二号令: the second leader comes when the first falls to `below` of its life, or at `at` s, whichever first
    if (L.mode === 'L3' && battle._cxLeader2 && battle._cxLeader2.length) {
      const held = battle._cxLeader2;
      battle._cxLeader2 = null;
      let done = false;
      const go = () => {
        if (done || battle.finished) return;
        done = true;
        // S3's escorts keep their level's time from the arrival (crisisAfter)
        for (const s of held) battle._queueSpawn({ ...s, crisisLeader2: false, time: battle.time + Math.max(0, num(s.crisisAfter)) }, true);
        battle._pending.sort((a, b) => a.time - b.time || a.seq - b.seq);
        battle.fx('crisisPulse', { kind: 'leader2' });
        st.leader2At = battle.time;
        for (const f of st.onLeader2) f();
      };
      battle.after(sec(cx, L.at), go, { owner: KEY, holdsBattle: true });
      battle.on('tick', () => { if (!done && ratio(parts[0]) <= num(L.below, 0.5) + 1e-9) go(); }, { owner: KEY });
    }
    // L4 双战区：锁链: the leader further down (by more than `gap`) takes −cut (the guard bucket); with one down, the
    // other's ATK +atk
    if (L.mode === 'L4') {
      battle._cx.guard.push((c) => {
        const t = c.target;
        const i = t.isBoss && t.bossPool ? parts.indexOf(t.bossPool) : -1;
        if (i < 0) return 0;
        const mine = ratio(parts[i]), theirs = ratio(parts[1 - i]);
        return theirs > 0 && mine + num(L.gap) < theirs ? num(L.cut) : 0;
      });
      battle.on('tick', () => {
        for (const e of battle.enemies) {
          if (!e.alive || !e.isBoss || !e.bossPool || e._cxL4) continue;
          const i = parts.indexOf(e.bossPool);
          if (i >= 0 && parts[1 - i].hp <= 0) {
            e._cxL4 = true;
            battle.addBuff(e, { key: 'crisis:L4', mods: { atkMul: 1 + num(L.atk) }, persist: true });
            battle.fx('crisisPulse', { kind: 'chain', id: e.id });
          }
        }
      }, { owner: KEY });
    }
    // L5 交叉追猎: every `swap` s the two fields trade leaders — each leader keeps its life (its pool) and its phase
    if (L.mode === 'L5' && sec(cx, L.swap) > 0) {
      battle.every(sec(cx, L.swap), () => {
        if (parts.some((p) => p.hp <= 0)) return;
        for (const e of battle.enemies) {
          if (!e.alive || !e.isBoss || !e.bossPool) continue;
          const i = parts.indexOf(e.bossPool);
          if (i < 0) continue;
          e.bossPool = parts[1 - i];
          battle._syncBossHp(e);
          battle.fx('crisisSwap', { id: e.id });
        }
      }, { owner: KEY });
    }
  }
  // J2: equipment that waits
  if (cx.itemsOff && Array.isArray(cx.itemsOff.list) && cx.itemsOff.list.length) battle.fx('crisisPulse', { kind: 'items', dur: sec(cx, cx.itemsOff.dur) });
  installRn1(battle, cx, st, L, parts, ratio);
  if (cx.arc) installArc(battle, cx, st);
}

/** A unit's window of a route (R1 / R3 / P3), open until field time `until` (two windows: the later end). */
function openWin(u, key, until) {
  const w = u._cxWin || (u._cxWin = {});
  w[key] = Math.max(num(w[key], -Infinity), until);
}

/**
 * installCrisis, last: the 下半 routes' mechanics (header: vanguard … press) — their auras and windows feed the buckets
 * (battle._cx vuln / guard). `L` / `parts` / `ratio`: installCrisis's leaders, their pools and a pool's life ratio.
 */
function installRn1(battle, cx, st, L, parts, ratio) {
  const late = { priority: -200, owner: KEY };   // enemySpawn after the kits (content/enemies.js 100, content/bosses.js 90)
  const winVuln = (key, v) => {
    if (v > 0) st.vuln.push((c) => (battle.time < num(c.target._cxWin && c.target._cxWin[key], -Infinity) - 1e-9 ? v : 0));
  };
  // Q3 中坚列阵
  if (cx.vanguard && num(cx.vanguard.cut) > 0) {
    const q3 = cx.vanguard, keys = new Set(q3.keys || []), rad = num(q3.radius, 1.5), r2 = rad * rad + 1e-9, list = [];
    battle.on('enemySpawn', ({ enemy: e }) => { if (keys.has(e.defId)) list.push(e); }, late);
    st.guard.push((c) => {
      const t = c.target;
      for (const v of list) {
        if (v === t || !v.alive || v.hidden) continue;
        const dx = v.x - t.x, dy = v.y - t.y;
        if (dx * dx + dy * dy <= r2) return num(q3.cut);
      }
      return 0;
    });
  }
  // R5 镜卫重燃
  if (cx.mirror) {
    const r5 = cx.mirror, keys = new Set(r5.keys || []), idle = sec(cx, r5.idle), shed = Math.max(0, Math.trunc(num(r5.layers))), list = [];
    battle.on('enemySpawn', ({ enemy: e }) => { if (keys.has(e.defId)) { e._cxQuiet = battle.time; list.push(e); } }, late);
    // after the kit's own `taken` (content/enemies.js onDamaged, 50): the stack this damage adds is there
    battle.on('damaged', (c) => {
      const t = c.target;
      if (!t || t._cxQuiet == null || !t.alive || c.type === 'element') return;
      t._cxQuiet = battle.time;
      const bf = t._cxOpen ? null : t.findBuff('ab:defDecay');
      if (bf && bf.stacks >= bf.maxStacks) { t._cxOpen = true; battle.fx('crisisPulse', { kind: 'mirror', id: t.id }); }
    }, { priority: -60, owner: KEY });
    if (idle > 0 && shed > 0) {
      battle.on('tick', () => {
        for (const e of list) {
          if (!e.alive || battle.time - e._cxQuiet < idle - 1e-9) continue;
          e._cxQuiet = battle.time;
          const bf = e.findBuff('ab:defDecay');
          if (!bf) continue;
          if (bf.stacks > shed) { bf.stacks -= shed; e.markDirty(); } else battle.removeBuff(e, 'ab:defDecay');
          battle.fx('crisisPulse', { kind: 'mirrorMend', id: e.id });
        }
      }, { owner: KEY });
    }
    if (num(r5.vuln) > 0) st.vuln.push((c) => (c.target._cxOpen ? num(r5.vuln) : 0));
  }
  // R1 再生残响: the husk's knock-out is its real death (content/enemies/archetypes.js husk)
  if (cx.husk) {
    const r1 = cx.husk, keys = new Set(r1.keys || []), dur = sec(cx, r1.dur), rad = num(r1.radius, 2), form = r1.buff || 'ab:regen';
    winVuln('R1', num(r1.vuln));
    battle.on('death', ({ unit: e, reason }) => {
      if (reason !== 'killed' || !e || !keys.has(e.defId) || !e.findBuff(form)) return;
      for (const o of battle.enemiesInRadius(e.x, e.y, rad, true)) {
        if (o === e) continue;
        const ab = o.mem && o.mem.ab;
        if (ab && ab.hitShield > 0) { ab.hitShield = 0; battle.fx('shieldBreak', { x: o.x, y: o.y, id: o.id }); }
        if (dur > 0) openWin(o, 'R1', battle.time + dur);
      }
      battle.fx('crisisPulse', { kind: 'husk', id: e.id });
    }, { owner: KEY });
  }
  // R2 暴动预告
  if (cx.riot && num(cx.riot.sp) > 0) {
    const r2 = cx.riot, keys = new Set(r2.keys || []), cap = num(r2.cap, Infinity), given = new Map();
    battle.on('kill', ({ killer, victim }) => {
      if (!victim || !keys.has(victim.defId) || !victim.findBuff('ab:confined') || !killer || killer.side !== 'ally') return;
      const R = killer.tileR, C = killer.tileC, got = [killer];
      if (Number.isFinite(R) && Number.isFinite(C)) {
        for (const u of battle.allies()) if (u !== killer && u.kind === 'op' && Math.max(Math.abs(u.tileR - R), Math.abs(u.tileC - C)) <= 1) got.push(u);
      }
      let n = 0;
      for (const u of got) {
        const had = given.get(u) || 0, amt = Math.min(num(r2.sp), cap - had);
        // (a free skill never recharges: skills.js gainSp — no gift, no use of the cap)
        if (!u.alive || !u.skill || !(u.skill.spCost > 0) || !(amt > 0)) continue;
        if (u.skill.gainSp(amt, 'band') > 0) { given.set(u, had + amt); n++; }
      }
      if (n) battle.fx('crisisPulse', { kind: 'riot', id: victim.id, n });
    }, { priority: -100, owner: KEY });
  }
  // R3 强敌露隙
  if (cx.expose && num(cx.expose.vuln) > 0) {
    const r3 = cx.expose, stun = new Set(r3.stun || []), splash = new Set(r3.splash || []), eye = new Set(r3.eye || []);
    const dur = sec(cx, r3.dur), gap = sec(cx, r3.gap);
    winVuln('R3', num(r3.vuln));
    const open = (e) => {
      if (!e || !e.alive || !(dur > 0) || battle.time - num(e._cxR3At, -Infinity) < gap - 1e-9) return;
      e._cxR3At = battle.time;
      openWin(e, 'R3', battle.time + dur);
      battle.fx('crisisPulse', { kind: 'expose', id: e.id, dur });
    };
    if (stun.size) {
      battle.on('statusApplied', (c) => {
        if (c.status === 'stun' && c.source && stun.has(c.source.defId) && c.target && c.target.side === 'ally') open(c.source);
      }, { priority: -100, owner: KEY });
    }
    if (splash.size) {
      battle.on('damaged', (c) => {
        const s = c.source;
        if (!s || !splash.has(s.defId) || s._cxSplash || !c.dmg || !c.dmg.isAttack || c.type === 'element' || !c.target || c.target.side !== 'ally') return;
        s._cxSplash = true;   // its first attack that lands is the splash (kitFirstAoe)
        open(s);
      }, { priority: -100, owner: KEY });
    }
    if (eye.size) battle.on('enemySkillDone', (c) => { if (c.enemy && eye.has(c.enemy.defId)) open(c.enemy); }, { owner: KEY });
  }
  // P2 盾卫号召
  if (cx.guards) {
    const p2 = cx.guards, guards = [], wins = [], took = new Map();
    const most = Math.max(0, Math.trunc(num(p2.layers, 4))), open = Math.max(1, Math.trunc(num(p2.windows, 2)));
    battle.on('enemySpawn', ({ enemy: e }) => { if (e.defId === p2.unit) guards.push(e); }, late);
    if (num(p2.layer) > 0) {
      st.guard.push((c) => {
        if (c.target.defId !== p2.leader) return 0;
        let n = 0;
        for (const e of guards) if (e.alive) n++;
        return Math.min(n, most) * num(p2.layer);
      });
    }
    if (num(p2.vuln) > 0) {
      st.vuln.push((c) => {
        if (c.target.defId !== p2.leader) return 0;
        let n = 0;
        for (const w of wins) if (battle.time < w - 1e-9) n++;
        return n * num(p2.vuln);
      });
    }
    // what each player's units took off a guard: its `taken` since the last look (the HP this damage removed, no overkill)
    battle.on('damaged', (c) => {
      const t = c.target;
      if (!t || t.defId !== p2.unit || c.type === 'element') return;
      const was = num(t._cxTaken), now = num(t.stats && t.stats.taken);
      t._cxTaken = now;
      const s = c.credit || c.source;
      if (!s || s.side !== 'ally' || s.ownerId == null || !(now > was)) return;
      let m = took.get(t);
      if (!m) took.set(t, (m = new Map()));
      m.set(s.ownerId, (m.get(s.ownerId) || 0) + (now - was));
    }, { priority: -100, owner: KEY });
    battle.on('death', ({ unit: e, reason }) => {
      if (reason !== 'killed' || !e || e.defId !== p2.unit) return;
      const need = num(p2.coopShare) * e.s.maxHp, m = took.get(e);
      let who = 0;
      if (m && need > 0) for (const v of m.values()) if (v >= need - 1e-9) who++;
      took.delete(e);
      const coop = who >= 2 && num(p2.coop) > 0, dur = sec(cx, coop ? p2.coop : p2.dur);
      if (!(dur > 0)) return;
      for (let i = wins.length - 1; i >= 0; i--) if (battle.time >= wins[i] - 1e-9) wins.splice(i, 1);
      wins.push(battle.time + dur);
      while (wins.length > open) { let k = 0; for (let i = 1; i < wins.length; i++) if (wins[i] < wins[k]) k = i; wins.splice(k, 1); }
      if (coop) st.coopWindows = (st.coopWindows || 0) + 1;
      battle.fx('crisisPulse', { kind: 'guards', coop, n: wins.length });
    }, { owner: KEY });
  }
  // P3 圣杯共担
  if (cx.grail) {
    const p3 = cx.grail, dur = sec(cx, p3.dur), rad = num(p3.radius, 1.7);
    winVuln('P3', num(p3.vuln));
    battle.on('death', ({ unit: e, reason }) => {
      if (reason !== 'killed' || !e || e.defId !== p3.unit) return;
      if (dur > 0) for (const o of battle.enemiesInRadius(e.x, e.y, rad, true)) if (o !== e && !o.isFlying) openWin(o, 'P3', battle.time + dur);
      battle.fx('crisisPulse', { kind: 'grail', id: e.id });
    }, { owner: KEY });
  }
  // U2 拼场轮压: the k-th turn (k = 0, 1, …) is field b1's when k is even, b2's when odd
  if (cx.press && sec(cx, cx.press.every) > 0) {
    const u2 = cx.press, mine = battle.fieldId === 'b2' ? 1 : 0, dur = sec(cx, u2.dur);
    let k = 0, until = -Infinity;
    const press = (e, left) => battle.addBuff(e, { key: 'crisis:U2', duration: left, mods: { aspd: num(u2.aspd) } });
    periodic(battle, sec(cx, u2.from), sec(cx, u2.every), () => {
      if (battle.finished || (k++ % 2) !== mine || !(dur > 0)) return;
      until = battle.time + dur;
      for (const e of battle.enemies) if (e.alive) press(e, dur);
      battle.fx('crisisPulse', { kind: 'press', field: battle.fieldId, dur });
    });
    battle.on('enemySpawn', ({ enemy: e }) => { if (battle.time < until - 1e-9) press(e, until - battle.time); }, late);
    battle.fx('crisisPulse', { kind: 'pressOrder', field: battle.fieldId, from: num(u2.from), every: num(u2.every) });
  }
  // R4 破阵悬赏: the marked elite's first knock-out (before a revive can stop the event: content/enemies.js onKill, 1000)
  if (cx.bounty) {
    const r4 = cx.bounty;
    battle.on('enemySpawn', ({ enemy: e }) => { if (e._cxBounty) { battle.fx('crisisMark', { id: e.id, kind: 'bounty' }); battle.fx('crisisPulse', { kind: 'bountyOn', id: e.id }); } }, late);
    battle.on('kill', ({ victim }) => {
      if (!victim || !victim._cxBounty || victim._cxBountyPaid) return;
      victim._cxBountyPaid = true;
      for (const u of battle.allyUnits) {
        if (u.kind !== 'op' || !u.alive || !u.deployed) continue;
        if (num(r4.sp) > 0 && u.skill) u.skill.gainSp(num(r4.sp), 'band');
        if (num(r4.heal) > 0) battle.heal(null, u, u.s.maxHp * num(r4.heal));
      }
      battle.fx('crisisPulse', { kind: 'bounty', id: victim.id });
    }, { priority: 2000, owner: KEY });
  }
  // U3 联防迟援: nobody of the helpers' is on the field before `delay` s — the carried units (hidden from the start, their
  // HP / SP / tile kept: 阻回 holds the SP) and any deployed meanwhile
  if (cx.lateHelp && sec(cx, cx.lateHelp.delay) > 0) {
    const wait = sec(cx, cx.lateHelp.delay), out = new Set();
    let open = false;
    const hide = (u) => {
      if (!u || u.side !== 'ally' || (u.kind !== 'op' && u.kind !== 'token') || !u.alive || !u.deployed || u.hidden) return;
      out.add(u);
      u.hidden = true;
      battle.releaseBlocked(u);
      battle.addBuff(u, { key: 'crisis:U3', duration: Math.max(1e-6, wait - battle.time),
        flags: { disarm: true, silence: true, invulnerable: true, untargetable: true, noBlock: true, noSp: true } });
      battle.fx('disappear', { x: u.x, y: u.y, id: u.id });
    };
    battle.on('battleStart', () => {
      open = true;
      for (const u of battle.allyUnits) hide(u);
      battle.fx('crisisPulse', { kind: 'lateHelp', dur: wait });
      battle.after(wait, () => {
        open = false;
        for (const u of out) {
          battle.removeBuff(u, 'crisis:U3');
          if (!u.alive || !u.deployed || !u.hidden) continue;
          u.hidden = false;
          battle.fx('appear', { x: u.x, y: u.y, id: u.id });
        }
        out.clear();
      }, { owner: KEY });
    }, { priority: -1000, owner: KEY });
    battle.on('deploy', ({ unit }) => { if (open) hide(unit); }, { priority: -1000, owner: KEY });
  }
  // U4 援护回响: the clean 联防's reward
  if (num(cx.echoSp) > 0) {
    battle.on('battleStart', () => {
      for (const u of battle.allyUnits) if (u.kind === 'op' && u.alive && u.deployed && u.skill) u.skill.gainSp(num(cx.echoSp), 'band');
      battle.fx('crisisPulse', { kind: 'echoSp' });
    }, { priority: -1000, owner: KEY });
  }
  if (cx.echoGuard && sec(cx, cx.echoGuard.dur) > 0 && num(cx.echoGuard.cut) > 0) {
    const g = cx.echoGuard, dur = sec(cx, g.dur);
    battle.on('hit', (c) => { if (c.dmg && c.target && c.target.side === 'ally' && battle.time < dur - 1e-9) c.dmg.mul *= 1 - num(g.cut); }, { priority: -50, owner: KEY });
    battle.fx('crisisPulse', { kind: 'echoGuard', dur });
  }
  // T1 / T2 / T3: a notice as each window opens (the devices: content/devices.js)
  for (const [key, kind] of [['flowFlip', 'windFlip'], ['smokeOff', 'smokeOff'], ['ebb', 'ebb']]) {
    const w = cx[key];
    if (w && sec(cx, w.every) > 0 && sec(cx, w.dur) > 0) periodic(battle, sec(cx, w.from), sec(cx, w.every), () => { if (!battle.finished) battle.fx('crisisPulse', { kind, dur: sec(cx, w.dur) }); });
  }
  // the two-leader routes
  if (!L || !parts || parts.length < 2) return;
  const leaderOf = (e, p) => !!e && e.isBoss && (p ? e.bossPool === p : parts.includes(e.bossPool));
  // S4 同步共鸣
  if (cx.sync && sec(cx, cx.sync.period) > 0) {
    const s4 = cx.sync, w = { part: null, guardUntil: -Infinity, vulnUntil: -Infinity };
    const check = () => {
      if (battle.finished || parts.some((p) => p.hp <= 0)) return;
      const a = ratio(parts[0]), b = ratio(parts[1]);
      if (Math.abs(a - b) > num(s4.gap) + 1e-9) {
        w.part = a > b ? parts[0] : parts[1];
        w.guardUntil = battle.time + sec(cx, s4.cutDur);
        battle.fx('crisisPulse', { kind: 'syncGap', dur: sec(cx, s4.cutDur) });
      } else {
        w.vulnUntil = battle.time + sec(cx, s4.vulnDur);
        battle.fx('crisisPulse', { kind: 'syncEven', dur: sec(cx, s4.vulnDur) });
      }
    };
    const start = () => battle.every(sec(cx, s4.period), check, { owner: KEY });
    if (L.mode === 'L3') st.onLeader2.push(start); else start();
    if (num(s4.cut) > 0) st.guard.push((c) => (w.part && leaderOf(c.target, w.part) && battle.time < w.guardUntil - 1e-9 ? num(s4.cut) : 0));
    if (num(s4.vuln) > 0) st.vuln.push((c) => (leaderOf(c.target) && battle.time < w.vulnUntil - 1e-9 ? num(s4.vuln) : 0));
  }
  // S5 接力号令 (L3): skills with a cooldown of their own (content/enemies.js onTick: `left` counts down); a switched-off
  // one (cooldown ≥ 999: the co-op 铳's 最终之罚) stays off
  if (cx.relay && L.mode === 'L3') {
    const live = (a) => a && a.fire && Number.isFinite(a.cd) && a.cd < 999 && Number.isFinite(a.left) && num(a.icd) < 999;
    st.onLeader2.push(() => {
      for (const e of battle.enemies) {
        if (!e.alive || !leaderOf(e, parts[0]) || !e.mem.ab) continue;
        let next = null;
        for (const a of e.mem.ab.list) if (live(a) && (!next || a.left < next.left)) next = a;
        if (next) next.left = 0;
      }
      battle.fx('crisisPulse', { kind: 'relay' });
    });
    battle.on('enemySpawn', ({ enemy: e }) => {
      if (!leaderOf(e, parts[1]) || !e.mem.ab || e._cxRelay) return;
      e._cxRelay = true;
      for (const a of e.mem.ab.list) if (live(a)) a.left /= 2;
    }, late);
  }
  // S6 双首破局 (L2 / L3)
  if (cx.breach && (L.mode === 'L2' || L.mode === 'L3')) {
    const s6 = cx.breach, shieldDur = sec(cx, s6.shieldDur);
    let fast = false;
    const go = () => {
      if (battle.finished) return;
      for (const u of battle.allyUnits) {
        if (u.kind !== 'op' || !u.alive || !u.deployed || u._cxBreach) continue;
        u._cxBreach = true;
        if (num(s6.sp) > 0 && u.skill) u.skill.gainSp(num(s6.sp), 'band');
        if (num(s6.shield) > 0 && shieldDur > 0) battle.addBuff(u, { key: 'crisis:S6', shield: u.s.maxHp * num(s6.shield), duration: shieldDur });
      }
      battle.fx('crisisPulse', { kind: 'breach', dur: shieldDur });
      if (!num(s6.aspd)) return;
      battle.after(sec(cx, s6.after), () => {
        if (battle.finished || parts.some((p) => p.hp <= 0)) return;
        fast = true;
        for (const e of battle.enemies) if (e.alive && leaderOf(e)) battle.addBuff(e, { key: 'crisis:S6', persist: true, mods: { aspd: num(s6.aspd) } });
        battle.fx('crisisPulse', { kind: 'breachAspd' });
      }, { owner: KEY });
    };
    if (L.mode === 'L3') st.onLeader2.push(go); else battle.after(sec(cx, s6.start), go, { owner: KEY });
    battle.on('tick', () => {
      if (!fast || !parts.some((p) => p.hp <= 0)) return;
      fast = false;
      for (const e of battle.enemies) if (e.findBuff('crisis:S6')) battle.removeBuff(e, 'crisis:S6');
    }, { owner: KEY });
  }
}

/**
 * D3: which half `on` (0 / 1) names for the attacker — 'hit' when `src` stands in the penalised half. The halves are
 * the two halves of its player's own board columns (2–10: cols ≤ 6 one half, ≥ 7 the other; a boss field's right side
 * mirrored). Without `src`: the side name for the announcement.
 */
function zoneOf(battle, on, src = null) {
  if (!src) return on === 0 ? 'left' : 'right';
  const c = Number.isFinite(src.homeC) ? src.homeC : src.tileC;
  const p = battle.getPlayer ? battle.getPlayer(src.ownerId) : null;
  const off = p && Number.isFinite(p.colOffset) ? p.colOffset : 0;
  const mirrored = p && p.side === 'R' && (battle.kind === 'boss' || battle.kind === 'hidden');
  let col = mirrored ? 20 - c : c - off;
  const half = col <= 6 ? 0 : 1;
  return half === on ? 'hit' : 'free';
}

/** F1: the SP cost multiplier for a new skill (skills.js SkillRuntime). */
export const crisisSpCostMul = (battle, unit) => (battle && battle.cx && num(battle.cx.spCost) && unit && unit.side === 'ally' ? 1 + num(battle.cx.spCost) : 1);

/** F3: field seconds until this unit may start its skill (skills.js activate), 0 = now. */
export function crisisSkillHeld(battle, unit) {
  const cx = battle && battle.cx;
  if (!cx || !(num(cx.silence) > 0) || !unit || unit.kind !== 'op' || unit.side !== 'ally') return 0;
  const left = sec(cx, cx.silence) - battle.time;
  return left > 1e-9 ? left : 0;
}

/**
 * E3: the field time a knocked-out operator's redeploy waits for (deploy.js redeploy: the revives, a kit bringing it
 * back), or -Infinity — `delay` s after the knock-out. The redeploy timer (respawnAt, _checkRedeploys) does not wait.
 */
export function crisisReviveAt(battle, unit) {
  const cx = battle && battle.cx;
  const wait = cx && cx.revive && typeof cx.revive === 'object' ? num(cx.revive.delay) : 0;
  if (!(wait > 0) || !unit || unit.kind !== 'op' || unit.removeReason !== 'killed' || unit._cxReviving) return -Infinity;
  return unit.deathAt + sec(cx, wait);
}

/**
 * E3: a redeploy asked for before `at` (crisisReviveAt) is held — the operator stays off the field (no target, no
 * block) and comes back at `at` with the same options, unless the battle is over or something brought it back first.
 * One held revive a knock-out: true for the first ask (the revive counts it — they are a battle's counts, so a battle
 * over before `at` spends nothing that carries on), false for any other.
 */
export function crisisHoldRevive(battle, unit, opts, at) {
  if (unit._cxRevive === unit.deathAt) return false;
  const died = unit.deathAt;
  unit._cxRevive = died;
  // the redeploy timer must not come first (it would charge DP for a revive); with the revive refused it is back then
  unit.respawnAt = Math.max(unit.respawnAt, at);
  battle.after(Math.max(0, at - battle.time), () => {
    if (battle.finished || unit.alive || unit.removed || unit.deathAt !== died) return;
    unit._cxReviving = true;
    try { battle.redeploy(unit, opts); } finally { unit._cxReviving = false; }
  }, { owner: KEY });
  battle.fx('crisisPulse', { kind: 'revive', id: unit.id, at: Math.round(at * 100) / 100 });
  return true;
}

/** J2: is this (unit, item) one of the items that wait? Returns the wait in field seconds, or 0. */
export function crisisItemDelay(battle, u, itemId) {
  const cx = battle && battle.cx;
  const off = cx && cx.itemsOff;
  if (!off || !Array.isArray(off.list) || !u) return 0;
  return off.list.some((x) => Array.isArray(x) && x[0] === u.uid && x[1] === itemId) ? sec(cx, off.dur) : 0;
}
