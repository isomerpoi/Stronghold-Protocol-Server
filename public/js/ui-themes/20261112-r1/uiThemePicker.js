import { useRef, useState } from '/vendor/hooks.module.js';
import { html, Icon, Modal } from '/js/ui/components.js';

const options = [
  { id: 'lime', name: '直到大地变成一颗酸橙', src: '/js/ui-themes/20261112-r1/lime/art/thumbnail.webp' },
  { id: 'acid', name: '酸性艺术', src: '/js/ui-themes/20261112-r1/acid/art/thumbnail.webp' },
  { id: 'yxss', name: '月行水上', src: '/js/ui-themes/20261112-r1/yxss/art/thumbnail.webp' },
  { id: 'zsxj', name: '众生行记', src: '/js/ui-themes/20261112-r1/zsxj/art/thumbnail.webp' },
  { id: 'initial', name: '卫戍协议终端', image: 'thumbnail_ac_n_initial.png' },
  { id: 'ursus', name: '乌萨斯齐心团', image: 'thumbnail_ac_n_iron.png', locked: true },
  { id: 'closure', name: '“全能的”可露希尔', image: 'thumbnail_ac_s_closur.png' },
  { id: 'web', name: '网页原版' },
];
export function UIThemeButton() {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(() => window.__spUI.id);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const download=useRef(null);
  const active = window.__spUI.id;
  const art = name => window.__spUI.art + 'selector/' + name;
  const apply = async () => {
    if (choice === active || busy) return;
    setBusy(true); setStatus('正在准备界面资源…');
    download.current=new AbortController();
    try {
      await window.__spUI.prepare(choice, (done,total,p) => setStatus(window.__spUI.formatProgress?.(done,total,p) || `正在准备界面资源 ${done}/${total}`), {signal:download.current.signal});
      localStorage.setItem('sp.ui-theme.v1', choice);
      location.reload();
    } catch (error) { setStatus(error.name==='AbortError'?'已暂停，已下载的资源会保留':error.message || '加载失败，请重试'); setBusy(false); }
  };
  return html`<div class="ui-theme-control">
    <button type="button" class="ui-theme-entry" onClick=${() => {setChoice(active); setStatus(''); setOpen(true);}}>
      <${Icon} name="settings"/><span>UI 切换</span>
    </button>
    ${open ? html`<${Modal} open=${true} title="UI 切换" onClose=${busy ? undefined : () => setOpen(false)} class="ui-theme-modal">
      <div class="ui-theme-picker">
        <div class="ui-theme-heading">界面主题<span>⌄⌃</span></div>
        <div class="ui-theme-options" role="radiogroup" aria-label="界面主题">
          ${options.map(o => html`<button type="button" key=${o.id} role="radio" aria-checked=${choice === o.id}
            disabled=${!!o.locked || busy} aria-label=${o.name + (o.locked ? '，尚未开放' : '')}
            class=${`ui-theme-card${o.locked ? ' is-locked' : ''}${choice === o.id ? ' is-selected' : ''}${o.image || o.src ? '' : ' is-web'}`}
            onClick=${() => setChoice(o.id)}>
            ${o.image || o.src ? html`<img class="ui-theme-card__art" src=${o.src || art(o.image)} alt="" loading="eager" draggable="false"/>` : null}
            <span class="ui-theme-card__name">${o.name}</span>
            ${o.locked ? html`<span class="ui-theme-card__lock"><img src=${art('variant_skin_lock_icon.png')} alt=""/></span>` : null}
            ${active === o.id ? html`<img class="ui-theme-card__applied" src=${art('variant_skin_applied_icon.png')} alt="使用中"/>` : null}
          </button>`)}
        </div>
        <p class="ui-theme-status" role="status">${status || (choice === active ? '当前使用' : '应用后重新载入界面')}</p>
        <button type="button" class="ui-theme-apply" onClick=${apply} disabled=${busy || choice === active}>${busy ? '加载中…' : choice === active ? '已应用' : '应用主题'}</button>
        ${busy ? html`<button type="button" class="ui-theme-pause" onClick=${() => download.current?.abort()}>暂停下载</button>` : null}
      </div>
    <//>` : null}
  </div>`;
}
