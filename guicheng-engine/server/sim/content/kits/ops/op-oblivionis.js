import { frontOf } from '../../../dir.js';
import { withBattleEffects } from '../shared/packEffects.js';
// workshop/ave-mujica/kits/chess_char_6_30_a.js — 丰川祥子/Oblivionis（颂乐人偶 mod）
// 领主 (WARRIOR lord): 近战, 远程攻击, 可同时攻击2名敌人, 物伤/法伤。
// S1 新月的苏醒 (charges ×2): 对范围内一名敌人依次演奏8个音符，造成依次递减的法术伤害。
// S2 满月的舞会 (toggle): 攻击力+atkMul、攻击速度+aspd，攻击变为造成法术伤害的二连击。
// S3 残月的余响 (duration): 攻击范围扩大，攻击变为造成 atk_scale 法伤的4连击。
// T1 颂乐音符: 「每存在一个音符，成员无视敌人 3% 防御 / 2% 法抗（最多 10 层）」需持续音符计数与成员判定，未实现。
// T2 毋畏遗忘: 「造成伤害时 Fever+3」由引擎侧盟约安装器（mod/ave-mujica）负责，本 kit 不重复。
// 模组 LOR-Y「无言的约定」: 「攻击范围内存在 2 名及以上敌人时攻击速度+12」由引擎 traitMods.js 读取
//   trait.moduleDesc + trait.bb.attack_speed 生效，无需 kit。
import { num, skillBbOf, talentBb } from '../shared/tier1.js';

const bandmates = new Set(['char_3001_doloris', 'char_3002_amoris', 'char_3003_timoris', 'char_3004_oblivionis', 'char_4183_mortis']);

const S1 = 'skchr_am_oblivionis_1';
const S2 = 'skchr_am_oblivionis_3'; // 满月的舞会 (图标 am_oblivionis_3)
const S3 = 'skchr_am_oblivionis_2'; // 残月的余响 (图标 am_oblivionis_2)

const build = (bb, chess) => {
  const b1 = skillBbOf(chess, S1);
  const b2 = skillBbOf(chess, S2);
  const b3 = skillBbOf(chess, S3);
  const scales = Array.isArray(b1.scales) && b1.scales.length ? b1.scales : [0.5, 0.46, 0.38, 0.29, 0.21, 0.17, 0.08, 0.03];
  const s1 = {
    kind: 'charges',
    charges: num(b1.charges, 2),
    trigger: 'NEVER', // Only the kit's two-charge condition automates this MANUAL skill.
    onStart({ battle, unit }) {
      const list = battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true });
      const e = list && list.length ? list[0] : null;
      if (!e || !e.alive) return;
      for (const sc of scales) {
        if (!e.alive) break;
        battle.dealDamage(unit, e, { amount: unit.s.atk * sc, type: 'arts', isSkill: true, canDodge: false, tags: ['skill', 'am:oblivionis'] });
      }
    },
  };
  const s2 = {
    kind: 'toggle',
    mods: { atkMul: num(b2.atkMul, 1.4), aspd: num(b2.aspd, 60) },
    attack: { hits: Math.max(1, Math.floor(num(b2.hits, 2))), dmgType: 'arts', atkScale: 1 },
  };
  const s3 = {
    kind: 'duration',
    duration: num(b3.duration, 25),
    targeting: { rangeExtend: Math.max(1, Math.floor(num(b3.rangeExtend, 1))) },
    attack: { hits: Math.max(1, Math.floor(num(b3.hits, 4))), dmgType: 'arts', atkScale: num(b3.atk_scale, 1.4) },
  };
  return {
    skill: s1,
    skills: { [S1]: s1, [S2]: s2, [S3]: s3 },
    install(battle, unit) {
      const skill = unit.skill;
      if (skill?.id !== S1) return;
      battle.on('tick', () => {
        if (skill.charges < skill.maxCharges || skill.active || !unit.canAct) return;
        if (unit.s.flags.silence || unit.s.flags.noSkill) return;
        // The skill has no manual controls in this mode. Keep a full charge ready until the notes have a target.
        if (!battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true }).length) return;
        skill.activate('FULL_CHARGES');
      }, { owner: unit });
    },
    talents: [{ install(battle, unit) {
      const note = talentBb(chess, 0);
      const def = num(note.def_penetrate_ratio, num(note.def_pen));
      const res = num(note.magic_resist_penetrate_ratio, num(note.res_pen));
      const limit = num(note.max_cnt, num(note.max_stack));
      const linger = num(note.delay, 1);
      if (!(limit > 0)) return;
      const raised = note.max_cnt > 0;
      const notes = [];
      // Display free notes from their simulation coordinates. Targeted attacks already own a projectile.
      let noteId = 0, nextSync = 0, showing = false;
      const publishNotes = (hits = [], force = false) => {
        if (!battle.recordEvents) return;
        const active = notes.filter(n => n.free);
        if (!showing && !active.length && !hits.length) return;
        if (!force && active.length && !hits.length && battle.time < nextSync) return;
        const rows = active.map(n => {
          let vx = n.dc * 1.3, vy = n.dr * 1.3;
          if (n.target) {
            const dx = n.target.x - n.x, dy = n.target.y - n.y;
            const d = Math.hypot(dx, dy);
            const step = d > 0 ? Math.min(2, d / 0.1) / d : 0;
            vx = dx * step; vy = dy * step;
          }
          return [n.visualId, n.x, n.y, vx, vy].map((v, i) => i ? Math.round(v * 1000) / 1000 : v);
        });
        battle.fx('packTalentNotes', { src: unit.id, skin: unit.skin, skill: unit.skill?.id, x: unit.x, y: unit.y, notes: rows, hits });
        showing = active.length > 0;
        nextSync = battle.time + 0.2;
      };
      const push = (note) => {
        if (note.free) note.visualId = ++noteId;
        const evicted = notes.length >= limit ? notes.shift() : null;
        notes.push(note);
        if (note.free || evicted?.free) publishNotes([], true);
      };
      const update = () => {
        if (!unit.alive || !unit.deployed) { notes.length = 0; publishNotes(); return; }
        const hits = [];
        for (let i = notes.length - 1; i >= 0; i--) {
          const n = notes[i];
          if (!n.free) {
            if (!n.target.alive || battle.time >= n.expires) notes.splice(i, 1);
            continue;
          }
          const distance = n.target && Math.hypot(n.target.x - n.x, n.target.y - n.y);
          if (n.target?.alive && !n.target.hidden && distance <= 0.2) {
            battle.dealDamage(unit, n.target, { amount: n.amount, type: n.type, isAttack: true, isSkill: n.skill,
              calculation: 'precomputed', tags: ['attack', 'am:oblivionis:note'] });
            if (battle.recordEvents) hits.push([n.visualId, n.target.x, n.target.y]);
            notes.splice(i, 1);
            continue;
          }
          if (!n.target?.alive || n.target.hidden) {
            n.target = battle.foesInColliderRadius(n.x, n.y, 1).filter(t => t.alive && !t.hidden)
              .sort((a, b) => Math.hypot(a.x - n.x, a.y - n.y) - Math.hypot(b.x - n.x, b.y - n.y))[0];
          }
          if (n.target) {
            const dx = n.target.x - n.x, dy = n.target.y - n.y;
            const length = Math.hypot(dx, dy) || 1;
            n.x += dx / length * Math.min(0.2, length);
            n.y += dy / length * Math.min(0.2, length);
          } else {
            n.x += n.dc * 0.13;
            n.y += n.dr * 0.13;
            const key = Math.round(n.y) * battle.grid.cols + Math.round(n.x);
            if (unit.rangeKeySet.has(key)) n.outAt = null;
            else if (n.outAt == null) n.outAt = battle.time;
            else if (battle.time - n.outAt >= linger) notes.splice(i, 1);
          }
        }
        publishNotes(hits);
      };
      battle.on('beforeAttack', ({ attacker, targets }) => {
        if (attacker !== unit) return;
        const target = targets.find(t => t?.alive && t.side === 'enemy');
        if (!target) return;
        push({ target, expires: battle.time + Math.max(0.15, Math.hypot(target.x - unit.x, target.y - unit.y) / 2) });
      }, { owner: unit });
      battle.every(0.1, update, { owner: unit });
      unit.profile.attackWithoutTarget = (b, u, profile) => {
        const [row, col] = frontOf(u.tileR, u.tileC, u.dir);
        if (!b.grid.inRect(row, col) || b.grid.tile(row, col).pass === 'NONE') return false;
        const scale = u.blocking.length || (raised && u.skill?.active) ? 1 : 0.8;
        push({ free: true, x: u.x, y: u.y, dc: col - u.tileC, dr: row - u.tileR, outAt: null,
          amount: u.s.atk * num(profile.atkScale, 1) * scale, type: profile.dmgType || 'phys', skill: !!profile.isSkill });
        return true;
      };
      battle.on('hit', ({ source, target, dmg }) => {
        if (!unit.alive || !unit.deployed || target?.side !== 'enemy' || !bandmates.has(source?.def?.charId)) return;
        dmg.defIgnorePct += notes.length * def;
        dmg.resIgnorePct += notes.length * res;
      }, { owner: unit });
      if (raised && unit.profile.rangedScale != null) {
        const base = unit.profile.rangedScale;
        battle.on('skillStart', ({ unit: caster }) => { if (caster === unit) unit.profile.rangedScale = 1; }, { owner: unit });
        battle.on('skillEnd', ({ unit: caster }) => { if (caster === unit) unit.profile.rangedScale = base; }, { owner: unit });
      }
    } }],
  };
};

export default { char_3004_oblivionis: withBattleEffects(build) };
