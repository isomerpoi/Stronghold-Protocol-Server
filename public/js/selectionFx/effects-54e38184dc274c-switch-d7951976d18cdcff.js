const styles = {
  am_doloris: { tint: 0xf3a58d, pale: 0xffefd6, shape: 'heal', spin: -.95 },
  am_amoris: { tint: 0xed65af, pale: 0xffd2e9, shape: 'slash', spin: 1.3 },
  am_timoris: { tint: 0x6fd7a0, pale: 0xd0ffea, shape: 'bolt', spin: 1.05 },
  am_oblivionis: { tint: 0x859eff, pale: 0xe3ecff, shape: 'note', spin: .85 },
  mortis: { tint: 0xb383ef, pale: 0xf0dfff, shape: 'slash', spin: -1.35 },
  makoto: { tint: 0x47b8f1, pale: 0xd3f5ff, shape: 'slash', spin: 1.45 },
};
const orpheus = { tint: 0xf5b975, pale: 0xffedc3, shape: 'bolt', spin: -.92 };
const TAU = 2 * Math.PI;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const lerp = (a, b, t) => a + (b - a) * t;
const tileKey = (r, c) => r + ':' + c;

// Thin strokes and low-opacity halos make up the effect. All geometry scales with the camera.
function glow(g, x, y, radius, squash, color, alpha) {
  g.lineStyle(0);
  for (const [size, intensity] of [[1,.11],[.77,.15],[.54,.20],[.32,.25],[.15,.28]]) {
    g.beginFill(color, alpha * intensity);
    g.drawEllipse(x, y, radius * size, radius * size * squash).endFill();
  }
}

function line(g, a, b, width, color, alpha) {
  g.lineStyle(width, color, alpha).moveTo(a.x, a.y).lineTo(b.x, b.y);
}

function ribbon(g, points, width, style, alpha) {
  for (let i = 1; i < points.length; i++) {
    const progress = i / points.length;
    const taper = Math.max(.08, Math.sin(Math.PI * progress) ** .7);
    line(g, points[i - 1], points[i], width * taper * 2.8, style.tint, alpha * .13);
    line(g, points[i - 1], points[i], width * taper, style.tint, alpha * .72);
    line(g, points[i - 1], points[i], width * taper * .27, style.pale, alpha * .87);
  }
}

function burst(g, p, style, t, power, kind) {
  const heal = kind === 'heal';
  const intense = kind === 'critical';
  const radius = p.s * (intense ? .64 : power ? .49 : .36);
  const alpha = (1 - t) ** 1.4;
  glow(g, p.x, p.y, radius * (.65 + t), .76, style.tint, alpha);
  glow(g, p.x, p.y, radius * .32, .82, style.pale, alpha * .95);
  for (let i = 0; i < (power ? 8 : 5); i++) {
    const a = TAU * i / (power ? 8 : 5) + .4;
    const x = Math.cos(a), y = Math.sin(a);
    const distance = radius * (.18 + Math.sqrt(t) * (.7 + (i % 3) * .22));
    const rise = heal ? radius * t * 1.65 : 0;
    const b = { x: p.x + x * distance, y: p.y + y * distance - rise };
    const a0 = { x: b.x - x * radius * .33, y: b.y - y * radius * .33 + (heal ? radius * .23 : 0) };
    line(g, a0, b, Math.max(1, p.s * .021), style.pale, alpha);
    if (power) glow(g, b.x, b.y, p.s * .064, 1, style.tint, alpha * .9);
  }
}

export class SelectionEffects {
  constructor(front, ground, camera, heightAt, unit) {
    Object.assign(this, { front, ground, camera, heightAt, unit });
    this.fields = new Map();
    this.cues = [];
  }

  personaFlash(x,y,form,now) {
    const style = form==='doll3p2'||form==='doll1' ? orpheus : styles.makoto;
    this.push('cast',style,now,.62,x,y,{power:true});
  }

  push(kind, style, start, dur, x, y, extra) {
    if (this.cues.length >= 120) this.cues.shift();
    this.cues.push({ kind, style, start, dur, x, y, ...extra });
  }

  receive(kind, x, y, event, now, late = 0) {
    const match = /^skchr_(.+)_([123])$/.exec(event?.skill ?? '');
    if (!match || !Object.hasOwn(styles, match[1]) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const style = match[1] === 'makoto' && event.mask === 'orpheus' ? orpheus : styles[match[1]];
    const owner = event.src ?? event.id;
    if (kind === 'packField' || kind === 'packMask') {
      this.fields.delete(owner);
      const duration = Number(event.dur) - late;
      if (event.on === false || !Number.isFinite(duration) || duration <= 0) return true;
      const tiles = Array.isArray(event.tiles)
        ? event.tiles.filter(p => Number.isInteger(p?.[0]) && Number.isInteger(p?.[1])).slice(0, 64) : [];
      const anchors = tiles.filter(([row, col]) => Math.hypot(col - x, row - y) >= .85);
      // Sample a few positions only. Tile membership constrains the haze without drawing the grid.
      const stride = Math.max(1, Math.ceil(anchors.length / 5));
      this.fields.set(owner, {
        x, y, tiles, anchors: anchors.filter((_, i) => i % stride === 0),
        footprint: new Set(tiles.map(([row, col]) => tileKey(row, col))), style,
        start: now - late, end: now + duration, brief: duration + late < 1.2, mask: kind === 'packMask',
      });
      if (!late && !(kind==='packMask' && match[1]==='makoto')) this.push('cast', style, now, .61, x, y, { power: kind === 'packMask' });
      return true;
    }
    if (late) return true;
    const unit = this.unit(owner);
    const sx = Number.isFinite(event.sx) ? event.sx : unit?.x ?? x;
    const sy = Number.isFinite(event.sy) ? event.sy : unit?.y ?? y;
    const power = !!(event.enhanced || event.mask);
    if (kind === 'packAttack') {
      const shape = event.heal ? 'bolt' : style.shape;
      const time = shape === 'slash' ? .24 : .26 + Math.min(.20, Math.hypot(x - sx, y - sy) * .064);
      this.push(shape, style, now, time, sx, sy, { tx: x, ty: y, power });
      return true;
    }
    if (kind !== 'packImpact') return false;
    if (event.enhanced && event.skill === 'skchr_am_oblivionis_1' && !event.heal) {
      for (let i = 0; i < 8; i++) {
        const start = now + i * .053;
        const duration = .32 + i * .019;
        this.push('note', style, start, duration, sx, sy, {
          tx: x, ty: y, bend: ((i % 4) - 1.5) * .28,
          lift: .35 + (i % 3) * .21, voice: i, power: true,
        });
      }
    }
    this.push(event.heal ? 'heal' : 'hit', style, now, power ? .38 : .24, x, y, {
      power, critical: event.weakness || event.phase === 'debuff',
    });
    return true;
  }

  project(x, y, up = 0) {
    return this.camera().project(x, y, this.heightAt(Math.round(y), Math.round(x)) + up);
  }

  draw(now) {
    this.front.clear();
    this.ground.clear();
    for (const [owner, field] of this.fields) {
      if (now >= field.end) this.fields.delete(owner);
      else this.drawField(field, now);
    }
    this.cues = this.cues.filter(cue => {
      const t = (now - cue.start) / cue.dur;
      if (t >= 1) return false;
      if (t >= 0) this.drawCue(cue, t);
      return true;
    });
  }

  drawField(field, now) {
    const g = this.ground;
    const time = now - field.start;
    const fade = clamp(time * 9 + .12, 0, 1) * clamp((field.end - now) * 4, 0, 1);
    const pulse = .79 + Math.sin(time * 4) * .21;
    const style = field.style;
    const p = this.project(field.x, field.y, .07);
    const radius = p.s * (field.mask ? .85 : field.brief ? .51 : .69);
    glow(g, p.x, p.y, radius * 1.26, .49, style.tint, fade * pulse * .85);
    glow(g, p.x, p.y, radius * .55, .52, style.pale, fade * pulse * .45);

    // Orbit close to the caster and leave the map's own tile markings readable.
    const phase = time * style.spin;
    for (let branch = 0; branch < 2; branch++) {
      const path = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        const a = phase + branch * Math.PI + u * 1.76;
        const r = radius * (.55 + branch * .15 + u * .24);
        path.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r * .47 });
      }
      ribbon(g, path, Math.max(1, p.s * .029), style, fade * (.63 + branch * .17));
    }
    let i = 0;
    for (const [row, col] of (field.brief ? [] : field.anchors)) {
      const cycle = (time * .73 + i++ * .39) % 1;
      const x = lerp(col - .23, col + .20, cycle);
      const y = row + Math.sin(i * 2.17) * .26;
      if (!field.footprint.has(tileKey(Math.round(y), Math.round(x)))) continue;
      const mote = this.project(x, y, .05 + cycle * .18);
      const opacity = Math.sin(Math.PI * cycle) * fade;
      glow(g, mote.x, mote.y, mote.s * .18, .64, style.tint, opacity * .87);
      glow(g, mote.x, mote.y, mote.s * .049, .93, style.pale, opacity);
    }
  }

  drawCue(cue, t) {
    const { kind, style } = cue;
    const g = this.front;
    const fade = (1 - t) ** .68;
    if (kind === 'note' || kind === 'bolt') {
      const dx = cue.tx - cue.x, dy = cue.ty - cue.y, len = Math.hypot(dx, dy) || 1;
      const position = u => {
        const arc = Math.sin(Math.PI * u);
        const bend = (cue.bend || 0) * arc;
        return this.project(cue.x + dx * u - dy / len * bend, cue.y + dy * u + dx / len * bend,
          .47 + arc * (cue.lift ?? .27));
      };
      const p = position(t);
      const path = [];
      for (let i = 0; i <= 10; i++) path.push(position(lerp(Math.max(0, t - .45), t, i / 10)));
      const size = Math.max(2.5, p.s * (cue.power ? .112 : .075));
      ribbon(g, path, size * .60, style, fade);
      glow(g, p.x, p.y, size * 2.35, .89, style.tint, fade);
      if (kind === 'note') {
        const top = { x: p.x + size * .48, y: p.y - size * 1.74 };
        line(g, { x: top.x, y:p.y }, top, size * .27, style.pale, fade);
        g.lineStyle(size * .21, style.pale, fade)
          .moveTo(top.x, top.y).quadraticCurveTo(top.x + size * .64, top.y, top.x + size * .87, top.y + size * .62);
        g.lineStyle(0).beginFill(style.pale, fade).drawEllipse(p.x, p.y, size * .69, size * .46).endFill();
        if (Number.isInteger(cue.voice) && t > .82) {
          const impact = position(1);
          glow(g, impact.x, impact.y, size * (1.35 + t), .86, style.pale, fade * 1.8);
        }
      } else {
        glow(g, p.x, p.y, size * 1.10, .78, style.pale, fade);
      }
      return;
    }

    if (kind === 'slash') {
      const start = this.project(cue.x, cue.y, .48), target = this.project(cue.tx, cue.ty, .48);
      const direction = Math.atan2(target.y - start.y, target.x - start.x);
      const p = { x: lerp(start.x, target.x, .66), y: lerp(start.y, target.y, .66) };
      const size = start.s * (cue.power ? .72 : .55);
      const path = [];
      for (let i = 0; i <= 18; i++) {
        const u = i / 18, a = direction - 1.26 + u * 2.5 + t * .69;
        path.push({ x: p.x + size * Math.cos(a), y: p.y + size * Math.sin(a) * .83 });
      }
      ribbon(g, path, size * .15, style, fade);
      const tip = path[Math.floor(path.length * .60)];
      glow(g, tip.x, tip.y, size * .5, .73, style.pale, fade * .86);
      return;
    }

    const p = this.project(cue.x, cue.y, kind === 'cast' ? .27 : .47);
    if (kind === 'cast') {
      const size = p.s * (.53 + t * .67);
      glow(g, p.x, p.y, size * 1.38, .48, style.tint, fade);
      for (let i = 0; i < 7; i++) {
        const phase = i * TAU / 7 + t * style.spin * 2;
        const x = p.x + Math.cos(phase) * size, y = p.y + Math.sin(phase) * size * .45 - t * p.s * .41;
        line(g, { x: x - Math.sin(phase) * size * .17, y: y + p.s * .16 }, { x, y },
          Math.max(1, p.s * .027), style.pale, fade * .87);
        glow(g, x, y, p.s * .09, 1, style.tint, fade);
      }
    } else {
      burst(g, p, style, t, cue.power, cue.critical ? 'critical' : kind);
    }
  }

  clearOwner(owner) { this.fields.delete(owner); }

  clear() {
    this.fields.clear();
    this.cues.length = 0;
    this.front.clear();
    this.ground.clear();
  }
}
