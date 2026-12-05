// 酸性艺术 (acid) UI theme — runtime module. The theme manifest maps /js/ui/compat.js here, so this runs before any
// screen renders (main imports compat.js first) and then hands over to the real compat.js.
// The look itself is CSS only (acid.css); nothing here recolours the game's stylesheets. This module only:
// 1. 准备阶段 (确认本局信息 / 选择策略 / 自选编队) and 协议启动！ wear the 卫戍协议终端 theme (owner rule): while one of them is
//    up <html> gets .ac-prep and every acid.css look rule (written behind :not(.ac-prep)) steps aside.
// 2. The official css/screens/draft.css still carries the old 协议启动 rules (.pboot*, .pcardx*) that 卫戍协议终端's own
//    draft.css dropped; they are deleted from that one sheet so 协议启动！ cascades exactly as in that theme (as lime does).
// 3. In-match HUD numbers (funds, round, LP, level, remaining slots) flash inverted for ~0.2 s when they change.
// Everything is local to this page; nothing is stored or sent anywhere.

export * from '/js/ui/compat.js?acid';

const root = document.documentElement;
const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

// ---- 1. 准备阶段 / 协议启动！ = 卫戍协议终端 --------------------------------------------------------------------------------
let prepOn = false;
function prepCheck() {
  const on = !!document.querySelector('.app-root > .screen.brief, .app-root > .screen.draft, .pboot');
  if (on !== prepOn) { prepOn = on; root.classList.toggle('ac-prep', on); }
}

// ---- 2. stale 协议启动 rules in the official draft.css ----------------------------------------------------------------------
const STALE_BOOT = /pboot|pcardx/;
const swept = new WeakSet();
function dropStaleBoot(sheet) {
  const sweep = (owner) => {
    const list = owner.cssRules;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      const stale = r.selectorText !== undefined ? STALE_BOOT.test(r.selectorText)
        : r.type === 7 /* @keyframes */ ? STALE_BOOT.test(r.name) : false;
      if (stale) { try { owner.deleteRule(i); } catch { /* */ } } else if (r.cssRules && r.type !== 7) { sweep(r); }
    }
  };
  try { sweep(sheet); } catch (e) { console.warn('[acid] draft.css', e); }
}
function sweepSheets() {
  for (const s of document.styleSheets) {
    if (swept.has(s) || !s.href) continue;
    try { if (new URL(s.href, location.href).pathname !== '/css/screens/draft.css') continue; void s.cssRules; } catch { continue; }
    swept.add(s);
    dropStaleBoot(s);
  }
}

// ---- 3. HUD numbers flash inverted on change ------------------------------------------------------------------------------
const FLASH_SEL = '.funds__num, .roundbox__num, .lp__val, .lvcard__num, .shopbar__remain b';
const lastText = new WeakMap();
function flash(el) {
  const txt = el.textContent;
  const before = lastText.get(el);
  lastText.set(el, txt);
  if (before === undefined || before === txt || reduced?.matches || !el.isConnected) return;
  try {
    el.animate([
      { backgroundColor: '#C8FF00', color: '#0E0F10', boxShadow: '0 0 0 .03rem #C8FF00' },
      { backgroundColor: 'transparent', boxShadow: '0 0 0 0 transparent' },
    ], { duration: 220, easing: 'steps(2, end)' });
  } catch { /* no WAAPI */ }
}

// ---- watch: late stylesheets, screen changes, HUD values ----------------------------------------------------------------
let queued = false;
function watch() {
  new MutationObserver((list) => {
    let seen = null, structural = false;
    for (const m of list) {
      if (m.type === 'childList') {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          structural = true;
          if (n.nodeName === 'LINK' && n.rel === 'stylesheet') n.addEventListener('load', sweepSheets, { once: true });
        }
        if (m.removedNodes.length) structural = true;
      }
      const t = m.type === 'characterData' ? m.target.parentElement : m.target;
      const el = t?.closest?.(FLASH_SEL);
      if (el && !seen?.has(el) && el.closest('.screen.gm')) { (seen ||= new Set()).add(el); flash(el); }
    }
    if (structural && !queued) {
      queued = true;
      requestAnimationFrame(() => { queued = false; prepCheck(); });
    }
  }).observe(root, { childList: true, characterData: true, subtree: true });
}

if (root.dataset.uiTheme === 'acid') {
  sweepSheets();
  watch();
  prepCheck();
  setTimeout(sweepSheets, 1500);
  globalThis.__acid = { prepCheck, sweepSheets };
}
