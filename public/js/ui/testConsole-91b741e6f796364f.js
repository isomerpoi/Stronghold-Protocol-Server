import { useEffect, useState } from '/vendor/hooks.module.js';
import { html } from '/js/ui/components.js';
import { useStore } from '/js/store.js';
import { t } from '/client-shared/i18n.js';

export function TestMark({class: cls=''}) {
  return html`<span class=${'testmark '+cls} data-testid="test-mark">${t('测试')}</span>`;
}

let modulePromise;
export function TestConsole() {
  const allowed=useStore(s=>{
    if (!s.match.public?.test || !s.me.playerId || !s.match.private?.alive) return false;
    if (s.match.private.playerId !== s.me.playerId) return false;
    if (s.room?.spectators?.some(p=>(p.playerId ?? p)===s.me.playerId)) return false;
    return s.room?.hostId===s.me.playerId || s.room?.voteTest===true;
  });
  const [View,setView]=useState(null);
  const [retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if (!allowed) return;
    let current=true;
    setFailed(false);
    modulePromise ??= import('./testSidebar/panel-5e26f18f8bdaee93.js');
    modulePromise.then(m=>{ if(current) setView(()=>m.Panel); },()=>{
      modulePromise=null;
      if(current) setFailed(true);
    });
    return ()=>{current=false;};
  },[allowed,retry]);
  if (!allowed) return null;
  if (failed) return html`<button class="testmark" onClick=${()=>setRetry(retry+1)}>${t('重新加载测试面板')}</button>`;
  return View ? html`<${View}/>` : null;
}
