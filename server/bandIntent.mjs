import { Match } from './match/Match.js';
import { C2S } from '../shared/protocol.js';
import { PHASE, ERR } from '../shared/constants.js';

export function visibleBandIntents(match) {
  const out = {};
  if (match.phase !== PHASE.BAND_DRAFT || !match.draft) return out;
  for (const [pid, bandId] of Object.entries(match.draft.intents || {})) {
    const ps = match.players.get(pid);
    if (!ps || ps.isBot || ps.left || ps.spectator || match._bandPicksOf(match.draft,pid).done) continue;
    if (match.gd.bandAllowed(bandId)) out[pid] = bandId;
  }
  return out;
}

export function installBandIntent() {
  if (Match.prototype.__bandIntentInstalled) return { alreadyInstalled: true };
  const oldHandle = Match.prototype.handle, oldView = Match.prototype.publicView;
  const oldSpec = C2S['g.bandFocus'];
  C2S['g.bandFocus'] = { ...oldSpec, preview: v => typeof v === 'boolean', $optional: [...new Set([...oldSpec.$optional, 'preview'])] };
  Match.prototype.handle = function(playerId,msg) {
    if (msg?.t !== 'g.bandFocus' || msg.preview !== true) return oldHandle.call(this,playerId,msg);
    const fail = error => ({ error }), ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    if (ps.spectator) return fail(ERR.SPECTATOR);
    if (this.disposed || this.ended || this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    if (!this.draft.order.includes(playerId)) return fail(ERR.SPECTATOR);
    if (this._bandPicksOf(this.draft,playerId).done) return fail(ERR.ALREADY);
    const bandId = msg.bandId ?? null;
    if (bandId !== null && (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId) || this.bandTaken(bandId,playerId))) return fail(ERR.BAD_TARGET);
    this.draft.intents ||= {};
    if (bandId === null) delete this.draft.intents[playerId]; else this.draft.intents[playerId] = bandId;
    this.markPublic();this.flush();return { ok: true };
  };
  Match.prototype.publicView = function(...args) {
    const view = oldView.apply(this,args);
    if (view.draft) view.draft = { ...view.draft, intentSupported: true, intents: visibleBandIntents(this) };
    return view;
  };
  Object.defineProperty(Match.prototype,'__bandIntentInstalled',{value:{oldHandle,oldView,oldSpec},configurable:true});
  return { installed: true };
}
