// server/match/budget.js — 无限火力 输出预算/单击封顶/层数护盾的 Match 端管理器。
// 职责：开局 roll runMul、每回合 roll roundMul、按玩家层数 L 判定阶段（只升不降）、组装 budget flags 传给 sim、
// 从 result 读取窗口、JSON 日志。DPS 窗口全队一份；L/阶段按玩家各一份（联机各自算）。
import { BUDGET } from '../../shared/randomMode.js';

/** log-uniform 在 [lo, hi] 上取值。 */
function logUniform(rng, lo, hi) {
  const lnLo = Math.log(lo), lnHi = Math.log(hi);
  return Math.exp(lnLo + rng() * (lnHi - lnLo));
}

/** DPS_eng = 最近 10 个有效窗口的 p50（每秒）；有效窗口 <3 → null。 */
export function dpsEng(windows) {
  const valid = (Array.isArray(windows) ? windows : []).filter((w) => w && w[1] > 0);
  if (valid.length < (BUDGET.windowMin || 3)) return null;
  const last = valid.slice(-(BUDGET.windowKeep || 10));
  const arr = last.map((x) => x[1]).sort((a, b) => a - b);
  return arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.5))] / (BUDGET.windowSec || 2);
}

/** L → 阶段（0–3，stageThresholds = [100, 325, 799]）。 */
export function stageOf(L) {
  const th = BUDGET.stageThresholds;
  if (!(L >= th[0])) return 0;
  if (L < th[1]) return 1;
  if (L < th[2]) return 2;
  return 3;
}

/** 阶段 → K_stage：阶段 1 内按 log(L) 从 kStageLo 线性过渡到 kStageHi；0/2/3 固定。 */
export function kStageOf(stage, L) {
  if (stage !== 1) return 1.0;
  const th = BUDGET.stageThresholds;
  const lo = Math.log(th[0]), hi = Math.log(th[1]);
  const t = Math.min(1, Math.max(0, (Math.log(Math.max(1, L)) - lo) / (hi - lo)));
  return BUDGET.kStageLo + (BUDGET.kStageHi - BUDGET.kStageLo) * t;
}

/**
 * 全队共享的预算状态管理器（L/阶段按玩家各一份）。
 * 用法（Match 内）：
 *   startRound 前：mgr.init(); mgr.rollRound(); mgr.snapshotLayers(ps)（回合效果 apply 之前，prep 结束后）；
 *   _rmSpecFlags → mgr.flags(ps)；settle 时 mgr.absorb(result)。
 */
export class BudgetManager {
  constructor(match) {
    this.m = match;
    /** 开局 roll 一次的 runMul。 */
    this.runMul = 1;
    /** 每回合 roll 的 roundMul。 */
    this.roundMul = 1;
    /** 全队 prev（每回合结束从 battle result 吸收）。 */
    this.prevDpsEng = null;
    this.prevF = null;
    /** R5 冻结的 D5（R5 期间 DPS_est 最大值）。 */
    this.d5 = null;
    /** 按玩家的 L 快照与阶段（只升不降）：playerId → { L, stage }。 */
    this.playerStage = new Map();
    /** 日志缓冲（一行一条 JSON，finish 时统一输出）。 */
    this.logs = [];
    this._init = false;
  }

  /** 开局 roll（首次调用时生效一次）。 */
  init() {
    if (this._init) return;
    this._init = true;
    const [lo, hi] = BUDGET.runMulRange;
    this.runMul = logUniform(this.m.rngMeta, lo, hi);
  }

  /** 每回合 roll roundMul（均匀）。 */
  rollRound() {
    const [lo, hi] = BUDGET.roundMulRange;
    this.roundMul = lo + this.m.rngMeta() * (hi - lo);
    return this.roundMul;
  }

  /** 回合效果 apply 之前快照玩家层数：L = 该玩家最高核心盟约的永久层数；阶段只升不降。 */
  snapshotLayers(ps) {
    // 核心盟约 = 该玩家 bonds 里 active 的全部盟约；取最高永久层数
    let L = 0;
    const bonds = ps && ps.bonds ? ps.bonds : {};
    for (const b of Object.values(bonds)) {
      if (!b || !b.active) continue;
      const layers = Number(b.layers) || 0;
      if (layers > L) L = layers;
    }
    const prev = this.playerStage.get(ps.playerId) || { L: 0, stage: 0 };
    const stage = Math.max(prev.stage, stageOf(L));
    // 阶段不降，但 L 本身跟随当前快照（阶段判定用历史最高）
    const rec = { L, stage };
    this.playerStage.set(ps.playerId, rec);
    return rec;
  }

  /** 该玩家的阶段记录。 */
  stageOfPlayer(playerId) {
    return this.playerStage.get(playerId) || { L: 0, stage: 0 };
  }

  /** K_run = K × K_stage × runMul × roundMul（乘积封顶 kRunCap）。 */
  kRunFor(stage, L) {
    const K = Number(this.m.gd.mode && this.m.gd.mode.hpBudgetK) || BUDGET.hpBudgetK || 1.0;
    const kStage = kStageOf(stage, L);
    const mul = Math.min(BUDGET.kRunCap ?? 1.3, this.runMul * this.roundMul);
    return { kRun: K * kStage * mul, kStage, runRoundMul: mul };
  }

  /** 组装 budget flags（并入 randomModeConfig.budget；sim 消费）。纯数据（可 JSON 序列化）。 */
  flags(playerId) {
    const st = this.stageOfPlayer(playerId);
    const { kRun, kStage } = this.kRunFor(st.stage, st.L);
    return {
      // T 表：下标 0..5 对应 R1..R6+（R6+ 取最后一项）；mob 杂兵组 / elite 精英·领袖
      tMob: [6, 7, 8, 9, 6, 5], tElite: [8, 9, 10, 11, 10, 9],
      kRun, kStage, stage: st.stage, L: st.L,
      d5: this.d5,
      prevDpsEng: this.prevDpsEng, prevF: this.prevF,
      hitCapElite: [0.015, 0.03], hitCapBoss: BUDGET.hitCap.boss,
      chaseExp: BUDGET.chaseExp, coldStart: BUDGET.coldStart, dpsScale: BUDGET.dpsScale,
      walkCap: BUDGET.walkCap, walkShieldFactor: BUDGET.walkShieldFactor,
      mCap: BUDGET.mCap,
      windowSec: BUDGET.windowSec, windowKeep: BUDGET.windowKeep, windowMin: BUDGET.windowMin,
      shield: BUDGET.shield, shatter: BUDGET.shatter,
    };
  }

  /** 从战斗 result 吸收：更新 prevDpsEng/prevF（全队一份，首个有效 result 生效），R5 冻结 D5。 */
  absorb(res) {
    const b = res && res.budget;
    if (!b) return;
    if (Array.isArray(b.windows) && b.windows.length) {
      const eng = dpsEng(b.windows);
      if (eng != null) this.prevDpsEng = eng;
    }
    if (b.firepower != null && b.firepower > 0) this.prevF = b.firepower;
    if (b.maxDpsEst != null && b.maxDpsEst > 0 && (this.d5 == null || b.maxDpsEst > this.d5)) this.d5 = b.maxDpsEst;
  }

  /** 日志（一行 JSON）。 */
  log(ev) {
    try { this.logs.push(JSON.stringify(ev)); } catch { /* ignore */ }
  }
}
