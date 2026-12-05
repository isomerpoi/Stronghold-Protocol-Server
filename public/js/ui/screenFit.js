// 异形屏适配 (the owner, 2026-10-14: on some phones Chrome's fullscreen puts the interface under the camera cutout or the
// curved edge, or leaves it off-centre): 设置 → 异形屏适配 moves each edge of the interface by a number of CSS pixels the
// player picks while watching it move. Each slider reads 0–100 and starts at 50 = unchanged (the owner, same day):
// right of 50 pulls that edge in, left of 50 pushes it out past the reported viewport — 2 CSS px per step, ±100 px.
// Kept per device (`sp.pref.screenFit`, not one of ui/accountPrefs.js's synced keys: another phone has another cutout);
// the stored values are the pixel offsets (inward positive), so a profile saved by the first version (0–160 px inward)
// keeps its meaning, clamped to 100.
// Applied on <html>: `data-fit` plus --fit-l / --fit-r / --fit-t / --fit-b; css/devices.css then sets .app-root (the
// screens' fixed box, theme.css) and the full-page panels to that box (every .screen is absolute inset 0 inside it, the
// board is sized from its host element) and computes the layout root 1rem from it instead of the whole viewport. Fixed
// overlays (dialogs, toasts) keep the full screen.

import { html, Button, MicroLabel } from '/js/ui/components.js';
import { createStore, useStore, loadPref, savePref } from '/js/store.js';
import { t } from '/client-shared/i18n.js';

export const FIT_SIDES = ['l', 'r', 't', 'b'];
/** Pixel offset range (inward positive) and the slider scale: value = MID + px / PX_PER_STEP. */
export const FIT_MIN = -100, FIT_MAX = 100, MID = 50, PX_PER_STEP = 2;
const NONE = { l: 0, r: 0, t: 0, b: 0 };

/** A stored value → four whole pixel offsets in FIT_MIN..FIT_MAX (anything else → 0). */
export function sanitizeFit(v) {
  const out = { ...NONE };
  if (v && typeof v === 'object') for (const k of FIT_SIDES) {
    const n = Math.round(Number(v[k]));
    out[k] = Number.isFinite(n) ? Math.min(FIT_MAX, Math.max(FIT_MIN, n)) : 0;
  }
  return out;
}
/** The slider's 0–100 reading of a pixel offset, and back. */
export const sliderOf = (px) => Math.round(MID + px / PX_PER_STEP);
export const pxOf = (v) => (Number(v) - MID) * PX_PER_STEP;

export const fitStore = createStore(sanitizeFit(loadPref('screenFit', null)));

/** Put the offsets on <html> (no attribute while all four are 0: the page is exactly as before). */
export function applyFit(f) {
  const el = globalThis.document?.documentElement;
  if (!el) return;
  const on = FIT_SIDES.some((k) => f[k] !== 0);
  if (on) {
    el.dataset.fit = '';
    for (const k of FIT_SIDES) el.style.setProperty(`--fit-${k}`, `${f[k]}px`);
  } else {
    delete el.dataset.fit;
    for (const k of FIT_SIDES) el.style.removeProperty(`--fit-${k}`);
  }
  // the board and the HUD measure their host on resize (render/app.js, ui/fieldHost.js)
  try { globalThis.dispatchEvent?.(new Event('resize')); } catch { /* old browsers */ }
}

fitStore.subscribe((f) => { savePref('screenFit', f); applyFit(f); });
applyFit(fitStore.get());

/** @param {Partial<{l:number,r:number,t:number,b:number}>} patch pixel offsets */
export const updateFit = (patch) => fitStore.set(sanitizeFit({ ...fitStore.get(), ...patch }));

// 手机对局比例 (2026-11-22, a player request): on a landscape phone the match HUD follows the design proportion, so the
// battlefield is framed like on a desktop (css/devices.css §7). 旧版 keeps the earlier, larger phone HUD (the 40 px root):
// <html data-match-scale="legacy">. Kept per device (`sp.pref.matchScale`).
export const matchScaleStore = createStore({ legacy: loadPref('matchScale', 'desktop') === 'legacy' });
export function applyMatchScale({ legacy }) {
  const el = globalThis.document?.documentElement;
  if (!el) return;
  if (legacy) el.dataset.matchScale = 'legacy'; else delete el.dataset.matchScale;
  // the board and the HUD measure their host on resize (render/app.js, ui/fieldHost.js): the prep camera re-frames
  try { globalThis.dispatchEvent?.(new Event('resize')); } catch { /* old browsers */ }
}
matchScaleStore.subscribe((s) => { savePref('matchScale', s.legacy ? 'legacy' : 'desktop'); applyMatchScale(s); });
applyMatchScale(matchScaleStore.get());

/** The settings row (touch screens only: nothing changes elsewhere): 电脑比例 / 旧版. */
export function MatchScaleRow() {
  const { legacy } = useStore((s) => s, Object.is, matchScaleStore);
  // the same switch css/devices.css §7 reads (ui/device.js installDeviceSupport puts sp-coarse on <html>)
  if (!globalThis.document?.documentElement?.classList.contains('sp-coarse')) return null;
  const opt = (on, label) => html`<button type="button" role="radio" aria-checked=${on === legacy ? 'true' : 'false'} class=${on === legacy ? 'is-on' : ''}
    onClick=${() => matchScaleStore.set({ legacy: on })}>${t(label)}</button>`;
  return html`<div class="set-row" data-testid="match-scale">
      <span class="set-row__label">${t('手机对局比例')}<${MicroLabel}>MATCH SCALE<//></span>
      <div class="set-seg" role="radiogroup" aria-label=${t('手机对局比例')}>${opt(false, '电脑比例')}${opt(true, '旧版')}</div>
    </div>
    <p class="set-hint">${t('只影响手机横屏的对局。电脑比例：战场取景与电脑相同，能看到完整棋盘和备战席，界面相应变小；旧版：之前较大的界面。')}</p>`;
}

const SIDE_NAMES = { l: '左侧', r: '右侧', t: '顶部', b: '底部' };
const SIDE_MICRO = { l: 'LEFT', r: 'RIGHT', t: 'TOP', b: 'BOTTOM' };
const LO = sliderOf(FIT_MIN), HI = sliderOf(FIT_MAX);

/** The settings section: one 0–100 slider per edge (50 = unchanged), −/+ one step for a fine touch, 重置. */
export function ScreenFitSection() {
  const f = useStore((s) => s, Object.is, fitStore);
  const any = FIT_SIDES.some((k) => f[k] !== 0);
  return html`<section class="set-fit" aria-labelledby="set-fit-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-fit-title">${t('异形屏适配')}<${MicroLabel}>SCREEN FIT<//></span>
      <${Button} variant="ghost" size="sm" icon="refresh" class="set-fit__reset" disabled=${!any} onClick=${() => updateFit(NONE)}>${t('重置')}<//>
    </div>
    <p class="set-hint">${t('全屏后界面被挖孔、刘海或曲面边缘挡住，或比例、位置不对时使用：50 为不调整，往右拉该边往里收，往左拉该边往外扩。界面会立即移动，可边看边调，只保存在这台设备上。')}</p>
    ${FIT_SIDES.map((k) => {
      const v = sliderOf(f[k]);
      return html`<div key=${k} class="set-row set-fit__row">
        <span class="set-row__label">${t(SIDE_NAMES[k])}<${MicroLabel}>${SIDE_MICRO[k]}<//></span>
        <button type="button" class="set-fit__step" aria-label=${t('减少')} disabled=${v <= LO} onClick=${() => updateFit({ [k]: pxOf(v - 1) })}>−</button>
        <input class="set-range" type="range" min=${LO} max=${HI} step="1" value=${v} style=${`--pct:${v}%`}
          aria-label=${t(SIDE_NAMES[k])} data-testid=${`fit-${k}`} onInput=${(e) => updateFit({ [k]: pxOf(e.currentTarget.value) })} />
        <button type="button" class="set-fit__step" aria-label=${t('增加')} disabled=${v >= HI} onClick=${() => updateFit({ [k]: pxOf(v + 1) })}>+</button>
        <span class="set-row__val num">${v}</span>
      </div>`;
    })}
  </section>`;
}
