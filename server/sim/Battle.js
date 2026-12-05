import { BUDGET } from '../../shared/randomMode.js';
import { hypot } from './detmath.js';
// server/sim/Battle.js — one field simulation (normal / unite / boss / hidden). Public API: DESIGN §5.1.
//
//   const b = new Battle({ seed, kind, modeId, round, stage|stageId, rect, timeLimit, players, spawns, routes,
//                          sharedBoss, flags, fieldId?, data?, content?, recordEvents?, logger? })
//   b.step(); b.finished; b.forceEnd(reason); b.time; b.result(); b.snapshot(); b.drainEvents(); b.on/off(...)
//
// Construction creates every ally unit (undeployed) and installs content (kits + domain modules). The first
// step() (or an explicit start()) deploys everything (operators by column from the left, top to bottom within a
// column — mirrored for the right boss side —, then the summon pieces the same way — except a piece content flags
// `deferDeploy`, which waits on its tile; the players of a shared field side by side), fires `deploy` (initial) for
// each unit, forces out the operators that enter already knocked out (`carryState.down`, 联防: constants.js
// FORCED_EXIT — down on their tile, redeploy timer running) and then fires `battleStart`.
// An operator that left the field — knocked out, or forced out by its own effects (史尔特尔's 余烬 …, GitHub #60) — lies
// on its `body` tile — where it fell, or its own home when it fell on another board piece's home — and redeploys there;
// no ally deploys or moves onto that tile meanwhile (PRTS 卫戍协议/帮助 §作战阶段 单位部署; `isDown`, `_layBody`, `downOn`,
// `restTile`, `isReservedTile`; docs/SIM.md §1).
// Tick order: scheduled callbacks → spawns → DP → buffs → enemies (attack, move, block) → enemy index →
//   allies (skill tick, attack) → projectiles → redeploys → boss sync → `tick` hook → release hooks of removed units →
//   time += TICK → end checks. A forceEnd() requested mid-step ends the step after the current phase (docs/SIM.md §1.4).
// Board → field coordinates: units are given in board coordinates (rows 9–12, cols 2–10). Normal/unite:
//   (row, col + colOffset). Boss/hidden: row − 7 when row ≥ 7 (board rows → boss rows 2–5); side 'R' mirrors
//   the column (col → 20 − col) and mirrors the direction (RIGHT ↔ LEFT, UP / DOWN kept). Every ally has a direction
//   `dir` (UP|RIGHT|DOWN|LEFT, default RIGHT — PlayerBattleInput unit `dir`, sim/dir.js) that rotates its range grid.
//   `abs: true` on a unit (or player `coords: 'field'`) = field tiles (and field directions).
// Robustness: every content callback and every step phase is wrapped; errors are logged once per key and the
// battle continues. After MAX_INTERNAL_ERRORS the battle force-ends as a timeout.
//
// Code layout: this file keeps the constructor (fields, players, spawn queue, content install); the methods live in
// server/sim/battle/, one module per concern, and are installed on Battle.prototype below in a fixed order, with the
// descriptors of class methods (non-enumerable; `this` is the battle, subclasses and `super` calls work as before):
//   players.js       board → field tiles / directions, ally creation, kit / profile / skill setup
//   lifecycle.js     start (the battle-start deployment), step (the tick order above), end checks, BattleResult
//   hooks.js         hook bus (on / off / emit), timers (after / every), content-callback isolation and errors
//   spawns.js        spawn queue, routes, spawnEnemy; hidden enemies, boss pool sync, field clamp, list compaction
//   deploy.js        deploy, kill, retreat, removal bookkeeping, redeploys, leaks
//   blocking.js      contact blocking, block release, the 隐匿 switch-off after a block
//   status.js        buffs, catalogue statuses (抵抗, 寒冷 → 冻结, 诱导, 恐惧 …), "同名效果取最高", the buff tick
//   combat.js        damage / heal / HP loss (the attack.js pipeline), projectiles, forced attacks
//   queries.js       enemy tile index, unit queries (tiles, grid, radius, selectability), players, range rebuilds
//   summons.js       tokens (summons), devices, stage devices
//   tiles.js         obstacles, relocation / 【移动】, knocked-out bodies, reserved tiles, tactical points, ground paths
//   displacement.js  push / pull / displace (受力等级 = force − weight); pushTiles
//   economy.js       DP, IN_BATTLE bond layers, bounty coins
//   events.js        client events, snapshot, field meta, fx, the sim log
//   util.js          fin / clone

import { TICK, ROWS, COLS, DP_DEFAULTS, MAX_HOOK_DEPTH, AUTO_OP_COOLDOWN } from './constants.js';
import { GEO, stageGeo } from '../../shared/constants.js';
import { createRng } from './rng.js';
import { Grid } from './grid.js';
import { ProjectileSystem } from './projectiles.js';
import { remainingDistance } from './ai.js';
import { toDataSource, normalizeRoute, normalizeStage, stageRouteAdapter } from './simdata.js';
import { installContent } from './content/index.js';
import { crisisOf, crisisAllies, installCrisis } from './crisis.js';
import { BattlePlayers } from './battle/players.js';
import { BattleLifecycle } from './battle/lifecycle.js';
import { BattleHooks } from './battle/hooks.js';
import { BattleSpawns } from './battle/spawns.js';
import { BattleDeploy } from './battle/deploy.js';
import { BattleBlocking } from './battle/blocking.js';
import { BattleStatus } from './battle/status.js';
import { BattleCombat } from './battle/combat.js?uncapped=20261024';
import { BattleQueries } from './battle/queries.js';
import { BattleSummons } from './battle/summons.js';
import { BattleTiles } from './battle/tiles.js';
import { BattleDisplacement } from './battle/displacement.js';
import { BattleEconomy } from './battle/economy.js';
import { BattleEvents } from './battle/events.js';

export { pushTiles } from './battle/displacement.js';


export class Battle {
  constructor(opts = {}) {
    this.opts = opts;
    this.seed = (Number(opts.seed) >>> 0) || 1;
    this.rng = createRng(this.seed);
    this.kind = opts.kind ?? 'normal';
    this.modeId = opts.modeId ?? null;
    this.round = opts.round ?? 0;
    this.fieldId = opts.fieldId ?? null;
    this.logger = opts.logger ?? console;
    this.recordEvents = opts.recordEvents !== false;
    /** When false the battle only ends by time limit / boss pool / forceEnd (tests, sandboxes). */
    this.autoFinish = opts.autoFinish !== false;
    this.data = toDataSource(opts.data);
    let stage = opts.stage ?? (opts.stageId ? this.data.getStage(opts.stageId) : null);
    if (stage && !stage._norm) stage = normalizeStage(stage.id ?? opts.stageId, stage);
    this.stage = stage || { id: 'empty', rows: [], devices: [] };
    this.stageId = this.stage.id ?? opts.stageId ?? null;
    /** The stage's board geometry (shared/constants.js stageGeo: GEO, or a hand-made stage's taller board). */
    this.geo = stageGeo(this.stage);
    const defRect = () => ({ normal: this.geo.NORMAL_RECT, unite: this.geo.UNITE_RECT, boss: this.geo.BOSS_RECT, hidden: this.geo.BOSS_RECT })[this.kind] ?? this.geo.NORMAL_RECT;
    this.rect = { ...(opts.rect ?? defRect()) };
    { // a malformed rect (non-integers, inverted, off the stage) falls back to the kind's default field
      const R = this.rect;
      const ok = [R.r0, R.r1, R.c0, R.c1].every(Number.isInteger) && R.r0 >= 0 && R.c0 >= 0 && R.r1 < ROWS && R.c1 < COLS && R.r0 <= R.r1 && R.c0 <= R.c1;
      if (!ok) this.rect = { ...defRect() };
    }
    this.grid = new Grid(this.stage, this.rect);
    const bossLike = this.kind === 'boss' || this.kind === 'hidden';
    // A bad limit (0, negative, NaN — e.g. a missing config row) must not turn a normal round into an endless one:
    // non-boss kinds fall back to 60 s; only boss/hidden (or an explicit Infinity) run without a limit.
    const tl = Number(opts.timeLimit);
    this.timeLimit = opts.timeLimit == null || !(tl > 0) ? (bossLike ? Infinity : 60) : tl;
    // startOpCooldown: the operation cooldown of the battle-start deployment (skills.js AUTO_OP_COOLDOWN)
    this.flags = { layerGainsEnabled: this.kind === 'normal', ...DP_DEFAULTS, startOpCooldown: AUTO_OP_COOLDOWN, ...(opts.flags || {}) };
    // 随机模式 (娱乐模式, shared/randomMode.js): stat multipliers travel in the spec flags so the server build and
    // every client build of the same spec apply them identically (deterministic); rmStat / rmEnemy extra per-round
    // effect knobs (hp/atk ×, aspd +, moveSpeed ×) may be absent — they default to no-ops.
    this.rm = null;
    if (this.flags.randomMode === true) {
      const rm = this.flags.randomModeConfig || {};
      const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
      this.rm = {
        allyHp: num(rm.allyHp, 1), allyAtk: num(rm.allyAtk, 1), allyHeal: num(rm.allyHeal, 1),
        enemyHp: num(rm.enemyHp, 1), enemyAtk: num(rm.enemyAtk, 1),
        statHp: num(rm.statHp, 1), statAtk: num(rm.statAtk, 1),
        allyAspd: Number.isFinite(rm.allyAspd) ? rm.allyAspd : 0,
        enemyAspd: Number.isFinite(rm.enemyAspd) ? rm.enemyAspd : 0,
        enemyMoveMul: num(rm.enemyMoveMul, 1),
        // 随机模式 分支回合: 干员 3 倍白值含防御；回转（技力恢复 ×，原生技能轴；再部署×）；低阶逆袭（攻速/技力回复）
        allyDef: num(rm.allyDef, 1),
        spCostMul: Number.isFinite(rm.spCostMul) && rm.spCostMul > 0 ? rm.spCostMul : 1,
        autoCharge: rm.autoCharge === true,
        spRecoveryMul: num(rm.spRecoveryMul, 1),
        redeployMul: Number.isFinite(rm.redeployMul) && rm.redeployMul > 0 ? rm.redeployMul : 1,
        // 手动技能自动操作冷却 ×opCdMul（下限 opCdFloor 秒；skills.js / startOpCooldown 共用）
        opCdMul: Number.isFinite(rm.opCdMul) && rm.opCdMul > 0 ? rm.opCdMul : 1,
        opCdFloor: Number.isFinite(rm.opCdFloor) && rm.opCdFloor >= 0 ? rm.opCdFloor : 0,
        lowTierAspd: Number.isFinite(rm.lowTierAspd) ? Math.max(0, rm.lowTierAspd) : 0,
        lowTierSpMul: num(rm.lowTierSpMul, 1),
        lowTierMax: Number.isInteger(rm.lowTierMax) ? rm.lowTierMax : 3,
        // 远程单位严格剔除额外全局攻速（防前摇动画卡死）
        rangedNoAspd: rm.rangedNoAspd === true,
        // 敌方数值终局约束（spawnEnemy 的 Clamp 与前期基础防御）
        enemyClamp: rm.enemyClamp && typeof rm.enemyClamp === 'object' ? rm.enemyClamp : null,
        // 盟约高频叠层参数（bonds/core.js 的随机模式读者；缺失 = 关闭）
        rmBonds: rm.rmBonds && typeof rm.rmBonds === 'object' ? rm.rmBonds : null,
        // 无限火力 里程碑 / 开局保障参数（缺失 = 关闭）
        rmMilestones: rm.rmMilestones && typeof rm.rmMilestones === 'object' ? rm.rmMilestones : null,
        rmOpening: rm.rmOpening && typeof rm.rmOpening === 'object' ? rm.rmOpening : null,
        // 回合效果「同归于尽·狂飙自爆」：{ round }（敌人被击倒自爆，10000×r 真伤，半径 1.5；领袖/部件除外）
        enemyBomb: rm.enemyBomb && typeof rm.enemyBomb === 'object' ? rm.enemyBomb : null,
        // 剩余金币转攻击力：uid → 累积 ATK（_makeAlly 应用到对应干员）
        goldAtk: rm.goldAtk && typeof rm.goldAtk === 'object' ? rm.goldAtk : null,
        // 输出预算 + 单击封顶 + 复活保底 + 层数护盾（shared/randomMode.js BUDGET；Match._rmSpecFlags 传入；纯数据）
        budget: rm.budget && typeof rm.budget === 'object' ? rm.budget : null,
      };
      // 规范化 budget 字段（flags 可能经 JSON 序列化：函数不可传，T/cap 以数组到达 → 转函数）
      if (this.rm.budget) {
        const b = this.rm.budget;
        const tOf = (v, fb) => {
          if (typeof v === 'function') return v;
          if (Array.isArray(v) && v.length) return (r) => v[Math.min(v.length - 1, Math.max(0, r - 1))];
          return fb;
        };
        b.tMob = tOf(b.tMob, BUDGET.T.mob);
        b.tElite = tOf(b.tElite, BUDGET.T.elite);
        const capOf = (v, fb) => {
          if (typeof v === 'function') return v;
          if (Array.isArray(v) && v.length) return (r) => v[r <= (v.length - 1) ? Math.max(0, r - 1) : v.length - 1];
          if (Number.isFinite(v)) return () => v;
          return fb;
        };
        b.hitCapElite = capOf(b.hitCapElite, BUDGET.hitCap.elite);
        if (!Number.isFinite(b.hitCapBoss)) b.hitCapBoss = BUDGET.hitCap.boss;
      }
    }
    // 危机合约 (server/sim/crisis.js): the contract's battle tags travel in the spec flags like the 随机模式 knobs above
    this.cx = crisisOf(this.flags);
    const soc = Number(this.flags.startOpCooldown);
    this.flags.startOpCooldown = this.flags.startOpCooldown != null && Number.isFinite(soc) && soc >= 0 ? soc : AUTO_OP_COOLDOWN;
    // 随机模式 无限火力: the AUTO operation cooldown of a MANUAL skill's automatic cast scales with spCostMul too
    // (skills.js _opCooling reads the same factor at every later automatic operation)
    if (this.rm && this.rm.spCostMul !== 1) this.flags.startOpCooldown = Math.max(0, this.flags.startOpCooldown * this.rm.spCostMul);
    // 随机模式 (无限火力) firepower.opCdMul: 手动技能的自动操作冷却 ×0.5，下限 opCdFloor（2 s）——开局部署冷却同规则
    if (this.rm && Number.isFinite(this.rm.opCdMul) && this.rm.opCdMul > 0 && this.rm.opCdMul !== 1) {
      this.flags.startOpCooldown = Math.max(this.rm.opCdFloor || 0, this.flags.startOpCooldown * this.rm.opCdMul);
    }
    // DP knobs may arrive as undefined/null/strings (e.g. a template without `dp`): never let them poison DP with NaN.
    for (const k of ['dpInit', 'dpPerSec', 'dpMax']) {
      const v = Number(this.flags[k]);
      this.flags[k] = this.flags[k] != null && Number.isFinite(v) && v >= 0 ? v : DP_DEFAULTS[k];
    }
    this.sharedBoss = opts.sharedBoss ?? null;
    // a hand-made stage moves the shared waves' routes onto its own board (simdata.js stageRouteAdapter)
    this.adaptRoute = stageRouteAdapter(this.stage, (r, c) => this.grid.groundPassable(r, c));
    this.routes = (opts.routes ?? []).map((r) => this.adaptRoute(normalizeRoute(r)));
    /** Per-template enemy overrides `{ [enemyKey]: { stats: {…partial} } }` (waves.json `overrides`). */
    this.enemyOverrides = opts.enemyOverrides ?? {};
    this.dt = TICK;
    this.time = 0;
    this.tickCount = 0;
    this.finished = false;
    this.reason = null;
    this.started = false;
    this._startDeploying = false;
    /** @type {import('./units.js').Unit[]} every unit ever created */
    this.units = [];
    /** @type {import('./units.js').Unit[]} alive enemies (compacted each tick) */
    this.enemies = [];
    /** @type {import('./units.js').Unit[]} every ally unit (ops, tokens, devices; dead included) */
    this.allyUnits = [];
    this._hooks = Object.create(null);
    this._emitDepth = 0;
    this._frameName = new Array(MAX_HOOK_DEPTH).fill(null);   // open hook/callback frames (diagnostics, _chain)
    this._frameOwner = new Array(MAX_HOOK_DEPTH).fill(null);
    this._frameCtx = new Array(MAX_HOOK_DEPTH).fill(null);
    this._toRelease = [];   // permanently removed units whose hooks / periodic timers are dropped at step end
    this._sched = [];
    this._evq = [];
    this.projectiles = new ProjectileSystem(this);
    this._occ = new Array(ROWS * COLS).fill(null);
    this._eb = new Array(ROWS * COLS);   // range buckets (colliders: queries.js _buildEnemyIndex)
    for (let i = 0; i < this._eb.length; i++) this._eb[i] = [];
    this._ebUsed = [];
    this._et = new Array(ROWS * COLS);   // tile buckets (格子判定: the position's tile, a huge enemy's rectangle tiles)
    for (let i = 0; i < this._et.length; i++) this._et[i] = [];
    this._etUsed = [];
    this._idSeq = 0;
    this._attackSeq = 0;   // DamageInfo.attackId of normal attacks (one id per attack, all its damage instances)
    this._deploySeq = 0;
    this._spawnSeq = 0;
    this._enemiesDirty = false;
    this.killed = 0;
    this.total = 0;
    this.leakedCount = 0;
    // The HUD capsule's own counters (DESIGN §14, PR #157 semantics): only the enemies the field itself scheduled
    // (`inTotal`, spawns.js `_queueSpawn` — `total` is their denominator) count here. `killed` / `leakedCount` above keep
    // the official LP / 完美作战 reading: every `counted` enemy, runtime splits and summons included.
    this.killedInTotal = 0;
    this.leakedInTotal = 0;
    this.errors = [];
    this.errorCount = 0;
    this._errKeys = new Set();
    this._result = null;
    this._skills = { onDamaged: (u) => { if (u.skill) u.skill.onDamaged(); } };
    this.remainingDistance = (e) => remainingDistance(this, e);

    // 随机模式 回合效果「同归于尽·狂飙自爆」(rm.enemyBomb)：敌人被击倒时原地自爆——半径 1.5 内我方干员受
    // 10000×回合数真实伤害（无视闪避/防御；领袖 boss / 部件 part 不自爆）。平衡护栏：①每干员 2 s 内只吃一次
    // 自爆（连环炸会秒杀全队）；②未被阻挡的敌人（被远程/技能击杀）不自爆——只有冲到脸上被拦下击杀的才炸
    //（自爆兵语义：拦它才炸，远程点掉不炸——保留威胁而不惩罚正常清怪）。
    if (this.rm && this.rm.enemyBomb) {
      const bombRound = Number(this.rm.enemyBomb.round) || 1;
      const lastHit = new Map(); // unit.id → battle.time
      this.on('kill', ({ victim }) => {
        if (!victim || victim.side !== 'enemy') return;
        if (victim.tag === 'boss' || victim.tag === 'part' || victim.isBoss) return;
        if (!victim.blockedBy) return; // 未被阻挡（远程/技能击杀）：不自爆
        const amount = 10000 * bombRound;
        if (!(amount > 0)) return;
        this.fx('explode', { x: victim.x, y: victim.y, r: 1.5, kind: 'rmBomb' });
        for (const u of [...this.allyUnits]) {
          if (!u || !u.alive || !u.deployed || u.kind !== 'op') continue;
          if (hypot(u.x - victim.x, u.y - victim.y) > 1.5) continue;
          if ((lastHit.get(u.id) ?? -Infinity) > this.time - 2) continue; // 限频：2 s 一次
          lastHit.set(u.id, this.time);
          this.dealDamage(null, u, { amount, type: 'true', canDodge: false, isSplash: true, tags: ['bond:rm:bomb'] });
        }
      }, { priority: -200, owner: 'match' });
    }

    // ---- players
    this.players = [];
    this._perPlayer = Object.create(null);
    for (const p of opts.players ?? []) if (p && typeof p === 'object') this._addPlayer(p);
    if (this.cx) this._safe(() => crisisAllies(this), 'crisis.allies');

    // ---- spawns
    this._pending = [];
    for (const s of opts.spawns ?? []) if (s && typeof s === 'object') this._safe(() => this._queueSpawn(s, true), 'queueSpawn');
    this._pending.sort((a, b) => a.time - b.time || a.seq - b.seq);

    // =============================================================================================================
    // 无限火力 输出预算 + 单击封顶（rm.budget；server/match/budget.js 计算、Match._rmSpecFlags 传入）
    if (this.rm && this.rm.budget) {
      const B = this.rm.budget;
      /** 每 2s 伤害窗口（[t, dmg]），只记玩家侧对敌人实际扣血 */
      this._rmBudgetWin = { t: 0, dmg: 0, wins: [] };
      /** 平均每次命中伤害采样（走路封顶的护盾折算用） */
      this._rmHitSum = 0;
      this._rmHitSamples = 0;
      /** 击杀叠层补偿统计 */
      this._rmBudgetStats = { capped: 0, cappedDmg: 0, fromDealDamage: 0, fromLoseHp: 0 };
      /** 组预算缓存：groupId → m（倍率）；每组的 baseHp 总和 */
      this._rmGroupM = Object.create(null);
      this._rmGroupBaseHp = Object.create(null);
      this._rmGroupApplied = Object.create(null);
      this._rmGroupCountApplied = Object.create(null);
      this._rmGroupSpawnIdx = Object.create(null);
      /** 护盾统计（日志用） */
      this._rmShieldStats = { depleted: 0, depletedTimes: [] };
      // 预计算每组的当前基础血量总和（含 FUNNY 0.8 与原有回合倍率，不含预算 m / 词缀）
      for (const s of opts.spawns ?? []) {
        if (!s || typeof s !== 'object' || s.groupId == null) continue;
        const def0 = this.data.getEnemy(s.enemyKey);
        if (!def0 || !(def0.maxHp > 0)) continue;
        const n0 = Math.max(1, Math.min(50, Number.isInteger(s.count) ? s.count : 1));
        const hm = s.mods && Number.isFinite(s.mods.hpMul) && s.mods.hpMul > 0 ? s.mods.hpMul : 1;
        const perHp = def0.maxHp * hm;
        this._rmGroupBaseHp[s.groupId] = (this._rmGroupBaseHp[s.groupId] || 0) + perHp * n0;
      }
      /** 本场 R5 DPS_est 最大值（R5 结束时冻结为 D5，由 Match 读取） */
      this._rmMaxDpsEst = null;
      /** 本场 spawns 的敌人中位防御（R1 冷启动公式用；出场怪 ≥3 只时优先用实际值） */
      this._rmSpawnMedianDef = 0;
      {
        const defs = [];
        for (const s of opts.spawns ?? []) {
          if (!s || typeof s !== 'string' && typeof s !== 'object') continue;
          const def0 = this.data.getEnemy(s.enemyKey);
          if (!def0 || !Number.isFinite(def0.def)) continue;
          const n0 = Math.max(1, Math.min(50, Number.isInteger(s.count) ? s.count : 1));
          for (let k = 0; k < n0; k++) defs.push(def0.def);
        }
        if (defs.length) {
          defs.sort((a, b) => a - b);
          this._rmSpawnMedianDef = defs[Math.floor(defs.length / 2)];
        }
      }
      /** 组出场日志（JSON 行） */
      this._rmGroupLogs = [];
      /** 敌人存活时间 / 杂兵前 10 秒击杀数（kill hook 收集，日志用） */
      this._rmEnemySurvivals = [];
      this._rmMobKillsFirst10s = 0;
      this._rmFirstSpawnAt = null;
      this._rmLastKillAt = null;
      this.on('kill', ({ victim }) => {
        if (!victim || victim.side !== 'enemy') return;
        const now = this.time;
        this._rmLastKillAt = now;
        const spawned = victim._spawnTime ?? now;
        this._rmEnemySurvivals.push(now - spawned);
        if (victim._budgetClass === 'mob' && now - spawned <= 10) this._rmMobKillsFirst10s++;
      }, { priority: -400, owner: 'match' });
      /** 漏怪走线时间（spawn → leak）与最快敌人每秒移动格数（日志用） */
      this._rmLeakTimes = [];
      this._rmMaxTilesPerSec = 0;
      this.on('enemyLeak', ({ enemy }) => {
        if (!enemy || enemy.side !== 'enemy') return;
        const spawned = enemy._spawnTime ?? this.time;
        this._rmLeakTimes.push(this.time - spawned);
      }, { priority: -400, owner: 'match' });
    }

    // ---- content
    this.contentMode = opts.content ?? 'full';
    try {
      installContent(this, { mode: this.contentMode, extra: opts.extraContent });
    } catch (e) {
      if (!this.contentFault) this._handlerError('installContent', null, e);
    }
    if (this.contentFault) {
      // [ASSUMED] A DSL kit that still throws after the set was built means the content set is corrupt.
      // Do not call forceEnd: that would start() and deploy. The player sees the ordinary forced result;
      // battle.errors carries content:dsl and the code (DESIGN §32.7). Host and page share this constructor.
      this.finished = true;
      this.started = true;
      this.reason = 'forced';
      try { this._result = this._buildResult(); }
      catch { this._result = { time: this.time, reason: 'forced', perPlayer: {}, killed: this.killed, total: this.total, resolved: this.resolved, errors: this.errorCount }; }
    } else {
      for (const u of this.allyUnits) if (!u.kit) this._setupUnit(u);
      if (this.cx) this._safe(() => installCrisis(this), 'crisis');
      if (typeof opts.setup === 'function') this._safe(() => opts.setup(this), 'opts.setup');
    }
  }


  /**
   * The HUD capsule's numerator (DESIGN §14): the field's own scheduled enemies (`inTotal`) that are 已解决 — knocked
   * down (`killedInTotal`) or leaked (`leakedInTotal`) — never above the denominator `total`. The official reading:
   * 开局 0/3 → 漏一个 1/3 → 打死一个 2/3 → 打死会分裂的 3/3; on a normal round a leaked split child still costs LP
   * (`leakedCount`) and breaks 完美作战, but it is no enemy of the stage's own list and moves no capsule number — and on
   * a 联防 field a runtime spawn is tagged `uniteRuntime` (spawns.js), so the 联防's billing never charges it either.
   */
  get resolved() {
    return Math.min(this.total, this.killedInTotal + this.leakedInTotal);
  }

  [Symbol.for('nodejs.util.inspect.custom')]() {
    return `Battle<${this.kind} seed=${this.seed} t=${this.time.toFixed(2)} units=${this.units.length}${this.finished ? ' ' + this.reason : ''}>`;
  }
}

// the method modules, in this order (a name defined twice is an error, never a silent override)
for (const part of [BattlePlayers, BattleLifecycle, BattleHooks, BattleSpawns, BattleDeploy, BattleBlocking, BattleStatus, BattleCombat, BattleQueries, BattleSummons, BattleTiles, BattleDisplacement, BattleEconomy, BattleEvents]) {
  for (const key of Reflect.ownKeys(part.prototype)) {
    if (key === 'constructor') continue;
    if (Object.prototype.hasOwnProperty.call(Battle.prototype, key)) throw new Error(`Battle.${String(key)} is defined twice`);
    Object.defineProperty(Battle.prototype, key, Object.getOwnPropertyDescriptor(part.prototype, key));
  }
}

export default Battle;
