// 月行水上 (yxss) UI theme — runtime module. The theme manifest maps /js/ui/compat.js here, so this runs before any
// screen renders (main imports compat.js first) and then hands over to the real compat.js.
// 1. Palette transform: every same-origin stylesheet of the web UI is recoloured in place (CSSOM): mint accents become the
//    event's azure, the greenish dark greys become night-sea navy. Gameplay colours (tiers, rarity, HP …) stay.
// 2. Screen changes play a layered cut after P3 Reload's menus: ink burst from the tap, the destination's name swinging
//    round a disc that opens onto the new screen, slashes, glass and bubbles — all on damped springs.
// 3. In-match HUD values spring when they change; levelling up the shop fires the shard burst (after the official
//    collaboration PV's evoker shot): a diagonal blast of black / white shards from the level card, then a hard
//    inversion to white and blue. It sits above the field but never takes clicks and is gone in about 1.4 s.
// Everything is local to this page; nothing is stored or sent anywhere.

export * from '/js/ui/compat.js?yxss';

const OWN = '/yxss/yxss.css';           // this theme's own CSS: never recoloured
// 准备阶段 (确认本局信息 / 选择策略) wears the 卫戍协议终端 theme's look in its own colours (owner, 2026-11-27): its sheet is
// never recoloured either, nor are inline colours inside those two screens; every sheet colour the recolour changes is
// logged ([style, property, official, recoloured, priority]) so those screens can have the official ones back (prepCheck)
const OWN_PREP = '/yxss/prep.css';
const LOG = [];
const ACCENT_H = 242, NEUTRAL_H = 263;  // OKLCH hues: azure / navy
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
  // accents (mint) -> azure; the greenish dark greys of the web UI -> the night-sea navy of the event UI
  if (C >= 0.06) return fromOklch(Math.max(0.14, L > 0.6 ? L - 0.08 : L), Math.min(0.19, C * 1.22), ACCENT_H);
  if (L < 0.42) return fromOklch(L, Math.min(0.085, 0.034 + C * 2.4) * (L < 0.08 ? 0.6 : 1), NEUTRAL_H);
  return fromOklch(L, Math.min(C, 0.02), 250);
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
  try { walk(rules); } catch (e) { console.warn('[yxss] recolor', href, e); }
  prepCheck();
}
// a few overlays (rotate prompt, room danmaku, music / feedback panels …) set their colours inline from JS: recolour
// those when they are added — never inside the match screen (.gm), the two pre-match screens (卫戍协议终端 colours)
// or on a gameplay-coloured element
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

// ---- screen transitions — after the P3 Reload opening (1:55–1:58) -------------------------------------------------------
// main.js renders <Screen key=route/>, so a route change removes the old .screen from .app-root and adds the new one in the
// same commit. The old node is kept in a fixed overlay while the cut plays, all on WAAPI / CSS animations:
//   0–140 ms    the old screen washes out into bright cyan and white
//   40–560      the music player swings in on its strap (a damped spring) with the destination's name on its screen, drifts
//   300–560     diagonal bands — cyan, ultramarine, white, a black hairline — race in from the lower left (each on a damped
//               spring) and cover everything; at 570 the old screen is dropped under them, the new one is already there
//   575–1130    the destination's mark (pixel numerals, its name, a cyan bar) lands on the bands on a spring, flickers
//               blue → black on its white slab while the bands race on out to the upper right and black and blue lines
//               cut across, then slides off after them
// Only menu changes play it (title / lobby / room, and the one step into a match). Once a match is on — 确认本局信息
// onwards — and when it ends, screens change without it. The overlay never takes pointer events.
const ROUTE_MARK = {
  title: ['00', 'SUR LE LAC', '月行水上'], lobby: ['01', 'ALLIANCE', '同盟大厅'],
  room: ['02', 'OPERATION', '作战房间'], game: ['03', 'DEPLOYMENT', '部署开始'],
};
function routeOf(el) {
  const c = el.classList;
  if (c.contains('title-screen')) return 'title';
  if (c.contains('lobby-screen')) return 'lobby';
  if (c.contains('room-screen')) return 'room';
  // the match's own screens: loading, 确认本局信息 (brief / diy-check), the band draft, the match, the result / settle
  if (['gm', 'gload', 'brief', 'draft', 'settle', 'result'].some((k) => c.contains(k))) return 'game';
  return '';
}
const MENU = new Set(['title', 'lobby', 'room']);
const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// a damped spring (overshoots ~10 %, settles) — falls back to an ease-out where linear() easing is unknown
const SPRING_OK = !!globalThis.CSS?.supports?.('animation-timing-function', 'linear(0, 1)');
const TR_SPRING = SPRING_OK
  ? 'linear(0, .009, .035 2.1%, .141 4.4%, .723 12.9%, .938 16.7%, 1.017 19.4%, 1.067, 1.099 24.3%, 1.108 26%, 1.1, 1.078 30.2%, 1.006 38.3%, .983 42.9%, .977 47.4%, .987 55.6%, 1.002 68.8%, 1.002 78.4%, 1)'
  : 'cubic-bezier(.16, 1.3, .3, 1)';
const SOFT = SPRING_OK
  ? 'linear(0, .02, .08 3%, .32 8%, .62 14%, .84 21%, .98 28%, 1.04 35%, 1.045 41%, 1.02 52%, .997 66%, 1)'
  : 'cubic-bezier(.2, 1.15, .35, 1)';
// shard polygons (unit box), like the event's glass_*.png pieces (the shop burst uses them)
const SHARDS = ['0 30%,100% 0,62% 100%', '0 0,100% 40%,20% 100%', '10% 0,100% 55%,0 100%', '0 60%,70% 0,100% 100%', '0 0,100% 0,55% 100%'];
function shardHTML(n, cls, colors) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const w = rnd(1.2, 4.2).toFixed(1);
    s += `<i class="${cls}" style="left:${rnd(18, 96).toFixed(1)}%;top:${rnd(4, 92).toFixed(1)}%;width:${w}%;--r:${rnd(-60, 60) | 0}deg;`
      + `--dx:${rnd(10, 34).toFixed(1)}vw;--dy:${rnd(-30, -6).toFixed(1)}vh;--d:${rnd(0, 120) | 0}ms;`
      + `clip-path:polygon(${SHARDS[i % SHARDS.length]});background:${colors[i % colors.length]}"></i>`;
  }
  return s;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// the player, drawn lying flat (the overlay tilts it): strap, key ring, a white body with a heavy black underside, the
// cap seam, the screen — the destination's name goes on the screen in the pixel face
function playerSVG(word) {
  return '<svg viewBox="0 0 1100 300" aria-hidden="true">'
    + '<path d="M150 196 C96 150 70 40 -260 -320" fill="none" stroke="#050816" stroke-width="22" stroke-linecap="round"/>'
    + '<circle cx="150" cy="200" r="34" fill="none" stroke="#050816" stroke-width="18"/><circle cx="150" cy="200" r="34" fill="none" stroke="#fff" stroke-width="6"/>'
    + '<rect x="186" y="74" width="890" height="190" rx="95" fill="#050816"/>'
    + '<rect x="190" y="40" width="880" height="190" rx="95" fill="#fff" stroke="#050816" stroke-width="12"/>'
    + '<path d="M268 46 V224 M298 46 V224" stroke="#050816" stroke-width="7"/>'
    + '<rect x="360" y="76" width="566" height="118" rx="6" fill="#fff" stroke="#050816" stroke-width="10"/>'
    + '<rect x="375" y="91" width="536" height="88" fill="none" stroke="#050816" stroke-width="3"/>'
    + `<text x="643" y="160" text-anchor="middle" font-family="'YX Pix', monospace" font-size="62" fill="#050816" letter-spacing="2">${esc(word)}</text>`
    + '<path d="M990 74 Q1040 100 1044 146" stroke="#d7e3f4" stroke-width="12" fill="none" stroke-linecap="round"/>'
    + '</svg>';
}
// the bands (top → bottom in the tilted frame; together they cover it) and the lines that cut across afterwards
const BANDS = [[0.12, '#14b0f0'], [0.05, '#fff'], [0.18, '#1440ff'], [0.14, '#14b0f0'], [0.015, '#050816'], [0.1, '#fff'],
  [0.16, '#14b0f0'], [0.06, '#1440ff'], [0.175, '#14b0f0']];
const BAND_ORDER = [3, 6, 1, 8, 0, 4, 7, 2, 5];           // arrival order, so they don't stack in a plain cascade
const LINES = [[0.47, 0.03, '#050816', 0], [0.515, 0.011, '#1440ff', 40], [0.6, 0.006, '#050816', 170]];
const ANG = -32;
let running = null;
function screenTransition(oldEl, newEl) {
  running?.();
  if (reduced?.matches || document.hidden) return;
  const root = newEl.parentElement;
  if (!root) return;
  const to = routeOf(newEl), from = routeOf(oldEl);
  if (!MENU.has(from) || !to) return;                  // only out of a menu screen: inside a match (确认本局信息 onwards),
                                                        // leaving it and any other screen change go without it
  let held = [];
  try { held = newEl.getAnimations({ subtree: true }); for (const a of held) a.pause(); } catch { held = []; }
  if (globalThis.__yxss) globalThis.__yxss.tr = (globalThis.__yxss.tr || 0) + 1;
  const R = root.getBoundingClientRect(), W = R.width, H = R.height;
  const D = Math.hypot(W, H);
  const px = (v) => `${v.toFixed(1)}px`;
  const [code, en, cn] = ROUTE_MARK[to] || ROUTE_MARK.title;

  const ov = document.createElement('div');
  ov.className = 'yx-tr';
  ov.setAttribute('aria-hidden', 'true');
  const mw = Math.min(W * 0.78, H * 1.7), ms = Math.min(H * 0.052, W * 0.03);
  ov.style.cssText = `left:${R.left}px;top:${R.top}px;width:${W}px;height:${H}px;--ang:${ANG}deg;--mw:${px(mw)};--ms:${px(ms)};`
    + `--fx:${px(W / 2 - D * 0.75)};--fy:${px(H / 2 - D / 2)};--fw:${px(D * 1.5)};--fh:${px(D)}`;
  // stage: the old screen, the wash, the player — dropped as soon as the bands cover it
  const stage = document.createElement('div');
  stage.className = 'yx-tr__stage';
  const ghost = document.createElement('div');
  ghost.className = 'yx-tr__ghost';
  ghost.appendChild(oldEl);
  const wash = document.createElement('i');
  wash.className = 'yx-tr__wash';
  const mp = document.createElement('div');
  mp.className = 'yx-tr__mp';
  mp.innerHTML = playerSVG(en);
  stage.append(ghost, wash, mp);
  // the mark (over the bands: it lands on them as they close, and leaves with them)
  const mark = document.createElement('div');
  mark.className = 'yx-tr__mark';
  mark.innerHTML = `<b class="yx-tr__code">${esc(code)}</b><span class="yx-tr__en">${esc(en)}</span><span class="yx-tr__cn"><i></i>${esc(cn)}</span>`;
  const mkFrame = (cls, rows) => {
    const f = document.createElement('div');
    f.className = 'yx-tr__frame ' + cls;
    f.innerHTML = rows;
    return f;
  };
  let y = 0, bh = '';
  for (const [h, c] of BANDS) { bh += `<i class="yx-tr__band" style="--y:${(y * 100).toFixed(2)}%;--h:${(h * 100 + 0.25).toFixed(2)}%;--c:${c}"></i>`; y += h; }
  const bands = mkFrame('yx-tr__bands', bh);
  const lines = mkFrame('yx-tr__lines', LINES.map(([ly, h, c]) => `<i class="yx-tr__band" style="--y:${(ly * 100).toFixed(2)}%;--h:${(h * 100).toFixed(2)}%;--c:${c}"></i>`).join(''));
  ov.append(stage, bands, mark, lines);
  document.body.appendChild(ov);

  // ---- the timeline ----
  const anims = [];
  const A = (el, kf, o) => { try { const a = el.animate(kf, { fill: 'both', ...o }); anims.push(a); return a; } catch { return null; } };
  const SWAP = 570, T_END = 1140;
  A(stage, [{ opacity: 1 }, { opacity: 1, offset: 0.985 }, { opacity: 0 }], { duration: SWAP + 8, fill: 'forwards' });
  A(ghost, [{ transform: 'scale(1)' }, { transform: 'scale(1.04)' }], { duration: SWAP, easing: 'cubic-bezier(.3, 0, .6, 1)' });
  A(wash, [{ opacity: 0 }, { opacity: 0.94 }], { duration: 150, easing: 'cubic-bezier(.3, 0, .5, 1)' });
  A(mp, [
    { transform: `translate(-50%, -50%) translate(${px(W * 0.12)}, ${px(-H * 0.95)}) rotate(${ANG - 30}deg)`, easing: TR_SPRING },
    { transform: `translate(-50%, -50%) rotate(${ANG}deg)`, offset: 0.72, easing: 'linear' },
    { transform: `translate(-50%, -50%) translate(${px(W * 0.025)}, ${px(-H * 0.02)}) rotate(${ANG + 1.5}deg)` },
  ], { duration: SWAP + 40, delay: 40 });
  bands.querySelectorAll('.yx-tr__band').forEach((b, i) => {
    const k = BAND_ORDER[i];
    A(b, [{ transform: 'translateX(-101%)', easing: TR_SPRING }, { transform: 'translateX(0)' }], { duration: 480, delay: 300 + k * 24 });
  });
  bands.querySelectorAll('.yx-tr__band').forEach((b, i) => {
    const k = BAND_ORDER[i];
    A(b, [{ transform: 'translateX(0)' }, { transform: 'translateX(101%)' }], { duration: 300, delay: 610 + k * 26, easing: 'cubic-bezier(.55, 0, .8, .35)', composite: 'replace', fill: 'forwards' });
  });
  lines.querySelectorAll('.yx-tr__band').forEach((b, i) => {
    A(b, [{ transform: 'translateX(-101%)' }, { transform: 'translateX(101%)' }], { duration: 420 - i * 40, delay: 740 + LINES[i][3], easing: 'cubic-bezier(.45, 0, .4, 1)' });
  });
  const dx = Math.cos(ANG * Math.PI / 180), dy = Math.sin(ANG * Math.PI / 180);
  A(mark, [
    { transform: 'translate(-50%, -50%) scale(1.22)', opacity: 0, easing: TR_SPRING },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.4, easing: 'linear' },
    { transform: `translate(-50%, -50%) translate(${px(dx * W * 0.015)}, ${px(dy * W * 0.015)}) scale(1)`, opacity: 1, offset: 0.64, easing: 'cubic-bezier(.6, 0, .9, .4)' },
    { transform: `translate(-50%, -50%) translate(${px(dx * W * 0.42)}, ${px(dy * W * 0.42)}) scale(.96)`, opacity: 0 },
  ], { duration: 550, delay: 575 });
  // the swap: the old screen goes, the new one (live under the bands since the first frame) settles from 1.04×
  let zoom = null;
  const resume = () => { for (const a of held) { try { a.play(); } catch { /* gone */ } } held = []; };
  const t1 = setTimeout(() => {
    if (globalThis.__yxss?.hold) return;
    stage.remove();
    resume();
    if (to !== 'game') try { zoom = newEl.animate([{ transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 700, easing: SOFT }); } catch { /* no WAAPI */ }
  }, SWAP);
  let done = false;
  const fin = () => {
    if (done || globalThis.__yxss?.hold) return;           // hold: a debugging switch to inspect frames
    done = true; clearTimeout(t1); clearTimeout(t2); resume();
    for (const a of anims) { try { a.cancel(); } catch { /* */ } }
    ov.remove(); if (running === fin) running = null;
  };
  const t2 = setTimeout(fin, T_END);
  running = () => { try { zoom?.finish(); } catch { /* */ } fin(); };
}

function watch() {
  const onNode = (n) => {
    if (n.nodeType !== 1 || n.classList.contains('yx-tr') || n.classList.contains('yx-burst')) return;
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
      try { screenTransition(gone, came); } catch (e) { console.warn('[yxss] transition', e); }
    }
    if (gone || came) prepCheck();
  }).observe(document.documentElement, { childList: true, subtree: true });
}

// ---- 准备阶段 = 卫戍协议终端 (owner, 2026-11-27) ---------------------------------------------------------------------------
// 确认本局信息 and 选择策略 wear the 卫戍协议终端 theme: the manifest maps their modules to that theme's own files and
// prep.css carries its rules for them. That theme shows the official colours, so while one of those screens is up every
// sheet colour the recolour changed (LOG) goes back to the official one; the azure comes back when the match starts.
// Coming from the room, the switch waits until the screen cut has dropped the old screen (it is under the bands by then).
let prepOn = false, prepDone = 0, prepWait = 0;
function prepApply(on) {
  for (const [st, p, was, now, pr] of LOG) { try { st.setProperty(p, on ? was : now, pr); } catch { /* sheet gone */ } }
  prepOn = on;
  prepDone = LOG.length;
}
function prepCheck() {
  const on = !!document.querySelector('.app-root > .screen.brief, .app-root > .screen.draft');
  if (on && !prepOn && document.querySelector('.yx-tr__stage')) {
    clearTimeout(prepWait);
    prepWait = setTimeout(prepCheck, 100);
    return;
  }
  if (on !== prepOn) { prepApply(on); return; }
  if (on && LOG.length > prepDone) {          // a sheet recoloured while one of them is up: its colours go back too
    for (let i = prepDone; i < LOG.length; i++) { const [st, p, was, , pr] = LOG[i]; try { st.setProperty(p, was, pr); } catch { /* */ } }
    prepDone = LOG.length;
  }
}

// ---- shop level-up burst (官方 PV 0:43–0:46) -----------------------------------------------------------------------------
// It bursts out of the shop's level number: the blast's narrow tip sits on the number's centre and opens toward the upper
// right. Damped slow motion (v4.8, owner): phase A snaps most of the way out in ~120 ms, then hangs and creeps on with a
// small overshoot (azure wedge, black/white shards, a black figure at the tip, LEVEL UP type along the diagonal) until the
// hard cut at 1 s to phase B (inverted: white wedge, blue shards, blue figure, the new level), which drifts and settles,
// then peels away by ~2.2 s (timings in 40-fx.css). pointer-events: none throughout, below pop-ups and modals.
let burstOn = null;
function shopBurst(card, level, chained = false) {
  if (reduced?.matches || document.hidden) return;
  // a level-up confirmed with the 召唤器 out: the shot goes first and breaks the number, the burst follows
  if (!chained) {
    if (evk && !evkShot) evkFire();
    const since = performance.now() - evkShotAt;
    if (since < EVK_LEAD) { setTimeout(() => { if (card.isConnected) shopBurst(card, level, true); }, EVK_LEAD - since); return; }
  }
  const r = card.getBoundingClientRect();
  if (!r.width) return;
  burstOn?.remove();
  // the tip: the number's centre (it may be hidden while the shot breaks it — visibility keeps its box)
  const nr = (card.querySelector?.('.lvcard__num') || card).getBoundingClientRect();
  const x = nr.width ? nr.left + nr.width / 2 : r.left + r.width * 0.5, y = nr.width ? nr.top + nr.height / 2 : r.top + r.height * 0.5;
  const vw = innerWidth;
  const W = Math.min(vw * 0.62, 1000, Math.max(280, (vw - x) * 1.05)), H = W * 0.56;
  const b = document.createElement('div');
  b.className = 'yx-burst';
  b.setAttribute('aria-hidden', 'true');
  b.style.cssText = `left:${x.toFixed(0)}px;top:${(y - H).toFixed(0)}px;width:${W.toFixed(0)}px;height:${H.toFixed(0)}px;--h:${H.toFixed(0)}px`;
  const lv = String(level).replace(/[^\dA-Za-z]/g, '').slice(0, 3);
  b.innerHTML = '<i class="yx-burst__wedge"></i><i class="yx-burst__a"></i><i class="yx-burst__b"></i>'
    + '<div class="yx-burst__type"><span class="yx-burst__t1">LEVEL</span><span class="yx-burst__t2">UP!</span>'
    + `<span class="yx-burst__t3">调度中心<em>Lv.${lv}</em></span><span class="yx-burst__t4">THE SHOP RISES</span></div>`
    + '<i class="yx-burst__fig"></i><i class="yx-burst__flash"></i>'
    + `<div class="yx-burst__bits">${shardHTML(9, 'yx-burst__bit', ['#fff', '#050816', '#0e9bf2', '#3df2ff'])}</div>`;
  for (const bit of b.querySelectorAll('.yx-burst__bit')) {          // the bits start on the number (the tip)
    bit.style.setProperty('--sx', `${(-parseFloat(bit.style.left) / 100 * W).toFixed(0)}px`);
    bit.style.setProperty('--sy', `${((1 - parseFloat(bit.style.top) / 100) * H).toFixed(0)}px`);
  }
  document.body.appendChild(b);
  burstOn = b;
  if (evk && evkShot) evkHide();                        // the figure at the tip takes over from the white gun
  setTimeout(() => { b.remove(); if (burstOn === b) burstOn = null; }, 2400);
}
const lastLv = new WeakMap();
function shopWatch() {
  const check = (el) => {
    const n = parseInt(el.textContent, 10);
    const before = lastLv.get(el);
    lastLv.set(el, n);
    if (before === undefined || !(n > before) || !el.closest('.screen.gm')) return;
    try { shopBurst(el.closest('.lvcard') || el, n); } catch (e) { console.warn('[yxss] burst', e); }
  };
  new MutationObserver((list) => {
    for (const m of list) {
      const t = m.type === 'characterData' ? m.target.parentElement : m.target;
      if (t?.nodeType !== 1) continue;
      const el = t.closest?.('.lvcard__num');
      if (el) { check(el); continue; }
      if (m.type === 'childList') for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        const f = n.matches('.lvcard__num') ? n : n.querySelector?.('.lvcard__num');
        if (f) lastLv.set(f, parseInt(f.textContent, 10));   // a newly mounted card: remember the level, don't fire
      }
    }
  }).observe(document.documentElement, { childList: true, characterData: true, subtree: true });
}

// ---- shop motion: cards fly in on a damped spring whenever the shop rolls (new cards, bought slots) and when it mounts
// Only the individual translate / rotate / scale / opacity properties are animated (fill: backwards), so the CSS hover
// lift takes over again as soon as a card has landed. Nothing here touches layout or click targets.
function shopMotion() {
  if (reduced?.matches) return;
  let queued = new Set(), raf = 0;
  const flush = () => {
    raf = 0;
    const list = [...queued].filter((c) => c.isConnected && c.closest('.screen.gm'));
    queued = new Set();
    list.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    list.forEach((c, i) => {
      const kf = c.classList.contains('scard--sold')
        ? [{ scale: '1.35', rotate: '-10deg', opacity: 0 }, { scale: '1', rotate: '0deg', opacity: 1 }]
        : [{ translate: '.9rem .36rem', rotate: '7deg', scale: '.86', opacity: 0 }, { translate: '0 0', rotate: '0deg', scale: '1', opacity: 1 }];
      try { c.animate(kf, { duration: 760, delay: i * 55, easing: TR_SPRING, fill: 'backwards' }); } catch { /* no WAAPI */ }
    });
  };
  const want = (c) => { queued.add(c); if (!raf) raf = requestAnimationFrame(flush); };
  new MutationObserver((list) => {
    for (const m of list) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t?.closest?.('.shopbar')) continue;
      if (m.type === 'attributes') { const c = t.closest('.scard'); if (c) want(c); continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches('.scard, .lvcard')) want(n);
        else n.querySelectorAll?.('.scard, .lvcard').forEach(want);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
}

// ---- shop silhouettes: each operator card gets its portrait's URL as --art; the CSS draws two flat blue copies of it
// (drop-shadow fills), and the real portrait only wipes in on hover / while the card is armed
function shopArt() {
  const put = (img) => {
    const c = img.closest('.scard');
    const u = img.currentSrc || img.src;
    if (!c || !u) return;
    const v = `url(${JSON.stringify(u)})`;
    if (c.style.getPropertyValue('--art') !== v) c.style.setProperty('--art', v);
  };
  const sweep = (root) => root.querySelectorAll?.('.shopbar .scard__art').forEach(put);
  new MutationObserver((list) => {
    for (const m of list) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (m.type === 'attributes') { if (t?.classList?.contains('scard__art')) put(t); continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.classList.contains('scard__art')) put(n);
        else if (n.querySelector) n.querySelectorAll('.scard__art').forEach(put);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  sweep(document);
}

// ---- 剪影 switch (owner's request 2026-11-27): a small button under 收起 in the shop's funds column turns the shop's
// two-tone silhouettes off (the operators' own portraits show) and on again. The choice stays on this device
// (localStorage sp.yxss.sil); html[data-yx-sil-off] is what the CSS reads. It lives inside the shop bar on purpose: the
// row above the cards (冻结 / 刷新) floats over the bench's last pads, and a button there would take their taps. Appended
// as the column's last child, so Preact re-rendering the column never moves it.
const SIL_KEY = 'sp.yxss.sil';
let silOn = (() => { try { return localStorage.getItem(SIL_KEY) !== 'off'; } catch { return true; } })();
const SIL_ICON = '<svg class="yx-silsw__ico" viewBox="0 0 24 24" aria-hidden="true"><path class="yx-silsw__b" d="M12 3.6a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 0 1 0-9.2zM2.8 22.4c.7-5.3 4.4-8.3 9.2-8.3s8.5 3 9.2 8.3z"/><path class="yx-silsw__f" d="M12 3.6a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 0 1 0-9.2zM2.8 22.4c.7-5.3 4.4-8.3 9.2-8.3s8.5 3 9.2 8.3z"/></svg>';
function silApply(on) {
  document.documentElement.toggleAttribute('data-yx-sil-off', !on);
  for (const b of document.querySelectorAll('.yx-silsw')) {
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? '剪影模式：开（点一下显示干员原画）' : '剪影模式：关（点一下换回剪影）';
    const st = b.querySelector('.yx-silsw__state');
    if (st) st.textContent = on ? 'ON' : 'OFF';
  }
}
function silButton() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'yx-silsw';
  b.setAttribute('aria-label', '剪影模式');
  b.innerHTML = `${SIL_ICON}<span>剪影</span><b class="yx-silsw__state"></b>`;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    silOn = !silOn;
    try { localStorage.setItem(SIL_KEY, silOn ? 'on' : 'off'); } catch { /* kept for this page only */ }
    silApply(silOn);
  });
  return b;
}
function silWatch() {
  let queued = false;
  const check = () => {
    queued = false;
    let added = false;
    for (const col of document.querySelectorAll('.gm .shopbar .funds')) {
      if (col.querySelector(':scope > .yx-silsw')) continue;
      col.appendChild(silButton());
      added = true;
    }
    if (added) silApply(silOn);
  };
  silApply(silOn);
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(check); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  check();
}

// ---- 召唤器: a white silhouette straight to the left of the level number, aimed level at it, while the card asks 确认升级. Confirming fires it: the
// gun kicks and springs back, a thin white line shoots from the muzzle into the number on a damped spring (overshoots,
// wobbles, settles), the number shatters into pieces, and the level-up burst follows (EVK_LEAD ms after the shot); the
// new number pops back in afterwards. Fixed overlays, pointer-events: none.
const EVK_LEAD = 320, EVK_HIT = 80, EVK_NUM_BACK = 1400, EVK_AIM = 0;
let evk = null, evkShot = false, evkShotAt = -1e9, evkCard = null, evkOff = 0, evkNumT = 0;
const evkNum = (card) => card?.querySelector?.('.lvcard__num') || null;
function evkPlace(card) {
  const r = card.getBoundingClientRect();
  const n = (evkNum(card) || card).getBoundingClientRect();
  const w = Math.max(64, r.width * 1.12), h = w * 0.6;
  const tx = n.left + n.width / 2, ty = n.top + n.height / 2;           // the target: the number's centre
  const a = EVK_AIM * Math.PI / 180, d = Math.max(w * 0.62, r.width * 0.72);
  const mx = tx - d * Math.cos(a), my = ty - d * Math.sin(a);           // the muzzle, straight to the left of it (EVK_AIM 0)
  const left = mx - 0.97 * w, top = my - 0.27 * h;                      // the art's muzzle sits at (97 %, 27 %)
  evk.style.cssText = `left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;--w:${w.toFixed(1)}px;--aim:${EVK_AIM}deg;--len:${d.toFixed(1)}px;`
    + `--rx:${(tx - left).toFixed(1)}px;--ry:${(ty - top).toFixed(1)}px`;
}
function evkShow(card) {
  clearTimeout(evkOff);
  if (evk && evkShot) evkHide(true);                  // armed again while the last shot is still fading: a fresh gun
  evkCard = card;
  if (evk) { evkPlace(card); return; }
  if (reduced?.matches) return;
  evk = document.createElement('div');
  evk.className = 'yx-evk';
  evk.setAttribute('aria-hidden', 'true');
  evk.innerHTML = '<i class="yx-evk__ret"></i><div class="yx-evk__in"><i class="yx-evk__g"></i><span class="yx-evk__shot"><i></i></span><i class="yx-evk__flash"></i></div>';
  evkPlace(card);
  document.body.appendChild(evk);
  evkShot = false;
  try {
    evk.querySelector('.yx-evk__in').animate([{ translate: '-.5rem .04rem', rotate: '-14deg', scale: '.7', opacity: 0 }, { translate: '0 0', rotate: '0deg', scale: '1', opacity: 1 }],
      { duration: 680, easing: TR_SPRING, fill: 'backwards' });
    evk.querySelector('.yx-evk__ret').animate([{ scale: '1.9', rotate: '-80deg', opacity: 0 }, { scale: '1', rotate: '0deg', opacity: 1 }],
      { duration: 620, delay: 90, easing: TR_SPRING, fill: 'backwards' });
  } catch { /* no WAAPI */ }
}
function evkHide(now = false) {
  const e = evk;
  if (!e) return;
  evk = null; evkCard = null;
  if (now) { e.remove(); return; }
  try { e.animate([{ opacity: 1 }, { translate: '-.32rem 0', scale: '.85', opacity: 0 }], { duration: 220, easing: 'cubic-bezier(.5, 0, .9, .5)', fill: 'forwards' }).onfinish = () => e.remove(); }
  catch { e.remove(); }
}
// the number breaks where the line hits it: a copy of it (its computed type) cut into wedges around the impact, the
// wedges crack apart, then fly off (out from the centre and along the shot, a little gravity) and spin out; glass bits
// and a flash at the impact. The real number stays hidden until the new one pops back in.
function evkShatter(num, ux, uy) {
  if (!num?.isConnected) return;
  const r = num.getBoundingClientRect();
  if (!r.width) return;
  const cs = getComputedStyle(num);
  const w = num.offsetWidth, h = num.offsetHeight, s = Math.max(w, h);
  const T = ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'color', 'padding-top', 'padding-right',
    'padding-bottom', 'padding-left', 'paint-order', '-webkit-text-stroke-width', '-webkit-text-stroke-color', 'filter', 'text-align']
    .map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';').replace(/"/g, "'");
  const text = esc(num.textContent.trim());
  const box = document.createElement('div');
  box.className = 'yx-shat';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `left:${(r.left + r.width / 2 - w / 2).toFixed(1)}px;top:${(r.top + r.height / 2 - h / 2).toFixed(1)}px;width:${w}px;height:${h}px;`
    + `rotate:${cs.rotate === 'none' ? '0deg' : cs.rotate};scale:${cs.scale === 'none' ? '1' : cs.scale}`;
  const N = 7, base = rnd(0, 360), cx = 50 + rnd(-6, 6), cy = 50 + rnd(-6, 6), R = 150;
  const ang = Array.from({ length: N + 1 }, (_, i) => (i === N ? base + 360 : base + i * (360 / N) + rnd(-13, 13)));
  const pt = (deg) => [cx + R * Math.cos(deg * Math.PI / 180), cy + R * Math.sin(deg * Math.PI / 180)];
  const f = (p) => `${p[0].toFixed(1)}% ${p[1].toFixed(1)}%`;
  const wedges = [];
  let html = '';
  for (let i = 0; i < N; i++) {
    const a0 = ang[i], a1 = ang[i + 1], m = (a0 + a1) / 2;
    const p0 = pt(a0), p1 = pt(a1), pm = pt(m);
    const g = [(cx + p0[0] + p1[0]) / 3, (cy + p0[1] + p1[1]) / 3];
    html += `<i class="yx-shat__p" style="clip-path:polygon(${f([cx, cy])},${f(p0)},${f(pm)},${f(p1)});transform-origin:${f(g)}"><b style="${T}">${text}</b></i>`;
    wedges.push(m);
  }
  const COL = ['#fff', '#1440ff', '#050816', '#3df2ff'];
  for (let i = 0; i < 9; i++) {
    const z = (s * rnd(0.12, 0.26)).toFixed(1);
    html += `<i class="yx-shat__bit" style="width:${z}px;height:${z}px;left:${cx.toFixed(1)}%;top:${cy.toFixed(1)}%;background:${COL[i % COL.length]};clip-path:polygon(${SHARDS[i % SHARDS.length]})"></i>`;
  }
  html += `<i class="yx-shat__ring" style="left:${cx.toFixed(1)}%;top:${cy.toFixed(1)}%"></i><i class="yx-shat__star" style="left:${cx.toFixed(1)}%;top:${cy.toFixed(1)}%"></i>`;
  box.innerHTML = html;
  document.body.appendChild(box);
  num.style.visibility = 'hidden';
  const A = (el, kf, o) => { try { el.animate(kf, { fill: 'both', ...o }); } catch { /* no WAAPI */ } };
  box.querySelectorAll('.yx-shat__p').forEach((p, i) => {
    const m = wedges[i] * Math.PI / 180, ox = Math.cos(m), oy = Math.sin(m), D = s * rnd(0.9, 1.6);
    const dx = ox * D + ux * s * 0.4, dy = oy * D + uy * s * 0.4 + s * 0.3;
    const dur = rnd(680, 860);
    // a hairline crack first, then the piece flies (fast out, slow to a stop) and only fades at the end
    A(p, [
      { translate: '0 0', rotate: '0deg', scale: '1', easing: 'linear' },
      { translate: `${(ox * s * 0.04).toFixed(1)}px ${(oy * s * 0.04).toFixed(1)}px`, rotate: '0deg', scale: '1', offset: 0.1, easing: 'cubic-bezier(.16, .8, .3, 1)' },
      { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, rotate: `${rnd(-170, 170).toFixed(0)}deg`, scale: '1.12' },
    ], { duration: dur });
    A(p, [{ opacity: 1 }, { opacity: 1, offset: 0.72 }, { opacity: 0 }], { duration: dur });
  });
  box.querySelectorAll('.yx-shat__bit').forEach((b) => {
    const m = rnd(0, Math.PI * 2), D = s * rnd(0.9, 2.1);
    const bx = Math.cos(m) * D + ux * s * 0.6, by = Math.sin(m) * D + uy * s * 0.6 + s * 0.4;
    A(b, [{ translate: '-50% -50%', rotate: '0deg', scale: '.3', opacity: 1 },
      { translate: `calc(-50% + ${bx.toFixed(1)}px) calc(-50% + ${by.toFixed(1)}px)`, rotate: `${rnd(-300, 300).toFixed(0)}deg`, scale: '1', opacity: 0 }],
    { duration: rnd(520, 780), delay: rnd(0, 40), easing: 'cubic-bezier(.15, .75, .3, 1)' });
  });
  A(box.querySelector('.yx-shat__star'), [{ scale: '0', opacity: 1 }, { scale: '1.5', opacity: 1, offset: 0.3 }, { scale: '.2', opacity: 0 }], { duration: 200, easing: 'ease-out' });
  A(box.querySelector('.yx-shat__ring'), [{ scale: '.25', opacity: 1 }, { scale: '1.7', opacity: 0 }], { duration: 380, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  setTimeout(() => box.remove(), 900);
  clearTimeout(evkNumT);
  evkNumT = setTimeout(() => {
    num.style.visibility = '';
    try { num.animate([{ scale: '1.7', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 560, easing: TR_SPRING }); } catch { /* no WAAPI */ }
  }, EVK_NUM_BACK);
}
function evkFire() {
  const e = evk;
  if (!e || evkShot) return;
  evkShot = true; evkShotAt = performance.now();
  const card = evkCard;
  if (card?.isConnected) evkPlace(card);
  const g = e.querySelector('.yx-evk__g'), shot = e.querySelector('.yx-evk__shot'), line = shot.firstChild, fl = e.querySelector('.yx-evk__flash');
  try {
    // the kick: up and back, then a damped return
    g.animate([
      { rotate: '0deg', translate: '0 0' }, { rotate: '-15deg', translate: '-.07rem .02rem', offset: 0.1 },
      { rotate: '5deg', translate: '.02rem 0', offset: 0.32 }, { rotate: '-2.2deg', translate: '-.01rem 0', offset: 0.52 },
      { rotate: '.8deg', translate: '0 0', offset: 0.72 }, { rotate: '0deg', translate: '0 0' },
    ], { duration: 620, easing: 'cubic-bezier(.2, .7, .3, 1)' });
    fl.animate([{ scale: '0', opacity: 1 }, { scale: '1.5', opacity: 1, offset: 0.35 }, { scale: '.4', opacity: 0 }], { duration: 170, easing: 'ease-out', fill: 'both' });
    // the line: shoots into the number and through it, springs back, wobbles across its axis, settles — then thins away
    shot.animate([
      { transform: 'scaleX(0) translateY(0)' },
      { transform: 'scaleX(1.16) translateY(-.035rem)', offset: 0.2 },
      { transform: 'scaleX(.9) translateY(.028rem)', offset: 0.38 },
      { transform: 'scaleX(1.05) translateY(-.016rem)', offset: 0.55 },
      { transform: 'scaleX(.98) translateY(.008rem)', offset: 0.72 },
      { transform: 'scaleX(1.005) translateY(0)', offset: 0.86 },
      { transform: 'scaleX(1) translateY(0)' },
    ], { duration: 560, easing: 'cubic-bezier(.25, .8, .35, 1)', fill: 'both' });
    line.animate([{ transform: 'scaleY(1)', opacity: 1 }, { transform: 'scaleY(1)', opacity: 1, offset: 0.55 }, { transform: 'scaleY(0)', opacity: 0 }],
      { duration: 900, fill: 'both', easing: 'cubic-bezier(.4, 0, .7, .4)' });
    e.querySelector('.yx-evk__ret').animate([{ scale: '1', opacity: 1 }, { scale: '.5', opacity: 0 }], { duration: 160, delay: EVK_HIT - 20, easing: 'ease-in', fill: 'forwards' });
  } catch { /* no WAAPI */ }
  const a = EVK_AIM * Math.PI / 180;
  setTimeout(() => { try { evkShatter(evkNum(card), Math.cos(a), Math.sin(a)); } catch (err) { console.warn('[yxss] shatter', err); } }, EVK_HIT);
  setTimeout(() => { if (evk === e) evkHide(); else e.remove(); }, 1000);
}
function evoker() {
  if (reduced?.matches) return;
  const sync = () => {
    const c = document.querySelector('.screen.gm .shopbar .lvcard.is-armed:not(.is-disabled)');
    if (c) { evkShow(c); return; }
    if (evk && !evkShot) { clearTimeout(evkOff); evkOff = setTimeout(() => { if (evk && !evkShot) evkHide(); }, 650); }
  };
  // confirming = clicking the card while it is armed (the capture phase runs before the card's own handler)
  addEventListener('click', (e) => { if (e.target?.closest?.('.lvcard.is-armed:not(.is-disabled)')) evkFire(); }, true);
  new MutationObserver((list) => {
    for (const m of list) if (m.target.classList?.contains('lvcard')) { sync(); return; }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', () => { if (evk && evkCard?.isConnected) evkPlace(evkCard); });
}

// ---- v4 part (tools/v4.part.js) ----
// ---- 月行水上 BGM (owner's request 2026-11-26): the menus loop one track, the 休整期 another, each battle draws one of two.
// audio.js asks _bgmTrack(key) for the screen's / phase's track (bgmKeyFor: 'lobby' — title, lobby, room, 确认本局信息,
// result — 'prep' — 回合开始 / 机变 / 休整期 / 结算 — 'combat' | 'combat:<i>' | 'unite' | 'boss' | 'boss:<id>'); the wrap
// answers this theme's file for those keys and leaves every other key to the manifest (the band draft stays silent).
// The player's own lobby music (自定义大厅音乐) still wins, a local event's music (bgmOverride) still comes first, and
// volume, mute, fades and the "nothing is downloaded while silent" rule are audio.js's own. A battle keeps its draw through
// 作战 → 联防 → 最终攻势; the next battle after a 休整期 draws again. A file that will not load falls back to the official
// track for the rest of the page's life. The files sit beside this module with no extension (download managers leave
// them alone, like the game's own /media/ URLs).
// 休整期 (v4.1, owner's request 2026-11-26): 時価ネットたなか as audio.js's segment player (_playSeg, the one local events
// use) — the opening vocal (bars 0-3) once each time the phase starts, then the main 16 bars (8.436-40.436 s, 120 bpm) on
// repeat; the second vocal part and the fade-out are cut. The file carries the loop's first half second after its end
// and the seam sits 0.1 s into the bar, so both sides of every 80 ms crossfade are the same audio (no seam at all).
const BGM_FILE = { lobby: 'lobby' };
const BGM_BATTLE = ['battle-1', 'battle-2'];
const REST = { id: 'yxss-rest', file: 'rest2', start: 0, loopStart: 8.536, loopEnd: 40.536 };
const bgmUrl = (n) => new URL(`bgm/${n}`, import.meta.url).href;
const bgmKind = (key) => (key === 'lobby' || key === 'prep' ? key
  : typeof key === 'string' && /^(combat|unite|boss)(:|$)/.test(key) ? 'battle' : null);
function themeMusic() {
  const a = globalThis.__SP__?.audio;
  if (!a || typeof a._bgmTrack !== 'function') return false;
  if (a.__yxBgm) return true;
  const own = a._bgmTrack.bind(a), failed = a._failed?.bind(a);
  const bad = new Set();
  let draw = null, last = null, rested = false;
  a._bgmTrack = (key) => {
    let kind = null;
    try {
      kind = bgmKind(key);
      if (!kind || kind === 'prep' || (kind === 'lobby' && a.lobbyTrack)) return own(key);
      let f = BGM_FILE[kind];
      if (kind === 'battle') {
        if (last !== 'battle' || rested || !draw) { draw = BGM_BATTLE[Math.random() * BGM_BATTLE.length | 0]; rested = false; }
        f = draw;
      }
      const url = bgmUrl(f);
      return bad.has(url) ? own(key) : { intro: null, loop: url };
    } catch { return own(key); } finally { last = kind; }
  };
  // the 休整期 segment rides on bgmOverride, which crisisMusic.js sets for an event's own music: that one still comes
  // first (an accessor keeps whatever it sets underneath)
  const restUrl = bgmUrl(REST.file);
  let inner = typeof a.bgmOverride === 'function' ? a.bgmOverride : null;
  const outer = (key) => {
    const s = inner ? inner.call(a, key) : null;
    if (s) return s;
    if (bgmKind(key) !== 'prep') return null;
    rested = true;                                             // the next battle draws again
    return bad.has(restUrl) ? null : { id: REST.id, url: restUrl, start: REST.start, loopStart: REST.loopStart, loopEnd: REST.loopEnd };
  };
  try {
    Object.defineProperty(a, 'bgmOverride', { configurable: true, enumerable: true, get: () => outer, set: (fn) => { inner = typeof fn === 'function' ? fn : null; } });
  } catch { /* the event music stays as it is; 休整期 keeps the official track */ }
  if (failed) {
    a._failed = (url) => {
      if (typeof url === 'string' && url.startsWith(bgmUrl(''))) { bad.add(url); setTimeout(() => { try { a.refreshBgm(); } catch { /* */ } }, 0); return false; }
      return failed(url);
    };
  }
  a.__yxBgm = true;
  try { a.refreshBgm(); } catch { /* */ }
  return true;
}
function music() {
  // main.js publishes __SP__ (with the audio manager) right after the first render; the first track waits for a gesture
  if (themeMusic()) return;
  const t0 = Date.now();
  const id = setInterval(() => { if (themeMusic() || Date.now() - t0 > 120000) clearInterval(id); }, 300);
}

// ---- 登录页: PRESS ANY BUTTON (after P3 Reload's title, 0:01–0:10 of the owner's capture) --------------------------------
// The first title screen of a page load waits behind it: the moon window and the cyan silhouette are the title's own CSS;
// this layer adds the words. After the game's own opening (dialog.spa-entry) has gone, or at once without one:
//   0–600 ms     fade up from black
//   870–1400     a blue block runs in from the right across the words' band and back out to the left, the words behind it
//   then         PRESS / ANY / BUTTON loops filled → outline → filled; every letter flips in three slices at its own moment
// Any key, click or tap: the block sweeps the words off, the layer goes and the login slides in (html[data-yx-in]).
// Never over a room or a match, never twice in a page load; reduced motion: no loop, no sweeps.
const GATE_WORDS = ['PRESS', 'ANY', 'BUTTON'];
const GATE_CYCLE = 4200;
let gate = null, gateDone = false;
const touchUi = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches && !globalThis.matchMedia?.('(any-pointer: fine)').matches;
function gateHTML() {
  let big = '';
  for (const w of GATE_WORDS) {
    big += '<span class="yx-gate__line">';
    for (const ch of w) big += `<span class="yx-l"><s>${ch}</s><b>${ch}</b><b>${ch}</b><b>${ch}</b></span>`;
    big += '</span>';
  }
  return '<i class="yx-gate__cover"></i>'
    + '<div class="yx-gate__txt"><i class="yx-gate__bar"></i>'
    + '<p class="yx-gate__label"><b>卫戍协议：规程</b><span>STRONGHOLD PROTOCOL</span></p>'
    + `<div class="yx-gate__big" aria-hidden="true">${big}<i class="yx-gate__wipe"></i></div>`
    + `<p class="yx-gate__hint">${touchUi() ? '轻触屏幕继续' : '按任意键继续'}</p></div>`
    + '<div class="yx-gate__mark"><b>STRONGHOLD<i>PROTOCOL</i></b><small>非官方同人复刻 · 游戏素材版权归 上海鹰角网络 / Yostar 所有</small></div>';
}
function gateLoop(g) {
  if (reduced?.matches) return;
  const letters = [...g.querySelectorAll('.yx-l')];
  letters.forEach((l, i) => {
    // each letter turns over in a window that moves along the words, its slices a little apart (a glitch, not a fade)
    const base = 0.36 + (i / letters.length) * 0.07 + rnd(-0.03, 0.03);
    const back = 0.74 + (i / letters.length) * 0.06 + rnd(-0.03, 0.03);
    [...l.querySelectorAll('b')].forEach((b) => {
      const off = clamp(base + rnd(-0.025, 0.04), 0.3, 0.55), on = clamp(back + rnd(-0.025, 0.04), 0.68, 0.92);
      const blip = Math.random() < 0.35;                       // some slices flicker back once before they go
      const dx = `${rnd(-0.05, 0.05).toFixed(3)}em`;
      const k = [{ opacity: 1, transform: 'none', offset: 0 }, { opacity: 1, transform: 'none', offset: off - 0.012 },
        { opacity: 1, transform: `translateX(${dx})`, offset: off - 0.006 }, { opacity: 0, transform: 'none', offset: off }];
      if (blip) k.push({ opacity: 0, transform: 'none', offset: off + 0.02 }, { opacity: 1, transform: 'none', offset: off + 0.021 },
        { opacity: 1, transform: 'none', offset: off + 0.035 }, { opacity: 0, transform: 'none', offset: off + 0.036 });
      k.push({ opacity: 0, transform: 'none', offset: on - 0.006 }, { opacity: 1, transform: `translateX(${dx})`, offset: on },
        { opacity: 1, transform: 'none', offset: on + 0.008 }, { opacity: 1, transform: 'none', offset: 1 });
      try { b.animate(k, { duration: GATE_CYCLE, iterations: Infinity, easing: 'linear' }); } catch { /* */ }
    });
  });
}
function gateClose(fast = false) {
  const g = gate;
  if (!g) return;
  gate = null; gateDone = true;
  const de = document.documentElement;
  removeEventListener('keydown', gateKey, true);
  const end = () => {
    g.remove();
    delete de.dataset.yxGate;
    de.dataset.yxIn = '';
    setTimeout(() => { delete de.dataset.yxIn; }, 1600);
  };
  if (fast || reduced?.matches) { end(); return; }
  g.classList.add('is-out');
  setTimeout(end, 460);
}
function gateKey(e) {
  if (!gate || !gate.classList.contains('is-live') || document.querySelector('dialog.spa-entry')) return;
  if (e.ctrlKey || e.metaKey || e.altKey || /^(Shift|Control|Alt|Meta|CapsLock|OS|Fn|F\d{1,2}|Unidentified|Process)$/.test(e.key)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  gateClose();
}
function gateOpen(title) {
  if (gate || gateDone) return;
  const de = document.documentElement;
  const g = document.createElement('div');
  g.className = 'yx-gate';
  g.setAttribute('role', 'button');
  g.setAttribute('tabindex', '0');
  g.setAttribute('aria-label', 'PRESS ANY BUTTON · 按任意键继续');
  g.innerHTML = gateHTML();
  gate = g;
  de.dataset.yxGate = '';
  document.body.appendChild(g);
  // a click (not the press): the release lands on this layer too, so nothing under it gets the click
  g.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (g.classList.contains('is-live')) gateClose(); });
  addEventListener('keydown', gateKey, true);
  // the game's own opening first (main.js imports it after the first render, so give it 2.5 s to show up): start once it
  // has gone. It can still come later (a phone held upright waits for landscape): then start over once it has gone.
  const t0 = Date.now();
  const entryUp = () => !!document.querySelector('dialog.spa-entry');
  let seen = false, run = 0;
  const go = () => {
    if (gate !== g) return;
    if (!title.isConnected) { gateClose(true); return; }
    if (entryUp()) seen = true;
    if (entryUp() || (!seen && Date.now() - t0 < 2500)) { setTimeout(go, 120); return; }
    const my = ++run;
    g.classList.add('is-live');
    if (!reduced?.matches) { g.classList.add('is-intro'); setTimeout(() => { if (gate === g && run === my) gateLoop(g); }, 1500); }
    try { g.focus({ preventScroll: true }); } catch { /* */ }
    const id = setInterval(() => {
      if (gate !== g || run !== my) { clearInterval(id); return; }
      if (!entryUp()) return;
      clearInterval(id); ++run;
      g.classList.remove('is-live', 'is-intro');
      for (const b of g.querySelectorAll('.yx-l b')) for (const a of b.getAnimations()) { try { a.cancel(); } catch { /* */ } }
      go();
    }, 400);
  };
  go();
}
function gateWatch() {
  let mo = null;
  const sync = () => {
    const title = document.querySelector('.app-root > .title-screen');
    const other = document.querySelector('.app-root > .screen:not(.title-screen)');
    if (gate && (!title || !title.isConnected)) gateClose(true);
    if (!gateDone && !gate) {
      if (other && !title) gateDone = true;                    // the page came up in the lobby / a room / a match
      else if (title) gateOpen(title);
    }
    if (gateDone && !gate) mo?.disconnect();                   // its one job is done: stop watching
  };
  mo = new MutationObserver(sync);
  mo.observe(document.documentElement, { childList: true, subtree: true });
  sync();
}

// ---- 场景 (v4.2, owner's request 2026-11-27): the title and lobby pictures come alive -----------------------------------
// The owner's pictures (1672×941) go into a .yx-scene inside .title-bg / .hub-bg, sized like background-size: cover with
// 5 % to spare for the camera; 15-scene.css draws the layers and runs every motion on the compositor. Here: the box's
// size, the dust motes (made once, each with its own path and pace; half as many on touch screens) and, with a mouse,
// the lean away from the pointer (set on pointer moves only, at most once a frame; CSS eases it). Nothing runs per
// frame in script. Reduced motion: no dust, no lean. The plain CSS picture stays if any of this is missing.
const SCENE = {
  title: { px: 0.62, py: 0.5, dust: [0.3, 0.06, 0.95, 0.96], n: 34 },
  class: { px: 0.5, py: 0.5, dust: [0, 0.18, 0.66, 0.98], n: 30 },
};
const SCENE_AR = 1672 / 941;
const sceneLive = new Set();
let leanOn = false;
function sceneLean() {
  if (leanOn || !globalThis.matchMedia?.('(any-pointer: fine)').matches) return;
  leanOn = true;
  let x = 0, y = 0, queued = false;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    x = clamp(e.clientX / Math.max(1, innerWidth) * 2 - 1, -1, 1);
    y = clamp(e.clientY / Math.max(1, innerHeight) * 2 - 1, -1, 1);
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      for (const s of sceneLive) {
        if (!s.isConnected) { sceneLive.delete(s); continue; }
        s.style.setProperty('--yx-px', x.toFixed(3));
        s.style.setProperty('--yx-py', y.toFixed(3));
      }
    });
  }, { passive: true });
}
function sceneMount(host, kind) {
  const cfg = SCENE[kind];
  const s = document.createElement('div');
  s.className = 'yx-scene';
  s.dataset.scene = kind;
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<div class="yx-scene__cam"><i class="yx-scene__img"></i><i class="yx-scene__light"></i>'
    + '<i class="yx-scene__mist"><b></b></i><i class="yx-scene__shade"></i><div class="yx-scene__dust"></div></div>';
  const dust = s.querySelector('.yx-scene__dust');
  const motes = [];
  if (!reduced?.matches) {
    const [x0, y0, x1, y1] = cfg.dust;
    const n = touchUi() ? cfg.n >> 1 : cfg.n;
    for (let i = 0; i < n; i++) {
      const far = Math.random() < 0.7;                         // most far and small; a few near, big and soft
      const t = rnd(10, 22);
      const m = { el: document.createElement('i'), s: far ? rnd(2.2, 5.5) : rnd(8, 15), dx: rnd(-0.03, 0.06) * t / 16, dy: rnd(-0.12, -0.03) * t / 16 };
      const st = m.el.style;
      st.setProperty('--x', `${(rnd(x0, x1) * 100).toFixed(2)}%`);
      st.setProperty('--y', `${(rnd(y0, y1) * 100).toFixed(2)}%`);
      st.setProperty('--a', (far ? rnd(0.4, 0.85) : rnd(0.14, 0.3)).toFixed(2));
      st.setProperty('--t', `${t.toFixed(1)}s`);
      st.setProperty('--d', `${(-rnd(0, t)).toFixed(1)}s`);   // already under way at the start
      motes.push(m);
      dust.appendChild(m.el);
    }
  }
  host.appendChild(s);
  sceneLive.add(s);
  // sizes in px per 1000 px of picture height; drift in fractions of the room — both follow the box when it resizes
  const fit = () => {
    const pw = host.clientWidth, ph = host.clientHeight;
    if (!pw || !ph) return;
    let w = pw * 1.05, h = w / SCENE_AR;
    if (h < ph * 1.05) { h = ph * 1.05; w = h * SCENE_AR; }
    Object.assign(s.style, { width: `${w}px`, height: `${h}px`, left: `${(pw - w) * cfg.px}px`, top: `${(ph - h) * cfg.py}px` });
    const k = h / 1000;
    for (const m of motes) {
      m.el.style.setProperty('--s', `${(m.s * k).toFixed(1)}px`);
      m.el.style.setProperty('--dx', `${(m.dx * w).toFixed(1)}px`);
      m.el.style.setProperty('--dy', `${(m.dy * h).toFixed(1)}px`);
    }
  };
  const ro = new ResizeObserver(() => { if (s.isConnected) fit(); else { ro.disconnect(); sceneLive.delete(s); } });
  ro.observe(host);
  fit();
  if (!reduced?.matches) sceneLean();
}
function sceneWatch() {
  if (typeof ResizeObserver !== 'function') return;
  let queued = false;
  const check = () => {
    queued = false;
    for (const host of document.querySelectorAll('.title-screen > .title-bg, .lobby-hub .hub-bg')) {
      if (host.querySelector(':scope > .yx-scene')) continue;
      try { sceneMount(host, host.classList.contains('title-bg') ? 'title' : 'class'); } catch (e) { console.warn('[yxss] scene', e); }
    }
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(check); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  check();
}
// ---- /v4 part ----

// ---- v4.9: the clock behind the top-right countdown (art + rules: 57-shard-art.css, 60-clock-ground.css). The hands
// follow the seconds the countdown shows (its seven-segment aria-label); when it reaches 0 from above, the dial turns
// midnight green. Only a custom property and a data attribute on the countdown (the component never sets either).
function clockWatch() {
  const last = new WeakMap();
  setInterval(() => {
    const cd = document.querySelector('.screen.gm .gtop__right .countdown');
    if (!cd) return;
    const s = parseInt(cd.querySelector('.seg')?.getAttribute('aria-label'), 10);
    if (!Number.isFinite(s)) return;
    const prev = last.get(cd);
    if (prev === s) return;
    last.set(cd, s);
    cd.style.setProperty('--yx-cd-s', String(Math.min(s, 999)));
    if (s === 0 && prev > 0) cd.setAttribute('data-yx-midnight', '');
    else if (s > 0) cd.removeAttribute('data-yx-midnight');
  }, 200);
}

// ---- v4.9: the round's ground text — when the game shows its round popup (第 N 回合), a big English line slides across
// the battlefield floor in perspective a moment later: "ROUND 04" over a blue band "4TH ROUND START!" (60-clock-ground.css;
// ~2.3 s, then removed). It lies in .gm__field, above the battlefield canvas but under the vignette and the HUD.
const GTX_DELAY = 1450, GTX_LIFE = 2600;     // the round popup lives 1.7 s: the text comes in as it starts to leave
const ordinal = (n) => n + ((n % 100 > 10 && n % 100 < 14) ? 'TH' : ({ 1: 'ST', 2: 'ND', 3: 'RD' }[n % 10] || 'TH'));
let gtxOn = null;
function groundText(n, keep) {
  const gm = document.querySelector('.screen.gm');
  if (!gm || !(n > 0)) return null;
  gtxOn?.remove();
  const host = gm.querySelector(':scope > .gm__field') || gm;
  const g = document.createElement('div');
  g.className = 'yx-gtx';
  g.setAttribute('aria-hidden', 'true');
  g.innerHTML = `<div class="yx-gtx__plane"><div class="yx-gtx__go">`
    + `<div class="yx-gtx__big"><span>ROUND</span><b>${String(n).padStart(2, '0')}</b></div>`
    + `<div class="yx-gtx__band"><span>${ordinal(n)} ROUND START!</span><i class="yx-gtx__streak"></i></div>`
    + `</div></div>`;
  host.appendChild(g);
  gtxOn = g;
  if (!keep) setTimeout(() => { g.remove(); if (gtxOn === g) gtxOn = null; }, GTX_LIFE);
  return g;
}
function roundWatch() {
  const seen = new WeakSet();
  let queued = false;
  const check = () => {
    queued = false;
    const pop = document.querySelector('.mpop--round');
    if (!pop || seen.has(pop)) return;
    seen.add(pop);
    const n = parseInt((pop.getAttribute('aria-label') || '').match(/\d+/)?.[0], 10);
    if (!(n > 0) || reduced?.matches || document.hidden) return;
    setTimeout(() => { if (!document.hidden) groundText(n); }, GTX_DELAY);
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(check); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  check();
}

// ---- v5.0: no 休整期 banner (owner). Checked synchronously in the observer callback, i.e. before the banner is painted;
// only the banner whose micro line reads "… // REST" (phaseBanner of ui/gameLogic/phases.js for PREP) — the others stay.
const REST_RE = /\/\/\s*REST\s*$/;
function restHide() {
  const mark = (el) => {
    for (const b of el.matches?.('.pbanner') ? [el] : el.querySelectorAll?.('.pbanner') || []) {
      if (REST_RE.test(b.querySelector('.pbanner__micro')?.textContent || '')) b.setAttribute('data-yx-rest', '');
      else b.removeAttribute('data-yx-rest');
    }
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') { for (const n of m.addedNodes) if (n.nodeType === 1) mark(n); }
      const b = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest?.('.pbanner');
      if (b) mark(b);                                    // text changed inside a banner that stayed
    }
  }).observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  mark(document.documentElement);
}

// ---- v5.0: the burst's art in the cache (and decoded) once a match is on screen — before, the first level-up of a
// session could show the burst without its shards / figure on a slow link. Same URLs as the CSS (art/ next to this file).
const FX_ART = ['art/burst-a.webp', 'art/burst-b.webp', 'art/makoto-white.webp', 'art/evoker.svg'];
const fxKeep = [];
function fxPreload() {
  let done = false, queued = false;
  const go = () => {
    queued = false;
    if (done || !document.querySelector('.screen.gm')) return;
    done = true;
    obs.disconnect();
    for (const f of FX_ART) {
      const img = new Image();
      img.decoding = 'async';
      img.src = new URL(f, import.meta.url).href;
      img.decode?.().catch(() => {});
      fxKeep.push(img);                                  // held, so the decoded image stays in memory for the CSS
    }
  };
  const obs = new MutationObserver(() => { if (!queued && !done) { queued = true; requestAnimationFrame(go); } });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  go();
}

// ---- v5.2: hit words on the battlefield (owner, after the reference video): CRITICAL! / WEAK! over an enemy that takes
// a crit-marked / heavy hit. Small italic words in the theme's white-to-azure with a blue rim, popped on a spring, drifting
// up-right and gone in ~1.1 s (61-hits.css). They live in .gm__field (over the canvas, under the vignette and the HUD).
const HIT_GAP = 900, HIT_MIN = 90, HIT_MAX = 6, HIT_LIFE = 950;
const hitSeen = new WeakMap();
let hitLayer = null, hitLive = 0, hitLast = -1e9;
function hitLayerIn(field) {
  if (hitLayer && hitLayer.parentElement === field) return hitLayer;
  hitLayer = document.createElement('div');
  hitLayer.className = 'yx-hits';
  hitLayer.setAttribute('aria-hidden', 'true');
  field.appendChild(hitLayer);
  return hitLayer;
}
function hitFire(fx, raw, view, crit, pt) {
  if (reduced?.matches || document.hidden || fx.ctx?.settings?.damageNumbers === false) return;
  const now = performance.now();
  if (hitLive >= HIT_MAX || now - hitLast < HIT_MIN || now - (hitSeen.get(view) ?? -1e9) < HIT_GAP) return;
  const canvas = raw?.debug?.app?.view;
  const field = canvas?.closest?.('.gm__field');
  if (!field || typeof fx._bodyPt !== 'function') return;
  const p = fx._bodyPt(view, 1, pt);                     // the top of the unit's drawn model, stage px
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
  const cr = canvas.getBoundingClientRect(), fr = field.getBoundingClientRect();
  const s = Number.isFinite(p.s) && p.s > 0 ? p.s : 40;
  hitSeen.set(view, now);
  hitLast = now;
  const el = document.createElement('div');
  el.className = crit ? 'yx-hit yx-hit--crit' : 'yx-hit';
  el.style.left = `${(cr.left - fr.left + p.x + s * 0.12).toFixed(1)}px`;
  el.style.top = `${(cr.top - fr.top + p.y - s * 0.32).toFixed(1)}px`;     // a little over the head, clear of the number
  const w = crit ? 'CRITICAL!' : 'WEAK!';                // v5.3: per-frame line / strips / outline (61-hits.css, tools/mkhits.py)
  el.innerHTML = `<i class="yx-hit__ln yx-hit__ln1"></i><span class="yx-hit__w" data-t="${w}"><b>${w}</b><i class="yx-hit__o">${w}</i>`
    + `<i class="yx-hit__s yx-hit__s1">${w}</i><i class="yx-hit__s yx-hit__s2">${w}</i><i class="yx-hit__s yx-hit__s3">${w}</i></span><i class="yx-hit__ln yx-hit__ln2"></i>`;
  hitLayerIn(field).appendChild(el);
  hitLive++;
  setTimeout(() => { el.remove(); hitLive--; }, HIT_LIFE);
}
function hitHook(raw) {
  const fx = raw?.debug?.fx;
  if (!fx || fx.__yxHit || typeof fx.damage !== 'function') return false;
  const orig = fx.damage;
  const pt = { x: 0, y: 0, s: 0, depth: 0 };
  fx.damage = function (view, amount, type, src, mark, o) {
    const out = orig.apply(this, arguments);
    try {
      if (view && view.info?.side === 'enemy' && amount > 0) {
        const crit = mark === 'r';
        if (crit || (view.maxHp > 0 && amount >= view.maxHp * 0.18)) hitFire(this, raw, view, crit, pt);
      }
    } catch { /* never in the renderer's way */ }
    return out;
  };
  fx.__yxHit = true;
  return true;
}
function hitWatch() {
  setInterval(() => {
    const v = globalThis.__SP_VIEW__;
    if (v && v.kind === 'engine') try { hitHook(v.raw); } catch { /* the next view */ }
  }, 1000);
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

if (document.documentElement.dataset.uiTheme === 'yxss') {
  const t0 = performance.now();
  recolorAll();
  watch();
  prepCheck();
  try { hudSprings(); } catch (e) { console.warn('[yxss] springs', e); }
  try { shopWatch(); } catch (e) { console.warn('[yxss] shop', e); }
  try { shopMotion(); } catch (e) { console.warn('[yxss] shop motion', e); }
  try { shopArt(); } catch (e) { console.warn('[yxss] shop art', e); }
  try { silWatch(); } catch (e) { console.warn('[yxss] silhouette switch', e); }
  try { clockWatch(); } catch (e) { console.warn('[yxss] clock', e); }
  try { roundWatch(); } catch (e) { console.warn('[yxss] ground text', e); }
  try { restHide(); } catch (e) { console.warn('[yxss] rest banner', e); }
  try { fxPreload(); } catch (e) { console.warn('[yxss] fx preload', e); }
  try { hitWatch(); } catch (e) { console.warn('[yxss] hit words', e); }
  try { evoker(); } catch (e) { console.warn('[yxss] evoker', e); }
  try { music(); } catch (e) { console.warn('[yxss] music', e); }
  try { gateWatch(); } catch (e) { console.warn('[yxss] gate', e); }
  try { sceneWatch(); } catch (e) { console.warn('[yxss] scene', e); }
  // a stylesheet that was still loading at this moment is caught by its load event; one more sweep after first paint
  setTimeout(recolorAll, 1500);
  globalThis.__yxss = { recolorMs: Math.round(performance.now() - t0), recolorValue, shopBurst, evkShow, evkFire, evkHide, gateClose, themeMusic, groundText, fxKeep, hitHook };
}
