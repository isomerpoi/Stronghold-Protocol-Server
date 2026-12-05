import {AccountNickname} from '/js/ui/accounts.js';
import {CrisisNameBadge} from '/js/ui/crisisNameBadge.js';
import { html } from '/js/ui/components.js';
import { useEffect, useState } from '/vendor/hooks.module.js';
import { toast } from '/js/ui/toasts.js';
import { data, useData } from '/js/data.js';
import { checkCrisis } from '/client-shared/crisis.js';
import { isSeed, seedCode } from '/js/crisisSeed.js';
import { cleanBans, exportSelection } from '/js/crisisSelection.js';
import { tagIn, Glyph, effectText } from '/js/ui/crisisTags.js';

// Two boards. 重燃作战 (下半) is the open one: the leaderboard service keeps its clears apart (`season=rn1`), and each
// row carries the clear's 指标 (tags), 开局种子 (seed) and BAN 地图 (bans) from the node's signed report — its 作业 is
// that contract re-checked here: one tap takes it to 选择指标 (onCopy), or copies it as a share code. 孤垒行动 (上半)
// is closed and folded away below it, exactly as it was; its rows saved none of this.
// the season's styles (two boards, 指标 / 种子 / 抄作业 — css/crisis-s1.css)
(function styles() {
  if (typeof document === 'undefined' || document.querySelector('[data-crisis-s1-css]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = '/css/crisis-s1.css'; l.dataset.crisisS1Css = '';
  document.head.appendChild(l);
})();
const SEASON = 'rn1';
function homeworkOf(row, mode) {
  const c = Array.isArray(row?.tags) && row.tags.length ? checkCrisis({ mode, tags: row.tags }) : null;
  if (!c || c.total !== row.score) return null;
  return { mode, tags: c.tags, total: c.total, seed: isSeed(row.seed) ? row.seed : null, bans: cleanBans(row.bans), from: row.name };
}
const clock = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const stageName = (id) => { const s = data.lookup('stages', id); return s?.name || s?.stageName || id; };
const keyOf = (row) => row.eventId || row.name + '#' + row.tag;
async function copyCode(hw) {
  let code;
  try { code = exportSelection(hw.mode, hw.tags, hw); } catch (e) { toast(e.message, 'warn'); return; }
  try { await navigator.clipboard.writeText(code); toast('作业码已复制，可在「选择指标 · 导入与分享」中粘贴', 'info'); }
  catch { toast('无法写入剪贴板，请在「导入与分享」中手动复制', 'warn'); }
}

/** One board's top 10 for a mode; `season` null = the 孤垒行动 board (the service's default). Closed boards load once. */
function useBoard(mode, season, on, refresh, poll) {
  const [cache, setCache] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [cutoff, setCutoff] = useState({});
  useEffect(() => {
    if (!on) return undefined;
    const controller = new AbortController(); let active = true;
    async function load() {
      setBusy(true); setError('');
      try {
        const r = await fetch('/accounts/crisis-leaderboard?mode=' + mode + (season ? '&season=' + season : ''), { signal: controller.signal, cache: 'no-cache' });
        const value = await r.json();
        if (!r.ok || !value.ok || value.mode !== mode || !Array.isArray(value.rows)) throw Error('排行榜暂不可用');
        // a service that does not keep the 重燃作战 board yet answers with the 孤垒行动 rows: the new board is empty then
        const rows = season && value.season !== season ? [] : value.rows.slice(0, 10);
        if (active) {
          setCache(c => ({ ...c, [mode]: rows }));
          setCutoff({ closed: value.closed === true, closedAt: Number.isFinite(value.closedAt) ? value.closedAt : null,
            message: typeof value.message === 'string' ? value.message : '' });
        }
      } catch (e) { if (active && e.name !== 'AbortError') setError('读取失败，请重试'); }
      finally { if (active) setBusy(false); }
    }
    void load();
    const timer = poll ? setInterval(() => { if (!document.hidden) void load(); }, 30000) : 0;
    return () => { active = false; controller.abort(); clearInterval(timer); };
  }, [mode, season, on, refresh]);
  return { rows: cache[mode], busy, error, ...cutoff };
}

function Player({ row, mode, seed = null, rn = false }) {
  return html`<span class="cc-ranking__player">${mode==='quad'?html`<span class="cc-ranking__identity"><span class="cc-ranking__host"><small title=${row.legacy?'旧纪录未保存房主，按已保存成员展示':'当局房主'}>${row.legacy?'历史队伍':'房主'}</small><strong title=${row.name+'#'+row.tag}><${AccountNickname} profile=${row} name=${row.name}/><small>#${row.tag}</small><${CrisisNameBadge} profile=${row}/></strong></span><span class="cc-ranking__mates" aria-label="队员">${(row.members||[]).map((m,i)=>html`<span key=${i} class="cc-ranking__mate" title=${m.name+(m.tag?'#'+m.tag:'')}><${AccountNickname} profile=${m} name=${m.name}/>${m.tag?html`<small>#${m.tag}</small>`:m.isBot?html`<small> AI</small>`:null}<${CrisisNameBadge} profile=${m}/></span>`)}</span></span>`:html`<strong title=${row.name + '#' + row.tag}><${AccountNickname} profile=${row} name=${row.name}/><small>#${row.tag}</small><${CrisisNameBadge} profile=${row}/></strong>`}<em>${row.server}${rn ? (row.roundsPassed === 15 ? html`<span class="cc-ranking__round is-core" title="第 15 回合隐秘核心也已通关（不计入排名）">隐秘核心</span>` : null) : [14,15].includes(row.roundsPassed)?html`<span class="cc-ranking__round" title="本条成绩实际通关回合">${row.roundsPassed} 回合通关</span>`:null}${seed ? html`<span class="cc-ranking__seed num" title="开局种子">${seedCode(seed)}</span>` : null}</em></span>`;
}

function Details({ row, mode, hw, onCopy }) {
  useData('stages');
  if (!hw) return html`<div class="cc-ranking__more is-empty">这条成绩没有保存指标与种子，无法抄作业。</div>`;
  const tags = hw.tags.map((id) => tagIn(mode, id)).filter(Boolean);
  return html`<div class="cc-ranking__more">
    <div class="cc-ranking__meta">
      <span class="cc-ranking__kv">种子<b class="num">${hw.seed ? seedCode(hw.seed) : '—'}</b></span>
      <span class="cc-ranking__kv" title=${hw.bans.map(stageName).join('、')}>BAN 地图<b class="num">${hw.bans.length}</b></span>
      ${row.stageId ? html`<span class="cc-ranking__kv">地图<b>${stageName(row.stageId)}</b></span>` : null}
      ${Number.isFinite(row.durationMs) ? html`<span class="cc-ranking__kv">用时<b class="num">${clock(row.durationMs)}</b></span>` : null}
    </div>
    <div class="cc-ranking__tags" aria-label=${`所用指标 ${tags.length} 条`}>${tags.map((t) => html`<span key=${t.id} class="cc-tagstrip__tag" title=${`${t.route.id} ${t.name}（${t.lv}级）：${effectText(t, mode)}`}><${Glyph} tag=${t} /></span>`)}</div>
    <div class="cc-ranking__acts">
      <span>${tags.length} 条指标 · 基础难度 绝境模拟</span>
      <button type="button" onClick=${() => copyCode(hw)}>复制作业码</button>
      <button type="button" class="is-primary" onClick=${() => (onCopy ? onCopy(hw) : copyCode(hw))}>一键抄作业</button>
    </div>
  </div>`;
}

const empty = (b, mode, closed) => b.error || (b.busy || !b.rows ? '正在读取排行榜…' : closed ? '该模式没有成绩' : mode === 'quad' ? '暂无队伍成绩，通关后自动上榜' : '暂无通关记录，通关后自动上榜');
const closedText = (b) => b.message || '排行榜已封榜；活动入口仍开放，新成绩不再计入。';

export function CrisisLeaderboard({ onCopy = null }) {
  const [mode, setMode] = useState('solo'), [refresh, setRefresh] = useState(0);
  const [open, setOpen] = useState(null), [old, setOld] = useState(false);
  const cur = useBoard(mode, SEASON, true, refresh, true), prev = useBoard(mode, null, old, refresh, false);
  const toggle = (k) => setOpen(open === k ? null : k);
  const copy = (e, hw) => { e.stopPropagation(); if (onCopy) onCopy(hw); else void copyCode(hw); };
  const busy = cur.busy || prev.busy;
  return html`<section class=${'cc-ranking'+(mode==='quad'?' cc-ranking--quad':'')} aria-label="合约全服排行榜">
    <header><h2>全服排行榜 <small>TOP 10</small></h2><button type="button" class="cc-ranking__refresh" disabled=${busy} aria-label="刷新排行榜" title="刷新排行榜" onClick=${() => setRefresh(v => v + 1)}>↻</button></header>
    ${cur.closed ? html`<div class="cc-ranking__closed" role="status" aria-live="polite"><b>已封榜</b><span>${closedText(cur)}</span></div>` : null}
    <nav aria-label="排行榜模式">${[['solo', '单人'], ['quad', '四人']].map(([id, name]) => html`<button key=${id} type="button" class=${mode === id ? 'is-on' : ''} aria-pressed=${mode === id} onClick=${() => { setMode(id); setOpen(null); }}>${name}</button>`)}<span>${cur.closed ? '重燃作战 · 绝境 · 最终榜单' : '重燃作战 · 绝境 · 最高通关指标'}</span></nav>
    <div class="cc-ranking__list" aria-busy=${cur.busy}>
      ${cur.rows?.length ? html`<ol>${cur.rows.map(row => { const k = keyOf(row), hw = homeworkOf(row, mode), on = open === k; return html`<li key=${k} class=${(row.rank <= 3 ? 'is-podium' : '') + (on ? ' is-open' : '')}>
        <div class="cc-ranking__line" role="button" tabIndex="0" aria-expanded=${on} title="查看指标与种子" onClick=${() => toggle(k)} onKeyDown=${e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(k); } }}>
        <b class="cc-ranking__rank num">${row.rank}</b><${Player} row=${row} mode=${mode} seed=${hw?.seed} rn=${true} /><span class="cc-ranking__score"><b class="num">${row.score}</b></span>
        <button type="button" class="cc-ranking__hw" disabled=${!hw} title=${hw ? '套用这条成绩的指标、种子与 BAN 地图' : '这条成绩没有保存指标'} onClick=${e => hw && copy(e, hw)}>抄作业</button>
        </div>
        ${on ? html`<${Details} row=${row} mode=${mode} hw=${hw} onCopy=${onCopy} />` : null}
      </li>`; })}</ol>` : html`<p class="cc-ranking__empty">${empty(cur, mode, false)}</p>`}
    </div>
    <footer>${cur.error || (cur.closed ? '已封榜 · 仍可继续挑战，但新成绩不再计入' : mode==='quad'?'按房主保留最高成绩 · 同分先达成优先 · 点开成绩可看指标与种子':'每个账号保留最高成绩 · 同分先达成者优先 · 点开成绩可看指标与种子')}</footer>
    <div class=${'cc-ranking__old' + (old ? ' is-open' : '')}>
      <button type="button" class="cc-ranking__oldbtn" aria-expanded=${old} onClick=${() => setOld(!old)}><i aria-hidden="true">${old ? '▾' : '▸'}</i>孤垒行动（上半）历史榜<small>${mode === 'quad' ? '四人' : '单人'} · 已结束</small></button>
      ${old ? html`<div class="cc-ranking__oldlist" aria-busy=${prev.busy}>${prev.rows?.length ? html`<ol>${prev.rows.map(row => html`<li key=${keyOf(row)} class=${row.rank <= 3 ? 'is-podium' : ''}><b class="cc-ranking__rank num">${row.rank}</b><${Player} row=${row} mode=${mode} /><b class="cc-ranking__score num">${row.score}</b></li>`)}</ol>` : html`<p class="cc-ranking__empty">${empty(prev, mode, true)}</p>`}</div>` : null}
    </div>
  </section>`;
}
