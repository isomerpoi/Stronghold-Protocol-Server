// In-Game Puzzle Lab Controller & Live Sandbox Creator Toolbox (v3)
// Runs 100% inside the native /v024/ GameScreen via net.inject() + Match session API (zero separate webpage!).
// Includes cross-version cs/simRevision alignment (0 false worker takeovers) & Test-Mode-style Monster Picker with Avatars.

import { net, NetError } from '/js/net.js';
import { store, emptyMatch } from '/js/store.js';
import { data } from '/js/data.js';
import { contentSet, contentFor } from '/js/content.js';
import { toast } from '/js/ui/toasts.js';
import { GAME_FILES } from '/js/ui/gameComponents.js';
import { enemyIconUrl, chessAvatarUrl, itemIconUrl } from '/js/ui/assetUrls.js';
import { DEFAULT_VERSION, shownVersion, welcomeVersion } from '/js/versions.js';

const API_BASE = '/puzzle-api';

const PROF_LABELS = {
  PIONEER: '先锋', WARRIOR: '近卫', TANK: '重装', SNIPER: '狙击',
  CASTER: '术师', MEDIC: '医疗', SUPPORT: '辅助', SPECIAL: '特种',
};

const TIER_COLORS = ['#8f9d98', '#ccc8c0', '#8bd7a3', '#76b8d2', '#b296d3', '#e1c17b', '#f5a576'];

const RANK_BADGE = {
  NORMAL: { text: '普通', cls: '' },
  ELITE: { text: '精英', cls: 'is-elite' },
  BOSS: { text: '领袖', cls: 'is-boss' },
};

let activeSession = null; // { sid, mode, version, meta, catalog, onReturnToPlaza, origPlayerId }
let interceptorInstalled = false;
let hudRoot = null;
let hudState = {
  collapsed: false,
  studioTab: 'spawn', // 'spawn' | 'enemies' | 'shop' | 'rules'
  search: '',
  profFilter: 'ALL',
  spawnPage: 0,
  spawnGolden: false,
  editShopPage: 0,
  shopSearch: '',
  // Test-Mode-style Enemy Picker state
  enemyQuery: '',
  enemyFilter: 'ALL', // 'ALL' | 'SELECTED' | 'NORMAL' | 'ELITE' | 'BOSS' | 'FLY'
  enemyPage: 0,
  selectedEnemyKey: '',
  customCount: 3,
  customTime: 2,
  customInterval: 1.8,
  customRoute: -1, // -1 = auto ground/fly route
  showHint: true,
  outcome: null,
  liked: false,
  publishing: false,
};

export function getActiveLobbyVersion() {
  try {
    return shownVersion(store.get()) || DEFAULT_VERSION;
  } catch {
    return DEFAULT_VERSION;
  }
}

const FALLBACK_VERSION_CS = {
  'act3autochess@V3_1U': '601f9a3a0d9025aaf772fff6bdc098d07fa102e2575ade4eb34a7c8806af4f91',
  'act3autochess@V3_1': '9470e4c469154f44213b1742af11a18f123b2a5c684a7f6783a0bba3cbdc6135',
  'act3autochess@V3_1F': '2faa4968af3b8709a7f0f511dc94e50a49dc7ebc68637837a7dcef534ff1cfdc',
};

function resolveVersionSimMeta(versionId) {
  const ver = versionId || activeSession?.version || DEFAULT_VERSION;
  if (!ver || ver === DEFAULT_VERSION) {
    return { cs: null, simRevision: null };
  }
  const s = store.get();
  const entry = welcomeVersion(s, ver);
  const csState = contentSet.get();
  const cs = entry?.cs || (csState?.version === ver && csState?.cs ? csState.cs : null) || FALLBACK_VERSION_CS[ver] || null;
  const simRevision = /^act3autochess@V3_1[FU]?$/i.test(ver) ? 'guicheng-20261203-trail' : null;
  return { cs, simRevision };
}

export async function pzGet(path) {
  const r = await fetch(`${API_BASE}/${path}`, { credentials: 'include', cache: 'no-store' });
  return r.json();
}

export async function pzPost(path, body) {
  const r = await fetch(`${API_BASE}/${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return r.json();
}

export function encodePuzzleCode(recordOrMeta) {
  const payload = {
    v: 1,
    title: recordOrMeta.title || '未命名残局',
    hint: recordOrMeta.hint || '',
    category: recordOrMeta.category || 'economy',
    difficulty: recordOrMeta.difficulty || 3,
    authorName: recordOrMeta.authorName || '博士',
    puzzle: recordOrMeta.puzzle,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'SPZ1:' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePuzzleCode(codeStr) {
  const raw = String(codeStr || '').trim();
  const body = raw.startsWith('SPZ1:') ? raw.slice(5).trim() : raw;
  if (body.startsWith('{')) {
    const obj = JSON.parse(body);
    return obj.puzzle ? obj : { title: '导入残局', hint: '', category: 'economy', difficulty: 3, puzzle: obj };
  }
  const b64 = body.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64 + '==='.slice((b64.length + 3) % 4);
  const bin = atob(pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const obj = JSON.parse(new TextDecoder().decode(bytes));
  if (!obj || !obj.puzzle) throw new Error('无效的残局码');
  return obj;
}

const catalogMem = new Map();
export async function loadPuzzleCatalog(versionId) {
  const ver = versionId || getActiveLobbyVersion();
  if (catalogMem.has(ver)) return catalogMem.get(ver);
  const j = await pzGet(`catalog?version=${encodeURIComponent(ver)}`);
  if (!j?.ok) throw new Error(j?.error || '加载残局目录失败');
  catalogMem.set(ver, j);
  return j;
}

async function ensureVersionContentReady(versionId) {
  const { cs, simRevision } = resolveVersionSimMeta(versionId);
  if (cs) {
    try {
      await Promise.race([
        contentFor(cs),
        new Promise(r => setTimeout(r, 45000)),
      ]);
    } catch {}
  }
  return resolveVersionSimMeta(versionId);
}

async function injectFrames(frames) {
  if (!Array.isArray(frames) || !frames.length) return;
  const first = frames.filter(f => f && f.t !== 'b.start');
  const starts = frames.filter(f => f && f.t === 'b.start');
  for (const f of first) {
    if (typeof f.t === 'string') {
      try { net.inject(f.t, f); } catch (err) { console.warn('[puzzle-lab] inject error:', f.t, err); }
    }
  }
  if (starts.length) {
    // Ensure store.content.vanilla is always present so runner's ensureSim(cs) never falls back to null when offline
    const curS = store.get();
    if (!curS?.content?.vanilla) {
      store.set({ content: { ...(curS?.content || {}), vanilla: '0'.repeat(64) } });
    }
    // Guarantee the active version's content set is held by content.js and attach cs + simRevision to b.start
    const { cs, simRevision } = await ensureVersionContentReady(activeSession?.version);
    await new Promise(r => setTimeout(r, 20));
    for (const raw of starts) {
      const nextSpec = { ...(raw.spec || {}) };
      if (!activeSession?.version || activeSession.version === DEFAULT_VERSION) {
        delete nextSpec.cs;
      } else if (cs) {
        nextSpec.cs = cs;
      }
      if (simRevision) nextSpec.simRevision = simRevision;
      const patched = {
        ...raw,
        authoritative: true,
        spec: nextSpec,
      };
      try { net.inject(patched.t, patched); } catch (err) { console.warn('[puzzle-lab] b.start inject error:', err); }
    }
  }
}

// Warm browser combat simulator in background as soon as Puzzle Lab is opened
import('/js/battle/simLoader.js').then(m => m.loadBrowserSim?.()).catch(() => {});

function installPuzzleNetInterceptor() {
  if (interceptorInstalled) return;
  interceptorInstalled = true;

  const origRequest = net.request.bind(net);
  const origSend = net.send.bind(net);

  net.request = function (t, fields = {}, opts = {}) {
    if (!activeSession) return origRequest(t, fields, opts);
    if (t === 'state.resync') {
      return Promise.resolve({ t: 'ok', ok: true, roomCode: 'PZLB' });
    }
    if (t === 'g.leave' || t === 'room.leave') {
      exitPuzzleSession({ reopenPlaza: true });
      return Promise.resolve({ t: 'ok', ok: true });
    }
    if (typeof t === 'string' && (t.startsWith('g.') || t.startsWith('b.'))) {
      return handleLocalGameIntent(t, fields);
    }
    return origRequest(t, fields, opts);
  };

  net.send = function (t, fields = {}) {
    if (!activeSession) return origSend(t, fields);
    if (typeof t === 'string' && (t.startsWith('g.') || t.startsWith('b.'))) {
      if (t === 'b.progress') return true;
      void handleLocalGameIntent(t, fields).catch(() => {});
      return true;
    }
    return origSend(t, fields);
  };

  store.subscribe((s) => {
    if (!activeSession) return;
    if (s.me?.playerId !== activeSession.playerId) {
      store.set({ me: { ...s.me, playerId: activeSession.playerId } });
    }
  });

  // Re-render avatars once version contentSet finishes loading assets.json
  let lastCsStatus = contentSet.get()?.status;
  contentSet.subscribe((cs) => {
    if (cs?.status !== lastCsStatus) {
      lastCsStatus = cs?.status;
      if (activeSession && cs?.status === 'ready') renderInGameHud();
    }
  });
}

async function handleLocalGameIntent(t, fields) {
  const sess = activeSession;
  if (!sess) throw new NetError('OFFLINE');
  const simMeta = resolveVersionSimMeta(sess.version);
  const res = await pzPost('session/act', { sid: sess.sid, t, fields, ...simMeta });
  if (res.meta) {
    sess.meta = res.meta;
    sess.mode = res.meta.mode;
  }
  if (res.frames?.length) await injectFrames(res.frames);
  if (res.toast) toast(res.toast, res.ok ? 'info' : 'warn');
  if (res.outcome) {
    hudState.outcome = res.outcome;
    if (res.outcome.cleared && sess.meta?.puzzleId && sess.mode === 'play') {
      pzPost('interact', { id: sess.meta.puzzleId, action: 'clear' }).catch(() => {});
    }
  }
  renderInGameHud();
  if (!res.ok) {
    throw new NetError(res.code || 'BAD_TARGET', res.toast || res.error || undefined, res.detail || undefined);
  }
  return { t: 'ok', ok: true };
}

export async function enterPuzzleSession({ mode = 'play', record = null, onReturnToPlaza = null }) {
  installPuzzleNetInterceptor();
  const curStore = store.get();
  const targetVer = record?.puzzle?.version || record?.version || getActiveLobbyVersion();

  if (targetVer === DEFAULT_VERSION) {
    await data.loadAll(GAME_FILES).catch(() => {});
  } else {
    await data.load('assets').catch(() => {});
  }
  const catalog = await loadPuzzleCatalog(targetVer);

  const origPlayerId = curStore.me?.playerId || null;
  const playerId = origPlayerId || 'pz_doc_local';
  const playerName = curStore.me?.name || '博士';
  const simMeta = resolveVersionSimMeta(targetVer);

  const startRes = await pzPost('session/start', {
    mode,
    version: targetVer,
    ...simMeta,
    playerId,
    playerName,
    puzzleId: record?.id || null,
    title: record?.title || (mode === 'studio' ? '' : '残局挑战'),
    hint: record?.hint || '',
    category: record?.category || 'economy',
    difficulty: record?.difficulty || 2,
    puzzle: record?.puzzle || catalog.starterPuzzles[0]?.puzzle,
  });

  if (!startRes?.ok) {
    toast(startRes?.error || '启动残局对局失败', 'error');
    return false;
  }

  if (mode === 'play' && record?.id && !record.official) {
    pzPost('interact', { id: record.id, action: 'play' }).catch(() => {});
  }

  activeSession = {
    sid: startRes.sid,
    mode: startRes.meta.mode,
    version: targetVer,
    playerId,
    origPlayerId,
    meta: startRes.meta,
    catalog,
    viewer: null,
    onReturnToPlaza,
  };

  pzGet('me').then(r => { if (activeSession && r?.viewer) { activeSession.viewer = r.viewer; renderInGameHud(); } }).catch(() => {});

  hudState = {
    ...hudState,
    collapsed: false,
    outcome: null,
    liked: false,
    publishing: false,
    spawnPage: 0,
    enemyPage: 0,
    selectedEnemyKey: catalog.enemies[0]?.key || '',
  };

  const sNow = store.get();
  const nextVersions = Array.isArray(sNow.versions) && sNow.versions.length
    ? sNow.versions
    : (targetVer !== DEFAULT_VERSION && simMeta.cs
        ? [{ id: targetVer, cs: simMeta.cs, family: 'covenant', label: targetVer, roomModes: ['solo', 'coop'], default: true }]
        : sNow.versions);
  store.set({
    session: { ...sNow.session, entered: true, preloadRequired: false, preloadReady: true },
    me: { ...sNow.me, playerId, name: playerName },
    content: sNow.content?.vanilla ? sNow.content : { ...(sNow.content || {}), vanilla: '0'.repeat(64) },
    ...(nextVersions ? { versions: nextVersions } : {}),
    ...(targetVer ? { lobbyVersion: targetVer } : {}),
    room: null,
    match: emptyMatch(),
    replaying: false,
  });

  await injectFrames(startRes.frames);
  // Warm version content set in background immediately so battle start has 0ms wait
  if (targetVer !== DEFAULT_VERSION) {
    void ensureVersionContentReady(targetVer);
  }
  ensureHudStyle();
  renderInGameHud();
  return true;
}

export function exitPuzzleSession({ reopenPlaza = false } = {}) {
  const cb = activeSession?.onReturnToPlaza;
  const origPid = activeSession?.origPlayerId;
  activeSession = null;
  hudState.outcome = null;
  if (hudRoot) {
    hudRoot.remove();
    hudRoot = null;
  }
  const s = store.get();
  store.set({
    room: null,
    match: emptyMatch(),
    replaying: false,
    ...(origPid ? { me: { ...s.me, playerId: origPid } } : {}),
  });
  if (reopenPlaza && typeof cb === 'function') {
    setTimeout(() => cb(), 40);
  }
}

async function runSessionReset(kind) {
  if (!activeSession) return;
  hudState.outcome = null;
  const simMeta = resolveVersionSimMeta(activeSession.version);
  const r = await pzPost('session/reset', { sid: activeSession.sid, kind, ...simMeta });
  if (!r?.ok) { toast(r?.error || '重置失败', 'error'); return; }
  activeSession.meta = r.meta;
  activeSession.mode = r.meta.mode;
  store.patch('match', { result: null });
  await injectFrames(r.frames);
  renderInGameHud();
  if (kind === 'keep_lineup') toast('🔄 已瞬回战前阵容，可直接微调站位或朝向重试！', 'info');
  else if (kind === 'full_reset') toast('⏪ 已重置回本关初始状态', 'info');
  else if (kind === 'switch_to_studio') toast('🛠️ 已切回牌桌摆题模式', 'info');
}

async function runStudioCmd(cmd, extra = {}) {
  if (!activeSession) return;
  const simMeta = resolveVersionSimMeta(activeSession.version);
  const r = await pzPost('session/studio', { sid: activeSession.sid, cmd, ...simMeta, ...extra });
  if (!r?.ok) { toast(r?.error || '操作失败', 'error'); return; }
  if (r.meta) {
    activeSession.meta = r.meta;
    activeSession.mode = r.meta.mode;
  }
  if (r.frames?.length) await injectFrames(r.frames);
  if (r.toast) toast(r.toast, 'success');
  hudState.outcome = null;
  renderInGameHud();
}

// ---- HUD & Sandbox Creator Toolbox DOM (with Test-Mode Avatar Cards & Monster Picker) ----

let hudStyleDone = false;
function ensureHudStyle() {
  if (hudStyleDone) return;
  hudStyleDone = true;
  const st = document.createElement('style');
  st.textContent = `
#sp-pz-ingame-hud {
  position: fixed; inset: 0; pointer-events: none; z-index: 9200;
  font-family: 'ArkCN', 'HarmonyOS Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
  color: #eaf3ef;
}
#sp-pz-ingame-hud * { box-sizing: border-box; }
.sp-pzhud-stack {
  pointer-events: none; position: fixed; top: 52px; left: 12px;
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px; max-width: min(840px, 82vw);
}
.sp-pzhud-pill {
  pointer-events: auto;
  display: flex; align-items: center; flex-wrap: wrap; gap: 5px;
  padding: 5px 9px; border-radius: 8px;
  background: rgba(10, 19, 17, 0.88); border: 1px solid rgba(46, 230, 189, 0.45);
  box-shadow: 0 8px 24px rgba(0,0,0,.55); backdrop-filter: blur(6px); font-size: 12px;
}
.sp-pzhud-tag {
  padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 800;
  background: rgba(46, 230, 189, 0.18); color: #2ee6bd;
}
.sp-pzhud-tag--gold { background: rgba(245, 189, 88, 0.22); color: #f7c568; }
.sp-pzhud-btn {
  pointer-events: auto; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: 26px; padding: 0 9px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2);
  background: rgba(255,255,255,.08); color: #ecf5f1; font-size: 12px; font-weight: 700;
  cursor: pointer; transition: all .12s; white-space: nowrap;
}
.sp-pzhud-btn:hover:not(:disabled) { border-color: #2ee6bd; background: rgba(46, 230, 189, 0.16); color: #fff; }
.sp-pzhud-btn:disabled { opacity: .42; cursor: not-allowed; }
.sp-pzhud-btn--pri { background: linear-gradient(135deg, #2ee6bd, #1cb894); color: #042019; border-color: transparent; }
.sp-pzhud-btn--pri:hover:not(:disabled) { filter: brightness(1.08); color: #042019; }
.sp-pzhud-btn--gold { background: linear-gradient(135deg, #f5bd58, #da8b26); color: #1f1202; border-color: transparent; }
.sp-pzhud-btn--gold:hover:not(:disabled) { filter: brightness(1.08); color: #1f1202; }
.sp-pzhud-btn--danger { border-color: rgba(255,95,95,.45); color: #ff9d9d; }
.sp-pzhud-hint {
  pointer-events: auto; max-width: min(460px, 68vw);
  padding: 6px 10px; border-radius: 6px; background: rgba(11, 22, 19, 0.86);
  border-left: 3px solid #f5bd58; font-size: 12px; color: #dbe9e4; line-height: 1.45;
}

/* Studio Drawer */
.sp-pzstudio {
  pointer-events: auto; position: fixed; top: 50px; left: 10px; bottom: 58px;
  width: min(378px, 88vw); display: flex; flex-direction: column;
  background: rgba(13, 21, 19, 0.95); border: 1px solid rgba(46, 230, 189, 0.45);
  border-radius: 10px; box-shadow: 0 16px 44px rgba(0,0,0,.76); backdrop-filter: blur(8px);
  overflow: hidden;
}
.sp-pzstudio__head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  padding: 8px 10px; background: rgba(20, 36, 32, 0.96); border-bottom: 1px solid rgba(255,255,255,.1);
}
.sp-pzstudio__tabs {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 6px 8px;
  background: rgba(8, 14, 13, 0.86); border-bottom: 1px solid rgba(255,255,255,.08);
}
.sp-pzstudio__tab {
  height: 27px; padding: 0 4px; border-radius: 5px; border: 1px solid transparent; background: transparent;
  color: #9bb2ac; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap;
}
.sp-pzstudio__tab.is-on { background: rgba(46, 230, 189, 0.18); border-color: rgba(46, 230, 189, 0.5); color: #2ee6bd; }
.sp-pzstudio__body {
  flex: 1; overflow-y: auto; padding: 8px 10px; display: flex; flex-direction: column; gap: 8px; font-size: 12px;
}
.sp-pzstudio__foot {
  padding: 8px 10px; background: rgba(16, 29, 26, 0.96); border-top: 1px solid rgba(255,255,255,.1);
  display: flex; gap: 6px; align-items: center;
}
.sp-pz-input, .sp-pz-select {
  width: 100%; height: 28px; padding: 0 8px; border-radius: 5px;
  border: 1px solid rgba(255,255,255,.18); background: rgba(5, 10, 9, 0.88); color: #eef6f3; font-size: 12px;
}
.sp-pz-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.sp-pz-grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
.sp-pz-grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }

/* Test-Mode-style Operator / Item Avatar Grid */
.sp-pz-card-grid {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px;
}
.sp-pz-avcard {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px;
  padding: 5px 4px 4px; border-radius: 6px; border: 1px solid rgba(255,255,255,.13);
  border-bottom: 2px solid var(--tier-col, #8bd7a3);
  background: rgba(22, 34, 31, 0.9); color: #eaf3ef; font-size: 11px; cursor: pointer;
  overflow: hidden; transition: border-color .12s, background .12s;
}
.sp-pz-avcard:hover { border-color: #2ee6bd; background: rgba(46, 230, 189, 0.16); }
.sp-pz-avcard__img {
  width: 44px; height: 44px; border-radius: 4px; background: rgba(6, 12, 11, 0.85);
  object-fit: contain; display: block; flex-shrink: 0;
}
.sp-pz-avcard__fb {
  width: 44px; height: 44px; border-radius: 4px; background: rgba(255,255,255,.06);
  display: flex; align-items: center; justify-content: center; font-weight: 800; color: #9cb5ae; font-size: 14px;
}
.sp-pz-avcard__nm {
  width: 100%; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700;
}
.sp-pz-avcard__tag {
  position: absolute; top: 3px; left: 3px; padding: 0 4px; border-radius: 3px;
  background: rgba(0,0,0,.72); color: #cfe2dc; font-size: 9.5px; line-height: 14px;
}

/* Test-Mode-style Enemy List (.sp-te-*) */
.sp-te-filters { display: flex; flex-wrap: wrap; gap: 4px; }
.sp-te-pill {
  height: 23px; padding: 0 7px; border-radius: 4px; border: 1px solid rgba(255,255,255,.15);
  background: rgba(255,255,255,.05); color: #afc4be; font-size: 11px; font-weight: 700; cursor: pointer;
}
.sp-te-pill.is-on { background: rgba(46, 230, 189, 0.2); border-color: #2ee6bd; color: #2ee6bd; }
.sp-te-chosen {
  padding: 7px 8px; border-radius: 7px; background: rgba(28, 44, 39, 0.92);
  border: 1px solid rgba(245, 189, 88, 0.5); display: flex; flex-direction: column; gap: 6px;
}
.sp-te-list {
  display: flex; flex-direction: column; gap: 4px;
}
.sp-te-entry {
  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 46px;
  padding: 4px 7px; border-radius: 6px; border: 1px solid rgba(255,255,255,.11);
  background: rgba(21, 31, 29, 0.88); color: #eaf3ef; text-align: left; cursor: pointer;
  transition: border-color .12s, background .12s;
}
.sp-te-entry:hover { border-color: rgba(46, 230, 189, 0.55); background: rgba(30, 48, 44, 0.92); }
.sp-te-entry.is-sel { border-color: #f5bd58; background: rgba(96, 75, 42, 0.52); }
.sp-te-ava {
  width: 38px; height: 38px; border-radius: 5px; background: rgba(7, 12, 11, 0.9);
  border: 1px solid rgba(255,255,255,.14); display: flex; align-items: center; justify-content: center;
  flex-shrink: 0; overflow: hidden; position: relative;
}
.sp-te-ava.is-elite { border-color: rgba(245, 189, 88, 0.65); }
.sp-te-ava.is-boss { border-color: rgba(255, 98, 98, 0.78); }
.sp-te-ava img { width: 38px; height: 38px; object-fit: contain; display: block; }
.sp-te-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.sp-te-title { display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 700; color: #f2f8f5; }
.sp-te-title span.nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-te-sub { font-size: 10.5px; color: #9eb4ae; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-te-rk {
  padding: 0 4px; border-radius: 3px; font-size: 9.5px; font-weight: 800; line-height: 14px; flex-shrink: 0;
  background: rgba(255,255,255,.1); color: #bcd0ca;
}
.sp-te-rk.is-elite { background: rgba(245, 189, 88, 0.22); color: #f7c568; }
.sp-te-rk.is-boss { background: rgba(255, 92, 92, 0.25); color: #ff9494; }
.sp-te-rk.is-fly { background: rgba(98, 195, 255, 0.2); color: #7ed0ff; }
.sp-te-right { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
.sp-te-cnt { color: #f7c568; font-weight: 800; font-size: 12px; }
.sp-te-qadd {
  width: 24px; height: 24px; border-radius: 4px; border: 1px solid rgba(46,230,189,.45);
  background: rgba(46,230,189,.15); color: #2ee6bd; font-weight: 800; font-size: 14px;
  display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
}
.sp-te-qadd:hover { background: #2ee6bd; color: #052019; }

.sp-pz-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.sp-pz-chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px;
  background: rgba(255,255,255,.09); border: 1px solid rgba(255,255,255,.1); font-size: 11px;
}
.sp-pz-chip img { width: 16px; height: 16px; object-fit: contain; border-radius: 2px; }
.sp-pz-chip button { border: 0; background: none; color: #ff8e8e; cursor: pointer; padding: 0 2px; font-weight: 800; }

/* Outcome Modal inside GameScreen */
.sp-pz-outcome-ov {
  pointer-events: auto; position: fixed; inset: 0; background: rgba(4, 10, 9, 0.72);
  display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 9500;
}
.sp-pz-outcome-box {
  width: min(460px, 92vw); padding: 18px 20px; border-radius: 10px;
  background: linear-gradient(160deg, #12211e, #0b1412);
  border: 1px solid rgba(46, 230, 189, 0.5); box-shadow: 0 20px 60px rgba(0,0,0,.82);
  display: flex; flex-direction: column; gap: 12px;
}
`;
  document.head.appendChild(st);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function renderAvatarImg(url, fallbackChar, cls = 'sp-pz-avcard__img') {
  const fb = esc((fallbackChar || '?').slice(0, 1));
  if (!url) return `<span class="sp-pz-avcard__fb">${fb}</span>`;
  return `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="this.style.display='none'" />`;
}

function renderInGameHud() {
  if (!activeSession) {
    if (hudRoot) { hudRoot.remove(); hudRoot = null; }
    return;
  }
  if (!hudRoot) {
    hudRoot = document.createElement('div');
    hudRoot.id = 'sp-pz-ingame-hud';
    document.body.appendChild(hudRoot);
  }

  const sess = activeSession;
  const meta = sess.meta || {};
  const pz = meta.puzzle || {};
  const cat = sess.catalog;
  const assets = data.get('assets');
  const isStudio = sess.mode === 'studio';
  const isVerify = sess.mode === 'verify';

  const plannedSpawns = Array.isArray(pz.customSpawns) ? pz.customSpawns : [];
  const plannedCountByKey = new Map();
  let totalPlannedMonsters = 0;
  for (const s of plannedSpawns) {
    const n = Number(s.count) || 1;
    totalPlannedMonsters += n;
    plannedCountByKey.set(s.enemyKey, (plannedCountByKey.get(s.enemyKey) || 0) + n);
  }

  let htmlStr = '';

  if (isStudio) {
    if (hudState.collapsed) {
      htmlStr += `
        <div class="sp-pzhud-stack">
          <div class="sp-pzhud-pill">
            <span class="sp-pzhud-tag sp-pzhud-tag--gold">🛠️ 残局摆题模式</span>
            <button class="sp-pzhud-btn sp-pzhud-btn--pri" data-act="toggle-collapse">▶ 展开出题工具箱</button>
            <button class="sp-pzhud-btn sp-pzhud-btn--gold" data-act="studio-verify">🧪 保存盘面并试玩验题</button>
            <button class="sp-pzhud-btn" data-act="exit-plaza">← 返回残局列表</button>
          </div>
        </div>
      `;
    } else {
      // Tab 1: Operators & Items with avatars
      const q = hudState.search.trim().toLowerCase();
      const showItems = hudState.profFilter === 'ITEM';
      const fullSpawnList = showItems
        ? cat.items.filter(it => !q || it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q))
        : cat.operators.filter(op => (hudState.profFilter === 'ALL' || op.profession === hudState.profFilter) && (!q || op.name.toLowerCase().includes(q) || op.chessId.toLowerCase().includes(q)));
      const SPAWN_PER_PAGE = 28;
      const spawnPages = Math.max(1, Math.ceil(fullSpawnList.length / SPAWN_PER_PAGE));
      const spawnPageAt = Math.min(hudState.spawnPage, spawnPages - 1);
      const pagedSpawnList = fullSpawnList.slice(spawnPageAt * SPAWN_PER_PAGE, (spawnPageAt + 1) * SPAWN_PER_PAGE);

      // Tab 2: Full Test-Mode-style Enemies with avatars
      const eq = hudState.enemyQuery.trim().toLowerCase();
      const ef = hudState.enemyFilter;
      const filteredEnemies = cat.enemies.filter(e => {
        if (ef === 'SELECTED' && !plannedCountByKey.has(e.key)) return false;
        if (ef === 'NORMAL' && e.rank !== 'NORMAL') return false;
        if (ef === 'ELITE' && e.rank !== 'ELITE') return false;
        if (ef === 'BOSS' && e.rank !== 'BOSS') return false;
        if (ef === 'FLY' && !e.fly) return false;
        if (!eq) return true;
        return `${e.name} ${e.handbookIndex} ${e.key}`.toLowerCase().includes(eq);
      });
      const ENEMY_PER_PAGE = 30;
      const enemyPages = Math.max(1, Math.ceil(filteredEnemies.length / ENEMY_PER_PAGE));
      const enemyPageAt = Math.min(hudState.enemyPage, enemyPages - 1);
      const pagedEnemies = filteredEnemies.slice(enemyPageAt * ENEMY_PER_PAGE, (enemyPageAt + 1) * ENEMY_PER_PAGE);
      const chosenEnemy = cat.enemies.find(e => e.key === hudState.selectedEnemyKey) || pagedEnemies[0] || cat.enemies[0] || null;
      const routeCount = Math.max(1, Number(meta.routeCount) || 4);

      // Tab 3: Shop
      const curShopCards = pz.shopPages?.[hudState.editShopPage] || [];
      const sq = hudState.shopSearch.trim().toLowerCase();

      htmlStr += `
        <aside class="sp-pzstudio">
          <div class="sp-pzstudio__head">
            <div style="display:flex;align-items:center;gap:6px">
              <span class="sp-pzhud-tag sp-pzhud-tag--gold">牌桌出题器</span>
              <strong style="font-size:13px">真棋盘摆阵 & 添加怪物</strong>
            </div>
            <div style="display:flex;gap:4px">
              <button class="sp-pzhud-btn" title="收起抽屉以便无遮挡摆棋盘" data-act="toggle-collapse">◀ 收起</button>
              <button class="sp-pzhud-btn" title="退出到残局列表" data-act="exit-plaza">✕</button>
            </div>
          </div>

          <div class="sp-pzstudio__tabs">
            <button class="sp-pzstudio__tab ${hudState.studioTab === 'spawn' ? 'is-on' : ''}" data-tab="spawn">1.干员装备</button>
            <button class="sp-pzstudio__tab ${hudState.studioTab === 'enemies' ? 'is-on' : ''}" data-tab="enemies">2.添加怪物${totalPlannedMonsters ? `(${totalPlannedMonsters})` : ''}</button>
            <button class="sp-pzstudio__tab ${hudState.studioTab === 'shop' ? 'is-on' : ''}" data-tab="shop">3.资金商店</button>
            <button class="sp-pzstudio__tab ${hudState.studioTab === 'rules' ? 'is-on' : ''}" data-tab="rules">4.地图规则</button>
          </div>

          <div class="sp-pzstudio__body" id="sp-pzstudio-scroll">
            ${hudState.studioTab === 'spawn' ? `
              <div style="color:#9cb5ae;line-height:1.4">
                💡 点头像<b>直接发进底部手牌区</b>：拖上 3D 棋盘的作为「开局残阵」，留在手牌区的作为「挑战者初始手牌」。
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:4px">
                <button class="sp-pzhud-btn" data-tpl="0">📐 布阵模板</button>
                <button class="sp-pzhud-btn" data-tpl="1">💰 D牌模板</button>
                <button class="sp-pzhud-btn" data-tpl="2">🔨 锻造模板</button>
                <button class="sp-pzhud-btn sp-pzhud-btn--danger" data-act="studio-clear">🧹 清空盘面</button>
              </div>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:4px 6px;border-radius:5px;background:rgba(255,255,255,.05)">
                <input type="checkbox" id="sp-pz-lock-chk" ${meta.lockBoardPieces !== false ? 'checked' : ''} />
                <span>🔒 锁定棋盘上的开局棋子（禁卖/禁撤回）</span>
              </label>
              ${cat.fusionPairs?.length ? `
                <div>
                  <div style="color:#9cb5ae;margin-bottom:4px">✨ 一键发入可合成/进阶散件对：</div>
                  <div style="display:flex;flex-wrap:wrap;gap:4px">
                    ${cat.fusionPairs.map((fp, idx) => `<button class="sp-pzhud-btn" data-fuse="${idx}">+ ${esc(fp.name)}</button>`).join('')}
                  </div>
                </div>
              ` : ''}
              <div class="sp-pz-grid2">
                <input class="sp-pz-input" id="sp-pz-search" placeholder="🔍 搜干员或装备名…" value="${esc(hudState.search)}" />
                <select class="sp-pz-select" id="sp-pz-prof">
                  <option value="ALL" ${hudState.profFilter === 'ALL' ? 'selected' : ''}>全部干员 (${cat.operators.length})</option>
                  ${Object.entries(PROF_LABELS).map(([k, v]) => `<option value="${k}" ${hudState.profFilter === k ? 'selected' : ''}>${v}</option>`).join('')}
                  <option value="ITEM" ${hudState.profFilter === 'ITEM' ? 'selected' : ''}>🎒 战备装备 (${cat.items.length})</option>
                </select>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                ${!showItems ? `
                  <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#f7c568">
                    <input type="checkbox" id="sp-pz-golden-chk" ${hudState.spawnGolden ? 'checked' : ''} />
                    <span>★ 直接发精锐(二星)</span>
                  </label>
                ` : `<span style="color:#9cb5ae">共 ${fullSpawnList.length} 件装备</span>`}
                ${spawnPages > 1 ? `
                  <div style="display:flex;align-items:center;gap:4px">
                    <button class="sp-pzhud-btn" style="height:22px;padding:0 6px" ${spawnPageAt <= 0 ? 'disabled' : ''} data-spawn-pg="${spawnPageAt - 1}">‹</button>
                    <span style="color:#9cb5ae;font-size:11px">${spawnPageAt + 1}/${spawnPages}</span>
                    <button class="sp-pzhud-btn" style="height:22px;padding:0 6px" ${spawnPageAt + 1 >= spawnPages ? 'disabled' : ''} data-spawn-pg="${spawnPageAt + 1}">›</button>
                  </div>
                ` : ''}
              </div>
              <div class="sp-pz-card-grid">
                ${pagedSpawnList.map(entry => {
                  if (showItems) {
                    const icon = itemIconUrl(assets, entry);
                    const col = TIER_COLORS[Math.min(6, Number(entry.tier) || 1)];
                    return `
                      <button class="sp-pz-avcard" style="--tier-col:${col}" data-spawn-item="${esc(entry.id)}" title="${esc(entry.name)} · ${esc(entry.desc)}">
                        <span class="sp-pz-avcard__tag">${entry.tier}阶${entry.isGolden ? '精' : ''}</span>
                        ${renderAvatarImg(icon, entry.name)}
                        <span class="sp-pz-avcard__nm">${esc(entry.name)}</span>
                      </button>
                    `;
                  }
                  const av = chessAvatarUrl(assets, { charId: entry.charId, assets: { avatar: entry.avatarId }, isGolden: hudState.spawnGolden });
                  const col = TIER_COLORS[Math.min(6, Number(entry.tier) || 1)];
                  return `
                    <button class="sp-pz-avcard" style="--tier-col:${col}" data-spawn-op="${esc(entry.chessId)}" title="${esc(entry.name)} (${entry.tier}阶·${PROF_LABELS[entry.profession] || ''})">
                      <span class="sp-pz-avcard__tag">${entry.tier}阶</span>
                      ${renderAvatarImg(av, entry.name)}
                      <span class="sp-pz-avcard__nm">${esc(entry.name)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}

            ${hudState.studioTab === 'enemies' ? `
              <div style="display:flex;flex-direction:column;gap:5px">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <strong>👾 波次出怪模式</strong>
                  <span style="color:#9cb5ae;font-size:11px">全图鉴 ${cat.enemies.length} 种敌人</span>
                </div>
                <div class="sp-pz-grid3">
                  <button class="sp-pzhud-btn ${pz.waveMode === 'custom' ? 'sp-pzhud-btn--pri' : ''}" data-wmode="custom" title="只刷你在下方添加的怪物">纯自选怪</button>
                  <button class="sp-pzhud-btn ${pz.waveMode === 'mixed' ? 'sp-pzhud-btn--pri' : ''}" data-wmode="mixed" title="同测试模式：保留原版回合怪波，并额外加入你选的怪物">原版+添怪</button>
                  <button class="sp-pzhud-btn ${pz.waveMode === 'official' ? 'sp-pzhud-btn--pri' : ''}" data-wmode="official" title="使用官方标准回合怪波">纯官方波</button>
                </div>
              </div>

              ${plannedSpawns.length ? `
                <div style="padding:6px;border-radius:6px;background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:5px">
                  <div style="display:flex;align-items:center;justify-content:space-between">
                    <span style="color:#2ee6bd;font-weight:700">已编排 ${plannedSpawns.length} 组 · 共 ${totalPlannedMonsters} 只敌人</span>
                    <button class="sp-pzhud-btn sp-pzhud-btn--danger" style="height:21px;padding:0 6px;font-size:11px" data-act="clear-enemies">清空全部</button>
                  </div>
                  <div class="sp-pz-chips" style="max-height:76px;overflow-y:auto">
                    ${plannedSpawns.map((s, si) => {
                      const eObj = cat.enemies.find(x => x.key === s.enemyKey);
                      const nm = eObj?.name || s.enemyKey;
                      const ico = enemyIconUrl(assets, s.enemyKey);
                      const rtTxt = (s.routeIndex == null || s.routeIndex < 0) ? '' : `·路${s.routeIndex + 1}`;
                      return `<span class="sp-pz-chip">${ico ? `<img src="${esc(ico)}" alt="" onerror="this.style.display='none'"/>` : ''}${esc(nm)}<b>×${s.count}</b><span style="color:#9bb4ae">(${s.time}s${rtTxt})</span><button data-del-spawn="${si}" title="移除该波">×</button></span>`;
                    }).join('')}
                  </div>
                </div>
              ` : ''}

              ${chosenEnemy ? (() => {
                const cIco = enemyIconUrl(assets, chosenEnemy.key);
                const rk = RANK_BADGE[chosenEnemy.rank] || RANK_BADGE.NORMAL;
                const curPlanned = plannedCountByKey.get(chosenEnemy.key) || 0;
                return `
                  <div class="sp-te-chosen">
                    <div style="display:flex;align-items:center;gap:8px">
                      <div class="sp-te-ava ${rk.cls}">
                        ${cIco ? `<img src="${esc(cIco)}" alt="" onerror="this.style.display='none'"/>` : `<b>${esc(chosenEnemy.name.slice(0, 1))}</b>`}
                      </div>
                      <div style="min-width:0;flex:1">
                        <div class="sp-te-title">
                          <span class="nm">${esc(chosenEnemy.name)}</span>
                          <span class="sp-te-rk ${rk.cls}">${rk.text}</span>
                          ${chosenEnemy.fly ? `<span class="sp-te-rk is-fly">飞行</span>` : ''}
                        </div>
                        <div class="sp-te-sub">${esc(chosenEnemy.handbookIndex || '—')} · HP ${chosenEnemy.hp} · 攻 ${chosenEnemy.atk} · 防 ${chosenEnemy.def} · 法抗 ${chosenEnemy.res}</div>
                      </div>
                    </div>
                    <div class="sp-pz-grid4">
                      <label style="font-size:10.5px;color:#afc4be">数量(1-100)
                        <input type="number" class="sp-pz-input" id="sp-pz-c-cnt" min="1" max="100" value="${hudState.customCount}" />
                      </label>
                      <label style="font-size:10.5px;color:#afc4be">登场秒
                        <input type="number" class="sp-pz-input" id="sp-pz-c-time" min="0" max="240" step="0.5" value="${hudState.customTime}" />
                      </label>
                      <label style="font-size:10.5px;color:#afc4be">间隔秒
                        <input type="number" class="sp-pz-input" id="sp-pz-c-intv" min="0.2" max="30" step="0.2" value="${hudState.customInterval}" />
                      </label>
                      <label style="font-size:10.5px;color:#afc4be">路线
                        <select class="sp-pz-select" id="sp-pz-c-route" style="padding:0 4px">
                          <option value="-1" ${hudState.customRoute < 0 ? 'selected' : ''}>自动空/地</option>
                          ${Array.from({ length: routeCount }, (_, ri) => `<option value="${ri}" ${hudState.customRoute === ri ? 'selected' : ''}>路线 ${ri + 1}</option>`).join('')}
                        </select>
                      </label>
                    </div>
                    <div style="display:flex;gap:5px;flex-wrap:wrap">
                      <button class="sp-pzhud-btn sp-pzhud-btn--pri" style="flex:1" data-act="set-enemy-count">💾 保存出场数量</button>
                      <button class="sp-pzhud-btn" data-act="add-custom-spawn">➕ 追加分波</button>
                      ${curPlanned > 0 ? `<button class="sp-pzhud-btn sp-pzhud-btn--danger" data-act="remove-chosen-enemy">移除</button>` : ''}
                    </div>
                  </div>
                `;
              })() : ''}

              <input class="sp-pz-input" id="sp-pz-enemy-q" placeholder="🔍 搜索敌人名称、图鉴编号(如 D12) 或 ID…" value="${esc(hudState.enemyQuery)}" />
              <div class="sp-te-filters">
                ${[
                  ['ALL', `全部(${cat.enemies.length})`],
                  ['SELECTED', `已选(${plannedCountByKey.size})`],
                  ['NORMAL', '普通'],
                  ['ELITE', '精英'],
                  ['BOSS', '领袖'],
                  ['FLY', '飞行'],
                ].map(([fk, fl]) => `<button class="sp-te-pill ${ef === fk ? 'is-on' : ''}" data-efilter="${fk}">${fl}</button>`).join('')}
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#9cb5ae">
                <span>匹配 ${filteredEnemies.length} 种敌人</span>
                <div style="display:flex;align-items:center;gap:5px">
                  <button class="sp-pzhud-btn" style="height:22px;padding:0 7px" ${enemyPageAt <= 0 ? 'disabled' : ''} data-enemy-pg="${enemyPageAt - 1}">上一页</button>
                  <span>${enemyPageAt + 1} / ${enemyPages}</span>
                  <button class="sp-pzhud-btn" style="height:22px;padding:0 7px" ${enemyPageAt + 1 >= enemyPages ? 'disabled' : ''} data-enemy-pg="${enemyPageAt + 1}">下一页</button>
                </div>
              </div>

              <div class="sp-te-list">
                ${pagedEnemies.length ? pagedEnemies.map(e => {
                  const ico = enemyIconUrl(assets, e.key);
                  const rk = RANK_BADGE[e.rank] || RANK_BADGE.NORMAL;
                  const cnt = plannedCountByKey.get(e.key) || 0;
                  const isSel = chosenEnemy && chosenEnemy.key === e.key;
                  return `
                    <div class="sp-te-entry ${isSel ? 'is-sel' : ''}" data-sel-enemy="${esc(e.key)}">
                      <div class="sp-te-ava ${rk.cls}">
                        ${ico ? `<img src="${esc(ico)}" alt="" loading="lazy" onerror="this.style.display='none'"/>` : `<b>${esc(e.name.slice(0, 1))}</b>`}
                      </div>
                      <div class="sp-te-info">
                        <div class="sp-te-title">
                          <span class="nm">${esc(e.name)}</span>
                          ${e.rank !== 'NORMAL' ? `<span class="sp-te-rk ${rk.cls}">${rk.text}</span>` : ''}
                          ${e.fly ? `<span class="sp-te-rk is-fly">空</span>` : ''}
                        </div>
                        <div class="sp-te-sub">${e.handbookIndex ? `${esc(e.handbookIndex)} · ` : ''}HP ${e.hp} · 攻 ${e.atk} · ${esc(e.key)}</div>
                      </div>
                      <div class="sp-te-right">
                        ${cnt > 0 ? `<span class="sp-te-cnt">×${cnt}</span>` : ''}
                        <button type="button" class="sp-te-qadd" data-qadd-enemy="${esc(e.key)}" title="快速 +1 加入波次">+</button>
                      </div>
                    </div>
                  `;
                }).join('') : `<div style="padding:16px;text-align:center;color:#8fa6a0">没有符合筛选条件的敌人</div>`}
              </div>
            ` : ''}

            ${hudState.studioTab === 'shop' ? `
              <div class="sp-pz-grid2">
                <label>挑战者初始资金 ⚡<input type="number" class="sp-pz-input" data-rule="funds" min="0" max="999" value="${pz.funds ?? 12}" /></label>
                <label>最大部署人数 👥<input type="number" class="sp-pz-input" data-rule="maxUnits" min="1" max="12" value="${pz.maxUnits ?? 4}" /></label>
                <label>允许漏怪上限 ❤️<input type="number" class="sp-pz-input" data-rule="maxLeaks" min="0" max="20" value="${pz.maxLeaks ?? 0}" /></label>
                <label>商店等级 (1-6)<input type="number" class="sp-pz-input" data-rule="shopLevel" min="1" max="6" value="${pz.shopLevel ?? 2}" /></label>
                <label>最多可刷新次数 🔄<input type="number" class="sp-pz-input" data-rule="maxRefreshes" min="0" max="20" value="${pz.maxRefreshes ?? 2}" /></label>
                <label>每次刷新耗金<input type="number" class="sp-pz-input" data-rule="refreshPrice" min="0" max="20" value="${pz.refreshPrice ?? 1}" /></label>
              </div>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:4px 6px;border-radius:5px;background:rgba(255,255,255,.05)">
                <input type="checkbox" id="sp-pz-shoplock" ${pz.shopLocked ? 'checked' : ''} />
                <span>🔒 纯布阵题：完全锁定商店（禁止购买与刷新）</span>
              </label>
              <div style="border-top:1px solid rgba(255,255,255,.1);padding-top:8px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <strong>🛒 定序商店牌序（每次重开 100% 固定）</strong>
                </div>
                <div style="display:flex;gap:4px;margin-bottom:6px">
                  ${[0, 1, 2, 3].map(pi => `
                    <button class="sp-pzhud-btn ${hudState.editShopPage === pi ? 'sp-pzhud-btn--pri' : ''}" data-shop-page="${pi}">
                      第${pi + 1}页(${(pz.shopPages?.[pi] || []).length})
                    </button>
                  `).join('')}
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px">
                  <button class="sp-pzhud-btn" data-act="capture-shop">📥 抓取当前底栏商店存为本页</button>
                  <button class="sp-pzhud-btn" data-act="fill-decoy-shop">🎲 一键补满干扰卡</button>
                </div>
                <div class="sp-pz-chips" style="margin-bottom:6px">
                  ${curShopCards.length ? curShopCards.map((c, ci) => {
                    const nm = c.kind === 'item'
                      ? (cat.items.find(x => x.id === c.id)?.name || c.id)
                      : (cat.operators.find(x => x.chessId === c.id)?.name || c.id);
                    return `<span class="sp-pz-chip">${esc(nm)}(💰${c.price ?? 2})<button data-del-shop="${ci}">×</button></span>`;
                  }).join('') : `<span style="color:#8da39d">本页未手写（将按固定种子自动生成确定性商店）</span>`}
                </div>
                <div style="color:#9cb5ae;margin-bottom:4px">点头像向第 ${hudState.editShopPage + 1} 页商店追加指定题眼卡：</div>
                <input class="sp-pz-input" id="sp-pz-shop-search" placeholder="🔍 搜要塞进商店的干员/装备…" value="${esc(hudState.shopSearch)}" style="margin-bottom:5px" />
                <div class="sp-pz-card-grid" style="max-height:190px;overflow-y:auto">
                  ${cat.operators.filter(o => !sq || o.name.toLowerCase().includes(sq)).slice(0, 20).map(o => {
                    const av = chessAvatarUrl(assets, { charId: o.charId, assets: { avatar: o.avatarId }, isGolden: false });
                    return `<button class="sp-pz-avcard" data-add-shop-op="${esc(o.chessId)}">${renderAvatarImg(av, o.name)}<span class="sp-pz-avcard__nm">+${esc(o.name)}</span></button>`;
                  }).join('')}
                  ${cat.items.filter(i => !sq || i.name.toLowerCase().includes(sq)).slice(0, 12).map(i => {
                    const ico = itemIconUrl(assets, i);
                    return `<button class="sp-pz-avcard" data-add-shop-item="${esc(i.id)}">${renderAvatarImg(ico, i.name)}<span class="sp-pz-avcard__nm" style="color:#f7c568">+${esc(i.name)}</span></button>`;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            ${hudState.studioTab === 'rules' ? `
              <label>残局标题（必填）
                <input class="sp-pz-input" id="sp-pz-title-in" maxlength="36" placeholder="例：十二金三合一极限守隘口" value="${esc(meta.title || '')}" />
              </label>
              <label>给挑战者的提示语
                <input class="sp-pz-input" id="sp-pz-hint-in" maxlength="120" placeholder="例：先刷新找第三张狙击升精锐，重装朝上卡路口" value="${esc(meta.hint || '')}" />
              </label>
              <div class="sp-pz-grid2">
                <label>战场地图（切换即实时换图）
                  <select class="sp-pz-select" id="sp-pz-stage-sel">
                    ${cat.stages.map(s => `<option value="${esc(s.id)}" ${pz.stageId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
                  </select>
                </label>
                <label>策略流派
                  <select class="sp-pz-select" id="sp-pz-band-sel">
                    ${cat.bands.map(b => `<option value="${esc(b.id)}" ${pz.bandId === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
                  </select>
                </label>
                <label>对局回合强度 (R1-R14)
                  <input type="number" class="sp-pz-input" data-rule="round" min="1" max="14" value="${pz.round ?? 3}" />
                </label>
                <label>最长作战时限 (秒)
                  <input type="number" class="sp-pz-input" data-rule="timeLimit" min="20" max="240" value="${pz.timeLimit ?? 90}" />
                </label>
              </div>
              ${pz.waveMode === 'official' ? `
                <label>指定官方波次模板（留默认则随回合自动生成）
                  <select class="sp-pz-select" id="sp-pz-waveid-sel">
                    <option value="">随回合自动生成标准波次</option>
                    ${cat.waves.map(w => `<option value="${esc(w.id)}" ${pz.waveId === w.id ? 'selected' : ''}>${esc(w.id)} (${w.count}敌 · ${w.timeLimit}s)</option>`).join('')}
                  </select>
                </label>
              ` : `
                <div style="padding:6px 8px;border-radius:6px;background:rgba(46,230,189,.08);color:#bfe4dc">
                  当前使用 <b>${pz.waveMode === 'mixed' ? '原版+额外添怪' : '纯自选怪波'}</b>（已配 ${totalPlannedMonsters} 只怪），可随时切到「2.添加怪物」增删怪物。
                </div>
              `}
              <label>敌军血攻倍率：<strong style="color:#f7c568">${Number(pz.enemyMult || 1).toFixed(2)}×</strong>
                <input type="range" style="width:100%;accent-color:#2ee6bd" id="sp-pz-mult-range" min="0.4" max="3.0" step="0.05" value="${pz.enemyMult || 1}" />
              </label>
            ` : ''}
          </div>

          <div class="sp-pzstudio__foot">
            <button class="sp-pzhud-btn" data-act="copy-code">📋 残局码</button>
            <button class="sp-pzhud-btn sp-pzhud-btn--gold" style="flex:1;justify-content:center;height:32px" data-act="studio-verify">
              🧪 保存当前盘面 → 试玩验题
            </button>
          </div>
        </aside>
      `;
    }
  } else {
    const refLeft = meta.shopLocked ? '已锁店' : `可刷 ${(meta.maxRefreshes || 0) - (meta.refreshesUsed || 0)}/${meta.maxRefreshes || 0}`;
    htmlStr += `
      <div class="sp-pzhud-stack">
        <div class="sp-pzhud-pill">
          <span class="sp-pzhud-tag ${isVerify ? 'sp-pzhud-tag--gold' : ''}">${isVerify ? '🧪 出题验题中' : '🧩 残局实验室'}</span>
          <strong style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(meta.title || '未命名残局')}</strong>
          <span style="color:#9db5ae">${esc(refLeft)} · 允漏 ${meta.maxLeaks ?? 0}</span>
          ${meta.hint ? `<button class="sp-pzhud-btn" data-act="toggle-hint">💡 提示</button>` : ''}
          <button class="sp-pzhud-btn sp-pzhud-btn--pri" data-act="reset-keep" title="0.1秒回到开战前阵容微调">🔄 微调重摆</button>
          <button class="sp-pzhud-btn" data-act="reset-full" title="回到本关最初开局">⏪ 重置本关</button>
          ${isVerify ? `<button class="sp-pzhud-btn sp-pzhud-btn--gold" data-act="back-studio">🛠️ 返回改题</button>` : ''}
          <button class="sp-pzhud-btn" data-act="copy-code">📋 码</button>
          <button class="sp-pzhud-btn" data-act="exit-plaza">← 关卡列表</button>
        </div>
        ${meta.hint && hudState.showHint ? `<div class="sp-pzhud-hint">💡 <b>破局线索：</b>${esc(meta.hint)}</div>` : ''}
      </div>
    `;
  }

  // Settlement Overlay when single-round battle ends!
  if (hudState.outcome) {
    const o = hudState.outcome;
    htmlStr += `
      <div class="sp-pz-outcome-ov">
        <div class="sp-pz-outcome-box">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="sp-pzhud-tag ${o.cleared ? '' : 'sp-pzhud-tag--gold'}" style="font-size:13px;padding:4px 9px">
              ${o.cleared ? '🎉 残局破解成功！' : '💥 防线失守 · 差一点就解开了'}
            </span>
            <span style="color:#9cb5ae;font-size:12px">用时 ${o.timeSec}s · 击杀 ${o.kills}/${o.total} · 漏怪 ${o.leaks}/${o.maxLeaks}</span>
          </div>
          <div style="font-size:13px;color:#d6e6e0;line-height:1.5">
            ${o.cleared
              ? (isVerify ? '✅ <b>实机验题已通过！</b>已证明本关存在可行解法，现在填写标题即可一键发布到全服残局广场！' : '漂亮！你仅凭定额资源在单回合内成功化解了这波攻势！')
              : `本回合漏怪 ${o.leaks} 只（本关最多允许漏 ${o.maxLeaks} 只）。点下方「保留布阵微调重试」可 0.1 秒瞬回战前调整站位与朝向！`}
          </div>

          ${isVerify && o.cleared ? `
            <div style="display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:8px;background:rgba(255,255,255,.05)">
              <input class="sp-pz-input" id="sp-pz-pub-title" maxlength="36" placeholder="给你的残局起个响亮标题（至少2个字）" value="${esc(meta.title || '')}" />
              <input class="sp-pz-input" id="sp-pz-pub-hint" maxlength="120" placeholder="给挑战者留一句提示线索（选填）" value="${esc(meta.hint || '')}" />
              <div class="sp-pz-grid2">
                <select class="sp-pz-select" id="sp-pz-pub-cat">
                  <option value="layout" ${meta.category === 'layout' ? 'selected' : ''}>📐 布阵博弈</option>
                  <option value="economy" ${meta.category === 'economy' ? 'selected' : ''}>💰 资金D牌</option>
                  <option value="forge" ${meta.category === 'forge' ? 'selected' : ''}>🔨 装备锻造</option>
                  <option value="boss" ${meta.category === 'boss' ? 'selected' : ''}>👾 高压攻坚</option>
                </select>
                <select class="sp-pz-select" id="sp-pz-pub-diff">
                  ${[1, 2, 3, 4, 5].map(d => `<option value="${d}" ${(meta.difficulty || 3) === d ? 'selected' : ''}>难度 ${'★'.repeat(d)}</option>`).join('')}
                </select>
              </div>
              <button class="sp-pzhud-btn sp-pzhud-btn--gold" style="height:36px;justify-content:center;font-size:14px" ${hudState.publishing ? 'disabled' : ''} data-act="publish-verified">
                🚀 ${hudState.publishing ? '正在发布…' : '一键发布到全服残局广场'}
              </button>
            </div>
          ` : ''}

          <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end">
            ${!isVerify && o.cleared && meta.puzzleId && !String(meta.puzzleId).startsWith('official_') ? `
              <button class="sp-pzhud-btn sp-pzhud-btn--gold" ${hudState.liked ? 'disabled' : ''} data-act="like-puzzle">
                ${hudState.liked ? '👍 已点赞' : '👍 给作者点赞'}
              </button>
            ` : ''}
            <button class="sp-pzhud-btn sp-pzhud-btn--pri" data-act="reset-keep">🔄 保留布阵微调重试</button>
            <button class="sp-pzhud-btn" data-act="reset-full">⏪ 完全重置开局</button>
            ${isVerify ? `<button class="sp-pzhud-btn" data-act="back-studio">🛠️ 继续修改题目</button>` : `<button class="sp-pzhud-btn" data-act="exit-plaza">📋 返回残局列表</button>`}
          </div>
        </div>
      </div>
    `;
  }

  const prevScroll = hudRoot.querySelector('#sp-pzstudio-scroll')?.scrollTop || 0;
  hudRoot.innerHTML = htmlStr;
  const nextScrollEl = hudRoot.querySelector('#sp-pzstudio-scroll');
  if (nextScrollEl && prevScroll > 0) nextScrollEl.scrollTop = prevScroll;
  bindHudEvents(hudRoot);
}

function readChosenEnemyInputs(root) {
  const cnt = Math.max(1, Math.min(100, Math.floor(Number(root.querySelector('#sp-pz-c-cnt')?.value) || hudState.customCount || 1)));
  const tm = Math.max(0, Math.min(240, Number(root.querySelector('#sp-pz-c-time')?.value ?? hudState.customTime) || 0));
  const intv = Math.max(0.2, Math.min(60, Number(root.querySelector('#sp-pz-c-intv')?.value ?? hudState.customInterval) || 1.8));
  const rtRaw = root.querySelector('#sp-pz-c-route')?.value;
  const rt = rtRaw === undefined ? hudState.customRoute : Math.floor(Number(rtRaw));
  hudState.customCount = cnt;
  hudState.customTime = tm;
  hudState.customInterval = intv;
  hudState.customRoute = rt;
  return { count: cnt, time: tm, interval: intv, routeIndex: rt };
}

function bindHudEvents(root) {
  root.querySelectorAll('[data-act]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const act = btn.getAttribute('data-act');
      if (act === 'toggle-collapse') { hudState.collapsed = !hudState.collapsed; renderInGameHud(); }
      else if (act === 'toggle-hint') { hudState.showHint = !hudState.showHint; renderInGameHud(); }
      else if (act === 'exit-plaza') exitPuzzleSession({ reopenPlaza: true });
      else if (act === 'reset-keep') await runSessionReset('keep_lineup');
      else if (act === 'reset-full') await runSessionReset('full_reset');
      else if (act === 'back-studio') await runSessionReset('switch_to_studio');
      else if (act === 'studio-clear') await runStudioCmd('clearAll');
      else if (act === 'studio-verify') {
        const titleEl = root.querySelector('#sp-pz-title-in');
        const hintEl = root.querySelector('#sp-pz-hint-in');
        if (titleEl || hintEl) {
          await pzPost('session/studio', {
            sid: activeSession.sid,
            cmd: 'updateRules',
            ...resolveVersionSimMeta(activeSession.version),
            title: titleEl ? titleEl.value : activeSession.meta.title,
            hint: hintEl ? hintEl.value : activeSession.meta.hint,
            patch: {},
          });
        }
        await runStudioCmd('startVerify');
      }
      else if (act === 'capture-shop') await runStudioCmd('captureShopPage', { pageIdx: hudState.editShopPage });
      else if (act === 'fill-decoy-shop') await runStudioCmd('fillDecoyShopPage', { pageIdx: hudState.editShopPage });
      else if (act === 'copy-code') {
        const code = encodePuzzleCode(activeSession.meta);
        try { await navigator.clipboard.writeText(code); toast('📋 残局码 (SPZ1:...) 已复制，可直接发群分享！', 'success'); }
        catch { prompt('复制以下残局码分享：', code); }
      }
      else if (act === 'set-enemy-count') {
        const ek = hudState.selectedEnemyKey || activeSession.catalog.enemies[0]?.key;
        if (!ek) return;
        const vals = readChosenEnemyInputs(root);
        await runStudioCmd('enemyPlan', { action: 'setCount', enemyKey: ek, ...vals });
        toast('👾 已保存该怪物出场配置（右侧红门已同步预览）', 'success');
      }
      else if (act === 'add-custom-spawn') {
        const ek = hudState.selectedEnemyKey || activeSession.catalog.enemies[0]?.key;
        if (!ek) return;
        const vals = readChosenEnemyInputs(root);
        await runStudioCmd('enemyPlan', { action: 'add', enemyKey: ek, ...vals });
        toast('➕ 已追加一波敌人', 'success');
      }
      else if (act === 'remove-chosen-enemy') {
        const ek = hudState.selectedEnemyKey;
        if (!ek) return;
        await runStudioCmd('enemyPlan', { action: 'setCount', enemyKey: ek, count: 0 });
      }
      else if (act === 'clear-enemies') {
        await runStudioCmd('enemyPlan', { action: 'clear' });
        toast('🧹 已清空所有自选敌人', 'info');
      }
      else if (act === 'like-puzzle') {
        hudState.liked = true;
        renderInGameHud();
        await pzPost('interact', { id: activeSession.meta.puzzleId, action: 'like' }).catch(() => {});
        toast('👍 感谢点赞支持创作者！', 'success');
      }
      else if (act === 'publish-verified') {
        const title = root.querySelector('#sp-pz-pub-title')?.value?.trim() || '';
        const hint = root.querySelector('#sp-pz-pub-hint')?.value?.trim() || '';
        const category = root.querySelector('#sp-pz-pub-cat')?.value || 'economy';
        const difficulty = Number(root.querySelector('#sp-pz-pub-diff')?.value) || 3;
        if (title.length < 2) { toast('请先填写至少 2 个字的残局标题！', 'warn'); return; }
        hudState.publishing = true;
        renderInGameHud();
        const r = await pzPost('submit', {
          sid: activeSession.sid,
          title,
          hint,
          category,
          difficulty,
          authorName: store.get().me?.name || '博士',
        });
        hudState.publishing = false;
        if (!r?.ok) { toast(r?.error || '投稿失败', 'error'); renderInGameHud(); return; }
        toast('🎉 发布成功！你的残局已上线全服残局广场！', 'success');
        exitPuzzleSession({ reopenPlaza: true });
      }
    });
  });

  root.querySelectorAll('[data-tab]').forEach(b => {
    b.addEventListener('click', () => { hudState.studioTab = b.getAttribute('data-tab'); renderInGameHud(); });
  });
  root.querySelectorAll('[data-tpl]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('applyTemplate', { idx: Number(b.getAttribute('data-tpl')) }));
  });
  root.querySelectorAll('[data-fuse]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('spawnFusionPair', { pairIdx: Number(b.getAttribute('data-fuse')) }));
  });
  root.querySelectorAll('[data-spawn-pg]').forEach(b => {
    b.addEventListener('click', () => { hudState.spawnPage = Math.max(0, Number(b.getAttribute('data-spawn-pg')) || 0); renderInGameHud(); });
  });
  root.querySelectorAll('[data-spawn-op]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('spawnChess', { id: b.getAttribute('data-spawn-op'), golden: hudState.spawnGolden }));
  });
  root.querySelectorAll('[data-spawn-item]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('spawnItem', { id: b.getAttribute('data-spawn-item') }));
  });

  // Enemy Picker events (Test-Mode UX)
  root.querySelectorAll('[data-wmode]').forEach(b => {
    b.addEventListener('click', () => {
      const wm = b.getAttribute('data-wmode');
      const curSpawns = activeSession.meta?.puzzle?.customSpawns || [];
      const fallbackSpawns = (wm === 'custom' && curSpawns.length === 0 && activeSession.catalog.enemies[0])
        ? [{ enemyKey: hudState.selectedEnemyKey || activeSession.catalog.enemies[0].key, count: 3, time: 2, interval: 1.8, routeIndex: -1 }]
        : curSpawns;
      runStudioCmd('updateRules', { patch: { waveMode: wm, customSpawns: fallbackSpawns } });
    });
  });
  root.querySelectorAll('[data-efilter]').forEach(b => {
    b.addEventListener('click', () => { hudState.enemyFilter = b.getAttribute('data-efilter'); hudState.enemyPage = 0; renderInGameHud(); });
  });
  root.querySelectorAll('[data-enemy-pg]').forEach(b => {
    b.addEventListener('click', () => { hudState.enemyPage = Math.max(0, Number(b.getAttribute('data-enemy-pg')) || 0); renderInGameHud(); });
  });
  root.querySelectorAll('[data-sel-enemy]').forEach(row => {
    row.addEventListener('click', (e) => {
      if (e.target?.closest?.('[data-qadd-enemy]')) return;
      const ek = row.getAttribute('data-sel-enemy');
      hudState.selectedEnemyKey = ek;
      const existing = (activeSession.meta?.puzzle?.customSpawns || []).find(x => x.enemyKey === ek);
      if (existing) {
        hudState.customCount = existing.count;
        hudState.customTime = existing.time;
        hudState.customInterval = existing.interval ?? 1.8;
        hudState.customRoute = existing.routeIndex ?? -1;
      }
      renderInGameHud();
      const sc = hudRoot?.querySelector('#sp-pzstudio-scroll');
      if (sc) sc.scrollTop = 0;
    });
  });
  root.querySelectorAll('[data-qadd-enemy]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ek = btn.getAttribute('data-qadd-enemy');
      hudState.selectedEnemyKey = ek;
      const prev = (activeSession.meta?.puzzle?.customSpawns || []).find(x => x.enemyKey === ek);
      const nextCnt = (prev ? Number(prev.count) || 0 : 0) + 1;
      hudState.customCount = nextCnt;
      runStudioCmd('enemyPlan', {
        action: 'setCount',
        enemyKey: ek,
        count: nextCnt,
        time: prev?.time ?? hudState.customTime ?? 2,
        interval: prev?.interval ?? hudState.customInterval ?? 1.8,
        routeIndex: prev?.routeIndex ?? hudState.customRoute ?? -1,
      });
    });
  });
  root.querySelectorAll('[data-del-spawn]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('enemyPlan', { action: 'remove', idx: Number(b.getAttribute('data-del-spawn')) }));
  });

  // Shop events
  root.querySelectorAll('[data-shop-page]').forEach(b => {
    b.addEventListener('click', () => { hudState.editShopPage = Number(b.getAttribute('data-shop-page')); renderInGameHud(); });
  });
  root.querySelectorAll('[data-add-shop-op]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('addCardToShopPage', { pageIdx: hudState.editShopPage, kind: 'chess', id: b.getAttribute('data-add-shop-op') }));
  });
  root.querySelectorAll('[data-add-shop-item]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('addCardToShopPage', { pageIdx: hudState.editShopPage, kind: 'item', id: b.getAttribute('data-add-shop-item') }));
  });
  root.querySelectorAll('[data-del-shop]').forEach(b => {
    b.addEventListener('click', () => runStudioCmd('removeShopCard', { pageIdx: hudState.editShopPage, cardIdx: Number(b.getAttribute('data-del-shop')) }));
  });

  // Live text inputs with cursor preservation
  const bindLiveInput = (selector, stateKey, resetPageKey = null) => {
    const el = root.querySelector(selector);
    if (!el) return;
    el.addEventListener('input', e => {
      hudState[stateKey] = e.target.value;
      if (resetPageKey) hudState[resetPageKey] = 0;
      const pos = e.target.selectionStart;
      renderInGameHud();
      const again = hudRoot?.querySelector(selector);
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
    });
  };
  bindLiveInput('#sp-pz-search', 'search', 'spawnPage');
  bindLiveInput('#sp-pz-enemy-q', 'enemyQuery', 'enemyPage');
  bindLiveInput('#sp-pz-shop-search', 'shopSearch');

  root.querySelector('#sp-pz-prof')?.addEventListener('change', e => { hudState.profFilter = e.target.value; hudState.spawnPage = 0; renderInGameHud(); });
  root.querySelector('#sp-pz-golden-chk')?.addEventListener('change', e => { hudState.spawnGolden = e.target.checked; renderInGameHud(); });
  root.querySelector('#sp-pz-lock-chk')?.addEventListener('change', e => runStudioCmd('updateRules', { lockBoardPieces: e.target.checked, patch: {} }));
  root.querySelector('#sp-pz-shoplock')?.addEventListener('change', e => runStudioCmd('updateRules', { patch: { shopLocked: e.target.checked } }));

  root.querySelectorAll('[data-rule]').forEach(inp => {
    inp.addEventListener('change', e => {
      const k = inp.getAttribute('data-rule');
      runStudioCmd('updateRules', { patch: { [k]: Number(e.target.value) } });
    });
  });
  root.querySelector('#sp-pz-stage-sel')?.addEventListener('change', e => runStudioCmd('updateRules', { patch: { stageId: e.target.value } }));
  root.querySelector('#sp-pz-band-sel')?.addEventListener('change', e => runStudioCmd('updateRules', { patch: { bandId: e.target.value } }));
  root.querySelector('#sp-pz-waveid-sel')?.addEventListener('change', e => runStudioCmd('updateRules', { patch: { waveId: e.target.value || null } }));
  root.querySelector('#sp-pz-mult-range')?.addEventListener('change', e => runStudioCmd('updateRules', { patch: { enemyMult: Number(e.target.value) } }));
  root.querySelector('#sp-pz-title-in')?.addEventListener('change', e => runStudioCmd('updateRules', { title: e.target.value, patch: {} }));
  root.querySelector('#sp-pz-hint-in')?.addEventListener('change', e => runStudioCmd('updateRules', { hint: e.target.value, patch: {} }));
}

globalThis.__SP_PUZZLE_INGAME__ = {
  enterPuzzleSession,
  exitPuzzleSession,
  loadPuzzleCatalog,
  encodePuzzleCode,
  decodePuzzleCode,
};
