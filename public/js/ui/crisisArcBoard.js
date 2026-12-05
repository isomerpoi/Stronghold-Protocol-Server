// 弧光作战 · 主页右栏的全服前 20 与「作战回顾」(the owner, 2026-11-06).
//   ArcBoard   the leaderboard service's arc1 board (`?season=arc1&limit=20`): 单人 / 四人, a row opens its 指标 and 抄作业.
//              Until the service keeps that season it answers 400 (榜单赛季无效): the board then says it opens with the season.
//   ArcReview  the game's achievement history page (crisis_v2_achievement_history_state, reference video 1:41) for this
//              account on this device (js/crisisRecords.js readArcReview): runs and wins, how often each 盟约 went into a
//              run (阵营盟约 first), the tags it has cleared and their six ways, 历史最高.
import { html } from '/js/ui/components.js';
import { useEffect, useMemo, useState } from '/vendor/hooks.module.js';
import { toast } from '/js/ui/toasts.js';
import { data, useData } from '/js/data.js';
import { store } from '/js/store.js';
import { useAccount, AccountNickname } from '/js/ui/accounts.js';
import { CrisisNameBadge } from '/js/ui/crisisNameBadge.js';
import { bondIconUrl } from '/js/ui/assetUrls.js';
import { CC_ART, StageModal, CloseBtn } from '/js/ui/crisisShared.js';
import { isSeed, seedCode } from '/js/crisisSeed.js';
import { exportSelection } from '/js/crisisSelection.js';
import { readBest, subscribeBest, readArcReview, subscribeArcReview } from '/js/crisisRecords.js';
import { ARC_TAGS } from '/js/ui/crisisArcTags.js';
import { Hex, dimsOf } from '/js/ui/crisisArcResult.js';

const cx = (...p) => p.filter(Boolean).join(' ');
const S = (f) => `${CC_ART}settle/${f}.png`;
const LV = `url(${CC_ART}rune-detail-item-point-dec.png)`;
const MODES = [['solo', '单人'], ['quad', '四人']];
const clock = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** A row's 作业: its tags re-checked against this season's table, with its seed. */
function homeworkOf(row, mode) {
  if (!Array.isArray(row?.tags) || !row.tags.length) return null;
  const tags = row.tags.map((id) => ARC_TAGS.tagIn(mode, id)).filter(Boolean);
  const total = tags.reduce((n, t) => n + t.lv, 0);
  if (tags.length !== row.tags.length || total !== row.score) return null;
  return { season: 'arc', mode, tags: tags.map((t) => t.id), total, seed: isSeed(row.seed) ? row.seed : null, bans: [], from: row.name };
}
async function copyCode(hw) {
  let code;
  try { code = exportSelection(hw.mode, hw.tags, { seed: hw.seed, bans: [], season: 'arc' }); } catch (e) { toast(e.message, 'warn'); return; }
  try { await navigator.clipboard.writeText(code); toast('作业码已复制，可在「选择指标 · 导入与分享」中粘贴', 'info'); }
  catch { toast('无法写入剪贴板，请在「导入与分享」中手动复制', 'warn'); }
}

/** The arc1 board of a mode, polled every 30 s while shown. */
function useArcBoard(mode, refresh) {
  const [state, setState] = useState({});
  useEffect(() => {
    const controller = new AbortController(); let alive = true;
    async function load() {
      setState((s) => ({ ...s, busy: true }));
      try {
        const r = await fetch(`/accounts/crisis-leaderboard?mode=${mode}&season=arc1&limit=20`, { signal: controller.signal, cache: 'no-cache' });
        const v = await r.json().catch(() => null);
        if (r.status === 400 && v && /赛季/.test(v.error || '')) { if (alive) setState({ pending: true, rows: [] }); return; }
        if (!r.ok || !v?.ok || v.mode !== mode || v.season !== 'arc1' || !Array.isArray(v.rows)) throw Error('bad');
        if (alive) setState({ rows: v.rows.slice(0, 20), closed: v.closed === true, message: v.message || '' });
      } catch (e) { if (alive && e.name !== 'AbortError') setState((s) => ({ ...s, busy: false, error: '读取失败，点 ↻ 重试' })); }
    }
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 30000);
    return () => { alive = false; controller.abort(); clearInterval(timer); };
  }, [mode, refresh]);
  return state;
}

function Row({ row, mode, me, open, onToggle, onCopy }) {
  const hw = homeworkOf(row, mode);
  const tags = hw ? hw.tags.map((id) => ARC_TAGS.tagIn(mode, id)) : [];
  const mine = me && row.name === me.name && String(row.tag) === String(me.tag);
  return html`<li class=${cx('cab-row', row.rank <= 3 && `is-top${row.rank}`, mine && 'is-me', open && 'is-open')}>
    <div class="cab-row__line" role="button" tabIndex="0" aria-expanded=${open} onClick=${onToggle}
      onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}>
      <b class="cab-row__rank num">${row.rank}</b>
      <span class="cab-row__who">
        <strong title=${`${row.name}#${row.tag}`}><${AccountNickname} profile=${row} name=${row.name} /><small>#${row.tag}</small><${CrisisNameBadge} profile=${row} /></strong>
        <em>${row.server}${mode === 'quad' && row.members?.length ? ` · ${row.members.map((m) => m.name).join('、')}` : ''}</em>
      </span>
      <span class="cab-row__score"><i style=${{ '--m': LV }}></i><b class="num">${row.score}</b></span>
    </div>
    ${open ? html`<div class="cab-row__more">
      <div class="cab-row__meta">${hw?.seed ? html`<span>种子 <b class="num">${seedCode(hw.seed)}</b></span>` : null}
        ${Number.isFinite(row.durationMs) ? html`<span>用时 <b class="num">${clock(row.durationMs)}</b></span>` : null}
        ${row.roundsPassed === 15 ? html`<span class="is-core">“唤醒”已击破</span>` : null}</div>
      ${tags.length ? html`<div class="cab-row__tags">${tags.map((t) => html`<span key=${t.id} title=${`${t.name}（${t.lv}级）`}><${ARC_TAGS.Glyph} tag=${t} /></span>`)}</div>` : html`<p>这条成绩没有保存指标。</p>`}
      ${hw ? html`<div class="cab-row__acts"><button type="button" onClick=${() => copyCode(hw)}>复制作业码</button>
        <button type="button" class="is-main" onClick=${() => (onCopy ? onCopy(hw) : copyCode(hw))}>抄作业</button></div>` : null}
    </div>` : null}
  </li>`;
}

/** 主页右栏：全服前 20。 */
export function ArcBoard({ onCopy = null }) {
  const [mode, setMode] = useState('solo'), [refresh, setRefresh] = useState(0), [open, setOpen] = useState(null);
  const b = useArcBoard(mode, refresh);
  const me = store.get().me || {};
  const account = useAccount(me.playerId);
  const empty = b.pending ? '弧光作战的排行榜随本期合约开放，通关后自动上榜'
    : b.error || (!b.rows ? '正在读取排行榜…' : mode === 'quad' ? '暂无队伍成绩，通关后自动上榜' : '暂无通关记录，通关后自动上榜');
  return html`<section class="cab" aria-label="弧光作战 全服排行榜" onClick=${(e) => e.stopPropagation()}>
    <header class="cab-head" style=${{ backgroundImage: `url(${S('img_top_bg_left')})` }}>
      <h2>全服排行榜<small>TOP 20</small></h2>
      <button type="button" class="cab-refresh" disabled=${b.busy} title="刷新" aria-label="刷新排行榜" onClick=${() => setRefresh((v) => v + 1)}>↻</button>
    </header>
    <nav class="cab-tabs">${MODES.map(([id, name]) => html`<button key=${id} type="button" class=${mode === id ? 'is-on' : ''} aria-pressed=${mode === id}
      onClick=${() => { setMode(id); setOpen(null); }}>${name}</button>`)}<span>最高通关指标</span></nav>
    ${b.closed ? html`<div class="cab-closed">${b.message || '已封榜'}</div>` : null}
    <div class="cab-list">
      ${b.rows?.length ? html`<ol>${b.rows.map((row) => {
        const k = row.eventId || `${row.name}#${row.tag}`;
        return html`<${Row} key=${k} row=${row} mode=${mode} me=${account ? { name: account.name, tag: account.tag } : null} open=${open === k}
          onToggle=${() => setOpen(open === k ? null : k)} onCopy=${onCopy} />`;
      })}</ol>` : html`<p class="cab-empty">${empty}</p>`}
    </div>
    <footer class="cab-foot">${mode === 'quad' ? '按房主保留最高成绩 · 同分先达成优先' : '每个账号保留最高成绩 · 同分先达成者优先'}</footer>
  </section>`;
}

// ---- 作战回顾 ---------------------------------------------------------------------------------------------------------
export function ArcReview({ onClose }) {
  const ready = useData('bonds', 'assets');
  const me = store.get().me || {};
  const account = useAccount(me.playerId);
  const [rev, setRev] = useState(() => readArcReview(me.playerId));
  const best = () => ({ solo: readBest('solo', 'arc1'), quad: readBest('quad', 'arc1') });
  const [bests, setBests] = useState(best);
  useEffect(() => subscribeArcReview(() => setRev(readArcReview(me.playerId))), []);
  useEffect(() => subscribeBest(() => setBests(best())), []);
  const m = data.get('assets');
  const bonds = useMemo(() => Object.entries(rev.bonds || {}).map(([id, e]) => ({ id, ...e, rec: data.lookup('bonds', id) }))
    .filter((b) => b.rec).sort((a, b) => b.runs - a.runs || b.wins - a.wins), [rev, ready]);
  const camp = bonds.filter((b) => b.rec.bondType === 'SEASON' || b.rec.isCore), other = bonds.filter((b) => !camp.includes(b));
  // 已完成指标: the tags won with, in either mode's table (the ways count each route once, at its highest tier)
  const done = useMemo(() => {
    const out = new Map();
    for (const id of rev.done || []) {
      const t = ARC_TAGS.tagIn('solo', id) || ARC_TAGS.tagIn('quad', id);
      if (t && (!out.has(t.route.id) || out.get(t.route.id).lv < t.lv)) out.set(t.route.id, t);
    }
    return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  }, [rev]);
  const dims = useMemo(() => dimsOf(done, ARC_TAGS.ROUTES.filter((r) => r.risk.solo || r.risk.quad).map((r) => ({ ...r, risk: { all: r.risk.solo || r.risk.quad } })), 'all'), [done]);
  const top = Math.max(bests.solo, bests.quad);
  const name = account?.name || me.name || '博士';
  const BondRow = (b) => html`<li key=${b.id} class="car-rv__bond">
    <span class="car-rv__ic" style=${{ backgroundImage: `url(${S('border_bg')})` }}>${bondIconUrl(m, b.id) ? html`<img src=${bondIconUrl(m, b.id)} alt="" />` : null}</span>
    <span class="car-rv__bn">${b.rec.name}</span><span class="car-rv__bc">出击 <b class="num">${b.runs}</b></span><span class="car-rv__bw">成功 <b class="num">${b.wins}</b></span>
    <span class="car-rv__bb">${b.best ? html`最高 <b class="num">${b.best}</b>` : '—'}</span></li>`;
  return html`<${StageModal} onClose=${onClose} cls="car-rv-modal">
    <section class="car-rv" role="dialog" aria-modal="true" aria-label="作战回顾">
      <${CloseBtn} onClick=${onClose} dark=${true} />
      <div class="car-rv__banner">
        <img class="car-rv__logo" src=${CC_ART + 'banner.png'} alt="危机合约 弧光作战" />
        <img class="car-rv__medal" src=${CC_ART + 'medal.png'} alt="" />
        <div class="car-rv__counts"><span>出击<b class="num">${rev.runs}</b></span><span>成功<b class="num">${rev.wins}</b></span></div>
        <i class="car-rv__bar"></i>
      </div>
      <div class="car-rv__loc">
        <div class="car-rv__place"><img src=${CC_ART + 'location-icon.png'} alt="" /><span><small>哥伦比亚</small><b>滞空焦点</b></span></div>
        <div class="car-rv__season"><small>Battleplan</small><b>#4</b><span>弧光作战</span><em>Arclight</em></div>
        <div class="car-rv__best"><img src=${S('img_score_bg')} alt="" /><span>历史最高总分<small>单人 ${bests.solo || '—'} · 四人 ${bests.quad || '—'}</small></span><b class="num">${top || '—'}</b></div>
      </div>
      <div class="car-rv__who"><b>Dr.${name}</b><span>本机记录 · 换设备或清除浏览器数据后不保留</span></div>
      <div class="car-rv__bonds">
        <h3 style=${{ backgroundImage: `url(${S('img_subtitle_bg')})` }}>盟约挑战次数</h3>
        ${bonds.length ? html`<div class="car-rv__scroll">
          ${camp.length ? html`<h4>阵营盟约</h4><ul>${camp.map(BondRow)}</ul>` : null}
          ${other.length ? html`<h4>其他盟约</h4><ul>${other.map(BondRow)}</ul>` : null}
        </div>` : html`<p class="car-rv__none">完成一次弧光作战后，这里会记下每局用到的盟约。</p>`}
      </div>
      <div class="car-rv__done">
        <h3 style=${{ backgroundImage: `url(${S('img_subtitle_bg')})` }}>已完成指标</h3><b class="car-rv__dn num">${done.length}</b>
        <div class="car-rv__tiles">${done.map((t) => html`<span class="car-node" key=${t.id} title=${`${t.name}（${t.lv}级）`}>
          <${ARC_TAGS.Glyph} tag=${t} /><em><i style=${{ '--m': LV }}></i><b class="num">${t.lv}</b></em></span>`)}</div>
      </div>
      <div class="car-rv__graph">
        <img class="car-rv__gdec" src=${S('fin_dec_graph')} alt="" />
        <div class="car-rv__hex car--t1"><${Hex} dims=${dims} big=${true} /></div>
      </div>
    </section>
  <//>`;
}
