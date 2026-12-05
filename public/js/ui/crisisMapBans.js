import {html} from '/js/ui/components.js';
import {useState} from '/vendor/hooks.module.js';
import {data,useData,getConfig} from '/js/data.js';
import {modeIdFor} from '/client-shared/constants.js';
import {StageModal,CloseBtn} from '/js/ui/crisisShared.js';

const KEY='sp.crisis.map-bans.v1';
export function mapOptions(mode,config,stages){
 const id=modeIdFor(mode==='quad'?'coop':'solo','HARD'),pool=config?.modes?.[id]?.stages;
 return [...new Set(Array.isArray(pool)?pool:[])].filter(id=>stages?.[id]&&stages[id].active!==false&&Number(stages[id].weight)>0).map(id=>({id,name:stages[id].name||stages[id].stageName||id}));
}
export function checkedBans(bans,options){
 const ids=new Set(options.map(m=>m.id));return [...new Set((Array.isArray(bans)?bans:[]).filter(id=>typeof id==='string'&&ids.has(id)))].slice(0,Math.max(0,options.length-1));
}
function readBans(){try{const v=JSON.parse(localStorage.getItem(KEY));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}}
export function useCrisisMapBans(mode){
 useData('config','stages');const [saved,setSaved]=useState(readBans),options=mapOptions(mode,getConfig(),data.get('stages')),bans=checkedBans(saved[mode],options);
 const change=next=>{const value={...saved,[mode]:checkedBans(next,options)};setSaved(value);try{localStorage.setItem(KEY,JSON.stringify(value));}catch{}};
 // a 作业 can be for the other mode, and can arrive before the map list: keep its ids, the list checks them when read
 const changeFor=(m,next)=>{const opts=mapOptions(m,getConfig(),data.get('stages')),ids=opts.length?checkedBans(next,opts):[...new Set((Array.isArray(next)?next:[]).filter(id=>typeof id==='string'))].slice(0,20);const value={...saved,[m]:ids};setSaved(value);try{localStorage.setItem(KEY,JSON.stringify(value));}catch{}};
 return {options,bans,change,changeFor,ready:options.length>0};
}
export function CrisisMapBanDialog({options,bans,onChange,onClose,mode}){
 return html`<${StageModal} onClose=${onClose} cls="cs-map-modal"><section class="cs-map-panel" role="dialog" aria-modal="true" aria-label="BAN 地图">
  <header><div><small>CRISIS CONTRACT · ${mode==='quad'?'四人':'单人'}</small><h2>BAN 地图 <em>${bans.length} / ${Math.max(0,options.length-1)}</em></h2></div><${CloseBtn} onClick=${onClose}/></header>
  <p>禁用的地图不会进入本局随机地图池，至少保留一张可用地图。</p>
  <div class="cs-map-grid">${options.map((map,i)=>{const banned=bans.includes(map.id),last=!banned&&bans.length>=options.length-1;return html`<button type="button" key=${map.id} class=${'cs-map-choice'+(banned?' is-banned':'')} role="checkbox" aria-checked=${banned} disabled=${last} onClick=${()=>onChange(banned?bans.filter(id=>id!==map.id):[...bans,map.id])} title=${last?'至少保留一张可用地图':map.name}>
   <span class="cs-map-choice__number">${String(i+1).padStart(2,'0')}</span><span class="cs-map-choice__name">${map.name}<small>${last?'最后一张可用地图':banned?'本局禁用':'可随机选中'}</small></span><b>${banned?'BAN':'可用'}</b>
  </button>`;})}</div>
  <footer><span>本局可用 <b>${options.length-bans.length}</b> 张 · 不改变合约分数</span><button type="button" disabled=${!bans.length} onClick=${()=>onChange([])}>全部恢复</button><button type="button" class="is-primary" onClick=${onClose}>完成</button></footer>
 </section><//>`;
}

/** Applied after creation, before either solo start or returning to the four-player preparation room. */
export async function applyCrisisMapBans(net,store,bans){
 if(!Array.isArray(bans)||!bans.length)return;
 const room=store.get().room,code=room?.code;
 if(!room?.crisis||!code)throw Error('合约房间已变化，请重新开始');
 try{
  if(!room.stageBansSupported||!Array.isArray(room.stageOptions))throw Error('当前区服暂不支持合约 BAN 地图，请切换区服');
  const ids=new Set(room.stageOptions.map(s=>s.id));
  if(bans.some(id=>!ids.has(id))||new Set(bans).size>=ids.size)throw Error('所选地图与当前区服不一致，请重新选择 BAN 地图');
  await net.request('room.setStageBans',{stages:[...new Set(bans)]});
  const active=store.get().room;
  if(active?.code!==code||active.inMatch||bans.length!==(active.stageBans||[]).length||bans.some(id=>!active.stageBans.includes(id)))throw Error('地图禁用设置尚未生效，请重新开始');
 }catch(error){
  const active=store.get().room;
  if(active?.code===code&&!active.inMatch)await net.request('room.leave',{}).catch(()=>{});
  throw error;
 }
}
