import {html} from '/js/ui/components.js';
export const CRISIS_BADGE_ICON='/assets/local/sp-crisis-20261021-a94f75cbeb5d/ui/glyph-record.png';
export function crisisBadgeInfo(profile){
  const b=profile?.crisisBadge;if(!b||!Number.isInteger(b.score)||b.score<0||b.score>1000||!['solo','quad'].includes(b.mode))return null;
  const color=profile?.decoration?.color||'',red=/^#[a-f0-9]{6}$/i.test(color)&&parseInt(color.slice(1,3),16)>=150&&parseInt(color.slice(3,5),16)<110&&parseInt(color.slice(5,7),16)<110;
  return{score:b.score,cls:'sp-crisis-badge'+(color==='crisis-shine'||red||b.score>=(b.mode==='solo'?70:60)?' is-red':''),tip:`危机合约最高通关 ${b.score} 分（${b.mode==='solo'?'单人':'四人'}）；单人 ${b.solo??'—'} / 四人 ${b.quad??'—'}`};
}
export function CrisisNameBadge({profile}){const b=crisisBadgeInfo(profile);return b?html`<span class=${b.cls} title=${b.tip} aria-label=${b.tip}><b>${b.score}</b><img src=${CRISIS_BADGE_ICON} alt="" decoding="async"/></span>`:null;}
export function createCrisisNameBadge(profile){const b=crisisBadgeInfo(profile);if(!b)return null;const span=document.createElement('span');span.className=b.cls;span.title=b.tip;span.setAttribute('aria-label',b.tip);const num=document.createElement('b');num.textContent=String(b.score);const img=document.createElement('img');img.src=CRISIS_BADGE_ICON;img.alt='';img.decoding='async';span.append(num,img);return span;}
