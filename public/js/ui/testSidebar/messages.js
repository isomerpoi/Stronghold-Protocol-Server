import {addMessages,hasMessage} from '/client-shared/i18n.js';

// Existing language packs keep their own wording. zh is the source language.
const rows = [
  ['测试面板','Test panel','測試面板'],['测试','Test','測試'],['状态','Status','狀態'],
  ['目标生命','Life points','目標生命'],['领袖生命','Leader HP','領袖生命'],['队伍生命','Team life','隊伍生命'],
  ['无限资金','Unlimited funds','無限資金'],['跳到回合','Jump to round','跳到回合'],
  ['本回合结束后生效','Takes effect after this round','本回合結束後生效'],
  ['第 {n} 回合','Round {n}','第 {n} 回合'],['机变','Adaptation','機變'],['领袖','Leader','領袖'],['隐藏回合','Hidden round','隱藏回合'],
  ['干员','Operators','幹員'],['装备','Equipment','裝備'],['盟约','Pacts','盟約'],['木桩','Target','木樁'],
  ['木桩测伤','Damage test','木樁測傷'],['关闭木桩','Disable target','關閉木樁'],
  ['从下一场战斗开始生效','Starts with your next battle','從下一場戰鬥開始生效'],
  ['只有木桩','Target only','只有木樁'],['木桩和本回合敌人','Target and round enemies','木樁和本回合敵人'],
  ['已用时间','Elapsed','已用時間'],['总伤害','Damage','總傷害'],['总 DPS','Total DPS','總 DPS'],['结束战斗','End battle','結束戰鬥'],
  ['重置统计','Reset readings','重置統計'],['下回合','Next round','下回合'],['收起','Collapse','收起'],
  ['搜索干员','Search operators','搜尋幹員'],['搜索装备','Search equipment','搜尋裝備'],['搜索盟约','Search pacts','搜尋盟約'],
  ['没有匹配结果','No matches','沒有符合的結果'],['职业','Class','職業'],['品阶','Tier','品階'],['费用','Cost','費用'],
  ['1 张','One copy','1 張'],['直接给精锐','Grant elite','直接給精銳'],['类型','Type','類型'],
  ['需服务器更新','Requires a server update','需伺服器更新'],['战斗中，结束后可修改','Editable after this battle','戰鬥中，結束後可修改'],
  ['点得太快，请稍等一下','Please wait a moment','點得太快，請稍等一下'],
  ['当前阶段不能改，结束后再试','Try again after this phase','當前階段不能改，結束後再試'],
  ['当前没有操作权限','You cannot use this control','當前沒有操作權限'],
  ['没有这个回合','Round unavailable','沒有這個回合'],['装备库存不足','Equipment is out of stock','裝備庫存不足'],
  ['操作未完成，请稍后再试','Please try again shortly','操作未完成，請稍後再試'],
  ['先锋','Vanguard','先鋒'],['近卫','Guard','近衛'],['重装','Defender','重裝'],['狙击','Sniper','狙擊'],
  ['术师','Caster','術師'],['医疗','Medic','醫療'],['辅助','Supporter','輔助'],['特种','Specialist','特種'],
  ['赋予盟约','Pact grant','賦予盟約'],['套装','Set','套裝'],['属性','Stats','屬性'],['经济','Economy','經濟'],
  ['技力','Skill points','技力'],['招募','Recruitment','招募'],['攻击','Attack','攻擊'],['生存','Survival','生存']
];
for (const [language,column] of [['en',1],['zh-TW',2]]) {
  const missing=rows.filter(row=>!hasMessage(row[0],language));
  if (missing.length) addMessages(language,Object.fromEntries(missing.map(row=>[row[0],row[column]])));
}
