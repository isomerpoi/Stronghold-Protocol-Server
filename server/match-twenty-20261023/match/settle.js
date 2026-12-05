import { jumpPending } from './practice.js';
import { o3Loss } from '../../crisis-o3-20261027.mjs';
const p75Of = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.75))] : 0; };
import { RANDOM_MODE } from './../../../shared/randomMode.js';
// server/match/match/settle.js — Match methods: SETTLE (the LP loss — a leaker's 联防 survivors —, stats, bounty coins,
// the IN_BATTLE layer gains clamped by layerGainRoom, CHAR_DAMAGE tickers, eliminations, the 联防 outcome the SETTLE
// view carries) and RESULT (finish: m.result to every human still here, onEnd).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, layerGainRoom } from '../../../shared/constants.js';
import { uniteSurvivors } from '../unite.js';
import { buildResult } from '../results.js';
import { FLOW_TICKER_PRIORITY, DELAYS } from './common.js';
import { msg } from '../../../shared/i18n.js';
import { onSettle, resetRoundCounters } from '../botEmotes.js';
import { creditedKillsOf } from '../../sim/spec.js';
import { cfx, crisisBattleLayers, crisisRoundEnd, crisisTrialPlan, crisisUniteClean } from '../crisis.js';

export class MatchSettle {
  settle(plan, uniteResult) {
    // 危机合约 互援试炼 (server/match/crisis.js crisisTrialPlan): after the round's combat and 联防, the forced pair
    // battles run as a second 联防 whose survivors cost their sources LP on top of the round's own loss
    let trialLeft = null;
    if (this.crisis && !this._cxTrial) {
      const tplan = crisisTrialPlan(this);
      if (tplan) {
        this._cxTrial = { plan, uniteResult, tplan };
        this.tickerText('危机合约·互援试炼：全员两两拼场，迎战追加的重甲与术师精英', FLOW_TICKER_PRIORITY);
        this.startUnite(tplan);
        return;
      }
    } else if (this._cxTrial && plan === this._cxTrial.tplan) {
      const t = this._cxTrial;
      trialLeft = uniteResult && !uniteResult.synthetic ? uniteSurvivors(t.tplan, uniteResult) : null;
      plan = t.plan;
      uniteResult = t.uniteResult;
    }
    this.phase = PHASE.SETTLE;
    this.runner = null;
    this._stopClientCombat();
    // 随机模式: the round's effect ends with the round — revert before the results land (no state left behind)
    this._revertRandomEffect();
    for (const ps of this.order) if (ps.pendingLayerGains) { ps.pendingLayerGains = null; ps.dirty(); }
    const cap = this.gd.lpCapPerRound;
    // a 联防 battle that could not run at all (synthetic result) must not wipe the leakers' losses: charge their own leaks
    const uniteRan = !!(plan && uniteResult && !uniteResult.synthetic);
    const survivors = uniteRan ? uniteSurvivors(plan, uniteResult) : null;
    // 危机合约 援护回响: nobody through — the next normal battle rewards its helpers and leakers
    if (this.crisis && uniteRan) crisisUniteClean(this, plan, survivors);
    // The 联防's outcome as data for the SETTLE view (m.public.uniteResult, views.js; GitHub #235, PR #112 by @Convey123):
    // each client pops the official result box from it (ui/gameLogic/phases.js uniteResultBox) — `through` = the leakers'
    // enemies that still got through (uncapped; only decides whether 「全员无伤！」 is true), `losses` = every alive
    // player's own LP charge of this round, the same `loss` deducted below, so the box and the LP bar never disagree. A
    // leaker's own battle leaks are not its charge in a 联防 round, which is why the client cannot work the number out
    // itself. No ticker line: the official reports the outcome in the one dialog. null when no 联防 resolved.
    this.uniteResultView = uniteRan && plan.leakers.length ? {
      through: plan.leakers.reduce((n, lk) => n + Math.max(0, survivors.get(lk.playerId) || 0), 0),
      helpers: plan.helpers.map((p) => p.playerId),
      leakers: plan.leakers.map((p) => p.playerId),
      losses: {},
    } : null;
    const alive = this.alivePlayers();
    for (const ps of alive) {
      const r = this.lastResults.get(ps.playerId) || { leaked: [], perfect: true, coins: 0, layerGains: {}, killed: 0, damageDealt: 0 };
      const counted = (r.leaked || []).filter((l) => l && l.counted !== false).length;
      const own = uniteRan && plan.leakers.includes(ps) ? (survivors.get(ps.playerId) || 0) : counted;
      const requestedLoss = Math.min(cap, own + (trialLeft ? trialLeft.get(ps.playerId) || 0 : 0));
      const loss = o3Loss(this, ps, requestedLoss);
      if (loss < requestedLoss) {
        this.tickerText(`危机合约·同生共死Ⅰ：${ps.name}博士保留1点目标生命，全队保命机会已用尽`, FLOW_TICKER_PRIORITY);
        for (const member of this.order) this.markPrivate(member);
      }
      if (this.uniteResultView) this.uniteResultView.losses[ps.playerId] = loss;
      ps.lp -= loss;
      ps.stats.lpLost += loss;
      ps.stats.leaks += counted;
      ps.stats.kills += Number(r.killed) || 0;
      ps.stats.dmgDealt += Number(r.damageDealt) || 0;
      ps.stats.healing += Number(r.healingDone) || 0;
      if (r.perfect !== false && counted === 0) ps.stats.perfectRounds++;
      // bounty coins (own battle + unite kills) are credited to the next prep
      let coins = Math.max(0, Math.trunc(Number(r.coins) || 0));
      const up = uniteResult && uniteResult.perPlayer && uniteResult.perPlayer[ps.playerId];
      if (up) {
        coins += Math.max(0, Math.trunc(Number(up.coins) || 0));
        ps.stats.dmgDealt += Number(up.damageDealt) || 0;
        ps.stats.kills += Number(up.killed) || 0;
      }
      ps.creditedKills += creditedKillsOf(r) + creditedKillsOf(up);
      // perfect-payout bounties (战术特训): own phase perfect
      for (const b of ps.bounties) if (b.card.payout === 'perfect' && counted === 0 && r.perfect !== false) coins += b.card.coin;
      if (coins > 0) { ps.pendingFunds += coins; ps.stats.fundsGained += coins; }
      for (const b of ps.bounties) b.roundsLeft--;
      ps.bounties = ps.bounties.filter((b) => b.roundsLeft > 0);
      // IN_BATTLE layer gains (normal battles only), at most the room left under BOND_LAYER_CAP (999, as the battle's
      // live copy: Battle.addLayers); a bond at the cap gains nothing and dispatches nothing.
      // 随机模式 (无限火力): bonds.layerCap = 0 解除封顶——无上限成长。
      const rmUncap = !!(this.random && RANDOM_MODE.bonds.layerCap === 0);
      // 危机合约 成长迟滞 / 主次协定: the battle already scaled its gains; the fractions carry over (server/match/crisis.js)
      for (const [bondId, n] of Object.entries(this.crisis ? crisisBattleLayers(ps, r.layerGains) : (r.layerGains || {}))) {
        if (!this.gd.bond(bondId) || !(n > 0)) continue;
        const before = ps.layers[bondId] || 0;
        const add = rmUncap ? Math.max(0, Math.floor(n)) : layerGainRoom(before, Math.floor(n));
        if (!(add > 0)) continue;
        ps.layers[bondId] = before + add;
        this.dispatch(ps, 'onLayers', { bondId, from: before, to: ps.layers[bondId], reason: 'battle' });
      }
      this._charDamageTickers(ps, r);
      // 无限火力 输出预算：从战斗 result 吸收窗口/F/D5（全队一份，首个有效 result 生效）；回合结束日志（JSON 行）
      if (this._rmBudgetMgr) {
        this._rmBudgetMgr.absorb(r);
        const b = r && r.budget;
        if (b) {
          // 组出场日志（每场一份，随首个玩家结算输出）
          if (Array.isArray(b.groupLogs)) for (const g of b.groupLogs) this._rmBudgetMgr.log(g);
          const kills = r.killed || 0, total = r.total || 0, leaked = (r.leaked || []).filter((l) => l && l.counted !== false).length;
          const winDmgs = (b.windows || []).filter((w) => w[1] > 0).map((w) => w[1]);
          this._rmBudgetMgr.log({
            t: 'roundEnd', pid: ps.playerId, r: this.round,
            kills, total, leaked, clearDur: b.clearDur,
            mAvg: b.mAvg ?? null, mMax: b.mMax ?? null, leakP50: b.leakP50 ?? null, maxTilesPerSec: b.maxTilesPerSec ?? 0,
            walkCapHits: b.walkCapHits ?? 0, mCapHits: b.mCapHits ?? 0,
            laterano: b.laterano ? { realTriggers: b.laterano.realTriggers, realDmg: Math.round(b.laterano.realDmg), virtualTriggers: b.laterano.virtualTriggers, virtualDmg: Math.round(b.laterano.virtualDmg) } : null,
            shield: b.shield,
            dpsEng: winDmgs.length >= 3 ? Math.round(p75Of(winDmgs) / 2) : null,
            F: b.firepower, d5: this._rmBudgetMgr.d5,
            capped: b.stats ? b.stats.capped : 0,
          });
        }
      }
      // 随机模式 偷干员的怪：本回合击败了它 → 归还被偷干员；否则永久移除（结果里的 thiefKilled 由 sim 记录）
      if (ps.rmStolen) { if (r && r.thiefKilled) ps.returnStolenOperator(); else ps.discardStolen(); }
      this.dispatch(ps, 'onBattleResult', { result: r, lpLoss: loss, perfect: counted === 0 && r.perfect !== false, unite: uniteResult || null });
      ps.recompute();
    }
    for (const ps of alive) {
      if (this.random) {
        // 随机模式 负生 (survival.negativeLose): LP < 0 判负 — 当局战败标记（座位保留、继续后续轮次、不能当局
        // 获胜、不能当联防 helper），不是淘汰；LP 只在 0 处夹住（0 不是负数，还在局内）
        if (ps.lp < 0) ps.lp = 0;
        if (!ps.rmFailed && ps.lp <= 0) {
          ps.rmFailed = true;
          this.toast(ps, 'error', '目标生命值跌破 0——本局已判负，继续作战但无法当局获胜');
          this.tickerText(`${ps.name}博士目标生命值归零：本局判负（仍可继续作战）`, FLOW_TICKER_PRIORITY);
        }
        // 随机模式 背水 (survival.threshold): LP 进入 [1, 15] 的瞬间，所有已激活盟约当前层数立刻翻倍
        // （bonds.layerCap = 0 解除封顶，无上限成长）
        const th = RANDOM_MODE.survival.threshold;
        if (ps.lp >= 1 && ps.lp <= th) {
          if (!ps.rmBeishui) {
            ps.rmBeishui = true;
            let n = 0;
            for (const [bondId, b] of Object.entries(ps.bonds || {})) {
              if (!b || !b.active) continue;
              const before = ps.layers[bondId] || 0;
              if (before <= 0) continue;
              ps.layers[bondId] = before * 2;
              n++;
            }
            if (n) {
              ps.recompute();
              this.toast(ps, 'info', `背水一战！${n} 个已激活盟约层数翻倍`);
              this.tickerText(`${ps.name}博士背水一战：已激活盟约层数翻倍`, FLOW_TICKER_PRIORITY);
            }
          }
        } else {
          ps.rmBeishui = false; // left the band: a later re-entry doubles again
        }
      } else if (ps.lp <= 0) {
        ps.lp = 0;
        ps.eliminate(this.round);
        this.toast(ps, 'error', '你的目标生命值耗尽，已被淘汰');
        this.tickerText(msg('{name}博士的目标生命值已耗尽', { name: ps.name }), FLOW_TICKER_PRIORITY);
      }
    }
    // 危机合约 主次协定: an unnamed main core is fixed at the end of its round
    if (this.crisis) for (const ps of this.alivePlayers()) crisisRoundEnd(ps, this.round);
    this.fields = [];
    this.watchers.clear();
    // 随机模式: settle 的战果发放（突变细胞 / 装备奖励等）与 PREP 的售出都可能腾出手牌位——把暂存里的
    // 溢出件回流一次，保持「temp 只在 hand 满时持有」的不变量（startRound 的 absorb 在下回合还会跑一次）
    if (this.random) for (const ps of alive) ps._absorbTempIntoHand();
    this.markPublic();
    // Resolve O3 before the elimination dialog lets a player leave during the settle delay.
    if (this.crisis && cfx(this, 'O3') && this.round < this.gd.bossRound
      && this.order.some((p) => !p.alive && p.lp <= 0)) {
      this.tickerText('危机合约·同生共死：有博士目标生命值归零，行动失败', FLOW_TICKER_PRIORITY);
      this.finish({ victory: false, reason: 'crisis' });
      return;
    }
    onSettle(this); // one emote per alive AI per round (enabled by default; SP_BOT_EMOTES=0 silences it)
    this.setDeadline(DELAYS.SETTLE / 1000, () => this.afterSettle(), { silent: this.soloUntimed });
  }


  /**
   * CHAR_DAMAGE tickers: one per board unit of the battle (its highest threshold); units created in battle (summons,
   * no board uid) count once per unit type (the highest of them) — a result can never announce more units than the
   * lineup has kinds of.
   */
  _charDamageTickers(ps, r) {
    const steps = (Array.isArray(this.gd.config.broadcasts) ? this.gd.config.broadcasts : []).filter((b) => b.type === 'CHAR_DAMAGE' && Array.isArray(b.params)).map((b) => Number(b.params[0])).filter((n) => n > 0).sort((a, b) => b - a);
    if (!steps.length) return;
    const board = new Set();
    for (const p of ps.board.values()) board.add(p.uid);
    const best = new Map();
    for (const u of r.unitStats || []) {
      if (!u) continue;
      const key = Number.isInteger(u.uid) && board.has(u.uid) ? `uid:${u.uid}` : `def:${u.defId}`;
      const cur = best.get(key);
      if (!cur || (Number(u.dmg) || 0) > (Number(cur.dmg) || 0)) best.set(key, u);
    }
    for (const u of best.values()) {
      const hit = steps.find((s) => (u.dmg || 0) >= s);
      if (hit) this.tickerFor('CHAR_DAMAGE', [ps.name, u.name || u.defId, String(hit)], { playerId: ps.playerId, param: String(hit) });
    }
  }

  /**
   * Drop every alive player whose LP is already gone. Settlement calls this after the round's LP loss.
   * An accepted test round jump calls the same helper before the next round starts, so LP 0 cannot be
   * written back into a new prep. The LP command itself stays a raw write.
   */
  eliminateBroken() {
    for (const ps of this.alivePlayers()) {
      if (ps.lp <= 0) {
        ps.lp = 0;
        ps.eliminate(this.round);
        this.toast(ps, 'error', '你的目标生命值耗尽，已被淘汰');
        this.tickerText(msg('{name}博士的目标生命值已耗尽', { name: ps.name }), FLOW_TICKER_PRIORITY);
      }
    }
  }

  afterSettle() {
    this._cxTrial = null;
    if (!this.alivePlayers().length) { this.finish({ victory: false, reason: 'eliminated' }); return; }
    // 危机合约 同生共死: before the leader round, one player's LP at 0 ends the challenge
    if (this.crisis && cfx(this, 'O3') && this.round < this.gd.bossRound && this.order.some((p) => !p.alive && p.lp <= 0)) {
      this.tickerText('危机合约·同生共死：有博士的目标生命归零，本次挑战失败', FLOW_TICKER_PRIORITY);
      this.finish({ victory: false, reason: 'crisis' });
      return;
    }
    resetRoundCounters(this); // AI bot merge-counter resets each round (server/match/botEmotes.js)
    if (this.test && jumpPending(this)) return;
    this.startRound(this.round + 1);
  }

  finish({ victory, hiddenCleared = false, reason = 'defeat' }) {
    // A command that ends a test match must be audited/counted before publishing its result.
    if (this.test && this._testApplying) { this._testOutcome = { victory, hiddenCleared, reason }; return; }
    if (this.ended || this.disposed) return;
    this.offersDispose();
    this.ended = true;
    // 无限火力 预算日志：终局行 + 全部输出（console 一行一条 JSON）
    if (this._rmBudgetMgr) {
      try {
        this._rmBudgetMgr.log({ t: 'final', victory: !!victory, reason, bossHpLeft: this.bossPool ? Math.max(0, Math.round(this.bossPool.hp)) : null, overtime: !!this.overtimeAt, d5: this._rmBudgetMgr.d5, runMul: this._rmBudgetMgr.runMul });
        console.log(this._rmBudgetMgr.logs.map((l) => `[BUDGET] ${l}`).join('\n'));
      } catch { /* ignore */ }
    }
    this.externalAI?.close();
    if (this.runner) { try { this.runner.stop(); } catch { /* ignore */ } this.runner = null; }
    this._stopClientCombat();
    this.cancel(this._phaseTimer);
    this.cancel(this._turnTimer);
    for (const h of this._timers) { try { this.sched.clearTimeout(h); } catch { /* ignore */ } }
    this._timers.clear();
    this.phase = PHASE.RESULT;
    this.deadline = 0;
    for (const f of this.fields) f.live = false;
    this.outcome = { victory: !!victory, hiddenReached: this.hiddenReached, hiddenCleared: !!hiddenCleared, reason };
    let result;
    try {
      result = buildResult(this, this.outcome);
    } catch (e) {
      this.reportError('buildResult', e);
      result = { t: 'm.result', victory: !!victory, roundsPassed: 0, reason, modeId: this.modeId, difficulty: this.difficulty, players: [] };
    }
    if (this.test) {
      result.test = true;
      result.testActions = this.testActions;
      if (this.testReplayable === false) result.testReplayable = false;
    }
    this.lastResultMsg = result;
    this.markPublic();
    try { this.flush(true); } catch (e) { this.reportError('flush', e); }
    // every human still here gets the settlement — the spectator seats the same public rows (none of them their own)
    for (const ps of this._viewers()) this.sendTo(ps.playerId, { ...result, playerId: ps.playerId });
    const { t, ...summary } = result;
    void t;
    summary.errors = this.errorCount;
    try { this.onEndFn(summary); } catch (e) { this.reportError('onEnd', e); }
  }
}
