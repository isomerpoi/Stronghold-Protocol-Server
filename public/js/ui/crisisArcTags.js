// 危机合约「弧光作战」(season arc1, 2026-11-05) · the season's tags: display texts and icons. The rules — routes, risks,
// numbers — are shared/crisisArc.js's (the lobby and the match read the same table); this file only says them.
// The same interface as ui/crisisTags.js (MODES, GROUPS, ROUTES, tagIn, conflicts, needsOf, targetsOf, effectParts,
// effectText, Glyph, isMixed), so the 选择指标 page (ui/crisisPages.js, skin 'arclight') reads either season.
// Icons: the game's own crisis_v2 rune icons (arts/ui/[uc]crisisv2.ab, g_*.png — CC_ART rune/); 滞空焦点's enemy
// tags keep their g_gx_* icons in the game's order. Effects: {a|b|c} are the tiers' values, the picked one lit.
// Seed (开局种子): only the enemy order — shops, 机变, strategies and rewards are drawn anew every match.
import { html } from '/js/ui/components.js';
import { CC_ART, CC_UI } from '/js/ui/crisisShared.js';
import { ARC_ROUTES, ARC_GROUPS, ARC_KEYS, arcConflict } from '/client-shared/crisisArc.js';

export const SEASON = 'arc', RULES = 'arc1';
export const MODES = { solo: '单人', quad: '四人' };
export const GROUPS = ARC_GROUPS;
export const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ'];
const GUARD = '（与其他「敌人受到伤害降低」合计最多−50%）';
// 混合 (a gain that comes with its cost)
const MIXED = new Set(['XJ7']);
export const isMixed = (tag) => !!tag && MIXED.has(tag.route ? tag.route.id : tag.id);

/** route id → [effect text, icon (one, or one per tier)] */
const FX = {
  XA1: ['所有敌人攻击力+{20%|40%|60%}', ['enemy_atk_1', 'enemy_atk_2', 'enemy_atk_3']],
  XA2: ['所有敌人生命值+{25%|50%|80%}（领袖血池同样提高）', ['enemy_hp_1', 'enemy_hp_2', 'enemy_hp_3']],
  XA3: [`所有敌人受到的物理伤害−{20%|35%}${GUARD}`, ['enemy_physical_reduction_1', 'enemy_physical_reduction_2']],
  XA4: [`所有敌人受到的法术伤害−{20%|35%}${GUARD}`, ['enemy_magical_reduction_1', 'enemy_magical_reduction_2']],
  XA5: ['所有敌人防御力+{200|400}', 'enemy_def_1'],
  XA6: ['所有敌人重量+{1|2}：顺重力冲得更快、逆重力被拖得更慢，也更难被推拉', ['enemy_weight_1', 'enemy_weight_2']],
  XB1: ['我方单位攻击速度−{10|20}', 'gx_char_attackspeed_1'],
  XB2: ['部署在地面的我方单位最大生命值−{20%|30%}', ['char_lowland_attribute_mul_1', 'char_lowland_attribute_mul_2']],
  XB3: ['部署在高台的我方单位攻击力−{15%|25%}', ['char_highland_attribute_mul_1', 'char_highland_attribute_mul_2']],
  XC1: ['作战中部署费用自然回复−{20%|35%}：倒下的干员要等更久才能再部署', ['global_costrecovery_2', 'global_costrecovery_3']],
  XC2: ['每次再部署额外消耗{3|5}点部署费用（不足时扣光）', ['extra_cost_1', 'extra_cost_2']],
  XC3: ['我方单位再部署时间+75%', 'char_respawntime_1'],
  XC4: ['每名玩家同时在场干员最多{7|6}名', ['global_pcharnum_1', 'global_pcharnum_2']],
  XC5: [{ solo: '目标生命上限变为{12|5}', quad: '每名玩家目标生命上限变为{12|5}' }, 'global_lifepoint_1'],
  XD1: ['常规手牌区由10格减为{8|6}格', ['global_squadnum_1', 'global_squadnum_2']],
  XD2: ['第7回合起，每回合系统基础资金−{1|2|3}', 'global_nocostrecovery_1'],
  XD3: ['第4回合起，每回合主动刷新最多{8|5}次', 'magiccircuit_env_1'],
  XD4: ['所有来源获得的盟约层数变为{80%|60%}', 'global_skillrecovery_3'],
  XD5: ['每名玩家在场精锐干员最多{4|3}名', 'global_psquad_1'],
  XE1: ['每场作战开始时两个半场的重力都已向左（敌人顺重力加速），重力按钮前15秒失灵：开战时就站在按钮上的干员不算踩下', 'gx_ristar_3'],
  XE2: ['重力按钮只有阻挡数≥3的干员或重量≥3的敌人才能踩下', 'gx_ristar_2'],
  XE3: ['第20秒起，每{30|20}秒，已有重力的半场重力反向一次（朝向带来的攻速加成会变成惩罚）', 'gx_ristar_1'],
  XE4: ['敌人逆重力移动时的减速效果减半（重量3：36%→68%）', 'magiccircle_slow'],
  XE5: ['有重力的半场里，朝上或朝下部署的干员攻击速度−15', 'gx_char_attackspeed_2'],
  XF1: ['棋盘上{2|4}个固定的地面格整局不能部署（每名玩家相同）', 'melee_forbid_1'],
  XF2: ['棋盘上{2|4}个固定的高台格整局不能部署（每名玩家相同）', 'range_forbid_2'],
  XG1: ['商店里术师、特种干员的招募价格×2（晋升奖励等免费获得不受影响）', 'char_cost_casterspecial_1'],
  XG2: ['商店里狙击、近卫干员的招募价格×2（晋升奖励等免费获得不受影响）', 'char_cost_sniperguard_1'],
  XG3: ['商店里医疗、重装干员的招募价格×2（晋升奖励等免费获得不受影响）', 'char_cost_healerdefender_1'],
  XG4: ['近卫干员每次部署后10秒内，每秒流失4%最大生命', 'char_deploy_losthp'],
  XG5: ['重装干员每次部署后晕眩8秒', 'char_deploy_stun'],
  XG6: ['医疗干员每次部署后15秒内攻击速度−40', 'char_deploy_attribute_add_1'],
  XG7: ['先锋干员每次部署后10秒内攻击力−75%', 'char_deploy_bleed_1'],
  XH1: ['弧光锋卫长替换弧光锋卫出战', 'gx_cbjedi_2'],
  XH2: ['弧光锋卫、锋卫长重量+{1|2}（失衡掉血更少，顺重力更快）', 'gx_cbjedi_1'],
  XH3: ['弧光锋卫、锋卫长攻击力+100%', 'gx_cbjedi_3'],
  XH4: ['弧光锋卫、锋卫长防御力+100%，生命值+50%', 'gx_cbjedi_4'],
  XI1: ['弧光镜卫、镜卫长受到伤害后降低的防御力与法术抗性减少50%', 'gx_cbshld_1'],
  XI2: ['弧光镜卫、镜卫长受到的晕眩、冻结、沉睡时间减半，重量+2', 'gx_cbshld_2'],
  XI3: ['弧光镜卫、镜卫长攻击力+150%', 'gx_cbshld_3'],
  XI4: ['弧光镜卫、镜卫长生命值+150%', 'gx_cbshld_4'],
  XJ1: ['第8回合起，每场常规作战开始时从红门额外出发2个“交通亭”量产型（不提供奖励）', 'gx_cbterm_1'],
  XJ2: ['“交通亭”量产型的防御力与法术抗性最多降低70次（原110次）', 'gx_cbterm_2'],
  XJ3: ['“交通亭”量产型被摧毁后的自爆伤害+50%', 'gx_cbterm_3'],
  XJ4: ['“交通亭”量产型攻击力+50%', 'gx_cbterm_4'],
  XJ5: ['“交通亭”量产型生命值+200%，防御力+50%', 'gx_cbterm_5'],
  XJ6: ['“交通亭”量产型第一次被摧毁后，原地再弹出一个交通亭（生命50%，不再弹出，不提供奖励）', 'gx_cbterm_7'],
  XJ7: ['每摧毁一个“交通亭”量产型，下一休整期+1资金；但交通亭漏进蓝门扣3点目标生命（原1点）', 'frog_coin_1'],
  XK1: ['“十字路口”量产型重量+2', 'gx_cbsisy_1'],
  XK2: ['第8回合起，每场常规作战开局额外出现{1|2}个“十字路口”量产型（{一个入口|上下入口各1个}，不提供奖励）', 'gx_cbsisy_6'],
  XK3: ['“十字路口”量产型生命值+200%', 'gx_cbsisy_2'],
  XK4: ['“十字路口”量产型防御力+100%，法术抗性+40', 'gx_cbsisy_3'],
  XK5: ['“十字路口”量产型移动速度+50%', 'gx_cbsisy_5'],
  XK6: ['“十字路口”量产型攻击力+300%', 'gx_cbsisy_4'],
  XK7: ['“十字路口”量产型的四向射击不再只打第一个：同一行、同一列3格内的干员全部受到伤害', 'gx_cbsisy_7'],
  XL1: ['每场常规作战开始时，蓝门前已有2名莱茵生命高级工程科成员驻守，30秒后走进蓝门（不提供奖励）', 'gx_lyengs_1'],
  XL2: ['莱茵生命高级工程科成员攻击范围×2，攻击力+100%', 'gx_lyengs_2'],
  XL3: ['莱茵生命高级工程科成员每20秒为周围2格内的量产型机械（交通亭、十字路口、肇事者）回复10%最大生命', 'lyengs_skill1'],
  XM1: ['“肇事者”量产型获得隐匿（只有被阻挡时才能被选为目标）', 'crgst_invisible'],
  XM2: ['“肇事者”量产型法术抗性+50', 'gx_cbrush_1'],
  XM3: ['被“肇事者”量产型撞到的干员晕眩1秒', 'gx_cbrush_2'],
  XN1: ['终局突袭与隐秘核心中，每40秒从红门追加1个“交通亭”量产型（不提供奖励）', 'gx_cbterm_6'],
  XN2: ['转入联防的敌人移动速度+30%，生命值+20%', 'enemy_movespeed_1'],
  XO1: ['第14回合领袖多萝西攻击力+{50%|100%}', ['lydrty_atk1', 'lydrty_atk2']],
  XO2: ['多萝西防御力+{300|600}，法术抗性+{20|40}', ['lydrty_def1', 'lydrty_def2']],
  XO3: ['多萝西【部署陷阱】冷却缩短40%，陷阱的晕眩时间+50%', 'lydrty_skill1'],
  XO4: ['第15回合“唤醒”出现后，额外走出{2|4}个Dor-1号失败品（“唤醒”会把一半伤害转给它们）', 'lysyta_hp1'],
  XO5: ['“唤醒”的【破碎愿景】第30秒首次施放，之后每28秒一次', 'global_lysytc_1'],
  XO6: ['“唤醒”进入第二形态时额外唤起1台R-11突击动力装甲{|，所有R-11攻击力+50%}', ['lyacpa_atk1', 'lyacpa_atk2']],
};
/** The enemy tags' targets: the keys whose rounds the seed preview names. */
const K = ARC_KEYS;
const FOES = { H: [K.jedi, K.jedi2], I: [K.shld, K.shld2], J: [K.term], K: [K.sisy], L: [K.eng], M: [K.rush] };

export const ROUTES = Object.values(ARC_ROUTES).filter((r) => FX[r.id]).map((r) => ({
  id: r.id, g: r.g, name: r.name, risk: r.risk, needs: null, fx: FX[r.id][0], icon: FX[r.id][1], arc: true,
  targets: FOES[r.g] ? { keys: FOES[r.g] } : null,
}));
const routeOf = Object.fromEntries(ROUTES.map((r) => [r.id, r]));
export { routeOf };

const cache = {};
/** The mode's tags, one per tier: { id 'XA1-2', route, g, tier, lv, tiers, name }. */
export function tagsFor(mode) {
  return cache[mode] ||= ROUTES.filter((r) => r.risk[mode]).flatMap((r) => r.risk[mode].map((lv, i) => ({
    id: `${r.id}-${i + 1}`, route: r, g: r.g, tier: i + 1, lv, tiers: r.risk[mode].length,
    name: r.name + (r.risk[mode].length > 1 ? ROMAN[i] : ''),
  })));
}
export const tagIn = (mode, id) => tagsFor(mode).find((t) => t.id === id) || null;
export const contractTag = (crisis, id) => tagIn(crisis && crisis.mode === 'quad' ? 'quad' : 'solo', id);
/** Two tiers of one route conflict; nothing else does. */
export const conflicts = (a, b) => !!a && !!b && a.id !== b.id && a.route.id === b.route.id;
export const needsOf = () => null;
/** Every enemy of the season comes every match: a tag always has targets; `rounds` = where its enemy comes. */
export function targetsOf(tag, pv) {
  const keys = tag && tag.route.targets ? tag.route.targets.keys : null;
  const rounds = [];
  if (keys && pv && Array.isArray(pv.picks)) pv.picks.forEach((p, r) => { if (p && keys.some((k) => k === p.key || k === p.normal || k === p.elite)) rounds.push(r); });
  return { has: true, rounds };
}

export function effectParts(tag, mode) {
  const fx = tag.route.fx, src = typeof fx === 'string' ? fx : fx[mode];
  return src.split(/(\{[^}]*\})/).filter(Boolean).map((s) => (s[0] === '{' ? { vals: s.slice(1, -1).split('|'), on: tag.tier - 1 } : { text: s }));
}
export function effectText(tag, mode) {
  return effectParts(tag, mode).map((p) => p.text ?? p.vals[p.on] ?? p.vals[p.vals.length - 1]).join('');
}

/** A tag's tile icon (the game's rune icon of its tier), with the shared Ⅰ/Ⅱ/Ⅲ mark when the route has tiers. */
export function Glyph({ tag, class: cls = '' }) {
  const ic = tag.route.icon, name = Array.isArray(ic) ? ic[Math.min(tag.tier, ic.length) - 1] : ic;
  return html`<span class=${`cs-glyph is-rune ${cls}`}>
    <img src=${CC_ART + `rune/${name}.png`} alt="" draggable=${false} />
    ${tag.tiers > 1 ? html`<img class="cs-glyph__num" src=${CC_UI + `tag-num${tag.tier}.png`} alt="" draggable=${false} />` : null}
  </span>`;
}

/** The interface ui/crisisPages.js reads for this season. */
export const ARC_TAGS = Object.freeze({ season: SEASON, rules: RULES, MODES, GROUPS, ROMAN, ROUTES, tagIn, tagsFor, contractTag, conflicts, needsOf,
  targetsOf, effectParts, effectText, Glyph, isMixed });
