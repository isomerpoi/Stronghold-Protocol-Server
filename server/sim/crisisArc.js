// server/sim/crisisArc.js — 危机合约「弧光作战」(shared/crisisArc.js) inside a battle: the season's tags that act on the
// field. Pure ESM, served to browsers like the rest of the sim. server/sim/crisis.js calls in (crisisEnemy → arcEnemyAdds /
// arcEnemy, crisisAllies → arcAllies, installCrisis → installArc); the gravity tags live with the buttons
// (content/devices.js installGravity reads battle.cx.arc); the new enemies' own abilities are content/enemies/arclight.js.
//
// flags.crisis.arc = the contract's `fx.arc` (shared/crisisArc.js arcRules: one params object per picked route, by its
// mechanic's name) + `kind` (the field: normal / unite / boss / hidden / preview) + `mods` (the round's enemy scale, for
// the units a tag brings) + `posts` (值守口令's tiles). Times are REAL seconds (× cx.ts on the field clock).

import { ARC_KEYS, ARC_MACHINES } from '../../shared/crisisArc.js';

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const KEY = 'crisis';
const K = ARC_KEYS;
const JEDI = [K.jedi, K.jedi2], SHLD = [K.shld, K.shld2];
const SHLD_HALVED = new Set(['stun', 'freeze', 'sleep']);
const sec = (cx, s) => num(s, 0) * cx.ts;

/** The season's numbers of a battle (cx = battle.cx), or null. */
export const arcOf = (cx) => (cx && cx.arc && typeof cx.arc === 'object' ? cx.arc : null);

/**
 * The HP / ATK an enemy's own tags add (fractions, in the A1 / B1 buckets of crisisEnemy): 稳固 / 激进 of each kind,
 * 拥堵外溢 on a 联防 field.
 */
export function arcEnemyAdds(cx, e) {
  const a = arcOf(cx);
  if (!a || !e) return { hp: 0, atk: 0 };
  const k = e.defId;
  let hp = 0, atk = 0;
  if (JEDI.includes(k)) { hp += num(a.jediTough && a.jediTough.hp); atk += num(a.jediAtk && a.jediAtk.atk); }
  if (SHLD.includes(k)) { hp += num(a.shldHp && a.shldHp.hp); atk += num(a.shldAtk && a.shldAtk.atk); }
  if (k === K.term) { hp += num(a.termArmor && a.termArmor.hp); atk += num(a.termAtk && a.termAtk.atk); }
  if (k === K.sisy) { hp += num(a.sisyCore && a.sisyCore.hp); atk += num(a.sisyAtk && a.sisyAtk.atk); }
  if (k === K.eng) atk += num(a.engFire && a.engFire.atk);
  if (a.uniteRush && a.kind === 'unite') hp += num(a.uniteRush.hp);
  return { hp, atk };
}

/** spawnEnemy, inside crisisEnemy (after the shared buckets): weight, DEF / RES, speed, range of the season's tags. */
export function arcEnemy(battle, e) {
  const a = arcOf(battle.cx);
  if (!a) return;
  const b = e.base, k = e.defId;
  let w = num(a.weight && a.weight.add);
  if (JEDI.includes(k)) w += num(a.jediWeight && a.jediWeight.weight);
  if (SHLD.includes(k)) w += num(a.shldNerve && a.shldNerve.weight);
  if (k === K.sisy) w += num(a.sisyWeight && a.sisyWeight.weight);
  if (w) b.massLevel = num(b.massLevel, 1) + w;
  if (JEDI.includes(k) && a.jediTough) b.def *= 1 + num(a.jediTough.def);
  if (k === K.term && a.termArmor) b.def *= 1 + num(a.termArmor.def);
  if (k === K.sisy && a.sisyShell) { b.def *= 1 + num(a.sisyShell.def); b.res = Math.min(100, b.res + num(a.sisyShell.res)); }
  if (k === K.sisy && a.sisyMove) b.moveSpeed *= 1 + num(a.sisyMove.move);
  if (k === K.rush && a.rushRes) b.res = Math.min(100, b.res + num(a.rushRes.res));
  if (k === K.eng && a.engFire && b.rangeRadius > 0) b.rangeRadius *= num(a.engFire.range, 1);
  if (a.uniteRush && a.kind === 'unite') b.moveSpeed *= 1 + num(a.uniteRush.move);
  e.markDirty();
}

/** Battle constructor, with crisisAllies: the ally tags — 阻力 / 萎缩 / 偏向力 / 效率低下 and the 应急合约 deploy debuffs. */
export function arcAllies(battle) {
  const cx = battle.cx, a = arcOf(cx);
  if (!a) return;
  const drag = num(a.drag && a.drag.aspd), atrophy = num(a.atrophy && a.atrophy.hp), deflect = num(a.deflect && a.deflect.atk);
  const redeploy = num(a.redeploy && a.redeploy.mul, 1);
  const tune = (u) => {
    if (!u || u.side !== 'ally' || u.kind === 'device') return;
    // the field's own tile decides 地面 / 高台 (a redeploy onto another tile follows it)
    const mods = {};
    if (drag) mods.aspd = -drag;
    if (atrophy && u.ground) mods.hpPct = -atrophy;
    if (deflect && !u.ground) mods.atkPct = -deflect;
    if (Object.keys(mods).length) {
      battle.addBuff(u, { key: 'crisis:arc', refresh: 'replace', mods });
      if (u.alive) u.hp = Math.min(u.hp, u.s.maxHp);
    } else battle.removeBuff(u, 'crisis:arc');
    if (redeploy !== 1 && u.kind === 'op' && !u._arcRedeploy) {
      u._arcRedeploy = true;
      battle.addBuff(u, { key: 'crisis:arc:redeploy', refresh: 'replace', persist: true, allowDead: true, mods: { redeployMul: redeploy } });
    }
  };
  for (const u of battle.allyUnits) if (u.alive && u.deployed) tune(u);
  battle.on('deploy', ({ unit }) => tune(unit), { priority: 900, owner: KEY });
  // 应急合约: what an operator of a profession suffers right after each deployment (a redeploy too)
  const prof = (u) => (u && u.kind === 'op' && u.side === 'ally' && u.def ? u.def.profession : null);
  battle.on('deploy', ({ unit: u }) => {
    const p = prof(u);
    if (!p) return;
    if (a.boneLoss && p === a.boneLoss.prof) {
      const ticks = Math.max(1, Math.round(num(a.boneLoss.dur, 10)));
      const seq = u.deploySeq;
      let n = 0;
      const t = battle.every(sec(cx, 1), () => {
        if (n >= ticks || !u.alive || u.deploySeq !== seq) { t.cancel(); return; }
        n++;
        battle.loseHp(u, u.s.maxHp * num(a.boneLoss.loss), { tags: ['crisis', 'boneLoss'] });
      }, { owner: KEY });
    }
    if (a.overload && p === a.overload.prof) battle.applyStatus(u, 'stun', { duration: sec(cx, a.overload.stun), source: null, force: true });
    if (a.immune && p === a.immune.prof) battle.addBuff(u, { key: 'crisis:arc:immune', refresh: 'replace', duration: sec(cx, a.immune.dur), mods: { aspd: -num(a.immune.aspd) } });
    if (a.blood && p === a.blood.prof) battle.addBuff(u, { key: 'crisis:arc:blood', refresh: 'replace', duration: sec(cx, a.blood.dur), mods: { atkMul: Math.max(0, 1 - num(a.blood.atk)) } });
  }, { priority: 800, owner: KEY });
}

/** installCrisis, last: the field-wide tags of the season (damage buckets, DP, spawns a tag brings, rewards). */
export function installArc(battle, cx, st) {
  const a = arcOf(cx);
  if (!a) return;
  // 硬化 / 干扰: the enemies' guard bucket (with C2 / L4: at most −50 %)
  if (a.physGuard) st.guard.push((c) => (c.dmg.type === 'phys' ? num(a.physGuard.cut) : 0));
  if (a.artsGuard) st.guard.push((c) => (c.dmg.type === 'arts' ? num(a.artsGuard.cut) : 0));
  // 深度渗透: the natural DP of the field
  if (a.dpRegen) battle.flags.dpPerSec = Math.max(0, battle.flags.dpPerSec * (1 - num(a.dpRegen.cut)));
  // 泄压准备: every redeploy costs `dp` more (what is left, when it is not there)
  if (a.deployTax) {
    battle.on('deploy', ({ unit: u, initial }) => {
      if (initial || !u || u.side !== 'ally' || u.kind !== 'op' || !battle.started) return;
      const ps = battle.getPlayer(u.ownerId);
      if (ps) ps.dp = Math.max(0, ps.dp - num(a.deployTax.dp));
    }, { priority: 700, owner: KEY });
  }
  // the enemies' own tags that need the kits in place (enemySpawn, after content/enemies.js)
  battle.on('enemySpawn', ({ enemy: e }) => {
    if (!e || !e.alive) return;
    if (e.defId === K.term && a.termBounty) e.lpr = num(a.termBounty.lp, e.lpr);
    if (e.defId === K.rush && a.rushStealth) battle.addBuff(e, { key: 'ab:stealth', flags: { stealth: true }, persist: true });
  }, { priority: -300, owner: KEY });
  // 神经活跃: the mirrors' stun / freeze / sleep last half as long
  if (a.shldNerve) {
    battle.on('beforeStatus', (c) => {
      if (c.target && SHLD.includes(c.target.defId) && SHLD_HALVED.has(c.status) && c.duration !== Infinity) c.duration *= num(a.shldNerve.cut, 0.5);
    }, { priority: -100, owner: KEY });
  }
  // 违章清障: a 交通亭 destroyed pays its field (the killer's player on a shared field) a coin
  if (a.termBounty) {
    battle.on('kill', ({ killer, victim }) => {
      if (!victim || victim.defId !== K.term || victim._cxNoReward || victim._cxClone) return;
      const pid = (killer && killer.side === 'ally' && killer.ownerId) || victim.ownerId;
      if (pid != null) battle.addCoins(pid, Math.max(0, Math.trunc(num(a.termBounty.coins, 1))));
    }, { priority: 500, owner: KEY });
  }
  // 技术支援: every `every` s an engineer repairs the 量产型机械 within `radius` tiles
  if (a.engRepair && sec(cx, a.engRepair.every) > 0) {
    const r2 = num(a.engRepair.radius, 2) ** 2;
    battle.every(sec(cx, a.engRepair.every), () => {
      for (const eng of battle.enemies) {
        if (!eng.alive || eng.defId !== K.eng || eng.hidden) continue;
        let n = 0;
        for (const t of battle.enemies) {
          if (!t.alive || !ARC_MACHINES.includes(t.defId)) continue;
          const dx = t.x - eng.x, dy = t.y - eng.y;
          if (dx * dx + dy * dy > r2 + 1e-9) continue;
          battle.heal(eng, t, t.s.maxHp * num(a.engRepair.heal), { tags: ['crisis', 'repair'] });
          n++;
        }
        if (n) battle.fx('crisisPulse', { kind: 'repair', id: eng.id, n });
      }
    }, { owner: KEY });
  }
  const scaled = () => ({ ...(a.mods || {}), crisisNoReward: true });
  // 值守口令: engineers posted before the blue gate of a normal field, who walk in after `hold` s
  if (a.engGuard && a.kind === 'normal' && a.posts && Array.isArray(a.posts.tiles)) {
    battle.on('battleStart', () => {
      const n = Math.max(0, Math.min(a.posts.tiles.length, Math.trunc(num(a.engGuard.n, 2))));
      const owner = battle.players && battle.players[0] ? battle.players[0].playerId : null;
      for (let i = 0; i < n; i++) {
        const p = a.posts.tiles[i];
        if (!battle.grid.groundPassable(p[0], p[1])) continue;
        battle.spawnEnemy(K.eng, { pos: [p[0], p[1]], mods: scaled(), ownerPlayerId: owner,
          route: { motion: 'WALK', start: [p[0], p[1]], end: a.posts.end.slice(), steps: [{ t: 'wait', s: sec(cx, a.engGuard.hold) }] } });
      }
      battle.fx('crisisPulse', { kind: 'engGuard', n });
    }, { once: true, owner: KEY });
  }
  // 终局管制: the Final Assault and the Hidden Core get a 交通亭 from the red gate every `every` s
  if (a.finalTerm && (a.kind === 'boss' || a.kind === 'hidden') && sec(cx, a.finalTerm.every) > 0) {
    let turn = 0;
    battle.every(sec(cx, a.finalTerm.every), () => {
      if (battle.finished) return;
      const ground = battle.routes.map((r, i) => [r, i]).filter(([r]) => r && r.motion !== 'FLY');
      if (!ground.length) return;
      const [, idx] = ground[turn++ % ground.length];
      battle.spawnEnemy(K.term, { routeIndex: idx, mods: scaled() });
      battle.fx('crisisPulse', { kind: 'finalTerm' });
    }, { owner: KEY });
  }
}
