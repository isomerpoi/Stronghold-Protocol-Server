import { useStore } from '/js/store.js';
import { roomRankingStore, setRoomRankingCollapsed } from '/js/ui/roomRankingState.js';
import { PlayerAvatar, UnitThumb } from '/js/ui/gameComponents.js';
import { html, useTicker } from '/js/ui/components.js';
import { useState } from '/vendor/hooks.module.js';
const number = v => Math.round(Number(v) || 0).toLocaleString('zh-CN');
export function DamagePanel({ runner, fieldId = null, onClose }) {
  useTicker(500);
  const [metric, setMetric] = useState('damage');
  const [frozen, setFrozen] = useState(null);
  const report = frozen || runner?.damageReport?.(fieldId);
  const units = [...(report?.units || [])].sort((a,b) => (b[metric] || 0) - (a[metric] || 0));
  const total = units.reduce((sum,u) => sum + (u[metric] || 0), 0), share = v => total ? 100*(v || 0)/total : 0;
  const label = {damage:'伤害',taken:'承伤',heal:'治疗'}[metric];
  return html`<aside class="damage-panel dpx" role="dialog" aria-label="干员伤害统计">
    <header><strong>DAMAGE REPORT</strong><div class="dpx__acts"><button type="button" class=${'dpx__live'+(frozen ? ' is-paused' : '')} aria-pressed=${!!frozen} title=${frozen ? '已暂停，点击恢复实时' : '实时刷新中，点击暂停查看'} onClick=${()=>setFrozen(frozen ? null : runner?.damageReport?.(fieldId))}><i aria-hidden="true"></i>${frozen ? '暂停' : '实时'}</button><button type="button" class="dpx__x" onClick=${onClose} aria-label="关闭伤害统计">×</button></div></header>
    <nav class="dpx__tabs">${[['damage','伤害'],['taken','承伤'],['heal','治疗']].map(([id,text])=>html`<button type="button" class=${metric===id?'is-on':''} onClick=${()=>setMetric(id)}>${text}</button>`)}</nav>
    <div class="dpx__total"><div><small>累计${label}</small><b>${number(total)}</b></div><small>当前阵地 · 本场战斗<br/>${number(report?.seconds)} 秒 · ${report?.finished ? '已结算' : '实时累计'}</small></div>
    <div class="dpx__cols"><span>干员 / ${label}占比</span><span>实际${label}</span></div>
    <div class="damage-panel__scroll dpx__list">${units.length ? units.map((u,i)=>html`<div class=${'dpx__row'+(i===0 ? ' is-first' : '')} key=${u.id}><em>${i+1}</em><${UnitThumb} kind="chess" id=${u.defId} size="sm" showTier=${false} title=${u.name} /><div class="dpx__who"><strong>${u.name}</strong><div class="dpx__bar"><i style=${'width:'+share(u[metric])+'%'}></i></div></div><span class="dpx__val"><b>${number(u[metric])}</b><small>${Math.round(share(u[metric]))}%${metric==='damage' ? ' · DPS '+number(u.dps) : ''}</small></span></div>`) : html`<p class="dpx__empty">开始战斗后显示干员统计。</p>`}</div>
    <details class="dpx__note"><summary>统计口径</summary><p>有效伤害 / 实际治疗量；DPS 按本场模拟战斗时间计算，暂停不计时。</p></details>
  </aside>`;
}
export function RoomDamageRanking({pub}) {
  const collapsed = useStore(s=>s.collapsed,Object.is,roomRankingStore);
  const rows = [...(pub?.players || [])].filter(p=>!p.isBot && Number.isFinite(p.damageDealt)).sort((a,b)=>b.damageDealt-a.damageDealt || a.seat-b.seat);
  if (!rows.length) return null;
  const total = rows.reduce((s,p)=>s+p.damageDealt,0), share = v => total ? 100*v/total : 0;
  const collapse = setRoomRankingCollapsed;
  if (collapsed) return html`<button type="button" class="room-damage-tab" onClick=${()=>collapse(false)} aria-label="展开全房间伤害排名" title="展开伤害排名"><i aria-hidden="true">‹</i><span>排名</span></button>`;
  return html`<aside class="rdr" aria-label="全房间总伤害排名">
    <header><strong>ROOM DAMAGE<span class="rdr__sub"> · 全房间排名</span></strong><button type="button" class="rdr__min" onClick=${()=>collapse(true)} aria-label="收起伤害排名" title="收起到侧边">−</button></header>
    <div class="rdr__total"><div><small>累计伤害</small><b>${number(total)}</b></div><small>对怪物累计<br/>已结算回合</small></div>
    <div class="rdr__cols"><span>玩家 / 伤害占比</span><span>实际伤害</span></div>
    <ol>${rows.map((p,i)=>html`<li key=${p.playerId} class=${i===0 ? 'is-first' : ''}><em>${i+1}</em><${PlayerAvatar} player=${p} size="sm" /><div class="rdr__who"><strong title=${p.name}>${p.name}</strong><div class="rdr__bar"><i style=${'width:'+share(p.damageDealt)+'%'}></i></div></div><span class="rdr__val"><b>${number(p.damageDealt)}</b><small>${Math.round(share(p.damageDealt))}%</small></span></li>`)}</ol>
    <footer>▸ 仅真人玩家 · 本回合结算后计入</footer>
  </aside>`;
}
