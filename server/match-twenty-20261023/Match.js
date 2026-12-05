import {makeSquads} from '../../shared/teamRules-20261023.js';
import {withRelayBattle} from '../../shared/relayBattle-20261023.js';
import { BudgetManager } from './budget.js';
import { rollThiefRound } from '../../shared/randomMode.js';
import { variantRounds } from './../../shared/randomMode.js';
import { RANDOM_MODE } from './../../shared/randomMode.js';
import { FLOW_TICKER_PRIORITY } from './match/common.js';
const fail = (error, detail) => (detail ? { error, detail } : { error });
import { ERR } from './../../shared/constants.js';
const OK = Object.freeze({ ok: true });
// server/match/Match.js — the match & meta engine: state machine, timers, round loop, co-op orchestration,
// broadcasting views (DESIGN §6, §8). Rules are documented in the module headers of ./PlayerState.js, ./pool.js,
// ./board.js, ./bondsMeta.js, ./effectsMeta.js, ./choices.js, ./waves.js, ./unite.js, ./finalAssault.js,
// ./results.js, ./bot.js and in docs/META.md.
//
// ─────────────────────────────────────────────────────────────────────────────────────────────────────
// MATCH INTERFACE (platform contract: server/lobby.js ⇄ server/match/Match.js)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────
//
// new Match(opts)
//   opts.roomCode    string                     4-letter room code (logging only)
//   opts.mode        'solo' | 'coop'
//   opts.difficulty  'FUNNY'|'NORMAL'|'HARD'|'ABYSS'
//   opts.modeId      string                     modeIdFor(mode, difficulty), e.g. 'mode_multi_hard'
//   opts.aiPicksLast boolean (optional)         the co-op room option 「AI 队友最后选择」 (room.setAiPicksLast, GitHub #338):
//                                              the strategy and 机变 drafts put every human seat before every AI seat
//                                              (MatchPhases.humansFirst); only `true` turns it on; ignored in solo
//   opts.seats       Array<{ seat: 0..3, playerId: string, name: string, isBot: boolean, connected: boolean,
//                            loadout?: { [baseChessId]: { skill: index, module: uniEquipId|'none'|null } } | null,
//                            ops?: { [charId]: { potential: 1–6, cultivate: 0–3 } } | null,
//                            notOwned?: string[] | null,
//                            diy?: { [slotBaseId]: { charId, skillIndex, uniEquipId } } | null }>
//                    sorted by seat, 1–4 entries, ≥ 1 human; solo ⇒ exactly 1 human and no bots.
//                    Bot playerIds start with 'ai_'. Seat indexes may have gaps (e.g. seats 0 and 2).
//                    `loadout` (DESIGN §16, optional): the human's operator loadout, already checked by the lobby
//                    (shared/protocol.js checkLoadout); PlayerState re-checks it against opts.data and ignores it for bots.
//                    `ops` (0.2.2, optional): the human's per-operator 潜能 / 练度 (checkLoadoutOps; missing = 潜能 6, 精英2
//                    Lv.60 — the owner's decision of 2026-10-08), re-checked and changed like the loadout (INFO_CHECK);
//                    bots fight with the defaults.
//                    `notOwned` (0.2.0 补位, optional): the base chess ids the human marked as not owned (干员持有) — fixed
//                    for the match; those chess fight as their stand-ins (PlayerState setNotOwned; bots own everything).
//                    `diy` (0.2.0 自选编队, optional): the human's 自选 picks (shared/protocol.js checkDiyPicks) — fixed for
//                    the match; the slotted operators join the human's own shop (PlayerState setDiy / initDiyStock).
//   opts.kitted      string[] (optional)        the operators a 自选 slot may field in this room (the content set's
//                                              list, lobby.kittedFor). Absent on a vanilla match, so setDiy keeps
//                                              KITTED_CHARS and a normal match stays byte-identical. A modded room
//                                              always passes it (local match, match host, test journal / replay).
//   opts.spectators  string[] (optional)        the room's spectator seats (remake feature, community report #26;
//                                              server/lobby.js): never players — see addSpectator below
//   opts.hostId      string (optional)          the room's current host (server/lobby.js room.hostId): the executor a
//                                              bot layout rehearsal is delegated to (DESIGN §14, botRehearsalDelegate);
//                                              setHost follows a migration while the match runs
//   opts.seed        uint32                     master seed for all match randomness
//   opts.matchNo     integer ≥ 1 (optional)     the room's match number (lobby: room.matchCount + 1); with the seed it
//                                              makes this match's battleIds unique within the room (DESIGN §14)
//   opts.cs          string (optional)          the content hash of the room's content set (DESIGN §32,
//                                              server/plugins/identity.js; 64 hex digits): copied into every BattleSpec
//                                              as `cs` — the sim never reads it; absent (or malformed) ⇒ specs carry none
//   opts.vs          string (optional)          the room's visual set of cosmetic plugins (DESIGN §32.6; 64 hex digits):
//                                              copied into every BattleSpec as `vs` (replays name the art) — never read
//   opts.requireCs   boolean (optional)         a room with gameplay plugins (DESIGN §32.6; the lobby sets it, the match
//                                              then runs in a match host, server/match/host/): a b.result whose
//                                              `cs` is missing or not opts.cs is refused like an implausible one — the
//                                              server simulates that battle itself
//   opts.version     string (optional)          a non-default official version's registry id (DESIGN §35.23,
//                                              shared/versions.js; the lobby passes it for such a room only, the match
//                                              then runs in that version's match host on its data): this.version, the
//                                              test journal's init.options.version, the external AI's context.gameVersion,
//                                              m.public / m.result `version` (the page reads a replayed result with it).
//                                              Absent, unknown or 'act2autochess' ⇒ this.version null (the default)
//   opts.data        frozen game data (server/data.js getData()); may lack keys while data is generated
//   opts.log         { info, warn, error, debug }
//   opts.now         () => ms epoch             injectable clock (Date.now in production)
//   opts.send(playerId, msg) → boolean          unicast; never throws; silently drops for bots, disconnected
//                                              or departed players (they get a full resync on reconnect).
//                                              `b.snap` frames may be dropped under backpressure.
//   opts.broadcast(msg) → void                  to every connected, non-departed human of the room.
//   opts.onEnd(summary) → void                  call EXACTLY ONCE when the match is over, after m.result was
//                                              sent. The platform then (synchronously) returns the room to
//                                              LOBBY and (asynchronously, next macrotask) calls dispose().
//                                              `summary` is free-form JSON (kept as room.lastSummary).
//
// start()                   Called once, right after construction. Must broadcast the first m.public and send
//                           each human its m.private. May call onEnd synchronously (the platform copes).
// handle(playerId, msg)     A validated 'g.*' intent or client-side combat report 'b.progress' / 'b.result'
//                           (msg passed validateC2S; never 'g.leave', which the
//   → { ok: true }          platform turns into onLeave). Return { error: ERR code (shared/constants.js),
//   | { error, detail? }    detail?: string } to reject. Must not throw (if it does, the platform logs and
//                           replies ERR.INTERNAL). Replies ('ok'/'error' with rid) are sent by the platform.
// onDisconnect(playerId)    A human's socket dropped. The seat is kept; apply the auto-play policy.
// onReconnect(playerId)     The human is back (new socket with its token) or re-sent hello on a live socket
//                           (a resync request). May be called without a preceding onDisconnect. Resend full
//                           state: m.public, m.private and, if a battle is on (client-side combat), the
//                           b.start of the field the player is on / watching (server-run mode: m.field + b.snap).
// setLoadout(playerId, loadout, ops?) → { ok } | { error, detail? }   (DESIGN §16; optional for the platform) a new
//                           checked operator loadout (and its 潜能 / 练度 `ops`, 0.2.2) from room.loadout. Accepted only
//                           during INFO_CHECK (the briefing's 干员调配 entry); afterwards the match's loadout is locked
//                           (WRONG_PHASE). A room whose prepLoadout rule is prep also accepts one merge during PREP
//                           while that seat has not pressed 准备 (DESIGN §34.15).
// onLeave(playerId)         The human quit permanently (g.leave, room.leave, or the 10-minute reconnect
//                           window expired). They will never return under this playerId in this match;
//                           treat as quit (AI takes over / eliminated per DESIGN). No onDisconnect follows.
// dispose()                 Stop every timer/interval and release resources. Idempotent. After dispose the
//                           platform ignores send/broadcast/onEnd from this instance.
// addSpectator(id)          (optional for the platform) A spectator seat joined during the match, came back or asked
//                           for a resync: register it (idempotent) and resend what an ELIMINATED player watching sees —
//                           m.public and, while a battle runs, the b.start (watch) of the field it watches (default: the
//                           field of the player it follows — the one it last watched, else the first player still in;
//                           server-run mode: m.field + b.snap), in a prep phase that player's board (m.field prep), or
//                           m.result once ended. A spectator gets
//                           every broadcast through the platform, never an m.private / m.toast / m.unitStats, is never
//                           a field's player or authority, and is shown fields like an eliminated player in every phase.
//                           handle(id, msg) answers only its 'g.watch' (anything else → SPECTATOR; the platform routes
//                           nothing else of it).
// removeSpectator(id)       The spectator left (room.leave / g.leave, removed by the host, reconnect window expired).
// setHost(playerId)         The room's host changed (server/lobby.js migrateHost; optional for the platform): the
//                           current executor of a delegated bot rehearsal (opts.hostId / opts.botRehearsalDelegate) —
//                           a running task of the previous host falls back to the server, later ones ask the new host.
//
// Bot seats never produce intents or hooks: the match drives bots itself (server/match/bot.js).
// Messages the match emits are the S2C 'm.*' / 'b.*' frames of DESIGN §8.2 (room.* frames are platform-owned).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────
//
// Client-side combat (DESIGN §14; the default): every battle is described by a JSON BattleSpec (server/sim/spec.js).
// A normal field's owner (a connected human) simulates it in the browser and reports b.progress / b.result; a 联防 or
// boss pair field is simulated by its lowest-seat connected human (the other humans run display-only replicas).
// Bots, departed / disconnected players and fields without a connected human are simulated by the server: normal and
// 联防 fields headlessly at once (the result is released at the battle's natural end for the teammates' progress UI),
// boss fields in real time without snapshots (they share the pool). A silent authority (deadline = time limit + 15 s)
// or a disconnected one loses the field to the server, which re-simulates the spec; an implausible b.result is
// replaced by the server's own simulation (fields.js validateClientResult). The shared boss pool, the team LP and the
// overtime drain live here (b.pool ≤ 4 Hz, b.end; m.public follows a boss fight at ~1 Hz); the first end condition the
// server registers decides the Final Assault (pool 0 → victory, team LP 0 → defeat; nothing reported after a defeat is
// credited — _finalEnding, user playtest #6 item 5). No b.snap / b.ev is sent in
// this mode; g.watch hands out specs. battleIds are `<seed36>[-<matchNo36>].<round>.<seq>[.<fieldId>]` (≤ 64 chars):
// unique across the matches of a room, so a report that crossed into the next match is ignored like any stale one; a
// duplicate b.result (a browser re-sending one it believes lost) is answered ok and changes nothing.
// Bot layout rehearsals (opts.botRehearsalDelegate, off by default): a bot prep's candidate layouts go to the current
// host's browser as one b.rehearsal frame — its module Worker simulates them off the page's main thread with the same
// sim, seeds and scoring and answers b.rehearsalResult with the index of its pick (server/sim/rehearsal.js). A timeout,
// a host that changed / disconnected / left or a task this client cannot run makes the server simulate the very same
// candidates itself; the task is dropped either way, so a late answer is ignored (server/match/match/rehearsal.js).
// Solo pause (g.pause { on }, setPause): freezes the field clocks, result deadlines, server release timers, the boss
// clock and the server pacers; m.public.paused; resume shifts every clock / deadline by the pause.
// Live LP (user playtest #3 item 2): during COMBAT / 联防 m.public players[].pendingLp = min(lpCapPerRound, the counted
// leaks of the player's own battle so far) (_pendingLpView; omitted when 0) — the teammates' rows of the team panel
// show lp − pendingLp; the settlement lands with the SETTLE view, where it is gone. 联防 (user playtest #6 item 7): a
// leaker's players[].uniteLeft = its enemies still standing on the 联防 field (not spawned yet, alive, or through again;
// uncapped, live: the authority's b.progress `left`, the server-run timeline or battle; exact once the field has its
// result — _uniteLeft) and pendingLp = min(lpCapPerRound, uniteLeft): the counter falls as the helpers kill them (and
// rises when one of them splits or summons — the children are billed to the same leaker).
// User playtest #4: a match with a single human (独立模拟, or a 同盟 room started alone / with AI teammates) times no
// phase outside its battles (soloUntimed); the co-op strategy draft has ONE countdown — BAND_TURN_SECONDS per turn,
// published as m.public.deadline — AI seats pick at once and a turn that runs out takes the highlighted strategy
// (g.bandFocus → timeoutBand); g.unitStats answers m.unitStats: the stats the board's units start their next battle with.
//   opts.clientCombat  default true (env SP_COMBAT=server → false: the legacy server-run + snapshot streaming mode)
//   opts.verify        'off' | 'sample' | 'all' (env SP_VERIFY, default 'off'): re-simulate accepted client results
//                      ('sample': ~1 in 8, in later slices, mismatches logged; 'all': before accepting — the
//                      server's result wins on a mismatch)
//
// Engine-only extra options (tests / tools; the lobby never passes them):
//   opts.scheduler     RealScheduler (default, uses opts.now) | VirtualScheduler (./scheduler.js)
//   opts.registry      MetaRegistry (default: built-ins + content, ./effectsMeta.js getDefaultRegistry())
//   opts.BattleClass   Battle implementation (default server/sim/Battle.js; tests inject test/match/fakeBattle.js)
//   opts.battleContent 'full' | 'generic' | 'none' (sim content mode, default 'full')
//   opts.timerScale    multiplier on every real-time phase timer (default 1)
//   opts.combatSpeed   game seconds per real second while battles run in real time (default 2, the forced 2×)
//   opts.botRehearsal  candidate layouts a bot simulates per prep before placing (default 3, 0 = heuristic only;
//                      a whole battle per candidate: ~20–300 ms of CPU each, see server/match/bot.js createRehearsal)
//   opts.botStrategy  a registered ID or trusted server-side strategy object; defaults to SP_BOT_STRATEGY / 'legacy'
//   opts.botSliceMs    wall-clock ms of rehearsal per scheduler callback (default 8 with a real scheduler, unbounded
//                      with a virtual one); the rest runs in later callbacks (scheduleBotPrep)
//   opts.botRehearsalDelegate  offer each bot prep's layout rehearsal to the current host's browser instead (DESIGN §14;
//                      default off, env SP_BOT_REHEARSAL=host; MatchRehearsal — the server simulates a rehearsal the
//                      host did not answer with the same candidates, seeds and scoring)
//   opts.botRehearsalDelegateMs  wall-clock ms the host has to answer a delegated rehearsal (default 3000) — never an
//                      extension of the phase: the prep deadline stays the phase's own (MatchPrep.endPrep)
//   opts.headlessSliceMs  wall-clock ms per callback of a server-run normal / 联防 field (client-side combat: bots,
//                      takeovers, result verification; default 8 with a real scheduler, at once with a virtual one)
// Seats may be all bots (tools/matchrun.mjs); the lobby always has ≥ 1 human.
//
// Diagnostics: m.errors / m.errorCount (engine), m.dispatcher.errors / .errorsByKey (meta handlers), m.simErrors
// (count reported by battle results) and m.simErrorLog (Map key → { label, who, message, stack, battles, count }
// of the unique errors each finished battle recorded in battle.errors). tools/matchrun.mjs --errors prints them.
//
// Disconnect / leave policy (research 06 §10.3 + DESIGN §6.6):
//   * disconnected human: the seat keeps playing its last lineup; draft turns and prep auto-resolve at their
//     deadlines (band → 华法琳, 机变 → a random remaining card, prep → auto-ready with temp auto-resolved). Nothing is
//     bought for them unless they toggled "AI 托管" (g.autoplay { on: true }), which lets the bot play the seat.
//   * departed human (onLeave): 中途退出 counts as elimination (research 00-INDEX §3, 01 §9, 06 §7 / §10.3) — every
//     copy the seat holds returns to the shared pool at once, the seat leaves the round loop, the Final Assault
//     pairing and the boss pool; its own running normal battle is force-ended. The seat shows status 'left'. When no
//     human is left at all the match ends ('abandoned'); when nobody alive is left it ends as 'eliminated'.
//
// Code layout: this file keeps the constructor (options, seats, the per-match setup, the state fields); the methods
// live in server/match/match/, one module per concern, and are installed on Match.prototype below in a fixed order,
// with the descriptors of class methods (non-enumerable; `this` is the match, subclasses and `super` calls work as
// before):
//   platform.js      the interface above: start, handle, setLoadout, disconnect / reconnect / resync, leave, dispose
//   infra.js         error isolation, timers and the phase deadline, player lists, bonds in the pool, deploy field,
//                    meta dispatch
//   messaging.js     send / broadcast / toasts / tickers, dirty marks, flush (m.private per player, m.public throttled)
//   views.js         m.public (statuses, field progress, pendingLp / uniteLeft), the nextEnemies preview, the prep
//                    scout's m.field
//   watch.js         spectator seats, g.watch, who is shown which field, resend on reconnect, prep-scout pushes
//   intents.js       the g.* / b.* router, emotes, AI 托管, g.unitStats
//   pause.js         the solo pause
//   phases.js        INFO_CHECK, BAND_DRAFT (the strategy draft), BATTLE_CHECK, ROUND_START
//   spDraft.js       SP_DRAFT (机变) and the rolls the meta effects ask for (bounties, item ids, pools)
//   prep.js          PREP: its start, the AI seats' sliced preps, Ready, the deadline, its end
//   combat.js        battle construction, COMBAT (both modes), the per-field results, then 联防 or SETTLE
//   clientCombat.js  client-side combat bookkeeping: field records, the field clock, authority, b.start, result
//                    deadlines and releases, server runs, field completion
//   rehearsal.js     the bot layout rehearsal delegated to the current host's browser: the b.rehearsal task, its answer,
//                    its timeout and the server takeover (DESIGN §14)
//   reports.js       b.progress / b.result (validation, held boss results), SP_VERIFY
//   unitePhase.js    联防 (UNITE) in both modes and the leakers' live counts
//   bossRounds.js    FINAL_ASSAULT / HIDDEN_CORE: boss fields, the shared pool, plausibility budgets, the boss clock,
//                    b.pool, the merged team LP, overtime, bounties after a boss field
//   settle.js        SETTLE and RESULT
//   common.js        what the modules share (FLOW_TICKER_PRIORITY, DELAYS, BAND_TURN_SECONDS — re-exported here, OK,
//                    fail, BOSS_CLOCK_MS)

import { PHASE, modeIdFor } from '../../shared/constants.js';
import { isContentHash } from '../../shared/plugins/identity.js';
import { DEFAULT_VERSION, versionById } from '../../shared/versions.js';
import { Battle as BaseBattle } from '../sim/Battle.js';
const Battle=withRelayBattle(BaseBattle);
import { DataSource } from '../sim/simdata.js';
import { createRng, deriveSeed } from '../sim/rng.js';
import { GameData } from './gamedata.js';
import { RealScheduler } from './scheduler.js';
import { SharedPool, SharedItemPool, drawDisabledBonds } from './pool.js';
import { PlayerState } from './PlayerState.js';
import { EffectDispatcher, getDefaultRegistry } from './effectsMeta.js';
import { setupMatchWaves } from './waves.js';
import { getBotStrategy } from './botStrategies.js';
import { GAME_SPEED, HEADLESS_SLICE_MS } from './fields.js';
import { MatchPlatform } from './match/platform.js';
import { MatchInfra } from './match/infra.js';
import { MatchMessaging } from './match/messaging.js';
import { MatchViews } from './match/views.js';
import { MatchWatch } from './match/watch.js';
import { MatchIntents } from './match/intents.js';
import { MatchPause } from './match/pause.js';
import { MatchPhases } from './match/phases.js';
import { MatchSetupVote } from './match/setupVote.js';
import { MatchSpDraft } from './match/spDraft.js';
import { MatchPrep } from './match/prep.js';
import { MatchCombat } from './match/combat.js';
import { MatchClientCombat } from './match/clientCombat.js';
import { MatchRehearsal, REHEARSAL_ANSWER_MS } from './match/rehearsal.js';
import { MatchReports } from './match/reports.js';
import { MatchUnite } from './match/unitePhase.js';
import { MatchBoss } from './match/bossRounds.js';
import { MatchSettle } from './match/settle.js';
import { setupCrisis, crisisPlayers, crisisSeasonSetup } from './crisis.js';
import { installTestTrace } from './testTrace.js';
import { MatchTestCommands } from './match/testCommands.js';
import { MatchOffers } from './match/offers.js';
import { createExternalAI } from './llmGate.js';

export { FLOW_TICKER_PRIORITY, DELAYS, BAND_TURN_SECONDS } from './match/common.js';

const BOT_REHEARSAL_DEFAULT = 3;
/** Wall-clock ms of bot layout rehearsal per scheduler callback (real time; virtual time runs it in one go). */
const BOT_SLICE_MS = 8;
const env = (k) => (typeof process !== 'undefined' && process.env ? process.env[k] : undefined);
/** Default combat mode: client-side unless SP_COMBAT=server. */
const envClientCombat = () => String(env('SP_COMBAT') || '').toLowerCase() !== 'server';
/** SP_VERIFY → 'off' | 'sample' | 'all'. */
export function parseVerify(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'all' || s === 'sample' ? s : 'off';
}
/** Default of the bot rehearsal delegation: off — SP_BOT_REHEARSAL=host offers it to the room's host (DESIGN §14). */
const envBotRehearsal = () => String(env('SP_BOT_REHEARSAL') || '').trim().toLowerCase() === 'host';
const noopLog = { info() {}, warn() {}, error() {}, debug() {} };

const dsCache = new WeakMap();
function dataSourceFor(data) {
  if (!data || typeof data !== 'object' || !data.chess) return undefined;
  let ds = dsCache.get(data);
  if (!ds) { ds = new DataSource(data, null); dsCache.set(data, ds); }
  return ds;
}

export class Match {
  /** @param {object} opts see MATCH INTERFACE above */
  constructor(opts) {
    if (!opts || !Array.isArray(opts.seats) || opts.seats.length === 0) throw new TypeError('Match: seats required');
    if (typeof opts.send !== 'function' || typeof opts.broadcast !== 'function' || typeof opts.onEnd !== 'function') {
      throw new TypeError('Match: send/broadcast/onEnd callbacks required');
    }
    this.opts = opts;
    this.roomCode = opts.roomCode ?? '----';
    this.mode = opts.mode === 'solo' ? 'solo' : 'coop';
    this.difficulty = opts.difficulty;
    /** 随机模式 (娱乐模式, shared/randomMode.js): every new behaviour sits behind this flag */
    this.random = !!opts.random;
    /** 随机模式分支（shared/randomMode.js variantRounds）：blitz 快速突袭 9 回合 / endurance 持久鏖战 13 回合。 */
    this.variant = opts.variant === 'endurance' || opts.variant === 'marathon' ? opts.variant : 'blitz';
    /** 无限火力 输出预算/复活/护盾管理器（server/match/budget.js）。 */
    this._rmBudgetMgr = this.random ? new BudgetManager(this) : null;
    /** 本局的回合结构（variantRounds(this.variant)：totalRounds / spRounds / enemies / leaders）。 */
    this.rmRounds = variantRounds(this.variant);
    this.modeId = opts.modeId || modeIdFor(this.mode, opts.difficulty);
    this.seed = (Number(opts.seed) >>> 0) || 1;
    this.log = opts.log || noopLog;
    this.sendFn = opts.send;
    this.broadcastFn = opts.broadcast;
    this.onEndFn = opts.onEnd;
    this.data = opts.data && typeof opts.data === 'object' ? opts.data : {};
    if (this.data.config?.version && !Object.hasOwn(this.data.config.modes || {}, this.modeId)) {
      throw new RangeError(`Match: mode ${this.modeId} is unavailable in ${this.data.config.version.id}`);
    }
    /** the room's content hash (opts.cs, DESIGN §32): every BattleSpec carries it */
    this.cs = isContentHash(opts.cs) ? opts.cs : null;
    /** the room's visual set (opts.vs, DESIGN §32.6): every BattleSpec names it */
    this.vs = isContentHash(opts.vs) ? opts.vs : null;
    /** a room with gameplay plugins (opts.requireCs): a client result must name this match's cs (reports.js) */
    this.requireCs = opts.requireCs === true && !!this.cs;
    /** a non-default official version's id (opts.version, DESIGN §35.23), else null (the default, act2autochess) */
    this.version = typeof opts.version === 'string' && opts.version !== DEFAULT_VERSION && versionById(opts.version) ? opts.version : null;
    // [ASSUMED] Only an array is a content list. Omitting the key (every vanilla match) leaves setDiy on KITTED_CHARS.
    // A copy so a caller's freeze or later mutation cannot change the check, and so the key stays off public views.
    if (Array.isArray(opts.kitted)) this.diyKitted = Object.freeze(opts.kitted.filter((id) => typeof id === 'string'));
    // The room's rule switches (DESIGN §34.15). Omitted on a vanilla match, so its own keys stay the same.
    if (opts.rules && typeof opts.rules === 'object' && !Array.isArray(opts.rules)) this.rules = Object.freeze({ ...opts.rules });
    /**
     * The interaction windows this match's content set declares (PLUGIN API v2, docs/PLUGINS.md §10b): the normalized
     * `offers` of the plugins the host installed, handed in as `opts.offers` before construction so test journals
     * and both host transports capture the same declaration snapshot. `[]` for every match whose set declares none, and then
     * no window code ever runs (MatchOffers.openOfferWindow returns before it touches the phase).
     * @type {object[]}
     */
    this.offers = Array.isArray(opts.offers) ? opts.offers : [];
    /** @type {any[]} the windows open right now (MatchOffers) */
    this.offerWin = [];
    /** @type {Map<object, any>} window → its deadline timer (tracked so dispose cancels it) */
    this._offerTimers = new Map();
    /** what runs once the last open window closes (a held-back round start / prep) */
    this._offerResume = null;
    /** window sequence (diagnostics and messages) */
    this.offerSeq = 0;
    this.gd = new GameData(this.data, this.modeId);
    // 随机模式 (娱乐模式): rewrite the round structure to the variant's layout (shared/randomMode.js
    // variantRounds — blitz 9 rounds / endurance 13) — lastRound / bossRound, no Hidden Core, 机变 spRounds,
    // per-round enemy HP/ATK ladder. endurance 的领袖表独立（R3–R12）。
    if (this.random) this.gd.applyRandomRounds(this.rmRounds.enemies, RANDOM_MODE.rounds.finalBossWeights, RANDOM_MODE.rounds.finalBossHp,
      { leaders: this.rmRounds.leaders, defResMul: RANDOM_MODE.rounds.defResMul, combatTimeBonus: RANDOM_MODE.rounds.combatTimeBonus, totalRounds: this.rmRounds.totalRounds });
    if (!this.difficulty) this.difficulty = this.gd.difficulty;
    this.isSolo = this.mode === 'solo' || this.gd.isSolo;
    /** 危机合约 (server/match/crisis.js): the room's checked tags and their numbers, null for any other match */
    this.crisis = setupCrisis(this);
    /** 「AI 队友最后选择」 (opts.aiPicksLast, GitHub #338): humans draft before AI seats (MatchPhases.humansFirst) */
    this.aiPicksLast = !this.isSolo && opts.aiPicksLast === true;
    this.allowDuplicateStrategies = !this.isSolo && opts.allowDuplicateStrategies === true;
    this.ownsScheduler = !opts.scheduler;
    this.sched = opts.scheduler || new RealScheduler({ now: opts.now || Date.now, onError: (e) => this.reportError('timer', e) });
    this.registry = opts.registry || getDefaultRegistry();
    this.dispatcher = new EffectDispatcher(this, this.registry);
    this.BattleClass = typeof opts.BattleClass === 'function' ? opts.BattleClass : Battle;
    this.battleContent = opts.battleContent || 'full';
    this.timerScale = Number.isFinite(opts.timerScale) && opts.timerScale >= 0 ? opts.timerScale : 1;
    this.gameSpeed = Number.isFinite(opts.combatSpeed) && opts.combatSpeed > 0 ? Math.min(opts.combatSpeed, 200) : GAME_SPEED;
    /** layouts a bot rehearses per prep with the real simulation (bot.js; 0 = heuristic placement only) */
    this.botRehearsal = Number.isInteger(opts.botRehearsal) && opts.botRehearsal >= 0 ? Math.min(opts.botRehearsal, 8) : BOT_REHEARSAL_DEFAULT;
    this.bot = getBotStrategy(opts.botStrategy ?? env('SP_BOT_STRATEGY'));
    /** wall-clock budget of one rehearsal slice (scheduleBotPrep) */
    this.botSliceMs = Number.isFinite(opts.botSliceMs) && opts.botSliceMs > 0 ? opts.botSliceMs : this.sched.virtual ? Infinity : BOT_SLICE_MS;
    /**
     * Offer a bot's layout rehearsal to the current host's browser (DESIGN §14): `opts.botRehearsalDelegate`, default
     * off, env SP_BOT_REHEARSAL=host. The server simulates a rehearsal the host did not answer (see MatchRehearsal).
     */
    this.botRehearsalDelegate = opts.botRehearsalDelegate != null ? !!opts.botRehearsalDelegate : envBotRehearsal();
    /** wall-clock ms the host has to answer a delegated rehearsal (engine option: tests shorten it) */
    this.botRehearsalDelegateMs = Number.isFinite(opts.botRehearsalDelegateMs) && opts.botRehearsalDelegateMs > 0 ? opts.botRehearsalDelegateMs : REHEARSAL_ANSWER_MS;
    /** the room's current host (opts.hostId; server/lobby.js room.hostId — setHost follows a migration) */
    this.hostId = typeof opts.hostId === 'string' ? opts.hostId : null;
    /**
     * Match test mode (DESIGN §34.8 phase 2). opts.test is only forwarded for a room created with the flag.
     * The extra state exists only then, and public / result views omit the keys while this is false, so a
     * normal match stays byte-identical.
     */
    this.test = opts.test === true;
    this.voteTest = this.test && opts.voteTest === true;
    if (this.test) {
      /** phase deadlines are armed. false holds the callback (g.test timers) instead of scaling time to 0. */
      this.testTimers = true;
      /** successful g.test commands this match (m.result.testActions) */
      this.testActions = 0;
      /** @type {{ seq: number, playerId: string, cmd: string, args: object, at: number, ok: boolean, code?: string }[]} */
      this.testLog = [];
      /** @type {Map<string, number[]>} command → scheduler timestamps inside the rate window */
      this._testRate = new Map();
      this._testSeq = 0;
      /** the phase callback held while testTimers is false */
      this._testHeld = null;
      /** the last callback setDeadline armed, so timers can be turned off mid-phase */
      this._testArmed = null;
      /** false once the input journal stops logging (the replay decoder's line cap) */
      this.testReplayable = true;
      /** replay: stop a sliced callback after this many steps; null while recording */
      this._testSliceBudget = null;
      /** steps taken by the timer callback now running (the journal's `steps`) */
      this._testSliceCount = 0;
    }
    /** @type {Map<string, { id: string, job: any, executor: string, timer: any }>} delegated rehearsals in flight */
    this._rehearsalTasks = new Map();
    this._rehearsalSeq = 0;
    /** how this match's delegated rehearsals ended (the log lines above; the tests read it) */
    this.rehearsalStats = { delegated: 0, answered: 0, takeovers: 0 };
    /**
     * The server's own simulation pool (server/workers/roomPool.js), or null when the operator started none. It is a
     * placement decision only: `poolRehearsal` submits the same candidates the local run would simulate and falls back
     * to simulating them here whenever the pool is absent, busy or broken.
     */
    this.simPool = opts.simPool || null;
    /** how the bot rehearsals that were offered to `simPool` ended — separate from rehearsalStats (its keys are asserted) */
    this.rehearsalPoolStats = { pooled: 0, accepted: 0, fallbacks: 0 };
    this.ds = dataSourceFor(this.data);
    /** client-side combat (DESIGN §14) — see the header */
    this.clientCombat = opts.clientCombat != null ? !!opts.clientCombat : envClientCombat();
    this.verifyMode = parseVerify(opts.verify ?? env('SP_VERIFY'));
    /** wall-clock ms per slice of a server-run normal / 联防 field (virtual time: at once) */
    this.headlessSliceMs = Number.isFinite(opts.headlessSliceMs) && opts.headlessSliceMs > 0 ? opts.headlessSliceMs : this.sched.virtual ? Infinity : HEADLESS_SLICE_MS;
    this.verifyStats = { checked: 0, mismatches: 0, rejected: 0, takeovers: 0 };
    this._battleSeq = 0;
    /** solo pause (g.pause, DESIGN §14): the field clocks / deadlines are frozen while true (m.public.paused) */
    this.paused = false;
    this._pausedAt = 0;
    /** 战斗 2 倍速投票（g.speedVote）：投了同意的真人玩家；_speedBoosted = 当前 gameSpeed 已 ×2 */
    this.speedVotes = new Set();
    this._speedBoosted = false;
    /** real ms spent paused this match (diagnostics) */
    this.pausedMs = 0;
    /** boss rounds (client-side combat): the throttled m.public refresh (_bossPublic) */
    this._bossPubTimer = null;
    this._bossPubAt = -Infinity;
    this._bossClockOn = false;
    /**
     * battleId prefix (DESIGN §14): the seed (+ the room's match number) — a b.progress / b.result that crossed into the
     * next match of the room (the same socket, the same field ids) never names a battle of this match.
     */
    this.battlePrefix = `${this.seed.toString(36)}${Number.isInteger(opts.matchNo) && opts.matchNo > 0 ? `-${opts.matchNo.toString(36)}` : ''}`;
    this._progressTimer = null;
    this._bossClock = null;
    this._lastPoolAt = -Infinity;
    this._poolTimer = null;
    this._lastPoolKey = '';
    this.pacer = null;

    const rng = (name) => createRng(deriveSeed(this.seed, name));
    this.rngSetup = rng('setup');
    this.rngShop = rng('shop');
    this.rngWaves = rng('waves');
    this.rngDraft = rng('draft');
    this.rngBots = rng('bots');
    this.rngMeta = rng('meta');
    /** 随机模式: 每回合效果的独立随机流（服务端抽取，联机一致） */
    this.rngRandom = rng('randomMode');
    /** 随机模式: R3–R8 悬赏 BOSS 领袖的抽取流（独立，不扰动波次/效果流） */
    this.rngLeader = rng('randomLeader');
    const thiefRounds = Array.from({ length: this.gd.lastRound }, (_, i) => i + 1)
      .filter(r => r !== this.gd.bossRound && r !== this.gd.hiddenRound);
    this._rmThiefRound = this.random ? rollThiefRound(rng('randomThief'), thiefRounds) : null;


    // 随机模式 runtime (shared/randomMode.js): the current round effect + its scratch state (_rmStatMul …)
    this._rmEffect = null;
    this._rmStatMul = null;
    this._rmAllyAspd = 0;
    this._rmEnemyAspd = 0;
    this._rmEnemyMoveMul = 1;
    this._rmItemShop = false;
    this._rmBondDoubleBefore = null;
    /** 随机模式: R3–R8 悬赏 BOSS 不重复抽取队列（首次需要时用 rngLeader 洗牌整池） */
    this._rmLeaderQueue = null;
    /** @type {Map<string, PlayerState>} */
    this.players = new Map();
    const seen = new Set();
    for (const s of opts.seats) {
      if (!s || typeof s.playerId !== 'string' || seen.has(s.playerId)) continue;
      seen.add(s.playerId);
      this.players.set(s.playerId, new PlayerState(this, s));
    }
    if (!this.players.size) throw new TypeError('Match: seats required');
    crisisPlayers(this);
    this.order = [...this.players.values()].sort((a, b) => a.seat - b.seat);
    this.crisisBossEntryCount = this.crisis ? this.order.length : null;
    // shared pool size for teams beyond 4 (room.setMaxSeats, 2026-10-12): GameData.poolCopies × max(1, players / 4)
    this.gd.seatScale = this.isSolo ? 1 : Math.max(1, this.players.size / 4);
    /**
     * Spectator seats (opts.spectators / addSpectator): playerId → a stand-in every watch path treats like an eliminated
     * human (alive false; no PlayerState, never a field's player or authority).
     * @type {Map<string, { playerId: string, isBot: false, left: false, alive: false, connected: true, spectator: true }>}
     */
    this.spectators = new Map();
    for (const id of Array.isArray(opts.spectators) ? opts.spectators : []) this._spectator(id);
    /**
     * Exactly one human seat at the start (独立模拟, or a 同盟 room started alone / with AI teammates only): nobody waits
     * on anybody, so no phase outside a battle is timed — soloUntimed (user playtest #4 item 3). The mode's own rules
     * (draft order and skip, 6 机变 cards, 联防 …) stay.
     */
    this.loneHuman = this.order.filter((p) => !p.isBot).length === 1;

    // per-match setup (DESIGN §6.5)
    const setup = setupMatchWaves(this.gd, this.rngSetup);
    this.stageId = setup.stageId;
    this.stage = this.stageId ? this.gd.stage(this.stageId) : null;
    this.factions = setup.factions;
    this.bossId = setup.bossId;
    this.hiddenBossId = setup.hiddenBossId;
    // 危机合约 下半: the season's fixed leaders (server/match/crisis.js)
    crisisSeasonSetup(this);
    const bans = drawDisabledBonds(this.gd, this.rngSetup);
    this.disabledBonds = bans.drawn;
    this.staticInactiveBonds = bans.staticOff;
    this.bannedChess = bans.banned;
    this.rules20261022 = true;
    this.rules20261023 = opts.twentyRules === true;
    this.squads = this.rules20261023 ? makeSquads(this.order) : [];
    this.pool = new SharedPool(this.gd, { banned: bans.banned, unlimited: this.random });
    this.itemPool = new SharedItemPool(this.gd, () => this.order);
    // 自选编队 (0.2.0): each human's slotted DIY pieces get their own stock — none for one whose bonds are all off this
    // match (player/diy.js initDiyStock); no randomness is drawn here
    const off = new Set([...bans.drawn, ...bans.staticOff]);
    for (const ps of this.order) ps.initDiyStock(off);

    this.phase = PHASE.LOBBY;
    this.round = 0;
    this.deadline = 0;
    /** Final Assault / Hidden Core: ms epoch when the overtime drain starts (m.public.overtimeAt) */
    this.overtimeAt = 0;
    this.uidSeq = 0;
    this.ended = false;
    this.disposed = false;
    this.startedAt = this.sched.now();
    /** @type {Set<any>} */
    this._timers = new Set();
    this._phaseTimer = null;
    this._infoAdvanceTimer = null;
    this.setupRevision = 0;
    this.setupVote = null;
    this._setupVoteSeq = 0;
    /** @type {Map<string, number>} last accepted 重刷本局 start per seat (30 s cooldown; DESIGN §28.21) */
    this._rerollStartAt = new Map();
    this._turnTimer = null;
    this._pubDirty = false;
    this._pubTimer = null;
    this._lastPubAt = -Infinity;
    this._lastPubJson = '';
    /** @type {Set<PlayerState>} */
    this._privDirty = new Set();
    this.errors = [];
    this.errorCount = 0;
    this.simErrors = 0;
    /** @type {Map<string, { label: string, who: string, message: string, stack: string|null, battles: number, count: number }>} */
    this.simErrorLog = new Map();
    this._prepEndQueued = false;

    this.draft = null;
    this.sp = null;
    this.wave = null;
    this.bossWaves = null;
    this.bossPairs = null; // drawn for the Final Assault, drawn anew for the Hidden Core (GitHub #845, DESIGN §35.27)
    this.bossPairsRound = null; // the round whose first plan drew bossPairs (a re-plan after a departure keeps them)
    this.fields = [];
    this.runner = null;
    /** playerId → fieldId */
    this.watchers = new Map();
    /**
     * Watch preference (community report of 2026-10-06, item 56; the idea of PR #189): viewer playerId → the player it
     * last chose to watch with a manual g.watch. Every phase reset starts an eliminated human or a spectator seat on that
     * player again (its prep board, its battle field) — else the first player still in — instead of its own empty board.
     */
    this.watchPref = new Map();
    this.lastResults = new Map();
    this.unitePlan = null;
    /** 联防 outcome for the SETTLE view: { through, helpers, leakers, losses } (settle()), null when no 联防 resolved */
    this.uniteResultView = null;
    /** server-run 联防: the leakers' counts last published (_uniteTick) */
    this._uniteLeftKey = null;
    /** 联防: { plan, bounds } — per leaker the most survivors settlement can bill (_uniteLeft's clamp) */
    this._uniteBounds = null;
    this.teamLp = null;
    this.bossPool = null;
    this.hiddenLayerSum = 0;
    this.hiddenReached = false;
    this.outcome = null;
    this._turnToken = 0;
    // [ASSUMED] A real scheduler keeps the 8 ms bot and headless slices, including a test match,
    // so one callback cannot run to HARD_CAP_SECONDS. Virtual time stays unbounded (the defaults
    // above). The input journal records the steps that callback took; replay stops there.
    this.externalAI = createExternalAI(this, opts);
    if (this.test && opts.journal !== false) installTestTrace(this, opts);
  }


  _fillBandDraftTurn(d, ps) {
    const r1 = d.picks;
    if (!r1[ps.playerId]) {
      const id = this.defaultBand(ps.playerId);
      r1[ps.playerId] = id;
      ps.bandId = id;
      ps.lp = this.gd.startLp(id);
    }
    if (d.picks2 && !d.picks2[ps.playerId]) {
      const id2 = this.defaultBand(ps.playerId);
      d.picks2[ps.playerId] = id2;
    }
    this._setBands(ps);
  }

  _setBands(ps) {
    const d = this.draft;
    if (!d) return;
    if (d.rounds > 1) {
      const ids = this._bandIdsOf(d, ps.playerId);
      ps.bandIds = ids.slice();
      ps.bandId = ids[0] ?? null;
      ps.lp = Math.max(...ids.map((id) => this.gd.startLp(id)));
      return;
    }
    const id = d.picks[ps.playerId];
    ps.bandId = id ?? null;
    ps.bandIds = id ? [id] : [];
    if (id) ps.lp = this.gd.startLp(id);
  }

  _bandIdsOf(d, playerId) {
    const out = [];
    if (d.picks[playerId]) out.push(d.picks[playerId]);
    if (d.picks2 && d.picks2[playerId]) out.push(d.picks2[playerId]);
    return out;
  }

  _bandPicksOf(d, playerId) {
    const n = (d.picks[playerId] ? 1 : 0) + (d.picks2 && d.picks2[playerId] ? 1 : 0);
    return { n, done: n >= d.rounds };
  }

  _bandDraftMaps(d) {
    const second = d.rounds > 1 && d.round > 1;
    return { map: second ? d.picks2 : d.picks, second };
  }

  _applyEvolutionCard(ps, card) {
    const ev = RANDOM_MODE.evolution;
    if (card.id === 'rm_evo_layers') {
      let n = 0;
      for (const [bondId, b] of Object.entries(ps.bonds || {})) {
        if (!b || !b.active) continue;
        const before = ps.layers[bondId] || 0;
        if (before <= 0) continue;
        ps.layers[bondId] = Math.max(before, Math.floor(before * ev.layersMul));
        n++;
      }
      if (n) { ps.recompute(); this.toast(ps, 'info', `层数共鸣：${n} 个已激活盟约层数 ×${ev.layersMul}`); }
      return;
    }
    if (card.id === 'rm_evo_lp') {
      ps.lp += ev.lpGain;
      ps.dirty();
      this.toast(ps, 'info', `生机坚壁：基地生命值 +${ev.lpGain}`);
      this.tickerText(`${ps.name}博士阶段质变：生机坚壁（生命 +${ev.lpGain}）`, FLOW_TICKER_PRIORITY);
      return;
    }
    if (card.id === 'rm_evo_armory') {
      let n = 0;
      for (let i = 0; i < ev.armoryCount; i++) {
        const tier = this.rngShop() < 0.5 ? 5 : 6;
        const list = this.gd.shopItemsByTier[tier] && this.gd.shopItemsByTier[tier].length ? this.gd.shopItemsByTier[tier] : this.gd.shopItemsByTier[4] || [];
        if (!list.length) break;
        const id = list[Math.floor(this.rngShop() * list.length)];
        try { if (ps.acquireItem(id, { source: 'randomMode:armory' })) n++; } catch { /* full: overflow rules apply */ }
      }
      // 溢出的装备进了暂存——把常驻手牌位里能回流的搬回去（temp 永不为「等待中的首位」，audit 不变量）
      ps._absorbTempIntoHand();
      this.toast(ps, 'info', `军备充盈：塞入 ${n} 件 5/6 阶高阶装备`);
      this.tickerText(`${ps.name}博士阶段质变：军备充盈（+${n} 件高阶装备）`, FLOW_TICKER_PRIORITY);
      return;
    }
    if (card.id === 'rm_evo_sync') {
      // 【盟约同调】：层数最低的核心盟约同步为已激活盟约中的最高层数（自动选取受益者，无需二次弹窗）
      const actives = Object.entries(ps.bonds || {}).filter(([, b]) => b && b.active).map(([id]) => id);
      const core = actives.filter((id) => this.gd.bondIds && this.gd.bondIds.includes(id));
      if (core.length < 2) { this.toast(ps, 'warn', '盟约同调：激活的核心盟约不足 2 个，效果落空'); return; }
      let hi = 0;
      for (const id of core) hi = Math.max(hi, ps.layers[id] || 0);
      let lowId = null, low = Infinity;
      for (const id of core) {
        const v = ps.layers[id] || 0;
        if (v < low) { low = v; lowId = id; }
      }
      if (!lowId || hi <= low) { this.toast(ps, 'info', '盟约同调：各核心盟约层数已一致，效果落空'); return; }
      const name = this.gd.bond(lowId)?.name || lowId;
      const before = low;
      ps.layers[lowId] = hi;
      ps.recompute();
      this.toast(ps, 'info', `盟约同调：【${name}】层数 ${before} → ${hi}（同步最高盟约）`);
      this.tickerText(`${ps.name}博士阶段质变：盟约同调（${name} ${before}→${hi}）`, FLOW_TICKER_PRIORITY);
    }
  }

  enterEvolution() {
    const alive = this.alivePlayers();
    if (!alive.length) { this.enterPrep(); return; }
    const cards = this._rmEvolutionCards();
    this.phase = PHASE.SP_DRAFT;
    const order = alive.map((p) => p.playerId);
    // untimed: solo and any single-human match; the co-op order stays
    const untimed = this.soloUntimed;
    this.sp = { family: 'evolution', name: '阶段质变', desc: `第 ${this.round} 回合阶段质变：三选一（各自独立选择）`, eventId: null, cards,
      order, idx: 0, picks: {}, taken: {}, untimed, turnDeadline: 0, evolution: true };
    this.setDeadline(0);
    this.startSpTurn();
    this.markPublic();
  }

  _rmEvolutionCards() {
    const ev = RANDOM_MODE.evolution;
    const cards = [
      { idx: 0, kind: 'evolution', id: 'rm_evo_layers', name: '层数共鸣', desc: `场上所有已激活盟约层数变为当前的 ${ev.layersMul} 倍。`, tier: null },
      { idx: 1, kind: 'evolution', id: 'rm_evo_lp', name: '生机坚壁', desc: `基地生命值直接 +${ev.lpGain} 点（可突破初始上限）。`, tier: null },
      { idx: 2, kind: 'evolution', id: 'rm_evo_armory', name: '军备充盈', desc: `整备栏直接塞满随机 5 阶与 6 阶的高阶装备（超出空间进入暂存）。`, tier: null },
    ];
    // 【盟约同调】（第 4 选项，evolution.syncEnabled）：另一个核心盟约的层数同步为自己已激活盟约中的最高层数
    if (ev.syncEnabled) {
      cards.push({ idx: 3, kind: 'evolution', id: 'rm_evo_sync', name: '盟约同调', desc: '选择一个核心盟约：其层数同步为你当前已激活盟约中的最高层数（随后逐个弹出选择）。', tier: null });
    }
    return cards;
  }

  _rmEvolutionRounds() {
    if (!this.random) return [];
    const arr = this.variant === 'endurance' ? RANDOM_MODE.evolution.roundsEndurance : RANDOM_MODE.evolution.rounds;
    return Array.isArray(arr) ? arr : [];
  }

  pickAnyChess(ps, chessId) {
    if (!this.random) return fail(ERR.WRONG_PHASE);
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (!ps.rmPickAny) return fail(ERR.WRONG_PHASE, 'no pick-any');
    const g = ps._gate();
    if (g) return g;
    if (typeof chessId !== 'string' || !chessId) return fail(ERR.BAD_TARGET);
    const rec = this.gd.chess(chessId);
    if (!rec || !this.gd.visibleChess.includes(chessId)) return fail(ERR.BAD_TARGET, 'not pickable');
    const handFull = ps.hand.every(Boolean);
    if (handFull && !ps.completesChessMerge(chessId)) return fail(ERR.HAND_FULL);
    ps.rmPickAny = false;
    try {
      const got = ps.acquireChess(chessId, { source: 'randomMode:pickAny' });
      if (got) this.toast(ps, 'info', `已获取干员【${rec.name || chessId}】`);
      else this.toast(ps, 'warn', '获取干员失败（整备区已满），自选机会保留');
      if (!got) ps.rmPickAny = true;
    } catch (e) {
      ps.rmPickAny = true;
      this.reportError('pickAny', e);
    }
    ps.dirty();
    this.markPrivate(ps);
    return OK;
  }

  _grantPickAny(alive) {
    for (const ps of alive) {
      if (!ps || ps.rmPickAnyGiven) continue;
      ps.rmPickAnyGiven = true;
      ps.rmPickAny = true;
      ps.dirty();
      this.toast(ps, 'info', '第 5 回合：获得【核心干员自选】——休整期从全池指定获取任意 1 名干员（右上角入口）');
      this.tickerText(`${ps.name}博士获得【核心干员自选】：本回合休整期可从全池指定获取任意 1 名干员`, FLOW_TICKER_PRIORITY);
    }
  }

  _revertRandomEffect() {
    const eff = this._rmEffect;
    this._rmEffect = null;
    if (!this.random || !eff) return;
    try { if (typeof eff.revert === 'function') eff.revert(this); } catch (e) { this.reportError(`randomEffect ${eff.id} revert`, e); }
    this.markPublic();
  }

  _rollRandomEffect() {
    if (!this.random) return;
    // 替换商店类效果带 minRound（rm_inf_item: R1–R2 不出现——开局两回合保持原有商店买卖与盲盒节奏）
    const list = RANDOM_MODE.roundEffects.filter((e) => !Number.isFinite(e?.minRound) || this.round >= e.minRound);
    if (!Array.isArray(list) || !list.length) return;
    let eff = null;
    if (this.round > 1) {
      // avoid repeating last round's effect when there is a choice (pure fun, deterministic per seed)
      const prev = this._rmEffect;
      const pool = list.filter((e) => !prev || e.id !== prev.id);
      const src = pool.length ? pool : list;
      eff = src[Math.floor(this.rngRandom() * src.length)];
    } else {
      eff = list[Math.floor(this.rngRandom() * list.length)];
    }
    this._rmEffect = eff || null;
    if (eff) {
      this.broadcast({ t: 'm.toast', kind: 'info', text: `下一回合：${eff.name}` });
      this.tickerText(`随机模式 · 本回合效果：${eff.name}`, FLOW_TICKER_PRIORITY);
      try { if (typeof eff.apply === 'function') eff.apply(this); } catch (e) { this.reportError(`randomEffect ${eff.id} apply`, e); }
    }
    this.markPublic();
  }

  _rmSpecFlags(extra = {}, ps = null) {
    if (!this.random) return extra;
    // 预算 L/阶段按玩家各一份：单玩家场（普通回合/预览）传 ps；多玩家同场（联防/终局）不传——
    // BudgetManager 合成「最高阶段」的虚拟玩家（保守：全场组按最强玩家的阶段算预算/护盾门）。
    let budgetPid = ps ? ps.playerId : null;
    if (this._rmBudgetMgr && budgetPid == null) {
      let best = null;
      for (const p of this.alivePlayers()) {
        const st = this._rmBudgetMgr.stageOfPlayer(p.playerId);
        if (!best || st.stage > best.stage || (st.stage === best.stage && st.L > best.L)) best = st;
      }
      budgetPid = best ? `__max:${best.stage}:${best.L}` : null;
      if (budgetPid != null) this._rmBudgetMgr.playerStage.set(budgetPid, best);
    }
    const mul = RANDOM_MODE.multipliers;
    const st = this._rmStatMul || {};
    const fw = RANDOM_MODE.firepower;
    const lt = RANDOM_MODE.lowTier;
    return {
      ...extra,
      randomMode: true,
      randomModeConfig: {
        allyHp: mul.allyHp, allyAtk: mul.allyAtk, allyDef: mul.allyDef, allyHeal: mul.allyHeal,
        // 9/13 回合敌方阶梯的唯一载体是 gd.enemyScale(r) → waves.js 的 spawn mods（templateSpawns/extraSpawns 的
        // hpMul/atkMul）；spec flags 的 enemyHp/enemyAtk 只服务「回合效果」等战内乘区，保持 1 ——双载体会平方。
        enemyHp: 1, enemyAtk: 1,
        statHp: st.hp || 1, statAtk: st.atk || 1,
        allyAspd: this._rmAllyAspd || 0, enemyAspd: this._rmEnemyAspd || 0,
        enemyMoveMul: this._rmEnemyMoveMul || 1,
        // 无限火力回转: 全员技力恢复 ×spRecoveryMul（原生技能轴保留），再部署 ×；手动技能冷却 ×opCdMul（下限 opCdFloor）
        spCostMul: fw.spCostMul, autoCharge: fw.autoCharge, spRecoveryMul: fw.spRecoveryMul || 1, redeployMul: fw.redeployMul,
        opCdMul: Number.isFinite(fw.opCdMul) && fw.opCdMul > 0 ? fw.opCdMul : 1, opCdFloor: Number.isFinite(fw.opCdFloor) ? fw.opCdFloor : 0,
        // 低阶逆袭: tier ≤ maxTier operators aspd +, SP recovery ×
        lowTierAspd: lt.aspd, lowTierSpMul: lt.spRecoveryMul, lowTierMax: lt.lowTierMax,
        // 远程单位严格剔除额外全局攻速（防前摇动画卡死）
        rangedNoAspd: RANDOM_MODE.rangedNoAspd === true,
        // 敌方数值终局约束（spawnEnemy 的 Clamp 与前期基础防御）
        enemyClamp: RANDOM_MODE.enemyClamp,
        // 盟约高频叠层参数 + 无上限成长 + 精锐×1.5 叠层乘区 (bonds/core.js readers)
        rmBonds: RANDOM_MODE.bonds,
        rmMilestones: RANDOM_MODE.milestones || null,
        // 开局发育保障：R1–R2 全员高攻速（sim _makeAlly 读 opening.earlyAspd）
        rmOpening: { earlyAspd: (RANDOM_MODE.opening && RANDOM_MODE.opening.earlyAspd) || 0 },
        rmRound: this.round,
        // 回合效果「同归于尽·狂飙自爆」：敌人被击倒自爆（10000×r 真伤，半径 1.5；sim Battle kill hook）
        enemyBomb: !!this._rmEnemyBomb ? { round: this.round } : null,
        // 剩余金币转攻击力：全场合并 uid→ATK 表（endPrep 转化，sim _makeAlly 应用）
        goldAtk: Object.assign({}, ...this.alivePlayers().map((ps) => ps.rmGoldAtk || {})),
        // 输出预算 + 单击封顶 + 层数护盾（server/match/budget.js BudgetManager 管理；L/阶段按玩家各一份）
        budget: this._rmBudgetMgr ? this._rmBudgetMgr.flags(budgetPid) : null,
      },
    };
  }

  

}

// the method modules, in this order (a name defined twice is an error, never a silent override)
for (const part of [MatchPlatform, MatchInfra, MatchMessaging, MatchViews, MatchWatch, MatchIntents, MatchPause, MatchPhases, MatchSetupVote, MatchSpDraft, MatchPrep, MatchCombat, MatchClientCombat, MatchRehearsal, MatchReports, MatchUnite, MatchBoss, MatchSettle, MatchTestCommands, MatchOffers]) {
  for (const key of Reflect.ownKeys(part.prototype)) {
    if (key === 'constructor') continue;
    if (Object.prototype.hasOwnProperty.call(Match.prototype, key)) throw new Error(`Match.${String(key)} is defined twice`);
    Object.defineProperty(Match.prototype, key, Object.getOwnPropertyDescriptor(part.prototype, key));
  }
}
