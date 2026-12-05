import {CrisisActivityTime} from '/js/ui/crisisSchedule.js';
// 危机合约: pieces shared by ui/crisisEvent.js and ui/crisisPages.js.
import { html } from '/js/ui/components.js';
import { useEffect } from '/vendor/hooks.module.js';

export const CC_MEDIA = '/assets/local/sp-crisis-20261021-a94f75cbeb5d/';
export const CC_UI = CC_MEDIA + 'ui/';
// 弧光作战 (owner 2026-11-05): the art cut from the game's own crisis_v2 atlases (D:/claude/cc4-arclight-ui-20261105/tools/make_web_art.py)
export const CC_ART = '/assets/local/cc4-arclight/';

export function Check() {
  return html`<svg class="cc-check" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.2" /><path d="M5.6 10.2l3 3 6.2-6.6" /></svg>`;
}
export function CloseBtn({ onClick, light = false, dark = false }) {
  return html`<button type="button" class=${`cc-x${light ? ' is-light' : ''}${dark ? ' is-dark' : ''}`} onClick=${onClick} aria-label="关闭"><svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15" /></svg></button>`;
}
export function HelpBtn({ onClick }) {
  return html`<button type="button" class="cc-help" onClick=${onClick} aria-label="说明">?</button>`;
}
export function StatusBar() {
  const s = window.__SP__?.store?.get?.();
  const ping = Math.max(1, Math.round(s?.connection?.ping ?? 42));
  const uid = String(s?.me?.playerId || '1848660287').replace(/\D/g, '').slice(0, 10).padEnd(10, '0');
  return html`<div class="cc-status"><svg viewBox="0 0 12 10" aria-hidden="true"><rect x="0" y="6" width="2.4" height="4"/><rect x="3.2" y="4" width="2.4" height="6"/><rect x="6.4" y="2" width="2.4" height="8"/><rect x="9.6" y="0" width="2.4" height="10"/></svg>${ping}ms<span>UID: ${uid}</span></div>`;
}
/** The coin balance pill (晶化硬币). */
export function CoinPill({ value = 0 }) {
  return html`<div class="cc-coin"><img src=${CC_UI + 'coin.png'} alt="" /><span class="num">${value}</span></div>`;
}

/** A dialog over the page: the dimmed, blurred backdrop spans the screen; the panel sits on its own 1280×720 stage. */
export function StageModal({ onClose, children, cls = '', backdropClose = true }) {
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [onClose]);
  return html`<div class=${`cc-modal ${cls}`}>
    <div class="cc-modal__dim" onClick=${() => backdropClose && onClose()}></div>
    <div class="cc-stage cc-modal__stage">${children}</div>
  </div>`;
}

/** 「危机合约 重燃测试作战」活动说明 (the main page's ? 活动说明). */
export function EventInfo({ onClose, name = '危机合约 重燃测试作战' }) {
  return html`<${StageModal} onClose=${onClose} cls="cc-rules-modal">
    <div class="cc-rules">
      <header>「${name}」活动说明<${CloseBtn} onClick=${onClose} light=${true} /></header>
      <div class="cc-rules__body">
        <h3>■ 活动时间</h3>
        <p><${CrisisActivityTime}/></p>
        <h3>■ 活动说明</h3>
        <p>在危机合约中，可自由选择指标组合，进行战斗挑战。</p>
        <p>指标分为不同难度等级，其中部分指标存在冲突关系；所选指标的等级之和为本次行动的指标总计。达成一定等级挑战后，可开放更多指标。</p>
        <p class="t-note">※ 选择的指标会接入对局；最高纪录保存在本机。</p>
      </div>
    </div>
  <//>`;
}
