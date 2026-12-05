// The account's match records (2026-10-14, the owner's request): a logged-in player's records live in the accounts
// service (/accounts/records — the sidecar's social.mjs), so the stats page, the 成就统计 panel and the settlement's LV show
// the same numbers on every device and on all three servers. A guest keeps reading this device's list (ui/stats.js), which
// every match still lands in.
//
// This browser keeps a copy of the account's list (sp.pref.stats.acct: account id, the server's upload seq, the records)
// and an outbox per account (sp.pref.stats.outbox): a record is shown at once and uploaded on the next sync, so a match
// settled while the account service is unreachable is sent later. Sync = GET records?after=seq (the new ones only; the
// whole list after a clear) and then the outbox in batches. Pure state + fetch: no Preact except the hook at the end.

import { useEffect, useState } from '/vendor/hooks.module.js';
import { currentAccount, onAccountChange, timeoutSignal } from '/js/ui/accounts.js';
import { loadStats, onRecordStored, selfRowOf } from '/js/ui/stats.js';

/**
 * A request to the accounts service, as ui/accounts.js makes them (same cookie, the X-SP-Account header that keeps other
 * sites out; JSON both ways). Throws the service's own error text. Shared by ui/friends.js and the settlement's 点赞.
 */
export async function accountApi(route, { body } = {}) {
  const post = body !== undefined;
  const r = await fetch('/accounts/' + route, {
    method: post ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal: timeoutSignal(15000),
    headers: post ? { 'X-SP-Account': '1', 'Content-Type': 'application/json' } : {},
    body: post ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) throw new Error(data.error || '账号服务暂时不可用');
  return data;
}

const CACHE_KEY = 'sp.pref.stats.acct';
const OUTBOX_KEY = 'sp.pref.stats.outbox';
/** One upload request: at most this many records / characters (well under the 100 KiB avatar uploads every entry passes). */
const BATCH_MAX = 30, BATCH_CHARS = 30000;
/** The cached copy: the newest records whole, older ones with the player's own row only; then a size budget. */
const FULL_KEEP = 30, CACHE_CHARS = 1_600_000;
const SYNC_GAP_MS = 15000;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const newestFirst = (a, b) => (b.t - a.t) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const read = (k) => { try { const v = JSON.parse(globalThis.localStorage?.getItem(k) ?? 'null'); return isObj(v) ? v : null; } catch { return null; } };
const write = (k, v) => { try { globalThis.localStorage?.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

let cache = null;          // { id, seq, records, likes } of the logged-in account
let outbox = read(OUTBOX_KEY) || {};   // accountId → records not yet uploaded
let syncing = null, lastSync = 0, lastFail = 0, timer = 0;
const listeners = new Set();
const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch (err) { console.warn(err); } } };

function ownRow(rec) {
  if (rec.compact) return rec;
  const self = selfRowOf(rec);
  return { ...rec, compact: true, players: self ? [self] : [] };
}
function saveCache() {
  if (!cache) return;
  let recs = cache.records.map((r, i) => (i < FULL_KEEP ? r : ownRow(r)));
  for (;;) {
    let used = 0;
    recs = recs.filter((r) => (used += JSON.stringify(r).length + 1) <= CACHE_CHARS || r === recs[0]);
    if (write(CACHE_KEY, { ...cache, records: recs }) || recs.length <= 10) return;
    recs = recs.slice(0, Math.ceil(recs.length / 2)); // quota: a shorter copy (the next full sync fills it again)
    cache.seq = 0;
  }
}
function loadCache(id) {
  const c = read(CACHE_KEY);
  cache = c && c.id === id && Array.isArray(c.records)
    ? { id, seq: Number(c.seq) || 0, records: c.records.filter(isObj), likes: c.likes || null }
    : { id, seq: 0, records: [], likes: null };
}
const saveOutbox = () => write(OUTBOX_KEY, outbox);

/**
 * The records the pages show now: the logged-in account's (copy + outbox), else this device's. `failed`: the last sync
 * did not reach the account service (the copy is what the pages show meanwhile).
 * @returns {{ records: any[], source: 'account'|'device', ready: boolean, failed: boolean, likes: { got: number, gave: number }|null }}
 */
export function currentRecords() {
  const acct = currentAccount();
  if (!acct) return { records: loadStats().records, source: 'device', ready: true, failed: false, likes: null };
  if (!cache || cache.id !== acct.id) loadCache(acct.id);
  const have = new Set(cache.records.map((r) => r.id));
  const pending = (outbox[acct.id] || []).filter((r) => !have.has(r.id));
  return { records: [...pending, ...cache.records].sort(newestFirst), source: 'account', ready: lastSync > 0 || cache.seq > 0,
    failed: lastFail > lastSync, likes: cache.likes };
}

/** Upload-ready: a record always names its player (an old imported one may not). */
function forUpload(rec) {
  if (rec.selfId) return rec;
  const self = selfRowOf(rec);
  return self?.playerId ? { ...rec, selfId: self.playerId } : null;
}
async function upload(records) {
  let sent = 0;
  for (let i = 0; i < records.length;) {
    const batch = [];
    let size = 0;
    while (i < records.length && batch.length < BATCH_MAX) {
      let rec = records[i], n = JSON.stringify(rec).length;
      if (n > BATCH_CHARS) { rec = ownRow(rec); n = JSON.stringify(rec).length; } // a big 4-seat record: its own row
      if (batch.length && size + n > BATCH_CHARS) break;
      if (n <= BATCH_CHARS) { batch.push(rec); size += n; }
      i++;
    }
    if (batch.length) { const d = await accountApi('records', { body: { records: batch } }); sent += Number(d.added) || 0; }
  }
  return sent; // what the server took (a duplicate or an implausible record is not counted)
}

/** Pull what is new on the server, then send the outbox. Single-flight; quiet on failure (retried next time). */
export function syncRecords({ force = false } = {}) {
  const acct = currentAccount();
  if (!acct) return Promise.resolve(false);
  if (syncing) return syncing;
  if (!force && Date.now() - lastSync < SYNC_GAP_MS && cache?.id === acct.id && !(outbox[acct.id] || []).length) return Promise.resolve(true);
  syncing = (async () => {
    if (!cache || cache.id !== acct.id) loadCache(acct.id);
    const id = acct.id;
    const d = await accountApi('records?after=' + cache.seq);
    if (currentAccount()?.id !== id || d.accountId !== id) return false;   // the account changed meanwhile
    if (d.reset) cache.records = [];
    const have = new Set(cache.records.map((r) => r.id));
    for (const r of d.records || []) if (isObj(r) && !have.has(r.id)) { cache.records.push(r); have.add(r.id); }
    cache.records.sort(newestFirst);
    cache.seq = d.seq; cache.likes = d.likes || null;
    const queue = (outbox[id] || []).filter((r) => !have.has(r.id));
    if (queue.length) {
      await upload(queue.map(forUpload).filter(Boolean));
      for (const r of queue) cache.records.push(r);
      cache.records.sort(newestFirst);
    }
    delete outbox[id]; saveOutbox();
    saveCache();
    lastSync = Date.now();
    return true;
  })().catch((err) => { lastFail = Date.now(); console.warn('[cloudStats] sync failed', err?.message || err); return false; })
    .finally(() => { syncing = null; emit(); });
  return syncing;
}
const syncSoon = (ms = 400) => { clearTimeout(timer); timer = setTimeout(() => syncRecords({ force: true }), ms); };

/** Wait until the record `id` (this browser's own, just settled) is on the server. @returns {Promise<boolean>} */
export async function ensureUploaded(id) {
  const acct = currentAccount();
  if (!acct) return false;
  if ((outbox[acct.id] || []).some((r) => r.id === id) || !cache?.records.some((r) => r.id === id)) await syncRecords({ force: true });
  return !(outbox[acct.id] || []).some((r) => r.id === id);
}

/**
 * Upload records the account does not have yet (导入本机记录, or an imported export file); the device list is unchanged.
 * @param {any[]} records
 * @returns {Promise<number>} records sent
 */
export async function uploadRecords(records) {
  const acct = currentAccount();
  if (!acct) return 0;
  await syncRecords({ force: true });
  const have = new Set(currentRecords().records.map((r) => r.id));
  const todo = records.filter((r) => isObj(r) && !have.has(r.id)).map(forUpload).filter(Boolean);
  if (!todo.length) return 0;
  const sent = await upload(todo);
  if (cache) cache.seq = 0; // pull the whole list once: the server may have refused some
  await syncRecords({ force: true });
  return sent;
}
/** 导入本机记录: this device's records. */
export const importDeviceRecords = () => uploadRecords(loadStats().records);

/** 清空 for an account: the server list goes (the device list is kept). */
export async function clearAccountRecords() {
  const acct = currentAccount();
  if (!acct) return;
  await accountApi('records/clear', { body: { confirm: true } });
  delete outbox[acct.id]; saveOutbox();
  loadCache(acct.id); cache.records = []; cache.seq = 0;
  await syncRecords({ force: true });
}

/** A friend's list (their own rows only), for the 成就统计 panel. */
export async function loadFriendRecords(accountId) {
  const d = await accountApi('records?account=' + encodeURIComponent(accountId));
  return { records: Array.isArray(d.records) ? d.records : [], likes: d.likes || null, owner: d.owner || null };
}

/** Preact: the current records (see currentRecords) — one object per change, re-read after every sync; syncs on mount. */
export function useRecords() {
  const [cur, setCur] = useState(currentRecords);
  useEffect(() => {
    const fn = () => setCur(currentRecords());
    listeners.add(fn);
    const off = onAccountChange(fn);
    syncRecords();
    return () => { listeners.delete(fn); off(); };
  }, []);
  return cur;
}

let started = false;
/** main.js: every newly stored record goes to the logged-in account's outbox; a login pulls the account's list. */
export function startCloudStats() {
  if (started) return;
  started = true;
  onRecordStored((rec) => {
    const acct = currentAccount();
    if (!acct || !rec?.id) return;
    const list = (outbox[acct.id] ||= []);
    if (!list.some((r) => r.id === rec.id)) list.push(rec);
    if (list.length > 200) list.splice(0, list.length - 200);
    saveOutbox(); emit(); syncSoon();
  });
  onAccountChange((acct) => { if (acct) { loadCache(acct.id); syncSoon(50); } emit(); });
  if (currentAccount()) syncSoon(50);
}
