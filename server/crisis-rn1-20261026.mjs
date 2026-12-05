// 危机合约 下半「重燃作战」(shared/crisis.js rules `rn1`) in the lobby — installed by server/index.js:
//   * a contract room's 开局种子: room.create `crisis.seed` (the 选择指标 page always sends one; a missing one is drawn
//     here), shown as room.state `crisisSeed`, and the seed of every match the room starts (a seed is the whole match:
//     map, enemies, shop … — server/match Match `seed`); the page's 抄作业 replays a leaderboard row with it
//   * `crisis.preview { mode, seed, bans }` → { t: 'crisis.preview', rid, ok, preview }: what a seed draws with those
//     map bans (crisisPreview) — the page greys out the enemy / map routes without targets (shared/crisis.js targets)
//   * `crisis.seed { seed }` (the host, before the start): another seed for the room — the room's 开局种子 dialog
//     (js/ui/crisisTags.js) re-rolls or takes a pasted one; the other doctors' ready drops, as for the map bans
//   * room.start of a contract room: refused while a picked route has no targets in the room's seed and bans
//   * a contract room is always 卫戍协议第二期下半 (act2autochess, DEFAULT_VERSION): room.create with `crisis` takes it
//     whatever `version` says, room.proposeVersion in a contract room is refused (the owner, 2026-10-26)
// The season's fixed leaders are the match's business (match-twenty-20261023/crisis.js crisisSeasonSetup).
// 「弧光作战」(season `arc`, shared/crisisArc.js, 2026-11-05): its 开局种子 decides the enemy schedule only — the match draws
// its own seed as any match does (shops, 机变, strategies, rewards), the room's seed travels as `crisis.waveSeed`; its
// preview (`crisis.preview { season: 'arc', mode, seed, tags }`) is that schedule on its fixed map, and no route needs targets.
import { randomInt } from 'node:crypto';
import { Lobby, Room } from './lobby.js';
import { C2S } from '../shared/protocol.js';
import { ERR, modeIdFor } from '../shared/constants.js';
import { DEFAULT_VERSION } from '../shared/versions.js';
import { CRISIS_RULES, CRISIS_SEASON, CRISIS_ROUTES, isCrisisSeed, crisisMissingTargets, crisisRulesOf, isArcCrisis, crisisRules } from '../shared/crisis.js';
import { ARC_SEASON, isArcTagId, arcWeighted } from '../shared/crisisArc.js';
import { arcPicks, arcMix, ARC_LEADERS } from './match-twenty-20261023/crisisArc.js';
import { GameData } from './match-twenty-20261023/gamedata.js';
import { setupMatchWaves } from './match-twenty-20261023/waves.js';
import { createRng, deriveSeed } from './sim/rng.js';
import { filterStageData, availableStages } from './roomStageBans.mjs';
import { sendSession } from './net.js';

const KEY = Symbol.for('sp.crisis-rn1-20261026');
const isBans = (v) => Array.isArray(v) && v.length <= 20 && v.every((id) => typeof id === 'string' && id.length <= 100);
const drawSeed = () => randomInt(1, 2 ** 32);
const VERSION_FIXED = '危机合约房间固定为卫戍协议第二期下半，不能切换版本';

/**
 * What a contract match of `mode` draws from `seed` with `bans` (map ids) — the same steps as the Match constructor
 * (its GameData of the room's data, its setup rng `deriveSeed(seed, 'setup')`, setupMatchWaves first), with the season's
 * fixed leaders. `data` = the lobby's data (Lobby.dataFor). Returns { mode, seed, stageId, stage, factions, picks,
 * leader, hidden, names } — picks[r] = { type, key, normal, elite, fly } of round r (1 … 15); names: enemy key → name.
 */
export function crisisPreview(data, mode, seed, bans = []) {
  const room = { mode: mode === 'quad' ? 'coop' : 'solo', difficulty: 'HARD', stageBans: isBans(bans) ? bans : [], content: null };
  const modeId = modeIdFor(room.mode, room.difficulty);
  const options = availableStages(data, room).map((s) => s.id);
  const gd = new GameData(filterStageData(data, room), modeId);
  const setup = setupMatchWaves(gd, createRng(deriveSeed(seed >>> 0, 'setup')));
  const names = {};
  const name = (k) => { if (k && !names[k]) names[k] = gd.enemy(k)?.name || k; return k; };
  const picks = setup.picks.map((p) => (p ? { type: p.type, key: name(p.key), normal: name(p.normal), elite: name(p.elite), fly: !!p.fly } : null));
  const stage = setup.stageId ? gd.stage(setup.stageId) : null;
  return {
    rules: CRISIS_RULES, mode, seed: seed >>> 0, bans: room.stageBans.filter((id) => options.includes(id)), stageId: setup.stageId,
    stage: stage ? (stage.name || stage.stageName || setup.stageId) : null, factions: setup.factions.slice(),
    picks, leader: CRISIS_SEASON.leader, second: CRISIS_SEASON.second, hidden: CRISIS_SEASON.hidden, names,
  };
}

/**
 * What a 弧光作战 match of `mode` meets from `seed` (shared/crisisArc.js arcSchedule, with the tags' swaps — 晋升): the fixed
 * map, picks[r] = { type, key, normal, elite, fly, group, name } of round r (1 … 15), the leaders, names (key → name).
 */
export function arcPreview(data, mode, seed, tags = []) {
  const room = { mode: mode === 'quad' ? 'coop' : 'solo', difficulty: 'HARD' };
  const gd = new GameData(data, modeIdFor(room.mode, room.difficulty));
  const rules = crisisRules({ season: 'arc', mode, tags: Array.isArray(tags) ? tags.filter(isArcTagId) : [] });
  const sch = arcPicks(seed >>> 0, rules ? rules.fx.arc : {});
  const names = {};
  const name = (k) => { if (k && !names[k]) names[k] = gd.enemy(k)?.name || k; return k; };
  // 穿插: the 卫戍协议 enemies the seed mixes in each round (arcMix — the same draw as the match)
  const mix = arcMix(gd, seed >>> 0);
  const picks = sch.picks.map((p, r) => (p ? { type: p.type, key: name(p.key), normal: name(p.normal), elite: name(p.elite), fly: false, group: p.group, name: p.name,
    ...(mix[r] ? { mix: { normal: name(mix[r].normal), elite: name(mix[r].elite) } } : {}) } : null));
  const stage = gd.stage(ARC_SEASON.stage);
  // the season's two leaders are fixed (多萝西 / “唤醒”, 2026-11-06); the seed's draw only where the data lacks them
  const leader = gd.boss(ARC_LEADERS.boss) ? ARC_LEADERS.boss : arcWeighted(gd.bossWeights(false), sch.leader);
  const hidden = gd.boss(ARC_LEADERS.hidden) ? ARC_LEADERS.hidden : arcWeighted(gd.bossWeights(true), sch.hidden);
  return { rules: ARC_SEASON.id, season: 'arc', mode, seed: seed >>> 0, bans: [], stageId: ARC_SEASON.stage,
    stage: stage ? (stage.name || ARC_SEASON.stage) : null, factions: [], picks, leader, second: null, hidden, names };
}

/** The preview of a contract room as it stands (its seed and map bans). */
const roomPreview = (lobby, room) => (isArcCrisis(room.crisis) ? arcPreview(lobby.dataFor(room), room.crisis.mode, room.crisisSeed, room.crisis.tags)
  : crisisPreview(lobby.dataFor(room), room.crisis.mode, room.crisisSeed, room.stageBans || []));

/** A refusal naming the routes of the room's contract whose targets its seed lacks, or null. */
function targetIssue(lobby, room) {
  const missing = crisisMissingTargets(room.crisis, roomPreview(lobby, room));
  if (!missing.length) return null;
  const list = missing.map((id) => `${id} ${CRISIS_ROUTES[id].name}`).join('、');
  return { error: ERR.BAD_TARGET, detail: `本局种子与地图下，这些指标没有目标，不能开始：${list}` };
}

export function installCrisisRn1() {
  if (Lobby.prototype[KEY]) return { alreadyInstalled: true };
  const original = { create: Lobby.prototype.create, start: Lobby.prototype.start, startMatch: Lobby.prototype.startMatch,
    handleMessage: Lobby.prototype.handleMessage, proposeVersion: Lobby.prototype.proposeVersion,
    applyVersion: Lobby.prototype.applyVersion, toState: Room.prototype.toState, spec: C2S['crisis.preview'], seedSpec: C2S['crisis.seed'] };
  C2S['crisis.preview'] = { mode: (v) => v === 'solo' || v === 'quad', seed: isCrisisSeed, bans: (v) => v == null || isBans(v),
    season: (v) => v == null || v === 'arc', tags: (v) => v == null || (Array.isArray(v) && v.length <= 80 && v.every(isArcTagId)), $optional: ['bans', 'season', 'tags'] };
  C2S['crisis.seed'] = { seed: isCrisisSeed };

  Room.prototype.toState = function () {
    const s = original.toState.call(this);
    return this.crisis ? { ...s, crisisSeed: this.crisisSeed ?? null, crisisRules: crisisRulesOf(this.crisis), ...(isArcCrisis(this.crisis) ? { crisisSeason: 'arc' } : {}) } : s;
  };
  Lobby.prototype.create = function (session, msg) {
    if (msg && msg.crisis != null) msg = { ...msg, version: DEFAULT_VERSION };
    const seed = msg && msg.crisis && isCrisisSeed(msg.crisis.seed) ? msg.crisis.seed : drawSeed();
    const res = original.create.call(this, session, msg);
    const room = this.roomOf(session);
    if (!(res && res.error) && room && room.crisis && !room.match) { room.crisisSeed = seed; this.broadcastState(room); }
    return res;
  };
  Lobby.prototype.proposeVersion = function (session, ...rest) {
    const room = this.roomOf(session);
    if (room && room.crisis) return { error: ERR.BAD_TARGET, detail: VERSION_FIXED };
    return original.proposeVersion.call(this, session, ...rest);
  };
  Lobby.prototype.applyVersion = function (room, version, ...rest) {
    if (room && room.crisis && version !== DEFAULT_VERSION) return;
    return original.applyVersion.call(this, room, version, ...rest);
  };
  Lobby.prototype.start = function (session, ...rest) {
    const room = this.roomOf(session);
    if (room && room.crisis && !room.match) {
      if (!isCrisisSeed(room.crisisSeed)) room.crisisSeed = drawSeed();
      const issue = targetIssue(this, room);
      if (issue) return issue;
    }
    return original.start.call(this, session, ...rest);
  };
  // the room's seed is the match's (Lobby.startMatch draws it from seedFn)
  Lobby.prototype.startMatch = function (room, ...rest) {
    if (!room || !room.crisis || !isCrisisSeed(room.crisisSeed)) return original.startMatch.call(this, room, ...rest);
    // 弧光作战: the match keeps its own fresh seed; the room's seed goes in for the waves only (match crisisArc.js arcSeed)
    if (isArcCrisis(room.crisis)) {
      const c = room.crisis;
      room.crisis = { ...c, waveSeed: room.crisisSeed };
      try { return original.startMatch.call(this, room, ...rest); }
      finally { if (room.crisis && room.crisis.waveSeed === room.crisisSeed) room.crisis = c; }
    }
    const own = Object.hasOwn(this, 'seedFn'), fn = this.seedFn, seed = room.crisisSeed;
    this.seedFn = () => seed;
    try { return original.startMatch.call(this, room, ...rest); }
    finally { if (own) this.seedFn = fn; else delete this.seedFn; }
  };
  Lobby.prototype.handleMessage = function (session, msg, ...rest) {
    if (msg.t === 'crisis.seed') {
      const room = this.roomOf(session);
      if (!room) return { error: ERR.NOT_IN_ROOM };
      if (!room.crisis) return { error: ERR.BAD_TARGET, detail: '只有危机合约房间有开局种子' };
      if (room.hostId !== session.playerId) return { error: ERR.NOT_HOST };
      if (room.match) return { error: ERR.ROOM_STARTED };
      if (room.crisisSeed !== msg.seed) {
        room.crisisSeed = msg.seed;
        for (const seat of room.seats) if (seat && !seat.isBot && seat.playerId !== room.hostId) seat.ready = false;
        this.broadcastState(room);
      }
      return { ok: true };
    }
    if (msg.t !== 'crisis.preview') return original.handleMessage.call(this, session, msg, ...rest);
    let preview;
    try { preview = msg.season === 'arc' ? arcPreview(this.dataFor(null), msg.mode, msg.seed, msg.tags || []) : crisisPreview(this.dataFor(null), msg.mode, msg.seed, msg.bans || []); }
    catch (e) { this.log.warn('[crisis] preview failed', e); return { error: ERR.INTERNAL, detail: '读取开局信息失败' }; }
    // the answer travels with the request id (the page's net.request resolves with it); the lobby's own `ok` follows
    sendSession(session, { t: 'crisis.preview', rid: msg.rid, ok: true, preview });
    return { ok: true };
  };
  Object.defineProperty(Lobby.prototype, KEY, { value: original, configurable: true });
  return { installed: true };
}
