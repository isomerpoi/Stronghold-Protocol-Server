import { html } from '/js/ui/components.js';
import { useState } from '/vendor/hooks.module.js';
import { StageModal, CloseBtn } from '/js/ui/crisisShared.js';
import { MODES } from '/js/ui/crisisTags.js';
import { exportSelection, importSelection } from '/js/crisisSelection.js';
import { seedCode } from '/js/crisisSeed.js';

export function CrisisShare({ mode, tags, seed = null, bans = [], season = null, onApply, onClose }) {
  const [input, setInput] = useState(''), [message, setMessage] = useState('');
  let code = '', selectionError = '';
  try { code = exportSelection(mode, tags, { seed, bans, season }); } catch (e) { selectionError = e.message; }
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setMessage('分享码已复制'); }
    catch { setMessage('请选中上方分享码，手动复制'); }
  };
  const apply = () => {
    try { onApply(importSelection(input)); } catch (e) { setMessage(e.message); }
  };
  const extra = [seed ? `开局种子 ${seedCode(seed)}` : '', bans.length ? `BAN 地图 ${bans.length} 张` : ''].filter(Boolean).join('、');
  return html`<${StageModal} onClose=${onClose} cls="cs-share-modal">
    <section class="cs-share-panel" role="dialog" aria-modal="true" aria-label="导入与分享指标">
      <header>导入与分享指标<${CloseBtn} onClick=${onClose} /></header>
      <p>基础难度：绝境模拟。分享码包含单人／四人模式和全部所选指标${extra ? `，以及${extra}` : ''}，不包含通关纪录。</p>
      <label for="cs-export-code">我的指标组合 · ${MODES[mode]}</label>
      <textarea id="cs-export-code" readonly value=${code} placeholder=${selectionError} onFocus=${e => e.currentTarget.select()}></textarea>
      <button type="button" disabled=${!code} onClick=${copy}>复制分享码</button>
      <label for="cs-import-code">导入其他博士的指标组合</label>
      <textarea id="cs-import-code" value=${input} placeholder="粘贴 SPCC1. 开头的分享码或作业码" maxLength=${2048}
        onInput=${e => { setInput(e.currentTarget.value); setMessage(''); }}></textarea>
      <div class="cs-share-note" role="status">${message || (season === 'arc' ? '导入后会替换当前选择，并切换至分享码对应的模式；作业码还会带上开局种子（同样的出怪顺序）。'
        : '导入后会替换当前选择，并切换至分享码对应的模式；作业码还会带上种子与 BAN 地图。')}</div>
      <footer><button type="button" onClick=${onClose}>取消</button><button type="button" disabled=${!input.trim()} onClick=${apply}>导入并应用</button></footer>
    </section>
  <//>`;
}
