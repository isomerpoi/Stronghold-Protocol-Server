// Owner-scheduled end of crisis contract upper period; active runs still settle normally.
const CRISIS_ENTRY_CLOSE_AT = Date.parse('2026-10-25T15:55:00+08:00');
const CRISIS_ENTRY_CLOSED_MESSAGE = '危机合约上半部分结束，等待重新开启';
function crisisEntryUnavailable(){
  if(Date.now()<CRISIS_ENTRY_CLOSE_AT||Date.now()>=Date.parse('2026-10-26T10:00:00+08:00'))return false;
  toast(CRISIS_ENTRY_CLOSED_MESSAGE,'warn');return true;
}

import {applyCrisisMapBans} from '/js/ui/crisisMapBans.js';
import {CrisisActivityTime} from '/js/ui/crisisSchedule.js';
import { CrisisLeaderboard } from '/js/ui/crisisLeaderboard.js';
import { ArcBoard, ArcReview } from '/js/ui/crisisArcBoard.js';
// 危机合约 · 重燃测试作战 (work/crisis-event-20261021; live with work/crisis-live-20261021, owner 2026-10-21).
// Since 2026-11-05 the lobby card and the main page wear 危机合约 #4「弧光作战」(D:/claude/cc4-arclight-ui-20261105), with no
// entry film: the hub darkens and pushes in under a red wipe → the main page builds in. Closing: the page falls back under
// a wipe and the hub settles back. Every page is laid out on a 1280×720 stage scaled to fit.
import { html } from '/js/ui/components.js';
import { render } from '/vendor/preact.module.js';
import { useEffect, useRef, useState } from '/vendor/hooks.module.js';
import { toast } from '/js/ui/toasts.js';
import { CrisisSelect } from '/js/ui/crisisPages.js';
import { readBest, subscribeBest } from '/js/crisisRecords.js';
import { crisisMusic } from '/js/crisisMusic.js';
import { net } from '/js/net.js';
import { store } from '/js/store.js';
import { CC_ART, CC_UI, CloseBtn, EventInfo } from '/js/ui/crisisShared.js';
// 2026-11-05 (owner): a second contract page,「弧光作战」— the game's own entry page (ui/[uc]crisisv2.ab
// states/entry_state.prefab) without its 圣所 / 测试地 / 蚀刻章 parts, built only from the game's sprites (CC_ART). The
// 活动中心 tab list holds both: 弧光作战 on top (the lobby card's art, opened by default), the original 重燃测试作战 below
// it, unchanged. Each opens its own 选择指标 frame (crisisPages.js `skin`). No entry film any more.

// ---- host: the event lives in its own root above the whole app ---------------------------------------------------
let host = null;
const hub = () => document.querySelector('.lobby-hub');
const lobbyMusic = (active) => window.dispatchEvent(new CustomEvent('sp:lobby-video-audio', { detail: { active } }));
// back from a run started on 选择指标: the event reopens there (no film) on its 行动结束 sequence
crisisMusic.install();
crisisMusic.onRunEnd = (run) => openCrisis({ result: run });
export function openCrisis(opts = {}) {
  if(!opts?.result&&crisisEntryUnavailable())return;
  if (host) return;
  const result = opts?.result || null;
  host = document.createElement('div');
  host.className = 'cc-host';
  document.body.appendChild(host);
  hub()?.classList.remove('cc-returning');
  hub()?.classList.add('cc-leaving');
  lobbyMusic(true);
  render(html`<${CrisisEvent} onClosed=${closeCrisis} result=${result} />`, host);
}
// the hub settles back while the leaving wipe still covers it
function hubBack() {
  const h = hub();
  if (h?.classList.contains('cc-leaving')) { h.classList.remove('cc-leaving'); h.classList.add('cc-returning'); setTimeout(() => h.classList.remove('cc-returning'), 900); }
  lobbyMusic(false);
}
function closeCrisis() {
  if (!host) return;
  crisisMusic.menu(false);
  hubBack();
  render(null, host); host.remove(); host = null;
}

// A contract needs a core that plays it: its `welcome` says so (crisis: 1, server/lobby.js welcomeInfo). The card shows
// only on such a node, so a core not yet updated never offers a contract it would refuse (and a switch of node updates it).
let crisisReady = false;
const readySubs = new Set();
net.on('welcome', (msg) => {
  const ready = msg?.crisis === 1;
  if (ready === crisisReady) return;
  crisisReady = ready;
  for (const fn of readySubs) fn(ready);
});
function useCrisisReady() {
  const [ready, setReady] = useState(crisisReady);
  useEffect(() => { readySubs.add(setReady); setReady(crisisReady); return () => readySubs.delete(setReady); }, []);
  return ready;
}

/** The lobby card (the 活动中心 tab of the reference, on its own). */
export function CrisisEventCard() {
  const ready = useCrisisReady();
  // warm the main page while the player looks at the lobby
  useEffect(() => {
    if (!ready) return undefined;
    const id = setTimeout(() => { for (const src of MAIN_ART) { const i = new Image(); i.src = CC_ART + src; } }, 1500);
    return () => clearTimeout(id);
  }, [ready]);
  if (!ready) return null;
  // the art: the season atlas's 「CONTINGENCY #4 弧光作战」 strip (achieve_title_img, its colour layer)
  return html`<button type="button" class="cc-card is-arclight" onClick=${openCrisis} title="危机合约 弧光作战" aria-label="危机合约 弧光作战">
    <img class="cc-card__banner" src=${CC_ART + 'banner.png'} alt="" draggable="false" />
  </button>`;
}

// ---- stage scale ---------------------------------------------------------------------------------------------------
function useStageScale(ref) {
  useEffect(() => {
    const fit = () => ref.current?.style.setProperty('--cc-s', String(Math.min(innerWidth / 1280, innerHeight / 720)));
    fit(); addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, []);
}

// ---- the event shell: wipe → pages (no film since 2026-11-05) --------------------------------------------------------------------------
function CrisisEvent({ onClosed, result }) {
  const [pendingResult, setPendingResult] = useState(result);
  const root = useRef(null);
  useStageScale(root);
  const [phase, setPhase] = useState(result ? 'page' : 'wipe');   // wipe | page | leaving
  const [page, setPage] = useState(result ? 'select' : 'arclight');   // arclight | main (重燃测试作战) | select
  const [skin, setSkin] = useState(() => (result ? lastSkin() : 'arclight'));   // the 选择指标 frame: the page it was opened from
  const [fresh, setFresh] = useState(true);     // the main page's entry build (first open only)
  // the music of the page on screen (crisisMusic.js): 弧光作战's pages BATTLEPLAN ARCLIGHT, 重燃测试作战's 旧火重燃 — set
  // before the menu music starts, so the first track is already the right one
  const musicSeason = page === 'arclight' || (page === 'select' && skin === 'arclight') ? 'arc' : null;
  useEffect(() => { crisisMusic.season(musicSeason); }, [musicSeason]);
  useEffect(() => { crisisMusic.menu(true); if (result) return undefined; const id = setTimeout(() => setPhase('page'), 520); return () => clearTimeout(id); }, []);
  const leave = () => { crisisMusic.menu(false); setPhase('leaving'); setTimeout(hubBack, 250); setTimeout(onClosed, 560); };
  // 行动开始: a solo 卫戍协议 run on the hardest difficulty, its music the 合约's (crisisMusic.js)
  const busy = useRef(false);
  // the zero-risk floor is each mode's 绝境模拟 (V1.1 standard, ui/crisisTags.js): 单人先进入房间查看种子预览，由玩家手动开始；四人 opens a
  // private 同盟 room to fill with doctors or AI before the host starts it
  const begin = async ({ order, total, mode = 'solo', stageBans = [], seed = null, season = null }) => {
    if(crisisEntryUnavailable())return;
    if (busy.current) return; busy.current = true;
    try {
      // the tags go with the room (shared/crisis.js): the server checks them and plays them in the match
      // 开局种子 (S1): a chosen seed rides with the tags; null lets the server draw one
      // 弧光作战 (season 'arc', 2026-11-05): its own table, the fixed map 滞空焦点, the seed only orders the enemies
      const arc = season === 'arc';
      const crisis = { ...(arc ? { season: 'arc' } : {}), mode, tags: order.slice(), ...(seed ? { seed } : {}) };
      await net.request('room.create', { mode: mode === 'quad' ? 'coop' : 'solo', difficulty: 'HARD', random: false, private: true, crisis });
      // a server that does not know the contract ignores the field: never start a plain match in its place
      if (!store.get().room?.crisis || (arc && store.get().room.crisis.season !== 'arc')) {
        await net.request('room.leave', {}).catch(() => {});
        throw new Error('当前服务器暂不支持危机合约，请切换区服后再试');
      }
      // …nor the seed: a core that predates it would quietly draw another
      if (seed && store.get().room?.crisisSeed !== seed) {
        await net.request('room.leave', {}).catch(() => {});
        throw new Error('当前服务器暂不支持指定开局种子，请切换区服或改用随机种子');
      }
      if (!arc) await applyCrisisMapBans(net,store,stageBans);
      if (mode === 'quad') toast('四人合约：凑满四名博士（可添加 AI）后由创建者开始行动', 'info');
      else toast('单人合约：已进入房间，点击「种子」查看敌人，确认后点「开始模拟」', 'info');
      crisisMusic.menu(false);
      onClosed();
    } catch (err) {
      crisisMusic.dropRun();
      toast(`无法开始行动：${err?.message || err}`, 'warn');
    } finally { busy.current = false; }
  };
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape') return;
      if (phase === 'page' && !document.querySelector('.cc-modal, .ca-dim')) { if (page === 'select') go(skin === 'arclight' ? 'arclight' : 'main'); else leave(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [phase, page]);
  const [homework, setHomework] = useState(null);   // a leaderboard row's 作业, handed to 选择指标 (ui/crisisLeaderboard.js)
  const go = (p, hw = null) => {
    if (p === 'select') { const k = page === 'arclight' ? 'arclight' : 'rekindle'; setSkin(k); try { localStorage.setItem(SKIN_KEY, k); } catch { /* private mode */ } }
    setFresh(false); setPage(p); setHomework(hw);
  };
  return html`<div ref=${root} class=${`cc-root is-${phase}`}>
    ${phase === 'page' || phase === 'leaving' ? html`<div class="cc-pages" key=${page}>
      ${page === 'arclight' ? html`<${ArclightPage} fresh=${fresh} onClose=${leave} onGo=${go} />` : null}
      ${page === 'main' ? html`<${MainPage} fresh=${false} dusted=${false} held=${false} onClose=${leave} onGo=${go} />` : null}
      ${page === 'select' ? html`<${CrisisSelect} skin=${skin} onClose=${() => go(skin === 'arclight' ? 'arclight' : 'main')} onStart=${begin} result=${pendingResult} onResultConsumed=${() => setPendingResult(null)}
        homework=${homework} onHomeworkConsumed=${() => setHomework(null)} />` : null}
    </div>` : null}
    <div class="cc-wipe" aria-hidden="true"><i></i><i></i><i></i></div>
  </div>`;
}

const SKIN_KEY = 'sp.crisis.skin';
const lastSkin = () => { try { return localStorage.getItem(SKIN_KEY) === 'rekindle' ? 'rekindle' : 'arclight'; } catch { return 'arclight'; } };

// ---- 活动中心 tab list: 弧光作战 (the lobby card's art) on top, the original 重燃测试作战 below ----------------------
function EventNav({ active, onGo }) {
  const arc = active === 'arclight';
  return html`<nav class="cc-nav">
    <button type="button" class=${`cc-tab cc-tab--arclight${arc ? ' is-on' : ''}`} style="--i:0" onClick=${() => !arc && onGo('arclight')} title="危机合约 弧光作战" aria-label="危机合约 弧光作战">
      ${arc ? html`<span class="cc-tab__band"></span>` : null}
      <img src=${CC_ART + 'banner.png'} alt="" draggable="false" />
      ${arc ? html`<span class="cc-tab__edge"></span><span class="cc-tab__tag"></span>` : null}
    </button>
    <button type="button" class=${`cc-tab cc-tab--rekindle${arc ? '' : ' is-on'}`} style="--i:1" onClick=${() => arc && onGo('main')}>
      ${arc ? null : html`<span class="cc-tab__band"></span>`}
      <img src=${CC_UI + 'nav-crisis.png'} alt="" />
      ${arc ? null : html`<span class="cc-tab__mark"><i></i></span>`}
      <span class="cc-tab__name">危机合约 重燃测试${arc ? '' : html`<br />`}作战</span>
      ${arc ? null : html`<span class="cc-tab__edge"></span><span class="cc-tab__tag"></span>`}
    </button>
  </nav>`;
}

// ---- 主页 (弧光作战) ------------------------------------------------------------------------------------------------
// The game's entry page (entry_state.prefab) on the 1280×720 stage, placed after the owner's reference video (36330800189
// 1:04): the grey back_ground plate, the season-tinted corner panels (back_part_left / right: one shape, the right one
// turned 180°, coloured with the season's themeColor2), the BATTLEPLAN frame lines, the 作战回顾 card, the main entry with
// its location plate, diagram and 历史最高, the end-time strip and the season title. Left out on the owner's marks: 圣所大门 /
// 主测试地 / 查看蚀刻章套组 / 轮换测试地, the 结晶圣所 card and the rotating-map list. 作战回顾 opens the
// account's review on this device; the right column holds the season's 全服前 20 (ui/crisisArcBoard.js, 2026-11-06).
const MAIN_ART = ['bg.png', 'line-left.png', 'line-right.png', 'archive.png', 'medal.png', 'entry-main.jpg', 'location-bg.png',
  'location-icon.png', 'diagram-bkg.png', 'diagram-outline.png', 'time-icon.png', 'banner.png', 'btn-backbutton.png', 'guide.png'];
const art = (f) => CC_ART + f;

function ArclightPage({ fresh, onClose, onGo }) {
  const [info, setInfo] = useState(false);
  const [review, setReview] = useState(false);   // 作战回顾 (ui/crisisArcBoard.js; the owner, 2026-11-06)
  // 弧光作战 keeps its own records (crisisRecords.js rules arc1)
  const currentBest = () => Math.max(readBest('solo', 'arc1'), readBest('quad', 'arc1'));
  const [best, setBest] = useState(currentBest);
  useEffect(() => { const refresh = () => setBest(currentBest()); refresh(); return subscribeBest(refresh); }, []);
  return html`<div class=${`cc-page cc-main ca-main${fresh ? ' is-fresh' : ' is-back'}`}>
    <div class="ca-fill"></div>
    <div class="cc-stage">
      <img class="ca-bg" src=${art('bg.png')} alt="" />
      <i class="ca-olive ca-olive--l"></i><i class="ca-olive ca-olive--r"></i>
      <i class="ca-line ca-line--l" style=${{ borderImageSource: `url(${art('line-left.png')})` }}></i>
      <i class="ca-line ca-line--r" style=${{ borderImageSource: `url(${art('line-right.png')})` }}></i>
      <i class="ca-corner"></i>

      <button type="button" class="ca-back" onClick=${onClose} aria-label="返回大厅" title="返回大厅"><img src=${art('btn-backbutton.png')} alt="" /></button>
      <button type="button" class="ca-guide" onClick=${() => setInfo(true)} aria-label="活动说明" title="活动说明"><img src=${art('guide.png')} alt="" /></button>

      <button type="button" class="ca-archive" onClick=${() => setReview(true)}>
        <img class="ca-archive__bg" src=${art('archive.png')} alt="" />
        <span class="ca-archive__name">作战回顾</span>
        <img class="ca-archive__medal" src=${art('medal.png')} alt="" />
      </button>

      <button type="button" class="ca-entry" onClick=${() => onGo('select')} aria-label="进入危机合约 弧光作战">
        <span class="ca-entry__art" style=${{ backgroundImage: `url(${art('entry-main.jpg')})` }}></span>
        <span class="ca-entry__loc">
          <img class="ca-entry__locbg" src=${art('location-bg.png')} alt="" />
          <img class="ca-entry__pin" src=${art('location-icon.png')} alt="" />
          <small>危机合约</small><b>弧光作战</b>
        </span>
        <span class="ca-entry__diagram"><img src=${art('diagram-bkg.png')} alt="" /><img src=${art('diagram-outline.png')} alt="" /></span>
        <span class="ca-entry__best"><small>历史最高</small><b class="num">${best}</b></span>
      </button>

      <div class="ca-time">
        <i class="ca-time__icon" style=${{ '--m': `url(${art('time-icon.png')})` }}></i>
        <span class="ca-time__label">本期作战结束时间</span>
        <span class="ca-time__value"><span class="cc-planned-time" title="弧光作战 · 全服排行榜前 20 名实时更新">排行榜开放中 · 结束时间另行公告</span></span>
      </div>
      <img class="ca-title" src=${art('banner.png')} alt="危机合约 弧光作战" />
      <${EventNav} active="arclight" onGo=${onGo} />
      <${ArcBoard} onCopy=${(hw) => onGo('select', hw)} />
    </div>
    ${review ? html`<${ArcReview} onClose=${() => setReview(false)} />` : null}
    ${info ? html`<${EventInfo} name="危机合约 弧光作战" onClose=${() => setInfo(false)} />` : null}
  </div>`;
}

// ---- 活动中心 ----------------------------------------------------------------------------------------------------
// The main page's backdrop, layered from the game's own sprites (tools/art-endfield.py) so it moves like the reference:
// the four blocks drift round the logo, red sparks rise off the platform, a sheen crosses it, the halo and emblem breathe.
// blocks: [mask, left, top, width, height, tone, dx, dy, turn°, seconds]
const BLOCKS = [[4, 652, 292, 35, 56, 'gray', 4, 5, -5, 5.2], [3, 687, 274, 29, 40, 'gray', 3, 4, 6, 4.4],
  [2, 825, 270, 66, 66, 'orange', -3, 5, -4, 6], [1, 887, 268, 60, 75, 'gray', -4, 6, 5, 5.6]];
// sparks: [mask, left, top, delay s, duration s]
const SPARKS = [[1, 640, 350, 0, 3.6], [2, 675, 300, 1.4, 4.2], [3, 712, 365, 2.6, 3.4], [4, 744, 250, 0.8, 4.6], [1, 760, 330, 3.1, 3.8],
  [2, 838, 240, 1.9, 4.4], [3, 860, 350, 0.3, 3.2], [4, 905, 300, 2.2, 4], [1, 930, 372, 3.6, 3.6], [2, 968, 330, 1.1, 4.8],
  [3, 700, 410, 2.9, 3.6], [4, 880, 415, 0.6, 4.2]];
const mask = (k) => ({ '--m': `url(${CC_UI}ef-${k}.png)` });
function MainScene() {
  return html`<div class="cc-plate cc-scene" aria-hidden="true">
    <img class="cc-sc-base" src=${CC_UI + 'ef-base.jpg'} alt="" />
    <i class="cc-sc-glow"></i>
    <i class="cc-sc-sheen" style=${{ '--m': `url(${CC_UI}ef-base.jpg)` }}></i>
    <img class="cc-sc-title2" src=${CC_UI + 'ef-title2.png'} alt="" />
    <img class="cc-sc-title1" src=${CC_UI + 'ef-title1.png'} alt="" />
    ${BLOCKS.map(([k, x, y, w, h, tone, dx, dy, r, t]) => html`<span class="cc-sc-block" style=${{ left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px',
      '--dx': dx + 'px', '--dy': dy + 'px', '--r': r + 'deg', '--t': t + 's' }}><i class=${'is-' + tone} style=${mask('block' + k)}></i></span>`)}
    <img class="cc-sc-halo" src=${CC_UI + 'ef-halo.png'} alt="" />
    <img class="cc-sc-logo" src=${CC_UI + 'ef-logo.png'} alt="" />
    <span class="cc-sc-drop"><i></i></span>
    ${SPARKS.map(([k, x, y, d, t]) => html`<span class="cc-sc-spark" style=${{ left: x + 'px', top: y + 'px', '--d': d + 's', '--t': t + 's' }}><i style=${mask('spark' + k)}></i></span>`)}
  </div>`;
}

function MainPage({ fresh, dusted, held, onClose, onGo }) {
  const [info, setInfo] = useState(false);
  const currentBest = () => Math.max(readBest('solo'), readBest('quad'));
  const [best, setBest] = useState(currentBest);
  useEffect(() => { const refresh = () => setBest(currentBest()); refresh(); return subscribeBest(refresh); }, []);
  const soon = (what) => toast(`「${what}」暂未开放`, 'info');
  return html`<div class=${`cc-page cc-main${fresh ? ' is-fresh' : ' is-back'}${fresh && dusted ? ' is-dusted' : ''}${held ? ' is-held' : ''}`}>
    <div class="cc-bleed" style=${{ backgroundImage: `url(${CC_UI}ef-base.jpg)` }}></div>
    <div class="cc-stage">
      <${MainScene} />
      <img class="cc-logo-stage" src=${CC_UI + 'main-logo-stage.jpg'} alt="" />
      <div class="cc-crumb">// 活动中心</div>
      <div class="cc-rail" aria-hidden="true"><b></b><i class="c1"></i><i class="c2"></i><i class="c3"></i></div>
      <${EventNav} active="main" onGo=${onGo} />
      <${CloseBtn} onClick=${onClose} />

      <section class="cc-info">
        <button type="button" class="cc-info__help" onClick=${() => setInfo(true)}><span>?</span>活动说明</button>
        <h1 class="cc-info__title">危机合约 重燃测试作战</h1>
        <div class="cc-info__time"><svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6.4"/><path d="M7 3.4V7.4l2.6 1.4"/></svg><${CrisisActivityTime} compact=${true}/></div>
        <span class="cc-info__pill">挑战活动</span>
        <div class="cc-info__hard">此活动为高难挑战活动</div>
        <p class="cc-info__desc">古老的合约理应延续，过去的合作尚需恢复。管理员，一份礼物已经送达。</p>
      </section>

      <section class="cc-record">
        <div class="cc-record__bar">最高纪录<i aria-hidden="true"></i></div>
        <div class="cc-record__n num">${best}</div><img class="cc-record__glyph" src=${CC_UI + 'glyph-record.png'} alt="" />
        <button type="button" class="cc-go" onClick=${() => onGo('select')}><i class="cc-go__line"></i><span>前往</span><i class="cc-go__icon"></i></button>
      </section>
    </div>
    <${CrisisLeaderboard} onCopy=${(hw) => onGo('select', hw)} />
    ${info ? html`<${EventInfo} onClose=${() => setInfo(false)} />` : null}
  </div>`;
}
