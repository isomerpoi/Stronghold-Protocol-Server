import {CrisisNameBadge} from '/js/ui/crisisNameBadge.js';
import { BlacklistManager, refreshBlacklist } from '/js/ui/blacklist.js';
// 好友 (2026-10-14, the owner's request), bound to the accounts service (/accounts/friends — the sidecar's social.mjs):
//   the list with each friend's online state (在线 · 大厅 / 同盟中 / 模拟中, and the server), 获赞, their 成就统计;
//   requests by 名字#编号 here, or from the settlement's team page (a teammate's 加好友); accept / decline / withdraw;
//   邀请 from a room: the friend receives the room key and server within one poll and can join (cross-server too).
// A logged-in page polls every 30 s while visible (the poll is also its own presence); a guest polls nothing.
// <FriendsHost/> (main.js) renders the panel (openFriends()) and the invitation banners; FriendsTile is the lobby's entry.

import { useEffect, useState, useRef } from '/vendor/hooks.module.js';
import { html, Icon, Modal, Button, TextField, Spinner, confirmDialog } from '/js/ui/components.js';
import { AccountNickname, currentAccount, onAccountChange, openAccountPanel, useCurrentAccount } from '/js/ui/accounts.js';
import { accountApi } from '/js/ui/cloudStats.js';
import { NameCardLayer } from '/js/ui/namecards.js';
import { toast } from '/js/ui/toasts.js';
import { net } from '/js/net.js';
import { store, createStore, useStore, selectRoute } from '/js/store.js';
import { enabled as federated, currentNode } from '/js/federation.js';
import { t } from '/client-shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const POLL_MS = 30000;
const NODE_NAMES = { hongkong: '香港1', hongkong2: '香港2', server3: '广州服', server4: '香港3', server5: '上海服', server6: '北京服', server7: '广州新服', server8: '贵阳服' };

/** The shared friends state: the last /accounts/friends answer, the panel, invitations shown / dismissed. */
export const friendsStore = createStore({ data: null, open: false, tab: 'list', seen: [], viewing: null, drawer: false, onCopy: null });

/** Inline glyphs the icon set lacks. */
export const THUMB = 'M2 10h4v11H2zm6 11V10l5-8 1.2.6c.9.5 1.3 1.5 1.1 2.5L14.6 9H20a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21z';
export const ADD_FRIEND = 'M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM2 20c0-3.5 3.1-6 7-6s7 2.5 7 6v1H2zM19 7h2v3h3v2h-3v3h-2v-3h-3v-2h3z';
export const Glyph = ({ d, cls }) => html`<svg class=${cx('fglyph', cls)} viewBox="0 0 24 24" aria-hidden="true"><path d=${d} /></svg>`;

function presenceQuery() {
  const s = store.get();
  const route = selectRoute(s);
  const state = route === 'game' ? 'match' : s.room ? 'room' : 'lobby';
  let node = null;
  try { node = federated ? currentNode() : null; } catch { /* no federation here */ }
  return `friends?state=${state}${node ? `&node=${node}` : ''}`;
}
let polling = null;
export async function refreshFriends() {
  if (!currentAccount()) { friendsStore.set({ data: null }); return null; }
  if (polling) return polling;
  polling = accountApi(presenceQuery())
    .then((d) => { friendsStore.set({ data: d }); return d; })
    .catch(() => null)
    .finally(() => { polling = null; });
  return polling;
}
const applied = (d) => { if (d?.friends) friendsStore.set({ data: d }); return d; };

export function openFriends(tab = 'list') {
  friendsStore.set({ open: true, tab });
  refreshBlacklist();
  refreshFriends();
}
export const closeFriends = () => friendsStore.set({ open: false });

/** The room's empty-seat 邀请: a side drawer of the friends who can join now. onCopy = the room's 复制同盟密钥. */
export function openInviteDrawer(onCopy = null) {
  friendsStore.set({ drawer: true, onCopy });
  refreshFriends();
}
export const closeInviteDrawer = () => friendsStore.set({ drawer: false, onCopy: null });

/** Send a request: { login: '名字#编号' } or { playerId } (a teammate). Toasts the outcome. */
export async function requestFriend(target) {
  const d = applied(await accountApi('friends/request', { body: target }));
  toast(d.friends ? t('已成为好友') : t('好友申请已发送'), 'success');
  return d;
}

/** The badge: requests waiting for me + invitations not yet dismissed. */
export function pendingCount(data, seen) {
  if (!data) return 0;
  const inv = (data.invites || []).filter((v) => !seen.includes(inviteKey(v))).length;
  return (data.incoming || []).length + inv;
}
const inviteKey = (v) => `${v.from?.id}:${v.code}:${v.at}`;

function Ava({ who, size = 'md' }) {
  return html`<span class=${cx('fava', `fava--${size}`)}>${who?.avatar ? html`<img src=${who.avatar} alt="" />` : html`<b>${[...(who?.name || '?')][0]}</b>`}</span>`;
}
function stateText(f) {
  if (!f.online) return t('离线');
  const where = f.node && NODE_NAMES[f.node] ? ` · ${t(NODE_NAMES[f.node])}` : '';
  return (f.state === 'match' ? t('模拟中') : f.state === 'room' ? t('同盟中') : t('大厅')) + where;
}

// ---- the lobby entry ----------------------------------------------------------------------------------------------------

/** The hub's 好友 tile (the left column, under 密钥加入), with the waiting count. */
export function FriendsTile() {
  const { data, seen } = useStore((s) => s, Object.is, friendsStore);
  const n = pendingCount(data, seen);
  const online = (data?.friends || []).filter((f) => f.online).length;
  return html`<button type="button" class="hub-tile hub-tile--friends" onClick=${() => openFriends(data?.incoming?.length ? 'requests' : 'list')}>
    <span class="hub-tile__icon"><${Icon} name="users" /></span>
    <span class="hub-tile__text"><span class="hub-tile__label">${t('好友')}${data ? html`<small class="hub-tile__sub num">${t('{n} 在线', { n: online })}</small>` : null}</span><span class="hub-tile__en">FRIENDS</span></span>
    ${n ? html`<b class="hub-tile__badge num">${n > 99 ? '99+' : n}</b>` : null}
  </button>`;
}

// ---- the panel ----------------------------------------------------------------------------------------------------------

function FriendRow({ f, room, busy, onInvite, onView, onRemove, onWatch }) {
  const canInvite = room && f.online && f.state !== 'match';
  return html`<li class=${cx('frow', f.online && 'is-on', f.card && 'has-nc')}>
    <${NameCardLayer} card=${f.card} />
    <${Ava} who=${f} />
    <span class="frow__who">
      <b class="frow__name"><${AccountNickname} profile=${f} name=${f.name}/><span class="acct-tag">#${f.tag}</span><${CrisisNameBadge} profile=${f}/></b>
      <small class="frow__state"><i class="frow__dot" aria-hidden="true"></i>${stateText(f)}<span class="frow__likes" title=${t('获赞')}><${Glyph} d=${THUMB} />${f.likes || 0}</span></small>
    </span>
    <span class="frow__acts">
      <${Button} size="sm" variant="secondary" disabled=${!f.canWatch || busy === f.id} onClick=${()=>onWatch(f)} title=${f.canWatch?t('观战好友当前房间'):t('好友当前不在可观战房间')}>${t('观战')}<//>
      ${room ? html`<${Button} size="sm" variant=${canInvite ? 'amber' : 'secondary'} disabled=${!canInvite || busy === f.id} onClick=${() => onInvite(f)}
        title=${canInvite ? t('邀请加入当前同盟') : t('好友在线且不在模拟中时可以邀请')}>${t('邀请')}<//>` : null}
      <${Button} size="sm" variant="secondary" onClick=${() => onView(f)} title=${t('查看成就统计')}>${t('成就')}<//>
      <button type="button" class="frow__x" onClick=${() => onRemove(f)} title=${t('删除好友')} aria-label=${t('删除好友')}><${Icon} name="close" /></button>
    </span>
  </li>`;
}

function FriendsPanel() {
  const { data, tab } = useStore((s) => s, Object.is, friendsStore);
  const { me } = useCurrentAccount();
  const room = useStore((s) => (s.room && s.room.mode === 'coop' ? s.room : null));
  const [login, setLogin] = useState('');
  const [search, setSearch] = useState(null);
  const [searching, setSearching] = useState(false);
  const searchSequence = useRef(0);
  const lookup = async (query, offset = 0) => {
    const seq = ++searchSequence.current;
    if (!query.trim()) { setSearch(null); setSearching(false); return; }
    setSearching(true);
    try {
      const res = await accountApi('friends/search?q=' + encodeURIComponent(query.trim()) + '&offset=' + offset);
      if (seq !== searchSequence.current) return;
      setSearch(prev => ({ ...res, results: offset && prev ? [...prev.results, ...res.results] : res.results }));
    } catch (error) { if (seq === searchSequence.current) setSearch({ results: [], error: error.message }); }
    finally { if (seq === searchSequence.current) setSearching(false); }
  };
  useEffect(() => {
    searchSequence.current++; setSearch(null); setSearching(!!login.trim());
    if (!me || !login.trim()) { setSearching(false); return; }
    const timer = setTimeout(() => lookup(login), 350);
    return () => { clearTimeout(timer); searchSequence.current++; };
  }, [login, me?.id]);
  const [busy, setBusy] = useState(null);
  useEffect(() => { refreshFriends(); const id = setInterval(refreshFriends, 10000); return () => clearInterval(id); }, []);
  const run = async (key, work) => {
    setBusy(key);
    try { applied(await work()); } catch (err) { toast(err?.detail?.startsWith('FRIEND_WATCH:') ? err.detail.slice(13) : err?.message || t('操作失败'), 'error'); } finally { setBusy(null); }
  };
  const add = () => run('add', async () => { const d = await requestFriend({ login: login.trim() }); setLogin(''); return d; });
  const respond = (r, accept) => run(r.id, () => accountApi('friends/respond', { body: { id: r.id, accept } }));
  const remove = async (f, text) => {
    if (text && !(await confirmDialog({ title: t('删除好友'), text, danger: true, okText: t('删除') }))) return;
    run(f.id, () => accountApi('friends/remove', { body: { id: f.id } }));
  };
  const invite = (f) => {
    let node = null;
    try { node = federated ? currentNode() : 'hongkong2'; } catch { node = 'hongkong2'; }
    run(f.id, async () => { await accountApi('friends/invite', { body: { id: f.id, code: room.code, node } }); toast(t('已邀请 {name}', { name: f.name }), 'success'); return null; });
  };
  const watch = f => run(f.id, async()=>{
    if(store.get().room)throw Error(t('请先离开当前房间，再观战好友'));
    const d=await accountApi('friends/watch',{body:{id:f.id}}),target=d.target;
    await net.request('room.spectate',{code:target.code,friendPlayerId:target.playerId,federationNode:target.node});
    friendsStore.set({open:false});toast(t('已进入好友观战'),'success');return null;
  });
  const view = (f) => friendsStore.set({ open: false, viewing: f });

  if (!me) {
    return html`<div class="fr fr--guest"><p>${t('登录账号后可以添加好友、查看好友的成就统计并邀请好友加入同盟。')}</p>
      <${Button} variant="primary" onClick=${() => { closeFriends(); openAccountPanel(); }}>${t('登录 / 注册')}<//></div>`;
  }
  // in a room, the friends that can be invited now come first
  const invitable = (f) => !!(room && f.online && f.state !== 'match');
  const friends = (data?.friends || []).slice().sort((a, b) => invitable(b) - invitable(a) || (b.online ? 1 : 0) - (a.online ? 1 : 0));
  const incoming = data?.incoming || [];
  const outgoing = data?.outgoing || [];
  return html`<div class="fr">
    ${tab !== 'blocked' ? html`<div class="fr__add">
      <${TextField} size="md" icon="search" value=${login} placeholder=${t('输入部分名字或编号搜索玩家')} maxLength=${30}
        onInput=${setLogin} onEnter=${() => lookup(login)} />
      <${Button} variant="primary" loading=${searching} disabled=${!login.trim()} onClick=${() => lookup(login)}>${t('搜索')}<//>
    </div>
    ${login.trim() ? html`<section class="fr__search" aria-label=${t('搜索玩家')}>
      <p class="fr__me">${search?.error || (searching && !search ? t('搜索中…') : search ? t('找到 {n} 位玩家', { n: search.total || 0 }) : '')}</p>
      <ul class="fr__list">${(search?.results || []).map(f => {
        const added = data?.friends?.some(x => x.id === f.id);
        const sent = data?.outgoing?.some(x => x.id === f.id);
        return html`<li key=${f.id} class="frow"><${Ava} who=${f} /><span class="frow__who"><b class="frow__name"><${AccountNickname} profile=${f} name=${f.name}/><span class="acct-tag">#${f.tag}</span><${CrisisNameBadge} profile=${f}/></b></span>
          <${Button} size="sm" variant="primary" disabled=${added || sent || !!busy} loading=${busy === f.id}
            onClick=${() => run(f.id, () => requestFriend({ accountId: f.id }))}>${t(added ? '已是好友' : sent ? '已申请' : '加好友')}<//></li>`;
      })}</ul>
      ${search?.nextOffset != null ? html`<${Button} size="sm" loading=${searching} onClick=${() => lookup(login, search.nextOffset)}>${t('加载更多')}<//>` : null}
    </section>` : null}
    ` : null}<p class="fr__me">${t('我的好友编号')}<b class="selectable"><${AccountNickname} profile=${me} name=${me.name}/>#${me.tag}<${CrisisNameBadge} profile=${me}/></b>${data?.likes ? html`<span class="fr__got"><${Glyph} d=${THUMB} />${t('获赞 {n}', { n: data.likes.got })}</span>` : null}</p>
    <nav class="fr__tabs" role="tablist">
      <button type="button" role="tab" aria-selected=${tab === 'list'} class=${cx(tab === 'list' && 'is-on')} onClick=${() => friendsStore.set({ tab: 'list' })}>
        ${t('好友')}<span class="num">${friends.length}</span></button>
      <button type="button" role="tab" aria-selected=${tab === 'requests'} class=${cx(tab === 'requests' && 'is-on')} onClick=${() => friendsStore.set({ tab: 'requests' })}>
        ${t('申请')}${incoming.length ? html`<b class="fr__badge num">${incoming.length}</b>` : null}</button>
      <button type="button" role="tab" aria-selected=${tab === 'blocked'} class=${cx(tab === 'blocked' && 'is-on')} onClick=${() => friendsStore.set({tab:'blocked'})}>${t('黑名单')}</button>
    </nav>
    ${tab === 'blocked' ? html`<${BlacklistManager}/>` : !data ? html`<div class="fr__loading"><${Spinner} size="md" /></div>`
      : tab === 'list' ? (friends.length ? html`<ul class="fr__list">${friends.map((f) => html`<${FriendRow} key=${f.id} f=${f} room=${room} busy=${busy}
          onInvite=${invite} onWatch=${watch} onView=${view} onRemove=${(x) => remove(x, t('确定删除好友 {name}#{tag}？', { name: x.name, tag: x.tag }))} />`)}</ul>`
        : html`<p class="fr__empty">${t('还没有好友：搜索对方的部分名字或编号，或在结算界面给队友点「加好友」。')}</p>`)
      : html`<div class="fr__reqs">
          ${incoming.length ? html`<h4>${t('收到的申请')}</h4><ul class="fr__list">${incoming.map((r) => html`<li key=${r.id} class=${cx('frow', r.card && 'has-nc')}>
            <${NameCardLayer} card=${r.card} /><${Ava} who=${r} /><span class="frow__who"><b class="frow__name"><${AccountNickname} profile=${r} name=${r.name}/><span class="acct-tag">#${r.tag}</span><${CrisisNameBadge} profile=${r}/></b><small>${t('请求添加你为好友')}</small></span>
            <span class="frow__acts"><${Button} size="sm" variant="primary" disabled=${busy === r.id} onClick=${() => respond(r, true)}>${t('接受')}<//>
              <${Button} size="sm" variant="secondary" disabled=${busy === r.id} onClick=${() => respond(r, false)}>${t('拒绝')}<//></span></li>`)}</ul>` : null}
          ${outgoing.length ? html`<h4>${t('已发送')}</h4><ul class="fr__list">${outgoing.map((r) => html`<li key=${r.id} class=${cx('frow', r.card && 'has-nc')}>
            <${NameCardLayer} card=${r.card} /><${Ava} who=${r} /><span class="frow__who"><b class="frow__name"><${AccountNickname} profile=${r} name=${r.name}/><span class="acct-tag">#${r.tag}</span><${CrisisNameBadge} profile=${r}/></b><small>${t('等待对方同意')}</small></span>
            <span class="frow__acts"><${Button} size="sm" variant="secondary" disabled=${busy === r.id} onClick=${() => remove(r)}>${t('撤回')}<//></span></li>`)}</ul>` : null}
          ${!incoming.length && !outgoing.length ? html`<p class="fr__empty">${t('没有待处理的好友申请')}</p>` : null}
        </div>`}
    <p class="fr__note">${room ? t('点好友右侧的「邀请」，对方会在 30 秒内收到加入同盟 {code} 的邀请（在线且不在模拟中的好友可邀请）。', { code: room.code }) + ' ' : ''}${t('好友保存在账号里，所有服务器通用。')}</p>
  </div>`;
}

// ---- invitations ----------------------------------------------------------------------------------------------------------

function Invites() {
  const { data, seen } = useStore((s) => s, Object.is, friendsStore);
  const inMatch = useStore((s) => selectRoute(s) === 'game');
  const list = (data?.invites || []).filter((v) => !seen.includes(inviteKey(v))).slice(-3);
  if (inMatch || !list.length) return null;
  const dismiss = (v) => friendsStore.set((s) => ({ seen: [...s.seen.slice(-50), inviteKey(v)] }));
  const join = async (v) => {
    dismiss(v);
    try {
      await net.request('room.join', { code: v.code, ...(federated ? { federationNode: v.node } : {}) });
    } catch (err) { toast(err?.message || t('加入失败'), 'error'); }
  };
  return html`<div class="finv-host" role="status">${list.map((v) => html`<div key=${inviteKey(v)} class="finv">
    <${Ava} who=${v.from} size="sm" />
    <span class="finv__text"><b><${AccountNickname} profile=${v.from} name=${v.from.name}/><span class="acct-tag">#${v.from.tag}</span><${CrisisNameBadge} profile=${v.from}/></b>${t('邀请你加入同盟')}
      <small class="num">${v.code}${NODE_NAMES[v.node] ? ` · ${t(NODE_NAMES[v.node])}` : ''}</small></span>
    <${Button} size="sm" variant="amber" onClick=${() => join(v)}>${t('加入')}<//>
    <button type="button" class="finv__x" onClick=${() => dismiss(v)} aria-label=${t('忽略')}><${Icon} name="close" /></button>
  </div>`)}</div>`;
}

// ---- the empty seat's invite drawer -------------------------------------------------------------------------------------

function InviteDrawer() {
  const { data, onCopy } = useStore((s) => s, Object.is, friendsStore);
  const { me } = useCurrentAccount();
  const room = useStore((s) => (s.room && s.room.mode === 'coop' ? s.room : null));
  const inRoom = useStore((s) => !!s.room);
  const [busy, setBusy] = useState(null);
  const [sent, setSent] = useState([]);
  useEffect(() => {
    refreshFriends();
    const id = setInterval(refreshFriends, 10000);
    const key = (e) => { if (e.key === 'Escape') closeInviteDrawer(); };
    globalThis.addEventListener?.('keydown', key);
    return () => { clearInterval(id); globalThis.removeEventListener?.('keydown', key); };
  }, []);
  useEffect(() => { if (!inRoom) closeInviteDrawer(); }, [inRoom]);
  const invite = async (f) => {
    let node = null;
    try { node = federated ? currentNode() : 'hongkong2'; } catch { node = 'hongkong2'; }
    setBusy(f.id);
    try {
      await accountApi('friends/invite', { body: { id: f.id, code: room.code, node } });
      setSent((s) => [...s, f.id]);
      toast(t('已邀请 {name}', { name: f.name }), 'success');
    } catch (err) { toast(err?.detail?.startsWith('FRIEND_WATCH:') ? err.detail.slice(13) : err?.message || t('操作失败'), 'error'); } finally { setBusy(null); }
  };
  const online = (data?.friends || []).filter((f) => f.online).sort((a, b) => (a.state === 'match') - (b.state === 'match'));
  const offline = (data?.friends || []).length - online.length;
  const body = !me
    ? html`<div class="fdrawer__note"><p>${t('登录账号后可以直接邀请在线好友加入同盟。')}</p>
        <${Button} variant="primary" onClick=${() => { closeInviteDrawer(); openAccountPanel(); }}>${t('登录 / 注册')}<//></div>`
    : !data ? html`<div class="fr__loading"><${Spinner} size="md" /></div>`
    : !room ? html`<p class="fdrawer__note">${t('这个模式请复制同盟密钥邀请队友。')}</p>`
    : online.length ? html`<ul class="fr__list">${online.map((f) => {
        const can = f.state !== 'match', done = sent.includes(f.id);
        return html`<li key=${f.id} class=${cx('frow', 'is-on', f.card && 'has-nc')}>
          <${NameCardLayer} card=${f.card} />
          <${Ava} who=${f} />
          <span class="frow__who"><b class="frow__name"><${AccountNickname} profile=${f} name=${f.name}/><span class="acct-tag">#${f.tag}</span><${CrisisNameBadge} profile=${f}/></b>
            <small class="frow__state"><i class="frow__dot" aria-hidden="true"></i>${stateText(f)}</small></span>
          <span class="frow__acts"><${Button} size="sm" variant=${can && !done ? 'amber' : 'secondary'} disabled=${!can || busy === f.id}
            onClick=${() => invite(f)} title=${can ? t('邀请加入当前同盟') : t('好友在线且不在模拟中时可以邀请')}>${done ? t('再邀请') : t('邀请')}<//></span>
        </li>`; })}</ul>`
    : html`<p class="fdrawer__note">${t('暂时没有在线的好友')}${offline ? t('（{n} 位离线）', { n: offline }) : ''}${t('，可以复制同盟密钥发给队友。')}</p>`;
  return html`<div class="fdrawer-host">
    <div class="fdrawer__scrim" onClick=${closeInviteDrawer}></div>
    <aside class="fdrawer" role="dialog" aria-modal="true" aria-label=${t('邀请好友')}>
      <header class="fdrawer__head">
        <span><b>${t('邀请好友')}</b><small>INVITE${room ? ' · ' + room.code : ''}</small></span>
        <button type="button" class="fdrawer__x" onClick=${closeInviteDrawer} aria-label=${t('关闭')}><${Icon} name="close" /></button>
      </header>
      <div class="fdrawer__body">${body}</div>
      <p class="fr__note">${room && me ? t('对方会在 30 秒内收到邀请，可跨服务器加入。') : ''}</p>
      <footer class="fdrawer__foot">
        ${onCopy ? html`<${Button} variant="secondary" icon="copy" onClick=${() => onCopy()}>${t('复制同盟密钥')}<//>` : null}
        ${me ? html`<${Button} variant="secondary" icon="users" onClick=${() => { closeInviteDrawer(); openFriends('list'); }}>${t('管理好友')}<//>` : null}
      </footer>
    </aside>
  </div>`;
}

/** The panel, a friend's 成就统计 and the invitation banners. Mounted once (main.js). */
export function FriendsHost({ AchievementPanel }) {
  const { open, viewing, drawer } = useStore((s) => s, Object.is, friendsStore);
  return html`
    <${Modal} open=${open} title=${t('好友')} micro="FRIENDS" onClose=${closeFriends} class="fr-modal" width="min(max(7.4rem, 540px), calc(100vw - 24px))">
      ${open ? html`<${FriendsPanel} />` : null}
    <//>
    ${viewing && AchievementPanel ? html`<${AchievementPanel} friend=${viewing} onClose=${() => friendsStore.set({ viewing: null, open: true })} />` : null}
    ${drawer ? html`<${InviteDrawer} />` : null}
    <${Invites} />`;
}

let started = false;
/** main.js: poll while logged in and visible; a login polls at once. */
export function startFriends() {
  if (started) return;
  started = true;
  onAccountChange((a) => { if (a) refreshFriends(); else friendsStore.set({ data: null, open: false }); });
  setInterval(() => { if (!globalThis.document?.hidden) refreshFriends(); }, POLL_MS);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (!document.hidden) refreshFriends(); });
  // entering / leaving a room or a match is presence too
  let last = '';
  store.subscribe((s) => { const k = `${selectRoute(s)}|${s.room?.code || ''}`; if (k !== last) { last = k; if (currentAccount()) setTimeout(refreshFriends, 300); } });
  refreshFriends();
}

/** Preparation-stage action; same account-backed request flow as settlement. */
export function AddFriendButton({playerId,className=''}){
 const {me}=useCurrentAccount(),[busy,setBusy]=useState(false),[sent,setSent]=useState(false);
 const onClick=async e=>{e.stopPropagation();if(!me){openAccountPanel();return;}setBusy(true);try{await requestFriend({playerId});setSent(true);refreshFriends();}catch(error){toast(error?.message||t('添加好友失败'),'error');}finally{setBusy(false);}};
 if(!playerId)return null;
 return html`<button type="button" class=${'prep-add-friend '+className} disabled=${busy||sent} onClick=${onClick} onDblClick=${e=>e.stopPropagation()}>${t(sent?'已申请':busy?'发送中…':'加好友')}</button>`;
}
