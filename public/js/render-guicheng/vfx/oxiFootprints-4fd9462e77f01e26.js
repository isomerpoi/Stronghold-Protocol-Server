const corners = [[-0.47, -0.47], [0.47, -0.47], [0.47, 0.47], [-0.47, 0.47]];

// Visuals are keyed by a caster and a board cell. A caster moving or changing facing never moves an existing footprint.
export class OxiFootprints {
  constructor(graphics, { cam, heightAt, fieldRect, native }) {
    this.graphics = graphics;
    this.cam = cam;
    this.heightAt = heightAt;
    this.fieldRect = fieldRect;
    this.native = native;
    this.cells = new Map();
  }

  remove(key, cell) {
    cell.handle?.kill();
    this.cells.delete(key);
  }

  clear() {
    for (const [key, cell] of this.cells) this.remove(key, cell);
    this.graphics.clear();
  }

  clearOwner(id) {
    for (const [key, cell] of this.cells) if (cell.id === id) this.remove(key, cell);
  }

  receive(x, y, extra, now, late = 0) {
    const { id, key, on, clear, dur } = extra || {};
    if (!Number.isInteger(id)) return;
    if (clear) { this.clearOwner(id); return; }
    const tag = `${id}:${key}`;
    const cell = this.cells.get(tag);
    if (on === false) { if (cell) this.remove(tag, cell); return; }
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isFinite(dur) || dur <= late) return;
    const r = this.fieldRect();
    if (!r || x < r.c0 || x > r.c1 || y < r.r0 || y > r.r1) return;
    if (cell) { cell.until = now - late + dur; return; }
    this.cells.set(tag, { id, x, y, at: now - late, until: now - late + dur, handle: null });
  }

  draw(now) {
    const g = this.graphics;
    g.clear();
    const cam = this.cam();
    for (const [key, cell] of this.cells) {
      if (now >= cell.until) { this.remove(key, cell); continue; }
      const { x, y, at } = cell;
      const z = (this.heightAt(y, x) || 0) + 0.018;
      if (!cell.handle?.alive && this.native) {
        cell.handle?.kill();
        cell.handle = this.native(x, y, z);
      }
      // The original flame is translucent. Keep a warm animated bed visible under
      // units and on light tiles, including while particles are loading or culled.
      const native = !!cell.handle?.ready;
      const alpha = Math.max(0, Math.min(1, (now - at + 0.05) / 0.22, (cell.until - now) / 0.35));
      const polygon = corners.flatMap(([dx, dy]) => {
        const p = cam.project(x + dx, y + dy, z);
        return [p.x, p.y];
      });
      const center = cam.project(x, y, z);
      const pulse=0.5+0.5*Math.sin((now-at)*6+x*1.7+y);
      const scale=Number.isFinite(center.s)?center.s:Math.hypot(cam.project(x+1,y,z).x-center.x,cam.project(x+1,y,z).y-center.y);
      g.lineStyle(Math.max(1, scale * 0.016), 0xff6728, alpha * (0.4+0.12*pulse));
      g.beginFill(0xa72b0b, alpha * (native ? 0.32 : 0.48)).drawPolygon(polygon).endFill();
      g.lineStyle(0);
      g.beginFill(0xff6414,alpha*(0.18+0.12*pulse)).drawEllipse(center.x,center.y,scale*0.36,scale*0.20).endFill();
      for (let i = 0; i < (native ? 3 : 6); i++) {
        const phase = ((now - at) * (0.65 + i * 0.06) + i * 0.29 + x * 0.17 + y * 0.41) % 1;
        const dx = -0.3 + (i%3)*0.27 + 0.06*Math.sin(phase*6+i);
        const dy = (i<3 ? -0.17 : 0.17) + phase * 0.06;
        const p = cam.project(x + dx, y + dy, z);
        const q = cam.project(x + dx + 0.07*Math.sin(phase*8+i), y + dy, z + 0.16 + phase*0.48);
        const glow = Math.sin(phase * Math.PI) * alpha;
        if (!native) {
          g.lineStyle(0);
          const w=scale*(0.04+0.06*glow);
          g.beginFill(0xff4c0c,glow*0.79).drawPolygon([p.x-w,p.y,p.x-w*0.7,(p.y+q.y)/2,q.x,q.y,p.x+w,p.y]).endFill();
          g.beginFill(0xffd15b,glow*0.93).drawPolygon([p.x-w*0.44,p.y,(q.x+p.x)/2,p.y*0.55+q.y*0.45,p.x+w*0.44,p.y]).endFill();
        }
        g.lineStyle(Math.max(1, scale * 0.04), 0xff4a1a, glow * 0.45);
        g.moveTo(p.x, p.y).lineTo(q.x, q.y);
        g.lineStyle(Math.max(1, scale * 0.012), 0xffc16a, glow * 0.88);
        g.moveTo((p.x + q.x) / 2, (p.y + q.y) / 2).lineTo(q.x, q.y);
      }
    }
  }
}
