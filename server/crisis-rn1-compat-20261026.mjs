import { Match as NewMatch } from './match-twenty-20261023/Match.js';
import { Match as LegacyMatch } from './match-ten-20261022/Match.js';
import { CRISIS_RULES } from '../shared/crisis.js';

const KEY = Symbol.for('sp.crisis-rn1-compat-20261026');
const RESULT = Symbol.for('sp.crisis-rn1-result-20261026');

// Active legacy matches keep their engine and true outcome. Only add the missing
// season to their settlement, including the same object passed to onEnd.
export function installRn1Compatibility(lobby) {
  if (!LegacyMatch.prototype[RESULT]) {
    const finish = LegacyMatch.prototype.finish;
    LegacyMatch.prototype.finish = function (...args) {
      if (!this.crisis || CRISIS_RULES !== 'rn1') return finish.apply(this, args);
      const own = Object.hasOwn(this, 'sendTo'), send = this.sendTo;
      const onEnd = this.onEndFn;
      const stamp = message => { if (message?.crisis && !message.crisis.rules) message.crisis.rules = CRISIS_RULES; return message; };
      this.onEndFn = function (summary, ...rest) { stamp(this.lastResultMsg); return onEnd.call(this, stamp(summary), ...rest); };
      this.sendTo = function (id, message, ...rest) {
        if (message?.t === 'm.result' && message.crisis && !message.crisis.rules) message.crisis.rules = CRISIS_RULES;
        return send.call(this, id, message, ...rest);
      };
      try { return finish.apply(this, args); }
      finally { this.onEndFn = onEnd; if (own) this.sendTo = send; else delete this.sendTo; }
    };
    Object.defineProperty(LegacyMatch.prototype, RESULT, { value: finish });
  }
  if (lobby[KEY]) return { alreadyInstalled: true };
  const Base = lobby.MatchClass;
  class CrisisRoutedMatch {
    constructor(opts) {
      if (CRISIS_RULES === 'rn1' && opts.crisis) return new NewMatch(opts);
      return new Base(opts);
    }
  }
  lobby.MatchClass = CrisisRoutedMatch;
  Object.defineProperty(lobby, KEY, { value: { Base, CrisisRoutedMatch }, configurable: true });
  return { installed: true, rules: CRISIS_RULES };
}
