// Generated from the updated official client's autoChessData skill-trigger and range tables.
// Temporary lookup for already-hosted V3 data built before skillTriggerTypes arrays were supported.
import { modernSkillRules, officialTriggerRow, V3_TANK_TRIGGER_OVERRIDES } from '../../shared/modernSkillTrigger.js';

const ROWS = [
  {"profession":"TANK","skillIndex":0,"skillTriggerTypes":["ON_TAKE_DAMAGE","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"bearer","skillIndex":0,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","subProfessionId":"tactician","skillIndex":0,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","subProfessionId":"bard","skillIndex":0,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","subProfessionId":"librator","skillIndex":0,"skillTriggerTypes":["SKILL_RANGE_ENEMY","COMBAT_OR_ATTACK"]},
  {"profession":"NONE","subProfessionId":"phalanx","skillIndex":0,"skillTriggerTypes":["SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_291_aglina","skillIndex":1,"skillTriggerTypes":["SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_291_aglina","skillIndex":2,"skillTriggerTypes":["SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_249_mlyss","skillIndex":-1,"skillTriggerTypes":["MLYSS_S"]},
  {"profession":"NONE","charId":"char_4141_marcil","skillIndex":1,"skillTriggerTypes":["MARCIL_S2"]},
  {"profession":"NONE","charId":"char_377_gdglow","skillIndex":2,"skillTriggerTypes":["GLOBAL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1038_whitw2","skillIndex":2,"skillTriggerTypes":["GLOBAL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1016_agoat2","skillIndex":2,"skillTriggerTypes":["GLOBAL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1035_wisdel","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4145_ulpia","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1019_siege2","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_2026_yu","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_430_fartth","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_4037_demetr","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_4064_mlynar","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1043_leizi2","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1046_sbell2","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_4080_lin","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1051_headb2","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_2025_shu","skillIndex":2,"skillTriggerTypes":["SKILL_RANGE_ALLY","ON_TAKE_DAMAGE"]},
  {"profession":"SNIPER","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"MEDIC","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ALLY","SKILL_RANGE_ALLY"]},
  {"profession":"NONE","subProfessionId":"incantationmedic","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"CASTER","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"mystic","skillIndex":0,"skillTriggerTypes":["SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"alchemist","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"traper","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"geek","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"summoner","skillIndex":0,"skillTriggerTypes":["ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","subProfessionId":"supportiveranger","skillIndex":0,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4247_oxi","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4235_thumpy","skillIndex":2,"skillTriggerTypes":["CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1052_kalts2","skillIndex":1,"skillTriggerTypes":["SKILL_RANGE_ENEMY","SKILL_RANGE_ALLY"]},
  {"profession":"NONE","charId":"char_4229_aphris","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4217_makoto","skillIndex":2,"skillTriggerTypes":["INVALID_IN_SKILL","ATTACK_RANGE_ENEMY","SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_350_surtr","skillIndex":1,"skillTriggerTypes":["ON_TAKE_DAMAGE","CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_350_surtr","skillIndex":2,"skillTriggerTypes":["ON_TAKE_DAMAGE","CUSTOM_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_4009_irene","skillIndex":1,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4009_irene","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4116_blkkgt","skillIndex":1,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_4116_blkkgt","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_1050_chen3","skillIndex":1,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_010_chen","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_472_pasngr","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
  {"profession":"NONE","charId":"char_1039_thorn2","skillIndex":2,"skillTriggerTypes":["SKILL_RANGE_ENEMY"]},
  {"profession":"NONE","charId":"char_1032_excu2","skillIndex":2,"skillTriggerTypes":["ALWAYS"]},
];

const CUSTOM_GRIDS = {
  "skchr_ulpia_3": [[0,0],[0,1],[0,2],[0,3],[0,4],[0,5],[0,6]],
  "skchr_siege2_3": [[1,-1],[1,0],[1,1],[0,-1],[0,0],[0,1],[-1,-1],[-1,0],[-1,1]],
  "skchr_yu_3": [[2,0],[2,1],[2,2],[1,0],[1,1],[1,2],[1,3],[0,0],[0,1],[0,2],[0,3],[-1,0],[-1,1],[-1,2],[-1,3],[-2,0],[-2,1],[-2,2]],
  "skchr_fartth_3": [[0,0],[0,1],[0,2],[0,3],[0,4],[0,5],[0,6]],
  "skchr_demetr_3": [[2,-1],[2,0],[2,1],[1,-2],[1,-1],[1,0],[1,1],[1,2],[0,-2],[0,-1],[0,0],[0,1],[0,2],[-1,-2],[-1,-1],[-1,0],[-1,1],[-1,2],[-2,-1],[-2,0],[-2,1]],
  "skchr_mlynar_3": [[2,0],[2,1],[1,0],[1,1],[1,2],[0,0],[0,1],[0,2],[0,3],[-1,0],[-1,1],[-1,2],[-2,0],[-2,1]],
  "skchr_leizi2_3": [[2,0],[1,0],[1,1],[0,0],[0,1],[0,2],[-1,0],[-1,1],[-2,0]],
  "skchr_sbell2_3": [[2,-1],[2,0],[2,1],[1,-2],[1,-1],[1,0],[1,1],[1,2],[0,-2],[0,-1],[0,0],[0,1],[0,2],[-1,-2],[-1,-1],[-1,0],[-1,1],[-1,2],[-2,-1],[-2,0],[-2,1]],
  "skchr_lin_3": [[2,-1],[2,0],[2,1],[1,-2],[1,-1],[1,0],[1,1],[1,2],[0,-2],[0,-1],[0,0],[0,1],[0,2],[-1,-2],[-1,-1],[-1,0],[-1,1],[-1,2],[-2,-1],[-2,0],[-2,1]],
  "skchr_headb2_3": [[1,1],[0,0],[0,1],[0,2],[-1,1]],
  "skchr_thumpy_3": [[0,0],[0,1],[0,2],[0,3],[0,4]],
  "skchr_surtr_3": [[0,0],[0,1],[0,2],[0,3]],
  "skchr_surtr_2": [[0,0],[0,1],[0,2]],
};

/** The official V3 rules for one operator and selected skill. Call only for that season. */
export function officialSeasonThreeTriggers(def, unit) {
  const skill = def?.skill;
  if (!skill || unit?.kind !== 'op' || !def.charId) return null;
  const row = officialTriggerRow(ROWS, def.charId, skill.index, skill.skillType, {
    sub: def.subProf,
    profession: def.profession,
  });
  if (!row) return null;
  const tankOverride = (def.diyFor || def.standInFor) && def.profession === 'TANK'
    ? 'DEFAULT' : V3_TANK_TRIGGER_OVERRIDES[def.charId]?.[skill.id];
  const rules = modernSkillRules(row.skillTriggerTypes, skill, {
    baseGrid: def.rangeGrid,
    customGrid: CUSTOM_GRIDS[skill.id],
    tankOverride,
  });
  return rules.length ? rules : null;
}
