// The coordinator chooses a group/node; all real room operations retain native core authorization.
export function createRegionQueue({net,request,transfer,currentNode,measureNodes,selectedNodeMode,app=()=>globalThis.__SP__,fetcher=globalThis.fetch,notify=error=>window.dispatchEvent(new CustomEvent('sp-federation-error',{detail:error.message}))}){
 let active=null,generation=0;
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const emit=doc=>net._emit('match.status',{t:'match.status',status:doc.phase==='cancelled'?'idle':'searching',mode:doc.settings?.mode||'coop',difficulty:doc.settings?.difficulty||'NORMAL',random:doc.settings?.random===true,elapsed:doc.elapsed||0,matched:doc.matched||0,target:doc.target||4,unified:true});
 const api=async(regionAction,body={})=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
  try{const response=await fetcher('/alliance/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({regionAction,...body}),signal:controller.signal,cache:'no-store'}),doc=await response.json();if(!response.ok||!doc.ok){const error=Error(doc.error||'统一匹配暂不可用');error.code=doc.code||'REGION_ERROR';throw error;}return doc;}finally{clearTimeout(timer);}
 };
 const auth=async()=>{try{return(await request('region.auth')).ticket;}catch(error){if(error.code!=='RATE')throw error;await delay(850);return(await request('region.auth')).ticket;}};
 const stop=async({quiet=false}={})=>{
  const old=active;active=null;generation++;if(!old)return{ok:true};clearTimeout(old.timer);
  const pending=[];if(old.token)pending.push(api('cancel',{token:old.token}).catch(()=>{}));
  if(old.party)pending.push(request('match.cancel').catch(()=>{}));
  if(!quiet)emit({phase:'cancelled'});await Promise.all(pending);return{ok:true};
 };
 const fresh=state=>active===state&&state.generation===generation;
 const complete=async(state,doc)=>{
  let created=null;
  try{
   if(doc.node!==currentNode())await transfer(doc.node);
   if(!fresh(state))return;
   let room=app()?.store.get().room;
   if(doc.role==='host'&&!doc.code){
    if(room)throw Error('当前已有房间，请先退出后再匹配');
    await request('room.create',{...doc.settings,private:false});room=app()?.store.get().room;
    if(!room)throw Error('匹配房间尚未就绪');created=room.code;
    if(!fresh(state)){if(!room.inMatch&&room.hostId===app()?.store.get().me.playerId&&room.seats.filter(Boolean).length===1)await request('room.leave');return;}
    const published=await api('publish',{token:state.token,group:doc.group,ticket:await auth()});doc={...doc,...published};
   }
   if(!doc.code)return;
   room=app()?.store.get().room;
   if(!room)await request('room.join',{code:doc.code,regionQueue:true});
   else if(room.code!==doc.code)throw Error('当前房间已变化，请重新匹配');
   if(!fresh(state))return;
   await api('ack',{token:state.token,group:doc.group,ticket:await auth()});
   if(!fresh(state))return;
   active=null;clearTimeout(state.timer);generation++;
   net._emit('match.found',{t:'match.found',roomCode:doc.code,mode:doc.settings.mode,difficulty:doc.settings.difficulty,random:doc.settings.random,humans:app()?.store.get().room?.seats.filter(Boolean).length||1,unified:true});
  }catch(error){
   if(!fresh(state))return;
   const room=app()?.store.get().room;
   if(room){
    // A successful native join takes precedence if its final acknowledgement was lost.
    if(room.code===doc.code||created===room.code){await stop({quiet:true});net._emit('match.found',{t:'match.found',roomCode:room.code,mode:room.mode,difficulty:room.difficulty,humans:room.seats.filter(Boolean).length});if(created===room.code&&!doc.code)notify(Error('房间已创建，匹配确认暂未完成，可以复制统一房间码邀请队友'));return;}
   }
   const terminal=['BAD_MSG','BAD_TARGET','BLACKLIST','ROOM_STARTED','MAINTENANCE','CONTENT_NOT_READY'].includes(error.code)||String(error.detail||'').startsWith('BLACKLIST:')||String(error.detail||'').includes('DISABLED');
   const update=await api('fail',{token:state.token,group:doc.group,terminal}).catch(()=>null);
   if(terminal||!update){await stop();notify(error);}else emit(update);
  }
 };
 const poll=async state=>{
  if(!fresh(state))return;
  try{
   const extra={};
   if(state.party&&Date.now()-state.refreshed>7000){extra.ticket=await auth();await request('match.queue',{...state.fields,fillBots:false});state.refreshed=Date.now();}
   const doc=await api('status',{token:state.token,...extra});if(!fresh(state))return;state.failures=0;
   if(['cancelled','error','done'].includes(doc.phase)){await stop();if(doc.error)notify(Error(doc.error));return;}
   emit(doc);if(doc.phase==='assigned')await complete(state,doc);
  }catch(error){
   if(!fresh(state))return;
   state.failures++;
   if(error.code==='REGION_EXPIRED'||state.failures>=3){await stop();notify(error);return;}
  }
  if(fresh(state))state.timer=setTimeout(()=>poll(state),1200);
 };
 const start=async fields=>{
  const currentRoom=app()?.store.get().room;
  if(active?.party&&currentRoom?.code===active.partyCode){await request('match.queue',{...fields,fillBots:false});return{ok:true};}
  await stop({quiet:true});const state={generation:++generation,fields,party:!!currentRoom,partyCode:currentRoom?.code,refreshed:Date.now(),failures:0};active=state;
  try{
   if(state.party)await request('match.queue',{...fields,fillBots:false});
   const measurements=await measureNodes(),ticket=await auth();if(!fresh(state))return{ok:true};
   const doc=await api('enqueue',{...fields,ticket,measurements,selected:selectedNodeMode()});state.token=doc.token;
   if(!fresh(state)){await api('cancel',{token:doc.token}).catch(()=>{});return{ok:true};}
   emit(doc);state.timer=setTimeout(()=>poll(state),50);return{ok:true};
  }catch(error){if(fresh(state))await stop();throw error;}
 };
 return{start,stop,api,auth,get active(){return active;}};
}
