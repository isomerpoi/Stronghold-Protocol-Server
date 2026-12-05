// 危机合约 · the contract's tags: display texts and glyphs. The rules — routes, risks per mode, conflicts, needs and
// targets — are shared/crisis.js's (the lobby checks a selection with the same table). 下半「重燃作战」(rules rn1, the
// owner's design 危机合约·重燃作战-下半词条设计-20261025): the 上半 routes A–O with the changes of its table ③ (M2 left the
// pool), and the season's routes P 护卫强化, Q 敌群异变, R 破绽悬赏, S 领袖强化, T 战场变化, U 协同作战 (四人) and F4
// 循环超载. The leaders are fixed: “萨米的意志” leads; 假想敌：铳 is the second leader of L2–L4.
// Anything that does not conflict stacks. Conflicts: a route's own tiers and two leader schemes (L2–L5). A route may need
// one of some other routes (`needs`); an enemy or map route counts only when the seed's match holds its targets (the
// 选择指标 page asks the server: crisis.preview).
// Effects: {a|b|c} are the tiers' values, [Ⅱ:…] a clause from tier Ⅱ on, an object is { solo, quad }. They are texts
// only, kept in step with what the server does; nothing here changes a match.
// Glyphs: the video's tile symbols where one fits (media/ui/tag-base-*.png, tools/art-tags.py); an enemy route shows its
// target's portrait (the game's enemy icon); the rest drawn below in the same white block style. A route with tiers gets
// the shared Ⅰ/Ⅱ/Ⅲ mark (tag-num<n>.png) in the lower right.
import { html, alertDialog, Modal } from '/js/ui/components.js';
import { CC_UI } from '/js/ui/crisisShared.js';
import { useState, useEffect } from '/vendor/hooks.module.js';
import { data } from '/js/data.js';
import { net } from '/js/net.js';
import { toast } from '/js/ui/toasts.js';
import { enemyIconUrl } from '/js/ui/assetUrls.js';
import { useStore } from '/js/store.js';
import { isSeed, seedCode, parseSeedCode, randomSeed } from '/js/crisisSeed.js';
import { CRISIS_ROUTES, CRISIS_GROUPS, crisisConflict, crisisNeeds, crisisHasTargets, crisisTargetRounds } from '/client-shared/crisis.js';
// 弧光作战 (season 'arc', 2026-11-05): its own table and texts (ui/crisisArcTags.js). A contract of that season — and any
// of its tags (route.arc) — is said by that file; the room, HUD and effects parts below read either season.
import * as ARC from '/js/ui/crisisArcTags.js';
const isArc = (crisis) => !!crisis && crisis.season === 'arc';

(function styles() {
  if (typeof document === 'undefined' || document.querySelector('[data-crisis-rn1-css]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = '/css/crisis-rn1.css'; l.dataset.crisisRn1Css = '';
  document.head.appendChild(l);
})();

export const MODES = { solo: '单人', quad: '四人' };
// 混合词条 (the design's 【混】: a gain that comes with its cost, rated as a whole) — shown in their own colour
export const MIXED = new Set(['P2', 'P3', 'R1', 'R2', 'R3', 'R4', 'R5', 'S4', 'S6', 'U4', 'F4']);
export const isMixed = (tag) => !!tag && (tag.route && tag.route.arc ? ARC.isMixed(tag) : MIXED.has(tag.route ? tag.route.id : tag.id));
export const GROUPS = CRISIS_GROUPS;
export const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ'];
const BUCKET_GUARD = '（计入敌方受到伤害降低，合计最多−50%）';
const BUCKET_WEAK = '（计入我方造成伤害降低，合计最多−60%）';
const BUCKET_VULN = '（计入敌方受到伤害增加，合计最多+60%）';

/** The effect texts, by route id. */
const FX = {
  A1: '所有敌人生命增加{25%|50%|80%}',
  A2: { solo: '第5—13回合，指定普通敌人首次死亡6秒后，生成40%生命的复制体，每轮3名。复制体不再复制、不提供资金及叠层收益',
    quad: '第5—13回合，指定普通敌人首次死亡6秒后，生成25%生命的复制体，每名玩家每轮2名。复制体不再复制、不提供资金及叠层收益' },
  A3: { solo: '第5—13回合，若战斗持续至35秒，追加一批固定精英（2名）。名单与入口提前公开，每轮只触发一次',
    quad: '第5—13回合，战斗到第35秒时本原战区仍有敌人，追加一批固定精英（每名玩家1名），已清场的玩家不追加。名单与入口提前公开，每轮只触发一次' },
  B1: '所有敌人攻击增加{15%|30%|50%}',
  B2: '远程敌人攻击范围增加1格，攻击间隔缩短20%',
  B3: '每名玩家原战区每轮预先标记的前2名精英，首次攻击造成150%伤害，并使目标晕眩1.5秒；无足够精英时不额外补怪',
  C1: '敌人防御增加{100|200}，法术抗性增加{5|10}',
  C2: `敌人每12秒在“物理伤害降低25%”与“法术伤害降低25%”之间切换${BUCKET_GUARD}；真实和元素伤害不变`,
  D1: '我方攻击降低{10%|20%|30%}',
  D2: '同一单位连续普攻同一敌人，第6次起普攻伤害降低35%；切换目标或5秒未命中该目标后清除',
  D3: `我方棋盘分为左、右两个半区，每20秒轮换一次；处于受压半区内的我方单位造成伤害降低25%${BUCKET_WEAK}`,
  D4: '盟约、装备、策略提供的我方独立百分比伤害增幅，超过100%的增益部分仅保留{75%|50%|25%}；不直接修改攻击力或技能伤害倍率，也不影响指标带来的敌方受到伤害增加',
  E1: '我方生命上限降低{15%|30%}',
  E2: '战斗第25秒起，每30秒出现6秒干扰，受到的治疗量降低60%；护盾及非治疗类生命回复不变',
  E3: '击倒时立刻生效的复活（5阿戈尔盟约的复活、不屈盟约的立刻重新部署、M3茧甲等复活装备、埃芒加德的复活）改为击倒3秒后生效，次数与效果不变；这3秒内干员离场，不可被选中、不阻挡。战斗在3秒内结束则不消耗复活次数；普通再部署时间不受影响',
  F1: '技能所需技力增加{15%|30%|50%}',
  F2: '装备、盟约、策略提供的直接技力回复量降低50%；自然、攻击与受击回复不变',
  F3: '每场战斗前8秒，干员不能开启主动技能；仍可积攒技力，被动技能和天赋正常生效',
  F4: { solo: `每场战斗前30秒，干员的自然技力回复增加30%，同时技能伤害降低15%${BUCKET_WEAK}；治疗和护盾不受影响，复活与再部署不会重新计时`,
    quad: `每场战斗前30秒，干员的自然技力回复增加30%，同时技能伤害降低10%${BUCKET_WEAK}；治疗和护盾不受影响，复活与再部署不会重新计时` },
  G1: '第7回合起，每回合系统基础资金减少{1|2|3}，最低为0；其他收入正常',
  G2: '第4—6回合每回合扣留2点基础资金，第7回合一次性返还被扣留的资金（最多6点）',
  G3: '每回合前3次购买干员正常计价，第4次起每次额外消耗1资金；赠送与合成奖励不计入购买次数',
  G4: '休整期内全部非基础资金收入，包括出售、返款、盟约、特质、策略和装备资金，延至下一休整期开始可用；不减少资金总额。终局突袭（第14回合）休整期的收入不冻结',
  H1: '第4回合起，每回合主动刷新最多{12|9|6}次，免费刷新也计次',
  H2: '调度中心第1次升级不加价，第2次起每次升级额外消耗2资金',
  H3: '精锐合成立即生效，但合成附赠的免费选择奖励延至下一回合发放；奖励等阶按合成时计算',
  H4: '每次普通主动刷新后，最左侧的干员商品格本次不可购买；自动刷新和独立奖励界面不受影响',
  H5: '每名玩家每休整期主动购买、出售、使用消耗品合计最多{30|22|16}次，免费操作也计数；自动赠送、自动合成不另计',
  I1: '所有来源获得的盟约层数变为{80%|65%|50%}，小数累计',
  I2: '第3回合结束前指定一个主核心盟约；其他核心盟约层数获取量变为70%，附加盟约正常',
  I3: '四人各登记一个不同的核心盟约；只有登记的核心可触发高阶人数档，其他核心仍可使用基础激活效果及层数效果',
  I4: '每名玩家每种盟约，每休整期实际新增层数最多{40|25|15}层；覆盖所有休整来源，战斗阶段叠层不限',
  J1: '每名玩家场上最多携带{6|4|2}件进阶装备，基础装备不受限制',
  J2: '第5回合起，每场装备等阶最高的两件装备前15秒失效；同阶时由系统自动选取。仍计为“携带装备”',
  J3: '每名玩家在场精锐干员最多{4|3}名；允许继续合成并存放其他精锐',
  J4: '同名进阶装备全队最多携带3件，每名玩家最多携带其中1件；已淘汰玩家的装备不计入，基础装备不限',
  J5: '将六人维多利亚效果中每件基础／进阶装备的攻击加成，从50%／80%改为25%／40%；仍保留两个装备位、装备自身效果及套装组合',
  J6: '每名玩家每休整期最多使用{4|2}份基础等价消耗装备；基础品质计1份、进阶品质计2份，所有适用消耗装备共用配额',
  K1: '每名玩家同时在场干员最多{7|6}名；原有总部署位与召唤物占位规则保留。与K4同选时，每名玩家的上限取两者中较小的一个',
  K2: '第1回合休整开始时公开1个地面格、1个高台格，整局封锁，同一局所有玩家相同，由开局种子决定；开局即封锁，不会把干员移出棋盘',
  K3: `战斗开始时的布阵中，正交相邻的其他干员达到3名的干员，每场战斗前10秒造成伤害降低15%${BUCKET_WEAK}；召唤物和战斗中的移动不计`,
  K4: '全队总部署位额度减少6，由四人自由分配；个人不能超过其原本上限。与K1同选时，每名玩家的上限取两者中较小的一个，K4不再额外扣减',
  L1: '领袖生命额外增加{25%|40%}，攻击速度增加{10|20}；可与任一领袖登场方案同选，双领袖时对两名领袖各自生效',
  L2: { solo: '“萨米的意志”与第二名领袖“假想敌：铳”同时登场，各为正常生命的65%，两者均须击败（仅终局突袭；隐秘核心仍为单领袖）',
    quad: '“萨米的意志”与第二名领袖“假想敌：铳”同时登场，各为正常生命的65%，两个拼场共享这两个生命池；两者均须击败（仅终局突袭；隐秘核心仍为单领袖）' },
  L3: '“萨米的意志”先登场；其生命首次降至50%，或战斗到达40秒时，第二名领袖“假想敌：铳”登场，取较早者。主／副生命为80%／55%（仅终局突袭；隐秘核心仍为单领袖）',
  L4: `两个拼场分别面对“萨米的意志”与“假想敌：铳”，各为正常生命的60%。两者剩余生命百分比相差超过20个百分点时，血量较低者受到伤害降低30%${BUCKET_GUARD}；一名死亡后解除减伤，另一名攻击力增加20%（仅终局突袭；隐秘核心仍为单领袖）`,
  L5: '两个拼场各面对一名“萨米的意志”，各为正常生命的60%；每30秒交换一次战区，保留生命、阶段与技能冷却（仅终局突袭；隐秘核心仍为单领袖）',
  M1: '常规手牌区由10格降为7格，临时手牌区规则保留',
  M3: '每轮联防最多由1名成功玩家承接',
  M4: `允许同一玩家连续承接联防；连续第2轮及以后承接的玩家，下一场常规战斗前10秒造成伤害降低10%${BUCKET_WEAK}，不叠加`,
  M5: '第6、10回合正常作战及联防结束后，强制两两拼场进行40秒援护战。每名玩家追加1名固定重甲精英、1名固定术师精英；继承当前状态，不叠层、不发资金；存活人数为奇数时，多出的一名玩家不参加',
  N1: '所有敌人移动速度增加20%',
  N2: '第4—13回合，敌人出生间隔缩短20%，敌人总数不变',
  N3: '领袖战原始计时缩短10%',
  O1: { solo: '目标生命上限变为10', quad: '每名玩家目标生命上限变为10，领袖轮仍合并实际剩余生命' },
  O2: '四人领袖轮合并目标生命后，仅保留75%，向下取整、最低1点',
  O3: '领袖轮前，{全队共享一次保命：首次有人目标生命将归零时保留为1；此后再有人归零，全队立即失败|任意一名玩家目标生命归零，全队立即失败}',
  // ---- 下半 ----
  P1: { solo: '终局突袭中，“萨米的意志”战场的冰爆源石虫生命增加40%，死亡爆炸伤害由攻击力的200%提高到250%[Ⅱ:数量由5只增加到7只，多出的不提供奖励]',
    quad: '终局突袭中，“萨米的意志”战场的冰爆源石虫生命增加40%，死亡爆炸伤害由攻击力的200%提高到250%[Ⅱ:每个拼场的数量由8只增加到10只，多出的不提供奖励]' },
  P2: { solo: `终局突袭中，“萨米的意志”战场每有1名存活的游击队盾卫，萨米受到伤害降低6%（最多4层）${BUCKET_GUARD}；每击倒1名盾卫，萨米受到伤害增加10%，持续8秒（最多同时2个）${BUCKET_VULN}`,
    quad: `终局突袭中，“萨米的意志”战场每有1名存活的游击队盾卫，萨米受到伤害降低6%（最多4层）${BUCKET_GUARD}；每击倒1名盾卫，萨米受到伤害增加10%，持续8秒（最多同时2个）${BUCKET_VULN}。同拼场两名玩家都对该盾卫造成过15%最大生命以上的伤害时，持续时间延长为12秒` },
  P3: `需同选S3。终局突袭中，愧悔魂灵圣杯为周围敌人分担的伤害比例由5%提高到{15%|25%}[Ⅱ:圣杯生命增加25%]；一名敌人只向最近的圣杯分担。圣杯被击倒时，周围1.7格内的地面敌人受到伤害增加20%，持续6秒${BUCKET_VULN}`,
  Q1: '含寒霜的常规回合与终局突袭中，寒霜生命增加30%[Ⅱ:光环半径由2.5格扩大到3格][Ⅲ:光环降低我方攻击速度的幅度由50提高到60]',
  Q2: '第8—13回合，假想敌：淤困寄生期间，宿主受到的元素损伤倍率由1.3提高到1.45[Ⅱ:淤困生命增加30%，寄生伤害倍率由0.3提高到0.4]',
  Q3: `第8—13回合，集团军中坚盾卫存活时，周围1.5格内的其他敌人受到伤害降低15%，多只不叠加${BUCKET_GUARD}[Ⅱ:宿主重装士兵每秒回复由200提高到300]`,
  Q4: '深池方阵步兵、方阵指挥官每名附近同伴提供的防御由200提高到250[Ⅱ:同一出生点的方阵成员出生间隔缩短50%（总数不变），成队行进]',
  Q5: '深池逐火战士、逐火精锐战士、逐火护卫的余烬重生间隔由10缩短为8[Ⅱ:余烬击倒所需次数由5提高到7（逐火护卫由10提高到14）]',
  Q6: '第8—13回合，假想敌：蚀裂被击倒后射向击倒者的毒雾，半径由0.8格扩大到1.2格[Ⅱ:毒雾持续时间由8延长到12]',
  Q7: { solo: '控潮术师、领潮员的侵蚀比例由0.8提高到1.0[Ⅱ:含领潮员的回合第20秒追加2名领潮员，从原入口出生，不提供奖励]',
    quad: '控潮术师、领潮员的侵蚀比例由0.8提高到1.0[Ⅱ:含领潮员的回合第20秒，每名玩家原战区追加1名领潮员，从原入口出生，不提供奖励]' },
  Q8: '第8—13回合，深池伙友卫队精英的力场半径由1.1格扩大到1.5格[Ⅱ:影刃在卫队附近时攻击间隔的缩减由1.3提高到1.6；精英位的卫队与影刃同点、同时出生]',
  Q9: '第8—13回合，萨卡兹穿刺手的移动加速上限由+0.5提高到+0.7[Ⅱ:生命增加20%，同一出生点两名一组出生（总数不变）]',
  R1: `第8—13回合，假想敌：再生倒下时给周围敌人的抵挡护盾由5次提高到7次，重生间隔由15缩短为12；在它重生之前将其彻底击倒，周围2格内的敌人立刻失去抵挡护盾，并受到伤害增加15%，持续5秒（每只一次）${BUCKET_VULN}`,
  R2: '囚犯解除禁锢所需的攻击次数由4降为3[Ⅱ:解放后攻击加成由50%提高到65%]；囚犯在禁锢状态下被击倒时，击倒者及其周围1格内的我方干员各获得5点技力，每名干员每场最多15点（视为策略来源，受F2影响）',
  R3: { solo: `粉碎攻坚手、码头水手、萨卡兹悖谬暴虐兵长、萨卡兹王庭军精锐术师的攻击间隔缩短15%；它们完成技能（重击命中、首次溅射命中、死亡之眼结算）后受到伤害增加25%，持续6秒${BUCKET_VULN}，每名敌人至少间隔15秒`,
    quad: `粉碎攻坚手、码头水手、萨卡兹悖谬暴虐兵长、萨卡兹王庭军精锐术师的攻击间隔缩短15%；它们完成技能（重击命中、首次溅射命中、死亡之眼结算）后受到伤害增加25%，持续8秒${BUCKET_VULN}，每名敌人至少间隔15秒` },
  R4: { solo: '第7—13回合，每回合在自然出现的精英中标记1名（休整期公开），其生命增加25%；首次击倒后，在场干员各获得10点技力并回复10%最大生命。复制体、衍生物不发奖励',
    quad: '第7—13回合，每名玩家原战区在自然出现的精英中标记1名（休整期公开），其生命增加25%；首次击倒后，本原战区在场干员各获得10点技力并回复10%最大生命。复制体、衍生物不发奖励' },
  R5: `第8—13回合，弧光镜卫、镜卫长连续5秒未受到伤害时恢复20层（约1000防御、40法术抗性）；防御被削到最低（层数叠满）后受到伤害增加20%，直到死亡${BUCKET_VULN}`,
  S1: '需同选L2、L3或L4。第二名领袖“假想敌：铳”的【最终之罚】冷却缩短20%',
  S2: '“萨米的意志”的【自然涌动】首次释放提前25%、冷却缩短约17%[Ⅱ:半血前也同时攻击2名目标]',
  S3: '需同选L2、L3或L4。第二名领袖“假想敌：铳”关卡的护卫按{50%|100%}加入它所在的每个战场（每批向下取整，至少1名）；出生时间与入口沿用其关卡，L3从它登场时起算',
  S4: `需同选L2、L3或L4。每30秒比较两名领袖的剩余生命百分比：相差超过15个百分点时，较高者受到伤害降低25%，持续10秒${BUCKET_GUARD}；不超过15个百分点时，两名领袖受到伤害增加15%，持续8秒${BUCKET_VULN}。一名领袖死亡后停止；L3从第二名领袖登场后开始`,
  S5: '需同选L3。第二名领袖登场时，“萨米的意志”下一个主动技能立刻就绪（每局一次）；第二名领袖每个主动技能的首次等待时间减半[Ⅱ:第二名领袖改为在主领袖生命降至60%或战斗到达30秒时登场]',
  S6: { solo: '需同选L2或L3。第二名领袖首次登场时（L2为开战后第3秒），本战场所有在场干员获得20点技力（视为策略来源，受F2影响）和最大生命15%的护盾，持续10秒，只发一次；登场20秒后，两名领袖攻击速度增加10，直到其中一名死亡',
    quad: '需同选L2或L3。第二名领袖首次登场时（L2为开战后第3秒），本战场所有在场干员获得20点技力（视为策略来源，受F2影响）和最大生命20%的护盾，持续10秒，只发一次；登场20秒后，两名领袖攻击速度增加10，直到其中一名死亡' },
  T1: '仅限战场#05 源石流发生装置：每场战斗从第{40|25}秒起，每{40|25}秒全部源石流发生装置反向10秒；反向期间顺风干员变为逆风（攻击+30%变为−30%），敌人的移速加减同样翻转',
  T2: '仅限战场#07 排气格栅：每场战斗从第{40|25}秒起，每{40|25}秒烟雾消散8秒；消散期间，原本在烟雾中的干员可以被远程敌人选为目标',
  T3: '仅限战场#08 涨潮控制：每场战斗从第{40|30}秒起，每{40|30}秒退潮{10|12}秒；退潮期间，深水对敌人的伤害、攻速、移速效果全部失效',
  T4: { solo: '第{10|8}—13回合，当回合特殊类敌人中最后30%（向上取整）改为在第30秒从两个公开入口同时出生，总数不变[Ⅱ:另追加2名当回合精英位敌人，不提供奖励]',
    quad: '第{10|8}—13回合，当回合特殊类敌人中最后30%（向上取整）改为在第30秒从两个公开入口同时出生，总数不变[Ⅱ:每名玩家原战区另追加1名当回合精英位敌人，不提供奖励]' },
  T5: '所有地图的盟约寒风{触发间隔延长50%|停用}',
  U1: '第7—13回合，每回合选1名玩家为承压位（休整开始时公开；不连续两回合，每人最多2次），其原战区在第20秒追加2名当回合精英位敌人，不提供奖励',
  U2: '终局突袭从第20秒起，每30秒轮流让一个拼场进入压制（先b1、后b2）：该拼场的领袖和护卫攻击速度增加20，持续12秒',
  U3: '联防战开始后，承接人的干员延迟4秒入场，原有生命、技力、站位保留；被援护者的干员不受影响',
  U4: '转入联防战的敌人生命增加20%；联防战零漏怪完成时，承接人的在场干员在下一场常规战斗开始时各获得10点技力，被援护者在下一场常规战斗前10秒受到伤害降低10%（每名玩家每回合最多1份）',
};

/** The routes of the season (shared/crisis.js order), each with its effect text. */
export const ROUTES = Object.values(CRISIS_ROUTES).filter((r) => FX[r.id])
  .map((r) => ({ id: r.id, g: r.g, name: r.name, risk: r.risk, needs: r.needs, targets: r.targets, fx: FX[r.id] }));
const routeOf = Object.fromEntries(ROUTES.map((r) => [r.id, r]));

/** The mode's tags, one per tier: { id 'A1-2', route, g, tier (1-based), lv (its risk), tiers, name }. */
const cache = {};
export function tagsFor(mode) {
  return cache[mode] ||= ROUTES.filter((r) => r.risk[mode]).flatMap((r) => r.risk[mode].map((lv, i) => ({
    id: `${r.id}-${i + 1}`, route: r, g: r.g, tier: i + 1, lv, tiers: r.risk[mode].length,
    name: r.name + (r.risk[mode].length > 1 ? ROMAN[i] : ''),
  })));
}
export const tagIn = (mode, id) => tagsFor(mode).find((t) => t.id === id) || null;
export function contractTag(crisis, id) {
  if (isArc(crisis)) return ARC.contractTag(crisis, id);
  const tag = tagIn(crisis.mode === 'quad' ? 'quad' : 'solo', id);
  if (tag && id === 'O3-1' && crisis.o3Rules === 1) return { ...tag, name: '同生共死（旧规则）', route: { ...tag.route, fx: '领袖轮前，任意一名玩家目标生命归零，全队立即失败（旧规则：1分）' } };
  return tag;
}

/** Groups whose routes exclude each other: none since 下半 (the leader schemes exclude each other: conflicts). */
export const EXCLUSIVE = new Set();
/** Two different tags that cannot be picked together (shared/crisis.js crisisConflict). */
export const conflicts = (a, b) => crisisConflict(a, b);
/** The route ids a tag still waits for (any one of them) beside the picked tag ids, or null. */
export const needsOf = (tag, picked) => (tag ? crisisNeeds(tag.route, picked.map((id) => String(id).split('-')[0])) : null);
/** A seed preview (crisis.preview) against a tag: { has, rounds } — rounds of the schedule holding its enemies. */
export const targetsOf = (tag, preview) => ({ has: crisisHasTargets(tag.route, preview), rounds: crisisTargetRounds(tag.route, preview) });

/** The effect with every tier's value, the picked tier's lit: [{ text } | { vals, on } | { from, text, on }]. */
export function effectParts(tag, mode) {
  if (tag.route.arc) return ARC.effectParts(tag, mode);
  const fx = tag.route.fx, src = typeof fx === 'string' ? fx : fx[mode];
  return src.split(/(\{[^}]*\}|\[[ⅡⅢ]:[^\]]*\])/).filter(Boolean).map((s) => {
    if (s[0] === '{') return { vals: s.slice(1, -1).split('|'), on: tag.tier - 1 };
    if (s[0] === '[') { const from = ROMAN.indexOf(s[1]) + 1; return { from, text: s.slice(3, -1), on: tag.tier >= from }; }
    return { text: s };
  });
}
export function effectText(tag, mode) {
  if (tag.route.arc) return ARC.effectText(tag, mode);
  return effectParts(tag, mode).map((p) => (p.from ? (p.on ? '；' + p.text : '') : p.text ?? p.vals[p.on])).join('');
}

// ---- glyphs ------------------------------------------------------------------------------------------------------
// the video's symbols, its level marks taken out (art-tags.py); grid and the 碎晶 never had any
const IMG = { A1: 'base-tear', B1: 'base-spike', B2: 'shardC1', B3: 'base-thorn', C1: 'shardB1', C2: 'shardA1', D1: 'base-queue',
  D2: 'base-frost', E1: 'shardD1', E2: 'base-mend', F1: 'base-void', F2: 'base-scope', K1: 'grid1', K2: 'base-ridge', L1: 'base-guard',
  N1: 'base-coil', N3: 'base-timer' };
// the rest, on the same 44×43 box, white blocks and 3px strokes; a route with tiers keeps the lower right (x>32, y>30) clear
const S = (w = 3, more = '') => `fill="none" stroke="#fff" stroke-width="${w}" stroke-linejoin="miter" stroke-linecap="square"${more}`;
const F = 'fill="#fff"';
const coin = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" ${S(3)}/><path d="M${x} ${y - r * 0.5}L${x + r * 0.5} ${y}L${x} ${y + r * 0.5}L${x - r * 0.5} ${y}Z" ${F}/>`;
const clock = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" ${S(2.5)}/><path d="M${x} ${y}V${y - r + 3}M${x} ${y}H${x + r - 3}" ${S(2)}/>`;
const crown = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 10L0 2L3.5 5.5L6 0L8.5 5.5L12 2L12 10Z" ${F}/>`;
const heart = (x, y, s, solid = true) => `<path transform="translate(${x} ${y}) scale(${s})" d="M10 18L2.5 10.5A4.6 4.6 0 0 1 10 4.5A4.6 4.6 0 0 1 17.5 10.5Z" ${solid ? F : `fill="none" stroke="#fff" stroke-width="${2.5 / s}"`}/>`;
const dia = (x, y, r, solid = true) => `<path d="M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z" ${solid ? F : S(2.5)}/>`;
const gear = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" ${S(3.5)}/>${[0, 45, 90, 135].map((a) => `<path transform="rotate(${a} ${x} ${y})" d="M${x - r - 3.5} ${y}H${x + r + 3.5}" ${S(4, ' stroke-linecap="butt"')}/>`).join('')}<rect x="${x - 2}" y="${y - 2}" width="4" height="4" ${F}/>`;
const lock = (x, y) => `<rect x="${x}" y="${y + 4}" width="12" height="10" ${F}/><path d="M${x + 2.5} ${y + 4}V${y + 1.5}A3.5 3.5 0 0 1 ${x + 9.5} ${y + 1.5}V${y + 4}" ${S(2.5)}/>`;
const shield = (x, y, s, solid = true) => `<path transform="translate(${x} ${y}) scale(${s})" d="M10 0L20 3.5V11Q20 19 10 24Q0 19 0 11V3.5Z" ${solid ? F : `fill="none" stroke="#fff" stroke-width="${2.5 / s}"`}/>`;
const layers = (y) => `<path d="M4 ${y}L17 ${y - 6}L30 ${y}L17 ${y + 6}Z" ${F}/><path d="M4 ${y + 7}L17 ${y + 13}L30 ${y + 7}" ${S(2.5)}/><path d="M4 ${y + 14}L17 ${y + 20}L30 ${y + 14}" ${S(2.5)}/>`;
const SVG = {
  A2: `<path d="M3 35L13 9L23 35H17.5L13 23L8.5 35Z" ${F}/><path d="M20 35L30 9L40 35" ${S(2.5, ' stroke-dasharray="3.5 2.5"')}/><rect x="27.5" y="2" width="5" height="3" ${F}/>`,
  A3: `<path d="M8 6H32L28 12H4Z" ${S(2)}/><path d="M8 16H32L28 22H4Z" ${S(2)}/><path d="M8 26H32L28 32H4Z" ${F}/><path d="M33 36H41M37 32V40" ${S(2.5)}/>`,
  D3: `<rect x="4" y="9" width="16" height="20" ${S(2.5)}/><rect x="24" y="9" width="16" height="20" ${F}/><path d="M10 37H32" ${S(2.5)}/><path d="M30 33L37 37L30 41Z" ${F}/><path d="M34 4H12" ${S(2.5)}/><path d="M14 0.5L7 4L14 7.5Z" ${F}/>`,
  D4: `<circle cx="10" cy="11" r="4.5" ${S(3)}/><circle cx="23" cy="28" r="4.5" ${S(3)}/><path d="M25 6L8 33" ${S(3)}/><path d="M37 3V19" ${S(3)}/><path d="M31.5 15L37 22L42.5 15Z" ${F}/>`,
  E3: `<path d="M5 5H24M5 37H24" ${S(3)}/><path d="M7.5 5L14.5 21L7.5 37M21.5 5L14.5 21L21.5 37" ${S(2.5)}/><path d="M10.5 33L14.5 27L18.5 33Z" ${F}/><path d="M33 38V15" ${S(3)}/><path d="M27 18L33 9L39 18Z" ${F}/>`,
  F3: `<path d="M20 3L8 23H17L13 39L29 17H20L24 3Z" ${F}/>${lock(30, 25)}`,
  G1: `${coin(16, 18, 12)}<path d="M33 8H42" ${S(3.5)}/>`,
  G2: `${coin(15, 18, 11)}${clock(33, 31, 8)}`,
  G3: `<rect x="4" y="5" width="12" height="12" ${S(2.5)}/><rect x="20" y="5" width="12" height="12" ${S(2.5)}/><rect x="4" y="21" width="12" height="12" ${S(2.5)}/>${coin(26, 27, 6.5)}<path d="M36 8H43M39.5 4.5V11.5" ${S(2.5)}/>`,
  G4: `${coin(16, 19, 12)}<path d="M26 32H40M29.5 25.9L36.5 38.1M29.5 38.1L36.5 25.9" ${S(2.5)}/>`,
  H1: `<path d="M6 21A13 13 0 0 1 29 12" ${S(3)}/><path d="M24 8L33 10L28 17Z" ${F}/><path d="M32 21A13 13 0 0 1 9 30" ${S(3)}/><path d="M14 34L5 32L10 25Z" ${F}/><path d="M39 3V17" ${S(3)}/>`,
  H2: `<path d="M6 23L18 11L30 23" ${S(3.5)}/><path d="M6 35L18 23L30 35" ${S(3.5)}/>${coin(36, 10, 5.5)}`,
  H3: `<path d="M10 3L15 14M24 3L19 14" ${S(3)}/><circle cx="17" cy="24" r="9.5" ${S(3)}/><path d="M17 18.5L18.6 22.2L22.6 22.5L19.6 25.1L20.6 29L17 26.8L13.4 29L14.4 25.1L11.4 22.5L15.4 22.2Z" ${F}/>${clock(35, 33, 7)}`,
  H4: `<path d="M2 4H42L40 8H4Z" ${F}/><rect x="3" y="11" width="11" height="20" ${S(2.5)}/><path d="M5.5 14L11.5 28M11.5 14L5.5 28" ${S(2)}/><rect x="17" y="11" width="11" height="20" ${F}/><rect x="31" y="11" width="11" height="20" ${F}/><path d="M2 36H42" ${S(3)}/>`,
  H5: `<path d="M5 11H27" ${S(3)}/><path d="M25 5L34 11L25 17Z" ${F}/><path d="M39 25H16" ${S(3)}/><path d="M18 19L9 25L18 31Z" ${F}/><path d="M5 36H8M11 36H14M17 36H20" ${S(2.5)}/>`,
  I1: `${layers(12)}<path d="M37 3V18" ${S(3)}/><path d="M32 15L37 22L42 15Z" ${F}/>`,
  I2: `${dia(16, 20, 13)}${dia(36, 10.5, 5.5, false)}${dia(36, 30.5, 5.5, false)}`,
  I3: `${dia(22, 9, 7)}${dia(11, 21, 7, false)}${dia(33, 21, 7)}${dia(22, 33, 7, false)}<rect x="20.5" y="31.5" width="3" height="3" ${F}/>`,
  I4: `<path d="M3 5H31" ${S(3.5)}/><path d="M3 5V10M31 5V10" ${S(2.5)}/>${layers(17)}`,
  J1: `${gear(17, 19, 8)}<path d="M36 6H42M36 12H42M36 18H42" ${S(2.5)}/>`,
  J2: `${gear(15, 17, 8)}<path d="M4 31L27 4" ${S(2.5)}/>${clock(33, 32, 8)}`,
  J3: `<path d="M5 19L17 9L29 19" ${S(4)}/><path d="M5 30L17 20L29 30" ${S(4)}/><path d="M36 2L37.8 6.2L42 6.5L38.8 9.3L39.8 13.5L36 11.2L32.2 13.5L33.2 9.3L30 6.5L34.2 6.2Z" ${F}/>`,
  J4: `<rect x="3" y="11" width="14" height="14" ${S(2.5)}/>${dia(10, 18, 4)}<rect x="27" y="11" width="14" height="14" ${S(2.5)}/>${dia(34, 18, 4)}<path d="M19.5 15.5H24.5M19.5 20.5H24.5" ${S(2.5)}/><path d="M3 34H41" ${S(2.5)}/><rect x="8" y="31" width="3" height="6" ${F}/><rect x="33" y="31" width="3" height="6" ${F}/>`,
  J5: `<path d="M3 5H12L20 25L28 5H37L23 37H17Z" ${F}/><path d="M30 33H42" ${S(3)}/>`,
  J6: `<path d="M11 4H23" ${S(3)}/><path d="M13 4V13L5 31Q4 35 8 35H26Q30 35 29 31L21 13V4" ${S(2.5)}/><path d="M9 25H25L27.5 31Q28 33 26.5 33H7.5Q6 33 6.5 31Z" ${F}/><circle cx="17" cy="19" r="2" ${F}/>`,
  K3: [[4, 4], [18, 4], [32, 4], [4, 18], [18, 18], [32, 18], [4, 32], [18, 32], [32, 32]].map(([x, y], i) => (
    [1, 4, 5].includes(i) ? `<rect x="${x}" y="${y}" width="8" height="8" ${F}/>` : `<rect x="${x + 1}" y="${y + 1}" width="6" height="6" ${S(2)}/>`)).join(''),
  K4: `<rect x="3" y="3" width="12" height="12" ${F}/><rect x="29" y="3" width="12" height="12" ${S(2.5)}/><rect x="3" y="28" width="12" height="12" ${S(2.5)}/><rect x="29" y="28" width="12" height="12" ${F}/>${dia(22, 21.5, 8)}`,
  L2: `${crown(3, 8, 1.45)}${crown(23, 8, 1.45)}<path d="M3 27H20M24 27H41" ${S(3)}/><rect x="9" y="32" width="5" height="5" ${F}/><rect x="30" y="32" width="5" height="5" ${F}/>`,
  L3: `${crown(2, 4, 1.6)}<path d="M2 23.5H21" ${S(3)}/><path d="M12 27V35H22" ${S(2.5)}/><path d="M21 31L27 35L21 39Z" ${F}/>${crown(29, 26, 1.1)}`,
  L4: `<rect x="2" y="4" width="15" height="15" ${S(2.5)}/><rect x="7" y="9" width="5" height="5" ${F}/><rect x="27" y="24" width="15" height="15" ${S(2.5)}/><rect x="32" y="29" width="5" height="5" ${F}/>
    <rect x="13" y="17" width="12" height="7" rx="3.5" transform="rotate(40 19 20.5)" ${S(2.5)}/><rect x="20" y="22" width="12" height="7" rx="3.5" transform="rotate(40 26 25.5)" ${S(2.5)}/>`,
  L5: `<path d="M6 8L33 33" ${S(3)}/><path d="M38 26V38H26Z" ${F}/><path d="M6 35L33 10" ${S(3)}/><path d="M26 5H38V17Z" ${F}/><rect x="1" y="3" width="6" height="6" ${F}/><rect x="1" y="34" width="6" height="6" ${F}/>`,
  M1: `<rect x="4" y="10" width="16" height="22" ${S(2.5)}/><rect x="10" y="5" width="16" height="22" ${F}/>${lock(29, 25)}`,
  M2: `<path d="M4 33L22 25L40 33L22 41Z" ${S(2.5)}/><path d="M22 33L14 19A9 9 0 1 1 30 19Z" ${F}/>`,
  M3: `${shield(5, 6, 1.35, false)}<path d="M15.5 15L19 12.5V31" ${S(3)}/><path d="M38 6V38" ${S(2.5)}/>`,
  M4: `${shield(14.5, 12, 0.75)}<path d="M5 22A17 17 0 0 1 30 6" ${S(2.5)}/><path d="M27 1.5L35 6L28 11Z" ${F}/><path d="M39 22A17 17 0 0 1 14 38" ${S(2.5)}/><path d="M17 42.5L9 38L16 33Z" ${F}/>`,
  M5: `${shield(2, 5, 1, false)}${shield(22, 13, 1)}<path d="M20 2V12M16 6H24" ${S(2.5)}/>`,
  N2: `<path d="M14 6L28 21L14 36" ${S(4)}/><path d="M26 6L40 21L26 36" ${S(4)}/><path d="M2 14H8M2 21H10M2 28H8" ${S(2.5)}/>`,
  O1: `${heart(6, 1, 1.6)}<path d="M3 39H41" ${S(3)}/><rect x="5" y="33" width="5" height="5" ${F}/><rect x="15" y="33" width="5" height="5" ${F}/><rect x="25" y="33" width="5" height="5" ${F}/><rect x="35" y="33" width="5" height="5" ${F}/>`,
  O2: `${heart(2, 5, 1.2)}${heart(17, 12, 1.2, false)}<path d="M6 40H38" ${S(2)}/>`,
  O3: `${heart(2, 1, 0.85)}${heart(23, 1, 0.85)}${heart(2, 22, 0.85)}${heart(23, 22, 0.85, false)}<path d="M33 25L31 30L34 32L32 37" ${S(2)}/>`,
  // ---- 下半 (the enemy routes show their target's portrait: FACE) ----
  F4: `<path d="M17 3L5 23H14L10 39L26 17H17L21 3Z" ${F}/><path d="M36 5V14" ${S(3)}/><path d="M31 8L36 1L41 8Z" ${F}/><path d="M36 27V36" ${S(3)}/><path d="M31 33L36 40L41 33Z" ${F}/>`,
  R4: `<circle cx="20" cy="21" r="12" ${S(3)}/><circle cx="20" cy="21" r="4" ${F}/><path d="M20 2V9M20 33V40M1 21H8M32 21H39" ${S(3)}/>`,
  S3: `${shield(2, 3, 0.85, false)}${shield(22, 3, 0.85)}<path d="M5 33H24" ${S(3)}/><path d="M23 28L30 33L23 38Z" ${F}/>`,
  S4: `${crown(2, 5, 1.35)}${crown(24, 5, 1.35)}<path d="M9 27H35M9 35H35" ${S(3)}/>`,
  S5: `${crown(1, 3, 1.25)}<path d="M8 21V30H21" ${S(2.5)}/><path d="M20 25L27 30L20 35Z" ${F}/>${crown(26, 3, 1.25)}`,
  S6: `${crown(1, 3, 1.25)}${crown(25, 3, 1.25)}${shield(14, 18, 0.72)}`,
  T1: `<path d="M3 10H29" ${S(3)}/><path d="M27 4L35 10L27 16Z" ${F}/><path d="M39 25H13" ${S(3)}/><path d="M15 19L7 25L15 31Z" ${F}/>`,
  T2: `<path d="M7 25A6.5 6.5 0 0 1 11 13A9 9 0 0 1 28 11A7 7 0 0 1 33 25Z" ${S(3)}/><path d="M5 33H11M16 33H22M27 33H31" ${S(2.5)}/>`,
  T3: `<path d="M3 12Q8 6 13 12T23 12" ${S(3)}/><path d="M3 22Q8 16 13 22T23 22" ${S(3)}/><path d="M33 3V19" ${S(3)}/><path d="M28 16L33 23L38 16Z" ${F}/>`,
  T4: `<path d="M3 5L15 17" ${S(3)}/><path d="M3 33L15 21" ${S(3)}/><path d="M16 19H28" ${S(3)}/><path d="M26 14L33 19L26 24Z" ${F}/>`,
  T5: `<path d="M18 4V36M4 12L32 28M4 28L32 12" ${S(2.5)}/><path d="M3 3L31 33" ${S(3)}/>`,
  U1: `<rect x="2" y="20" width="8" height="8" ${S(2)}/><rect x="13" y="20" width="8" height="8" ${F}/><rect x="24" y="20" width="8" height="8" ${S(2)}/><rect x="35" y="20" width="8" height="8" ${S(2)}/><path d="M17 2V11" ${S(3)}/><path d="M12 9L17 16L22 9Z" ${F}/><path d="M2 36H42" ${S(2.5)}/>`,
  U2: `<rect x="3" y="7" width="16" height="16" ${F}/><rect x="25" y="7" width="16" height="16" ${S(2.5)}/><path d="M11 29A11 8 0 0 0 33 29" ${S(2.5)}/><path d="M30 25L37 30L29 34Z" ${F}/>`,
  U3: `${shield(2, 6, 1.1, false)}${clock(32, 29, 9)}`,
  U4: `${shield(3, 9, 1.05)}<path d="M28 9A15 15 0 0 1 28 33" ${S(2.5)}/><path d="M34 5A21 21 0 0 1 34 37" ${S(2.5)}/>`,
};
// the enemy routes: the target's portrait (data/assets.json enemies[key].icon — /assets/enemy/icon/<key>.png)
const FACE = { P1: 'enemy_1067_snslime', P2: 'enemy_1081_sotisd', P3: 'enemy_1430_lrrook', Q1: 'enemy_1042_frostd', Q2: 'enemy_9007_acelem',
  Q3: 'enemy_10124_uashld_2', Q4: 'enemy_1169_duphlx', Q5: 'enemy_1288_duskls', Q6: 'enemy_9006_actoxi', Q7: 'enemy_1161_tidmag',
  Q8: 'enemy_1174_duholy_2', Q9: 'enemy_1072_dlancer', R1: 'enemy_9010_acpupp', R2: 'enemy_1118_lidbox_2', R3: 'enemy_1045_hammer',
  R5: 'enemy_1329_cbshld', S1: 'enemy_9017_achunt', S2: 'enemy_9033_acdeer' };
const faceUrl = (key) => enemyIconUrl(data.get?.('assets'), key) || `/assets/enemy/icon/${key}.png`;

/** A tag's tile symbol (an enemy route: its target's portrait), with its tier mark when the route has tiers. */
export function Glyph({ tag, class: cls = '' }) {
  if (tag.route.arc) return html`<${ARC.Glyph} tag=${tag} class=${cls} />`;
  const id = tag.route.id;
  return html`<span class=${`cs-glyph${FACE[id] ? ' is-face' : ''} ${cls}`}>
    ${FACE[id] ? html`<img class="cs-glyph__face" src=${faceUrl(FACE[id])} alt="" draggable=${false} />`
      : IMG[id] ? html`<img src=${CC_UI + `tag-${IMG[id]}.png`} alt="" draggable=${false} />`
      : html`<svg viewBox="0 0 44 43" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: SVG[id] || '' }}></svg>`}
    ${tag.tiers > 1 ? html`<img class="cs-glyph__num" src=${CC_UI + `tag-num${tag.tier}.png`} alt="" draggable=${false} />` : null}
  </span>`;
}
export { routeOf };

/**
 * The contract of a room (room.state.crisis { mode, tags, total }): its mode and risk, and each tag's symbol — the effect
 * on hover. Shown in the waiting room (screens/room.js) and the in-match effects column (ui/effectsList.js).
 */
export function CrisisTagStrip({ crisis, compact = false }) {
  // 重燃作战: the waiting room's 开局种子 (room.state crisisSeed — server/crisis-rn1-20261026.mjs)
  const roomSeed = useStore((s) => (s.room && s.room.crisis === crisis && isSeed(s.room.crisisSeed) ? s.room.crisisSeed : null));
  if (!crisis || !Array.isArray(crisis.tags)) return null;
  const mode = crisis.mode === 'quad' ? 'quad' : 'solo';
  const tags = crisis.tags.map((id) => contractTag(crisis, id)).filter(Boolean);
  const openSeed = () => alertDialog({ title: '开局种子', micro: `${MODES[mode]} · ${isArc(crisis) ? '弧光作战' : '重燃作战'}`, okText: '关闭', text: html`<${CrisisSeedPanel} />` });
  return html`<div class=${`cc-tagstrip${compact ? ' is-compact' : ''}`} aria-label="危机合约指标">
    <span class="cc-tagstrip__head"><b>危机合约</b><em>${MODES[mode]} · 风险 <i class="num">${crisis.total}</i></em></span>
    <${CrisisTagButton} crisis=${crisis} />
    ${roomSeed ? html`<button type="button" class="cc-tagstrip__seed" onClick=${openSeed} title=${isArc(crisis) ? '开局种子：查看它决定的出怪顺序' : '开局种子：查看它生成的地图和每回合敌人'}>种子 <b class="num">${seedCode(roomSeed)}</b></button>` : null}
    <span class="cc-tagstrip__list">${tags.map((t) => html`<span key=${t.id} class="cc-tagstrip__tag" title=${`${t.route.id} ${t.name}：${effectText(t, mode)}`}>
      <${Glyph} tag=${t} /></span>`)}</span>
  </div>`;
}

const ROUND_NAME = (r) => (r === 14 ? '终局突袭' : r === 15 ? '隐秘核心' : `第${r}回合`);
const typeName = (ty) => String(data.get?.('factions')?.types?.[ty]?.name || ty).replace(/^特训敌人·/, '');
const bossName = (id) => data.lookup?.('bosses', id)?.name || id;

/**
 * 重燃作战 · the waiting room's 开局种子 (in the alert dialog of CrisisTagStrip): the code (a click copies it), what it draws
 * with the room's map bans (server crisis.preview: the map, each round's entry and elite, the leaders), the rounds that
 * hold the targets of the room's enemy routes, and — for the host, before the start — another seed (crisis.seed:
 * typed / pasted or re-rolled; the other doctors' ready drops). Reads the room from the store, so it follows a change.
 */
function CrisisSeedPanel() {
  const room = useStore((s) => s.room);
  const me = useStore((s) => s.me?.playerId || null);
  const crisis = room?.crisis || null, seed = isSeed(room?.crisisSeed) ? room.crisisSeed : null;
  const mode = crisis?.mode === 'quad' ? 'quad' : 'solo';
  const bans = Array.isArray(room?.stageBans) ? room.stageBans.slice().sort() : [];
  const arc = isArc(crisis);
  const arcTags = arc ? (crisis.tags.some((id) => String(id).startsWith('XH1-')) ? ['XH1-1'] : []) : null;   // 晋升 changes the order's units
  const key = crisis && seed ? `${mode}|${seed}|${arc ? `arc:${arcTags.join(',')}` : bans.join(',')}` : '';
  const [pv, setPv] = useState({ key: '', data: null, error: null });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    net.request('crisis.preview', arc ? { mode, seed, season: 'arc', tags: arcTags } : { mode, seed, bans })
      .then((res) => { if (live) setPv(res?.preview ? { key, data: res.preview, error: null } : { key, data: null, error: '服务器没有返回开局信息' }); })
      .catch((e) => { if (live) setPv({ key, data: null, error: e?.message || String(e) }); });
    return () => { live = false; };
  }, [key]);
  if (!crisis || !seed) return html`<p class="modal__text">这个房间没有开局种子。</p>`;
  const host = !!me && room.hostId === me && !room.inMatch;
  const p = pv.key === key ? pv.data : null, error = pv.key === key ? pv.error : null;
  const parsed = text ? parseSeedCode(text) : null;
  const apply = (n) => {
    if (!isSeed(n) || busy) return;
    setBusy(true);
    net.request('crisis.seed', { seed: n })
      .then(() => { setText(''); toast(`开局种子已换为 ${seedCode(n)}`, 'info'); })
      .catch((e) => toast(e?.message || String(e), 'warn'))
      .finally(() => setBusy(false));
  };
  // the rounds of the room's enemy routes' targets in this seed (the start is refused while one has none)
  const routes = crisis.tags.map((id) => contractTag(crisis, id)).filter((t) => t && t.route.targets && !t.route.targets.stages);
  const roundsOf = (t, p) => (arc ? ARC.targetsOf(t, p).rounds : crisisTargetRounds(t.route, p));
  return html`<div class="cc-seedpanel">
    <div class="cc-seedpanel__code"><b class="num">${seedCode(seed)}</b>
      <button type="button" onClick=${() => copySeed(seed)}>复制</button>
      <span>${arc ? '弧光作战：同一种子 = 同样的出怪顺序和领袖；地图固定，商店、机变、策略奖励每局重新随机' : '同一种子 + 同一组指标 + 同样的 BAN 地图 = 同一张地图和同样的敌人'}</span></div>
    ${error ? html`<p class="cc-seedpanel__err">读取开局信息失败：${error}</p>` : !p ? html`<p class="cc-seedpanel__wait">正在读取开局信息…</p>` : html`
      <div class="cc-seedpanel__meta"><span>地图<b>${p.stage || p.stageId}</b></span>${arc ? null : html`<span>特训敌人<b>${(p.factions || []).map(typeName).join('、')}</b></span>`}
        <span>领袖<b>${bossName(p.leader)}${p.second ? ` / ${bossName(p.second)}` : ''}</b></span><span>隐秘核心<b>${bossName(p.hidden)}</b></span></div>
      <ol class="cc-seedpanel__rounds">${(p.picks || []).map((x, r) => (x ? html`<li key=${r} class=${r >= 14 ? 'is-boss' : ''}>
        <em>${ROUND_NAME(r)}</em><span class="cc-seedpanel__type">${arc ? x.name : typeName(x.type)}</span>
        <img src=${faceUrl(x.key)} alt="" /><b>${p.names?.[x.key] || x.key}</b><small>${arc && x.mix ? `穿插 ${[x.mix.normal, x.mix.elite].filter(Boolean).map((k) => p.names?.[k] || k).join('、')}` : `精英 ${p.names?.[x.elite] || x.elite}`}</small></li>` : null))}</ol>
      ${routes.length ? html`<div class="cc-seedpanel__targets">${routes.map((t) => {
        const rs = roundsOf(t, p);
        return html`<span key=${t.id} class=${rs.length ? '' : 'is-none'}>${t.name}：${rs.length ? rs.map(ROUND_NAME).join('、') : '本局无目标'}</span>`;
      })}</div>` : null}`}
    ${host ? html`<div class="cc-seedpanel__host">
      <input type="text" maxlength="12" placeholder="粘贴其他博士的种子码" value=${text} onInput=${(e) => setText(e.currentTarget.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (parsed?.seed) apply(parsed.seed); } }} />
      <button type="button" disabled=${busy || !parsed?.seed} onClick=${() => apply(parsed.seed)}>换成这个</button>
      <button type="button" disabled=${busy} onClick=${() => apply(randomSeed())}>随机换一个</button>
      <small>${text ? (parsed.seed ? `种子有效 · ${seedCode(parsed.seed)}` : parsed.error) : '换种子后，其他博士需要重新准备'}</small>
    </div>` : html`<small class="cc-seedpanel__note">只有房主可以更换种子。</small>`}
  </div>`;
}

/** Rows of a contract's tags with their texts (the effects column's tooltip). */
export function CrisisTagRows({ crisis, full = false }) {
  if (!crisis || !Array.isArray(crisis.tags)) return null;
  const mode = crisis.mode === 'quad' ? 'quad' : 'solo';
  const tags = crisis.tags.map((id) => contractTag(crisis, id)).filter(Boolean);
  const long = !full && tags.length > 12;
  return html`<div class=${`cc-tagrows${long ? ' is-long' : ''}${full ? ' is-full' : ''}`}>
    ${tags.map((t) => html`<div key=${t.id} class=${'cc-tagrows__row' + (isMixed(t) ? ' is-mixed' : '')}><${Glyph} tag=${t} /><b>${t.name}${isMixed(t) ? html`<em class="cc-mixed">混合</em>` : null}</b>${long ? null : html`<span>${effectText(t, mode)}</span>`}</div>`)}
  </div>`;
}

/**
 * The shop bar's contract line (m.private.crisis): what this prep has left of the contract's quotas, and — under 主次协定 /
 * 四方异盟 — the core bond chip that names the player's core (g.crisisCore) until the end of round `coreBy`.
 */
export function CrisisShopLine({ priv, expanded = true, onToggle }) {
  const cx = priv?.crisis;
  const [open, setOpen] = useState(false);
  const players = useStore((s) => s.match?.public?.players || null);
  if (!cx) return null;
  const parts = [];
  if (Number.isInteger(cx.o3SavesLeft)) parts.push(['保命', `${cx.o3SavesLeft}/1`]);
  if (Number.isInteger(cx.refreshLeft)) parts.push(['刷新', cx.refreshLeft]);
  if (Number.isInteger(cx.actionsLeft)) parts.push(['操作', cx.actionsLeft]);
  if (Number.isInteger(cx.consumablesLeft)) parts.push(['消耗品', cx.consumablesLeft]);
  if (Number.isInteger(cx.movesLeft)) parts.push(['调整', cx.movesLeft]);
  if (cx.deferredOffers) parts.push(['延期奖励', cx.deferredOffers]);
  const coreMode = cx.coreMode || null;
  // 重燃作战: the 开局种子 (a click copies it), this round's 承压位 (U1) and 悬赏 elite (R4) — server crisisPrivate
  const seed = isSeed(cx.seed) ? cx.seed : null;
  const pressure = cx.pressure?.playerId ? cx.pressure : null, bounty = cx.bounty?.key ? cx.bounty : null;
  if (!parts.length && !cx.frozenFunds && !coreMode && !seed && !pressure && !bounty) return null;
  const nameOf = (pid) => (Array.isArray(players) ? players.find((p) => p.playerId === pid)?.name : null) || '队友';
  const bondName = (id) => data.lookup?.('bonds', id)?.name || id;
  // every core bond of the mode (off ones left out), the ones with members first
  const counts = new Map((Array.isArray(priv.bonds) ? priv.bonds : []).map((b) => [b.bondId, b]));
  const all = data.get?.('bonds');
  const cores = !coreMode ? [] : Object.values(all && typeof all === 'object' ? all : {})
    .filter((r) => r && r.isCore && r.bondId && !counts.get(r.bondId)?.off)
    .map((r) => ({ bondId: r.bondId, count: counts.get(r.bondId)?.count || 0 }))
    .sort((x, y) => y.count - x.count);
  const pick = (id) => {
    setOpen(false);
    net.request('g.crisisCore', { bondId: id }).then(() => toast(`核心盟约：${bondName(id)}`, 'info')).catch((e) => toast(e?.message || String(e), 'warn'));
  };
  const coreTip = coreMode === 'main' ? '主次协定：主核心盟约的层数不受削减，其他核心盟约层数获取量降低'
    : '四方异盟：只有登记的核心盟约能达到高阶人数档（队友不可重复），其他核心盟约最高只到基础档';
  return html`<span class=${`cc-shopline ${expanded ? 'is-expanded' : 'is-minimized'}`} title="危机合约：本休整期剩余次数">
    <button type="button" class="cc-shopline__toggle" aria-expanded=${expanded} aria-label=${expanded?'折叠合约信息':'展开合约信息'} onClick=${() => {onToggle?.();setOpen(false);}}><b>合约</b><span aria-hidden="true">${expanded?'收起 ▾':'展开 ▴'}</span></button>
    ${expanded ? html`<span class="cc-shopline__body">${parts.map(([k, v]) => html`<span key=${k}>${k}<i class=${`num${v === 0 ? ' is-out' : ''}`}>${v}</i></span>`)}
    ${cx.frozenFunds ? html`<span class="is-freeze">资本冻结</span>` : null}
    ${pressure ? html`<span class=${'cc-shopline__press' + (pressure.me ? ' is-me' : '')} title="分线承压：该博士的原战区本回合第20秒追加2名精英位敌人，不提供奖励">承压<i>${pressure.me ? '你' : nameOf(pressure.playerId)}</i></span>` : null}
    ${bounty ? html`<span class="cc-shopline__bounty" title="破阵悬赏：本回合被标记的精英，生命增加25%；首次击倒后，在场干员各获得10点技力并回复10%最大生命"><img src=${faceUrl(bounty.key)} alt="" />悬赏<i>${data.lookup?.('enemies', bounty.key)?.name || bounty.key}</i></span>` : null}
    ${seed ? html`<button type="button" class="cc-shopline__seed" title=${cx.season === 'arc' ? '开局种子（点击复制）：同一种子 = 同样的出怪顺序和领袖' : '开局种子（点击复制）：同一种子 + 同一组指标 + 同样的 BAN 地图 = 同一张地图和同样的敌人'} onClick=${() => copySeed(seed)}>种子<i class="num">${seedCode(seed)}</i></button>` : null}
    ${coreMode ? html`<span class="cc-shopline__core">
      <button type="button" class=${cx.core ? '' : 'is-unset'} title=${`${coreTip}。第 ${cx.coreBy} 回合结束前可更改，未指定时自动选择层数最高的核心盟约`} onClick=${() => setOpen((v) => !v)}>
        核心 <i>${cx.core ? bondName(cx.core) : '未指定'}</i></button>
      ${open ? html`<span class="cc-shopline__menu" role="menu">${cores.length
        ? cores.map((b) => html`<button key=${b.bondId} type="button" role="menuitem" class=${b.bondId === cx.core ? 'is-on' : ''} onClick=${() => pick(b.bondId)}>${bondName(b.bondId)}<i class="num">${b.count}</i></button>`)
        : html`<em>场上还没有核心盟约的干员</em>`}</span>` : null}
    </span>` : null}
    </span>` : null}
  </span>`;
}

/** 重燃作战: the 开局种子 to the clipboard (a toast either way: the code is in it). */
function copySeed(seed) {
  const code = seedCode(seed);
  const done = () => toast(`已复制开局种子 ${code}`, 'info'), fail = () => toast(`复制失败，请手动记下种子 ${code}`, 'warn');
  try { navigator.clipboard.writeText(code).then(done, fail); } catch { fail(); }
}

/** Read the room/server contract, never the selection page's pending picks. */
export function CrisisTagButton({ crisis }) {
  if (!crisis || !Array.isArray(crisis.tags)) return null;
  const seed = isSeed(crisis.seed) ? crisis.seed : null;
  const show = () => alertDialog({ title: '本局词条', micro: `${MODES[crisis.mode] || '合约'} · 指标总计 ${crisis.total}${seed ? ` · 开局种子 ${seedCode(seed)}` : ''}`, okText: '关闭',
    text: html`<div>${seed ? html`<button type="button" class="cc-tags-seed" onClick=${() => copySeed(seed)}>复制开局种子 <b class="num">${seedCode(seed)}</b></button>` : null}<${CrisisTagRows} crisis=${crisis} full=${true} /></div>` });
  return html`<button type="button" class="cc-tags-button" onClick=${show}>本局词条 · ${crisis.tags.length}</button>`;
}

/** Only the current authoritative private contract can require a designation. */
export function needsCrisisCore(pub, priv) {
  const cx = priv?.crisis;
  return pub?.phase === 'PREP' && pub.round >= (cx?.coreBy || 3) && !!cx?.coreMode && !cx.core && !priv?.ready;
}

export function CrisisCorePrompt({ pub, priv }) {
  const required = needsCrisisCore(pub, priv);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setOpen(required); setError(''); }, [required, pub?.round]);
  useEffect(() => {
    const show = () => { if (required) setOpen(true); };
    window.addEventListener('sp-crisis-core-required', show);
    return () => window.removeEventListener('sp-crisis-core-required', show);
  }, [required]);
  if (!required || !open) return null;
  const all = data.get?.('bonds');
  const counts = new Map((priv.bonds || []).map(b => [b.bondId, b.count || 0]));
  const cores = Object.values(all && typeof all === 'object' ? all : {}).filter(b => b?.isCore && b.bondId)
    .sort((a,b) => (counts.get(b.bondId)||0) - (counts.get(a.bondId)||0));
  const pick = async id => {
    if (busy) return;
    setBusy(true); setError('');
    try { await net.request('g.crisisCore', { bondId:id }); setOpen(false); }
    catch (e) { setError(e?.message || '选择失败，请重试'); }
    finally { setBusy(false); }
  };
  const coreMode = priv.crisis.coreMode;
  const rule = coreMode === 'main' ? '主次协定：主核心盟约的层数不受削减，其他核心盟约层数获取量降低。'
    : coreMode === 'register' ? '四方异盟：只有登记的核心盟约能达到高阶人数档，不能与队友重复选择。'
    : '主次协定：主核心盟约的层数不受削减，其他核心盟约层数获取量降低。四方异盟：只有登记的核心盟约能达到高阶人数档，不能与队友重复选择。';
  return html`<${Modal} open=${true} title="请选择核心盟约" micro=${`危机合约 · 第 ${pub.round} 回合`} width="8rem" onClose=${() => setOpen(false)}>
    <p>${rule}选择后才能准备；本回合结束后锁定。${coreMode === 'main' ? '' : '队友已登记的核心盟约无法再选（会提示失败，请换一个）。'}未选择时，本回合结束会自动登记层数最高的核心盟约——请确认它是你阵容的主力盟约。</p>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.12rem;max-height:45vh;overflow:auto;padding:.1rem">
      ${cores.map(b => html`<button key=${b.bondId} type="button" class="cc-tags-button" disabled=${busy} onClick=${() => pick(b.bondId)}>${b.name || b.bondId} · ${counts.get(b.bondId)||0}人</button>`)}
    </div>
    ${error ? html`<p role="alert" style="color:#f88">${error}</p>` : null}
    ${!cores.length ? html`<p>正在读取盟约数据，请稍候。</p>` : null}
  <//>`;
}
