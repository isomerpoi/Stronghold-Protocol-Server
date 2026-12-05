import {useCrisisMapBans,CrisisMapBanDialog} from '/js/ui/crisisMapBans.js';
// 危机合约 · 选择指标 (LOCAL PREVIEW ONLY) — the contract screen of the reference video (4:33–5:53) and its dialogs:
// 首通奖励, 综合情报 → 敌人详情 (协议空间, filled with this game's own leaders and elites), 清空选择's confirm, the
// 选入顺序 / 指标等级 sort, and the first-visit guide.
// Tags follow the owner's V1.1 standard (ui/crisisTags.js): 单人 / 四人 rated apart, rows by risk 1–3, one column per
// route under its group heading (A–U). No cap: anything that does not conflict stacks; picking a tag that conflicts with
// a picked one (another tier of its route, another 领袖 scheme) swaps it, and those show 冲突. The board scrolls
// sideways by press-and-drag, the wheel or the side arrows.
// 下半「重燃作战」: the page always holds a concrete 开局种子 and asks the server what it draws (crisis.preview: map and
// round entries, with the BAN 地图) — a route whose enemies or map the seed's match lacks shows 本局无目标, a route that
// needs a scheme not picked shows 需 L2/L3…; picks that lose their targets or their scheme drop (the lobby checks both).
// Opened from ui/crisisEvent.js; styles in css/crisis-event.css (cs-*).
import { html } from '/js/ui/components.js';
import { useEffect, useMemo, useRef, useState } from '/vendor/hooks.module.js';
import { toast } from '/js/ui/toasts.js';
import { data, useData } from '/js/data.js';
import { enemyIconUrl } from '/js/ui/assetUrls.js';
import { CC_ART, CC_UI, CloseBtn, StageModal } from '/js/ui/crisisShared.js';
import { CrisisResult } from '/js/ui/crisisResult.js';
import { CrisisArcResult } from '/js/ui/crisisArcResult.js';
import { CrisisShare } from '/js/ui/crisisShare.js';
import { selection, exportSelection } from '/js/crisisSelection.js';
import * as RN1_TAGS from '/js/ui/crisisTags.js';
import { ARC_TAGS } from '/js/ui/crisisArcTags.js';
const { MODES, ROMAN } = RN1_TAGS;
// the season's tags: 重燃作战 (ui/crisisTags.js) or 弧光作战 (ui/crisisArcTags.js; its table: shared/crisisArc.js) — the one
// CrisisSelect's skin names (one 选择指标 page is up at a time; its dialogs read the same)
const RN1 = { ...RN1_TAGS, season: null, rules: null };
let T = RN1;
import { net } from '/js/net.js';
import { isSeed, seedCode, parseSeedCode, randomSeed } from '/js/crisisSeed.js';

const cx = (...p) => p.filter(Boolean).join(' ');
const PITCH = 98, GGAP = 26, VIEW_W = 847;   // column pitch, extra gap between groups, the track's visible width
const ROW_Y = [145, 280, 415];
const LV_COLOR = ['#ff9a1a', '#ff6a12', '#f2341c'];
/** The mode's board: a column per route (x inside the track, its tiers' rows), group spans, the track width. */
const boards = {};
function boardFor(mode) {
  const bk = `${T.season || 'rn1'}|${mode}`;
  if (boards[bk]) return boards[bk];
  const cols = [], groups = [];
  let x = 21, g = null;
  for (const r of T.ROUTES.filter((r) => r.risk[mode])) {
    if (r.g !== g) { if (g) x += GGAP; groups.push({ g: r.g, x0: x, x1: x + 72 }); g = r.g; } else groups[groups.length - 1].x1 = x + 72;
    cols.push({ route: r, x, rows: r.risk[mode] });
    x += PITCH;
  }
  return (boards[bk] = { cols, groups, width: x - PITCH + 72 + 21 });
}

function Star({ big = false }) { return html`<img class=${big ? 'cs-star cs-star--big' : 'cs-star'} src=${CC_UI + (big ? 'star-big.png' : 'star.png')} alt="" />`; }
/** 弧光作战's risk badge (the game's map page: ▲ + the level on a white plate; sprites slot_bg / rune_detail_item_point_dec). */
function ArcLv({ lv, big = false }) {
  return html`<span class=${cx('ca-lv', big && 'is-big', lv >= 3 && 'is-hi')} style=${{ borderImageSource: `url(${CC_ART}slot-bg.png)` }}>
    <i style=${{ '--m': `url(${CC_ART}rune-detail-item-point-dec.png)` }}></i><b class="num">${lv}</b></span>`;
}
function LvTag({ lv, latest }) {
  return html`<span class="cs-lv" style=${{ background: LV_COLOR[lv - 1] }}>${latest ? html`<i class="cs-lv__arrow"></i>` : null}<b class="num">${lv}</b><${Star} /></span>`;
}
/** 所有敌人生命增加25%/50%/80% with the picked tier's value lit. */
function Effect({ tag, mode }) {
  return html`<span>${T.effectParts(tag, mode).map((p) => (p.from ? html`<em class=${cx('cs-fx-more', p.on && 'is-on')}>［${ROMAN[p.from - 1]} ${p.text}］</em>`
    : p.text ?? p.vals.map((v, i) => html`${i ? '／' : ''}<em class=${i === p.on ? 'is-on' : ''}>${v}</em>`)))}</span>`;
}
/** `where`: the seed preview's line for the tag (本局目标 rounds), or null. */
function ItemText({ tag, mode, where = null }) {
  return html`<div class="cs-item__text"><b><i class="cs-item__id">${tag.route.id}</i>${tag.name}${T.isMixed(tag) ? html`<em class="cc-mixed">混合</em>` : null}</b><${Effect} tag=${tag} mode=${mode} />
    ${where ? html`<small class="cs-item__where">${where}</small>` : null}</div>`;
}
/** The seed preview's line for a tag: the rounds its enemies come in (14 = 终局突袭), or its map. */
function whereOf(tag, pv) {
  if (!pv || !tag.route.targets) return null;
  const t = T.targetsOf(tag, pv);
  if (tag.route.targets.stages) return t.has ? `本局地图：${pv.stage || pv.stageId}` : null;
  return t.rounds.length ? `本局目标：${t.rounds.map((r) => (r === 14 ? '终局突袭' : `第${r}回合`)).join('、')}` : null;
}

/**
 * 开局预览: what `seed` draws in `mode` with these map bans (server crisis.preview → { stageId, stage, picks, … }). The
 * page asks once the map list is in (`ready`); { pv, error, loading, retry }.
 */
function useSeedPreview(mode, seed, bans, ready, arcTags = null) {
  const key = ready && isSeed(seed) ? `${mode}|${seed}|${bans.slice().sort().join(',')}${arcTags ? `|arc:${arcTags.join(',')}` : ''}` : '';
  const [st, setSt] = useState({ key: '', pv: null, error: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    const id = setTimeout(() => {
      net.request('crisis.preview', arcTags ? { mode, seed, season: 'arc', tags: arcTags.slice() } : { mode, seed, bans: bans.slice() })
        .then((res) => { if (live) setSt(res && res.preview ? { key, pv: res.preview, error: null } : { key, pv: null, error: '服务器没有返回开局信息' }); })
        .catch((e) => { if (live) setSt({ key, pv: null, error: e?.message || String(e) }); });
    }, 120);
    return () => { live = false; clearTimeout(id); };
  }, [key, again]);
  const mine = st.key === key;
  return { pv: mine ? st.pv : null, error: mine ? st.error : null, loading: !!key && !(mine && (st.pv || st.error)), retry: () => setAgain((n) => n + 1) };
}

/** Press-and-drag, wheel and flick scrolling for the board's track (the track itself lets clicks through to its tiles). */
function useDragScroll(board, track) {
  useEffect(() => {
    const b = board.current, tr = track.current;
    if (!b || !tr) return undefined;
    let target = null, raf = 0, drag = null, moved = false;
    const scale = () => tr.getBoundingClientRect().width / tr.offsetWidth || 1;   // the stage is scaled (--cc-s)
    const glide = () => {
      const d = target - tr.scrollLeft;
      if (Math.abs(d) < 0.5) { tr.scrollLeft = target; target = null; raf = 0; return; }
      tr.scrollLeft += d * 0.2; raf = requestAnimationFrame(glide);
    };
    const to = (x) => { target = Math.max(0, Math.min(tr.scrollWidth - tr.clientWidth, x)); if (!raf) raf = requestAnimationFrame(glide); };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; target = null; };
    const wheel = (e) => {
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? tr.clientWidth : 1;   // lines / pages on some mice
      const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
      if (!d) return;
      e.preventDefault();
      to((target ?? tr.scrollLeft) + d * 1.4);
    };
    const down = (e) => {
      if (e.button !== 0) return;
      stop(); moved = false;
      drag = { id: e.pointerId, x: e.clientX, left: tr.scrollLeft, lastX: e.clientX, t: performance.now(), v: 0 };
    };
    const move = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const s = scale(), dx = (e.clientX - drag.x) / s;
      if (!moved && Math.abs(dx) > 6) {
        moved = true; b.classList.add('is-dragging');
        try { b.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      }
      if (!moved) return;
      tr.scrollLeft = drag.left - dx;
      const now = performance.now();
      drag.v = 0.6 * drag.v + 0.4 * ((e.clientX - drag.lastX) / s / Math.max(1, now - drag.t));
      drag.lastX = e.clientX; drag.t = now;
    };
    const up = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (moved) { b.classList.remove('is-dragging'); if (performance.now() - drag.t < 80) to(tr.scrollLeft - drag.v * 260); }   // a flick glides on
      drag = null;
    };
    const click = (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } };   // a drag is not a pick
    b.addEventListener('wheel', wheel, { passive: false });
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointermove', move);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('click', click, true);
    return () => {
      stop();
      b.removeEventListener('wheel', wheel); b.removeEventListener('pointerdown', down); b.removeEventListener('pointermove', move);
      b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); b.removeEventListener('click', click, true);
    };
  }, []);
}

// ---- the page ----------------------------------------------------------------------------------------------------
const GUIDE_KEY = 'sp.crisis.guide', MODE_KEY = 'sp.crisis.mode';
import { readBest, subscribeBest } from '/js/crisisRecords.js';

// the season's styles (css/crisis-s1.css: the 开局种子 / 作业码 parts)
(function styles() {
  if (typeof document === 'undefined' || document.querySelector('[data-crisis-s1-css]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = '/css/crisis-s1.css'; l.dataset.crisisS1Css = '';
  document.head.appendChild(l);
})();
const glyphOf = (tag) => html`<${T.Glyph} tag=${tag} />`;
const savedMode = () => { try { return localStorage.getItem(MODE_KEY); } catch { return null; } };
// 开局种子 (js/crisisSeed.js): always a concrete seed — drawn here when the page opens without one, typed in or copied
// with a 作业 — so the page can tell which routes have targets. Kept for the tab's session, so 重新挑战 and the way back
// keep it.
const SEED_KEY = 'sp.crisis.seed.v1';
const savedSeed = () => { try { const v = JSON.parse(sessionStorage.getItem(SEED_KEY) || 'null'); return v && isSeed(v.seed) ? v : null; } catch { return null; } };
/** result: a finished run (crisisMusic.js) — the page opens on its 行动结束 sequence, with its tags still picked.
 *  homework: a leaderboard row's 作业 (ui/crisisLeaderboard.js) — its 指标, seed and map bans replace the page's. */
export function CrisisSelect({ skin = 'rekindle', onClose, onStart, result = null, onResultConsumed, homework = null, onHomeworkConsumed }) {
  const arc = skin === 'arclight';   // 弧光作战's frame (2026-11-05); 'rekindle' = the original 重燃测试作战 page
  T = arc ? ARC_TAGS : RN1;          // …and its season's tags (弧光作战: its own table, 2026-11-05)
  const rules = arc ? ARC_TAGS.rules : undefined;
  const [mode, setMode] = useState(() => (MODES[result?.mode] ? result.mode : MODES[savedMode()] ? savedMode() : 'solo'));
  const maps=useCrisisMapBans(mode);
  const [seedState, setSeedState] = useState(() => savedSeed() || { seed: randomSeed() });   // { seed, from?, mode?, tags? (the 作业 it came with) }
  const seed = seedState.seed;
  const pickSeed = (n, hw = null) => {
    const v = { seed: isSeed(n) ? n : randomSeed(), ...(isSeed(n) && hw?.from ? { from: hw.from, mode: hw.mode, tags: hw.tags.slice().sort() } : {}) };
    setSeedState(v);
    try { sessionStorage.setItem(SEED_KEY, JSON.stringify(v)); } catch { /* private mode */ }
  };
  useEffect(() => { try { sessionStorage.setItem(SEED_KEY, JSON.stringify(seedState)); } catch { /* private mode */ } }, []);
  const tagOf = (id) => T.tagIn(mode, id);
  const [order, setOrder] = useState(() => (result?.order || []).filter((id) => T.tagIn(MODES[result?.mode] ? result.mode : 'solo', id)));   // picked tag ids, in pick order
  // 弧光作战: a fixed map (no BAN); the seed draws the enemy order only, 晋升 (XH1) swaps 弧光锋卫 for 弧光锋卫长 in it
  const preview = useSeedPreview(mode, seed, arc ? [] : maps.bans, arc || maps.ready, arc ? (order.some((id) => id.startsWith('XH1-')) ? ['XH1-1'] : []) : null);
  const pv = preview.pv;
  const [latest, setLatest] = useState(null);         // the last picked / swapped tag (▼ and 取消选择)
  const [hover, setHover] = useState(null);
  const [sortBy, setSortBy] = useState('order');      // order | level
  const [desc, setDesc] = useState(true);
  const [menu, setMenu] = useState(false);
  const [modal, setModal] = useState(null);           // first | intel | enemies | clear
  const track = useRef(null), board = useRef(null);
  const [best, setBest] = useState(() => readBest(mode, rules));
  useEffect(() => {
    const update = () => setBest(readBest(mode, rules));
    update();
    return subscribeBest(update);
  }, [mode]);
  const [run, setRun] = useState(null);            // { best, seconds } while the 行动开始 sequence / settlement is up
  const [scroll, setScroll] = useState(0);
  const [guide, setGuide] = useState(() => { try { return localStorage.getItem(GUIDE_KEY) ? -1 : 0; } catch { return 0; } });
  useDragScroll(board, track);
  const layout = boardFor(mode);
  const picked = (id) => order.includes(id);
  const clashWith = (tag) => order.find((id) => T.conflicts(tagOf(id), tag));
  const groupSum = (g) => order.reduce((n, id) => n + (tagOf(id)?.g === g ? tagOf(id).lv : 0), 0);
  const total = order.reduce((n, id) => n + (tagOf(id)?.lv || 0), 0);
  const nameOf = (id) => tagOf(id)?.name || id;
  /** The picks whose scheme (`needs`) the others still hold — a scheme swapped out takes its own routes along. */
  const prune = (ids) => {
    for (let cur = ids; ;) {
      const next = cur.filter((id) => tagOf(id) && !T.needsOf(tagOf(id), cur));
      if (next.length === cur.length) return cur;
      cur = next;
    }
  };
  const setPicks = (next) => {
    const kept = prune(next);
    const lost = next.filter((id) => !kept.includes(id));
    if (lost.length) toast(`已一并移除 ${lost.map(nameOf).join('、')}：需要的领袖方案不在了`, 'info');
    setOrder(kept);
    if (latest && !kept.includes(latest)) setLatest(null);
  };
  // a new seed / map bans / mode: the picks whose targets that match lacks drop
  useEffect(() => {
    if (!pv) return;
    const lost = order.filter((id) => tagOf(id) && !T.targetsOf(tagOf(id), pv).has);
    if (!lost.length) return;
    const kept = prune(order.filter((id) => !lost.includes(id)));
    toast(`本局种子与地图下没有目标，已移除 ${order.filter((id) => !kept.includes(id)).map(nameOf).join('、')}`, 'info');
    setOrder(kept);
    if (latest && !kept.includes(latest)) setLatest(null);
  }, [pv]);

  const toggle = (tag) => {
    if (guide >= 0 && guide !== 1) return;
    if (picked(tag.id)) { setPicks(order.filter((x) => x !== tag.id)); setLatest(null); return; }
    const rest = order.filter((x) => !T.conflicts(tagOf(x), tag));
    const needs = T.needsOf(tag, rest);
    if (needs) { toast(`「${tag.name}」需要先选择 ${needs.join('、')} 中的一条`, 'warn'); return; }
    if (pv && !T.targetsOf(tag, pv).has) { toast(`本局种子与地图下没有「${tag.name}」的目标：换一个开局种子或调整 BAN 地图后再试`, 'warn'); return; }
    setPicks([...rest, tag.id]);
    setLatest(tag.id);
    if (guide === 1) setGuide(2);
  };
  // 单人 ↔ 四人: the picks the other mode offers stay (at that mode's risk), the rest drop
  const switchMode = (m) => {
    if (m === mode) return;
    const keep = order.filter((id) => T.tagIn(m, id)).filter((id, _, all) => !T.needsOf(T.tagIn(m, id), all));
    if (keep.length < order.length) toast(`已移除 ${order.length - keep.length} 条${MODES[m]}模式不可选的指标`, 'info');
    setMode(m); setOrder(keep); setLatest(null); setBest(readBest(m, rules));
    try { localStorage.setItem(MODE_KEY, m); } catch { /* private mode */ }
    track.current?.scrollTo({ left: 0 });
  };
  const list = useMemo(() => {
    const rows = order.map((id, i) => ({ tag: tagOf(id), i })).filter((r) => r.tag);
    rows.sort((a, b) => (sortBy === 'level' ? a.tag.lv - b.tag.lv || a.i - b.i : a.i - b.i) * (desc ? -1 : 1));
    return rows;
  }, [order, sortBy, desc, mode]);
  const endGuide = () => { setGuide(-1); try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* private mode */ } };
  const share = () => setModal('share');
  // a share code (CrisisShare) or a 作业 (homework, from the leaderboard): what it holds of seed and map bans comes too
  const applyShare = (c, hw = null) => {
    if ((c.season === 'arc') !== arc) { toast(arc ? '这是重燃测试作战的指标组合，请到「重燃测试作战」页面导入' : '这是弧光作战的指标组合，请到「弧光作战」页面导入', 'warn'); return; }
    setMode(c.mode); setOrder(prune(c.tags.filter((id) => T.tagIn(c.mode, id)))); setLatest(null); setBest(readBest(c.mode, rules)); setRun(null); setModal(null); endGuide();
    try { localStorage.setItem(MODE_KEY, c.mode); } catch {}
    if ('seed' in c) pickSeed(c.seed, hw);
    if (Array.isArray(c.bans) && !arc) maps.changeFor(c.mode, c.bans);
    track.current?.scrollTo({ left: 0 });
    const more = `${isSeed(c.seed) ? `，种子 ${seedCode(c.seed)}` : ''}${c.bans?.length ? `，BAN 地图 ${c.bans.length} 张` : ''}`;
    toast(hw ? `已抄 ${hw.from} 的作业：${MODES[c.mode]} ${c.tags.length} 条指标，指标总计 ${c.total}${more}`
      : `已导入${MODES[c.mode]}指标组合，共 ${c.tags.length} 条，指标总计 ${c.total}${more}`, 'info');
  };
  useEffect(() => {
    if (!homework) return;
    applyShare(homework, homework);
    onHomeworkConsumed?.();
  }, [homework]);
  // 来自 X 的作业 while the picks are still that 作业's
  const hwFrom = seedState?.from && seedState.mode === mode && JSON.stringify(order.slice().sort()) === JSON.stringify(seedState.tags) ? seedState.from : null;
  // 行动开始: a 卫戍协议 run with this 合约 (crisisEvent.js); its end brings the page back with `result`
  const start = () => {
    if (!order.length) { toast('请先选择指标', 'warn'); return; }
    if(!arc&&!maps.ready){toast('地图列表尚未载入，请稍后重试','warn');return;}
    if (preview.loading) { toast('正在读取本局开局信息，请稍候', 'info'); return; }
    onStart?.({ order, total, mode, stageBans: arc ? [] : maps.bans.slice(), seed, ...(arc ? { season: 'arc' } : {}) });
  };
  // the settlement's 复制作业码: the run's contract, the seed it ran on and its map bans
  const shareRun = async (r) => {
    let code;
    try { code = exportSelection(r.mode, r.tags, { seed: r.seed, bans: arc ? [] : r.bans, season: arc ? 'arc' : null }); } catch (e) { toast(e.message, 'warn'); return; }
    try { await navigator.clipboard.writeText(code); toast('作业码已复制，发给其他博士即可在「导入与分享」中套用', 'info'); }
    catch { toast('无法写入剪贴板，请在「导入与分享」中手动复制', 'warn'); }
  };
  useEffect(() => {
    if (!result) return;
    const seconds = (result.durationMs ?? (Date.now() - (result.matchAt || result.startedAt))) / 1000;
    const won = result.verified === true && result.victory === true;
    setBest(readBest(mode, rules));
    let actual;
    try { actual = selection(result.mode, result.order, arc ? 'arc' : null); } catch { onResultConsumed?.(); return; }
    if (actual.total !== result.total) { onResultConsumed?.(); return; }
    setMode(actual.mode); setOrder(actual.tags); setLatest(null);
    setRun({ ...actual, test: result.test === true, best: result.bestBefore ?? readBest(actual.mode, rules), seconds, demoStatsId: result.demoStatsId, victory: won, lineup: result.lineup || [],
      seed: isSeed(result.seed) ? result.seed : null, bans: Array.isArray(result.bans) ? result.bans : [],
      // 弧光作战's settlement (ui/crisisArcResult.js): the run's players and the team's numbers
      players: Array.isArray(result.players) ? result.players : null, teamLp: result.teamLp ?? null, endedAt: result.endedAt || Date.now() });
    onResultConsumed?.();
  }, [result]);

  // 弧光作战: the frame is the game's map page (ui/[uc]crisisv2.ab states/map_state.prefab, video 36330800189 1:04–1:35)
  // from its own sprites (CC_ART): grey field, dark list column, the bottom menu with 清空 / 指标总计 / 开始行动 and the ▲ risk
  // badges. The 指标 tiles and the enemy cards stay this game's own.
  return html`<div class=${cx('cc-page cs-page', arc && 'is-arclight')}>
    ${arc ? html`<div class="ca-fill"></div>` : html`<div class="cc-bleed" style=${{ backgroundImage: `url(${CC_UI}sel-plate.jpg)` }}></div>`}
    <div class="cc-stage">
      ${arc ? html`<i class="cs-rpanel"></i>
      <img class="cs-bbar" src=${CC_ART + 'bottom-menu-bg.png'} alt="" />
      <button type="button" class="ca-back" onClick=${onClose} aria-label="返回" title="返回"><img src=${CC_ART + 'btn-backbutton.png'} alt="" /></button>
      <button type="button" class="ca-guide" onClick=${() => setGuide(0)} aria-label="指标说明" title="指标说明"><img src=${CC_ART + 'guide.png'} alt="" /></button>` : html`
      <img class="cc-plate" src=${CC_UI + 'sel-plate.jpg'} alt="" />
      <div class="cc-crumb">// 危机合约 重燃测试作战</div>
      <div class="cs-title"><i class="cs-title__block"></i>选择指标<span class="cs-title__deco"><i></i><i></i><i></i><i></i><b></b></span></div>
      <i class="cs-topline"></i>
      <${CloseBtn} onClick=${onClose} />`}

      <div class="cs-mode" role="radiogroup" aria-label="合约模式">
        ${Object.entries(MODES).map(([k, n]) => html`<button type="button" key=${k} role="radio" aria-checked=${mode === k ? 'true' : 'false'}
          class=${mode === k ? 'is-on' : ''} onClick=${() => switchMode(k)}>${n}</button>`)}
      </div>
      <button type="button" class="cs-pill cs-pill--share" onClick=${share}><span>导入与分享</span><img src=${CC_UI + 'icon-share.png'} alt="" /></button>
      <i class="cs-vsep"></i>
      <div class=${cx('cs-sort', menu && 'is-open')}>
        <button type="button" class="cs-sort__pick" onClick=${() => setMenu(!menu)}><span>${sortBy === 'order' ? '选入顺序' : '指标等级'}</span><i class="cs-caret"></i></button>
        <button type="button" class="cs-sort__dir" onClick=${() => setDesc(!desc)}><span>${desc ? '降序' : '升序'}</span><img class=${desc ? '' : 'is-up'} src=${CC_UI + 'icon-sort.png'} alt="" /></button>
        ${menu ? html`<div class="cs-menu">${[['order', '选入顺序'], ['level', '指标等级']].map(([k, n]) => html`<button type="button" class=${sortBy === k ? 'is-on' : ''} onClick=${() => { setSortBy(k); setMenu(false); }}>${n}${sortBy === k ? html`<i class="cs-tick"></i>` : null}</button>`)}</div>` : null}
      </div>

      <section class="cs-board" ref=${board}>
        ${[1, 2, 3].map((lv) => html`<div class="cs-row" style=${{ top: ROW_Y[lv - 1] + 'px', '--lc': LV_COLOR[lv - 1] }}>
          ${arc ? html`<div class="cs-row__label"><${ArcLv} lv=${lv} big=${true} /></div>`
            : html`<div class="cs-row__label"><b class="num">${lv}</b><${Star} /><span class="cs-row__tri">${Array.from({ length: lv }, () => html`<i></i>`)}</span></div>`}
          <div class="cs-row__band"></div>
        </div>`)}
        <i class="cs-board__sep"></i>
        <i class="cs-board__hit"></i>
        <div class="cs-track" ref=${track} onScroll=${(e) => setScroll(e.currentTarget.scrollLeft)}><div class="cs-track__in" style=${{ width: layout.width + 'px' }}>
        ${layout.groups.map((gr, i) => html`<div class="cs-ghead" key=${gr.g} style=${{ left: gr.x0 + 'px', width: gr.x1 - gr.x0 + 'px' }}>
          <b>${gr.g}</b><span>${T.GROUPS[gr.g]}</span>${groupSum(gr.g) ? html`<em class="num">${groupSum(gr.g)}</em>` : null}
        </div>${i ? html`<i class="cs-gsep" style=${{ left: gr.x0 - GGAP / 2 - 13 + 'px' }}></i>` : null}`)}
        ${layout.cols.flatMap((c) => c.rows.slice(0, -1).map((r, i) => (c.rows[i + 1] === r + 1 ? html`<i class="cs-link" style=${{ left: c.x + 33 + 'px', top: ROW_Y[r - 1] + 108 + 'px' }}><b></b><b></b></i>` : null)))}
        ${layout.cols.flatMap((c) => c.rows.map((lv, i) => {
          const tag = tagOf(`${c.route.id}-${i + 1}`);
          const on = picked(tag.id), clash = !on && clashWith(tag);
          const needs = on ? null : T.needsOf(tag, order.filter((x) => !T.conflicts(tagOf(x), tag)));
          const empty = !on && !!pv && !T.targetsOf(tag, pv).has;
          const showCancel = on && (hover === tag.id || (latest === tag.id && hover == null));
          return html`<button type="button" key=${tag.id} class=${cx('cs-tile', on && 'is-on', clash && 'is-clash', needs && 'is-needs', empty && 'is-empty', T.isMixed(tag) && 'is-mixed', latest === tag.id && on && 'is-latest')}
            style=${{ left: c.x + 'px', top: ROW_Y[lv - 1] + 14 + 'px' }}
            onClick=${() => toggle(tag)} onMouseEnter=${() => setHover(tag.id)} onMouseLeave=${() => setHover(null)}
            title=${`${tag.route.id} ${T.GROUPS[tag.g]}·${tag.name}（${tag.lv}级）${T.isMixed(tag) ? '【混合：有收益也有代价】' : ''}\n${T.effectText(tag, mode)}${whereOf(tag, pv) ? `\n${whereOf(tag, pv)}` : ''}`}>
            <img class="cs-tile__flag" src=${CC_UI + 'flag.png'} alt="" draggable=${false} />
            <${T.Glyph} tag=${tag} class="cs-tile__glyph" />
            <span class="cs-tile__id">${tag.route.id}</span>
            ${on ? html`<i class="cs-tile__check"></i>` : null}
            ${clash ? html`<span class="cs-tile__clash">冲突<i></i></span>` : null}
            ${!clash && empty ? html`<span class="cs-tile__note">本局<br />无目标</span>` : !clash && needs ? html`<span class="cs-tile__note">需<br />${needs.join('/')}</span>` : null}
            ${latest === tag.id && on ? html`<i class="cs-tile__mark"></i>` : null}
            ${showCancel ? html`<span class="cs-tile__cancel">取消选择</span>` : null}
          </button>`;
        }))}
        ${layout.cols.flatMap((c) => [1, 2, 3].filter((lv) => !c.rows.includes(lv)).map((lv) => html`<i class="cs-tile cs-tile--void" style=${{ left: c.x + 'px', top: ROW_Y[lv - 1] + 14 + 'px' }}></i>`))}
        </div></div>
        ${scroll > 4 ? html`<button type="button" class="cs-scroll cs-scroll--l" onClick=${() => track.current.scrollBy({ left: -4 * PITCH, behavior: 'smooth' })} aria-label="向左"></button>` : null}
        ${scroll < layout.width - VIEW_W - 4 ? html`<button type="button" class="cs-scroll cs-scroll--r" onClick=${() => track.current.scrollBy({ left: 4 * PITCH, behavior: 'smooth' })} aria-label="向右"></button>` : null}
      </section>

      <section class="cs-list">
        ${list.length ? list.map(({ tag }) => html`<div key=${tag.id} class="cs-item">
          ${arc ? html`<${ArcLv} lv=${tag.lv} />` : html`<${LvTag} lv=${tag.lv} latest=${tag.id === latest} />`}
          <${T.Glyph} tag=${tag} class="cs-item__glyph" />
          <i class="cs-item__sep"></i>
          <${ItemText} tag=${tag} mode=${mode} where=${whereOf(tag, pv)} />
          <img class="cs-item__flag" src=${CC_UI + 'flag.png'} alt="" />
          <button type="button" class="cs-item__del" onClick=${() => { setPicks(order.filter((x) => x !== tag.id)); if (latest === tag.id) setLatest(null); }} aria-label="移除"><i></i></button>
        </div>`) : html`<div class="cs-empty"><b>- 暂无指标 -</b><span>可在左侧选择指标</span></div>`}
      </section>
      ${arc ? html`<button type="button" class="cs-clear" disabled=${!order.length} onClick=${() => setModal('clear')} aria-label="清空选择" title="清空选择"><img src=${CC_ART + 'btn-clear.png'} alt="" /></button>
      <div class="cs-record" style=${{ backgroundImage: `url(${CC_ART}display-record-bg.png)` }}><b class="num">${best}</b><span>${MODES[mode]}最高纪录</span></div>` : html`
      ${order.length ? html`<button type="button" class="cs-clear" onClick=${() => setModal('clear')}><i></i>清空选择</button>` : null}

      <div class="cs-record"><${Star} big=${true} /><b class="num">${best}</b><span>${MODES[mode]}最高纪录</span></div>
      <i class="cs-bsep"></i>`}
      <button type="button" class=${cx('cs-seed', hwFrom && 'is-set', preview.error && 'is-error')} onClick=${() => (preview.error ? preview.retry() : setModal('seed'))}
        title=${preview.error ? `读取开局信息失败：${preview.error}（点击重试）` : arc ? '弧光作战：开局种子只决定每回合的出怪顺序和领袖；商店、机变、策略带来的奖励每局重新随机' : '同一种子 + 同一组指标 + 同样的 BAN 地图 = 同一张地图、同样的敌人和开局商店'}>
        <i></i><b>开局种子</b><span class="num">${seedCode(seed)}</span>
        <small>${hwFrom ? `来自 ${hwFrom} 的作业 · ` : ''}${preview.error ? '开局信息读取失败，点击重试' : pv ? (arc ? '只决定出怪顺序 · 点击查看' : `地图：${pv.stage || pv.stageId}`) : '正在读取开局信息…'}</small>
      </button>
      ${arc ? html`<button type="button" class="ca-mapview" onClick=${() => setModal('mapview')} title="查看本期固定地图">
        <img src=${CC_ART + 'map-focus.webp'} alt="" /><span><small>地图（固定）</small><b>${pv?.stage || '危机合约 滞空焦点'}</b></span></button>` : null}
      ${arc ? null : html`<button type="button" class=${'cs-map-ban'+(maps.bans.length?' has-bans':'')} disabled=${!maps.ready} onClick=${()=>setModal('maps')} title=${maps.ready?maps.bans.length?maps.options.filter(m=>maps.bans.includes(m.id)).map(m=>m.name).join('、'):'选择本局不出现的地图':'地图列表载入中'}><span>⊘</span><b>BAN 地图</b><small>${maps.ready?`${maps.bans.length} / ${maps.options.length-1}`:'载入中…'}</small></button>`}
      ${arc ? html`<div class="cs-score">
        <img class="cs-score__bg" src=${CC_ART + 'btn-score.png'} alt="" />
        <img class="cs-score__tone" src=${CC_ART + 'score-bg-halftone.png'} alt="" />
        <span class="cs-score__diagram"><img src=${CC_ART + 'diagram-bkg.png'} alt="" /><img src=${CC_ART + 'diagram-outline.png'} alt="" /></span>
        <b class="num">${order.length ? total : '--'}</b><small>指标总计</small>
      </div>
      <button type="button" class=${cx('cs-go', !order.length && 'is-idle')} onClick=${start}><img src=${CC_ART + 'btn-start-battle-hard.png'} alt="" /><span>开始行动</span></button>` : html`
      <div class="cs-score"><b class="num">${order.length ? total : '--'}</b><${Star} /></div>
      <button type="button" class=${cx('cs-go', !order.length && 'is-idle')} onClick=${start}><img src=${CC_UI + 'emblem-go.png'} alt="" /><span>行动开始</span><em>${'- > > >'}</em></button>
      <i class="cs-bottomline"></i>`}
      ${guide >= 0 ? html`<${Guide} step=${guide} onNext=${() => (guide >= STEPS.length - 1 ? endGuide() : setGuide(guide + 1))} onSkip=${endGuide} picked=${order.length > 0} />` : null}
    </div>
    ${menu ? html`<div class="cs-menu-catch" onClick=${() => setMenu(false)}></div>` : null}
    ${modal === 'mapview' ? html`<${MapPreview} name=${pv?.stage || '危机合约 滞空焦点'} onClose=${() => setModal(null)} />` : null}
    ${modal === 'maps' ? html`<${CrisisMapBanDialog} mode=${mode} options=${maps.options} bans=${maps.bans} onChange=${maps.change} onClose=${()=>setModal(null)}/>` : null}
    ${modal === 'share' ? html`<${CrisisShare} mode=${mode} tags=${order} seed=${seed} bans=${arc ? [] : maps.bans} season=${arc ? 'arc' : null} onApply=${applyShare} onClose=${() => setModal(null)} />` : null}
    ${modal === 'seed' ? html`<${SeedDialog} seed=${seed} pv=${arc ? pv : null} onApply=${(n) => { pickSeed(n); setModal(null); }} onClose=${() => setModal(null)} />` : null}
    ${modal === 'intel' ? html`<${Intel} tags=${order.map(tagOf)} mode=${mode} onClose=${() => setModal(null)} onEnemies=${() => setModal('enemies')} />` : null}
    ${modal === 'enemies' ? html`<${Enemies} onBack=${() => setModal('intel')} />` : null}
    ${run && arc ? html`<${CrisisArcResult} run=${{ ...run, tags: run.tags.map((id) => T.tagIn(run.mode, id)).filter(Boolean) }} routes=${T.ROUTES} glyph=${glyphOf}
      onShare=${run.victory ? () => shareRun(run) : null} onRetry=${() => { setRun(null); start(); }} onDone=${() => setRun(null)} />` : null}
    ${run && !arc ? html`<${CrisisResult} test=${run.test} mode=${run.mode} tags=${run.tags.map(id => T.tagIn(run.mode, id))} total=${run.total} best=${run.best} seconds=${run.seconds} glyph=${glyphOf}
      statsId=${run.demoStatsId} victory=${run.victory} lineup=${run.lineup} seed=${run.seed} onShare=${run.victory ? () => shareRun(run) : null} onRetry=${() => { setRun(null); start(); }} onDone=${() => setRun(null)} />` : null}
    ${modal === 'clear' ? html`<${ConfirmClear} onClose=${() => setModal(null)} onOk=${() => { setOrder([]); setLatest(null); setModal(null); }} />` : null}
  </div>`;
}

/** 弧光作战: the season's one map (滞空焦点), large, with how its gravity buttons read. */
function MapPreview({ name, onClose }) {
  return html`<${StageModal} onClose=${onClose} cls="ca-mapview-modal">
    <section class="ca-mapview-panel" role="dialog" aria-modal="true" aria-label="地图预览">
      <header><div><small>CRISIS CONTRACT · MAP</small><h2>${name}</h2></div><${CloseBtn} onClick=${onClose} /></header>
      <img src=${CC_ART + 'map-focus.webp'} alt=${name} />
      <p>本期所有作战都在这张地图进行。踩下<b class="is-left">橙色「‹‹」按钮</b>，这一半场的重力转向左；踩下<b class="is-right">青色「››」按钮</b>转向右。
        敌人顺着重力走会变快、逆着走会变慢，干员朝向顺着重力攻击更快。作战中左上角「本局词条」下方会实时显示两个半场的重力方向。</p>
    </section>
  <//>`;
}

// ---- first-visit guide -------------------------------------------------------------------------------------------
const STEPS = [
  { text: html`在危机合约中，可自由选择指标组合，进行战斗挑战。`, banner: true },
  { box: [113, 148, 93, 115], text: html`点击一个初始状态的<em>指标</em>即可<em>选中</em>该指标。`, tip: [210, 165, 333, 60], hand: [168, 205], wait: true },
  { box: [936, 87, 332, 124], text: html`已经选择的<em>指标</em>将展示在此处，同时可以查看具体的<em>指标效果</em>。`, tip: [618, 105, 312, 70], cont: [660, 190] },
  { box: [20, 108, 930, 472], text: html`指标按<em>风险</em>分为1—3级，不冲突的指标可以<em>叠加</em>选择。<br />同一指标的不同等级、领袖登场方案之间存在<em>冲突</em>；部分指标<em>需要</em>先选对应的领袖方案，或本局种子里有其目标。`, tip: [333, 62, 307, 90], cont: [390, 163] },
  { box: [936, 624, 326, 73], text: html`选择指标后，点击此处即可开始挑战。`, tip: [630, 558, 310, 62], cont: [720, 625] },
];
function Guide({ step, onNext, onSkip, picked }) {
  const s = STEPS[step];
  // step 2 waits for the pick itself (the page advances it); if a tag is already picked, it is passed
  useEffect(() => { if (s.wait && picked) onNext(); }, [step]);
  const px = (v) => v + 'px';
  return html`<div class=${cx('cs-guide', s.banner && 'is-banner', s.wait && 'is-wait')} onClick=${s.wait ? null : onNext}>
    ${s.banner ? html`<div class="cs-guide__banner">${s.text}</div><div class="cs-guide__cont" style=${{ left: '540px', top: '112px' }}>点击任意处继续</div>` : html`
      <i class="cs-guide__box" style=${{ left: px(s.box[0]), top: px(s.box[1]), width: px(s.box[2]), height: px(s.box[3]) }}></i>
      <div class=${cx('cs-guide__tip', s.wait && 'has-arrow')} style=${{ left: px(s.tip[0]), top: px(s.tip[1]), width: px(s.tip[2]), minHeight: px(s.tip[3]) }}><p>${s.text}</p></div>
      ${s.hand ? html`<i class="cs-guide__hand" style=${{ left: px(s.hand[0]), top: px(s.hand[1]) }}></i>` : null}
      ${s.cont ? html`<div class="cs-guide__cont" style=${{ left: px(s.cont[0]), top: px(s.cont[1]) }}>点击任意处继续</div>` : null}`}
    <button type="button" class="cs-guide__skip" onClick=${(e) => { e.stopPropagation(); onSkip(); }}>跳过引导</button>
  </div>`;
}

// ---- dialogs -----------------------------------------------------------------------------------------------------
function FirstClear({ onClose }) {
  return html`<${StageModal} onClose=${onClose} cls="cs-first">
    <div class="cs-first__panel">
      <header><span class="cs-first__wm">首通奖励</span><b>指标首通奖励</b><i class="cs-first__dots"></i><${CloseBtn} onClick=${onClose} light=${true} /></header>
      <div class="cs-first__body">
        <div class="cs-first__flag"><img src=${CC_UI + 'flag.png'} alt="" />该标记表示当前指标的首次通关奖励还未获得</div>
        <p>每条指标首次通关后，可获得与其等级相应的晶化硬币奖励</p>
        <div class="cs-first__table">
          ${[[1, 15], [2, 30], [3, 45]].map(([lv, n]) => html`<div class=${`cs-first__col c${lv}`}><b><span class="num">${lv}</span><${Star} /></b><span><span class="num">${n}</span><img src=${CC_UI + 'coin.png'} alt="" /></span></div>`)}
        </div>
        <p class="cs-first__note">※ 同类效果的指标中，当首次通关该效果的高等级指标时，会同步获得该效果的低等级指标奖励</p>
      </div>
    </div>
  <//>`;
}

function Intel({ tags, mode, onClose, onEnemies }) {
  const [desc, setDesc] = useState(true);
  const rows = tags.filter(Boolean).sort((a, b) => (a.lv - b.lv) * (desc ? -1 : 1));
  const total = rows.reduce((n, t) => n + t.lv, 0);
  return html`<${StageModal} onClose=${onClose} cls="cs-sheet">
    <div class="cs-sheet__panel">
      <header>// 综合情报<${CloseBtn} onClick=${onClose} dark=${true} /></header>
      <div class="cs-intel__info">
        <h4>关卡信息</h4>
        <p>- 行动包含4个波次的连续战斗，击败所有波次的敌人后行动成功。<br />- 波次间会掉落治愈团块，触碰后可为全队干员回复生命值。<br />- 波次间有休整时间，此时不会视为脱离战斗。<br />- 行动存在倒计时，倒计时结束或全队干员生命值归零均会导致行动中断。<br />- 禁止使用战术物品和消耗品。</p>
        <h4>敌人信息</h4>
        <p>- 敌人由各路领袖及其护卫、特训精英构成。<br />- 部分敌人会对干员施加异常状态，叠加到一定程度时，干员会陷入晕眩。</p>
      </div>
      <button type="button" class="cs-intel__enemies" onClick=${onEnemies}><img src=${CC_UI + 'icon-enemies.png'} alt="" /><span>敌人详情</span></button>
      <i class="cs-sheet__vsep"></i>
      <div class="cs-intel__sum"><span>当前指标总计</span><b><span class="num">${total}</span><${Star} /></b></div>
      <div class="cs-intel__list">
        ${rows.map((tag) => html`<div key=${tag.id} class="cs-item cs-item--sheet">
          <${LvTag} lv=${tag.lv} />
          <${T.Glyph} tag=${tag} class="cs-item__glyph" />
          <i class="cs-item__sep"></i>
          <${ItemText} tag=${tag} mode=${mode} />
          <img class="cs-item__flag" src=${CC_UI + 'flag.png'} alt="" />
        </div>`)}
      </div>
      <div class="cs-intel__sort"><span>指标等级</span><i class="cs-caret"></i><i class="cs-intel__bar"></i><button type="button" onClick=${() => setDesc(!desc)}>${desc ? '降序' : '升序'}<img class=${desc ? '' : 'is-up'} src=${CC_UI + 'icon-sort.png'} alt="" /></button></div>
      <i class="cs-sheet__hatch"></i>
    </div>
  <//>`;
}

/** 协议空间: the card slots of the reference, holding this game's leaders (bosses.json) and three 特训 elites. */
function Enemies({ onBack }) {
  const ready = useData('bosses', 'enemies', 'factions', 'assets');
  const m = data.get('assets');
  const list = useMemo(() => {
    if (!ready) return [];
    // 弧光作战: its own two leaders (第14回合 多萝西 / 第15回合 “唤醒”) instead of the usual pool
    const arcLeaders = T.season === 'arc' ? ['boss_arc1', 'boss_arc2'].map((id) => data.lookup('bosses', id)).filter(Boolean) : [];
    const bosses = (arcLeaders.length ? arcLeaders : (data.list('bosses') || []).filter((b) => b && !b.hidden && !/^boss_arc/.test(b.bossId)).sort((a, b) => (a.sortId ?? 99) - (b.sortId ?? 99)))
      .map((b) => ({ key: b.enemyKey, name: b.name, rank: b.hidden ? '第15回合领袖' : arcLeaders.length ? '第14回合领袖' : '领袖' }));
    const special = Object.values(data.get('factions')?.types || {}).find((f) => f?.type === 'SPECIAL');
    const elites = (special?.pool || []).map((k) => data.lookup('enemies', k)).filter((e) => e && e.rank === 'ELITE' && enemyIconUrl(m, e.key))
      .filter((e, i, a) => a.findIndex((x) => x.name === e.name) === i).slice(0, 10 - bosses.length).map((e) => ({ key: e.key, name: e.name, rank: '精英' }));
    return [...bosses, ...elites].slice(0, 10);
  }, [ready]);
  const [pick, setPick] = useState(0);
  const cur = list[pick];
  const e = cur ? data.lookup('enemies', cur.key) : null;
  const plain = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '');
  const abilities = (e?.abilities || []).map((a) => plain(a.text)).filter(Boolean).slice(0, 4);
  return html`<${StageModal} onClose=${onBack} cls="cs-sheet">
    <div class="cs-sheet__panel">
      <header>// 协议空间<button type="button" class="cs-back" onClick=${onBack}><i></i>返回</button></header>
      <h5 class="cs-en__h cs-en__h--list">敌方一览</h5>
      <div class="cs-en__grid">
        ${list.map((x, i) => html`<button type="button" key=${x.key} class=${cx('cs-en__card', i === pick && 'is-on')} onClick=${() => setPick(i)} title=${x.name}>
          <i class="cs-en__topo"></i><span class="cs-en__ticks">▪ ▪ ▪</span>
          <img src=${enemyIconUrl(m, x.key)} alt="" />
          <span class="cs-en__rank">${x.rank}</span>
        </button>`)}
        ${Array.from({ length: Math.max(0, 10 - list.length) }, () => html`<i class="cs-en__card is-slot"></i>`)}
      </div>
      <h5 class="cs-en__h cs-en__h--info">敌方情报</h5>
      ${cur ? html`<div class="cs-en__head" key=${cur.key}>
        <span class="cs-en__band"><i>ET.F</i></span>
        <img class="cs-en__art" src=${enemyIconUrl(m, cur.key)} alt="" />
        <b class="cs-en__name">${cur.name}</b><span class="cs-en__lv">${cur.rank} <i>No.</i></span><b class="cs-en__no num">${e?.handbookIndex || '--'}</b>
      </div>
      <div class="cs-en__body">
        <span class="cs-en__label">描述</span>
        <p>${plain(e?.desc) || '暂无资料。'}</p>
        <span class="cs-en__label">能力</span>
        ${abilities.length ? abilities.map((a) => html`<p class="cs-en__ab"><i></i>${a}</p>`) : html`<p class="cs-en__ab"><i></i>该敌人无特殊能力。</p>`}
      </div>` : html`<div class="cs-en__body"><p>正在读取敌方资料…</p></div>`}
      <i class="cs-sheet__hatch"></i>
    </div>
  <//>`;
}

function ConfirmClear({ onClose, onOk }) {
  return html`<${StageModal} onClose=${onClose} cls="cs-confirm">
    <div class="cs-confirm__band">
      <i class="cs-confirm__wm"></i>
      <b>即将清空全部选择，是否继续?</b>
      <span class="cs-confirm__warn">将会重置所有已选中的指标</span>
      <div class="cs-confirm__btns">
        <button type="button" class="cs-cbtn cs-cbtn--no" onClick=${onClose}><i class="cs-cbtn__line"></i>取消<i class="cs-cbtn__icon">✕</i></button>
        <button type="button" class="cs-cbtn cs-cbtn--ok" onClick=${onOk}><i class="cs-cbtn__line"></i>确认<i class="cs-cbtn__icon"></i></button>
      </div>
    </div>
  <//>`;
}

// S1 的领袖固定 (server: lobby / waves for contract rooms) — named from bosses.json
const S1_LEADERS = { main: ['boss_7', '“萨米的意志”'], second: ['boss_2', '假想敌：铳'], hidden: ['boss_9', '假想敌：铳'] };
const leaderName = ([id, name]) => data.lookup('bosses', id)?.name || name;
function SeedDialog({ seed, onApply, onClose, pv = null }) {
  useData('bosses', 'assets');
  const [text, setText] = useState(seedCode(seed));
  const parsed = parseSeedCode(text);
  const ok = !!parsed.seed;
  const apply = () => { if (ok) onApply(parsed.seed); };
  return html`<${StageModal} onClose=${onClose} cls="cs-seed-modal">
    <section class="cs-seed-panel" role="dialog" aria-modal="true" aria-label="开局种子">
      <header><div><small>CRISIS CONTRACT · SEED</small><h2>开局种子</h2></div><${CloseBtn} onClick=${onClose} /></header>
      ${T.season === 'arc' ? html`<p>弧光作战的开局种子<b>只决定出怪顺序</b>：每回合来哪一组弧光敌人、穿插哪些卫戍协议敌人。两名领袖固定：第14回合 多萝西，第15回合 “唤醒”（打赢第14回合必定进入）。地图固定为「危机合约 滞空焦点」；商店刷出的干员、机变、策略候选、禁用盟约和策略带来的随机奖励每局重新随机，不受种子影响。</p>
      ${pv && Array.isArray(pv.picks) ? html`<ol class="cs-seed-order">${pv.picks.map((x, r) => (x ? html`<li key=${r}><em>${r === 14 ? '终局护卫' : r === 15 ? '隐藏护卫' : `第${r}回合`}</em><img src=${enemyIconUrl(data.get('assets'), x.key)} alt="" /><b>${x.name}</b><small>${pv.names?.[x.key] || x.key}</small>${x.mix ? html`<small class="cs-seed-mix">穿插 ${[x.mix.normal, x.mix.elite].filter(Boolean).map((k) => pv.names?.[k] || k).join('、')}</small>` : null}</li>` : null))}</ol>
      <div class="cs-seed-rule">领袖（固定）：第14回合 ${data.lookup('bosses', pv.leader)?.name || pv.leader}；第15回合 ${data.lookup('bosses', pv.hidden)?.name || pv.hidden}</div>` : html`<div class="cs-seed-rule">正在读取本种子的出怪顺序…</div>`}`
      : html`<p>怪物指标可直接选择：对应回合会替换部分随机怪物，保持原波次总数；地图指标仍须匹配地图。地图、基础波次和商店由开局种子决定。同一种子 + 同一组指标 + 同样的 BAN 地图，开局完全一样；之后的商店会随各自的操作而不同。</p>
      <div class="cs-seed-rule">重燃作战领袖固定：${leaderName(S1_LEADERS.main)}；双领袖时第二位为 ${leaderName(S1_LEADERS.second)}；隐藏领袖固定为 ${leaderName(S1_LEADERS.hidden)}（隐藏）。</div>`}
      <div class="cs-seed-input">
        <input type="text" value=${text} maxLength=${12} placeholder="XXXX-XXXX" spellcheck=${false} autocomplete="off" aria-label="种子码"
          onInput=${(e) => setText(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter') apply(); }} />
        <button type="button" onClick=${() => setText(seedCode(randomSeed()))}>随机换一个</button>
      </div>
      <div class=${cx('cs-seed-msg', parsed.seed && 'is-ok')} role="status">${text ? parsed.seed ? `种子有效 · ${seedCode(parsed.seed)}` : parsed.error : '输入其他博士分享的 8 位种子码即可打同一局；不区分大小写，可以不输入中间的横线'}</div>
      <footer><button type="button" onClick=${onClose}>取消</button><button type="button" class="is-primary" disabled=${!ok} onClick=${apply}>确定</button></footer>
    </section>
  <//>`;
}
