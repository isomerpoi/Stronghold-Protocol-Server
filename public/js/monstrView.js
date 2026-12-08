// Mon3tr. Keep the small effects in the same projected space as the body. A world-space
// circle projects onto the floor and cannot pass behind and in front of a Spine actor.
export const PROSTS = 'token_10050_monstr_prosts';
const MARK = 'monstrLandmark';
const TAU = Math.PI * 2;
export const isBoc = skin => /(?:^|[@_])boc[#_-]11$/i.test(skin || '');
const isCaster = info => info?.spine === 'char_4179_monstr' || info?.diy?.charId === 'char_4179_monstr';

// Older servers omit the source. Prefer the recipient's own seat when multiple
// Mon3trs share the field. New events always take precedence.
export function legacyCaster(infos, target) {
  const seat = infos.get(target)?.ownerId;
  let first;
  for (const u of infos.values()) {
    if (!isCaster(u)) continue;
    if (u.ownerId === seat) return u.id;
    first ??= u.id;
  }
  return first;
}

export function legacyProsts(info, infos, prep) {
  if (info.defId !== PROSTS) return;
  // Player-placed reconstructions have a piece uid. Only the S3 landmark is
  // spawned without one in battle. Prep previews can omit uids for both teams.
  if (!prep && info.uid == null && info.skillIndex === 2) info.form ??= MARK;
  for (const owner of infos.values()) {
    if (isCaster(owner) && owner.ownerId === info.ownerId) {
      info.skin ??= owner.skin;
      break;
    }
  }
}

export function prostsEntry(info, fallback) {
  if (info.form === MARK) return null;
  if (!isBoc(info.skin) && fallback) return fallback;
  const path = new URL('./monstr-art/' + (isBoc(info.skin) ? 'skin' : 'base'), import.meta.url).pathname;
  return {
    skel: path + '.skel', atlas: path + '.atlas', textures: [path + '.png'], fallback,
    anims: { idle: 'Idle', deploy: 'Start', die: 'Die', attack: { loop: 'Attack' } },
    animations: { Idle: 2, Start: 1, Die: 1, Attack: 4 / 3 },
  };
}

// Small shared transparent textures. Only sprite transforms change during a battle.
const cache = new WeakMap();
const sheets = new Map();

// The original spin emitters advance 39/42 and 60/65 of their sheets over
// 1 and 2 seconds. Walking every cell would briefly show empty padding.
export function crystalFrame(blue, seconds) {
  return blue ? Math.floor((seconds % 2) * 30) : Math.floor((seconds % 1) * 39);
}

function crystalSheet(P, blue) {
  if (typeof Image === 'undefined') return null;
  if (sheets.has(blue)) return sheets.get(blue);
  const frames = [];
  sheets.set(blue, frames);
  const file = blue ? 'char_monstr_skin_01_05.png' : 'monstr_crystal.png';
  const url = new URL('./monstr-art/' + file, import.meta.url).pathname;
  // The main PIXI asset resolver can still be initializing during the first
  // cast. These are plain PNG sheets and need no atlas or bundle lookup.
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => {
    const tex = P.Texture.from(image);
    const cols = blue ? 13 : 7, rows = blue ? 5 : 6;
    const w = tex.width / cols, h = tex.height / rows;
    for (let i = 0; i < (blue ? 60 : 39); i++) {
      const rect = new P.Rectangle((i % cols) * w + .5, Math.floor(i / cols) * h + .5, w - 1, h - 1);
      frames.push(new P.Texture(tex.baseTexture, rect));
    }
  };
  image.onerror = () => {
    // Source-only installs may lack the separate art pack. Keep the drawn marker.
    sheets.delete(blue);
  };
  image.src = url;
  return frames;
}

function sprite(P, layer, key, blue, width) {
  let bank = cache.get(P);
  if (!bank) cache.set(P, bank = new Map());
  const id = key + blue;
  if (!bank.has(id)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = key === 'shard' || key === 'plus' ? 64 : 192;
    const c = canvas.getContext('2d');
    c.translate(canvas.width / 2, canvas.height / 2);
    c.scale(canvas.width / 128, canvas.height / 128);
    paint(c, key, blue);
    bank.set(id, P.Texture.from(canvas));
  }
  const s = new P.Sprite(bank.get(id));
  s.anchor.set(.5);
  s.width = s.height = width;
  layer.addChild(s);
  return s;
}

function paint(c, key, blue) {
  function poly(color, ...pts) {
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  function glow(color) {
    const g = c.createRadialGradient(0, 0, 1, 0, 0, 63);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + '00');
    c.fillStyle = g;
    c.fillRect(-64, -64, 128, 128);
  }
  const dark = '#09131b', light = blue ? '#95ffff' : '#e6ff72';
  const mid = blue ? '#19cbce' : '#95c337', deep = blue ? '#114867' : '#486640';
  if (key === 'shard') {
    poly(dark, -63, 6, -13, -29, 59, -7, 17, 28);
    poly(mid, -55, 4, -14, -23, -21, 3);
    poly(blue ? '#207cae' : '#d2ff47', -14, -23, 8, -13, -21, 3);
    poly(deep, -42, 7, -8, 21, -18, 5);
    poly('#eeff9b', -4, 12, 16, 23, 48, -4, 12, -1);
    poly('#faffef', -16, -18, 1, -14, -12, -9);
    poly(mid, 12, -12, 46, -6, 18, -4);
  } else if (key === 'plus') {
    c.shadowColor = '#8ffc50'; c.shadowBlur = 4;
    for (const [r, w, color] of [[53, 16, '#224c37'], [49, 13, '#d9ff8d'], [46, 10, '#65ad48']]) {
      c.fillStyle = color;
      c.fillRect(-w, -r, 2*w, 2*r);
      c.fillRect(-r, -w, 2*r, 2*w);
    }
  } else if (key === 'glow') {
    glow(blue ? '#24baffbc' : '#d8ff5460');
  } else if (key === 'gem') {
    glow(blue ? '#40f5ffcc' : '#d8ff5488');
    poly(dark, 0, -59, 24, -18, 0, 59, -24, -18);
    poly(mid, 0, -53, -18, -21, 0, -24);
    poly(deep, 0, -53, 0, -24, 18, -21);
    poly('#ffffff', -1, -50, -12, -25, -1, -25);
    poly(light, -19, -15, -11, 8, -5, -15);
    poly(deep, -4, -14, 6, -14, 0, 1);
    poly(mid, 6, -14, 12, 4, 19, -15);
    poly(light, -10, 9, 0, 1, 11, 8, 0, 50);
    poly(deep, 0, 1, 10, 8, 0, 37);
    poly('#ffffff', -10, 9, -5, 10, 0, 47);
  } else if (key === 'pool') {
    glow(blue ? '#168fe566' : '#e1ff60fd');
    for (let i = 0; i < (blue ? 88 : 31); i++) {
      const a = blue ? i * TAU / 88 : i * 2.4;
      const r = blue ? (i % 3 ? 53 : 49) : 14 + i * 1.39;
      c.beginPath();
      c.arc(0, 0, r, a, a + (blue ? .045 : 1.7));
      c.lineWidth = blue ? 2.5 : 3;
      c.strokeStyle = blue ? (i % 7 ? '#55f9ffcd' : '#e2ffff') : (i % 2 ? '#e6fb7950' : '#43482565');
      c.stroke();
      if (blue && i % 4 === 0) {
        c.save(); c.rotate(a); c.fillStyle = '#67f9ffbc'; c.fillRect(38, 0, 11, 1); c.restore();
      }
    }
  } else if (key === 'holo') {
    glow('#178dffff');
    for (let i = 0; i < 16; i++) {
      const y = -56 + i * 4;
      c.strokeStyle = 'rgba(124,226,255,' + (.06 + i * .021) + ')';
      c.lineWidth = .8;
      c.beginPath(); c.moveTo(-39,y); c.lineTo(0,y+28); c.lineTo(39,y); c.stroke();
    }
    c.shadowColor = '#04fbff'; c.shadowBlur = 9;
    c.strokeStyle = '#cfffff'; c.lineWidth = 3.6;
    c.save(); c.translate(0,12); c.rotate(Math.PI/4); c.strokeRect(-18,-18,36,36); c.restore();
    c.lineWidth = 1.5;
    for (const x of [-9,-3,3,9]) {
      c.beginPath(); c.moveTo(x-2,8); c.lineTo(x+2,16); c.moveTo(x+2,8); c.lineTo(x-2,16); c.stroke();
    }
    c.fillStyle = '#efffff'; c.fillRect(-14,11,28,1);
  }
}

function layer(v, behind) {
  const obj = new v.P.Container();
  if (behind) v.root.addChildAt(obj, v.root.getChildIndex(v.body));
  else v.root.addChild(obj);
  return obj;
}

function orbit(v, blue) {
  const back = layer(v, true), front = layer(v, false);
  const shards = Array.from({ length: 6 }, () => sprite(v.P, front, 'shard', blue, blue ? .134 : .156));
  const plus = blue ? [] : [-1, 1, 0].map(() => sprite(v.P, front, 'plus', false, .13));
  return {
    update(t, healing, visible = true) {
      back.visible = front.visible = visible;
      if (!visible) return;
      const s = v.screen.s;
      back.scale.set(s); front.scale.set(s);
      // Body heights use screen tiles. Back arc at the chest, front arc above the knees.
      const waist = v.info.defId === PROSTS ? .46 : .53 * (v._headTiles || 1.18);
      for (let i = 0; i < shards.length; i++) {
        const shard = shards[i], a = t * 2.25 + i * TAU / shards.length;
        const depth = Math.sin(a), side = Math.cos(a);
        const parent = depth < 0 ? back : front;
        if (shard.parent !== parent) parent.addChild(shard);
        shard.position.set(.46 * side, -waist + .165 * depth + .018 * Math.sin(2*a + t));
        shard.rotation = .35 * side + .14 * Math.sin(3*a);
        shard.alpha = depth < 0 ? .83 : 1;
      }
      for (let i = 0; i < plus.length; i++) {
        const phase = (t * .69 + i / 3) % 1;
        const p = plus[i];
        p.visible = healing;
        p.position.set(i === 2 ? .03 : i ? .41 : -.41, -waist + .06 - phase * (i === 2 ? .75 : .48));
        p.alpha = Math.min(1, 5 * phase, 3 * (1 - phase));
      }
    },
    destroy() {
      for (const l of [back, front]) if (!l.destroyed) l.destroy({ children: true });
    },
  };
}

// The sim spawns a separate landmark at the old tile. The token's Skill_3 clip is
// empty in both skeletons. Use that unit's lifetime, including early returns and seeks.
export function drawProsts(v, t) {
  const mark = v.info.form === MARK;
  const blue = isBoc(v.info.skin);
  if (mark) {
    v.body.visible = v.hud.visible = v.shadow.visible = false;
    if (v.facingArrow) v.facingArrow.visible = false;
  }
  let art = v.prostsArt;
  if (!art) {
    const bg = layer(v, true), fg = layer(v, false);
    const floor = new v.P.Container();
    bg.addChild(floor);
    const pool = sprite(v.P, floor, 'pool', blue, mark ? .96 : 1.08);
    const halo = mark ? sprite(v.P, fg, 'glow', blue, .72) : null;
    const top = mark || blue ? sprite(v.P, fg, mark ? 'gem' : 'holo', blue, mark ? .69 : .82) : null;
    // Start loading on deployment so the sequence is ready when S3 opens.
    art = v.prostsArt = { bg, fg, floor, pool, top, halo, frames: crystalSheet(v.P, blue),
      idle: !mark && !blue ? orbit(v, false) : null };
  }
  art.bg.visible = art.fg.visible = v.alive !== false || !!v.prep;
  art.bg.scale.set(v.screen.s); art.fg.scale.set(v.screen.s);
  art.floor.scale.y = .39;
  art.pool.rotation = t * (blue ? .55 : 1.2);
  art.pool.alpha = mark || blue ? .92 : .36;
  if (art.top) art.top.y = (mark ? -.45 : -.47) + .022 * Math.sin(t * 3);
  if (mark) {
    art.halo.y = art.top.y;
    const frame = art.frames?.[crystalFrame(blue, t)];
    if (frame && frame !== art.top.texture) {
      art.top.texture = frame;
      art.top.height = blue ? .72 : .92;
      art.top.width = art.top.height * frame.width / frame.height;
    }
  }
  // Avoid doubling the native idle shards while the healing ring is active.
  art.idle?.update(t, false, art.bg.visible && !v.monstrHealing);
}

export class MonstrRings {
  constructor() { this.targets = new Map(); this.returns = new Map(); }

  // Earlier seasons send a teleport but have no landmark unit. Draw only a
  // visual at the old tile. Never add a target or reserve a deployment slot.
  teleport(v, event, infos) {
    if (!isCaster(v?.info) || v.info.skillIndex !== 2) return;
    this.removeReturn(v.id);
    const { fromX: x, fromY: y } = event;
    if (!v.statuses?.has('skill') || !Number.isFinite(x) || !Number.isFinite(y)) return;
    for (const u of infos.values()) {
      if (u.form === MARK && u.x === x && u.y === y && u.ownerId === v.info.ownerId) return;
    }
    const root = new v.P.Container(), body = new v.P.Container();
    root.addChild(body);
    v.ctx.layers.units.addChild(root);
    this.returns.set(v.id, { v, x, y, P: v.P, root, body, hud: {}, shadow: {}, screen: {},
      info: { defId: PROSTS, form: MARK, skin: v.info.skin } });
  }

  removeReturn(id) {
    const m = this.returns.get(id);
    if (m && !m.root.destroyed) m.root.destroy({ children: true });
    this.returns.delete(id);
  }

  heal(w, id, duration, source) {
    const v = w.view(id);
    if (!w.ofx.active || !v?.root || v.destroyed || v.alive === false || v.info.form === MARK) return;
    const caster = source == null ? null : w.view(source);
    const blue = isBoc(caster ? caster.info.skin : v.info.defId === PROSTS && v.info.skin);
    const until = w.ofx.time + duration;
    const prev = this.targets.get(id);
    if (prev?.v === v && prev.blue === blue) {
      prev.until = Math.max(prev.until, until);
      return;
    }
    this.release(id);
    const ring = orbit(v, blue);
    v.monstrHealing = true;
    this.targets.set(id, { v, blue, ring, until });
    ring.update(w.ofx.time, true);
  }

  sync(w) {
    const now = w.ofx.time;
    for (const [id, m] of this.returns) {
      const v = m.v;
      if (v.destroyed || !v.alive || !v.statuses.has('skill') || w.view(id) !== v) {
        this.removeReturn(id);
        continue;
      }
      const cam = v.ctx.cam();
      const p = cam.project(m.x, m.y, v.ctx.heightAt(m.y, m.x), m.screen);
      m.root.position.set(p.x, p.y);
      m.root.zIndex = -cam.depthOf(m.x, m.y, 0) * 100 + m.x * .001;
      drawProsts(m, now);
    }
    for (const [id, r] of this.targets) {
      if (!w.ofx.active || now >= r.until || r.v.destroyed || r.v.alive === false || w.view(id) !== r.v) {
        this.release(id);
      } else r.ring.update(now, true);
    }
  }

  release(id) {
    const r = this.targets.get(id);
    if (!r) return;
    r.v.monstrHealing = false;
    r.ring.destroy();
    this.targets.delete(id);
  }

  clear() {
    for (const id of this.targets.keys()) this.release(id);
    for (const id of this.returns.keys()) this.removeReturn(id);
  }
}
