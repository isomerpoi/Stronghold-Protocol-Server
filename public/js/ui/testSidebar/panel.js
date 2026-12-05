import {useEffect,useRef,useState} from '/vendor/hooks.module.js';
import {html} from '/js/ui/components.js';
import {useStore} from '/js/store.js';
import {data,useData} from '/js/data.js';
import {net} from '/js/net.js';
import {C2S} from '/client-shared/protocol.js';
import {toast} from '/js/ui/toasts.js';
import {t} from '/client-shared/i18n.js';
import {actionForKey} from '/js/ui/gameLogic/shortcuts.js';
import {settingsStore} from '/js/ui/settings.js';
import {chessAvatarUrl} from '/js/ui/assetUrls.js';
import {Img} from '/js/ui/gameComponents.js';
import {Catalogue,Bonds} from './catalogues.js';
import {NumberBox,Switch,UpgradeNote} from './controls.js';
import './messages.js';

const pages=[['status','状态','M3 12h4l2-6 4 12 2-6h6'],['ops','干员','M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 21v-2a7 7 0 0 1 14 0v2'],['items','装备','m4 8 8-4 8 4v9l-8 4-8-4z M4 8l8 4 8-4 M12 12v9'],['bonds','盟约','m12 2 9 10-9 10-9-10z M8 12l4-4 4 4-4 4z'],['range','木桩','M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0 M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0']];
const fighting=new Set(['COMBAT','UNITE','FINAL_ASSAULT','HIDDEN_CORE']);
// The live client validates outbound frame names. Extend only its lazy test UI,
// retaining the old validator for the commands already known to this client.
const originalCommand=C2S['g.test'].cmd;
const panelCommands=new Set(['nextRound','practice','infFunds','endPractice','resetDamage']);
C2S['g.test'].cmd=value=>originalCommand(value) || panelCommands.has(value);
if (!Object.hasOwn(C2S,'g.testExtra')) C2S['g.testExtra']={cmd:v=>v==='infFunds' || v==='dummy',on:v=>typeof v==='boolean'};
function read(key,fallback){try{return localStorage.getItem(key) ?? fallback;}catch{return fallback;}}
function save(k,v){try{localStorage.setItem(k,v);}catch{}}
const time=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
const pretty=n=>Math.round(n||0).toLocaleString();

function Status({pub,mine,p,host,disabled,send}) {
  const vote=useStore(s=>s.room?.voteTest===true);
  const [legacyFunds,setLegacyFunds]=useState(()=>mine.funds===99999);
  const funds=async on=>{
    if(p) return send('infFunds',{on});
    try {await net.request('g.testExtra',{cmd:'infFunds',on});setLegacyFunds(on);}
    catch {toast(t('操作未完成，请稍后再试'),'error');}
  };
  const max=Math.max(p?.last || 0,p?.boss || 0,p?.hidden || 0);
  return html`<div class="tsb-scroll">
    <${NumberBox} label=${t('目标生命')} value=${mine.lp} max=${999} large disabled=${disabled} onSave=${value=>send('lp',{value})}/>
    ${host && pub.bossHp && html`<${NumberBox} label=${t('领袖生命')} value=${pub.bossHp.hp} max=${pub.bossHp.max} large onSave=${value=>send('hp',{value})}/>`}
    ${host && pub.teamLp!=null && html`<${NumberBox} label=${t('队伍生命')} value=${pub.teamLp} max=${9999} large disabled=${['COMBAT','UNITE'].includes(pub.phase)} onSave=${value=>send('teamLp',{value})}/>`}
    <${Switch} label=${t('无限资金')} checked=${p?p.funds:legacyFunds} disabled=${!p && !vote} onChange=${funds}/>
    ${!p && !vote && html`<${UpgradeNote}/>`}
    ${host && html`<section class="tsb-rounds"><h3>${t('跳到回合')}</h3><small>${t('本回合结束后生效')}</small>
      ${p ? html`<div class="tsb-timeline">${Array.from({length:max},(_,i)=>{
        const n=i+1,mark=n===p.hidden?'✦':n===p.boss?'★':p.sp?.includes(n)?'◆':'';
        return html`<button aria-pressed=${p.round===n} aria-current=${pub.round===n?'step':null}
          disabled=${!mine.bandId} title=${t('第 {n} 回合',{n})} onClick=${()=>send('nextRound',{round:n===p.round?0:n})}>
          ${n}<i>${mark}</i></button>`;
      })}</div><small>◆ ${t('机变')}　★ ${t('领袖')}　✦ ${t('隐藏回合')}</small>` : html`<${UpgradeNote}/>`}</section>`}
    </div>`;
}

function Range({p,send}) {
  const mode=p?.mode || 'off',live=p?.live;
  const [choice,select]=useState(mode==='mixed'?'mixed':'only');
  useEffect(()=>{if(mode!=='off')select(mode);},[mode]);
  const sorted=[...(live?.units || [])].sort((a,b)=>b.dmg-a.dmg);
  const total=live?.total ?? 0,peak=sorted[0]?.dmg || 1;
  return html`<div class="tsb-scroll"><${Switch} label=${t('木桩测伤')} checked=${mode!=='off'} disabled=${!p} onChange=${on=>send('practice',{mode:on?choice:'off'})}/>
    <small>${t('从下一场战斗开始生效')}</small>
    <div class="tsb-segment">${[['only','只有木桩'],['mixed','木桩和本回合敌人']].map(([key,label])=>html`<button disabled=${!p} aria-pressed=${choice===key}
      onClick=${async()=>{if(mode==='off' || await send('practice',{mode:key}))select(key);}}>${t(label)}</button>`)}</div>
    ${!p && html`<${UpgradeNote}/>`}
    ${live && html`<section class="tsb-readout"><div><small>${t('已用时间')}</small><b>${time(live.elapsed)}</b></div>
      <div><small>${t('总伤害')}</small><b>${pretty(total)}</b></div><div><small>${t('总 DPS')}</small><b>${pretty(live.elapsed?total/live.elapsed:0)}</b></div></section>
      <div class="tsb-damage">${sorted.map(r=>{
        const rec=data.lookup('chess',r.defId) || data.lookup('tokens',r.defId);
        return html`<div key=${r.id}><${Img} src=${chessAvatarUrl(data.get('assets'),rec)} alt=""/>
          <span>${data.localeName(rec?.name || r.name)}<i style=${{width:Math.max(0,100*r.dmg/peak)+'%'}}/></span>
          <b>${pretty(r.dmg)}</b></div>`;
      })}</div><div class="tsb-actions"><button onClick=${()=>send('resetDamage')}>${t('重置统计')}</button>
      <button class="tsb-primary" onClick=${()=>send('endPractice')}>${t('结束战斗')}</button></div>`}</div>`;
}

export function Panel() {
  const pub=useStore(s=>s.match.public),mine=useStore(s=>s.match.private),host=useStore(s=>s.room?.hostId===s.me.playerId);
  useData('chess','items','bonds','assets');
  const p=mine?.testPanel?.version>=1?mine.testPanel:null;
  const [page,setPage]=useState(()=>{const value=read('sp.testSidebar.page','status');return pages.some(p=>p[0]===value)?value:'status';});
  const [open,setOpen]=useState(()=>read('sp.testConsoleOpen','0')==='1');
  const input=useRef(null),drag=useRef(null),swiped=useRef(false),lastFight=useRef(null);
  const choose=key=>{setPage(key);save('sp.testSidebar.page',key);};
  const toggle=on=>{setOpen(on);save('sp.testConsoleOpen',on?'1':'0');};
  useEffect(()=>{
    let sheet=document.querySelector('link[data-test-sidebar]');
    if(!sheet){sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href=new URL('./panel.css',import.meta.url).href;sheet.dataset.testSidebar='';document.head.appendChild(sheet);}
  },[]);
  useEffect(()=>{
    const id=p?.live?p.live.field+':'+p.live.round:null;
    if(id && id!==lastFight.current)choose('range');
    lastFight.current=id;
  },[p?.live?.field,p?.live?.round]);
  useEffect(()=>{
    const key=e=>{
      if(e.metaKey || e.ctrlKey || e.altKey || e.repeat)return;
      if(e.key==='Escape' && open){e.preventDefault();e.stopImmediatePropagation();toggle(false);return;}
      if(e.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName))return;
      if(e.code==='Backquote' && !actionForKey(e,settingsStore.get()?.keys)){e.preventDefault();e.stopImmediatePropagation();toggle(!open);}
      else if(open && (page==='ops' || page==='items') && e.key==='/'){e.preventDefault();input.current?.focus();}
    };
    window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true);
  },[open,page]);
  async function send(cmd,args) {
    try{await net.request('g.test',{cmd,...(args?{args}:{})});return true;}
    catch(e){
      const code=e?.code || e?.error, msg=code==='RATE'?'点得太快，请稍等一下':code==='WRONG_PHASE'?'当前阶段不能改，结束后再试':
        code==='NOT_HOST' || code==='SPECTATOR'?'当前没有操作权限':cmd==='nextRound'?'没有这个回合':code==='SOLD_OUT'?'装备库存不足':'操作未完成，请稍后再试';
      toast(t(msg),'error');return false;
    }
  }
  if(!mine || !pub)return null;
  const battle=fighting.has(pub.phase),blocked=battle || ['LOBBY','RESULT'].includes(pub.phase);
  const queued=!!p?.round || (p && (p.live ? p.mode!==p.live.mode : p.mode!=='off'));
  return html`<aside class=${'tsb'+(open?' tsb-open':'')} aria-label=${t('测试面板')} data-testid="test-console">
    <nav class="tsb-rail" onClickCapture=${e=>{if(swiped.current){swiped.current=false;e.stopPropagation();e.preventDefault();}}}
      onPointerDown=${e=>{swiped.current=false;drag.current=[e.clientX,e.clientY];}} onPointerUp=${e=>{
      if(drag.current==null)return;const dx=e.clientX-drag.current[0],dy=e.clientY-drag.current[1];drag.current=null;
      // touch: swipe the icon strip left to open the right-hand drawer, right to close it (same drawer as on desktop)
      if(e.pointerType!=='mouse' && Math.abs(dx)>35 && Math.abs(dx)>Math.abs(dy)){swiped.current=true;toggle(dx<0);}
    }} onPointerCancel=${()=>{drag.current=null;}}>
      <button class="tsb-badge" aria-expanded=${open} onClick=${()=>toggle(!open)}>${t('测试')}</button>
      ${pages.map(([key,label,path])=>html`<button title=${t(label)} aria-label=${t(label)} aria-pressed=${key===page && open} onClick=${()=>{choose(key);toggle(true);}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d=${path}/></svg></button>`)}
    </nav>
    ${open && html`<div class="tsb-body"><header><h2>${t(pages.find(r=>r[0]===page)[1])}</h2>
      <button aria-label=${t('收起')} onClick=${()=>toggle(false)}>×</button></header>
      ${queued && html`<div class="tsb-pending"><small>${t('下回合')}</small>
        ${!!p.round && html`<button disabled=${!host} onClick=${()=>send('nextRound',{round:0})}>${t('第 {n} 回合',{n:p.round})} ×</button>`}
        ${(p.live?p.mode!==p.live.mode:p.mode!=='off') && html`<button onClick=${()=>send('practice',{mode:p.live?.mode || 'off'})}>${t(p.mode==='off'?'关闭木桩':'木桩测伤')} ×</button>`}</div>`}
      ${battle && page!=='range' && html`<small class="tsb-hint">${t('战斗中，结束后可修改')}</small>`}
      ${page==='status' ? html`<${Status} pub=${pub} mine=${mine} p=${p} host=${host} disabled=${blocked} send=${send}/>` :
        page==='range' ? html`<${Range} p=${p} send=${send}/>` : page==='bonds'? html`<${Bonds} mine=${mine} modern=${!!p} disabled=${blocked} send=${send} input=${input}/>` :
        html`<${Catalogue} key=${page} op=${page==='ops'} disabled=${blocked} send=${send} input=${input}/>`}</div>`}</aside>`;
}
