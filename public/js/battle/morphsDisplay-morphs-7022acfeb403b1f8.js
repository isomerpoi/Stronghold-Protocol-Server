// Observe the target actually selected by the kit without changing the battle or drawing RNG.
export function withMorphsDisplay(Base) {
  return class extends Base {
    addBuff(target, spec) {
      const buff = super.addBuff(target, spec);
      if (!buff || spec.key !== 'morphs:t2Dot' || !this.recordEvents) return buff;
      for (let i = this._emitDepth - 1; i >= 0; i--) {
        if (this._frameName[i] !== 'death') continue;
        const { unit, reason } = this._frameCtx[i];
        if (reason === 'killed' && unit.mem?.morphsOwner === spec.source) {
          this.fx('morphsGhostDash', { x: unit.x, y: unit.y, src: unit.id, target: target.id });
        }
        break;
      }
      return buff;
    }
  };
}
