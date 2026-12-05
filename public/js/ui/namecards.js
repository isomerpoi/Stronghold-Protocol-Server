// 名片 (2026-10-14, the owner's request): an account's namecard under its name — the lobby's player card, the account
// dialog, the 成就统计 plate, 好友 rows, the room seats and the settlement plates. The account service keeps the pick
// (account field, POST /accounts/card) and serves the images (/accounts/namecards/, art outside the game trees); every
// account view it sends carries `card` (the pick, else the default card). A guest has none.
//   NameCardLayer   Preact: the background layer, first child of a `.has-nc` container
//   nameCardLayer   the same as a DOM element (the account dialog is plain DOM)
//   openNamecardPicker   the picker (plain DOM, above the account dialog)
import { html } from '/js/ui/components.js';
import { useEffect, useState } from '/vendor/hooks.module.js';

const ID = /^[0-9a-f]{12}$/;

/** The image of a card: 600 px wide, or the 300 px one (`small`) for chips and rows. */
const LOCAL = '/accounts/namecards/', CDN = '/assets/local/sp-namecards-20261014/';
const cardFile = (id, small) => typeof id === 'string' && ID.test(id) ? `${id}${small ? '.s' : ''}.webp` : null;
export const cardUrl = (id, small = false) => { const f = cardFile(id, small); return f ? CDN + f + '?v=20261014' : null; };
const localCardUrl = (id, small) => { const f = cardFile(id, small); return f ? LOCAL + f : null; };

/** Preact: the namecard under a name (null when the account has none). The container needs the class `has-nc`. */
export function NameCardLayer({ card, small = true }) {
  const url = cardUrl(card, small), local = localCardUrl(card, small);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    if (!url) return;
    let alive = true; const probe = new Image(); probe.referrerPolicy = 'no-referrer';
    probe.onerror = () => { if (alive) setFailed(url); }; probe.src = url;
    return () => { alive = false; probe.onerror = null; };
  }, [url]);
  const resolved = failed === url ? local : url;
  return resolved ? html`<i class="nc-layer" aria-hidden="true" style=${`--nc:url("${resolved}")`}></i>` : null;
}
/** Plain DOM: the same layer. */
export function nameCardLayer(card, small = true) {
  const url = cardUrl(card, small);
  if (!url) return null;
  const el = document.createElement('i');
  const probe = new Image(); probe.referrerPolicy = 'no-referrer'; probe.onerror = () => { el.style.setProperty('--nc', `url("${localCardUrl(card, small)}")`); }; probe.src = url;
  el.className = 'nc-layer'; el.setAttribute('aria-hidden', 'true'); el.style.setProperty('--nc', `url("${url}")`);
  return el;
}

let catalog = null;
/** The catalog ({ default, cards: [{ id, theme, n }] }), fetched once per page. */
export function loadNamecards() {
  catalog ||= fetch('/accounts/namecards/index.json', { credentials: 'same-origin' })
    .then((r) => { if (!r.ok) throw new Error('名片暂不可用'); return r.json(); })
    .catch((err) => { catalog = null; throw err; });
  return catalog;
}

/**
 * The picker: every card by theme (the small images, loaded as they scroll in), the current one marked.
 * `onPick(id | null)` saves (null = back to the default) and resolves to the new current card; a rejection shows its text.
 * @param {{ current: string|null, picked: string|null, onPick: (id: string|null) => Promise<any> }} o
 */
export function openNamecardPicker({ current, picked, onPick }) {
  const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  const overlay = make('div', 'nc-pick'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-label', '更换名片');
  const panel = make('section', 'nc-pick__panel');
  const head = make('header', 'nc-pick__head');
  head.append(make('strong', '', 'NAMECARD'), make('span', 'nc-pick__title', '更换名片'));
  const x = make('button', 'nc-pick__x', '×'); x.type = 'button'; x.setAttribute('aria-label', '关闭');
  head.append(x);
  const status = make('p', 'nc-pick__status', '读取中…');
  const grid = make('div', 'nc-pick__grid');
  const foot = make('footer', 'nc-pick__foot');
  const reset = make('button', 'acct-ghost', '恢复默认名片'); reset.type = 'button'; reset.hidden = !picked;
  foot.append(make('small', '', '名片显示在你的名字下面：大厅、房间座位、结算、好友列表和成就统计。'), reset);
  panel.append(head, status, grid, foot);
  overlay.append(panel);
  // the account dialog's overlay keeps the game's keys out the same way
  for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'click', 'wheel', 'touchstart', 'touchmove']) overlay.addEventListener(type, (e) => e.stopPropagation());
  const close = () => { overlay.remove(); removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  x.addEventListener('click', close);
  document.body.append(overlay);

  let busy = false;
  const choose = async (id, btn) => {
    if (busy) return;
    busy = true; btn?.classList.add('is-busy'); status.textContent = '保存中…'; status.classList.remove('is-error');
    try { await onPick(id); close(); }
    catch (err) { status.textContent = err?.message || '保存失败'; status.classList.add('is-error'); }
    finally { busy = false; btn?.classList.remove('is-busy'); }
  };
  reset.addEventListener('click', () => choose(null, reset));

  loadNamecards().then((cat) => {
    status.textContent = '';
    const themes = new Map();
    for (const c of cat.cards || []) { if (!themes.has(c.theme)) themes.set(c.theme, []); themes.get(c.theme).push(c); }
    for (const [theme, cards] of themes) {
      grid.append(make('h4', 'nc-pick__theme', theme));
      for (const c of cards) {
        const b = make('button', 'nc-pick__card' + (c.id === current ? ' is-on' : '')); b.type = 'button';
        b.title = cards.length > 1 ? `${theme} · ${c.n}` : theme;
        const img = make('img'); img.referrerPolicy = 'no-referrer'; img.onerror = () => { img.onerror = null; img.src = localCardUrl(c.id, true); }; img.src = cardUrl(c.id, true); img.alt = b.title; img.loading = 'lazy'; img.decoding = 'async';
        b.append(img);
        if (c.id === current) b.append(make('span', 'nc-pick__on', '使用中'));
        b.addEventListener('click', () => (c.id === current ? close() : choose(c.id, b)));
        grid.append(b);
      }
    }
    grid.querySelector('.is-on')?.scrollIntoView({ block: 'center' });
  }).catch((err) => { status.textContent = err?.message || '名片暂不可用'; status.classList.add('is-error'); });
  return close;
}
