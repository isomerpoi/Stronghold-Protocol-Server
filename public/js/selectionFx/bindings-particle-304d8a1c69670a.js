// Native prefab bindings for the six selection operators. Slot numbers come from the
// selection pack; effect modes and emitter roles come from client manifest 368.
import { visuals } from '/js/selectionFx/catalog-installed-38907973e7c3de.js';

const owners = {
  am_doloris: 'dolris', am_amoris: 'amoris', am_timoris: 'tmoris',
  am_oblivionis: 'oblvns', mortis: 'mortis', makoto: 'makoto'
};

// The shape-change buff belongs to the operator, regardless of the selected skill.
export function selectPersonaChange(skin, left) {
  if (/(?:^|[@_/])p3r(?:#|_)1$/i.test(skin || '')) {
    return left ? 'makoto_change_01_l_p3r#1' : 'makoto_change_01_p3r#1';
  }
  return 'makoto_change_01';
}

export function selectNativeFx(skill, mask, skin, left = false, back = false) {
  const id = /^skchr_(.+)_([123])$/.exec(skill || '');
  const stem = id && owners[id[1]];
  if (!stem) return null;
  let n = Number(id[2]);
  if (n === 3 && !['oblvns', 'makoto'].includes(stem)) return null;
  if (stem === 'oblvns' && n > 1) n = 5 - n;
  if (stem === 'makoto' && n === 2 && mask === 'orpheus') n = 1;
  const tag = /(?:^|[@_/])avemujica(?:#|_)1$/i.test(skin || '') && stem !== 'makoto' ? '_avemujica#1'
    : /(?:^|[@_/])p3r(?:#|_)1$/i.test(skin || '') && stem === 'makoto' ? '_p3r#1' : '';
  function key(name, facing = false) {
    if (!name) return null;
    const k = stem + '_' + name;
    const faces = facing && back ? [k + '_back', k] : [k];
    for (const face of faces) if (tag && visuals[face + tag]) return face + tag;
    for (const face of faces) if (visuals[face]) return face;
    return null;
  }
  const suffix = stem === 'mortis' || stem === 'tmoris' ? n : '0' + n;
  const prefix = 'skill_' + suffix + (stem === 'makoto' && n === 3 ? (mask === 'orpheus' ? '_p2' : '_p1') : '');
  const part = (name, facing = false) => key(prefix + '_' + name, facing);
  const seq = count => Array.from({ length: count }, (_, i) => part('start_0' + (i + 1)));
  const fx = { stem, cast: null, strike: null, hit: null, heal: null, weak: null, field: null, buff: null,
    normalCast: null, normalHit: null, normalTrail: null, trails: [] };
  if (stem === 'dolris') {
    fx.heal = key('heal_hit_01');
    fx.buff = part('buff_01');
    if (n === 2) {
      fx.cast = part('start_01');
      fx.hit = part('hit_01');
    }
  } else if (stem === 'amoris') {
    fx.normalCast = key('attack_01_start_01');
    fx.normalHit = key('attack_01_hit_01');
    fx.buff = part('buff_01');
    fx.strikeSeries = seq(n === 1 ? 3 : 8);
    fx.hitSeries = fx.strikeSeries.map((_, i) => part(i === 0 || i === 4 ? 'hit_01' : 'hit_02'));
    fx.strike = fx.strikeSeries[0];
    fx.hit = fx.hitSeries[0];
  } else if (stem === 'tmoris') {
    fx.normalCast = key('attack_start_01');
    fx.normalHit = key('attack_hit_01');
    fx.field = part('range_01');
    fx.hit = part('hit_01');
    if (n === 1) fx.cast = part('start_01');
    else {
      fx.strike = part('start_01');
      fx.buff = part('buff_01');
      fx.weak = part('debuff_01');
    }
  } else if (stem === 'mortis') {
    fx.normalCast = key('attack_start_01');
    fx.normalHit = key('attack_hit_01');
    fx.strike = part('start_01');
    fx.hit = part('hit_01');
    fx.buff = part('buff_01');
  } else if (stem === 'oblvns') {
    fx.talentTrail = key('talent_trail');
    fx.normalCast = key('attack_01_start');
    fx.normalHit = key('attack_01_hit');
    fx.normalTrail = key('attack_01_trail');
    if (n === 1) {
      fx.cast = part('start');
      fx.hit = part('hit');
      fx.trails = Array.from({length:8}, (_, i) => part(i ? 'trail_0' + (i + 1) : 'trail'));
    } else if (n === 2) {
      fx.strike = part('start_b'); // the selection pack's enhanced attack deals Arts damage
      fx.hit = part('hit');
      fx.buff = part('buff');
      fx.trails = [part('trail')];
    } else {
      fx.strike = part('start');
      fx.hit = part('hit_02');
      fx.field = part('range');
      fx.buff = part('buff');
      fx.trailSeries = ['trail_02','trail_02','trail','trail'].map(k => part(k));
      fx.hitSeries = ['hit_02','hit_02','hit','hit'].map(k => part(k));
    }
  } else {
    fx.change = selectPersonaChange(skin, left);
    fx.normalCastVariants = ['attack_a_start_01', 'attack_b_start_01'].map(k => key(k, true));
    fx.normalHitVariants = ['attack_a_hit_01', 'attack_b_hit_01'].map(k => key(k));
    fx.normalCast = fx.normalCastVariants[0];
    fx.normalHit = fx.normalHitVariants[0];
    if (n === 1) {
      fx.buff = (left && part('buff_01_l')) || part('buff_01');
      fx.heal = part('heal_01');
      fx.healCast = part('start_01', true);
      fx.strike = part('start_02', true);
      fx.hit = part('hit_01');
      fx.trails = [part('trail_01')];
    } else {
      const p1 = n === 3 && mask !== 'orpheus';
      fx.cast = part(p1 ? 'range_01_start' : 'range_02_start');
      fx.field = part('range_01');
      if (!p1) fx.field2 = part('range_02');
      fx.buff = p1 ? part(left ? 'buff_01_l' : 'buff_01_r') : (left && part('buff_01_l')) || part('buff_01');
      if (p1) {
        fx.strikeVariants = ['start_a_01','start_b_01'].map(k => part(k, true));
        fx.strike = fx.strikeVariants[0];
        fx.weak = part('weak_01');
        // Original makoto_s3_1_standin branches on the settlement's damage type.
        fx.hitPhysical = part('hit_02');
        fx.hitArts = part('hit_01');
        fx.hit = fx.hitArts;
      } else if (n === 2) {
        fx.strike = part('start_01');
        fx.hit = part('hit_01');
      } else {
        fx.heal = part('heal_01');
      }
    }
  }
  return fx;
}
