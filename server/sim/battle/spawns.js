import { hypot } from '../detmath.js';
import { stablePow, stableLog, stableLog2 } from '../budgetMath.js';
import { BUDGET } from '../../../shared/randomMode.js';
const RM_ASPD_CAP = 600;
// server/sim/battle/spawns.js — Battle methods: enemies: the spawn queue (the stage's own enemies: `inTotal`, counted in
// `total` up front — the HUD capsule's numerator/denominator, deploy.js killedInTotal / leakedInTotal), routes and the
// owner of a tile, spawnEnemy, and the enemies on the field — hidden ones, the shared boss pool sync, the field clamp
// and the list compaction.
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { MAX_ALIVE_ENEMIES, MOVE_SCALE, FIELD_EDGE_INSET } from '../constants.js';
import { Unit } from '../units.js';
import { compileRoute } from '../ai.js';
import { unitInfo } from '../snapshot.js';
import { normalizeRoute, normalizeEnemy } from '../simdata.js';
import { fin } from './util.js';
import { crisisEnemy } from '../crisis.js';

const FALLBACK_ENEMY = Object.freeze({
  type: 'enemy', id: 'enemy_unknown', key: 'enemy_unknown', name: '未知敌人', rank: 'NORMAL', maxHp: 2000, atk: 200, def: 100, res: 0,
  aspd: 100, bat: 2, rangeRadius: 0, moveSpeed: 1, massLevel: 1, lpr: 1, motion: 'WALK', applyWay: 'MELEE', dmgType: 'phys',
  immune: new Set(), tauntLevel: 0, blockCnt: 1, epResistance: 0, epDamageResistance: 0, hpRecoveryPerSec: 0, notCountInTotal: false,
  tags: [], abilities: [], skills: [], talent: {}, spine: 'unknown', avatar: 'unknown', raw: {},
});

export class BattleSpawns {
  _queueSpawn(s, precount) {
    if (Number(s.time) === Infinity) return; // "never" — not scheduled, not counted
    // 危机合约 第三梯队 (server/sim/crisis.js): held back until its time, then queued and counted
    if (s.crisisReserve === true && precount) { (this._cxReserve ||= []).push(s); return; }
    // 危机合约 第二号令: the second leader waits for its signal
    if (s.crisisLeader2 === true && precount) { (this._cxLeader2 ||= []).push(s); return; }
    // capped: a bogus count (Infinity, 1e9) would otherwise hang the constructor / exhaust memory
    let count = Math.min(MAX_ALIVE_ENEMIES, Math.max(1, Math.floor(fin(s.count ?? 1, 1)) || 1));
    const interval = Math.max(0, fin(s.interval, 0));
    const def = this.data.getEnemy(s.enemyKey);
    for (let i = 0; i < count; i++) {
      const p = {
        time: Math.max(0, fin(s.time, 0)) + i * interval, enemyKey: s.enemyKey, routeIndex: s.routeIndex ?? 0, route: s.route ?? null,
        mods: s.mods ?? null, sourcePlayerId: s.sourcePlayerId ?? null, bounty: s.bounty ?? null, tag: s.tag ?? null,
        ownerPlayerId: s.ownerPlayerId ?? null, pos: s.pos ?? null, seq: ++this._spawnSeq, countInTotal: s.countInTotal,
        immune: this.rm && Array.isArray(s.immunities) ? s.immunities : null,
        thief: s.thief === true,
        groupId: s.groupId ?? null,
        // 危机合约 领袖组 (server/sim/crisis.js): the leader's own pool
        leaderIdx: Number.isInteger(s.leaderIdx) ? s.leaderIdx : 0,
      };
      p.counted = p.countInTotal ?? (!(def && def.notCountInTotal) && p.tag !== 'boss' && p.tag !== 'part');
      // inTotal: the enemies THIS STAGE scheduled that count — the HUD capsule's own set (DESIGN §14 "顶栏胶囊"). A
      // runtime spawn (a split child, a summon, a part, a form change) is never in it, so the capsule's denominator stays
      // the stage's own enemies while `counted` keeps counting them all. What a 联防 field adds on top is about billing
      // only (`uniteRuntime` in spawnEnemy): it moves no counter.
      p.inTotal = !!p.counted;
      if (precount && p.inTotal) {
        this.total++;
        const owner = p.ownerPlayerId ?? this._ownerForTile(p.pos ?? this._routeFor(p.routeIndex, p.route)?.start);
        const pp = this._pp(owner);
        if (pp) pp.total++;
        p.precounted = true;
      }
      this._pending.push(p);
    }
  }


  _processSpawns() {
    const now = this.time + 1e-9;
    while (this._pending.length && this._pending[0].time <= now) { // loop-cap: pending spawn queue
      const p = this._pending.shift();
      this._safe(() => this.spawnEnemy(p.enemyKey, { ...p, _precounted: p.precounted, _scheduled: true }), 'spawnEnemy');
    }
  }

  _routeFor(idx, explicit = null) {
    if (explicit) return this.adaptRoute ? this.adaptRoute(normalizeRoute(explicit)) : normalizeRoute(explicit);
    return this.routes[idx] ?? this.routes[0] ?? this._defaultRoute();
  }

  _defaultRoute() {
    if (this._defRoute !== undefined) return this._defRoute;
    const starts = this.grid.specialTiles('start');
    const ends = this.grid.specialTiles('end');
    this._defRoute = starts.length && ends.length ? { motion: 'WALK', start: starts[0], end: ends[0], checkpoints: [] } : null;
    return this._defRoute;
  }

  _ownerForTile(tile) {
    if (!this.players.length) return null;
    if (this.players.length === 1 || !tile) return this.players[0].playerId;
    const c = Array.isArray(tile) ? tile[1] : tile.c;
    const half = c >= 11 ? 'R' : 'L';
    return (this.players.find((p) => p.half === half) ?? this.players[0]).playerId;
  }

  /**
   * Spawn an enemy now. opts: { routeIndex, route, pos:[r,c], mods:{hpMul,atkMul,defMul,resMul,speedMul}, tag,
   * sourcePlayerId, ownerPlayerId, bounty:{coins,ownerPlayerId}, countInTotal, inTotal }
   */
  spawnEnemy(enemyKey, opts = {}) {
    if (this.enemies.length >= MAX_ALIVE_ENEMIES && this.aliveEnemies().length >= MAX_ALIVE_ENEMIES) {
      this._handlerError('spawnEnemy', null, new Error(`more than ${MAX_ALIVE_ENEMIES} living enemies; spawn of ${enemyKey} refused`));
      return null;
    }
    // opts.def: an inline record (data/enemies.json shape, or an already normalised EnemyDef) for keys absent from data
    let def = null;
    if (opts.def && typeof opts.def === 'object') {
      try { def = opts.def.type === 'enemy' && opts.def.immune instanceof Set ? opts.def : normalizeEnemy(enemyKey, opts.def); } catch (e) { this._handlerError('spawnEnemy.def', null, e); }
    }
    if (!def) def = this.data.getEnemy(enemyKey);
    if (!def) { this.log(`unknown enemy ${enemyKey}`); def = { ...FALLBACK_ENEMY, id: enemyKey, key: enemyKey }; }
    // 随机模式 (娱乐模式): per-spawn extra immunities (R5 中场质检 泥岩巨像 的常驻免控霸体) — additive with the
    // record's own set, before the wave's stat overrides (which never touch immunities)
    if (this.rm && Array.isArray(opts.immune) && opts.immune.length) {
      def = { ...def, immune: new Set([...(def.immune || []), ...opts.immune.map((k) => String(k))]) };
    }
    const ov = this.enemyOverrides[def.key] ?? this.enemyOverrides[enemyKey];
    if (ov && ov.stats) {
      const st = ov.stats;
      def = { ...def,
        maxHp: Math.max(1, fin(st.maxHp ?? st.hp, def.maxHp)), atk: Math.max(0, fin(st.atk, def.atk)), def: Math.max(0, fin(st.def, def.def)),
        res: Math.max(0, fin(st.res, def.res)), moveSpeed: Math.max(0, fin(st.moveSpeed, def.moveSpeed)),
        bat: Math.max(0.1, fin(st.bat, def.bat)), aspd: fin(st.aspd, def.aspd) || def.aspd,
        rangeRadius: Math.max(0, fin(st.rangeRadius, def.rangeRadius)), massLevel: fin(st.massLevel, def.massLevel),
        lpr: fin(st.lpr, def.lpr), blockCnt: Math.max(1, fin(st.blockCnt, def.blockCnt)) };
    }
    const route = opts.route ? this._routeFor(0, opts.route) : this._routeFor(opts.routeIndex ?? 0);
    let start = (opts.pos && this.adaptRoute ? this.adaptRoute({ motion: 'FLY', start: opts.pos, end: null, checkpoints: [] }).start : opts.pos) ?? route?.start ?? [this.rect.r0, this.rect.c1];
    if (!Array.isArray(start) || !Number.isFinite(start[0]) || !Number.isFinite(start[1])) start = route?.start ?? [this.rect.r0, this.rect.c1];
    const R = this.rect; // spawn inside the field (same bounds as _clampPos)
    start = [Math.max(R.r0 - 0.5, Math.min(R.r1 + 0.5, start[0])), Math.max(R.c0 - 0.5, Math.min(R.c1 + 0.5, start[1]))];
    // multipliers: finite and ≥ 0 (hp > 0), anything else counts as 1
    const mm = (v, pos = false) => { const n = fin(v, 1); return n < 0 || (pos && n <= 0) ? 1 : n; };
    const m0 = opts.mods || {};
    const m = { hpMul: mm(m0.hpMul, true), atkMul: mm(m0.atkMul), defMul: mm(m0.defMul), resMul: mm(m0.resMul), speedMul: mm(m0.speedMul) };
    // 随机模式: enemy HP/ATK × on top of the wave's own mods (skill / bond amplifications stack on the amplified base);
    // move speed / attack speed / block / range untouched except the per-round effect knobs below.
    const rm = this.rm;
    if (rm) {
      m.hpMul *= rm.enemyHp;
      m.atkMul *= rm.enemyAtk;
      m.speedMul *= Math.max(0.05, rm.enemyMoveMul);
    }
    // 随机模式 (无限火力): 远程敌方单位严格剔除额外全局攻速（rm.enemyAspd / 回合效果），防前摇动画卡死。
    const eRanged = def && (def.applyWay === 'RANGED' || def.position === 'RANGED');
    const rmAspd = rm && !(eRanged && rm.rangedNoAspd) ? Math.min(RM_ASPD_CAP, Math.max(0, rm.enemyAspd)) : 0;
    // 随机模式 (无限火力) 敌人防御按玩家层数 L 计算（BUDGET.defBaseScale/defExtraAt799/defCapRatio）：
    //   最终防御 = 基础防御 × s + extraDef；s：L<100 为 0、100≤L<325 按 log(L) 从 0.5 过渡到 1、L≥325 为 1；
    //   extraDef：L<100 为 0、100≤L<799 为 1200×log(L/100)/log(7.99)、L≥799 为 1200×(1+log2(L/799))。
    //   精英和领袖再 ×0.6（原 defResMul 规则保留）；封顶 ≤ 上阵干员最终攻击中位数 × 0.4（出场时算一次）。
    let defAdd = 0;
    let hpCap = Infinity;
    const rank = def && def.rank;
    const isElite = rank === 'ELITE';
    const isBossUnit = opts.tag === 'boss';
    if (rm && rm.enemyClamp) {
      const ec = rm.enemyClamp;
      hpCap = isBossUnit ? (Number.isFinite(ec.globalHpCap) ? ec.globalHpCap : Infinity)
        : isElite ? (Number.isFinite(ec.eliteHpCap) ? ec.eliteHpCap : Infinity)
        : (Number.isFinite(ec.normalHpCap) ? ec.normalHpCap : Infinity);
    }
    // 无限火力 防御按 L：预算 flags 里带 L（阶段系统同口径）；非预算场（boss 护卫等）用 rm.budget.L ?? 0
    const rmDefL = rm && rm.budget ? (Number(rm.budget.L) || 0) : 0;
    if (rm && !isBossUnit) {
      const b = this.rm && this.rm.budget ? BUDGET : null;
      const s = rmDefL < 100 ? 0 : rmDefL < 325 ? 0.5 + 0.5 * (stableLog(rmDefL) - stableLog(100)) / (stableLog(325) - stableLog(100)) : 1;
      let extraDef = 0;
      if (rmDefL >= 100 && rmDefL < 799) extraDef = (b ? b.defExtraAt799 : 1200) * stableLog(rmDefL / 100) / stableLog(7.99);
      else if (rmDefL >= 799) extraDef = (b ? b.defExtraAt799 : 1200) * (1 + stableLog2(rmDefL / 799));
      let finalDef = def.def * (m.defMul ?? 1) * s + extraDef;
      // 精英/领袖 ×0.6 由 waves.js defResMul 的 defMul 承载（原规则保留），此处不再重复乘
      // 封顶：当前上阵干员最终攻击中位数 × 0.4
      const atks = [];
      for (const u of this.allyUnits) {
        if (!u || u.kind !== 'op' || !u.alive || !u.deployed) continue;
        if (Number.isFinite(u.s.atk)) atks.push(u.s.atk);
      }
      let defCap = Infinity;
      if (atks.length) {
        atks.sort((x, y) => x - y);
        const medAtk = atks[Math.floor(atks.length / 2)];
        defCap = medAtk * (b ? b.defCapRatio : 0.4);
        if (finalDef > defCap) finalDef = defCap;
      }
      this._rmLastDefCalc = { L: rmDefL, s: Math.round(s * 1000) / 1000, extraDef: Math.round(extraDef), defCap: Number.isFinite(defCap) ? Math.round(defCap) : null, finalDef: Math.round(finalDef) };
      defAdd = finalDef - def.def * (m.defMul ?? 1); // 保留 defMul 乘算路径：以加差实现
    }
    // 无限火力 输出预算：每组的第一个敌人出场时计算一次 m（maxHp × m），后续组员复用；组出场日志。
    // 阶段 0（L<100）：m=1（原版数值，不开预算）。m 的应用在 route 设置之后（t_walk 需要路线）。
    const rmBudgetGroup = rm && rm.budget && opts.groupId != null && (rm.budget.stage ?? 0) >= 1 ? String(opts.groupId) : null;
    const budgetHpMul = (m.hpMul ?? 1);
    const clampedHp = Number.isFinite(hpCap) ? Math.max(1, Math.min(def.maxHp * budgetHpMul, hpCap)) : def.maxHp * budgetHpMul;
    // 无限火力 移速上限：敌人最终移速（含所有加成）≤ 原始移速 ×1.5，且每秒移动 ≤ 1.2 格（MOVE_SCALE 0.5 → moveSpeed ≤ 2.4）
    let moveSpeed = def.moveSpeed * (m.speedMul ?? 1);
    if (rm) {
      const raw = Number.isFinite(def.moveSpeed) && def.moveSpeed > 0 ? def.moveSpeed : 1;
      moveSpeed = Math.min(moveSpeed, raw * 1.5, 2.4);
      if (this._rmMaxTilesPerSec != null) this._rmMaxTilesPerSec = Math.max(this._rmMaxTilesPerSec, moveSpeed * MOVE_SCALE);
    }
    const e = new Unit({
      id: ++this._idSeq, side: 'enemy', kind: 'enemy', def, defId: def.key ?? enemyKey, name: def.name,
      x: start[1], y: start[0], motion: def.motion,
      base: {
        maxHp: clampedHp, atk: def.atk * (m.atkMul ?? 1), def: def.def * (m.defMul ?? 1) + defAdd, res: def.res * (m.resMul ?? 1),
        aspd: def.aspd + rmAspd, bat: def.bat, blockCnt: 0, moveSpeed, spRecovery: 0,
        tauntLevel: def.tauntLevel, massLevel: def.massLevel, hpRecoveryPerSec: def.hpRecoveryPerSec, rangeRadius: def.rangeRadius,
      },
    });
    // 危机合约: the enemy stat tags and the stage marks (server/sim/crisis.js)
    if (this.cx) crisisEnemy(this, e, opts);
    // 无限火力 预算：预算类别（封顶/护盾判定用：mob 杂兵 / leader 常驻领袖 / elite 精英 / boss 终局 Boss）
    e._budgetClass = isBossUnit ? 'boss' : opts.leader === true ? 'leader' : isElite ? 'elite' : 'mob';
    // 无限火力 层数护盾：仅阶段 3（精英 10 / 领袖 15 / Boss 30）；杂兵无
    if (rm && rm.budget && rm.budget.shield) {
      const sh = rm.budget.shield;
      const open = (rm.budget.stage ?? 0) >= 3;
      e._shieldLayers = !open ? 0 : e._budgetClass === 'boss' ? sh.bossLayers : e._budgetClass === 'leader' ? sh.leaderLayers : e._budgetClass === 'elite' ? sh.eliteLayers : 0;
      if (!(e._shieldLayers > 0)) e._shieldLayers = 0;
      if (e._budgetClass === 'boss') e._bossShieldTier = 0;
    }
    e.alive = true;
    e.deployed = true;
    e.blockWeight = def.blockCnt ?? 1;
    e.hitArea = def.hitArea ?? null;   // 巨型单位 hit rectangle (body.js); null = a point
    e.lpr = def.lpr;
    e.mods = opts.mods ?? null;
    // 测试模式木桩：时间到也不算漏怪（同 心烛 的 mem.noLeak）
    if (e.mods?.testDummy === true) e.mem.noLeak = true;
    e.tag = opts.tag ?? null;
    // 随机模式 偷干员的怪：被击败时标记（Match 结算据此归还被偷的干员；未被击败则永久移除）
    e.isThief = opts.thief === true;
    if (e.isThief) this._rmThiefSpawned = true;
    e.bounty = opts.bounty ?? null;
    e.sourcePlayerId = opts.sourcePlayerId ?? null;
    e.ownerId = opts.ownerPlayerId ?? this._ownerForTile(start);
    e.spawnX = e.x; e.spawnY = e.y;
    e.spawnSeq = ++this._spawnSeq;
    e.deploySeq = ++this._deploySeq;
    e.deployedAt = this.time;
    e._spawnTime = this.time;
    if (this.rm && this.rm.budget && this._rmFirstSpawnAt == null) this._rmFirstSpawnAt = this.time;
    e.atkCd = 0;
    e.pauseUntil = -Infinity;      // content holds (暴鸰's drop)
    e.atkStandUntil = -Infinity;   // standing for its attack clip (ai.js attackStand)
    e.unbalanceUntil = -Infinity;  // 失衡 (UNBALANCE) after a push / pull (battle/displacement.js _unbalance, ai.js)
    e.atkStandCutAt = -Infinity;   // display metadata: when its stand was last cut or ignored (snapshot standCut)
    e.swing = false;               // a normal attack swung, its damage frame not reached yet (ai.js enemyAttack)
    // every enemy profile starts with the same fields (stable object shapes keep the hot loop's property reads fast);
    // `dmgType` null = the data's (content may arm a data-unarmed enemy: ai.js enemyAttack); `blockFree` = its 索敌不受阻挡
    // 影响 (content: 自制投石机 — targeting.js canTargetAlly / sortAllyTargets, ai.js attackTargets)
    e.profile = { noAttack: def.dmgType === 'none', maxTargets: 1, atkScale: 1, dmgType: null, blockFree: false };
    e.route = { legs: route ? compileRoute(route, this.rect) : [], legIdx: 0, pts: null, ptIdx: 0, suffix: null, version: -1, waitLeft: null };
    if (!e.route.legs.length) {
      const end = this.grid.specialTiles('end')[0];
      if (end) e.route.legs.push({ t: 'move', r: end[0], c: end[1], final: true });
    }
    // 无限火力 输出预算：route 就绪后算组 m（t_walk = 路线长 ÷ 实际移速），改写 maxHp/hp。
    if (rmBudgetGroup) {
      const gid = rmBudgetGroup;
      const classKind = (isBossUnit || opts.leader === true || isElite) ? 'elite' : 'mob';
      if (this._rmGroupM[gid] == null) {
        const sumBase = this._rmGroupBaseHp[gid] || (def.maxHp * (m.hpMul ?? 1));
        // t_walk：出场点到终点（含 WAIT 腿的等待时间折算）的移动时长——只算 move 腿的折线长 ÷ 实际移速
        let pathLen = 0;
        {
          let px = e.x, py = e.y;
          for (const leg of e.route.legs) {
            if (leg.t === 'move') { pathLen += hypot(leg.c - px, leg.r - py); px = leg.c; py = leg.r; }
          }
        }
        const speedTiles = e.s.moveSpeed * MOVE_SCALE;
        const tWalk = speedTiles > 0 ? pathLen / speedTiles : null;
        const res = this._rmComputeGroupM(classKind, sumBase, tWalk);
        this._rmGroupM[gid] = res;
        // 组出场日志（JSON 行，Match finish 时输出）——含防御按 L 计算的 s/extraDef/封顶/最终中位防御
        const dc = this._rmLastDefCalc || {};
        if (this._rmGroupLogs) this._rmGroupLogs.push({ t: 'groupSpawn', r: this.round || 1, gid, classKind, L: rm.budget.L ?? null, stage: rm.budget.stage ?? 0, kStage: rm.budget.kStage ?? null, defS: dc.s ?? null, extraDef: dc.extraDef ?? null, defCap: dc.defCap ?? null, finalMedDef: Math.round(this._rmMedianEnemyDef()), dpsEst: Math.round(res.dpsRaw ?? res.dpsEff), dpsUsed: Math.round(res.dpsEff), dpsSrc: this._rmDpsEstSrc || null, tWalk: tWalk != null ? Math.round(tWalk * 100) / 100 : null, B: Math.round(res.B0), Bcapped: Math.round(res.B), m: Math.round(res.m * 1000) / 1000, mCapHit: !!res.mCapHit, walkCapHit: !!res.walkCapHit });
      }
      const budgetM = this._rmGroupM[gid].m || 1;
      if (budgetM > 1) {
        const newHp = Number.isFinite(hpCap) ? Math.max(1, Math.min(e.base.maxHp * budgetM, hpCap)) : e.base.maxHp * budgetM;
        e.base.maxHp = newHp;
        e.rmM = budgetM;
        e.markDirty();
      }
    }
    e.counted = opts.countInTotal ?? (!def.notCountInTotal && e.tag !== 'boss' && e.tag !== 'part');
    // 联防 (player report, 2026-10-16): on a 联防 field only the enemies the escaped wave SENT IN are billable. An enemy
    // that appears while the field runs — a split child (磨砻's 木制瑞印, 沉沙's 断刃), a summon, a 变身 copy, a boss
    // phantom — never crossed the leaker's own goal, so it must raise neither the HUD's ×N nor the LP the round settles
    // (unite.js uniteSurvivors / spec.js uniteLeft filter exactly this flag). It is a real enemy of the fight like any
    // other: `counted` (kills, 破坏完美作战) reads as on every field. `_scheduled` is the stage's own queue above, the
    // wave itself.
    if (this.kind === 'unite' && !opts._scheduled) e.uniteRuntime = true;
    // inTotal (the HUD capsule's own counter, DESIGN §14): only an enemy the stage scheduled (`_queueSpawn`, which
    // pre-counts it) — or, for future content, an explicit `opts.inTotal: true` — and that counts. Everything spawned
    // while the battle runs (a split child, a summon — bosses included —, a part, a 变身 copy) stays out of the capsule's
    // numerator and denominator, while `counted` (LP, 破坏完美作战, `killed`) keeps counting it as before (`uniteRuntime`
    // above is a billing flag only: it moves no counter).
    e.inTotal = opts.inTotal === true && e.counted;
    if (e.inTotal && !opts._precounted) {
      this.total++;
      const pp = this._pp(e.ownerId);
      if (pp) pp.total++;
    }
    if (e.tag === 'boss') {
      e.isBoss = true;
      // 危机合约 领袖组: a pool per leader (a SharedMultiPool / LocalMultiPool part)
      if (this.sharedBoss) { e.bossPool = typeof this.sharedBoss.part === 'function' ? this.sharedBoss.part(opts.leaderIdx ?? 0) : this.sharedBoss; this._syncBossHp(e); }
    }
    e.hp = e.bossPool ? e.hp : e.s.maxHp;
    this.units.push(e);
    this.enemies.push(e);
    this._ev(['spawn', unitInfo(e)]);
    if (this._hooks.deploy) this.emit('deploy', { unit: e, initial: false });
    if (this._hooks.enemySpawn) this.emit('enemySpawn', { enemy: e });
    return e;
  }


  // =============================================================================================================
  // enemies on the field: hidden, boss pool, clamp, compaction

  _setHidden(e, on) {
    if (e.hidden === on) return;
    e.hidden = on;
    if (on) this._unblock(e);
    this.fx(on ? 'disappear' : 'appear', { x: e.x, y: e.y, id: e.id });
  }

  _syncBossHp(e) {
    const pool = e.bossPool;
    if (!pool) return;
    if (Number.isFinite(pool.maxHp) && pool.maxHp > 0 && e.base.maxHp !== pool.maxHp) { e.base.maxHp = pool.maxHp; e.markDirty(); }
    // a broken pool (NaN hp) must not leak NaN into the unit: show it full until the pool is sane again
    const ratio = pool.maxHp > 0 ? (Number.isFinite(pool.hp) ? Math.max(0, pool.hp) / pool.maxHp : 1) : 0;
    e.hp = e.s.maxHp * Math.min(1, ratio);
  }

  _bossSync() {
    if (!this.sharedBoss) return;
    for (const e of this.enemies) if (e.alive && e.bossPool) {
      this._syncBossHp(e);
      // 无限火力 层数护盾：Boss 血量每降 25% 补 60 层（75%/50%/25% 阈值各一次）
      if (this.rm && this.rm.budget && this.rm.budget.shield && e._shieldLayers != null) {
        const sh = this.rm.budget.shield;
        const pct = this.sharedBoss.maxHp > 0 ? this.sharedBoss.hp / this.sharedBoss.maxHp : 1;
        const tier = pct > 0.75 ? 0 : pct > 0.5 ? 1 : pct > 0.25 ? 2 : 3;
        if (tier > (e._bossShieldTier || 0)) {
          e._bossShieldTier = tier;
          e._shieldLayers += (sh.bossRefillLayers ?? 60);
          if (this._rmShieldStats) this._rmShieldStats.refilled = (this._rmShieldStats.refilled || 0) + 1;
        }
      }
      if (e.bossPool.hp <= 0) this.kill(e, null);
    }
  }

  _clampPos(e) {
    const R = this.rect, m = 0.5 - FIELD_EDGE_INSET; // inside the edge: on the edge tile, never halfway (body.js)
    if (e.x < R.c0 - m) e.x = R.c0 - m;
    if (e.x > R.c1 + m) e.x = R.c1 + m;
    if (e.y < R.r0 - m) e.y = R.r0 - m;
    if (e.y > R.r1 + m) e.y = R.r1 + m;
  }

  _compactEnemies() {
    if (!this._enemiesDirty) return;
    this.enemies = this.enemies.filter((e) => e.alive);
    this._enemiesDirty = false;
  }
}
