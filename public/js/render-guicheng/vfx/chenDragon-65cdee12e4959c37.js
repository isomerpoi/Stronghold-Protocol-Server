// The simulator moves this projectile itself. A single effect per caster keeps the
// prefab animation, particles and ribbons alive across samples and right-angle turns.
const TRAIL = 'chen3_skill_03_trail_01';
const SHIELD = 'chen3_shield_buff_01';
const HIT = 'chen3_skill_03_hit_04';
const HEAD = 'chenlong-296a6990';

export function chenDragons({ ofx, wiring, views, interp, heightAt, unitPoint, effectKey, directions }) {
  const active = new Map();
  let warmed = false;
  function warm() {
    if (warmed || !ofx.active || !ofx.lib.has(TRAIL)) return;
    warmed = true;
    ofx.lib.preload([TRAIL, HIT, SHIELD], { half: ofx.lite }).catch(() => { warmed = false; });
  }
  function place(x, y, yaw) {
    const z = heightAt(Math.round(y), Math.round(x));
    return { pos: unitPoint(null, null, { x, y, z }), groundZ: -z, yaw };
  }
  function end(id, immediate = false) {
    const w = active.get(id);
    if (!w) return;
    if (immediate) w.handle.kill();
    else w.handle.stop();
    active.delete(id);
  }
  // 寒暑觉知 grants one held evade, independently of the active skill.
  const shields = new Map();
  function drop(id) {
    shields.get(id)?.handle?.kill();
    shields.delete(id);
  }
  function shield(id, now, tracked) {
    const view = views.get(id);
    if (!view || !ofx.active || !ofx.lib.has(SHIELD)) return false;
    const appearance = wiring.appearance(view);
    const key = effectKey(appearance, SHIELD);
    if (shields.get(id)?.key === key) return true;
    drop(id);
    const state = { key, time: now, handle: null, tracked };
    shields.set(id, state);
    const spawn = () => {
      if (shields.get(id) !== state) return;
      const v = views.get(id);
      if (!v || v.alive === false || !ofx.active || !ofx.lib.def(key)) { drop(id); return; }
      state.handle = ofx.spawn(key, place(v.x, v.y, 0), { appearance, loop:true, battleForeground:true });
      if (!state.handle) drop(id);
    };
    if (ofx.lib.def(key)) spawn();
    else ofx.lib.preload([key], {half:ofx.lite}).then(spawn).catch(() => {
      if (shields.get(id) === state) drop(id);
    });
    return !!state.handle;
  }
  function clear() {
    for (const id of shields.keys()) drop(id);
    for (const id of active.keys()) end(id, true);
    warmed = false;
  }
  function receive(kind, x, y, extra, now) {
    if (kind === 'shield' && extra?.skill === 'chen3:evade') return shield(extra.id, now, !!extra.tracked);
    if (kind === 'chen3EvadeSpent') { drop(extra?.id); return true; }
    // Older matches report a dodge without distinguishing its source.
    if (kind === 'dodge' && !shields.get(extra?.id)?.tracked) drop(extra?.id);
    if (kind !== 'chen3Wave' && extra?.skill !== 'chen3:wave') return false;
    const id = extra?.id;
    if (id == null || !ofx.active || !Number.isFinite(x + y)) return false;
    const view = views.get(id), appearance = wiring.appearance(view);
    warm();
    if (kind === 'slash') {
      const key = effectKey(appearance, HIT);
      return !!(ofx.lib.def(key) && ofx.spawn(key, place(x, y, active.get(id)?.yaw || 0), { appearance, battleForeground: true }));
    }
    let dx = extra.dc, dy = extra.dr;
    if (kind === 'dash') {
      end(id, true);
      [dx, dy] = directions[view?.dir] || [];
    } else if (kind !== 'chen3Wave') return false;
    if (!Number.isFinite(dx + dy) || !(dx || dy)) return false;
    const yaw = Math.atan2(dy, dx);
    let w = active.get(id);
    if (!w?.handle.alive) {
      // Keep the old crescent if the client has no model or official FX are disabled.
      const key = effectKey(appearance, TRAIL);
      if (!ofx.lib.def(key) || (key === TRAIL && !ofx.lib.mesh(HEAD))) return false;
      const handle = ofx.spawn(key, place(x, y, yaw), { appearance, loop: true, battleForeground: true });
      if (!handle) return false;
      active.set(id, w = { handle });
    }
    Object.assign(w, { x, y, yaw, time: now, next: null });
    return true;
  }

  function step(now) {
    for (const [id, state] of shields) {
      const v = views.get(id);
      if (!ofx.active || !v || v.alive === false || now < state.time || state.handle?.alive === false) drop(id);
      else if (state.handle && Number.isFinite(v.x + v.y)) state.handle.place(place(v.x,v.y,0));
    }
    if (!active.size) return;
    // Read at most one future sample for each caster, without consuming events.
    // Segment origins restart at corners. Follow both legs instead of cutting diagonally.
    interp.forEachUpcoming(now, now + 0.25, (e, t) => {
      if (e[0] !== 'fx' || e[1] !== 'chen3Wave') return;
      const a = e[4], w = active.get(a?.id);
      if (!w || w.next || !Number.isFinite(a.fromX + a.fromY + a.dc + a.dr)) return;
      w.next = { x: e[2], y: e[3], cx: a.fromX, cy: a.fromY, yaw: Math.atan2(a.dr, a.dc), t };
    });
    for (const [id, w] of active) {
      // Reconnect, seeking and dropped events may omit the final skill-off notification.
      if (!ofx.active || now < w.time || views.get(id)?.alive === false) { end(id, true); continue; }
      if (now - w.time > 0.5) { end(id); continue; }
      let { x, y, yaw, next: n } = w;
      if (n && n.t > w.time) {
        const a = Math.hypot(n.cx - x, n.cy - y), b = Math.hypot(n.x - n.cx, n.y - n.cy);
        const dist = (a + b) * Math.min(1, (now - w.time) / (n.t - w.time));
        if (dist < a) {
          x += (n.cx - x) * dist / a;
          y += (n.cy - y) * dist / a;
        } else {
          const f = b ? (dist - a) / b : 0;
          x = n.cx + (n.x - n.cx) * f;
          y = n.cy + (n.y - n.cy) * f;
          yaw = n.yaw;
        }
      }
      w.handle.place(place(x, y, yaw));
    }
  }
  return { warm, receive, step, end, drop, clear };
}
