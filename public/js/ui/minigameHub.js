// In-Lobby Minigame Hub & Embedded「残局实验室」Plaza Overlay
// Zero window.open / zero separate webpage for Puzzle Lab: enters native /v024/ GameScreen directly!

import {
  enterPuzzleSession,
  loadPuzzleCatalog,
  getActiveLobbyVersion,
  pzGet,
  pzPost,
  encodePuzzleCode,
  decodePuzzleCode,
} from '/js/ui/puzzleInGame.js?v=20261205r';
import { toast } from '/js/ui/toasts.js';
import { versionLabel } from '/js/versions.js';

const CAT_NAMES = {
  layout: '布阵博弈',
  economy: '资金D牌',
  forge: '装备锻造',
  boss: '高压攻坚',
};

let styleDone = false;
function ensureStyle() {
  if (styleDone) return;
  styleDone = true;
  const st = document.createElement('style');
  st.textContent = `
.sp-mghub-ov {
  position: fixed; inset: 0; z-index: 9999; background: rgba(4, 10, 9, 0.78);
  display: flex; align-items: center; justify-content: center; padding: 14px;
  font-family: 'ArkCN', 'HarmonyOS Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
  backdrop-filter: blur(5px); animation: sp-mghub-fade .15s ease-out;
}
@keyframes sp-mghub-fade { from { opacity: 0; } to { opacity: 1; } }
.sp-mghub-ov * { box-sizing: border-box; }
.sp-mghub-box {
  width: min(650px, 94vw); max-height: 90dvh; overflow-y: auto;
  background: linear-gradient(160deg, #111e1b, #0a1210);
  border: 1px solid rgba(46, 230, 189, 0.42); border-radius: 10px;
  box-shadow: 0 22px 64px rgba(0, 0, 0, 0.82); padding: 18px 20px; color: #eaf2ef;
}
.sp-mghub-box--wide {
  width: min(980px, 96vw); height: min(640px, 90dvh);
  display: flex; flex-direction: column; overflow: hidden; padding: 16px 18px;
}
.sp-mghub-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding-bottom: 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 12px;
}
.sp-mghub-title { display: flex; align-items: center; gap: 8px; font-size: 18px; font-weight: 800; }
.sp-mghub-sub { font-size: 11px; color: #8fa6a0; letter-spacing: .06em; }
.sp-mghub-close {
  width: 30px; height: 30px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18);
  background: rgba(255,255,255,.06); color: #dce8e4; font-size: 15px; cursor: pointer;
}
.sp-mghub-close:hover { border-color: #2ee6bd; color: #fff; }
.sp-mghub-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 12px; }
.sp-mghub-card {
  display: flex; flex-direction: column; gap: 10px; padding: 15px; border-radius: 8px;
  background: rgba(22, 36, 33, 0.86); border: 1px solid rgba(110, 168, 154, 0.28);
  text-decoration: none; color: inherit; cursor: pointer; text-align: left;
  transition: border-color .15s, transform .12s, background .15s;
}
.sp-mghub-card:hover { border-color: #2ee6bd; background: rgba(28, 48, 44, 0.95); transform: translateY(-2px); }
.sp-mghub-card--featured { border-color: rgba(242, 178, 73, 0.55); }
.sp-mghub-card--featured:hover { border-color: #f2b249; }
.sp-mghub-tagrow { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.sp-mghub-badge {
  padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 800;
  background: rgba(46, 230, 189, 0.16); color: #2ee6bd;
}
.sp-mghub-badge--new { background: rgba(242, 178, 73, 0.22); color: #f6c163; }
.sp-mghub-name { font-size: 17px; font-weight: 800; color: #fff; }
.sp-mghub-desc { font-size: 12.5px; color: #b5c8c2; line-height: 1.5; flex: 1; margin: 0; }
.sp-mghub-go {
  display: inline-flex; align-items: center; justify-content: center; height: 34px; border-radius: 5px;
  font-size: 13px; font-weight: 800; background: linear-gradient(135deg, #2ee6bd, #1cb894); color: #052019;
}
.sp-mghub-card--featured .sp-mghub-go { background: linear-gradient(135deg, #f5bd58, #da8b26); color: #1f1202; }

/* Embedded Plaza */
.sp-pzplaza-btn {
  display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px;
  border-radius: 6px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.07);
  color: #eaf3ef; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap;
}
.sp-pzplaza-btn:hover:not(:disabled) { border-color: #2ee6bd; background: rgba(46,230,189,.15); }
.sp-pzplaza-btn:disabled { opacity: .45; cursor: wait; }
.sp-pzplaza-btn--pri { background: linear-gradient(135deg, #2ee6bd, #1cb894); color: #052019; border-color: transparent; }
.sp-pzplaza-btn--pri:hover:not(:disabled) { filter: brightness(1.08); background: linear-gradient(135deg, #2ee6bd, #1cb894); }
.sp-pzplaza-btn--gold { background: linear-gradient(135deg, #f5bd58, #da8b26); color: #1f1202; border-color: transparent; }
.sp-pzplaza-btn--gold:hover:not(:disabled) { filter: brightness(1.08); background: linear-gradient(135deg, #f5bd58, #da8b26); }
.sp-pzplaza-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.sp-pzplaza-tab {
  height: 28px; padding: 0 11px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14);
  background: rgba(255,255,255,.05); color: #a7beb8; font-size: 12px; font-weight: 700; cursor: pointer;
}
.sp-pzplaza-tab.is-active { background: rgba(46,230,189,.2); border-color: #2ee6bd; color: #2ee6bd; }
.sp-pzplaza-list {
  flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(275px, 1fr));
  gap: 10px; align-content: start; padding-right: 4px;
}
.sp-pzcard {
  display: flex; flex-direction: column; gap: 8px; padding: 13px 14px; border-radius: 8px;
  background: rgba(20, 34, 31, 0.88); border: 1px solid rgba(110, 168, 154, 0.25);
}
.sp-pzcard:hover { border-color: rgba(46, 230, 189, 0.6); }
`;
  document.head.appendChild(st);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function openMinigameHub(initialView = 'hub') {
  ensureStyle();
  document.querySelector('.sp-mghub-ov')?.remove();

  const ov = document.createElement('div');
  ov.className = 'sp-mghub-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');

  let view = initialView; // 'hub' | 'plaza' | 'import'
  let tab = 'all';
  let loading = false;
  let entering = false;
  let starters = [];
  let community = [];
  let viewer = null;
  let importCode = '';
  const curVer = getActiveLobbyVersion();
  const verName = versionLabel(curVer) || curVer;

  const close = () => {
    window.removeEventListener('keydown', onKey);
    ov.remove();
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onKey);
  ov.addEventListener('click', e => { if (e.target === ov) close(); });

  async function loadPlazaData() {
    loading = true;
    paint();
    try {
      const [cat, lst, me] = await Promise.all([
        loadPuzzleCatalog(curVer),
        pzGet(`list?version=${encodeURIComponent(curVer)}`).catch(() => ({ puzzles: [] })),
        pzGet('me').catch(() => ({ viewer: null })),
      ]);
      starters = cat.starterPuzzles || [];
      community = Array.isArray(lst?.puzzles) ? lst.puzzles : [];
      viewer = me?.viewer || null;
    } catch (e) {
      toast(String(e?.message || e), 'error');
    } finally {
      loading = false;
      paint();
    }
  }

  async function launchInGame(mode, record = null) {
    if (entering) return;
    entering = true;
    paint();
    const ok = await enterPuzzleSession({
      mode,
      record,
      onReturnToPlaza: () => openMinigameHub('plaza'),
    });
    entering = false;
    if (ok) close();
    else paint();
  }

  function paint() {
    const ts = Date.now().toString(36);
    if (view === 'hub') {
      ov.innerHTML = `
        <div class="sp-mghub-box">
          <div class="sp-mghub-head">
            <div>
              <div class="sp-mghub-title">🎮 娱乐小游戏</div>
              <div class="sp-mghub-sub">RHODES ISLAND // ARCADE & IN-GAME PUZZLE LAB</div>
            </div>
            <button type="button" class="sp-mghub-close" data-close="1" aria-label="关闭">✕</button>
          </div>
          <div class="sp-mghub-grid">
            <button type="button" class="sp-mghub-card sp-mghub-card--featured" data-open-plaza="1">
              <div class="sp-mghub-tagrow">
                <span class="sp-mghub-badge sp-mghub-badge--new">原版局内直玩 · 玩家投稿</span>
                <span style="font-size:11px;color:#93a8a2">PUZZLE LAB</span>
              </div>
              <div class="sp-mghub-name">🧩 残局实验室</div>
              <p class="sp-mghub-desc">无需跳转网页！直接进入原版 3D 对局，利用单回合定额资金与固定牌序排兵破阵；支持在真棋盘上摆子出题、通关验题一键投稿！</p>
              <span class="sp-mghub-go">进入残局实验室 →</span>
            </button>
            <a class="sp-mghub-card" href="/minigames/wisadel-bowling/index.html?launch=${ts}" target="_blank" rel="noopener">
              <div class="sp-mghub-tagrow">
                <span class="sp-mghub-badge">经典休闲</span>
                <span style="font-size:11px;color:#93a8a2">BOWLING</span>
              </div>
              <div class="sp-mghub-name">🎳 维什戴尔保龄球</div>
              <p class="sp-mghub-desc">选择传送带上的爆炸弹球投入五路战场，轰飞源石虫群冲击最高连击分数！</p>
              <span class="sp-mghub-go">开始保龄球 →</span>
            </a>
          </div>
        </div>
      `;
      ov.querySelector('[data-close]')?.addEventListener('click', close);
      ov.querySelector('[data-open-plaza]')?.addEventListener('click', () => {
        view = 'plaza';
        void loadPlazaData();
      });
      ov.querySelector('a.sp-mghub-card')?.addEventListener('click', () => setTimeout(close, 120));
      return;
    }

    if (view === 'import') {
      ov.innerHTML = `
        <div class="sp-mghub-box">
          <div class="sp-mghub-head">
            <div class="sp-mghub-title">🔑 导入残局分享码 (SPZ1:...)</div>
            <button type="button" class="sp-mghub-close" data-back-plaza="1">✕</button>
          </div>
          <p style="font-size:12.5px;color:#9cb5ae;margin:0 0 8px">粘贴群友分享的 <code>SPZ1:...</code> 残局码，可直接进入原版对局挑战或进局二创改编：</p>
          <textarea id="sp-pz-imp-txt" rows="5" style="width:100%;padding:8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:#070e0c;color:#eaf3ef;font-size:12px" placeholder="SPZ1:eyJ2IjoxLC...">${esc(importCode)}</textarea>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
            <button class="sp-pzplaza-btn" data-back-plaza="1">返回列表</button>
            <button class="sp-pzplaza-btn" data-imp-edit="1">✏️ 导入并进局改编</button>
            <button class="sp-pzplaza-btn sp-pzplaza-btn--pri" data-imp-play="1">▶ 导入并进局挑战</button>
          </div>
        </div>
      `;
      ov.querySelectorAll('[data-back-plaza]').forEach(b => b.addEventListener('click', () => { view = 'plaza'; paint(); }));
      ov.querySelector('[data-imp-play]')?.addEventListener('click', () => {
        try {
          const rec = decodePuzzleCode(ov.querySelector('#sp-pz-imp-txt')?.value);
          void launchInGame('play', rec);
        } catch (e) { toast(String(e?.message || e), 'error'); }
      });
      ov.querySelector('[data-imp-edit]')?.addEventListener('click', () => {
        try {
          const rec = decodePuzzleCode(ov.querySelector('#sp-pz-imp-txt')?.value);
          void launchInGame('studio', rec);
        } catch (e) { toast(String(e?.message || e), 'error'); }
      });
      return;
    }

    // Plaza View
    const allList = [...starters, ...community];
    const shown = allList.filter(item => {
      if (tab === 'all') return true;
      if (tab === 'official') return !!item.official;
      if (tab === 'community') return !item.official;
      return item.category === tab;
    });

    ov.innerHTML = `
      <div class="sp-mghub-box sp-mghub-box--wide">
        <div class="sp-mghub-head">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <button class="sp-pzplaza-btn" data-back-hub="1">← 小游戏</button>
            <div>
              <div class="sp-mghub-title">
                <span>🧩 残局实验室</span>
                <span class="sp-mghub-badge">${esc(verName)}</span>
              </div>
              <div class="sp-mghub-sub">原版局内单回合破阵 · 真棋盘拖拽摆题 · 实机通关验题投稿</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <button class="sp-pzplaza-btn" data-open-import="1">🔑 残局码导入</button>
            <button class="sp-pzplaza-btn sp-pzplaza-btn--gold" ${entering ? 'disabled' : ''} data-new-studio="1">
              🛠️ ${entering ? '正在进局…' : '进局摆盘出题 / 投稿'}
            </button>
            <button type="button" class="sp-mghub-close" data-close="1" aria-label="关闭">✕</button>
          </div>
        </div>

        <div class="sp-pzplaza-tabs">
          ${[
            ['all', `全部关卡 (${allList.length})`],
            ['official', `官方示例 (${starters.length})`],
            ['community', `玩家投稿 (${community.length})`],
            ['layout', '📐 布阵博弈'],
            ['economy', '💰 资金D牌'],
            ['forge', '🔨 装备锻造'],
            ['boss', '👾 高压攻坚'],
          ].map(([k, lbl]) => `<button class="sp-pzplaza-tab ${tab === k ? 'is-active' : ''}" data-tab="${k}">${lbl}</button>`).join('')}
        </div>

        <div class="sp-pzplaza-list">
          ${loading ? `<div style="padding:30px;color:#9bb4ae">正在加载残局目录…</div>` : shown.length === 0 ? `
            <div style="grid-column:1/-1;padding:36px;text-align:center;color:#95ada7;background:rgba(255,255,255,.03);border-radius:8px">
              该分类暂无残局，点右上角 <b>「🛠️ 进局摆盘出题 / 投稿」</b> 直接在原版 3D 棋盘上创作第一道残局吧！
            </div>
          ` : shown.map((item, idx) => {
            const pz = item.puzzle || {};
            const rate = item.plays > 0 ? Math.round(((item.clears || 0) / item.plays) * 100) : 100;
            return `
              <article class="sp-pzcard">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
                  <strong style="font-size:14.5px;line-height:1.35;color:#fff">${item.pinned && !item.official ? '📌 ' : ''}${esc(item.title)}</strong>
                  <span style="color:#f6c163;font-size:12px;white-space:nowrap">${'★'.repeat(item.difficulty || 2)}</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;font-size:11px">
                  <span class="sp-mghub-badge ${item.official ? 'sp-mghub-badge--new' : ''}">${item.official ? '官方示例' : '玩家投稿'}</span>
                  <span class="sp-mghub-badge">${esc(CAT_NAMES[item.category] || '综合残局')}</span>
                  <span style="color:#9eb5af">⚡资金 ${pz.funds ?? 0} · 👥上限 ${pz.maxUnits ?? 4} · ${pz.shopLocked ? '🔒锁商店' : `🔄可刷${pz.maxRefreshes ?? 0}次`}</span>
                </div>
                <p style="margin:0;font-size:12px;color:#b8cbc5;line-height:1.45;flex:1">${esc(item.hint || '观察敌军路线与资金配比，单回合守住防线！')}</p>
                <div style="display:flex;justify-content:space-between;font-size:11px;color:#8aa29c">
                  <span>出题：${esc(item.authorName || '博士')}</span>
                  <span>挑战 ${item.plays || 0} · 通关率 ${rate}% · 👍 ${item.likes || 0}</span>
                </div>
                <div style="display:flex;gap:6px;margin-top:2px">
                  <button class="sp-pzplaza-btn sp-pzplaza-btn--pri" style="flex:1;justify-content:center" ${entering ? 'disabled' : ''} data-play-idx="${idx}">
                    ▶ 进入对局破阵
                  </button>
                  <button class="sp-pzplaza-btn" ${entering ? 'disabled' : ''} data-remix-idx="${idx}" title="在原版牌桌里打开并改编此关">✏️ 改编</button>
                  <button class="sp-pzplaza-btn" data-code-idx="${idx}" title="复制 SPZ1 残局分享码">📋 码</button>
                  ${viewer?.isOwner && !item.official ? `
                    <button class="sp-pzplaza-btn" data-pin-id="${esc(item.id)}">${item.pinned ? '取消置顶' : '📌'}</button>
                    <button class="sp-pzplaza-btn" style="color:#ff9494" data-del-id="${esc(item.id)}">删</button>
                  ` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;

    ov.querySelector('[data-close]')?.addEventListener('click', close);
    ov.querySelector('[data-back-hub]')?.addEventListener('click', () => { view = 'hub'; paint(); });
    ov.querySelector('[data-open-import]')?.addEventListener('click', () => { view = 'import'; paint(); });
    ov.querySelector('[data-new-studio]')?.addEventListener('click', () => launchInGame('studio', null));
    ov.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.getAttribute('data-tab'); paint(); }));

    ov.querySelectorAll('[data-play-idx]').forEach(b => {
      b.addEventListener('click', () => launchInGame('play', shown[Number(b.getAttribute('data-play-idx'))]));
    });
    ov.querySelectorAll('[data-remix-idx]').forEach(b => {
      b.addEventListener('click', () => {
        const src = shown[Number(b.getAttribute('data-remix-idx'))];
        launchInGame('studio', { ...src, id: null, title: `${src.title}·改` });
      });
    });
    ov.querySelectorAll('[data-code-idx]').forEach(b => {
      b.addEventListener('click', async () => {
        const src = shown[Number(b.getAttribute('data-code-idx'))];
        const code = encodePuzzleCode(src);
        try { await navigator.clipboard.writeText(code); toast('📋 残局码已复制到剪贴板！', 'success'); }
        catch { prompt('复制以下残局码分享：', code); }
      });
    });
    ov.querySelectorAll('[data-pin-id]').forEach(b => {
      b.addEventListener('click', async () => {
        await pzPost('moderate', { id: b.getAttribute('data-pin-id'), action: 'pin' });
        await loadPlazaData();
      });
    });
    ov.querySelectorAll('[data-del-id]').forEach(b => {
      b.addEventListener('click', async () => {
        const id = b.getAttribute('data-del-id');
        if (!confirm('确定删除这道玩家投稿残局吗？')) return;
        await pzPost('moderate', { id, action: 'delete' });
        await loadPlazaData();
      });
    });
  }

  paint();
  document.body.appendChild(ov);
}
