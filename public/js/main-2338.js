import { PlayerSupport } from '/js/ui/playerSupport.js';
import { installSkinsSync } from '/js/ui/skins.js';
import { alertDialog } from '/js/ui/components.js';
// Client entry: boot (fonts, identity, socket), net → store wiring, router, global overlays.
//
// Router (derived from the store, no URL routes):
//   not entered            → Title
//   m.public.phase ≠ LOBBY → Game (screens/game.js: briefing / band draft / match / result by phase)
//   room.inMatch           → Game (match starting, m.public on its way)
//   in a room              → Room
//   otherwise              → Lobby
// Deep link `?room=CODE`: remembered at boot, auto-joined once the player has entered and the
// session is online (after a short grace period in case the server restores a room on resume).
// Reloading a tab that already passed the title re-enters automatically (sessionStorage flag) and
// resumes the server session with the saved token; stale room/match state is dropped if the
// server does not re-push it within RESTORE_GRACE_MS after `welcome`. Boot waits for
// `identity.init()` (which token this tab may use without stealing another live tab's session)
// before the first connect; a page restored from the back/forward cache reloads.
// A `welcome` with a NEW playerId (the server restarted / the session expired) while a room or match was on screen:
// toast 「服务器会话已重置，上一局模拟已结束」 (store.js sessionResetNotice) and return to the lobby with nothing stale.
//
// Shared modules are imported relatively ('../../shared/…' resolves to /shared/… in the browser).
// Multi-device support (ui/device.js + css/devices.css): feature classes on <html>, no page zoom, safe areas, rotation
// re-layout; ui/compat.js polyfills are imported before anything else.
// 干员调配 (DESIGN §16): an overlay over any route (<LoadoutHost/>, opened from lobby / room / briefing); its loadout is
// kept in sync with the server by installLoadoutSync (room.loadout after every welcome and edit), its 干员持有 tab's
// not-owned list (0.2.0 补位) by installOwnershipSync (room.ownership, likewise), the 自选编队 picks (0.2.0 DIY) by
// installDiySync (room.diy, likewise; it also keeps welcome.diyKitted for the picker).
// Game data: every text of the game is static data (/data/*.json) downloaded once per page; the in-match files are
// warmed in the background as soon as the player is in a room (warmGameData), before the match needs them.
// Language (ui/lang.js, docs/I18N.md): chosen before the first render (initLang); App re-renders on a switch (useLang).
// Server texts are translated on arrival: m.toast / m.ticker frames (msgid + params, or the text as a msgid; a
// config.broadcasts line from its id + args), error codes (ui/toasts.js describeError) and room.closed reasons.
// Cosmetic plugins (DESIGN §32 P1a): installContent (content.js) lays the room's visual set and the player's personal
// plugins over the art manifest every screen reads. Gameplay plugins (§32.6): installContentSet (content.js) downloads and
// checks a room's content set and makes it the data every screen and the battle runner read.
// Official versions (DESIGN §35.23, versions.js): welcome.versions turns the lobby's version switch on; installContentSet
// also loads and checks the version the page shows (the lobby's choice, a room's version). A room whose version changes
// while a result is on screen drops that result (the server dropped the room's replay: its chess ids are the old
// version's), and a result that arrives after the room is gone keeps the version its frames name (m.result / m.public
// `version`, versions.js matchFrameVersion), also on a freshly loaded page that never saw the room.

// Polyfills first (older Safari / Firefox ESR): every module evaluated after this one sees them.
import '/js/ui/compat.js';
import { installDemoRecorder } from '/js/demo/recorder.js';
import { installDemoPlayer } from '/js/demo/player.js';
import { render } from '/vendor/preact.module.js';
import { useErrorBoundary } from '/vendor/hooks.module.js';
import { html, UiHosts, Button, MicroLabel, closeAllDialogs } from '/js/ui/components.js';
import { ConnectionBanner } from '/js/ui/connBanner.js';
import { normalizeMatchmaking } from '/js/ui/matchmaking.js';
import { AnnouncementBanner } from '/js/ui/announcement.js';
import { announcementFromMessage } from '/client-shared/announcements.js';
import { ToastHost, toast, toastError, describeError } from '/js/ui/toasts.js';
import { net, identity, NetError } from '/js/net.js';
import { store, useStore, emptyMatch, selectRoute, sessionResetNotice, isSpectating } from '/js/store.js';
import { data } from '/js/data.js';
import { GAME_FILES } from '/js/ui/gameComponents.js';
import { TitleScreen, sanitizeName } from '/js/screens/title.js';
import { LobbyScreen, rememberRoom, parseRoomParam, joinKnown } from '/js/screens/lobby.js';
import { RoomScreen, TrustedNotice } from '/js/screens/room.js';
import { GameScreen } from '/js/screens/game-fix12.js?v=oxipreload-20261102';
import { preloadBootArt } from '/js/ui/protocolBoot.js';
import { audio, installAudio } from '/js/audio.js';
import { installLobbyMedia } from '/js/ui/lobbyMedia.js';
import { settingsStore, updateSettings } from '/js/ui/settings.js';
import { GuideHost } from '/js/ui/guide.js';
import { installDeviceSupport, useFullscreen, useScreenWakeLock } from '/js/ui/device.js';
import { isCombatPhase } from '/js/ui/gameLogic/phases.js';
import { registerImportedAssetWorker } from '/js/assetCache.js';
import { LoadoutHost } from '/js/screens/loadout.js';
import { StatsHost, useStatsOpen } from '/js/screens/stats.js';
import { CoveredVersionVote } from '/js/ui/versionVote.js';
import { installRehearsal } from '/js/battle/rehearsal.js';
import { recordResult, installStatsRecorder } from '/js/ui/stats.js';
import { startCloudStats } from '/js/ui/cloudStats.js';
import { FriendsHost, startFriends } from '/js/ui/friends.js';
import { AchievementPanel } from '/js/ui/achievements.js';
import { installLoadoutSync, installOwnershipSync, installDiySync, installCardSync, installSettingsViews, loadoutStore } from '/js/ui/loadoutSync.js';
import { installEntryPreload } from '/js/resources/entry.js';
import { preloadEngine } from '/js/resources/preload.js';
import { initLang, useLang, tickerText } from '/js/ui/lang.js';
import { t, N_, translateWire } from '/client-shared/i18n.js';
import { recordError, installTrafficMeter } from '/js/diag.js';
import { installContent, installContentSet } from '/js/content.js';
import { cosmetics } from '/js/cosmetics.js';
import { setLobbyVersion, sanitizeVersions, roomVersion, isDefaultVersion, matchFrameVersion } from '/js/versions.js';

const RESTORE_GRACE_MS = 1500;
const JOIN_DELAY_MS = 350;
const TICKER_KEEP = 20;
const EMOTE_KEEP = 20;

const SCREENS = { title: TitleScreen, lobby: LobbyScreen, room: RoomScreen, game: GameScreen };

/** Copy of a server message without transport fields. */
function payload(msg) {
  const { t, rid, ...rest } = msg; // eslint-disable-line no-unused-vars
  return rest;
}

function clearRoomParam() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    history.replaceState(history.state, '', url.pathname + (url.search || '') + url.hash);
  } catch { /* ignore */ }
}

// ---- net → store wiring ---------------------------------------------------------------------------

let seq = 0;
let welcomeAt = 0;
let roomStateAt = 0;
let matchAt = 0;
let restoreTimer = null;
let joinTimer = null;
let joinInFlight = false;
/** The rehearsal installer (battle/rehearsal.js): its tasks follow the match on screen (see wireNet's store hook). */
let rehearsal = null;

function clearPendingJoin() {
  store.patch('ui', { pendingJoin: null });
  clearRoomParam();
}

/** Auto-join the deep-linked room once entered + online (idempotent). */
function schedulePendingJoin() {
  clearTimeout(joinTimer);
  joinTimer = setTimeout(async () => {
    const s = store.get();
    const code = s.ui.pendingJoin;
    if (!code || s.ui.restoring || joinInFlight || !s.session.entered || net.status !== 'online' ||
      (s.session.preloadRequired && !s.session.preloadReady)) return;
    if (s.room) {
      if (s.room.code !== code) toast(t('你已在其他同盟中，请先离开当前同盟'), 'warn');
      clearPendingJoin();
      return;
    }
    joinInFlight = true;
    try {
      await joinKnown('room.join', code);
    } catch (err) {
      toastError(err);
    } finally {
      joinInFlight = false;
      clearPendingJoin();
    }
  }, JOIN_DELAY_MS);
}

/** End the post-resume "syncing" state early once the server re-pushed what we were showing. */
function maybeFinishRestore() {
  const s = store.get();
  if (!s.ui.restoring) return;
  const roomOk = !s.room || roomStateAt >= welcomeAt;
  const matchOk = !s.match.public || matchAt >= welcomeAt || !s.room?.inMatch;
  if (roomOk && matchOk) {
    clearTimeout(restoreTimer);
    store.patch('ui', { restoring: false });
  }
}

/**
 * Leave whatever room / match was on screen for the lobby with nothing stale left behind: open imperative dialogs,
 * the post-resume restore timer, ticker lines and emote bubbles of the old match (the battle runner and the 暂离 flag
 * follow the store themselves).
 */
function backToLobby() {
  identity.rememberMatch(null);
  clearTimeout(restoreTimer);
  const s = store.get();
  if (s.room || s.match.public) closeAllDialogs();
  store.set({ room: null, match: emptyMatch(), ticker: [], emotes: [] });
  store.patch('ui', { restoring: false });
}

/** The unofficial plugins a server counts in welcome / /healthz `content.plugins` (absent: none — DESIGN §32 P1a). */
const pluginCount = (content) => (content && Number.isInteger(content.plugins) && content.plugins > 0 ? content.plugins : 0);

function onWelcome(msg) {
  identity.saveToken(msg.token);
  identity.rememberMatch(null);
  const prev = store.get();
  const prevId = prev.me.playerId;
  const name = typeof msg.name === 'string' && msg.name ? msg.name : prev.me.name;
  identity.saveName(name);
  store.set({
    me: { playerId: msg.playerId ?? null, name, token: typeof msg.token === 'string' ? msg.token : null },
    // the server's content identity (DESIGN §32): the diagnostics name it (diag.js contentLine)
    content: msg.content && typeof msg.content.vanilla === 'string' ? { vanilla: msg.content.vanilla } : null,
    // how many unofficial plugins it has (P1a — absent: none; content.js fetches the catalogue only when there are some)
    installedPlugins: pluginCount(msg.content),
    installedNotices: msg.content?.notices === true,
    testMode: msg.testMode === true,
    // the official versions the server enables (protocol §2; absent: the switch is off — versions.js)
    versions: sanitizeVersions(msg.versions),
    presence: { online: msg.online ?? null, matchmaking: normalizeMatchmaking(msg.matchmaking), serverNow: msg.serverNow },
    ...(msg.serverLoad && typeof msg.serverLoad === 'object' ? { serverLoad: msg.serverLoad } : {}),
  });
  welcomeAt = Date.now();

  if (msg.takeoverFrom === prevId && prevId != null) {
    toast(t('你已接管AI席位，资金、阵容与席位已保留'), 'info');
  } else if (prevId != null && prevId !== msg.playerId) {
    // A brand-new server session (the server restarted — crashed / killed, so no room.closed arrived — or this session
    // expired on it): whatever we showed before is gone — back to the lobby cleanly and say why.
    const notice = sessionResetNotice(prev, msg.playerId);
    backToLobby();
    if (notice) toast(t(notice), 'warn', { ttl: 7000 });
  }
  // A delayed room snapshot is not proof that a resumed server seat has gone away.
  // Confirm membership before allowing another queue/create request, including fresh page loads.
  store.patch('ui', { restoring: true });
  clearTimeout(restoreTimer);
  const epoch = welcomeAt;
  restoreTimer = setTimeout(async () => {
    try {
      const reply = await net.request('state.resync', {});
      if (welcomeAt !== epoch) return;
      const s = store.get();
      if (reply.roomCode === null) {
        const patch = { room: null };
        if (!s.match.result && matchAt < epoch) patch.match = emptyMatch();
        store.set(patch);
        store.patch('ui', { restoring: false });
        schedulePendingJoin();
      } else if (typeof reply.roomCode === 'string') {
        maybeFinishRestore();
      } else {
        // Older servers do not acknowledge membership; retain their normal snapshot restore.
        maybeFinishRestore();
      }
    } catch (err) {
      // Keep the seat visible on offline/timeout. A later welcome retries the confirmation.
      if (welcomeAt === epoch) toastError(err);
    }
  }, 0);
  // serverLoad merged into welcome store.set above.
  schedulePendingJoin();
}

function onRoomState(msg) {
  const room = payload(msg);
  roomStateAt = Date.now();
  const myId = store.get().me.playerId;
  const seats = Array.isArray(room.seats) ? room.seats : [];
  if (myId != null && seats.length && !seats.some((s) => s && s.playerId === myId) && !isSpectating(room, myId)) {
    // We are no longer seated (kicked / left elsewhere) — neither in a player seat nor a spectator seat.
    if (store.get().room) toast(t('你已不在该同盟中'), 'warn');
    store.set({ room: null, match: emptyMatch() });
    return;
  }
  const prevRoom = store.get().room;
  const resetMatch = prevRoom?.code !== room.code || (room.inMatch && !prevRoom?.inMatch) || (prevRoom && roomVersion(prevRoom) !== roomVersion(room));
  store.set({room, ...(resetMatch ? {match: emptyMatch()} : {})});
  identity.rememberMatch(room.inMatch && seats.some((seat) => seat?.playerId === myId)
    ? { name: store.get().me.name, code: room.code || '' } : null);
  if (room.mode === 'coop' && typeof room.code === 'string') rememberRoom(room.code, room.test === true);
  maybeFinishRestore();
}

const CLOSE_REASON = {
  // 'timeout' = this player was removed after staying disconnected past the lobby grace (server/lobby.js)
  host_left: N_('创建者已离开，同盟已解散'), timeout: N_('由于长时间断开连接，你已离开同盟'), empty: N_('同盟已解散'),
  kicked: N_('你已被移出同盟'), ended: N_('模拟已结束'), expired: N_('同盟已过期'), shutdown: N_('服务器维护中，同盟已关闭'),
};

function wireNet() {
  net.on('status', (snap) => {
    const cur = store.get().connection;
    store.set({
      connection: {
        status: snap.status, ping: snap.ping, attempt: snap.attempt, retryAt: snap.retryAt,
        lastError: snap.lastError, everOnline: cur.everOnline || snap.status === 'online',
      },
    });
  });
  net.on('clock', (c) => store.set({ clock: { offset: c.offset, rtt: c.rtt, synced: c.synced } }));
  net.on('welcome', (msg) => {
    const guichengId = 'act3autochess@V3_1';
    const markGuichengDefault = (versions) => versions.map((version) => ({ ...version, default: version.id === guichengId }));
    onWelcome(msg.versions?.some((v) => v.id === guichengId)
      ? { ...msg, versions: markGuichengDefault(msg.versions) }
      : msg);
    const fromOldLink = new URLSearchParams(location.search).get('season') === 'guicheng';
    if (msg.versions?.some((v) => v.id === 'act3autochess@V3_1')) {
      if (fromOldLink) setLobbyVersion('act3autochess@V3_1');
      return;
    }
    const token = store.get().me.token;
    void fetch('/version.json', { cache: 'no-cache' }).then((r) => r.ok ? r.json() : null).then((version) => {
      if (version?.id !== 'act3autochess@V3_1' || token !== store.get().me.token) return;
      const state = store.get();
      const others = state.versions || [{ id: 'act2autochess', cs: state.content.vanilla, default: true }];
      store.set({ versions: sanitizeVersions(markGuichengDefault([...others, version])) });
      if (fromOldLink) setLobbyVersion(version.id);
    }).catch(() => {});
  });
  net.on('presence', (msg) => {
    if (!Number.isSafeInteger(msg.online) || msg.online < 0) return;
    store.set((s) => ({ presence: { online: msg.online, matchmaking: normalizeMatchmaking(msg.matchmaking), serverNow: msg.serverNow }, lobbyStats: { ...(s.lobbyStats || {}), online: msg.online } }));
  });
  net.on('site.announcement', msg => store.set({ announcement: announcementFromMessage(msg) }));
  net.on('adminKick', msg => { backToLobby(); toast(msg.banned ? '此客户端已被管理员封禁' : '你已被管理员断开连接', 'warn', { ttl: 8000 }); });
  net.on('helloError', (err) => {
    if (err.code === 'SESSION_IN_USE') identity.rejectToken();
    toastError(err);
  });
  net.on('replaced', () => toast(t('该身份已在其他页面登录，本页已断开'), 'warn', { ttl: 6000 }));
  net.on('unhandledError', (err) => toastError(err));
  // Waiting-room AFK warning; actual activity is checked by the server.
  net.on('room.idleWarning', (msg) => {
    if (typeof msg.text === 'string') toast(msg.text.slice(0, 200), 'warn', { ttl: 12000 });
  });
  net.on('room.state', onRoomState);
  net.on('room.closed', (msg) => {
    const completed = store.get().match.result || store.get().match.public?.phase === 'RESULT';
    if (completed) {
      identity.rememberMatch(null);
      clearTimeout(restoreTimer);
      store.set({ room: null, ticker: [], emotes: [] });
      store.patch('ui', { restoring: false });
    } else backToLobby();
    toast(CLOSE_REASON[msg.reason] || (typeof msg.reason === 'string' && msg.reason.length < 60 ? `同盟已关闭：${msg.reason}` : '同盟已关闭'), 'warn');
  });
  net.on('match.status', (msg) => {
    store.patch('matchmaking', {
      status: msg.status || 'idle',
      mode: msg.mode || null,
      difficulty: msg.difficulty || null,
      random: msg.random === true,
      elapsed: typeof msg.elapsed === 'number' ? msg.elapsed : 0,
      matched: typeof msg.matched === 'number' ? msg.matched : 0,
      target: typeof msg.target === 'number' ? msg.target : 4,
    });
  });
  net.on('match.found', (msg) => {
    store.patch('matchmaking', { status: 'found', roomCode: msg.roomCode, random: msg.random === true });
    toast(`已匹配到${msg.random ? '无限火力 1.0' : '同盟'}小队（${msg.roomCode}）！`, 'success', { ttl: 3000 });
  });
  net.on('server.maintenance', (msg) => {
    const active = !!msg.active;
    store.patch('maintenance', {
      active,
      deadline: msg.deadline || 0,
      seconds: msg.seconds || 0,
      reason: msg.reason || '',
    });
    if (active) {
      toast(`⚠ 服务器将于 ${msg.seconds || 60} 秒后停服维护（${msg.reason || '例行维护'}）`, 'warn', { ttl: 9000 });
    }
  });
  net.on('lobby.stats', (msg) => {
    store.set((s) => ({
      connection: { ...(s.connection || {}), onlineCount: typeof msg.online === 'number' ? msg.online : 1 },
      lobbyStats: {
        online: typeof msg.online === 'number' ? msg.online : 1,
        roomsCount: typeof msg.roomsCount === 'number' ? msg.roomsCount : 0,
        matchesCount: typeof msg.matchesCount === 'number' ? msg.matchesCount : 0,
        rooms: Array.isArray(msg.rooms) ? msg.rooms : [],
      },
    }));
  });
  net.on('m.public', (msg) => { matchAt = Date.now(); store.patch('match', { public: payload(msg) }); maybeFinishRestore(); });
  net.on('m.private', (msg) => { matchAt = Date.now(); store.patch('match', { private: payload(msg) }); });
  net.on('m.layer', (msg) => {
    const s = store.get();
    if (selectRoute(s) === 'game' && msg.playerId === s.me?.playerId) audio.layerGain(msg.bondId, msg.add);
  });
  net.on('m.field', (msg) => store.patch('match', { field: payload(msg) }));
  net.on('m.result', (msg) => {
    const res = payload(msg);
    store.patch('match', { result: res });
    // 本机统计 (PR #323): every arrival, including the lobby's result replay after a reconnect / reload —
    // replays dedupe by content id inside recordResult (spectator seats' copies build no record at all)
    // (`vs`: the room's cosmetic plugins, recorded — such a match still counts as the original game: ui/stats.js)
    // (`content`: the room's content set when it played gameplay plugins — such a match is unofficial: ui/stats.js)
    // (`version`: the official version the match played, DESIGN §35.23 — the room's, or the result's own `version` when
    // it arrives after the room is gone, also to a freshly loaded page; only a non-default one is written)
    const s = store.get();
    const version = s.room ? roomVersion(s.room) : matchFrameVersion({ result: res, public: s.match.public });
    if (s.room?.test !== true && s.match.public?.test !== true) recordResult(res, { myId: s.me.playerId, roomMode: s.room?.mode ?? null, vs: s.room?.content?.vs ?? null, content: s.room?.content ?? null, version: isDefaultVersion(version) ? null : version, now: Date.now() });
  });
  net.on('m.toast', (msg) => {
    const kind = ['info', 'success', 'warn', 'error'].includes(msg.kind) ? msg.kind : 'info';
    // msgid + params (server ≥ 0.2.0) or the text itself as a msgid, in the current language
    toast(translateWire(msg), kind);
  });
  net.on('m.ticker', (msg) => {
    if (typeof msg.text !== 'string') return;
    const text = tickerText(msg);
    // type, player + the round it came in: a BOSS_HIT line is dropped once its boss round is over and superseded by the
    // same player's next one (ui/ticker.js tickerLineLive / tickerSupersedes)
    const type = typeof msg.type === 'string' ? msg.type : null;
    const playerId = typeof msg.playerId === 'string' ? msg.playerId : null;
    // its broadcast priority: the strip plays the highest first (ui/ticker.js enqueueTickerLines)
    const priority = Number.isFinite(msg.priority) ? msg.priority : 0;
    store.set((s) => ({ ticker: [...s.ticker.slice(-(TICKER_KEEP - 1)), { id: ++seq, text, at: Date.now(), type, playerId, round: s.match?.public?.round ?? null, priority }] }));
  });
  net.on('m.emote', (msg) => {
    store.set((s) => ({ emotes: [...s.emotes.slice(-(EMOTE_KEEP - 1)), { seq: ++seq, playerId: msg.playerId, id: msg.id, at: Date.now() }] }));
  });

  // Entering (title → lobby) while already online also needs the deep-link join.
  store.subscribe((s, prev) => {
    if (s.session.entered && (!prev.session.entered || (s.session.preloadReady && !prev.session.preloadReady))) schedulePendingJoin();
    // in a room (co-op or solo, also a resumed one) a match is near: its data starts downloading
    if (s.room && !prev.room) warmGameData();
    // the match on screen is over (left, closed, kicked, a new session): a rehearsal task of it is dead, and the frame
    // that cancels it may never arrive (a disposed match sends nothing) — the page stops what it is running itself
    if (selectRoute(prev) === 'game' && selectRoute(s) !== 'game') rehearsal?.clear();
  });
}

/**
 * Download every data file of the match UI (gameComponents GAME_FILES: operators, skills, bonds, items, enemies, 特质 …)
 * and the pre-game sprites in the background once the player is in a room — a match is near (the lobby alone never
 * downloads them). The game's
 * texts are static data loaded once per page — never fetched during a match — and the match screen waits for these
 * files, so with them warmed it opens at once and no text ever appears late (user playtest #3 item 9). Idempotent (the
 * data store shares each file's promise).
 */
function warmGameData() {
  // a room with gameplay plugins: content.js downloads its content set's files instead (DESIGN §32.6). With the art list
  // in, the pre-game sprites (协议启动！ and the 请选择策略 band, ui/protocolBoot.js) start too: a solo player who starts
  // at once and skips through the briefing meets the band draft's first turn with them at hand (§35.18's leftover)
  // Another official version's room (DESIGN §35.23): its version set brings those files (content.js) — the server's
  // default ones would race it; only the art list the sprites need is fetched.
  const go = () => {
    const room = store.get().room;
    if (room?.content?.vanilla === false) return;
    if (typeof room?.version === 'string') { data.load('assets').then(() => preloadBootArt(), () => {}); return; }
    data.loadAll(GAME_FILES).then(() => preloadBootArt(), () => {});
  };
  if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(go, { timeout: 2500 });
  else setTimeout(go, 600);
}

// ---- UI chrome (the connection banner lives in ui/connBanner.js) -----------------------------------

function ScreenCrashed({ error, reset }) {
  return html`<div class="screen crash">
    <div class="crash__box brackets">
      <${MicroLabel} tone="mint">SYSTEM FAULT<//>
      <h2>${t('界面发生错误')}</h2>
      <p class="t-lo">${String(error?.message || error).slice(0, 200)}</p>
      <${Button} variant="primary" icon="refresh" onClick=${reset}>${t('重新加载界面')}<//>
    </div>
  </div>`;
}

function App() {
  const route = useStore(selectRoute);
  const combatActive = useStore((s) => selectRoute(s) === 'game' && s.room?.inMatch === true
    && !s.match?.result && isCombatPhase(s.match?.public?.phase));
  const fullscreenWakeLock = useStore((s) => s.fullscreenWakeLock, Object.is, settingsStore);
  const fullscreenActive = useFullscreen();
  useScreenWakeLock(combatActive || (fullscreenWakeLock && fullscreenActive));
  useLang(); // a language switch re-renders the whole tree in place
  const [error, resetError] = useErrorBoundary((err) => console.error('[ui] screen crashed', err));
  const Screen = SCREENS[route] || LobbyScreen;
  return html`<div class="app-root">
    <div class="app-bg" aria-hidden="true"></div>
    ${error ? html`<${ScreenCrashed} error=${error} reset=${resetError} />` : html`<${Screen} key=${route} />`}
    <${TrustedNotice} />
    <${ConnectionBanner} />
    <${AnnouncementBanner} />
    <${PlayerSupport} />
    <${ToastHost} />
    <${UiHosts} />
    <${GuideHost} />
    <${LoadoutHost} />
    <${StatsHost} />
    <${FriendsHost} AchievementPanel=${AchievementPanel} />
    <${VoteOverOverlays} />
  </div>`;
}

/** The room's version vote above 干员调配 / 统计数据 while one covers the room (ui/versionVote.js CoveredVersionVote). */
function VoteOverOverlays() {
  const lo = useStore((s) => !!s.open, Object.is, loadoutStore);
  const st = useStatsOpen();
  return html`<${CoveredVersionVote} covered=${lo || st} />`;
}

// ---- boot -----------------------------------------------------------------------------------------

async function waitForFonts(ms) {
  const fonts = document.fonts;
  if (!fonts || typeof fonts.load !== 'function') return;
  const loads = [
    fonts.load('900 1em "Noto Sans SC"', '卫戍协议规程'), // i18n-ignore (font sample)
    fonts.load('700 1em "Noto Sans SC"', '开始'), // i18n-ignore (font sample)
    fonts.load('700 1em Bender', '0123456789'),
    fonts.load('700 1em Rajdhani', '0123456789'),
  ].map((p) => p.catch(() => null));
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, ms))]);
}

function installGlobalErrorHandlers() {
  window.addEventListener('unhandledrejection', (ev) => {
    const err = ev.reason;
    // Media autoplay/abort rejections (audio.play() before a user gesture, interrupted loads) are
    // expected browser behaviour, not app errors: log quietly, never toast.
    if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) { console.warn('[app] ignored rejection', err.name); return; }
    console.error('[app] unhandled rejection', err);
    recordError('rejection', err);
    if (err instanceof NetError) toastError(err);
    else toast(t('发生意外错误：{error}', { error: describeError(err) }).slice(0, 120), 'error');
  });
  window.addEventListener('error', (ev) => {
    if (!(ev instanceof ErrorEvent)) return; // resource load errors are not script errors
    /* SP-HOSTERR-20261028: Quark / X5 browser extensions throw from their own
     * injected scripts. The player cannot act on it, it is not our code, and the
     * browser reports it without a usable stack. Keep it out of the toast and out
     * of the crash beacon. */
    var hostFile = String(ev.filename || '');
    if (/ucbrowser_script|qqbrowser|x5\.js/i.test(hostFile) ||
        (hostFile === '' && String(ev.message || '') === 'Script error.')) return;
    console.error('[app] uncaught error', ev.error || ev.message);
    recordError('error', ev.error || ev.message, ev.error ? null : `${ev.filename || '?'}:${ev.lineno || 0}:${ev.colno || 0}`);
    reportClientState({ error: String((ev.error && ev.error.message) || ev.message || 'unknown').slice(0, 200) });
  });
}

function reportClientState(extra = {}) {
  const native = globalThis.AndroidNative;
  if (typeof native?.reportClientState !== 'function') return;
  const gl = (type) => { try { return !!document.createElement('canvas').getContext(type); } catch { return false; } };
  const root = document.querySelector('.app-root');
  const renderedW = root?.clientWidth || 0;
  const renderedH = root?.clientHeight || 0;
  const layoutCollapsed = renderedW === 0 || renderedH === 0;
  try {
    native.reportClientState(JSON.stringify({
      at: Date.now(),
      booted: !!globalThis.__SP__ && !layoutCollapsed,
      layoutCollapsed,
      renderedW,
      renderedH,
      rootChildren: document.getElementById('app')?.childElementCount ?? -1,
      canvases: document.querySelectorAll('canvas').length,
      webgl2: gl('webgl2'), webgl: gl('webgl'),
      dpr: globalThis.devicePixelRatio || 1,
      vw: globalThis.innerWidth || 0, vh: globalThis.innerHeight || 0,
      ua: String(navigator.userAgent).slice(0, 160),
      ...(layoutCollapsed ? { error: `UI layout collapsed (w=${renderedW}, h=${renderedH})` } : {}),
      ...extra,
    }));
  } catch { /* the shell is already on its own timeout path */ }
}

async function boot() {
  installGlobalErrorHandlers();
  window.addEventListener('sp-federation-error',e=>toast(e.detail,'warn'));
  // what this page downloads, by category, for the 问题反馈 report's traffic line (diag.js; nothing is sent anywhere)
  installTrafficMeter();

  // touch / hover / fullscreen classes, zoom-gesture blocking, rotation re-layout (ui/device.js, css/devices.css)
  installDeviceSupport();
  // Hashed art a player imported. HTTPS or localhost only; a failure here must not stop boot.
  void registerImportedAssetWorker();
  // A page restored from the back/forward cache has a dead socket and a stale token choice: start over.
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) location.reload(); });
  // Pick this tab's reconnect token (asks other live tabs; ≤150 ms) while fonts load.
  const identityReady = identity.init();

  const pendingJoin = parseRoomParam(location.search);
  const urlParams = new URLSearchParams(location.search);
  const paramName = urlParams.get('name');
  const savedName = sanitizeName(paramName || identity.loadName() || (urlParams.has('entered') ? 'Doctor #9009' : ''));
  const entered = false;
  store.set((s) => ({
    me: { ...s.me, name: savedName },
    session: { entered },
    ui: { ...s.ui, pendingJoin },
  }));
  store.patch('session',{preloadRequired:false,preloadReady:true,preloadAdmissionReady:true});
  if (savedName && identity.wasEntered()) {
    const resumeEntry=()=>{
      // Reconnect an existing seat after the normal resource proof; the router still
      // keeps a new lobby on the title screen until the required pack is ready.
      if (!store.get().session.preloadAdmissionReady) return;
      offResume?.();net.setName(savedName);store.patch('session',{entered:true});
    };
    let offResume=store.subscribe(resumeEntry);resumeEntry();
  }


  wireNet();
  installDemoRecorder();   // local match recorder (demo files)
  installDemoPlayer();     // drop a .spdemo anywhere to replay it
  installStatsRecorder(store); // follows the match on screen, so a 放弃模拟 can be recorded (ui/stats.js)
  // Account sync is unavailable on a standalone server. // a logged-in player's records go to the account too (ui/cloudStats.js)
  startFriends();    // 好友: presence poll, requests, invitations (ui/friends.js)
  // the loadout / 干员持有 / 自选 settings by operator, shown for the data on screen (DESIGN §35.23; a v1 store migrates)
  installSettingsViews();
  installLoadoutSync({ net });
  installSkinsSync({ net });
  installOwnershipSync({ net });
  installDiySync({ net });
  // 干员皮肤 (docs/SKINS.md): keeps the server's copy of this browser's chosen appearances current (room.skins), from
  // ui/skins.js' own store — its 皮肤 section is rendered by screens/loadout.js.

  // 名片干员 (PR #643 split 6): the operator on this browser's seat card (room.card, ui/seatArt.js cardStore) — after every
  // welcome, pick and content change, with the engine's retries (the room screen only reads and sets the pick)
  installCardSync({ net });
  // the room's cosmetic plugins and the player's own over the art manifest (content.js; nothing is fetched without them)
  installContent({ toast });
  // a room with gameplay plugins: its content set downloaded, checked and shown (content.js — DESIGN §32.6)
  installContentSet({ toast });
  // A bot prep's layout rehearsal the server offers this host's browser (DESIGN §14, SP_BOT_REHEARSAL=host on the
  // server): a same-origin module Worker simulates the candidates off the main thread and answers with its pick; a
  // browser that cannot run one answers `error` and the server rehearses itself. Nothing happens while the server
  // does not delegate. A gameplay-plugin room is never offered (the server keeps that rehearsal).
  rehearsal = installRehearsal({ net });
  net.attachBrowserHooks();
  // Audio: unlock on first gesture, BGM follows the route / match phase (js/audio.js).
  // a cosmetic plugin's sound that will not load falls back like its art (content.js, DESIGN §32 P1a)
  installAudio({ getManifest: () => data.get('assets'), subscribe: store.subscribe, getState: store.get, selectRoute, settings: settingsStore.get(),
    onFailed: (url) => cosmetics.fail(url) });
  // …and the music follows the art: the screen's track again when the cosmetic layers change its URLs
  cosmetics.subscribe(() => audio.refreshBgm());
  // 自定义大厅背景与音乐 (ui/lobbyMedia.js): the player's own files of this browser, the music from the title on
  installLobbyMedia();
  data.load('assets').catch(() => {});
  data.load('skins').catch(() => {});
  data.load('backups').catch(() => {});
  // Warm the data cache in the background (missing files are tolerated).
  data.loadAll('config').catch(() => {});
  // Optional local-client art manifest (emotes, tutorial pages, official UI sprites; DESIGN §13).
  data.load('local').catch(() => {});

  const connectWhenReady = identityReady.then(() => {
    if (entered) net.setName(savedName);
    else net.connect();
  });
  // the language (and its UI translations) before the first render: no Chinese flash for an English player
  const langReady = initLang().catch((err) => console.warn('[app] language setup failed', err));
  await Promise.all([waitForFonts(1200), connectWhenReady, langReady]);
  const root = document.getElementById('app');
  render(html`<${App} />`, root);
  // Resource routing does not scan caches or start a preload, and never delays entry or a restored match.
  // Local assets are served directly.

  const splash = document.getElementById('boot');
  if (splash) {
    splash.classList.add('is-done');
    setTimeout(() => splash.remove(), 300);
  }
  // the lobby opening (ui/lobbyIntro.js): once per session, never over a restored match
  import('/js/ui/lobbyIntro.js')
    .then((m) => m.playLobbyIntro({ skip: () => selectRoute(store.get()) === 'game' || !!document.querySelector('.sp-player-support-dialog'), host: location.hostname }))
    .catch(() => {});
  globalThis.__SP__ = {
    store, net, data, audio, version: 1, updateSettings, settings: settingsStore,
    onThermalThrottle: (warm) => globalThis.__SP_VIEW__?.setThermalThrottle?.(warm),
  };
  reportClientState();
  // A page keeps the modules it imported at load time for its whole lifetime, so a deploy cannot reach an open tab
  // Read catalogue availability once; no build comparison, periodic update checks or refresh prompts.
  void fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then(r => r.ok ? r.json() : null).then(h => {
    if (!h) return;
    const n = pluginCount(h.content), notices = h.content?.notices === true;
    if (n !== store.get().installedPlugins || notices !== store.get().installedNotices) store.set({ installedPlugins: n, installedNotices: notices });
  }).catch(() => {});

}

boot().catch((err) => {
  console.error('[app] boot failed', err);
  const el = document.getElementById('boot-err');
  if (el) el.textContent = t('启动失败，请刷新页面重试');
});
