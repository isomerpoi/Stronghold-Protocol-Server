// 干员皮肤：客户端状态与同步 (docs/SKINS.md).
//
// Two different things live here, and keeping them apart is what makes 「按需安装」 work:
//
//   * the CATALOGUE (data/skins.json) — every skin the project knows about, installed or not: ids, names, series.
//     It carries no URLs, because a skin that is not installed has no files to point at.
//   * what is INSTALLED (data/assets.json → chars[charId].skins) — the skins whose models are actually on this
//     server. `availableSkins()` marks which is which, and the picker greys out (or offers to install) the rest.
//
// The choice itself is a plain `{ [charId]: skinId }` map, persisted per browser in localStorage and mirrored to
// the server through `room.skins` — the same shape and the same wiring as the operator loadout (ui/loadoutSync.js),
// except that this one is PUBLIC: the server puts it in `Match.publicView().players[]`, which is how a teammate
// sees your skin.

import { createStore, loadPref, savePref } from '/js/store.js';
import { data } from '/js/data.js';

export const SKINS_PREF = 'skins';
export const SYNC_DEBOUNCE_MS = 500;
export const RETRY_MS = 1500;

// Older deployments saved chess ids. Keep unresolved entries until chess data arrives;
// explicit operator choices win when normal and elite entries point at the same body.
export function normalizeSkinChoices(raw, chessOf = (id) => data.lookup('chess', id)) {
  const entries = parseStoredSkins(raw), out = {};
  for (const [id, skin] of Object.entries(entries)) {
    if (id.startsWith('char_')) out[id] = skin;
  }
  for (const [id, skin] of Object.entries(entries)) {
    if (id.startsWith('char_')) continue;
    const charId = chessOf(id)?.charId;
    if (charId) {
      if (!Object.hasOwn(out, charId)) out[charId] = skin;
    } else out[id] = skin;
  }
  return out;
}

/**
 * The chosen skins (per browser), the sync state, and the skin currently being installed — kept apart from the
 * app store for the same reason the loadout is.
 */
export const skinsStore = createStore({ entries: normalizeSkinChoices(loadPref(SKINS_PREF, null)), sync: 'idle' });

/** Replace the whole selection (persisted at once; the sync picks the change up). */
export function setSkins(entries) {
  const next = normalizeSkinChoices(entries);
  savePref(SKINS_PREF, next);
  skinsStore.set({ entries: next });
}

/** Choose a skin for one operator. */
export function setSkin(charId, skinId) {
  const id = data.lookup('chess', charId)?.charId || charId;
  setSkins({ ...skinsStore.get().entries, [id]: skinId });
}

/** Drop one operator's choice (it goes back to its default model). */
export function clearSkin(charId) {
  const next = normalizeSkinChoices(skinsStore.get().entries);
  delete next[data.lookup('chess', charId)?.charId || charId];
  setSkins(next);
}

/** The skin this browser picked for an operator, or null. */
export const skinFor = (id) => skinsStore.get().entries[data.lookup('chess', id)?.charId || id] || null;

/** Normal and promoted copies share the base chess's skin choice. */
export function portraitSkinFor(chess, entries) {
  if (!chess) return null;
  const id = chess.baseId || (chess.isGolden ? chess.chessId?.replace(/_b$/, '_a') : chess.chessId);
  return entries?.[chess.charId] || entries?.[id] || entries?.[chess.chessId] || null;
}

function migrateStoredSkins() {
  const old = skinsStore.get().entries, next = normalizeSkinChoices(old);
  if (JSON.stringify(old) !== JSON.stringify(next)) setSkins(next);
}
data.subscribe((name) => { if (name === 'chess') migrateStoredSkins(); });

/**
 * Every skin of an operator (built-in full set).
 *
 * Takes the OPERATOR id (`char_498_inside`), not the chess id (`chess_char_1_01_a`): both data/skins.json and
 * data/assets.json are grouped per operator, while a skin *choice* is stored per chess — see ui/skinPicker.js.
 * @param {string} charId
 * @returns {{ id: string, name: string, group: string, installed: boolean }[]}
 */
export function availableSkins(charId) {
  const list = data.get('skins')?.chars?.[charId];
  if (!Array.isArray(list)) return [];
  return list.map((s) => ({ id: s.id, name: s.name, group: s.group || '', installed: true }));
}

/** Whether this install has the files for a skin (all 174 skins are built-in). @param {string} charId */
export function isInstalled(charId, skinId) {
  return true;
}

/** Load what the picker needs (the catalogue, and the manifest that says what is installed). */
export function loadSkinData() {
  data.load('chess').catch(() => {});
  data.load('skins').catch(() => {});
  data.load('assets').catch(() => {});
}

/**
 * Keep the server's copy of this browser's skins current.
 *
 * Mirrors installLoadoutSync, minus the sanitising: the loadout has to be checked against data/chess.json before
 * it is sent (a stale entry would be dropped by the server), whereas a skinId needs no lookup to be sent — the
 * server keeps the entries whose chess it recognises and drops the rest, and an unknown skinId is harmless.
 * @param {{ net: any, timers?: { setTimeout: Function, clearTimeout: Function } }} deps
 * @returns {{ flush: () => Promise<void>, dispose: () => void }}
 */
export function installSkinsSync({ net, timers } = {}) {
  const T = timers || { setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms), clearTimeout: (id) => globalThis.clearTimeout(id) };
  let timer = null;
  let seq = 0;
  let pendingJson = null;
  let lastSent = null;
  let disposed = false;

  const setState = (sync) => { if (skinsStore.get().sync !== sync) skinsStore.set({ sync }); };
  const schedule = (ms = SYNC_DEBOUNCE_MS) => {
    if (disposed) return;
    T.clearTimeout(timer);
    setState('pending');
    timer = T.setTimeout(() => { timer = null; void flush(); }, ms);
  };

  async function flush() {
    if (disposed || net.status !== 'online') { setState('idle'); return; }
    try {
      await data.load('chess');
      if (disposed || net.status !== 'online') return;
      migrateStoredSkins();
      // The 0.3.3 wire and battle state are keyed by operator, never by chess slot.
      const skins = Object.fromEntries(Object.entries(skinsStore.get().entries).filter(([id]) => id.startsWith('char_')));
      const json = JSON.stringify(skins);
      if (json === pendingJson) return;
      if (json === lastSent && pendingJson == null) { setState('synced'); return; }
      const my = ++seq;
      pendingJson = json;
      setState('sending');
      try {
        await net.request('room.skins', { skins });
        if (my !== seq) return;
        pendingJson = null;
        lastSent = json;
        setState('synced');
      } catch (err) {
        if (my !== seq) return;
        pendingJson = null;
        const code = err && err.code;
        if (code === 'RATE' || code === 'TIMEOUT' || code === 'OFFLINE') { schedule(RETRY_MS); return; }
        console.warn('[skins] room.skins refused', code, err && err.detail);
        setState('error');
      }
    } catch (e) {
      console.warn('[skins] sync failed', e);
      setState('error');
    }
  }

  const offWelcome = net.on('welcome', () => { lastSent = null; pendingJson = null; seq++; schedule(50); });
  const offStore = skinsStore.subscribe((s, prev) => { if (s.entries !== prev.entries) schedule(); });

  return {
    flush,
    dispose() {
      disposed = true;
      T.clearTimeout(timer);
      offWelcome?.();
      offStore?.();
    },
  };
}

export const SKINS_KEY = 'entries';
export const SKINS_SYNC_KEY = 'sync';
export function ownerSkin(charId, { ownerId, myId = null, players = [], localSkins = {}, skin = null, otherSkins = true } = {}) {
  if (!charId || ownerId === null) return null;
  if (ownerId === undefined) return (typeof localSkins[charId] === 'string' ? localSkins[charId] : null);
  if (ownerId !== myId && !otherSkins) return null;
  const owner = players.find((p) => p.playerId === ownerId);
  if (owner) return (typeof owner.skins?.[charId] === 'string' ? owner.skins[charId] : null);
  return typeof skin === 'string' ? skin : null;
}
export function parseStoredSkins(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let kept = 0;
  for (const [charId, skinId] of Object.entries(raw)) {
    if (kept >= 256) break;
    if (typeof charId !== 'string' || !charId || typeof skinId !== 'string' || !skinId) continue;
    out[charId] = skinId;
    kept++;
  }
  return out;
}
