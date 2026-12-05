import {useLayoutEffect,useRef,useState} from '/vendor/hooks.module.js';
import {html} from '/js/ui/components.js';
import {BondGlyph} from '/js/ui/gameComponents.js';
import {useStore} from '/js/store.js';
import {data} from '/js/data.js';
import {bondHighlightStore,setTrackedBonds,toggleTrackedBond} from '/js/ui/bondHighlightPrefs.js';
import {setRoomRankingCollapsed} from '/js/ui/roomRankingState.js';
import {t} from '/client-shared/i18n.js';

export function BondTracker({priv,offBonds=null}) {
  const tracking=useStore(s=>s,Object.is,bondHighlightStore),selected=new Set(tracking.trackedIds);
  const [open,setOpen]=useState(false),[maxHeight,setMaxHeight]=useState(240),root=useRef(null),trigger=useRef(null);
  const records=data.list('bonds').filter(b=>b?.bondId).sort((a,b)=>Number(!!b.isCore)-Number(!!a.isCore)||(a.identifier||0)-(b.identifier||0));
  const states=new Map((Array.isArray(priv?.bonds)?priv.bonds:[]).map(b=>[b.bondId,b]));
  const count=records.filter(b=>selected.has(b.bondId)).length;
  useLayoutEffect(()=>{
    if(!open)return;
    const size=()=>{const e=trigger.current;if(!e)return;const r=e.getBoundingClientRect(),scale=r.height/e.offsetHeight||1;setMaxHeight(Math.max(48,Math.min(300,(r.top-12)/scale-6)));};
    const outside=e=>{if(!root.current?.contains(e.target))setOpen(false);};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus({preventScroll:true});}};
    size();const ro=globalThis.ResizeObserver?new ResizeObserver(size):null;if(root.current)ro?.observe(root.current);
    document.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',key,true);window.addEventListener('resize',size);
    return()=>{ro?.disconnect();document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key,true);window.removeEventListener('resize',size);};
  },[open]);
  const toggle=()=>{if(!open)setRoomRankingCollapsed(true);setOpen(!open);};
  return html`<div class=${'bond-tracker'+(open?' is-open':'')} ref=${root} onKeyDown=${e=>e.stopPropagation()}>
    <button ref=${trigger} type="button" class="bond-tracker__trigger" aria-label=${t('盟约追踪')} title=${tracking.enabled?t('自选追踪盟约，高亮对应干员'):t('盟约干员高亮已在设置中关闭，追踪选择会保留')} aria-expanded=${open} aria-haspopup="dialog" onClick=${toggle}>
      <span aria-hidden="true">◎</span><span>${t('盟约追踪')}</span><b>${count}</b>
    </button>
    ${open?html`<section class=${'bond-tracker__panel'+(maxHeight<220?' is-compact':'')} role="dialog" aria-label=${t('选择追踪盟约')} style=${{maxHeight:maxHeight+'px'}}>
      <header><strong>${t('盟约追踪')}</strong><button type="button" class="bond-tracker__clear" disabled=${!count} onClick=${()=>setTrackedBonds([])} aria-label=${t('清空追踪')}>${t('清空')}</button><button type="button" aria-label=${t('关闭盟约追踪')} onClick=${()=>{setOpen(false);trigger.current?.focus({preventScroll:true});}}>×</button></header>
      <p>${t('点击盟约切换追踪，可多选。')}</p>
      <div class="bond-tracker__list" role="group" aria-label=${t('可追踪盟约')}>${records.map(b=>{
        const id=b.bondId,on=selected.has(id),state=states.get(id),off=!!(offBonds?.has(id)||state?.off);
        return html`<button type="button" key=${id} class=${'bond-tracker__bond'+(on?' is-tracked':'')+(off?' is-off':'')} data-track-bond=${id} aria-pressed=${on} disabled=${off&&!on} title=${off?t('本局禁用'):b.name} onClick=${()=>toggleTrackedBond(id)}>
          <${BondGlyph} bondId=${id}/><span><strong>${b.name||id}</strong><small>${off?t('本局禁用'):t('在场 {count}',{count:state?.count||0})}</small></span><i aria-hidden="true">${on?'✓':'+'}</i>
        </button>`;
      })}</div>
      <footer>${!tracking.enabled?t('高亮已关闭，开启后按所选盟约标记干员。'):count?t('商店和奖励中的对应干员将标记“追踪”。'):t('尚未选择盟约，暂不高亮干员。')}</footer>
    </section>`:null}
  </div>`;
}
