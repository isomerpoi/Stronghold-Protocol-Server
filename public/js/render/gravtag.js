// render/gravtag.js — the 重力 tag of a stage with gravity buttons (legend `gravity`, server/sim/content/devices.js;
// 「滞空焦点」): per half of the field in view, which way the gravity points, or that no button is pressed yet.
// 2026-11-06 (the owner): it sits under the HUD's 本局词条 button (ui/hud.js `.gtop__grav`; the field's top-left corner
// when the HUD has no such slot), and each half is tinted like the button that set it — the「‹‹」tile's rust orange for
// LEFT, the「››」tile's teal for RIGHT, grey before any press — fading over and sweeping its chevrons the new way when it
// flips, so the direction reads from the colour alone.
// The state is tiles.js `gravity` (sim fx 'gravity', reset by a new field); the tag only reads it.

const COLOR = { LEFT: '#e0803f', RIGHT: '#4fc3d0' };
const TINT = {   // plate background / edge / value per state (sampled off the two button tiles, brightened for the HUD)
  LEFT: { bg: 'rgba(122,58,26,.92)', edge: COLOR.LEFT, fg: '#ffcfa6' },
  RIGHT: { bg: 'rgba(24,90,102,.92)', edge: COLOR.RIGHT, fg: '#bff5fb' },
  none: { bg: 'rgba(30,36,40,.82)', edge: '#6b7479', fg: '#c9d0d3' },
};

/**
 * The tag's lines for a TileField: one per half whose buttons are in view — inside `areas` (the 3D board's built areas,
 * board3d/scene.js `area`) when given, else on the 2D field's drawn tiles — `{ half, side, label, text,
 * color }` (half 'L' | 'R'; side 'LEFT' | 'RIGHT' | null); [] on a stage without gravity buttons.
 */
export function gravityLines(tiles, areas = null) {
  const buttons = Array.isArray(tiles?.gravButtons) ? tiles.gravButtons : [];
  if (!buttons.length) return [];
  const halves = [];
  const inView = (b) => (Array.isArray(areas) && areas.length
    ? areas.some((a) => b.r >= a.r0 && b.r <= a.r1 && b.c >= a.c0 && b.c <= a.c1)
    : !!tiles.tile?.(b.r, b.c)?.drawn);
  for (const b of buttons) if (!halves.includes(b.half) && inView(b)) halves.push(b.half);
  halves.sort();
  return halves.map((half) => {
    const side = tiles.gravity?.[half] === 'LEFT' || tiles.gravity?.[half] === 'RIGHT' ? tiles.gravity[half] : null;
    const label = halves.length > 1 ? (half === 'L' ? '左半场' : '右半场') : '重力';
    const text = side === 'LEFT' ? '← 向左' : side === 'RIGHT' ? '向右 →' : '未触发';
    return { half, side, label, text, color: side ? COLOR[side] : '#9aa3a8' };
  });
}

const CSS = `
.grav-tag{display:none;flex-direction:column;align-items:flex-start;gap:.06rem;pointer-events:none;font-size:.22rem;line-height:1.25;color:#e8ecee}
.grav-tag.is-float{position:absolute;left:.26rem;top:.95rem;z-index:30}
.grav-tag__row{position:relative;overflow:hidden;display:flex;align-items:center;gap:.1rem;min-width:1.6rem;padding:.04rem .14rem .04rem .1rem;
  border-left:.06rem solid var(--edge);border-radius:.04rem;background-color:var(--bg);box-shadow:0 0 .12rem rgba(0,0,0,.45);
  transition:background-color .45s ease,border-color .45s ease}
.grav-tag__label{position:relative;opacity:.8;white-space:nowrap}
.grav-tag__val{position:relative;color:var(--fg);font-weight:700;white-space:nowrap;transition:color .45s ease}
.grav-tag__chev{position:absolute;top:0;bottom:0;left:0;right:0;pointer-events:none;opacity:0;font-style:normal;font-weight:900;
  font-size:.34rem;display:flex;align-items:center;justify-content:center;color:var(--edge)}
.grav-tag__row.is-flip{animation:gravPulse .8s ease-out}
.grav-tag__row.is-flip.is-LEFT .grav-tag__chev{animation:gravSweepL .8s ease-out}
.grav-tag__row.is-flip.is-RIGHT .grav-tag__chev{animation:gravSweepR .8s ease-out}
@keyframes gravSweepL{0%{opacity:.95;transform:translateX(70%)}100%{opacity:0;transform:translateX(-70%)}}
@keyframes gravSweepR{0%{opacity:.95;transform:translateX(-70%)}100%{opacity:0;transform:translateX(70%)}}
@keyframes gravPulse{0%{box-shadow:0 0 .32rem var(--edge)}100%{box-shadow:0 0 .12rem rgba(0,0,0,.45)}}`;

function injectCss() {
  if (document.querySelector('style[data-grav-tag]')) return;
  const s = document.createElement('style');
  s.dataset.gravTag = '';
  s.textContent = CSS;
  document.head.appendChild(s);
}

/** The tag element: in the HUD under 本局词条 (`.gtop__grav`) when the HUD has that slot, else in `host` (the field
 * view's element, top-left). update() each frame restyles only on a change; the plates stay, so their colours fade over.
 * `areas()`: the 3D board's built areas (null without it). */
export function createGravityTag(host, tiles, areas = () => null) {
  if (!host || typeof document === 'undefined') return { update() {}, destroy() {} };
  injectCss();
  const el = document.createElement('div');
  el.className = 'grav-tag is-float';
  el.setAttribute('aria-live', 'polite');
  host.appendChild(el);
  const rows = new Map();   // half → { row, label, val, chev, side }
  let key = '';
  const place = () => {
    const slot = document.querySelector('.gtop__grav');
    if (slot) { if (el.parentNode !== slot) { slot.appendChild(el); el.className = 'grav-tag'; } }
    else if (el.parentNode !== host) { host.appendChild(el); el.className = 'grav-tag is-float'; }
  };
  return {
    update() {
      place();
      let a = null;
      try { a = areas(); } catch { a = null; }
      const lines = gravityLines(tiles, a);
      const k = lines.map((l) => `${l.half}${l.side}${l.label}`).join('|');
      if (k === key) return;
      key = k;
      el.style.display = lines.length ? 'flex' : 'none';
      for (const [half, r] of rows) if (!lines.some((l) => l.half === half)) { r.row.remove(); rows.delete(half); }
      for (const l of lines) {
        let r = rows.get(l.half);
        if (!r) {
          const row = document.createElement('div');
          row.className = 'grav-tag__row';
          const chev = document.createElement('i');
          chev.className = 'grav-tag__chev';
          const label = document.createElement('span');
          label.className = 'grav-tag__label';
          const val = document.createElement('b');
          val.className = 'grav-tag__val';
          row.append(chev, label, val);
          r = { row, label, val, chev, side: undefined };
          rows.set(l.half, r);
        }
        el.append(r.row);   // keeps 左半场 above 右半场
        const t = TINT[l.side || 'none'];
        r.row.style.setProperty('--bg', t.bg);
        r.row.style.setProperty('--edge', t.edge);
        r.row.style.setProperty('--fg', t.fg);
        r.row.dataset.side = l.side || 'none';
        r.label.textContent = l.label;
        r.val.textContent = l.text;
        r.chev.textContent = l.side === 'LEFT' ? '‹‹‹' : l.side === 'RIGHT' ? '›››' : '';
        if (r.side !== undefined && r.side !== l.side && l.side) {   // pressed / flipped: sweep the chevrons the new way
          r.row.classList.remove('is-flip', 'is-LEFT', 'is-RIGHT');
          void r.row.offsetWidth;
          r.row.classList.add('is-flip', `is-${l.side}`);
        }
        r.side = l.side;
      }
    },
    destroy() { el.remove(); },
  };
}
