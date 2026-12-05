import { useEffect, useLayoutEffect, useRef, useState } from '/vendor/hooks.module.js';
import { render } from '/vendor/preact.module.js';
import { html, Modal } from '/js/ui/components.js';
import { useStore } from '/js/store.js';
import { GAME_NODES, PRIORITY_NODE_IDS } from '/client-shared/serverSelection.js';
import { currentNode, enabled, rooms } from '/js/federation.js';
import { latencyStore, measureNodes, selectNodeMode, chooseMeasuredNode } from '/js/nodeLatency.js';

const nameOf=id=>GAME_NODES.find(n=>n.id===id)?.name||'服务器';
// The title card and HUD can have transforms. Mount outside them so fixed positioning uses the viewport.
function PickerPortal({children}) {
  const root=useRef(null);
  if(!root.current){root.current=document.createElement('div');root.current.className='node-picker-portal';}
  useLayoutEffect(()=>{
    const el=root.current,place=()=>{(document.fullscreenElement||document.body).appendChild(el);};
    place();document.addEventListener('fullscreenchange',place);
    return()=>{document.removeEventListener('fullscreenchange',place);render(null,el);el.remove();};
  },[]);
  useLayoutEffect(()=>{render(children,root.current);},[children]);
  return null;
}
export function CurrentRegion() {
  useStore(s=>s.connection);
  return enabled?html`<span class="region-chip" title=${"当前线路："+nameOf(currentNode())}>统一大区</span>`:null;
}
export function NodePicker() {
  const [open,setOpen]=useState(false),[nodes,setNodes]=useState([]),[expanded,setExpanded]=useState(false);
  const state=useStore(s=>s,Object.is,latencyStore);
  useEffect(()=>{measureNodes().catch(()=>{});},[]);
  useEffect(()=>{
    if(!open)return;
    let cancelled=false;
    measureNodes(true).catch(()=>{});
    rooms(true).then(d=>{if(!cancelled)setNodes(d.nodes||[]);}).catch(()=>{});
    return()=>{cancelled=true;};
  },[open]);
  if(!enabled)return null;
  // APPLY-NOW: storing the preference alone does nothing to the live socket, so the player kept
  // sitting on the node they were auto-assigned while the picker showed another one. Reload in the
  // lobby so the entry step actually reconnects; inside a room keep the choice for next time.
  const select=id=>{
    selectNodeMode(id);setOpen(false);
    try{
      const st=globalThis.__SP__&&globalThis.__SP__.store.get();
      if(!st||st.room||st.session&&st.session.entered)return;
      sessionStorage.removeItem('sp.federation.node');
      setTimeout(()=>location.reload(),60);
    }catch{}
  };
  const recommendation=chooseMeasuredNode(nodes,state.results);
  const row=n=>{
    const r=state.results[n.id],host=nodes.find(x=>x.id===n.id),picked=state.mode===n.id;
    return html`<button key=${n.id} data-node=${n.id} type="button" class=${'node-option'+(picked?' is-selected':'')} aria-pressed=${picked} onClick=${()=>select(n.id)}>
      <strong>${n.name}<span class="node-option__badges">${n.id===currentNode()?html`<small>当前</small>`:null}${n.id===recommendation?html`<small class="node-option__best">综合推荐</small>`:null}${picked?html`<small>✓ 已选</small>`:null}</span></strong>
      <span>${r?.available?`${r.ping} ms · ${r.transport==='direct'?'直连':'经入口连接'}`:state.testing?'测速中…':'暂不可达'}${host?.available===false?' · 暂不可用':''}</span>
    </button>`;
  };
  return html`<button type="button" class="node-chip" aria-haspopup="dialog" aria-expanded=${open} onClick=${()=>{setExpanded(false);setOpen(true);}} title="连接线路"><i></i>${state.mode==='auto'?'自动线路':nameOf(state.mode)}<span>▾</span></button>
    ${open?html`<${PickerPortal}><${Modal} open=${true} onClose=${()=>setOpen(false)} title="连接线路" class="node-picker-dialog">
      <button class="node-picker-close" type="button" aria-label="关闭服务器选择" onClick=${()=>setOpen(false)}>×</button>
      <p class="node-picker-note">统一房间码自动定位同盟；快速匹配综合全队网络和节点负载分配线路。</p>
      <div class="node-options" tabindex="0" aria-label="服务器列表，可上下滚动">
        <button type="button" data-node="auto" class=${'node-option node-option--auto'+(state.mode==='auto'?' is-selected':'')} aria-pressed=${state.mode==='auto'} onClick=${()=>select('auto')}><strong>自动选择${state.mode==='auto'?html`<small>✓ 已选</small>`:null}</strong><span>${state.testing?'正在测速…':recommendation?`推荐 ${nameOf(recommendation)} · ${state.results[recommendation].ping} ms`:'暂无可用测速结果'}</span></button>
        <button class="node-more" type="button" aria-expanded=${expanded} onClick=${()=>setExpanded(!expanded)}>${expanded?'▴ 收起高级线路':'▾ 高级：手动选择线路'}</button>
        ${expanded?GAME_NODES.map(row):null}
      </div>
      <div class="node-picker-foot"><span>${state.testing?'正在实测连接…':'通常保持自动线路即可；加入房间无需手动选服。'}</span><button type="button" disabled=${state.testing} onClick=${()=>measureNodes(true).catch(()=>{})}>重新测速</button></div>
    <//><//>`:null}`;
}
