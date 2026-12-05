import { recordId as demoRecordId } from './ui/stats.js';
// 危机合约 · 重燃测试作战 music — LOCAL PREVIEW ONLY (work/crisis-event-20261021). Songs from the owner (media/audio/):
//   合约肃正 decree.mp3 · 旧火重燃 embers.mp3 · 人为的困境 dilemma.mp3.
// - The event's own pages (主页 + 选择指标) play 旧火重燃, as the reference video's menus do (its 3:46–5:53 and
//   20:37–21:20 audio lines up with the song).
// - A match started from 行动开始 (a 卫戍协议 run on 险境模拟, 单人 or 四人 — ui/crisisTags.js) swaps the tracks: the room
//   keeps 旧火重燃; 买人 (every prep) loops 合约肃正 31.1–45.5 s; each fight draws one 16/8-bar section of 合约肃正 (a
//   round keeps its draw, so 联防 runs on); the boss plays 人为的困境 at 指标总计 35, 旧火重燃 from 20, else the climax
//   of 合约肃正. Prep ↔ fight swap on the next downbeat, so the beat carries over (audio.js `_playSeg`).
// - Back in the lobby after that match, the event reopens on 选择指标 with the 行动结束 sequence (crisisEvent.js).
// Beat grids were measured off the files (onset autocorrelation + attack alignment): bar length and one downbeat, in
// song seconds, 10 ms ahead of the attack; every loop point below sits on that grid.
import { audio } from '/js/audio.js';
import { store, selectRoute } from '/js/store.js';
import { CC_MEDIA, CC_ART } from '/js/ui/crisisShared.js';
import { recordBest, resultContract, recordArcReview } from '/js/crisisRecords.js';
import { selection } from '/js/crisisSelection.js';

const A = CC_MEDIA + 'audio/';
const DECREE = { url: A + 'decree.mp3', bar: 2.4, grid: 2.331 };          // 合约肃正, 100 BPM, sections every 8 bars from 11.93 s
const EMBERS = { url: A + 'embers.mp3', bar: 2.40004, grid: 0.528 };      // 旧火重燃, 100 BPM
const DILEMMA = { url: A + 'dilemma.mp3', bar: 1.846154, grid: 1.772 };   // 人为的困境, 130 BPM
const at = (song, bar) => song.grid + bar * song.bar;
const seg = (id, song, start, from, to) => ({ id, url: song.url, bar: song.bar, grid: song.grid, start: at(song, start), loopStart: at(song, from), loopEnd: at(song, to) });

// 旧火重燃 from the top, then 36.5–180.5 s (60 bars) on repeat
const MENU = { ...seg('menu', EMBERS, 0, 15, 75), start: 0 };
// 买人: 31.13–45.53 s of 合约肃正 (6 bars, the owner's 0:31–0:45)
const BUY = seg('buy', DECREE, 12, 12, 18);
// fights: 50.3–88.7 · 107.9–146.3 (the climax) · 11.9–31.1 · 69.5–107.9 (through the breakdown)
const FIGHTS = [[20, 36], [44, 60], [4, 12], [28, 44]].map(([a, b], i) => seg('fight' + i, DECREE, a, a, b));
const BOSS = {
  35: { ...seg('boss35', DILEMMA, 0, 3, 75), start: 0 },   // 人为的困境 from the top, 7.3–140.2 s (72 bars) on repeat
  20: seg('boss20', EMBERS, 35, 15, 75),                    // 旧火重燃 from its loudest section (84.5 s)
  0: seg('boss', DECREE, 52, 44, 60),                       // 合约肃正's climax
};
export const bossTier = (total) => (total >= 35 ? 35 : total >= 20 ? 20 : 0);

// 弧光作战 (season 'arc'; the owner's songs, 塞壬唱片 — CC_ART audio/, cover art stripped, audio untouched). 2026-11-06
// (the owner): no cut loops — each song plays whole, then starts over. Its pages and rooms play BATTLEPLAN ARCLIGHT; a
// match plays LEVIATION from 买人 on, and 买人 / fights / the leader share one segment, so the song never restarts mid-way.
const AA = CC_ART + 'audio/';
const whole = (id, url, length) => ({ id, url, start: 0, loopStart: 0, loopEnd: length });
const ARC_MENU = whole('arc-menu', AA + 'battleplan.mp3', 224.05);   // 3:44.05 decoded
const ARC_MATCH = whole('arc-match', AA + 'leviation.mp3', 180.96);  // 3:00.96 decoded

const RUN_KEY = 'sp.crisis.run';
let menuOn = false;
let run = (() => { try { const r = JSON.parse(sessionStorage.getItem(RUN_KEY) || 'null'); return r ? { ...r, verified: false, victory: false, resultKey: null } : null; } catch { return null; } })();
const keep = () => { try { run ? sessionStorage.setItem(RUN_KEY, JSON.stringify(run)) : sessionStorage.removeItem(RUN_KEY); } catch { /* private mode */ } };
const draws = new Map();   // round → FIGHTS index

function fightFor(round, list = FIGHTS) {
  const r = Number(round) || 0;
  if (!draws.has(r)) {
    const last = draws.get(r - 1);
    let i = Math.floor(Math.random() * list.length);
    if (i === last) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;   // never the same twice running
    draws.set(r, i);
  }
  return list[draws.get(r) % list.length];
}

let menuSeason = null;   // the event page on screen: 'arc' (弧光作战) or null (重燃测试作战)
function override(key) {
  if (!key) return null;
  const s = store.get(), route = selectRoute(s);
  if (route !== 'game') {
    if (key !== 'lobby') return null;
    if (menuOn) return menuSeason === 'arc' ? ARC_MENU : MENU;
    return s.room?.crisis ? (s.room.crisis.season === 'arc' ? ARC_MENU : MENU) : null;
  }
  if (!run) return null;
  const arc = run.season === 'arc';
  if (arc && (key === 'prep' || key === 'combat' || key.startsWith('combat:') || key === 'unite' || key === 'boss' || key.startsWith('boss:'))) return ARC_MATCH;
  if (key === 'prep') return BUY;
  if (key === 'combat' || key.startsWith('combat:') || key === 'unite') return fightFor(s.match?.public?.round);
  if (key === 'boss' || key.startsWith('boss:')) return BOSS[bossTier(run.total)];
  return key === 'lobby' ? (arc ? ARC_MENU : MENU) : null;   // 战前信息 / 协议确认 / 模拟结束 inside the run
}

let onRunEnd = null;
let lastRoute = null;
const seenResults = new Set();
const sameContract = (a, b) => !!a && !!b && a.mode === b.mode && a.total === b.total && (a.season || null) === (b.season || null)
  && JSON.stringify(a.tags.slice().sort()) === JSON.stringify(b.tags.slice().sort());
const checked = (c) => { try { const v = selection(c?.mode, c?.tags, c?.season); return v.total === c.total ? v : null; } catch { return null; } };
const resultKey = (r) => JSON.stringify([r.seed, r.modeId, r.stageId, r.durationMs, r.players?.map(p => p.playerId), r.crisis]);
function watch(s) {
  const route = selectRoute(s), res = s.match?.result, pub = s.match?.public;
  // No room selection may stand in for an already-arrived private snapshot of an ordinary match.
  const fromResult = resultContract(res, s.me?.playerId);
  const snapshotContract = checked(s.match?.private?.crisis);
  // The finished match remains on screen until its settlement is dismissed. Use its private snapshot,
  // never an unstarted room's selected tags, while the room has already returned to waiting.
  const completed = pub?.phase === 'RESULT' || (fromResult && sameContract(snapshotContract, fromResult));
  const active = s.room?.inMatch === false ? (completed ? snapshotContract : null)
    : checked(s.match?.private ? s.match.private.crisis : s.room?.inMatch ? s.room.crisis : null);
  const compatible = !!fromResult && (!s.room || (sameContract(active, fromResult)
    && (!res.modeId || !pub?.modeId || res.modeId === pub.modeId)
    && (!res.stageId || !pub?.stageId || res.stageId === pub.stageId)));
  const key = compatible ? resultKey(res) : null;
  const fresh = key !== null && !seenResults.has(key);
  const record = fresh ? recordBest(res, s.me?.playerId) : null;
  if (fresh) { seenResults.add(key); if (seenResults.size > 128) seenResults.delete(seenResults.values().next().value); }
  // 弧光作战 · 作战回顾: the 盟约 this run ended with (crisisRecords.js)
  if (fresh && fromResult?.season === 'arc') recordArcReview(res, s.me?.playerId, key);
  if (route === 'game') {
    if (!active) {
      if (run) { run = null; keep(); draws.clear(); }
    } else {
      const roomCode = s.room?.code || null;
      if (!run || !run.played || run.roomCode !== roomCode || !sameContract({ mode: run.mode, total: run.total, tags: run.order, season: run.season }, active)) {
        draws.clear();
        run = { order: active.tags.slice(), total: active.total, mode: active.mode, season: active.season || null, roomCode, startedAt: Date.now(), matchAt: Date.now(), played: true,
          bans: Array.isArray(s.room?.stageBans) ? s.room.stageBans.slice() : [] };   // S1 作业码: the map bans it ran with
      }
      if (compatible && (fresh || run.resultKey === key)) {
        run.resultKey = key;
        run.verified = true;
        run.test = res.test === true;
        run.victory = res.victory === true;
        run.durationMs = res.durationMs ?? null;
        run.demoStatsId = demoRecordId(res, s.me.playerId);
        // 开局种子 (m.result.seed); 弧光作战's is the enemy order's (m.result.crisis.seed — the match's own is fresh)
        const seed = run.season === 'arc' ? res.crisis?.seed : res.seed;
        run.seed = Number.isInteger(seed) && seed > 0 ? seed : null;
        if (record) run.bestBefore = record.previous;
        const me = res.players.find((p) => p.playerId === s.me?.playerId);
        run.lineup = (me?.lineup || []).map((u) => u?.id).filter(Boolean).slice(0, 4);
        // 弧光作战's settlement (ui/crisisArcResult.js): every player of the run — 阵营盟约, strategy, numbers
        run.players = (res.players || []).slice(0, 4).map((p) => ({ playerId: p.playerId, name: p.name, isBot: !!p.isBot, bandId: p.bandId || null,
          victory: p.victory === true, lp: p.lp, lineup: (p.lineup || []).map((u) => u?.id).filter(Boolean),
          bonds: (p.bonds || []).map((b) => ({ bondId: b.bondId, layers: b.layers || 0, count: b.count || 0, active: !!b.active })), stats: p.stats || {},
          seat: p.seat ?? null, alive: p.alive !== false, roundsPassed: p.roundsPassed ?? null }));
        run.teamLp = res.teamLp ?? null; run.roundsPassed = res.roundsPassed ?? null; run.hiddenCleared = !!res.hiddenCleared;
        run.stageId = res.stageId || null; run.endedAt = Date.now();
      }
      keep();
    }
  } else {
    const done = run;
    if (run) { run = null; keep(); draws.clear(); }
    if (lastRoute === 'game' && done?.played) onRunEnd?.(done);
  }
  lastRoute = route;
}

let installed = false;
function install() {
  if (installed) return; installed = true;
  audio.bgmOverride = override;
  lastRoute = selectRoute(store.get());
  store.subscribe(watch);
  watch(store.get());
}

const replay = () => { const s = store.get(); audio.playBgm(selectRoute(s) === 'game' ? audio.lastBgmKey : 'lobby'); };
export const crisisMusic = {
  install,
  /** The event's pages are up (true) or gone (false): 旧火重燃 in / the lobby's own music back. */
  menu(on) { install(); if (menuOn === !!on) return; menuOn = !!on; replay(); },
  /** Which event page is up: 'arc' (弧光作战: BATTLEPLAN ARCLIGHT) or null (重燃测试作战: 旧火重燃). */
  season(s) { install(); const v = s === 'arc' ? 'arc' : null; if (menuSeason === v) return; menuSeason = v; if (menuOn) replay(); },
  /** 行动开始: the next match is this 合约 ({ order, total }). */
  startRun() { install(); }, // Compatibility: only actual server match state starts a run.
  /** The match never started (room.create / room.start failed). */
  dropRun() { run = null; keep(); },
  /** Called with the finished run when the player is back in the lobby. */
  set onRunEnd(fn) { onRunEnd = fn; },
};
