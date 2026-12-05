// server/sim/triggerEffect.js — the 「触发型效果」 state machine of 第三期 (char_4244_tocka 冻河; see
// _v3work/trigger-effect-spec.md).
//
// The official tables carry NO mechanical carrier for it: the name is a rich-text label (`<$ba.triggereffect>`), the
// numbers live in the skill / talent blackboards, and the behaviour is native client code (a Unity prefab plus the
// un-extracted battle/buff_template_data). The simulation tracks a mark per holder and source, with independent trigger
// faces, every number coming from the `params` the applying content passes (a kit assembles them from the blackboards).
// Nothing here knows about 冻河.
//
//   state      per-source records { source, params, appliedAt } live in a module-private WeakMap. This state never reaches
//              a snapshot, the wire or a data file: a replay reproduces it from the same event stream (no clock of its
//              own, no randomness — `battle.time` only)
//   faces      onHit      the holder is hit → a barrier (`shield_atk_scale × source ATK`, `shield_time` s) and the
//                          attacker is stunned `stun` s                    (S1「一无所有之人」)
//              onCastable the holder's skill becomes castable → `attack_speed` for `buff_duration`, and the state carries
//                          `autoCast` for the kit to act on               (S2「意欲呼啸之心」)
//              onTrigger  the effect is triggered → the source gains `sp` SP and heals one ally in its range
//                          (`heal_scale × source ATK`)                    (talent 1「夜的哑然」)
//              reapply    a holder is applied again → onTrigger once, then the marker is consumed
// Native single-use marks are scoped to their caster. Lower-level callers can still
// send a combined marker and trigger it explicitly.
//
// The four faces are exported through server/sim/content/support/index.js (`S.*`) — kits depend on that, not on this file.

/** Holder → marks keyed by the operator that applied them. */
const STATE = new WeakMap();

/** Buff keys this module owns (namespaced so content can tell them apart). */
export const TRIGGER_KEYS = Object.freeze({
  barrier: 'trigger:barrier',
  aspd: 'trigger:castable',
});

/** The `attack@` namespace of a blackboard: `{ attack@max_target, … }` → `{ max_target, … }` (T2 / S3 numbers). */
export function attackParamsOf(bb) {
  const out = {};
  for (const [k, v] of Object.entries(bb && typeof bb === 'object' ? bb : {})) {
    if (k.startsWith('attack@')) out[k.slice('attack@'.length)] = v;
  }
  return out;
}

/** Does a `bb` carry the trigger-effect numbers at all (a cheap content-side guard)? */
export const hasTriggerParams = (params) => !!(params && typeof params === 'object' && Object.keys(params).length);

/** Whether `unit` holds a trigger effect. */
function markOf(unit, source) {
  const marks = STATE.get(unit);
  return source === undefined ? marks?.values().next().value : marks?.get(source);
}
export const holdsTriggerEffect = (unit, source) => !!markOf(unit, source);

/** The marker of `unit` — `{ source, params, appliedAt }` — or null. */
export function triggerEffectOf(unit, source) {
  const st = markOf(unit, source);
  return st ? { source: st.source, params: st.params, appliedAt: st.appliedAt } : null;
}

/** SP a skill still needs (a passive / skillless unit answers 0 → "castable"). */
function giveSp(unit, amount) {
  const sk = unit && unit.skill;
  const n = Number(amount);
  if (!(n > 0) || !sk) return 0;
  if (sk.noSkill) return 0;
  if (sk.spCost > 0) return sk.gainSp(n, 'talent');
  else if (Number.isFinite(sk.maxCharges)) sk.charges = Math.min(sk.maxCharges, (sk.charges ?? 0) + n);
  return n;
}

/** The ally the source heals: the most injured ally inside the source's range (deterministic: hp ratio, then engine id). */
function healTargetOf(battle, source) {
  if (!battle || !source) return null;
  return battle.injuredAlliesInKeys(source.rangeKeys, source)
    .find(u => u.kind === 'op' && u.side === source.side && battle.allySelectable(u, source)) ?? null;
}

/**
 * The `onTrigger` face: the source gains `sp` SP and heals one ally in its range for `heal_scale × ATK`.
 * Called by `triggerEffect` and by content that triggers the effect itself (S3's transfer, a kit's own hook).
 * Returns `{ sp, healed }` — what actually happened (0 / null when nothing did).
 */
export function triggerOnTriggerFace(battle, marker) {
  if (!battle || !marker) return { sp: 0, healed: null };
  const source = marker.source;
  const p = marker.params || {};
  const face = p.onTrigger && typeof p.onTrigger === 'object' ? p.onTrigger : p;
  let sp = 0;
  if (source && source.alive && Number(face.sp) > 0) sp = giveSp(source, face.sp);
  let healed = null;
  const scale = Number(face.heal_scale);
  if (source && source.alive && scale > 0) {
    const target = healTargetOf(battle, source);
    if (target) {
      const amount = (source.s.atk || 0) * scale;
      if (amount > 0) {
        battle.heal({ source, target, amount });
        healed = target;
      }
    }
  }
  return { sp, healed };
}

/**
 * Trigger the effect on `unit` without changing who holds it: the `onTrigger` face, announced as a `triggerEffect`
 * event (content visuals / the kit's own state can hang on it).
 * @returns {{ sp: number, healed: object|null } | null} null when the unit holds nothing
 */
export function triggerEffect(battle, unit, reason = 'trigger', source) {
  const st = markOf(unit, source);
  if (!st) return null;
  const out = triggerOnTriggerFace(battle, st);
  if (battle && typeof battle.emit === 'function' && battle._hooks && battle._hooks.triggerEffect) {
    try { battle.emit('triggerEffect', { unit, source: st.source, reason, sp: out.sp, healed: out.healed }); } catch { /* content noise */ }
  }
  return out;
}

/** Remove the marker without triggering it. */
export function consumeTriggerEffect(battle, unit, reason = 'consume', source) {
  const st = markOf(unit, source);
  if (!st) return false;
  const marks = STATE.get(unit);
  marks.delete(st.source);
  if (!marks.size) STATE.delete(unit);
  if (battle && battle._hooks && battle._hooks.triggerEffectEnd) {
    try { battle.emit('triggerEffectEnd', { unit, source: st.source, reason }); } catch { /* content noise */ }
  }
  return true;
}

/**
 * Apply the effect to `target`. A target that already holds one is NOT stacked: the application triggers the effect once
 * and consumes the marker (`[ASSUMED]`, see the header). Content picks the targets (`max_target`, "not holding", the
 * transfer's SP-ratio rule stay in the kit).
 * @param {object} battle @param {{ source?: object|null, target?: object|null, params?: object|null }} opts
 */
export function applyTriggerEffect(battle, { source = null, target = null, params = null } = {}) {
  if (!battle || !target || !target.alive) return false;
  const p = params && typeof params === 'object' ? params : {};
  if (holdsTriggerEffect(target, source)) {
    triggerEffect(battle, target, 'reapply', source);
    consumeTriggerEffect(battle, target, 'reapply', source);
    return true;
  }
  let marks = STATE.get(target);
  if (!marks) { marks = new Map(); STATE.set(target, marks); }
  marks.set(source, { source, params: p, appliedAt: battle.time });
  if (battle._hooks && battle._hooks.triggerEffectApplied) {
    try { battle.emit('triggerEffectApplied', { unit: target, source, params: p }); } catch { /* content noise */ }
  }
  return true;
}

/**
 * The `onHit` face: `holder` was hit by `attacker` → a barrier of `shield_atk_scale × source ATK` for `shield_time` s and
 * `stun` s on the attacker. Content never calls this directly (the `damaged` hook below does); exported for tests and for
 * a kit that wants the same numbers on another trigger.
 */
export function triggerOnHitFace(battle, holder, attacker, source) {
  const st = markOf(holder, source);
  if (!st || !battle) return null;
  const p = st.params && st.params.onHit && typeof st.params.onHit === 'object' ? st.params.onHit : (st.params || {});
  const sourceAtk = (st.source && st.source.alive ? st.source.s : null)?.atk ?? 0;
  const scale = Number(p.shield_atk_scale);
  const time = Number(p.shield_time);
  const stun = Number(p.stun);
  const out = { shield: 0, stun: 0 };
  if (scale > 0 && sourceAtk > 0) {
    const amount = Math.max(holder.findBuff(TRIGGER_KEYS.barrier)?.shield ?? 0, sourceAtk * scale);
    battle.addBuff(holder, {
      key: TRIGGER_KEYS.barrier,
      shield: amount,
      interval: 1,
      onTick({ unit, buff }) { if (time > 0) { buff.shield = Math.max(0, buff.shield - amount / time); unit.markDirty(); } },
      duration: time > 0 ? time : Infinity,
      source: st.source ?? null,
      visible: true,
      refresh: 'replace',
      data: { triggerEffect: true },
    });
    out.shield = amount;
  }
  if (stun > 0 && attacker && attacker.alive && attacker.side !== holder.side) {
    const applied = battle.applyStatus(attacker, 'stun', { duration: stun, source: holder });
    out.stun = applied ? stun : 0;
  }
  return out;
}

/**
 * The `onCastable` face: the holder's skill is ready → `attack_speed` for `buff_duration` (and the state keeps carrying
 * `autoCast` for the kit). Called by content when it decides the moment has come (the engine has no castable hook yet).
 */
export function triggerCastable(battle, holder, source) {
  const st = markOf(holder, source);
  if (!st || !battle) return null;
  const p = st.params && st.params.onCastable && typeof st.params.onCastable === 'object' ? st.params.onCastable : null;
  if (!p) return null;
  const aspd = Number(p.attack_speed);
  const dur = Number(p.buff_duration);
  if (!(aspd > 0) || !(dur > 0)) return null;
  battle.addBuff(holder, {
    key: p.buffKey ?? TRIGGER_KEYS.aspd,
    mods: { aspd },
    duration: dur,
    source: st.source ?? null,
    visible: true,
    refresh: 'replace',
    data: { triggerEffect: true, autoCast: p.autoCast === true },
  });
  return { aspd, duration: dur, autoCast: p.autoCast === true };
}

/**
 * Wire the `onHit` face for this battle (one hook, installed by installContent; a battle whose content never applies an
 * effect does no work). The hook only reads a WeakMap entry — no clock, no randomness, no ordering of its own.
 */
export function installTriggerEffects(battle) {
  if (!battle || typeof battle.on !== 'function') return;
  battle.on('damaged', (ctx) => {
    const holder = ctx && ctx.target;
    if (!holder || !STATE.has(holder)) return;
    if (ctx.type === 'element' || ctx.type === 'elemental') return;
    for (const mark of [...STATE.get(holder).values()]) {
      if (!mark.params.onHit && !mark.params.shield_atk_scale) continue;
      triggerOnHitFace(battle, holder, ctx.source ?? null, mark.source);
      if (mark.params.once) {
        triggerEffect(battle, holder, 'hit', mark.source);
        consumeTriggerEffect(battle, holder, 'hit', mark.source);
      }
    }
  });
  battle.on('death', (ctx) => {
    const u = ctx && ctx.unit;
    if (u && STATE.has(u)) STATE.delete(u);
  });
}
