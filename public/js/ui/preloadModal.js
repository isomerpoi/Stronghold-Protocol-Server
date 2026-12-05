import { html, Button, Modal, ProgressBar } from '/js/ui/components.js';
import { useEffect, useState } from '/vendor/hooks.module.js';
import { preloadEngine } from '/js/resources/preload.js';
export { preloadEngine } from '/js/resources/preload.js';
export function usePreloadState() {
  const [, tick] = useState(0);
  useEffect(() => { const off = preloadEngine.subscribe(() => tick(n => n + 1)); tick(n => n + 1); return off; }, []);
  return preloadEngine;
}
export function PreloadPill({onClick}) { const p=usePreloadState();return html`<button class="preload-pill" onClick=${onClick}>${p.entryReady?'资源已连接':'资源预载'}</button>`; }
export function PreloadPanel({attention=false,onAttentionHandled}) {
  const p = usePreloadState();
  const importing = p.status === 'importing';
  const busy = importing || p.warming || p.requiredGuichengWarming;
  const generalReady = p.warmComplete || !!p.cachedProfiles.full;
  const finished = generalReady && p.requiredGuichengReady;
  const onDemandReady = !!p.entryReady && !finished;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { if (finished && !importing) setExpanded(false); }, [finished, importing]);
  useEffect(() => {
    if (attention) { setExpanded(true); onAttentionHandled?.(); }
  }, [attention]);
  const toggle = () => setExpanded(value => !value);
  const groups = [[p.generalProgress, generalReady], [p.requiredGuichengProgress, p.requiredGuichengReady]];
  const activeGroups = groups.filter(([progress, ready]) => ready || progress);
  const count = groups.reduce((n, [progress]) => n + (progress?.count || 0), 0);
  const countTotal = groups.reduce((n, [progress]) => n + (progress?.totalFiles || 0), 0);
  const bytes = activeGroups.reduce((n, [progress, ready]) => n + (ready ? progress?.total || 0 :
    (progress?.cached || 0) + (progress?.inFlight || 0)), 0);
  const total = activeGroups.reduce((n, [progress]) => n + (progress?.total || 0), 0);
  const pct = finished ? 100 : !activeGroups.length ? 0 :
    Math.min(99, Math.floor(100 * (total > 0 ? bytes / total : count / (countTotal || 1))));
  const error = [p.requiredGuichengError, p.warmError].filter(Boolean).join('。');
  const status = finished ? '✅ 完整缓存已就绪' : importing ? '正在导入' : busy ? `${pct}% · 下载中` :
    error ? '可继续下载' : onDemandReady ? '✅ 按需加载已就绪' : (p.status === 'scanning' || p.proving) ? '正在连接…' : count ? '已有部分缓存' : '按需加载';
  return html`<section class=${`title-preload${expanded?' is-expanded':''}${attention?' needs-attention':''}${finished?' is-done':''}`} aria-label="资源预载">
    <style>
      .title-preload{position:absolute;right:16px;bottom:74px;z-index:4;width:264px;padding:0;border:1px solid rgba(81,216,179,.45);background:rgba(9,20,18,.94);box-shadow:0 10px 30px #0005;color:var(--text,#eee);font-size:12px;line-height:1.6;text-align:left;box-sizing:border-box}
      .title-preload.needs-attention{border-color:var(--mint,#51d8b3)}
      .title-preload .resource-toggle{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 12px;border:0;background:transparent;color:inherit;cursor:pointer;font:inherit;text-align:left}
      .title-preload .resource-toggle strong{font-size:13px;color:var(--mint,#51d8b3)}
      .title-preload .resource-toggle span{font-size:11px;color:var(--muted,#bac9c3)}
      .title-preload .resource-toggle:focus-visible{outline:2px solid var(--mint,#51d8b3);outline-offset:-3px}
      .title-preload .resource-body{padding:0 12px 12px;max-height:calc(100dvh - 160px);overflow-y:auto}
      .title-preload .resource-note{margin:0 0 10px;color:var(--mint,#51d8b3)}
      .title-preload .resource-method{display:grid;gap:8px;min-width:0}
      .title-preload .resource-method+.resource-method{border-top:1px solid #ffffff24;margin-top:14px;padding-top:14px}
      .title-preload p{margin:0;color:var(--muted,#bac9c3)}
      .title-preload .btn{font-size:13px;min-height:36px;padding:6px 12px}
      .title-preload input{width:100%;min-width:0;color:inherit;font-size:12px}
      .title-preload .resource-count{display:flex;justify-content:space-between;gap:8px;font-variant-numeric:tabular-nums;font-size:11px}
.title-preload.is-done .resource-toggle{border-color:#4ad9a6;background:rgba(74,217,166,.12)}
      .title-preload.is-done .resource-toggle strong{color:#7ff0c6}
      .title-preload .resource-done{display:flex;align-items:center;gap:8px;margin:0 0 10px;padding:10px 12px;border:1px solid #4ad9a6;border-radius:10px;background:rgba(74,217,166,.14);color:#a9f7db;font-size:13px;font-weight:600;line-height:1.45}
      .title-preload .resource-done b{font-size:17px;line-height:1}
            .title-preload .resource-error{color:#ff9393;overflow-wrap:anywhere;margin-top:8px}
      @media(max-width:1100px){.title-preload{position:fixed;right:12px;bottom:64px;width:248px;max-width:calc(100vw - 24px);z-index:12}.title-preload .resource-body{max-height:calc(100dvh - 134px)}}
      @media(max-height:620px){.title-preload{bottom:54px;width:248px}.title-preload .resource-body{max-height:calc(100dvh - 124px)}}
    </style>
    <button type="button" class="resource-toggle" aria-expanded=${expanded} aria-label=${expanded?'收起资源预载':'展开资源预载'} onClick=${toggle}>
      <strong>资源预载</strong><span>${status} ${expanded?'▾':'▴'}</span>
    </button>
    ${expanded?html`<div class="resource-body">
    <div class="resource-method">
      <${Button} block=${true} disabled=${finished||busy&&!(p.requiredGuichengError&&!p.requiredGuichengWarming)}
        onClick=${()=>p.preloadOnline()}>${finished?'✅ 离线包已就绪 · 无需操作':error?'继续下载离线包':busy?`正在预载离线包 (${pct}%)…`:'手动预载完整包（可选）'}<//>
      <div class="resource-count"><span>${importing?'正在导入':finished?'完整离线缓存已就绪':busy?'正在下载并缓存离线包':onDemandReady?'已开启边玩边缓存，可直接开始游戏':'等待连接在线资源'}</span><span>${importing ? `${p.doneCount} / ${p.totalCount}` : countTotal ? `${count} / ${countTotal}` : ''}</span></div>
      <${ProgressBar} value=${importing && p.totalCount ? Math.floor(100*p.doneCount/p.totalCount) : pct} max=${100} tone="mint" size="md" />
      ${error?html`<p class="resource-error" role="alert">${error}</p>`:null}
      ${p.lastError?html`<p class="resource-error" role="alert">${p.lastError}</p>`:null}
      ${p.workerReady&&!p.entryReady&&!busy&&!error?html`<${Button} block=${true} disabled=${p.proving} onClick=${()=>p.retryAdmission()}>重新验证<//>`:null}
    </div>
    <div class="resource-method">
      <strong>本地导入</strong><p>QQ群：<b>（本地版不提供）</b></p>
      <input type="file" accept=".spresources" disabled=${busy} aria-label="上传资源包" onChange=${e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)p.importFile(file);}} />
      ${p.importFileName?html`<p class="resource-file">资源包：${p.importFileName}</p>`:null}
    </div>
    </div>`:null}
  </section>`;
}
export function PreloadModal({open,onClose}) {return html`<${Modal} open=${open} onClose=${onClose} title="资源预载"><${PreloadPanel}/><//>`;}
export function RequiredPreload(){return null;}
