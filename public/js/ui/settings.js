import { BondHighlightSetting } from '/js/ui/bondHighlightSetting.js';
import { ModelClarityRow } from '/js/ui/modelClarityRow.js';
// Player settings (BGM/SFX/voice volume, the voice dub 语音语言, mute, damage numbers, the optional 弹药数量 under an ammo
// skill's bar — not in the official HUD, off by default, PR #552 —, the optional 作战统计 panel — off by default,
// PR #618 —, render quality, 文字大小, the
// shortcut keys): a tiny observable store persisted in localStorage (`sp.pref.settings`), applied to the audio manager
// and to the document on every change, plus the settings modal — which also holds the language switch (ui/lang.js; kept
// apart in `sp.pref.lang`; under it a note while the current language's pack is a machine translation,
// `_meta.machineTranslated`) and the 快捷键 section that rebinds the in-match shortcuts (the key map:
// ui/gameLogic/shortcuts.js; the community request 「快捷键可不可以自己设置」, the owner's decision of 2026-10-07) and
// 问题反馈, which copies the diagnostics of this page for a bug report (diag.js: the error log, this browser, optionally
// the battle on screen; nothing is uploaded). The lobby and the room open it from a 设置 button next to 玩法说明
// (SettingsButton, GitHub #238); the title screen and the match have their own gear.
// 外观插件 (DESIGN §32 P1a, the design study's §7.5): a switch for each cosmetic plugin of scope `personal` the server's
// catalogue lists (content.js) — kept in this browser (`sp.pref.cosmetics`), never sent, seen by this player alone and
// never part of a battle; the section is left out when the server has none. The switched-on ones form a set like a
// room's (content.js personalSet): one another needs is on as 「自动」 and cannot be switched off alone, a switch that
// would make a conflict is refused with the room's message, and a chosen one left out (it conflicts now) says so.
//
// 文字大小 (textSize, applied by applyTextSize): the interface text root `--t` of css/theme.css — a phone clamps the
// layout root `1rem` at 40 px (theme.css), which left the .18rem body text at 7.2 CSS px while the browser's own font
// settings only inflate the glyphs inside fixed boxes (and page zoom is off: index.html's viewport, ui/device.js).
// Only font-size declarations read `--t`, so the board, the HUD bands the prep camera keeps clear and the detail
// card's side do not move — the field is sized from the host element's clientWidth (render/app.js).

import { useEffect, useLayoutEffect, useRef, useState } from '/vendor/hooks.module.js';
import { html, Modal, Button, Icon, MicroLabel } from '/js/ui/components.js';
import { GIcon } from '/js/ui/gameComponents.js';
import { createStore, useStore, loadPref, savePref, store } from '/js/store.js';
import { sanitizeSettings, HOTKEY_ACTIONS, DEFAULT_HOTKEYS, hotkeyLabel, rebindHotkey, isDefaultHotkeys, captureHotkey, VOICE_LANGS, TEXT_SIZES } from '/js/ui/gameLogic.js';
import { audio } from '/js/audio.js';
import { openGuide } from '/js/ui/guide.js';
import { detectFeatures } from '/js/ui/device.js';
import { LangToggle, machineTranslationNote } from '/js/ui/lang.js';
import { t, tc, N_ } from '/client-shared/i18n.js';
import { errorCount, currentBattle, diagnosticsText } from '/js/diag.js';
import { copyText } from '/js/ui/clipboard.js';
// 异形屏适配 (ui/screenFit.js): imported here, ahead of main.js's first render, so the stored insets are on at boot
import { ScreenFitSection, MatchScaleRow } from '/js/ui/screenFit.js';
import { catalog, loadCatalog, cosmeticPlugins, installedCount, personal, personalApplied, personalSet, pluginName, setPersonalPlugin } from '/js/content.js';
import { setUiPlugin, uiPluginEntries, uiPlugins } from '/js/ui/uiPlugins.js';
import { UI_LIMITS } from '/client-shared/plugins/ui.js';
import { toast, describeError } from '/js/ui/toasts.js';
import { pluginMicro } from '/js/ui/pluginTag.js';
import { fxAvailable } from '/js/render/vfx/available.js';
import { resolveOfficialFx } from '/js/render/vfx/tier.js';
import { hasRunningMatch } from '/js/resources/entry.js';
import { formatBytes } from '/js/resources/common.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Settings store: { bgm, sfx, voice, voiceLang, voiceNative, voiceOverrides, muted, damageNumbers, officialDamageNumbers, ammoCount, combatMetrics, mysticEnergy, quality, textSize, keys }. */
export const settingsStore = createStore(sanitizeSettings(loadPref('settings', null)));

/**
 * 设置 →「文字大小」: put the step on <html data-text> — css/theme.css turns it into the text root `--t`
 * (`:root[data-text="md"] { --t: … }`), which every readable font-size reads; no layout value does. The attribute
 * (not an inline style) keeps the default in the stylesheet: without it — no JavaScript, an old saved profile, a
 * value a future version dropped — the page is the design's own sizes. Values outside TEXT_SIZES fall back to 小.
 * @param {'sm'|'md'|'lg'|'xl'} v
 */
export function applyTextSize(v) {
  const el = globalThis.document?.documentElement;
  if (el) el.dataset.text = TEXT_SIZES.includes(v) ? v : 'sm';
}

settingsStore.subscribe((s) => {
  savePref('settings', sanitizeSettings(s));
  audio.setVolumes(s);
  audio.setVoiceLang(s.voiceLang, s.voiceOverrides);
  audio.setVoiceNative(s.voiceNative);
  applyTextSize(s.textSize);
});
audio.setVolumes(settingsStore.get());
audio.setVoiceLang(settingsStore.get().voiceLang, settingsStore.get().voiceOverrides);
audio.setVoiceNative(settingsStore.get().voiceNative);
// before the first render (main.js boot renders after its imports ran): the stored step is on screen without a flash
applyTextSize(settingsStore.get().textSize);

/**
 * 设置 →「画面亮度」(the owner, 2026-10-15: 「地图太暗」): 50–200 %, 100 = the renderer's own colours. Kept per device
 * (`sp.pref.brightness`, not one of ui/accountPrefs.js's synced keys: another screen has another brightness). Applied on
 * <html>: `data-bright` + --field-bright; css/screens/game.css then filters only .gm__field (the battlefield's canvases),
 * never the HUD. At 100 there is no attribute and no filter.
 */

export function sanitizeUiScale(v) {
  const n = Number(v); return Number.isFinite(n) ? Math.min(120, Math.max(80, Math.round(n / 5) * 5)) : 100;
}
export const uiScaleStore = createStore({ v: sanitizeUiScale(loadPref('uiScale', 100)) });
export function applyUiScale(v) {
  const el = globalThis.document?.documentElement; if (!el) return;
  if (v === 100) { delete el.dataset.uiScale; el.style.removeProperty('--ui-scale'); }
  else { el.dataset.uiScale = String(v); el.style.setProperty('--ui-scale', String(v / 100)); }
  globalThis.dispatchEvent?.(new Event('resize'));
}
const setUiScale = v => uiScaleStore.set({ v: sanitizeUiScale(v) });
uiScaleStore.subscribe(({v}) => { savePref('uiScale',v); applyUiScale(v); });
applyUiScale(uiScaleStore.get().v);
function UiScaleRow() {
  const v = useStore(s => s.v, Object.is, uiScaleStore);
  return html`<div class="set-row">
    <label class="set-row__label" for="ui-scale-range">${t('UI 缩放')}<${MicroLabel}>UI SCALE<//></label>
    <input id="ui-scale-range" aria-label=${t('UI 缩放')} class="set-range" type="range" min="80" max="120" step="5" value=${v}
      style=${`--pct:${(v-80)/40*100}%`} onInput=${e => setUiScale(e.currentTarget.value)} />
    <button type="button" class="set-row__val num" title=${t('恢复 100%')} onClick=${() => setUiScale(100)}>${v}%</button>
  </div>`;
}

export const BRIGHT_MIN = 50, BRIGHT_MAX = 200;
export function sanitizeBrightness(v) {
  const n = Math.round(Number(v) / 5) * 5;
  return Number.isFinite(n) ? Math.min(BRIGHT_MAX, Math.max(BRIGHT_MIN, n)) : 100;
}
/** { v }: createStore keeps objects only; the pref itself is the bare number. */
export const brightnessStore = createStore({ v: sanitizeBrightness(loadPref('brightness', 100)) });
export function applyBrightness(v) {
  const el = globalThis.document?.documentElement;
  if (!el) return;
  if (v === 100) { delete el.dataset.bright; el.style.removeProperty('--field-bright'); }
  else { el.dataset.bright = ''; el.style.setProperty('--field-bright', String(v / 100)); }
}
brightnessStore.subscribe(({ v }) => { savePref('brightness', v); applyBrightness(v); });
applyBrightness(brightnessStore.get().v);
export const setBrightness = (v) => brightnessStore.set({ v: sanitizeBrightness(v) });

export const leakMusicStore = createStore({ enabled: loadPref('leakMusicEnabled', true) !== false });
const applyLeakMusic = ({enabled}) => { audio.leakCueEnabled=enabled; audio.leakCue?.setEnabled(enabled); };
leakMusicStore.subscribe(s => { savePref('leakMusicEnabled',s.enabled); applyLeakMusic(s); });
applyLeakMusic(leakMusicStore.get());

/** @param {Partial<ReturnType<typeof sanitizeSettings>>} patch */
export function updateSettings(patch) {
  settingsStore.set(sanitizeSettings({ ...settingsStore.get(), ...patch }));
}

/** Preact hook: current settings. */
export const useSettings = () => useStore((s) => s, Object.is, settingsStore);

/**
 * The label of the key a rebindable shortcut has right now ('R', 'Space' …) — the HUD's key hints (shop bar, ready /
 * pause, underframe). Read at render: the game screen re-renders when the settings dialog closes.
 * @param {'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready'} action
 */
export const hotkeyLabelOf = (action) => hotkeyLabel(settingsStore.get().keys?.[action]);

function Slider({ label, micro, value, onInput, icon }) {
  const pct = Math.round(value * 100);
  return html`<label class="set-row">
    <span class="set-row__label"><${Icon} name=${icon} />${label}<${MicroLabel}>${micro}<//></span>
    <input class="set-range" type="range" min="0" max="100" step="5" value=${pct} style=${`--pct:${pct}%`}
      onInput=${(e) => onInput(Number(e.currentTarget.value) / 100)} />
    <span class="set-row__val num">${pct}</span>
  </label>`;
}

function BrightnessRow() {
  const v = useStore((s) => s.v, Object.is, brightnessStore);
  const pct = ((v - BRIGHT_MIN) / (BRIGHT_MAX - BRIGHT_MIN)) * 100;
  return html`<label class="set-row">
    <span class="set-row__label"><${Icon} name="eye" />${t('画面亮度')}<${MicroLabel}>BRIGHTNESS<//></span>
    <input class="set-range" type="range" min=${BRIGHT_MIN} max=${BRIGHT_MAX} step="5" value=${v} style=${`--pct:${pct}%`}
      data-testid="brightness" onInput=${(e) => setBrightness(e.currentTarget.value)}
      onDblClick=${() => setBrightness(100)} />
    <span class="set-row__val num">${v}%</span>
  </label>`;
}

function Toggle({ label, micro, value, onChange }) {
  return html`<div class="set-row">
    <span class="set-row__label">${label}<${MicroLabel}>${micro}<//></span>
    <button type="button" class=${`set-toggle${value ? ' is-on' : ''}`} role="switch" aria-checked=${value ? 'true' : 'false'}
      onClick=${() => onChange(!value)}><i></i><span>${value ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
  </div>`;
}

const QUALITY = [['high', N_('高')], ['medium', N_('中')], ['low', N_('低')]];
/**
 * 官方特效 (0.3.0, render/vfx): the official battle effects the server's owner extracted from their own client (the
 * server serves them: every player of that server sees the owner's extraction) — normal attacks, projectiles, hits,
 * statuses, deaths, deploys, the operators' skills and a 秘术师's stored energies; 关 / 精简 / 完整. The stored default
 * 'auto' shows as the tier it resolves to (完整 on a desktop, 精简 on a touch device, render/vfx/tier.js); the row is
 * left out when no effects were extracted (data/local-fx.json lists none).
 */
const OFFICIAL_FX = [['off', N_('关')], ['lite', N_('精简')], ['full', N_('完整')]];
/**
 * 文字大小: one step of TEXT_SIZES (ui/gameLogic/settings.js) with its label — 小 is the design's own sizes, the others
 * raise the text root `--t` (css/theme.css) and with it every readable font-size; the board and the HUD's boxes stay.
 */
const TEXT_SCALES = [['sm', N_('小')], ['md', N_('中')], ['lg', N_('大')], ['xl', N_('特大')]];
/**
 * 语音语言: each dub named in its own language, like the interface language switch (ui/lang.js) — the owner's
 * 「中文 / 日本語 / English / 한국어」; VOICE_LANGS order. Each name is that language's own script.
 * The 本土语言 switch beside them is a separate boolean (voiceNative), not a fifth global dub.
 */
const VOICE_LANG_NAMES = { cn: '中文', jp: '日本語', en: 'English', kr: '한국어' }; // i18n-ignore
const VOICE_LANG_TAGS = { cn: 'zh', jp: 'ja', en: 'en', kr: 'ko' };
/** The rebindable shortcuts' names (msgids), by action. */
const HOTKEY_NAMES = { buy: N_('购买鼠标指向的商品'), refresh: N_('刷新商店'), freeze: N_('冻结 / 解冻商店'), levelUp: N_('升级调度中心'), retreat: N_('撤退鼠标指向的干员'),
  sell: N_('出售鼠标指向的干员'), ready: N_('准备就绪 / 暂停（独立模拟）') };

/**
 * 快捷键: each shortcut with its key. Click its key (or Enter / Space on it) and press the new one: Esc cancels (the
 * dialog stays open), Tab leaves, a key held with Ctrl / Alt / ⌘ or one the interface keeps is refused, a key another
 * shortcut has is swapped — the line under the list says what happened; 恢复默认 restores the keys of 0.1.4. Esc
 * (cancel / close) is fixed. On a touch-only device the section says the keys need a keyboard and folds the list (an
 * attached keyboard still uses it).
 * @param {{ keys: Record<string, string>, touchUi: boolean }} props
 */
function HotkeySection({ keys, touchUi }) {
  const [waiting, setWaiting] = useState(null); // the action waiting for its new key
  const [note, setNote] = useState(null);       // { text, warn }: the result line
  // a layout effect: the key listener is on as soon as the key shows that it waits (an Esc right after the click must
  // end the wait, never reach the dialog's own Esc)
  useLayoutEffect(() => {
    if (!waiting) return undefined;
    const name = t(HOTKEY_NAMES[waiting]);
    const onKey = (e) => {
      const r = captureHotkey(e);
      if (r.kind === 'leave') { setWaiting(null); return; } // Tab: the focus moves on
      // ahead of the dialog's own Esc (it stays open), a focused button's Enter / Space and every other key handler
      e.preventDefault();
      e.stopImmediatePropagation();
      if (r.kind === 'ignore') return;
      const cur = settingsStore.get().keys;
      if (r.kind === 'cancel') {
        setWaiting(null);
        setNote({ text: t('已取消，「{action}」仍是 {key}', { action: name, key: hotkeyLabel(cur[waiting]) }) });
        return;
      }
      if (r.kind === 'refuse') {
        setNote({ warn: true, text: r.reason === 'modifier' ? t('快捷键只能是单个按键，不能搭配 Ctrl、Alt 或 ⌘')
          : t('{key} 不能设为快捷键：Esc、Tab、Enter、方向键和功能键留给界面使用', { key: r.name }) });
        return;
      }
      const res = rebindHotkey(cur, waiting, r.code);
      updateSettings({ keys: res.keys });
      setWaiting(null);
      const key = hotkeyLabel(r.code);
      setNote({ text: res.swapped
        ? t('「{action}」已改为 {key}；「{other}」原来用 {key}，已换成 {old}', { action: name, key, other: t(HOTKEY_NAMES[res.swapped]), old: hotkeyLabel(res.keys[res.swapped]) })
        : t('「{action}」已改为 {key}', { action: name, key }) });
    };
    // a press anywhere but the waiting key ends the wait (another key starts its own)
    const onDown = (e) => { if (!(e.target instanceof Element) || !e.target.closest('.set-key.is-waiting')) setWaiting(null); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
  }, [waiting]);

  const status = note ? note.text : waiting ? t('请按下「{action}」的新按键（Esc 取消）', { action: t(HOTKEY_NAMES[waiting]) }) : '';
  const list = html`<ul class="set-keys__list">
    ${HOTKEY_ACTIONS.map((a) => {
      const on = waiting === a;
      const label = hotkeyLabel(keys?.[a]);
      return html`<li key=${a} class="set-keys__row">
        <span class="set-keys__name">${t(HOTKEY_NAMES[a])}</span>
        <button type="button" class=${cx('set-key', on && 'is-waiting')} data-action=${a} aria-pressed=${on ? 'true' : 'false'}
          aria-label=${t('更改「{action}」的快捷键（当前：{key}）', { action: t(HOTKEY_NAMES[a]), key: label })}
          onClick=${() => { setNote(null); setWaiting((w) => (w === a ? null : a)); }}>
          ${on ? html`<span class="set-key__wait">${t('按下新按键…')}</span>` : html`<kbd>${label}</kbd>`}
        </button>
      </li>`;
    })}
    <li class="set-keys__row is-fixed">
      <span class="set-keys__name">${t('取消 / 关闭')}</span>
      <span class="set-key is-fixed"><kbd>Esc</kbd><small>${t('不可更改')}</small></span>
    </li>
  </ul>
  <p class=${cx('set-keys__note', note?.warn && 'is-warn')} role="status" aria-live="polite">${status}</p>`;
  return html`<section class="set-keys" aria-labelledby="set-keys-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-keys-title">${t('快捷键')}<${MicroLabel}>HOTKEYS<//></span>
      <${Button} variant="ghost" size="sm" icon="refresh" class="set-keys__reset" disabled=${isDefaultHotkeys(keys)}
        onClick=${() => { setWaiting(null); updateSettings({ keys: DEFAULT_HOTKEYS }); setNote({ text: t('已恢复默认快捷键') }); }}>${t('恢复默认')}<//>
    </div>
    ${touchUi ? html`<p class="set-hint">${t('快捷键需要实体键盘；触屏设备连接键盘后可用')}</p>
      <details class="set-keys__more"><summary>${t('查看 / 更改快捷键')}</summary>${list}</details>` : list}
  </section>`;
}

/** Where a report goes: the upstream issue tracker (shown as text the player can select; a link may open nothing). */
export const ISSUES_URL = 'https://github.com/sganggs/Stronghold-Protocol/issues';

/**
 * 问题反馈: copy the diagnostics of this page (diag.js) for a GitHub issue — the errors recorded since the page opened,
 * this browser and device, where the player is, and, switched on by default while a battle is on screen, that battle's
 * spec (the dev tools replay it). Player names, the room code and the token are replaced; nothing is uploaded. Laid out
 * like 快捷键 above it (a head with its button, a hint, the result line); the battle switch is the settings' Toggle, and
 * when the clipboard refuses (some in-app browsers), the report is shown selected in a box styled like 干员调配's 导出.
 */
/** The result line of 复制诊断信息, by outcome (msgids: translated when shown, so a language switch reaches it). */
const DIAG_NOTES = { copied: N_('已复制诊断信息，可以粘贴到 GitHub issue 中'), refused: N_('无法写入剪贴板，请手动复制下面的内容') };

function DiagSection() {
  const [attach, setAttach] = useState(true);
  const [note, setNote] = useState(null);       // 'copied' | 'refused' | null: the result line
  const [manual, setManual] = useState(null);   // the report, when the clipboard refused it
  const boxRef = useRef(null);
  // the box opens selected for a manual copy, scrolled to its first line (select() leaves it at the end)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (manual && el) { el.focus(); el.select(); el.scrollTop = 0; }
  }, [manual]);
  const n = errorCount();
  const battle = currentBattle();
  const copy = async () => {
    const text = diagnosticsText({ state: store.get(), settings: settingsStore.get(), attachBattle: attach && !!battle, personal: personalApplied() });
    const ok = await copyText(text);
    setManual(ok ? null : text);
    setNote(ok ? 'copied' : 'refused');
  };
  return html`<section class="set-diag" aria-labelledby="set-diag-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-diag-title">${t('问题反馈')}<${MicroLabel}>DIAGNOSTICS<//></span>
      <${Button} variant="ghost" size="sm" icon="copy" class="set-diag__copy" data-testid="diag-copy" onClick=${copy}>${t('复制诊断信息')}<//>
    </div>
    <p class="set-hint">${t('遇到问题时，复制诊断信息并粘贴到 GitHub issue 中，开发者就能看到出错时的情况。诊断信息只在本机生成，不会自动上传；玩家名和房间号会被替换。')}</p>
    <div class="set-diag__meta">
      <span class="set-diag__stat">${t('已记录的错误')}<b class=${cx('set-diag__count num', n > 0 && 'is-warn')} data-testid="diag-count">${n}</b></span>
      <span class="set-diag__url">${ISSUES_URL.replace(/^https:\/\//, '')}</span>
    </div>
    ${battle ? html`<${Toggle} label=${t('附上本场战斗')} micro="BATTLE DATA" value=${attach} onChange=${setAttach} />
      <p class="set-hint set-diag__battle-hint">${t('开发者可以用附上的战斗数据重现这场战斗。')}</p>` : null}
    ${note ? html`<p class=${cx('set-keys__note', note === 'refused' && 'is-warn')} role="status" aria-live="polite">${t(DIAG_NOTES[note])}</p>` : null}
    ${manual ? html`<textarea ref=${boxRef} class="set-diag__text" data-testid="diag-text" spellcheck=${false} readOnly
      aria-label=${t('诊断信息')} value=${manual}></textarea>` : null}
  </section>`;
}

/**
 * 外观插件 (see the header): the server's cosmetic plugins of scope `personal`, each with its switch; nothing when there
 * is none. The catalogue is fetched again when the section opens (a plugin dropped in meanwhile shows) — on a server that
 * has plugins only (content.js installedCount: a server without any is never asked for it).
 */
function CosmeticSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, personal);
  const installed = useStore(installedCount);
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const list = installed ? cosmeticPlugins(cat.plugins, 'personal') : [];
  if (!list.length) return null;
  const set = personalSet(ids, list.filter((p) => typeof p.vs === 'string'));
  const applied = new Set(set.order);
  const auto = new Set(set.auto);
  const flip = (id, on) => { const r = setPersonalPlugin(id, on); if ('error' in r) toast(describeError(r.error), 'warn'); };
  return html`<section class="set-plugins" aria-labelledby="set-plugins-title" data-testid="personal-plugins">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-plugins-title">${t('外观插件')}<${MicroLabel}>COSMETIC PLUGINS<//></span>
    </div>
    <p class="set-hint">${t('只改变你自己看到的画面和声音，不影响其他博士，也不影响战斗；插件为非官方制作。')}</p>
    ${list.map((p) => {
      // on: applied (chosen, or 「自动」: another one needs it) — or chosen but left out now (a conflict): switch it off
      const skipped = set.skipped.includes(p.id);
      const on = applied.has(p.id) || skipped;
      const isAuto = auto.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}${isAuto ? html` <span class="plugrow__badge">${t('自动')}</span>` : null}<${MicroLabel}>${pluginMicro(p)}<//>
          ${skipped ? html`<span class="set-hint is-warn">${t('与其他已开启的插件冲突或缺少所需插件，没有生效')}</span>` : null}</span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          disabled=${isAuto && !ids.includes(p.id)} onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * 界面插件 (DESIGN §32.8): each loaded ui plugin of scope `personal`, switched on in this browser only
 * (`sp.pref.ui-plugins`). It cannot play the match and it does not change what anyone else sees.
 */
function UiPluginSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, uiPlugins);
  const installed = useStore(installedCount);
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const list = installed ? uiPluginEntries(cat.plugins) : [];
  if (!installed || (cat.status !== 'ready' && !list.length && !ids.length)) return null;
  if (!list.length && !ids.length) return null;
  const onIds = new Set(ids);
  const flip = (id, on) => {
    const r = setUiPlugin(id, on);
    if (!r.error) return;
    toast(r.error === 'PLUGIN_LIMIT' ? t('最多同时开启 {n} 个界面插件', { n: UI_LIMITS.maxPlugins }) : describeError(r.error), 'warn');
  };
  return html`<section class="set-plugins" aria-labelledby="set-ui-plugins-title" data-testid="ui-plugins">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-ui-plugins-title">${t('界面插件')}<${MicroLabel}>UI PLUGINS<//></span>
    </div>
    <p class="set-hint">${t('只改变这个浏览器里的界面，不能替你操作对局，也不影响其他博士；插件为非官方制作。')}</p>
    ${!list.length ? html`<p class="set-hint">${t('本服务器没有可开启的界面插件')}</p>` : list.map((p) => {
      const on = onIds.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}<${MicroLabel}>${pluginMicro(p)}<//></span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * 检查游戏完整性 (2026-11-22, a player request): compares the resource pack saved in this browser with the resource
 * manifest (resources/integrity.js, imported on demand like the statistics page — the settings modal loads nothing
 * extra) and offers 修复 for what is missing or damaged: only those files are deleted and downloaded again, through the
 * game's own verified CDN path and download lock. 快速 = present + recorded fingerprint + size; 完整校验 also reads and
 * hashes every file. Disabled while a match runs (the board reads the same cache). The result line is kept as data and
 * translated when shown, like DIAG_NOTES.
 */
const INTEGRITY_REASONS = [['size', N_('大小不符 {n}')], ['hash', N_('内容校验不符 {n}')], ['header', N_('记录异常 {n}')], ['unreadable', N_('无法读取 {n}')]];

function IntegritySection() {
  const inMatch = useStore(hasRunningMatch);
  const [deep, setDeep] = useState(false);
  const [busy, setBusy] = useState(null);     // { phase: 'check'|'repair', done, total }
  const [res, setRes] = useState(null);       // the last outcome: { kind, ... }
  const ctl = useRef(null);
  const job = useRef(null);                   // { manifest, bad } of the last check, for 修复
  useEffect(() => () => ctl.current?.abort(), []);
  const run = async (phase, work) => {
    if (ctl.current) return;
    const controller = new AbortController();
    ctl.current = controller;
    setBusy({ phase, done: 0, total: 0 });
    try {
      const mod = await import('/js/resources/integrity.js');
      setRes(await work(mod, controller.signal, (done, total) => { if (ctl.current === controller) setBusy({ phase, done, total }); }));
    } catch (err) {
      setRes(err?.name === 'AbortError' || controller.signal.aborted ? { kind: 'cancelled', phase }
        : { kind: 'error', message: String(err?.message || err) });
    } finally {
      if (ctl.current === controller) { ctl.current = null; setBusy(null); }
    }
  };
  const check = () => run('check', async (mod, signal, progress) => {
    job.current = null;
    const pre = await mod.integrityPrecheck();
    if (pre.state !== 'ready') return { kind: pre.state, message: pre.message, version: pre.receipt?.manifest };
    const r = await mod.checkIntegrity(pre.manifest, { deep, signal, onProgress: (p) => progress(p.checked, p.total) });
    job.current = { manifest: pre.manifest, bad: r.bad };
    return { kind: 'checked', ...r, bytes: r.bad.reduce((n, f) => n + (f.size || 0), 0) };
  });
  const repair = () => run('repair', async (mod, signal, progress) => {
    const { manifest, bad } = job.current || {};
    if (!bad?.length) return { kind: 'checked', total: 0, checked: 0, ok: 0, missing: 0, damaged: 0, reasons: {} };
    const r = await mod.repairIntegrity(manifest, bad, { signal, onProgress: (p) => progress(p.done, p.total) });
    if (r.busy) return { kind: 'busy' };
    const failed = new Set(r.failures.map((f) => f.url));
    job.current = r.failed ? { manifest, bad: bad.filter((f) => failed.has(f.url)) } : null;
    return { kind: 'repaired', ...r };
  });
  const cancel = () => ctl.current?.abort();
  let text = '';
  if (res?.kind === 'none') text = t('这台设备还没有保存完整资源包（在线加载模式：素材在用到时下载），没有需要检查的文件。可在标题页的「资源预载」中下载或导入资源包。');
  else if (res?.kind === 'old') text = t('已保存的资源包是旧版本（{v}），新版本的文件会在游戏中在线补齐；需要完整离线资源时，请导入最新资源包。', { v: res.version || '?' });
  else if (res?.kind === 'unsupported' || res?.kind === 'error') text = t('无法检查：{msg}', { msg: res.message || '' });
  else if (res?.kind === 'cancelled') text = res.phase === 'repair' ? t('已取消修复，已修复的文件会保留。') : t('已取消检查。');
  else if (res?.kind === 'busy') text = t('另一个页面正在下载或导入资源，请等它完成后再修复。');
  else if (res?.kind === 'checked') {
    text = t('已检查 {n} 个文件：正常 {ok}，缺失 {missing}，损坏 {damaged}。', { n: res.checked, ok: res.ok, missing: res.missing, damaged: res.damaged });
    const why = INTEGRITY_REASONS.filter(([k]) => res.reasons?.[k] > 0).map(([k, m]) => t(m, { n: res.reasons[k] }));
    if (why.length) text += ` ${t('（{list}）', { list: why.join(t('，')) })}`;
    text += ' ' + (res.missing + res.damaged > 0 ? t('可点「修复」重新下载这些文件（约 {size}）。', { size: formatBytes(res.bytes) }) : t('资源完整，无需修复。'));
  } else if (res?.kind === 'repaired') {
    text = res.failed ? t('已修复 {n} 个文件，{f} 个失败（{msg}）。可稍后重试，或重新导入资源包。', { n: res.repaired, f: res.failed, msg: res.failures?.[0]?.message || '' })
      : t('已修复 {n} 个文件，可再检查一次确认。', { n: res.repaired });
  }
  const canRepair = !busy && !inMatch && job.current?.bad?.length > 0;
  const pct = busy?.total ? Math.round(busy.done / busy.total * 100) : 0;
  return html`<section class="set-diag" aria-labelledby="set-integrity-title" data-testid="integrity">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-integrity-title">${t('游戏完整性')}<${MicroLabel}>INTEGRITY<//></span>
      ${busy ? html`<${Button} variant="ghost" size="sm" icon="close" data-testid="integrity-cancel" onClick=${cancel}>${t('取消')}<//>`
        : html`<${Button} variant="ghost" size="sm" icon="search" data-testid="integrity-check" disabled=${inMatch} onClick=${check}>${t('检查游戏完整性')}<//>`}
    </div>
    <p class="set-hint">${inMatch ? t('对局进行中，请在对局结束后再检查或修复。') : t('核对这台设备保存的资源包是否完整；发现缺失或损坏的文件时，可只重新下载这些文件。')}</p>
    <${Toggle} label=${t('完整校验')} micro="FULL HASH" value=${deep} onChange=${(v) => { if (!busy) setDeep(v); }} />
    <p class="set-hint">${t('逐个读取文件并核对内容，能发现内容损坏，但较慢（可能需要一两分钟）；关闭时只核对文件是否存在及大小。')}</p>
    ${busy ? html`<div class="set-integrity__progress" role="status" data-testid="integrity-progress">
      <progress max="100" value=${pct} style="width:100%;height:8px" aria-label=${busy.phase === 'repair' ? t('修复进度') : t('检查进度')}></progress>
      <span class="set-hint">${busy.phase === 'repair' ? t('正在修复 {done} / {total}', busy) : busy.total ? t('正在检查 {done} / {total}', busy) : t('正在读取资源清单…')}</span>
    </div>` : null}
    ${text ? html`<p class=${cx('set-hint', res && (res.missing + res.damaged > 0 || res.failed > 0 || res.kind === 'error') && 'is-warn')} role="status" data-testid="integrity-result">${text}</p>` : null}
    ${canRepair ? html`<div><${Button} variant="secondary" size="sm" icon="refresh" data-testid="integrity-repair" onClick=${repair}>${t('修复')}<//></div>` : null}
  </section>`;
}

/**
 * Settings modal.
 * @param {{ open: boolean, onClose: Function }} props
 */
export function SettingsModal({ open, onClose }) {
  const s = useSettings();
  const leakMusicEnabled = useStore(s => s.enabled, Object.is, leakMusicStore);
  const [tested, setTested] = useState(false);
  const [touchUi] = useState(() => detectFeatures().coarse && !detectFeatures().fine);
  const mtNote = machineTranslationNote(); // a pack marked as machine translation says so under the switch
  const [fxOk, setFxOk] = useState(false);  // effects extracted from the local client: the 官方特效 row shows
  // only while it is open (the title page keeps the modal mounted, closed), and from the effects' own file list: the
  // asset store (assets.js) is not loaded before a match (test/ui/plugins.e2e.test.js). A Phase 1a extraction (0.3.0
  // development builds only) listed its effects in data/local-assets.json instead and shows no row: re-extract.
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    fxAvailable(null).then((ok) => { if (live) setFxOk(!!ok); }, () => {});
    return () => { live = false; };
  }, [open]);
  const fxTier = resolveOfficialFx(s.officialFx, true);
  return html`<${Modal} open=${open} onClose=${onClose} title=${t('设置')} micro="SETTINGS" width="7.4rem"
                        actions=${html`<${Button} variant="secondary" icon="book" class="set-guide" onClick=${() => openGuide(0)}>${t('玩法说明')}<//>
                        <${Button} variant="primary" icon="check" onClick=${onClose}>${t('完成')}<//>`}>
    <div class="set-list">
      <div class="set-row">
        <span class="set-row__label">${t('语言')}<${MicroLabel}>LANGUAGE<//></span>
        <${LangToggle} class="set-lang" />
      </div>
      ${mtNote ? html`<p class="set-hint set-lang-note" data-testid="lang-mt-note">${mtNote}</p>` : null}
      <${Slider} label=${t('背景音乐')} micro="BGM" icon="play" value=${s.bgm} onInput=${(v) => updateSettings({ bgm: v })} />
      <${Slider} label=${t('干员语音')} micro="VOICE" icon="mic" value=${s.voice} onInput=${(v) => updateSettings({ voice: v })} />
      <div class="set-row">
        <span class="set-row__label">${t('语音语言')}<${MicroLabel}>VOICE LANGUAGE<//></span>
        <div class="set-voice">
          <div class="set-seg" role="radiogroup" aria-label=${t('语音语言')} data-testid="voice-lang">
            ${VOICE_LANGS.map((id) => html`<button key=${id} type="button" role="radio" aria-checked=${s.voiceLang === id ? 'true' : 'false'}
              lang=${VOICE_LANG_TAGS[id]} class=${s.voiceLang === id ? 'is-on' : ''} onClick=${() => updateSettings({ voiceLang: id })}>${VOICE_LANG_NAMES[id]}</button>`)}
          </div>
          <button type="button" class=${s.voiceNative ? 'set-native is-on' : 'set-native'} data-testid="voice-native" aria-pressed=${s.voiceNative ? 'true' : 'false'}
            title=${t('有本土语言配音时使用')} onClick=${() => updateSettings({ voiceNative: !s.voiceNative })}>${tc('voice-lang', '本土语言')}</button>
        </div>
      </div>
      <${Slider} label=${t('音效')} micro="SFX" icon="signal" value=${s.sfx}
                 onInput=${(v) => { updateSettings({ sfx: v }); if (!tested) { setTested(true); setTimeout(() => setTested(false), 400); audio.sfx('click'); } }} />
      <${Toggle} label=${t('静音')} micro="MUTE" value=${s.muted} onChange=${(v) => updateSettings({ muted: v })} />
      <${Toggle} label=${t('联防漏怪音乐与笑声')} micro="RESCUE CUE" value=${leakMusicEnabled} onChange=${enabled => leakMusicStore.set({enabled})} />
      <p class="set-hint">${t('关闭后不播放这套联防特殊音乐和笑声，不影响普通背景音乐及漏怪提示音。')}</p>
      <${Toggle} label=${t('部署自动缩放')} micro="DEPLOY ZOOM" value=${s.deployZoom} onChange=${(v) => updateSettings({ deployZoom: v })} />
      <p class="set-hint">${t('准备阶段拖动干员、装备或选择朝向时自动放大棋盘。默认关闭，开启后恢复新版缩放效果。')}</p>
      <${Toggle} label=${t('显示伤害数字')} micro="DAMAGE NUMBERS" value=${s.damageNumbers} onChange=${(v) => updateSettings({ damageNumbers: v })} />
      <${Toggle} label=${t('官方伤害数字')} micro="OFFICIAL NUMBERS" value=${s.officialDamageNumbers} onChange=${(v) => updateSettings({ officialDamageNumbers: v })} />
      <p class="set-hint">${t('只显示达到官方暴击条件的红色数字。关闭时仍显示每一次命中。')}</p>
      <${Toggle} label=${t('弹药数量')} micro="AMMO COUNT" value=${s.ammoCount} onChange=${(v) => updateSettings({ ammoCount: v })} />
      <p class="set-hint">${t('弹药类技能开启时，在弹药条下方显示剩余弹药 / 总弹药数（如 13/14）。官方界面没有这个数字。')}</p>
      <${Toggle} label=${t('秘术师能量')} micro="STORED ENERGY" value=${s.mysticEnergy} onChange=${(v) => updateSettings({ mysticEnergy: v })} />
      <p class="set-hint">${t('在秘术师的血条下方显示储存的攻击能量 / 上限（如 2/3）。官方用干员身上的特效表示，没有这个数字。')}</p>
      <${Toggle} label=${t('作战统计')} micro="COMBAT STATS" value=${s.combatMetrics} onChange=${(v) => updateSettings({ combatMetrics: v })} />
      <p class="set-hint">${t('打开后，对局左下角可以查看自己干员的伤害、治疗和 DPS / HPS。官方界面没有这个窗口。改变玩法的插件对局在 Worker 里演算，统计不到，按钮不显示。')}</p>
      <div class="set-row">
        <span class="set-row__label">${t('画面质量')}<${MicroLabel}>QUALITY<//></span>
        <div class="set-seg" role="radiogroup">
          ${QUALITY.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.quality === id ? 'true' : 'false'}
            class=${s.quality === id ? 'is-on' : ''} onClick=${() => updateSettings({ quality: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <${BondHighlightSetting} />
      <${ModelClarityRow} />
      <${UiScaleRow} />
      <p class="set-hint">${t('调整按钮、面板与文字的整体大小，默认 100%。点击百分比可复原；仅保存在当前设备。')}</p>
      <${BrightnessRow} />
      <p class="set-hint">${t('只调亮战场画面（地图、单位与特效），界面不变；100% 为原始亮度，双击滑块复原。只保存在这台设备上。')}</p>
      ${fxOk ? html`<div class="set-row" data-testid="official-fx">
        <span class="set-row__label">${t('官方特效')}<${MicroLabel}>OFFICIAL FX<//></span>
        <div class="set-seg" role="radiogroup" aria-label=${t('官方特效')}>
          ${OFFICIAL_FX.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${fxTier === id ? 'true' : 'false'}
            class=${fxTier === id ? 'is-on' : ''} onClick=${() => updateSettings({ officialFx: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint">${t('使用服主从自己的游戏客户端提取的官方战斗特效（普攻、弹道、命中、状态、阵亡、部署，干员、召唤物和敌人的技能与天赋，以及秘术师储存的能量），连到这台服务器的玩家看到的都是服主提取的这一份；提取里没有的或对战中没有时机的（如只在游戏内部条件下触发的天赋效果）仍为本作的特效。精简：半分辨率贴图、粒子减半，适合手机。只在 3D 棋盘上显示。')}</p>` : null}
      <div class="set-row">
        <span class="set-row__label">${t('文字大小')}<${MicroLabel}>TEXT SIZE<//></span>
        <div class="set-seg set-textsize" role="radiogroup" aria-label=${t('文字大小')} data-testid="text-size">
          ${TEXT_SCALES.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.textSize === id ? 'true' : 'false'}
            class=${s.textSize === id ? 'is-on' : ''} onClick=${() => updateSettings({ textSize: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint set-textsize-note">${t('调整界面文字大小，棋盘保持原比例。')}</p>
      <${MatchScaleRow} />
      <${ScreenFitSection} />
      <${HotkeySection} keys=${s.keys} touchUi=${touchUi} />
      <${CosmeticSection} />
      <${UiPluginSection} />
      <${IntegritySection} />
      <${DiagSection} />
      <p class="set-hint">${touchUi ? t('触屏操作：点击单位选中（撤退 / 出售）· 长按单位或卡牌查看详情 · 拖动部署后滑动选择朝向') : t('右键查看详情')}</p>
    </div>
  <//>`;
}

/**
 * The 设置 button of the lobby and the room (GitHub #238 — before it the settings were reachable only from the title
 * screen and a running match): the twin of the 玩法说明 button (ui/guide.js GuideButton), with the settings modal behind it
 * (mounted only while open). The same modal as the title screen's and the match's: nothing in it is match-only.
 * `square`: the gear alone (the lobby's top bar), the name stays title / aria-label — like GuideButton's.
 * @param {{ class?: string, size?: 'sm'|'md'|'lg'|'xl', variant?: string, label?: string, square?: boolean }} props
 */
export function SettingsButton({ class: cls, size = 'sm', variant = 'ghost', label = t('设置'), square = false }) {
  const [open, setOpen] = useState(false);
  return html`<${Button} variant=${variant} size=${size} square=${square} class=${cx('settings-btn', cls)} onClick=${() => setOpen(true)}
      title=${t('设置')} aria-label=${t('设置')} data-testid="settings-btn"><${GIcon} name="gear" class="btn__icon" />${square ? null : label}<//>
    ${open ? html`<${SettingsModal} open=${true} onClose=${() => setOpen(false)} />` : null}`;
}
