// 众生行记 (zsxj) UI theme — runtime module. The theme manifest maps /js/ui/compat.js here, so this runs before
// any screen renders (main imports compat.js first) and then hands over to the real compat.js.
//
// 1. Palette transform: every same-origin stylesheet of the web UI is recoloured IN PLACE (CSSOM), so the cascade order
//    and any later upstream CSS change stay exactly as they are — only the mint / green-tinted colours move to the
//    众生行记 ink + cobalt palette. Gameplay colours (tiers, rarity, difficulty, HP) are left alone.
// 2. Stylesheets added later (community chat, accounts, crisis pages …) are recoloured when they load.
// 3. Inline colours that a few overlays set from JS are recoloured when the element is added (not in the match screen).
// 4. Screen changes play the event's scene transition (overlay only; see screenTransition).
// Everything is local to this page; nothing is stored or sent anywhere.

export * from '/js/ui/compat.js?zsxj';

const OWN = '/zsxj/zsxj.css';           // this theme's own CSS: never recoloured (picker.css is: it shows in this theme)
const ACCENT_H = 264, NEUTRAL_H = 262;  // OKLCH hues: cobalt / cool ink
const SKIP_SEL = /tier|rarity|chess-level|hp-?bar|__hp|heal|buff|lv-\d/i;
const SKIP_PROP = /^--(tier|lv|diff|rarity)-/;
// only the longhands that can carry a colour (a shorthand expands to longhands in the CSSOM: widths/styles are skipped)
const COLOR_PROP = /^(--|color$|background-(color|image)$|border-(top|right|bottom|left|block-start|block-end|inline-start|inline-end)-color$|border-image-source$|outline-color$|box-shadow$|text-shadow$|fill$|stroke$|caret-color$|accent-color$|text-decoration-color$|column-rule-color$|-webkit-text-stroke-color$|-webkit-text-fill-color$|filter$|scrollbar-color$|-webkit-mask-image$|mask-image$|stop-color$|flood-color$)/;
const TOKEN = /#([0-9a-f]{3,8})\b|rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)/gi;

// ---- OKLab / OKLCH -------------------------------------------------------------------------------------------------
const s2l = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const l2s = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * Math.max(0, c) : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055));
function toOklch(r, g, b) {
  r = s2l(r); g = s2l(g); b = s2l(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
function lin(L, C, H) {
  const a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
const inGamut = (v) => v.every((x) => x >= -1e-4 && x <= 1.0001);
function fromOklch(L, C, H) {
  if (inGamut(lin(L, C, H))) return lin(L, C, H).map(l2s);
  let lo = 0, hi = C;
  for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (inGamut(lin(L, mid, H))) lo = mid; else hi = mid; }
  return lin(L, lo, H).map(l2s);
}
/** @returns {number[]|null} the new rgb for a mint / green-tinted colour, else null */
function remap(r, g, b) {
  const [L, C, H] = toOklch(r, g, b);
  if (H < 120 || H > 200 || C < 0.006) return null;
  if (C >= 0.06) return fromOklch(Math.max(0.12, L > 0.45 ? L - 0.1 * Math.min(1, C / 0.14) : L), Math.min(0.22, C * 1.25), ACCENT_H);
  return fromOklch(L, Math.min(C, 0.012) * (L < 0.4 ? 1 : 0.6), NEUTRAL_H);
}
const memo = new Map();
function recolorValue(v) {
  if (!v || (v.indexOf('#') < 0 && v.indexOf('rgb') < 0)) return null;
  let hit = memo.get(v);
  if (hit !== undefined) return hit;
  let changed = false;
  const out = v.replace(TOKEN, (all, hex, r, g, b, a) => {
    let rgb, alpha = null;
    if (hex) {
      let h = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
      if (h.length !== 6 && h.length !== 8) return all;
      rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      const res = remap(...rgb);
      if (!res) return all;
      changed = true;
      return '#' + res.map((x) => x.toString(16).padStart(2, '0')).join('') + h.slice(6);
    }
    rgb = [+r, +g, +b]; alpha = a;
    const res = remap(...rgb);
    if (!res) return all;
    changed = true;
    return alpha == null ? `rgb(${res.join(', ')})` : `rgba(${res.join(', ')}, ${alpha})`;
  });
  hit = changed ? out : null;
  if (memo.size < 20000) memo.set(v, hit);
  return hit;
}

// ---- CSSOM walk ----------------------------------------------------------------------------------------------------
// a shorthand written with var() keeps its text only on the shorthand (its longhands read as '')
const SHORTHANDS = ['background', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color', 'outline', 'border-block', 'border-inline'];
function recolorStyle(style) {
  for (const sh of SHORTHANDS) {
    const v = style.getPropertyValue(sh);
    if (!v || v.indexOf('var(') < 0) continue;
    const nv = recolorValue(v);
    if (nv != null) style.setProperty(sh, nv, style.getPropertyPriority(sh));
  }
  for (let i = 0; i < style.length; i++) {
    const name = style[i];
    if (!COLOR_PROP.test(name) || SKIP_PROP.test(name)) continue;
    const v = style.getPropertyValue(name);
    const nv = recolorValue(v);
    if (nv != null) style.setProperty(name, nv, style.getPropertyPriority(name));
  }
}
function walk(rules) {
  for (const rule of rules) {
    if (rule.selectorText !== undefined && rule.style) {        // CSSStyleRule
      if (!SKIP_SEL.test(rule.selectorText)) recolorStyle(rule.style);
      if (rule.cssRules?.length) walk(rule.cssRules);            // nested rules
    } else if (rule.keyText !== undefined && rule.style) {     // CSSKeyframeRule
      recolorStyle(rule.style);
    } else if (rule.cssRules) {                                  // @media / @supports / @layer / @keyframes / @container
      walk(rule.cssRules);
    }
  }
}
const done = new WeakSet();
function recolorSheet(sheet) {
  if (!sheet || done.has(sheet)) return;
  const href = sheet.href || '';
  if (href.includes(OWN)) { done.add(sheet); return; }
  if (href && new URL(href, location.href).origin !== location.origin) { done.add(sheet); return; }
  let rules;
  try { rules = sheet.cssRules; } catch { return; }              // not loaded yet / cross-origin
  done.add(sheet);
  try { walk(rules); } catch (e) { console.warn('[zsxj] recolor', href, e); }
}
// a few overlays (rotate prompt, room danmaku, music / feedback panels …) set their colours inline from JS: recolour
// those when they are added — never inside the match screen (.gm) or on a gameplay-coloured element
const MATCH = '.gm';
function recolorInline(el) {
  const st = el.getAttribute('style');
  if (!st || (st.indexOf('#') < 0 && st.indexOf('rgb') < 0)) return;
  if (SKIP_SEL.test(el.getAttribute('class') || '') || el.closest(MATCH)) return;
  recolorStyle(el.style);
}
function recolorTree(root) {
  if (root.nodeType !== 1 || root.closest(MATCH)) return;
  recolorInline(root);
  if (root.firstElementChild) for (const el of root.querySelectorAll('[style]')) recolorInline(el);
}
function recolorAll() {
  for (const s of document.styleSheets) recolorSheet(s);
  if (document.body) recolorTree(document.body);
}

// ---- screen transitions — the event UI's scene change ------------------------------------------------------------
// main.js renders <Screen key=route/>, so a route change removes the old .screen from .app-root and adds the new one in
// the same commit. The old node (detached, still painted from its own subtree) is held in a fixed overlay for the exit:
// push in + dip to black (≈300 ms) → black hold with dust and a cobalt hairline being drawn → the new screen comes up
// from black with a mosaic flicker, easing back from a slight zoom; its own entrance animations wait for the reveal.
// Back to the lobby: plus the diagonal light sweep. The overlay never takes pointer events; any error just skips it.
const ROUTE_LABEL = { title: 'STRONGHOLD PROTOCOL', lobby: 'ALLIANCE HUB', room: 'OPERATION ROOM', game: 'DEPLOYMENT' };
function routeOf(el) {
  const c = el.classList;
  if (c.contains('title-screen')) return 'title';
  if (c.contains('lobby-screen')) return 'lobby';
  if (c.contains('room-screen')) return 'room';
  if (c.contains('gm') || c.contains('gload') || c.contains('settle') || c.contains('result')) return 'game';
  return '';
}
const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const MOSAIC = ['#15171c', '#2353e6', '#c8243c', '#f4f6f9', '#2353e6', '#15171c', '#6d9bff'];
let running = null;
function screenTransition(oldEl, newEl) {
  running?.();
  if (reduced?.matches || document.hidden) return;
  const root = newEl.parentElement;
  if (!root) return;
  const to = routeOf(newEl), from = routeOf(oldEl);
  const coarse = document.documentElement.classList.contains('sp-coarse');
  const ghosted = from !== 'game';                  // a match's canvas is gone once unmounted: cut straight to black
  const RV = ghosted ? 500 : 340, END = RV + 760;   // reveal / end (ms)
  // the new screen's own entrance choreography waits under the black and plays as it comes up
  let held = [];
  try { held = newEl.getAnimations({ subtree: true }); for (const a of held) a.pause(); } catch { held = []; }
  if (globalThis.__zsxj) globalThis.__zsxj.tr = (globalThis.__zsxj.tr || 0) + 1;
  const r = root.getBoundingClientRect();
  const ov = document.createElement('div');
  ov.className = 'zs-tr' + (ghosted ? '' : ' zs-tr--cut') + (to === 'lobby' ? ' zs-tr--home' : '');
  ov.setAttribute('aria-hidden', 'true');
  ov.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;--rv:${RV}ms`;
  if (ghosted) { const g = document.createElement('div'); g.className = 'zs-tr__ghost'; g.appendChild(oldEl); ov.appendChild(g); }
  ov.insertAdjacentHTML('beforeend', '<div class="zs-tr__shade"></div><div class="zs-tr__dust"></div>'
    + `<div class="zs-tr__line"><i></i><b>${ROUTE_LABEL[to] || ''}</b></div><div class="zs-tr__mosaic"></div>`
    + (to === 'lobby' ? '<div class="zs-tr__sweep"></div>' : ''));
  const dust = ov.querySelector('.zs-tr__dust'), mosaic = ov.querySelector('.zs-tr__mosaic');
  const rnd = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < (coarse ? 18 : 34); i++) {
    const s = document.createElement('i');
    s.style.cssText = `left:${rnd(0, 100).toFixed(1)}%;top:${rnd(0, 100).toFixed(1)}%;--s:${rnd(1, 2.6).toFixed(1)}px;--d:${rnd(0, 500) | 0}ms`;
    dust.appendChild(s);
  }
  for (let i = 0; i < 11; i++) {                      // blocks on a 2 % grid, like the event's pixel reveal
    const w = 2 * Math.round(rnd(2, 8)), h = 2 * Math.round(rnd(1, 4));
    const b = document.createElement('i');
    b.style.cssText = `left:${2 * Math.round(rnd(0, 50 - w / 2))}%;top:${2 * Math.round(rnd(8, 46 - h / 2))}%;width:${w}%;height:${h}%;`
      + `background:${MOSAIC[i % MOSAIC.length]};--d:${rnd(0, 110) | 0}ms`;
    mosaic.appendChild(b);
  }
  document.body.appendChild(ov);
  let anim = null, done = false;
  const resume = () => { for (const a of held) { try { a.play(); } catch { /* gone */ } } held = []; };
  const t1 = setTimeout(() => {
    resume();
    try {
      anim = newEl.animate(coarse
        ? [{ transform: 'scale(1.03)' }, { transform: 'none' }]
        : [{ transform: 'scale(1.035)', filter: to === 'lobby' ? 'saturate(.3) brightness(1.08)' : 'brightness(1.05)' }, { transform: 'none', filter: 'none' }],
      { duration: 720, easing: 'cubic-bezier(.16, .84, .3, 1)' });
    } catch { /* no WAAPI */ }
  }, RV);
  const end = () => { if (done) return; done = true; clearTimeout(t1); clearTimeout(t2); resume(); ov.remove(); if (running === end) running = null; };
  const t2 = setTimeout(end, END);
  running = () => { try { anim?.finish(); } catch { /* */ } end(); };
}

function watch() {
  const onNode = (n) => {
    if (n.nodeType !== 1 || n.classList.contains('zs-tr')) return;
    if (n.nodeName === 'LINK' && n.rel === 'stylesheet') {
      if (n.sheet) { try { if (n.sheet.cssRules) recolorSheet(n.sheet); } catch { /* still loading */ } }
      n.addEventListener('load', () => recolorSheet(n.sheet), { once: true });
    } else if (n.nodeName === 'STYLE') {
      queueMicrotask(() => recolorSheet(n.sheet));
    } else {
      try { recolorTree(n); } catch { /* detached meanwhile */ }
    }
  };
  const isScreen = (n, m) => n.nodeType === 1 && n.classList.contains('screen') && m.target.classList?.contains('app-root');
  new MutationObserver((list) => {
    let gone = null, came = null;
    for (const m of list) {
      for (const n of m.addedNodes) { onNode(n); if (isScreen(n, m)) came = n; }
      for (const n of m.removedNodes) if (isScreen(n, m)) gone = n;
    }
    if (gone && came && came.isConnected && !gone.isConnected) {
      try { screenTransition(gone, came); } catch (e) { console.warn('[zsxj] transition', e); }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
}

// ---- in-match HUD springs: when a value on the HUD changes (funds, round, LP, level, remaining slots, bond counts, the phase
// label) it gets a damped bump; LP going down also gets a decaying shake. linear() springs, cubic-bezier fallback.
const SPRING = 'linear(0,0.091,0.321,0.618,0.916,1.163,1.326,1.396,1.382,1.304,1.19,1.068,0.962,0.885,0.846,0.842,0.867,0.909,0.958,1.004,1.038,1.058,1.064,1.057,1.042,1.023,1.004,0.988,0.978,0.975,0.976,0.981,0.989,0.996,1.003,1.008,1.01,1.01,1.008,1.006,1.002,1,0.997,0.996,1)';
const BUMP = [['.funds__num', 1.42], ['.roundbox__num', 1.36], ['.lp__val', 1.3], ['.lvcard__num', 1.3], ['.shopbar__remain b', 1.5],
  ['.bond__count', 1.4], ['.capsule__kills b', 1.45], ['.capsule__label', 1.16], ['.lvcard__price .hex__value', 1.35]];
const BUMP_SEL = BUMP.map((b) => b[0]).join(', ');
let springOK = null;
const lastBump = new WeakMap();
const lastText = new WeakMap();
function bump(el) {
  const now = performance.now();
  const txt = el.textContent;
  const before = lastText.get(el);
  lastText.set(el, txt);
  if (before === txt || now - (lastBump.get(el) || 0) < 150 || !el.isConnected) return;
  lastBump.set(el, now);
  if (springOK === null) { try { el.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 1, easing: SPRING }).cancel(); springOK = true; } catch { springOK = false; } }
  const easing = springOK ? SPRING : 'cubic-bezier(.34, 1.56, .64, 1)';
  const k = (BUMP.find((b) => el.matches(b[0])) || [0, 1.3])[1];
  try {
    el.animate([{ scale: String(k), translate: '0 -0.04rem' }, { scale: '1', translate: '0 0' }], { duration: 860, easing });
    const a = parseFloat(before), b = parseFloat(txt);
    if (el.matches('.lp__val') && a > b) el.animate([{ translate: '-0.09rem 0' }, { translate: '0 0' }], { duration: 900, easing, composite: 'add' });
  } catch { /* no WAAPI / individual transforms */ }
}
function hudSprings() {
  if (reduced?.matches) return;
  new MutationObserver((list) => {
    let seen = null;
    for (const m of list) {
      const t = m.type === 'characterData' ? m.target.parentElement : m.target;
      const el = t?.closest?.(BUMP_SEL);
      if (!el || seen?.has(el) || !el.closest('.screen.gm')) continue;
      (seen ||= new Set()).add(el);
      bump(el);
    }
  }).observe(document.documentElement, { childList: true, characterData: true, subtree: true });
}

if (document.documentElement.dataset.uiTheme === 'zsxj') {
  const t0 = performance.now();
  recolorAll();
  watch();
  try { hudSprings(); } catch (e) { console.warn('[zsxj] springs', e); }
  // a stylesheet that was still loading at this moment is caught by its load event; one more sweep after first paint
  // catches sheets that finished in between without a load listener
  setTimeout(recolorAll, 1500);
  globalThis.__zsxj = { recolorMs: Math.round(performance.now() - t0), recolorValue };
}
