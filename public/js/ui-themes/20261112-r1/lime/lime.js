// 直到大地变成一颗酸橙 (lime) UI theme — runtime module. The theme manifest maps /js/ui/compat.js here, so this runs
// before any screen renders (main imports compat.js first) and then hands over to the real compat.js.
// 1. Palette transform: every same-origin stylesheet of the web UI is recoloured in place (CSSOM): mint accents become the
//    event's sunset orange, the greenish dark greys become warm road-dust browns. Gameplay colours (tiers, rarity, HP …) stay.
// 2. Shop cards get their hand-drawn ears: each operator always wears the same pair (picked from its portrait's id).
// 3. In-match HUD values spring when they change (funds, round, LP, level …).
// 4. Screen changes out of the title / lobby / room play the PV's cut-paper star swarm (PV 0:34 / 0:59): spiky stickers
//    burst from the tap, big stars grow over the screen one after another, the destination shows on paper, they scatter.
// 5. 准备阶段 (确认本局信息 / 选择策略 / 自选编队) wears the 卫戍协议终端 theme (owner, 2026-12-02): the profile maps those
//    screens to that theme's modules and prep.css carries its rules; while one of them is up <html> gets .lm-prep (the
//    theme's own CSS steps aside) and every colour the recolour changed goes back to the official one.
//    The same goes for 协议启动！ between the draft and the first round: never recoloured (SKIP_SEL).
// 6. The result screen is a postcard: its best operator comes back as a big polaroid (mvpCheck).
// 7. The round ticket shows one of nine Angelina chibis, in turn by round (angCheck sets .mpop[data-lm-ang]); they are
//    preloaded once a match screen is up.
// Everything is local to this page; nothing is stored or sent anywhere.

export * from '/js/ui/compat.js?lime';

const OWN = '/lime/lime.css';           // this theme's own CSS: never recoloured
const OWN_PREP = '/lime/prep.css';      // the 卫戍协议终端 rules for the 准备阶段 screens: never recoloured either
const LOG = [];                         // every sheet colour the recolour changed: [style, property, official, new, priority]
const ACCENT_H = 58, NEUTRAL_H = 48;    // OKLCH hues: orange / warm dust
// pboot = 协议启动！ (ui/protocolBoot.js): keeps the official teal, as in 卫戍协议终端 (owner, 2026-12-03)
const SKIP_SEL = /tier|rarity|chess-level|hp-?bar|__hp|heal|buff|lv-\d|pboot/i;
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
  // accents (mint) -> sunset orange; the greenish dark greys of the web UI -> warm road-dust browns
  if (C >= 0.06) return fromOklch(Math.max(0.2, L > 0.6 ? L - 0.12 : L), Math.min(0.19, C * 1.15), ACCENT_H);
  if (L < 0.42) return fromOklch(L, Math.min(0.04, 0.016 + C * 1.6), NEUTRAL_H);
  return fromOklch(L, Math.min(C, 0.018), 70);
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
function recolorStyle(style, log) {
  for (const sh of SHORTHANDS) {
    const v = style.getPropertyValue(sh);
    if (!v || v.indexOf('var(') < 0) continue;
    const nv = recolorValue(v);
    if (nv != null) { const pr = style.getPropertyPriority(sh); log?.push([style, sh, v, nv, pr]); style.setProperty(sh, nv, pr); }
  }
  for (let i = 0; i < style.length; i++) {
    const name = style[i];
    if (!COLOR_PROP.test(name) || SKIP_PROP.test(name)) continue;
    const v = style.getPropertyValue(name);
    const nv = recolorValue(v);
    if (nv != null) { const pr = style.getPropertyPriority(name); log?.push([style, name, v, nv, pr]); style.setProperty(name, nv, pr); }
  }
}
function walk(rules) {
  for (const rule of rules) {
    if (rule.selectorText !== undefined && rule.style) {        // CSSStyleRule
      if (!SKIP_SEL.test(rule.selectorText)) recolorStyle(rule.style, LOG);
      if (rule.cssRules?.length) walk(rule.cssRules);            // nested rules
    } else if (rule.keyText !== undefined && rule.style) {     // CSSKeyframeRule
      recolorStyle(rule.style, LOG);
    } else if (rule.cssRules) {                                  // @media / @supports / @layer / @keyframes / @container
      walk(rule.cssRules);
    }
  }
}
const done = new WeakSet();
function recolorSheet(sheet) {
  if (!sheet || done.has(sheet)) return;
  const href = sheet.href || '';
  if (href.includes(OWN) || href.includes(OWN_PREP)) { done.add(sheet); return; }
  if (href && new URL(href, location.href).origin !== location.origin) { done.add(sheet); return; }
  let rules;
  try { rules = sheet.cssRules; } catch { return; }              // not loaded yet / cross-origin
  done.add(sheet);
  dropStaleBoot(sheet, href);
  try { walk(rules); } catch (e) { console.warn('[lime] recolor', href, e); }
  prepCheck();
}
// a few overlays (rotate prompt, room danmaku, music / feedback panels …) set their colours inline from JS: recolour
// those when they are added — never inside the match screen (.gm) or on a gameplay-coloured element
const MATCH = '.gm, .screen.brief, .screen.draft';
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

// ---- late stylesheets / inline colours / screen changes ------------------------------------------------------------------
function watch() {
  const onNode = (n) => {
    if (n.nodeType !== 1 || n.classList.contains('lm-tr')) return;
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
      try { starTransition(gone, came); } catch (e) { console.warn('[lime] transition', e); }
    }
    if (gone || came) prepCheck();
  }).observe(document.documentElement, { childList: true, subtree: true });
}
const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');


// ---- shop ears ----------------------------------------------------------------------------------------------------
// Every operator card (.scard with a portrait) gets data-lm-ear = one of the drawn ear kinds. The pick hashes the
// portrait file name, so the same operator always wears the same ears, whichever slot it lands in. CSS falls back to a
// per-slot kind when this has not run.
// weighted: the event's rabbit ears come up most, the round bear ears least
const EARS = ['rabbit', 'rabbit', 'rabbit', 'cat', 'cat', 'fox', 'fox', 'wolf', 'wolf', 'horns', 'horns', 'bear', 'halo'];
function earOf(card) {
  const img = card.querySelector('.scard__art');
  const key = (img?.getAttribute('src') || '').split('/').pop().split('?')[0].replace(/\.\w+$/, '');
  if (!key) return null;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;   // final mix
  return EARS[(h >>> 0) % EARS.length];
}
function earSweep(root) {
  for (const c of root.querySelectorAll('.scard:not(.scard--sold):not(.scard--item):not(.scard--mystery)')) {
    const k = earOf(c);
    if (k && c.dataset.lmEar !== k) c.dataset.lmEar = k;
  }
}
let earQueued = false;
function earWatch() {
  new MutationObserver((list) => {
    if (earQueued) return;
    for (const m of list) {
      const t = m.target;
      if (t.nodeType === 1 && (t.closest?.('.shopbar') || (m.type === 'childList' && [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.('.shopbar, .scard, .scard-wrap, .scard__art') || n.querySelector?.('.scard')))))) {
        earQueued = true;
        requestAnimationFrame(() => { earQueued = false; const bar = document.querySelector('.screen.gm .shopbar'); if (bar) earSweep(bar); });
        return;
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
}


// ---- 准备阶段 = 卫戍协议终端 (owner, 2026-12-02; the same arrangement as 月行水上 v4.4/4.5) --------------------------------
// While 确认本局信息 / 选择策略 / 自选编队 is up: html.lm-prep (lime.css steps aside) and the official colours are back.
// Coming from the room, the switch waits until the star cut has dropped the old screen (it is under the star by then).
let prepOn = false, prepDone = 0, prepWait = 0;
function prepApply(on) {
  for (const [st, p, was, now, pr] of LOG) { try { st.setProperty(p, on ? was : now, pr); } catch { /* sheet gone */ } }
  document.documentElement.classList.toggle('lm-prep', on);
  prepOn = on;
  prepDone = LOG.length;
}
function prepCheck() {
  const on = !!document.querySelector('.app-root > .screen.brief, .app-root > .screen.draft');
  if (on && !prepOn && document.querySelector('.lm-tr__stage')) {
    clearTimeout(prepWait);
    prepWait = setTimeout(prepCheck, 80);
    return;
  }
  if (on !== prepOn) { prepApply(on); return; }
  if (on && LOG.length > prepDone) {          // a sheet recoloured while one of them is up: its colours go back too
    for (let i = prepDone; i < LOG.length; i++) { const [st, p, was, , pr] = LOG[i]; try { st.setProperty(p, was, pr); } catch { /* */ } }
    prepDone = LOG.length;
  }
}

// ---- 协议启动！ = 卫戍协议终端 (owner, 2026-12-03) ----------------------------------------------------------------------
// The profile maps ui/protocolBoot.js to that theme's module and lime.css carries its look (47-pboot.css); SKIP_SEL keeps
// the colours. The official css/screens/draft.css still has the rules of the old 协议启动 (.pboot*, .pcardx*, matchIntro.js
// era) that 卫戍协议终端's own draft.css dropped: they push STRONGHOLD PROTOCOL half its width left and keep the backdrop
// at opacity 0. Drop them here too, so the cascade is that theme's.
const STALE_BOOT = /pboot|pcardx/;
function dropStaleBoot(sheet, href) {
  try { if (!href || new URL(href, location.href).pathname !== '/css/screens/draft.css') return; } catch { return; }
  const sweep = (owner) => {
    const list = owner.cssRules;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      const stale = r.selectorText !== undefined ? STALE_BOOT.test(r.selectorText)
        : r.type === 7 /* @keyframes */ ? STALE_BOOT.test(r.name) : false;
      if (stale) { try { owner.deleteRule(i); } catch { /* */ } } else if (r.cssRules && r.type !== 7) { sweep(r); }
    }
  };
  try { sweep(sheet); } catch (e) { console.warn('[lime] draft.css', e); }
}

// ---- the star cut (PV 0:34 / 0:53–0:59, redone 2026-12-02 v3) ------------------------------------------------------------
// A swarm of cut-paper stars bursts out from the tap — 5/6/7 long, sharp, uneven points, a white sticker edge, an offset
// coloured line inside; white + sky line, white + orange line, solid royal blue, lemon (blue ≈ half) — while five big stars
// (sky, orange, royal blue, lemon, paper) grow one after another 45 ms apart until the screen is covered. At full cover the
// page underneath is swapped and the destination is written on a paper layer; then the stars scatter and shrink away and
// the new screen shows through directly. All in held frames (stop motion).
const ROUTE_MARK = {
  title: ['直到大地变成一颗酸橙', 'Till the Lands Become an Orange'], lobby: ['同盟大厅', 'Alliance Hall'],
  room: ['作战房间', 'Operation Room'], game: ['踏上旅途', 'Road Ahead'],
};
function routeOf(el) {
  const c = el.classList;
  if (c.contains('title-screen')) return 'title';
  if (c.contains('lobby-screen')) return 'lobby';
  if (c.contains('room-screen')) return 'room';
  if (['gm', 'gload', 'brief', 'draft', 'settle', 'result'].some((k) => c.contains(k))) return 'game';
  return '';
}
const MENU = new Set(['title', 'lobby', 'room']);     // only out of a menu screen; inside / after a match: no cut
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f3 = (v) => v.toFixed(3);
// an uneven spiky star of radius ≤ R: n points, each its own length, thin inner waist
function spikyStar(n, inner = [0.36, 0.44], R = 1) {
  const rot = rnd(0, Math.PI * 2), step = Math.PI / n;
  let d = '';
  for (let i = 0; i < 2 * n; i++) {
    const r = i % 2 ? rnd(inner[0], inner[1]) : rnd(0.74, 1);
    const a = rot + i * step + rnd(-0.12, 0.12) * step;
    d += `${i ? 'L' : 'M'}${f3(R * r * Math.cos(a))} ${f3(R * r * Math.sin(a))}`;
  }
  return d + 'Z';
}
const STAR_KIND = {           // [fill, sticker edge, inner line]
  sky: ['#ffffff', '#ffffff', '#31b4ee'], org: ['#ffffff', '#ffffff', '#f2681c'],
  blue: ['#1d5fe6', null, null], lem: ['#fff6bf', '#ffffff', '#f0c419'], paper: ['url(#lm-tr-paper)', '#ffffff', '#f2681c'],
};
const SWARM = ['sky', 'sky', 'blue', 'blue', 'org', 'org', 'sky', 'lem', 'blue', 'org', 'lem', 'sky'];
const NS = 'http://www.w3.org/2000/svg';
// one star as an SVG group around 0,0. Small: radius 1, scaled up to its size. Big (R = its full size in px, only ever
// scaled down): Chrome stops drawing a path under a scale of a few thousand, so the big ones are drawn at full size.
function starGroup(kind, R) {
  const [fill, edge, line] = STAR_KIND[kind];
  const big = R > 1;
  const g = document.createElementNS(NS, 'g');
  const d = spikyStar(pick([5, 5, 6, 6, 7]), big ? [0.4, 0.46] : [0.34, 0.44], R);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d); p.setAttribute('fill', fill);
  if (edge) {
    p.setAttribute('stroke', edge); p.setAttribute('stroke-linejoin', 'round');
    if (big) { p.setAttribute('stroke-width', '16'); p.setAttribute('vector-effect', 'non-scaling-stroke'); } else p.setAttribute('stroke-width', '.2');
  }
  g.append(p);
  if (line) {
    const q = document.createElementNS(NS, 'path');
    q.setAttribute('d', d); q.setAttribute('fill', 'none'); q.setAttribute('stroke', line); q.setAttribute('stroke-linejoin', 'round');
    q.setAttribute('transform', `translate(${f3(R * rnd(-0.04, 0.04))} ${f3(R * rnd(0.01, 0.05))}) scale(.82)`);
    if (big) { q.setAttribute('stroke-width', '6'); q.setAttribute('vector-effect', 'non-scaling-stroke'); } else q.setAttribute('stroke-width', '.075');
    g.append(q);
  }
  return g;
}
// held frames: each value stays up until the next one (stop motion)
function held(vals, map) {
  return vals.map((v, i) => ({ ...map(v), offset: vals.length > 1 ? i / (vals.length - 1) : 1, easing: 'steps(1, end)' }));
}
let trRunning = null, lastTap = null;
addEventListener('pointerdown', (e) => { lastTap = { x: e.clientX, y: e.clientY, t: performance.now() }; }, { capture: true, passive: true });
function starTransition(oldEl, newEl) {
  trRunning?.();
  if (reduced?.matches || document.hidden) return;
  const root = newEl.parentElement;
  if (!root) return;
  const to = routeOf(newEl), from = routeOf(oldEl);
  if (!MENU.has(from) || !to || from === to) return;   // a screen re-mounting itself: no cut
  const R = root.getBoundingClientRect(), W = R.width, H = R.height;
  if (W < 80 || H < 80) return;
  let ox = W * 0.32, oy = H * 0.6;
  if (lastTap && performance.now() - lastTap.t < 2500) { ox = clamp(lastTap.x - R.left, 0, W); oy = clamp(lastTap.y - R.top, 0, H); }
  const U = Math.min(W, H), cx = W / 2, cy = H / 2;
  const [cn, en] = ROUTE_MARK[to] || ROUTE_MARK.title;
  let heldAnims = [];
  try { heldAnims = newEl.getAnimations({ subtree: true }); for (const a of heldAnims) a.pause(); } catch { heldAnims = []; }

  const ov = document.createElement('div');
  ov.className = 'lm-tr';
  ov.setAttribute('aria-hidden', 'true');
  ov.style.cssText = `left:${R.left}px;top:${R.top}px;width:${W}px;height:${H}px`;
  const stage = document.createElement('div');
  stage.className = 'lm-tr__stage';
  const ghost = document.createElement('div');
  ghost.className = 'lm-tr__ghost';
  ghost.appendChild(oldEl);
  stage.append(ghost);
  const mkSvg = (cls) => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'lm-tr__layer ' + cls);
    s.setAttribute('width', W); s.setAttribute('height', H); s.setAttribute('viewBox', `0 0 ${W} ${H}`);
    return s;
  };
  const low = mkSvg('lm-tr__low'), top = mkSvg('lm-tr__top');
  // the last big star is the paper the destination is written on: the theme's paper grain as an SVG pattern
  const PX = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 80) * 1.28;
  low.innerHTML = `<defs><pattern id="lm-tr-paper" patternUnits="userSpaceOnUse" width="${PX}" height="${PX}"><rect width="${PX}" height="${PX}" fill="#fbf5e6"/>`
    + `<image href="${esc(new URL('art/paper.webp', import.meta.url).href)}" width="${PX}" height="${PX}" preserveAspectRatio="none"/></pattern></defs>`;
  const lab = document.createElement('div');
  lab.className = 'lm-tr__label';
  lab.innerHTML = `<b>${esc(cn)}</b><span>~ ${esc(en)} ~</span>`;

  const anims = [];
  const A = (el, kf, o) => { try { anims.push(el.animate(kf, { fill: 'both', ...o })); } catch { /* no WAAPI */ } };
  const T = (x, y, r, k) => ({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${r.toFixed(1)}deg) scale(${Math.max(k, 0.0001).toFixed(4)})` });
  const SWAP = 500, OUT = 770;
  // the big stars: grow in turn from points around the screen until each alone covers it
  const BIG = ['sky', 'org', 'blue', 'lem', 'paper'];
  const bigs = BIG.map((kind, i) => {
    const x = i === 0 ? ox : i === BIG.length - 1 ? cx + rnd(-0.1, 0.1) * W : rnd(0.15, 0.85) * W;
    const y = i === 0 ? oy : i === BIG.length - 1 ? cy + rnd(-0.1, 0.1) * H : rnd(0.2, 0.8) * H;
    const far = Math.max(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y));
    const r0 = rnd(-30, 30);
    const g = starGroup(kind, far / 0.38);       // the inner waist (≥ 0.4) reaches past the farthest corner
    low.append(g);
    const at = 70 + i * 45;
    A(g, held([0, 0.05, 0.12, 0.24, 0.4, 0.6, 0.82, 1], (k) => T(x, y, r0 * (1 - k), k)), { duration: 240, delay: at });
    return { g, x, y };
  });
  // the swarm: near the tap first, then spreading over the screen; on the big stars (low) or over everything (top)
  const N = Math.round(clamp(W * H / 26000, 26, 46));
  for (let n = 0; n < N; n++) {
    const near = n < 10;
    const a = rnd(0, Math.PI * 2), dd = U * rnd(0.04, 0.32);
    const x = near ? clamp(ox + Math.cos(a) * dd, 0, W) : rnd(0, W), y = near ? clamp(oy + Math.sin(a) * dd, 0, H) : rnd(0, H);
    const sz = U * (near ? rnd(0.05, 0.13) : rnd(0.03, 0.11)) * (Math.random() < 0.12 ? 1.8 : 1);
    const g = starGroup(pick(SWARM), 1);
    (n % 2 ? top : low).append(g);
    const at = near ? n * 12 : 60 + Math.min(260, Math.hypot(x - ox, y - oy) / Math.max(W, H) * 300) + rnd(0, 40);
    const r = rnd(-40, 40);
    A(g, held([0, 1.25, 0.92, 1, 1], (k) => T(x, y, r, k * sz)), { duration: 160, delay: at });
    const out = OUT + 30 + rnd(0, 170);
    const dx = (x - cx) * 0.08, dy = (y - cy) * 0.08;
    A(g, held([1, 1.2, 0.55, 0], (k) => T(x + dx * (1 - k), y + dy * (1 - k), r + 20 * (1 - k), k * sz)), { duration: 150, delay: out, fill: 'forwards' });
  }
  // after the swap: the destination on the paper star; the coloured ones under it are dropped; then the paper star
  // shrinks away in held frames and the swarm scatters: the new screen shows right away
  A(lab, held([0, 1.22, 0.94, 1, 1], (k) => ({ transform: `translate(-50%, -50%) scale(${k})` })), { duration: 230, delay: SWAP - 10 });
  A(lab, held([1, 1.12, 0.4, 0], (k) => ({ transform: `translate(-50%, -50%) scale(${k})` })), { duration: 150, delay: OUT - 40, fill: 'forwards' });
  const pap = bigs[bigs.length - 1];
  for (const b of bigs) if (b !== pap) A(b.g, [{ visibility: 'hidden' }, { visibility: 'hidden' }], { duration: 1, delay: SWAP + 10, fill: 'forwards' });
  A(pap.g, held([1, 0.62, 0.36, 0.18, 0.06, 0], (k) => T(cx + (pap.x - cx) * k, cy + (pap.y - cy) * k, 16 * (1 - k), k)),
    { duration: 200, delay: OUT, fill: 'forwards' });
  ov.append(stage, low, top, lab);
  document.body.appendChild(ov);

  const resume = () => { for (const a of heldAnims) { try { a.play(); } catch { /* gone */ } } heldAnims = []; };
  const t1 = setTimeout(() => { if (globalThis.__lime?.hold) return; stage.remove(); resume(); prepCheck(); }, SWAP);
  let done = false;
  const fin = () => {
    if (done || globalThis.__lime?.hold) return;           // hold: a debugging switch to inspect frames
    done = true; clearTimeout(t1); clearTimeout(t2); stage.remove(); resume();
    for (const a of anims) { try { a.cancel(); } catch { /* */ } }
    ov.remove(); if (trRunning === fin) trRunning = null;
    prepCheck();
  };
  const t2 = setTimeout(fin, OUT + 30 + 170 + 150 + 40);
  trRunning = fin;
}

// ---- settle postcard: the MVP polaroid (owner 2026-12-02 v3) -------------------------------------------------------------
// On the result screen (.settle--self) the line-up's best card — highest tier, then level — is shown again as a big tilted
// polaroid on the left of the postcard (.lm-mvp, styled by lime.css with its tape and rubber stamp). The game's own nodes
// are not changed; the polaroid is one extra element at the end of the stage, put back if a re-render drops it.
function mvpCheck() {
  const stage = document.querySelector('.app-root > .screen.settle--self .settle__stage');
  if (!stage) return;
  const ops = [...stage.querySelectorAll('.sop')];
  if (!ops.length) return;
  const score = (o) => {
    const tier = Number(/sop--t(\d+)/.exec(o.className)?.[1] || 0);
    const lv = Number(o.querySelector('.sop__lv .num')?.textContent || 0);
    return tier * 1000 + Math.min(lv, 999);
  };
  const best = ops.reduce((a, b) => (score(b) > score(a) ? b : a));
  const src = best.querySelector('.sop__art img')?.getAttribute('src');
  if (!src) return;
  let el = stage.querySelector(':scope > .lm-mvp');
  if (el && el.dataset.src === src) return;
  if (!el) { el = document.createElement('figure'); el.className = 'lm-mvp'; el.setAttribute('aria-hidden', 'true'); stage.append(el); }
  el.dataset.src = src;
  el.innerHTML = `<img alt="" src="${esc(src)}"><figcaption><b>MVP</b>${esc(best.getAttribute('title') || '')}</figcaption>`;
}
// ---- round ticket: an Angelina chibi per round (owner 2026-12-03 v6) ------------------------------------------------------
// lime.css draws art/ang/r<N>.webp on the ticket's sticker for .mpop[data-lm-ang="N"]; N = (round − 1) mod 9, read from the
// ticket's own round number (random if it has none). Only a data attribute is added; the game's nodes are not changed.
const ANG_N = 9;
let angPre = false;
function angCheck() {
  for (const m of document.querySelectorAll('.mpop:not([data-lm-ang])')) {
    const n = parseInt(m.querySelector('.mpop__new')?.textContent || '', 10);
    m.dataset.lmAng = String(Number.isFinite(n) && n > 0 ? (n - 1) % ANG_N : Math.floor(Math.random() * ANG_N));
  }
  if (!angPre && document.querySelector('.screen.gm')) {
    angPre = true;
    const go = () => { for (let i = 0; i < ANG_N; i++) { const im = new Image(); im.decoding = 'async'; im.src = new URL(`art/ang/r${i}.webp`, import.meta.url).href; } };
    const ric = globalThis.requestIdleCallback;
    if (ric) ric(go, { timeout: 4000 }); else setTimeout(go, 1500);
  }
}
let mvpQueued = false;
function mvpWatch() {
  new MutationObserver(() => {
    if (mvpQueued) return;
    mvpQueued = true;
    requestAnimationFrame(() => {
      mvpQueued = false;
      try { mvpCheck(); } catch (e) { console.warn('[lime] mvp', e); }
      try { angCheck(); } catch (e) { console.warn('[lime] ang', e); }
    });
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


if (document.documentElement.dataset.uiTheme === 'lime') {
  const t0 = performance.now();
  recolorAll();
  watch();
  try { earWatch(); } catch (e) { console.warn('[lime] ears', e); }
  try { hudSprings(); } catch (e) { console.warn('[lime] springs', e); }
  try { mvpWatch(); } catch (e) { console.warn('[lime] mvp', e); }
  // a stylesheet that was still loading at this moment is caught by its load event; one more sweep after first paint
  // catches sheets that finished in between without a load listener
  setTimeout(recolorAll, 1500);
  prepCheck();
  globalThis.__lime = { recolorMs: Math.round(performance.now() - t0), recolorValue, earOf, earSweep, starTransition, prepCheck, mvpCheck, angCheck, log: LOG };
}
