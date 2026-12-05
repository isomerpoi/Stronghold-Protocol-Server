import { t } from '/client-shared/i18n.js';
import { readStickerFavorites, toggleStickerFavorite, sortStickerFavorites } from '/js/ui/stickerFavorites.js';
import { roomCounts as federationRooms } from '/js/federation.js';
import { recruitRoomLabel } from '/js/ui/recruitStatus.js';
import { mountAccountButton, startAccounts, decorateChatName, timeoutSignal, currentAccount, onAccountChange, ensureAccountBound } from '/js/ui/accounts.js';
import { isOwnerName, decorateOwnerName } from '/js/ui/ownerName.js';
import { net } from '/js/net.js';
import { store, selectRoute } from '/js/store.js';
const BASE = '/community-emotes/';
const chatTimeFormat = new Intl.DateTimeFormat('zh-CN', { timeZone:'Asia/Shanghai', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' });
const chatDateFormat = new Intl.DateTimeFormat('zh-CN', { timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit' });
// Show the original server send time, including when old messages are loaded.
function appendMessageTimestamp(element, value) {
  const stamp = Number(value), date = new Date(stamp);
  if (!Number.isFinite(stamp) || stamp <= 0 || !Number.isFinite(date.getTime())) return;
  const time = document.createElement('time');
  time.className = 'community-chat__time';
  time.dateTime = date.toISOString();
  time.textContent = chatTimeFormat.format(date);
  time.title = `北京时间 ${chatDateFormat.format(date)} ${time.textContent}`;
  time.style.whiteSpace = 'nowrap';
  element.append(document.createTextNode(' · '), time);
}

let manifestPromise;
export const stickerManifest = () => manifestPromise ||= fetch(BASE+'manifest.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('表情暂不可用');return r.json();}).catch(e=>{manifestPromise=null;throw e;});
export function stickerImage(id, manifest, { preview = false } = {}) {
  const item = manifest.find(s=>s.id===id);
  if (!item) return null;
  /* WEBP-PREF: animated WebP is ~77% smaller than the GIF; a browser that cannot decode it
     keeps using the GIF, and a failed load falls back to the local copy as before. */
  const WEBP_OK = typeof document!=='undefined' && (() => { try { return document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'); } catch { return false; } })();
  const localRaw = BASE + (preview && item.preview ? item.preview : item.file);
  const webpName = (!preview && WEBP_OK && typeof item.fileWebp === 'string' && item.fileWebp) ? item.fileWebp.split('/').pop() : '';
  const localWebp = webpName ? `${BASE}webp/${webpName}` : '';
  const local = localWebp || localRaw;
  const remote = (preview && item.preview) ? item.cdnPreview
    : (WEBP_OK && typeof item.fileWebp==='string' && item.fileWebp ? item.fileWebp : item.cdnFile);
  const image = document.createElement('img');
  image.alt=item.name; if (preview) image.loading='lazy'; image.decoding='async'; image.className='community-sticker';
  image.referrerPolicy='no-referrer';
  const fallbacks = [localWebp, localRaw].filter(Boolean);
  let fbIdx = 0;
  image.onerror=()=>{
    while (fbIdx < fallbacks.length) {
      const next = new URL(fallbacks[fbIdx++], location.href).href;
      if (image.src !== next) { image.src = next; return; }
    }
    image.onerror = null;
  };
  const RAINFALL_EMOTE_BASE = '/community-emotes/';
  const RAINFALL_WEBP_BASE = '/community-emotes-webp/';
  const HK_EMOTE_BASE = 'https://disabled.invalid/community-emotes/';
  const WEBP_EMOTE_BASE = 'https://disabled.invalid/community-emotes-webp/';
  const emoteHostOk = typeof remote==='string' && (
    remote.startsWith(RAINFALL_EMOTE_BASE) ||
    remote.startsWith(RAINFALL_WEBP_BASE) ||
    remote.startsWith(HK_EMOTE_BASE) ||
    remote.startsWith(WEBP_EMOTE_BASE)
  );
  image.src = emoteHostOk ? remote : local;
  return image;
}
function refreshStickerGrid(grid) {
  const favorites = readStickerFavorites();
  const cells = [...grid.children];
  const original = cells.sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
  for (const cell of sortStickerFavorites(original, favorites, cell => cell.dataset.sticker)) {
    const on = favorites.has(cell.dataset.sticker);
    const star = cell.querySelector('.community-sticker-favorite');
    star.setAttribute('aria-pressed', String(on));
    star.textContent = on ? '★' : '☆';
    star.title = on
      ? t('取消收藏表情：{name}', { name: cell.dataset.name }) : t('收藏表情：{name}', { name: cell.dataset.name });
    star.setAttribute('aria-label', star.title);
    grid.append(cell); // Move existing cells: no image reload or extra manifest request.
  }
}
function refreshStickerPickers() {
  document.querySelectorAll('.community-stickers[data-favorites]').forEach(refreshStickerGrid);
}
if (typeof window !== 'undefined') window.addEventListener('storage', refreshStickerPickers);

export async function mountStickerPicker(container, onSend) {
  const manifest = await stickerManifest();
  const grid = document.createElement('div');
  grid.className = 'community-stickers';
  grid.dataset.favorites = '1';
  manifest.forEach((item, index) => {
    const cell = document.createElement('div');
    cell.className = 'community-sticker-cell';
    Object.assign(cell.dataset, { sticker: item.id, name: item.name, index: String(index) });
    const send = document.createElement('button');
    send.type = 'button'; send.className = 'community-sticker-send';
    send.title = item.name; send.setAttribute('aria-label', item.name);
    send.append(stickerImage(item.id, manifest, { preview: true }));
    send.addEventListener('click', () => onSend(item.id));
    const star = document.createElement('button');
    star.type = 'button'; star.className = 'community-sticker-favorite';
    star.addEventListener('click', e => {
      e.stopPropagation();
      toggleStickerFavorite(item.id);
      refreshStickerPickers();
    });
    cell.append(send, star); grid.append(cell);
  });
  container.replaceChildren(grid);
  refreshStickerGrid(grid);
}
const activeBubbles = new Map();
export async function showBattleSticker(message) {
  const id=/^\[表情:(s\d{2,4})\]$/.exec(message.text || '')?.[1];
  if (!id || document.hidden || Date.now() - message.time > 5000) return;
  const image=stickerImage(id,await stickerManifest());if(!image)return;
  const state=store.get();if(message.code!==state.room?.code)return;
  const seat=message.seat ?? state.room?.seats?.find(s=>s?.playerId===message.playerId)?.seat;
  const anchor=[...document.querySelectorAll('.team__row')].find(row=>row.querySelector('.team__seat')?.textContent.trim()===`P${seat+1}`);
  if(!anchor)return;
  const previous=activeBubbles.get(message.playerId);if(previous){clearTimeout(previous.timer);previous.element.remove();}
  const bubble=document.createElement('div');bubble.className='community-battle-bubble';bubble.append(image);
  const rect=anchor.getBoundingClientRect();bubble.style.left=Math.min(innerWidth-108,rect.right+8)+'px';bubble.style.top=Math.max(8,Math.min(innerHeight-100,rect.top))+'px';
  document.body.append(bubble);const timer=setTimeout(()=>{bubble.remove();if(activeBubbles.get(message.playerId)?.element===bubble)activeBubbles.delete(message.playerId);},4000);activeBubbles.set(message.playerId,{element:bubble,timer});
}
let lastBattleSticker=0;
export async function sendBattleSticker(id) {
  const state=store.get(),room=state.room;
  if(!room||net.status!=='online')throw Error('请等待房间连接恢复');
  if(Date.now()-lastBattleSticker<1100)throw Error('发送过于频繁，请稍候');
  const manifest=await stickerManifest();if(!manifest.some(s=>s.id===id))throw Error('未知表情');
  lastBattleSticker=Date.now();
  if(room.mode==='coop')return net.request('room.chat',{code:room.code,text:`[表情:${id}]`});
  // Solo has no recipients: retain the same avatar feedback without a room chat broadcast.
  await showBattleSticker({text:`[表情:${id}]`,code:room.code,playerId:state.me.playerId,time:Date.now(),seat:0});
}
export function installRoomStickers(root, input, form, showError) {
  const button=document.createElement('button');button.type='button';button.textContent='表情';button.className='spchat__emoji';button.setAttribute('aria-label','发送表情包');
  const picker=document.createElement('div');picker.className='spchat__stickers';picker.hidden=true;form.before(picker);form.prepend(button);
  let loaded=false,disposed=false;
  button.addEventListener('click',async()=>{picker.hidden=!picker.hidden;if(!loaded&&!picker.hidden){try{await mountStickerPicker(picker,id=>{input.value=`[表情:${id}]`;form.requestSubmit();picker.hidden=true;});loaded=true;}catch(e){showError(e.message);}}});
  let scheduled=false;
  const observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(async()=>{scheduled=false;const bubbles=[...root.querySelectorAll('.spchat__bubble')].filter(el=>!el.dataset.stickerRendered&&/^\[表情:s\d{2,4}\]$/.test(el.textContent));if(!bubbles.length)return;try{const manifest=await stickerManifest();if(disposed)return;for(const bubble of bubbles){const id= /^\[表情:(s\d{2,4})\]$/.exec(bubble.textContent)?.[1];const image=stickerImage(id,manifest);if(image){bubble.dataset.stickerRendered='1';bubble.replaceChildren(image);}}}catch{}});});
  observer.observe(root,{childList:true,subtree:true});return()=>{disposed=true;observer.disconnect();};
}
export function mountCommunityChat() {
  const make=(tag,cls,text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;};
  const root=make('section','community-chat');root.hidden=true;
  const toggle=make('button','community-chat__toggle','大厅聊天');toggle.type='button';toggle.setAttribute('aria-expanded','false');
  const panel=make('div','community-chat__panel');panel.hidden=true;
  const header=make('header','','大厅聊天'), close=make('button','','收起');close.type='button';header.append(close);
  const log=make('div','community-chat__log');log.setAttribute('role','log');
  const hint=make('div','community-chat__hint','大厅聊天连接中…');
  const requirement=make('div','community-chat__hint community-chat__gate','正在核验大厅发言资格…');requirement.setAttribute('role','status');requirement.setAttribute('aria-live','polite');
  const tools=make('div','community-chat__tools'),emoji=make('button','','表情包'),recruit=make('button','','发布组队公告');emoji.type=recruit.type='button';tools.append(emoji,recruit);
  const picker=make('div','community-chat__picker');picker.hidden=true;
  const form=make('form','community-chat__form'),input=make('input','','');input.maxLength=200;input.placeholder='和大厅的博士聊聊…';input.setAttribute('aria-label','大厅聊天消息');
  const send=make('button','','发送');send.type='submit';form.append(input,send);panel.append(header,log,hint,requirement,tools,picker,form);const bar=make('div','community-chat__bar');bar.append(toggle);root.append(panel,bar);startAccounts();document.body.append(root);
  let alive=true,opened=(()=>{try{return localStorage.getItem('sp.lobbyChatOpen')==='1';}catch{return false;}})(),pending=false,lastId=0,historyBusy=false,stickerReady=false;const known=new Set();const recruitRows=new Map();
  const enabled=()=>{const state=store.get();return state.session?.entered && !!state.me?.playerId && selectRoute(state)!=='game';};
  let eligibilityTicket = null;
  async function requestEligibilityProof(){
    try{return await net.request('community.auth');}
    catch(error){if(error.code!=='RATE')throw error;await new Promise(resolve=>setTimeout(resolve,850));return net.request('community.auth');}
  }
  let eligibility = { allowed: false, message: '正在核验大厅发言资格…' }, eligibilityKey = '', eligibilityWho = '', eligibilityChecked = false, eligibilityAt = 0, eligibilityPending = null, eligibilityVersion = 0;
  const identityKey = () => `${store.get().me?.playerId || ''}:${currentAccount()?.id || ''}:${net.status}`;
  const whoKey = () => `${store.get().me?.playerId || ''}:${currentAccount()?.id || ''}`;
  const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const setDis = (el, v) => { if (el.disabled !== v) el.disabled = v; };
  function paintEligibility() {
    setText(requirement, eligibility.message);
    const dis = !eligibility.allowed || pending;
    setDis(input, dis); setDis(send, dis); setDis(emoji, dis);
    const room = store.get().room;
    setDis(recruit, !eligibility.allowed || pending || !room || room.mode !== 'coop' || room.private || room.visibility === 'invite' || room.inMatch);
    if (!eligibility.allowed && eligibilityChecked) picker.hidden = true;
  }
  async function refreshEligibility(force = false) {
    if (!alive || !enabled() || net.status !== 'online') return;
    const key = identityKey(), who = whoKey();
    if (eligibilityPending && key === eligibilityKey) return eligibilityPending;
    if (!force && eligibilityChecked && who === eligibilityWho && Date.now() - eligibilityAt < 60000) return;
    const sameWho = eligibilityChecked && who === eligibilityWho;
    eligibilityKey = key; eligibilityWho = who; eligibilityAt = Date.now(); const version = ++eligibilityVersion;
    eligibilityTicket = null;
    if (!sameWho) { eligibility = { allowed: false, message: '正在核验大厅发言资格…' }; paintEligibility(); }
    if (!currentAccount()) {
      eligibilityChecked = true;
      eligibility = { allowed: false, message: '请先登录账号并累计获得 50 奖杯后再在大厅发言。' }; paintEligibility(); return;
    }
    const task = (async () => {
      try {
        await ensureAccountBound();
        const issuedAt = Date.now(), proof = await requestEligibilityProof();
        const response = await fetch('/community-chat/eligibility', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket: proof.ticket }), signal: timeoutSignal(6000) });
        const data = await response.json();
        if (!response.ok || !data.ok) throw Error(data.error || '发言资格核验暂不可用，请稍后再试。');
        if (version === eligibilityVersion && who === whoKey() && alive) { eligibility = data; eligibilityChecked = true; eligibilityTicket = { ticket: proof.ticket, key, at: issuedAt }; }
      } catch (error) {
        if (version === eligibilityVersion && who === whoKey() && alive && !sameWho) eligibility = { allowed: false, message: error.message || '发言资格核验暂不可用，请稍后再试。' };
      } finally {
        if (version === eligibilityVersion) { eligibilityPending = null; if (alive) paintEligibility(); }
      }
    })();
    eligibilityPending = task; return task;
  }

  function sync(){const vis=enabled();if(root.hidden===vis){root.hidden=!vis;if(!vis)input.blur();}const key=identityKey(),who=whoKey();if(who!==eligibilityWho){eligibilityKey=key;eligibilityWho=who;eligibilityChecked=false;++eligibilityVersion;eligibilityPending=null;eligibility={allowed:false,message:'正在核验大厅发言资格…'};if(vis&&net.status==='online')refreshEligibility(true);}else if(key!==eligibilityKey){eligibilityKey=key;if(vis&&net.status==='online'&&!eligibilityChecked)refreshEligibility(true);}paintEligibility();}
  function open(value){opened=value;try{localStorage.setItem('sp.lobbyChatOpen',value?'1':'0');}catch{}panel.hidden=!value;toggle.setAttribute('aria-expanded',String(value));if(value){const roomPanel=document.querySelector('.spchat__panel');if(roomPanel&&!roomPanel.hidden)document.querySelector('.spchat__fold')?.click();poll();}else input.blur();}
  async function row(msg){
    if(known.has(msg.id))return;known.add(msg.id);while(known.size>80)known.delete(known.values().next().value);
    const entry=make('div','community-chat__row'),name=decorateOwnerName(make('small',''),msg.name);appendMessageTimestamp(name,msg.time);decorateChatName(name,msg.playerId);entry.append(name);
    if(msg.kind==='sticker'){try{const img=stickerImage(msg.sticker,await stickerManifest());if(img)entry.append(img);}catch{entry.append(make('span','','[表情]'));}}
    else {entry.append(make('div','',msg.text));if(msg.kind==='recruit'&&msg.room){const count=make('div','community-chat__room-count','当前人数同步中…');count.style.cssText='font-size:12px;line-height:1.6;color:var(--mint,#67e1ba)';entry.append(count);recruitRows.set(msg.id,{entry,count,ref:{code:msg.room.code,node:msg.room.node||msg.node}});const join=make('button','','加入同盟');join.type='button';join.addEventListener('click',async()=>{join.disabled=true;try{await net.request('room.join',{code:msg.room.code,federationNode:msg.room.node});hint.textContent='已加入同盟';}catch(e){hint.textContent=e.message||'加入失败';}finally{join.disabled=false;}});entry.append(join);}}
    if(!alive)return;log.append(entry);while(log.childElementCount>80)log.firstElementChild.remove();log.scrollTop=log.scrollHeight;
  }
  async function refreshRecruitCounts(){
    for(const [id,row] of recruitRows)if(!row.entry.isConnected)recruitRows.delete(id);
    if(!recruitRows.size)return;
    let directory=null;try{directory=await federationRooms();}catch{}
    if(!alive)return;
    for(const row of recruitRows.values())setText(row.count,recruitRoomLabel(row.ref,directory));
  }
  async function poll(){
    if(!alive||!enabled()||document.hidden||historyBusy||!opened)return;
    if(!eligibilityChecked)refreshEligibility();historyBusy=true;try{const r=await fetch('/community-chat/history?since='+lastId,{cache:'no-store',signal:timeoutSignal(6000)});if(!r.ok)throw Error('大厅聊天暂不可用');const data=await r.json();if(data.lastId<lastId){lastId=0;known.clear();log.replaceChildren();}for(const msg of data.messages)await row(msg);lastId=data.lastId;await refreshRecruitCounts();setText(hint,'大厅互通 · 请友善交流');}catch(e){setText(hint,'大厅连接暂不可用，稍后自动重试');}finally{historyBusy=false;}
  }
  async function post(fields){
    if(pending||net.status!=='online')return;if(!eligibilityTicket||eligibilityTicket.key!==identityKey()||Date.now()-eligibilityTicket.at>=6500)await refreshEligibility(true);if(!eligibility.allowed){paintEligibility();return false;}pending=true;paintEligibility();
    try{const proof=eligibilityTicket;if(!proof||proof.key!==identityKey()||Date.now()-proof.at>=8000)throw Error('发言凭证已更新，请重新发送');if(!proof.ticket)throw Error('请在维护更新后手动刷新');const r=await fetch('/community-chat/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,ticket:proof.ticket}),signal:timeoutSignal(6000)});const data=await r.json();if(!r.ok||!data.ok){if(data.code==='CHAT_TROPHIES_REQUIRED'){eligibility={allowed:false,message:data.error};paintEligibility();}throw Error(data.error||'发送失败');}await row(data.message);await refreshRecruitCounts();picker.hidden=true;hint.textContent='已发送';return true;}catch(e){hint.textContent=e.message||'发送失败，请重试';return false;}finally{pending=false;sync();}
  }
  toggle.addEventListener('click',()=>open(!opened));close.addEventListener('click',()=>open(false));
  emoji.addEventListener('click',async()=>{picker.hidden=!picker.hidden;if(!stickerReady&&!picker.hidden){try{await mountStickerPicker(picker,id=>post({kind:'sticker',sticker:id}));stickerReady=true;}catch(e){hint.textContent=e.message;}}});
  recruit.addEventListener('click',()=>post({kind:'recruit'}));
  form.addEventListener('submit',async e=>{e.preventDefault();const text=input.value.trim();if(text&&await post({kind:'text',text}))input.value='';});
  for(const type of ['keydown','keyup','pointerdown','pointerup','click','wheel','touchstart','touchmove'])root.addEventListener(type,e=>e.stopPropagation());
  const timer=setInterval(poll,4000),unsubscribe=store.subscribe(sync),unsubscribeAccount=onAccountChange(()=>{eligibilityKey='';sync();});sync();open(opened);
  return()=>{alive=false;++eligibilityVersion;clearInterval(timer);unsubscribe();unsubscribeAccount();root.remove();};
}
