/* Mandatory UI manifest gate. This runs before any application ES module resolves. */
(async function () {
  'use strict';
  const script = document.currentScript;
  const root = new URL('./', script.src).href;
  const errorBox = document.getElementById('boot-err');
  const message = text => { if(errorBox) errorBox.textContent = text; };
  let manifest;
  try {
    const response = await fetch(root + 'manifest.json', {cache:'no-cache',signal:AbortSignal.timeout(30000)});
    if(!response.ok) throw new Error('界面资源清单加载失败');
    manifest = await response.json();
    if(manifest.format !== 1 || !manifest.profiles?.web || !manifest.art) throw new Error('界面资源清单格式错误');
    let id = 'web';
    try { const saved=localStorage.getItem('sp.ui-theme.v1'); if(manifest.profiles[saved]) id=saved; } catch {}
    // Self-hosted themes read their optional artwork from the same origin.
    window.__spUI={id,art:new URL(manifest.art,location.origin).href,prepare:async()=>{},formatProgress:()=>'',version:manifest.version,downloadRevision:2,ready:false};
    const profile=manifest.profiles[id];
    document.documentElement.dataset.uiTheme=id;
    if(id==='closure') document.documentElement.dataset.acTerminalTheme='ac_s_closur';
    const initialMap=JSON.parse(document.getElementById('ui-original-importmap').textContent);
    Object.assign(initialMap.imports,manifest.sharedImports,profile.imports);
    const im=document.createElement('script');im.type='importmap';im.textContent=JSON.stringify(initialMap);document.head.append(im);
    await Promise.all(profile.css.map(path => new Promise((resolve,reject)=>{
      const original=path.original && [...document.querySelectorAll('link[rel="stylesheet"]')].find(l=>new URL(l.href).pathname===path.original);
      const link=document.createElement('link');link.rel='stylesheet';link.href=path.url;link.onload=()=>{original?.remove();resolve();};link.onerror=()=>reject(new Error('界面样式加载失败'));document.head.append(link);
    })));
    window.__spUI.ready=true;message('');
    if(id==='closure') await import('/js/ui/acTerminalTheme.js');
    for(const el of document.querySelectorAll('script[data-ui-module]')) {
      const mod=document.createElement('script');mod.type='module';mod.src=el.dataset.uiModule;if(el.dataset.originalId)mod.id=el.dataset.originalId;document.body.append(mod);
    }
  } catch(error) {
    message((error.message || '界面资源加载失败')+'，刷新重试。');
    const button=document.createElement('button');button.textContent='重新加载';button.onclick=()=>location.reload();errorBox?.append(document.createElement('br'),button);
  }
})();
