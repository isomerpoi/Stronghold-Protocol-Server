// js/demo/player.js — replay a .spdemo file through the normal render path.
// The recording holds the same frames the server sent, so playback is: force the app into the game
// screen, then inject the frames on their original timeline through net.inject().

import { net } from '/js/net.js';
import { store, emptyMatch } from '/js/store.js';
import { readDemoFile, cleanDemo, setReplaying } from '/js/demo/recorder.js';
import { contentFor } from '/js/content.js';
import { DEFAULT_VERSION, matchFrameVersion } from '/js/versions.js';
import { isContentHash } from '/client-shared/plugins/identity.js';

const SPEEDS = [1, 2, 4, 0.5];
const SEEK_BATCH = 1500;   // frames fast-forwarded per task while seeking (the page stays responsive)
let st = null;   // { rec, version, cs, idx, playing, speed, timer, seeking }
let ui = null;
let seekGen = 0;

const now = () => Date.now();

function bar() {
  if (ui) return ui;
  const wrap = document.createElement('div');
  wrap.style.cssText = [
    'position:fixed', 'left:50%', 'transform:translateX(-50%)', 'bottom:14px', 'z-index:2147483000',
    'display:flex', 'align-items:center', 'gap:8px', 'padding:6px 10px', 'border-radius:10px',
    'background:#0c201ceb', 'border:1px solid #45bd9977', 'color:#9fe8d2',
    'font:12px/1.2 system-ui,sans-serif', 'backdrop-filter:blur(6px)',
  ].join(';');

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.textContent = '⏸';
  playBtn.style.cssText = 'background:none;border:1px solid #45bd9966;color:#9fe8d2;border-radius:6px;padding:3px 8px;cursor:pointer;font:12px system-ui';

  const seek = document.createElement('input');
  seek.type = 'range';
  seek.min = '0'; seek.max = '1000'; seek.value = '0';
  seek.style.cssText = 'width:min(220px,38vw);accent-color:#45bd99';

  const time = document.createElement('span');
  time.textContent = '00:00 / 00:00';

  const speedBtn = document.createElement('button');
  speedBtn.type = 'button';
  speedBtn.textContent = '1×';
  speedBtn.style.cssText = playBtn.style.cssText;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '✕';
  closeBtn.title = '退出回放';
  closeBtn.style.cssText = playBtn.style.cssText;

  wrap.append(playBtn, seek, time, speedBtn, closeBtn);
  document.body.appendChild(wrap);
  ui = { wrap, playBtn, seek, time, speedBtn };

  playBtn.addEventListener('click', () => { if (!st || st.seeking) return; st.playing = !st.playing; paint(); if (st.playing) tick(); });
  speedBtn.addEventListener('click', () => {
    if (!st) return;
    st.speed = SPEEDS[(SPEEDS.indexOf(st.speed) + 1) % SPEEDS.length];
    paint();
  });
  closeBtn.addEventListener('click', () => exitReplay());
  seek.addEventListener('change', () => {
    if (!st) return;
    const target = Math.floor((Number(seek.value) / 1000) * (st.rec.frames.length - 1));
    seekTo(target);
  });
  return ui;
}

const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function paint() {
  if (!ui || !st) return;
  ui.playBtn.textContent = st.playing ? '⏸' : '▶';
  ui.speedBtn.textContent = `${st.speed}×`;
  const f = st.rec.frames[st.idx] || st.rec.frames[st.rec.frames.length - 1];
  const at = f ? f.t : 0;
  ui.time.textContent = st.seeking ? `跳转中… ${Math.round((st.idx / Math.max(1, st.seeking)) * 100)}%`
    : `${mmss(at)} / ${mmss(st.rec.durationMs || (st.rec.frames.at(-1)?.t ?? 0))}`;
  if (document.activeElement !== ui.seek) {
    ui.seek.value = String(Math.round((st.idx / Math.max(1, st.rec.frames.length - 1)) * 1000));
  }
}

function finishReplay() {
  st.playing = false;
  store.set({ replayVersion: null, replayCs: null });
  paint();
}

function step() {
  if (!st || !st.playing) return;
  const f = st.rec.frames[st.idx];
  if (!f) { finishReplay(); return; }
  try { net.inject(f.type, f.data); } catch (err) { console.warn('[demo] frame failed', f.type, err); }
  st.idx++;
  const nf = st.rec.frames[st.idx];
  if (!nf) { finishReplay(); return; }
  paint();
  const wait = Math.max(0, (nf.t - f.t) / st.speed);
  st.timer = setTimeout(step, Math.min(wait, 500));
}

function tick() {
  if (st?.timer) clearTimeout(st.timer);
  step();
}

function seekTo(index) {
  if (!st) return;
  if (st.timer) clearTimeout(st.timer);
  // Simplest correct seek: rebuild from the beginning without the delays, so the screen state is
  // exactly what the frames say at that point — in batches, so a late seek in a long match does not
  // freeze the page; a newer seek cancels this one.
  const target = Math.max(0, Math.min(index, st.rec.frames.length - 1));
  const gen = ++seekGen;
  const cur = st;
  if (store.get().replayVersion == null) store.set({ replayVersion: cur.version, replayCs: cur.cs });
  cur.idx = 0;
  cur.playing = false;
  cur.seeking = Math.max(1, target);
  const run = () => {
    if (st !== cur || gen !== seekGen) return;
    const end = Math.min(target, cur.idx + SEEK_BATCH);
    for (; cur.idx < end; cur.idx++) {
      const f = cur.rec.frames[cur.idx];
      try { net.inject(f.type, f.data); } catch {}
    }
    if (cur.idx < target) { paint(); cur.timer = setTimeout(run, 0); return; }
    cur.seeking = 0;
    cur.playing = true;
    paint();
    tick();
  };
  paint();
  run();
}

export async function openDemoFile(file) {
  const rec = await readDemoFile(file);
  startReplay(rec);
}

export function startReplay(raw) {
  // only the match frames the recorder keeps: a file's `welcome` (older recordings) would sign this browser in with
  // the recorder's token, and any other type is nothing a replay needs
  const rec = cleanDemo(raw);
  if (!rec || !Array.isArray(rec.frames) || !rec.frames.length) {
    alert('这个回放文件里没有内容');
    return false;
  }
  const version = matchFrameVersion({
    public: rec.frames.find(f => f.type === 'm.public' && f.data?.version)?.data,
    result: rec.frames.find(f => f.type === 'm.result')?.data,
  });
  const cs = version === DEFAULT_VERSION ? null :
    rec.frames.find(f => f.type === 'b.start' && isContentHash(f.data?.spec?.cs))?.data.spec.cs ?? null;

  clearTimeout(st?.timer);
  if (ui) { ui.wrap.remove(); ui = null; }
  const cur = st = { rec, version, cs, idx: 0, playing: true, speed: 1, timer: null, seeking: 0 };
  setReplaying(true);
  // Put the app on the game screen: the recorded m.public carries a real phase, so the router picks
  // 'game' as soon as the first frame lands. The viewer keeps their own token; only the point of view changes.
  const s = store.get();
  store.set({
    session: { ...s.session, entered: true, preloadRequired: false, preloadReady: true },
    me: { ...s.me, playerId: rec.me?.playerId ?? s.me.playerId, name: rec.me?.name || s.me.name },
    room: null,
    match: emptyMatch(),
    replaying: true, replayVersion: version, replayCs: cs,
  });
  const play = () => { bar(); paint(); step(); };
  if (!cs) play();
  else void contentFor(cs).then((set) => {
    if (st !== cur) return;
    if (set?.version === version) play();
    else { alert('录像版本内容加载失败'); exitReplay(); }
  });
  return true;
}

export function exitReplay() {
  if (st) {
    clearTimeout(st.timer);
    st = null;
    seekGen++;
    if (ui) { ui.wrap.remove(); ui = null; }
    store.set({ replaying: false, replayVersion: null, replayCs: null });
    setReplaying(false);
  }
  location.reload();
}

/** Drop a .spdemo anywhere on the page to play it. */
export function installDemoPlayer() {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  window.addEventListener('dragover', stop);
  window.addEventListener('dragenter', stop);
  window.addEventListener('drop', async (e) => {
    stop(e);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (!/\.spdemo$/i.test(file.name)) { alert('请拖入 .spdemo 回放文件'); return; }
    await openDemoFile(file);
  });
  globalThis.__SPPLAY = { open: openDemoFile, start: startReplay, exit: exitReplay };
}
