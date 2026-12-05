export class SakikoNotes {
  constructor(player, graphics, project, fallback) {
    this.player = player;
    this.graphics = graphics;
    this.project = project;
    this.fallback = fallback;
    this.owners = new Map();
  }

  receive(event, now, late, native) {
    if (event?.src == null || !Array.isArray(event.notes)) return;
    const owner = event.src;
    const sampleTime = now - Math.max(0, late);
    const stamp = this.owners.get(owner)?.time ?? -Infinity;
    if (sampleTime < stamp - 0.001 || late > 0.7) return;
    const old = this.owners.get(owner);
    const skin = this.player.view(owner)?.info?.skin ?? event.skin;
    const suffix = /(?:^|[@_/])avemujica(?:#|_)1$/i.test(skin || '') ? '_avemujica#1' : '';
    const trail = 'oblvns_talent_trail' + suffix;
    const hit = 'oblvns_attack_01_hit' + suffix;
    const notes = new Map();
    for (const row of event.notes) {
      const [id,x,y,vx,vy] = row;
      const prior = old?.notes.get(id);
      notes.set(id, { x,y,vx,vy,handle:prior?.handle ?? null });
    }
    for (const [id, note] of old?.notes || []) if (!notes.has(id)) note.handle?.kill();
    if (notes.size) this.owners.set(owner,{ time: sampleTime, trail, notes });
    else this.owners.delete(owner);
    for (const [,x,y] of event.hits || []) {
      if (native) this.player.shot(hit, this.player.place(x,y,.37), owner, sampleTime, now);
      else this.fallback.receive('packImpact',x,y,{ src: owner, skill: event.skill },now,late);
    }
  }

  step(now, native, enabled) {
    this.graphics.clear();
    if (!enabled) { this.clear(); return; }
    for (const [owner, record] of this.owners) {
      const age = Math.max(0,now - record.time);
      if (age > .7) { this.clearOwner(owner); continue; }
      const ahead = Math.min(.2, age);
      for (const note of record.notes.values()) {
        const x = note.x + note.vx * ahead, y = note.y + note.vy * ahead;
        if (native) {
          const place = this.player.place(x,y,.37,note.vx<0);
          if (note.handle?.alive === false) note.handle = null;
          if (!note.handle) note.handle = this.player.play(record.trail,place,owner,true);
          else note.handle.place(place);
          if (note.handle) continue;
        } else if (note.handle) {
          note.handle.kill();
          note.handle = null;
        }
        const p = this.project(x,y,.37), r = Math.max(2, p.s*.055);
        this.graphics.lineStyle(0).beginFill(0xb5c6ff,.95).drawEllipse(p.x,p.y,r,r*.72).endFill();
        this.graphics.lineStyle(Math.max(1,r*.38),0xe3ecff,.92).moveTo(p.x+r*.72,p.y)
          .lineTo(p.x+r*.72,p.y-r*2.5).lineTo(p.x+r*1.72,p.y-r*2.05);
      }
    }
  }

  clearOwner(owner) {
    for (const note of this.owners.get(owner)?.notes.values() || []) note.handle?.kill();
    this.owners.delete(owner);
  }

  clear() {
    for (const owner of this.owners.keys()) this.clearOwner(owner);
    this.graphics.clear();
  }
}
