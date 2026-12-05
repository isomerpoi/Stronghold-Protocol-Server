import { DemoDownload } from './demoMenu.js';
// 行动结束: the closing cut as the reference video plays it at 25:41–25:44, then the settlement (25:44–25:48).
// The cut: a red band runs in from the right over the dimmed page, the emblem snaps together and 指标总计 counts up; the
// label slides in and the band's left end tears; red blocks shove in from the right, the CONTINGENCY screen
// (media/ui/cr-flood.jpg, tools/art-result.py) wipes in behind an arrow, holds, and the band whips off to the left while
// the red screen smears away sideways (WebGL) into the settlement. The settlement ghosts in, the tags pop one by one and
// the squad lands as the room's seat cards (screens/room.js SeatCard): you first with your 名片干员, then the run's
// operators. Local preview only: 行动时长 is the time spent on the page.
import { html, Icon, AvatarFrame, doctorNo } from '/js/ui/components.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '/vendor/hooks.module.js';
import { data, useData } from '/js/data.js';
import { store, loadPref } from '/js/store.js';
import { useAccount } from '/js/ui/accounts.js';
import { chessAvatarUrl, chessPortraitUrl } from '/js/ui/assetUrls.js';
import { CARD_PREF, cardOperators, seatPortrait } from '/js/ui/seatArt.js';
import { CC_UI } from '/js/ui/crisisShared.js';
import { seedCode } from '/js/crisisSeed.js';

// the season's styles (css/crisis-s1.css: the 开局种子 / 作业码 parts)
(function styles() {
  if (typeof document === 'undefined' || document.querySelector('[data-crisis-s1-css]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = '/css/crisis-s1.css'; l.dataset.crisisS1Css = '';
  document.head.appendChild(l);
})();

const T_LAND = 730;    // the count lands as the red block hits
const T_EXIT = 1830;   // the band whips off, the smear starts
const T_SMEAR = 340;
const cx = (...p) => p.filter(Boolean).join(' ');
const mmss = (s) => `${String(Math.floor(s / 60) % 100).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const img = (src) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = src + (src.includes('?') ? '&' : '?') + 'cors=1'; return i; };

// The exit: the red screen (ta) is dragged left along its rows and bleaches to flat red as a ragged front sweeps right
// to left; behind it the settlement plate (tb) comes in streaked and settles. Uneven red columns linger on the front.
// Drawn between the plate and the settlement's UI, then faded out over the identical plate.
const SMEAR_VS = `attribute vec2 q; void main() { gl_Position = vec4(q, 0.0, 1.0); }`;
const SMEAR_FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D ta, tb; uniform float t; uniform vec2 res, org, fsz;
float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float vn(float x) { float i = floor(x), f = fract(x); return mix(h(i), h(i + 1.0), f * f * (3.0 - 2.0 * f)); }
vec3 A(vec2 uv) { return texture2D(ta, clamp(uv, 0.0, 1.0)).rgb; }
vec3 B(vec2 uv) { return texture2D(tb, clamp(uv, 0.0, 1.0)).rgb; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y);
  vec2 uv = (p - org) / fsz;                         // the 1280x720 stage, 0..1
  float sx = uv.x * 1280.0, sy = uv.y * 720.0;
  float row = vn(sy / 3.0);
  float clump = vn(sy / 46.0) * 0.65 + vn(sy / 11.0) * 0.35;
  float col = h(floor(sx / (14.0 + 30.0 * h(floor(sx / 90.0)))));
  float e = 1.0 - pow(1.0 - t, 1.7);
  float front = 1.3 - e * 1.9;
  float u = clamp((uv.x - front) * 2.6 + (clump - 0.5) * 0.5 + (row - 0.5) * 0.12 + (col - 0.5) * 0.18, 0.0, 1.0);
  float pa = u * (0.10 + 0.32 * clump);
  vec3 a = vec3(0.0);
  for (int i = 0; i < 8; i++) a += A(uv + vec2(pa * float(i) / 7.0, 0.0));
  a = mix(a / 8.0, vec3(0.93, 0.11, 0.12), smoothstep(0.05, 0.5, u));
  float pb = (1.0 - u) * (1.0 - u) * (0.08 + 0.22 * clump) + (1.0 - t) * 0.02;
  vec3 b = vec3(0.0);
  for (int i = 0; i < 8; i++) b += B(uv + vec2(pb * (float(i) / 7.0 - 0.5), 0.0));
  b /= 8.0;
  float lum = dot(b, vec3(0.3, 0.59, 0.11));
  b = mix(b, vec3(lum * 1.3 + 0.1, lum * 0.2, lum * 0.22), (1.0 - u) * 0.6);
  vec3 c = mix(a, b, smoothstep(0.35, 0.8, u));
  float stripe = step(0.72, col) * smoothstep(0.2, 0.5, u) * (1.0 - smoothstep(0.75, 1.0, u));
  c = mix(c, vec3(0.95, 0.16, 0.12), stripe * 0.7);
  float alpha = 1.0 - smoothstep(0.86, 1.0, t);
  gl_FragColor = vec4(c * alpha, alpha);
}`;

/** Runs the smear on canvas c over the stage element's rect; onFirst after the first frame, done at the end. false: no WebGL. */
function smear(c, stage, a, b, onFirst, done) {
  const gl = c.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (!gl || !a.complete || !b.complete || !a.naturalWidth || !b.naturalWidth) return false;
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  const cr = c.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  c.width = Math.round(cr.width * dpr); c.height = Math.round(cr.height * dpr);
  const shader = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, shader(gl.VERTEX_SHADER, SMEAR_VS)); gl.attachShader(pr, shader(gl.FRAGMENT_SHADER, SMEAR_FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const l = gl.getAttribLocation(pr, 'q'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  const uni = (name) => gl.getUniformLocation(pr, name);
  try {
    [a, b].forEach((im, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
    });
  } catch { return false; }
  gl.uniform1i(uni('ta'), 0); gl.uniform1i(uni('tb'), 1);
  gl.uniform2f(uni('res'), c.width, c.height);
  gl.uniform2f(uni('org'), (sr.left - cr.left) * dpr, (sr.top - cr.top) * dpr);
  gl.uniform2f(uni('fsz'), sr.width * dpr, sr.height * dpr);
  gl.viewport(0, 0, c.width, c.height);
  gl.clearColor(0, 0, 0, 0);
  const ut = uni('t'), t0 = performance.now();
  let first = true, raf = 0;
  const frame = (now) => {
    const t = Math.min(1, (now - t0) / T_SMEAR);
    gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform1f(ut, t); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (first) { first = false; onFirst(); }
    if (t < 1) raf = requestAnimationFrame(frame); else done();
  };
  frame(t0);   // paint now, so dropping the red screen's DOM never leaves a gap
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

/** One card of the squad, drawn like the room's seat card: clip, strip, portrait with its tint, state, name plate. */
function SquadCard({ i, art, label, pill, state, check, avatar, name, sub, self, ok }) {
  const [bad, setBad] = useState(null);
  return html`<article class=${cx('cr-card', ok && 'is-ready', self && 'is-me')} style=${{ '--i': i }}>
    <span class="cr-card__clip"></span>
    <header class="cr-card__strip"><i></i><span class="num">${label}</span></header>
    <div class="cr-card__art">
      ${art && bad !== art ? html`<img src=${art} alt="" draggable=${false} onError=${() => setBad(art)} />`
        : html`<span class="cr-card__glyph">${[...(name || '?')][0]}</span>`}
      ${pill ? html`<span class="cr-card__pill">${pill}</span>` : null}
      <span class="cr-card__state">${check != null ? html`<span class="cr-card__box"><${Icon} name=${check ? 'check' : 'close'} /></span>` : null}${state}</span>
    </div>
    <div class="cr-card__plate">
      ${self ? html`<span class="cr-card__me"><${Icon} name="info" /></span>` : null}
      <${AvatarFrame} size="sm" name=${name} src=${avatar || undefined} self=${self} class="cr-card__av" />
      <span class="cr-card__name">${name}</span>
      <small class="cr-card__doc">${sub}</small>
    </div>
  </article>`;
}

/** tags: the picked tags (ui/crisisTags.js) · glyph(tag) → its symbol · best: the record before this run. */
export function CrisisResult({ test = false, statsId, tags, total, best, seconds, glyph, victory = true, mode = 'solo', lineup = [], seed = null, onShare = null, onRetry, onDone }) {
  const [n, setN] = useState(0);
  // 0 the cut · 1 settlement mounted under the cut, smear starting · 2 cut gone, band/emblem leaving · 3 settlement
  const [stage, setStage] = useState(0);
  const record = !test && victory && total > best;
  const pics = useMemo(() => ({ a: img(CC_UI + 'cr-flood.jpg'), b: img(CC_UI + 'sel-plate.jpg') }), []);
  useEffect(() => {
    const t0 = performance.now(); let raf = 0;
    const tick = (now) => {
      const u = Math.min(1, (now - t0 - 30) / (T_LAND - 30));
      setN(u <= 0 ? 0 : Math.floor(total * (1 - (1 - u) ** 1.6) + 1e-6));
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const id = setTimeout(() => setStage(1), T_EXIT);
    return () => { cancelAnimationFrame(raf); clearTimeout(id); };
  }, []);

  const canvas = useRef(null), under = useRef(null), stop = useRef(null);
  const [fade, setFade] = useState(false);
  useLayoutEffect(() => {
    if (stage !== 1 || stop.current) return;
    const end = () => setStage(3);
    stop.current = canvas.current && under.current && smear(canvas.current, under.current, pics.a, pics.b, () => setStage(2), end);
    if (!stop.current) {   // no WebGL: the red screen just fades over the settlement
      setFade(true);
      const id = setTimeout(end, T_SMEAR); stop.current = () => clearTimeout(id);
    }
  }, [stage]);
  useEffect(() => () => stop.current?.(), []);

  const ready = useData('chess', 'assets');
  const me = store.get().me || {};
  const account = useAccount(me.playerId);
  const squad = useMemo(() => {
    const m = data.get('assets');
    const cards = cardOperators(data.list('chess'));
    const portraits = { pool: cards.filter((c) => (c.rarity ?? 0) >= 5).sort((a, b) => (a.charId < b.charId ? -1 : 1)),
      byChar: new Map(cards.map((c) => [c.charId, c])), m, myId: me.playerId, myCard: String(loadPref(CARD_PREF, '') || '') };
    const out = [];
    const seen = new Set();
    const add = (c) => { if (c?.charId && !seen.has(c.charId) && chessPortraitUrl(m, c) && out.length < 3) { seen.add(c.charId); out.push(c); } };
    // the run's own final lineup first (m.result), then fill from the roster (no 盟约 helper stand-ins)
    for (const id of lineup) add(data.lookup('chess', id));
    const all = (data.list('chess') || []).filter((c) => c?.charId && !/辅助干员/.test(c.name || ''));
    for (let i = 0; out.length < 3 && all.length && i < all.length * 3; i++) add(all[(i * 7919 + total * 131) % all.length]);
    return { me: seatPortrait({ playerId: me.playerId ?? 'local' }, portraits),
      ops: out.map((c) => ({ name: c.name, art: chessPortraitUrl(m, c), avatar: chessAvatarUrl(m, c), rarity: c.rarity, en: c.appellation })) };
  }, [ready, me.playerId]);
  const myName = account?.name || me.name || '博士';

  const mark = html`<div class="cr-mark">
    <span class="cr-mark__emb"><img class="p1" src=${CC_UI + 'emblem-go.png'} alt="" /><img class="p2" src=${CC_UI + 'emblem-go.png'} alt="" /><img class="p3" src=${CC_UI + 'emblem-go.png'} alt="" /></span>
    <span class="cr-mark__n"><b class="num">${n}</b><img src=${CC_UI + 'star.png'} alt="" />${test ? html`<em>测试局</em>` : record ? html`<em>新纪录</em>` : null}</span>
  </div>`;

  return html`<div class=${cx('cr', `cr--s${stage}`, fade && 'cr--fade')}>
    <svg class="cr-defs" aria-hidden="true"><filter id="cr-mb" x="-30%" y="0" width="160%" height="100%"><feGaussianBlur stdDeviation="16 0" /></filter></svg>
    ${stage >= 1 ? html`<div class="cr-res">
      <div class="cc-bleed" style=${{ backgroundImage: `url(${CC_UI}sel-plate.jpg)` }}></div>
      <div class="cc-stage" ref=${under}><img class="cc-plate cr-res__plate" src=${CC_UI + 'sel-plate.jpg'} alt="" /></div>
      ${stage < 3 ? html`<canvas class="cr-smear" ref=${canvas}></canvas>` : null}
      <div class="cc-stage cr-ui">
        <i class="cr-glitch"></i>
        <div class="cc-crumb">// 行动结束</div>
        <div class="cr-head"><i class="cr-head__flare"></i><span class="cr-head__mark">CCO</span><b>${victory ? '行动成功' : '行动失败'}</b><span class="cr-head__lv">${['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'].map((r) => html`<i>${r}</i>`)}</span></div>
        <div class="cr-sum">
          <div class="cr-sum__red"><span>指标总计</span>${test ? html`<em>测试局</em>` : record ? html`<em>新纪录</em>` : null}<img src=${CC_UI + 'emblem-go.png'} alt="" /><b class="num">${total}</b></div>
          <div class="cr-sum__time"><span>行动时长</span>${seed ? html`<span class="cr-seed">开局种子<b class="num">${seedCode(seed)}</b></span>` : null}<b class="num">${mmss(seconds)}</b></div>
        </div>
        <div class=${cx('cr-tags', tags.length > 28 && 'is-dense')}>${tags.map((t, i) => html`<span class="cr-tag" key=${t.id} style=${{ '--i': i }}>${glyph(t)}</span>`)}</div>
        <div class="cr-note"><span><i>i</i>圣所已予以您新的评鉴</span><b class="num">${total}<img src=${CC_UI + 'star.png'} alt="" /></b></div>
        <div class=${cx('cr-squad', mode === 'solo' && 'cr-squad--solo')}>
          <${SquadCard} i=${0} art=${squad.me} label="P1" pill="创建者" check=${victory} state=${victory ? '行动成功' : '行动失败'}
            avatar=${account?.avatar} name=${myName} sub=${`DOCTOR #${doctorNo(me.playerId)}`} self=${true} ok=${victory} />
          ${(mode === 'quad' ? squad.ops : []).map((op, i) => html`<${SquadCard} key=${i} i=${i + 1} art=${op.art} label=${op.rarity ? `${op.rarity}★` : ''}
            state=${html`<small>LV</small>90`} avatar=${op.avatar} name=${op.name} sub=${String(op.en || 'OPERATOR').toUpperCase()} ok=${victory} />`)}
        </div>
        <div class="cr-btns">
          ${onShare ? html`<button type="button" class="cr-share" onClick=${onShare} title="复制作业码：本局指标、开局种子与 BAN 地图">复制作业码</button>` : null}
          <button type="button" class="cr-retry" onClick=${onRetry}><i></i>重新挑战</button>
          <button type="button" class="cr-done" onClick=${onDone}><i></i>完成</button>
        </div>
      </div>
    </div>` : null}
    ${statsId ? html`<${DemoDownload} statsId=${statsId} />` : null}
    ${stage < 2 ? html`<div class="cr-cut"><i class="cr-veil"></i><div class="cc-stage">
      <i class="cr-pre cr-pre--a"></i><i class="cr-pre cr-pre--b"></i>
      <div class="cr-block"></div>
      <div class="cr-flood"><img src=${CC_UI + 'cr-flood.jpg'} alt="" /></div>
      <i class="cr-flood-edge"></i>
      <div class="cr-arrow"><i></i></div>
    </div></div>` : null}
    ${stage < 3 ? html`<div class="cr-top"><div class="cc-stage">
      <div class="cr-band">
        <i class="cr-band__fill"></i>
        <div class="cr-band__left"><img class="cr-band__tear" src=${CC_UI + 'cr-tear.png'} alt="" />
          <span class="cr-band__label">指标总计<small>CONTINGENCY<br />TOTAL · CCO</small></span></div>
        <i class="cr-band__solid"></i>
      </div>
      ${mark}
    </div></div>` : null}
  </div>`;
}
