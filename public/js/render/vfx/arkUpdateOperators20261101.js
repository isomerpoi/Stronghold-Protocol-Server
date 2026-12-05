// [PORT oxi-pkg] public/js/render/vfx/arkUpdateOperators20261101.js — 404 on live _v024. Body: exact excerpt
// integration/excerpts/render-state-functions.txt (source sha256 1b7350420be0…, lines 5–45). KEYS: fragments/fx-state-whitelist.oxi.json.
const KEYS = new Set(["oxi_buff_01", "oxi_skill_03_trail_01", "oxi_skill_03_hit_01"]);
export function clearArkOperatorFx20261101(w) {
  for (const state of w.arkOperatorFx20261101?.values() ?? []) state.handle?.stop();
  w.arkOperatorFx20261101?.clear();
}
export function emitArkOperatorFx20261101(w, kind, x, y, ex = {}) {
  if (kind !== 'arkOperatorFx') return false;
  const states = w.arkOperatorFx20261101 ??= new Map();
  const identity = `${ex.id}:${ex.effectId}`;
  if (ex.action === 'clearOwner') {
    for (const [id, state] of states) if (state.ownerId === ex.id && !state.surviveOwnerExit) { state.handle?.stop(); states.delete(id); }
    return true;
  }
  if (ex.action === 'stop') { states.get(identity)?.handle?.stop(); states.delete(identity); return true; }
  if (!w.ofx.active || !KEYS.has(ex.nativeKey) || !w.idx?.prefabs?.[ex.nativeKey]) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const owner = ex.surviveOwnerExit ? null : w.view(ex.id), target = ex.target != null ? w.view(ex.target) : null;
  const battleForeground = ex.nativeKey === 'oxi_skill_03_trail_01' || ex.nativeKey === 'oxi_skill_03_hit_01';
  if (!ex.loop && !ex.speed) return !!w.playOn(ex.nativeKey, target || { x, y, z: 0 }, { owner, battleForeground });
  states.get(identity)?.handle?.stop();
  const at = w.ofx.time, duration = Number.isFinite(ex.dur) ? Math.max(0.01, ex.dur) : Infinity;
  const state = { ownerId: ex.id, handle: null, surviveOwnerExit: !!ex.surviveOwnerExit };
  states.set(identity, state);
  state.handle = w.ofx.spawn(ex.nativeKey, { pos: [x - 10, y - 9, 0], groundZ: 0 }, {
    loop: true, owner, battleForeground,
    track: (fx) => {
      const elapsed = w.ofx.time - at;
      if (elapsed >= duration || owner?.destroyed || owner?.alive === false || target?.destroyed || target?.alive === false) {
        fx.stop(); if (states.get(identity) === state) states.delete(identity); return;
      }
      if (target && !ex.fixed) { fx.anchor[0] = target.x - 10; fx.anchor[1] = target.y - 9; }
      else if (ex.speed > 0) {
        fx.anchor[0] = x + (ex.dc || 0) * ex.speed * elapsed - 10;
        fx.anchor[1] = y + (ex.dr || 0) * ex.speed * elapsed - 9;
        fx.yaw = Math.atan2(ex.dr || 0, ex.dc || 0);
      }
    },
  });
  if (!state.handle) states.delete(identity);
  return !!state.handle;
}
