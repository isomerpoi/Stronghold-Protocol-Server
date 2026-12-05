import {html,MicroLabel} from '/js/ui/components.js';
import {useStore} from '/js/store.js';
import {bondHighlightStore,setBondHighlight} from '/js/ui/bondHighlightPrefs.js';
import {t,tc} from '/client-shared/i18n.js';
export function BondHighlightSetting(){
  const enabled=useStore(s=>s.enabled,Object.is,bondHighlightStore);
  return html`<div class="set-row" data-testid="bond-shop-highlight-setting"><span class="set-row__label">${t('盟约干员高亮')}<${MicroLabel}>BOND HINTS<//></span>
    <button type="button" class=${`set-toggle${enabled?' is-on':''}`} role="switch" aria-label=${t('盟约干员高亮')} aria-checked=${enabled?'true':'false'} onClick=${()=>setBondHighlight(!enabled)}><i></i><span>${enabled?tc('toggle','开启'):tc('toggle','关闭')}</span></button></div>
    <p class="set-hint">${t('在商店右上方“盟约追踪”中自选盟约，用紫色标记商店和奖励中的对应干员。未选择时不高亮，本局禁用的盟约不提示；仅保存在当前设备。')}</p>`;
}
