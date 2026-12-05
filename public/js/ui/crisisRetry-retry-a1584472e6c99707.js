import {useEffect,useState} from '/vendor/hooks.module.js';
import {html,Button,confirmDialog} from '/js/ui/components.js';
import {toast,toastError} from '/js/ui/toasts.js';
import {net} from '/js/net.js';
import {store,useStore,emptyMatch,isSpectating} from '/js/store.js';
import {C2S} from '/client-shared/protocol.js';

const uuid=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s);
C2S['room.crisisRestart']={run:uuid,vote:s=>s===''||uuid(s),agree:v=>typeof v==='boolean'};

store.subscribe((s,prev)=>{
  const old=prev?.room?.crisisRestart, next=s.room?.crisisRestart;
  if(!old || !next || s.replaying || s.room.code!==prev.room.code)return;
  if(old.id!==next.id){
    // The room stays open, so the normal lobby-to-match reset doesn't run.
    store.set({match:emptyMatch(),ticker:[],emotes:[]});
    toast('已按原合约重新开始','success');
  }else if(old.proposal && !next.proposal)toast('重开投票已结束，本局继续');
});
function available(s){
  const r=s.room,id=s.me?.playerId;
  return !s.replaying && r?.inMatch && !s.match?.result && s.match?.public?.phase!=='RESULT'
    && !isSpectating(r,id) && r.seats?.some(p=>p?.playerId===id && !p.left && !p.isBot)
    ? r.crisisRestart || null : null;
}
async function submit(state,agree){
  try{
    await net.request('room.crisisRestart',{run:state.id,vote:state.proposal?.id||'',agree});
    return true;
  }catch(e){
    if(e.code==='BAD_TARGET'||e.code==='WRONG_PHASE')toast('对局或投票已经变化，请重新查看','warn');
    else if(e.code==='NOT_READY')toast('请等所有队员在线后再重开','warn');
    else toastError(e);
    return false;
  }
}
export function RestartButton({onSent,large=false}){
  const state=useStore(available);
  const [busy,setBusy]=useState(false);
  if(!state||state.proposal)return null;
  const multi=state.need>1;
  async function ask(){
    if(busy)return;
    if(state.problem){toast(state.problem,'warn');return}
    setBusy(true);
    try{
      const ok=await confirmDialog({title:multi?'发起重开投票？':'重新开始危机合约？',
        text:'将清空本局进度，保留房间、队伍和合约配置，从开局重新选择。'+(multi?'所有真人队员须在 30 秒内同意。投票期间对局继续。':''),
        okText:multi?'发起投票':'确认重开',cancelText:'取消'});
      if(ok && available(store.get())?.id===state.id && await submit(state,true))onSent?.();
    }finally{setBusy(false)}
  }
  return html`<${Button} variant="ice" size=${large?'lg':'md'} icon="refresh" disabled=${busy} onClick=${ask} data-testid="crisis-restart">重新开始<//>`;
}
export function RestartVote(){
  const state=useStore(available),me=useStore(s=>s.me?.playerId),seats=useStore(s=>s.room?.seats);
  const vote=state?.proposal;
  const [,tick]=useState(0),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!vote)return;
    const timer=setInterval(()=>tick(n=>n+1),500);
    return ()=>clearInterval(timer);
  },[vote?.id]);
  if(!vote)return null;
  const left=Math.max(0,Math.ceil((vote.until-net.serverNow())/1000));
  const name=seats.find(p=>p?.playerId===vote.by)?.name||'队友',yes=vote.yes.includes(me);
  const choose=async agree=>{if(busy)return;setBusy(true);try{await submit(state,agree)}finally{setBusy(false)}};
  return html`<aside role="group" aria-label="重开投票" data-testid="crisis-vote"
      style="position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:11000;max-width:94vw;box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:8px 12px;border-left:3px solid #ffc04a;color:#fff;background:#121820f7;box-shadow:0 3px 16px #0008;pointer-events:auto;font-size:14px;line-height:1.45">
    <div style="min-width:0;max-width:45vw">
      <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${name} 提议重新开始 · ${vote.yes.length}/${state.need} · ${left} 秒</div>
      <small style="color:#ffd582">全员同意后清空进度，按原合约重开</small>
    </div>
    ${!yes?html`<${Button} variant="ice" style="min-height:40px;white-space:nowrap" disabled=${busy||!left} onClick=${()=>choose(true)}>同意重开<//>`:null}
    <${Button} variant="secondary" style="min-height:40px;white-space:nowrap" disabled=${busy||!left} onClick=${()=>choose(false)}>${yes?'撤回':'拒绝'}<//>
  </aside>`;
}
