// js/demo/recorder.js — local match recorder (CS-style demo).
// Stores replay frames and a local training track (own decisions and visible game state).
// The newest KEEP matches stay in IndexedDB, where the statistics page finds them (STATS-LINK);
// 保存 downloads one as a .spdemo file. Nothing leaves the machine unless the player saves and shares the file.
//
// What it costs while a match runs: a frame is pushed onto a small batch; every FLUSH_FRAMES frames (or FLUSH_MS) the
// batch goes to IndexedDB in idle time, so the heap holds one batch, never the whole match. A finished match is one small `meta` row; its frames are read
// back only to save or replay it.
//
// IndexedDB `sp-demo` v2: `meta` { id, statsId, startedAt, endedAt, durationMs, frames, chunks, mode, me, result }
// (indexes statsId, startedAt) and `chunks` { rec, n, frames } keyed [rec, n]. v1's `demos` store (one row holding
// every frame, and the session token) is dropped on upgrade.

import { net } from '/js/net.js';
import { store, selectRoute, isSpectating } from '/js/store.js';
import { C2S } from '/client-shared/protocol.js';
import { recordId } from '/js/ui/stats.js';  // STATS-LINK

/** The frames a recording keeps (and the only ones the player replays). */
export const RECORD_TYPES = new Set([
  'b.start', 'b.snap', 'b.pool', 'b.end', 'm.public', 'm.layer', 'm.field',
  'm.result', 'm.toast', 'm.ticker', 'm.emote', 'm.unitStats',
]);
const MAX_FRAMES = 400000;
const MAX_MEMORY_FRAMES = 1024; // Storage failure must not grow the battle tab without bound.
const KEEP = 10;                 // finished matches kept in IndexedDB, the newest
const FLUSH_FRAMES = 128;       // a batch goes to IndexedDB at this many frames …
const FLUSH_MS = 4000;          // … or this old
const OFF_GAME_MS = 5000;        // off the game screen this long without m.result: the match was left
const DB_NAME = 'sp-demo';
const DB_VERSION = 2;
const META = 'meta';
const CHUNKS = 'chunks';
const TRAIN_TYPES = new Set(['ai.private','ai.action','ai.ack','ai.gap','ai.combat','ai.event']);
const PRIVATE_KEYS = ('playerId seat aiTakeoverRound alive lp funds bandId ready roundStats canReady personalChoice shop hand ' +
  'tempStorage temp board prepMapChars deployCap deployCount bonds effects bandSkill nextEnemies loadout ops standIns diy diyBanned bossMate stats').split(' ');
const ROOM_KEYS = ('mode modeId version difficulty test stageBans bossHpBonus allowReverse independentShopPool allowDuplicateStrategies ' +
  'random variant soloUnlimited aiPicksLast aiTakeover').split(' ');
const pick = (obj, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(obj || {}, k)).map(k => [k,obj[k]]));

let frameStamp = 0;
const stampNow = () => frameStamp || now();

function append(r, type, data) {
  if (r.failed) return null;
  if (r.count >= MAX_FRAMES && type !== 'm.result') { r.training.truncated = true; return null; }
  const seq = r.count++;
  const ts = stampNow();
  r.buf.push({ t: Math.max(0, ts - r.startedAt), type, data });
  if (r.buf.length >= FLUSH_FRAMES || ts - r.flushedAt > FLUSH_MS) flush(r);
  return seq;
}

// A missing property (e.g. the previous round's bossMate) must disappear when this delta is read.
function ownView(r, msg) {
  if (!r.me?.playerId || r.me.playerId !== msg.playerId || r.training.spectator) return;
  const set = {}, unset = [], refs = (r.refVals ||= new Map());
  for (const key of PRIVATE_KEYS) {
    if (!Object.hasOwn(msg, key)) {
      refs.delete(key);
      if (r.fields.delete(key)) unset.push(key);
      continue;
    }
    const value = msg[key];
    if (value === null || typeof value !== 'object') {
      if (refs.has(key) && Object.is(refs.get(key), value)) continue;
      refs.set(key, value);
      const encoded = JSON.stringify(value);
      if (r.fields.get(key) === encoded) continue;
      r.fields.set(key, encoded);
      set[key] = value;
      continue;
    }
    if (refs.get(key) === value) continue;
    refs.set(key, value);
    const encoded = JSON.stringify(value);
    if (r.fields.get(key) === encoded) continue;
    r.fields.set(key, encoded);
    set[key] = value;
  }
  if (r.refs.private !== null && !unset.length && !Object.keys(set).length) return;
  r.refs.private = append(r, 'ai.private', { base: r.refs.private, set, unset });
}

function gap(r, reason) {
  if (r.refs.public === null && r.refs.private === null && r.refs.field === null) return;
  append(r, 'ai.gap', {reason});
  r.refs = {public:null, private:null, field:null};
  r.fields.clear();
  r.refVals?.clear();
}

function onSent(r, msg) {
  const type = msg.t;
  if (type === 'transport.resync' || type === 'state.resync') { gap(r, type); return; }
  if (r.training.spectator || !r.me?.playerId || !Object.hasOwn(C2S, type)) return;
  const args = pick(msg, Object.keys(C2S[type]).filter(k => k !== '$optional' && k !== 'twentyRules'));
  if (type === 'g.move' && args.to) args.to = pick(args.to, ['area','idx','row','col','dir']);
  if (type === 'b.result' || type === 'b.progress') { append(r, 'ai.combat', {type, args}); return; }
  if (type === 'g.test') delete args.args; // arbitrary input on the debug console
  const auxiliary = ['g.watch','g.unitStats','g.bandFocus','g.emote','g.test','g.pause','g.speedVote','g.autoplay'];
  const seq = append(r, 'ai.action', {type, args, rid: msg.rid ?? null, category: auxiliary.includes(type) ? 'control' : 'decision',
    before: {...r.refs}});
  if (seq !== null) {
    r.training.actions++;
    if (Number.isSafeInteger(msg.rid)) r.pending.set(msg.rid, seq);
  }
}

let rec = null;        // the match being recorded: { id, startedAt, mode, me, count, buf, chunks, flushedAt, writes, mem, result }
let lastDone = null;   // meta of the finished match the chip offers (保存 / 丢弃)
let replaying = false;
let offGameSince = null;
let dbPromise = null;
let installed = false;
const finishing = new Set();   // ids whose last batch / meta are still being written (sweep leaves them alone)

const now = () => Date.now();
const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 0));
const enabled = () => true; // Automatic local recording, including browsers with the old off preference.

/** The player's identity as a recording keeps it: never the session token. */
const meOf = (me) => (me && typeof me === 'object' ? { playerId: me.playerId ?? null, name: typeof me.name === 'string' ? me.name : '' } : null);

/** A recording with nothing secret in it (files from before 2026-10-23 may hold a token in `me` or a `welcome` frame). */
export function cleanDemo(record) {
  if (!record || !Array.isArray(record.frames)) return record;
  return { ...record, me: meOf(record.me), frames: record.frames.filter((f) => f && RECORD_TYPES.has(f.type)).map(f => f.type === 'b.start'
    ? { ...f, data: { ...f.data, authoritative: false } } : f) };
}

// ---- IndexedDB ------------------------------------------------------------------------------------------------------

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db.objectStoreNames.contains('demos')) db.deleteObjectStore('demos');
        if (!db.objectStoreNames.contains(META)) {
          const m = db.createObjectStore(META, { keyPath: 'id' });
          m.createIndex('statsId', 'statsId', { unique: false });
          m.createIndex('startedAt', 'startedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(CHUNKS)) db.createObjectStore(CHUNKS, { keyPath: ['rec', 'n'] });
      };
      req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}

const range = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);
const done = (tx) => new Promise((res) => { tx.oncomplete = () => res(true); tx.onerror = tx.onabort = () => res(false); });

/** Run `fn(tx)` in one transaction; false when IndexedDB is unavailable or the transaction failed. */
async function inTx(stores, mode, fn) {
  const db = await openDb();
  if (!db) return false;
  try { const tx = db.transaction(stores, mode); fn(tx); return await done(tx); } catch { return false; }
}

/** Write the recording's pending batch (in idle time; batches stay in order). No IndexedDB: the tab keeps them. */
function flush(r) {
  if (!r.buf.length) return r.writes;
  const frames = r.buf, n = r.chunks++;
  r.buf = [];
  r.flushedAt = now();
  r.writes = r.writes.then(() => new Promise((res) => idle(res))).then(async () => {
    if (r.failed) return;
    const ok = r.mem ? false : await inTx(CHUNKS, 'readwrite', (tx) => tx.objectStore(CHUNKS).put({ rec: r.id, n, frames }));
    if (!ok) {
      if ((r.mem?.length || 0) + frames.length > MAX_MEMORY_FRAMES) {
        r.failed = true; r.mem = null;
        return;
      }
      (r.mem ||= []).push(...frames);
    }
  });
  return r.writes;
}

/** The frames of a finished match, in order. */
async function framesOf(meta) {
  const db = await openDb();
  if (!db) return meta.mem || [];
  return new Promise((res) => {
    try {
      const q = db.transaction(CHUNKS, 'readonly').objectStore(CHUNKS).getAll(range(meta.id));
      q.onsuccess = () => res([...(q.result || []).flatMap((c) => c.frames || []), ...(meta.mem || [])]);
      q.onerror = () => res([]);
    } catch { res([]); }
  });
}

/** The full recording (the shape the player and a .spdemo file use) of a finished match's meta. */
async function recordOf(meta) {
  const { mem, chunks, ...head } = meta;
  return { v: 2, ...head, frames: await framesOf(meta) };
}

/** Keep the newest KEEP finished matches (key cursors: no recording is read for it). */
function prune() {
  return inTx([META, CHUNKS], 'readwrite', (tx) => {
    let seen = 0;
    const cur = tx.objectStore(META).index('startedAt').openKeyCursor(null, 'prev');
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      if (++seen > KEEP) { tx.objectStore(META).delete(c.primaryKey); tx.objectStore(CHUNKS).delete(range(c.primaryKey)); }
      c.continue();
    };
  });
}

/** Batches no finished match owns (the tab closed mid-match) — key cursors only. */
function sweep() {
  return inTx([META, CHUNKS], 'readwrite', (tx) => {
    const keys = tx.objectStore(META).getAllKeys();
    keys.onsuccess = () => {
      const known = new Set(keys.result || []);
      const cs = tx.objectStore(CHUNKS);
      const gone = new Set();
      const cur = cs.openKeyCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) { for (const id of gone) cs.delete(range(id)); return; }
        const id = c.primaryKey[0];
        // Another tab can still be appending to this id before its first meta row exists.
        const startedAt = Number(String(id).split('-')[0]);
        if (!known.has(id) && startedAt < now() - 2 * 86400000 && id !== rec?.id && !finishing.has(id)) gone.add(id);
        c.continue();
      };
    };
  });
}

/** A recording's batches and meta leave IndexedDB. */
const forget = (id) => inTx([META, CHUNKS], 'readwrite', (tx) => { tx.objectStore(META).delete(id); tx.objectStore(CHUNKS).delete(range(id)); });

/** Throw away the match being recorded (left before its settlement, recording switched off, a replay starts). */
function dropRec() {
  const r = rec;
  rec = null;
  offGameSince = null;
  if (r) void r.writes.then(() => forget(r.id));
}

// ---- recording ------------------------------------------------------------------------------------------------------

const frameQueue = [];
let frameDrainTimer = 0;
function drainFrameQueue() {
  if (frameDrainTimer) { clearTimeout(frameDrainTimer); frameDrainTimer = 0; }
  while (frameQueue.length) {
    const item = frameQueue.shift();
    frameStamp = item.at;
    try { processFrame(item.msg, item.type); } finally { frameStamp = 0; }
  }
}
function onFrame(msg, type) {
  if (replaying || !msg || !type || type === '*') return;
  if (!rec && !RECORD_TYPES.has(type) && type !== 'm.private') return;
  if (type === 'demo:sent' || type === 'm.result' || type === 'room.closed' || type === 'welcome') {
    drainFrameQueue();
    processFrame(msg, type);
    return;
  }
  frameQueue.push({ msg, type, at: now() });
  if (frameQueue.length >= 64) { drainFrameQueue(); return; }
  if (!frameDrainTimer) frameDrainTimer = setTimeout(drainFrameQueue, 0);
}
function processFrame(msg, type) {
  if (replaying || !msg || !type || type === '*') return;
  if (rec) {
    if(type==='room.state' && rec.crisisRun && msg.crisisRestart?.id && rec.crisisRun!==msg.crisisRestart.id){
      void finish('restarted');
      return;
    }
    if (type === 'room.closed' || (type === 'welcome' && rec.me?.playerId && msg.playerId !== rec.me.playerId) ||
        (type === 'room.state' && rec.roomCode && msg.code && msg.code !== rec.roomCode)) {
      void finish('left');
      return;
    }
    if (type === 'demo:sent') { if (!rec.result) onSent(rec, msg); return; }
    if (type === 'status' && (msg.status === 'reconnecting' || msg.status === 'closed')) { gap(rec, msg.status); return; }
    if (type === msg.t && rec.pending.has(msg.rid)) {
      append(rec, 'ai.ack', {action:rec.pending.get(msg.rid), rid:msg.rid, response:type,
        outcome:type === 'error' ? 'rejected' : 'accepted', code:type === 'error' ? msg.code : null});
      rec.pending.delete(msg.rid);
      if (rec.result && !rec.pending.size) { void finish(); return; }
    }
    if (rec.result) {
      if (type === 'm.public' && msg.phase === 'INFO_CHECK') void finish();
      else return;
    }
    if (rec && type === 'm.private') { ownView(rec, msg); return; }
    if (type === 'b.ev' || type === 'm.bandSkill') { append(rec, 'ai.event', msg); return; }
  }
  if (!RECORD_TYPES.has(type) && type !== 'm.private') return;
  const phase = type === 'm.public' && msg ? msg.phase : null;
  if (!rec) {
    // the buy phase (PREP / ROUND_START) comes before the first battle: start on the first non-lobby match frame
    const state = store.get(), room = state.room;
    const ownFirst = type === 'm.private' && state.me?.playerId && state.me.playerId === msg.playerId;
    if (!((phase && phase !== 'LOBBY' && phase !== 'RESULT') || type === 'b.start' || ownFirst)) return;
    rec = { id: `${now()}-${Math.random().toString(36).slice(2, 8)}`, startedAt: now(), mode: null,
      me: (() => { try { return meOf(store.get().me); } catch { return null; } })(),
      count: 0, buf: [], chunks: 0, flushedAt: now(), writes: Promise.resolve(), mem: null, result: null,
      roomCode:room?.code, crisisRun:room?.crisisRestart?.id, refs: {public:null, private:null, field:null}, fields:new Map(), pending:new Map(),
      training: {schema:1, source:'local-client', actions:0, truncated:false, firstPhase:phase || null,
        spectator:isSpectating(room,state.me?.playerId), settings:{...pick(room, ROOM_KEYS), content:pick(room?.content,['cs','modeId','version'])}} };
    lastDone = null;
    if (ownFirst) { ownView(rec, msg); return; }
  }
  const r = rec;
  if (r.failed && type !== 'm.result') return;
  // past the cap the result still goes in: a replay without it never reaches the settlement
  const seq = append(r, type, msg);
  if (type === 'm.public') { r.refs.public = seq; r.training.firstPhase ??= phase; }
  if (type === 'm.field') r.refs.field = seq;
  if (!r.mode) r.mode = (phase && phase !== 'LOBBY' ? phase : null) || (type === 'b.start' && msg && (msg.mode || msg.kind)) || null;
  if (type === 'm.result') {
    r.result = msg;
    if (!r.pending.size) void finish();
    else setTimeout(() => { if (rec === r) void finish(); }, 1000);
  }
}

async function finish(reason = 'stopped') {
  drainFrameQueue();
  const r = rec;
  if (!r) return;
  rec = null;
  r.fields?.clear(); r.refVals?.clear();
  offGameSince = null;
  if (r.count < 2) { void r.writes.then(() => forget(r.id)); return; }
  finishing.add(r.id);
  r.training.endReason = r.result ? 'result' : reason;
  flush(r);
  const endedAt = now();
  let statsId = null;
  /* STATS-LINK: the id the statistics screen uses, so the history row can offer this recording. */
  try { statsId = r.result ? recordId(r.result, r.me && r.me.playerId) || null : null; } catch {}
  const meta = { id: r.id, statsId, startedAt: r.startedAt, endedAt, durationMs: endedAt - r.startedAt, frames: r.count,
    chunks: r.chunks, mode: r.mode, me: r.me, result: r.result, training:r.training };
  await r.writes;
  if (r.failed) { meta.failed = true; await forget(r.id); }
  else if (r.mem) meta.mem = r.mem;                       // no IndexedDB: this tab holds it until it closes
  else if (await inTx(META, 'readwrite', (tx) => tx.objectStore(META).put(meta))) void prune();
  finishing.delete(r.id);
  lastDone = meta;
  window.dispatchEvent(new CustomEvent('sp-demo-ready', { detail: meta.statsId }));
 
  try { globalThis.console?.info?.('[demo] recorded', meta.frames, 'frames', Math.round(meta.durationMs / 1000) + 's'); } catch {}
}

/** Injected playback frames never become a new recording. */
export function setReplaying(on) {
  replaying = !!on;
  if (replaying) dropRec();
}
// Cached pre-update game modules may still import these; recording remains automatic.
export const demoRecState = () => ({ on: true, recording: !!rec });
export const toggleRecording = () => {};

// ---- saving / loading -----------------------------------------------------------------------------------------------

function fileName(record) {
  const stamp = new Date(record.startedAt || now()).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `spdemo-${record.mode || 'match'}-${stamp}.spdemo`;
}

/** Download a recording (a finished match's meta, or a full recording) as a gzip'd .spdemo file. */
async function* demoParts(item) {
  const { mem, chunks, frames, ...head } = item;
  yield JSON.stringify({ v: 2, ...head, me: meOf(head.me) }).slice(0, -1) + ',"frames":[';
  let first = true;
  let read = 0;
  const emit = batch => {
    read += batch.length;
    const safe = batch.filter(f => f && (RECORD_TYPES.has(f.type) || (item.training?.schema === 1 && TRAIN_TYPES.has(f.type))))
      .map(f => f.type === 'b.start' ? {...f, data:{...f.data, authoritative:false}} : f);
    if (!safe.length) return '';
    const text = (first ? '' : ',') + JSON.stringify(safe).slice(1, -1);
    first = false;
    return text;
  };
  if (Array.isArray(frames)) {
    for (let n = 0; n < frames.length; n += FLUSH_FRAMES) yield emit(frames.slice(n, n + FLUSH_FRAMES));
  } else {
    const db = await openDb();
    for (let n = 0; db && n < chunks; n++) {
      const batch = await new Promise((resolve, reject) => {
        const q = db.transaction(CHUNKS, 'readonly').objectStore(CHUNKS).get([item.id, n]);
        q.onsuccess = () => resolve(q.result?.frames || []);
        q.onerror = () => reject(q.error);
      });
      yield emit(batch);
    }
    if (mem) yield emit(mem);
  }
  if (typeof frames === 'number' && read !== frames) throw new Error('录像分块不完整');
  yield ']}';
}

export async function saveDemo(item = lastDone) {
  if (!item || item.failed || !(Array.isArray(item.frames) ? item.frames.length : item.frames)) return false;
  const parts = demoParts(item), encoder = new TextEncoder();
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const next = await parts.next();
        if (next.done) controller.close(); else controller.enqueue(encoder.encode(next.value));
      } catch (err) { controller.error(err); }
    },
    cancel() { return parts.return(); },
  });
  // Read and encode one stored batch at a time; neither an entire match's frames nor its JSON enter the heap together.
  const body = typeof CompressionStream === 'function' ? stream.pipeThrough(new CompressionStream('gzip')) : stream;
  const blob = await new Response(body).blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName(item);
  document.body.appendChild(a);
  a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

/** STATS-LINK: the recording kept for one statistics record id, or null. */
export async function demoMetaById(id) {
  if (!id) return null;
  if (lastDone && lastDone.statsId === id) return lastDone;
  const db = await openDb();
  if (!db) return null;
  return new Promise((res) => {
    try {
      const q = db.transaction(META, 'readonly').objectStore(META).index('statsId').get(id);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    } catch { res(null); }
  });
}
export async function loadDemoById(id) {
  const meta = await demoMetaById(id);
  return meta ? recordOf(meta) : null;
}

/** Load a .spdemo file the player dropped or picked (used by the replay viewer). */
export async function readDemoFile(file) {
  const buf = await file.arrayBuffer();
  let text;
  try {
    const ds = new DecompressionStream('gzip');
    text = await new Response(new Blob([buf]).stream().pipeThrough(ds)).text();
  } catch {
    text = new TextDecoder().decode(buf);
  }
  return JSON.parse(text);
}

export function installDemoRecorder() {
  if (installed) return;
  installed = true;
  net.on('*', onFrame);
  globalThis.__SPDEMO = {
    save: saveDemo,
    last: () => lastDone,
    stop: finish,
    enabled,
  };
  setInterval(() => {
    // a match left before its settlement (放弃模拟, kicked, the server reset): drop it, or the next match would be
    // appended to the same recording
    let inGame = true;
    try { inGame = selectRoute(store.get()) === 'game'; } catch {}
    if (rec && !inGame) {
      offGameSince ??= now();
      if (now() - offGameSince > OFF_GAME_MS) void finish('left');
    } else offGameSince = null;
  }, 1000);
  setTimeout(() => idle(() => { void sweep(); }), 10000);
 
}

/** 录像 menu (ui/demoMenu.js): the finished matches kept in this browser, newest first (meta rows only). */
export async function listDemos() {
  const db = await openDb();
  const rows = !db ? [] : await new Promise((res) => {
    try {
      const q = db.transaction(META, 'readonly').objectStore(META).getAll();
      q.onsuccess = () => res(q.result || []);
      q.onerror = () => res([]);
    } catch { res([]); }
  });
  if (lastDone && !rows.some((m) => m.id === lastDone.id)) rows.push(lastDone);
  return rows.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}
/** 录像 menu: the full recording of one listed meta (what startReplay plays). */
export const loadDemo = (meta) => recordOf(meta);
/** 录像 menu: delete one kept recording. */
export async function deleteDemo(id) {
  if (lastDone && lastDone.id === id) lastDone = null;
  await forget(id);
 
}
