import { useEffect, useState } from '/vendor/hooks.module.js';
import { store, createStore, useStore } from '/js/store.js';
import { currentAccount, onAccountChange } from '/js/ui/accounts.js';
import { accountApi } from '/js/ui/cloudStats.js';
import { html, Button, TextField, Spinner, confirmDialog } from '/js/ui/components.js';
import { toast } from '/js/ui/toasts.js';
import { t } from '/client-shared/i18n.js';
export const blacklistStore=createStore({owner:null,blocked:[],loaded:false,error:null});
let pending=null;
export async function refreshBlacklist(){
  const account=currentAccount();if(!account){blacklistStore.set({owner:null,blocked:[],loaded:false,error:null});return null}
  if(pending?.id===account.id)return pending.promise;
  const promise=accountApi('blacklist').then(data=>{if(currentAccount()?.id===account.id)blacklistStore.set({owner:account.id,blocked:data.blocked||[],loaded:true,error:null});return data}).catch(error=>{if(currentAccount()?.id===account.id)blacklistStore.set({error:error.message});return null}).finally(()=>{if(pending?.promise===promise)pending=null});pending={id:account.id,promise};return promise;
}
onAccountChange(()=>{blacklistStore.set({owner:null,blocked:[],loaded:false,error:null});refreshBlacklist()});
export function isBlacklisted(pid,profile){const s=blacklistStore.get();return s.owner===currentAccount()?.id&&s.blocked.some(a=>a.playerIds?.includes(pid)||(profile&&a.name===profile.name&&String(a.tag)===String(profile.tag)))}
export async function addBlacklist(target,label=''){
  const owner=currentAccount()?.id;if(!owner)throw Error(t('请先登录账号'));
  if(!(await confirmDialog({title:t('加入黑名单'),text:t('将 {name} 加入黑名单？此账号将无法加入你创建的房间，可在黑名单管理中解除。',{name:label||t('该玩家')}),danger:true,okText:t('拉黑')})))return false;
  if(currentAccount()?.id!==owner)throw Error(t('账号已切换，请重新操作'));
  const id=owner,data=await accountApi('blacklist/add',{body:target});if(currentAccount()?.id===id)blacklistStore.set({owner:id,blocked:data.blocked||[],loaded:true,error:null});toast(t('已加入黑名单，对方将无法加入你创建的房间'),'success');return true;
}
export async function removeBlacklist(accountId){const id=currentAccount()?.id,data=await accountApi('blacklist/remove',{body:{accountId}});if(currentAccount()?.id===id)blacklistStore.set({owner:id,blocked:data.blocked||[],loaded:true,error:null});toast(t('已解除黑名单'),'success');return true}
export function BlacklistManager(){
 const state=useStore(s=>s,Object.is,blacklistStore),[login,setLogin]=useState(''),[busy,setBusy]=useState(null),[error,setError]=useState(null);
 useEffect(()=>{refreshBlacklist()},[]);
 const run=async(key,fn)=>{if(busy)return;setBusy(key);setError(null);try{await fn()}catch(e){setError(e.message)}finally{setBusy(null)}};
 return html`<section class="blacklist-manager" data-testid="blacklist-manager"><p>${t('黑名单按账号保存，所有区服通用。名单中的账号不能加入你创建的房间。有黑名单时，入房者必须登录；现有对局不会因此踢人。')}</p>
  <div class="fr__add"><${TextField} value=${login} placeholder=${t('名字#编号')} maxLength=${30} onInput=${setLogin}/><${Button} variant="danger" disabled=${!login.trim()||!!busy} onClick=${()=>run('add',async()=>{if(await addBlacklist({login:login.trim()},login.trim()))setLogin('')})}>${t('加入黑名单')}<//></div>
  ${error||state.error?html`<p role="alert" class="blacklist-error">${error||state.error}</p>`:null}
  ${!state.loaded&&!state.error?html`<${Spinner} size="sm"/>`:null}
  <ul class="fr__list">${state.blocked.map(a=>html`<li key=${a.id} class="frow"><span class="frow__who"><b class="frow__name">${a.name}<span class="acct-tag">#${a.tag}</span></b><small>${t('不能加入你创建的房间')}</small></span><${Button} size="sm" disabled=${!!busy} loading=${busy===a.id} onClick=${()=>run(a.id,()=>removeBlacklist(a.id))}>${t('解除拉黑')}<//></li>`)}</ul>
  ${state.loaded&&!state.blocked.length?html`<p class="fr__empty">${t('黑名单为空')}</p>`:null}</section>`;
}
