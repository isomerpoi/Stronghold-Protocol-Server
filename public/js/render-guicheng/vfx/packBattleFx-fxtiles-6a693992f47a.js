import { drawPackFx, prtsCue } from '/js/render-guicheng/vfx/packPrtsFx-edbd09b50a99.js';

const COLORS = {
  am_doloris: 0xf8bf69, am_amoris: 0xf9889e, am_timoris: 0x7fdddc,
  am_oblivionis: 0x9aa7ff, mortis: 0xa5dfb3, makoto: 0x9ac5ff,
};

function packColor(skill, heal) {
  if (heal) return 0x87ecb6;
  const name = /^skchr_(.+)_[123]$/.exec(skill)?.[1];
  return COLORS[name] ?? 0x9ac5ff;
}

// Both particle containers share the built-in atlas. Add one original glyph to
// a free frame once, so a volley of notes still uses the existing pool and batch.
function noteFrame(fx) {
  const key = 'packNote';
  if (fx.tex?.[key]) return key;
  if (!fx.atlas?.canvas || !fx.P?.Rectangle || !fx.P?.Texture) return 'spark';
  const { canvas, base, tex } = fx.atlas;
  const x = canvas.width - 64, y = canvas.height - 128, side = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx || x < 0 || y < 0 || Object.values(tex).some(({ frame: f }) => f &&
    x < f.x + f.width && x + side > f.x && y < f.y + f.height && y + side > f.y)) return 'spark';
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  for (const [a, b] of [[19, 45], [40, 39]]) {
    ctx.beginPath();
    ctx.ellipse(a, b, 7, 5, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(a + 6, b - 1);
    ctx.lineTo(a + 6, b - 25);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(25, 20);
  ctx.lineTo(46, 14);
  ctx.stroke();
  ctx.restore();
  tex[key] = new fx.P.Texture(base, new fx.P.Rectangle(x, y, side, side));
  base.update();
  return key;
}

function validPoint(p) {
  return Number.isFinite(p?.x) && Number.isFinite(p.y);
}

function projectBody(fx, point) {
  if (point.v && fx._chest) return fx._chest(point.v, {});
  if (point.info && fx._chest) return fx._chest(point, {});
  return fx.ctx.cam().project(point.x, point.y, (point.z || 0) + (point.hover || 0) + 0.5);
}

export function drawPackAttack(fx, skill, source, target, ex = {}) {
  const { skin, mask, heal, enhanced } = ex;
  // 初华's heal launch shares its attack cue. S3 form and skin choose the
  // corresponding persona and texture metadata when present.
  const cue = prtsCue(skill, 'basicCast', mask, skin) ?? prtsCue(skill, 'cast', mask, skin);
  if (!cue || !validPoint(source)) return false;
  const color = packColor(skill, heal);
  const start = projectBody(fx, source);
  const sx = start.x, sy = start.y, size = start.s;
  const rate = fx._ts();
  const distance = validPoint(target) ? Math.hypot(target.x - source.x, target.y - source.y) : 0;
  const shoots = distance > 0.55 && (heal || distance > 1.5 || ['chorus', 'harp', 'moon', 'chain'].includes(cue.shape));
  fx.particle('glow', sx, sy, { tint: color, life: 0.36 / rate, s0: size / 144, s1: size / 192, a0: 0.7, a1: 0 });
  if (!shoots) {
    if (heal || cue.shape === 'drum' || !distance) {
      fx.ring(source.x, source.y, (source.z || 0) + (source.hover || 0), 0.16, 0.72, color, 0.48 / rate, 'shock');
    } else {
      const t = projectBody(fx, target);
      const swing = Math.atan2(t.y - sy, t.x - sx);
      const scale = size / 112;
      fx.particle('slash', sx + (t.x - sx) * 0.42, sy + (t.y - sy) * 0.42, {
        tint: color, life: 0.45 / rate, rot: swing + Math.PI / 2,
        s0: scale * 0.52, s1: scale * 0.94, a0: 0.95, a1: 0,
      });
    }
    return true;
  }

  const end = projectBody(fx, target);
  const dx = end.x - sx, dy = end.y - sy;
  const length = Math.hypot(dx, dy);
  const nx = length > 0.01 ? -dy / length : 0, ny = length > 0.01 ? dx / length : 0;
  const flight = Math.max(0.18, Math.min(distance * 0.15, 0.68)) / rate;
  const note = noteFrame(fx);
  const count = fx.quality === 'low' ? 2 : enhanced ? 4 : 3;
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * size * 0.21;
    const head = 0.56 + (i / Math.max(1, count - 1)) * 0.44;
    const x = sx + dx * 0.08 + nx * offset, y = sy + dy * 0.08 + ny * offset;
    const vx = dx * head / flight, vy = dy * head / flight;
    const scale = size / 235 * (enhanced ? 1.2 : 1);
    fx.particle(note, x, y, {
      tint: color, vx, vy, life: flight, s0: scale, s1: scale * 0.82, a0: 0.98, a1: 0.18, fadeIn: 0.022,
    });
    if (fx.rich) fx.particle('streak', x, y, {
      tint: color, vx, vy, life: flight, rot: Math.atan2(dy, dx), anchorX: 1, sx: 3.2,
      s0: scale * 0.28, s1: scale * 0.16, a0: 0.66, a1: 0.07, fadeIn: 0.03,
    });
  }
  return true;
}

export function drawPackImpact(fx, skill, at, ex) {
  const painted = drawPackFx(fx, skill, at, ex);
  if (!painted || ex.heal || ex.phase === 'debuff') return painted;
  const p = projectBody(fx, at);
  const scale = p.s / 125 * (ex.enhanced ? 1.16 : 0.82);
  fx.particle('flare', p.x, p.y, {
    tint: packColor(skill, false), life: 0.36 / fx._ts(), s0: scale * 0.54, s1: scale * 1.12,
    rot: -0.42, a0: 0.96, a1: 0,
  });
  return true;
}

export function clearPackField(fx, owner) {
  if (owner == null) return;
  const flashes = fx.tileFlashes;
  if (!flashes) return;
  for (let i = flashes.length - 1; i >= 0; i--) {
    if (flashes[i].packOwner === owner) flashes.splice(i, 1);
  }
}

export function drawPackField(fx, ex) {
  const owner = ex.src ?? ex.id;
  if (ex.on === false) { clearPackField(fx, owner); return; }
  if (!Number.isFinite(ex.dur) || ex.dur <= 0 || !Array.isArray(ex.tiles) || !ex.tiles.length) return;
  const cue = prtsCue(ex.skill, 'field', ex.mask, ex.skin) ?? prtsCue(ex.skill, 'cast', ex.mask, ex.skin);
  if (!cue) return;
  const rect = fx.ctx.fieldRect?.();
  const tiles = [];
  const seen = new Set();
  for (const t of ex.tiles) {
    if (!Array.isArray(t) || !Number.isInteger(t[0]) || !Number.isInteger(t[1])) continue;
    const [r, c] = t;
    if (rect && (r < rect.r0 || r > rect.r1 || c < rect.c0 || c > rect.c1)) continue;
    const key = `${r}/${c}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tiles.push([r, c]);
  }
  if (!tiles.length) return;
  clearPackField(fx, owner);
  // Reuse world-space tile flashes rather than painting a screen overlay.
  // Split larger fields at the existing FxSystem's per-flash tile budget.
  const dur = Math.max(0.24, ex.dur / fx._ts());
  const color = packColor(ex.skill, ex.mask === 'orpheus');
  for (let i = 0; i < tiles.length; i += 60) {
    fx.tileFlash(tiles.slice(i, i + 60), color, dur);
    const flash = fx.tileFlashes?.at(-1);
    if (flash) flash.packOwner = owner;
  }
}
