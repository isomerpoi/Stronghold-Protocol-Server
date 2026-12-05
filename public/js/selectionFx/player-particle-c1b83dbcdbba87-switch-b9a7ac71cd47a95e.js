// Render the authored battle prefabs. The simulation owns targeting, skill state and timing.
import { prefetchBundle } from '/js/selectionFx/catalog-installed-38907973e7c3de.js';
import { selectNativeFx, selectPersonaChange } from '/js/selectionFx/bindings-particle-304d8a1c69670a.js';

const owners = {
  char_3001_doloris: 'am_doloris', char_4184_dolris: 'am_doloris',
  char_3002_amoris: 'am_amoris', char_4185_amoris: 'am_amoris',
  char_3003_timoris: 'am_timoris', char_4186_tmoris: 'am_timoris',
  char_3004_oblivionis: 'am_oblivionis', char_4182_oblvns: 'am_oblivionis',
  char_4183_mortis: 'mortis', char_4217_makoto: 'makoto',
};
const events = new Set(['packAttack', 'packImpact', 'packField', 'packMask']);
const lateStart = 0.6; // Same battle-time window as OfficialFx.spawn.
const noteSkill = 'skchr_am_oblivionis_1';

// The default and P3R Front skeletons mark ChangeEnd/OnAttack at 0.8 s.
// Their preceding ChangeBegin is a separate clip. Neither Back skeleton has
// that sequence, so the change cue starts when the new pose is selected.
function personaCueDelay(actor, form, previous, late) {
  if (form === 'doll3p2' && actor?.has?.('Doll_Skill_3_P1toP2_ChangeEnd')) {
    const begin = 'Doll_Skill_3_P1toP2_ChangeBegin';
    const lead = !late && actor.has(begin) ? actor.dur(begin) : 0;
    return lead + 0.8;
  }
  if (form === 'doll3p1' && !previous && !late && actor?.has?.('SwitchOut') &&
      actor.has('Doll_Skill_3_P1_SwitchIn')) return actor.dur('SwitchOut');
  return 0;
}

export class NativePackPlayer {
  constructor(ofx, point, heightAt, view, onFieldReady) {
    Object.assign(this, { ofx, point, heightAt, view, onFieldReady });
    this.warmed = new Map();
    this.fields = new Map();
    this.personas = new Map();
    this.shots = [];
    this.attacks = new Map();
    this.flights = [];
  }

  warmPick(pick, skin, selectedSkill) {
    const owner = owners[pick?.charId];
    if (!owner) return;
    if (selectedSkill) return this.warm(selectedSkill, skin);
    // Some prep slots arrive before their full room record. Sakiko's saved slots
    // are [1, 3, 2] in 0.3.3; the slot index alone is not the skill ID.
    if (Number.isInteger(pick.skillIndex)) {
      const number = owner === 'am_oblivionis' ? [1, 3, 2][pick.skillIndex] : pick.skillIndex + 1;
      if (number) return this.warm(`skchr_${owner}_${number}`, skin);
    }
    const { stem } = selectNativeFx(`skchr_${owner}_1`, null, skin, false);
    prefetchBundle(stem);
    if (skin) prefetchBundle(stem + '-skin');
  }

  warm(skill, skin) {
    const half = this.ofx.lite;
    const id = `${skill}/${skin ?? ''}/${half}`;
    if (this.warmed.has(id)) return this.warmed.get(id);
    const keys = new Set();
    const masks = skill?.startsWith('skchr_makoto_') ? ['thanatos', 'orpheus'] : [null];
    for (const mask of masks) for (const [left, back] of [[false,false],[true,false],[false,true]]) {
      const fx = selectNativeFx(skill, mask, skin, left, back);
      if (!fx) continue;
      const { stem, ...roles } = fx;
      for (const key of Object.values(roles).flat()) if (typeof key === 'string') keys.add(key);
    }
    if (!keys.size) return;
    const pending = Promise.all([...keys].map(key =>
      this.ofx.lib.preload([key], { half }).then(() => {
        if (this.ofx.active && this.ofx.lite === half) this.ofx.warm([key]);
      })
    )).catch(() => this.warmed.delete(id));
    this.warmed.set(id, pending);
    return pending;
  }

  ready(key) {
    const lib = this.ofx.lib;
    const def = key && lib.def(key);
    return !!def && def.textures.every(texture => {
      const id = `${texture}|${this.ofx.lite ? 1 : 0}`;
      return !lib.url('fx/tex', texture) || lib.onGpu.has(id) || !!lib.images.get(id);
    });
  }

  place(x, y, lift = 0, left = false) {
    const base = this.heightAt(Math.round(y), Math.round(x));
    return { pos: this.point(null, null, { x, y, z: base + lift }), groundZ: -base, mirror: left };
  }

  play(key, placement, owner, loop = false, skip = 0) {
    if (!this.ofx.active || !this.ready(key)) return null;
    return this.ofx.spawn(key, placement, { owner, loop, skip, battleForeground: !loop });
  }

  shot(key, placement, owner, began, now, phaseBound = false) {
    if (!key || now - began > lateStart) return;
    if (this.ofx.active && this.ready(key)) {
      this.play(key, placement, owner, false, now - began);
    } else {
      this.shots.push({ key, placement, owner, began, phaseBound });
    }
  }

  startField(owner, field, now) {
    for (const layer of field.layers) {
      if (layer.follow) {
        const unit = this.view(owner);
        if (unit && Number.isFinite(unit.x) && Number.isFinite(unit.y)) {
          layer.placement = this.place(unit.x, unit.y, .31, unit.dir === 'LEFT');
          layer.handle?.place(layer.placement);
        }
      }
      if (!layer.handle) {
        layer.handle = this.play(layer.key, layer.placement, owner, true, Math.min(1, now - field.began));
        if (layer.handle && !field.started) {
          field.started = true;
          this.onFieldReady?.(owner);
        }
      }
    }
  }

  receive(type, x, y, event, now, late = 0) {
    if (!events.has(type) || !event || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const owner = event.src ?? event.id;
    const caster = this.view(owner);
    const dir = String(caster?.dir ?? event.dir ?? '').toUpperCase();
    const left = dir === 'LEFT';
    const skin = caster?.info?.skin ?? event.skin;
    const fx = selectNativeFx(event.skill, event.mask, skin, left, dir === 'UP');
    if (!fx) return false;
    this.warm(event.skill, skin);
    const sx = event.sx ?? caster?.x ?? x, sy = event.sy ?? caster?.y ?? y;
    const body = this.place(sx, sy, .31, left);
    const target = this.place(x, y, .37, left);
    const began = now - Math.max(0, late);
    if (type === 'packField' || type === 'packMask') {
      this.endField(owner);
      const end = began + Number(event.dur);
      if (event.on === false || !Number.isFinite(end) || end <= now) return true;
      const cue = this.personas.get(owner);
      if (type==='packMask' && cue?.pending) cue.cast=fx.cast;
      else if (!late) this.shot(fx.cast, body, owner, began, now, true);
      const layers = [];
      for (const key of new Set([fx.field, fx.field2].filter(Boolean))) {
        layers.push({ key, placement: this.place(sx, sy, 0, left) });
      }
      for (const key of new Set([fx.buff, fx.extraBuff].filter(Boolean))) {
        if (!layers.some(layer => layer.key === key)) layers.push({ key, placement: body, follow: true });
      }
      if (layers.length) {
        const field = { layers, began, end, started: false };
        this.fields.set(owner, field);
        this.startField(owner, field, now);
      }
      return true;
    }
    if (late > lateStart) return true;
    const enhanced = !!event.enhanced || (fx.stem === 'makoto' && !!event.mask);
    const targetId = event.target ?? event.id;
    const travel = .30 + Math.min(.24, Math.hypot(x - sx, y - sy) * .052);
    const flight = (key, start, hitAtEnd = null, attackIndex = 0) => {
      if (!key) return;
      this.flights.push({ key, owner, targetId, skill: event.skill, mask: event.mask,
        sx, sy, x, y, left, start, end: start + travel, hitAtEnd, attackIndex, handle: null });
    };
    const form = event.skill + '/' + (event.mask || '');
    let attack = this.attacks.get(owner);
    if (!attack || attack.form !== form) {
      attack = { form, index: -1, began: null, healing: new Map() };
      this.attacks.set(owner, attack);
    }
    const variant = (choices, index) => choices?.length ? choices[Math.max(0,index) % choices.length] : null;
    if (type === 'packAttack') {
      // Multi-target strikes in one battle tick belong to the same animation variant.
      const firstTarget = attack.began !== began;
      if (firstTarget) {
        ++attack.index;
        attack.began = began;
        const normal = variant(fx.normalCastVariants, attack.index) || fx.normalCast;
        const strike = event.heal && fx.healCast ? fx.healCast :
          enhanced ? variant(fx.strikeVariants, attack.index) || fx.strike : normal;
        const series = enhanced && !event.heal && fx.strikeSeries?.length ? fx.strikeSeries : [strike];
        for (const key of series) this.shot(key, body, owner, began, now, !!event.mask);
      }
      if (event.heal) attack.healing.set(targetId, began);
      const trail = enhanced ? fx.trails[0] : fx.normalTrail;
      if (!(event.skill === noteSkill && event.enhanced)) {
        const series = enhanced && fx.trailSeries?.length ? fx.trailSeries : [trail];
        for (const key of series) flight(key, began, null, attack.index);
      }
      return true;
    }

    // An impact belongs to one attack even when two missiles share a target.
    const matches = f => !f.hitAtEnd && f.owner === owner && f.targetId === targetId &&
      f.skill === event.skill && f.mask === event.mask;
    const landed = this.flights.find(matches);
    if (landed) {
      // One simulated hit can settle several authored emitters from the same launch.
      this.flights = this.flights.filter(f => {
        if (!matches(f) || f.attackIndex !== landed.attackIndex) return true;
        f.handle?.kill();
        return false;
      });
    }
    const strikeIndex = landed?.attackIndex ?? attack.index;
    const normalHit = variant(fx.normalHitVariants, strikeIndex) || fx.normalHit;
    if (event.skill === noteSkill && event.enhanced && !event.heal) {
      for (const [i, key] of fx.trails.entries()) flight(key, began + i * .053, fx.hit);
    } else {
      const key = event.heal ? fx.heal : event.phase === 'debuff' ? fx.weak :
        enhanced ? variant(fx.hitVariants, strikeIndex) || fx.hit : normalHit;
      if (event.heal) {
        // Some kits heal in onStart and do not publish a separate basic attack.
        const castAt = attack.healing.get(targetId);
        if (fx.healCast && (castAt == null || began-castAt > lateStart)) {
          this.shot(fx.healCast, body, owner, began, now, !!event.mask);
        }
        attack.healing.delete(targetId);
      }
      const series = !event.heal && event.phase !== 'debuff' && enhanced && fx.hitSeries?.length ? fx.hitSeries : [key];
      for (const part of series) this.shot(part, target, owner, began, now);
      if (event.weakness && !series.includes(fx.weak)) this.shot(fx.weak, target, owner, began, now);
    }
    return true;
  }

  // phase and packMask often arrive together. Queue one transition per actual form.
  changePersona(unit, form, previous, now, late = 0) {
    if (!unit || (form !== null && !['doll1','doll2','doll3p1','doll3p2'].includes(form))) return false;
    const state = this.personas.get(unit.id);
    if (state && state.form === form) return true;
    const left = unit.dir === 'LEFT' || unit.visFacing < 0;
    const key = selectPersonaChange(unit.info?.skin, left);
    const delay = personaCueDelay(unit.actor, form, state?.form ?? previous, late);
    this.personas.set(unit.id,{form,key,left,due:now-late+delay,pending:true});
    if (this.ofx.active && !this.ready(key)) this.ofx.lib.preload([key],{half:this.ofx.lite}).catch(()=>{});
    return true;
  }

  stepPersonas(now, native, enabled, audio, fallback) {
    for (const [owner,c] of this.personas) {
      if (!c.pending || now < c.due) continue;
      c.pending = false;
      const v = this.view(owner);
      if (!v || v.destroyed || now-c.due > lateStart) continue;
      audio?.personaSound?.(owner,c.form);
      if (!enabled) continue;
      const mirror = c.left && !c.key.includes('_l_p3r');
      const place = this.place(v.x,v.y,.24,mirror);
      const play = (key,at) => native && this.ofx.active && this.ready(key) &&
        this.ofx.spawn(key,at,{owner,important:true,battleForeground:true});
      // Never skip the change flash just because the texture is still loading.
      if (!play(c.key,place)) fallback.personaFlash(v.x,v.y,c.form,now);
      if (c.cast) play(c.cast,this.place(v.x,v.y,.31,c.left));
    }
  }

  step(now) {

    this.shots = this.shots.filter(shot => {
      const age = now - shot.began;
      if (age > lateStart) return false;
      if (!this.ofx.active || !this.ready(shot.key)) return true;
      this.play(shot.key, shot.placement, shot.owner, false, age);
      return false;
    });
    for (const [owner, field] of this.fields) {
      if (field.end <= now) this.endField(owner);
      else this.startField(owner, field, now);
    }
    this.flights = this.flights.filter(f => {
      const t = (now - f.start) / (f.end - f.start);
      if (t < 0) return true;
      if (t >= 1) {
        f.handle?.kill();
        if (f.hitAtEnd) this.shot(f.hitAtEnd, this.place(f.x, f.y, .37, f.left), f.owner, f.end, now);
        return false;
      }
      const destination = this.view(f.targetId);
      if (destination) { f.x = destination.x; f.y = destination.y; }
      const p = this.place(f.sx + (f.x - f.sx) * t, f.sy + (f.y - f.sy) * t, .37, f.left);
      if (f.handle) f.handle.place(p);
      else if (this.ofx.active && this.ready(f.key)) {
        f.handle = this.ofx.spawn(f.key, p, { owner: f.owner, loop: true, battleForeground: true, skip: now-f.start });
      }
      return true;
    });
  }

  endField(owner) {
    for (const layer of this.fields.get(owner)?.layers ?? []) layer.handle?.kill();
    this.fields.delete(owner);
    this.shots = this.shots.filter(shot => shot.owner !== owner || !shot.phaseBound);
  }

  clearOwner(owner) {
    this.personas.delete(owner);
    this.endField(owner);
    this.attacks.delete(owner);
    this.shots = this.shots.filter(shot => shot.owner !== owner);
    this.flights = this.flights.filter(f => {
      if (f.owner !== owner) return true;
      f.handle?.kill();
      return false;
    });
  }

  clear() {
    this.personas.clear();
    for (const owner of this.fields.keys()) this.endField(owner);
    for (const f of this.flights) f.handle?.kill();
    this.attacks.clear();
    this.shots.length = 0;
    this.flights.length = 0;
  }
}
