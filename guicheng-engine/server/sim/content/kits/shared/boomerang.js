import { canTargetEnemy } from '../../../targeting.js';

// Launch the actual loopshooter projectile for each subsequent hit. Prefer untouched targets,
// then allow a return to an earlier victim when only two enemies are in range.
export function bounceBoomerang(ctx, jumps, radius, speed) {
  const { battle, unit } = ctx;
  const hit = new Set(ctx.target ? [ctx.target] : []);
  let on = ctx.target, x = ctx.x, y = ctx.y, left = jumps;
  const next = () => {
    if (left <= 0 || !ctx.home()) { ctx.comeBack(x, y); return; }
    const cands = battle.foesInRadius(x, y, radius).filter((e) => e !== on && canTargetEnemy(unit, e, ctx.profile));
    if (!cands.length) { ctx.comeBack(x, y); return; }
    const d2 = (e) => (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
    cands.sort((a, b) => (hit.has(a) ? 1 : 0) - (hit.has(b) ? 1 : 0) || d2(a) - d2(b) || a.spawnSeq - b.spawnSeq);
    const tgt = cands[0];
    left--;
    battle.addProjectile({ from: { x, y }, target: tgt, speed: speed, visual: 'boomerang', source: unit, hitDead: true,
      onHit: (c) => {
        x = c.x; y = c.y;
        on = c.target;
        if (c.target) { hit.add(c.target); ctx.hit(c.target, c.x, c.y); }
        next();
      } });
    battle.fx('bounce', { x, y, id: unit.id, target: tgt.id });
  };
  next();
}
