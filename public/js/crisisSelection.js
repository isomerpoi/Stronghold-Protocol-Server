// Share selections only. Scores and completed runs are never imported from a code.
// 重燃作战 S1: a code may also carry the run's 开局种子 and BAN 地图 (作业码). They ride in the same SPCC1 body as
// optional fields, so a page that predates them still imports the 指标 of such a code. `rules` names the season's table
// (shared/crisis.js CRISIS_RULES): a code of another season's table is refused; one without (孤垒行动's) reads with ours.
import { checkCrisis, CRISIS_RULES } from '/client-shared/crisis.js';
import { isSeed } from '/js/crisisSeed.js';

// 弧光作战 (season 'arc', rules arc1 — shared/crisisArc.js) rides in the same code with its own rules; its codes carry no
// map bans (the map is fixed) and their seed is the enemy order's.
const ARC_RULES = 'arc1';
export function selection(mode, tags, season = null) {
  const arc = season === 'arc';
  const checked = checkCrisis({ ...(arc ? { season: 'arc' } : {}), mode, tags });
  if (!checked) throw Error('指标组合无效：请检查模式、指标等级或冲突项');
  return { mode: checked.mode, tags: tags.slice(), total: checked.total, ...(arc ? { season: 'arc' } : {}) };
}
const checksum = (s) => {
  let n = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 0x01000193);
  return (n >>> 0).toString(16).padStart(8, '0');
};
/** Map ids of a code (shape only — the page checks them against its map list). */
export const cleanBans = (v) => [...new Set(Array.isArray(v) ? v.filter((id) => typeof id === 'string' && id.length <= 100) : [])].slice(0, 20).sort();
export function exportSelection(mode, tags, { seed = null, bans = [], season = null } = {}) {
  const c = selection(mode, tags, season);
  if (!c.tags.length) throw Error('请先选择需要分享的指标');
  const arc = c.season === 'arc';
  const extra = { ...(isSeed(seed) ? { seed } : {}), ...(!arc && cleanBans(bans).length ? { bans: cleanBans(bans) } : {}) };
  const body = btoa(JSON.stringify({ v: 1, base: 'HARD', rules: arc ? ARC_RULES : CRISIS_RULES, mode: c.mode, tags: c.tags, ...extra }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `SPCC1.${body}.${checksum(body)}`;
}
export function importSelection(value) {
  if (typeof value !== 'string' || value.length > 2048) throw Error('分享码过长或格式不正确');
  const code = value.replace(/\s/g, ''), m = /^SPCC1\.([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/.exec(code);
  if (!m || checksum(m[1]) !== m[2]) throw Error('分享码不完整或已损坏，请重新复制');
  let d;
  try { d = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))); }
  catch { throw Error('分享码内容无法读取'); }
  if (d?.v !== 1 || d.base !== 'HARD') throw Error('不支持此版本的分享码');
  if (d.rules !== undefined && d.rules !== CRISIS_RULES && d.rules !== ARC_RULES) throw Error('这是其他赛季的分享码，词条规则不同，无法导入');
  const arc = d.rules === ARC_RULES;
  const c = selection(d.mode, d.tags, arc ? 'arc' : null);
  if (!c.tags.length) throw Error('分享码没有选择任何指标');
  // only what the code holds: a plain 指标 code leaves the page's seed and map bans alone
  return { ...c, ...(isSeed(d.seed) ? { seed: d.seed } : {}), ...(!arc && Array.isArray(d.bans) ? { bans: cleanBans(d.bans) } : {}) };
}
