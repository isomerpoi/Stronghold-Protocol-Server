import {beginRelay,completeRelay} from '../relay.js';
// server/match/match/unitePhase.js — Match methods: 联防 glue (the rules: server/match/unite.js) — the UNITE phase in
// both modes (the 联防 field from the helpers' carried state and the leakers' enemies), its end, and the leakers' live
// counts (_uniteLeft, user playtest #6 item 7; _uniteTick in the server-run mode). A 十人房 runs one field per
// unite.js uniteGroups group ('u', 'u2', …; the owner, 2026-10-14) and settles them as one (mergeUniteResults).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, stageGeo } from '../../../shared/constants.js';
import { deriveSeed } from '../../sim/rng.js';
import { uniteBattleOpts, uniteSurvivors, mergeUniteResults } from '../unite.js';
import { FieldRunner, timelineAt, uniteBillBounds } from '../fields.js';
import { uniteLeft } from '../../sim/spec.js';
import { FLOW_TICKER_PRIORITY, DELAYS } from './common.js';
import { msg } from '../../../shared/i18n.js';
import { onStartUnite } from '../botEmotes.js';
import { crisisFlags, crisisOverrides } from '../crisis.js';

export class MatchUnite {
  startUnite(plan) {
    beginRelay(this,plan);
    if (this.clientCombat) { this._startUniteClient(plan); return; }
    this.phase = PHASE.UNITE;
    this.unitePlan = plan;
    const limit = plan.limit > 0 ? plan.limit : this.wave ? this.wave.timeLimit : 60; // plan.limit: a contract trial (server/match/crisis.js)
    this.fields = this._uniteGroups(plan).map((g) => ({ fieldId: g.fieldId, kind: 'unite', players: g.helpers.map((p) => p.playerId), leakers: g.leakers.map((p) => p.playerId), battle: this.newBattle(this._uniteOpts(g, limit)), live: true }));
    this.deadline = this.sched.instant ? 0 : this.sched.now() + Math.round((limit / this.gameSpeed) * 1000);
    this._defaultWatch();
    if (this.fields.length > 1) this._uniteWatch((ps, f) => { if (ps.connected) this._sendField(ps.playerId, f.fieldId); });
    this.markPublic();
    this.tickerText(msg('联防阶段：{names} 迎战突破防线的敌人', { names: plan.helpers.map((p) => p.name) }), FLOW_TICKER_PRIORITY);
    onStartUnite(this, plan); // an AI helper says "合作愉快" once on the open of a 联防 (enabled by default; SP_BOT_EMOTES=0 silences it)
    this._uniteLeftKey = null;
    this.runner = new FieldRunner(this, this.fields, {
      onTick: (runner) => this._uniteTick(runner),
      onDone: (runner) => {
        if (this.phase !== PHASE.UNITE) return;
        const results = this.fields.map((f) => {
          const res = runner.resultOf(f);
          this._collectSimErrors(f, res);
          f.live = false;
          return res;
        });
        this.deadline = 0;
        this.markPublic();
        const res = mergeUniteResults(plan, results);
        this.later(this.scaled(DELAYS.COMBAT_END), () => {if(!completeRelay(this,plan,res))this.settle(plan,res);});
      },
    });
    this.runner.start();
  }

  /**
   * Battle options of the 联防 field (helpers' carried end state, the leakers' enemies) on the round's battlefield, its
   * terrain, crates, water, devices and runes included (unite.js header; the owner's decision of 2026-10-07 — 0.2.0's
   * escaped-level map is withdrawn). The field meta and the client-run spec carry the match stageId, so every viewer
   * draws the battlefield the boards stand on.
   */
  _uniteOpts(plan, limit) {
    const { wave, players } = uniteBattleOpts(this, plan, limit);
    const fieldId = plan.fieldId || 'u';
    return {
      seed: deriveSeed(this.seed, fieldId === 'u' ? `u:${this.round}` : `${fieldId}:${this.round}`),
      kind: 'unite',
      modeId: this.modeId,
      round: this.round,
      stageId: this.stageId,
      rect: { ...stageGeo(this.stage).UNITE_RECT },
      timeLimit: limit,
      players,
      spawns: this._sanitizeSpawns(wave.spawns),
      routes: wave.routes,
      sharedBoss: null,
      flags: {...crisisFlags(this, this._rmSpecFlags({ layerGainsEnabled: false, ...this.gd.dp }), { kind: 'unite', fieldPlayers: plan.helpers || [], trial: !!(this._cxTrial && this.unitePlan === this._cxTrial.tplan) }),twentyRules:this.rules20261023===true},
      fieldId,
      // leaked enemies re-enter with the stats they had: the round template's stat overrides apply again
      enemyOverrides: crisisOverrides(this, this.wave && this.wave.overrides ? this.wave.overrides : {}, 'unite'),
      waveId: wave.templateId,
    };
  }

  _startUniteClient(plan) {
    this.phase = PHASE.UNITE;
    this.unitePlan = plan;
    const limit = plan.limit > 0 ? plan.limit : this.wave ? this.wave.timeLimit : 60; // plan.limit: a contract trial (server/match/crisis.js)
    const fields = this._uniteGroups(plan).map((g) => Object.assign(
      this._ccField({ fieldId: g.fieldId, kind: 'unite', players: g.helpers.map((p) => p.playerId), opts: this._uniteOpts(g, limit) }),
      { leakers: g.leakers.map((p) => p.playerId) }));
    this.deadline = this.sched.instant ? 0 : this.sched.now() + Math.round((limit / this.gameSpeed) * 1000);
    this.watchers.clear();
    this._launch(fields);
    // helpers and everyone else (as observers, spectator seats included) simulate the same 联防 spec locally
    this._uniteWatch((ps, f) => this._sendStart(ps.playerId, f, { watch: !f.players.includes(ps.playerId) }));
    this.markPublic();
    this.tickerText(msg('联防阶段：{names} 迎战突破防线的敌人', { names: plan.helpers.map((p) => p.name) }), FLOW_TICKER_PRIORITY);
  }

  _finishUniteClient() {
    if (this.phase !== PHASE.UNITE) return;
    const results = this.fields.map((f) => { this._collectSimErrors(f, f.result); return f.result; });
    this._stopClientCombat();
    for (const f of this.fields) f.live = false;
    this.deadline = 0;
    this.markPublic();
    const plan = this.unitePlan;
    const res = mergeUniteResults(plan, results);
    this.later(this.scaled(DELAYS.COMBAT_END), () => {if(!completeRelay(this,plan,res))this.settle(plan,res);});
  }

  /** The 联防 fields of a plan (unite.js uniteGroups; a plan built without them: the one field of every helper). */
  _uniteGroups(plan) {
    return Array.isArray(plan.groups) && plan.groups.length ? plan.groups : [{ fieldId: 'u', helpers: plan.helpers, leakers: plan.leakers, leaked: plan.leaked }];
  }

  /** The 联防 field `ps` is shown first: its own (a helper), the one its enemies re-entered (a leaker), else the first. */
  _uniteFieldOf(ps) {
    return this.fields.find((f) => f.players.includes(ps.playerId))
      || this.fields.find((f) => Array.isArray(f.leakers) && f.leakers.includes(ps.playerId))
      || (this._follows(ps) ? this._watchTargetField(ps, this.fields) : null) || this.fields[0] || null;
  }

  /** Point every viewer at its 联防 field (_uniteFieldOf) and hand it over with `send(ps, f)`. */
  _uniteWatch(send) {
    for (const ps of this._viewers()) {
      const f = this._uniteFieldOf(ps);
      if (!f) continue;
      this.watchers.set(ps.playerId, f.fieldId);
      send(ps, f);
    }
  }

  /**
   * 联防 (user playtest #6 item 7; PRTS 卫戍协议/帮助 "防卫失败的玩家可通过上方信息栏确认自身所属敌人的剩余数量"): how many of
   * a leaker's enemies are still standing on the 联防 field — not spawned yet, alive, or through the objective again —
   * plus its leaks that could not re-enter: what settle() charges it (before the per-round cap) if the 联防 ended now.
   * It falls as the helpers strike them down; a split or a summon raises nothing (a 联防 field tags its runtime spawns
   * `uniteRuntime`, spawns.js — they never crossed the leaker's own goal, so they are neither billed nor shown here).
   * Live from the field (client run: the authority's b.progress `left`; server run: the headless timeline on the field
   * clock, or the streamed battle itself), clamped to what the escaped wave sent that leaker (fields.js uniteBillBounds:
   * keySourceCounts only — the same set settlement bills); exact once the field has its result (unite.js
   * uniteSurvivors; a synthetic result charges the own leaks, as settle()). null for anyone but a leaker of the running
   * 联防.
   * @returns {number|null}
   */
  _uniteLeft(ps) {
    const plan = this.unitePlan;
    if (this.phase !== PHASE.UNITE || !plan || !ps || !plan.leakers.includes(ps)) return null;
    const pid = ps.playerId;
    const f = this.fields.find((x) => x && x.kind === 'unite' && (!Array.isArray(x.leakers) || x.leakers.includes(pid))) || null;
    let res = null;
    if (f && f.cc) res = f.done ? f.result : null;
    else if (f && f.battle && f.battle.finished) { try { res = f.battle.result(); } catch { res = null; } }
    if (res && res.synthetic) {
      const own = this.lastResults.get(pid);
      return own && Array.isArray(own.leaked) ? own.leaked.filter((l) => l && l.counted !== false).length : 0;
    }
    if (res) return uniteSurvivors(plan, res).get(pid) || 0;
    const sent = plan.leaked.filter((l) => l.sourcePlayerId === pid).length;
    let live = null;
    if (f && f.cc) {
      if (f.mode === 'server' && f.timeline) {
        // the sample is [gt, killed, total, resolved(, left)]: a 联防 sample's `left` is its 5th element
        const sample = timelineAt(f.timeline, this._fieldElapsed(f));
        live = sample && sample[4] && typeof sample[4] === 'object' ? sample[4] : null;
      } else live = f.progress && f.progress.left && typeof f.progress.left === 'object' ? f.progress.left : null;
    } else if (f && f.battle) {
      try { live = uniteLeft(f.battle); } catch { live = null; }
    }
    if (!this._uniteBounds || this._uniteBounds.plan !== plan) this._uniteBounds = { plan, bounds: uniteBillBounds(plan.leaked, this.gd) };
    const bound = this._uniteBounds.bounds.get(pid) ?? sent;
    const standing = live ? Math.min(bound, Math.max(0, Math.trunc(Number(live[pid]) || 0))) : sent;
    return standing + (plan.notReentered.get(pid) || 0);
  }

  /** Server-run 联防 (streaming mode): refresh m.public about once a game second when a leaker's count moved. */
  _uniteTick(runner) {
    const fields = runner && Array.isArray(runner.fields) ? runner.fields.filter((f) => f && f.battle) : [];
    if (!fields.length || runner.ticks % 30 !== 0) return;
    let key = '';
    try { key = JSON.stringify(fields.map((f) => uniteLeft(f.battle))); } catch { key = ''; }
    if (key === this._uniteLeftKey) return;
    this._uniteLeftKey = key;
    this.markPublic();
  }
}
