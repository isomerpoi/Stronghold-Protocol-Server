import { stablePow, stableLog, stableLog2 } from '../budgetMath.js';
import { BUDGET } from '../../../shared/randomMode.js';
// server/sim/battle/combat.js — Battle methods: damage, heal and HP loss (the guarded entry points of the attack.js
// pipeline), projectiles and forced attacks (ai.js performAttack).
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import * as attack from '../attack.js';
import { legacyDamage, legacyHeal, legacyHPLose } from '../attack/legacy.js';
import { effectiveProfile, performAttack, acquireTargets } from '../ai.js';

export class BattleCombat {
  /** @overload
   * @param {import('../../../types/attack.js').DamageRequest} request
   * @returns {number}
   */
  /** Legacy positional signature; prefer dealDamage({source, target, amount, type, credit}).
   * @overload
   * @param {object|null} source
   * @param {object} target
   * @param {object} dmg
   * @param {object} [opts]
   * @returns {number}
   */
  dealDamage(source, target = undefined, dmg = undefined, opts = {}) {
    try { return arguments.length === 1 ? attack.dealDamage(this, source) : legacyDamage(this, source, target, dmg, opts); } catch (e) { this._internalError('dealDamage', e); return 0; }
  }

  /** @overload
   * @param {import('../../../types/attack.js').HealRequest} request
   * @returns {number}
   */
  /** Legacy positional signature; prefer heal({source, target, amount, mode}).
   * @overload
   * @param {object|null} source
   * @param {object} target
   * @param {number} amount
   * @param {object} [opts]
   * @returns {number}
   */
  heal(source, target = undefined, amount = undefined, opts = {}) {
    try { return arguments.length === 1 ? attack.heal(this, source) : legacyHeal(this, source, target, amount, opts); } catch (e) { this._internalError('heal', e); return 0; }
  }

  /** @overload
   * @param {import('../../../types/attack.js').HPLossRequest} request
   * @returns {number}
   */
  /** Legacy positional signature; prefer dealHPLose({source, credit, target, amount, type}). The same path: `opts.type`
   * 'phys' / 'arts' takes the target's DEF / RES, 'true' (the default) is an amount the caller already mitigated.
   * @overload
   * @param {object} target
   * @param {number} amount
   * @param {object} [opts]
   * @returns {number}
   */
  dealHPLose(target, amount = undefined, opts = {}) {
    try { return arguments.length === 1 ? attack.dealHPLose(this, target) : legacyHPLose(this, target, amount, opts); } catch (e) { this._internalError('dealHPLose', e); return 0; }
  }

  /** @overload
   * @param {import('../../../types/attack.js').ElementHealRequest} request
   * @returns {number}
   */
  /** Legacy positional signature; prefer healElement({target, amount, element}).
   * @overload
   * @param {object} target
   * @param {number} amount
   * @param {string|null} [element]
   * @returns {number}
   */
  healElement(target, amount = undefined, element = null) {
    try { return attack.healElement(this, arguments.length === 1 ? target : { target, amount, element }); } catch (e) { this._internalError('healElement', e); return 0; }
  }

  /** @param {import('../../../types/attack.js').ElementDamageRequest} request */
  dealElementDamage(request) {
    try { return attack.dealElementDamage(this, request); } catch (e) { this._internalError('dealElementDamage', e); return 0; }
  }

  // =============================================================================================================
  // 无限火力 输出预算 + 单击封顶（方法在 _rmSpecFlags/budget 的公共逻辑之上）

  /** 玩家侧来源（干员 or tags 以 'bond:' 开头），排除 bossXfer 内部转移。 */
  _rmIsPlayerSource(source, dmg) {
    if (dmg && Array.isArray(dmg.tags) && dmg.tags.includes('bossXfer')) return false;
    if (dmg && Array.isArray(dmg.tags) && dmg.tags.some((t) => typeof t === 'string' && t.startsWith('bond:'))) return true;
    return !!(source && source.side === 'ally' && source.kind === 'op');
  }

  /** 799 特效封顶豁免：拉特兰圣光 / 阿戈尔复活爆炸 / 炎穿透 / 谢拉格即死 对杂兵和精英豁免，只对 Boss 生效。 */
  _rmCapExemptTags() {
    return ['bond:rm:laterano:holy', 'bond:egirShip:ascension', 'bond:rm:yan:pierce', 'bond:rm:kjerag:shatter'];
  }

  /** 该敌人的单击封顶比例（占当前 maxHp）：boss 0.005 / 精英 R1-4 0.015 R5+ 0.03 / 杂兵 null（不封顶）。 */
  _rmHitCap(target) {
    // Owner policy: all modes accept their full computed hit, without a max-HP percentage cap.
    return null;
  }

  /** 记录玩家侧对敌人实际扣血（applyHpLoss dealt / loseHp amount）。 */
  _rmBudgetRecord(amount, source, dmg, fromLoseHp) {
    if (!this.rm || !this.rm.budget || !(amount > 0)) return;
    if (!this._rmIsPlayerSource(source, dmg)) return;
    const st = this._rmBudgetWin;
    if (!st) return;
    const t = this.time;
    if (t - st.t >= this.rm.budget.windowSec) {
      if (st.dmg > 0) st.wins.push([st.t, st.dmg]);
      st.t = t; st.dmg = 0;
    }
    st.dmg += amount;
    // 平均每次命中伤害采样（走路封顶的护盾折算用）
    if (this._rmHitSamples != null) { this._rmHitSamples++; this._rmHitSum += amount; }
    if (this._rmBudgetStats) {
      if (fromLoseHp) this._rmBudgetStats.fromLoseHp += amount;
      else this._rmBudgetStats.fromDealDamage += amount;
    }
    // R5：持续追踪 DPS_est 最大值（R5 结束冻结为 D5，Match 读取）
    if (this.round === 5) {
      const eng = this._rmDpsEng();
      if (eng != null && (this._rmMaxDpsEst == null || eng > this._rmMaxDpsEst)) this._rmMaxDpsEst = eng;
    }
  }

  /** 有效窗口的 p75（÷2 → 每秒）。有效窗口 <3 → null。 */
  _rmDpsEng() {
    if (!this._rmBudgetWin) return null;
    const wins = [...this._rmBudgetWin.wins, [this._rmBudgetWin.t, this._rmBudgetWin.dmg]].filter((w) => w[1] > 0);
    if (wins.length < (this.rm.budget.windowMin || 3)) return null;
    const last = wins.slice(-(this.rm.budget.windowKeep || 10));
    const arr = last.map((w) => w[1]).sort((a, b) => a - b);
    const idx = Math.min(arr.length - 1, Math.floor(arr.length * 0.5));
    const p50 = arr[idx];
    return p50 / (this.rm.budget.windowSec || 2);
  }

  /** DPS_est：本回合有数据 → DPS_eng；否则 prevDpsEng × F_now/prevF；R1 → F×0.5。 */
  _rmDpsEst() {
    const eng = this._rmDpsEng();
    if (eng != null) { this._rmDpsEstSrc = 'current'; return eng; }
    const b = this.rm.budget;
    const F = this._rmFirepower();
    if (b.prevDpsEng != null && b.prevF > 0) { this._rmDpsEstSrc = 'prev'; return b.prevDpsEng * (F / b.prevF); }
    this._rmDpsEstSrc = 'r1';
    // R1 冷启动：Σ max(攻击 − 敌人中位防御, 攻击×MIN_DAMAGE_RATIO) × 攻速/100 ÷ bat × 0.4
    return this._rmFirepowerVsDef(this._rmMedianEnemyDef()) * (b.coldStart != null ? b.coldStart : 0.4);
  }

  /** 火力 F = Σ上阵干员（最终攻击 × 最终攻速/100 ÷ 基础攻击间隔）。 */
  _rmFirepower() {
    return this._rmFirepowerVsDef(this._rmMedianEnemyDef());
  }

  /** 组预算：B_group = K_run × T × DPS_est（R6+：× D5 × (DPS_est/D5)^0.6），m = max(1, B/Σ基础血量)。
   *  复活怪有效血量按 (1+0.4×复活占比) 计 → m 除以该系数。 */
  _rmComputeGroupM(classKind, sumBaseHp, tWalk = null) {
    const b = this.rm.budget;
    const r = this.round || 1;
    const stage = b.stage ?? 0;
    const T = classKind === 'elite' ? b.tElite(r) : b.tMob(r);
    let dps = this._rmDpsEst();
    // R6+：追踪公式（D5 保持原始 DPS，公式整体乘过一次 dpsScale，避免重复）
    if (r > 5 && b.d5 != null && b.d5 > 0) {
      const ratio = dps != null && dps > 0 ? dps / b.d5 : 1;
      dps = b.d5 * stablePow(ratio, b.chaseExp ?? 0.6);
    }
    // 预算只追踪玩家的一部分 DPS（budget.dpsScale）：所有强度计算用它，统计/日志保持原值
    const dpsScale = Number.isFinite(b.dpsScale) ? b.dpsScale : 1;
    const dpsEff = (dps != null && dps > 0 ? dps : 0) * dpsScale;
    const B0 = b.kRun * T * dpsEff;
    // 走路时间封顶：杂兵 0.6 / 精英·领袖 0.5（B ≤ cap × DPS_est × t_walk；t_walk = 路径长 ÷ 实际移速）
    let B = B0;
    let walkCapHit = false;
    if (tWalk != null && tWalk > 0 && dpsEff > 0 && b.walkCap) {
      const capRate = classKind === 'elite' ? (b.walkCap.elite ?? 0.5) : (b.walkCap.mob ?? 0.6);
      let walkB = capRate * dpsEff * tWalk;
      // 层数护盾计入（仅阶段 3 的精英/领袖/Boss）：层数 × 平均每次命中伤害 × 0.9
      if (stage >= 3 && classKind === 'elite' && b.shield) {
        const layers = classKind === 'elite' ? (b.shield.eliteLayers ?? 10) : 0;
        const avgHit = dpsEff > 0 && this._rmHitSamples > 0 ? this._rmHitSum / this._rmHitSamples : 0;
        walkB += (layers * avgHit * (b.walkShieldFactor ?? 0.9));
      }
      if (walkB < B) { B = walkB; walkCapHit = true; }
    }
    // 倍率封顶 mCap[stage]
    let m = sumBaseHp > 0 ? Math.max(1, B / sumBaseHp) : 1;
    const capArr = Array.isArray(b.mCap) ? b.mCap : null;
    const mCap = capArr ? capArr[Math.min(capArr.length - 1, Math.max(0, stage))] : null;
    let mCapHit = false;
    if (mCap != null && m > mCap) { m = mCap; mCapHit = true; }
    return { m, B0, B, tWalk, walkCapHit, mCapHit, dpsEff, dpsRaw: dps != null && dps > 0 ? dps : 0 };
  }

  /** @deprecated Use dealHPLose. */
  loseHp(target, amount, opts = {}) { return this.dealHPLose(target, amount, opts); }
  /** @deprecated Use healElement. */
  reduceElement(target, amount, element = null) { return this.healElement(target, amount, element); }

  makeDamage(d) { return attack.makeDamageInfo(d); }

  addProjectile(p) { return this.projectiles.add(p); }

  // exposed for ai/content convenience
  effectiveProfile(u) { return effectiveProfile(u); }

  /**
   * Perform an immediate attack with a unit's current profile (content: "立即攻击", extra attacks, counters). It is an
   * attack in every respect (hooks, attack SP, a running ammo skill's bullet) — except with `noAmmo: true`: an extra
   * attack that spends no ammo (no `ammoUsed`, the skill never ends on it; 圣约送葬人 "不额外消耗弹药").
   * Returns true when an attack was made.
   */
  forceAttack(u, targets = null, { noAmmo = false } = {}) {
    if (!u || !u.alive || !u.profile) return false;
    const prof = effectiveProfile(u);
    const t = targets ?? acquireTargets(this, u, prof);
    if (!t || !t.length) return false;
    const n0 = u.stats.attacks;
    performAttack(this, u, prof, t, noAmmo ? { noAmmo: true } : null);
    return u.stats.attacks > n0;
  }

  _rmFirepowerVsDef(enemyDef) {
    let f = 0;
    for (const u of this.allyUnits) {
      if (!u || u.kind !== 'op' || !u.alive || !u.deployed) continue;
      const bat = u.base && u.base.bat > 0 ? u.base.bat : 1;
      if (!Number.isFinite(u.s.atk) || !Number.isFinite(u.s.aspd)) continue;
      const eff = Math.max(u.s.atk - enemyDef, u.s.atk * 0.05);
      f += eff * u.s.aspd / 100 / bat;
    }
    return f;
  }

  _rmMedianEnemyDef() {
    const rm = this.rm;
    if (!rm || !rm.budget) return 0;
    const L = Number(rm.budget.L) || 0;
    const b = BUDGET;
    const s = L < 100 ? 0 : L < 325 ? (b.defBaseScale ?? 0.5) + (1 - (b.defBaseScale ?? 0.5)) * (stableLog(L) - stableLog(100)) / (stableLog(325) - stableLog(100)) : 1;
    let extraDef = 0;
    const at = b.defExtraAt799 ?? 1200;
    if (L >= 100 && L < 799) extraDef = at * stableLog(L / 100) / stableLog(7.99);
    else if (L >= 799) extraDef = at * (1 + stableLog2(L / 799));
    // 基础中位 def：场上 ≥3 只怪用实际值，否则用 spawns 预计算
    const alive = this.enemies.filter((e) => e && e.alive && Number.isFinite(e.s && e.s.def));
    let base = this._rmSpawnMedianDef != null ? this._rmSpawnMedianDef : 0;
    if (alive.length >= 3) {
      const arr = alive.map((e) => e.s.def).sort((x, y) => x - y);
      base = arr[Math.floor(arr.length / 2)];
      // 场上实际值已含 L 公式与加成——直接返回
      return base;
    }
    return base * s + extraDef;
  }
}
