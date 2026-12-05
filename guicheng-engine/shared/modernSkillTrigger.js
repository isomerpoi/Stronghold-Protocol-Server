import { extendedGrid } from './loadoutRecord.js';

// The client used a singular strategy through V2. In V3 this list provides
// alternative cast conditions. INVALID_IN_SKILL is a guard, not a trigger.
export function officialTriggerRow(rows, charId, index, skillType, { sub, profession }) {
  const exact = rows.find(row => row.charId === charId && row.skillIndex === index);
  const wholeOperator = rows.find(row => row.charId === charId && row.skillIndex === -1);
  if (exact || wholeOperator) return exact || wholeOperator;
  if (skillType !== 'MANUAL') return null;
  return rows.find(row => !row.charId && row.subProfessionId && row.subProfessionId === sub)
    ?? rows.find(row => !row.charId && !row.subProfessionId && row.profession === profession)
    ?? null;
}

const ATTACK_RANGE_CHANGE = /攻击(?:范围|距离)(?:与溅射范围)?(?:扩大|增大|改变|改为|缩小|缩短|加长|增加|\+|(?:向前|往前)?延伸|延长|朝[^，。；]{1,8}扩大)/;

/** The larger running attack range of a skill, when it fully contains the base range. */
export function modernActiveRange(skill, baseGrid) {
  const description = skill.description ?? skill.desc ?? '';
  if (!baseGrid?.length || !ATTACK_RANGE_CHANGE.test(description) || /被动效果：攻击范围扩大/.test(description)) return null;
  const extension = Math.round(Number(skill.bb?.ability_range_forward_extend) || 0);
  const expanded = skill.rangeGrid?.length ? skill.rangeGrid : extension > 0 ? extendedGrid(baseGrid, extension) : null;
  if (!expanded?.length) return null;
  const base = new Set(baseGrid.map(pair => pair.join(',')));
  const next = new Set(expanded.map(pair => pair.join(',')));
  return next.size > base.size && [...base].every(key => next.has(key)) ? expanded : null;
}

/**
 * Resolve the V3 array into simulation rules. Fallback skill range is the
 * initial attack range when the skill record has no separate range.
 */
export function modernSkillRules(types, skill, { baseGrid, customGrid, tankOverride } = {}) {
  if (!types?.length) return [];
  const skillGrid = skill.rangeGrid?.length ? skill.rangeGrid : baseGrid;
  const activeGrid = modernActiveRange(skill, baseGrid);
  const attack = activeGrid ? { rule: 'ACTIVE_RANGE', customRangeGrid: activeGrid } : { rule: 'SEARCH' };
  const range = activeGrid ? attack : { rule: 'SKILL_RANGE', customRangeGrid: skillGrid };
  const rules = [];
  for (const type of types) {
    switch (type) {
      case 'ALWAYS': rules.push({ rule: 'SP_FULL' }); break;
      case 'ON_TAKE_DAMAGE':
        rules.push(tankOverride === 'DEFAULT' ? (activeGrid ? attack : { rule: 'DEFAULT' })
          : tankOverride === 'SKILL_RANGE' ? range : { rule: 'TAKE_DAMAGE' });
        break;
      case 'ATTACK_RANGE_ENEMY': rules.push(attack); break;
      case 'SKILL_RANGE_ENEMY': rules.push(range); break;
      case 'CUSTOM_RANGE_ENEMY': rules.push({ rule: 'CUSTOM_RANGE', customRangeGrid: customGrid }); break;
      case 'ATTACK_RANGE_ALLY': rules.push({ rule: 'SKILL_RANGE', customRangeGrid: baseGrid, allies: true }); break;
      case 'SKILL_RANGE_ALLY': rules.push({ rule: 'SKILL_RANGE', customRangeGrid: skillGrid, allies: true }); break;
      case 'CUSTOM_RANGE_ALLY': rules.push({ rule: 'SKILL_RANGE', customRangeGrid: customGrid, allies: true }); break;
      case 'GLOBAL_RANGE_ENEMY': rules.push({ rule: 'GDGLOW_SKILL_2' }); break;
      case 'COMBAT_OR_ATTACK':
      case 'MLYSS_S':
      case 'MARCIL_S2':
        rules.push({ rule: 'DEFAULT' });
        break;
    }
  }
  const distinct = new Map();
  for (const rule of rules) distinct.set(JSON.stringify(rule), rule);
  return [...distinct.values()];
}

/** Existing owner decisions that override a take-damage condition. */
export const V3_TANK_TRIGGER_OVERRIDES = Object.freeze({
  char_4137_udflow: { skchr_udflow_2: 'DEFAULT' },
  char_107_liskam: { skchr_liskam_2: 'DEFAULT' },
  char_431_ashlok: { 'skcom_atk_up[3]': 'DEFAULT', skchr_ashlok_2: 'DEFAULT' },
  char_4039_horn: { skchr_horn_2: 'DEFAULT', skchr_horn_3: 'DEFAULT' },
  char_2026_yu: { skchr_yu_2: 'SKILL_RANGE' },
});
