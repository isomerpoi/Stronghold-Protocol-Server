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
      if (cell.handle?.ready) continue;
      const alpha = Math.max(0, Math.min(1, (now - at + 0.05) / 0.22, (cell.until - now) / 0.35));
      const polygon = corners.flatMap(([dx, dy]) => {
        const p = cam.project(x + dx, y + dy, z);
        return [p.x, p.y];
      });
      const center = cam.project(x, y, z);
      g.lineStyle(Math.max(1, center.s * 0.016), 0xe84d27, alpha * 0.36);
      g.beginFill(0xa83122, alpha * 0.40).drawPolygon(polygon).endFill();
      for (let i = 0; i < 4; i++) {
        const phase = ((now - at) * (0.65 + i * 0.06) + i * 0.29 + x * 0.17 + y * 0.41) % 1;
        const dx = -0.34 + i * 0.19 + phase * 0.08;
        const dy = -0.33 + phase * 0.55;
        const p = cam.project(x + dx, y + dy, z);
        const q = cam.project(x + dx + 0.10, y + dy + 0.14, z);
        const glow = Math.sin(phase * Math.PI) * alpha;
        g.lineStyle(Math.max(1, center.s * 0.04), 0xff4a1a, glow * 0.45);
        g.moveTo(p.x, p.y).lineTo(q.x, q.y);
        g.lineStyle(Math.max(1, center.s * 0.012), 0xffc16a, glow * 0.88);
        g.moveTo((p.x + q.x) / 2, (p.y + q.y) / 2).lineTo(q.x, q.y);
      }
    }
  }
}
