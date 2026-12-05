// js/ui/demoMenu.js — 录像 (replays): the title screen's entry to the local match recordings (demo/recorder.js keeps
// the newest 10 in this browser's IndexedDB). The menu lists them (▶ play / ⬇ save / delete) and opens a .spdemo file
// through a file picker — the only way in on a phone, where the page-wide drag-and-drop (demo/player.js) cannot happen.
// Both demo modules are imported on demand, as the statistics page does, so the title screen loads nothing extra.

import { useEffect, useRef, useState } from '/vendor/hooks.module.js';
import { html, Button, Modal } from '/js/ui/components.js';
import { t } from '/client-shared/i18n.js';

const RECORDER = '/js/demo/recorder.js';
const PLAYER = '/js/demo/player.js';

const mmss = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const when = (ts) => {
  try {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch { return ''; }
};

/** The 录像 trigger: sits where 玩法说明 was on the title screen. */
export function DemoButton({ class: cls, size = 'sm', variant = 'ghost', square = false }) {
  const [open, setOpen] = useState(false);
  return html`<${Button} variant=${variant} size=${size} icon="play" square=${square} class=${cls}
      onClick=${() => setOpen(true)} title=${t('对局录像')} aria-label=${t('对局录像')}>${square ? null : t('录像')}<//>
    <${DemoModal} open=${open} onClose=${() => setOpen(false)} />`;
}

function DemoModal({ open, onClose }) {
  const [list, setList] = useState(null);   // null: loading
  const [busy, setBusy] = useState(null);
  const fileRef = useRef(null);

  const reload = () => import(RECORDER).then((m) => m.listDemos()).then((l) => setList(l || [])).catch(() => setList([]));
  useEffect(() => { if (open) { setList(null); void reload(); } }, [open]);

  const play = async (meta) => {
    setBusy(meta.id);
    try {
      const [r, p] = await Promise.all([import(RECORDER), import(PLAYER)]);
      const full = await r.loadDemo(meta);
      onClose();
      p.startReplay(full);
    } catch { alert(t('这个录像无法播放')); } finally { setBusy(null); }
  };
  const save = async (meta) => {
    setBusy(meta.id);
    try { await (await import(RECORDER)).saveDemo(meta); } catch {} finally { setBusy(null); }
  };
  const remove = async (meta) => {
    setBusy(meta.id);
    try { await (await import(RECORDER)).deleteDemo(meta.id); await reload(); } catch {} finally { setBusy(null); }
  };
  const pick = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.spdemo$/i.test(file.name)) { alert(t('请选择 .spdemo 录像文件')); return; }
    try { const p = await import(PLAYER); onClose(); await p.openDemoFile(file); } catch { alert(t('这个录像文件无法打开')); }
  };

  return html`<${Modal} open=${open} title=${t('对局录像')} micro="REPLAYS" onClose=${onClose} width="min(520px, 94vw)">
    <p class="t-lo" style="margin:0 0 10px">${t('本机保留最近 10 局。新版录像包含你当时的商店、阵容和操作，点「保存」可导出给训练者。')}</p>
    ${list === null ? html`<p class="t-lo">${t('正在读取…')}</p>`
      : !list.length ? html`<p class="t-lo">${t('还没有录像 —— 打完一局后会出现在这里。')}</p>`
      : html`<ul style="list-style:none;margin:0 0 12px;padding:0;display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto">
        ${list.map((m) => html`<li key=${m.id} style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 8px;border:1px solid #45bd9944;border-radius:6px">
          <span style="flex:1 1 140px;min-width:0">${when(m.startedAt)} <span class="t-lo">· ${mmss(m.durationMs)}</span></span>
          <${Button} size="sm" variant="primary" icon="play" loading=${busy === m.id} onClick=${() => play(m)}>${t('播放')}<//>
          <${Button} size="sm" disabled=${busy === m.id} onClick=${() => save(m)}>${t('保存')}<//>
          <${Button} size="sm" variant="ghost" disabled=${busy === m.id} onClick=${() => remove(m)}>${t('删除')}<//>
        </li>`)}
      </ul>`}
    <input ref=${fileRef} type="file" style="display:none" onChange=${pick} />
    <${Button} block=${true} icon="box" onClick=${() => fileRef.current && fileRef.current.click()}>${t('打开录像文件（.spdemo）')}<//>
  <//>`;
}

/** Only shown by a finished match, after its local IndexedDB writes complete. */
export function DemoDownload({ statsId }) {
  const [meta, setMeta] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setMeta(null); setFailed(false);
    const update = () => import(RECORDER).then(m => m.demoMetaById(statsId)).then(m => { if (live) setMeta(m); }).catch(() => { if (live) setMeta(null); });
    void update();
    window.addEventListener('sp-demo-ready', update);
    return () => { live = false; window.removeEventListener('sp-demo-ready', update); };
  }, [statsId]);
  if (!meta) return null;
  if (meta.failed) return html`<span class="demo-download" role="status">${t('本机空间不足，录像未保存')}</span>`;
  const download = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setFailed(false);
    try { if (!await (await import(RECORDER)).saveDemo(meta)) setFailed(true); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return html`<div class="demo-download" style="position:fixed;right:max(12px,env(safe-area-inset-right));top:max(12px,env(safe-area-inset-top));z-index:3000;max-width:calc(100vw - 24px);padding:8px 12px;background:#0c201cee;border:1px solid #45bd9966;font:14px/1.4 system-ui;color:#9fe8d2">
    <a href="#" onClick=${download} aria-disabled=${busy} title=${t('录像保存在本机，不上传服务器')} style="color:inherit;text-decoration:underline">${busy ? t('正在生成 Demo…') : t('下载本局 Demo')}</a>
    ${failed ? html`<span role="status"> · ${t('下载失败，请重试')}</span>` : null}
  </div>`;
}
