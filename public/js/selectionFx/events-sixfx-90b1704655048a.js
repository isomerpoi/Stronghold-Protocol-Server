/**
 * A synchronous hit is settled inside performAttack before the attack hook runs.
 * Keep its two presentation events in launch, impact order in the original frame.
 * Retain the simulation event objects (wind-up and catch-up track them by identity).
 */
export function orderPackAttacks(events) {
  let ordered = events;
  for (let i = 2; i + 1 < events.length; i++) {
    const impact = events[i];
    if (impact?.[0] !== 'fx' || impact[1] !== 'packImpact') continue;
    const hit = impact[4];
    let j = i + 1;
    // Multi-hit melee settles several damage numbers on this target in the same attack.
    // Those numbers stay in their slots; any other intervening tuple is a boundary.
    while (events[j]?.[0] === 'dmg' && events[j][1] === hit?.id) j++;
    const launch = events[j];
    if (launch?.[0] !== 'fx' || launch[1] !== 'packAttack') continue;
    const atk = launch[4];
    if (!hit || !atk || hit.src == null || hit.id == null || hit.src !== atk.src ||
        hit.id !== atk.target || hit.id !== atk.id || hit.skill !== atk.skill ||
        hit.mask !== atk.mask || hit.enhanced !== atk.enhanced || hit.heal !== atk.heal ||
        hit.phase || impact[2] !== launch[2] || impact[3] !== launch[3]) continue;

    // A damage packet and its attack must form one uninterrupted sequence. Another
    // attack, a state/Persona transition, or hits on several targets is ambiguous.
    const settlement = events[i - 1];
    const action = events[i - 2];
    if (settlement?.[0] !== 'dmg' || settlement[1] !== hit.id ||
        action?.[0] !== 'atk' || action[1] !== hit.src || action[2] !== hit.id) continue;
    if (ordered === events) ordered = events.slice();
    ordered[i] = launch;
    ordered[j] = impact;
    i = j;
  }
  return ordered;
}
