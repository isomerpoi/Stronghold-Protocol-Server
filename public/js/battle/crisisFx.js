// 危机合约 (shared/crisis.js): the field-wide moments of the contract's battle tags (server/sim/crisis.js fx tuples —
// crisisZone / crisisShell / crisisPulse / crisisSwap) as short notices over the battle on screen. Each kind at most
// once per 3 s (the zones and the shell come round every 12–30 s).
import { toast } from '/js/ui/toasts.js';

const TEXT = {
  zone: (x) => `火力错峰：${x.side === 'left' ? '左' : '右'}半区的我方单位造成伤害降低`,
  shell: (x) => `适应外壳：敌人受到的${x.type === 'phys' ? '物理' : '法术'}伤害降低`,
  heal: () => '医疗间歇：我方受到的治疗量降低',
  reserve: () => '第三梯队已抵达战场',
  leader2: () => '第二号令：副领袖登场',
  swap: () => '交叉追猎：领袖交换战区',
  items: () => '战地轮检：最高阶的两件装备暂时失效',
  chain: () => '双战区·锁链：一名领袖倒下，另一名攻击力提升',
  // 下半「重燃作战」
  revive: () => '复起延迟：被击倒干员的复活将在3秒后生效',
  overload: () => '循环超载：开局阶段干员自然技力回复加快，技能伤害降低',
  tired: () => '轮值支援：连续承接联防的博士，本场开局造成伤害降低',
  husk: () => '再生残响：傀儡在重生前被彻底击倒，周围敌人失去护盾，受到的伤害提高',
  riot: () => '暴动预告：囚犯在禁锢中被击倒，附近干员获得技力',
  expose: () => '强敌露隙：强敌完成技能，短时间内受到的伤害提高',
  mirror: () => '镜卫重燃：镜卫层数叠满，受到的伤害提高',
  mirrorMend: () => '镜卫重燃：镜卫连续5秒未受到伤害，防御回升',
  guards: (x) => `盾卫号召：盾卫被击倒，萨米受到的伤害提高${x.coop ? '（协作延长）' : ''}`,
  grail: () => '圣杯共担：圣杯被击倒，周围敌人受到的伤害提高',
  syncGap: () => '同步共鸣：两名领袖进度相差过大，领先的一名受到的伤害降低',
  syncEven: () => '同步共鸣：两名领袖进度接近，受到的伤害都提高',
  relay: () => '接力号令：第一名领袖的下一个技能立即就绪',
  breach: () => '双首破局：在场干员获得技力和护盾',
  breachAspd: () => '双首破局：两名领袖攻击速度提升',
  pressOrder: (x) => `拼场轮压：从第${x.from}秒起，两个拼场轮流被压制（先 b1 后 b2）`,
  press: () => '拼场轮压：本拼场的敌人攻击速度提升',
  windFlip: () => '风向突变：源石流发生装置反向，顺风与逆风互换',
  smokeOff: () => '烟幕中断：烟雾暂时消散，烟雾中的干员可被远程敌人选中',
  ebb: () => '潮汐回落：深水暂时退潮，对敌人不再生效',
  bountyOn: () => '破阵悬赏：被标记的精英已出现',
  bounty: () => '破阵悬赏：被标记的精英被击倒，在场干员获得技力并回复生命',
  lateHelp: () => '联防迟援：承接人的干员稍后入场，原有生命与技力保留',
  echoSp: () => '援护回响：上回合联防零漏怪，在场干员获得技力',
  echoGuard: () => '援护回响：上回合联防零漏怪，开局我方受到的伤害降低',
};
const last = new Map();

/** b.ev tuples of the battle on screen. */
export function crisisFx(list) {
  for (const x of list) {
    if (!Array.isArray(x) || x[0] !== 'fx' || typeof x[1] !== 'string' || !x[1].startsWith('crisis')) continue;
    const extra = x[4] && typeof x[4] === 'object' ? x[4] : {};
    const key = x[1] === 'crisisZone' ? 'zone' : x[1] === 'crisisShell' ? 'shell' : x[1] === 'crisisSwap' ? 'swap' : x[1] === 'crisisPulse' ? extra.kind : null;
    if (!key || !TEXT[key]) continue;
    const now = Date.now();
    if ((last.get(key) || 0) > now - 3000) continue;
    last.set(key, now);
    try { toast(TEXT[key](extra), 'warn'); } catch { /* no toast layer */ }
  }
}
