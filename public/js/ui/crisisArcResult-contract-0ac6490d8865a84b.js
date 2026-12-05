// 弧光作战 · 行动结束 (the owner, 2026-11-06): the game's crisis v2 settlement (ui/[uc]crisisv2.ab crisis_v2_settle_view,
// reference video 36330800189 1:48–1:55) on the 1280×720 stage, from that prefab's own sprites (art-web/settle/: the
// crisis_v2_battle_finish_atlas and diagram_atlas cut by settle-tools/cut_bundle_atlases.py).
//   take 1  RESULTS: the red ▶ arrows with their halftone run in, the letters land one by one.
//   take 2  the red band turned 30°, the six-way diagram and its numbers (this season's tag groups in six dimensions).
//   final   left: one column per player of the run (单人 1, 四人 4) — card, 阵营盟约 with their layers, the numbers;
//           middle: one's own 名片干员; right: the diagram, 指标总计 (our number where the game shows its score), the
//           tags with our ▲ levels, 剩余生命值, the date, the doctor and 哥伦比亚 / 滞空焦点.
// A click moves on to the next take. Opened by ui/crisisPages.js for a 弧光作战 run (run.players: crisisMusic.js).
import { html, doctorNo } from '/js/ui/components.js';
import { useEffect, useMemo, useState } from '/vendor/hooks.module.js';
import { data, useData } from '/js/data.js';
import { store, loadPref } from '/js/store.js';
import { useAccount } from '/js/ui/accounts.js';
import { chessPortraitUrl, bondIconUrl, bandIconUrl } from '/js/ui/assetUrls.js';
import { CARD_PREF, cardOperators, seatPortrait } from '/js/ui/seatArt.js';
import { CC_ART } from '/js/ui/crisisShared.js';
import { seedCode } from '/js/crisisSeed.js';
import { DemoDownload } from './demoMenu.js';

const cx = (...p) => p.filter(Boolean).join(' ');
const S = (f) => `${CC_ART}settle/${f}.png`;
const T1 = 1500, T2 = 3400;   // take 1 → take 2 → final (ms)
const LETTERS = ['R', 'E', 'S', 'U', 'L', 'T', 'S'];
/** The diagram's six ways (the game's icons diagram_icon_battle_settle_0…5, top then clockwise) and this season's tag
 *  groups (shared/crisisArc.js ARC_GROUPS) in each. */
const DIMS = [
  { name: '战略', groups: 'NO' },       // 终局与联防, 多萝西与“唤醒”
  { name: '技巧', groups: 'HIJKLM' },   // the season's enemies
  { name: '调遣', groups: 'C' },
  { name: '应变', groups: 'BG' },
  { name: '洞察', groups: 'D' },
  { name: '筹划', groups: 'AEF' },      // 源石环境, 重力调控, 场地管制
];
const fmt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '--');
const pad = (n) => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const mmss = (s) => `${pad(Math.floor(s / 60) % 100)}:${pad(Math.floor(s % 60))}`;

/** The six ways: each one's level sum and its share of what the mode could hold there. */
export function dimsOf(tags, routes, mode) {
  return DIMS.map((d, i) => {
    const v = tags.filter((t) => d.groups.includes(t.g)).reduce((n, t) => n + t.lv, 0);
    const max = routes.filter((r) => d.groups.includes(r.g) && r.risk[mode]).reduce((n, r) => n + Math.max(...r.risk[mode]), 0);
    return { ...d, i, v, f: v > 0 ? 0.3 + 0.7 * Math.min(1, v / (max || 1)) : 0 };
  });
}

/** The diagram (diagram_atlas bkg + outline, red ways from the middle); `big` adds the numbers and names around it. */
export function Hex({ dims, big = false }) {
  return html`<div class=${cx('car-hex', big && 'is-big')}>
    <img class="car-hex__bkg" src=${S('bkg')} alt="" />
    ${dims.map((d) => html`<i class="car-hex__way" key=${d.i} style=${{ '--a': `${d.i * 60 - 90}deg`, '--f': d.f, '--d': `${d.i * 70}ms` }}></i>`)}
    <i class="car-hex__ol" style=${{ '--m': `url(${S('outline_normal')})` }}></i>
    <img class="car-hex__mid" src=${S('center_decor')} alt="" />
    ${big ? dims.map((d) => {
      const a = (d.i * 60 - 90) * Math.PI / 180;
      return html`<span class="car-hex__lbl" key=${d.i} style=${{ left: `${50 + Math.cos(a) * 74}%`, top: `${50 + Math.sin(a) * 86}%`, '--d': `${300 + d.i * 90}ms` }}>
        <img src=${S(`diagram_icon_battle_settle_${d.i}`)} alt="" /><b class="num">${d.v}</b><small>${d.name}</small></span>`;
    }) : null}
  </div>`;
}

/** One player of the run: the card (settle_char_card_view), 阵营盟约, the numbers. */
function PlayerCol({ p, i, art, self, solo }) {
  const m = data.get('assets');
  const band = p.bandId ? data.lookup('bands', p.bandId) : null;
  const bonds = (p.bonds || []).map((b) => ({ ...b, rec: data.lookup('bonds', b.bondId) })).filter((b) => b.rec);
  const camp = bonds.filter((b) => b.rec.bondType === 'SEASON' || b.rec.isCore).sort((a, b) => (b.layers - a.layers) || (b.count - a.count));
  const other = bonds.filter((b) => !camp.includes(b) && b.active);
  const st = p.stats || {};
  const rows = [['造成伤害', fmt(st.dmgDealt)], ['首领伤害', fmt(st.bossDamage)], ['击败敌人', fmt(st.kills)], ['漏怪', fmt(st.leaks)], ['激活层数', fmt(st.activatedLayers)]];
  return html`<div class=${cx('car-col', self && 'is-self', solo && 'is-solo')} style=${{ '--i': i }}>
    <div class="car-card" style=${{ borderImageSource: `url(${S('char_boarder')})` }}>
      <div class="car-card__panel">
        ${art ? html`<img class="car-card__art" src=${art} alt="" />` : html`<img class="car-card__none" src=${S('fin_char_no_info')} alt="" />`}
        <i class="car-card__grad" style=${{ '--m': `url(${S('card_gradient')})` }}></i>
        <span class="car-card__seat">P${i + 1}</span>
        <span class="car-card__lv"><small>LP</small><b class="num">${p.lp ?? '--'}</b></span>
        <span class="car-card__skill" style=${{ backgroundImage: `url(${S('skill')})` }} title=${band?.name || ''}>
          ${band && bandIconUrl(m, p.bandId) ? html`<img src=${bandIconUrl(m, p.bandId)} alt="" />` : null}</span>
        <span class="car-card__equip" style=${{ backgroundImage: `url(${S('border_bg')})` }}>
          ${camp[0] && bondIconUrl(m, camp[0].bondId) ? html`<img src=${bondIconUrl(m, camp[0].bondId)} alt="" />` : null}</span>
        ${p.victory ? null : html`<span class="car-card__out">${p.alive === false ? '已淘汰' : '未通过'}</span>`}
      </div>
    </div>
    <div class="car-col__name" title=${p.name || ''}>${p.isBot ? '协同作战' : (p.name || '博士')}</div>
    <div class="car-col__band">${band ? band.name : '—'}</div>
    <div class="car-col__head" style=${{ backgroundImage: `url(${S('img_subtitle_bg')})` }}>阵营盟约</div>
    <div class="car-col__camp">
      ${camp.length ? camp.slice(0, solo ? 4 : 3).map((b) => html`<div class="car-bond" key=${b.bondId} title=${b.rec.name}>
        <span class="car-bond__ic" style=${{ backgroundImage: `url(${S('border_bg')})` }}>${bondIconUrl(m, b.bondId) ? html`<img src=${bondIconUrl(m, b.bondId)} alt="" />` : null}</span>
        <span class="car-bond__name">${b.rec.name}</span><b class="num">${b.layers > 0 ? `${b.layers}层` : `×${b.count || 0}`}</b></div>`)
        : html`<div class="car-bond is-none">未激活阵营盟约</div>`}
    </div>
    ${other.length ? html`<div class="car-col__other">${other.slice(0, solo ? 8 : 5).map((b) => bondIconUrl(m, b.bondId)
      ? html`<img key=${b.bondId} src=${bondIconUrl(m, b.bondId)} alt="" title=${b.rec.name} />` : null)}</div>` : null}
    <dl class="car-col__stats">${rows.map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd class="num">${v}</dd></div>`)}</dl>
  </div>`;
}

/**
 * @param {{ run: any, routes: any[], glyph: (tag: any) => any, onShare?: Function|null, onRetry: Function, onDone: Function }} props
 * run: crisisPages' run — mode, tags (tag records), total, best, seconds, victory, seed, players, teamLp, endedAt, demoStatsId
 */
export function CrisisArcResult({ run, routes, glyph, onShare, onRetry, onDone }) {
  const [take, setTake] = useState(0);
  useEffect(() => {
    const a = setTimeout(() => setTake((t) => Math.max(t, 1)), T1), b = setTimeout(() => setTake(2), T2);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);
  const next = () => setTake((t) => Math.min(2, t + 1));

  const ready = useData('chess', 'assets', 'bonds', 'bands');
  const me = store.get().me || {};
  const account = useAccount(me.playerId);
  const solo = run.mode === 'solo';
  const dims = useMemo(() => dimsOf(run.tags, routes, run.mode), [run]);
  const record = !run.test && run.victory && run.total > (run.best || 0);
  const lp = solo ? (run.players?.find((p) => p.playerId === me.playerId)?.lp ?? run.teamLp) : run.teamLp;

  const view = useMemo(() => {
    const m = data.get('assets');
    const cards = cardOperators(data.list('chess'));
    const ctx = { pool: cards.filter((c) => (c.rarity ?? 0) >= 5).sort((a, b) => (a.charId < b.charId ? -1 : 1)),
      byChar: new Map(cards.map((c) => [c.charId, c])), m, myId: me.playerId, myCard: String(loadPref(CARD_PREF, '') || '') };
    // each player's card: the best operator of the final board (rarity, then golden); one's own column also falls back
    // to the 名片干员
    const best = (ids) => (ids || []).map((id) => data.lookup('chess', id)).filter((c) => c && chessPortraitUrl(m, c))
      .sort((a, b) => ((b.rarity ?? 0) - (a.rarity ?? 0)) || ((b.isGolden ? 1 : 0) - (a.isGolden ? 1 : 0)))[0] || null;
    let players = Array.isArray(run.players) && run.players.length ? run.players.slice() : [{ playerId: me.playerId, name: me.name, victory: run.victory, lp: run.teamLp, bonds: [], stats: {}, lineup: run.lineup || [] }];
    players.sort((a, b) => (a.seat ?? 9) - (b.seat ?? 9));
    if (solo) players = players.filter((p) => p.playerId === me.playerId).concat(players.filter((p) => p.playerId !== me.playerId)).slice(0, 1);
    const cols = players.slice(0, 4).map((p) => {
      const c = best(p.lineup);
      const self = p.playerId === me.playerId;
      return { p, self, art: c ? chessPortraitUrl(m, c) : (self ? seatPortrait({ playerId: me.playerId ?? 'local' }, ctx) : null) };
    });
    return { cols, illust: seatPortrait({ playerId: me.playerId ?? 'local' }, ctx) };
  }, [ready, run, me.playerId]);
  const myName = account?.name || me.name || '博士';

  return html`<div class=${cx('car', `car--t${take}`, run.victory ? 'is-win' : 'is-lose', solo && 'is-solo')} onClick=${take < 2 ? next : undefined}>
    <div class="car-back" style=${{ backgroundImage: `url(${S('bg_main')})` }}></div>
    <div class="cc-stage car-stage">
      <!-- take 1: RESULTS -->
      <div class="car-t1">
        ${[-408, -50].map((x, k) => html`<div class="car-arrow" key=${k} style=${{ left: `${640 + x - 150}px`, '--d': `${k * 120}ms` }}>
          <i class="car-arrow__fill"></i><img class="car-arrow__tone" src=${S('bg_arrow_halftone')} alt="" /></div>`)}
        <div class="car-arrow is-tone" style=${{ left: `${640 + 402 - 150}px`, '--d': '240ms' }}><img class="car-arrow__tone" src=${S('bg_arrow_halftone')} alt="" /></div>
        <div class="car-letters">${LETTERS.map((l, k) => html`<b key=${k} style=${{ '--d': `${200 + k * 70}ms` }}>${l}</b>`)}</div>
        <div class="car-t1__verdict">${run.victory ? '行动成功' : '行动失败'}</div>
      </div>
      <!-- take 2: the band, the diagram -->
      <div class="car-t2">
        <i class="car-horizon"></i>
        <div class="car-band">
          ${[0, 1, 2, 3, 4, 5].map((k) => html`<img class="car-band__in" key=${k} src=${S('totem_shape_inner')} alt="" style=${{ '--r': `${30 + k * 60}deg` }} />`)}
        </div>
        <div class="car-letters is-faint">${LETTERS.map((l, k) => html`<b key=${k}>${l}</b>`)}</div>
        <div class="car-t2__hex"><img class="car-t2__splat" src=${S('new_record_splat')} alt="" /><${Hex} dims=${dims} big=${true} /></div>
      </div>
      <i class="car-scan" style=${{ backgroundImage: `url(${S('scanline')})` }}></i>
      <img class="car-light" src=${S('bg_light')} alt="" />

      <!-- final -->
      <div class="car-fin">
        ${view.illust ? html`<div class="car-illust"><img src=${view.illust} alt="" /></div>` : null}
        <div class="car-left">
          <div class="car-crumb">// 行动结束 · <b class=${run.victory ? 'is-win' : 'is-lose'}>${run.victory ? '行动成功' : '行动失败'}</b>
            <span>${solo ? '单人' : '四人'}</span>${run.seed ? html`<span>开局种子 <b class="num">${seedCode(run.seed)}</b></span>` : null}
            <span>行动时长 <b class="num">${mmss(run.seconds || 0)}</b></span></div>
          <div class=${cx('car-cols', solo && 'is-solo')}>
            ${view.cols.map((c, i) => html`<${PlayerCol} key=${c.p.playerId ?? i} p=${c.p} i=${i} art=${c.art} self=${c.self} solo=${solo} />`)}
          </div>
        </div>
        <div class="car-right">
          <img class="car-r__gback" src=${S('result_graphic_back')} alt="" />
          <img class="car-r__dec car-r__dec--graph" src=${S('fin_dec_graph')} alt="" />
          <div class="car-r__hex"><${Hex} dims=${dims} /></div>
          <div class="car-score">
            <img class="car-score__light" src=${S('score_back_light')} alt="" />
            <img class="car-r__dec car-score__dec" src=${S('fin_dec_source')} alt="" />
            <img class="car-r__dec car-score__decr" src=${S('fin_dec_rate')} alt="" />
            <b class="car-score__num num">${run.total}</b>
            <span class="car-score__rate" style=${{ '--m': `url(${S('rate_frame')})` }}><i></i><img src=${CC_ART + 'medal.png'} alt="" /><i></i></span>
            ${run.test ? html`<span>测试局 · 不计成绩</span>` : record ? html`<img class="car-score__new" src=${S('text_new_record_small')} alt="新纪录" />` : null}
          </div>
          <div class="car-nodes">
            <img class="car-nodes__fl" src=${S('fin_node_content_frame')} alt="" />
            <div class="car-nodes__grid">${run.tags.map((t, k) => html`<span class="car-node" key=${t.id} style=${{ '--k': k }}>
              ${glyph(t)}<em><i style=${{ '--m': `url(${CC_ART}rune-detail-item-point-dec.png)` }}></i><b class="num">${t.lv}</b></em></span>`)}</div>
            <img class="car-nodes__fr" src=${S('fin_node_content_frame')} alt="" />
            ${run.tags.length > 8 ? html`<img class="car-nodes__more" src=${S('fin_scroll_arrow')} alt="" />` : null}
          </div>
          <div class="car-hp"><span class="car-hp__l">剩余生命值</span><span class="car-hp__r"><img src=${S('icon_hp')} alt="" /><b class="num">${lp ?? '--'}</b></span></div>
          <div class="car-info">
            <img class="car-r__dec car-info__ddate" src=${S('fin_dec_date')} alt="" />
            <div class="car-info__date num">${stamp(run.endedAt || Date.now())}</div>
            <img class="car-r__dec car-info__dname" src=${S('fin_dec_name')} alt="" />
            <div class="car-info__name">Dr.${myName}#${doctorNo(me.playerId)}</div>
            <i class="car-info__line"></i>
            <div class="car-info__nation">哥伦比亚</div>
            <div class="car-info__loc">滞空焦点</div>
          </div>
        </div>
        <div class="car-btns" onClick=${(e) => e.stopPropagation()}>
          ${onShare ? html`<button type="button" class="car-btn" onClick=${onShare} title="复制作业码：本局指标与开局种子">复制作业码</button>` : null}
          <button type="button" class="car-btn" onClick=${onRetry}>重新挑战</button>
          <button type="button" class="car-btn is-main" onClick=${onDone}>完成</button>
        </div>
      </div>
      ${take < 2 ? html`<div class="car-skip">点击继续</div>` : null}
    </div>
    ${run.demoStatsId ? html`<${DemoDownload} statsId=${run.demoStatsId} />` : null}
  </div>`;
}
